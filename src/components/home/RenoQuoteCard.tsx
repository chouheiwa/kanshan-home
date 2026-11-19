"use client";

// 核对本地装修公司报价：粘贴报价 → 和按家具算出的点位逐类比对。核对在浏览器里用当前电路方案实时算（家具挪了结果跟着变）。
import { useEffect, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import { findMarket } from "@/lib/home/markets";
import { CAT_LABEL, SAMPLE_RENO_QUOTE, reviewRenoQuote, type RenoQuote } from "@/lib/home/renoQuote";
import type { Design, I18n, Lang } from "@/lib/home/types";

const C = {
  title: tr("Check a renovation quote", "核对装修报价", "核對裝修報價", "リフォーム見積の確認"),
  lead: tr(
    "Paste the electrical part of your contractor's quotation. Each line is compared with the points your furniture layout needs.",
    "把装修公司报价里的电工部分贴进来，逐类和按你的家具布局算出的点位比。",
    "將裝修公司報價入面電工部分貼入嚟，逐類同按你傢俬佈局計出嚟嘅點位比。",
    "業者の見積の電気工事部分を貼り付けてください。家具配置から求めた器具数と項目ごとに比較します。",
  ),
  placeholder: tr("e.g. 13A twin socket 32 nos @ $85 = $2,720", "例如：13A twin socket 32 nos @ $85 = $2,720", "例如：13A twin socket 32 nos @ $85 = $2,720", "例：13A twin socket 32 nos @ $85 = $2,720"),
  sample: tr("Try a sample quote", "用示例报价试试", "用示例報價試吓", "サンプルで試す"),
  check: tr("Check", "核对", "核對", "確認"),
  checking: tr("Reading the quote…", "正在读报价…", "讀緊報價…", "読み取り中…"),
  cat: tr("Item", "项目", "項目", "項目"),
  quoted: tr("Quoted", "报价数量", "報價數量", "見積"),
  needs: tr("Layout needs", "布局需要", "佈局需要", "配置の目安"),
  unit: tr("Avg. unit", "平均单价", "平均單價", "平均単価"),
  amount: tr("Amount", "金额", "金額", "金額"),
  sum: tr("Lines add up to", "逐行相加", "逐行加埋", "明細合計"),
  stated: tr("stated total", "报价合计", "報價合共", "記載の合計"),
  remove: tr("Remove", "删除", "刪除", "削除"),
  parsedBy: tr("Read by", "解析方式", "解析方式", "解析"),
  note: tr(
    "Unit-price ranges are samples. Treat the flags as questions to ask, not proof of overcharging.",
    "单价区间是示意值。这些提示是要问清楚的问题，不代表一定多收了钱。",
    "單價區間係示意數。呢啲提示係要問清楚嘅問題，唔代表一定收多咗。",
    "単価の範囲は目安です。指摘は確認すべき質問であり、過大請求の証拠ではありません。",
  ),
};

export function RenoQuoteCard({ design, plan, lang, locked }: { design: Design; plan: ElectricalPlan; lang: Lang; locked: boolean }) {
  const t = (x: I18n) => x[lang];
  const [quotes, setQuotes] = useState<RenoQuote[]>(design.renoQuotes ?? []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const m = findMarket(design.market)!;

  useEffect(() => setQuotes(design.renoQuotes ?? []), [design.renoQuotes]);

  async function submit() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/designs/${design.id}/reno-quote`, { method: "POST", body: JSON.stringify({ text }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      setQuotes(j.quotes.map((x: { quote: RenoQuote }) => x.quote));
      setText("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/designs/${design.id}/reno-quote?quote=${id}`, { method: "DELETE" });
    if (res.ok) setQuotes((await res.json()).quotes.map((x: { quote: RenoQuote }) => x.quote));
  }

  const money = (v: number) => `${m.currency} ${Math.round(v).toLocaleString("en")}`;
  return (
    <div className="soft-card elec-card reno-card">
      <h3 className="serif">{t(C.title)}</h3>
      <p className="muted small">{t(C.lead)}</p>
      <textarea rows={5} value={text} maxLength={12000} placeholder={t(C.placeholder)} disabled={locked || busy} onChange={(e) => setText(e.target.value)} />
      <div className="row-gap">
        <button type="button" className="btn-pill ghost" disabled={locked || busy} onClick={() => setText(SAMPLE_RENO_QUOTE)}>{t(C.sample)}</button>
        <button type="button" className="btn-pill primary" disabled={locked || busy || !text.trim()} onClick={submit}>{busy ? t(C.checking) : t(C.check)}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {quotes.map((q) => {
        const r = reviewRenoQuote(q, plan, design.market, m.currency);
        return (
          <div key={q.id} className="reno-result">
            <div className="row-between">
              <b>{q.company ?? "—"}</b>
              <span className="muted small">{t(C.parsedBy)}: {q.parser === "llm" ? "AI" : "rules"} · {new Date(q.createdAt).toISOString().slice(0, 10)} <button type="button" className="link-btn" onClick={() => remove(q.id)}>{t(C.remove)}</button></span>
            </div>
            <div className="elec-table-wrap"><table className="elec-table">
              <thead><tr><th>{t(C.cat)}</th><th className="num">{t(C.quoted)}</th><th className="num">{t(C.needs)}</th><th className="num">{t(C.unit)}</th><th className="num">{t(C.amount)}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => (
                  <tr key={row.cat} className={row.diff !== undefined && row.diff > Math.max(2, Math.ceil((row.planned ?? 0) * 0.25)) && row.cat !== "db" ? "warn-row" : ""}>
                    <td>{t(CAT_LABEL[row.cat])}</td>
                    <td className="num">{row.quoted}</td>
                    <td className="num">{row.planned ?? "—"}</td>
                    <td className="num">{row.avgUnit !== undefined ? Math.round(row.avgUnit) : "—"}</td>
                    <td className="num">{Math.round(row.amount).toLocaleString("en")}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <p className="small">{t(C.sum)} <b>{money(r.sum)}</b>{r.statedTotal !== undefined ? ` · ${t(C.stated)} ${money(r.statedTotal)}` : ""}</p>
            <ul className="elec-issues">
              {r.issues.map((i, k) => (
                <li key={k}>
                  <span className={`chip ${i.level === "info" ? "plain" : i.level}`}>{i.level === "info" ? "i" : "!"}</span>
                  <span>{t(i.message)}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <p className="muted tiny">{t(C.note)}</p>
    </div>
  );
}
