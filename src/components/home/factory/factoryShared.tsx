"use client";

import { useState, type FormEvent } from "react";
import type {
  FactoryOrderStage,
  FactoryRole,
} from "@/lib/factoryAuth";
import {
  estimateUnifiedBoardSheets,
  FACTORY_ECO_GRADE_LABELS,
  type FactoryEcoGrade,
} from "@/lib/home/factoryCatalog";
import type { AuthenticatedFactoryDeskPayload } from "@/lib/home/factoryDesk";
import type { FactoryGroup, InboxRfq } from "@/lib/home/factoryInboxFormat";
import {
  discountLabelCN,
  type GroupFactoryQuote,
  type GroupQuoteEval,
  type GroupTier,
} from "@/lib/home/groupQuote";
import type { TaxMode } from "@/lib/home/types";

export type PortalTab = "overview" | "rfqs" | "orders" | "team" | "profile";
export type StatusFilter = "all" | "new" | "quoted" | "accepted" | "urgent";

export const FACTORY_ROLE_LABELS: Record<FactoryRole, string> = {
  owner: "厂长 / 管理员",
  estimator: "报价 / 接单员",
  production: "生产 / 拆单员",
};

export const FACTORY_ORDER_STAGES: readonly FactoryOrderStage[] = [
  "confirmed",
  "cutting",
  "edge_banding",
  "qc_passed",
  "packed",
  "shipped",
];

export const FACTORY_ORDER_STAGE_LABELS: Record<FactoryOrderStage, string> = {
  confirmed: "已确认",
  cutting: "开料下料",
  edge_banding: "封边打孔",
  qc_passed: "质检通过",
  packed: "打包入柜",
  shipped: "已装船出海",
};

export const FACTORY_ORDER_STAGE_LABELS_CN: Record<FactoryOrderStage, string> = {
  confirmed: "已确认",
  cutting: "开料下料",
  edge_banding: "封边打孔",
  qc_passed: "质检通过",
  packed: "专线发运",
  shipped: "安装验收",
};

export const STATUS_META: Record<InboxRfq["status"], [string, string]> = {
  new: ["待回价", "warn"],
  quoted: ["已回价", "plain"],
  accepted: ["业主已采用", "ok"],
};

export const ROLE_BADGE_CLASS: Record<FactoryRole, string> = {
  owner: "fp-role-owner",
  estimator: "fp-role-estimator",
  production: "fp-role-production",
};

export const PORT_OPTIONS = [
  { code: "CN", label: "CN 国内直发（全国专线入户）" },
  { code: "SG", label: "新加坡 SG" },
  { code: "MY", label: "马来西亚 MY" },
  { code: "AU", label: "澳大利亚 AU" },
  { code: "US", label: "美国 US" },
  { code: "HK", label: "中国香港 HK" },
  { code: "JP", label: "日本 JP" },
  { code: "AE", label: "阿联酋 AE" },
];

export const DEMO_ROLES = [
  {
    username: "foshan_boss",
    roleLabel: "厂长 / 管理员",
    factoryLabel: "佛山南海·木语整屋定制厂",
    name: "陈志明",
    desc: "全权限：询价/拼单报价、一键转排产、CNC 套料推进、AI 副驾、成员管理",
    badge: "owner" as FactoryRole,
    testId: "gate-demo-owner",
  },
  {
    username: "foshan_quote",
    roleLabel: "报价 / 接单员",
    factoryLabel: "佛山南海·木语整屋定制厂",
    name: "林晓燕",
    desc: "专注核价：可报单/阶梯价/一键转排产/AI 报价试算，不可改车间工序与成员",
    badge: "estimator" as FactoryRole,
    testId: "gate-demo-estimator",
  },
  {
    username: "foshan_prod",
    roleLabel: "生产 / 拆单员",
    factoryLabel: "佛山南海·木语整屋定制厂",
    name: "黄师傅",
    desc: "专注车间：CNC 套料检视、6 阶段排产推进、打印外箱唛头，不可改报价与成员",
    badge: "production" as FactoryRole,
    testId: "gate-demo-production",
  },
  {
    username: "foshan_b_boss",
    roleLabel: "B 厂厂长（跨厂隔离演示）",
    factoryLabel: "顺德乐从·匠心板式工厂",
    name: "梁国强",
    desc: "验证多工厂租户隔离：仅可见顺德匠心订单与 AI 上下文，零越权",
    badge: "owner" as FactoryRole,
    testId: "gate-demo-factory-b",
  },
] as const;

export function isDomesticDest(code?: string | null): boolean {
  const s = (code ?? "").trim().toUpperCase();
  if (s === "CN") return true;
  if (/香港|澳门|HK|MO/i.test(code ?? "")) return false;
  return /中国大陆|大陆|国内|深圳|广州|北京|上海|杭州|成都/.test(code ?? "");
}

export function stageLabelFor(stage: FactoryOrderStage, dest?: string | null): string {
  return isDomesticDest(dest) ? FACTORY_ORDER_STAGE_LABELS_CN[stage] : FACTORY_ORDER_STAGE_LABELS[stage];
}

export function DestBadge({ code, lg = false }: { code: string; lg?: boolean }) {
  if (isDomesticDest(code)) {
    return (
      <span
        className={`fp2-dest-code${lg ? " lg" : ""}`}
        data-testid="cn-domestic-badge"
        style={{
          background: "linear-gradient(135deg, #0d9488 0%, #0284c7 100%)",
          color: "#ffffff",
          letterSpacing: "0.02em",
          whiteSpace: "nowrap",
        }}
      >
        国内直发 CN
      </span>
    );
  }
  return <span className={`fp2-dest-code${lg ? " lg" : ""}`}>{code}</span>;
}

export const yuan = (n: number) => `¥${Math.round(n).toLocaleString("en")}`;

export const fmtDate = (t: number | string) => {
  const d = typeof t === "number" ? new Date(t) : new Date(t);
  return Number.isNaN(d.getTime()) ? String(t).slice(0, 10) : d.toISOString().slice(0, 10);
};

export const fmtDateTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 16).replace("T", " ");
};

const DEFAULT_TIERS = (households: number): GroupTier[] => [
  { minHouseholds: Math.max(2, Math.min(households, 2)), discountPct: 5 },
  { minHouseholds: Math.max(4, households + 1), discountPct: 10, freeDelivery: true },
  { minHouseholds: Math.max(6, households + 3), discountPct: 15, freeCrating: true, freeDelivery: true },
];

export function nextStageOf(stage: FactoryOrderStage): FactoryOrderStage | null {
  const idx = FACTORY_ORDER_STAGES.indexOf(stage);
  return idx >= 0 && idx < FACTORY_ORDER_STAGES.length - 1 ? FACTORY_ORDER_STAGES[idx + 1] : null;
}

const PROTECTED_DEMO_FACTORY_IDS = new Set(["fac_foshan_muyu", "fac_shunde_jiangxin", "fac_foshan_yajie"]);
const DEMO_RESETTABLE_ORDER_IDS = new Set([
  "ord_muyu_sg_01",
  "ord_muyu_grp_02",
  "ord_muyu_us_03",
  "ord_muyu_cn_04",
  "ord_jiangxin_au_01",
]);

export function isProtectedDemoFactoryId(factoryId?: string | null): boolean {
  return Boolean(factoryId && (PROTECTED_DEMO_FACTORY_IDS.has(factoryId) || factoryId.startsWith("fac_demo_")));
}

export function isResettableDemoOrderId(orderId?: string | null): boolean {
  return Boolean(orderId && (DEMO_RESETTABLE_ORDER_IDS.has(orderId) || orderId.startsWith("ord_judge_")));
}

/** 确定性客户端佛山出厂成本拆分模型（与 Factory AI 副驾共用 estimateUnifiedBoardSheets 统一算板公式） */
export function computeClientCostModel(
  targetCny: number,
  qty: number,
  marginPct: number,
  isDomestic = false,
  lines?: { qty: number; size?: string }[],
  exactSheetCount?: number | null,
) {
  const safeTarget = Math.max(2000, targetCny || qty * 1800);
  const estSheets = estimateUnifiedBoardSheets({ exactSheetCount, lines, itemCount: qty });
  const rawBoard = estSheets * 245;
  const rawHardware = qty * 165;
  const rawEdge = estSheets * 42;
  const rawLabor = estSheets * 95 + qty * 60;

  if (isDomestic) {
    const rawPackLogistics = 320 + qty * 58;
    const rawInstall = 450 + estSheets * 45;
    const rawSum = rawBoard + rawHardware + rawEdge + rawLabor + rawPackLogistics + rawInstall;
    const blended = Math.round(rawSum * 0.45 + safeTarget * 0.68 * 0.55);
    const k = blended / Math.max(1, rawSum);
    const board = Math.round(rawBoard * k);
    const hardware = Math.round(rawHardware * k);
    const edge = Math.round(rawEdge * k);
    const labor = Math.round(rawLabor * k);
    const domesticPackLogistics = Math.max(360, Math.round(rawPackLogistics * k));
    const domesticInstall = Math.max(460, blended - board - hardware - edge - labor - domesticPackLogistics);
    const directCost = board + hardware + edge + labor + domesticPackLogistics + domesticInstall;
    const recExFactory = Math.round(directCost / (1 - marginPct / 100));
    const grossProfit = recExFactory - directCost;
    const deltaVsTargetPct = Math.round(((recExFactory - safeTarget) / safeTarget) * 100);
    return {
      isDomestic: true,
      estSheets,
      board,
      hardware,
      edge,
      labor,
      crate: 0,
      domesticPackLogistics,
      domesticInstall,
      directCost,
      recExFactory,
      grossProfit,
      deltaVsTargetPct,
    };
  }

  const rawCrate = 420 + qty * 48;
  const rawSum = rawBoard + rawHardware + rawEdge + rawLabor + rawCrate;
  const blended = Math.round(rawSum * 0.45 + safeTarget * 0.68 * 0.55);
  const k = blended / Math.max(1, rawSum);
  const board = Math.round(rawBoard * k);
  const hardware = Math.round(rawHardware * k);
  const edge = Math.round(rawEdge * k);
  const labor = Math.round(rawLabor * k);
  const crate = Math.max(380, blended - board - hardware - edge - labor);
  const directCost = board + hardware + edge + labor + crate;
  const recExFactory = Math.round(directCost / (1 - marginPct / 100));
  const grossProfit = recExFactory - directCost;
  const deltaVsTargetPct = Math.round(((recExFactory - safeTarget) / safeTarget) * 100);
  return {
    isDomestic: false,
    estSheets,
    board,
    hardware,
    edge,
    labor,
    crate,
    domesticPackLogistics: 0,
    domesticInstall: 0,
    directCost,
    recExFactory,
    grossProfit,
    deltaVsTargetPct,
  };
}

/* ---------- Inline RFQ Quick Quote Form ---------- */
export function InlineRfqQuoteForm({
  rfq,
  template,
  prefillPrices,
  onSubmitted,
  onCancel,
}: {
  rfq: InboxRfq;
  template: AuthenticatedFactoryDeskPayload["template"];
  prefillPrices?: Record<string, number>;
  onSubmitted: () => Promise<void>;
  onCancel: () => void;
}) {
  const isDomestic = isDomesticDest(rfq.market) || isDomesticDest(rfq.dest);
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(rfq.lines.map((l) => [l.id, String(prefillPrices?.[l.id] ?? l.target)])),
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(rfq.quote?.taxMode ?? template?.taxMode ?? "ex_tax");
  const [cratingCny, setCratingCny] = useState(isDomestic ? "0" : "480");
  const [deliveryCny, setDeliveryCny] = useState(isDomestic ? "480" : "260");
  const [customCny, setCustomCny] = useState(isDomestic ? "680" : "0");
  const [leadDays, setLeadDays] = useState(String(rfq.quote?.leadDays ?? rfq.leadDays));
  const [deposit, setDeposit] = useState(String(template?.deposit ?? 30));
  const [validDays, setValidDays] = useState(String(template?.validDays ?? 20));
  const [packaging, setPackaging] = useState(
    isDomestic
      ? "五层防撞纸箱 + 珍珠棉护角 + 分房安装编码贴（国内专线入户，预约师傅上门安装）"
      : template?.packaging ?? "五层瓦楞纸箱 + 珍珠棉护角 + ISPM-15 免熏蒸夹板木架",
  );
  const [certs, setCerts] = useState(
    template?.certs ?? (isDomestic ? "国标 ENF 级、CCC 3C" : "ISPM-15、Safety Mark"),
  );
  const [ecoGrade, setEcoGrade] = useState<"" | FactoryEcoGrade>(
    template?.ecoGrade ?? (isDomestic ? "ENF" : rfq.market === "JP" ? "F4_STAR" : rfq.market === "US" ? "CARB_P2" : "ENF"),
  );
  const [ecoReportNo, setEcoReportNo] = useState(template?.ecoReportNo ?? "");
  const [notes, setNotes] = useState(template?.notes ?? "");
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [allowRevision, setAllowRevision] = useState(rfq.status === "accepted");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const linesTotal = Math.round(rfq.lines.reduce((s, l) => s + (Number(prices[l.id]) || 0) * l.qty, 0));
  const extrasTotal = (Number(cratingCny) || 0) + (Number(deliveryCny) || 0) + (Number(customCny) || 0);
  const grandTotal = linesTotal + extrasTotal;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/factory/rfq/${encodeURIComponent(rfq.no)}/quote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lines: rfq.lines
            .filter((l) => Number(prices[l.id]) > 0)
            .map((l) => ({ itemId: l.id, unitCny: Number(prices[l.id]) })),
          taxMode,
          extras: {
            ...(Number(cratingCny) > 0 ? { cratingCny: Number(cratingCny) } : {}),
            ...(Number(deliveryCny) > 0 ? { deliveryCny: Number(deliveryCny) } : {}),
            ...(Number(customCny) > 0 ? { customCny: Number(customCny) } : {}),
          },
          leadDays: Number(leadDays) || rfq.leadDays,
          deposit: Number(deposit) || 30,
          validDays: Number(validDays) || 20,
          packaging,
          certs,
          ...(ecoGrade ? { ecoGrade } : {}),
          ...(ecoReportNo.trim() ? { ecoReportNo: ecoReportNo.trim() } : {}),
          notes,
          saveTemplate,
          allowRevision,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 401) {
        location.href = "/login?tab=factory&next=/factory";
        return;
      }
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      await onSubmitted();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="gq-form fp-inline-quote" onSubmit={(e) => void handleSubmit(e)}>
      <div className="row-between">
        <b>在线直报（{rfq.no} · {rfq.dest}）</b>
        <span className="muted tiny">提交后自动推送至业主方案预算与审阅核价</span>
      </div>

      <table className="ex-table factory-table">
        <thead>
          <tr>
            <th>款式与规格</th>
            <th className="num">数量</th>
            <th className="num">参考目标价</th>
            <th className="num">本厂出厂单价（元）</th>
          </tr>
        </thead>
        <tbody>
          {rfq.lines.map((l, idx) => (
            <tr key={`${l.id}::${l.floorCode ?? idx}`}>
              <td data-label="款式与规格">
                <span className="fr-item">
                  <span className="swatch" style={{ background: l.color }} />
                  <span>
                    {(l.packingMark || l.floorCode) && (
                      <span className="chip ok" style={{ marginRight: 6 }}>{l.packingMark ?? l.floorCode}</span>
                    )}
                    <b>{l.nameCN}</b> <small className="muted">{l.id} · {l.size}cm</small>
                  </span>
                </span>
              </td>
              <td className="num" data-label="数量">{l.qty} 件</td>
              <td className="num" data-label="参考目标价">{yuan(l.target)}</td>
              <td className="num" data-label="本厂出厂单价">
                <input
                  type="number"
                  min={1}
                  step="1"
                  value={prices[l.id] ?? ""}
                  onChange={(e) => setPrices((p) => ({ ...p, [l.id]: e.target.value }))}
                  aria-label={`${l.nameCN} 出厂单价`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="fr-tax-row">
        <label className={`fr-radio ${taxMode === "ex_tax" ? "on" : ""}`}>
          <input type="radio" checked={taxMode === "ex_tax"} onChange={() => setTaxMode("ex_tax")} />
          <span>出厂未税价（小单拼箱常用）</span>
        </label>
        <label className={`fr-radio ${taxMode === "vat13" ? "on" : ""}`}>
          <input type="radio" checked={taxMode === "vat13"} onChange={() => setTaxMode("vat13")} />
          <span>含 13% 增值税专票</span>
        </label>
      </div>

      <div className="fp-grid-3">
        <label className="field"><span>{isDomestic ? "防撞护角打包费（元）" : "打木架 / 加固费（元）"}</span><input type="number" min={0} value={cratingCny} onChange={(e) => setCratingCny(e.target.value)} /></label>
        <label className="field"><span>{isDomestic ? "国内专线物流入户费（元）" : "送集货仓短驳费（元）"}</span><input type="number" min={0} value={deliveryCny} onChange={(e) => setDeliveryCny(e.target.value)} /></label>
        <label className="field"><span>{isDomestic ? "上门复尺安装预估（元）" : "改尺 / 认证附加费（元）"}</span><input type="number" min={0} value={customCny} onChange={(e) => setCustomCny(e.target.value)} /></label>
        <label className="field"><span>生产交期（天）</span><input type="number" min={1} value={leadDays} onChange={(e) => setLeadDays(e.target.value)} /></label>
        <label className="field"><span>定金比例（%）</span><input type="number" min={0} max={100} value={deposit} onChange={(e) => setDeposit(e.target.value)} /></label>
        <label className="field"><span>报价有效期（天）</span><input type="number" min={1} value={validDays} onChange={(e) => setValidDays(e.target.value)} /></label>
      </div>

      <div className="fp-grid-3">
        <label className="field">
          <span>{isDomestic ? "安全与 3C 认证（certs）" : "出口认证 / 熏蒸证明（certs）"}</span>
          <input
            value={certs}
            onChange={(e) => setCerts(e.target.value)}
            maxLength={200}
            data-testid="inline-quote-certs"
            placeholder={isDomestic ? "如：国标 ENF、CCC 3C 认证" : "如：Safety Mark、UL、ISPM-15"}
          />
        </label>
        <label className="field">
          <span>结构化环保等级（ecoGrade）</span>
          <select
            value={ecoGrade}
            onChange={(e) => setEcoGrade(e.target.value as "" | FactoryEcoGrade)}
            data-testid="inline-quote-eco-grade"
          >
            <option value="">未声明</option>
            {(Object.entries(FACTORY_ECO_GRADE_LABELS) as [FactoryEcoGrade, string][]).map(([k, lbl]) => (
              <option key={k} value={k}>{lbl}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>CMA / SGS 批次检测报告号</span>
          <input
            value={ecoReportNo}
            onChange={(e) => setEcoReportNo(e.target.value)}
            maxLength={80}
            data-testid="inline-quote-eco-report"
            placeholder="如：CMA-2026-FS-0891"
          />
        </label>
      </div>

      <label className="field"><span>{isDomestic ? "国内直发包装与安装方案" : "出口包装方案"}</span><input value={packaging} onChange={(e) => setPackaging(e.target.value)} maxLength={240} /></label>
      <label className="field"><span>报价备注（可选）</span><input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder="如：可免费寄色卡小样，确认图纸后排产" /></label>

      <div className="fr-total-bar">
        <span>货品小计：<b>{yuan(linesTotal)}</b></span>
        <span>附加费：<b>{yuan(extrasTotal)}</b></span>
        <span className="fr-grand">报价合计：<b>{yuan(grandTotal)}</b></span>
      </div>

      <div className="fp-check-row">
        <label className="fr-check">
          <input type="checkbox" checked={saveTemplate} onChange={(e) => setSaveTemplate(e.target.checked)} />
          <span>保存为本厂默认回价条款模板</span>
        </label>
        {rfq.status === "accepted" && (
          <label className="fr-check">
            <input type="checkbox" checked={allowRevision} onChange={(e) => setAllowRevision(e.target.checked)} />
            <span>确认修订已采用报价（业主端将收到重新确认提示）</span>
          </label>
        )}
      </div>

      {error && <p className="login-alert error" role="alert">{error}</p>}
      <div className="row-gap">
        <button type="submit" className="btn-pill primary" disabled={busy}>
          {busy ? "提交报价中…" : "提交工厂报价"}
        </button>
        <button type="button" className="btn-pill ghost" disabled={busy} onClick={onCancel}>
          取消
        </button>
      </div>
    </form>
  );
}

/* ---------- Inline Tiered Group Quote Editor ---------- */
export function GroupQuoteEditor({
  group,
  prefill,
  onSaved,
  onCancel,
}: {
  group: FactoryGroup;
  prefill?: { lineUnitPrices: Record<string, number>; groupTiers: GroupTier[] };
  onSaved: (quote: GroupFactoryQuote, evaluation: GroupQuoteEval) => void;
  onCancel: () => void;
}) {
  const existing = group.quote;
  const groupIsDomestic = isDomesticDest(group.dest);
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      group.lines.map((l) => {
        const hit = existing?.lines.find((x) => x.itemId === l.id);
        return [l.id, String(prefill?.lineUnitPrices[l.id] ?? hit?.baseUnitCny ?? l.target)];
      }),
    ),
  );
  const [tiers, setTiers] = useState<GroupTier[]>(() =>
    prefill?.groupTiers?.length
      ? prefill.groupTiers.map((t) => ({ ...t }))
      : existing?.tiers.length
      ? existing.tiers.map((t) => ({ ...t }))
      : DEFAULT_TIERS(group.households),
  );
  const [leadDays, setLeadDays] = useState(existing?.leadDays ? String(existing.leadDays) : String(group.leadDays));
  const [deposit, setDeposit] = useState(existing?.deposit !== undefined ? String(Math.round(existing.deposit * 100)) : "30");
  const [validDays, setValidDays] = useState(existing?.validDays ? String(existing.validDays) : "15");
  const [perHouseholdPack, setPerHouseholdPack] = useState(existing ? existing.perHouseholdPack : true);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const sortedTiers = [...tiers]
    .filter((t) => t.minHouseholds >= 2 && t.discountPct >= 1 && t.discountPct <= 50)
    .sort((a, b) => a.minHouseholds - b.minHouseholds);
  const activeTier = [...sortedTiers].reverse().find((t) => group.households >= t.minHouseholds) ?? null;
  const nextTier = sortedTiers.find((t) => t.minHouseholds > group.households) ?? null;
  const baseTotal = Math.round(group.lines.reduce((s, l) => s + (Number(prices[l.id]) || 0) * l.total, 0));
  const activeTotal = activeTier ? Math.round(baseTotal * (1 - activeTier.discountPct / 100)) : baseTotal;
  const nextTotal = nextTier ? Math.round(baseTotal * (1 - nextTier.discountPct / 100)) : null;

  function updateTier(idx: number, patch: Partial<GroupTier>) {
    setTiers((list) => list.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/factory/group-quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: group.id,
          lines: group.lines
            .filter((l) => Number(prices[l.id]) > 0)
            .map((l) => ({ itemId: l.id, baseUnitCny: Number(prices[l.id]) })),
          tiers,
          leadDays: Number(leadDays) || undefined,
          deposit: Number(deposit) || undefined,
          validDays: Number(validDays) || undefined,
          perHouseholdPack,
          notes,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 401) {
        location.href = "/login?tab=factory&next=/factory";
        return;
      }
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      onSaved(j.quote, j.eval);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="gq-form" onSubmit={(e) => void submit(e)}>
      <div className="row-between">
        <b>{groupIsDomestic ? "同小区团购阶梯报价" : "拼单阶梯报价"}（{group.estate} · 当前 {group.households} 户，合并 {group.qty} 件）</b>
        <button
          type="button"
          className="btn-pill ghost small"
          onClick={() => setPrices(Object.fromEntries(group.lines.map((l) => [l.id, String(l.target)])))}
        >
          按目标价填入基准价
        </button>
      </div>

      <table className="ex-table factory-table">
        <thead>
          <tr>
            <th>款式</th>
            <th>规格 / 材质</th>
            <th className="num">合并数量</th>
            <th className="num">目标价</th>
            <th className="num">单户基准出厂价（元）</th>
          </tr>
        </thead>
        <tbody>
          {group.lines.map((l) => (
            <tr key={l.id}>
              <td data-label="款式">
                <span className="fr-item">
                  <span className="swatch" style={{ background: l.color }} />
                  <span><b>{l.nameCN}</b> <small className="muted">{l.id}</small></span>
                </span>
              </td>
              <td data-label="规格 / 材质">{l.size} cm · <span className="muted">{l.material}</span></td>
              <td className="num" data-label="合并数量">{l.total} 件（{l.households} 户）</td>
              <td className="num" data-label="目标价">{yuan(l.target)}</td>
              <td className="num" data-label="单户基准出厂价">
                <input
                  type="number"
                  min={1}
                  step="1"
                  value={prices[l.id] ?? ""}
                  onChange={(e) => setPrices((p) => ({ ...p, [l.id]: e.target.value }))}
                  aria-label={`${l.nameCN} 基准价`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="gq-tiers">
        <div className="row-between">
          <span className="small"><b>满户阶梯优惠（将直接展示给同楼盘邻居，吸引拼团凑档）</b></span>
          {tiers.length < 4 && (
            <button
              type="button"
              className="btn-pill ghost small"
              onClick={() => {
                const last = tiers[tiers.length - 1];
                setTiers((t) => [...t, { minHouseholds: (last?.minHouseholds ?? 2) + 2, discountPct: Math.min(40, (last?.discountPct ?? 5) + 5) }]);
              }}
            >
              + 添加档位
            </button>
          )}
        </div>
        {tiers.map((t, idx) => (
          <div key={idx} className="gq-tier-row">
            <label>
              满 <input type="number" min={2} max={100} value={t.minHouseholds} onChange={(e) => updateTier(idx, { minHouseholds: Number(e.target.value) })} /> 户
            </label>
            <label>
              立减 <input type="number" min={1} max={50} value={t.discountPct} onChange={(e) => updateTier(idx, { discountPct: Number(e.target.value) })} /> %
              <span className="muted tiny">（{discountLabelCN(t.discountPct || 0)}）</span>
            </label>
            <label className="gq-chk">
              <input type="checkbox" checked={!!t.freeDelivery} onChange={(e) => updateTier(idx, { freeDelivery: e.target.checked })} />{" "}
              {groupIsDomestic ? "免专线入户费" : "免送仓费"}
            </label>
            <label className="gq-chk">
              <input type="checkbox" checked={!!t.freeCrating} onChange={(e) => updateTier(idx, { freeCrating: e.target.checked })} />{" "}
              {groupIsDomestic ? "免上门复尺费" : "免木架费"}
            </label>
            {tiers.length > 1 && (
              <button type="button" className="link-btn" onClick={() => setTiers((list) => list.filter((_, i) => i !== idx))}>删除</button>
            )}
          </div>
        ))}
      </div>

      <div className="fr-total-bar">
        <span>基准总货值：<b>{yuan(baseTotal)}</b></span>
        <span>
          当前 {group.households} 户实收：<b>{yuan(activeTotal)}</b>
          {activeTier ? `（已享 ${discountLabelCN(activeTier.discountPct)}）` : "（暂未达最低档）"}
        </span>
        {nextTier && nextTotal !== null && (
          <span className="fr-grand">满 {nextTier.minHouseholds} 户（再差 {nextTier.minHouseholds - group.households} 户）：<b>{yuan(nextTotal)}</b>（{discountLabelCN(nextTier.discountPct)}）</span>
        )}
      </div>

      <div className="fp-grid-3">
        <label className="field"><span>合并生产交期（天，要求 {group.leadDays} 天内）</span><input type="number" min={1} value={leadDays} onChange={(e) => setLeadDays(e.target.value)} /></label>
        <label className="field"><span>定金比例（%）</span><input type="number" min={0} max={100} value={deposit} onChange={(e) => setDeposit(e.target.value)} /></label>
        <label className="field"><span>报价有效期（天）</span><input type="number" min={1} value={validDays} onChange={(e) => setValidDays(e.target.value)} /></label>
      </div>
      <label className="fr-check">
        <input type="checkbox" checked={perHouseholdPack} onChange={(e) => setPerHouseholdPack(e.target.checked)} />
        <span>
          {groupIsDomestic
            ? "确认按户分开防撞打包、每箱贴「户号-分房安装编码贴」（A / B / C…），专车集中入户安装"
            : "确认按户分开包装、每箱外箱贴匿名户号唛头（A / B / C…），装箱单按户分列"}
        </span>
      </label>
      <label className="field"><span>补充说明（可选）</span><input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={400} placeholder="例如：截单后统一付定金排产，可免费寄面料和木色小样" /></label>
      {error && <p className="login-alert error" role="alert">{error}</p>}
      <div className="row-gap">
        <button type="submit" className="btn-pill primary" disabled={busy}>{busy ? "提交中…" : "提交拼单阶梯价"}</button>
        <button type="button" className="btn-pill ghost" disabled={busy} onClick={onCancel}>取消</button>
      </div>
    </form>
  );
}
