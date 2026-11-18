"use client";

import { useState } from "react";
import Link from "next/link";
import type { Level, Review } from "@/lib/types";

const LEVEL: Record<Level, { label: string; cls: string }> = {
  ok: { label: "合理", cls: "lv-ok" },
  warn: { label: "要問清", cls: "lv-warn" },
  risk: { label: "有坑", cls: "lv-risk" },
};

const SQFT = 10.7639;
const money = (n: number | null) => (n === null ? "—" : n.toLocaleString("zh-HK", { maximumFractionDigits: 2 }));

export default function ReviewView({ review: r }: { review: Review }) {
  const [showImg, setShowImg] = useState(false);
  const [focus, setFocus] = useState<string[]>([]);
  const counts = { risk: 0, warn: 0, ok: 0 } as Record<Level, number>;
  r.items.forEach((x) => counts[x.level]++);
  const computed = r.math.find((m) => m.kind === "total")?.expected;

  const allAsks =
    "师傅您好，报价单我仔细看过了，有几个地方想跟您确认一下：\n" +
    r.risks
      .filter((x) => x.ask)
      .map((x, i) => `${i + 1}. ${x.ask}`)
      .join("\n") +
    "\n麻烦您逐条回复一下，谢谢！";

  return (
    <main className="review">
      <header className="topbar">
        <Link href="/quote" className="brand">
          北上裝修通
        </Link>
        <span className="muted small">{r.meta.company}</span>
      </header>

      <section className="verdict">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/kanshan/idle.gif" width={120} height={120} alt="刘看山" />
        <div className="verdict-body">
          <div className="verdict-addr">
            {r.meta.address}
            {r.meta.area && (
              <span className="muted">
                {" "}
                · 建築面積 {r.meta.area}㎡（約 {Math.round(r.meta.area * SQFT)} 呎）
              </span>
            )}
          </div>
          <p className="verdict-text">「{r.summary}」</p>
          <div className="stats">
            <span className="stat lv-risk">{counts.risk} 項有坑</span>
            <span className="stat lv-warn">{counts.warn} 項要問清</span>
            <span className="stat lv-ok">{counts.ok} 項合理</span>
            {r.math.length > 0 && <span className="stat lv-risk">計數 {r.math.length} 處對唔上</span>}
            {r.meta.stated_total !== null && (
              <span className="stat plain">
                單上合計 ¥{money(r.meta.stated_total)}
                {computed !== undefined && <> · 實際加總 ¥{money(computed)}</>}
              </span>
            )}
          </div>
        </div>
      </section>

      {r.math.length > 0 && (
        <section className="block math">
          <h2>
            計數核對 <span className="tag">程式逐項計，唔靠 AI</span>
          </h2>
          <ul>
            {r.math.map((m, i) => (
              <li key={i}>{m.message}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="block">
        <h2>最要留意嘅坑</h2>
        <div className="risks">
          {r.risks.map((x) => (
            <article key={x.id} className={`risk ${LEVEL[x.level].cls}`} onMouseEnter={() => setFocus(x.items)} onMouseLeave={() => setFocus([])}>
              <div className="risk-head">
                <span className={`pill ${LEVEL[x.level].cls}`}>{LEVEL[x.level].label}</span>
                <h3>{x.title}</h3>
                {x.items.length > 0 && <span className="muted small">第 {x.items.join("、")} 項</span>}
              </div>
              <p className="risk-why">{x.why}</p>
              {x.evidence?.verified && (
                <a className="evidence" href={x.evidence.source.url} target="_blank" rel="noreferrer">
                  <div className="ev-label">知乎過來人講</div>
                  <blockquote>{x.evidence.quote}</blockquote>
                  <div className="ev-src">
                    —— @{x.evidence.source.author}
                    {x.evidence.source.badge ? `（${x.evidence.source.badge}）` : ""} · <span className="ok">✓ 原文已核對</span> · 睇原文 ↗
                  </div>
                </a>
              )}
              {x.ask && <AskBox text={x.ask} />}
            </article>
          ))}
        </div>
        <div className="ask-all">
          <div>
            <b>一鍵複製全部追問</b>
            <span className="muted small">普通話版本，可以直接發微信俾裝修公司</span>
          </div>
          <CopyButton text={allAsks} label="複製全部" />
        </div>
      </section>

      <section className="block">
        <div className="block-head">
          <h2>逐項睇</h2>
          {r.image && (
            <button className="link" onClick={() => setShowImg((v) => !v)}>
              {showImg ? "收起原圖" : "對照原圖"}
            </button>
          )}
        </div>
        <div className={`items-wrap ${showImg ? "with-img" : ""}`}>
          {showImg && r.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="orig" src={`/api/reviews/${r.id}/image`} alt="報價單原圖" />
          )}
          <div className="items">
            {r.items.map((x) => {
              const mathIssue = r.math.find((m) => m.ref === x.no);
              return (
                <div key={x.no} className={`item ${LEVEL[x.level].cls} ${focus.includes(x.no) ? "focus" : ""}`}>
                  <div className="item-no">{x.no}</div>
                  <div className="item-main">
                    <div className="item-name">
                      <b>{x.name}</b>
                      <span className="muted small">
                        {x.qty ?? "—"} {x.unit} × {money(x.price)} = ¥{money(x.amount)}
                      </span>
                      {x.note && <span className="item-note">備註：{x.note}</span>}
                    </div>
                    <div className="item-plain">{x.plain}</div>
                    {x.issue && <div className="item-issue">⚠ {x.issue}</div>}
                    {mathIssue && <div className="item-issue">🧮 {mathIssue.message}</div>}
                  </div>
                  <span className={`pill ${LEVEL[x.level].cls}`}>{LEVEL[x.level].label}</span>
                </div>
              );
            })}
          </div>
        </div>
        {(r.meta.payment || r.meta.notes.length > 0) && (
          <div className="notes">
            <b>付款同備註原文</b>
            {r.meta.notes.map((n, i) => (
              <div key={i}>{n}</div>
            ))}
          </div>
        )}
      </section>

      {r.tips.length > 0 && (
        <section className="block">
          <h2>香港 vs 內地，要留意</h2>
          <div className="tips">
            {r.tips.map((t, i) => (
              <div key={i} className="tip">
                <h3>{t.topic}</h3>
                <div className="tip-row">
                  <span className="flag hk">香港</span>
                  {t.hk}
                </div>
                <div className="tip-row">
                  <span className="flag cn">內地</span>
                  {t.mainland}
                </div>
                <div className="tip-do">👉 {t.tip}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <footer className="foot muted small">
        燈號同解釋由知乎直答生成，計數核對由程式完成，知乎引文已逐字核對原文。只供參考，簽約前請同裝修公司逐項確認。
      </footer>
    </main>
  );
}

function AskBox({ text }: { text: string }) {
  return (
    <div className="ask">
      <div className="ask-label">問師傅（普通話）</div>
      <div className="ask-text">{text}</div>
      <CopyButton text={text} label="複製" />
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn small-btn"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {}
      }}
    >
      {done ? "已複製 ✓" : label}
    </button>
  );
}
