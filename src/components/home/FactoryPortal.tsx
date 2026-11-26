"use client";

// Modern Kujiale / Coohom Pure-White Tech B2B Foshan Factory Portal (/factory)
// Full RBAC (owner / estimator / production), inline RFQ & tiered group quoting,
// 6-stage production fulfillment with audit trail, anonymized CNC cutlist CSV,
// team member CRUD, factory capability profile, and cross-border PII isolation shield.
import { useMemo, useState, type FormEvent } from "react";
import type { AuthUser } from "@/lib/auth";
import type {
  FactoryMemberRecord,
  FactoryOrderPublic,
  FactoryOrderStage,
  FactoryRole,
  FactorySession,
} from "@/lib/factoryAuth";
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
import { Kanshan } from "./Kanshan";
import { T } from "./i18n";
import { Brand } from "./ui";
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

type PortalTab = "rfqs" | "orders" | "team" | "profile";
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
    name: "陈志明",
    desc: "全权限：询价/拼单报价、排产推进、成员管理、工厂档案",
    badge: "owner",
  },
  {
    username: "foshan_quote",
    roleLabel: "报价 / 接单员",
    name: "林晓燕",
    desc: "专注核价：可报单/报阶梯价/下载清单，不可改排产与成员",
    badge: "estimator",
  },
  {
    username: "foshan_prod",
    roleLabel: "生产 / 拆单员",
    name: "黄师傅",
    desc: "专注车间：可下载开料单、推进 6 阶段排产，不可报价与管成员",
    badge: "production",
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

/* ---------- Inline RFQ Quick Quote Drawer ---------- */
function InlineRfqQuoteForm({
  rfq,
  template,
  onSubmitted,
  onCancel,
}: {
  rfq: InboxRfq;
  template: AuthenticatedFactoryDeskPayload["template"];
  onSubmitted: () => Promise<void>;
  onCancel: () => void;
}) {
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(rfq.lines.map((l) => [l.id, String(l.target)])),
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(rfq.quote?.taxMode ?? template?.taxMode ?? "ex_tax");
  const [cratingCny, setCratingCny] = useState("480");
  const [deliveryCny, setDeliveryCny] = useState("260");
  const [customCny, setCustomCny] = useState("0");
  const [leadDays, setLeadDays] = useState(String(rfq.quote?.leadDays ?? rfq.leadDays));
  const [deposit, setDeposit] = useState(String(template?.deposit ?? 30));
  const [validDays, setValidDays] = useState(String(template?.validDays ?? 20));
  const [packaging, setPackaging] = useState(
    template?.packaging ?? "五层瓦楞纸箱 + 珍珠棉护角 + ISPM-15 免熏蒸夹板木架",
  );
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
          notes,
          saveTemplate,
          allowRevision,
        }),
      });
      const j = await res.json().catch(() => ({}));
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
          {rfq.lines.map((l) => (
            <tr key={l.id}>
              <td data-label="款式与规格">
                <span className="fr-item">
                  <span className="swatch" style={{ background: l.color }} />
                  <span>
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
        <label className="field"><span>打木架 / 加固费（元）</span><input type="number" min={0} value={cratingCny} onChange={(e) => setCratingCny(e.target.value)} /></label>
        <label className="field"><span>送集货仓短驳费（元）</span><input type="number" min={0} value={deliveryCny} onChange={(e) => setDeliveryCny(e.target.value)} /></label>
        <label className="field"><span>改尺 / 认证附加费（元）</span><input type="number" min={0} value={customCny} onChange={(e) => setCustomCny(e.target.value)} /></label>
        <label className="field"><span>生产交期（天）</span><input type="number" min={1} value={leadDays} onChange={(e) => setLeadDays(e.target.value)} /></label>
        <label className="field"><span>定金比例（%）</span><input type="number" min={0} max={100} value={deposit} onChange={(e) => setDeposit(e.target.value)} /></label>
        <label className="field"><span>报价有效期（天）</span><input type="number" min={1} value={validDays} onChange={(e) => setValidDays(e.target.value)} /></label>
      </div>

      <label className="field"><span>出口包装方案</span><input value={packaging} onChange={(e) => setPackaging(e.target.value)} maxLength={240} /></label>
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
  onSaved,
  onCancel,
}: {
  group: FactoryGroup;
  onSaved: (quote: GroupFactoryQuote, evaluation: GroupQuoteEval) => void;
  onCancel: () => void;
}) {
  const existing = group.quote;
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      group.lines.map((l) => {
        const hit = existing?.lines.find((x) => x.itemId === l.id);
        return [l.id, hit ? String(hit.baseUnitCny) : String(l.target)];
      }),
    ),
  );
  const [tiers, setTiers] = useState<GroupTier[]>(() =>
    existing?.tiers.length ? existing.tiers.map((t) => ({ ...t })) : DEFAULT_TIERS(group.households),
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
        <b>拼单阶梯报价（{group.estate} · 当前 {group.households} 户，合并 {group.qty} 件）</b>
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
              <input type="checkbox" checked={!!t.freeDelivery} onChange={(e) => updateTier(idx, { freeDelivery: e.target.checked })} /> 免送仓费
            </label>
            <label className="gq-chk">
              <input type="checkbox" checked={!!t.freeCrating} onChange={(e) => updateTier(idx, { freeCrating: e.target.checked })} /> 免木架费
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
        <span>确认按户分开包装、每箱外箱贴匿名户号唛头（A / B / C…），装箱单按户分列</span>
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

/* ---------- Main Authenticated Factory Portal ---------- */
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
  const [session, setSession] = useState<FactorySession | null>(initialSession);
  const [desk, setDesk] = useState<AuthenticatedFactoryDeskPayload | null>(initialDesk);
  const [members, setMembers] = useState<FactoryMemberRecord[]>(initialMembers);
  const [tab, setTab] = useState<PortalTab>("rfqs");

  // Gate quick-login state
  const [gateBusy, setGateBusy] = useState<string | null>(null);
  const [gateError, setGateError] = useState("");

  // RFQ & Group filter state
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [destFilter, setDestFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [copiedNo, setCopiedNo] = useState("");
  const [quotingRfq, setQuotingRfq] = useState<string | null>(null);
  const [editingGroup, setEditingGroup] = useState<string | null>(null);

  // Orders stage update state
  const [orderNotes, setOrderNotes] = useState<Record<string, string>>({});
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);
  const [orderMessage, setOrderMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [factoryDraftOpen, setFactoryDraftOpen] = useState(false);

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
  const [profPorts, setProfPorts] = useState<string[]>(initialSession?.factory.supportedPorts ?? ["SG"]);
  const [profBusy, setProfBusy] = useState(false);
  const [profFeedback, setProfFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  async function refreshDesk() {
    const res = await fetch("/api/factory/desk", { cache: "no-store" });
    if (!res.ok) return;
    const j = (await res.json()) as { session: FactorySession; desk: AuthenticatedFactoryDeskPayload };
    setSession(j.session);
    setDesk(j.desk);
  }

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

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    location.href = "/login?tab=factory";
  }

  // Filter RFQs
  const rfqs = useMemo(() => desk?.rfqs ?? [], [desk]);
  const groups = useMemo(() => desk?.groups ?? [], [desk]);
  const orders = useMemo(() => desk?.orders ?? [], [desk]);

  const dests = useMemo(() => [...new Set(rfqs.map((r) => r.dest))], [rfqs]);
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
      if (destFilter !== "all" && r.dest !== destFilter) return false;
      if (q) {
        const hay = `${r.no} ${r.dest} ${r.estate ?? ""} ${r.lines.map((l) => `${l.id} ${l.nameCN}`).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rfqs, statusFilter, destFilter, query]);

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

  async function advanceOrder(order: FactoryOrderPublic, toStage: FactoryOrderStage) {
    setOrderBusyId(order.id);
    setOrderMessage(null);
    try {
      const note = orderNotes[order.id] ?? "";
      const res = await fetch(`/api/factory/orders/${encodeURIComponent(order.id)}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: toStage, note }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      setDesk((prev) =>
        prev
          ? {
              ...prev,
              orders: prev.orders.map((o) => (o.id === order.id ? (j.order as FactoryOrderPublic) : o)),
            }
          : prev,
      );
      setOrderNotes((m) => ({ ...m, [order.id]: "" }));
      setOrderMessage({
        type: "ok",
        text: `订单「${order.title}」已更新至「${FACTORY_ORDER_STAGE_LABELS[toStage]}」并记入车间审计日志。`,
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
          supportedPorts: profPorts,
        }),
      });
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
      <div className="fp-page">
        <header className="fp-topbar">
          <div className="fp-topbar-inner">
            <div className="fp-brand-group">
              <Brand label="看山家装" />
              <div>
                <b>看山家装 · 佛山合作工厂工作台</b>
                <span className="muted tiny">B2B 实名认证 · 三角色权限隔离 · 跨境隐私脱敏</span>
              </div>
            </div>
            <div className="fp-top-actions">
              <a className="btn-pill ghost small" href="/">返回业主首页</a>
              <a className="btn-pill primary small" href="/login?tab=factory">工厂登录 / 注册</a>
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
                  跨境最小信息隔离 · 仅授权工厂可访问
                </span>
                <h1>请登录佛山合作工厂账号</h1>
                <p className="muted small">
                  旧版无鉴权链接已全面停用。合作工厂需通过实名账号登录工作台，按「厂长 / 报价员 / 生产拆单员」分权协同处理海外询价、同楼盘拼单与排产开料。
                </p>
              </div>
            </div>

            {signedInUser && (
              <div className="login-alert info" role="status">
                当前已登录业主账号 <b>{signedInUser.displayName}</b>（<code>{signedInUser.username}</code>），该账号未绑定合作工厂。可点击下方切换或体验佛山工厂演示角色。
              </div>
            )}

            <div className="fp-gate-cta-row">
              <a className="btn-pill primary large" href="/login?tab=factory">
                前往工厂登录 / 新厂入驻注册 →
              </a>
              <a className="btn-pill ghost large" href="/">
                返回看山家装首页
              </a>
            </div>

            <div className="fp-judge-box">
              <div className="row-between">
                <b>评委 / 体验一键登录（佛山南海·木语整屋定制厂）</b>
                <span className="muted tiny">默认演示密码：<code>Foshan2026!</code></span>
              </div>
              <div className="fp-judge-grid">
                {DEMO_ROLES.map((r) => (
                  <button
                    key={r.username}
                    type="button"
                    className="fp-judge-card"
                    disabled={gateBusy !== null}
                    data-testid={`gate-demo-${r.badge}`}
                    onClick={() => void quickJudgeLogin(r.username)}
                  >
                    <div className="row-between">
                      <span className={`fp-role-pill ${ROLE_BADGE_CLASS[r.badge]}`}>{r.roleLabel}</span>
                      <code className="tiny muted">{r.username}</code>
                    </div>
                    <b>{r.name}</b>
                    <p className="muted tiny">{r.desc}</p>
                    <span className="fp-judge-action">
                      {gateBusy === r.username ? "正在登录工作台…" : "一键以该角色进入 →"}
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

  /* ---------- Authenticated Factory Portal ---------- */
  const { factory, member, permissions, user } = session;
  const activeOrdersCount = orders.filter((o) => o.stage !== "shipped").length;

  return (
    <div className="fp-page">
      {/* Top Bar */}
      <header className="fp-topbar">
        <div className="fp-topbar-inner">
          <div className="fp-brand-group">
            <Brand label="看山家装" />
            <div className="fp-factory-title-block">
              <div className="fp-title-row">
                <h1 data-testid="factory-portal-name">{factory.name}</h1>
                <span className="fp-city-pill">{factory.city}</span>
              </div>
              <div className="fp-meta-row">
                <span className={`fp-role-pill ${ROLE_BADGE_CLASS[member.role]}`} data-testid="factory-role-pill">
                  {FACTORY_ROLE_LABELS[member.role]}
                </span>
                <span className="small muted">{user.displayName}（<code>{user.username}</code>）</span>
                <span className="fp-shield-badge" data-testid="privacy-shield-badge">
                  <span className="fp-shield-dot" aria-hidden="true" />
                  {desk.privacyShield.label}
                </span>
              </div>
            </div>
          </div>

          <div className="fp-top-actions">
            <a className="btn-pill ghost small" href="/">看山首页</a>
            <button type="button" className="btn-pill ghost small" onClick={() => void handleLogout()}>
              退出登录
            </button>
          </div>
        </div>
      </header>

      <main className="fp-main">
        {/* KPI Strip */}
        <section className="fp-kpis" aria-label="核心经营指标">
          <div className="fp-kpi-card">
            <small>待回价询价单</small>
            <b>{desk.stats.new}</b>
            <span>目标货值 {yuan(desk.stats.openTargetCny)}</span>
          </div>
          <div className="fp-kpi-card">
            <small>进行中排产订单</small>
            <b>{activeOrdersCount}</b>
            <span>共 {orders.length} 笔履约单</span>
          </div>
          <div className="fp-kpi-card">
            <small>同楼盘拼单池</small>
            <b>{groups.length}</b>
            <span>{groups.reduce((s, g) => s + g.households, 0)} 户海外邻居拼团</span>
          </div>
          <div className="fp-kpi-card">
            <small>询价总货值（目标价）</small>
            <b>{yuan(desk.stats.targetCny)}</b>
            <span>已采用 {desk.stats.accepted} 单 · 共 {desk.stats.items} 件</span>
          </div>
          <div className="fp-kpi-card">
            <small>覆盖出口目的地</small>
            <b className="fp-kpi-dests">
              {desk.stats.dests.length
                ? desk.stats.dests.map((d) => `${d.dest} ${d.n}`).join(" · ")
                : factory.supportedPorts.join(" · ")}
            </b>
            <span>标准交期 {factory.leadDays} 天 · MOQ {yuan(factory.moqCny)}</span>
          </div>
        </section>

        {/* Primary 4-Tab Navigation */}
        <nav className="fp-tabs" role="tablist" aria-label="工厂工作台模块">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "rfqs"}
            data-testid="fp-tab-rfqs"
            className={tab === "rfqs" ? "on" : ""}
            onClick={() => setTab("rfqs")}
          >
            询价与拼单 <em>{rfqs.length + groups.length}</em>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "orders"}
            data-testid="fp-tab-orders"
            className={tab === "orders" ? "on" : ""}
            onClick={() => setTab("orders")}
          >
            排产与交付 <em>{orders.length}</em>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "team"}
            data-testid="fp-tab-team"
            className={tab === "team" ? "on" : ""}
            onClick={() => setTab("team")}
          >
            成员与权限 <em>{permissions.canManageMembers ? members.length : "RBAC"}</em>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "profile"}
            data-testid="fp-tab-profile"
            className={tab === "profile" ? "on" : ""}
            onClick={() => setTab("profile")}
          >
            工厂档案
          </button>
        </nav>

        {/* TAB 1: RFQs & Estate Group Orders */}
        {tab === "rfqs" && (
          <div className="fp-section-stack" data-testid="fp-panel-rfqs">
            {/* Brief */}
            <section className="fd-brief" aria-label="看山师傅提醒">
              <Kanshan mood="idle" size={40} className="fd-brief-avatar" />
              <div>
                <b>看山师傅今日待办</b>
                {desk.brief.map((s, i) => <p key={i}>{s}</p>)}
              </div>
            </section>

            {!permissions.canQuote && (
              <div className="fp-rbac-notice" role="status" data-testid="rbac-quote-readonly">
                <b>只读模式（{FACTORY_ROLE_LABELS[member.role]}）：</b>
                你可以查看海外询价单的尺寸、材质、工艺与安全认证要求以便提前拆单评估；提交/修改报价与拼单阶梯价仅限「报价 / 接单员」与「厂长 / 管理员」操作。
              </div>
            )}

            <div className="row-between fp-sec-head">
              <h2>海外询价单（RFQs）</h2>
              {rfqs.length > 0 && (
                <button type="button" className="btn-pill ghost small" onClick={exportRfqCsv}>
                  导出 CSV（{filteredRfqs.length} 单）
                </button>
              )}
            </div>

            {rfqs.length > 0 && (
              <div className="fd-filters" role="region" aria-label="筛选询价单">
                <div className="fd-tabs" role="tablist">
                  {(
                    [
                      ["all", "全部", rfqCounts.all],
                      ["new", "待回价", rfqCounts.new],
                      ["quoted", "已回价", rfqCounts.quoted],
                      ["accepted", "已采用", rfqCounts.accepted],
                      ["urgent", "交期急", rfqCounts.urgent],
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
                <div className="fd-filter-inputs">
                  {dests.length > 1 && (
                    <select value={destFilter} onChange={(e) => setDestFilter(e.target.value)} aria-label="按目的地筛选">
                      <option value="all">全部目的地</option>
                      {dests.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  )}
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜单号 / 楼盘 / 型号 / 品名"
                    aria-label="搜索询价单"
                  />
                </div>
              </div>
            )}

            {rfqs.length === 0 ? (
              <div className="fp-empty-card">
                <p className="muted">本厂暂未收到海外询价单。海外业主在看山家装生成含贵厂款式的询价单后将自动送达此处。</p>
              </div>
            ) : filteredRfqs.length === 0 ? (
              <div className="fp-empty-card">
                <p className="muted">当前筛选条件下没有匹配的询价单。</p>
              </div>
            ) : (
              <div className="fd-list">
                {filteredRfqs.map((r) => {
                  const isQuoting = quotingRfq === r.no;
                  return (
                    <article key={r.token} className={`fd-rfq ${r.status}`}>
                      <div className="fd-rfq-head">
                        <div>
                          <b>{r.no}</b>{" "}
                          <span className={`chip ${STATUS_META[r.status][1]}`}>{STATUS_META[r.status][0]}</span>
                          {r.quote?.revision && r.quote.revision > 1 && <span className="chip plain">修订 v{r.quote.revision}</span>}
                          {r.quote?.needsReconfirm && <span className="chip warn">待业主重新确认</span>}
                          {r.diff && <span className="chip risk">{r.diff.removedOrder ? "方案已移除" : "需求有变动"}</span>}
                          <div className="muted small">送往{r.dest}{r.estate ? ` · ${r.estate}` : ""} · {fmtDate(r.issuedAt)} 发出</div>
                        </div>
                        <div className="row-gap">
                          <button type="button" className="btn-pill ghost small" onClick={() => void copyWorkshop(r)}>
                            {copiedNo === r.no ? "已复制车间单 ✓" : "复制车间核价单"}
                          </button>
                          {permissions.canQuote ? (
                            <button
                              type="button"
                              className={`btn-pill ${r.status === "new" ? "primary" : "ghost"} small`}
                              onClick={() => setQuotingRfq(isQuoting ? null : r.no)}
                            >
                              {isQuoting ? "收起报价单" : r.status === "new" ? "在线报价" : "修改 / 修订报价"}
                            </button>
                          ) : (
                            <span className="chip plain">仅报价员 / 厂长可回价</span>
                          )}
                        </div>
                      </div>

                      {r.diff && (
                        <div className="fd-diff-note">
                          <b>{r.diff.removedOrder ? "业主已将贵厂款式从方案移除：" : "业主发单后调整了需求："}</b>
                          {r.diff.changes
                            .map((c) =>
                              c.kind === "added"
                                ? `新增 ${c.nameCN}×${c.newQty}`
                                : c.kind === "removed"
                                ? `移除 ${c.nameCN}×${c.oldQty}`
                                : `${c.nameCN} ${c.oldQty}→${c.newQty} 件`,
                            )
                            .join("；")}
                        </div>
                      )}

                      <dl className="fd-meta">
                        <div><dt>件数</dt><dd>{r.qty} 件 · {r.lines.length} 款</dd></div>
                        <div><dt>目标货值</dt><dd>{yuan(r.targetCny)}</dd></div>
                        <div><dt>要求交期</dt><dd>{r.leadDays} 天内出货</dd></div>
                        <div><dt>最晚交到集货仓</dt><dd className={r.urgency === "late" ? "risk" : r.urgency === "tight" ? "warn" : ""}>{r.latestWarehouse ?? "业主未定入住日"}</dd></div>
                      </dl>

                      {r.tags.length > 0 && (
                        <div className="chip-row">
                          {r.tags.map((t) => (
                            <span key={t} className={`chip ${/加急|两周内/.test(t) ? "risk" : /认证|STURDY|CPC/.test(t) ? "warn" : "plain"}`}>
                              {t}
                            </span>
                          ))}
                        </div>
                      )}

                      {r.quote && (
                        <p className="muted small fd-quoted">
                          已报 <b>{yuan(r.quote.totalCny)}</b>
                          {r.quote.extrasTotal ? `（含附加费 ${yuan(r.quote.extrasTotal)}）` : ""}
                          {r.quote.taxMode ? ` · ${r.quote.taxMode === "vat13" ? "含13%专票" : "出厂未税"}` : ""}
                          {r.quote.leadDays ? ` · 交期 ${r.quote.leadDays} 天` : ""} · {fmtDate(r.quote.at)}
                        </p>
                      )}

                      {isQuoting && permissions.canQuote && (
                        <InlineRfqQuoteForm
                          rfq={r}
                          template={desk.template}
                          onCancel={() => setQuotingRfq(null)}
                          onSubmitted={async () => {
                            await refreshDesk();
                            setQuotingRfq(null);
                          }}
                        />
                      )}

                      <details>
                        <summary>明细与单品工艺要求（{r.lines.length} 款）</summary>
                        <table className="ex-table">
                          <thead>
                            <tr><th>款式与工艺要求</th><th>规格 cm</th><th>材质</th><th className="num">数量</th><th className="num">目标价</th></tr>
                          </thead>
                          <tbody>
                            {r.lines.map((l) => (
                              <tr key={l.id}>
                                <td>
                                  <div className="fr-item">
                                    <span className="swatch" style={{ background: l.color }} title={`色号 ${l.color}`} />
                                    <div>
                                      <b>{l.nameCN}</b> <span className="muted tiny">{l.id}</span>
                                      {l.specs.length > 0 && (
                                        <div className="chip-row fr-specs">
                                          {l.specs.map((sp) => (
                                            <span key={sp} className={`chip ${/带电|STURDY|CPC|易碎|建议改/.test(sp) ? "warn" : "plain"}`}>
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
                  );
                })}
              </div>
            )}

            {/* Estate Group Orders */}
            {groups.length > 0 && (
              <section className="fp-sub-section">
                <h2>同楼盘拼单 · 阶梯回价池</h2>
                <p className="muted small">
                  同楼盘 ≥2 户合并下订、统一走柜。提交满户阶梯价后，优惠门槛将实时同步至业主侧楼盘社群页，不含任何工厂内部凭证或业主隐私。
                </p>
                <div className="fd-list">
                  {groups.map((g) => {
                    const ev = g.eval;
                    const openEditor = editingGroup === g.id;
                    return (
                      <article key={g.id} className={`fd-rfq ${ev ? "accepted" : ""}`}>
                        <div className="fd-rfq-head">
                          <div>
                            <b>{g.estate}</b>{" "}
                            <span className={`chip ${g.status === "open" ? "ok" : "plain"}`}>{g.status === "open" ? "拼单中" : "已截单"}</span>
                            {ev ? <span className="chip ok">已报阶梯价</span> : <span className="chip warn">待报阶梯价</span>}
                            <div className="muted small">送往{g.dest} · {g.households} 户 · {g.cutoff} 截单 · 合并 {g.qty} 件 · 目标货值 {yuan(g.targetCny)}</div>
                          </div>
                          {permissions.canQuote ? (
                            <button
                              type="button"
                              className={`btn-pill ${ev ? "ghost" : "primary"} small`}
                              onClick={() => setEditingGroup(openEditor ? null : g.id)}
                            >
                              {openEditor ? "收起表单" : ev ? "修改阶梯价" : "报拼单阶梯价"}
                            </button>
                          ) : (
                            <span className="chip plain">仅报价员 / 厂长可编辑阶梯价</span>
                          )}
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

            {/* Overseas Demand Insights */}
            {rfqs.length > 0 && (
              <section className="fp-sub-section">
                <h2>海外需求洞察</h2>
                <div className="fd-insights">
                  <div>
                    <h3>热门款</h3>
                    <ol>
                      {desk.insights.topItems.map((x) => (
                        <li key={x.id}>{x.nameCN}<span className="muted"> · {x.qty} 件 / {x.rfqs} 单</span></li>
                      ))}
                    </ol>
                  </div>
                  <div>
                    <h3>风格偏好</h3>
                    {desk.insights.styles.map((s) => (
                      <div key={s.style} className="fd-bar">
                        <span>{s.style}</span>
                        <i style={{ width: `${Math.max(4, s.share)}%` }} />
                        <small>{s.share}%</small>
                      </div>
                    ))}
                  </div>
                  <div>
                    <h3>海外家庭特征</h3>
                    {desk.insights.families.length ? (
                      <ul>
                        {desk.insights.families.map((f) => (
                          <li key={f.label}>{f.label}<span className="muted"> · {f.n} 单</span></li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted small">暂未填写家庭特征标签。</p>
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 2: Production Orders & Fulfillment */}
        {tab === "orders" && (
          <div className="fp-section-stack" data-testid="fp-panel-orders">
            <div className="row-between fp-sec-head">
              <div>
                <h2>排产与交付中心（多单履约）</h2>
                <p className="muted small">
                  全流程 6 阶段可视化追踪，所有节点推进均记录操作人审计日志；支持一键下载脱敏 CNC 佛山开料清单 CSV。
                </p>
              </div>
              <button
                type="button"
                className="btn-pill ghost small"
                data-testid="factory-zhihu-draft-btn"
                onClick={() => setFactoryDraftOpen(true)}
              >
                生成知乎出海复盘草稿
              </button>
            </div>
            {(() => {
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
                  stageLabel: FACTORY_ORDER_STAGE_LABELS[ord.stage],
                  boardCount: ord.cutlistSummary.boardCount,
                  utilizationPct: ord.cutlistSummary.utilizationPct,
                  etaDays: ord.etaDays,
                })),
              });
              return (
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
              );
            })()}

            {!permissions.canManageProduction && (
              <div className="fp-rbac-notice" role="status" data-testid="rbac-prod-readonly">
                <b>只读模式（{FACTORY_ROLE_LABELS[member.role]}）：</b>
                报价员可实时查看排产进度并下载开料清单用于核算成本；推进车间生产工序仅限「生产 / 拆单员」与「厂长 / 管理员」执行。
              </div>
            )}

            {orderMessage && (
              <p className={`login-alert ${orderMessage.type === "error" ? "error" : "info"}`} role="status">
                {orderMessage.text}
              </p>
            )}

            {orders.length === 0 ? (
              <div className="fp-empty-card">
                <p className="muted">本厂暂无排产履约订单。</p>
              </div>
            ) : (
              <div className="fp-orders-list">
                {orders.map((ord) => {
                  const stageIdx = FACTORY_ORDER_STAGES.indexOf(ord.stage);
                  const nextStage = nextStageOf(ord.stage);
                  const isBusy = orderBusyId === ord.id;
                  return (
                    <article key={ord.id} className="fp-order-card" data-testid={`order-card-${ord.id}`}>
                      <div className="fp-order-head">
                        <div>
                          <div className="fp-order-title-row">
                            <span className="fp-dest-badge">{ord.destinationCountry}</span>
                            <h3>{ord.title}</h3>
                            <span className="chip ok">{FACTORY_ORDER_STAGE_LABELS[ord.stage]}</span>
                          </div>
                          <div className="muted tiny">
                            批次编号 <code>{ord.id}</code>
                            {ord.rfqNo ? ` · 关联询价 ${ord.rfqNo}` : ""}
                            {` · 共 ${ord.itemCount} 件`}
                            {ord.amountCny ? ` · 合同金额 ${yuan(ord.amountCny)}` : ""}
                            {ord.etaDays ? ` · 预计交期 ${ord.etaDays} 天` : ""}
                          </div>
                        </div>

                        <a
                          className="btn-pill ghost small"
                          href={`/api/factory/orders/${encodeURIComponent(ord.id)}/cutlist`}
                          download
                          data-testid={`download-cutlist-${ord.id}`}
                        >
                          下载佛山开料清单 CSV
                        </a>
                      </div>

                      {/* 6-Stage Stepper */}
                      <ol className="fp-stepper" aria-label="生产进度阶段">
                        {FACTORY_ORDER_STAGES.map((st, idx) => {
                          const stateClass = idx < stageIdx ? "done" : idx === stageIdx ? "active" : "todo";
                          return (
                            <li key={st} className={`fp-step ${stateClass}`}>
                              <span className="fp-step-dot">{idx < stageIdx ? "✓" : idx + 1}</span>
                              <span className="fp-step-label">{FACTORY_ORDER_STAGE_LABELS[st]}</span>
                            </li>
                          );
                        })}
                      </ol>

                      {/* Anonymized Cutlist Summary */}
                      <div className="fp-cutlist-strip">
                        <div>
                          <small>套料板数 / 利用率</small>
                          <b>{ord.cutlistSummary.boardCount} 张 · {ord.cutlistSummary.utilizationPct}%</b>
                        </div>
                        <div>
                          <small>主材规格</small>
                          <span>{ord.cutlistSummary.boardSpec}</span>
                        </div>
                        <div>
                          <small>五金配单</small>
                          <span>{ord.cutlistSummary.hardwareSummary}</span>
                        </div>
                        <div>
                          <small>出口包装（脱敏）</small>
                          <span>{ord.cutlistSummary.packagingNote}</span>
                        </div>
                      </div>

                      {/* Stage Transition Controls */}
                      {permissions.canManageProduction && (
                        <div className="fp-stage-action-bar">
                          <input
                            type="text"
                            maxLength={200}
                            value={orderNotes[ord.id] ?? ""}
                            onChange={(e) => setOrderNotes((m) => ({ ...m, [ord.id]: e.target.value }))}
                            placeholder="填写车间工序备注（例如：PUR 激光封边检验通过，准备打木架）"
                            aria-label={`${ord.title} 工序备注`}
                          />
                          {nextStage ? (
                            <button
                              type="button"
                              className="btn-pill primary small"
                              disabled={isBusy}
                              data-testid={`advance-order-${ord.id}`}
                              onClick={() => void advanceOrder(ord, nextStage)}
                            >
                              {isBusy ? "更新中…" : `推进至「${FACTORY_ORDER_STAGE_LABELS[nextStage]}」→`}
                            </button>
                          ) : (
                            <span className="chip ok">已装船出海 ✓</span>
                          )}
                        </div>
                      )}

                      {/* Audit Trail */}
                      <div className="fp-audit-box">
                        <div className="fp-audit-title">工序流转审计日志（{ord.events.length} 条）</div>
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
                                    ? `${FACTORY_ORDER_STAGE_LABELS[ev.fromStage as FactoryOrderStage]} → `
                                    : ""}
                                  {FACTORY_ORDER_STAGE_LABELS[ev.toStage]}
                                </span>
                                <span className="fp-audit-note">{ev.note}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Team & RBAC */}
        {tab === "team" && (
          <div className="fp-section-stack" data-testid="fp-panel-team">
            <section className="fp-card">
              <h2>三角色权限矩阵（RBAC）</h2>
              <p className="muted small">
                工厂账号实施严格的最小权限控制与跨厂租户隔离，防止车间误改报价或跨厂越权访问。
              </p>
              <div className="fp-table-scroll">
                <table className="ex-table fp-matrix-table">
                  <thead>
                    <tr>
                      <th>角色</th>
                      <th>查看询价与规格</th>
                      <th>报价 / 拼单阶梯价</th>
                      <th>推进排产 / 下载开料单</th>
                      <th>成员管理 / 工厂档案</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><span className="fp-role-pill fp-role-owner">厂长 / 管理员 (owner)</span></td>
                      <td>✓ 允许</td>
                      <td>✓ 允许</td>
                      <td>✓ 允许</td>
                      <td>✓ 允许（含最后一位管理员保护）</td>
                    </tr>
                    <tr>
                      <td><span className="fp-role-pill fp-role-estimator">报价 / 接单员 (estimator)</span></td>
                      <td>✓ 允许</td>
                      <td>✓ 允许</td>
                      <td>仅下载开料单 / ✗ 不可改排产</td>
                      <td>✗ 403 拒绝</td>
                    </tr>
                    <tr>
                      <td><span className="fp-role-pill fp-role-production">生产 / 拆单员 (production)</span></td>
                      <td>✓ 允许</td>
                      <td>✗ 403 拒绝</td>
                      <td>✓ 完整排产与开料单</td>
                      <td>✗ 403 拒绝</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {!permissions.canManageMembers ? (
              <section className="fp-card fp-rbac-notice" data-testid="rbac-team-readonly">
                <h3>当前角色为「{FACTORY_ROLE_LABELS[member.role]}」</h3>
                <p className="small">
                  成员账号创建、角色分配、停用与移除仅限「厂长 / 管理员（owner）」操作。如需调整权限，请联系本厂厂长。
                </p>
              </section>
            ) : (
              <>
                <section className="fp-card">
                  <div className="row-between">
                    <h2>本厂成员列表（{members.length} 人）</h2>
                    <span className="muted tiny">系统自动防止停用或移除最后一位在职厂长</span>
                  </div>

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
                                disabled={teamBusy}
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
                                  disabled={teamBusy}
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
                                  disabled={teamBusy}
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

                <section className="fp-card">
                  <h3>新增本厂成员账号</h3>
                  <form className="fp-member-form" onSubmit={(e) => void handleAddMember(e)}>
                    <div className="fp-grid-3">
                      <label className="field">
                        <span>登录账号（必填）</span>
                        <input
                          required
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
                          maxLength={40}
                          value={newDisplayName}
                          onChange={(e) => setNewDisplayName(e.target.value)}
                          placeholder="如：质检员·李工"
                          name="memberDisplayName"
                        />
                      </label>
                      <label className="field">
                        <span>角色权限</span>
                        <select value={newRole} onChange={(e) => setNewRole(e.target.value as FactoryRole)} name="memberRole">
                          <option value="estimator">报价 / 接单员 (estimator)</option>
                          <option value="production">生产 / 拆单员 (production)</option>
                          <option value="owner">厂长 / 管理员 (owner)</option>
                        </select>
                      </label>
                      <label className="field">
                        <span>初始密码（留空则自动生成）</span>
                        <input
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
                          maxLength={40}
                          value={newTitle}
                          onChange={(e) => setNewTitle(e.target.value)}
                          placeholder="如：海外报价专员"
                          name="memberTitle"
                        />
                      </label>
                    </div>
                    <div>
                      <button type="submit" className="btn-pill primary" disabled={teamBusy}>
                        {teamBusy ? "创建中…" : "+ 创建成员账号"}
                      </button>
                    </div>
                  </form>
                </section>
              </>
            )}
          </div>
        )}

        {/* TAB 4: Factory Profile & Reviews */}
        {tab === "profile" && (
          <div className="fp-section-stack" data-testid="fp-panel-profile">
            <section className="fp-card">
              <div className="row-between">
                <h2>工厂档案与产能配置</h2>
                {!permissions.canEditProfile && (
                  <span className="chip plain">仅厂长 / 管理员可编辑</span>
                )}
              </div>

              {!permissions.canEditProfile && (
                <div className="fp-rbac-notice" role="status" data-testid="rbac-profile-readonly">
                  <b>只读档案：</b>当前角色「{FACTORY_ROLE_LABELS[member.role]}」仅可查阅本厂档案参数；修改工厂产能与出口口岸配置需由「厂长 / 管理员（owner）」操作。
                </div>
              )}

              <form className="fp-profile-form" onSubmit={(e) => void handleSaveProfile(e)}>
                <div className="fp-grid-2">
                  <label className="field">
                    <span>工厂全称</span>
                    <input
                      required
                      disabled={!permissions.canEditProfile}
                      value={profName}
                      onChange={(e) => setProfName(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>产业带所在城市</span>
                    <input
                      disabled={!permissions.canEditProfile}
                      value={profCity}
                      onChange={(e) => setProfCity(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>标准排产交期（天）</span>
                    <input
                      type="number"
                      min={3}
                      max={120}
                      disabled={!permissions.canEditProfile}
                      value={profLeadDays}
                      onChange={(e) => setProfLeadDays(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>出口定制起订金额 MOQ（元）</span>
                    <input
                      type="number"
                      min={500}
                      step="500"
                      disabled={!permissions.canEditProfile}
                      value={profMoq}
                      onChange={(e) => setProfMoq(e.target.value)}
                    />
                  </label>
                </div>

                <label className="field">
                  <span>核心工艺与板材专长（以中文逗号分隔）</span>
                  <input
                    disabled={!permissions.canEditProfile}
                    value={profSpecialties}
                    onChange={(e) => setProfSpecialties(e.target.value)}
                  />
                </label>

                <div className="field">
                  <span>支持出口目的国 / 口岸</span>
                  <div className="fp-port-grid">
                    {PORT_OPTIONS.map((p) => {
                      const checked = profPorts.includes(p.code);
                      return (
                        <label key={p.code} className={`fp-port-chip ${checked ? "on" : ""}`}>
                          <input
                            type="checkbox"
                            disabled={!permissions.canEditProfile}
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

                {profFeedback && (
                  <p className={`login-alert ${profFeedback.type === "error" ? "error" : "info"}`} role="status">
                    {profFeedback.text}
                  </p>
                )}

                {permissions.canEditProfile && (
                  <div>
                    <button type="submit" className="btn-pill primary" disabled={profBusy}>
                      {profBusy ? "保存中…" : "保存工厂档案"}
                    </button>
                  </div>
                )}
              </form>
            </section>

            <div className="fp-grid-2">
              <section className="fp-card">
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

              <section className="fp-card fp-privacy-card">
                <h3>跨境最小信息隔离保障</h3>
                <p className="muted small">
                  看山家装严格执行 B2B 跨境合规与业主隐私脱敏协议，工厂工作台与导出文件仅包含生产履约必需参数：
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
  );
}
