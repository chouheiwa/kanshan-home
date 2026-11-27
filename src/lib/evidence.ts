// 知乎过来人经验：搜索 → 让直答（zhida-fast）挑一句原话 → 逐字核对，全链路 7 天 SQLite KV 缓存 + 额度保护
import { cacheGet, cacheSet } from "./db";
import { backend, getZhidaBudgetStatus, zhihuSearch, zhida, type SearchItem, type ZhihuApiCallOptions } from "./zhihu";
import { dumpRaw, extractJson } from "./json";
import type { Evidence, Risk, Source } from "./types";

const DAY_MS = 86_400_000;
export const EVIDENCE_CACHE_TTL_MS = 7 * DAY_MS;

const stripTags = (s: string) => s.replace(/<[^>]+>/g, "");

export function normalizeEvidenceQuery(q: string): string {
  return (q ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function toSources(items: SearchItem[], prefix: string): Source[] {
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const it of items) {
    const text = stripTags(it.ContentText ?? "").trim();
    if (text.length < 40 || seen.has(it.ContentID)) continue;
    seen.add(it.ContentID);
    out.push({
      id: `${prefix}${out.length + 1}`,
      title: (it.Title ?? "").replace(/\s*-\s*知乎$/, ""),
      url: it.Url,
      author: it.AuthorName || "知乎用户",
      badge: it.AuthorBadgeText ?? "",
      votes: it.VoteUpCount ?? 0,
      text,
    });
  }
  return out;
}

const norm = (s: string) => s.replace(/[\s“”"'‘’「」『』，,。.！!？?：:；;、…—\-（）()]/g, "");

export type CitationDropReason = "not_verbatim" | "too_short" | "ad_filtered";

export type CitationAuditSummary = {
  totalCandidates: number;
  verifiedCount: number;
  droppedUnverifiedCount: number;
  filteredAdCount: number;
  samplesDropped: Array<{ snippet: string; reason: CitationDropReason }>;
};

export function emptyCitationAudit(): CitationAuditSummary {
  return {
    totalCandidates: 0,
    verifiedCount: 0,
    droppedUnverifiedCount: 0,
    filteredAdCount: 0,
    samplesDropped: [],
  };
}

export function truncateSnippet(text: string, maxLen = 46): string {
  const clean = text.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

/** 详细逐字核对：返回是否通过及未通过原因（too_short / not_verbatim） */
export function verifyQuoteDetailed(
  quote: string,
  source?: Source,
): { ok: true } | { ok: false; reason: "not_verbatim" | "too_short" } {
  const q = norm(quote ?? "");
  if (q.length < 6) return { ok: false, reason: "too_short" };
  if (!source || !norm(source.text).includes(q)) return { ok: false, reason: "not_verbatim" };
  return { ok: true };
}

/** 摘句能否在原文中逐字找到：防止模型张冠李戴 */
export function verifyQuote(quote: string, source?: Source): boolean {
  return verifyQuoteDetailed(quote, source).ok;
}

/** 对一组候选摘录运行逐字核对 + 软广标记，生成结构化核对审计摘要 */
export function auditQuoteCandidates(
  candidates: ReadonlyArray<{ quote: string; source?: Source; isAd?: boolean }>,
  maxSamples = 6,
): CitationAuditSummary {
  const out = emptyCitationAudit();
  out.totalCandidates = candidates.length;
  for (const c of candidates) {
    if (c.isAd) {
      out.filteredAdCount += 1;
      if (out.samplesDropped.length < maxSamples) {
        out.samplesDropped.push({ snippet: truncateSnippet(c.quote || c.source?.text || "推广内容"), reason: "ad_filtered" });
      }
      continue;
    }
    const check = verifyQuoteDetailed(c.quote, c.source);
    if (check.ok) {
      out.verifiedCount += 1;
    } else {
      out.droppedUnverifiedCount += 1;
      if (out.samplesDropped.length < maxSamples) {
        out.samplesDropped.push({ snippet: truncateSnippet(c.quote || "(空引文)"), reason: check.reason });
      }
    }
  }
  return out;
}

export function mergeCitationAudits(
  audits: ReadonlyArray<CitationAuditSummary | undefined>,
  maxSamples = 6,
): CitationAuditSummary {
  const out = emptyCitationAudit();
  const seenSnippets = new Set<string>();
  for (const a of audits) {
    if (!a) continue;
    out.totalCandidates += a.totalCandidates;
    out.verifiedCount += a.verifiedCount;
    out.droppedUnverifiedCount += a.droppedUnverifiedCount;
    out.filteredAdCount += a.filteredAdCount;
    for (const sample of a.samplesDropped) {
      const key = `${sample.reason}:${sample.snippet}`;
      if (out.samplesDropped.length >= maxSamples || seenSnippets.has(key)) continue;
      seenSnippets.add(key);
      out.samplesDropped.push(sample);
    }
  }
  return out;
}

type Ask = (prompt: string) => Promise<string>;
type SearchFn = (q: string, n: number) => Promise<SearchItem[]>;

export type EvidenceLookupOptions = {
  search?: SearchFn;
  ask?: Ask;
  bypassCache?: boolean;
  zhihuOpts?: ZhihuApiCallOptions;
};

/** 为一个风险点挑一句知乎过来人原话：只在候选回答里逐字摘录（生产仅用 1 次 zhida-fast，禁用昂贵的 zhida-thinking 回退） */
async function pickFor(
  r: Risk,
  pool: Source[],
  ask?: Ask,
  zhihuOpts?: ZhihuApiCallOptions,
): Promise<{ evidence?: Evidence; skippedByBudget?: boolean }> {
  if (!pool.length) return {};
  if (!ask && getZhidaBudgetStatus(zhihuOpts?.env).exhausted) {
    return { skippedByBudget: true };
  }
  const srcs = pool.map((s) => `[${s.id}] 作者 ${s.author}：${s.text.slice(0, 700)}`).join("\n\n");
  const prompt = `风险点：${r.title}——${r.why}
下面是几篇知乎回答。请挑出一句最能佐证这个风险点的原话（过来人的经历、行内人的说法或具体规范都可以）。
quote 必须从回答中逐字复制一句（15-80字），一个字都不能改；实在没有相关内容才输出 {"source":"","quote":""}。不要检索。
只输出 JSON：{"source":"编号","quote":"逐字原话"}

${srcs}`;
  let raw = "";
  try {
    raw = ask ? await ask(prompt) : await zhida("zhida-fast-1p5", [{ role: "user", content: prompt }], zhihuOpts);
    if (!raw || !raw.trim()) return { skippedByBudget: true };
    const p = extractJson(raw) as { source?: string; quote?: string };
    const source = pool.find((s) => s.id === p.source);
    if (!source || !p.quote) return {};
    return { evidence: { source, quote: p.quote, verified: verifyQuote(p.quote, source) } };
  } catch {
    await dumpRaw("evidence", raw);
    return {};
  }
}

/** 为每个风险点找知乎过来人原话：搜索与挑句并行；每个风险点最多使用 1 次 zhida-fast（预算不足时优雅跳过）。 */
export async function attachEvidence(risks: Risk[], opts?: EvidenceLookupOptions): Promise<void> {
  const targets = risks.filter((r) => r.query).slice(0, 6);
  const searchFn: SearchFn = opts?.search ?? ((q, n) => zhihuSearch(q, n, opts?.zhihuOpts));
  // 搜索接口有并发限制：依次搜索；挑句子并行
  const pools: Source[][] = [];
  for (const r of targets) {
    try {
      pools.push(toSources(await searchFn(r.query, 8), `${r.id}-`).slice(0, 5));
    } catch {
      pools.push([]);
    }
  }
  await Promise.all(
    targets.map(async (r, i) => {
      const { evidence } = await pickFor(r, pools[i], opts?.ask, opts?.zhihuOpts);
      if (evidence?.verified) r.evidence = evidence;
    }),
  );
}

export type Perspective = { stance: "pro" | "con"; quote: string; source: Source };

/** 从候选回答里各挑一句支持、反对某个选择的原话，逐字核对；挑不出或核对不过的一方不返回 */
export async function pickPerspectives(decision: string, pool: Source[], ask: Ask): Promise<Perspective[]> {
  if (pool.length < 1) return [];
  const srcs = pool.map((s) => `[${s.id}] 作者 ${s.author}：${s.text.slice(0, 700)}`).join("\n\n");
  const prompt = `决策：${decision}
下面是几篇知乎回答。请各挑一句原话：一句支持这个选择（pro），一句反对或提醒它的代价（con）。两句最好来自不同作者。
quote 必须从回答中逐字复制（15-80字），一个字都不能改；某一方找不到就留空。不要检索。
只输出 JSON：{"pro":{"source":"编号","quote":"逐字原话"},"con":{"source":"编号","quote":"逐字原话"}}

${srcs}`;
  let raw = "";
  try {
    raw = await ask(prompt);
    if (!raw || !raw.trim()) return [];
    const p = extractJson(raw) as Record<string, { source?: string; quote?: string } | undefined>;
    return (["pro", "con"] as const).flatMap((stance) => {
      const pick = p[stance];
      const source = pool.find((s) => s.id === pick?.source);
      return source && pick?.quote && verifyQuote(pick.quote, source) ? [{ stance, quote: pick.quote, source }] : [];
    });
  } catch {
    await dumpRaw("perspectives", raw);
    return [];
  }
}

/**
 * 知乎多立场：同一个决策（实木还是板材、拼箱还是整柜…）找一句支持、一句反对的过来人原话。
 * 7 天 SQLite KV 缓存（按 normalized query + type=perspectives 索引），且仅使用 1 次 zhida-fast（禁用 zhida-thinking）。
 */
export async function findPerspectives(
  query: string,
  decision: string,
  opts?: EvidenceLookupOptions,
): Promise<Perspective[]> {
  const normQ = normalizeEvidenceQuery(query);
  if (!normQ) return [];
  const cacheKey = `zhihu:evidence:perspectives:${normQ}`;
  if (!opts?.bypassCache) {
    try {
      const hit = cacheGet<{ items: Perspective[] }>(cacheKey);
      if (hit && Array.isArray(hit.items)) return hit.items;
    } catch {
      // ignore cache errors
    }
  }

  const searchFn: SearchFn = opts?.search ?? ((q, n) => zhihuSearch(q, n, opts?.zhihuOpts));
  let pool: Source[] = [];
  try {
    pool = toSources(await searchFn(query, 10), "P-").slice(0, 6);
  } catch {
    return [];
  }
  if (!pool.length) {
    try {
      cacheSet(cacheKey, { items: [] }, EVIDENCE_CACHE_TTL_MS);
    } catch {}
    return [];
  }

  if (!opts?.ask && getZhidaBudgetStatus(opts?.zhihuOpts?.env).exhausted) {
    return [];
  }
  const askFn: Ask = opts?.ask ?? ((prompt) => zhida("zhida-fast-1p5", [{ role: "user", content: prompt }], opts?.zhihuOpts));
  const out = await pickPerspectives(decision, pool, askFn);
  if (out.length > 0 || opts?.ask || !getZhidaBudgetStatus(opts?.zhihuOpts?.env).exhausted) {
    try {
      cacheSet(cacheKey, { items: out }, EVIDENCE_CACHE_TTL_MS);
    } catch {}
  }
  return out;
}

/**
 * 通用：按话题搜知乎，挑一句逐字核对过的过来人原话（家装智能体用）。
 * 7 天 SQLite KV 缓存（按 normalized query + type=experience 索引），且仅使用 1 次 zhida-fast（禁用 zhida-thinking）。
 */
export async function findExperience(
  query: string,
  topic: string,
  opts?: EvidenceLookupOptions,
): Promise<Evidence | undefined> {
  const normQ = normalizeEvidenceQuery(query);
  if (!normQ) return undefined;
  const cacheKey = `zhihu:evidence:experience:${normQ}`;
  if (!opts?.bypassCache) {
    try {
      const hit = cacheGet<{ evidence: Evidence | null }>(cacheKey);
      if (hit && "evidence" in hit) return hit.evidence ?? undefined;
    } catch {
      // ignore cache errors
    }
  }

  const searchFn: SearchFn = opts?.search ?? ((q, n) => zhihuSearch(q, n, opts?.zhihuOpts));
  let pool: Source[] = [];
  try {
    pool = toSources(await searchFn(query, 8), "Q-").slice(0, 5);
  } catch {
    return undefined;
  }
  if (!pool.length) {
    try {
      cacheSet(cacheKey, { evidence: null }, EVIDENCE_CACHE_TTL_MS);
    } catch {}
    return undefined;
  }

  const r = { id: "Q", level: "warn", title: topic, why: topic, items: [], ask: "", query } as Risk;
  const { evidence, skippedByBudget } = await pickFor(r, pool, opts?.ask, opts?.zhihuOpts);
  const verified = evidence?.verified ? evidence : undefined;
  if (!skippedByBudget) {
    try {
      cacheSet(cacheKey, { evidence: verified ?? null }, EVIDENCE_CACHE_TTL_MS);
    } catch {}
  }
  return verified;
}

/** 新加坡 Tengah 4-Room BTO 示范屋核心知乎避坑查询（用于预热 7 天 KV 缓存，演示时 0 实时直答消耗） */
export const DEMO_SG_TENGAH_ZHIHU_QUERIES: ReadonlyArray<{
  type: "experience" | "perspectives";
  query: string;
  topicOrDecision: string;
}> = [
  {
    type: "experience",
    query: "新加坡 组屋 防空房 装修",
    topicOrDecision: "HDB household shelter and renovation permit rules",
  },
  {
    type: "experience",
    query: "新加坡 床垫尺寸 国内床架",
    topicOrDecision: "Singapore Queen mattress size vs China bed frame dimensions",
  },
  {
    type: "experience",
    query: "国内家具 海运到新加坡 经验",
    topicOrDecision: "Shipping furniture from Foshan to Singapore (LCL and 9% GST)",
  },
  {
    type: "experience",
    query: "实木家具 新加坡 潮湿 发霉",
    topicOrDecision: "Solid wood furniture care in tropical humid climate",
  },
  {
    type: "perspectives",
    query: "全屋定制 实木多层板 还是 颗粒板",
    topicOrDecision: "实木多层板 vs 颗粒板在湿热气候下的选择",
  },
];

export type PrewarmSummary = {
  skipped: boolean;
  reason?: string;
  warmed: number;
  cached: number;
  failed: number;
  queries: string[];
};

/**
 * 预热新加坡 Tengah 示范屋的知乎 7 天 KV 证据缓存。
 * 仅在已配置知乎实时凭证且当日直答额度未耗尽时调用上游；未配置时安全跳过。
 */
export async function prewarmDemoZhihuEvidence(opts?: EvidenceLookupOptions): Promise<PrewarmSummary> {
  const env = opts?.zhihuOpts?.env ?? process.env;
  const hasCustomDeps = Boolean(opts?.search || opts?.ask || opts?.zhihuOpts?.fetchImpl);
  if (!hasCustomDeps && backend(env) === "none") {
    return {
      skipped: true,
      reason: "zhihu_credentials_not_configured",
      warmed: 0,
      cached: 0,
      failed: 0,
      queries: [],
    };
  }

  let warmed = 0;
  let cached = 0;
  let failed = 0;
  const queries: string[] = [];

  for (const item of DEMO_SG_TENGAH_ZHIHU_QUERIES) {
    const normQ = normalizeEvidenceQuery(item.query);
    const cacheKey = `zhihu:evidence:${item.type}:${normQ}`;
    if (!opts?.bypassCache) {
      try {
        if (cacheGet(cacheKey) !== undefined) {
          cached += 1;
          queries.push(item.query);
          continue;
        }
      } catch {
        // ignore cache read errors
      }
    }
    if (!opts?.ask && getZhidaBudgetStatus(env).exhausted) {
      break;
    }
    try {
      if (item.type === "experience") {
        await findExperience(item.query, item.topicOrDecision, opts);
      } else {
        await findPerspectives(item.query, item.topicOrDecision, opts);
      }
      warmed += 1;
      queries.push(item.query);
    } catch {
      failed += 1;
    }
  }

  return { skipped: false, warmed, cached, failed, queries };
}
