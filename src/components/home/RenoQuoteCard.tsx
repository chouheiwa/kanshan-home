"use client";

// 核对本地装修公司报价：粘贴文字或上传截图 → 电工项目和按家具算出的点位比，定制柜和户型的可用墙长比。
// 核对在浏览器里用当前电路方案和户型实时算（家具挪了结果跟着变）。
import { useEffect, useMemo, useState } from "react";
import { auditRenovationContract, SAMPLE_CONTRACT_TEXT } from "@/lib/home/contractAudit";
import { tr } from "@/lib/home/electric/labels";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import { findMarket, isDomesticMarket } from "@/lib/home/markets";
import type { MepBom } from "@/lib/home/mepBom";
import { CAT_LABEL, SAMPLE_CARPENTRY_QUOTE, SAMPLE_CN_RENO_QUOTE, SAMPLE_FULL_TRADE_QUOTE, SAMPLE_RENO_QUOTE, reviewRenoQuote, type RenoQuote } from "@/lib/home/renoQuote";
import { ceilingWallPlan } from "@/lib/home/ceilingWall"; // Stage 5
import { tilingPlan } from "@/lib/home/tiling";
import { prepareImageDataUrl } from "@/lib/home/clientImage";
import { RASTER_IMAGE_ACCEPT, detectImageFormatFromFile } from "@/lib/home/imageFormats";
import type { Design, Floorplan, I18n, Lang } from "@/lib/home/types";
import { useAuth } from "@/components/auth/AuthProvider";
import { PanelHeader, SegmentedTabs } from "./PanelPrimitives";

const isCn = (code?: string | null) => isDomesticMarket(code);

const C = {
  title: tr("Check a renovation quote & contract", "核对全工种装修报价与合同", "核對全工種裝修報價與合約", "リフォーム見積・契約チェック"),
  lead: tr(
    "Paste your contractor's quotation (electrical, carpentry, tiling, painting, waterproofing, demolition & fees) or audit renovation contract clauses for hidden traps.",
    "粘贴装修公司全工种报价（水电、定制柜、铺砖、油漆、防水、拆改与管理费）或上传截图，也可直接审核装修合同风险条款。",
    "貼上裝修公司全工種報價（水電、訂造櫃、鋪磚、油漆、防水、清拆與管理費），或直接審核裝修合約風險條款。",
    "業者の見積（電気・造作・タイル・塗装・防水・解体・管理費）または契約書文面を貼り付けて確認できます。",
  ),
  modeQuote: tr("Quotation audit", "报价单核对", "報價單核對", "見積チェック"),
  modeContract: tr("Contract risk audit", "合同避坑审核", "合約避坑審核", "契約リスク監査"),
  sampleFull: tr("Full-trade sample", "全工种避坑示例", "全工種避坑示例", "全工種サンプル"),
  contractPh: tr("Paste renovation contract clauses (payment %, warranty, variation cap, materials, delay)…", "粘贴装修合同条款（付款节点、保修年限、增项上限、材料约定、工期违约金）…", "貼上裝修合約條款（付款比例、保養年期、增項上限、材料約定）…", "契約書の条項（支払条件・保証・追加工事上限・材料指定・遅延罰則など）を貼り付け…"),
  contractSample: tr("Try risky contract sample", "用高风险合同示例试试", "用高風險合約示例試吓", "高リスク契約例で試す"),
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
  placeholderCn: tr("e.g. Floor tiling 95㎡ × ¥120/㎡ = ¥11,400", "例如：瓷砖铺贴 95㎡ × ¥120/㎡ = ¥11,400", "例如：瓷磚鋪貼 95㎡ × ¥120/㎡ = ¥11,400", "例：タイル施工 95㎡ × ¥120/㎡ = ¥11,400"),
  sample: tr("Try a sample quote", "用示例报价试试", "用示例報價試吓", "サンプルで試す"),
  sampleCn: tr("Fill CN half-package sample quote", "填入国内半包示例报价单", "填入國內半包示例報價單", "中国国内半包サンプルを入力"),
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

export function RenoQuoteCard({ design, plan, fp, lang, locked, mepBom }: { design: Design; plan: ElectricalPlan; fp: Pick<Floorplan, "rooms" | "doors">; lang: Lang; locked: boolean; mepBom?: MepBom | null }) {
  const t = (x: I18n) => x[lang];
  const { handleAuthRequired } = useAuth();
  const [mode, setMode] = useState<"quote" | "contract">("quote");
  const [quotes, setQuotes] = useState<RenoQuote[]>(design.renoQuotes ?? []);
  const [text, setText] = useState("");
  const [contractText, setContractText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const m = findMarket(design.market)!;
  const tiling = useMemo(() => {
    if (!("bounds" in fp)) return null;
    return tilingPlan({ fp: fp as Floorplan, settings: design.tiling, elecPlan: plan });
  }, [fp, design.tiling, plan]);
  const cwPlan = useMemo(() => { // Stage 5
    if (!design.ceilingWall || !("bounds" in fp)) return null;
    return ceilingWallPlan({ fp: fp as Floorplan, settings: design.ceilingWall, market: design.market, elecPlan: plan });
  }, [fp, design.ceilingWall, design.market, plan]);
  const contractAudit = useMemo(
    () => (contractText.trim() ? auditRenovationContract(contractText, { market: design.market, currency: m.currency }) : null),
    [contractText, design.market, m.currency],
  );

  useEffect(() => setQuotes(design.renoQuotes ?? []), [design.renoQuotes]);

  async function send(body: { text: string } | { image: string }) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/designs/${design.id}/reno-quote`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, j, {
          actionLabel: "继续报价单 AI 核对",
          onAuthed: () => {
            void send(body);
          },
        })
      ) {
        return;
      }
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
    if (!detectImageFormatFromFile(file)) {
      return setError("JPG / JPEG / PNG / WebP only");
    }
    setError("");
    void prepareImageDataUrl(file, { maxDim: 2048, maxBytes: 4.5 * 1024 * 1024 })
      .then((url) => send({ image: url }))
      .catch((e) => setError((e as Error).message || t(C.tooBig)));
  }

  async function remove(id: string) {
    const res = await fetch(`/api/designs/${design.id}/reno-quote?quote=${id}`, { method: "DELETE" });
    if (res.ok) setQuotes((await res.json()).quotes.map((x: { quote: RenoQuote }) => x.quote));
  }

  const cn = isCn(design.market);
  const money = (v: number) => (cn ? `¥${Math.round(v).toLocaleString("en")} CNY` : `${m.currency} ${Math.round(v).toLocaleString("en")}`);
  return (
    <div className="soft-card elec-card reno-card">
      <PanelHeader title={t(C.title)} subtitle={t(C.lead)} lang={lang} />
      <SegmentedTabs
        value={mode}
        onChange={setMode}
        ariaLabel={t(C.title)}
        items={[
          { id: "quote", label: t(C.modeQuote) },
          { id: "contract", label: t(C.modeContract) },
        ]}
      />
      {mode === "contract" ? (
        <>
          <textarea rows={5} value={contractText} maxLength={24000} disabled={locked} placeholder={t(C.contractPh)} onChange={(e) => setContractText(e.target.value)} />
          <div className="row-gap">
            <button type="button" className="btn-pill ghost" disabled={locked} onClick={() => setContractText(SAMPLE_CONTRACT_TEXT)}>{t(C.contractSample)}</button>
          </div>
          {contractAudit && (
            <div className="reno-result">
              <p className="small">
                <span className={`chip ${contractAudit.riskLevel === "high" ? "risk" : contractAudit.riskLevel === "medium" ? "warn" : "ok"}`}>
                  {contractAudit.score}/100
                </span>{" "}
                <b>{t(contractAudit.summary)}</b>
              </p>
              <ul className="elec-issues">
                {contractAudit.checks.map((c) => (
                  <li key={c.id}>
                    <span className={`chip ${c.status === "pass" ? "ok" : c.status === "risk" ? "risk" : "warn"}`}>
                      {c.status === "pass" ? "✓" : "!"}
                    </span>
                    <span>
                      <b>{t(c.title)}</b>{c.threshold ? ` (${c.threshold})` : ""} — {t(c.finding)}
                      <div className="muted small">→ {t(c.question)}</div>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <>
      <textarea rows={5} value={text} maxLength={12000} placeholder={cn ? t(C.placeholderCn) : t(C.placeholder)} disabled={locked || busy} onChange={(e) => setText(e.target.value)} />
      <div className="row-gap">
        {cn ? (
          <button type="button" className="btn-pill ghost" data-testid="reno-sample-cn-btn" disabled={locked || busy} onClick={() => setText(SAMPLE_CN_RENO_QUOTE)}>{t(C.sampleCn)}</button>
        ) : (
          <>
            <button type="button" className="btn-pill ghost" disabled={locked || busy} onClick={() => setText(`${SAMPLE_RENO_QUOTE.replace(/\nTotal:.*$/, "")}\n${SAMPLE_CARPENTRY_QUOTE}\nTotal: $27,260`)}>{t(C.sample)}</button>
            <button type="button" className="btn-pill ghost" disabled={locked || busy} onClick={() => setText(SAMPLE_FULL_TRADE_QUOTE)}>{t(C.sampleFull)}</button>
          </>
        )}
        <label className={`btn-pill ghost ${locked || busy ? "disabled" : ""}`}>
          {t(C.upload)}
          <input type="file" accept={RASTER_IMAGE_ACCEPT} hidden disabled={locked || busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <button type="button" className="btn-pill primary" disabled={locked || busy || !text.trim()} onClick={() => void send({ text })}>{busy ? t(C.checking) : t(C.check)}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {quotes.map((q) => {
        const r = reviewRenoQuote(q, plan, design.market, m.currency, fp, tiling, mepBom, cwPlan); // Stage 5
        return (
          <div key={q.id} className="reno-result">
            <div className="row-between">
              <b>{q.company ?? "—"}</b>
              <span className="muted small">{t(C.parsedBy)}: {q.parser === "llm" ? "AI" : "rules"} · {new Date(q.createdAt).toISOString().slice(0, 10)} <button type="button" className="link-btn" onClick={() => remove(q.id)}>{t(C.remove)}</button></span>
            </div>
            <div className="elec-table-wrap"><table className="elec-table">
              <thead><tr><th>{t(C.cat)}</th><th className="num">{t(C.quoted)}</th><th className="num">{t(C.needs)}</th><th className="num">{t(C.unit)}{cn ? " (¥)" : ""}</th><th className="num">{t(C.amount)}{cn ? " (¥)" : ""}</th></tr></thead>
              <tbody>
                {(cn ? [...r.rows].sort((a, b) => Number((b.quoted > 0 || b.amount > 0)) - Number((a.quoted > 0 || a.amount > 0))) : r.rows).map((row) => {
                  const unitSuffix =
                    row.unit === "m2"
                      ? " ㎡"
                      : row.unit === "m"
                        ? lang === "en" ? " m" : " 延米"
                        : row.unit === "sqft"
                          ? " sq ft"
                          : row.unit === "ft"
                            ? " ft"
                            : "";
                  return (
                    <tr key={row.cat} className={r.issues.some((i) => i.cat === row.cat && i.level !== "info" && (i.code === "over" || i.code === "over_wall" || i.code === "over_area" || i.code === "over_skirting" || i.code === "over_finish_area" || i.code === "mgmt_fee_high" || i.code === "cn_mgmt_fee_high" || i.code === "cn_mep_uncapped" || i.code === "cn_paint_area_inflated")) ? "warn-row" : ""}>
                      <td>{t(CAT_LABEL[row.cat])}</td>
                      <td className="num">{row.quoted}{unitSuffix}</td>
                      <td className="num">{row.planned === undefined ? "—" : row.capacity ? `≤ ${row.planned}${unitSuffix || " ft"}` : `${row.planned}${unitSuffix}`}</td>
                      <td className="num">{row.avgUnit !== undefined ? `${cn ? "¥" : ""}${Math.round(row.avgUnit).toLocaleString("en")}` : "—"}</td>
                      <td className="num">{cn ? "¥" : ""}{Math.round(row.amount).toLocaleString("en")}</td>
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
        </>
      )}
    </div>
  );
}
