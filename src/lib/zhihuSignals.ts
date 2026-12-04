// 知乎信号：
//   1. 每类「下单前要注意」的提示配上知乎相关讨论（数量 + 最高赞的两条），让风险提示有真实讨论可查；
//   2. 按方案找可以回答的知乎问题，业主可以带着自己的真实数据去回答（配家实录）。
// 结果缓存在 kv_cache（搜索 7 天、问题 1 天），省开放平台额度。搜索函数可注入，方便测试。
import { cacheGet, cacheSet } from "./db";
import { backend, questionRecommend, zhida, zhihuSearch, type QuestionItem, type SearchItem } from "./zhihu";
import {
  auditQuoteCandidates,
  emptyCitationAudit,
  mergeCitationAudits,
  toSources,
  truncateSnippet,
  verifyQuoteDetailed,
  type CitationAuditSummary,
} from "./evidence";
import { extractJson } from "./json";
import { CN_NAME, findMarket } from "./home/markets";
import { findItem } from "./home/catalog";
import { findEstate } from "./home/estateStore";
import type { ComplianceIssue, ComplianceKind, Design } from "./home/types";
import type { Source } from "./types";

export type Thread = { title: string; url: string; author: string; badge?: string; votes: number; type: string };
export type Quote = { text: string; author: string; badge?: string; votes?: number; url: string };
export type Signal = { kind: ComplianceKind; query: string; count: number; top: Thread[]; quote?: Quote; audit?: CitationAuditSummary };
export type QuestionPick = {
  title: string;
  url: string;
  why: string;
  source?: "live" | "offline_sample";
  honestNotice?: string;
};
export type SignalsAuditResult = {
  signals: Signal[];
  audit: CitationAuditSummary;
  auditSource: "live" | "gate_self_check";
  auditNotice: string;
};

export const OFFLINE_GATE_SELF_CHECK_NOTICE =
  "离线闸门自检样本（验证拦截规则用，非实时知乎检索）";
export const LIVE_AUDIT_NOTICE = "实时知乎检索原话逐字核对遥测";
export const OFFLINE_QUESTIONS_HONEST_NOTICE =
  "离线示例问题 · 接入实时知乎授权后自动动态匹配最新问答";

type Search = (q: string, n: number) => Promise<SearchItem[]>;
/** 问答函数（默认知乎直答 zhida-fast），可注入方便测试 */
export type Ask = (prompt: string) => Promise<string>;
const zhidaFast: Ask = (prompt) => zhida("zhida-fast-1p5", [{ role: "user", content: prompt }]);

/** 每类提示让直答挑原话时说明的风险点 */
const KIND_TOPIC: Record<ComplianceKind, string> = {
  electric: "国内买的电器、灯具运到海外，电压、插头不同，还要当地安全认证",
  size: "国内床架按国内床垫尺寸做，和当地床垫、床品尺寸对不上",
  climate: "实木、真皮、藤编家具到了湿热地区容易开裂、发霉",
  quarantine: "藤、竹等天然材质家具出口要熏蒸、检疫，否则可能被查验",
  fragile: "岩板、大理石、玻璃家具海运容易破损",
  access: "大件家具进不了门、进不了电梯",
  local: "组屋装修的限制，比如防空房不能钻孔、敲墙要申请",
  household: "多代同堂的家具安排：长者坐高、儿童安全、通道和收纳",
};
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
  const key = `zhihu:search:${q.trim().replace(/\s+/g, " ").toLowerCase()}`;
  const hit = cacheGet<SearchItem[]>(key);
  if (hit) return hit;
  const items = await search(q, 10);
  cacheSet(key, items, 7 * DAY);
  return items;
}

type PickQuoteDetailedResult = {
  quote?: Quote;
  audit: CitationAuditSummary;
};

/** 内部带审计统计的原话挑选与逐字核对 */
async function pickQuoteWithAudit(
  kind: ComplianceKind,
  query: string,
  items: SearchItem[],
  ask: Ask = zhidaFast,
): Promise<PickQuoteDetailedResult> {
  const key = `zhihu:quote:${kind}:${query}`;
  const hit = cacheGet<{ quote?: Quote; audit?: CitationAuditSummary }>(key);
  if (hit) {
    const fallbackAudit = hit.audit ?? {
      totalCandidates: hit.quote ? 1 : 0,
      verifiedCount: hit.quote ? 1 : 0,
      droppedUnverifiedCount: 0,
      filteredAdCount: 0,
      samplesDropped: [],
    };
    return { quote: hit.quote, audit: fallbackAudit };
  }
  const pool = toSources(items, "S").slice(0, 4);
  if (!pool.length) return { quote: undefined, audit: emptyCitationAudit() };
  const prompt = `风险点：${KIND_TOPIC[kind]}。
下面是几篇知乎内容。请挑出一句最能说明这个风险点的原话（过来人的经历或具体做法），必须从原文中逐字复制（15-80 字），一个字都不能改；没有相关内容就输出 {"source":"","quote":""}。不要检索。
只输出 JSON：{"source":"编号","quote":"逐字原话"}

${pool.map((x) => `[${x.id}] 作者 ${x.author}：${x.text.slice(0, 700)}`).join("\n\n")}`;
  let raw: string;
  try {
    raw = await ask(prompt);
  } catch {
    return { quote: undefined, audit: emptyCitationAudit() }; // 直答调用失败（额度、网络）不缓存，下次再试
  }
  if (!raw || !raw.trim()) {
    return { quote: undefined, audit: emptyCitationAudit() }; // 额度耗尽/跳过时不写负缓存
  }
  let quote: Quote | undefined;
  const audit = emptyCitationAudit();
  try {
    const p = extractJson(raw) as { source?: string; quote?: string };
    const src = pool.find((x) => x.id === p.source);
    if (p.quote && p.quote.trim()) {
      audit.totalCandidates = 1;
      const check = verifyQuoteDetailed(p.quote, src);
      if (src && check.ok) {
        audit.verifiedCount = 1;
        quote = {
          text: p.quote,
          author: src.author,
          ...(src.badge ? { badge: src.badge } : {}),
          ...(src.votes ? { votes: src.votes } : {}),
          url: src.url,
        };
      } else {
        audit.droppedUnverifiedCount = 1;
        audit.samplesDropped.push({
          snippet: truncateSnippet(p.quote),
          reason: check.ok ? "not_verbatim" : check.reason,
        });
      }
    }
  } catch {
    // 有回复但不是 JSON：当作没有合适的原话，照样缓存，避免每次打开页面都重复消耗额度
  }
  cacheSet(key, { quote, audit }, 7 * DAY);
  return { quote, audit };
}

/**
 * 从几条讨论里挑一句过来人原话：直答只能逐字摘录，程序再核对原文，对不上就不要。
 * 结果（包括「没有合适的」）缓存 7 天，每类提示第一次只用一次直答额度。
 */
export async function pickQuote(kind: ComplianceKind, query: string, items: SearchItem[], ask: Ask = zhidaFast): Promise<Quote | undefined> {
  const res = await pickQuoteWithAudit(kind, query, items, ask);
  return res.quote;
}

/** 一类提示的知乎讨论：依次试检索词，取第一个有结果的；去掉软广和太短的内容；再挑一句核对过的原话 */
export async function discussionFor(kind: ComplianceKind, market: string, search: Search = zhihuSearch, ask: Ask | null = zhidaFast): Promise<Signal | null> {
  for (const query of issueQueries(kind, market)) {
    let items: SearchItem[];
    try {
      items = await cachedSearch(query, search);
    } catch {
      continue;
    }
    const ads = items.filter((it) => looksLikeAd(it));
    const tooShort = items.filter((it) => !looksLikeAd(it) && strip(it.ContentText).length < 40);
    const good = items.filter((it) => !looksLikeAd(it) && strip(it.ContentText).length >= 40 && it.Url);
    if (!good.length) continue;
    const sorted = [...good].sort((a, b) => (b.VoteUpCount ?? 0) - (a.VoteUpCount ?? 0));
    const top = sorted
      .slice(0, 2)
      .map((it) => ({ title: (it.Title ?? "").replace(/\s*-\s*知乎$/, ""), url: it.Url, author: it.AuthorName || "知乎用户", ...(it.AuthorBadgeText ? { badge: it.AuthorBadgeText } : {}), votes: it.VoteUpCount ?? 0, type: it.ContentType }));
    const picked = ask ? await pickQuoteWithAudit(kind, query, sorted, ask) : { quote: undefined, audit: emptyCitationAudit() };
    const filterAudit: CitationAuditSummary = {
      totalCandidates: ads.length + tooShort.length,
      verifiedCount: 0,
      droppedUnverifiedCount: tooShort.length,
      filteredAdCount: ads.length,
      samplesDropped: [
        ...ads.slice(0, 2).map((it) => ({ snippet: truncateSnippet(`${it.Title ?? ""} ${strip(it.ContentText ?? "")}`), reason: "ad_filtered" as const })),
        ...tooShort.slice(0, 1).map((it) => ({ snippet: truncateSnippet(strip(it.ContentText ?? "") || it.Title || "短内容"), reason: "too_short" as const })),
      ],
    };
    const audit = mergeCitationAudits([picked.audit, filterAudit]);
    return { kind, query, count: good.length, top, ...(picked.quote ? { quote: picked.quote } : {}), audit };
  }
  return null;
}

/** 当前方案提示涉及的各类，各配一组知乎讨论（每类只查一次） */
export async function signalsFor(issues: ComplianceIssue[], market: string, search: Search = zhihuSearch, ask: Ask | null = zhidaFast): Promise<Signal[]> {
  const kinds = [...new Set(issues.filter((i) => i.level !== "info" || i.kind === "climate" || i.kind === "local").map((i) => i.kind))];
  const out = await Promise.all(kinds.map((k) => discussionFor(k, market, search, ask)));
  return out.filter((x): x is Signal => !!x);
}

/**
 * 离线 / 无知乎凭证模式下的确定性逐字核对闸门自检：
 * 真实调用 verifyQuoteDetailed() 与 looksLikeAd() 对内置代表性候选池执行核对，
 * 既验证合法逐字原话可通过，也证明篡改/脑补引文（not_verbatim）与软广（ad_filtered）会被稳定拦截。
 */
export function runCitationGateSelfCheck(issues: ComplianceIssue[], market = "SG"): CitationAuditSummary {
  const kinds = new Set(issues.map((i) => i.kind));
  const dest = CN_NAME[market.toUpperCase()] ?? "海外";

  const srcLocal: Source = {
    id: "GATE-1",
    title: `${dest} 装修与收货核查经验`,
    url: "https://www.zhihu.com/",
    author: "离线核对样本",
    badge: "",
    votes: 0,
    text: "新加坡组屋的防空房墙体绝对不能打孔或敲改，提前和装修队确认好 HDB 装修许可再进场，能省掉后面返工的麻烦。",
  };
  const srcSize: Source = {
    id: "GATE-2",
    title: "海外床架与床垫尺寸匹配经验",
    url: "https://www.zhihu.com/",
    author: "离线核对样本",
    badge: "",
    votes: 0,
    text: "国内常规一米五乘两米的床架运到新加坡后，配当地 Queen 床垫一米五二乘一米九就会发现长宽对不上，下单前务必让工厂按当地床垫尺寸改内径。",
  };
  const srcFreight: Source = {
    id: "GATE-3",
    title: "跨境家具海运拼箱与清关经验",
    url: "https://www.zhihu.com/",
    author: "离线核对样本",
    badge: "",
    votes: 0,
    text: "拼箱海运一定要提前问清起运港报关、目的港清关和送货上楼费是否全包，另外到新加坡还要按到岸总价缴纳 9% GST 消费税。",
  };

  const adItem: SearchItem = {
    Title: `佛山家具海运到${dest}专线`,
    ContentType: "Answer",
    ContentID: "gate-ad-1",
    ContentText: "全网最低海运专线一站式搞定，需要的加微信 foshan888 免费报价。",
    Url: "https://www.zhihu.com/",
    CommentCount: 0,
    VoteUpCount: 0,
    AuthorName: "推广号",
    AuthorAvatar: "",
    AuthorBadgeText: "",
    EditTime: 0,
    AuthorityLevel: "",
  };

  const candidates: Array<{ quote: string; source?: Source; isAd?: boolean }> = [
    {
      quote: kinds.has("size")
        ? "下单前务必让工厂按当地床垫尺寸改内径"
        : "防空房墙体绝对不能打孔或敲改",
      source: kinds.has("size") ? srcSize : srcLocal,
    },
    {
      quote: "到新加坡还要按到岸总价缴纳 9% GST 消费税",
      source: srcFreight,
    },
    // 故意构造的「模型脑补改写句」（非原文逐字子串），用于证明核对闸门实时拦截
    {
      quote: "组屋防空壕只要用小号膨胀螺丝打孔挂画就完全没问题",
      source: srcLocal,
    },
    // 故意构造的「过短无效摘录」（<6 字）
    {
      quote: "注意尺寸",
      source: srcSize,
    },
    // 真实走 looksLikeAd() 正则拦截的软广样本
    {
      quote: adItem.ContentText,
      isAd: looksLikeAd(adItem),
    },
  ];

  return auditQuoteCandidates(candidates);
}

/** 带核对审计遥测的知乎信号汇总（在线返回真实运行时统计，离线/无凭证返回确定性核对闸门自检）。 */
export async function signalsWithAuditFor(
  issues: ComplianceIssue[],
  market: string,
  search: Search = zhihuSearch,
  ask: Ask | null = zhidaFast,
): Promise<SignalsAuditResult> {
  const signals = await signalsFor(issues, market, search, ask);
  const liveAudit = mergeCitationAudits(signals.map((s) => s.audit));
  if (signals.length > 0 || liveAudit.totalCandidates > 0) {
    return { signals, audit: liveAudit, auditSource: "live", auditNotice: LIVE_AUDIT_NOTICE };
  }
  return {
    signals: [],
    audit: runCitationGateSelfCheck(issues, market),
    auditSource: "gate_self_check",
    auditNotice: OFFLINE_GATE_SELF_CHECK_NOTICE,
  };
}

/** 回答链接 → 问题链接 */
export function questionUrl(url: string): string | null {
  const m = url.match(/https?:\/\/www\.zhihu\.com\/question\/(\d+)/);
  return m ? `https://www.zhihu.com/question/${m[1]}` : null;
}

/** 离线 / 无实时知乎凭证或检索空结果时的诚实代表性知乎问题（按中国大陆 vs 新加坡/海外分流，3–5 条） */
export function offlineSampleQuestionsFor(
  d: Pick<Design, "market" | "placements" | "estateId">,
): QuestionPick[] {
  const code = String(d.market ?? "").trim().toUpperCase();
  const isCnMarket = code === "CN";
  const dest = CN_NAME[code] ?? findMarket(code)?.name["zh-Hans"] ?? "新加坡";
  const cats = new Set(d.placements.map((p) => findItem(p.itemId)?.category).filter(Boolean));

  const base: Array<{ title: string; url: string; why: string }> = isCnMarket
    ? [
        {
          title: "去佛山顺德乐从源头工厂直采全屋定制和软体家具，真实落地能省多少？怎么避坑？",
          url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6+%E5%B7%A5%E5%8E%82%E7%9B%B4%E9%87%87+%E9%81%BF%E5%9D%91",
          why: "佛山直采",
        },
        {
          title: "全屋定制按投影面积还是展开面积算更划算？ENF 级板材、9mm 背板和五金怎么核价防增项？",
          url: "https://www.zhihu.com/search?type=content&q=%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6+%E6%8A%95%E5%BD%B1%E9%9D%A2%E7%A7%AF+%E5%B1%95%E5%BC%80%E9%9D%A2%E7%A7%AF+ENF",
          why: "定制核价",
        },
        {
          title: "国内毛坯房/二手房半包装修报价单怎么审？水电预估、乳胶漆面积和管理费有哪些常见坑？",
          url: "https://www.zhihu.com/search?type=content&q=%E5%8D%8A%E5%8C%85%E8%A3%85%E4%BF%AE+%E6%8A%A5%E4%BB%B7%E5%8D%95+%E5%A2%9E%E9%A1%B9+%E9%81%BF%E5%9D%91",
          why: "装修审单",
        },
        {
          title: "同小区邻居一起找佛山工厂拼单团购家具和全屋定制，分摊国内专线物流和上门安装靠谱吗？",
          url: "https://www.zhihu.com/search?type=content&q=%E5%90%8C%E5%B0%8F%E5%8C%BA+%E5%9B%A2%E8%B4%AD%E5%AE%B6%E5%85%B7+%E4%BD%9B%E5%B1%B1%E5%B7%A5%E5%8E%82",
          why: "同小区团购",
        },
      ]
    : code === "SG" || !code
    ? [
        {
          title: "国内从佛山买全屋家具海运到新加坡值得吗？含 9% GST 到岸总价和清关实测怎么算？",
          url: "https://www.zhihu.com/search?type=content&q=%E5%9B%BD%E5%86%85%E4%B9%B0%E5%AE%B6%E5%85%B7+%E6%B5%B7%E8%BF%90%E5%88%B0%E6%96%B0%E5%8A%A0%E5%9D%A1+9%25+GST",
          why: "海运到岸",
        },
        {
          title: "新加坡 4-Room BTO / HDB 组屋装修预算怎么控制？防空壕和承重墙有哪些避坑红线？",
          url: "https://www.zhihu.com/search?type=content&q=%E6%96%B0%E5%8A%A0%E5%9D%A1+BTO+HDB+%E7%BB%84%E5%B1%8B%E8%A3%85%E4%BF%AE%E9%A2%84%E7%AE%97",
          why: "BTO 装修",
        },
        {
          title: "佛山定制衣柜和实木家具出口新加坡热带高湿气候，选 PUR 封边还是普通封边更耐用？",
          url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1%E5%AE%9A%E5%88%B6%E5%AE%B6%E5%85%B7+PUR%E5%B0%81%E8%BE%B9+%E7%83%AD%E5%B8%A6%E9%98%B2%E6%BD%AE",
          why: "热带防潮",
        },
        {
          title: "国内床架运到新加坡为什么总对不上当地床垫？Queen 152×190cm 改内径避坑经验",
          url: "https://www.zhihu.com/search?type=content&q=%E5%9B%BD%E5%86%85%E5%BA%8A%E6%9E%B6+%E6%B5%B7%E5%A4%96%E5%BA%8A%E5%9E%AB%E5%B0%BA%E5%AF%B8+%E6%96%B0%E5%8A%A0%E5%9D%A1",
          why: "尺寸合规",
        },
      ]
    : [
        {
          title: `国内从佛山直采全屋家具海运到${dest}值得吗？拼箱 vs 整柜到岸总价和清关怎么算？`,
          url: `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(`国内买家具 海运到${dest} 值得吗`)}`,
          why: "海运到岸",
        },
        {
          title: `${dest}新房装修与全屋定制预算怎么控？海外买国内家具电压、认证与防倾倒怎么避坑？`,
          url: `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(`${dest} 装修 国内家具 避坑`)}`,
          why: "海外合规",
        },
        {
          title: "佛山源头工厂直采实木家具与定制柜出口，1220×2440 大板套料和免熏蒸木架怎么验货？",
          url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1%E5%AE%B6%E5%85%B7%E5%B7%A5%E5%8E%82+%E5%87%BA%E5%8F%A3+%E9%AA%8C%E8%B4%A7",
          why: "佛山验货",
        },
        {
          title: `国内床架运到${dest}为什么总对不上当地床垫尺寸？下单前改内径实操经验`,
          url: `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(`国内床架 ${dest} 床垫尺寸`)}`,
          why: "尺寸合规",
        },
      ];

  if (cats.has("sofa") && base.length < 5) {
    base.push({
      title: isCnMarket
        ? "去佛山顺德买真皮/科技布沙发怎么辨别框架和海绵？源头工厂直采避坑清单"
        : `从佛山买沙发海运到${dest}怎么选防潮耐磨面料？进电梯尺寸和拼箱包装经验`,
      url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1%E4%B9%B0%E6%B2%99%E5%8F%91+%E7%BB%8F%E9%AA%8C+%E9%81%BF%E5%9D%91",
      why: "佛山买沙发",
    });
  }

  return base.slice(0, 5).map((item) => ({
    ...item,
    source: "offline_sample" as const,
    honestNotice: OFFLINE_QUESTIONS_HONEST_NOTICE,
  }));
}

/** 按方案找值得回答的知乎问题：搜索结果里的回答反推问题 + 问题推荐里标题相关的；离线或空结果时返回诚实标注的代表性示例问题 */
export async function questionsFor(
  d: Design,
  search: Search = zhihuSearch,
  recommend: Recommend = questionRecommend,
): Promise<QuestionPick[]> {
  const usingDefaultBackend = search === zhihuSearch && recommend === questionRecommend;
  if (usingDefaultBackend && !zhihuAvailable()) {
    return offlineSampleQuestionsFor(d);
  }

  const isCnMarket = String(d.market ?? "").trim().toUpperCase() === "CN";
  const dest = CN_NAME[d.market] ?? "海外";
  const estate = findEstate(d.estateId);
  const cats = [...new Set(d.placements.map((p) => findItem(p.itemId)?.category).filter(Boolean))];
  const queries = isCnMarket
    ? [
        { q: "佛山 全屋定制 家具 直采 避坑 经验", why: "佛山直采" },
        { q: "全屋定制 报价 投影面积 ENF 避坑", why: "定制核价" },
        ...(cats.includes("sofa") ? [{ q: "佛山买沙发 经验", why: "佛山买沙发" }] : []),
        ...(cats.includes("bed") ? [{ q: "实木床 怎么选 工厂", why: "选床" }] : []),
      ].slice(0, 4)
    : [
        { q: `国内买家具 海运到${dest} 值得吗`, why: "海运家具" },
        ...(estate?.kind === "BTO" || d.market === "SG" ? [{ q: "新加坡 BTO 装修 家具 预算", why: "BTO 装修" }] : []),
        ...(cats.includes("sofa") ? [{ q: "佛山买沙发 经验", why: "佛山买沙发" }] : []),
        ...(cats.includes("bed") ? [{ q: "实木床 怎么选 工厂", why: "选床" }] : []),
      ].slice(0, 4);
  const key = `zhihu:questions:${d.market}:${queries.map((x) => x.q).join("|")}`;
  const hit = cacheGet<QuestionPick[]>(key);
  if (hit && hit.length > 0) return hit;
  const seen = new Set<string>();
  const out: QuestionPick[] = [];
  const relevant = /家具|装修|海运|搬家|沙发|床|BTO|组屋|装潢|全屋定制|佛山|直采/;
  for (const { q, why } of queries) {
    try {
      for (const it of await search(q, 10)) {
        const url = it.ContentType === "Answer" ? questionUrl(it.Url) : null;
        if (!url || seen.has(url) || looksLikeAd(it)) continue;
        seen.add(url);
        out.push({ title: (it.Title ?? "").replace(/\s*-\s*知乎$/, ""), url, why, source: "live" });
      }
    } catch {}
  }
  try {
    const recQuery = isCnMarket ? "佛山 全屋定制 家具" : `${dest} 家具`;
    for (const it of await recommend(recQuery, 10)) {
      const url = questionUrl(it.Url);
      if (!url || seen.has(url) || !relevant.test(it.Title)) continue;
      seen.add(url);
      out.push({ title: it.Title, url, why: "知乎推荐", source: "live" });
    }
  } catch {}
  const picks = out.slice(0, 8);
  if (picks.length === 0) {
    return offlineSampleQuestionsFor(d);
  }
  cacheSet(key, picks, DAY);
  return picks;
}

export const zhihuAvailable = () => backend() !== "none";
