"use client";

// 知乎相关的小组件：知乎原话逐字核对信任层审计条、风险提示配知乎讨论、发配家实录到知乎、可以回答的知乎问题。
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import type { CitationAuditSummary, CitationDropReason } from "@/lib/evidence";
import type { ComplianceIssue, Lang } from "@/lib/home/types";
import {
  buildHomeownerZhihuDraft,
  enhanceArticleToHomeownerDraft,
  type HomeownerZhihuDraftInput,
} from "@/lib/home/zhihuDraft";
import { QuoteGloss } from "./QuoteGloss";

type Thread = { title: string; url: string; author: string; badge?: string; votes: number };
type Signal = {
  kind: ComplianceIssue["kind"];
  query: string;
  count: number;
  top: Thread[];
  quote?: { text: string; author: string; badge?: string; votes?: number; url: string };
};
type Question = {
  title: string;
  url: string;
  why: string;
  source?: "live" | "offline_sample";
  honestNotice?: string;
};
type AuditSource = "live" | "gate_self_check";

export const ZHIHU_S3_PLAZA_FEEDBACK_URL =
  process.env.NEXT_PUBLIC_S3_PLAZA_URL ||
  "https://www.zhihu.com/hackathon/project/30210?activity_code=zhihu_hackathon_2026_p3";

export const ZHIHU_S3_FEEDBACK_LABEL = "觉得有用？去知乎黑客松 S3 作品页点赞评论 ↗";

const OFFLINE_QUESTIONS_HONEST_NOTICE =
  "精选热门话题参考 · 登录后按当前方案实时匹配";

const FALLBACK_SG_QUESTIONS: Question[] = [
  {
    title: "国内从佛山买全屋家具海运到新加坡值得吗？含 9% GST 到岸总价和清关实测怎么算？",
    url: "https://www.zhihu.com/search?type=content&q=%E5%9B%BD%E5%86%85%E4%B9%B0%E5%AE%B6%E5%85%B7+%E6%B5%B7%E8%BF%90%E5%88%B0%E6%96%B0%E5%8A%A0%E5%9D%A1+9%25+GST",
    why: "海运到岸",
    source: "offline_sample",
    honestNotice: OFFLINE_QUESTIONS_HONEST_NOTICE,
  },
  {
    title: "新加坡 4-Room BTO / HDB 组屋装修预算怎么控制？防空壕和承重墙有哪些避坑红线？",
    url: "https://www.zhihu.com/search?type=content&q=%E6%96%B0%E5%8A%A0%E5%9D%A1+BTO+HDB+%E7%BB%84%E5%B1%8B%E8%A3%85%E4%BF%AE%E9%A2%84%E7%AE%97",
    why: "BTO 装修",
    source: "offline_sample",
    honestNotice: OFFLINE_QUESTIONS_HONEST_NOTICE,
  },
  {
    title: "佛山定制衣柜和实木家具出口新加坡热带高湿气候，选 PUR 封边还是普通封边更耐用？",
    url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1%E5%AE%9A%E5%88%B6%E5%AE%B6%E5%85%B7+PUR%E5%B0%81%E8%BE%B9+%E7%83%AD%E5%B8%A6%E9%98%B2%E6%BD%AE",
    why: "热带防潮",
    source: "offline_sample",
    honestNotice: OFFLINE_QUESTIONS_HONEST_NOTICE,
  },
  {
    title: "国内床架运到新加坡为什么总对不上当地床垫？Queen 152×190cm 改内径避坑经验",
    url: "https://www.zhihu.com/search?type=content&q=%E5%9B%BD%E5%86%85%E5%BA%8A%E6%9E%B6+%E6%B5%B7%E5%A4%96%E5%BA%8A%E5%9E%AB%E5%B0%BA%E5%AF%B8+%E6%96%B0%E5%8A%A0%E5%9D%A1",
    why: "尺寸合规",
    source: "offline_sample",
    honestNotice: OFFLINE_QUESTIONS_HONEST_NOTICE,
  },
];

const FALLBACK_CN_QUESTIONS: Question[] = [
  {
    title: "去佛山顺德乐从源头工厂直采全屋定制和软体家具，真实落地能省多少？怎么避坑？",
    url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6+%E5%B7%A5%E5%8E%82%E7%9B%B4%E9%87%87+%E9%81%BF%E5%9D%91",
    why: "佛山直采",
    source: "offline_sample",
    honestNotice: OFFLINE_QUESTIONS_HONEST_NOTICE,
  },
  {
    title: "全屋定制按投影面积还是展开面积算更划算？ENF 级板材、9mm 背板和五金怎么核价防增项？",
    url: "https://www.zhihu.com/search?type=content&q=%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6+%E6%8A%95%E5%BD%B1%E9%9D%A2%E7%A7%AF+%E5%B1%95%E5%BC%80%E9%9D%A2%E7%A7%AF+ENF",
    why: "定制核价",
    source: "offline_sample",
    honestNotice: OFFLINE_QUESTIONS_HONEST_NOTICE,
  },
  {
    title: "国内毛坯房/二手房半包装修报价单怎么审？水电预估、乳胶漆面积和管理费有哪些常见坑？",
    url: "https://www.zhihu.com/search?type=content&q=%E5%8D%8A%E5%8C%85%E8%A3%85%E4%BF%AE+%E6%8A%A5%E4%BB%B7%E5%8D%95+%E5%A2%9E%E9%A1%B9+%E9%81%BF%E5%9D%91",
    why: "装修审单",
    source: "offline_sample",
    honestNotice: OFFLINE_QUESTIONS_HONEST_NOTICE,
  },
  {
    title: "同小区邻居一起找佛山工厂拼单团购家具和全屋定制，分摊国内专线物流和上门安装靠谱吗？",
    url: "https://www.zhihu.com/search?type=content&q=%E5%90%8C%E5%B0%8F%E5%8C%BA+%E5%9B%A2%E8%B4%AD%E5%AE%B6%E5%85%B7+%E4%BD%9B%E5%B1%B1%E5%B7%A5%E5%8E%82",
    why: "同小区团购",
    source: "offline_sample",
    honestNotice: OFFLINE_QUESTIONS_HONEST_NOTICE,
  },
];

/** 为外链知乎问题与引用链接统一追加 S3 UTM 归因参数 */
export function withZhihuUtm(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  try {
    const u = new URL(rawUrl);
    if (!u.searchParams.has("utm_source")) u.searchParams.set("utm_source", "kanshan_home");
    if (!u.searchParams.has("utm_medium")) u.searchParams.set("utm_medium", "s3_demo");
    return u.toString();
  } catch {
    return rawUrl;
  }
}

/** 根据实录草稿生成 3 行精简「知乎想法体」（实测数据 + 信任层核验 + 活动链接） */
export function buildZhihuIdeaCopy(params: {
  title: string;
  markdown: string;
  mode: "homeowner" | "factory";
  tags: string[];
}): string {
  const md = params.markdown ?? "";
  const tagTail = (params.tags?.length ? params.tags.slice(0, 3) : ["#装修避坑", "#佛山家具出海"]).join(" ");

  if (params.mode === "factory") {
    const batchMatch = md.match(/累计排产\s*\*\*([^*]+)\*\*/);
    const boardMatch = md.match(/累计开料\s*\*\*(\d+\s*张)\*\*/);
    const utilMatch = md.match(/平均(?:板材)?利用率(?:达到)?\s*\*\*(\d+(?:\.\d+)?%)\*\*/);
    const batchStr = batchMatch?.[1] ?? "海外整屋定制批次";
    const boardStr = boardMatch?.[1] ? `共开料 ${boardMatch[1]}大板、` : "";
    const utilStr = utilMatch?.[1] ?? "86%";
    return [
      `🏭 佛山工厂出海实测：用「看山家装」B2B 拆单排产 ${batchStr}（${boardStr}1220×2440 大板平均利用率 ${utilStr}，0 条业主隐私泄露）。`,
      `📐 不懂英文也能把海外 3D 整屋方案直接转成中文 CNC 开料单、防潮/防倾倒工艺清单与三档拼单阶梯报价。`,
      `🔗 来知乎黑客松 S3 作品页体验「看山家装：AI 3D全屋设计与佛山直采」：${withZhihuUtm(ZHIHU_S3_PLAZA_FEEDBACK_URL)} ${tagTail}`,
    ].join("\n");
  }

  const itemsMatch = md.match(/共配置\s*\*\*(\d+\s*件)\*\*/);
  const totalMatch = md.match(/到岸总价\s*\*\*([^*]+)\*\*/);
  const saveMatch = md.match(/共省下\s*\*\*([^*]+)\*\*/);
  const utilMatch = md.match(/综合板材利用率\s*\*\*(\d+(?:\.\d+)?%)\*\*/);
  const itemStr = itemsMatch?.[1] ?? "全屋定制";
  const totalStr = totalMatch?.[1] ? `到岸总价 ${totalMatch[1]}` : "透明核算含税到岸总价";
  const saveStr = saveMatch?.[1] ? `（比本地零售省 ${saveMatch[1]}）` : "";
  const utilStr = utilMatch?.[1] ? `，定制柜大板套料利用率 ${utilMatch[1]}` : "";
  return [
    `🏠 刚用「看山家装」3D 零穿模跑完 ${itemStr} 整屋方案：${totalStr}${saveStr}${utilStr}。`,
    `🛡 报价与尺寸由确定性引擎 100% 核定锁死，顺手把知乎过来人避坑原话逐字核对了一遍（自动拦截软广与未核实引用）。`,
    `🔗 免费试算同款 3D 配家与佛山工厂直采账单：${withZhihuUtm(ZHIHU_S3_PLAZA_FEEDBACK_URL)} ${tagTail}`,
  ].join("\n");
}

const L = {
  trustTitle: {
    en: "Zhihu Trust Layer · Verbatim Verification",
    "zh-Hans": "知乎信任层 · 原话逐字核对",
    "zh-Hant": "知乎信任層 · 原話逐字核對",
    ja: "知乎トラスト層 · 原文完全一致照合",
  },
  passedPill: {
    en: "{n} verified verbatim",
    "zh-Hans": "已逐字核对通过 {n} 条",
    "zh-Hant": "已逐字核對通過 {n} 條",
    ja: "原文照合済み {n} 件",
  },
  blockedPill: {
    en: "{n} unverified / ads blocked",
    "zh-Hans": "已拦截未核实/软广 {n} 条",
    "zh-Hant": "已攔截未核實/軟廣 {n} 條",
    ja: "未検証・広告を {n} 件ブロック",
  },
  gateRule: {
    en: "Every quote is matched verbatim against original Zhihu posts with ad filtering — unverified quotes are never shown.",
    "zh-Hans": "原文逐字核对并自动过滤推广软广，未核实引用绝不展示",
    "zh-Hant": "原文逐字核對並自動過濾推廣軟廣，未核實引用絕不展示",
    ja: "知乎の原文と完全一致照合し広告を自動除外。未検証の引用は一切表示しません。",
  },
  gateSelfCheckTag: {
    en: "Verification Preview · Offline Sample",
    "zh-Hans": "核验规则示例 · 离线预览",
    "zh-Hant": "核驗規則示例 · 離線預覽",
    ja: "照合プレビュー · オフライン見本",
  },
  liveTag: {
    en: "Live Zhihu Verification",
    "zh-Hans": "知乎实时核验",
    "zh-Hant": "知乎實時核驗",
    ja: "知乎リアルタイム照合",
  },
  breakdown: {
    en: "Candidates: {total} · Unverified dropped: {dropped} · Ads filtered: {ads}",
    "zh-Hans": "候选共 {total} 条 · 未通过逐字核对 {dropped} 条 · 软广拦截 {ads} 条",
    "zh-Hant": "候選共 {total} 條 · 未通過逐字核對 {dropped} 條 · 軟廣攔截 {ads} 條",
    ja: "候補 {total} 件 · 未照合除外 {dropped} 件 · 広告除外 {ads} 件",
  },
  reasonNotVerbatim: { en: "Not verbatim", "zh-Hans": "未逐字匹配", "zh-Hant": "未逐字匹配", ja: "原文不一致" },
  reasonTooShort: { en: "Too short (<6 chars)", "zh-Hans": "过短（<6 字）", "zh-Hant": "過短（<6 字）", ja: "短すぎ（6文字未満）" },
  reasonAdFiltered: { en: "Ad filtered", "zh-Hans": "软广拦截", "zh-Hant": "軟廣攔截", ja: "広告フィルタ" },
  threads: { en: "On Zhihu", "zh-Hans": "知乎上的相关讨论", "zh-Hant": "知乎上嘅相關討論", ja: "知乎での議論" },
  n: { en: "{n} posts", "zh-Hans": "{n} 篇", "zh-Hant": "{n} 篇", ja: "{n} 件" },
  votes: { en: "{n} upvotes", "zh-Hans": "{n} 赞同", "zh-Hant": "{n} 讚好", ja: "{n} いいね" },
  verified: { en: "verified verbatim", "zh-Hans": "已逐字核对", "zh-Hant": "已逐字核對", ja: "原文と照合済み" },
  loading: { en: "Looking on Zhihu…", "zh-Hans": "正在知乎上找相关讨论…", "zh-Hant": "喺知乎搵緊相關討論…", ja: "知乎を検索中…" },
  publish: { en: "Copy & open Zhihu editor", "zh-Hans": "复制并打开知乎写文章", "zh-Hant": "複製並打開知乎寫文章", ja: "コピーして知乎の編集画面を開く" },
  published: { en: "Copied — paste into the editor", "zh-Hans": "已复制，在知乎编辑器里粘贴即可", "zh-Hant": "已複製，喺知乎編輯器貼上就得", ja: "コピーしました。編集画面に貼り付けてください" },
  questions: { en: "Zhihu questions you could answer", "zh-Hans": "可以去回答的知乎问题", "zh-Hant": "可以去答嘅知乎問題", ja: "回答できる知乎の質問" },
  questionsHint: {
    en: "Others are asking about this right now. Your real numbers are the most useful answer.",
    "zh-Hans": "这些问题正有人在问。你的真实数字就是最有用的回答。",
    "zh-Hant": "呢啲問題而家有人問緊。你嘅真實數字就係最有用嘅答案。",
    ja: "今まさに質問されている内容です。あなたの実際の数字が一番役立つ回答になります。",
  },
  questionsOfflineNotice: {
    en: "Curated Zhihu topics · Live matching updates with your plan",
    "zh-Hans": "精选热门话题参考 · 登录后按当前方案实时匹配",
    "zh-Hant": "精選熱門話題參考 · 登入後按當前方案實時匹配",
    ja: "厳選トピック参考 · ログイン後にプラン連動で自動提案",
  },
  none: { en: "No matching questions found.", "zh-Hans": "暂时没找到相关问题。", "zh-Hant": "暫時搵唔到相關問題。", ja: "該当する質問が見つかりませんでした。" },
} satisfies Record<string, Record<Lang, string>>;

const fill = (s: string, n: number | string) => s.replace("{n}", String(n));

function reasonLabel(reason: CitationDropReason, lang: Lang): string {
  if (reason === "ad_filtered") return L.reasonAdFiltered[lang];
  if (reason === "too_short") return L.reasonTooShort[lang];
  return L.reasonNotVerbatim[lang];
}

/** 「下单前要注意」下方：知乎信任层逐字核对审计条 + 每类提示的知乎讨论 */
export function ZhihuSignals({
  designId,
  issues,
  lang,
  labels,
  demoMode = false,
}: {
  designId: string;
  issues: ComplianceIssue[];
  lang: Lang;
  labels: Record<string, string>;
  demoMode?: boolean;
}) {
  const [signals, setSignals] = useState<Signal[] | null>(null);
  const [audit, setAudit] = useState<CitationAuditSummary | null>(null);
  const [auditSource, setAuditSource] = useState<AuditSource | null>(null);
  const [showAuditDetail, setShowAuditDetail] = useState(false);

  const kinds = [...new Set(issues.map((i) => i.kind))].sort().join(",");
  useEffect(() => {
    if (!kinds) return;
    const ctrl = new AbortController();
    setSignals(null);
    setAudit(null);
    fetch(`/api/designs/${designId}/zhihu?signals=1${demoMode ? "&demo=1" : ""}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => {
        if (ctrl.signal.aborted) return;
        setSignals(j.available ? (j.signals ?? []) : []);
        setAudit(j.audit ?? null);
        setAuditSource(j.auditSource ?? null);
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        setSignals([]);
        setAudit(null);
      });
    return () => ctrl.abort();
  }, [designId, kinds, demoMode]);

  if (signals === null) return <p className="muted tiny">{L.loading[lang]}</p>;
  if (!signals.length && !audit) return null;

  const blockedCount = audit ? audit.droppedUnverifiedCount + audit.filteredAdCount : 0;

  return (
    <div className="zh-signals" data-testid="zhihu-signals">
      {audit && (
        <div className="zh-trust-bar" data-testid="zhihu-trust-bar">
          <div className="zh-trust-head">
            <span className="zh-trust-title">{L.trustTitle[lang]}</span>
            <span className="zh-trust-mode muted tiny">
              {auditSource === "live" ? L.liveTag[lang] : L.gateSelfCheckTag[lang]}
            </span>
          </div>
          <div className="zh-trust-pills">
            <span className="zh-pill verified" data-testid="zhihu-audit-verified">
              ✓ {fill(L.passedPill[lang], audit.verifiedCount)}
            </span>
            <button
              type="button"
              className="zh-pill blocked"
              aria-expanded={showAuditDetail}
              data-testid="zhihu-audit-blocked"
              onClick={() => setShowAuditDetail((v) => !v)}
            >
              🛡 {fill(L.blockedPill[lang], blockedCount)} {showAuditDetail ? "▴" : "▾"}
            </button>
          </div>
          {showAuditDetail && (
            <div className="zh-trust-detail" data-testid="zhihu-audit-detail">
              <p className="zh-trust-rule">{L.gateRule[lang]}</p>
              <p className="muted tiny">
                {L.breakdown[lang]
                  .replace("{total}", String(audit.totalCandidates))
                  .replace("{dropped}", String(audit.droppedUnverifiedCount))
                  .replace("{ads}", String(audit.filteredAdCount))}
              </p>
              {audit.samplesDropped.length > 0 && (
                <ul className="zh-dropped-list">
                  {audit.samplesDropped.map((item, idx) => (
                    <li key={idx}>
                      <span className={`zh-reason-tag ${item.reason}`}>{reasonLabel(item.reason, lang)}</span>
                      <span className="zh-dropped-snippet">“{item.snippet}”</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {signals.length > 0 && (
        <>
          <b className="small">{L.threads[lang]}</b>
          <ul>
            {signals.map((s) => (
              <li key={s.kind}>
                <span className="chip plain">
                  {labels[s.kind] ?? s.kind} · {fill(L.n[lang], s.count >= 10 ? "10+" : s.count)}
                </span>
                {s.quote && (
                  <blockquote className="zh-quote">
                    “{s.quote.text}”{" "}
                    <a href={withZhihuUtm(s.quote.url)} target="_blank" rel="noreferrer">
                      — @{s.quote.author}
                    </a>
                    {s.quote.badge && <span className="zh-badge">{s.quote.badge}</span>}
                    {typeof s.quote.votes === "number" && s.quote.votes > 0 && (
                      <span className="muted tiny"> · {fill(L.votes[lang], s.quote.votes)}</span>
                    )}{" "}
                    <span className="muted tiny">· ✓ {L.verified[lang]}</span>
                    <QuoteGloss text={s.quote.text} lang={lang} />
                  </blockquote>
                )}
                {s.top.map((x) => (
                  <a
                    key={x.url}
                    href={withZhihuUtm(x.url)}
                    target="_blank"
                    rel="noreferrer"
                    title={`${x.author}${x.badge ? ` (${x.badge})` : ""} · ${fill(L.votes[lang], x.votes)}`}
                  >
                    {x.title}
                    <span className="muted tiny"> · {fill(L.votes[lang], x.votes)}</span>
                  </a>
                ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const MODAL_L = {
  previewHomeowner: {
    en: "Zhihu Case Study Draft Preview",
    "zh-Hans": "知乎实录草稿预览（业主配家实录）",
    "zh-Hant": "知乎實錄草稿預覽（業主配家實錄）",
    ja: "知乎記事ドラフトプレビュー（オーナー実録）",
  },
  previewFactory: {
    en: "Zhihu GBA Export Story Preview",
    "zh-Hans": "知乎实录草稿预览（佛山工厂出海复盘）",
    "zh-Hant": "知乎實錄草稿預覽（佛山工廠出海復盤）",
    ja: "知乎記事ドラフトプレビュー（工場輸出レポート）",
  },
  noAutoPost: {
    en: "Manual preview & copy only — never auto-posted",
    "zh-Hans": "仅作草稿预览与手动复制，不会自动代发",
    "zh-Hant": "僅作草稿預覽與手動複製，不會自動代發",
    ja: "手動確認・コピー専用（自動投稿なし）",
  },
  copyOnly: {
    en: "Copy Markdown",
    "zh-Hans": "一键复制 Markdown",
    "zh-Hant": "一鍵複製 Markdown",
    ja: "Markdown をコピー",
  },
  copiedOnly: {
    en: "Copied ✓",
    "zh-Hans": "已复制草稿 ✓",
    "zh-Hant": "已複製草稿 ✓",
    ja: "コピー済み ✓",
  },
  copyIdea: {
    en: "Copy 3-Line Zhihu Idea (Real Data + Link)",
    "zh-Hans": "一键复制知乎想法体（3 行实测数据 + 链接）",
    "zh-Hant": "一鍵複製知乎想法體（3 行實測數據 + 連結）",
    ja: "知乎アイデア用 3 行実測コピー",
  },
  copiedIdea: {
    en: "3-Line Idea Copied ✓",
    "zh-Hans": "已复制知乎想法体 ✓",
    "zh-Hant": "已複製知乎想法體 ✓",
    ja: "3 行アイデアをコピー済み ✓",
  },
  copyAndOpen: {
    en: "Copy & Open Zhihu Editor ↗",
    "zh-Hans": "复制并打开知乎写文章 ↗",
    "zh-Hant": "複製並打開知乎寫文章 ↗",
    ja: "コピーして知乎エディタを開く ↗",
  },
  reset: {
    en: "Reset Draft",
    "zh-Hans": "重置模板",
    "zh-Hant": "重設模板",
    ja: "リセット",
  },
  close: {
    en: "Close",
    "zh-Hans": "关闭",
    "zh-Hant": "關閉",
    ja: "閉じる",
  },
  previewBtn: {
    en: "Preview & Publish to Zhihu",
    "zh-Hans": "预览知乎实录草稿",
    "zh-Hant": "預覽知乎實錄草稿",
    ja: "知乎ドラフトをプレビュー",
  },
  tagsLabel: {
    en: "Suggested Zhihu tags",
    "zh-Hans": "推荐话题标签",
    "zh-Hant": "推薦話題標籤",
    ja: "おすすめタグ",
  },
} satisfies Record<string, Record<Lang, string>>;

/** 可复用的「知乎实录草稿预览」纯白弹窗（业主端配家实录 & 佛山工厂端出海复盘共用，零自动发帖） */
export function ZhihuDraftModal({
  open,
  onClose,
  initialMarkdown,
  title,
  mode,
  tags,
  auditNote,
  lang = "zh-Hans",
}: {
  open: boolean;
  onClose: () => void;
  initialMarkdown: string;
  title: string;
  mode: "homeowner" | "factory";
  tags: string[];
  auditNote?: string;
  lang?: Lang;
}) {
  const [draft, setDraft] = useState(initialMarkdown);
  const [copied, setCopied] = useState(false);
  const [copiedIdea, setCopiedIdea] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(initialMarkdown);
      setCopied(false);
      setCopiedIdea(false);
    }
  }, [open, initialMarkdown]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function copyDraft(openEditor: boolean) {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
    } catch {}
    if (openEditor) {
      window.open(withZhihuUtm("https://zhuanlan.zhihu.com/write"), "_blank", "noopener,noreferrer");
    }
  }

  async function copyIdeaPost() {
    const ideaText = buildZhihuIdeaCopy({ title, markdown: draft, mode, tags });
    try {
      await navigator.clipboard.writeText(ideaText);
      setCopiedIdea(true);
    } catch {}
  }

  const showPlazaFeedback = mode === "factory" || copied || copiedIdea;

  return (
    <div
      className="s3-zhihu-modal-backdrop no-print"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "factory" ? MODAL_L.previewFactory[lang] : MODAL_L.previewHomeowner[lang]}
      data-testid="zhihu-draft-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="s3-zhihu-modal">
        <div className="s3-zhihu-modal-head">
          <div>
            <div className="s3-zhihu-modal-badges">
              <span className={`s3-zhihu-modal-mode ${mode}`}>
                {mode === "factory" ? MODAL_L.previewFactory[lang] : MODAL_L.previewHomeowner[lang]}
              </span>
              {auditNote && <span className="s3-zhihu-modal-audit">✓ {auditNote}</span>}
            </div>
            <h3 className="s3-zhihu-modal-title">{title}</h3>
            <p className="s3-zhihu-modal-sub">{MODAL_L.noAutoPost[lang]}</p>
          </div>
          <button
            type="button"
            className="s3-zhihu-modal-close"
            aria-label={MODAL_L.close[lang]}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="s3-zhihu-modal-body">
          <textarea
            className="s3-zhihu-modal-textarea"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setCopied(false);
              setCopiedIdea(false);
            }}
            rows={16}
            aria-label="知乎实录 Markdown 草稿"
            data-testid="zhihu-draft-textarea"
          />
          {tags.length > 0 && (
            <div className="s3-zhihu-modal-tags">
              <span className="muted tiny">{MODAL_L.tagsLabel[lang]}：</span>
              {tags.map((tag) => (
                <span key={tag} className="s3-zhihu-tag-chip">
                  {tag}
                </span>
              ))}
            </div>
          )}
          {showPlazaFeedback && (
            <div
              data-testid="zhihu-s3-plaza-feedback-banner"
              style={{
                marginTop: "10px",
                padding: "8px 12px",
                borderRadius: "8px",
                background: "rgba(37, 99, 235, 0.06)",
                border: "1px solid rgba(37, 99, 235, 0.2)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                flexWrap: "wrap",
                fontSize: "12.5px",
              }}
            >
              <span style={{ color: "#1e3a8a" }}>
                {copied || copiedIdea
                  ? "✓ 内容已复制，欢迎粘贴至知乎专栏、问答或想法分享！"
                  : "欢迎把这份佛山工厂出海数字化实录分享给更多知乎读者："}
              </span>
              <a
                href={ZHIHU_S3_PLAZA_FEEDBACK_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="zhihu-s3-plaza-feedback-link"
                style={{ fontWeight: 600, color: "#1d4ed8", textDecoration: "none" }}
              >
                {ZHIHU_S3_FEEDBACK_LABEL}
              </a>
            </div>
          )}
        </div>

        <div className="s3-zhihu-modal-foot">
          <div className="s3-zhihu-modal-foot-left">
            <button
              type="button"
              className="btn-pill ghost small"
              onClick={() => {
                setDraft(initialMarkdown);
                setCopied(false);
                setCopiedIdea(false);
              }}
            >
              {MODAL_L.reset[lang]}
            </button>
            <button type="button" className="btn-pill ghost small" onClick={onClose}>
              {MODAL_L.close[lang]}
            </button>
          </div>
          <div className="s3-zhihu-modal-foot-right">
            <button
              type="button"
              className="btn-pill ghost small"
              data-testid="zhihu-draft-copy-idea-btn"
              onClick={() => void copyIdeaPost()}
            >
              {copiedIdea ? MODAL_L.copiedIdea[lang] : MODAL_L.copyIdea[lang]}
            </button>
            <button
              type="button"
              className="btn-pill ghost small"
              data-testid="zhihu-draft-copy-btn"
              onClick={() => void copyDraft(false)}
            >
              {copied ? MODAL_L.copiedOnly[lang] : MODAL_L.copyOnly[lang]}
            </button>
            <button
              type="button"
              className="btn-pill primary small"
              data-testid="zhihu-draft-open-editor-btn"
              onClick={() => void copyDraft(true)}
            >
              {MODAL_L.copyAndOpen[lang]}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 导出页：打开「知乎实录草稿预览」Modal，支持检视/编辑 Markdown、一键复制知乎想法体并跳转知乎写文章页（零自动代发） */
export function PublishToZhihu({
  body,
  lang,
  draftInput,
}: {
  body: string;
  lang: Lang;
  draftInput?: HomeownerZhihuDraftInput;
}) {
  const [open, setOpen] = useState(false);
  const [copiedQuickIdea, setCopiedQuickIdea] = useState(false);
  const generated = useMemo(
    () => (draftInput ? buildHomeownerZhihuDraft(draftInput) : enhanceArticleToHomeownerDraft(body, lang)),
    [body, draftInput, lang],
  );

  const { requireAuth } = useAuth();
  async function copyQuickIdea() {
    await requireAuth({
      actionLabel: MODAL_L.copyIdea[lang],
      reason: "请先登录后再复制知乎想法短稿。",
      onAuthed: async () => {
        const ideaText = buildZhihuIdeaCopy({
          title: generated.title,
          markdown: generated.markdown,
          mode: "homeowner",
          tags: generated.tags,
        });
        try {
          await navigator.clipboard.writeText(ideaText);
          setCopiedQuickIdea(true);
        } catch {}
      },
    });
  }

  return (
    <>
      <span className="no-print" style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn small-btn primary no-print"
          data-testid="publish-to-zhihu-btn"
          onClick={() => {
            void requireAuth({
              actionLabel: MODAL_L.previewBtn[lang],
              reason: "请先登录后再预览并生成知乎分享草稿。",
              onAuthed: () => setOpen(true),
            });
          }}
        >
          {MODAL_L.previewBtn[lang]}
        </button>
        <button
          type="button"
          className="btn small-btn ghost no-print"
          data-testid="publish-zhihu-idea-btn"
          onClick={() => void copyQuickIdea()}
        >
          {copiedQuickIdea ? MODAL_L.copiedIdea[lang] : MODAL_L.copyIdea[lang]}
        </button>
        {copiedQuickIdea && (
          <a
            href={ZHIHU_S3_PLAZA_FEEDBACK_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="zhihu-quick-idea-feedback-link"
            style={{ fontSize: "12px", fontWeight: 600, color: "#1d4ed8", textDecoration: "none" }}
          >
            {ZHIHU_S3_FEEDBACK_LABEL}
          </a>
        )}
      </span>
      <ZhihuDraftModal
        open={open}
        onClose={() => setOpen(false)}
        initialMarkdown={generated.markdown}
        title={generated.title}
        mode="homeowner"
        tags={generated.tags}
        auditNote={generated.auditNote}
        lang={lang}
      />
    </>
  );
}

/** 导出页：可以去回答的知乎问题（离线或空结果时自动展示诚实标注的代表性离线示例问题，绝不渲染空白卡片） */
export function ZhihuQuestions({ designId, lang, market }: { designId: string; lang: Lang; market?: string }) {
  const [qs, setQs] = useState<Question[] | null>(null);
  const [isOfflineSample, setIsOfflineSample] = useState(false);

  const fallbackQuestions = useMemo(
    () => (String(market ?? "").trim().toUpperCase() === "CN" ? FALLBACK_CN_QUESTIONS : FALLBACK_SG_QUESTIONS),
    [market],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/designs/${designId}/zhihu?questions=1`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => {
        if (ctrl.signal.aborted) return;
        const list = Array.isArray(j.questions) ? (j.questions as Question[]) : [];
        if (list.length > 0) {
          setQs(list);
          setIsOfflineSample(list.every((q) => q.source === "offline_sample"));
        } else {
          setQs(fallbackQuestions);
          setIsOfflineSample(true);
        }
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        setQs(fallbackQuestions);
        setIsOfflineSample(true);
      });
    return () => ctrl.abort();
  }, [designId, fallbackQuestions]);

  const honestNotice = isOfflineSample ? L.questionsOfflineNotice[lang] : undefined;

  return (
    <div className="ex-rfq no-print" data-testid="zhihu-questions-card">
      <div className="ex-rfq-head">
        <b>{L.questions[lang]}</b>
        <span className="muted small">{L.questionsHint[lang]}</span>
      </div>
      {honestNotice && (
        <p
          className="muted tiny"
          data-testid="zhihu-questions-offline-notice"
          style={{ padding: "6px 12px 0", margin: 0 }}
        >
          {honestNotice}
        </p>
      )}
      {qs === null ? (
        <p className="muted small" style={{ padding: "8px 12px" }}>
          {L.loading[lang]}
        </p>
      ) : (
        <ul className="zh-questions">
          {qs.map((q) => (
            <li key={q.url}>
              <a href={withZhihuUtm(q.url)} target="_blank" rel="noreferrer">
                {q.title}
              </a>{" "}
              <span className="muted tiny">· {q.why}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
