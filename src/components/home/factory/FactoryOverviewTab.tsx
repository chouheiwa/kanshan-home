"use client";

import { memo, useMemo, useState } from "react";
import type { FactoryAiToolName } from "@/lib/factoryAi";
import type { FactoryOrderPublic, FactoryRecord } from "@/lib/factoryAuth";
import type { AuthenticatedFactoryDeskPayload } from "@/lib/home/factoryDesk";
import { b2bT, type B2bKey, type B2bLang } from "@/lib/home/factoryI18n";
import { Kanshan } from "../Kanshan";
import { DestBadge, isDomesticDest, stageLabelFor, yuan, type PortalTab } from "./factoryShared";

export type FactoryOverviewTabProps = {
  b2bLang: B2bLang;
  factory: FactoryRecord;
  desk: AuthenticatedFactoryDeskPayload;
  orders: FactoryOrderPublic[];
  activeOrdersCount: number;
  avgUtilizationPct: number;
  totalBoardsInPlan: number;
  groupPoolTotalCny: number;
  onOpenAi: () => void;
  onOpenAiWithTool: (tool: FactoryAiToolName, prompt?: string) => void;
  onSelectOrder: (orderId: string) => void;
  onSwitchTab: (tab: PortalTab) => void;
};

export const FactoryOverviewTab = memo(function FactoryOverviewTab({
  b2bLang,
  factory,
  desk,
  orders,
  activeOrdersCount,
  avgUtilizationPct,
  totalBoardsInPlan,
  groupPoolTotalCny,
  onOpenAi,
  onOpenAiWithTool,
  onSelectOrder,
  onSwitchTab,
}: FactoryOverviewTabProps) {
  const bt = (k: B2bKey) => b2bT(b2bLang, k);
  const [overviewDestFilter, setOverviewDestFilter] = useState<string>("all");
  const [visibleCount, setVisibleCount] = useState(8);

  const rfqs = desk.rfqs;
  const groups = desk.groups;

  const overviewOrderDests = useMemo(
    () => [...new Set(orders.map((o) => o.destinationCountry).filter((c) => c && !isDomesticDest(c)))],
    [orders],
  );

  const filteredOverviewOrders = useMemo(() => {
    const sorted = [...orders].sort((a, b) => (a.etaDays ?? 99) - (b.etaDays ?? 99));
    if (overviewDestFilter === "all") return sorted;
    if (overviewDestFilter === "CN") return sorted.filter((o) => isDomesticDest(o.destinationCountry));
    return sorted.filter((o) => o.destinationCountry === overviewDestFilter);
  }, [orders, overviewDestFilter]);

  const exportCountryDist = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orders) map.set(o.destinationCountry, (map.get(o.destinationCountry) ?? 0) + 1);
    for (const r of rfqs) map.set(r.market, (map.get(r.market) ?? 0) + 1);
    const total = [...map.values()].reduce((s, n) => s + n, 0) || 1;
    return [...map.entries()]
      .map(([code, count]) => ({ code, count, pct: Math.round((count / total) * 100) }))
      .sort((a, b) => b.count - a.count);
  }, [orders, rfqs]);

  const totalOrderContractCny = useMemo(
    () => orders.reduce((s, o) => s + (o.amountCny ?? 0), 0),
    [orders],
  );
  const totalGroupHouseholds = useMemo(
    () => groups.reduce((s, g) => s + g.households, 0),
    [groups],
  );

  const visibleOrders = filteredOverviewOrders.slice(0, visibleCount);

  return (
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
          <small>总计 {orders.length} 笔 MES 批次 · 合同 {yuan(totalOrderContractCny)}</small>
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
          <small>{groups.length} 个楼盘团 · {totalGroupHouseholds} 户邻居拼单</small>
        </div>
      </section>

      {/* AI Copilot 1-Click Scenario Banner */}
      <section className="fp2-ai-banner">
        <div className="fp2-ai-banner-head">
          <div>
            <span className="fp2-ai-badge">{bt("aiBannerBadge")}</span>
            <h3>{bt("aiBannerTitle")}</h3>
          </div>
          <button type="button" className="fp2-btn primary" onClick={onOpenAi}>
            {bt("aiBannerOpen")}
          </button>
        </div>
        <div className="fp2-ai-quick-grid">
          <button type="button" onClick={() => onOpenAiWithTool("audit_overseas_order")}>
            <b>{bt("aiQuickAudit")}</b>
            <span>查国内 ENF/电梯进梯 &amp; SG/JP/US 防潮 PUR/STURDY 防倾倒</span>
          </button>
          <button type="button" onClick={() => onOpenAiWithTool("calculate_tiered_quote")}>
            <b>{bt("aiQuickQuote")}</b>
            <span>拆解板材/五金/物流或木架成本，一键生成 1/3/5 户报价</span>
          </button>
          <button type="button" onClick={() => onOpenAiWithTool("optimize_batch_nesting")}>
            <b>📐 多单同色合单套料</b>
            <span>测算合单省板张数与 20GP / 40HQ 最优装柜方案</span>
          </button>
          <button type="button" onClick={() => onOpenAiWithTool("draft_bilingual_reply")}>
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
                onChange={(e) => {
                  setOverviewDestFilter(e.target.value);
                  setVisibleCount(8);
                }}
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
              <button type="button" className="fp2-link-btn" onClick={() => onSwitchTab("orders")}>
                进入 MES 排产中心 →
              </button>
            </div>
          </div>
          <div className="fp2-urgent-list">
            {visibleOrders.map((ord) => {
              const urgent = (ord.etaDays ?? 20) <= 7;
              return (
                <div
                  key={ord.id}
                  className="fp2-urgent-row"
                  onClick={() => {
                    onSelectOrder(ord.id);
                    onSwitchTab("orders");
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
          {filteredOverviewOrders.length > visibleCount && (
            <div className="fp2-pagination-bar">
              <span>已展示 {visibleOrders.length} / {filteredOverviewOrders.length} 笔排产动态</span>
              <button
                type="button"
                className="fp2-btn secondary sm"
                onClick={() => setVisibleCount((c) => c + 12)}
              >
                加载更多
              </button>
            </div>
          )}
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
  );
});
