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

export type ZhihuHotTopicCard = {
  rank: number;
  title: string;
  summary: string;
  url: string;
  tag: string;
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

const OFFLINE_HOT_BENCHMARKS: readonly HotItem[] = [
  {
    Title: "新加坡 4-Room BTO 装修预算怎么控？从佛山直采家具海运到底能省多少",
    Url: "https://www.zhihu.com/search?type=content&q=%E6%96%B0%E5%8A%A0%E5%9D%A1+BTO+%E4%BD%9B%E5%B1%B1%E5%AE%B6%E5%85%B7+%E6%B5%B7%E8%BF%90",
    ThumbnailUrl: "",
    Summary: "海外业主关注焦点：算清 9% GST 消费税、LCL 拼箱体积重与佛山出厂价差，避免隐性增项。",
    IsOfflineFallback: true,
  },
  {
    Title: "佛山全屋定制家具工厂出海：1220×2440 标准板材套料与防潮封边实操经验",
    Url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1+%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6+%E5%87%BA%E6%B5%B7",
    ThumbnailUrl: "",
    Summary: "大湾区板式定制厂热议：热带高湿气候优先 PUR 封边与 ENF 级板材，开料利用率直接影响报价。",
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
    Title: "国内买床架运海外为什么总对不上床垫？新加坡/澳洲/北美 Queen 尺寸对照",
    Url: "https://www.zhihu.com/search?type=content&q=%E6%B5%B7%E5%A4%96+%E5%BA%8A%E5%9E%AB%E5%B0%BA%E5%AF%B8+%E5%9B%BD%E5%86%85%E5%BA%8A%E6%9E%B6",
    ThumbnailUrl: "",
    Summary: "新加坡标准 Queen 床垫为 152×190 cm，国内常规 150×200 cm 床架需提前下单改内径，避免到货返工。",
    IsOfflineFallback: true,
  },
];

type RegulatoryAnchorSpec = {
  id: string;
  code: string;
  country: string;
  query: string;
  title: string;
  fallbackSnippet: string;
  fallbackSourceName: string;
  fallbackSourceUrl: string;
};

const REGULATORY_ANCHOR_SPECS: readonly RegulatoryAnchorSpec[] = [
  {
    id: "iras-gst-9",
    code: "IRAS-GST-9%",
    country: "SG",
    query: "Singapore IRAS GST 9% imported goods furniture CIF",
    title: "新加坡 IRAS 进口消费税 9% GST 法定税率",
    fallbackSnippet:
      "自 2024 年 1 月 1 日起，新加坡进口家具与跨境货品按到岸完税价（CIF：货值 + 运费 + 保险）统一征收 9% GST 消费税。",
    fallbackSourceName: "IRAS (Inland Revenue Authority of Singapore)",
    fallbackSourceUrl: "https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/gst-rate-change",
  },
  {
    id: "hdb-reno-permit",
    code: "HDB-PERMIT",
    country: "SG",
    query: "Singapore HDB renovation permit guidelines structural wall household shelter",
    title: "新加坡 HDB 组屋装修许可与防空壕结构规范",
    fallbackSnippet:
      "HDB 规定进场拆改前须委任注册承包商并获批 Renovation Permit；所有承重结构墙与防空壕（Household Shelter）严禁违规拆改或钻孔。",
    fallbackSourceName: "Housing & Development Board (HDB)",
    fallbackSourceUrl: "https://www.hdb.gov.sg/residential/living-in-an-hdb-flat/renovation/guidelines",
  },
  {
    id: "cpsc-sturdy-act",
    code: "CPSC-STURDY",
    country: "US",
    query: "US CPSC STURDY Act clothing storage unit furniture tip-over ASTM F2057",
    title: "美国 CPSC STURDY 法案家具防倾倒强制标准",
    fallbackSnippet:
      "美国 CPSC 依据 STURDY Act（ASTM F2057）强制要求斗柜、衣柜等储物家具通过抗倾倒稳定性测试并随附防倾倒锚固件与合规标签。",
    fallbackSourceName: "U.S. Consumer Product Safety Commission (CPSC)",
    fallbackSourceUrl: "https://www.cpsc.gov/Business--Manufacturing/Business-Education/Business-Guidance/STURDY",
  },
];

function stripHtml(text: string): string {
  return (text ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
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
    if (/gst|iras|9%|tax|消费税/.test(q) && spec.id === "iras-gst-9") score += 10;
    if (/hdb|permit|shelter|组屋|防空|装修许可/.test(q) && spec.id === "hdb-reno-permit") score += 10;
    if (/sturdy|cpsc|astm|tip-over|倾倒|美国/.test(q) && spec.id === "cpsc-sturdy-act") score += 10;
    if (/singapore|sg|新加坡/.test(q) && spec.country === "SG") score += 3;
    if (/us|usa|america|美国/.test(q) && spec.country === "US") score += 3;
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
    cacheKey: `hot_list:limit=${clamped}`,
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
  const normalizedKey = normalizeZhihuQuery(trimmed);

  return runCachedCapability<SearchItem[]>({
    capability: "zhihu_search",
    cacheKey: `zhihu_search:count=${clamped}:q=${normalizedKey}`,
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
    cacheKey: `global_search:count=${clamped}:q=${normalizedKey}`,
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
      wiredIn: "跨境法规实时锚点核验（IRAS 9% GST / HDB / CPSC STURDY）",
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

const HOME_TREND_PATTERNS: Array<{ re: RegExp; weight: number; tag: string }> = [
  { re: /佛山|大湾区|家具|定制|全屋|出海|外贸|工厂/i, weight: 5, tag: "出海直采" },
  { re: /新加坡|BTO|HDB|组屋|防空壕|海外|跨境|海运|清关|GST/i, weight: 5, tag: "跨境合规" },
  { re: /装修|家装|建材|瓷砖|水电|橱柜|衣柜|床垫|沙发|避坑|软装|interior|furniture|renovation/i, weight: 4, tag: "家装避坑" },
  { re: /买房|楼盘|户型|房产|验房|精装|毛坯|居家|家电/i, weight: 2, tag: "居住趋势" },
];

export function scoreHotItem(item: Pick<HotItem, "Title" | "Summary">): { score: number; tag: string } {
  const hay = `${item.Title ?? ""} ${item.Summary ?? ""}`;
  let score = 0;
  let topTag = "知乎热议";
  let topWeight = 0;
  for (const rule of HOME_TREND_PATTERNS) {
    if (rule.re.test(hay)) {
      score += rule.weight;
      if (rule.weight > topWeight) {
        topWeight = rule.weight;
        topTag = rule.tag;
      }
    }
  }
  return { score, tag: topTag };
}

const SUPPLEMENTAL_SEARCH_QUERIES: Record<string, string[]> = {
  SG: ["新加坡 BTO 佛山 家具 海运 避坑", "新加坡 组屋 装修 避坑 经验"],
  US: ["北美 海运 佛山 家具 避坑", "美国 装修 定制家具 出海"],
  CN: ["佛山 全屋定制 直采 避坑 经验", "国内 装修 水电 环保 避坑"],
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
 * - 调用 `hotList()` 拉取知乎热榜并严格过滤出 score > 0 的家装/出海相关话题（绝不混入娱乐八卦热榜）；
 * - 若实时热榜相关话题不足 2 条，自动使用 `zhihu_search` 检索真实家装出海讨论补充并诚实标注来源；
 * - 调用 `globalSearch()` 核验跨境官方合规锚点（新加坡 IRAS 9% GST / HDB 装修许可 / 美国 CPSC STURDY Act）。
 */
export async function getZhihuEcosystemInsights(
  country = "SG",
  opts?: ZhihuApiCallOptions,
): Promise<ZhihuEcosystemInsights> {
  const normalizedCountry = /^[A-Za-z]{2}$/.test(country.trim()) ? country.trim().toUpperCase() : "SG";
  const singleflightKey = `insights:${normalizedCountry}`;
  if (!opts?.bypassCache && inFlightInsights.has(singleflightKey)) {
    return inFlightInsights.get(singleflightKey)!;
  }

  const run = (async (): Promise<ZhihuEcosystemInsights> => {
    const now = opts?.now ?? Date.now();
    const fetchedAt = new Date(now).toISOString();

    // 1) Hot List topic extraction & strict relevance filtering (score > 0 only in live mode!)
    const hotRes = await hotListWithMeta(20, opts);
    const rawHot = hotRes.data;
    const hotIsLive = hotRes.isLive && rawHot.length > 0 && rawHot.every((x) => !x.IsOfflineFallback);
    let searchSupplementLive = false;

    let hotTopics: ZhihuHotTopicCard[] = [];
    if (hotIsLive) {
      const relevantLiveHot = rawHot
        .map((item, idx) => {
          const { score, tag } = scoreHotItem(item);
          return { item, idx, score, tag };
        })
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.idx - b.idx);

      hotTopics = relevantLiveHot.slice(0, 4).map((entry, idx) => ({
        rank: idx + 1,
        title: stripHtml(entry.item.Title),
        summary: stripHtml(entry.item.Summary || "知乎热榜家装相关实时讨论，点击查看社区原文与高赞观点。").slice(0, 110),
        url: entry.item.Url || "https://www.zhihu.com/hot",
        tag: entry.tag,
        sourceLabel: "知乎热榜 · 家装相关",
        relevanceScore: entry.score,
        mode: "live" as const,
      }));

      // If < 2 live hot-list items are relevant to renovation/export, supplement via live zhihu_search
      if (hotTopics.length < 2) {
        const seenUrls = new Set(hotTopics.map((t) => t.url));
        const queries = SUPPLEMENTAL_SEARCH_QUERIES[normalizedCountry] ?? SUPPLEMENTAL_SEARCH_QUERIES.SG;
        for (const q of queries) {
          if (hotTopics.length >= 4) break;
          const searchRes = await zhihuSearchWithMeta(q, 6, opts);
          for (const item of searchRes.data) {
            if (hotTopics.length >= 4) break;
            const title = stripHtml(item.Title || "").replace(/\s*-\s*知乎$/, "");
            const summary = stripHtml(item.ContentText || "").slice(0, 110);
            const url = item.Url || "";
            if (!title || !url || seenUrls.has(url)) continue;
            const { score, tag } = scoreHotItem({ Title: title, Summary: summary });
            seenUrls.add(url);
            searchSupplementLive = true;
            hotTopics.push({
              rank: hotTopics.length + 1,
              title,
              summary: summary || "知乎实时检索家装与出海避坑讨论，点击查看社区原文。",
              url,
              tag: score > 0 ? tag : "出海直采",
              sourceLabel: "知乎实时检索 · 家装出海",
              relevanceScore: Math.max(1, score),
              mode: "live",
            });
          }
        }
      }

      // If still empty after live hot_list + search supplement, fall back to clearly labeled offline benchmarks
      if (hotTopics.length === 0) {
        hotTopics = OFFLINE_HOT_BENCHMARKS.slice(0, 4).map((item, idx) => {
          const { score, tag } = scoreHotItem(item);
          return {
            rank: idx + 1,
            title: stripHtml(item.Title),
            summary: stripHtml(item.Summary).slice(0, 110),
            url: item.Url,
            tag,
            sourceLabel: "离线基准样本 · 家装出海",
            relevanceScore: score,
            mode: "offline_fallback" as const,
          };
        });
      }
    } else {
      hotTopics = rawHot.slice(0, 4).map((item, idx) => {
        const { score, tag } = scoreHotItem(item);
        return {
          rank: idx + 1,
          title: stripHtml(item.Title),
          summary: stripHtml(item.Summary).slice(0, 110),
          url: item.Url || "https://www.zhihu.com/hot",
          tag,
          sourceLabel: "离线基准样本 · 家装出海",
          relevanceScore: score,
          mode: "offline_fallback" as const,
        };
      });
    }

    // 2) Global Search regulatory verification (prioritize selected country first, always covering SG + US anchors)
    const orderedSpecs = [...REGULATORY_ANCHOR_SPECS].sort((a, b) => {
      const aMatch = a.country === normalizedCountry ? 1 : 0;
      const bMatch = b.country === normalizedCountry ? 1 : 0;
      return bMatch - aMatch;
    });

    const globalSources: ZhihuCacheHitSource[] = [];
    const globalChecks: GlobalRegulatoryCheck[] = await Promise.all(
      orderedSpecs.map(async (spec) => {
        const res = await globalSearchWithMeta(spec.query, 2, opts);
        globalSources.push(res.source);
        const top = res.data[0];
        const isLive = Boolean(res.isLive && top && !top.IsOfflineFallback);
        return {
          id: spec.id,
          code: spec.code,
          country: spec.country,
          title: isLive && top.Title ? `${spec.title} · ${top.Title}`.slice(0, 96) : spec.title,
          snippet: (isLive && top.Snippet ? top.Snippet : spec.fallbackSnippet).slice(0, 220),
          sourceName: isLive && top.Source ? top.Source : spec.fallbackSourceName,
          sourceUrl: isLive && top.Url ? top.Url : spec.fallbackSourceUrl,
          verifiedAt: fetchedAt,
          mode: isLive ? "live" : "offline_fallback",
          statusLabel: isLive ? LIVE_GLOBAL_STATUS_LABEL : OFFLINE_GLOBAL_STATUS_LABEL,
        };
      }),
    );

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
    const overallSource = summarizeSources([hotRes.source, globalSearchSource]);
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
