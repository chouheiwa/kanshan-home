// 知乎开放平台访问层（覆盖 S3 官方全部 4 项开放能力：hot_list / zhihu_search / global_search / zhida）。
// 有 ZHIHU_ACCESS_SECRET 时直接走 HTTP API；否则回退到本机已登录的 zhihu-cli（凭证在系统钥匙串里）；
// 若均未配置，则对热榜与全网法规核验提供诚实标注的离线基准兜底，避免页面白屏或报错。
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { cacheGet, cacheSet } from "./db";

const BASE = "https://developer.zhihu.com";
const DAY_MS = 86_400_000;
const HOT_CACHE_TTL_MS = 30 * 60_000; // 30 分钟缓存，节约 100/day 热榜额度
const GLOBAL_SEARCH_CACHE_TTL_MS = 7 * DAY_MS; // 7 天缓存，节约全网搜索额度

export const OFFLINE_GLOBAL_STATUS_LABEL =
  "离线基准锚点 · 配置 ZHIHU_ACCESS_SECRET 后启用全网实时核验";
export const LIVE_GLOBAL_STATUS_LABEL = "全网搜索实时核验 · 已联网验证";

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
  mode: "live" | "offline_fallback";
  backend: "http" | "cli" | "none";
  capabilities: ZhihuCapabilityStatus[];
};

export type ZhihuHotTopicCard = {
  rank: number;
  title: string;
  summary: string;
  url: string;
  tag: string;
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

export type ZhihuEcosystemInsights = {
  country: string;
  capabilities: ZhihuCapabilitiesSummary;
  hotTopics: ZhihuHotTopicCard[];
  globalChecks: GlobalRegulatoryCheck[];
  mode: "live" | "offline_fallback";
  modeNotice: string;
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

function runCli(args: string[], timeoutMs = 240_000, env: Record<string, string | undefined> = process.env): Promise<string> {
  const bin = cliPath(env);
  if (!bin) throw new Error("没有配置 ZHIHU_ACCESS_SECRET，也没找到本机 zhihu-cli");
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
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${p}`);
  return res.json();
}

/** 开放平台有频率与并发限制（30001）：遇到就退避重试 */
async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = (e as Error).message;
      if (i >= tries - 1 || !/30001|rate limit|频率/.test(msg)) throw e;
      await new Promise((r) => setTimeout(r, 1200 * (i + 1) + Math.random() * 400));
    }
  }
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

/**
 * 1) 知乎热榜：`/api/v1/content/hot_list`（官方 S3 额度 100/day）
 * 联网成功结果缓存 30 分钟；未配置凭证或网络异常时优雅降级到诚实标注的离线基准话题。
 */
export async function hotList(limit = 20, opts?: ZhihuApiCallOptions): Promise<HotItem[]> {
  const clamped = Math.max(1, Math.min(50, Math.round(limit)));
  const cacheKey = `zhihu:hot_list:${clamped}`;
  if (!opts?.bypassCache) {
    try {
      const hit = cacheGet<HotItem[]>(cacheKey);
      if (hit && hit.length > 0) return hit;
    } catch {
      // ignore cache read error in isolated contexts
    }
  }

  const mode = opts?.fetchImpl ? "http" : backend(opts?.env);
  if (mode === "none" || (mode === "cli" && opts?.skipCli)) {
    return OFFLINE_HOT_BENCHMARKS.slice(0, clamped).map((x) => ({ ...x }));
  }

  try {
    const items = await withRetry(async () => {
      const env =
        mode === "http"
          ? await getJson<{ Items?: HotItem[] }>("/api/v1/content/hot_list", { Limit: clamped }, opts)
          : (JSON.parse(await runCli(["hot", "--limit", String(clamped)], 240_000, opts?.env)) as Envelope<{
              Items?: HotItem[];
            }>);
      return unwrap(env, "热榜").Items ?? [];
    });
    if (items.length > 0) {
      try {
        cacheSet(cacheKey, items, HOT_CACHE_TTL_MS);
      } catch {}
      return items;
    }
  } catch {
    // Graceful fallback when live hot_list is unavailable
  }

  return OFFLINE_HOT_BENCHMARKS.slice(0, clamped).map((x) => ({ ...x }));
}

/**
 * 2) 知乎搜索：`/api/v1/content/zhihu_search`（官方 S3 额度 5000/day）
 */
export async function zhihuSearch(query: string, count = 10): Promise<SearchItem[]> {
  return withRetry(() => zhihuSearchOnce(query, count));
}

async function zhihuSearchOnce(query: string, count: number): Promise<SearchItem[]> {
  const env =
    backend() === "http"
      ? await getJson<{ Items: SearchItem[] }>("/api/v1/content/zhihu_search", { Query: query, Count: count })
      : (JSON.parse(
          await runCli(["search", "zhihu", "--query", query, "--count", String(count)]),
        ) as Envelope<{ Items: SearchItem[] }>);
  return unwrap(env, "知乎搜索").Items ?? [];
}

/**
 * 3) 全网搜索：`/api/v1/content/global_search`（官方 S3 额度 5000/day）
 * 联网结果在 `kv_cache` 缓存 7 天；支持 `fetchImpl` 注入测试与优雅离线兜底。
 */
export async function globalSearch(
  query: string,
  count = 5,
  opts?: ZhihuApiCallOptions,
): Promise<GlobalSearchItem[]> {
  const normalizedQuery = query.trim();
  const clamped = Math.max(1, Math.min(20, Math.round(count)));
  if (!normalizedQuery) return [];

  const cacheKey = `zhihu:global_search:${clamped}:${normalizedQuery}`;
  if (!opts?.bypassCache) {
    try {
      const hit = cacheGet<GlobalSearchItem[]>(cacheKey);
      if (hit && hit.length > 0) return hit;
    } catch {
      // ignore cache errors
    }
  }

  const mode = opts?.fetchImpl ? "http" : backend(opts?.env);
  if (mode === "none" || (mode === "cli" && opts?.skipCli)) {
    return offlineGlobalFallbackFor(normalizedQuery, clamped);
  }

  try {
    const rawItems = await withRetry(async () => {
      const env =
        mode === "http"
          ? await getJson<{ Items?: Record<string, unknown>[] }>(
              "/api/v1/content/global_search",
              { Query: normalizedQuery, Count: clamped },
              opts,
            )
          : (JSON.parse(
              await runCli(["search", "global", "--query", normalizedQuery, "--count", String(clamped)], 240_000, opts?.env),
            ) as Envelope<{ Items?: Record<string, unknown>[] }>);
      return unwrap(env, "全网搜索").Items ?? [];
    });

    const normalized = rawItems
      .map((item) => normalizeGlobalItem(item))
      .filter((x): x is GlobalSearchItem => x !== null)
      .slice(0, clamped);

    if (normalized.length > 0) {
      try {
        cacheSet(cacheKey, normalized, GLOBAL_SEARCH_CACHE_TTL_MS);
      } catch {}
      return normalized;
    }
  } catch {
    // Do not cache transient errors; return clearly-labeled offline benchmark fallback
  }

  return offlineGlobalFallbackFor(normalizedQuery, clamped);
}

export type ZhidaModel = "zhida-fast-1p5" | "zhida-thinking-1p5" | "zhida-agent";
export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** 4) 知乎直答 Agent：`/v1/chat/completions`（官方 S3 额度 100/day），返回最终回答文本（不含 reasoning）。 */
export async function zhida(model: ZhidaModel, messages: ChatMessage[]): Promise<string> {
  // 偶尔会返回空内容：当作失败重试一次
  for (let i = 0; ; i++) {
    const out = await withRetry(() => zhidaOnce(model, messages));
    if (out.trim() || i >= 1) return out;
  }
}

async function zhidaOnce(model: ZhidaModel, messages: ChatMessage[]): Promise<string> {
  if (backend() === "http") {
    const res = await fetch(`${BASE}/v1/chat/completions`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ model, messages, stream: false }),
      cache: "no-store",
    });
    const body = await res.json();
    if (!res.ok || body.error) throw new Error(`直答失败：${body.error?.message ?? res.status}`);
    return body.choices?.[0]?.message?.content ?? "";
  }
  // CLI 只接受单条 query，把多轮消息拼成一段
  const query =
    messages.length === 1
      ? messages[0].content
      : messages.map((m) => `【${m.role === "assistant" ? "助手" : m.role === "system" ? "设定" : "用户"}】${m.content}`).join("\n\n");
  return runCli(["answer", "--model", model, "--query", query, "--stream", "--output", "text", "--timeout", "240s"]);
}

export type QuestionItem = { Title: string; Url: string };

/** 开放平台「适合回答的问题」（按话题推荐，需要 Access Secret 或已登录的 zhihu-cli） */
export async function questionRecommend(query: string, count = 10): Promise<QuestionItem[]> {
  return withRetry(async () => {
    const env =
      backend() === "http"
        ? await getJson<{ Items: QuestionItem[] }>("/api/v1/user/question_recommendations", { Query: query, Count: count })
        : (JSON.parse(await runCli(["question", "recommend", "--query", query, "--count", String(count)])) as Envelope<{ Items: QuestionItem[] }>);
    return unwrap(env, "问题推荐").Items ?? [];
  });
}

/**
 * 汇总知乎黑客松 S3 全部 4 项官方开放能力的接入状态、每日官方额度、运行模式与站内落地模块。
 */
export function getZhihuCapabilitiesSummary(
  env: Record<string, string | undefined> = process.env,
): ZhihuCapabilitiesSummary {
  const bk = backend(env);
  const mode: "live" | "offline_fallback" = bk === "none" ? "offline_fallback" : "live";
  const capabilities: ZhihuCapabilityStatus[] = [
    {
      id: "hot_list",
      name: "知乎热榜",
      nameEn: "Zhihu Hot List",
      endpoint: "/api/v1/content/hot_list",
      dailyQuota: "100/day",
      mode,
      backend: bk,
      wiredIn: "首页知乎生态洞察 · 家装与出海避坑风向（/api/zhihu/insights）",
      active: true,
    },
    {
      id: "zhihu_search",
      name: "知乎搜索",
      nameEn: "Zhihu Search",
      endpoint: "/api/v1/content/zhihu_search",
      dailyQuota: "5000/day",
      mode,
      backend: bk,
      wiredIn: "合规避坑讨论检索、原话逐字核对信任层、待回答问题推荐",
      active: true,
    },
    {
      id: "global_search",
      name: "全网搜索",
      nameEn: "Global Web Search",
      endpoint: "/api/v1/content/global_search",
      dailyQuota: "5000/day",
      mode,
      backend: bk,
      wiredIn: "跨境法规实时锚点核验（IRAS 9% GST / HDB / CPSC STURDY）",
      active: true,
    },
    {
      id: "zhida",
      name: "直答 Agent",
      nameEn: "Zhida Agent",
      endpoint: "/v1/chat/completions",
      dailyQuota: "100/day",
      mode,
      backend: bk,
      wiredIn: "逐字原话摘录核验、正反观点提炼与装修避坑审阅",
      active: true,
    },
  ];
  return {
    totalCount: capabilities.length,
    wiredCount: capabilities.filter((c) => c.active).length,
    mode,
    backend: bk,
    capabilities,
  };
}

const HOME_TREND_PATTERNS: Array<{ re: RegExp; weight: number; tag: string }> = [
  { re: /佛山|大湾区|家具|定制|全屋|出海|外贸|工厂/i, weight: 5, tag: "出海直采" },
  { re: /新加坡|BTO|HDB|组屋|防空壕|海外|跨境|海运|清关|GST/i, weight: 5, tag: "跨境合规" },
  { re: /装修|家装|建材|瓷砖|水电|橱柜|衣柜|床垫|沙发|避坑|软装/i, weight: 4, tag: "家装避坑" },
  { re: /买房|楼盘|户型|房产|验房|精装|毛坯|居家|家电/i, weight: 2, tag: "居住趋势" },
];

function scoreHotItem(item: HotItem): { score: number; tag: string } {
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

/**
 * 首页知乎生态洞察聚合器：
 * - 调用 `hotList()` 拉取知乎热榜并筛选/加权家装、出海与跨境避坑话题；
 * - 调用 `globalSearch()` 核验跨境官方合规锚点（新加坡 IRAS 9% GST / HDB 装修许可 / 美国 CPSC STURDY Act）。
 */
export async function getZhihuEcosystemInsights(
  country = "SG",
  opts?: ZhihuApiCallOptions,
): Promise<ZhihuEcosystemInsights> {
  const normalizedCountry = /^[A-Za-z]{2}$/.test(country.trim()) ? country.trim().toUpperCase() : "SG";
  const fetchedAt = new Date().toISOString();
  const capabilities = getZhihuCapabilitiesSummary(opts?.env);

  // 1) Hot List topic extraction & scoring
  const rawHot = await hotList(20, opts);
  const hotIsLive = rawHot.length > 0 && rawHot.every((x) => !x.IsOfflineFallback);

  const scoredHot = rawHot
    .map((item, idx) => {
      const { score, tag } = scoreHotItem(item);
      return { item, idx, score, tag };
    })
    .sort((a, b) => b.score - a.score || a.idx - b.idx);

  const hotTopics: ZhihuHotTopicCard[] = scoredHot.slice(0, 4).map((entry, idx) => ({
    rank: idx + 1,
    title: stripHtml(entry.item.Title),
    summary: stripHtml(entry.item.Summary || "知乎热榜实时讨论话题，点击查看社区原文与高赞观点。").slice(0, 110),
    url: entry.item.Url || "https://www.zhihu.com/hot",
    tag: entry.tag,
    relevanceScore: entry.score,
    mode: entry.item.IsOfflineFallback ? "offline_fallback" : "live",
  }));

  // 2) Global Search regulatory verification (prioritize selected country first, always covering SG + US anchors)
  const orderedSpecs = [...REGULATORY_ANCHOR_SPECS].sort((a, b) => {
    const aMatch = a.country === normalizedCountry ? 1 : 0;
    const bMatch = b.country === normalizedCountry ? 1 : 0;
    return bMatch - aMatch;
  });

  const globalChecks: GlobalRegulatoryCheck[] = await Promise.all(
    orderedSpecs.map(async (spec) => {
      const results = await globalSearch(spec.query, 2, opts);
      const top = results[0];
      const isLive = Boolean(top && !top.IsOfflineFallback);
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

  const anyLive = hotIsLive || globalChecks.some((c) => c.mode === "live");
  const mode: "live" | "offline_fallback" = anyLive ? "live" : "offline_fallback";

  // Keep capabilities summary in sync if fetchImpl was injected for live test
  const effectiveCapabilities: ZhihuCapabilitiesSummary =
    anyLive && capabilities.mode !== "live"
      ? {
          ...capabilities,
          mode: "live",
          backend: "http",
          capabilities: capabilities.capabilities.map((c) => ({ ...c, mode: "live", backend: "http" })),
        }
      : capabilities;

  return {
    country: normalizedCountry,
    capabilities: effectiveCapabilities,
    hotTopics,
    globalChecks,
    mode,
    modeNotice:
      mode === "live"
        ? "已连接知乎开放平台实时接口（热榜 30 分钟缓存 · 全网搜索 7 天缓存）"
        : OFFLINE_GLOBAL_STATUS_LABEL,
    fetchedAt,
  };
}
