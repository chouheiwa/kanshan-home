"use client";

// 知乎相关的小组件：风险提示配知乎讨论、发配家实录到知乎、可以回答的知乎问题。
import { useEffect, useState } from "react";
import type { ComplianceIssue, Lang } from "@/lib/home/types";
import { QuoteGloss } from "./QuoteGloss";

type Thread = { title: string; url: string; author: string; badge?: string; votes: number };
type Signal = { kind: ComplianceIssue["kind"]; query: string; count: number; top: Thread[]; quote?: { text: string; author: string; badge?: string; votes?: number; url: string } };
type Question = { title: string; url: string; why: string };

const L = {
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

/** 「下单前要注意」下方：每类提示的知乎讨论 */
export function ZhihuSignals({ designId, issues, lang, labels }: { designId: string; issues: ComplianceIssue[]; lang: Lang; labels: Record<string, string> }) {
  const [signals, setSignals] = useState<Signal[] | null>(null);
  const kinds = [...new Set(issues.map((i) => i.kind))].sort().join(",");
  useEffect(() => {
    if (!kinds) return;
    const ctrl = new AbortController();
    setSignals(null);
    fetch(`/api/designs/${designId}/zhihu?signals=1`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => !ctrl.signal.aborted && setSignals(j.available ? j.signals : []))
      .catch(() => !ctrl.signal.aborted && setSignals([]));
    return () => ctrl.abort();
  }, [designId, kinds]);
  if (signals === null) return <p className="muted tiny">{L.loading[lang]}</p>;
  if (!signals.length) return null;
  return (
    <div className="zh-signals">
      <b className="small">{L.threads[lang]}</b>
      <ul>
        {signals.map((s) => (
          <li key={s.kind}>
            <span className="chip plain">{labels[s.kind] ?? s.kind} · {fill(L.n[lang], s.count >= 10 ? "10+" : s.count)}</span>
            {s.quote && (
              <blockquote className="zh-quote">
                “{s.quote.text}”{" "}
                <a href={s.quote.url} target="_blank" rel="noreferrer">— @{s.quote.author}</a>
                {s.quote.badge && <span className="zh-badge">{s.quote.badge}</span>}
                {typeof s.quote.votes === "number" && s.quote.votes > 0 && <span className="muted tiny"> · {fill(L.votes[lang], s.quote.votes)}</span>}
                {" "}<span className="muted tiny">· ✓ {L.verified[lang]}</span>
                <QuoteGloss text={s.quote.text} lang={lang} />
              </blockquote>
            )}
            {s.top.map((x) => (
              <a key={x.url} href={x.url} target="_blank" rel="noreferrer" title={`${x.author}${x.badge ? ` (${x.badge})` : ""} · ${fill(L.votes[lang], x.votes)}`}>
                {x.title}
                <span className="muted tiny"> · {fill(L.votes[lang], x.votes)}</span>
              </a>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 导出页：复制配家实录并打开知乎写文章页（开放平台没有发布接口，由业主自己确认后发布） */
export function PublishToZhihu({ body, lang }: { body: string; lang: Lang }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      className="btn small-btn primary no-print"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(body); // 正文第一行就是标题
          setOk(true);
        } catch {}
        window.open("https://zhuanlan.zhihu.com/write", "_blank", "noopener");
      }}
    >
      {ok ? L.published[lang] : L.publish[lang]}
    </button>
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
      {qs === null ? <p className="muted small" style={{ padding: "8px 12px" }}>{L.loading[lang]}</p> : qs.length === 0 ? <p className="muted small" style={{ padding: "8px 12px" }}>{L.none[lang]}</p> : (
        <ul className="zh-questions">
          {qs.map((q) => (
            <li key={q.url}><a href={q.url} target="_blank" rel="noreferrer">{q.title}</a> <span className="muted tiny">· {q.why}</span></li>
          ))}
        </ul>
      )}
    </div>
  );
}
