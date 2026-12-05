"use client";

// 工作台右栏的「落单流程」卡片：到岸价区间和本地零售对比、入住时间线 + 订单进度、同项目拼柜、
// 工厂回价审阅、找工厂同款。数字都来自服务端或 lib/home 里的纯计算，界面只负责展示和提交。
import { useEffect, useState } from "react";
import { T } from "./i18n";
import { explainRange } from "@/lib/home/budgetExplain";
import { isDomesticMarket } from "@/lib/home/markets";
import { buildTimeline, delayScenario, DURATIONS, orderReminder, STEP_LABEL, STAGE_STEP, timelineSummary, type TimelineStep } from "@/lib/home/timeline";
import { photoRequest, swatchRequest } from "@/lib/home/checklists";
import { SAMPLE_FREIGHT_QUOTE, reviewFreightQuote, type FreightQuote, type FreightReview } from "@/lib/home/freightQuote";
import { ORDER_STAGES, type Budget, type ComplianceIssue, type Design, type Lang, type Market, type OrderStage } from "@/lib/home/types";
import type { PoolEstimate } from "@/lib/home/pool";
import type { QuoteReview } from "@/lib/home/quotes";
import type { MatchReport, SetReport } from "@/lib/home/match";
import type { FactoryQuote } from "@/lib/home/types";
import { FactoryReview } from "./FactoryReview";
import { prepareImageDataUrl } from "@/lib/home/clientImage";
import { RASTER_IMAGE_ACCEPT, detectImageFormatFromFile } from "@/lib/home/imageFormats";
import { fmtDims, fmtVolume, unitsOf } from "@/lib/home/units";
import { useAuth } from "@/components/auth/AuthProvider";
import { gloss } from "./Gloss";

type Translate = (k: keyof typeof T) => string;
export type FlowState = { design: Design; budget: Budget; compliance: ComplianceIssue[] };
type Props = { st: FlowState; market: Market; lang: Lang; t: Translate; locked: boolean; onState: (s: FlowState) => void; patch: (body: Record<string, unknown>) => Promise<boolean> };

const isCn = (code?: string | null) => isDomesticMarket(code);
const fmt = (currency: string, v: number) => (currency === "CNY" ? `¥${Math.round(v).toLocaleString("en")}` : `${currency} ${Math.round(v).toLocaleString("en")}`);

export function freightLabel(b: Budget, t: Translate, marketCode?: string) {
  if (isCn(marketCode ?? b.market)) {
    return b.freightMode === "LCL" ? t("lclCn") : t("fclOwnCn");
  }
  if (b.freightMode === "LCL") return t("lcl");
  return `${[b.fcl40 ? `${b.fcl40}×40HQ` : "", b.fcl20 ? `${b.fcl20}×20GP` : ""].filter(Boolean).join(" + ")} ${t("fclOwn")}`;
}

const CN_STAGE_LABEL: Partial<Record<OrderStage, Record<Lang, string>>> = {
  warehouse: { en: "Factory QA & dispatch prep", "zh-Hans": "厂区质检与发运备货", "zh-Hant": "廠區質檢與發運備貨", ja: "工場検品・出荷準備" },
  shipped: { en: "Domestic line dispatched", "zh-Hans": "国内专线已发车", "zh-Hant": "國內專線已發車", ja: "国内専用便出荷済み" },
  arrived: { en: "Arrived at city hub", "zh-Hans": "已达同城配送站", "zh-Hant": "已達同城配送站", ja: "市内配送拠点に到着" },
};

const CN_STAGE_TIP: Partial<Record<OrderStage, Record<Lang, string>>> = {
  warehouse: {
    en: "confirm cartons, edge protection and dispatch list at the Foshan factory",
    "zh-Hans": "在佛山厂区核对箱数、护角木架包装与发运清单",
    "zh-Hant": "喺佛山廠區核對箱數、包裝與發運清單",
    ja: "仏山工場で箱数・梱包・出荷明細を確認する",
  },
  shipped: {
    en: "confirm the domestic dedicated-line truck dispatch and waybill number",
    "zh-Hans": "确认国内专线发车时间，拿到物流运单号并跟进在途节点",
    "zh-Hant": "確認國內專線發車時間同物流運單號",
    ja: "国内専用便の出荷と送り状番号を確認する",
  },
  arrived: {
    en: "confirm city hub arrival and schedule door-to-door carry-in & installation",
    "zh-Hans": "确认货物抵达同城配送站，预约送货入户搬运与上门安装时间",
    "zh-Hant": "確認貨物抵達同城配送站，預約送貨入戶同上門安裝",
    ja: "市内拠点到着を確認し、搬入・組立設置の日時を予約する",
  },
};

/** 到岸价 / 国内直采总价下面：可能区间、本地零售对比、已按报价的件数 */
export function BudgetExtras({ b, market, lang, t }: { b: Budget; market: Market; lang: Lang; t: Translate }) {
  if (!b.lines.length) return null;
  const cn = isCn(market.code);
  const rawWhy = explainRange(b, market, lang);
  const why = cn
    ? {
        range:
          lang === "zh-Hans"
            ? `${fmt(b.currency, b.lowLocal)}–${Math.round(b.highLocal).toLocaleString("en")}：工厂出厂价 −5%/+10%，国内专线物流与入户搬运 −15%/+20%。`
            : lang === "zh-Hant"
              ? `${fmt(b.currency, b.lowLocal)}–${Math.round(b.highLocal).toLocaleString("en")}：工廠出廠價 −5%/+10%，國內專線物流與入戶搬運 −15%/+20%。`
              : lang === "ja"
                ? `${fmt(b.currency, b.lowLocal)}〜${Math.round(b.highLocal).toLocaleString("en")}：工場価格 −5%/+10%、国内専用便搬入 −15%/+20%。`
                : `${fmt(b.currency, b.lowLocal)}–${Math.round(b.highLocal).toLocaleString("en")}: factory price −5%/+10%, domestic dedicated-line delivery −15%/+20%.`,
        retail: rawWhy.retail,
      }
    : rawWhy;
  return (
    <div className="budget-extras">
      <details>
        <summary>
          <span>{t("range")}</span>
          <b>{fmt(b.currency, b.lowLocal)} – {Math.round(b.highLocal).toLocaleString("en")}</b>
        </summary>
        <p>{why.range}</p>
      </details>
      <details>
        <summary>
          <span>{t("retailRef")}</span>
          <b>{fmt(b.currency, b.retailLowLocal)} – {Math.round(b.retailHighLocal).toLocaleString("en")}</b>
        </summary>
        <p>{why.retail}</p>
      </details>
      {b.savingPct > 0 && (
        <div className="saving-chip">
          {t("saveAbout")} <b>{b.savingPct}%</b> · {fmt(b.currency, b.savingLocal)}
        </div>
      )}
      {b.quotedItems > 0 && <p className="on-dark-muted tiny">{b.quotedItems} {t("quotedN")}</p>}
    </div>
  );
}

/** 入住日倒排 + 订单进度打勾 + 钥匙延期推演 + 下一步提醒 + 发货前照片确认 */
export function TimelineCard({ st, lang, t, locked, patch }: Props) {
  const d = st.design;
  const cn = isCn(d.market);
  const tl = buildTimeline(st.budget, d.moveIn);
  const [delay, setDelay] = useState(0);
  const [copied, setCopied] = useState("");
  const date = (step: TimelineStep | "quoted") => {
    if (step !== "quoted") return tl.milestones.find((m) => m.step === step)?.date ?? "";
    const rfq = Date.parse(`${tl.latestRfq}T00:00:00Z`);
    return new Date(rfq + DURATIONS.quoting * 86_400_000).toISOString().slice(0, 10);
  };
  const order = d.order ?? {};
  const rawReminder = orderReminder(order, tl, lang, d.title);
  const reminder =
    cn && rawReminder && CN_STAGE_LABEL[rawReminder.stage] && CN_STAGE_TIP[rawReminder.stage]
      ? {
          ...rawReminder,
          text:
            lang === "zh-Hans"
              ? `【看山家装】你的方案${d.title ? `「${d.title}」` : ""}下一步：${CN_STAGE_LABEL[rawReminder.stage]!["zh-Hans"]}，计划 ${rawReminder.date}。要做：${CN_STAGE_TIP[rawReminder.stage]!["zh-Hans"]}。`
              : lang === "zh-Hant"
                ? `【看山家裝】你嘅方案${d.title ? `「${d.title}」` : ""}下一步：${CN_STAGE_LABEL[rawReminder.stage]!["zh-Hant"]}，計劃 ${rawReminder.date}。要做：${CN_STAGE_TIP[rawReminder.stage]!["zh-Hant"]}。`
                : lang === "ja"
                  ? `【看山ホーム】プラン${d.title ? `「${d.title}」` : ""}の次のステップ：${CN_STAGE_LABEL[rawReminder.stage]!.ja}、予定 ${rawReminder.date}。やること：${CN_STAGE_TIP[rawReminder.stage]!.ja}。`
                  : `[Kanshan Home] Next step for your plan${d.title ? ` "${d.title}"` : ""}: ${CN_STAGE_LABEL[rawReminder.stage]!.en} — planned ${rawReminder.date}. To do: ${CN_STAGE_TIP[rawReminder.stage]!.en}.`,
        }
      : rawReminder;
  const rawSummary = timelineSummary(tl, lang);
  const summaryText = cn
    ? rawSummary
        .replace(/马上拼箱发货/g, "安排国内专线直发")
        .replace(/即刻拼箱出貨/g, "安排國內專線直發")
        .replace(/ship LCL right away/gi, "dispatch via domestic express line")
        .replace(/すぐ混載で出荷する/g, "国内専用便で出荷する")
    : rawSummary;
  const scenario = delay > 0 && d.moveIn ? delayScenario(st.budget, d.moveIn, delay, { orderStarted: !!order.deposit }) : null;
  const scenarioAdvice = scenario
    ? cn
      ? scenario.advice[lang]
          .replace(/货代仓/g, "专线中转仓")
          .replace(/貨代倉/g, "專線中轉倉")
          .replace(/forwarder warehouse/gi, "domestic transit hub")
          .replace(/装柜前/g, "发车前")
          .replace(/裝櫃前/g, "發車前")
          .replace(/拼箱/g, "国内专线")
          .replace(/\bLCL\b/g, "domestic line")
      : scenario.advice[lang]
    : "";
  const photos = photoRequest(d);
  const swatches = swatchRequest(d);
  const copy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(""), 1500);
  };
  const loc = (cny: number) => fmt(st.budget.currency, cny * (st.budget.totalCny > 0 ? st.budget.totalLocal / st.budget.totalCny : 0));
  const stageLabelKey = (stage: OrderStage): keyof typeof T => {
    if (cn && (stage === "warehouse" || stage === "shipped" || stage === "arrived")) {
      return `stage_${stage}_cn` as keyof typeof T;
    }
    return `stage_${stage}` as keyof typeof T;
  };
  return (
    <div className="soft-card">
      <div className="row-between">
        <h3 className="serif">{t("timeline")}</h3>
        <label className="date-field">
          <span className="muted small">{t("moveIn")}</span>
          <input type="date" value={d.moveIn ?? ""} disabled={locked} onChange={(e) => void patch({ moveIn: e.target.value || null })} />
        </label>
      </div>
      <p className={`tl-summary ${tl.fromMoveIn ? tl.status : ""}`}>{cn ? summaryText : gloss(summaryText, lang)}</p>
      {reminder && (
        <div className="row-gap" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
          <button type="button" className="btn-pill ghost small" disabled={locked} onClick={() => void copy("reminder", reminder.text)} title={t("reminderHint")}>
            {copied === "reminder" ? t("copied") : t("copyReminder")}
          </button>
          {swatches.length > 0 && (
            <button type="button" className="btn-pill ghost small" disabled={locked} onClick={() => void copy("swatches", swatches.map((s) => `【${s.factory} · ${s.rfqNo}】\n${s.text}`).join("\n\n"))}>
              {copied === "swatches" ? t("copied") : t("copySwatchRequest")}
            </button>
          )}
        </div>
      )}
      {st.budget.lines.length > 0 && <p className="muted tiny" style={{ margin: "0 0 6px" }}>{t(cn ? "airOutHintCn" : "airOutHint")}</p>}
      <ol className="tl">
        {ORDER_STAGES.map((stage) => {
          const done = order[stage];
          const label = t(stageLabelKey(stage));
          return (
            <li key={stage} className={done ? "done" : ""}>
              <label>
                <input type="checkbox" checked={!!done} disabled={locked} onChange={(e) => void patch({ orderStage: { stage, done: e.target.checked } })} />
                <span>{cn ? label : gloss(label, lang)}</span>
              </label>
              <small className="muted">{done ? `✓ ${done}` : `${t("planned")} ${date(STAGE_STEP[stage])}`}</small>
              {stage === "qc" && !done && photos.length > 0 && (
                <div className="delay-box">
                  <p className="muted tiny" style={{ margin: 0 }}>{t("photoConfirmHint")}</p>
                  <button type="button" className="btn-pill ghost small" disabled={locked} onClick={() => void copy("photos", photos.map((p) => `【${p.factory} · ${p.rfqNo}】\n${p.text}`).join("\n\n"))}>
                    {copied === "photos" ? t("copied") : t("copyPhotoRequest")}
                  </button>
                </div>
              )}
            </li>
          );
        })}
        <li className="tl-end">
          <span>{STEP_LABEL.movein[lang]}</span>
          <small className="muted">{tl.moveIn}</small>
        </li>
      </ol>
      {tl.fromMoveIn && st.budget.cbm > 0 && (
        <div className="delay-box">
          <div className="delay-row">
            <span className="muted small">{t("delayWhatIf")}</span>
            <select value={delay} disabled={locked} onChange={(e) => setDelay(Number(e.target.value))} aria-label={t("delayWhatIf")}>
              <option value={0}>—</option>
              {[1, 2, 3, 6].map((n) => <option key={n} value={n}>+{n} {t("delayMonths")}</option>)}
            </select>
          </div>
          {scenario && (
            <>
              <p className="delay-advice">{scenarioAdvice}</p>
              {!scenario.canShift && scenario.storageDays > 0 && (
                <div className="delay-grid">
                  <div><small className="muted">{t("factoryStorage")} · {scenario.storageDays} {t("days")}</small><b>{loc(scenario.factoryCny)}</b></div>
                  <div><small className="muted">{t(cn ? "forwarderStorageCn" : "forwarderStorage")} · {scenario.storageDays} {t("days")}</small><b>{loc(scenario.forwarderCny)}</b></div>
                </div>
              )}
              <p className="muted tiny" style={{ margin: 0 }}>{t(cn ? "delayHintCn" : "delayHint")}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** 同项目拼柜 / 国内同小区团购拼单 */
export function PoolCard({ st, market, lang, t, locked, patch }: Props) {
  const d = st.design;
  const cn = isCn(d.market);
  const [pool, setPool] = useState<PoolEstimate | null>(null);
  const [assume, setAssume] = useState(3);
  const version = JSON.stringify([d.placements.length, st.budget.cbm, d.project, d.market, assume]);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/designs/${d.id}/pool?assume=${assume}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => !ctrl.signal.aborted && p && setPool(p))
      .catch(() => {});
    return () => ctrl.abort();
  }, [d.id, version, assume]);
  const loc = (cny: number) => fmt(market.currency, cny * market.perCny);
  return (
    <div className="soft-card" data-testid={cn ? "cn-groupbuy-pool-card" : "pool-card"}>
      <h3 className="serif">{t(cn ? "poolCn" : "pool")}</h3>
      {d.estateId && (
        <a className="btn small-btn" href={`/e/${d.estateId}?lang=${d.lang}`} target="_blank" rel="noreferrer">{t("estateCommunity")} ↗</a>
      )}
      <label className="field compact">
        <span className="muted small">{t(cn ? "projectCn" : "project")}</span>
        <input key={d.project ?? ""} defaultValue={d.project ?? ""} maxLength={80} placeholder={t(cn ? "projectPhCn" : "projectPh")} disabled={locked}
          onBlur={(e) => e.target.value.trim() !== (d.project ?? "") && void patch({ project: e.target.value })} />
      </label>
      {pool && pool.cbm > 0 && (
        <>
          <p className="small">
            {pool.hypothetical ? (
              <>
                {t(cn ? "poolHypoCn" : "poolHypo")}{" "}
                <select value={assume} disabled={locked} onChange={(e) => setAssume(Number(e.target.value))} aria-label={t("households")}>
                  {[2, 3, 4, 5, 6, 8].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>{" "}
                {t("households")}
              </>
            ) : (
              <><b>{pool.households}</b> {t(cn ? "poolRealCn" : "poolReal")}</>
            )}
            {" · "}{fmtVolume(pool.cbm, unitsOf(d))} ·{" "}
            {cn
              ? pool.mode === "LCL" ? t("lclCn") : t("fclOwnCn")
              : gloss(pool.mode === "LCL" ? t("lcl") : [pool.fcl40 ? `${pool.fcl40}×40HQ` : "", pool.fcl20 ? `${pool.fcl20}×20GP` : ""].filter(Boolean).join(" + "), lang)}
            {!cn && pool.mode === "FCL" ? ` · ${Math.round(pool.fill * 100)}%` : ""}
          </p>
          <div className="pool-grid">
            <div><small className="muted">{t(cn ? "poolSoloCn" : "poolSolo")}</small><b>{loc(pool.mySoloCny)}</b></div>
            <div><small className="muted">{t(cn ? "poolShareCn" : "poolShare")}</small><b>{loc(pool.myShareCny)}</b></div>
            <div className={pool.savingCny > 0 ? "good" : ""}><small className="muted">{t("poolSave")}</small><b>{loc(Math.max(0, pool.savingCny))}</b></div>
          </div>
        </>
      )}
      <p className="muted tiny">{t(cn ? "poolHintCn" : "poolHint")}</p>
    </div>
  );
}

type RfqRow = { no: string; factory: string; city: string; items: number; issued?: boolean; replyPath: string | null; quote?: FactoryQuote; review?: QuoteReview };

/** 工厂回价：回价链接、粘贴微信回复、逐项审阅、采用报价 */
export function QuotesCard({ st, lang, t, locked, onState }: Props) {
  const d = st.design;
  const { handleAuthRequired } = useAuth();
  const [rows, setRows] = useState<RfqRow[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const version = JSON.stringify([d.placements.map((p) => p.itemId), d.market, d.quotes?.length]);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/designs/${d.id}/quotes`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => !ctrl.signal.aborted && j && setRows(j.rfqs ?? []))
      .catch(() => {});
    return () => ctrl.abort();
  }, [d.id, version]);

  async function send(no: string) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/designs/${d.id}/quotes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rfqNo: no, mode: "text", text }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setRows(j.rfqs);
      setText("");
      setOpen(null);
      const s = await fetch(`/api/designs/${d.id}`).then((x) => x.json());
      onState(s);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function update(no: string, body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/designs/${d.id}/quotes`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rfqNo: no, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (
        handleAuthRequired(r, j, {
          actionLabel: t("usePrices"),
          onAuthed: () => {
            void update(no, body);
          },
        })
      ) {
        return;
      }
      if (r.ok) {
        setRows(j.rfqs);
        onState({ design: j.design, budget: j.budget, compliance: j.compliance });
      } else {
        setError(typeof j.error === "string" ? j.error : `HTTP ${r.status}`);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!rows.length) return null;
  return (
    <div className="soft-card">
      <h3 className="serif">{t("quotes")}</h3>
      <p className="muted tiny">{gloss(t("quotesHint"), lang)}</p>
      <ul className="quote-list">
        {rows.map((r) => {
          const rv = r.review;
          return (
            <li key={r.no}>
              <div className="row-between">
                <span className="small"><b>{r.factory}</b><br /><small className="muted">{r.no} · {r.city}</small></span>
                <span className={`chip ${rv ? rv.level : ""}`}>{rv ? (rv.issues.length ? `${rv.issues.length} ⚑` : "✓") : t("awaiting")}</span>
              </div>
              {rv && (
                <>
                  <table className="quote-table">
                    <tbody>
                      {rv.lines.map((l) => (
                        <tr key={l.itemId} className={l.level}>
                          <td>{l.nameCN} ×{l.qty}</td>
                          <td className="num">{l.unit !== undefined ? `¥${l.unit}` : "—"}</td>
                          <td className="num muted">{l.deltaPct !== undefined ? `${l.deltaPct > 0 ? "+" : ""}${l.deltaPct}%` : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="tiny muted">
                    {t("quotedTotal")} ¥{rv.computedTotal.toLocaleString("en")}
                    {rv.extrasTotal > 0 && <> (¥{rv.linesTotal.toLocaleString("en")} + ¥{rv.extrasTotal.toLocaleString("en")})</>}
                    {rv.taxMode && <> · {rv.taxMode === "vat13" ? "VAT 13%" : "Ex-tax"}</>}
                    {r.quote?.revision && r.quote.revision > 1 && <> · v{r.quote.revision}</>}
                    {" · % = "}{t("vsRef")}
                  </p>
                  {rv.issues.length ? (
                    <ul className="checks">{rv.issues.map((i, k) => <li key={k} className={i.level}>{i.message[lang]}</li>)}</ul>
                  ) : <p className="small">{t("noIssues")}</p>}
                </>
              )}
              <div className="quote-actions">
                <button type="button" className="btn-pill ghost small" disabled={busy} onClick={() => {
                  const issueAndCopy = async () => {
                    let path = r.replyPath;
                    if (!path) {
                      setBusy(true);
                      setError("");
                      try {
                        const res = await fetch(`/api/designs/${d.id}/rfq/issue`, {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ rfqNo: r.no }),
                        });
                        const j = await res.json().catch(() => ({}));
                        if (
                          handleAuthRequired(res, j, {
                            actionLabel: t("replyLink"),
                            onAuthed: () => {
                              void issueAndCopy();
                            },
                          })
                        ) {
                          return;
                        }
                        if (!res.ok) {
                          setError(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
                          return;
                        }
                        const hit = Array.isArray(j.issued) ? (j.issued as { no: string; replyPath: string }[]).find((x) => x.no === r.no) : null;
                        if (hit?.replyPath) {
                          path = hit.replyPath;
                          setRows((prev) => prev.map((row) => (row.no === r.no ? { ...row, issued: true, replyPath: hit.replyPath } : row)));
                        }
                      } finally {
                        setBusy(false);
                      }
                    }
                    if (path) {
                      await navigator.clipboard.writeText(`${location.origin}${path}`).catch(() => {});
                      setCopied(r.no);
                      setTimeout(() => setCopied(""), 1500);
                    }
                  };
                  void issueAndCopy();
                }}>{copied === r.no ? t("copied") : t("replyLink")}</button>
                <button type="button" className="btn-pill ghost small" disabled={locked || busy} onClick={() => setOpen(open === r.no ? null : r.no)}>{t("pasteReply")}</button>
                {r.quote && (
                  <>
                    <button type="button" className={`btn-pill small ${r.quote.accepted ? "primary" : "ghost"}`} disabled={locked || busy} onClick={() => void update(r.no, { accepted: !r.quote!.accepted })}>
                      {r.quote.accepted ? t("pricesInUse") : t("usePrices")}
                    </button>
                    <button type="button" className="btn-pill ghost small" disabled={locked || busy} onClick={() => void update(r.no, { remove: true })}>{t("remove")}</button>
                  </>
                )}
              </div>
              {open === r.no && (
                <form className="quote-paste" onSubmit={(e) => {
                  e.preventDefault();
                  void send(r.no);
                }}>
                  <textarea rows={5} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("pasteReply")} aria-label={t("pasteReply")} />
                  <button className="btn-pill primary small" disabled={busy || !text.trim()}>{busy ? t("reading") : t("readReply")}</button>
                  {error && <p className="error small" role="alert">{error}</p>}
                </form>
              )}
              <FactoryReview designId={d.id} factory={r.factory} lang={lang} canReview={!!r.quote?.accepted} />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 找工厂同款：描述 / 拖拽截图（直连多模态）→ 目录里接近的款 → 一键摆进 3D */
export function SimilarCard({ st, market, t, locked, onState }: Props) {
  const d = st.design;
  const { handleAuthRequired } = useAuth();
  const [text, setText] = useState("");
  const [price, setPrice] = useState("");
  const [image, setImage] = useState<string | undefined>();
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [res, setRes] = useState<MatchReport | null>(null);
  function readFile(f?: File) {
    if (!f) return;
    if (!detectImageFormatFromFile(f)) return setError("JPG / JPEG / PNG / WebP only");
    setError("");
    void prepareImageDataUrl(f, { maxDim: 1600, maxBytes: 3.5 * 1024 * 1024 })
      .then((url) => setImage(url))
      .catch((e) => setError((e as Error).message || "Could not decode image"));
  }
  async function find() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/designs/${d.id}/match`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, image, priceLocal: Number(price) || undefined }) });
      const j = await r.json().catch(() => ({}));
      if (
        handleAuthRequired(r, j, {
          actionLabel: t("similar"),
          onAuthed: () => {
            void find();
          },
        })
      ) {
        return;
      }
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setRes(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function add(itemId: string) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/designs/${d.id}/place`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      onState(j);
      setRes(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const cn = isCn(d.market);
  return (
    <details className="soft-card similar" open>
      <summary><h3 className="serif">{t("similar")}</h3></summary>
      <p className="muted tiny">{t(cn ? "similarHintCn" : "similarHint")}</p>
      <form onSubmit={(e) => {
        e.preventDefault();
        void find();
      }}>
        <label
          className={`drop-img-zone ${dragOver ? "over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            readFile(e.dataTransfer.files?.[0]);
          }}
        >
          {image ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image} alt="" style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 8 }} />
              <span>✓ {t("screenshot")}</span>
              <button type="button" className="link-btn tiny" onClick={(e) => { e.preventDefault(); setImage(undefined); }}>{t("clear")}</button>
            </div>
          ) : (
            <span>📷 {t("dropImageHint")}</span>
          )}
          <input type="file" accept={RASTER_IMAGE_ACCEPT} hidden onChange={(e) => readFile(e.target.files?.[0])} />
        </label>
        <textarea rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("similarPh")} aria-label={t("similar")} />
        <div className="similar-row">
          <input type="number" min={0} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={`${market.currency}`} aria-label={market.currency} />
          <button className="btn-pill primary small" disabled={busy || locked || (!text.trim() && !image)}>{busy ? t("reading") : t("findIt")}</button>
        </div>
      </form>
      {error && <p className="error small" role="alert">{error}</p>}
      {res && (
        res.matches.length ? (
          <ul className="match-list">
            {res.matches.map((m) => (
              <li key={m.item.id}>
                <span className="swatch" style={{ background: m.item.color }} />
                <span className="it-name">
                  {m.item.name[st.design.lang]}
                  <small>{m.item.city} · {fmtDims([m.item.w, m.item.d], unitsOf(st.design))} · {t(cn ? "addsToTotalCn" : "addsToTotal")} {fmt(res.currency, m.addedLocal)}</small>
                </span>
                <button type="button" className="btn-pill ghost small" disabled={busy || locked} onClick={() => void add(m.item.id)}>{t("addToPlan")}</button>
              </li>
            ))}
            {res.savingLocal !== undefined && res.savingLocal > 0 && <li className="small good">{t("seenPrice")} {fmt(res.currency, res.savingLocal)}</li>}
          </ul>
        ) : <p className="small muted">{t("noMatch")}</p>
      )}
    </details>
  );
}

/** 整套对标：贴本地购物车 / 报价单 → 逐件匹配 + 整套到岸价 vs 本地总价，一键全加进方案 */
export function SetMatchCard({ st, market, t, locked, onState }: Props) {
  const d = st.design;
  const { handleAuthRequired } = useAuth();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [res, setRes] = useState<SetReport | null>(null);
  const [added, setAdded] = useState(0);
  async function match() {
    setBusy(true);
    setError("");
    setAdded(0);
    try {
      const r = await fetch(`/api/designs/${d.id}/match-set`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const j = await r.json().catch(() => ({}));
      if (
        handleAuthRequired(r, j, {
          actionLabel: t("setMatch"),
          onAuthed: () => {
            void match();
          },
        })
      ) {
        return;
      }
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setRes(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function addAll() {
    if (!res) return;
    setBusy(true);
    setError("");
    let n = 0;
    let last: FlowState | null = null;
    try {
      for (const line of res.lines) {
        if (!line.match) continue;
        for (let k = 0; k < line.qty; k++) {
          const r = await fetch(`/api/designs/${d.id}/place`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: line.match.item.id }) });
          const j = await r.json();
          if (!r.ok) { setError(j.error ?? `HTTP ${r.status}`); break; }
          last = j;
          n++;
        }
      }
      if (last) onState(last);
      setAdded(n);
      if (n > 0) setRes(null);
    } finally {
      setBusy(false);
    }
  }
  const cn = isCn(d.market);
  return (
    <details className="soft-card set-match">
      <summary><h3 className="serif">{t("setMatch")}</h3></summary>
      <p className="muted tiny">{t(cn ? "setMatchHintCn" : "setMatchHint")}</p>
      <form onSubmit={(e) => { e.preventDefault(); void match(); }}>
        <textarea rows={4} maxLength={6000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("setMatchPh")} aria-label={t("setMatch")} />
        <div className="row-gap" style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <button className="btn-pill primary small" disabled={busy || locked || !text.trim()}>{busy ? t("reading") : t("matchSetGo")}</button>
        </div>
      </form>
      {error && <p className="error small" role="alert">{error}</p>}
      {added > 0 && <p className="small good">✓ {added} {t("itemsN")}</p>}
      {res && (
        <>
          <p className="muted tiny">{res.matched}/{res.lines.length} {t("matchedOf")} · {res.via === "llm" ? "AI" : "rules"}</p>
          <ul className="set-lines">
            {res.lines.map((l, i) => (
              <li key={i}>
                <span className="set-title">
                  {l.match ? l.match.item.name[st.design.lang] : l.title}
                  <small>×{l.qty}{l.match ? ` · ${l.match.item.city}` : ` · ${t("unmatched")}`}</small>
                </span>
                {l.priceLocal !== undefined && <span className="num muted">{fmt(res.currency, l.priceLocal)}</span>}
                {l.match && <span className="num">→ {fmt(res.currency, l.match.addedLocal)}</span>}
              </li>
            ))}
          </ul>
          {res.matched > 0 && (
            <div className="set-totals">
              <span>{t("setLocalTotal")} <b>{fmt(res.currency, res.localTotal)}</b></span>
              <span>{t(cn ? "setLandedTotalCn" : "setLandedTotal")} <b>{fmt(res.currency, res.landedTotal)}</b></span>
              {res.savingLocal > 0 && <span className="good">{t("setSaving")} <b>{res.savingPct}% · {fmt(res.currency, res.savingLocal)}</b></span>}
            </div>
          )}
      {res && res.matched > 0 && (
            <button type="button" className="btn-pill primary small" style={{ marginTop: 8 }} disabled={busy || locked} onClick={() => void addAll()}>{t("addAll")}</button>
          )}
        </>
      )}
    </details>
  );
}

/** 货代 / 集运仓报价与体积（CBM）核对卡片：揪出虚报体积、算术差错和隐形收费 */
export function FreightQuoteCard({ st, lang, t, locked }: Props) {
  const d = st.design;
  const { handleAuthRequired } = useAuth();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [list, setList] = useState<{ quote: FreightQuote; review: FreightReview }[]>(() =>
    (d.freightQuotes ?? []).map((q) => ({ quote: q, review: reviewFreightQuote(q, st.budget.cbm, d.market) })),
  );

  useEffect(() => {
    setList((d.freightQuotes ?? []).map((q) => ({ quote: q, review: reviewFreightQuote(q, st.budget.cbm, d.market) })));
  }, [d.freightQuotes, st.budget.cbm, d.market]);

  async function submit(bodyText: string) {
    if (!bodyText.trim()) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/designs/${d.id}/freight-quote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: bodyText }),
      });
      const j = await r.json().catch(() => ({}));
      if (
        handleAuthRequired(r, j, {
          actionLabel: t("freightCheck"),
          onAuthed: () => {
            void submit(bodyText);
          },
        })
      ) {
        return;
      }
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setList(j.quotes ?? []);
      setText("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(qid: string) {
    setBusy(true);
    try {
      const r = await fetch(`/api/designs/${d.id}/freight-quote?qid=${encodeURIComponent(qid)}`, { method: "DELETE" });
      const j = await r.json();
      if (r.ok) setList(j.quotes ?? []);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="soft-card reno-card">
      <h3 className="serif">{t("freightCheck")}</h3>
      <p className="muted tiny">{gloss(t("freightCheckHint"), lang)}</p>
      <textarea rows={4} maxLength={12000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("freightCheckPh")} aria-label={t("freightCheck")} />
      <div className="row-gap">
        <button type="button" className="btn-pill primary small" disabled={busy || locked || !text.trim()} onClick={() => void submit(text)}>
          {busy ? t("reading") : t("freightCheckGo")}
        </button>
        <button type="button" className="btn-pill ghost small" disabled={busy || locked} onClick={() => { setText(SAMPLE_FREIGHT_QUOTE); void submit(SAMPLE_FREIGHT_QUOTE); }}>
          {t("freightCheckSample")}
        </button>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      {list.map(({ quote, review }) => {
        const over = (review.cbmDiffPct ?? 0) > 20;
        const pct = review.quotedCbm && review.planCbm > 0 ? Math.min(100, Math.round((review.planCbm / Math.max(review.quotedCbm, review.planCbm)) * 100)) : 0;
        return (
          <div key={quote.id} className="reno-result">
            <div className="row-between">
              <b className="small">{quote.company || t("freightCheck")}</b>
              <button type="button" className="link-btn tiny" disabled={busy || locked} onClick={() => void remove(quote.id)}>{t("remove")}</button>
            </div>
            {review.quotedCbm !== undefined && review.planCbm > 0 && (
              <div className="cbm-bar">
                <div className="row-between">
                  <span>CBM: <b>{review.quotedCbm} m³</b> vs ~{review.planCbm} m³</span>
                  <span className={over ? "risk-text" : "ok-text"}>{review.cbmDiffPct! > 0 ? `+${review.cbmDiffPct}%` : `${review.cbmDiffPct}%`}</span>
                </div>
                <div className="cbm-bar-track"><i className={over ? "over" : ""} style={{ width: `${over ? 100 : Math.max(20, pct)}%` }} /></div>
              </div>
            )}
            <p className="tiny muted" style={{ margin: 0 }}>
              {t("quotedTotal")}: {review.currency} {review.sum.toLocaleString("en")}
              {review.statedTotal !== undefined && review.statedTotal !== review.sum ? ` (bill: ${review.statedTotal.toLocaleString("en")})` : ""}
            </p>
            {review.issues.length ? (
              <ul className="checks">
                {review.issues.map((it, idx) => <li key={idx} className={it.level}>{it.message[lang]}</li>)}
              </ul>
            ) : (
              <p className="small ok-text">{t("noIssues")}</p>
            )}
            {review.cbmFollowupCN && (
              <button type="button" className="btn-pill ghost small" disabled={locked} onClick={async () => {
                await navigator.clipboard.writeText(review.cbmFollowupCN!).catch(() => {});
                setCopied(quote.id);
                setTimeout(() => setCopied(""), 1500);
              }}>
                {copied === quote.id ? t("copied") : t("copyCbmFollowup")}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
