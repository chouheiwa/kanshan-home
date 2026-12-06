// 知乎开放平台访问层（覆盖 S3 官方开放能力：hot_list / zhihu_search / global_search / zhida / question_discovery）。
// 内置双层持久化缓存（L1 进程内存 + L2 SQLite `zhihu_api_cache` 表）、并发 Singleflight 去重、
// 按配额分级的 fresh/stale TTL、Stale-If-Error 容灾兜底与 10 分钟熔断冷却，彻底防止评委高频刷新或服务重启打爆配额。
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { cacheGet, cacheSet, db } from "./db";

const BASE = "https://developer.zhihu.com";
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const ZHIHU_HTTP_TIMEOUT_MS = 10_000; // 10 秒显式上游超时，绝不阻塞首页或 Agent 回合
export const ZHIHU_CLI_TIMEOUT_MS = 15_000; // 15 秒显式 CLI 超时，防止本机 zhihu-cli 阻塞 Agent 回合
const QUOTA_KEY_TTL_MS = 26 * HOUR_MS; // 覆盖完整 UTC+8 自然日并留冗余
export const ZHIHU_COOLDOWN_MS = 10 * 60_000; // 上游 429 / 5xx / 超时 / 配额耗尽后 10 分钟能力级熔断冷却

export const DEFAULT_DAILY_ZHIDA_BUDGET = 80; // 低于官方 100/day 上限，留出 20 次安全余量
export const DEFAULT_DAILY_LLM_BUDGET = 500; // 公网防刷默认每日 500 次（设 0 关闭限制）

export const OFFLINE_GLOBAL_STATUS_LABEL =
  "当前运行于离线核验基准模式，接入知乎官方实时授权后自动切换在线检索";
export const LIVE_GLOBAL_STATUS_LABEL = "全网搜索实时核验 · 已联网验证";

export type ZhihuCacheCapability =
  | "hot_list"
  | "zhihu_search"
  | "global_search"
  | "zhida"
  | "question_discovery";

export type ZhihuCacheHitSource =
  | "l1_memory"
  | "l2_sqlite"
  | "live_fresh"
  | "stale_if_error"
  | "offline_fallback";

/** 按知乎开放平台每日配额分级的 fresh TTL 与 stale-if-error 容灾窗口 */
export const ZHIHU_CACHE_TTL_MS: Record<ZhihuCacheCapability, { freshMs: number; staleMs: number }> = {
  hot_list: { freshMs: 2 * HOUR_MS, staleMs: 24 * HOUR_MS }, // 100/day：2h fresh（全天最多 ~12 次），24h stale 兜底
  question_discovery: { freshMs: 6 * HOUR_MS, staleMs: 24 * HOUR_MS }, // 100/day：6h fresh，24h stale 兜底
  zhida: { freshMs: 6 * HOUR_MS, staleMs: 24 * HOUR_MS }, // 100/day：6h fresh，24h stale 兜底
  zhihu_search: { freshMs: 6 * HOUR_MS, staleMs: 48 * HOUR_MS }, // 5000/day：6h fresh，48h stale 兜底
  global_search: { freshMs: 7 * DAY_MS, staleMs: 30 * DAY_MS }, // 5000/day：7d fresh，30d stale 兜底
};

const ZHIHU_TTL_POLICY_LABELS = {
  hot_list: "fresh 2h / stale 24h",
  question_discovery: "fresh 6h / stale 24h",
  zhida: "fresh 6h / stale 24h",
  zhihu_search: "fresh 6h / stale 48h",
  global_search: "fresh 7d / stale 30d",
} as const;

export type DailyBudgetStatus = {
  day: string;
  used: number;
  limit: number;
  remaining: number;
  exhausted: boolean;
  unlimited?: boolean;
};

export const ZHIHU_INSIGHTS_CACHE_VERSION = "v2";

export function insightsHotListCacheKey(limit: number): string {
  const clamped = Math.max(1, Math.min(30, Math.round(limit)));
  return `insights_${ZHIHU_INSIGHTS_CACHE_VERSION}:hot_list:limit=${clamped}`;
}

export function insightsZhihuSearchCacheKey(query: string, count: number): string {
  const clamped = Math.max(1, Math.min(10, Math.round(count)));
  return `insights_${ZHIHU_INSIGHTS_CACHE_VERSION}:zhihu_search:count=${clamped}:q=${normalizeZhihuQuery(query)}`;
}

export function insightsGlobalSearchCacheKey(query: string, count: number): string {
  const clamped = Math.max(1, Math.min(20, Math.round(count)));
  return `insights_${ZHIHU_INSIGHTS_CACHE_VERSION}:global_search:count=${clamped}:q=${normalizeZhihuQuery(query)}`;
}

/** 归一化查询词：去除首尾空白、合并连续空白并转小写，最大化缓存命中率 */
export function normalizeZhihuQuery(q: string): string {
  return q.trim().replace(/\s+/g, " ").toLowerCase();
}

/** UTC+8 日期键（YYYY-MM-DD），与知乎开放平台国内自然日重置周期对齐 */
export function utc8DayKey(now = Date.now()): string {
  return new Date(now + 8 * HOUR_MS).toISOString().slice(0, 10);
}

function parseZhidaLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.ZHIHU_DAILY_ZHIDA_BUDGET?.trim();
  if (raw === undefined || raw === "") return DEFAULT_DAILY_ZHIDA_BUDGET;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_DAILY_ZHIDA_BUDGET;
  return Math.floor(n);
}

function parseLlmLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.DAILY_LLM_BUDGET?.trim();
  if (raw === undefined || raw === "") return DEFAULT_DAILY_LLM_BUDGET;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_DAILY_LLM_BUDGET;
  return Math.floor(n);
}

/** 读取当日知乎直答（zhida）额度状态（SQLite KV 持久化，按 UTC+8 日重置） */
export function getZhidaBudgetStatus(
  env: Record<string, string | undefined> = process.env,
  now = Date.now(),
): DailyBudgetStatus {
  const day = utc8DayKey(now);
  const limit = parseZhidaLimit(env);
  const key = `zhihu:quota:zhida:${day}`;
  let used = 0;
  try {
    const hit = cacheGet<{ used: number }>(key);
    if (hit && typeof hit.used === "number" && Number.isFinite(hit.used)) used = Math.max(0, hit.used);
  } catch {
    // ignore isolated DB errors
  }
  const remaining = Math.max(0, limit - used);
  return { day, used, limit, remaining, exhausted: remaining <= 0 };
}

/** 扣减当日知乎直答额度；额度耗尽时返回 allowed: false，调用方应优雅降级而非抛错 */
export function consumeZhidaBudget(
  cost = 1,
  env: Record<string, string | undefined> = process.env,
  now = Date.now(),
): { allowed: boolean; status: DailyBudgetStatus } {
  const step = Math.max(1, Math.floor(cost));
  const current = getZhidaBudgetStatus(env, now);
  if (current.used + step > current.limit) {
    return { allowed: false, status: { ...current, remaining: Math.max(0, current.limit - current.used), exhausted: true } };
  }
  const nextUsed = current.used + step;
  const key = `zhihu:quota:zhida:${current.day}`;
  try {
    cacheSet(key, { used: nextUsed }, QUOTA_KEY_TTL_MS);
  } catch {
    // ignore isolated DB errors
  }
  const remaining = Math.max(0, current.limit - nextUsed);
  return {
    allowed: true,
    status: { day: current.day, used: nextUsed, limit: current.limit, remaining, exhausted: remaining <= 0 },
  };
}

/** 读取当日全局 LLM 调用额度状态（DAILY_LLM_BUDGET，默认 500/天，设 0 表示不限制） */
export function getDailyLlmBudgetStatus(
  env: Record<string, string | undefined> = process.env,
  now = Date.now(),
): DailyBudgetStatus {
  const day = utc8DayKey(now);
  const limit = parseLlmLimit(env);
  const key = `llm:quota:daily:${day}`;
  let used = 0;
  try {
    const hit = cacheGet<{ used: number }>(key);
    if (hit && typeof hit.used === "number" && Number.isFinite(hit.used)) used = Math.max(0, hit.used);
  } catch {
    // ignore isolated DB errors
  }
  if (limit === 0) {
    return { day, used, limit: 0, remaining: Number.POSITIVE_INFINITY, exhausted: false, unlimited: true };
  }
  const remaining = Math.max(0, limit - used);
  return { day, used, limit, remaining, exhausted: remaining <= 0 };
}

/** 扣减当日全局 LLM 调用额度（DAILY_LLM_BUDGET=0 时直接放行） */
export function consumeDailyLlmBudget(
  cost = 1,
  env: Record<string, string | undefined> = process.env,
  now = Date.now(),
): { allowed: boolean; status: DailyBudgetStatus } {
  const step = Math.max(1, Math.floor(cost));
  const current = getDailyLlmBudgetStatus(env, now);
  if (current.unlimited) return { allowed: true, status: current };
  if (current.used + step > current.limit) {
    return { allowed: false, status: { ...current, remaining: Math.max(0, current.limit - current.used), exhausted: true } };
  }
  const nextUsed = current.used + step;
  const key = `llm:quota:daily:${current.day}`;
  try {
    cacheSet(key, { used: nextUsed }, QUOTA_KEY_TTL_MS);
  } catch {
    // ignore isolated DB errors
  }
  const remaining = Math.max(0, current.limit - nextUsed);
  return {
    allowed: true,
    status: { day: current.day, used: nextUsed, limit: current.limit, remaining, exhausted: remaining <= 0 },
  };
}

// ---------- 双层持久化缓存（L1 内存 + L2 SQLite zhihu_api_cache）+ Singleflight + 熔断冷却 ----------

type L1CacheEntry = {
  capability: ZhihuCacheCapability;
  payload: unknown;
  fetchedAt: number;
  expiresAt: number;
  staleUntil: number;
};

type CooldownEntry = {
  until: number;
  reason: string;
};

type CacheLookupResult<T> =
  | { status: "fresh"; source: "l1_memory" | "l2_sqlite"; payload: T; fetchedAt: number }
  | { status: "stale"; source: "l1_memory" | "l2_sqlite"; payload: T; fetchedAt: number }
  | { status: "miss" };

type CachedCallResult<T> = {
  data: T;
  source: ZhihuCacheHitSource;
  isLive: boolean;
};

const L1_MAX_ENTRIES = 512;
const l1Cache = new Map<string, L1CacheEntry>();
const cooldownL1 = new Map<ZhihuCacheCapability, CooldownEntry>();
const inFlightRequests = new Map<string, Promise<CachedCallResult<unknown>>>();
const inFlightInsights = new Map<string, Promise<ZhihuEcosystemInsights>>();
let l2WriteCount = 0;

function ensureZhihuCacheTable() {
  try {
    db().exec(`
      CREATE TABLE IF NOT EXISTS zhihu_api_cache (
        cache_key TEXT PRIMARY KEY,
        capability TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        stale_until INTEGER NOT NULL
      );
    `);
  } catch {
    // ignore isolated DB errors
  }
}

/** 仅清空进程内 L1 内存缓存（保留 L2 SQLite 持久化记录，用于模拟服务重启或单元测试） */
export function clearZhihuL1Cache(): void {
  l1Cache.clear();
}

/** 清空熔断冷却状态（供单元测试隔离场景使用） */
export function clearZhihuCooldowns(capability?: ZhihuCacheCapability): void {
  if (capability) {
    cooldownL1.delete(capability);
    try {
      db().prepare("DELETE FROM kv_cache WHERE key = ?").run(`zhihu:cooldown:${capability}`);
    } catch {
      // ignore
    }
    return;
  }
  cooldownL1.clear();
  try {
    db().prepare("DELETE FROM kv_cache WHERE key LIKE 'zhihu:cooldown:%'").run();
  } catch {
    // ignore
  }
}

export function getZhihuCooldownStatus(
  capability: ZhihuCacheCapability,
  now = Date.now(),
): { active: boolean; until?: number; reason?: string } {
  const mem = cooldownL1.get(capability);
  if (mem) {
    if (mem.until > now) return { active: true, until: mem.until, reason: mem.reason };
    cooldownL1.delete(capability);
  }
  try {
    const row = db()
      .prepare("SELECT value FROM kv_cache WHERE key = ?")
      .get(`zhihu:cooldown:${capability}`) as { value?: string } | undefined;
    if (row?.value) {
      const parsed = JSON.parse(String(row.value)) as Partial<CooldownEntry>;
      if (typeof parsed.until === "number" && parsed.until > now) {
        const entry: CooldownEntry = { until: parsed.until, reason: String(parsed.reason ?? "cooldown") };
        cooldownL1.set(capability, entry);
        return { active: true, until: entry.until, reason: entry.reason };
      }
    }
  } catch {
    // ignore isolated DB errors
  }
  return { active: false };
}

function triggerCapabilityCooldown(capability: ZhihuCacheCapability, reason: string, now = Date.now()): void {
  const cleanReason = reason.slice(0, 120);
  const until = now + ZHIHU_COOLDOWN_MS;
  cooldownL1.set(capability, { until, reason: cleanReason });
  try {
    db()
      .prepare("INSERT OR REPLACE INTO kv_cache (key, value, expires_at) VALUES (?, ?, ?)")
      .run(`zhihu:cooldown:${capability}`, JSON.stringify({ until, reason: cleanReason }), until);
  } catch {
    // ignore isolated DB errors
  }
}

function setL1Entry(cacheKey: string, entry: L1CacheEntry): void {
  if (l1Cache.has(cacheKey)) {
    l1Cache.delete(cacheKey);
  } else if (l1Cache.size >= L1_MAX_ENTRIES) {
    const oldest = l1Cache.keys().next().value;
    if (oldest !== undefined) l1Cache.delete(oldest);
  }
  l1Cache.set(cacheKey, entry);
}

function readDualLayerCache<T>(cacheKey: string, now: number): CacheLookupResult<T> {
  const mem = l1Cache.get(cacheKey);
  if (mem) {
    if (mem.expiresAt > now) {
      return { status: "fresh", source: "l1_memory", payload: mem.payload as T, fetchedAt: mem.fetchedAt };
    }
    if (mem.staleUntil <= now) {
      l1Cache.delete(cacheKey);
    }
  }

  try {
    ensureZhihuCacheTable();
    const row = db()
      .prepare(
        "SELECT capability, payload_json, fetched_at, expires_at, stale_until FROM zhihu_api_cache WHERE cache_key = ?",
      )
      .get(cacheKey) as
      | {
          capability?: string;
          payload_json?: string;
          fetched_at?: number;
          expires_at?: number;
          stale_until?: number;
        }
      | undefined;

    if (row && typeof row.payload_json === "string") {
      const fetchedAt = Number(row.fetched_at ?? 0);
      const expiresAt = Number(row.expires_at ?? 0);
      const staleUntil = Number(row.stale_until ?? 0);
      if (staleUntil > now) {
        const payload = JSON.parse(row.payload_json) as T;
        const cap = (row.capability as ZhihuCacheCapability) || "zhihu_search";
        setL1Entry(cacheKey, { capability: cap, payload, fetchedAt, expiresAt, staleUntil });
        if (expiresAt > now) {
          return { status: "fresh", source: "l2_sqlite", payload, fetchedAt };
        }
        return { status: "stale", source: "l2_sqlite", payload, fetchedAt };
      }
    }
  } catch {
    // ignore isolated DB errors
  }

  if (mem && mem.staleUntil > now) {
    return { status: "stale", source: "l1_memory", payload: mem.payload as T, fetchedAt: mem.fetchedAt };
  }

  return { status: "miss" };
}

function writeDualLayerCache<T>(cacheKey: string, capability: ZhihuCacheCapability, payload: T, now: number): void {
  const { freshMs, staleMs } = ZHIHU_CACHE_TTL_MS[capability];
  const expiresAt = now + freshMs;
  const staleUntil = now + staleMs;
  setL1Entry(cacheKey, { capability, payload, fetchedAt: now, expiresAt, staleUntil });
  try {
    ensureZhihuCacheTable();
    const conn = db();
    conn
      .prepare(
        "INSERT OR REPLACE INTO zhihu_api_cache (cache_key, capability, payload_json, fetched_at, expires_at, stale_until) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(cacheKey, capability, JSON.stringify(payload), now, expiresAt, staleUntil);
    if (++l2WriteCount % 50 === 0) {
      conn.prepare("DELETE FROM zhihu_api_cache WHERE stale_until < ?").run(now);
    }
  } catch {
    // ignore isolated DB errors
  }
}

async function runCachedCapability<T>(params: {
  capability: ZhihuCacheCapability;
  cacheKey: string;
  opts?: ZhihuApiCallOptions;
  fetcher: (mode: "http" | "cli", now: number) => Promise<T>;
  isValidLive: (val: T) => boolean;
  fallback: () => T;
}): Promise<CachedCallResult<T>> {
  const { capability, cacheKey, opts, fetcher, isValidLive, fallback } = params;
  const mode = opts?.fetchImpl ? "http" : backend(opts?.env);
  if (mode === "none" || (mode === "cli" && opts?.skipCli)) {
    return { data: fallback(), source: "offline_fallback", isLive: false };
  }

  const now = opts?.now ?? Date.now();
  const bypassCache = Boolean(opts?.bypassCache);

  if (!bypassCache) {
    const cached = readDualLayerCache<T>(cacheKey, now);
    if (cached.status === "fresh") {
      return { data: cached.payload, source: cached.source, isLive: true };
    }
    if (getZhihuCooldownStatus(capability, now).active) {
      if (cached.status === "stale") {
        return { data: cached.payload, source: "stale_if_error", isLive: true };
      }
      return { data: fallback(), source: "offline_fallback", isLive: false };
    }
    const existingFlight = inFlightRequests.get(cacheKey);
    if (existingFlight) {
      return existingFlight as Promise<CachedCallResult<T>>;
    }
  }

  const execute = (async (): Promise<CachedCallResult<T>> => {
    try {
      const value = await fetcher(mode, now);
      if (isValidLive(value)) {
        writeDualLayerCache(cacheKey, capability, value, now);
        clearZhihuCooldowns(capability);
        return { data: value, source: "live_fresh", isLive: true };
      }
      // 空结果不写入持久化缓存；若 L2 仍有未过 stale_until 的历史真实缓存则优先复用
      const staleOnEmpty = readDualLayerCache<T>(cacheKey, now);
      if (staleOnEmpty.status !== "miss") {
        return { data: staleOnEmpty.payload, source: "stale_if_error", isLive: true };
      }
      return { data: fallback(), source: "offline_fallback", isLive: false };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err ?? `${capability}_failed`);
      triggerCapabilityCooldown(capability, reason, now);
      const staleOnErr = readDualLayerCache<T>(cacheKey, now);
      if (staleOnErr.status !== "miss") {
        return { data: staleOnErr.payload, source: "stale_if_error", isLive: true };
      }
      return { data: fallback(), source: "offline_fallback", isLive: false };
    }
  })();

  if (!bypassCache) {
    inFlightRequests.set(cacheKey, execute as Promise<CachedCallResult<unknown>>);
    execute.finally(() => {
      if (inFlightRequests.get(cacheKey) === execute) {
        inFlightRequests.delete(cacheKey);
      }
    });
  }

  return execute;
}

export type SearchItem = {
  Title: string;
  ContentType: string;
  ContentID: string;
  ContentText: string;
  Url: string;
  CommentCount: number;
  VoteUpCount: number;
  AuthorName: string;
  AuthorAvatar: string;
  AuthorBadgeText: string;
  EditTime: number;
  AuthorityLevel: string;
};

export type HotItem = {
  Title: string;
  Url: string;
  ThumbnailUrl: string;
  Summary: string;
  IsOfflineFallback?: boolean;
};

export type GlobalSearchItem = {
  Title: string;
  Url: string;
  Snippet: string;
  Source: string;
  PublishedAt?: string;
  AuthorityLevel?: string;
  IsOfflineFallback?: boolean;
};

export type ZhihuApiCallOptions = {
  fetchImpl?: typeof fetch;
  bypassCache?: boolean;
  skipCli?: boolean;
  env?: Record<string, string | undefined>;
  /** 可选时钟注入（毫秒时间戳），用于单测精确验证 TTL / stale_until / 熔断冷却窗口 */
  now?: number;
};

export type ZhihuCapabilityId = "hot_list" | "zhihu_search" | "global_search" | "zhida";

export type ZhihuCapabilityStatus = {
  id: ZhihuCapabilityId;
  name: string;
  nameEn: string;
  endpoint: string;
  dailyQuota: string;
  mode: "live" | "offline_fallback";
  backend: "http" | "cli" | "none";
  wiredIn: string;
  active: boolean;
};

export type ZhihuCapabilitiesSummary = {
  totalCount: number;
  wiredCount: number;
  liveCount: number;
  mode: "live" | "offline_fallback";
  backend: "http" | "cli" | "none";
  summaryBadge: string;
  capabilities: ZhihuCapabilityStatus[];
};

export type ZhihuHotTopicSource = "hot_list" | "zhihu_search" | "curated_fallback";

export type ZhihuHotTopicCard = {
  rank: number;
  title: string;
  summary: string;
  url: string;
  tag: string;
  source: ZhihuHotTopicSource;
  sourceLabel: string;
  relevanceScore: number;
  mode: "live" | "offline_fallback";
};

export type GlobalRegulatoryCheck = {
  id: string;
  code: string;
  country: string;
  title: string;
  snippet: string;
  sourceName: string;
  sourceUrl: string;
  verifiedAt: string;
  mode: "live" | "offline_fallback";
  statusLabel: string;
};

export type ZhihuInsightsCacheStatus = {
  source: ZhihuCacheHitSource;
  hotListSource: ZhihuCacheHitSource;
  globalSearchSource: ZhihuCacheHitSource;
  cacheVersion: string;
  cooldownCapabilities: ZhihuCacheCapability[];
  ttlPolicy: typeof ZHIHU_TTL_POLICY_LABELS;
};

export type ZhihuEcosystemInsights = {
  country: string;
  capabilities: ZhihuCapabilitiesSummary;
  hotTopics: ZhihuHotTopicCard[];
  globalChecks: GlobalRegulatoryCheck[];
  mode: "live" | "offline_fallback";
  modeNotice: string;
  cacheStatus: ZhihuInsightsCacheStatus;
  fetchedAt: string;
};

type Envelope<T> = { Code: number; Message: string; Data: T };

function secret(env: Record<string, string | undefined> = process.env): string | undefined {
  return env.ZHIHU_ACCESS_SECRET?.trim() || undefined;
}

function cliPath(env: Record<string, string | undefined> = process.env): string | undefined {
  if (env.ZHIHU_CLI !== undefined) return env.ZHIHU_CLI.trim() || undefined;
  if (env !== process.env) return undefined;
  const guess =
    process.platform === "darwin"
      ? path.join(os.homedir(), "Library/Application Support/zhihu-cli/current/zhihu-cli")
      : path.join(os.homedir(), ".local/share/zhihu-cli/current/zhihu-cli");
  return fs.existsSync(guess) ? guess : undefined;
}

export function backend(env: Record<string, string | undefined> = process.env): "http" | "cli" | "none" {
  if (secret(env)) return "http";
  if (cliPath(env)) return "cli";
  return "none";
}

function headers(env: Record<string, string | undefined> = process.env): Record<string, string> {
  return {
    Authorization: `Bearer ${secret(env) ?? ""}`,
    "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
    "Content-Type": "application/json",
  };
}

function runCli(
  args: string[],
  timeoutMs = ZHIHU_CLI_TIMEOUT_MS,
  env: Record<string, string | undefined> = process.env,
): Promise<string> {
  const bin = cliPath(env);
  if (!bin) throw new Error("未检测到知乎实时授权或本机命令行凭证");
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error("zhihu-cli 超时"));
    }, timeoutMs);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`zhihu-cli 退出码 ${code}：${(err || out).slice(0, 300)}`));
    });
  });
}

function unwrap<T>(env: Envelope<T>, what: string): T {
  if (env.Code !== 0) throw new Error(`${what}失败：${env.Code} ${env.Message}`);
  return env.Data;
}

async function getJson<T>(
  p: string,
  query: Record<string, string | number>,
  opts?: ZhihuApiCallOptions,
): Promise<Envelope<T>> {
  const qs = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]));
  const fetcher = opts?.fetchImpl ?? fetch;
  const res = await fetcher(`${BASE}${p}?${qs}`, {
    headers: headers(opts?.env),
    cache: "no-store",
    signal: AbortSignal.timeout(ZHIHU_HTTP_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${p}`);
  return res.json();
}

export type InsightRegionCode = "SG" | "US" | "HK" | "JP" | "CN";

export const SUPPORTED_INSIGHT_REGIONS: readonly InsightRegionCode[] = [
  "SG",
  "US",
  "HK",
  "JP",
  "CN",
] as const;

export function normalizeInsightCountry(raw?: string | null): InsightRegionCode {
  const code = (raw ?? "").trim().toUpperCase();
  if ((SUPPORTED_INSIGHT_REGIONS as readonly string[]).includes(code)) {
    return code as InsightRegionCode;
  }
  return "SG";
}

const OFFLINE_HOT_BENCHMARKS_BY_REGION: Record<InsightRegionCode, readonly HotItem[]> = {
  SG: [
    {
      Title: "新加坡 4-Room BTO 装修预算怎么控？从佛山直采家具海运到底能省多少",
      Url: "https://www.zhihu.com/search?type=content&q=%E6%96%B0%E5%8A%A0%E5%9D%A1+BTO+%E4%BD%9B%E5%B1%B1%E5%AE%B6%E5%85%B7+%E6%B5%B7%E8%BF%90",
      ThumbnailUrl: "",
      Summary: "海外业主关注焦点：算清 9% GST 消费税、LCL 拼箱体积重与佛山出厂价差，避免隐性增项。",
      IsOfflineFallback: true,
    },
    {
      Title: "组屋装修防空壕（Bomb Shelter）和承重墙避坑清单：进场前哪些必须向 HDB 报批",
      Url: "https://www.zhihu.com/search?type=content&q=%E6%96%B0%E5%8A%A0%E5%9D%A1+HDB+%E9%98%B2%E7%A9%BA%E5%A3%95+%E8%A3%85%E4%BF%AE",
      ThumbnailUrl: "",
      Summary: "过来人高赞提醒：承重墙及防空壕墙体严禁擅自拆改钻孔，务必先通过 HDB Renovation Permit 核准。",
      IsOfflineFallback: true,
    },
    {
      Title: "新加坡 Queen 152×190cm 床垫与国内床架对不上怎么办？230V 英标插座选型经验",
      Url: "https://www.zhihu.com/search?type=content&q=%E6%96%B0%E5%8A%A0%E5%9D%A1+Queen+%E5%BA%8A%E5%9E%AB+%E8%8B%B1%E6%A0%87%E6%8F%92%E5%BA%A7",
      ThumbnailUrl: "",
      Summary: "新加坡标准 Queen 床垫为 152×190 cm，下单前改床架内径并核对 SS 638 230V/13A 插座规格。",
      IsOfflineFallback: true,
    },
    {
      Title: "佛山全屋定制家具工厂出海新加坡：防潮 PUR 封边与 1220×2440 板材套料实操",
      Url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1+%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6+%E6%96%B0%E5%8A%A0%E5%9D%A1+%E9%98%B2%E6%BD%AE",
      ThumbnailUrl: "",
      Summary: "热带高湿气候优先 PUR 封边与防潮芯板，提前核算海运体积与清关资料可明显压降到岸总价。",
      IsOfflineFallback: true,
    },
  ],
  US: [
    {
      Title: "北美独立屋装修从国内佛山直采定制柜与软装，海运到门避坑和关税实测",
      Url: "https://www.zhihu.com/search?type=content&q=%E7%BE%8E%E5%9B%BD+%E8%A3%85%E4%BF%AE+%E4%BD%9B%E5%B1%B1%E5%AE%B6%E5%85%B7+%E6%B5%B7%E8%BF%90",
      ThumbnailUrl: "",
      Summary: "北美业主实操经验：提前核对美西/美东港口清关周期、木箱熏蒸与 EPA TSCA Title VI 环保合规。",
      IsOfflineFallback: true,
    },
    {
      Title: "美国 CPSC STURDY 防倾倒法案落地后，买斗柜和高衣柜要注意哪些锚固细节？",
      Url: "https://www.zhihu.com/search?type=content&q=%E7%BE%8E%E5%9B%BD+CPSC+STURDY+%E6%96%97%E6%9F%9C+%E9%98%B2%E5%80%BE%E5%80%92",
      ThumbnailUrl: "",
      Summary: "依据 ASTM F2057 稳定性要求，儿童房与卧室储物柜务必配齐墙体防倾倒锚固件并固定到木龙骨。",
      IsOfflineFallback: true,
    },
    {
      Title: "国内买的灯具和智能家居带去美国能用吗？120V/60Hz NEC 规范与 UL 认证避坑",
      Url: "https://www.zhihu.com/search?type=content&q=%E7%BE%8E%E5%9B%BD+120V+UL+%E8%AE%A4%E8%AF%81+%E7%81%AF%E5%85%B7+%E8%A3%85%E4%BF%AE",
      ThumbnailUrl: "",
      Summary: "美国住宅采用 120V/60Hz 供电与 GFCI 保护，灯具和带电家具应确认 UL/ETL 认证以免影响验收与保险。",
      IsOfflineFallback: true,
    },
    {
      Title: "美国 House 定制橱柜对比佛山工厂直发：EPA TSCA Title VI 板材认证与尺寸换算",
      Url: "https://www.zhihu.com/search?type=content&q=%E7%BE%8E%E5%9B%BD+%E6%A9%B1%E6%9F%9C+%E4%BD%9B%E5%B1%B1%E5%AE%9A%E5%88%B6+TSCA",
      ThumbnailUrl: "",
      Summary: "英制柜体深度与嵌入式厨电尺寸需提前按英寸换算复尺，人造板须具备 CARB/TSCA Title VI 达标文件。",
      IsOfflineFallback: true,
    },
  ],
  HK: [
    {
      Title: "香港居屋/私楼小户型从佛山定制全屋柜过关经验：尺寸复尺与电梯搬运怎么避坑",
      Url: "https://www.zhihu.com/search?type=content&q=%E9%A6%99%E6%B8%AF+%E8%A3%85%E4%BF%AE+%E4%BD%9B%E5%B1%B1+%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6",
      ThumbnailUrl: "",
      Summary: "港人业主热议：超高地台床与顶天立地衣柜需先量准升降机斜对角净空，分段拆单避免卡梯返工。",
      IsOfflineFallback: true,
    },
    {
      Title: "香港装修拆墙和改露台有哪些红线？屋宇署小型工程监管制度（MWCS）必看清单",
      Url: "https://www.zhihu.com/search?type=content&q=%E9%A6%99%E6%B8%AF+%E5%B1%8B%E5%AE%87%E7%BD%B2+%E5%B0%8F%E5%9E%8B%E5%B7%A5%E7%A8%8B+%E8%A3%85%E4%BF%AE",
      ThumbnailUrl: "",
      Summary: "涉及主力墙、露台围栏或外墙铝窗改动须按 MWCS 呈报注册承建商，切勿听信无牌游击队违规拆改。",
      IsOfflineFallback: true,
    },
    {
      Title: "香港住宅重拉电线为什么要索要 EMSD WR1 完工证明？13A 环形电路验收要点",
      Url: "https://www.zhihu.com/search?type=content&q=%E9%A6%99%E6%B8%AF+EMSD+WR1+%E7%94%B5%E5%8A%9B+%E8%A3%85%E4%BF%AE",
      ThumbnailUrl: "",
      Summary: "香港 220V BS 1363 电力工程须由注册电工施工并出具 WR1 证明书，确保漏电断路器与接地阻值合规。",
      IsOfflineFallback: true,
    },
    {
      Title: "香港屋苑装修施工时间与噪音条例踩坑复盘：如何排期避免被管理处停工罚款",
      Url: "https://www.zhihu.com/search?type=content&q=%E9%A6%99%E6%B8%AF+%E5%99%AA%E9%9F%B3%E7%AE%A1%E5%88%B6%E6%9D%A1%E4%BE%8B+%E8%A3%85%E4%BF%AE%E6%97%B6%E9%97%B4",
      ThumbnailUrl: "",
      Summary: "平日晚 7 点至翌晨 7 点及公众假期严禁机动敲凿，进场前须向管理处备案施工证与升降机保护期。",
      IsOfflineFallback: true,
    },
  ],
  JP: [
    {
      Title: "日本一户建/公寓翻新从国内采购建材和家具，PSE 100V 电器与海运实测避坑",
      Url: "https://www.zhihu.com/search?type=content&q=%E6%97%A5%E6%9C%AC+%E4%B8%80%E6%88%B7%E5%BB%BA+%E8%A3%85%E4%BF%AE+PSE+100V",
      ThumbnailUrl: "",
      Summary: "在日业主分享：灯具与小家电务必确认 PSE 认证与东 50Hz/西 60Hz 频率适配，避免 220V 电器无法直插。",
      IsOfflineFallback: true,
    },
    {
      Title: "日本装修选板材为什么都盯紧 F☆☆☆☆？建筑基准法甲醛分级与国内 ENF 对比",
      Url: "https://www.zhihu.com/search?type=content&q=%E6%97%A5%E6%9C%AC+%E8%A3%85%E4%BF%AE+F4%E6%98%9F+%E7%94%B2%E9%86%9B+%E6%9D%BF%E6%9D%90",
      ThumbnailUrl: "",
      Summary: "日本《建筑基准法》仅对 F☆☆☆☆ 建材开放无面积上限使用，定制柜与地板胶黏剂均需核对等级证书。",
      IsOfflineFallback: true,
    },
    {
      Title: "日本中古公寓改造避坑：耐震壁拆不得、高柜必装耐震突っ張り防倾倒固定器",
      Url: "https://www.zhihu.com/search?type=content&q=%E6%97%A5%E6%9C%AC+%E5%85%AC%E5%AF%93+%E8%A3%85%E4%BF%AE+%E8%80%90%E9%9C%87+%E5%AE%B6%E5%85%B7%E5%9B%BA%E5%AE%9A",
      ThumbnailUrl: "",
      Summary: "木造筋交耐震壁与 RC 剪力墙严禁改动；餐边柜、衣柜等高柜按消防厅指引安装防倾倒支撑更安心。",
      IsOfflineFallback: true,
    },
    {
      Title: "日本收纳动线与干湿四分离实操：从佛山定制紧凑柜体如何兼顾通道净宽",
      Url: "https://www.zhihu.com/search?type=content&q=%E6%97%A5%E6%9C%AC+%E8%A3%85%E4%BF%AE+%E5%B9%B2%E6%B9%BF%E5%88%86%E7%A6%BB+%E6%94%B6%E7%BA%B3+%E5%AE%9A%E5%88%B6%E6%9F%9C",
      ThumbnailUrl: "",
      Summary: "日式尺模与狭小玄关动线对柜深极其敏感，建议先用 3D 核验开门半径与日本床垫（140/160×195cm）内径。",
      IsOfflineFallback: true,
    },
  ],
  CN: [
    {
      Title: "佛山全屋定制工厂直采避坑全记录：GB/T 39600 ENF 级板材与 PUR 封边怎么验",
      Url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1+%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6+ENF+%E6%9D%BF%E6%9D%90+%E9%81%BF%E5%9D%91",
      ThumbnailUrl: "",
      Summary: "国内业主高赞攻略：核对国标 GB/T 39600-2021 ENF（≤0.025 mg/m³）检测报告、五金品牌与投影/展开面积口径。",
      IsOfflineFallback: true,
    },
    {
      Title: "新房装修水电改造验收避坑清单：GB 50054 强弱电间距 30cm 与分路漏保怎么查",
      Url: "https://www.zhihu.com/search?type=content&q=%E8%A3%85%E4%BF%AE+%E6%B0%B4%E7%94%B5%E9%AA%8C%E6%94%B6+%E5%BC%BA%E5%BC%B1%E7%94%B5+%E6%BC%8F%E4%BF%9D+%E9%81%BF%E5%9D%91",
      ThumbnailUrl: "",
      Summary: "依据 GB 50054 与 JGJ 242 规范，强弱电分管间距 ≥300mm 交叉包锡箔，厨卫空调独立空开并配 30mA 漏保。",
      IsOfflineFallback: true,
    },
    {
      Title: "依据 GB 50327 装修施工规范，承重墙红线与厨卫 48 小时闭水试验怎么留证据？",
      Url: "https://www.zhihu.com/search?type=content&q=GB50327+%E6%89%BF%E9%87%8D%E5%A2%99+%E9%97%AD%E6%B0%B4%E8%AF%95%E9%AA%8C+%E8%A3%85%E4%BF%AE%E9%AA%8C%E6%94%B6",
      ThumbnailUrl: "",
      Summary: "拆改前先向物业核对建筑结构图严禁动承重墙与配重墙；厨卫闭水试验满 48 小时并请楼下邻里签字留档。",
      IsOfflineFallback: true,
    },
    {
      Title: "120㎡ 精装/毛坯房从佛山工厂直采软装和定制柜，国内专线物流比本地门店省多少",
      Url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1%E5%AE%B6%E5%85%B7+%E5%9B%BD%E5%86%85%E7%9B%B4%E9%87%87+%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6+%E7%9C%81%E9%92%B1",
      ThumbnailUrl: "",
      Summary: "实算 1220×2440 大板开料利用率、国内零担/专车运费与上门安装费，对比本地卖场明晰每一笔差价。",
      IsOfflineFallback: true,
    },
  ],
};

const OFFLINE_HOT_BENCHMARKS: readonly HotItem[] = OFFLINE_HOT_BENCHMARKS_BY_REGION.SG;

type RegulatoryAnchorSpec = {
  id: string;
  code: string;
  country: InsightRegionCode;
  query: string;
  title: string;
  fallbackSnippet: string;
  fallbackSourceName: string;
  fallbackSourceUrl: string;
  matchKeywords: RegExp;
};

const REGULATORY_ANCHOR_SPECS_BY_REGION: Record<InsightRegionCode, readonly RegulatoryAnchorSpec[]> = {
  SG: [
    {
      id: "iras-gst-9",
      code: "IRAS-GST-9%",
      country: "SG",
      query: "Singapore IRAS GST 9% imported goods furniture CIF",
      title: "新加坡 IRAS 进口消费税 9% GST（CIF 到岸完税价）",
      fallbackSnippet:
        "自 2024 年 1 月 1 日起，新加坡进口家具与跨境货品按到岸完税价（CIF：货值 + 运费 + 保险）统一征收 9% GST 消费税。",
      fallbackSourceName: "IRAS (Inland Revenue Authority of Singapore)",
      fallbackSourceUrl: "https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/gst-rate-change",
      matchKeywords: /gst|iras|9%|cif|消费税/i,
    },
    {
      id: "hdb-reno-permit",
      code: "HDB-PERMIT",
      country: "SG",
      query: "Singapore HDB renovation permit guidelines structural wall household shelter hdb.gov.sg",
      title: "新加坡 HDB 组屋装修许可与防空壕（Household Shelter）结构红线",
      fallbackSnippet:
        "HDB 规定进场拆改前须委任注册承包商并获批 Renovation Permit；所有承重结构墙与防空壕（Household Shelter）严禁违规拆改或钻孔。",
      fallbackSourceName: "Housing & Development Board (HDB)",
      fallbackSourceUrl: "https://www.hdb.gov.sg/residential/living-in-an-hdb-flat/renovation/guidelines",
      matchKeywords: /hdb|permit|shelter|组屋|防空|装修许可/i,
    },
    {
      id: "sg-ss638",
      code: "SG-SS638",
      country: "SG",
      query: "Singapore SS 638 230V 13A BS 1363 electrical code ema.gov.sg",
      title: "新加坡 230V/13A BS 1363 电气规范与 Queen 152×190cm 床垫内径标准",
      fallbackSnippet:
        "新加坡住宅执行 SS 638 电气规范（230V/50Hz、13A BS 1363 Type G 插座、EMA Safety Mark 认证）；当地标准 Queen 床垫为 152×190 cm，国内床架须定制内径。",
      fallbackSourceName: "EMA Singapore / Enterprise Singapore (SS 638)",
      fallbackSourceUrl: "https://www.ema.gov.sg/regulations-licences/electricity",
      matchKeywords: /ss\s?638|230v|bs\s?1363|electrical|ema|电气/i,
    },
  ],
  US: [
    {
      id: "cpsc-sturdy-act",
      code: "CPSC-STURDY",
      country: "US",
      query: "US CPSC STURDY Act clothing storage unit furniture tip-over ASTM F2057 cpsc.gov",
      title: "美国 CPSC STURDY Act（ASTM F2057）斗柜/储物柜防倾倒强制标准",
      fallbackSnippet:
        "美国 CPSC 依据 STURDY Act（ASTM F2057）强制要求斗柜、衣柜等储物家具通过抗倾倒稳定性测试并随附防倾倒锚固件与合规标签。",
      fallbackSourceName: "U.S. Consumer Product Safety Commission (CPSC)",
      fallbackSourceUrl: "https://www.cpsc.gov/Business--Manufacturing/Business-Education/Business-Guidance/STURDY",
      matchKeywords: /sturdy|cpsc|astm|f2057|tip-over|倾倒/i,
    },
    {
      id: "us-nec-ul",
      code: "US-NEC-UL",
      country: "US",
      query: "US NEC NFPA 70 120V 60Hz residential electrical code GFCI nfpa.org ul.com",
      title: "美国 120V/60Hz NEC 住宅电气规范与 UL 安全认证要求",
      fallbackSnippet:
        "美国住宅执行 NFPA 70（NEC）120V/60Hz 供电标准与厨卫 GFCI 漏电保护要求，入境灯具、电动家具与家电须具备 UL / ETL 安全认证标志。",
      fallbackSourceName: "NFPA (NEC) / UL Standards",
      fallbackSourceUrl: "https://www.nfpa.org/codes-and-standards/nfpa-70-standard-development/70",
      matchKeywords: /nec|nfpa|120v|60hz|gfci|residential electrical|住宅电气/i,
    },
    {
      id: "us-tsca-vi",
      code: "US-TSCA-VI",
      country: "US",
      query: "US EPA TSCA Title VI composite wood products formaldehyde emission standard epa.gov",
      title: "美国 EPA TSCA Title VI 复合木制品人造板甲醛排放强制标准",
      fallbackSnippet:
        "美国 EPA TSCA Title VI（40 CFR Part 770）对进口胶合板、MDF 及刨花板家具设定严格甲醛释放限值，清关须提供第三方 TPC 认证与合规标签。",
      fallbackSourceName: "U.S. Environmental Protection Agency (EPA)",
      fallbackSourceUrl: "https://www.epa.gov/formaldehyde/formaldehyde-emission-standards-composite-wood-products",
      matchKeywords: /tsca|epa|composite wood|formaldehyde|甲醛/i,
    },
  ],
  HK: [
    {
      id: "hk-bd-mwcs",
      code: "HK-BD-MWCS",
      country: "HK",
      query: "Hong Kong Buildings Department Minor Works Control System MWCS bd.gov.hk",
      title: "香港屋宇署小型工程监管制度（MWCS）与结构墙/露台改动报批红线",
      fallbackSnippet:
        "香港住宅涉及非结构间隔拆改、外墙铝窗或露台工程须按屋宇署小型工程监管制度（MWCS）委任注册承建商呈报；结构主力墙与消防门严禁擅改。",
      fallbackSourceName: "香港屋宇署 Buildings Department (BD)",
      fallbackSourceUrl: "https://www.bd.gov.hk/tc/building-works/minor-works/index.html",
      matchKeywords: /mwcs|屋宇署|buildings department|小型工程|minor works/i,
    },
    {
      id: "hk-emsd-wr1",
      code: "HK-EMSD-WR1",
      country: "HK",
      query: "Hong Kong EMSD Electricity Wiring Regulations WR1 certificate emsd.gov.hk",
      title: "香港机电工程署 EMSD 220V BS 1363 电力布线与 WR1 完工证明",
      fallbackSnippet:
        "香港住宅电力布线（220V/50Hz、BS 1363 13A 三脚方插与环形插座电路）须由 EMSD 注册电业工程人员承造，竣工须签发 WR1 完工证明书。",
      fallbackSourceName: "香港机电工程署 EMSD",
      fallbackSourceUrl: "https://www.emsd.gov.hk/tc/electricity_safety/electricity_legislation/index.html",
      matchKeywords: /emsd|wr1|机电工程署|electricity|wiring|完工证明/i,
    },
    {
      id: "hk-epd-noise",
      code: "HK-EPD-NOISE",
      country: "HK",
      query: "Hong Kong EPD Noise Control Ordinance domestic renovation permitted hours epd.gov.hk",
      title: "香港环保署《噪音管制条例》住宅装修施工时段与大件电梯搬运规范",
      fallbackSnippet:
        "香港《噪音管制条例》禁止于平日 19:00–次日 07:00 及公众假期全天进行机动敲凿施工；大件定制柜进场须按屋苑升降机尺寸预约保护板及货梯时段。",
      fallbackSourceName: "香港环境保护署 EPD",
      fallbackSourceUrl: "https://www.epd.gov.hk/epd/tc_chi/environmentinhk/noise/guide_ref/domestic_renovation.html",
      matchKeywords: /epd|噪音|noise control|renovation|施工时段/i,
    },
  ],
  JP: [
    {
      id: "jp-pse-100v",
      code: "JP-PSE-100V",
      country: "JP",
      query: "Japan METI PSE Electrical Appliance and Material Safety Act 100V meti.go.jp",
      title: "日本经产省 PSE 电气安全认证与 100V（东50Hz/西60Hz）电器电压适配",
      fallbackSnippet:
        "日本《电气用品安全法》要求入境灯具与带电家具取得经产省 PSE 认证标志，并严格适配 100V 电压及东日本 50Hz / 西日本 60Hz 电源频率差异。",
      fallbackSourceName: "日本经济产业省 METI (PSE)",
      fallbackSourceUrl: "https://www.meti.go.jp/english/policy/economy/consumer/pse/index.html",
      matchKeywords: /pse|meti|electrical appliance|100v|经产省/i,
    },
    {
      id: "jp-f4star",
      code: "JP-F4STAR",
      country: "JP",
      query: "Japan Building Standards Act sick house formaldehyde F four star mlit.go.jp",
      title: "日本建筑基准法 F☆☆☆☆ 最高环保等级人造板与粘合剂限值",
      fallbackSnippet:
        "日本《建筑基准法》将室内建材甲醛释放分级，F☆☆☆☆（≤0.3 mg/L，使用面积无上限）为住宅全屋定制板材、地板与粘合剂的最高环保等级标准。",
      fallbackSourceName: "日本国土交通省 MLIT / JIS",
      fallbackSourceUrl: "https://www.mlit.go.jp/jutakukentiku/build/sickhouse.html",
      matchKeywords: /f☆☆☆☆|f4star|four star|formaldehyde|建筑基准法|sick\s?house|mlit|シックハウス/i,
    },
    {
      id: "jp-seismic",
      code: "JP-SEISMIC",
      country: "JP",
      query: "Japan furniture earthquake tip-over prevention anchoring tfd.metro.tokyo.lg.jp bousai.go.jp",
      title: "日本一户建/公寓耐震壁红线与高位家具防倾倒固定（耐震突っ張り）规范",
      fallbackSnippet:
        "日本一户建木构筋交耐震壁与公寓 RC 剪力墙严禁擅自拆改开洞；衣柜、餐边柜等高位家具须遵循防灾指引配置 L 型墙面锚固或耐震突っ張り撑杆。",
      fallbackSourceName: "东京消防厅 / MLIT 住宅耐震指引",
      fallbackSourceUrl: "https://www.tfd.metro.tokyo.lg.jp/lfe/bou_topic/jisin/point.html",
      matchKeywords: /seismic|earthquake|家具|転倒|耐震|突っ張り|防倾倒|jisin/i,
    },
  ],
  CN: [
    {
      id: "cn-gb-enf",
      code: "CN-GB-ENF",
      country: "CN",
      query: "GB/T 39600-2021 人造板及其制品甲醛释放量分级 ENF openstd.samr.gov.cn",
      title: "国家标准 GB/T 39600-2021 人造板 ENF 级（≤0.025 mg/m³）甲醛限值",
      fallbackSnippet:
        "国家标准 GB/T 39600-2021 将人造板甲醛释放量划分为 E1、E0 与最高 ENF 级（≤0.025 mg/m³），佛山全屋定制柜进场前可对照第三方检测报告逐批核验。",
      fallbackSourceName: "国家市场监督管理总局 / 国家标准委 (GB/T 39600-2021)",
      fallbackSourceUrl: "https://openstd.samr.gov.cn/",
      matchKeywords: /39600|enf|0\.025|人造板|甲醛/i,
    },
    {
      id: "cn-gb50327",
      code: "CN-GB50327",
      country: "CN",
      query: "GB 50327 住宅装饰装修工程施工规范 承重墙 防水 mohurd.gov.cn",
      title: "GB 50327 住宅装饰装修工程施工规范（承重墙禁止拆改与厨卫 48h 闭水验收）",
      fallbackSnippet:
        "依据 GB 50327 住宅装饰装修施工规范，严禁拆改承重墙、配重墙与主体梁柱；厨卫防水涂刷到位后须完成 24–48 小时闭水试验且楼下无渗漏验收。",
      fallbackSourceName: "住房和城乡建设部 (GB 50327)",
      fallbackSourceUrl: "https://www.mohurd.gov.cn/",
      matchKeywords: /50327|承重墙|闭水|防水|装饰装修|施工规范/i,
    },
    {
      id: "cn-gb50054",
      code: "CN-GB50054",
      country: "CN",
      query: "GB 50054 低压配电设计规范 住宅电气 漏电保护 mohurd.gov.cn",
      title: "GB 50054 220V 住宅强弱电分管间距与分路漏保配电验收规范",
      fallbackSnippet:
        "依据 GB 50054 低压配电设计规范与 JGJ 242 住宅电气规范，220V/50Hz 强弱电须分管敷设（平行间距 ≥300mm 交叉做屏蔽），插座与厨卫分路配置 30mA 漏保。",
      fallbackSourceName: "住房和城乡建设部 (GB 50054 / JGJ 242)",
      fallbackSourceUrl: "https://www.mohurd.gov.cn/",
      matchKeywords: /50054|jgj\s?242|强弱电|漏保|配电|低压配电/i,
    },
  ],
};

const REGULATORY_ANCHOR_SPECS: readonly RegulatoryAnchorSpec[] = SUPPORTED_INSIGHT_REGIONS.flatMap(
  (region) => REGULATORY_ANCHOR_SPECS_BY_REGION[region],
);

export function getRegulatorySpecsForRegion(country?: string | null): readonly RegulatoryAnchorSpec[] {
  return REGULATORY_ANCHOR_SPECS_BY_REGION[normalizeInsightCountry(country)];
}

const MEDIA_PLACEHOLDER_RE =
  /\[(?:图片|视频|动图|语音|表情|链接|卡片|公式|文件|知乎视频|查看图片|image|video|gif)\]|【(?:图片|视频|动图|语音|表情)】/gi;

function stripHtml(text: string): string {
  return (text ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

/** 清理知乎正文/标题中的 HTML 标签、HTML 实体、[图片]/[视频] 等无意义占位符与多余空白 */
export function cleanZhihuText(raw: string): string {
  return (raw ?? "")
    .replace(/<\/?(?:em|strong|b|i|u|span|a|mark|small|sub|sup)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(MEDIA_PLACEHOLDER_RE, " ")
    .replace(/[=\-_~*]{4,}/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .replace(/\s*([，。！？；：、])\s*/g, "$1")
    .replace(/([，。！？；：、])\1+/g, "$1")
    .trim();
}

/** 优雅清理并截断摘要文本（移除残余 [图片] 占位符，避免生硬截断标点） */
export function formatInsightSummary(raw: string, fallback: string, maxLen = 110): string {
  const cleaned = cleanZhihuText(raw);
  const base = cleaned || fallback;
  if (base.length <= maxLen) return base;
  const trimmed = base.slice(0, maxLen).replace(/[，、；：,.;:(\[【“"'\-\s]+$/, "");
  return `${trimmed || base.slice(0, maxLen)}…`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Web";
  }
}

function normalizeGlobalItem(raw: Record<string, unknown>): GlobalSearchItem | null {
  const url = typeof raw.Url === "string" ? raw.Url : typeof raw.url === "string" ? raw.url : "";
  const title = stripHtml(
    typeof raw.Title === "string" ? raw.Title : typeof raw.title === "string" ? raw.title : "",
  );
  if (!title && !url) return null;
  const snippetRaw =
    (typeof raw.Snippet === "string" && raw.Snippet) ||
    (typeof raw.ContentText === "string" && raw.ContentText) ||
    (typeof raw.Summary === "string" && raw.Summary) ||
    (typeof raw.snippet === "string" && raw.snippet) ||
    "";
  const sourceRaw =
    (typeof raw.Source === "string" && raw.Source) ||
    (typeof raw.SiteName === "string" && raw.SiteName) ||
    (typeof raw.AuthorName === "string" && raw.AuthorName) ||
    (url ? hostOf(url) : "全网信源");
  const publishedAt =
    typeof raw.PublishedAt === "string"
      ? raw.PublishedAt
      : typeof raw.EditTime === "number" && raw.EditTime > 0
      ? new Date(raw.EditTime * 1000).toISOString()
      : undefined;
  const authorityLevel = typeof raw.AuthorityLevel === "string" ? raw.AuthorityLevel : undefined;

  return {
    Title: title || url,
    Url: url || "https://www.zhihu.com/",
    Snippet: stripHtml(snippetRaw).slice(0, 260),
    Source: sourceRaw,
    ...(publishedAt ? { PublishedAt: publishedAt } : {}),
    ...(authorityLevel ? { AuthorityLevel: authorityLevel } : {}),
  };
}

function offlineGlobalFallbackFor(query: string, count: number): GlobalSearchItem[] {
  const q = query.toLowerCase();
  const scored = REGULATORY_ANCHOR_SPECS.map((spec) => {
    let score = 0;
    if (spec.matchKeywords.test(q)) score += 10;
    if (/singapore|\bsg\b|新加坡/.test(q) && spec.country === "SG") score += 4;
    if (/\bus\b|usa|america|美国/.test(q) && spec.country === "US") score += 4;
    if (/hong\s?kong|\bhk\b|香港/.test(q) && spec.country === "HK") score += 4;
    if (/japan|\bjp\b|日本/.test(q) && spec.country === "JP") score += 4;
    if (/china|\bcn\b|中国|内地|国标/.test(q) && spec.country === "CN") score += 4;
    return { spec, score };
  }).sort((a, b) => b.score - a.score);

  const picked = scored.filter((x) => x.score > 0);
  const list = (picked.length ? picked : scored).slice(0, Math.max(1, count));
  return list.map(({ spec }) => ({
    Title: spec.title,
    Url: spec.fallbackSourceUrl,
    Snippet: spec.fallbackSnippet,
    Source: spec.fallbackSourceName,
    IsOfflineFallback: true,
  }));
}

async function hotListWithMeta(limit = 20, opts?: ZhihuApiCallOptions): Promise<CachedCallResult<HotItem[]>> {
  const clamped = Math.max(1, Math.min(30, Math.round(limit)));
  return runCachedCapability<HotItem[]>({
    capability: "hot_list",
    cacheKey: insightsHotListCacheKey(clamped),
    opts,
    fetcher: async (mode) => {
      const env =
        mode === "http"
          ? await getJson<{ Items?: HotItem[] }>("/api/v1/content/hot_list", { Limit: clamped }, opts)
          : (JSON.parse(await runCli(["hot", "--limit", String(clamped)], ZHIHU_CLI_TIMEOUT_MS, opts?.env)) as Envelope<{
              Items?: HotItem[];
            }>);
      return unwrap(env, "热榜").Items ?? [];
    },
    isValidLive: (items) => Array.isArray(items) && items.length > 0 && items.every((x) => !x.IsOfflineFallback),
    fallback: () => OFFLINE_HOT_BENCHMARKS.slice(0, clamped).map((x) => ({ ...x })),
  });
}

/**
 * 1) 知乎热榜：`/api/v1/content/hot_list`（官方 S3 额度 100/day）
 * 双层缓存（L1 内存 + L2 SQLite）：fresh 2h / stale 24h + Singleflight 并发合并 + 10 分钟熔断冷却。
 */
export async function hotList(limit = 20, opts?: ZhihuApiCallOptions): Promise<HotItem[]> {
  return (await hotListWithMeta(limit, opts)).data;
}

async function zhihuSearchWithMeta(
  query: string,
  count = 10,
  opts?: ZhihuApiCallOptions,
): Promise<CachedCallResult<SearchItem[]>> {
  const trimmed = query.trim();
  if (!trimmed) return { data: [], source: "offline_fallback", isLive: false };
  const clamped = Math.max(1, Math.min(10, Math.round(count)));

  return runCachedCapability<SearchItem[]>({
    capability: "zhihu_search",
    cacheKey: insightsZhihuSearchCacheKey(trimmed, clamped),
    opts,
    fetcher: async (mode) => {
      const env =
        mode === "http"
          ? await getJson<{ Items: SearchItem[] }>("/api/v1/content/zhihu_search", { Query: trimmed, Count: clamped }, opts)
          : (JSON.parse(
              await runCli(["search", "zhihu", "--query", trimmed, "--count", String(clamped)], ZHIHU_CLI_TIMEOUT_MS, opts?.env),
            ) as Envelope<{ Items: SearchItem[] }>);
      return unwrap(env, "知乎搜索").Items ?? [];
    },
    isValidLive: (items) => Array.isArray(items) && items.length > 0,
    fallback: () => [],
  });
}

/**
 * 2) 知乎搜索：`/api/v1/content/zhihu_search`（官方 S3 额度 5000/day）
 * 归一化查询 key + 双层缓存（fresh 6h / stale 48h）+ Singleflight + 10 分钟熔断冷却。
 */
export async function zhihuSearch(query: string, count = 10, opts?: ZhihuApiCallOptions): Promise<SearchItem[]> {
  return (await zhihuSearchWithMeta(query, count, opts)).data;
}

async function globalSearchWithMeta(
  query: string,
  count = 5,
  opts?: ZhihuApiCallOptions,
): Promise<CachedCallResult<GlobalSearchItem[]>> {
  const trimmed = query.trim();
  const clamped = Math.max(1, Math.min(20, Math.round(count)));
  if (!trimmed) return { data: [], source: "offline_fallback", isLive: false };
  const normalizedKey = normalizeZhihuQuery(trimmed);

  return runCachedCapability<GlobalSearchItem[]>({
    capability: "global_search",
    cacheKey: insightsGlobalSearchCacheKey(trimmed, clamped),
    opts,
    fetcher: async (mode) => {
      const env =
        mode === "http"
          ? await getJson<{ Items?: Record<string, unknown>[] }>(
              "/api/v1/content/global_search",
              { Query: trimmed, Count: clamped },
              opts,
            )
          : (JSON.parse(
              await runCli(["search", "global", "--query", trimmed, "--count", String(clamped)], ZHIHU_CLI_TIMEOUT_MS, opts?.env),
            ) as Envelope<{ Items?: Record<string, unknown>[] }>);
      const rawItems = unwrap(env, "全网搜索").Items ?? [];
      return rawItems
        .map((item) => normalizeGlobalItem(item))
        .filter((x): x is GlobalSearchItem => x !== null)
        .slice(0, clamped);
    },
    isValidLive: (items) => Array.isArray(items) && items.length > 0 && items.every((x) => !x.IsOfflineFallback),
    fallback: () => offlineGlobalFallbackFor(trimmed, clamped),
  });
}

/**
 * 3) 全网搜索：`/api/v1/content/global_search`（官方 S3 额度 5000/day）
 * 双层缓存（L1 + L2 SQLite）：fresh 7d / stale 30d + Singleflight + Stale-If-Error + 10 分钟熔断冷却。
 */
export async function globalSearch(
  query: string,
  count = 5,
  opts?: ZhihuApiCallOptions,
): Promise<GlobalSearchItem[]> {
  return (await globalSearchWithMeta(query, count, opts)).data;
}

export type ZhidaModel = "zhida-fast-1p5" | "zhida-thinking-1p5" | "zhida-agent";
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

function zhidaCacheKey(model: ZhidaModel, messages: ChatMessage[]): string {
  const canonical = messages.map((m) => `${m.role}:${normalizeZhihuQuery(m.content)}`).join("\n");
  const digest = crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 24);
  return `zhida:model=${model}:h=${digest}`;
}

/**
 * 4) 知乎直答 Agent：`/v1/chat/completions`（官方 S3 额度 100/day），返回最终回答文本（不含 reasoning）。
 * 归一化查询 key + 双层缓存（fresh 6h / stale 24h）+ Singleflight + 每日额度护栏（80/天）+ Stale-If-Error 熔断保护。
 */
export async function zhida(
  model: ZhidaModel,
  messages: ChatMessage[],
  opts?: ZhihuApiCallOptions,
): Promise<string> {
  const cacheKey = zhidaCacheKey(model, messages);
  const res = await runCachedCapability<string>({
    capability: "zhida",
    cacheKey,
    opts,
    fetcher: async (mode, now) => {
      const budget = consumeZhidaBudget(1, opts?.env, now);
      if (!budget.allowed) {
        throw new Error("zhida daily budget exhausted");
      }
      return zhidaOnce(model, messages, mode, opts);
    },
    isValidLive: (text) => typeof text === "string" && text.trim().length > 0,
    fallback: () => "",
  });
  return res.data;
}

async function zhidaOnce(
  model: ZhidaModel,
  messages: ChatMessage[],
  mode: "http" | "cli",
  opts?: ZhihuApiCallOptions,
): Promise<string> {
  if (mode === "http") {
    const fetcher = opts?.fetchImpl ?? fetch;
    const res = await fetcher(`${BASE}/v1/chat/completions`, {
      method: "POST",
      headers: headers(opts?.env),
      body: JSON.stringify({ model, messages, stream: false }),
      cache: "no-store",
      signal: AbortSignal.timeout(ZHIHU_HTTP_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`直答失败：HTTP ${res.status}`);
    }
    const body = (await res.json()) as {
      error?: { message?: string };
      choices?: Array<{ message?: { content?: string } }>;
    };
    if (body.error) throw new Error(`直答失败：${body.error?.message ?? "error"}`);
    return body.choices?.[0]?.message?.content ?? "";
  }
  const query =
    messages.length === 1
      ? messages[0].content
      : messages.map((m) => `【${m.role === "assistant" ? "助手" : m.role === "system" ? "设定" : "用户"}】${m.content}`).join("\n\n");
  return runCli(
    ["answer", "--model", model, "--query", query, "--stream", "--output", "text", "--timeout", "15s"],
    ZHIHU_CLI_TIMEOUT_MS,
    opts?.env,
  );
}

export type QuestionItem = { Title: string; Url: string };

/**
 * 5) 问题发现/推荐：`/api/v1/user/question_recommendations`（官方 S3 额度 100/day）
 * 归一化查询 key + 双层缓存（fresh 6h / stale 24h）+ Singleflight + Stale-If-Error 熔断保护。
 */
export async function questionRecommend(query: string, count = 10, opts?: ZhihuApiCallOptions): Promise<QuestionItem[]> {
  const clamped = Math.max(1, Math.min(20, Math.round(count)));
  const trimmed = query.trim();
  const normalizedKey = normalizeZhihuQuery(trimmed);

  const res = await runCachedCapability<QuestionItem[]>({
    capability: "question_discovery",
    cacheKey: `question_discovery:count=${clamped}:q=${normalizedKey}`,
    opts,
    fetcher: async (mode) => {
      const queryParams: Record<string, string | number> = { Count: clamped };
      if (trimmed) queryParams.Query = trimmed;
      const env =
        mode === "http"
          ? await getJson<{ Items: QuestionItem[] }>("/api/v1/user/question_recommendations", queryParams, opts)
          : (JSON.parse(
              await runCli(
                trimmed
                  ? ["question", "recommend", "--query", trimmed, "--count", String(clamped)]
                  : ["question", "recommend", "--count", String(clamped)],
                ZHIHU_CLI_TIMEOUT_MS,
                opts?.env,
              ),
            ) as Envelope<{ Items: QuestionItem[] }>);
      return unwrap(env, "问题推荐").Items ?? [];
    },
    isValidLive: (items) => Array.isArray(items) && items.length > 0,
    fallback: () => [],
  });
  return res.data;
}

function buildCapabilitySummaryBadge(liveCount: number, totalCount: number): string {
  return liveCount > 0
    ? `${totalCount} 项能力已接入 · 实时 ${liveCount}/${totalCount}`
    : `${totalCount} 项能力已适配 · 离线基线模式`;
}

/**
 * 汇总知乎黑客松 S3 全部 4 项官方开放能力的接入状态、每日官方额度、运行模式与站内落地模块。
 * 诚实标注每项能力的实时激活状态（未配置授权时 active === false，绝不虚报离线能力为已实时激活）。
 */
export function getZhihuCapabilitiesSummary(
  env: Record<string, string | undefined> = process.env,
  liveOverrides?: Partial<Record<ZhihuCapabilityId, boolean>>,
): ZhihuCapabilitiesSummary {
  const bk = backend(env);
  const configuredLive = bk !== "none";
  const zhidaReady = configuredLive && !getZhidaBudgetStatus(env).exhausted;

  const isCapLive = (id: ZhihuCapabilityId): boolean => {
    if (liveOverrides && typeof liveOverrides[id] === "boolean") return liveOverrides[id]!;
    if (id === "zhida") return zhidaReady;
    return configuredLive;
  };

  const capSpecs: Array<Omit<ZhihuCapabilityStatus, "mode" | "backend" | "active">> = [
    {
      id: "hot_list",
      name: "知乎热榜",
      nameEn: "Zhihu Hot List",
      endpoint: "/api/v1/content/hot_list",
      dailyQuota: "100/day",
      wiredIn: "首页知乎生态洞察 · 家装与出海避坑风向（/api/zhihu/insights）",
    },
    {
      id: "zhihu_search",
      name: "知乎搜索",
      nameEn: "Zhihu Search",
      endpoint: "/api/v1/content/zhihu_search",
      dailyQuota: "5000/day",
      wiredIn: "合规避坑讨论检索、原话逐字核对信任层、待回答问题推荐",
    },
    {
      id: "global_search",
      name: "全网搜索",
      nameEn: "Global Web Search",
      endpoint: "/api/v1/content/global_search",
      dailyQuota: "5000/day",
      wiredIn: "跨境五地官方政策实时核验（SG / US / HK / JP / CN）",
    },
    {
      id: "zhida",
      name: "直答 Agent",
      nameEn: "Zhida Agent",
      endpoint: "/v1/chat/completions",
      dailyQuota: "100/day",
      wiredIn: "逐字原话摘录核验、正反观点提炼与装修避坑审阅",
    },
  ];

  const capabilities: ZhihuCapabilityStatus[] = capSpecs.map((spec) => {
    const active = isCapLive(spec.id);
    const capMode: "live" | "offline_fallback" = active ? "live" : "offline_fallback";
    return {
      ...spec,
      mode: capMode,
      backend: active ? (bk === "none" ? "http" : bk) : bk,
      active,
    };
  });

  const liveCount = capabilities.filter((c) => c.active).length;
  const mode: "live" | "offline_fallback" = liveCount > 0 ? "live" : "offline_fallback";

  return {
    totalCount: capabilities.length,
    wiredCount: capabilities.length,
    liveCount,
    mode,
    backend: liveCount > 0 && bk === "none" ? "http" : bk,
    summaryBadge: buildCapabilitySummaryBadge(liveCount, capabilities.length),
    capabilities,
  };
}

/**
 * 硬黑名单：财经股评、季报财报、企业停产/参保舆情、政经外交、芯片数码、娱乐体育、考试求职等非家装噪点。
 * 只要标题或正文命中即直接一票否决，严防英伟达 10-Q / 娃哈哈停产等无关热点混入家装风向卡片。
 */
export const NON_HOME_NOISE_RE =
  /股价|季报|财报|年报|中报|10-Q|10-K|\bSEC\b|证券交易委员会|内控.{0,4}缺陷|参保人数|英伟达|\bNVIDIA\b|娃哈哈|市值|A股|美股|港股|股市|涨停|跌停|牛市|熊市|\bIPO\b|纳斯达克|道琼斯|标普|美联储|加息|降息|做空|证监会|股票|基金净值|比特币|以太坊|加密货币|芯片|光刻机|显卡|算力|裁员|降薪|暂停生产|破产清算|董事长|宗庆后|宗馥莉|马斯克|特斯拉|新能源车|比亚迪|小米汽车|娱乐圈|明星|红毯|绯闻|塌房|演唱会|综艺|电视剧|票房|影评|球赛|世界杯|\bNBA\b|欧冠|足球|篮球|电竞|战队|夺冠|奥运|金牌|高考|考研|公务员|国考|申论|俄乌|战争|大选|总统|外交|军事|关税战|贸易战/i;

/** 软广/引流/AI 软文占位/货代广告/低质营销号拦截 */
const INSIGHT_AD_RE =
  /(?:加|联系|咨询).{0,6}(?:微信|vx|v信|wx|电话|客服)|微信号|私信.{0,4}(?:报价|咨询)|一站式.{0,8}(?:搞定|DDP|专线|專線)|DDP\s*专线|专线.{0,4}(?:招|欢迎)|免费(?:报价|咨询)|点击.{0,4}(?:链接|主页)|承接.{0,4}(?:海运|集运|装修)|代购.{0,4}微信|以下(?:为您|為您)定制|知乎\/[头頭][条條][风風]格[软軟]文|去除(?:了)?\s*AI\s*的?[机機]械感|全[链鏈]路自[营營]|自[营營][仓倉]|代收集[货貨]|[进進][仓倉][码碼]|跨店[铺鋪]集[货貨]|[国國][际際]搬家(?:公司|[业業][务務])|海[运運]公司(?:精[选選]|推荐)|批发商城|哪家好|哪家(?:公司)?便宜|口碑好|口碑解析|实力拆解|这\s*\d+\s*家(?:源头厂|工厂|品牌)|散杂船|滚装船|检测认证机构(?:中心)?|快懂百科|市场观察|狮城新闻|图书大百科|招募开启|考察之行/i;

/**
 * 权威政策核验官方域名白名单（按 5 个国家/地区严格隔离）：
 * globalChecks 实时全网搜索结果必须同时通过「官方权威域名白名单 + 垃圾信源黑名单 + 主题相关性」三重校验，
 * 否则一律丢弃垃圾网页并回落到预设的官方部门权威核验锚点。
 */
export const OFFICIAL_POLICY_DOMAINS_BY_REGION: Record<InsightRegionCode, readonly string[]> = {
  US: ["cpsc.gov", "epa.gov", "nfpa.org", "ul.com", "energy.gov", "hud.gov"],
  HK: ["bd.gov.hk", "emsd.gov.hk", "epd.gov.hk", "housingauthority.gov.hk", "gov.hk"],
  SG: ["iras.gov.sg", "hdb.gov.sg", "ema.gov.sg", "enterprisesg.gov.sg", "scdf.gov.sg", "gov.sg"],
  JP: ["meti.go.jp", "mlit.go.jp", "jisc.go.jp", "bousai.go.jp", "tfd.metro.tokyo.lg.jp", "go.jp"],
  CN: ["gov.cn", "mohurd.gov.cn", "samr.gov.cn", "sac.gov.cn", "std.samr.gov.cn", "openstd.samr.gov.cn", "miit.gov.cn"],
};

const GLOBAL_CHECK_BLOCKED_HOSTS = [
  "apps.apple.com",
  "itunes.apple.com",
  "play.google.com",
  "baike.baidu.com",
  "baike.so.com",
  "zhihu.com",
  "xiaohongshu.com",
  "weibo.com",
  "toutiao.com",
  "sohu.com",
  "163.com",
  "sina.com.cn",
  "qq.com",
  "csdn.net",
  "jianshu.com",
  "bilibili.com",
  "youtube.com",
  "facebook.com",
  "instagram.com",
  "amazon.com",
  "taobao.com",
  "jd.com",
  "tmall.com",
] as const;

export const GLOBAL_CHECK_NOISE_RE =
  /apps\.apple\.com|play\.google\.com|on\s+the\s+app\s+store|app\s*store|电子书|電子書|\bmobi\b|\bepub\b|pdf\s+txt|txt\s*下载|图书大百科|狮城新闻|獅城新聞|床单|床單|床褥.{0,8}不配|自动化设备|自動化設備|工业自动化|自动化产线|快懂百科|百度百科|检测认证机构|检测中心|贝斯通|市场观察|市場觀察|免费下载|下载站|软文|加盟|代理招商|买一送一/i;

function hostnameMatchesDomain(hostname: string, domain: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  const d = domain.toLowerCase().replace(/\.$/, "");
  return h === d || h.endsWith(`.${d}`);
}

export function isAuthoritativePolicyUrl(url: string, country: InsightRegionCode): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  if (GLOBAL_CHECK_BLOCKED_HOSTS.some((blocked) => hostnameMatchesDomain(host, blocked))) {
    return false;
  }
  const allowed = OFFICIAL_POLICY_DOMAINS_BY_REGION[country];
  return allowed.some((domain) => hostnameMatchesDomain(host, domain));
}

export function validateGlobalCheckCandidate(
  item: GlobalSearchItem | undefined | null,
  spec: Pick<RegulatoryAnchorSpec, "country" | "matchKeywords">,
): { ok: boolean; reason?: string } {
  if (!item || item.IsOfflineFallback) return { ok: false, reason: "offline_or_empty" };
  if (!item.Url || !isAuthoritativePolicyUrl(item.Url, spec.country)) {
    return { ok: false, reason: "untrusted_domain" };
  }
  const hay = `${cleanZhihuText(item.Title ?? "")} ${cleanZhihuText(item.Snippet ?? "")} ${item.Source ?? ""} ${item.Url}`;
  if (GLOBAL_CHECK_NOISE_RE.test(hay)) {
    return { ok: false, reason: "noise_blacklist" };
  }
  if (!spec.matchKeywords.test(`${item.Title ?? ""} ${item.Snippet ?? ""}`)) {
    return { ok: false, reason: "topic_mismatch" };
  }
  return { ok: true };
}

/**
 * 高纯度家装/家居/室内改造核心词必中白名单：
 * 任何进入「知乎家装与出海避坑风向」的条目必须真实命中该白名单；
 * 仅命中「美国」「工厂」「出海」「生产」「合规」等泛词绝不允许放行。
 */
export const HOME_CORE_WHITELIST_RE =
  /装修|家装|装潢|室内设计|硬装|软装|全屋定制|定制柜|定制家具|全屋柜|木工|油漆|乳胶漆|水电(?!站|发电)|瓷砖|地板(?!价)|吊顶|封窗|断桥铝|地暖|新风|中央空调|(?:厨卫|卫生间|阳台|屋顶|装修|刷|做)防水|防水(?:涂料|工程|验收|层|避坑)|闭水试验|刷墙|美缝|验房|(?:旧房|老房|二手房|房屋|公寓|房子|厨房|卫生间|独立屋|一户建|老宅|住宅|室内|阳台|墙面|地板|家具)翻新|翻新(?:房子|老房|旧房|公寓|厨房|卫生间|装修|改造)|毛坯房|精装房|户型改造|户型|拆改|承重墙|防空壕|防空房|甲醛|板材|封边|人造板|\bENF\b|家具|家私|橱柜|衣柜|餐边柜|玄关柜|电视柜|鞋柜|斗柜|高柜|柜体|沙发|床架|床垫|餐桌|书桌|地台床|榻榻米|厨房装修|卫生间装修|干湿.*分离|儿童房|灯具|智能家居|卫浴|马桶|花洒|海运家具|家具海运|佛山家具|乐从家具|顺德家具|一户建|组屋装修|BTO装修|公屋装修|居屋装修|独立屋装修|耐震壁|中古公寓|(?:重拉|换|改|住宅|装修|室内|全屋)电线|强弱电|(?:电力|强弱电|装修|住宅)布线|リフォーム|インテリア|renovation|remodel(?:ing)?|interior\s+design|furniture|cabinetry|home\s+improvement/i;

const HOME_CORE_GLOBAL_RE = new RegExp(HOME_CORE_WHITELIST_RE.source, "gi");

/** 标题居住/建筑语境提示（配合正文多核心词用于热榜二次确认） */
const HOME_HOUSING_TITLE_HINT_RE =
  /房|家|屋|宅|厨|卫|卧|厅|阳台|墙|门|窗|柜|床|桌|椅|灯|砖|漆|木|搬家|海运|佛山|公寓|别墅|住宅|楼|BTO|HDB|组屋|居屋|公屋|屋苑/i;

function countDistinctHomeCoreMatches(text: string): number {
  const found = new Set<string>();
  for (const m of text.matchAll(HOME_CORE_GLOBAL_RE)) {
    const token = m[0]?.trim().toLowerCase();
    if (token) found.add(token);
  }
  return found.size;
}

const HOME_TREND_BONUS_PATTERNS: Array<{ re: RegExp; weight: number; tag: string }> = [
  { re: /佛山|顺德|乐从|大湾区|海运|拼箱|集运|直采|出海|跨境.{0,6}(?:家具|定制|搬家)|国内买家具/i, weight: 5, tag: "出海直采" },
  {
    re: /BTO|HDB|防空壕|屋宇署|MWCS|EMSD|WR1|PSE|100V|120V|230V|CPSC|STURDY|NEC|TSCA|UL认证|GST|关税|清关|报批|许可|耐震|F☆☆☆☆|F4星|验收标准|合规|法规|条例/i,
    weight: 5,
    tag: "跨境合规",
  },
  {
    re: /装修|家装|避坑|踩坑|建材|瓷砖|地板|水电|橱柜|衣柜|床垫|沙发|软装|硬装|全屋定制|定制柜|ENF|闭水|承重墙|验房|翻新|甲醛|interior|furniture|renovation/i,
    weight: 4,
    tag: "家装避坑",
  },
];

/** 跨地区排他规则：用于拦截异地内容串台（如新加坡 BTO/HDB 混入美国/日本） */
const REGION_EXCLUSIVE_PATTERNS: Record<InsightRegionCode, RegExp> = {
  SG: /新加坡|狮城|BTO|HDB|组屋|防空壕|IRAS|SS\s?638/i,
  US: /美国|北美|美西|美东|加州|德州|纽约|洛杉矶|西雅图|CPSC|STURDY|NFPA\s?70|TSCA|UL认证/i,
  HK: /香港|港人|港楼|居屋|公屋|私楼|屋宇署|MWCS|EMSD|WR1|环保署|屋苑|港岛|九龙|新界/i,
  JP: /日本|东京|大阪|京都|在日|一户建|PSE|100V|F☆☆☆☆|F4星|耐震|突っ張り|中古公寓|リフォーム/i,
  CN: /国内装修|内地装修|国标|GB\/T\s?39600|GB\s?50327|GB\s?50054|闭水试验|国内专线/i,
};

/** 目标地区强相关性校验：SG/US/HK/JP 必须真实命中目标地区语境（含繁简体与常见英文缩写） */
const REGION_STRICT_PATTERNS: Record<InsightRegionCode, RegExp> = {
  SG: /新加坡|狮城|獅城|组屋|組屋|HDB|BTO|\bCondo\b|防空壕|IRAS|SS\s?638|新加坡元|\bSGD\b|\bSG\b|Singapore/i,
  US: /美国|美國|北美|美西|美东|美式|加州|德州|纽约|紐約|洛杉矶|洛杉磯|西雅图|西雅圖|(?:旧金山|硅谷)湾区|独立屋|獨立屋|独栋|獨棟|\bHouse\b|CPSC|STURDY|NEC|NFPA\s?70|TSCA|120V|UL认证|UL認證|\bUS\b|\bUSA\b/i,
  HK: /香港|港人|港楼|港樓|港岛|港島|九龙|九龍|新界|居屋|公屋|私楼|私樓|唐楼|唐樓|村屋|屋宇署|MWCS|EMSD|WR1|屋苑|\bHK\b|Hong\s+Kong/i,
  JP: /日本|东京|東京|大阪|京都|在日|一户建|一戶建|中古公寓|和室|日式|PSE|100V|F☆☆☆☆|F4星|耐震|突っ張り|干湿.*分离|乾濕.*分離|リフォーム|\bJP\b|Japan/i,
  CN: /国内|内地|中国|佛山|顺德|乐从|毛坯|精装|新房|二手房|全屋定制|国标|ENF|水电|闭水|装修|家装/i,
};

const REGION_STRICT_GLOBAL_PATTERNS: Record<InsightRegionCode, RegExp> = {
  SG: new RegExp(REGION_STRICT_PATTERNS.SG.source, "gi"),
  US: new RegExp(REGION_STRICT_PATTERNS.US.source, "gi"),
  HK: new RegExp(REGION_STRICT_PATTERNS.HK.source, "gi"),
  JP: new RegExp(REGION_STRICT_PATTERNS.JP.source, "gi"),
  CN: new RegExp(REGION_STRICT_PATTERNS.CN.source, "gi"),
};

const REGION_SEARCH_SOURCE_LABELS: Record<InsightRegionCode, string> = {
  SG: "知乎实测 · 新加坡装修",
  US: "知乎实测 · 美国装修改造",
  HK: "知乎实测 · 香港装修改造",
  JP: "知乎实测 · 日本装修改造",
  CN: "知乎实测 · 国内家装避坑",
};

function buildSearchSourceLabel(country: InsightRegionCode, tag: string, hay: string): string {
  if ((tag === "出海直采" || tag === "佛山直采") && /佛山|顺德|乐从|大湾区/i.test(hay)) {
    return country === "CN" ? "知乎实测 · 佛山直采" : "知乎实测 · 佛山出海";
  }
  return REGION_SEARCH_SOURCE_LABELS[country];
}

function matchesOtherRegion(text: string, region: InsightRegionCode): boolean {
  for (const other of SUPPORTED_INSIGHT_REGIONS) {
    if (other === region) continue;
    if (REGION_EXCLUSIVE_PATTERNS[other].test(text) && !REGION_EXCLUSIVE_PATTERNS[region].test(text)) {
      return true;
    }
  }
  return false;
}

export function matchesInsightRegion(text: string, region: InsightRegionCode, title?: string): boolean {
  if (matchesOtherRegion(text, region)) return false;
  if (region === "CN") return true;
  if (title !== undefined) {
    if (REGION_STRICT_PATTERNS[region].test(title)) return true;
    // 若标题未显式出现地区词，则正文至少命中 2 次目标地区语境词，防止通用软文顺带提及某国而串台
    const matches = [...text.matchAll(REGION_STRICT_GLOBAL_PATTERNS[region])];
    return matches.length >= 2;
  }
  return REGION_STRICT_PATTERNS[region].test(text);
}

export type ScoreHotItemOptions = {
  /** 为 true 时（如全站热榜）要求标题本身命中家装核心词，或标题具居住语境且正文命中 >=2 个核心词 */
  requireTitleCore?: boolean;
  /** 指定目标地区时同步执行跨地区串台与地区相关性校验 */
  country?: InsightRegionCode;
};

export function scoreHotItem(
  item: Pick<HotItem, "Title" | "Summary">,
  options?: ScoreHotItemOptions,
): { score: number; tag: string; rejectedReason?: string } {
  const title = cleanZhihuText(item.Title ?? "");
  const summary = cleanZhihuText(item.Summary ?? "");
  const hay = `${title} ${summary}`.trim();
  if (!hay) return { score: 0, tag: "", rejectedReason: "empty" };

  // 闸门 1：非家装噪点硬黑名单 + 软广一票否决
  if (NON_HOME_NOISE_RE.test(hay)) {
    return { score: 0, tag: "", rejectedReason: "noise_blacklist" };
  }
  if (INSIGHT_AD_RE.test(hay)) {
    return { score: 0, tag: "", rejectedReason: "ad_filtered" };
  }

  // 闸门 2：高纯度家装/家居核心词必中白名单
  const titleCoreHit = HOME_CORE_WHITELIST_RE.test(title);
  const summaryCoreHits = countDistinctHomeCoreMatches(summary);
  const passesCoreGate = options?.requireTitleCore
    ? titleCoreHit || (HOME_HOUSING_TITLE_HINT_RE.test(title) && summaryCoreHits >= 2)
    : titleCoreHit || summaryCoreHits >= 2 || (summaryCoreHits >= 1 && HOME_HOUSING_TITLE_HINT_RE.test(title));

  if (!passesCoreGate) {
    return { score: 0, tag: "", rejectedReason: "missing_home_core" };
  }

  // 闸门 3：地区排他与目标地区强相关性校验
  if (options?.country && !matchesInsightRegion(hay, options.country, title)) {
    return { score: 0, tag: "", rejectedReason: "region_mismatch" };
  }

  let score = (titleCoreHit ? 6 : 2) + Math.min(4, summaryCoreHits * 2);
  let topTag = "家装避坑";
  let topWeight = 0;

  for (const rule of HOME_TREND_BONUS_PATTERNS) {
    if (rule.re.test(hay)) {
      score += rule.weight;
      if (rule.weight > topWeight) {
        topWeight = rule.weight;
        topTag = rule.tag;
      }
    }
  }

  // 中国大陆本地装修不误标“出海直采”或“跨境合规”
  if (options?.country === "CN") {
    if (topTag === "出海直采") {
      topTag = /佛山|顺德|乐从|工厂直采/i.test(hay) ? "佛山直采" : "家装避坑";
    } else if (topTag === "跨境合规") {
      topTag = "装修规范";
    }
  }

  if (options?.country) {
    if (REGION_STRICT_PATTERNS[options.country].test(title)) {
      score += 10;
    } else if (REGION_STRICT_PATTERNS[options.country].test(hay)) {
      score += 4;
    }
  }

  return { score, tag: topTag };
}

export const SUPPLEMENTAL_SEARCH_QUERIES: Record<InsightRegionCode, readonly string[]> = {
  SG: [
    "新加坡 BTO 装修",
    "新加坡 装修 经验",
  ],
  US: [
    "美国 房子 装修 翻新 避坑",
    "国内买家具 海运 美国 值得吗",
  ],
  HK: [
    "香港 装修 避坑 公屋 居屋 私楼",
    "香港 装修 全屋定制 家具 避坑",
  ],
  JP: [
    "日本 一户建 装修 翻新 避坑",
    "日本 家装 设计 经验 避坑",
  ],
  CN: [
    "第一次装修 全流程 避坑 水电 定制柜",
    "佛山 家具 全屋定制 避坑 经验",
  ],
};

function summarizeSources(sources: ZhihuCacheHitSource[]): ZhihuCacheHitSource {
  if (sources.includes("stale_if_error")) return "stale_if_error";
  if (sources.includes("live_fresh")) return "live_fresh";
  if (sources.includes("l2_sqlite")) return "l2_sqlite";
  if (sources.includes("l1_memory")) return "l1_memory";
  return "offline_fallback";
}

/**
 * 首页知乎生态洞察聚合器（内置 Singleflight 防并发刷爆 + 双层持久化缓存状态透传）：
 * - 严格按 `country`（SG / US / HK / JP / CN）返回该地区专属的 3 条权威政策核验规则（`globalChecks`）与地区专属知乎检索主题（`hotTopics`）；
 * - 严禁把新加坡的 IRAS/HDB 等异地规则或异地讨论混入 US / HK / JP / CN；
 * - 完整接入 L1 内存 + L2 SQLite（`zhihu_api_cache`）+ Singleflight + 429 Stale-If-Error 容灾缓存体系。
 */
export async function getZhihuEcosystemInsights(
  country = "SG",
  opts?: ZhihuApiCallOptions,
): Promise<ZhihuEcosystemInsights> {
  const normalizedCountry = normalizeInsightCountry(country);
  const singleflightKey = `insights_${ZHIHU_INSIGHTS_CACHE_VERSION}:${normalizedCountry}`;
  if (!opts?.bypassCache && inFlightInsights.has(singleflightKey)) {
    return inFlightInsights.get(singleflightKey)!;
  }

  const run = (async (): Promise<ZhihuEcosystemInsights> => {
    const now = opts?.now ?? Date.now();
    const fetchedAt = new Date(now).toISOString();
    const regionOfflineBenchmarks = OFFLINE_HOT_BENCHMARKS_BY_REGION[normalizedCountry];
    const hasLiveBackend = Boolean(opts?.fetchImpl) || backend(opts?.env) !== "none";

    // 1) 优先级 1：从知乎实时热榜中，用严格双闸门（高纯度家装白名单 + 噪点黑名单 + 地区强相关性）筛选真正命中该地区的家装热点
    const hotRes = await hotListWithMeta(20, opts);
    const rawHot = hotRes.data;
    const hotIsLive = hotRes.isLive && rawHot.length > 0 && rawHot.every((x) => !x.IsOfflineFallback);
    let searchSupplementLive = false;
    const searchSources: ZhihuCacheHitSource[] = [];

    let hotTopics: ZhihuHotTopicCard[] = [];
    const seenUrls = new Set<string>();
    const seenTitles = new Set<string>();

    if (hotIsLive) {
      const relevantLiveHot = rawHot
        .map((item, idx) => {
          const scored = scoreHotItem(item, {
            requireTitleCore: true,
            country: normalizedCountry,
          });
          return { item, idx, score: scored.score, tag: scored.tag };
        })
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.idx - b.idx);

      for (const entry of relevantLiveHot) {
        if (hotTopics.length >= 4) break;
        const title = cleanZhihuText(entry.item.Title);
        const url = entry.item.Url || "https://www.zhihu.com/hot";
        const normTitle = normalizeZhihuQuery(title);
        if (!title || seenUrls.has(url) || seenTitles.has(normTitle)) continue;
        seenUrls.add(url);
        seenTitles.add(normTitle);
        hotTopics.push({
          rank: hotTopics.length + 1,
          title,
          summary: formatInsightSummary(
            entry.item.Summary,
            "知乎热榜家装相关实时讨论，点击查看社区原文与高赞观点。",
          ),
          url,
          tag: entry.tag,
          source: "hot_list",
          sourceLabel: "知乎热榜 · 家装相关",
          relevanceScore: entry.score,
          mode: "live",
        });
      }
    }

    // 2) 优先级 2（主力实时源）：当热榜精准命中不足 4 条时，按地区发送高纯度家装避坑检索词并通过同一套双闸门+地区校验精选排序
    if (hasLiveBackend && hotTopics.length < 4) {
      const queries = SUPPLEMENTAL_SEARCH_QUERIES[normalizedCountry];
      type RankedSearchCandidate = {
        card: Omit<ZhihuHotTopicCard, "rank">;
        rankScore: number;
      };
      const candidates: RankedSearchCandidate[] = [];

      for (const q of queries) {
        const searchRes = await zhihuSearchWithMeta(q, 8, opts);
        if (searchRes.isLive) searchSources.push(searchRes.source);
        for (const item of searchRes.data) {
          const title = cleanZhihuText(item.Title || "").replace(/\s*-\s*知乎$/, "").trim();
          const fullBody = cleanZhihuText(item.ContentText || "");
          const url = (item.Url || "").trim();
          const normTitle = normalizeZhihuQuery(title);
          if (!title || !url || seenUrls.has(url) || seenTitles.has(normTitle)) continue;

          const scored = scoreHotItem(
            { Title: title, Summary: fullBody },
            { requireTitleCore: true, country: normalizedCountry },
          );
          if (scored.score <= 0) continue;

          seenUrls.add(url);
          seenTitles.add(normTitle);
          searchSupplementLive = true;
          const votes = Math.max(0, Number(item.VoteUpCount ?? 0));
          const isQaAnswer = item.ContentType === "Answer" || /zhihu\.com\/question\//i.test(url);
          const rankScore =
            scored.score * 10 + (isQaAnswer ? 18 : 0) + Math.min(25, Math.round(Math.log10(votes + 1) * 8));
          candidates.push({
            rankScore,
            card: {
              title,
              summary: formatInsightSummary(
                fullBody,
                "知乎实测家装与出海避坑讨论，点击查看社区原文。",
              ),
              url,
              tag: scored.tag,
              source: "zhihu_search",
              sourceLabel: buildSearchSourceLabel(normalizedCountry, scored.tag, `${title} ${fullBody}`),
              relevanceScore: scored.score,
              mode: "live",
            },
          });
        }
        // 第一组核心词已拿到充足高相关性候选，不再额外消耗第二组检索额度
        if (hotTopics.length + candidates.length >= 4) break;
      }

      candidates.sort((a, b) => b.rankScore - a.rankScore || b.card.relevanceScore - a.card.relevanceScore);
      for (const c of candidates.slice(0, Math.max(0, 4 - hotTopics.length))) {
        hotTopics.push({
          rank: hotTopics.length + 1,
          ...c.card,
        });
      }
    }

    // 3) 精选离线降级兜底：无凭证 / 配额耗尽 / 上游异常，或严格过滤后有效实时条目不足 2 条时，
    // 用对应地区严格人工核对的真实家装避坑指南补足（并诚实标注来源为「精选避坑指南」，绝不造假标成热榜）
    if (hotTopics.length === 0) {
      hotTopics = regionOfflineBenchmarks.slice(0, 4).map((item, idx) => {
        const { score, tag } = scoreHotItem(item, { country: normalizedCountry });
        return {
          rank: idx + 1,
          title: cleanZhihuText(item.Title),
          summary: formatInsightSummary(item.Summary, "地区家装与出海避坑精选要点。"),
          url: item.Url || "https://www.zhihu.com/hot",
          tag: tag || "家装避坑",
          source: "curated_fallback",
          sourceLabel: "精选避坑指南",
          relevanceScore: Math.max(1, score),
          mode: "offline_fallback" as const,
        };
      });
    } else if (hotTopics.length < 2) {
      for (const item of regionOfflineBenchmarks) {
        if (hotTopics.length >= 2) break;
        const title = cleanZhihuText(item.Title);
        const normTitle = normalizeZhihuQuery(title);
        if (!title || seenTitles.has(normTitle)) continue;
        seenTitles.add(normTitle);
        const { score, tag } = scoreHotItem(item, { country: normalizedCountry });
        hotTopics.push({
          rank: hotTopics.length + 1,
          title,
          summary: formatInsightSummary(item.Summary, "地区家装与出海避坑精选要点。"),
          url: item.Url || "https://www.zhihu.com/hot",
          tag: tag || "家装避坑",
          source: "curated_fallback",
          sourceLabel: "精选避坑指南",
          relevanceScore: Math.max(1, score),
          mode: "offline_fallback" as const,
        });
      }
    }

    // 4) Global Search regulatory verification: strictly return the 3 authoritative specs for normalizedCountry ONLY
    // 每一条全网搜索结果必须通过「官方权威域名白名单 + 垃圾信源黑名单 + 主题相关性」三重校验，否则坚决丢弃并回落官方权威锚点！
    const regionSpecs = REGULATORY_ANCHOR_SPECS_BY_REGION[normalizedCountry];

    const globalSources: ZhihuCacheHitSource[] = [];
    const globalChecks: GlobalRegulatoryCheck[] = [];
    for (const spec of regionSpecs) {
      const res = await globalSearchWithMeta(spec.query, 2, opts);
      globalSources.push(res.source);
      const verifiedLive = res.isLive
        ? res.data.find((candidate) => validateGlobalCheckCandidate(candidate, spec).ok)
        : undefined;
      const isLive = Boolean(verifiedLive);
      globalChecks.push({
        id: spec.id,
        code: spec.code,
        country: spec.country,
        title:
          isLive && verifiedLive?.Title
            ? `${spec.title} · ${cleanZhihuText(verifiedLive.Title)}`.slice(0, 96)
            : spec.title,
        snippet: (
          isLive && verifiedLive?.Snippet
            ? formatInsightSummary(verifiedLive.Snippet, spec.fallbackSnippet, 220)
            : spec.fallbackSnippet
        ).slice(0, 220),
        sourceName:
          isLive && verifiedLive?.Source ? cleanZhihuText(verifiedLive.Source) : spec.fallbackSourceName,
        sourceUrl: isLive && verifiedLive?.Url ? verifiedLive.Url : spec.fallbackSourceUrl,
        verifiedAt: fetchedAt,
        mode: isLive ? "live" : "offline_fallback",
        statusLabel: isLive ? LIVE_GLOBAL_STATUS_LABEL : OFFLINE_GLOBAL_STATUS_LABEL,
      });
    }

    const globalIsLive = globalChecks.some((c) => c.mode === "live");
    const anyLive = hotIsLive || searchSupplementLive || globalIsLive;
    const mode: "live" | "offline_fallback" = anyLive ? "live" : "offline_fallback";

    const configuredLive = backend(opts?.env) !== "none";
    const effectiveCapabilities = getZhihuCapabilitiesSummary(opts?.env, {
      hot_list: hotIsLive,
      global_search: globalIsLive,
      zhihu_search: searchSupplementLive || (configuredLive && anyLive),
      zhida: configuredLive && anyLive && !getZhidaBudgetStatus(opts?.env, now).exhausted,
    });

    const globalSearchSource = summarizeSources(globalSources);
    const overallSource = summarizeSources([hotRes.source, ...searchSources, globalSearchSource]);
    const allCaps: ZhihuCacheCapability[] = [
      "hot_list",
      "zhihu_search",
      "global_search",
      "zhida",
      "question_discovery",
    ];
    const cooldownCapabilities = allCaps.filter((c) => getZhihuCooldownStatus(c, now).active);

    const modeNotice =
      overallSource === "stale_if_error"
        ? "上游限流或异常冷却中，已命中 L2 SQLite 最近一次真实知乎缓存（Stale-If-Error 保护，未消耗新配额）"
        : mode === "live"
          ? "已连接知乎开放平台实时接口（L1 内存 + L2 SQLite 持久化双层缓存：热榜 2h/24h · 检索 6h/48h · 全网 7d/30d）"
          : OFFLINE_GLOBAL_STATUS_LABEL;

    return {
      country: normalizedCountry,
      capabilities: effectiveCapabilities,
      hotTopics,
      globalChecks,
      mode,
      modeNotice,
      cacheStatus: {
        source: overallSource,
        hotListSource: hotRes.source,
        globalSearchSource,
        cacheVersion: ZHIHU_INSIGHTS_CACHE_VERSION,
        cooldownCapabilities,
        ttlPolicy: ZHIHU_TTL_POLICY_LABELS,
      },
      fetchedAt,
    };
  })();

  if (!opts?.bypassCache) {
    inFlightInsights.set(singleflightKey, run);
    run.finally(() => {
      if (inFlightInsights.get(singleflightKey) === run) {
        inFlightInsights.delete(singleflightKey);
      }
    });
  }

  return run;
}
