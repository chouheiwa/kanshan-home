"use client";

// 看山家装 · 佛山智能制造 B2B 合作工厂工作台 v2（Industrial Smart-Manufacturing SaaS Workbench）
// 左侧固定深岩灰导航栏（5 大模块）+ Master-Detail 分屏工作区 + 交互式 1220×2440 CNC 套料可视化 +
// 实时成本毛利试算器 + 一键转排产订单 + 可打印车间工单与外箱唛头 + 看山工厂 AI 副驾 + 严格三角色 RBAC 与零 PII 隔离。
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { AuthUser } from "@/lib/auth";
import { broadcastAuthLogout, subscribeAuthLogout } from "@/lib/authSync";
import type { CalculateTieredQuoteResult, FactoryAiToolName } from "@/lib/factoryAi";
import type {
  FactoryMemberRecord,
  FactoryOrderPublic,
  FactoryOrderStage,
  FactoryRole,
  FactorySession,
} from "@/lib/factoryAuth";
import {
  CATALOG_KEY_OPTIONS,
  estimateUnifiedBoardSheets,
  FACTORY_ECO_CERT_OPTIONS,
  FACTORY_ECO_GRADE_LABELS,
  type FactoryEcoGrade,
} from "@/lib/home/factoryCatalog";
import { B2B_LANG_OPTIONS, b2bT, toB2bLang } from "@/lib/home/factoryI18n";
import type { AuthenticatedFactoryDeskPayload } from "@/lib/home/factoryDesk";
import {
  inboxToCsv,
  workshopCopyText,
  type FactoryGroup,
  type InboxRfq,
} from "@/lib/home/factoryInbox";
import {
  discountLabelCN,
  type GroupFactoryQuote,
  type GroupQuoteEval,
  type GroupTier,
} from "@/lib/home/groupQuote";
import type { TaxMode } from "@/lib/home/types";
import { buildFactoryZhihuDraft } from "@/lib/home/zhihuDraft";
import { FactoryAiCopilot, type FactoryAiContextTarget } from "./FactoryAiCopilot";
import { FactoryNestingViewer } from "./FactoryNestingViewer";
import { Kanshan } from "./Kanshan";
import { T } from "./i18n";
import { Brand, useLang } from "./ui";
import { ZhihuDraftModal } from "./ZhihuBits";

const FACTORY_ROLE_LABELS: Record<FactoryRole, string> = {
  owner: "厂长 / 管理员",
  estimator: "报价 / 接单员",
  production: "生产 / 拆单员",
};

const FACTORY_ORDER_STAGES: readonly FactoryOrderStage[] = [
  "confirmed",
  "cutting",
  "edge_banding",
  "qc_passed",
  "packed",
  "shipped",
];

const FACTORY_ORDER_STAGE_LABELS: Record<FactoryOrderStage, string> = {
  confirmed: "已确认",
  cutting: "开料下料",
  edge_banding: "封边打孔",
  qc_passed: "质检通过",
  packed: "打包入柜",
  shipped: "已装船出海",
};

const FACTORY_ORDER_STAGE_LABELS_CN: Record<FactoryOrderStage, string> = {
  confirmed: "已确认",
  cutting: "开料下料",
  edge_banding: "封边打孔",
  qc_passed: "质检通过",
  packed: "专线发运",
  shipped: "安装验收",
};

function isDomesticDest(code?: string | null): boolean {
  const s = (code ?? "").trim().toUpperCase();
  if (s === "CN") return true;
  if (/香港|澳门|HK|MO/i.test(code ?? "")) return false;
  return /中国大陆|大陆|国内|深圳|广州|北京|上海|杭州|成都/.test(code ?? "");
}

function stageLabelFor(stage: FactoryOrderStage, dest?: string | null): string {
  return isDomesticDest(dest) ? FACTORY_ORDER_STAGE_LABELS_CN[stage] : FACTORY_ORDER_STAGE_LABELS[stage];
}

function DestBadge({ code, lg = false }: { code: string; lg?: boolean }) {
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

type PortalTab = "overview" | "rfqs" | "orders" | "team" | "profile";
type StatusFilter = "all" | "new" | "quoted" | "accepted" | "urgent";

const STATUS_META: Record<InboxRfq["status"], [string, string]> = {
  new: ["待回价", "warn"],
  quoted: ["已回价", "plain"],
  accepted: ["业主已采用", "ok"],
};

const ROLE_BADGE_CLASS: Record<FactoryRole, string> = {
  owner: "fp-role-owner",
  estimator: "fp-role-estimator",
  production: "fp-role-production",
};

const TAG_KEY = {
  onTime: "tagOnTime",
  goodPack: "tagGoodPack",
  asDescribed: "tagAsDescribed",
  responsive: "tagResponsive",
  fairPrice: "tagFairPrice",
} as const;

const PORT_OPTIONS = [
  { code: "CN", label: "CN 国内直发（全国专线入户）" },
  { code: "SG", label: "新加坡 SG" },
  { code: "MY", label: "马来西亚 MY" },
  { code: "AU", label: "澳大利亚 AU" },
  { code: "US", label: "美国 US" },
  { code: "HK", label: "中国香港 HK" },
  { code: "JP", label: "日本 JP" },
  { code: "AE", label: "阿联酋 AE" },
];

const DEMO_ROLES = [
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

const yuan = (n: number) => `¥${Math.round(n).toLocaleString("en")}`;
const fmtDate = (t: number | string) => {
  const d = typeof t === "number" ? new Date(t) : new Date(t);
  return Number.isNaN(d.getTime()) ? String(t).slice(0, 10) : d.toISOString().slice(0, 10);
};
const fmtDateTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 16).replace("T", " ");
};

const DEFAULT_TIERS = (households: number): GroupTier[] => [
  { minHouseholds: Math.max(2, Math.min(households, 2)), discountPct: 5 },
  { minHouseholds: Math.max(4, households + 1), discountPct: 10, freeDelivery: true },
  { minHouseholds: Math.max(6, households + 3), discountPct: 15, freeCrating: true, freeDelivery: true },
];

function nextStageOf(stage: FactoryOrderStage): FactoryOrderStage | null {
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

function isProtectedDemoFactoryId(factoryId?: string | null): boolean {
  return Boolean(factoryId && (PROTECTED_DEMO_FACTORY_IDS.has(factoryId) || factoryId.startsWith("fac_demo_")));
}

function isResettableDemoOrderId(orderId?: string | null): boolean {
  return Boolean(orderId && (DEMO_RESETTABLE_ORDER_IDS.has(orderId) || orderId.startsWith("ord_judge_")));
}

/** 确定性客户端佛山出厂成本拆分模型（与 Factory AI 副驾共用 estimateUnifiedBoardSheets 统一算板公式） */
function computeClientCostModel(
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
function InlineRfqQuoteForm({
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
    Object.fromEntries(
      rfq.lines.map((l) => [l.id, String(prefillPrices?.[l.id] ?? l.target)]),
    ),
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
function GroupQuoteEditor({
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

/* ---------- Main Authenticated Factory Portal v2 ---------- */
export default function FactoryPortal({
  initialSession,
  initialDesk,
  initialMembers,
  signedInUser,
}: {
  initialSession: FactorySession | null;
  initialDesk: AuthenticatedFactoryDeskPayload | null;
  initialMembers: FactoryMemberRecord[];
  signedInUser: AuthUser | null;
}) {
  const [lang, setLang] = useLang();
  const b2bLang = toB2bLang(lang);
  const bt = (k: Parameters<typeof b2bT>[1]) => b2bT(b2bLang, k);
  const [session, setSession] = useState<FactorySession | null>(initialSession);
  const [desk, setDesk] = useState<AuthenticatedFactoryDeskPayload | null>(initialDesk);
  const [members, setMembers] = useState<FactoryMemberRecord[]>(initialMembers);
  const [tab, setTab] = useState<PortalTab>("rfqs");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Gate quick-login state
  const [gateBusy, setGateBusy] = useState<string | null>(null);
  const [gateError, setGateError] = useState("");

  // RFQ & Group Master-Detail state
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [destFilter, setDestFilter] = useState("all");
  const [overviewDestFilter, setOverviewDestFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedRfqNo, setSelectedRfqNo] = useState<string | null>(initialDesk?.rfqs[0]?.no ?? null);
  const [marginPct, setMarginPct] = useState(25);
  const [copiedNo, setCopiedNo] = useState("");
  const [quotingRfq, setQuotingRfq] = useState<string | null>(null);
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [aiPrefillRfqPrices, setAiPrefillRfqPrices] = useState<Record<string, number> | undefined>(undefined);
  const [aiPrefillGroup, setAiPrefillGroup] = useState<{ lineUnitPrices: Record<string, number>; groupTiers: GroupTier[] } | undefined>(undefined);
  const [convertBusyKey, setConvertBusyKey] = useState<string | null>(null);
  const [rfqFeedback, setRfqFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  // MES Orders Master-Detail state (with on-demand full panels/events cache)
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(initialDesk?.orders[0]?.id ?? null);
  const [orderDetailCache, setOrderDetailCache] = useState<Record<string, FactoryOrderPublic>>({});
  const [orderDetailLoadingId, setOrderDetailLoadingId] = useState<string | null>(null);
  const [orderNotes, setOrderNotes] = useState<Record<string, string>>({});
  const [orderPhotoUrls, setOrderPhotoUrls] = useState<Record<string, string>>({});
  const [photoUploadingId, setPhotoUploadingId] = useState<string | null>(null);
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);
  const [orderMessage, setOrderMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [factoryDraftOpen, setFactoryDraftOpen] = useState(false);

  // Factory AI Copilot state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPending, setAiPending] = useState<{ tool: FactoryAiToolName; prompt?: string } | null>(null);

  // Team member management state
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<FactoryRole>("estimator");
  const [newTitle, setNewTitle] = useState("");
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamFeedback, setTeamFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [createdCreds, setCreatedCreds] = useState<{ username: string; password: string } | null>(null);

  // Factory profile edit state
  const [profName, setProfName] = useState(initialSession?.factory.name ?? "");
  const [profCity, setProfCity] = useState(initialSession?.factory.city ?? "");
  const [profLeadDays, setProfLeadDays] = useState(String(initialSession?.factory.leadDays ?? 18));
  const [profMoq, setProfMoq] = useState(String(initialSession?.factory.moqCny ?? 15000));
  const [profSpecialties, setProfSpecialties] = useState((initialSession?.factory.specialties ?? []).join("，"));
  const [profCerts, setProfCerts] = useState<string[]>(initialSession?.factory.certifications ?? ["ENF", "PUR/激光封边"]);
  const [profPorts, setProfPorts] = useState<string[]>(initialSession?.factory.supportedPorts ?? ["SG"]);
  const [profCatalogKeys, setProfCatalogKeys] = useState<string[]>(
    initialSession?.factory.catalogKeys?.length
      ? initialSession.factory.catalogKeys
      : initialSession?.factory.catalogKey
        ? [initialSession.factory.catalogKey]
        : [],
  );
  const [profBusy, setProfBusy] = useState(false);
  const [profFeedback, setProfFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  // Bidirectional auto-polling & manual sync state (15s visibility-aware)
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");
  const [syncError, setSyncError] = useState<string>("");
  const refreshInFlightRef = useRef(false);
  const mutationInFlightRef = useRef(false);
  const deskEtagRef = useRef<string | null>(null);
  mutationInFlightRef.current = Boolean(convertBusyKey || orderBusyId || teamBusy || profBusy);

  useEffect(() => {
    if (initialDesk && !lastSyncedAt) {
      setLastSyncedAt(new Date().toISOString());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFactoryUnauthorized = useCallback(() => {
    setSession(null);
    setDesk(null);
    setMembers([]);
    setSyncError("");
    setGateError("登录已过期或会话已失效，请重新登录佛山合作工厂账号。");
  }, []);

  const refreshDesk = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (refreshInFlightRef.current) return;
      if (opts?.silent && mutationInFlightRef.current) return;
      refreshInFlightRef.current = true;
      if (!opts?.silent) setRefreshing(true);
      try {
        const headers: HeadersInit = deskEtagRef.current ? { "If-None-Match": deskEtagRef.current } : {};
        const res = await fetch("/api/factory/desk", {
          cache: "no-store",
          headers,
          signal: AbortSignal.timeout(15_000),
        });
        if (res.status === 304) {
          setSyncError("");
          setLastSyncedAt(new Date().toISOString());
          return;
        }
        if (res.status === 401) {
          handleFactoryUnauthorized();
          return;
        }
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          const msg = typeof errJson.error === "string" && errJson.error ? errJson.error : `HTTP ${res.status}`;
          setSyncError(`工作台数据同步失败（${msg}），将自动重试或点击右上角刷新。`);
          return;
        }
        const nextEtag = res.headers.get("etag");
        if (nextEtag) deskEtagRef.current = nextEtag;
        const j = (await res.json()) as { session: FactorySession; desk: AuthenticatedFactoryDeskPayload };
        setSession((prev) => (prev && JSON.stringify(prev) === JSON.stringify(j.session) ? prev : j.session));
        setDesk(j.desk);
        setSyncError("");
        setLastSyncedAt(new Date().toISOString());
      } catch (err) {
        const isTimeout = (err as Error)?.name === "TimeoutError" || (err as Error)?.name === "AbortError";
        setSyncError(
          isTimeout
            ? "工作台同步超时，网络波动期间将自动重试或点击右上角手动刷新。"
            : "网络异常，暂时无法刷新工厂工作台数据，将自动重试。",
        );
      } finally {
        refreshInFlightRef.current = false;
        if (!opts?.silent) setRefreshing(false);
      }
    },
    [handleFactoryUnauthorized],
  );

  // 15 秒可见性感知自动轮询：双屏演示时业主新发询价单自动出现在工厂端，且变更请求进行中自动跳过
  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !mutationInFlightRef.current) {
        void refreshDesk({ silent: true });
      }
    }, 15_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && !mutationInFlightRef.current) {
        void refreshDesk({ silent: true });
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [session, refreshDesk]);

  async function quickJudgeLogin(username: string) {
    setGateBusy(username);
    setGateError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password: "Foshan2026!", remember: true }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      location.reload();
    } catch (err) {
      setGateError((err as Error).message);
      setGateBusy(null);
    }
  }

  useEffect(() => {
    if (!session) return;
    return subscribeAuthLogout(() => {
      window.location.replace("/login?tab=factory&reason=private");
    });
  }, [session]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    broadcastAuthLogout();
    window.location.replace("/login?tab=factory");
  }

  const rfqs = useMemo(() => desk?.rfqs ?? [], [desk]);
  const groups = useMemo(() => desk?.groups ?? [], [desk]);
  const orders = useMemo(() => desk?.orders ?? [], [desk]);

  const dests = useMemo(
    () => [...new Set(rfqs.map((r) => r.dest))].filter((d) => !isDomesticDest(d)),
    [rfqs],
  );
  const overviewOrderDests = useMemo(
    () => [...new Set(orders.map((o) => o.destinationCountry))].filter((c) => !isDomesticDest(c)),
    [orders],
  );
  const filteredOverviewOrders = useMemo(() => {
    const sorted = [...orders].sort((a, b) => (a.etaDays ?? 99) - (b.etaDays ?? 99));
    if (overviewDestFilter === "all") return sorted;
    if (overviewDestFilter === "CN") return sorted.filter((o) => isDomesticDest(o.destinationCountry));
    return sorted.filter((o) => o.destinationCountry === overviewDestFilter);
  }, [orders, overviewDestFilter]);
  const rfqCounts = useMemo(
    () => ({
      all: rfqs.length,
      new: rfqs.filter((r) => r.status === "new").length,
      quoted: rfqs.filter((r) => r.status === "quoted").length,
      accepted: rfqs.filter((r) => r.status === "accepted").length,
      urgent: rfqs.filter((r) => r.urgency === "late" || r.urgency === "tight").length,
    }),
    [rfqs],
  );
  const filteredRfqs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rfqs.filter((r) => {
      if (statusFilter === "urgent" && r.urgency !== "late" && r.urgency !== "tight") return false;
      if (statusFilter !== "all" && statusFilter !== "urgent" && r.status !== statusFilter) return false;
      if (destFilter === "CN") {
        if (!isDomesticDest(r.market) && !isDomesticDest(r.dest)) return false;
      } else if (destFilter !== "all" && r.dest !== destFilter) {
        return false;
      }
      if (q) {
        const hay = `${r.no} ${r.dest} ${r.estate ?? ""} ${r.lines.map((l) => `${l.id} ${l.nameCN}`).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rfqs, statusFilter, destFilter, query]);

  const activeRfq = useMemo(
    () => filteredRfqs.find((r) => r.no === selectedRfqNo) ?? filteredRfqs[0] ?? null,
    [filteredRfqs, selectedRfqNo],
  );
  const activeOrderSummary = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? orders[0] ?? null,
    [orders, selectedOrderId],
  );
  const activeOrder = useMemo(() => {
    if (!activeOrderSummary) return null;
    const cached = orderDetailCache[activeOrderSummary.id];
    if (cached && cached.updatedAt === activeOrderSummary.updatedAt && !cached.cutlistSummary.panelsOmitted) {
      return cached;
    }
    return activeOrderSummary;
  }, [activeOrderSummary, orderDetailCache]);

  // 按需拉取当前选中订单的完整 CNC panels 与全量审计流水（列表态剥离 panels，选中即查并按 updatedAt 自动缓存刷新）
  useEffect(() => {
    if (!session || tab !== "orders" || !activeOrderSummary) return;
    const orderId = activeOrderSummary.id;
    const cached = orderDetailCache[orderId];
    const needsFetch =
      activeOrderSummary.cutlistSummary.panelsOmitted === true &&
      (!cached || cached.updatedAt !== activeOrderSummary.updatedAt);
    if (!needsFetch) return;
    let cancelled = false;
    setOrderDetailLoadingId(orderId);
    void (async () => {
      try {
        const res = await fetch(`/api/factory/orders/${encodeURIComponent(orderId)}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(12_000),
        });
        if (res.status === 401) {
          if (!cancelled) handleFactoryUnauthorized();
          return;
        }
        if (!res.ok) return;
        const j = (await res.json()) as { ok?: boolean; order?: FactoryOrderPublic };
        if (!cancelled && j.ok && j.order) {
          setOrderDetailCache((prev) => ({ ...prev, [orderId]: j.order! }));
        }
      } catch {
        // non-fatal: keep summary fallback
      } finally {
        if (!cancelled) {
          setOrderDetailLoadingId((cur) => (cur === orderId ? null : cur));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, tab, activeOrderSummary, orderDetailCache, handleFactoryUnauthorized]);

  // 概览页聚合指标
  const avgUtilizationPct = useMemo(() => {
    if (!orders.length) return 86.5;
    const sum = orders.reduce((s, o) => s + o.cutlistSummary.utilizationPct, 0);
    return Math.round((sum / orders.length) * 10) / 10;
  }, [orders]);
  const totalBoardsInPlan = useMemo(
    () => orders.reduce((s, o) => s + o.cutlistSummary.boardCount, 0),
    [orders],
  );
  const groupPoolTotalCny = useMemo(
    () => groups.reduce((s, g) => s + (g.eval?.currentTotalCny ?? g.targetCny), 0),
    [groups],
  );
  const exportCountryDist = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orders) map.set(o.destinationCountry, (map.get(o.destinationCountry) ?? 0) + 1);
    for (const r of rfqs) map.set(r.market, (map.get(r.market) ?? 0) + 1);
    const total = [...map.values()].reduce((s, n) => s + n, 0) || 1;
    return [...map.entries()]
      .map(([code, count]) => ({ code, count, pct: Math.round((count / total) * 100) }))
      .sort((a, b) => b.count - a.count);
  }, [orders, rfqs]);

  // 供 AI 副驾感知的当前操作上下文
  const aiContextTarget: FactoryAiContextTarget = useMemo(() => {
    if (tab === "orders" && activeOrder) {
      return {
        kind: "order",
        id: activeOrder.id,
        label: activeOrder.title,
        dest: activeOrder.destinationCountry,
      };
    }
    if (tab === "rfqs" && activeRfq) {
      return {
        kind: "rfq",
        id: activeRfq.no,
        label: `${activeRfq.no} · ${activeRfq.estate ?? activeRfq.dest}`,
        dest: activeRfq.market,
      };
    }
    if (groups[0]) {
      return {
        kind: "group",
        id: groups[0].id,
        label: `${groups[0].estate} (${groups[0].households}户拼单)`,
        dest: groups[0].dest,
      };
    }
    return {
      kind: "overview",
      label: session?.factory.name ?? "佛山合作工厂全厂批次",
    };
  }, [tab, activeOrder, activeRfq, groups, session]);

  function openAiWithTool(tool: FactoryAiToolName, prompt?: string) {
    setAiPending({ tool, prompt });
    setAiOpen(true);
  }

  function handleApplyAiTieredQuote(result: CalculateTieredQuoteResult) {
    setTab("rfqs");
    setAiOpen(false);
    if (result.applyPayload.targetType === "group" && groups.some((g) => g.id === result.applyPayload.targetId)) {
      setAiPrefillGroup({
        lineUnitPrices: result.applyPayload.lineUnitPrices,
        groupTiers: result.applyPayload.groupTiers,
      });
      setEditingGroup(result.applyPayload.targetId);
      setRfqFeedback({
        type: "ok",
        text: `已由工厂 AI 副驾按 ${result.targetMarginPct}% 毛利自动填入三档拼单阶梯价，请核对后提交。`,
      });
      return;
    }
    const targetRfq = rfqs.find((r) => r.no === result.applyPayload.targetId) ?? activeRfq ?? rfqs[0];
    if (targetRfq) {
      setSelectedRfqNo(targetRfq.no);
      setAiPrefillRfqPrices(result.applyPayload.lineUnitPrices);
      setQuotingRfq(targetRfq.no);
      setRfqFeedback({
        type: "ok",
        text: `已由工厂 AI 副驾按 ${result.targetMarginPct}% 毛利将核定单价填入 ${targetRfq.no} 在线报价单。`,
      });
    }
  }

  function exportRfqCsv() {
    if (!desk) return;
    const csv = inboxToCsv(filteredRfqs);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${desk.factory}-询价单-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyWorkshop(r: InboxRfq) {
    await navigator.clipboard.writeText(workshopCopyText(r)).catch(() => {});
    setCopiedNo(r.no);
    setTimeout(() => setCopiedNo((cur) => (cur === r.no ? "" : cur)), 1800);
  }

  async function convertToProductionOrder(params: { sourceType: "rfq" | "group"; rfqNo?: string; groupId?: string }) {
    const key = params.sourceType === "group" ? `grp:${params.groupId}` : `rfq:${params.rfqNo}`;
    setConvertBusyKey(key);
    setRfqFeedback(null);
    try {
      const res = await fetch("/api/factory/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      if (res.status === 401) {
        handleFactoryUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (res.status === 409 && j.existingOrderId) {
        setSelectedOrderId(String(j.existingOrderId));
        setTab("orders");
        setOrderMessage({ type: "ok", text: "该单已在排产队列中，已为您定位至对应 MES 工单。" });
        return;
      }
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      const newOrder = j.order as FactoryOrderPublic;
      setOrderDetailCache((prev) => ({ ...prev, [newOrder.id]: newOrder }));
      setDesk((prev) => (prev ? { ...prev, orders: [newOrder, ...prev.orders] } : prev));
      setSelectedOrderId(newOrder.id);
      setTab("orders");
      setOrderMessage({
        type: "ok",
        text: `已成功转入车间排产订单「${newOrder.title}」，CNC 1220×2440 套料板件已自动生成。`,
      });
    } catch (err) {
      setRfqFeedback({ type: "error", text: (err as Error).message });
    } finally {
      setConvertBusyKey(null);
    }
  }

  async function handleOrderPhotoUpload(orderId: string, file: File | null) {
    if (!file) return;
    setPhotoUploadingId(orderId);
    setOrderMessage(null);
    try {
      const fd = new FormData();
      fd.append("photo", file);
      const res = await fetch(`/api/factory/orders/${encodeURIComponent(orderId)}/photo`, {
        method: "POST",
        body: fd,
      });
      if (res.status === 401) {
        handleFactoryUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      if (typeof j.photoUrl === "string") {
        setOrderPhotoUrls((prev) => ({ ...prev, [orderId]: j.photoUrl }));
        setOrderMessage({ type: "ok", text: "车间质检/包装实拍图已上传，点击推进工序后将同步至业主验收相册。" });
      }
    } catch (err) {
      setOrderMessage({ type: "error", text: (err as Error).message });
    } finally {
      setPhotoUploadingId(null);
    }
  }

  async function advanceOrder(order: FactoryOrderPublic, toStage: FactoryOrderStage) {
    setOrderBusyId(order.id);
    setOrderMessage(null);
    try {
      const note = orderNotes[order.id] ?? "";
      const photoUrl = orderPhotoUrls[order.id];
      const res = await fetch(`/api/factory/orders/${encodeURIComponent(order.id)}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: toStage, note, ...(photoUrl ? { photoUrl } : {}) }),
      });
      if (res.status === 401) {
        handleFactoryUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      const updatedOrder = j.order as FactoryOrderPublic;
      setOrderDetailCache((prev) => ({ ...prev, [order.id]: updatedOrder }));
      setDesk((prev) =>
        prev
          ? {
              ...prev,
              orders: prev.orders.map((o) => (o.id === order.id ? updatedOrder : o)),
            }
          : prev,
      );
      setOrderNotes((m) => ({ ...m, [order.id]: "" }));
      setOrderPhotoUrls((m) => {
        const next = { ...m };
        delete next[order.id];
        return next;
      });
      setOrderMessage({
        type: "ok",
        text: `订单「${order.title}」已更新至「${stageLabelFor(toStage, order.destinationCountry)}」并记入车间审计日志${photoUrl ? "（含质检实拍图，已同步业主端）" : ""}。`,
      });
    } catch (err) {
      setOrderMessage({ type: "error", text: (err as Error).message });
    } finally {
      setOrderBusyId(null);
    }
  }

  async function resetDemoOrder(order: FactoryOrderPublic) {
    setOrderBusyId(order.id);
    setOrderMessage(null);
    try {
      const res = await fetch(`/api/factory/orders/${encodeURIComponent(order.id)}/reset-demo`, {
        method: "POST",
      });
      if (res.status === 401) {
        handleFactoryUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      const updatedOrder = j.order as FactoryOrderPublic;
      setOrderDetailCache((prev) => ({ ...prev, [order.id]: updatedOrder }));
      setDesk((prev) =>
        prev
          ? {
              ...prev,
              orders: prev.orders.map((o) => (o.id === order.id ? updatedOrder : o)),
            }
          : prev,
      );
      setOrderMessage({
        type: "ok",
        text: `演示订单「${order.title}」已重置回「${stageLabelFor("cutting", order.destinationCountry)}」，可重新体验工序推进与业主端同步。`,
      });
    } catch (err) {
      setOrderMessage({ type: "error", text: (err as Error).message });
    } finally {
      setOrderBusyId(null);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    setTeamBusy(true);
    setTeamFeedback(null);
    setCreatedCreds(null);
    try {
      const res = await fetch("/api/factory/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          displayName: newDisplayName || undefined,
          password: newPassword || undefined,
          role: newRole,
          title: newTitle || undefined,
        }),
      });
      if (res.status === 401) {
        handleFactoryUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      setMembers((prev) => [...prev, j.member as FactoryMemberRecord]);
      setCreatedCreds(j.initialCredentials as { username: string; password: string });
      setTeamFeedback({ type: "ok", text: `已成功新增成员「${j.member.displayName}」。` });
      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      setNewTitle("");
    } catch (err) {
      setTeamFeedback({ type: "error", text: (err as Error).message });
    } finally {
      setTeamBusy(false);
    }
  }

  async function handlePatchMember(memberId: string, patch: { role?: FactoryRole; status?: "active" | "disabled" }) {
    setTeamBusy(true);
    setTeamFeedback(null);
    try {
      const res = await fetch(`/api/factory/members/${encodeURIComponent(memberId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.status === 401) {
        handleFactoryUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      setMembers((prev) => prev.map((m) => (m.id === memberId ? (j.member as FactoryMemberRecord) : m)));
      setTeamFeedback({ type: "ok", text: "成员权限与状态已更新。" });
    } catch (err) {
      setTeamFeedback({ type: "error", text: (err as Error).message });
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleDeleteMember(memberId: string) {
    setTeamBusy(true);
    setTeamFeedback(null);
    try {
      const res = await fetch(`/api/factory/members/${encodeURIComponent(memberId)}`, { method: "DELETE" });
      if (res.status === 401) {
        handleFactoryUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      setMembers((prev) => prev.filter((m) => m.id !== memberId));
      setTeamFeedback({ type: "ok", text: "已移除该成员。" });
    } catch (err) {
      setTeamFeedback({ type: "error", text: (err as Error).message });
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setProfBusy(true);
    setProfFeedback(null);
    try {
      const specialties = profSpecialties
        .split(/[,，、;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/factory/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profName,
          city: profCity,
          leadDays: Number(profLeadDays),
          moqCny: Number(profMoq),
          specialties,
          certifications: profCerts,
          supportedPorts: profPorts,
          catalogKeys: profCatalogKeys,
        }),
      });
      if (res.status === 401) {
        handleFactoryUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      setSession((prev) => (prev ? { ...prev, factory: j.factory } : prev));
      setDesk((prev) =>
        prev ? { ...prev, factory: j.factory.name, city: j.factory.city, factoryProfile: j.factory } : prev,
      );
      setProfFeedback({ type: "ok", text: "工厂档案与产能配置已保存。" });
    } catch (err) {
      setProfFeedback({ type: "error", text: (err as Error).message });
    } finally {
      setProfBusy(false);
    }
  }

  /* ---------- Unauthenticated / Non-factory Gate ---------- */
  if (!session || !desk) {
    return (
      <div className="fp2-gate-page">
        <header className="fp-topbar">
          <div className="fp-topbar-inner">
            <div className="fp-brand-group">
              <Brand label="看山家装" />
              <div>
                <b>{bt("portalBrandTitle")}</b>
                <span className="muted tiny">{bt("portalBrandSub")}</span>
              </div>
            </div>
            <div className="fp-top-actions">
              <div
                role="group"
                aria-label="Language"
                data-testid="factory-lang-switcher"
                style={{ display: "inline-flex", gap: 3, background: "#e2e8f0", padding: 2, borderRadius: 999 }}
              >
                {B2B_LANG_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    data-testid={`factory-lang-${opt.code}`}
                    onClick={() => setLang(opt.code)}
                    style={{
                      border: "none",
                      borderRadius: 999,
                      padding: "3px 9px",
                      fontSize: 11,
                      fontWeight: b2bLang === opt.code ? 700 : 500,
                      background: b2bLang === opt.code ? "#0f172a" : "transparent",
                      color: b2bLang === opt.code ? "#ffffff" : "#334155",
                      cursor: "pointer",
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <a className="btn-pill ghost small" href="/">{bt("backHome")}</a>
              <a className="btn-pill primary small" href="/login?tab=factory&next=/factory">{bt("factoryLoginRegister")}</a>
            </div>
          </div>
        </header>

        <main className="fp-gate-wrap">
          <section className="fp-gate-card">
            <div className="fp-gate-head">
              <Kanshan mood="wave" size={64} className="ex-kanshan" alt="刘看山" />
              <div>
                <span className="fp-shield-badge">
                  <span className="fp-shield-dot" aria-hidden="true" />
                  {bt("gateShield")}
                </span>
                <h1>{bt("gateHeading")}</h1>
                <p className="muted small">
                  {bt("gateDesc")}
                </p>
              </div>
            </div>

            {signedInUser && (
              <div className="login-alert info" role="status">
                当前已登录业主账号 <b>{signedInUser.displayName}</b>（<code>{signedInUser.username}</code>），该账号未绑定合作工厂。可点击下方切换体验佛山工厂演示角色。
              </div>
            )}

            <div className="fp-gate-cta-row">
              <a className="btn-pill primary large" href="/login?tab=factory&next=/factory">
                {bt("gatePrimaryCta")}
              </a>
              <a className="btn-pill ghost large" href="/">
                {bt("backHome")}
              </a>
            </div>

            <div className="fp-judge-box">
              <div className="row-between">
                <b>评委 / 体验一键登录（含三角色 RBAC + B 厂跨厂隔离演示）</b>
                <span className="muted tiny">演示密码：<code>Foshan2026!</code></span>
              </div>
              <div className="fp2-judge-grid-4">
                {DEMO_ROLES.map((r) => (
                  <button
                    key={r.username}
                    type="button"
                    className="fp-judge-card"
                    disabled={gateBusy !== null}
                    data-testid={r.testId}
                    onClick={() => void quickJudgeLogin(r.username)}
                  >
                    <div className="row-between">
                      <span className={`fp-role-pill ${ROLE_BADGE_CLASS[r.badge]}`}>{r.roleLabel}</span>
                      <code className="tiny muted">{r.username}</code>
                    </div>
                    <b>{r.name} · <small className="muted">{r.factoryLabel}</small></b>
                    <p className="muted tiny">{r.desc}</p>
                    <span className="fp-judge-action">
                      {gateBusy === r.username ? "正在进入工作台…" : "一键以该角色进入 →"}
                    </span>
                  </button>
                ))}
              </div>
              {gateError && <p className="login-alert error" role="alert">{gateError}</p>}
            </div>
          </section>
        </main>
      </div>
    );
  }

  /* ---------- Authenticated Factory Portal v2 ---------- */
  const { factory, member, permissions, user } = session;
  const isDemoProtected = isProtectedDemoFactoryId(factory.id);
  const canEditProfileEffective = permissions.canEditProfile && !isDemoProtected;
  const activeOrdersCount = orders.filter((o) => o.stage !== "shipped").length;

  const navItems: { id: PortalTab; icon: string; label: string; badge: string | number; testId: string }[] = [
    { id: "overview", icon: "◈", label: bt("navOverview"), badge: "LIVE", testId: "fp-tab-overview" },
    { id: "rfqs", icon: "▤", label: bt("navRfqs"), badge: rfqs.length + groups.length, testId: "fp-tab-rfqs" },
    { id: "orders", icon: "⬡", label: bt("navOrders"), badge: orders.length, testId: "fp-tab-orders" },
    { id: "team", icon: "◎", label: bt("navTeam"), badge: permissions.canManageMembers ? members.length : "RBAC", testId: "fp-tab-team" },
    { id: "profile", icon: "❖", label: bt("navProfile"), badge: `${factory.leadDays}d`, testId: "fp-tab-profile" },
  ];

  const sectionTitles: Record<PortalTab, { title: string; subtitle: string }> = {
    overview: { title: bt("secOverviewTitle"), subtitle: bt("secOverviewSub") },
    rfqs: { title: bt("secRfqsTitle"), subtitle: bt("secRfqsSub") },
    orders: { title: bt("secOrdersTitle"), subtitle: bt("secOrdersSub") },
    team: { title: bt("secTeamTitle"), subtitle: bt("secTeamSub") },
    profile: { title: bt("secProfileTitle"), subtitle: bt("secProfileSub") },
  };

  const factoryDraft = buildFactoryZhihuDraft({
    factoryName: factory.name,
    city: factory.city,
    leadDays: factory.leadDays,
    specialties: factory.specialties,
    orders: orders.map((ord) => ({
      id: ord.id,
      title: ord.title,
      destinationCountry: ord.destinationCountry,
      itemCount: ord.itemCount,
      stageLabel: stageLabelFor(ord.stage, ord.destinationCountry),
      boardCount: ord.cutlistSummary.boardCount,
      utilizationPct: ord.cutlistSummary.utilizationPct,
      etaDays: ord.etaDays,
    })),
  });

  const activeRfqIsDomestic = activeRfq ? isDomesticDest(activeRfq.market) || isDomesticDest(activeRfq.dest) : false;
  const activeCostModel = activeRfq
    ? computeClientCostModel(
        activeRfq.targetCny,
        activeRfq.qty,
        marginPct,
        activeRfqIsDomestic,
        activeRfq.lines,
        activeRfq.craftContext?.exactSheetCount,
      )
    : null;

  return (
    <div className="fp2-shell">
      {/* Left Fixed Dark-Slate Industrial Sidebar */}
      <aside className={`fp2-sidebar ${mobileNavOpen ? "open" : ""}`} aria-label="佛山工厂工作台主导航">
        <div className="fp2-side-brand">
          <Brand label="看山家装" />
          <span className="fp2-side-kicker">SMART FACTORY MES</span>
        </div>

        {/* Factory Identity Card */}
        <div className="fp2-id-card">
          <div className="fp2-id-top">
            <h1 data-testid="factory-portal-name">{factory.name}</h1>
            <span className="fp2-city-tag">{factory.city}</span>
          </div>
          <div className="fp2-id-user">
            <span className={`fp-role-pill ${ROLE_BADGE_CLASS[member.role]}`} data-testid="factory-role-pill">
              {FACTORY_ROLE_LABELS[member.role]}
            </span>
            <span className="fp2-user-name">{user.displayName}</span>
          </div>
          <div className="fp2-pii-shield" data-testid="privacy-shield-badge">
            <span className="fp2-pii-dot" aria-hidden="true" />
            <span>{bt("piiShieldShort")}</span>
          </div>
          {isDemoProtected && (
            <div style={{ marginTop: 8 }}>
              <span className="chip warn" data-testid="demo-factory-protected-badge">
                演示工厂只读保护
              </span>
            </div>
          )}
        </div>

        {/* 5-Section Sidebar Navigation */}
        <nav className="fp2-nav" aria-label="工厂工作台模块">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={item.testId}
              aria-current={tab === item.id ? "page" : undefined}
              className={`fp2-nav-item ${tab === item.id ? "on" : ""}`}
              onClick={() => {
                setTab(item.id);
                setMobileNavOpen(false);
              }}
            >
              <span className="fp2-nav-icon" aria-hidden="true">{item.icon}</span>
              <span className="fp2-nav-label">{item.label}</span>
              <em className="fp2-nav-badge">{item.badge}</em>
            </button>
          ))}
        </nav>

        {/* Sidebar Quick AI Launch & Links */}
        <div className="fp2-side-foot">
          <button
            type="button"
            className="fp2-side-ai-card"
            onClick={() => {
              setAiOpen(true);
              setMobileNavOpen(false);
            }}
          >
            <div className="fp2-side-ai-head">
              <span>✨ 看山工厂 AI 副驾</span>
              <em>4 工具</em>
            </div>
            <p>海外审单防返工 · 25% 毛利试算 · 合单套料 · 中译英回复</p>
          </button>

          <div className="fp2-side-links">
            <a href="/">{bt("backHomeShort")}</a>
            <button type="button" onClick={() => void handleLogout()}>
              {bt("signOut")}
            </button>
          </div>
        </div>
      </aside>

      {/* Right Main Content Column */}
      <div className="fp2-content-col">
        {/* Compact Sticky Top Action Bar */}
        <header className="fp2-topbar">
          <div className="fp2-topbar-left">
            <button
              type="button"
              className="fp2-mobile-menu-btn"
              aria-label="展开导航菜单"
              onClick={() => setMobileNavOpen((v) => !v)}
            >
              ☰
            </button>
            <div className="fp2-topbar-title">
              <h2>{sectionTitles[tab].title}</h2>
              <span>{sectionTitles[tab].subtitle}</span>
            </div>
          </div>

          <div className="fp2-topbar-actions">
            <div
              role="group"
              aria-label="Language"
              data-testid="factory-lang-switcher"
              style={{ display: "inline-flex", gap: 3, background: "#e2e8f0", padding: 2, borderRadius: 999 }}
            >
              {B2B_LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  data-testid={`factory-lang-${opt.code}`}
                  onClick={() => setLang(opt.code)}
                  style={{
                    border: "none",
                    borderRadius: 999,
                    padding: "3px 9px",
                    fontSize: 11,
                    fontWeight: b2bLang === opt.code ? 700 : 500,
                    background: b2bLang === opt.code ? "#0f172a" : "transparent",
                    color: b2bLang === opt.code ? "#ffffff" : "#334155",
                    cursor: "pointer",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {lastSyncedAt && (
              <span
                className="fp2-muted-xs"
                data-testid="factory-desk-last-sync"
                title={lastSyncedAt}
                suppressHydrationWarning
                style={{ whiteSpace: "nowrap" }}
              >
                {bt("lastSyncPrefix")} {(() => {
                  const d = new Date(lastSyncedAt);
                  if (Number.isNaN(d.getTime())) return "--:--:--";
                  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
                })()}
              </span>
            )}
            <button
              type="button"
              className="fp2-btn secondary"
              data-testid="factory-desk-refresh"
              title={b2bLang === "en" ? "Refresh" : "↻ 刷新"}
              disabled={refreshing}
              onClick={() => void refreshDesk()}
            >
              {refreshing ? bt("refreshingBtn") : bt("refreshBtn")}
            </button>
            <button
              type="button"
              className="fp2-btn secondary"
              data-testid="factory-zhihu-draft-btn"
              onClick={() => setFactoryDraftOpen(true)}
            >
              {bt("zhihuDraftBtn")}
            </button>
            <button
              type="button"
              className="fp2-btn ai-cta"
              data-testid="factory-ai-trigger"
              onClick={() => setAiOpen((v) => !v)}
            >
              {bt("aiCopilotBtn")}
            </button>
          </div>
        </header>

        {/* Mobile Quick Horizontal Tab Strip (visible on <1024px) */}
        <div className="fp2-mobile-tabs" aria-label="移动端快捷切换">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? "on" : ""}
              onClick={() => setTab(item.id)}
            >
              {item.label}
              <em>{item.badge}</em>
            </button>
          ))}
        </div>

        {/* Main Workspace Canvas */}
        <main className="fp2-canvas">
          {syncError && (
            <div className="login-alert error" role="alert" data-testid="factory-desk-sync-error" style={{ marginBottom: 12 }}>
              {syncError}
            </div>
          )}
          {/* ==============================================================
           * TAB 1: OVERVIEW COCKPIT (总览驾驶舱)
           * ============================================================ */}
          {tab === "overview" && (
            <div className="fp2-stack" data-testid="fp-panel-overview">
              {/* 4-KPI High-Contrast Strip */}
              <section className="fp2-kpi-grid" aria-label="核心经营指标">
                <div className="fp2-kpi-card">
                  <div className="fp2-kpi-top">
                    <span>{bt("kpiPendingRfq")}</span>
                    <i className="fp2-kpi-dot amber" />
                  </div>
                  <strong className="fp2-mono">{desk.stats.new}</strong>
                  <small>开放目标货值 {yuan(desk.stats.openTargetCny)} · 共 {rfqs.length} 单</small>
                </div>

                <div className="fp2-kpi-card">
                  <div className="fp2-kpi-top">
                    <span>{bt("kpiActiveOrders")}</span>
                    <i className="fp2-kpi-dot blue" />
                  </div>
                  <strong className="fp2-mono">{activeOrdersCount}</strong>
                  <small>总计 {orders.length} 笔 MES 批次 · 合同 {yuan(orders.reduce((s, o) => s + (o.amountCny ?? 0), 0))}</small>
                </div>

                <div className="fp2-kpi-card">
                  <div className="fp2-kpi-top">
                    <span>{bt("kpiAvgUtil")}</span>
                    <i className="fp2-kpi-dot green" />
                  </div>
                  <strong className="fp2-mono">{avgUtilizationPct}%</strong>
                  <small>1220×2440 ENF 大板累计 {totalBoardsInPlan} 张</small>
                </div>

                <div className="fp2-kpi-card">
                  <div className="fp2-kpi-top">
                    <span>{bt("kpiGroupPool")}</span>
                    <i className="fp2-kpi-dot indigo" />
                  </div>
                  <strong className="fp2-mono">{yuan(groupPoolTotalCny)}</strong>
                  <small>{groups.length} 个楼盘团 · {groups.reduce((s, g) => s + g.households, 0)} 户邻居拼单</small>
                </div>
              </section>

              {/* AI Copilot 1-Click Scenario Banner */}
              <section className="fp2-ai-banner">
                <div className="fp2-ai-banner-head">
                  <div>
                    <span className="fp2-ai-badge">{bt("aiBannerBadge")}</span>
                    <h3>{bt("aiBannerTitle")}</h3>
                  </div>
                  <button
                    type="button"
                    className="fp2-btn primary"
                    onClick={() => setAiOpen(true)}
                  >
                    {bt("aiBannerOpen")}
                  </button>
                </div>
                <div className="fp2-ai-quick-grid">
                  <button type="button" onClick={() => openAiWithTool("audit_overseas_order")}>
                    <b>{bt("aiQuickAudit")}</b>
                    <span>查国内 ENF/电梯进梯 &amp; SG/JP/US 防潮 PUR/STURDY 防倾倒</span>
                  </button>
                  <button type="button" onClick={() => openAiWithTool("calculate_tiered_quote")}>
                    <b>{bt("aiQuickQuote")}</b>
                    <span>拆解板材/五金/物流或木架成本，一键生成 1/3/5 户报价</span>
                  </button>
                  <button type="button" onClick={() => openAiWithTool("optimize_batch_nesting")}>
                    <b>📐 多单同色合单套料</b>
                    <span>测算合单省板张数与 20GP / 40HQ 最优装柜方案</span>
                  </button>
                  <button type="button" onClick={() => openAiWithTool("draft_bilingual_reply")}>
                    <b>🌐 中译英专业客商回复</b>
                    <span>大白话工期/工艺调整秒转礼貌英文，零泄内部成本</span>
                  </button>
                </div>
              </section>

              {/* Two-Column Operational Split: Urgent Delivery Countdown + Export Country Distribution */}
              <div className="fp2-overview-split">
                <section className="fp2-panel">
                  <div className="fp2-panel-head">
                    <h3>紧急交期倒计时 &amp; 排产动态</h3>
                    <div className="row-gap">
                      <select
                        value={overviewDestFilter}
                        onChange={(e) => setOverviewDestFilter(e.target.value)}
                        aria-label="总览按目的地筛选"
                        data-testid="overview-dest-filter"
                      >
                        <option value="all">全部目的地</option>
                        <option value="CN">CN 国内直发（全国专线入户）</option>
                        {overviewOrderDests.map((code) => (
                          <option key={code} value={code}>
                            {code} 海外出口
                          </option>
                        ))}
                      </select>
                      <button type="button" className="fp2-link-btn" onClick={() => setTab("orders")}>
                        进入 MES 排产中心 →
                      </button>
                    </div>
                  </div>
                  <div className="fp2-urgent-list">
                    {filteredOverviewOrders.map((ord) => {
                      const urgent = (ord.etaDays ?? 20) <= 7;
                      return (
                        <div
                          key={ord.id}
                          className="fp2-urgent-row"
                          onClick={() => {
                            setSelectedOrderId(ord.id);
                            setTab("orders");
                          }}
                        >
                          <div className="fp2-urgent-left">
                            <DestBadge code={ord.destinationCountry} />
                            <div>
                              <b>{ord.title}</b>
                              <small>
                                <code>{ord.id}</code> · {ord.cutlistSummary.boardCount} 张板 · 利用率 {ord.cutlistSummary.utilizationPct}%
                              </small>
                            </div>
                          </div>
                          <div className="fp2-urgent-right">
                            <span className="fp2-stage-pill">{stageLabelFor(ord.stage, ord.destinationCountry)}</span>
                            <span className={`fp2-eta-pill ${urgent ? "urgent" : ""}`}>
                              {ord.etaDays !== null ? `距交货 ${ord.etaDays} 天` : "排期中"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    {filteredOverviewOrders.length === 0 && (
                      <div className="fp2-empty">当前筛选条件下暂无排产批次。</div>
                    )}
                  </div>
                </section>

                <section className="fp2-panel">
                  <div className="fp2-panel-head">
                    <h3>国内外市场分布 &amp; 看山师傅待办</h3>
                    <span className="fp2-muted-xs">覆盖 {exportCountryDist.length || factory.supportedPorts.length} 个市场</span>
                  </div>
                  <div className="fp2-country-bars">
                    {exportCountryDist.map((c) => (
                      <div key={c.code} className="fp2-country-row">
                        <DestBadge code={c.code} />
                        <div className="fp2-country-track">
                          <div
                            className="fp2-country-fill"
                            style={{
                              width: `${Math.max(12, c.pct)}%`,
                              ...(isDomesticDest(c.code)
                                ? { background: "linear-gradient(90deg, #0d9488 0%, #0284c7 100%)" }
                                : {}),
                            }}
                          />
                        </div>
                        <b className="fp2-mono">{c.count} 笔 ({c.pct}%)</b>
                      </div>
                    ))}
                  </div>

                  <div className="fp2-brief-mini">
                    <Kanshan mood="idle" size={36} className="fd-brief-avatar" />
                    <div>
                      <b>看山师傅今日待办</b>
                      {desk.brief.slice(0, 3).map((s, i) => (
                        <p key={i}>{s}</p>
                      ))}
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* ==============================================================
           * TAB 2: RFQs & ESTATE GROUP POOLS (Master-Detail Split Workbench)
           * ============================================================ */}
          {tab === "rfqs" && (
            <div className="fp2-stack" data-testid="fp-panel-rfqs">
              {/* Compact Executive KPI Strip right above Master-Detail */}
              <div className="fp2-mini-kpis">
                <div><small>待回价询价</small><b className="fp2-mono">{desk.stats.new} 单</b></div>
                <div><small>进行中排产</small><b className="fp2-mono">{activeOrdersCount} 笔</b></div>
                <div><small>板材平均利用率</small><b className="fp2-mono">{avgUtilizationPct}%</b></div>
                <div><small>拼单池总货值</small><b className="fp2-mono">{yuan(groupPoolTotalCny)}</b></div>
              </div>

              {!permissions.canQuote && (
                <div className="fp-rbac-notice" role="status" data-testid="rbac-quote-readonly">
                  <b>只读模式（{FACTORY_ROLE_LABELS[member.role]}）：</b>
                  你可以查看询价单的尺寸、材质、工艺与安全认证要求以便提前拆单评估；提交/修改报价、拼单阶梯价与一键转排产仅限「报价 / 接单员」与「厂长 / 管理员」操作。
                </div>
              )}

              {rfqFeedback && (
                <p className={`login-alert ${rfqFeedback.type === "error" ? "error" : "info"}`} role="status">
                  {rfqFeedback.text}
                </p>
              )}

              {/* Filter & Action Toolbar */}
              <div className="fp2-toolbar">
                <div className="fd-tabs" role="tablist" aria-label="按询价状态筛选">
                  {(
                    [
                      ["all", bt("statusAll"), rfqCounts.all],
                      ["new", bt("statusNew"), rfqCounts.new],
                      ["quoted", bt("statusQuoted"), rfqCounts.quoted],
                      ["accepted", bt("statusAccepted"), rfqCounts.accepted],
                      ["urgent", bt("statusUrgent"), rfqCounts.urgent],
                    ] as const
                  ).map(([id, label, n]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={statusFilter === id}
                      className={statusFilter === id ? "on" : ""}
                      onClick={() => setStatusFilter(id)}
                    >
                      {label} <em>{n}</em>
                    </button>
                  ))}
                </div>

                <div className="fp2-toolbar-right">
                  <select
                    value={destFilter}
                    onChange={(e) => setDestFilter(e.target.value)}
                    aria-label="按目的地筛选"
                    data-testid="rfq-dest-filter"
                  >
                    <option value="all">{bt("allDests")}</option>
                    <option value="CN">CN 国内直发（全国专线入户）</option>
                    {dests.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={bt("searchRfqPlaceholder")}
                    aria-label="搜索询价单"
                  />
                  {rfqs.length > 0 && (
                    <button type="button" className="fp2-btn secondary" onClick={exportRfqCsv}>
                      {bt("exportCsv")}（{filteredRfqs.length}）
                    </button>
                  )}
                </div>
              </div>

              {/* Master-Detail Split Layout */}
              <div className="fp2-master-detail">
                {/* LEFT MASTER QUEUE */}
                <section className="fp2-master-col" aria-label="询价与拼单队列">
                  <div className="fp2-col-label">
                    <span>{bt("rfqListHeading")}（{filteredRfqs.length}）</span>
                    <small>{bt("rfqListHint")}</small>
                  </div>
                  {filteredRfqs.length === 0 ? (
                    <div className="fp2-empty">当前筛选条件下暂无匹配询价单。</div>
                  ) : (
                    <div className="fp2-queue-list">
                      {filteredRfqs.map((r) => {
                        const selected = activeRfq?.no === r.no;
                        return (
                          <button
                            key={r.token}
                            type="button"
                            data-testid={`rfq-queue-${r.no}`}
                            className={`fp2-queue-item ${selected ? "on" : ""}`}
                            onClick={() => {
                              setSelectedRfqNo(r.no);
                              setQuotingRfq(null);
                            }}
                          >
                            <div className="fp2-queue-top">
                              <DestBadge code={r.market} />
                              <b className="fp2-mono">{r.no}</b>
                              <span className={`chip ${STATUS_META[r.status][1]}`}>{STATUS_META[r.status][0]}</span>
                            </div>
                            <div className="fp2-queue-sub">
                              {r.dest}{r.estate ? ` · ${r.estate}` : ""}
                            </div>
                            <div className="fp2-queue-foot">
                              <span>{r.qty} 件 · {r.leadDays}天交期</span>
                              <strong className="fp2-mono">{yuan(r.quote?.totalCny ?? r.targetCny)}</strong>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {groups.length > 0 && (
                    <>
                      <div className="fp2-col-label" style={{ marginTop: 14 }}>
                        <span>同楼盘拼单池（{groups.length}）</span>
                        <small>≥2 户享阶梯拼柜</small>
                      </div>
                      <div className="fp2-queue-list">
                        {groups.map((g) => (
                          <div key={g.id} className="fp2-queue-item static">
                            <div className="fp2-queue-top">
                              <span className="fp2-dest-code">拼单</span>
                              <b>{g.estate}</b>
                              <span className={`chip ${g.eval ? "ok" : "warn"}`}>{g.eval ? "已报阶梯价" : "待报价"}</span>
                            </div>
                            <div className="fp2-queue-foot">
                              <span>{g.households} 户 · {g.qty} 件</span>
                              <strong className="fp2-mono">{yuan(g.eval?.currentTotalCny ?? g.targetCny)}</strong>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </section>

                {/* RIGHT DETAIL WORKBENCH */}
                <section className="fp2-detail-col" aria-label="询价详情与成本毛利核价台">
                  {activeRfq ? (
                    <article
                      key={activeRfq.token}
                      className={`fd-rfq fp2-detail-card ${activeRfq.status}`}
                      data-testid="rfq-detail-card"
                    >
                      <div className="fd-rfq-head">
                        <div>
                          <div className="fp2-detail-title-row">
                            <DestBadge code={activeRfq.market} lg />
                            <b>{activeRfq.no}</b>
                            <span className={`chip ${STATUS_META[activeRfq.status][1]}`}>{STATUS_META[activeRfq.status][0]}</span>
                            {activeRfq.quote?.revision && activeRfq.quote.revision > 1 && <span className="chip plain">修订 v{activeRfq.quote.revision}</span>}
                            {activeRfq.diff && <span className="chip risk">{activeRfq.diff.removedOrder ? "方案已移除" : "需求有变动"}</span>}
                          </div>
                          <div className="muted small">
                            {activeRfqIsDomestic ? "国内直发 · " : "送往"}
                            {activeRfq.dest}
                            {activeRfq.estate ? ` · ${activeRfq.estate}` : ""} · {fmtDate(activeRfq.issuedAt)} 发出 ·{" "}
                            {activeRfqIsDomestic
                              ? `预计专线发出 ${activeRfq.latestWarehouse ?? "排期中"}`
                              : `最晚交集货仓 ${activeRfq.latestWarehouse ?? "待定"}`}
                          </div>
                        </div>

                        <div className="row-gap">
                          <button
                            type="button"
                            className="fp2-btn secondary sm"
                            onClick={() => openAiWithTool("audit_overseas_order")}
                          >
                            ✨ AI 审单
                          </button>
                          <button type="button" className="btn-pill ghost small" onClick={() => void copyWorkshop(activeRfq)}>
                            {copiedNo === activeRfq.no ? "已复制车间单 ✓" : "复制车间单"}
                          </button>
                          {permissions.canQuote ? (
                            <>
                              <button
                                type="button"
                                className={`btn-pill ${activeRfq.status === "new" ? "primary" : "ghost"} small`}
                                onClick={() => {
                                  setAiPrefillRfqPrices(undefined);
                                  setQuotingRfq(quotingRfq === activeRfq.no ? null : activeRfq.no);
                                }}
                              >
                                {quotingRfq === activeRfq.no ? "收起报价单" : activeRfq.status === "new" ? "在线报价" : "修改 / 修订报价"}
                              </button>
                              <button
                                type="button"
                                className="fp2-btn dark sm"
                                data-testid="convert-rfq-order-btn"
                                disabled={convertBusyKey !== null}
                                onClick={() => void convertToProductionOrder({ sourceType: "rfq", rfqNo: activeRfq.no })}
                              >
                                {convertBusyKey === `rfq:${activeRfq.no}` ? "转单中…" : "⚡ 一键转入排产订单"}
                              </button>
                            </>
                          ) : (
                            <span className="chip plain">仅报价员 / 厂长可回价与转排产</span>
                          )}
                        </div>
                      </div>

                      {activeRfq.diff && (
                        <div className="fd-diff-note" data-testid="rfq-diff-banner">
                          <b>{activeRfq.diff.removedOrder ? "业主已将贵厂款式从方案移除：" : "业主发单后调整了需求："}</b>
                          {activeRfq.diff.changes
                            .map((c) => {
                              const fl = c.floorCode ? `[${c.floorCode}] ` : "";
                              if (c.kind === "added") return `${fl}新增 ${c.nameCN}×${c.newQty}`;
                              if (c.kind === "removed") return `${fl}移除 ${c.nameCN}×${c.oldQty}`;
                              if (c.kind === "spec_changed")
                                return `${fl}规格/工艺变更 ${c.nameCN}（${c.oldSpec ?? "原规格"} → ${c.newSpec ?? "新规格"}）`;
                              return `${fl}${c.nameCN} ${c.oldQty}→${c.newQty} 件`;
                            })
                            .join("；")}
                        </div>
                      )}

                      {activeRfq.tags.length > 0 && (
                        <div className="chip-row">
                          {activeRfq.tags.map((t) => (
                            <span key={t} className={`chip ${/加急|两周内/.test(t) ? "risk" : /认证|STURDY|CPC/.test(t) ? "warn" : "plain"}`}>
                              {t}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Built-in Factory Cost & Gross-Margin Estimator */}
                      {activeCostModel && (
                        <div className="fp2-margin-calc" data-testid="factory-margin-calculator">
                          <div className="fp2-margin-head">
                            <div>
                              <h4>
                                {activeCostModel.isDomestic
                                  ? "佛山工厂国内直发成本 & 毛利率实时试算器"
                                  : "佛山工厂出厂成本 & 毛利率实时试算器"}
                              </h4>
                              <small>
                                {activeCostModel.isDomestic
                                  ? `按 ${activeCostModel.estSheets} 张 1220×2440 ENF 大板 + PUR 防潮封边 + 防撞打包专线入户与上门安装核算（免出口木架）`
                                  : `按 ${activeCostModel.estSheets} 张 1220×2440 ENF 大板 + PUR 防潮封边 + ISPM-15 出口木架核算`}
                              </small>
                            </div>
                            <label className="fp2-margin-slider">
                              <span>目标毛利率 <b className="fp2-mono">{marginPct}%</b></span>
                              <input
                                type="range"
                                min={15}
                                max={45}
                                step={1}
                                value={marginPct}
                                onChange={(e) => setMarginPct(Number(e.target.value))}
                                aria-label="目标毛利率百分比"
                              />
                            </label>
                          </div>

                          <div className="fp2-cost-grid">
                            <div><small>板材成本</small><b className="fp2-mono">{yuan(activeCostModel.board)}</b></div>
                            <div><small>品牌五金</small><b className="fp2-mono">{yuan(activeCostModel.hardware)}</b></div>
                            <div><small>PUR 封边</small><b className="fp2-mono">{yuan(activeCostModel.edge)}</b></div>
                            <div><small>CNC 人工</small><b className="fp2-mono">{yuan(activeCostModel.labor)}</b></div>
                            {activeCostModel.isDomestic ? (
                              <>
                                <div><small>防撞打包+专线入户</small><b className="fp2-mono">{yuan(activeCostModel.domesticPackLogistics)}</b></div>
                                <div><small>上门安装预估</small><b className="fp2-mono">{yuan(activeCostModel.domesticInstall)}</b></div>
                              </>
                            ) : (
                              <div><small>出口木架</small><b className="fp2-mono">{yuan(activeCostModel.crate)}</b></div>
                            )}
                            <div className="accent">
                              <small>
                                {activeCostModel.isDomestic ? "建议直发价" : "建议出厂价"}（毛利 {yuan(activeCostModel.grossProfit)}）
                              </small>
                              <b className="fp2-mono">{yuan(activeCostModel.recExFactory)}</b>
                            </div>
                          </div>
                        </div>
                      )}

                      {activeRfq.quote && (
                        <p className="muted small fd-quoted">
                          已报 <b>{yuan(activeRfq.quote.totalCny)}</b>
                          {activeRfq.quote.extrasTotal ? `（含附加费 ${yuan(activeRfq.quote.extrasTotal)}）` : ""}
                          {activeRfq.quote.taxMode ? ` · ${activeRfq.quote.taxMode === "vat13" ? "含13%专票" : "出厂未税"}` : ""}
                          {activeRfq.quote.leadDays ? ` · 交期 ${activeRfq.quote.leadDays} 天` : ""} · {fmtDate(activeRfq.quote.at)}
                        </p>
                      )}

                      {quotingRfq === activeRfq.no && permissions.canQuote && (
                        <InlineRfqQuoteForm
                          rfq={activeRfq}
                          template={desk.template}
                          prefillPrices={aiPrefillRfqPrices}
                          onCancel={() => setQuotingRfq(null)}
                          onSubmitted={async () => {
                            await refreshDesk();
                            setQuotingRfq(null);
                          }}
                        />
                      )}

                      <details>
                        <summary>明细与单品工艺要求（{activeRfq.lines.length} 款 · 共 {activeRfq.qty} 件）</summary>
                        <table className="ex-table">
                          <thead>
                            <tr><th>款式与工艺要求</th><th>规格 cm</th><th>材质</th><th className="num">数量</th><th className="num">目标价</th></tr>
                          </thead>
                          <tbody>
                            {activeRfq.lines.map((l, idx) => (
                              <tr key={`${l.id}::${l.floorCode ?? idx}`}>
                                <td>
                                  <div className="fr-item">
                                    <span className="swatch" style={{ background: l.color }} title={`色号 ${l.color}`} />
                                    <div>
                                      {(l.packingMark || l.floorCode) && (
                                        <span className="chip ok" style={{ marginRight: 6 }} data-testid="rfq-line-floor-badge">
                                          {l.packingMark ?? l.floorCode}
                                        </span>
                                      )}
                                      <b>{l.nameCN}</b> <span className="muted tiny">{l.id}</span>
                                      {l.specs.length > 0 && (
                                        <div className="chip-row fr-specs">
                                          {l.specs.map((sp) => (
                                            <span key={sp} className={`chip ${/带电|STURDY|CPC|易碎|建议改|非标改尺|背板水电开孔|燃气|检修口|调墙/.test(sp) ? "warn" : "plain"}`}>
                                              {sp}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td>{l.size}</td>
                                <td>{l.material}</td>
                                <td className="num">{l.qty}</td>
                                <td className="num">{yuan(l.target)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </details>
                    </article>
                  ) : (
                    <div className="fp2-empty">本厂暂无匹配的询价单。</div>
                  )}

                  {/* 同楼盘拼单 · 阶梯回价池 */}
                  {groups.length > 0 && (
                    <section className="fp2-group-section">
                      <div className="fp2-panel-head">
                        <div>
                          <h3>同楼盘拼单 · 三档阶梯回价池</h3>
                          <span className="fp2-muted-xs">同小区/楼盘 ≥2 户合并排产发运，优惠门槛实时同步至业主楼盘社群页</span>
                        </div>
                        <button
                          type="button"
                          className="fp2-btn secondary sm"
                          onClick={() => openAiWithTool("calculate_tiered_quote")}
                        >
                          ✨ AI 试算三档阶梯价
                        </button>
                      </div>

                      <div className="fd-list">
                        {groups.map((g) => {
                          const ev = g.eval;
                          const openEditor = editingGroup === g.id;
                          return (
                            <article key={g.id} className={`fd-rfq fp2-group-card ${ev ? "accepted" : ""}`}>
                              <div className="fd-rfq-head">
                                <div>
                                  <b>{g.estate}</b>{" "}
                                  <span className={`chip ${g.status === "open" ? "ok" : "plain"}`}>{g.status === "open" ? "拼单中" : "已截单"}</span>
                                  {ev ? <span className="chip ok">已报阶梯价</span> : <span className="chip warn">待报阶梯价</span>}
                                  <div className="muted small">送往{g.dest} · {g.households} 户 · {g.cutoff} 截单 · 合并 {g.qty} 件 · 目标货值 {yuan(g.targetCny)}</div>
                                </div>
                                <div className="row-gap">
                                  {permissions.canQuote ? (
                                    <>
                                      <button
                                        type="button"
                                        className={`btn-pill ${ev ? "ghost" : "primary"} small`}
                                        onClick={() => {
                                          setAiPrefillGroup(undefined);
                                          setEditingGroup(openEditor ? null : g.id);
                                        }}
                                      >
                                        {openEditor ? "收起表单" : ev ? "修改阶梯价" : "报拼单阶梯价"}
                                      </button>
                                      <button
                                        type="button"
                                        className="fp2-btn dark sm"
                                        data-testid={`convert-group-order-${g.id}`}
                                        disabled={convertBusyKey !== null}
                                        onClick={() => void convertToProductionOrder({ sourceType: "group", groupId: g.id })}
                                      >
                                        {convertBusyKey === `grp:${g.id}` ? "转单中…" : "⚡ 一键转入排产订单"}
                                      </button>
                                    </>
                                  ) : (
                                    <span className="chip plain">仅报价员 / 厂长可编辑阶梯价</span>
                                  )}
                                </div>
                              </div>

                              <div className="chip-row">
                                {g.lines.map((l) => (
                                  <span key={l.id} className="chip plain">
                                    <i className="swatch inline-swatch" style={{ background: l.color }} />
                                    {l.nameCN} × {l.total}（{l.households} 户）
                                  </span>
                                ))}
                              </div>

                              {ev && !openEditor && (
                                <div className="gq-summary">
                                  <div className="chip-row">
                                    {ev.tiers.map((t) => {
                                      const hit = ev.activeTier?.minHouseholds === t.minHouseholds;
                                      return (
                                        <span key={t.minHouseholds} className={`chip ${hit ? "ok" : "plain"}`}>
                                          满 {t.minHouseholds} 户：{discountLabelCN(t.discountPct)}
                                          {t.freeDelivery ? " + 免送仓" : ""}
                                          {t.freeCrating ? " + 免木架" : ""}
                                          {hit ? "（当前已达成）" : ""}
                                        </span>
                                      );
                                    })}
                                  </div>
                                  <p className="small muted">
                                    当前 {ev.households} 户合并折后 <b>{yuan(ev.currentTotalCny)}</b>（比单户基准省 {yuan(ev.currentSavingCny)}，户均省 {yuan(ev.savingPerHouseholdCny)}）
                                    {ev.nextTier && ev.nextTotalCny !== undefined ? ` · 再差 ${ev.nextTier.householdsNeeded} 户解锁 ${discountLabelCN(ev.nextTier.discountPct)}（${yuan(ev.nextTotalCny)}）` : ""}
                                    {ev.perHouseholdPack ? " · 承诺按户贴标分包" : ""}
                                  </p>
                                </div>
                              )}

                              {openEditor && permissions.canQuote && (
                                <GroupQuoteEditor
                                  group={g}
                                  prefill={aiPrefillGroup}
                                  onCancel={() => setEditingGroup(null)}
                                  onSaved={(quote, evaluation) => {
                                    setDesk((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            groups: prev.groups.map((x) =>
                                              x.id === g.id ? { ...x, quote, eval: evaluation } : x,
                                            ),
                                          }
                                        : prev,
                                    );
                                    setEditingGroup(null);
                                  }}
                                />
                              )}
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* ==============================================================
           * TAB 3: SMART CNC NESTING & MES PRODUCTION (Master-Detail)
           * ============================================================ */}
          {tab === "orders" && (
            <div className="fp2-stack" data-testid="fp-panel-orders">
              {!permissions.canManageProduction && (
                <div className="fp-rbac-notice" role="status" data-testid="rbac-prod-readonly">
                  <b>只读模式（{FACTORY_ROLE_LABELS[member.role]}）：</b>
                  报价员可实时检视 1220×2440 CNC 套料图、装柜进度并下载开料清单用于核算成本；推进车间生产工序仅限「生产 / 拆单员」与「厂长 / 管理员」执行。
                </div>
              )}

              {orderMessage && (
                <p className={`login-alert ${orderMessage.type === "error" ? "error" : "info"}`} role="status">
                  {orderMessage.text}
                </p>
              )}

              {orders.length === 0 ? (
                <div className="fp2-empty">本厂暂无排产履约订单。可在「{bt("navRfqs")}」中点击一键转入排产。</div>
              ) : (
                <div className="fp2-master-detail mes">
                  {/* LEFT: Active Production Queue */}
                  <section className="fp2-master-col" aria-label="在产订单队列">
                    <div className="fp2-col-label">
                      <span>排产批次队列（{orders.length}）</span>
                      <button
                        type="button"
                        className="fp2-link-btn"
                        onClick={() => openAiWithTool("optimize_batch_nesting")}
                      >
                        ✨ AI 合单套料
                      </button>
                    </div>
                    <div className="fp2-queue-list">
                      {orders.map((ord) => {
                        const selected = activeOrder?.id === ord.id;
                        return (
                          <button
                            key={ord.id}
                            type="button"
                            data-testid={`order-queue-${ord.id}`}
                            className={`fp2-queue-item ${selected ? "on" : ""}`}
                            onClick={() => setSelectedOrderId(ord.id)}
                          >
                            <div className="fp2-queue-top">
                              <DestBadge code={ord.destinationCountry} />
                              <span className="fp2-stage-pill">{stageLabelFor(ord.stage, ord.destinationCountry)}</span>
                              {ord.etaDays !== null && (
                                <span className={`fp2-eta-mini ${ord.etaDays <= 7 ? "urgent" : ""}`}>
                                  {ord.etaDays}天
                                </span>
                              )}
                            </div>
                            <div className="fp2-queue-title">{ord.title}</div>
                            <div className="fp2-queue-foot">
                              <span>{ord.cutlistSummary.boardCount} 张板 · {ord.cutlistSummary.utilizationPct}%</span>
                              <strong className="fp2-mono">{ord.amountCny ? yuan(ord.amountCny) : `${ord.itemCount}件`}</strong>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* RIGHT: Interactive CNC Nesting + MES Inspection Workspace */}
                  {activeOrder && (() => {
                    const ord = activeOrder;
                    const ordIsDomestic = isDomesticDest(ord.destinationCountry);
                    const stageIdx = FACTORY_ORDER_STAGES.indexOf(ord.stage);
                    const nextStage = nextStageOf(ord.stage);
                    const isBusy = orderBusyId === ord.id;
                    return (
                      <article
                        key={ord.id}
                        className="fp2-mes-detail"
                        data-testid={`order-card-${ord.id}`}
                      >
                        <div className="fp2-mes-head">
                          <div>
                            <div className="fp2-detail-title-row">
                              <DestBadge code={ord.destinationCountry} lg />
                              <h3>{ord.title}</h3>
                              <span className="chip ok">{stageLabelFor(ord.stage, ord.destinationCountry)}</span>
                            </div>
                            <div className="fp2-muted-xs">
                              批次 <code>{ord.id}</code>
                              {ord.rfqNo ? ` · 关联 ${ord.rfqNo}` : ""}
                              {` · ${ord.itemCount} 件`}
                              {ord.amountCny ? ` · 合同 ${yuan(ord.amountCny)}` : ""}
                              {ord.etaDays !== null ? ` · 预计交期 ${ord.etaDays} 天` : ""}
                            </div>
                          </div>

                          <div className="row-gap">
                            <button
                              type="button"
                              className="fp2-btn secondary sm"
                              onClick={() => openAiWithTool("audit_overseas_order")}
                            >
                              {ordIsDomestic ? "✨ AI 国内审单防返工" : "✨ AI 审工艺防返工"}
                            </button>
                            <a
                              className="fp2-btn secondary sm"
                              href={`/api/factory/orders/${encodeURIComponent(ord.id)}/cutlist`}
                              download
                              data-testid={`download-cutlist-${ord.id}`}
                            >
                              ↓ 下载开料单 CSV
                            </a>
                          </div>
                        </div>

                        {/* 6-Stage MES Stepper + Transition Bar */}
                        <div className="fp2-mes-stepper-box">
                          <ol className="fp-stepper" aria-label="生产进度阶段">
                            {FACTORY_ORDER_STAGES.map((st, idx) => {
                              const stateClass = idx < stageIdx ? "done" : idx === stageIdx ? "active" : "todo";
                              return (
                                <li key={st} className={`fp-step ${stateClass}`}>
                                  <span className="fp-step-dot">{idx < stageIdx ? "✓" : idx + 1}</span>
                                  <span className="fp-step-label">{stageLabelFor(st, ord.destinationCountry)}</span>
                                </li>
                              );
                            })}
                          </ol>

                          {(permissions.canManageProduction || (isResettableDemoOrderId(ord.id) && ord.stage !== "cutting")) && (
                            <div className="fp-stage-action-bar">
                              {permissions.canManageProduction && (
                                <>
                                  <input
                                    type="text"
                                    maxLength={200}
                                    value={orderNotes[ord.id] ?? ""}
                                    onChange={(e) => setOrderNotes((m) => ({ ...m, [ord.id]: e.target.value }))}
                                    placeholder={
                                      ordIsDomestic
                                        ? "填写国内车间工序备注（例如：1.0mm PUR 防潮封边通过，准备预约 4.2m 专线入户与安装师傅）"
                                        : "填写车间工序备注（例如：PUR 激光封边检验通过，准备打木架）"
                                    }
                                    aria-label={`${ord.title} 工序备注`}
                                  />
                                  <label
                                    className="fp2-btn secondary sm"
                                    style={{ cursor: "pointer", whiteSpace: "nowrap" }}
                                    data-testid={`upload-qc-photo-${ord.id}`}
                                  >
                                    {photoUploadingId === ord.id
                                      ? "上传中…"
                                      : orderPhotoUrls[ord.id]
                                        ? "📷 已附质检图 ✓"
                                        : "📷 附车间质检图"}
                                    <input
                                      type="file"
                                      accept="image/jpeg,image/png,image/webp"
                                      style={{ display: "none" }}
                                      disabled={isBusy || photoUploadingId === ord.id}
                                      onChange={(e) => {
                                        const f = e.target.files?.[0] ?? null;
                                        e.target.value = "";
                                        void handleOrderPhotoUpload(ord.id, f);
                                      }}
                                    />
                                  </label>
                                  {nextStage ? (
                                    <button
                                      type="button"
                                      className="fp2-btn primary"
                                      disabled={isBusy}
                                      data-testid={`advance-order-${ord.id}`}
                                      onClick={() => void advanceOrder(ord, nextStage)}
                                    >
                                      {isBusy ? "更新中…" : `推进至「${stageLabelFor(nextStage, ord.destinationCountry)}」→`}
                                    </button>
                                  ) : (
                                    <span className="chip ok">{ordIsDomestic ? "安装验收完成 ✓" : "已装船出海 ✓"}</span>
                                  )}
                                </>
                              )}
                              {isResettableDemoOrderId(ord.id) && ord.stage !== "cutting" && (
                                <button
                                  type="button"
                                  className="fp2-btn secondary sm"
                                  disabled={isBusy}
                                  data-testid={`reset-demo-order-${ord.id}`}
                                  onClick={() => void resetDemoOrder(ord)}
                                >
                                  {isBusy ? "重置中…" : "↺ 重置演示阶段"}
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Interactive 1220×2440 CNC Board Nesting Visualizer + Container/Truck Meter + Printable Label Modal */}
                        {orderDetailLoadingId === ord.id && ord.cutlistSummary.panelsOmitted ? (
                          <div className="fp2-empty-state" data-testid="order-detail-loading">
                            <p className="muted tiny">正在按需加载该单真实 CNC 板件清单与全量事件流水…</p>
                          </div>
                        ) : (
                          <FactoryNestingViewer
                            order={ord}
                            factoryName={factory.name}
                            factoryCity={factory.city}
                            stageLabel={stageLabelFor(ord.stage, ord.destinationCountry)}
                          />
                        )}

                        {/* Workshop Audit Trail */}
                        <div className="fp-audit-box">
                          <div className="fp-audit-title">
                            工序流转审计日志（{ord.totalEventsCount ?? ord.events.length} 条）
                          </div>
                          {ord.events.length === 0 ? (
                            <p className="muted tiny">暂无操作日志。</p>
                          ) : (
                            <ul className="fp-audit-list">
                              {ord.events.map((ev) => (
                                <li key={ev.id}>
                                  <span className="fp-audit-time">{fmtDateTime(ev.createdAt)}</span>
                                  <b>{ev.actorName}</b>
                                  <span className="chip plain">
                                    {ev.fromStage && ev.fromStage in FACTORY_ORDER_STAGE_LABELS
                                      ? `${stageLabelFor(ev.fromStage as FactoryOrderStage, ord.destinationCountry)} → `
                                      : ""}
                                    {stageLabelFor(ev.toStage, ord.destinationCountry)}
                                  </span>
                                  <span className="fp-audit-note">{ev.note}</span>
                                  {ev.photoUrl && (
                                    <a
                                      href={ev.photoUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      style={{ display: "inline-flex", alignItems: "center", gap: 6, marginLeft: 8 }}
                                      data-testid={`audit-photo-${ev.id}`}
                                    >
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={ev.photoUrl}
                                        alt="车间质检/包装实拍"
                                        style={{ width: 56, height: 40, objectFit: "cover", borderRadius: 4, border: "1px solid #cbd5e1" }}
                                      />
                                      <span className="muted tiny">查看质检图</span>
                                    </a>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </article>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* ==============================================================
           * TAB 4: TEAM & RBAC
           * ============================================================ */}
          {tab === "team" && (
            <div className="fp2-stack" data-testid="fp-panel-team">
              <section className="fp2-panel">
                <h3>三角色权限矩阵（RBAC）</h3>
                <p className="muted small">
                  工厂账号实施严格的最小权限控制与跨厂租户隔离，防止车间误改报价或跨厂越权访问。
                </p>
                <div className="fp-table-scroll">
                  <table className="ex-table fp-matrix-table">
                    <thead>
                      <tr>
                        <th>角色</th>
                        <th>查看询价与规格</th>
                        <th>报价 / 阶梯价 / 一键转排产</th>
                        <th>推进排产 / CNC 开料单</th>
                        <th>AI 副驾与成员管理</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><span className="fp-role-pill fp-role-owner">厂长 / 管理员 (owner)</span></td>
                        <td>✓ 允许</td>
                        <td>✓ 允许</td>
                        <td>✓ 允许</td>
                        <td>✓ 全权限（含最后一位厂长保护）</td>
                      </tr>
                      <tr>
                        <td><span className="fp-role-pill fp-role-estimator">报价 / 接单员 (estimator)</span></td>
                        <td>✓ 允许</td>
                        <td>✓ 允许</td>
                        <td>仅检视与下载 / ✗ 不可改排产</td>
                        <td>AI 报价可回填 / ✗ 成员 403</td>
                      </tr>
                      <tr>
                        <td><span className="fp-role-pill fp-role-production">生产 / 拆单员 (production)</span></td>
                        <td>✓ 允许</td>
                        <td>✗ 403 拒绝</td>
                        <td>✓ 完整 MES 与唛头打印</td>
                        <td>AI 审单/套料可用 / ✗ 报价与成员 403</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              {!permissions.canManageMembers ? (
                <section className="fp2-panel fp-rbac-notice" data-testid="rbac-team-readonly">
                  <h3>当前角色为「{FACTORY_ROLE_LABELS[member.role]}」</h3>
                  <p className="small">
                    成员账号创建、角色分配、停用与移除仅限「厂长 / 管理员（owner）」操作。如需调整权限，请联系本厂厂长。
                  </p>
                </section>
              ) : (
                <>
                  <section className="fp2-panel">
                    <div className="fp2-panel-head">
                      <h3>本厂成员列表（{members.length} 人）</h3>
                      <div className="row-gap">
                        {isDemoProtected && <span className="chip warn">演示工厂只读保护</span>}
                        <span className="fp2-muted-xs">系统自动防止停用或移除最后一位在职厂长</span>
                      </div>
                    </div>

                    {isDemoProtected && (
                      <div className="fp-rbac-notice" role="status" data-testid="demo-team-readonly">
                        <b>演示工厂只读保护：</b>演示工厂的成员列表、角色与启停状态已锁定只读，防止公共演示环境被误删或停用（如需体验完整成员管理权限，请退出后注册独立新厂账号）。
                      </div>
                    )}

                    {teamFeedback && (
                      <p className={`login-alert ${teamFeedback.type === "error" ? "error" : "info"}`} role="status">
                        {teamFeedback.text}
                      </p>
                    )}

                    {createdCreds && (
                      <div className="fp-creds-banner" role="status" data-testid="created-member-creds">
                        <b>新成员初始登录凭证（请安全交付给同事）：</b>
                        <span>账号：<code>{createdCreds.username}</code></span>
                        <span>初始密码：<code>{createdCreds.password}</code></span>
                      </div>
                    )}

                    <div className="fp-table-scroll">
                      <table className="ex-table">
                        <thead>
                          <tr>
                            <th>姓名 / 登录账号</th>
                            <th>岗位</th>
                            <th>角色权限</th>
                            <th>状态</th>
                            <th className="num">操作</th>
                          </tr>
                        </thead>
                        <tbody>
                          {members.map((m) => (
                            <tr key={m.id} data-testid={`member-row-${m.username}`}>
                              <td>
                                <b>{m.displayName}</b>
                                <div className="muted tiny"><code>{m.username}</code></div>
                              </td>
                              <td>{m.title}</td>
                              <td>
                                <select
                                  value={m.role}
                                  disabled={teamBusy || isDemoProtected}
                                  aria-label={`${m.displayName} 角色`}
                                  onChange={(e) => void handlePatchMember(m.id, { role: e.target.value as FactoryRole })}
                                >
                                  <option value="owner">厂长 / 管理员 (owner)</option>
                                  <option value="estimator">报价 / 接单员 (estimator)</option>
                                  <option value="production">生产 / 拆单员 (production)</option>
                                </select>
                              </td>
                              <td>
                                <span className={`chip ${m.status === "active" ? "ok" : "risk"}`}>
                                  {m.status === "active" ? "在职" : "已停用"}
                                </span>
                              </td>
                              <td className="num">
                                <div className="row-gap" style={{ justifyContent: "flex-end" }}>
                                  <button
                                    type="button"
                                    className="btn-pill ghost small"
                                    disabled={teamBusy || isDemoProtected}
                                    onClick={() =>
                                      void handlePatchMember(m.id, {
                                        status: m.status === "active" ? "disabled" : "active",
                                      })
                                    }
                                  >
                                    {m.status === "active" ? "停用" : "启用"}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-pill ghost small"
                                    disabled={teamBusy || isDemoProtected}
                                    onClick={() => void handleDeleteMember(m.id)}
                                  >
                                    移除
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="fp2-panel">
                    <div className="fp2-panel-head">
                      <h3>新增本厂成员账号</h3>
                      {isDemoProtected && <span className="chip warn">演示工厂只读保护</span>}
                    </div>
                    <form className="fp-member-form" onSubmit={(e) => void handleAddMember(e)}>
                      <div className="fp-grid-3">
                        <label className="field">
                          <span>登录账号（必填）</span>
                          <input
                            required
                            disabled={isDemoProtected}
                            minLength={3}
                            maxLength={32}
                            value={newUsername}
                            onChange={(e) => setNewUsername(e.target.value)}
                            placeholder="如：foshan_qc_01"
                            name="memberUsername"
                          />
                        </label>
                        <label className="field">
                          <span>姓名 / 称呼</span>
                          <input
                            disabled={isDemoProtected}
                            maxLength={40}
                            value={newDisplayName}
                            onChange={(e) => setNewDisplayName(e.target.value)}
                            placeholder="如：质检员·李工"
                            name="memberDisplayName"
                          />
                        </label>
                        <label className="field">
                          <span>角色权限</span>
                          <select disabled={isDemoProtected} value={newRole} onChange={(e) => setNewRole(e.target.value as FactoryRole)} name="memberRole">
                            <option value="estimator">报价 / 接单员 (estimator)</option>
                            <option value="production">生产 / 拆单员 (production)</option>
                            <option value="owner">厂长 / 管理员 (owner)</option>
                          </select>
                        </label>
                        <label className="field">
                          <span>初始密码（留空则自动生成）</span>
                          <input
                            disabled={isDemoProtected}
                            type="text"
                            maxLength={128}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="至少 6 位，留空自动生成"
                            name="memberPassword"
                          />
                        </label>
                        <label className="field">
                          <span>岗位职称（可选）</span>
                          <input
                            disabled={isDemoProtected}
                            maxLength={40}
                            value={newTitle}
                            onChange={(e) => setNewTitle(e.target.value)}
                            placeholder="如：海外报价专员"
                            name="memberTitle"
                          />
                        </label>
                      </div>
                      <div>
                        <button type="submit" className="fp2-btn primary" disabled={teamBusy || isDemoProtected}>
                          {teamBusy ? "创建中…" : "+ 创建成员账号"}
                        </button>
                      </div>
                    </form>
                  </section>
                </>
              )}
            </div>
          )}

          {/* ==============================================================
           * TAB 5: FACTORY PROFILE & REVIEWS
           * ============================================================ */}
          {tab === "profile" && (
            <div className="fp2-stack" data-testid="fp-panel-profile">
              <section className="fp2-panel">
                <div className="fp2-panel-head">
                  <h3>工厂档案与产能配置</h3>
                  {isDemoProtected ? (
                    <span className="chip warn">演示工厂只读保护</span>
                  ) : (
                    !permissions.canEditProfile && <span className="chip plain">仅厂长 / 管理员可编辑</span>
                  )}
                </div>

                {isDemoProtected ? (
                  <div className="fp-rbac-notice" role="status" data-testid="demo-profile-readonly">
                    <b>演示工厂只读保护：</b>演示工厂基础资料与口岸配置不可修改（如需体验完整管理权限请退出后新建独立工厂账号）。
                  </div>
                ) : (
                  !permissions.canEditProfile && (
                    <div className="fp-rbac-notice" role="status" data-testid="rbac-profile-readonly">
                      <b>只读档案：</b>当前角色「{FACTORY_ROLE_LABELS[member.role]}」仅可查阅本厂档案参数；修改工厂产能与出口口岸配置需由「厂长 / 管理员（owner）」操作。
                    </div>
                  )
                )}

                <form className="fp-profile-form" onSubmit={(e) => void handleSaveProfile(e)}>
                  <div className="fp-grid-2">
                    <label className="field">
                      <span>工厂全称</span>
                      <input required disabled={!canEditProfileEffective} value={profName} onChange={(e) => setProfName(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>产业带所在城市</span>
                      <input disabled={!canEditProfileEffective} value={profCity} onChange={(e) => setProfCity(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>标准排产交期（天）</span>
                      <input type="number" min={3} max={120} disabled={!canEditProfileEffective} value={profLeadDays} onChange={(e) => setProfLeadDays(e.target.value)} />
                    </label>
                    <label className="field">
                      <span>出口定制起订金额 MOQ（元）</span>
                      <input type="number" min={500} step="500" disabled={!canEditProfileEffective} value={profMoq} onChange={(e) => setProfMoq(e.target.value)} />
                    </label>
                  </div>

                  <label className="field">
                    <span>核心工艺与板材专长（以中文逗号分隔）</span>
                    <input disabled={!canEditProfileEffective} value={profSpecialties} onChange={(e) => setProfSpecialties(e.target.value)} />
                  </label>

                  <div className="field">
                    <span>支持目的国 / 配送区域</span>
                    <div className="fp-port-grid">
                      {PORT_OPTIONS.map((p) => {
                        const checked = profPorts.includes(p.code);
                        return (
                          <label key={p.code} className={`fp-port-chip ${checked ? "on" : ""}`}>
                            <input
                              type="checkbox"
                              disabled={!canEditProfileEffective}
                              checked={checked}
                              onChange={(e) =>
                                setProfPorts((cur) =>
                                  e.target.checked ? [...cur, p.code] : cur.filter((x) => x !== p.code),
                                )
                              }
                            />
                            <span>{p.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="field" data-testid="profile-eco-certs">
                    <span>环保与安全工艺资质认证（可多选，用于对齐母婴/宠物/出口标准）</span>
                    <div className="fp-port-grid">
                      {FACTORY_ECO_CERT_OPTIONS.map((cert) => {
                        const checked = profCerts.includes(cert);
                        return (
                          <label key={cert} className={`fp-port-chip ${checked ? "on" : ""}`}>
                            <input
                              type="checkbox"
                              disabled={!canEditProfileEffective}
                              checked={checked}
                              onChange={(e) =>
                                setProfCerts((cur) =>
                                  e.target.checked ? [...cur, cert] : cur.filter((x) => x !== cert),
                                )
                              }
                            />
                            <span>{cert}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="field" data-testid="profile-catalog-keys">
                    <span>承接询价目录类目（多 catalog_keys 路由映射）</span>
                    <div className="fp-port-grid">
                      {CATALOG_KEY_OPTIONS.map((opt) => {
                        const checked = profCatalogKeys.includes(opt.key);
                        return (
                          <label key={opt.key} className={`fp-port-chip ${checked ? "on" : ""}`}>
                            <input
                              type="checkbox"
                              disabled={!canEditProfileEffective}
                              checked={checked}
                              onChange={(e) =>
                                setProfCatalogKeys((cur) =>
                                  e.target.checked ? [...cur, opt.key] : cur.filter((x) => x !== opt.key),
                                )
                              }
                            />
                            <span>{opt.category} · {opt.key}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {profFeedback && (
                    <p className={`login-alert ${profFeedback.type === "error" ? "error" : "info"}`} role="status">
                      {profFeedback.text}
                    </p>
                  )}

                  {canEditProfileEffective && (
                    <div>
                      <button type="submit" className="fp2-btn primary" disabled={profBusy}>
                        {profBusy ? "保存中…" : "保存工厂档案"}
                      </button>
                    </div>
                  )}
                </form>
              </section>

              <div className="fp-grid-2">
                <section className="fp2-panel">
                  <h3>匿名业主口碑汇总</h3>
                  {desk.reviews && desk.reviews.count > 0 ? (
                    <>
                      <p className="small">
                        综合评分 <b>★ {desk.reviews.avg}</b>（基于 {desk.reviews.count} 条已采用报价业主匿名评价）
                      </p>
                      <div className="chip-row">
                        {desk.reviews.tags.map((t) => (
                          <span key={t.tag} className="chip ok">
                            {T[TAG_KEY[t.tag]]["zh-Hans"]} × {t.n}
                          </span>
                        ))}
                      </div>
                      {desk.reviews.comments.length > 0 && (
                        <ul className="fd-comments">
                          {desk.reviews.comments.map((c, i) => (
                            <li key={i}>★{c.rating} · {c.text}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  ) : (
                    <p className="muted small">暂无匿名业主评价。完成海外订单交付后，业主可在验收页提交脱敏评价。</p>
                  )}
                </section>

                <section className="fp2-panel fp-privacy-card">
                  <h3>跨境最小信息隔离保障</h3>
                  <p className="muted small">
                    看山家装严格执行 B2B 跨境合规与业主隐私脱敏协议，工厂工作台、AI 副驾与导出文件仅包含生产履约必需参数：
                  </p>
                  <div className="fp-privacy-cols">
                    <div>
                      <small className="fp-priv-label ok">本工作台可见</small>
                      <ul>
                        {desk.privacyShield.visibleScope.map((x) => <li key={x}>{x}</li>)}
                      </ul>
                    </div>
                    <div>
                      <small className="fp-priv-label risk">平台强制屏蔽</small>
                      <ul>
                        {desk.privacyShield.hiddenFields.map((x) => <li key={x}>{x}</li>)}
                      </ul>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Zhihu Factory Export Case Study Draft Modal */}
      <ZhihuDraftModal
        open={factoryDraftOpen}
        onClose={() => setFactoryDraftOpen(false)}
        initialMarkdown={factoryDraft.markdown}
        title={factoryDraft.title}
        mode="factory"
        tags={factoryDraft.tags}
        auditNote={factoryDraft.auditNote}
        lang="zh-Hans"
      />

      {/* Dockable / Floating Foshan Factory AI Copilot */}
      <FactoryAiCopilot
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        contextTarget={aiContextTarget}
        permissions={permissions}
        role={member.role}
        roleLabel={FACTORY_ROLE_LABELS[member.role]}
        pendingTrigger={aiPending}
        onPendingHandled={() => setAiPending(null)}
        onApplyTieredQuote={handleApplyAiTieredQuote}
      />
    </div>
  );
}
