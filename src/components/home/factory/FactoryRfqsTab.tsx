"use client";

import { memo, useMemo, useState } from "react";
import type { FactoryAiToolName } from "@/lib/factoryAi";
import type { FactoryPermissions, FactoryRole } from "@/lib/factoryAuth";
import type { AuthenticatedFactoryDeskPayload } from "@/lib/home/factoryDesk";
import { b2bT, type B2bKey, type B2bLang } from "@/lib/home/factoryI18n";
import {
  inboxToCsv,
  workshopCopyText,
  type FactoryGroup,
  type InboxRfq,
} from "@/lib/home/factoryInboxFormat";
import {
  discountLabelCN,
  type GroupFactoryQuote,
  type GroupQuoteEval,
  type GroupTier,
} from "@/lib/home/groupQuote";
import {
  computeClientCostModel,
  DestBadge,
  FACTORY_ROLE_LABELS,
  fmtDate,
  GroupQuoteEditor,
  InlineRfqQuoteForm,
  isDomesticDest,
  STATUS_META,
  yuan,
  type StatusFilter,
} from "./factoryShared";

const RFQ_PAGE_SIZE = 20;
const GROUP_PAGE_SIZE = 8;

export type FactoryRfqsTabProps = {
  b2bLang: B2bLang;
  factoryName: string;
  memberRole: FactoryRole;
  permissions: FactoryPermissions;
  desk: AuthenticatedFactoryDeskPayload;
  activeOrdersCount: number;
  avgUtilizationPct: number;
  groupPoolTotalCny: number;
  selectedRfqNo: string | null;
  onSelectRfqNo: (no: string | null) => void;
  quotingRfq: string | null;
  onSetQuotingRfq: (no: string | null) => void;
  aiPrefillRfqPrices?: Record<string, number>;
  onClearAiPrefillRfqPrices: () => void;
  editingGroup: string | null;
  onSetEditingGroup: (id: string | null) => void;
  aiPrefillGroup?: { lineUnitPrices: Record<string, number>; groupTiers: GroupTier[] };
  onClearAiPrefillGroup: () => void;
  convertBusyKey: string | null;
  rfqFeedback: { type: "ok" | "error"; text: string } | null;
  onConvertToOrder: (params: { sourceType: "rfq" | "group"; rfqNo?: string; groupId?: string }) => Promise<void>;
  onOpenAiWithTool: (tool: FactoryAiToolName, prompt?: string) => void;
  onRefreshDesk: () => Promise<void>;
  onGroupQuoteSaved: (groupId: string, quote: GroupFactoryQuote, evaluation: GroupQuoteEval) => void;
};

export const FactoryRfqsTab = memo(function FactoryRfqsTab({
  b2bLang,
  factoryName,
  memberRole,
  permissions,
  desk,
  activeOrdersCount,
  avgUtilizationPct,
  groupPoolTotalCny,
  selectedRfqNo,
  onSelectRfqNo,
  quotingRfq,
  onSetQuotingRfq,
  aiPrefillRfqPrices,
  onClearAiPrefillRfqPrices,
  editingGroup,
  onSetEditingGroup,
  aiPrefillGroup,
  onClearAiPrefillGroup,
  convertBusyKey,
  rfqFeedback,
  onConvertToOrder,
  onOpenAiWithTool,
  onRefreshDesk,
  onGroupQuoteSaved,
}: FactoryRfqsTabProps) {
  const bt = (k: B2bKey) => b2bT(b2bLang, k);

  // 局部高频输入态与列表分页态完全下沉至本 Tab，绝不触发外层 FactoryPortal 整树重渲染
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [destFilter, setDestFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [marginPct, setMarginPct] = useState(25);
  const [copiedNo, setCopiedNo] = useState<string | null>(null);
  const [rfqVisibleCount, setRfqVisibleCount] = useState(RFQ_PAGE_SIZE);
  const [groupVisibleCount, setGroupVisibleCount] = useState(GROUP_PAGE_SIZE);

  const rfqs = desk.rfqs;
  const groups = desk.groups;

  const dests = useMemo(
    () => [...new Set(rfqs.map((r) => r.dest).filter((d) => !isDomesticDest(d)))],
    [rfqs],
  );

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
      if (destFilter === "CN" && !isDomesticDest(r.market) && !isDomesticDest(r.dest)) return false;
      if (destFilter !== "all" && destFilter !== "CN" && r.dest !== destFilter) return false;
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

  const activeRfqIsDomestic = activeRfq ? isDomesticDest(activeRfq.market) || isDomesticDest(activeRfq.dest) : false;
  const activeCostModel = useMemo(
    () =>
      activeRfq
        ? computeClientCostModel(
            activeRfq.targetCny,
            activeRfq.qty,
            marginPct,
            activeRfqIsDomestic,
            activeRfq.lines,
            activeRfq.craftContext?.exactSheetCount,
          )
        : null,
    [activeRfq, marginPct, activeRfqIsDomestic],
  );

  const visibleRfqs = filteredRfqs.slice(0, rfqVisibleCount);
  const visibleGroups = groups.slice(0, groupVisibleCount);

  async function copyWorkshop(r: InboxRfq) {
    try {
      await navigator.clipboard.writeText(workshopCopyText(r));
      setCopiedNo(r.no);
      setTimeout(() => setCopiedNo((cur) => (cur === r.no ? null : cur)), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  function exportRfqCsv() {
    const blob = new Blob([inboxToCsv(filteredRfqs)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${factoryName}-询价单-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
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
          <b>只读模式（{FACTORY_ROLE_LABELS[memberRole]}）：</b>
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
              onClick={() => {
                setStatusFilter(id);
                setRfqVisibleCount(RFQ_PAGE_SIZE);
              }}
            >
              {label} <em>{n}</em>
            </button>
          ))}
        </div>

        <div className="fp2-toolbar-right">
          <select
            value={destFilter}
            onChange={(e) => {
              setDestFilter(e.target.value);
              setRfqVisibleCount(RFQ_PAGE_SIZE);
            }}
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
            onChange={(e) => {
              setQuery(e.target.value);
              setRfqVisibleCount(RFQ_PAGE_SIZE);
            }}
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
        {/* LEFT MASTER QUEUE (Paginated for lean DOM under Heavy scale) */}
        <section className="fp2-master-col" aria-label="询价与拼单队列">
          <div className="fp2-col-label">
            <span>{bt("rfqListHeading")}（{filteredRfqs.length}）</span>
            <small>{bt("rfqListHint")}</small>
          </div>
          {filteredRfqs.length === 0 ? (
            <div className="fp2-empty">当前筛选条件下暂无匹配询价单。</div>
          ) : (
            <>
              <div className="fp2-queue-list">
                {visibleRfqs.map((r) => {
                  const selected = activeRfq?.no === r.no;
                  return (
                    <button
                      key={r.token}
                      type="button"
                      data-testid={`rfq-queue-${r.no}`}
                      className={`fp2-queue-item ${selected ? "on" : ""}`}
                      onClick={() => {
                        onSelectRfqNo(r.no);
                        onSetQuotingRfq(null);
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
              {filteredRfqs.length > rfqVisibleCount && (
                <div className="fp2-pagination-bar" data-testid="rfq-pagination-bar">
                  <span>已显示 {visibleRfqs.length} / {filteredRfqs.length}</span>
                  <div className="row-gap">
                    <button
                      type="button"
                      className="fp2-btn secondary sm"
                      data-testid="rfq-load-more"
                      onClick={() => setRfqVisibleCount((c) => c + RFQ_PAGE_SIZE)}
                    >
                      加载更多 (+{Math.min(RFQ_PAGE_SIZE, filteredRfqs.length - rfqVisibleCount)})
                    </button>
                    <button
                      type="button"
                      className="fp2-btn ghost sm"
                      onClick={() => setRfqVisibleCount(filteredRfqs.length)}
                    >
                      展开全部
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {groups.length > 0 && (
            <>
              <div className="fp2-col-label" style={{ marginTop: 14 }}>
                <span>同楼盘拼单池（{groups.length}）</span>
                <small>≥2 户享阶梯拼柜</small>
              </div>
              <div className="fp2-queue-list">
                {visibleGroups.map((g) => (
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
              {groups.length > groupVisibleCount && (
                <div className="fp2-pagination-bar" data-testid="group-queue-pagination">
                  <span>已显示 {visibleGroups.length} / {groups.length}</span>
                  <button
                    type="button"
                    className="fp2-btn secondary sm"
                    onClick={() => setGroupVisibleCount((c) => c + GROUP_PAGE_SIZE)}
                  >
                    加载更多拼单
                  </button>
                </div>
              )}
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
                    onClick={() => onOpenAiWithTool("audit_overseas_order")}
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
                          onClearAiPrefillRfqPrices();
                          onSetQuotingRfq(quotingRfq === activeRfq.no ? null : activeRfq.no);
                        }}
                      >
                        {quotingRfq === activeRfq.no ? "收起报价单" : activeRfq.status === "new" ? "在线报价" : "修改 / 修订报价"}
                      </button>
                      <button
                        type="button"
                        className="fp2-btn dark sm"
                        data-testid="convert-rfq-order-btn"
                        disabled={convertBusyKey !== null}
                        onClick={() => void onConvertToOrder({ sourceType: "rfq", rfqNo: activeRfq.no })}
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

              {/* Built-in Factory Cost & Gross-Margin Estimator (local marginPct state -> zero parent re-renders!) */}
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
                  onCancel={() => onSetQuotingRfq(null)}
                  onSubmitted={async () => {
                    await onRefreshDesk();
                    onSetQuotingRfq(null);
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

          {/* 同楼盘拼单 · 阶梯回价池（分页控制 DOM 体量） */}
          {groups.length > 0 && (
            <section className="fp2-group-section">
              <div className="fp2-panel-head">
                <div>
                  <h3>同楼盘拼单 · 三档阶梯回价池（{groups.length}）</h3>
                  <span className="fp2-muted-xs">同小区/楼盘 ≥2 户合并排产发运，优惠门槛实时同步至业主楼盘社群页</span>
                </div>
                <button
                  type="button"
                  className="fp2-btn secondary sm"
                  onClick={() => onOpenAiWithTool("calculate_tiered_quote")}
                >
                  ✨ AI 试算三档阶梯价
                </button>
              </div>

              <div className="fd-list">
                {visibleGroups.map((g: FactoryGroup) => {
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
                                  onClearAiPrefillGroup();
                                  onSetEditingGroup(openEditor ? null : g.id);
                                }}
                              >
                                {openEditor ? "收起表单" : ev ? "修改阶梯价" : "报拼单阶梯价"}
                              </button>
                              <button
                                type="button"
                                className="fp2-btn dark sm"
                                data-testid={`convert-group-order-${g.id}`}
                                disabled={convertBusyKey !== null}
                                onClick={() => void onConvertToOrder({ sourceType: "group", groupId: g.id })}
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
                          onCancel={() => onSetEditingGroup(null)}
                          onSaved={(quote, evaluation) => {
                            onGroupQuoteSaved(g.id, quote, evaluation);
                            onSetEditingGroup(null);
                          }}
                        />
                      )}
                    </article>
                  );
                })}
              </div>
              {groups.length > groupVisibleCount && (
                <div className="fp2-pagination-bar">
                  <span>已显示 {visibleGroups.length} / {groups.length} 个楼盘拼单</span>
                  <button
                    type="button"
                    className="fp2-btn secondary sm"
                    onClick={() => setGroupVisibleCount((c) => c + GROUP_PAGE_SIZE)}
                  >
                    加载更多拼单 (+{Math.min(GROUP_PAGE_SIZE, groups.length - groupVisibleCount)})
                  </button>
                </div>
              )}
            </section>
          )}
        </section>
      </div>
    </div>
  );
});
