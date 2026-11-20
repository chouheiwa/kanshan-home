// 知乎信号：
//   1. 每类「下单前要注意」的提示配上知乎相关讨论（数量 + 最高赞的两条），让风险提示有真实讨论可查；
//   2. 按方案找可以回答的知乎问题，业主可以带着自己的真实数据去回答（配家实录）。
// 结果缓存在 kv_cache（搜索 7 天、问题 1 天），省开放平台额度。搜索函数可注入，方便测试。
import { cacheGet, cacheSet } from "./db";
import { backend, questionRecommend, zhihuSearch, type QuestionItem, type SearchItem } from "./zhihu";
import { CN_NAME, findMarket } from "./home/markets";
import { findItem } from "./home/catalog";
import { findEstate } from "./home/estates";
import type { ComplianceIssue, ComplianceKind, Design } from "./home/types";

export type Thread = { title: string; url: string; author: string; votes: number; type: string };
export type Signal = { kind: ComplianceKind; query: string; count: number; top: Thread[] };
export type QuestionPick = { title: string; url: string; why: string };

type Search = (q: string, n: number) => Promise<SearchItem[]>;
type Recommend = (q: string, n: number) => Promise<QuestionItem[]>;

const DAY = 86_400_000;
const strip = (s: string) => (s ?? "").replace(/<[^>]+>/g, "");

/** 软广：留联系方式、报价咨询、专线招揽 */
export function looksLikeAd(it: SearchItem): boolean {
  const t = `${it.Title ?? ""} ${strip(it.ContentText ?? "")}`;
  return /(加|联系|咨询).{0,6}(微信|vx|v信|wx|电话|客服)|微信号|私信.{0,4}(报价|咨询)|一站式搞定|专线.{0,4}(招|欢迎)|免费(报价|咨询)|点击.{0,4}(链接|主页)/i.test(t);
}

/** 每类提示的知乎检索词（简体中文，按目的地替换地名） */
export function issueQueries(kind: ComplianceKind, market: string): string[] {
  const dest = CN_NAME[market] ?? findMarket(market)?.name["zh-Hans"] ?? "海外";
  switch (kind) {
    case "electric": return [`国内电器 带到${dest} 插头 认证`, "国内灯具 出口 插头 电压 认证"];
    case "size": return [`${dest} 床垫尺寸 国内床架`, "国内床 海外床垫 尺寸不合"];
    case "climate": return [`实木家具 ${dest} 潮湿 发霉 开裂`, "实木家具 热带 潮湿 开裂"];
    case "quarantine": return [`藤编家具 出口 ${dest} 检疫 熏蒸`, "家具出口 熏蒸 检疫"];
    case "fragile": return ["岩板 大理石 家具 海运 破损", "家具海运 破损 索赔"];
    case "access": return [`${dest} 搬家具 电梯 进不了门`, "沙发 进不了门 电梯 尺寸"];
    case "local": return market === "SG" ? ["新加坡 组屋 防空房 装修", "新加坡 HDB 装修 规定"] : [`${dest} 装修 规定 注意`];
    case "household": return ["大家庭 餐桌 多大 合适", "适老化 家具 沙发 坐高", "儿童 衣柜 防倾倒", "养猫 沙发 面料 推荐"];
  }
}

async function cachedSearch(q: string, search: Search): Promise<SearchItem[]> {
  const key = `zhihu:search:${q}`;
  const hit = cacheGet<SearchItem[]>(key);
  if (hit) return hit;
  const items = await search(q, 10);
  cacheSet(key, items, 7 * DAY);
  return items;
}

/** 一类提示的知乎讨论：依次试检索词，取第一个有结果的；去掉软广和太短的内容 */
export async function discussionFor(kind: ComplianceKind, market: string, search: Search = zhihuSearch): Promise<Signal | null> {
  for (const query of issueQueries(kind, market)) {
    let items: SearchItem[];
    try {
      items = await cachedSearch(query, search);
    } catch {
      continue;
    }
    const good = items.filter((it) => !looksLikeAd(it) && strip(it.ContentText).length >= 40 && it.Url);
    if (!good.length) continue;
    const top = [...good]
      .sort((a, b) => (b.VoteUpCount ?? 0) - (a.VoteUpCount ?? 0))
      .slice(0, 2)
      .map((it) => ({ title: (it.Title ?? "").replace(/\s*-\s*知乎$/, ""), url: it.Url, author: it.AuthorName || "知乎用户", votes: it.VoteUpCount ?? 0, type: it.ContentType }));
    return { kind, query, count: good.length, top };
  }
  return null;
}

/** 当前方案提示涉及的各类，各配一组知乎讨论（每类只查一次） */
export async function signalsFor(issues: ComplianceIssue[], market: string, search: Search = zhihuSearch): Promise<Signal[]> {
  const kinds = [...new Set(issues.filter((i) => i.level !== "info" || i.kind === "climate" || i.kind === "local").map((i) => i.kind))];
  const out = await Promise.all(kinds.map((k) => discussionFor(k, market, search)));
  return out.filter((x): x is Signal => !!x);
}

/** 回答链接 → 问题链接 */
export function questionUrl(url: string): string | null {
  const m = url.match(/https?:\/\/www\.zhihu\.com\/question\/(\d+)/);
  return m ? `https://www.zhihu.com/question/${m[1]}` : null;
}

/** 按方案找值得回答的知乎问题：搜索结果里的回答反推问题 + 问题推荐里标题相关的 */
export async function questionsFor(d: Design, search: Search = zhihuSearch, recommend: Recommend = questionRecommend): Promise<QuestionPick[]> {
  const dest = CN_NAME[d.market] ?? "海外";
  const estate = findEstate(d.estateId);
  const cats = [...new Set(d.placements.map((p) => findItem(p.itemId)?.category).filter(Boolean))];
  const queries = [
    { q: `国内买家具 海运到${dest} 值得吗`, why: "海运家具" },
    ...(estate?.kind === "BTO" || d.market === "SG" ? [{ q: "新加坡 BTO 装修 家具 预算", why: "BTO 装修" }] : []),
    ...(cats.includes("sofa") ? [{ q: "佛山买沙发 经验", why: "佛山买沙发" }] : []),
    ...(cats.includes("bed") ? [{ q: "实木床 怎么选 工厂", why: "选床" }] : []),
  ].slice(0, 4);
  const key = `zhihu:questions:${d.market}:${queries.map((x) => x.q).join("|")}`;
  const hit = cacheGet<QuestionPick[]>(key);
  if (hit) return hit;
  const seen = new Set<string>();
  const out: QuestionPick[] = [];
  const relevant = /家具|装修|海运|搬家|沙发|床|BTO|组屋|装潢/;
  for (const { q, why } of queries) {
    try {
      for (const it of await search(q, 10)) {
        const url = it.ContentType === "Answer" ? questionUrl(it.Url) : null;
        if (!url || seen.has(url) || looksLikeAd(it)) continue;
        seen.add(url);
        out.push({ title: (it.Title ?? "").replace(/\s*-\s*知乎$/, ""), url, why });
      }
    } catch {}
  }
  try {
    for (const it of await recommend(`${dest} 家具`, 10)) {
      const url = questionUrl(it.Url);
      if (!url || seen.has(url) || !relevant.test(it.Title)) continue;
      seen.add(url);
      out.push({ title: it.Title, url, why: "知乎推荐" });
    }
  } catch {}
  const picks = out.slice(0, 8);
  cacheSet(key, picks, DAY);
  return picks;
}

export const zhihuAvailable = () => backend() !== "none";
