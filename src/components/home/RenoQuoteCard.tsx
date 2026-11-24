"use client";

// 核对本地装修公司报价：粘贴文字或上传截图 → 电工项目和按家具算出的点位比，定制柜和户型的可用墙长比。
// 核对在浏览器里用当前电路方案和户型实时算（家具挪了结果跟着变）。
import { useEffect, useMemo, useState } from "react";
import { tr } from "@/lib/home/electric/labels";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import { findMarket } from "@/lib/home/markets";
import { CAT_LABEL, SAMPLE_CARPENTRY_QUOTE, SAMPLE_RENO_QUOTE, reviewRenoQuote, type RenoQuote } from "@/lib/home/renoQuote";
import { tilingPlan } from "@/lib/home/tiling";
import type { Design, Floorplan, I18n, Lang } from "@/lib/home/types";

const C = {
  title: tr("Check a renovation quote", "核对装修报价", "核對裝修報價", "リフォーム見積の確認"),
  lead: tr(
    "Paste your contractor's quotation or upload a screenshot. Electrical items are compared with the points your furniture needs; carpentry (per foot) with the free wall length in your floor plan.",
    "把装修公司的报价贴进来或上传截图。电工项目和按家具算出的点位比，定制柜（按英尺）和户型里的可用墙长比。",
    "將裝修公司報價貼入嚟或者上載截圖。電工項目同按傢俬計出嚟嘅點位比，訂造櫃（按呎）同戶型入面可用牆長比。",
    "業者の見積を貼り付けるか、スクリーンショットをアップロードしてください。電気工事は家具配置から求めた器具数と、造作家具（ft 単価）は間取りの使える壁の長さと比較します。",
  ),
  upload: tr("Upload screenshot", "上传截图", "上載截圖", "画像をアップロード"),
  tooBig: tr("The image is over 5 MB.", "图片超过 5 MB。", "圖片超過 5 MB。", "画像が 5 MB を超えています。"),
  noVision: tr(
    "Reading screenshots needs a vision model, which isn't set up here. Paste the text instead.",
    "识别截图需要视觉模型，这里还没配置。请改为粘贴文字。",
    "識別截圖要視覺模型，呢度未設定。請改為貼文字。",
    "画像の読み取りには画像認識モデルが必要ですが、未設定です。テキストを貼り付けてください。",
  ),
  wallLimit: tr("free wall", "墙长上限", "牆長上限", "壁の長さ"),
  placeholder: tr("e.g. 13A twin socket 32 nos @ $85 = $2,720", "例如：13A twin socket 32 nos @ $85 = $2,720", "例如：13A twin socket 32 nos @ $85 = $2,720", "例：13A twin socket 32 nos @ $85 = $2,720"),
  sample: tr("Try a sample quote", "用示例报价试试", "用示例報價試吓", "サンプルで試す"),
  check: tr("Check", "核对", "核對", "確認"),
  checking: tr("Reading the quote…", "正在读报价…", "讀緊報價…", "読み取り中…"),
  cat: tr("Item", "项目", "項目", "項目"),
  quoted: tr("Quoted", "报价数量", "報價數量", "見積"),
  needs: tr("Your layout", "按布局 / 户型", "按佈局 / 戶型", "配置・間取り"),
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

export function RenoQuoteCard({ design, plan, fp, lang, locked }: { design: Design; plan: ElectricalPlan; fp: Pick<Floorplan, "rooms" | "doors">; lang: Lang; locked: boolean }) {
  const t = (x: I18n) => x[lang];
  const [quotes, setQuotes] = useState<RenoQuote[]>(design.renoQuotes ?? []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const m = findMarket(design.market)!;
  const tiling = useMemo(() => {
    if (!("bounds" in fp)) return null;
    return tilingPlan({ fp: fp as Floorplan, settings: design.tiling, elecPlan: plan });
  }, [fp, design.tiling, plan]);

  useEffect(() => setQuotes(design.renoQuotes ?? []), [design.renoQuotes]);

  async function send(body: { text: string } | { image: string }) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/designs/${design.id}/reno-quote`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.code === "no_vision" ? t(C.noVision) : j.error ?? `HTTP ${res.status}`);
      setQuotes(j.quotes.map((x: { quote: RenoQuote }) => x.quote));
      if ("text" in body) setText("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function upload(file?: File) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setError(t(C.tooBig));
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" && void send({ image: reader.result });
    reader.readAsDataURL(file);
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
        <button type="button" className="btn-pill ghost" disabled={locked || busy} onClick={() => setText(`${SAMPLE_RENO_QUOTE.replace(/\nTotal:.*$/, "")}\n${SAMPLE_CARPENTRY_QUOTE}\nTotal: $27,260`)}>{t(C.sample)}</button>
        <label className={`btn-pill ghost ${locked || busy ? "disabled" : ""}`}>
          {t(C.upload)}
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={locked || busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <button type="button" className="btn-pill primary" disabled={locked || busy || !text.trim()} onClick={() => void send({ text })}>{busy ? t(C.checking) : t(C.check)}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {quotes.map((q) => {
        const r = reviewRenoQuote(q, plan, design.market, m.currency, fp, tiling);
        return (
          <div key={q.id} className="reno-result">
            <div className="row-between">
              <b>{q.company ?? "—"}</b>
              <span className="muted small">{t(C.parsedBy)}: {q.parser === "llm" ? "AI" : "rules"} · {new Date(q.createdAt).toISOString().slice(0, 10)} <button type="button" className="link-btn" onClick={() => remove(q.id)}>{t(C.remove)}</button></span>
            </div>
            <div className="elec-table-wrap"><table className="elec-table">
              <thead><tr><th>{t(C.cat)}</th><th className="num">{t(C.quoted)}</th><th className="num">{t(C.needs)}</th><th className="num">{t(C.unit)}</th><th className="num">{t(C.amount)}</th></tr></thead>
              <tbody>
                {r.rows.map((row) => {
                  const unitSuffix = row.unit === "sqft" ? " sq ft" : row.unit === "ft" ? " ft" : "";
                  return (
                    <tr key={row.cat} className={r.issues.some((i) => i.cat === row.cat && i.level !== "info" && (i.code === "over" || i.code === "over_wall" || i.code === "over_area" || i.code === "over_skirting")) ? "warn-row" : ""}>
                      <td>{t(CAT_LABEL[row.cat])}</td>
                      <td className="num">{row.quoted}{unitSuffix}</td>
                      <td className="num">{row.planned === undefined ? "—" : row.capacity ? `≤ ${row.planned} ft` : `${row.planned}${unitSuffix}`}</td>
                      <td className="num">{row.avgUnit !== undefined ? Math.round(row.avgUnit) : "—"}</td>
                      <td className="num">{Math.round(row.amount).toLocaleString("en")}</td>
                    </tr>
                  );
                })}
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
