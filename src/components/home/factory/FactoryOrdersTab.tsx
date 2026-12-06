"use client";

import { memo, useState } from "react";
import type { FactoryAiToolName } from "@/lib/factoryAi";
import type {
  FactoryOrderPublic,
  FactoryOrderStage,
  FactoryPermissions,
  FactoryRecord,
  FactoryRole,
} from "@/lib/factoryAuth";
import { b2bT, type B2bKey, type B2bLang } from "@/lib/home/factoryI18n";
import { FactoryNestingViewer } from "../FactoryNestingViewer";
import {
  DestBadge,
  FACTORY_ORDER_STAGE_LABELS,
  FACTORY_ORDER_STAGES,
  FACTORY_ROLE_LABELS,
  fmtDateTime,
  isDomesticDest,
  isResettableDemoOrderId,
  nextStageOf,
  stageLabelFor,
  yuan,
} from "./factoryShared";

const ORDER_PAGE_SIZE = 15;

export type FactoryOrdersTabProps = {
  b2bLang: B2bLang;
  factory: FactoryRecord;
  memberRole: FactoryRole;
  permissions: FactoryPermissions;
  orders: FactoryOrderPublic[];
  activeOrder: FactoryOrderPublic | null;
  orderDetailLoadingId: string | null;
  orderBusyId: string | null;
  orderMessage: { type: "ok" | "error"; text: string } | null;
  onSelectOrder: (orderId: string) => void;
  onAdvanceOrder: (order: FactoryOrderPublic, toStage: FactoryOrderStage, note: string, photoUrl?: string) => Promise<boolean>;
  onResetDemoOrder: (order: FactoryOrderPublic) => Promise<void>;
  onOpenAiWithTool: (tool: FactoryAiToolName, prompt?: string) => void;
  onUnauthorized: () => void;
  onOrderMessage: (msg: { type: "ok" | "error"; text: string } | null) => void;
};

export const FactoryOrdersTab = memo(function FactoryOrdersTab({
  b2bLang,
  factory,
  memberRole,
  permissions,
  orders,
  activeOrder,
  orderDetailLoadingId,
  orderBusyId,
  orderMessage,
  onSelectOrder,
  onAdvanceOrder,
  onResetDemoOrder,
  onOpenAiWithTool,
  onUnauthorized,
  onOrderMessage,
}: FactoryOrdersTabProps) {
  const bt = (k: B2bKey) => b2bT(b2bLang, k);

  // 高频局部输入态（工序备注、已上传质检图 URL、排产队列分页）下沉至本子组件
  const [orderNotes, setOrderNotes] = useState<Record<string, string>>({});
  const [orderPhotoUrls, setOrderPhotoUrls] = useState<Record<string, string>>({});
  const [photoUploadingId, setPhotoUploadingId] = useState<string | null>(null);
  const [orderVisibleCount, setOrderVisibleCount] = useState(ORDER_PAGE_SIZE);

  const visibleOrders = orders.slice(0, orderVisibleCount);

  async function handleOrderPhotoUpload(orderId: string, file: File | null) {
    if (!file) return;
    setPhotoUploadingId(orderId);
    onOrderMessage(null);
    try {
      const fd = new FormData();
      fd.append("photo", file);
      const res = await fetch(`/api/factory/orders/${encodeURIComponent(orderId)}/photo`, {
        method: "POST",
        body: fd,
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      if (typeof j.photoUrl === "string") {
        setOrderPhotoUrls((prev) => ({ ...prev, [orderId]: j.photoUrl }));
        onOrderMessage({ type: "ok", text: "车间质检/包装实拍图已压缩上传（WebP + 缩略图），点击推进工序后将同步至业主验收相册。" });
      }
    } catch (err) {
      onOrderMessage({ type: "error", text: (err as Error).message });
    } finally {
      setPhotoUploadingId(null);
    }
  }

  async function submitAdvance(ord: FactoryOrderPublic, nextStage: FactoryOrderStage) {
    const note = orderNotes[ord.id] ?? "";
    const photoUrl = orderPhotoUrls[ord.id];
    const ok = await onAdvanceOrder(ord, nextStage, note, photoUrl);
    if (ok) {
      setOrderNotes((m) => ({ ...m, [ord.id]: "" }));
      setOrderPhotoUrls((m) => {
        const next = { ...m };
        delete next[ord.id];
        return next;
      });
    }
  }

  return (
    <div className="fp2-stack" data-testid="fp-panel-orders">
      {!permissions.canManageProduction && (
        <div className="fp-rbac-notice" role="status" data-testid="rbac-prod-readonly">
          <b>只读模式（{FACTORY_ROLE_LABELS[memberRole]}）：</b>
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
          {/* LEFT: Active Production Queue (Paginated) */}
          <section className="fp2-master-col" aria-label="在产订单队列">
            <div className="fp2-col-label">
              <span>排产批次队列（{orders.length}）</span>
              <button
                type="button"
                className="fp2-link-btn"
                onClick={() => onOpenAiWithTool("optimize_batch_nesting")}
              >
                ✨ AI 合单套料
              </button>
            </div>
            <div className="fp2-queue-list">
              {visibleOrders.map((ord) => {
                const selected = activeOrder?.id === ord.id;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    data-testid={`order-queue-${ord.id}`}
                    className={`fp2-queue-item ${selected ? "on" : ""}`}
                    onClick={() => onSelectOrder(ord.id)}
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
            {orders.length > orderVisibleCount && (
              <div className="fp2-pagination-bar" data-testid="orders-pagination-bar">
                <span>已显示 {visibleOrders.length} / {orders.length}</span>
                <div className="row-gap">
                  <button
                    type="button"
                    className="fp2-btn secondary sm"
                    data-testid="orders-load-more"
                    onClick={() => setOrderVisibleCount((c) => c + ORDER_PAGE_SIZE)}
                  >
                    加载更多 (+{Math.min(ORDER_PAGE_SIZE, orders.length - orderVisibleCount)})
                  </button>
                  <button
                    type="button"
                    className="fp2-btn ghost sm"
                    onClick={() => setOrderVisibleCount(orders.length)}
                  >
                    全部
                  </button>
                </div>
              </div>
            )}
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
                      onClick={() => onOpenAiWithTool("audit_overseas_order")}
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
                              ? "压缩上传中…"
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
                              onClick={() => void submitAdvance(ord, nextStage)}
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
                          onClick={() => void onResetDemoOrder(ord)}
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

                {/* Workshop Audit Trail (uses ?thumb=1 WebP thumbnails, click opens full image) */}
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
                                src={`${ev.photoUrl}?thumb=1`}
                                alt="车间质检/包装实拍"
                                loading="lazy"
                                decoding="async"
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
  );
});
