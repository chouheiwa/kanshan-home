"use client";

// 工厂在线回价表单（简体中文）：支持历史报价完整回填、已采用锁定修订、附加费与税票拆分、常用条款一键套用、移动端友好输入。
import { useState } from "react";
import { FACTORY_ECO_GRADE_LABELS, type FactoryEcoGrade } from "@/lib/home/factoryCatalog";
import { B2B_LANG_OPTIONS, b2bT, toB2bLang } from "@/lib/home/factoryI18n";
import { isDomesticMarket } from "@/lib/home/markets";
import type { FactoryTemplate, QuoteExtras, QuoteLine, TaxMode } from "@/lib/home/types";
import { useLangValue } from "./langContext";

type Line = {
  id: string;
  name: string;
  qty: number;
  size: string;
  material: string;
  color: string;
  specs: string[];
  target: number;
  floorCode?: string;
  packingMark?: string;
  packingMarks?: string[];
};

type ExistingQuote = {
  submittedAt: string;
  lines: QuoteLine[];
  taxMode?: TaxMode;
  extras?: QuoteExtras;
  leadDays?: number;
  deposit?: number;
  packaging?: string;
  certs?: string;
  ecoGrade?: FactoryEcoGrade;
  ecoReportNo?: string;
  validDays?: number;
  notes?: string;
  accepted?: boolean;
  revision?: number;
  needsReconfirm?: boolean;
};

type FactoryAuthState = {
  signedIn: boolean;
  isFactoryMember: boolean;
  matchedFactory: boolean;
  canQuote: boolean;
  factoryName?: string;
};

export default function FactoryReply(props: {
  token: string;
  market?: string;
  leadDays: number;
  electric?: string;
  lines: Line[];
  existing?: ExistingQuote;
  template?: FactoryTemplate;
  factoryAuth?: FactoryAuthState;
}) {
  const [lang, setLang] = useLangValue();
  const b2bLang = toB2bLang(lang);
  const bt = (k: Parameters<typeof b2bT>[1]) => b2bT(b2bLang, k);
  const isDomestic = isDomesticMarket(props.market);
  const ex = props.existing;
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries((ex?.lines ?? []).map((l) => [l.itemId, String(l.unitCny)])),
  );
  const [moq, setMoq] = useState<Record<string, string>>(() =>
    Object.fromEntries((ex?.lines ?? []).filter((l) => l.moq).map((l) => [l.itemId, String(l.moq)])),
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(ex?.taxMode ?? "ex_tax");
  const [extras, setExtras] = useState({
    cratingCny: ex?.extras?.cratingCny ? String(ex.extras.cratingCny) : "",
    customCny: ex?.extras?.customCny ? String(ex.extras.customCny) : "",
    deliveryCny: ex?.extras?.deliveryCny ? String(ex.extras.deliveryCny) : "",
  });
  const [form, setForm] = useState({
    leadDays: ex?.leadDays ? String(ex.leadDays) : "",
    deposit: ex?.deposit !== undefined ? String(Math.round(ex.deposit * 100)) : "30",
    packaging: ex?.packaging ?? "",
    certs: ex?.certs ?? "",
    ecoGrade: (ex?.ecoGrade ?? (isDomestic ? "ENF" : "")) as "" | FactoryEcoGrade,
    ecoReportNo: ex?.ecoReportNo ?? "",
    validDays: ex?.validDays ? String(ex.validDays) : "15",
    notes: ex?.notes ?? "",
  });
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [unlocked, setUnlocked] = useState(!ex?.accepted);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [doneInfo, setDoneInfo] = useState<{ revision: number; needsReconfirm: boolean } | null>(null);
  const [error, setError] = useState("");

  const locked = Boolean(ex?.accepted && !unlocked);
  const fa = props.factoryAuth;
  const canPerformPrivileged = Boolean(fa?.matchedFactory && fa?.canQuote);
  const loginHref = `/login?tab=factory&next=${encodeURIComponent(`/q/${props.token}`)}`;
  const linesTotal = props.lines.reduce((s, l) => s + (Number(prices[l.id]) || 0) * l.qty, 0);
  const extrasTotal = (Number(extras.cratingCny) || 0) + (Number(extras.customCny) || 0) + (Number(extras.deliveryCny) || 0);
  const total = Math.round((linesTotal + extrasTotal) * 100) / 100;

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setEx = (k: keyof typeof extras) => (e: React.ChangeEvent<HTMLInputElement>) => setExtras((x) => ({ ...x, [k]: e.target.value }));

  function fillTargets() {
    setPrices(Object.fromEntries(props.lines.map((l) => [l.id, String(l.target)])));
  }

  function applyTemplate() {
    const tpl = props.template;
    if (!tpl) return;
    if (tpl.taxMode) setTaxMode(tpl.taxMode);
    setForm((f) => ({
      ...f,
      deposit: tpl.deposit !== undefined ? String(tpl.deposit) : f.deposit,
      packaging: tpl.packaging ?? f.packaging,
      certs: tpl.certs ?? f.certs,
      ecoGrade: tpl.ecoGrade ?? f.ecoGrade,
      ecoReportNo: tpl.ecoReportNo ?? f.ecoReportNo,
      validDays: tpl.validDays !== undefined ? String(tpl.validDays) : f.validDays,
      notes: tpl.notes ?? f.notes,
    }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (locked) return;
    setState("busy");
    setError("");
    try {
      const res = await fetch(`/api/rfq/${props.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          lines: props.lines
            .filter((l) => Number(prices[l.id]) > 0)
            .map((l) => ({ itemId: l.id, unitCny: Number(prices[l.id]), moq: Number(moq[l.id]) || undefined })),
          taxMode,
          extras: {
            cratingCny: Number(extras.cratingCny) || undefined,
            customCny: Number(extras.customCny) || undefined,
            deliveryCny: Number(extras.deliveryCny) || undefined,
          },
          leadDays: Number(form.leadDays) || undefined,
          deposit: Number(form.deposit) || undefined,
          payment: form.deposit ? `${form.deposit}% 定金，余款验货后付清` : undefined,
          packaging: form.packaging,
          certs: form.certs,
          ...(form.ecoGrade ? { ecoGrade: form.ecoGrade } : {}),
          ...(form.ecoReportNo.trim() ? { ecoReportNo: form.ecoReportNo.trim() } : {}),
          validDays: Number(form.validDays) || undefined,
          notes: form.notes,
          totalCny: total || undefined,
          allowRevision: Boolean(ex?.accepted && unlocked),
          saveTemplate,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error === "No prices for the items in this RFQ." ? "请至少填写一项单价。" : j.error ?? `HTTP ${res.status}`);
      setDoneInfo({ revision: j.revision ?? 1, needsReconfirm: !!j.needsReconfirm });
      setState("done");
    } catch (err) {
      const isTimeout = (err as Error)?.name === "TimeoutError" || (err as Error)?.name === "AbortError";
      setError(isTimeout ? "请求超时，请检查网络后重新提交报价。" : (err as Error).message);
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <section className="factory-done">
        <h2>已提交{doneInfo && doneInfo.revision > 1 ? `（修订版 v${doneInfo.revision}）` : ""}，谢谢！</h2>
        <p>
          {doneInfo?.needsReconfirm
            ? "修订版报价已同步给业主，系统会提醒业主重新核对最新价格和条款后再次确认采用。"
            : "业主会收到逐项核对结果（含附加费与税票明细），如有问题会通过微信联系您。需要修改可以刷新页面重新提交。"}
        </p>
      </section>
    );
  }

  return (
    <form className="factory-form" onSubmit={submit}>
      <div className="row-between" style={{ marginBottom: 8 }}>
        <span className="muted tiny">{bt("replyKicker")}</span>
        <div
          role="group"
          aria-label="Language"
          data-testid="factory-reply-lang-switcher"
          style={{ display: "inline-flex", gap: 4, background: "#f1f5f9", padding: 2, borderRadius: 999 }}
        >
          {B2B_LANG_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              data-testid={`reply-lang-${opt.code}`}
              onClick={() => setLang(opt.code)}
              style={{
                border: "none",
                borderRadius: 999,
                padding: "2px 9px",
                fontSize: 11,
                fontWeight: b2bLang === opt.code ? 700 : 500,
                background: b2bLang === opt.code ? "#0f172a" : "transparent",
                color: b2bLang === opt.code ? "#ffffff" : "#475569",
                cursor: "pointer",
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      {!canPerformPrivileged && (
        <div className="fd-banner warn" role="status" data-testid="factory-reply-auth-banner">
          <div className="row-between">
            <div>
              <b>
                {!fa?.signedIn
                  ? "提交报价前请先登录合作工厂账号"
                  : !fa.isFactoryMember
                    ? "当前登录账号未绑定合作工厂，暂不可提交回价"
                    : !fa.matchedFactory
                      ? `当前已登录「${fa.factoryName ?? "其他工厂"}」，与本询价单目标工厂不一致`
                      : "当前岗位无报价提交权限（需厂长或报价员账号）"}
              </b>
              <p className="small muted">
                可先浏览下方款式、楼层唛头与工艺要求；完成目标工厂报价账号登录后返回本页即可直接提交报价并同步业主。
              </p>
            </div>
            <a className="btn-pill primary small" href={loginHref}>
              {bt("replyGoLogin")}
            </a>
          </div>
        </div>
      )}
      {ex?.accepted && (
        <div className="fd-banner ok" role="status">
          <div className="row-between">
            <div>
              <b>业主已采用此报价{ex.revision ? `（v${ex.revision}）` : ""}</b>
              <p className="small">提交于 {ex.submittedAt}。为防止误覆盖已确认订单，表单默认锁定；如因改尺、材料变动需调价，请登录本厂报价账号后解锁并提交修订版（业主需重新确认）。</p>
              {!canPerformPrivileged && (
                <p className="small" style={{ marginTop: 6 }}>
                  当前未以本厂报价权限账号登录。
                  <a className="link-btn" href={loginHref} style={{ marginLeft: 6 }}>
                    前往工厂登录（登录后返回本页）→
                  </a>
                </p>
              )}
            </div>
            {!unlocked && (
              canPerformPrivileged ? (
                <button type="button" className="btn-pill ghost" onClick={() => setUnlocked(true)}>
                  解锁修改（提交修订版）
                </button>
              ) : (
                <a className="btn-pill primary small" href={loginHref}>
                  登录本厂账号解锁修订 →
                </a>
              )
            )}
          </div>
        </div>
      )}
      {ex && !ex.accepted && (
        <p className="muted small">
          此询价单已于 {ex.submittedAt} 回价{ex.revision && ex.revision > 1 ? `（v${ex.revision}）` : ""}，已为您自动回填上次填写内容，修改后提交将更新报价。
          {ex.needsReconfirm ? "（等待业主重新核对采用）" : ""}
        </p>
      )}

      <div className="row-between factory-bar">
        <h2>{bt("replyHeading")}</h2>
        {!locked && (
          <div className="row-gap">
            <button type="button" className="btn-pill ghost small" onClick={fillTargets}>{bt("replyFillTargets")}</button>
            {props.template && (
              <button type="button" className="btn-pill ghost small" onClick={applyTemplate}>{bt("replyApplyTpl")}</button>
            )}
          </div>
        )}
      </div>

      <table className="ex-table factory-table">
        <thead>
          <tr>
            <th>款式与工艺要求</th>
            <th>规格 / 材质</th>
            <th className="num">数量</th>
            <th className="num">目标价</th>
            <th className="num">出厂单价（元）</th>
            <th className="num">起订量</th>
          </tr>
        </thead>
        <tbody>
          {props.lines.map((l, idx) => (
            <tr key={`${l.id}::${l.floorCode ?? idx}`}>
              <td data-label="款式">
                <div className="fr-item">
                  <span className="swatch" style={{ background: l.color }} title={`色号 ${l.color}`} />
                  <div>
                    {(l.packingMark || l.floorCode) && (
                      <span className="chip ok" style={{ marginRight: 6 }}>
                        {l.packingMark ?? l.floorCode}
                      </span>
                    )}
                    <b>{l.name}</b> <span className="muted tiny">{l.id}</span>
                    {l.specs.length > 0 && (
                      <div className="chip-row fr-specs">
                        {l.specs.map((sp) => (
                          <span key={sp} className={`chip ${/带电|STURDY|CPC|易碎|建议改|非标改尺|背板水电开孔|燃气|检修口|调墙/.test(sp) ? "warn" : "plain"}`}>{sp}</span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </td>
              <td data-label="规格 / 材质">
                <div>{l.size} cm</div>
                <div className="muted tiny">{l.material}</div>
              </td>
              <td className="num" data-label="数量">{l.qty}</td>
              <td className="num" data-label="目标价">¥{l.target.toLocaleString("en")}</td>
              <td className="num" data-label="出厂单价（元）">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={locked}
                  placeholder={String(l.target)}
                  value={prices[l.id] ?? ""}
                  onChange={(e) => setPrices((p) => ({ ...p, [l.id]: e.target.value }))}
                  aria-label={`${l.name} 单价`}
                />
              </td>
              <td className="num" data-label="起订量">
                <input
                  type="number"
                  min={0}
                  disabled={locked}
                  placeholder="1"
                  value={moq[l.id] ?? ""}
                  onChange={(e) => setMoq((p) => ({ ...p, [l.id]: e.target.value }))}
                  aria-label={`${l.name} 起订量`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="fr-extras" data-testid="factory-reply-extras">
        <h3>
          {isDomestic
            ? "税票与国内直发附加费用（可选，单独列明不挤占商品单价）"
            : "税票与附加费用（可选，单独列明不挤占商品单价）"}
        </h3>
        <div className="fr-tax-row" role="radiogroup" aria-label="税票类型">
          <label className={`fr-radio ${taxMode === "ex_tax" ? "on" : ""}`}>
            <input type="radio" name="taxMode" value="ex_tax" disabled={locked} checked={taxMode === "ex_tax"} onChange={() => setTaxMode("ex_tax")} />
            <span>
              出厂未税价{" "}
              <small className="muted">
                {isDomestic ? "（国内直发普通收据/未税价）" : "（拼箱买单出口常见）"}
              </small>
            </span>
          </label>
          <label className={`fr-radio ${taxMode === "vat13" ? "on" : ""}`}>
            <input type="radio" name="taxMode" value="vat13" disabled={locked} checked={taxMode === "vat13"} onChange={() => setTaxMode("vat13")} />
            <span>
              含 13% 增值税专票{" "}
              <small className="muted">
                {isDomestic ? "（国内直采含税合规开票）" : "（正规报关退税）"}
              </small>
            </span>
          </label>
        </div>
        <div className="field-grid">
          <label className="field">
            <span>{isDomestic ? "防撞护角打包费（元）" : "打木架 / 出口加固包装费（元）"}</span>
            <input
              type="number"
              min={0}
              step="1"
              disabled={locked}
              value={extras.cratingCny}
              onChange={setEx("cratingCny")}
              placeholder={isDomestic ? "例如：0（常规五层纸箱+珍珠棉护角免费）" : "例如：600（免熏蒸夹板木架）"}
            />
          </label>
          <label className="field">
            <span>{isDomestic ? "上门复尺 / 改尺安装预估费（元）" : "非标改尺 / 换面料 / 改插头认证费（元）"}</span>
            <input
              type="number"
              min={0}
              step="1"
              disabled={locked}
              value={extras.customCny}
              onChange={setEx("customCny")}
              placeholder={isDomestic ? "例如：680（上门激光复尺与安装调平）" : "例如：450（改新加坡 Queen 内框等）"}
            />
          </label>
          <label className="field">
            <span>{isDomestic ? "国内专线物流入户费（元）" : "送广州 / 佛山集货仓短驳运费（元）"}</span>
            <input
              type="number"
              min={0}
              step="1"
              disabled={locked}
              value={extras.deliveryCny}
              onChange={setEx("deliveryCny")}
              placeholder={isDomestic ? "例如：480（佛山专线送货上楼入户）" : "例如：300"}
            />
          </label>
        </div>
        <div className="fr-total-bar">
          <span>商品小计：<b>¥{Math.round(linesTotal).toLocaleString("en")}</b></span>
          <span>附加费合计：<b>¥{Math.round(extrasTotal).toLocaleString("en")}</b></span>
          <span className="fr-grand">报价总计（{taxMode === "vat13" ? "含13%专票" : "出厂未税"}）：<b>¥{total.toLocaleString("en")}</b></span>
        </div>
      </section>

      <div className="field-grid">
        <label className="field"><span>交期（天，从收到定金起算；要求 {props.leadDays} 天内）</span><input type="number" min={1} disabled={locked} value={form.leadDays} onChange={set("leadDays")} /></label>
        <label className="field"><span>定金比例（%）</span><input type="number" min={0} max={100} disabled={locked} value={form.deposit} onChange={set("deposit")} /></label>
        <label className="field">
          <span>{isDomestic ? "国内防撞包装与上门安装说明" : "包装方式"}</span>
          <input
            disabled={locked}
            value={form.packaging}
            onChange={set("packaging")}
            placeholder={
              isDomestic
                ? "例如：五层防撞纸箱 + 护角 + 珍珠棉，专线入户含上门安装调平，主体质保2年/五金5年（无需出口熏蒸）"
                : "例如：五层瓦楞纸箱 + 护角 + 珍珠棉，石材件打免熏蒸夹板木架（ISPM-15）"
            }
          />
        </label>
        <label className="field">
          <span>
            {isDomestic
              ? `3C / 环保及安全认证${props.electric ? `（带电产品需 ${props.electric}）` : ""}`
              : `认证 / 熏蒸证明${props.electric ? `（带电产品需要 ${props.electric}）` : ""}`}
          </span>
          <input
            disabled={locked}
            value={form.certs}
            onChange={set("certs")}
            placeholder={isDomestic ? "例如：国标 ENF、CCC 3C 认证" : "例如：Safety Mark、ISPM-15 熏蒸"}
          />
        </label>
        <label className="field">
          <span>板材环保等级声明</span>
          <select disabled={locked} value={form.ecoGrade} onChange={set("ecoGrade")} data-testid="reply-eco-grade">
            <option value="">请选择环保等级</option>
            {(Object.entries(FACTORY_ECO_GRADE_LABELS) as [FactoryEcoGrade, string][]).map(([k, lbl]) => (
              <option key={k} value={k}>{lbl}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>CMA / SGS 批次检测报告号（可选）</span>
          <input disabled={locked} value={form.ecoReportNo} onChange={set("ecoReportNo")} placeholder="例如：CMA-2026-FS-0891" maxLength={80} />
        </label>
        <label className="field"><span>报价有效期（天）</span><input type="number" min={1} disabled={locked} value={form.validDays} onChange={set("validDays")} /></label>
      </div>
      <label className="field">
        <span>备注</span>
        <textarea
          rows={3}
          maxLength={600}
          disabled={locked}
          value={form.notes}
          onChange={set("notes")}
          placeholder={
            isDomestic
              ? "可补充上门激光复尺排期、售后质保条款（如主体≥2年/五金≥5年/破损包赔）及色卡寄送说明"
              : "可补充色卡寄送说明、非标工艺细节或货期说明"
          }
        />
      </label>

      {!locked && (
        <div className="fr-template-guard">
          <label className="fr-check">
            <input
              type="checkbox"
              checked={saveTemplate}
              disabled={!canPerformPrivileged}
              onChange={(e) => setSaveTemplate(e.target.checked)}
            />
            <span>
              将本次税票、定金、包装、认证与有效期保存为「本厂常用条款模板」，后续询价单可一键套用
              {!canPerformPrivileged && (
                <>
                  {" "}
                  <span className="muted tiny">（需登录本厂报价账号后启用）</span>
                  <a className="link-btn tiny" href={loginHref} style={{ marginLeft: 6 }}>
                    登录工厂账号 →
                  </a>
                </>
              )}
            </span>
          </label>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}{" "}
          {!canPerformPrivileged && /登录|工厂|权限/.test(error) && (
            <a className="link-btn" href={loginHref}>去登录工厂账号 →</a>
          )}
        </p>
      )}
      {!locked && (
        <button className="btn-pill primary large" disabled={state === "busy"}>
          {state === "busy" ? "提交中…" : ex?.accepted ? "提交修订版报价" : ex ? "更新报价" : "提交报价"}
        </button>
      )}
    </form>
  );
}
