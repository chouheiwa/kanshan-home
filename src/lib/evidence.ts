// 知乎过来人经验：搜索 → 让直答挑一句原话 → 逐字核对
import { zhihuSearch, zhida, type SearchItem } from "./zhihu";
import { dumpRaw, extractJson } from "./json";
import type { Evidence, Risk, Source } from "./types";

const stripTags = (s: string) => s.replace(/<[^>]+>/g, "");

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

/** 摘句能否在原文中逐字找到：防止模型张冠李戴 */
export function verifyQuote(quote: string, source?: Source): boolean {
  if (!source || !quote) return false;
  const q = norm(quote);
  return q.length >= 6 && norm(source.text).includes(q);
}

/** 为一个风险点挑一句知乎过来人原话：只在候选回答里逐字摘录 */
async function pickFor(r: Risk, pool: Source[], model: "zhida-fast-1p5" | "zhida-thinking-1p5"): Promise<Evidence | undefined> {
  if (!pool.length) return undefined;
  const srcs = pool.map((s) => `[${s.id}] 作者 ${s.author}：${s.text.slice(0, 700)}`).join("\n\n");
  const prompt = `风险点：${r.title}——${r.why}
下面是几篇知乎回答。请挑出一句最能佐证这个风险点的原话（过来人的经历、行内人的说法或具体规范都可以）。
quote 必须从回答中逐字复制一句（15-80字），一个字都不能改；实在没有相关内容才输出 {"source":"","quote":""}。不要检索。
只输出 JSON：{"source":"编号","quote":"逐字原话"}

${srcs}`;
  let raw = "";
  try {
    raw = await zhida(model, [{ role: "user", content: prompt }]);
    const p = extractJson(raw) as { source?: string; quote?: string };
    const source = pool.find((s) => s.id === p.source);
    if (!source || !p.quote) return undefined;
    return { source, quote: p.quote, verified: verifyQuote(p.quote, source) };
  } catch {
    await dumpRaw("evidence", raw);
    return undefined;
  }
}

/** 为每个风险点找知乎过来人原话：搜索与挑句都并行。未核对通过的引文不展示为「原话」。 */
export async function attachEvidence(risks: Risk[]): Promise<void> {
  const targets = risks.filter((r) => r.query).slice(0, 6);
  // 搜索接口有并发限制：依次搜索；挑句子并行
  const pools: Source[][] = [];
  for (const r of targets) {
    try {
      pools.push(toSources(await zhihuSearch(r.query, 8), `${r.id}-`).slice(0, 5));
    } catch {
      pools.push([]);
    }
  }
  await Promise.all(
    targets.map(async (r, i) => {
      // 快速模型挑不出逐字原话时，换深度思考模型再挑一次
      let ev = await pickFor(r, pools[i], "zhida-fast-1p5");
      if (!ev?.verified) ev = (await pickFor(r, pools[i], "zhida-thinking-1p5")) ?? ev;
      if (ev) r.evidence = ev;
    }),
  );
}

/** 通用：按话题搜知乎，挑一句逐字核对过的过来人原话（家装智能体用） */
export async function findExperience(query: string, topic: string): Promise<Evidence | undefined> {
  let pool: Source[] = [];
  try {
    pool = toSources(await zhihuSearch(query, 8), "Q-").slice(0, 5);
  } catch {
    return undefined;
  }
  const r = { id: "Q", level: "warn", title: topic, why: topic, items: [], ask: "", query } as Risk;
  let ev = await pickFor(r, pool, "zhida-fast-1p5");
  if (!ev?.verified) ev = (await pickFor(r, pool, "zhida-thinking-1p5")) ?? ev;
  return ev?.verified ? ev : undefined;
}
