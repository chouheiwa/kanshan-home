"use client";

// 知乎相关的小组件：知乎原话逐字核对信任层审计条、风险提示配知乎讨论、发配家实录到知乎、可以回答的知乎问题。
import { useEffect, useMemo, useState } from "react";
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
type Question = { title: string; url: string; why: string };
type AuditSource = "live" | "gate_self_check";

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
    en: "Rule: ≥6-char exact substring match + ad regex filter — unverified quotes are never shown.",
    "zh-Hans": "≥6 字逐字子串比对 + 软广正则过滤，核对不通过绝不展示",
    "zh-Hant": "≥6 字逐字子串比對 + 軟廣正則過濾，核對唔通過絕唔展示",
    ja: "6文字以上の完全一致照合＋広告正規表現フィルタ。未照合の引用は一切表示しません。",
  },
  gateSelfCheckTag: {
    en: "Offline gate self-check (configure ZHIHU_ACCESS_SECRET for live search)",
    "zh-Hans": "离线核对闸门自检（配置 ZHIHU_ACCESS_SECRET 后接入实时知乎检索）",
    "zh-Hant": "離線核對閘門自檢（配置 ZHIHU_ACCESS_SECRET 後接入實時知乎檢索）",
    ja: "オフライン照合ゲート自己診断（ZHIHU_ACCESS_SECRET 設定でライブ検索有効）",
  },
  liveTag: {
    en: "Live Zhihu retrieval audit",
    "zh-Hans": "实时知乎检索核对遥测",
    "zh-Hant": "實時知乎檢索核對遙測",
    ja: "ライブ知乎検索の照合結果",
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
                    <a href={s.quote.url} target="_blank" rel="noreferrer">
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
                    href={x.url}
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
    en: "Manual review & copy only · Zero automated spam publishing",
    "zh-Hans": "人工审阅复制 · 严格遵循 S3 规范，零自动代发",
    "zh-Hant": "人工審閱複製 · 嚴格遵循 S3 規範，零自動代發",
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

  useEffect(() => {
    if (open) {
      setDraft(initialMarkdown);
      setCopied(false);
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
      window.open("https://zhuanlan.zhihu.com/write", "_blank", "noopener,noreferrer");
    }
  }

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
        </div>

        <div className="s3-zhihu-modal-foot">
          <div className="s3-zhihu-modal-foot-left">
            <button
              type="button"
              className="btn-pill ghost small"
              onClick={() => {
                setDraft(initialMarkdown);
                setCopied(false);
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

/** 导出页：打开「知乎实录草稿预览」Modal，支持检视/编辑 Markdown、一键复制并跳转知乎写文章页（零自动代发） */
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
  const generated = useMemo(
    () => (draftInput ? buildHomeownerZhihuDraft(draftInput) : enhanceArticleToHomeownerDraft(body, lang)),
    [body, draftInput, lang],
  );

  return (
    <>
      <button
        type="button"
        className="btn small-btn primary no-print"
        data-testid="publish-to-zhihu-btn"
        onClick={() => setOpen(true)}
      >
        {MODAL_L.previewBtn[lang]}
      </button>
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

/** 导出页：可以去回答的知乎问题 */
export function ZhihuQuestions({ designId, lang }: { designId: string; lang: Lang }) {
  const [qs, setQs] = useState<Question[] | null>(null);
  const [available, setAvailable] = useState(true);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/designs/${designId}/zhihu?questions=1`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => {
        if (ctrl.signal.aborted) return;
        setAvailable(!!j.available);
        setQs(j.questions ?? []);
      })
      .catch(() => !ctrl.signal.aborted && setQs([]));
    return () => ctrl.abort();
  }, [designId]);
  if (!available) return null;
  return (
    <div className="ex-rfq no-print">
      <div className="ex-rfq-head">
        <b>{L.questions[lang]}</b>
        <span className="muted small">{L.questionsHint[lang]}</span>
      </div>
      {qs === null ? (
        <p className="muted small" style={{ padding: "8px 12px" }}>
          {L.loading[lang]}
        </p>
      ) : qs.length === 0 ? (
        <p className="muted small" style={{ padding: "8px 12px" }}>
          {L.none[lang]}
        </p>
      ) : (
        <ul className="zh-questions">
          {qs.map((q) => (
            <li key={q.url}>
              <a href={q.url} target="_blank" rel="noreferrer">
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
