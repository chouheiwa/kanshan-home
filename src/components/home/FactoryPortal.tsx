"use client";

// 看山家装 · 佛山智能制造 B2B 合作工厂工作台 v2（Industrial Smart-Manufacturing SaaS Workbench）
// 拆分为 5 大独立 React.memo Tab 模块 + 按需拉取订单 CNC 详情 + ETag/304 稳定 15s 轮询 + 惰性知乎草稿生成 + 看山工厂 AI 副驾。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AuthUser } from "@/lib/auth";
import { broadcastAuthLogout, subscribeAuthLogout } from "@/lib/authSync";
import type { CalculateTieredQuoteResult, FactoryAiToolName } from "@/lib/factoryAi";
import type {
  FactoryMemberRecord,
  FactoryOrderPublic,
  FactoryOrderStage,
  FactoryRecord,
  FactorySession,
} from "@/lib/factoryAuth";
import type { AuthenticatedFactoryDeskPayload } from "@/lib/home/factoryDesk";
import { B2B_LANG_OPTIONS, b2bT, toB2bLang, type B2bKey } from "@/lib/home/factoryI18n";
import type { GroupFactoryQuote, GroupQuoteEval, GroupTier } from "@/lib/home/groupQuote";
import { buildFactoryZhihuDraft } from "@/lib/home/zhihuDraft";
import { FactoryAiCopilot, type FactoryAiContextTarget } from "./FactoryAiCopilot";
import { Kanshan } from "./Kanshan";
import { Brand, useLangValue } from "./langContext";
import { ZhihuDraftModal } from "./ZhihuBits";
import { FactoryOrdersTab } from "./factory/FactoryOrdersTab";
import { FactoryOverviewTab } from "./factory/FactoryOverviewTab";
import { FactoryProfileTab } from "./factory/FactoryProfileTab";
import { FactoryRfqsTab } from "./factory/FactoryRfqsTab";
import { FactoryTeamTab } from "./factory/FactoryTeamTab";
import {
  FACTORY_ROLE_LABELS,
  isProtectedDemoFactoryId,
  ROLE_BADGE_CLASS,
  stageLabelFor,
  type PortalTab,
} from "./factory/factoryShared";
import type { FactoryRole } from "@/lib/factoryAuth";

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
  const [lang, setLang] = useLangValue();
  const b2bLang = toB2bLang(lang);
  const bt = useCallback((k: B2bKey) => b2bT(b2bLang, k), [b2bLang]);

  const [session, setSession] = useState<FactorySession | null>(initialSession);
  const [desk, setDesk] = useState<AuthenticatedFactoryDeskPayload | null>(initialDesk);
  const [members, setMembers] = useState<FactoryMemberRecord[]>(initialMembers);
  const [tab, setTab] = useState<PortalTab>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Unauthenticated gate quick-login state
  const [gateBusy, setGateBusy] = useState<string | null>(null);
  const [gateError, setGateError] = useState("");

  // Cross-tab shared selection & AI prefill bridge
  const [selectedRfqNo, setSelectedRfqNo] = useState<string | null>(initialDesk?.rfqs[0]?.no ?? null);
  const [quotingRfq, setQuotingRfq] = useState<string | null>(null);
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [aiPrefillRfqPrices, setAiPrefillRfqPrices] = useState<Record<string, number> | undefined>(undefined);
  const [aiPrefillGroup, setAiPrefillGroup] = useState<{ lineUnitPrices: Record<string, number>; groupTiers: GroupTier[] } | undefined>(undefined);
  const [convertBusyKey, setConvertBusyKey] = useState<string | null>(null);
  const [rfqFeedback, setRfqFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  // MES order selection & on-demand detail cache
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(initialDesk?.orders[0]?.id ?? null);
  const [orderDetailCache, setOrderDetailCache] = useState<Record<string, FactoryOrderPublic>>({});
  const [orderDetailLoadingId, setOrderDetailLoadingId] = useState<string | null>(null);
  const [orderBusyId, setOrderBusyId] = useState<string | null>(null);
  const [orderMessage, setOrderMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [factoryDraftOpen, setFactoryDraftOpen] = useState(false);

  // Factory AI Copilot state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPending, setAiPending] = useState<{ tool: FactoryAiToolName; prompt?: string } | null>(null);

  // Polling & mutation lock
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>("");
  const [syncError, setSyncError] = useState<string>("");
  const refreshInFlightRef = useRef(false);
  const childBusyCountRef = useRef(0);
  const mutationInFlightRef = useRef(false);
  const deskEtagRef = useRef<string | null>(null);
  mutationInFlightRef.current = Boolean(convertBusyKey || orderBusyId || childBusyCountRef.current > 0);

  const handleChildBusyChange = useCallback((busy: boolean) => {
    childBusyCountRef.current = Math.max(0, childBusyCountRef.current + (busy ? 1 : -1));
  }, []);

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

  // 稳定 15s 轮询：仅依赖 session?.user.id 原始值，避免每次轮询销毁重建 setInterval 与监听
  const sessionUserId = session?.user.id ?? null;
  useEffect(() => {
    if (!sessionUserId) return;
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
  }, [sessionUserId, refreshDesk]);

  useEffect(() => {
    if (!sessionUserId) return;
    return subscribeAuthLogout(() => {
      window.location.replace("/login?tab=factory&reason=private");
    });
  }, [sessionUserId]);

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
    broadcastAuthLogout();
    window.location.replace("/login?tab=factory");
  }

  const rfqs = useMemo(() => desk?.rfqs ?? [], [desk]);
  const groups = useMemo(() => desk?.groups ?? [], [desk]);
  const orders = useMemo(() => desk?.orders ?? [], [desk]);

  const activeRfq = useMemo(
    () => rfqs.find((r) => r.no === selectedRfqNo) ?? rfqs[0] ?? null,
    [rfqs, selectedRfqNo],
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

  // 按需拉取当前选中订单的完整 CNC panels 与全量审计流水
  useEffect(() => {
    if (!sessionUserId || tab !== "orders" || !activeOrderSummary) return;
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
        // non-fatal
      } finally {
        if (!cancelled) {
          setOrderDetailLoadingId((cur) => (cur === orderId ? null : cur));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionUserId, tab, activeOrderSummary, orderDetailCache, handleFactoryUnauthorized]);

  // 概览聚合指标（均用 useMemo 缓存）
  const activeOrdersCount = useMemo(
    () => orders.filter((o) => o.stage !== "shipped").length,
    [orders],
  );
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

  // 惰性计算知乎案例草稿：仅在用户点击打开弹窗时生成（平时 0 耗时）
  const factoryDraft = useMemo(() => {
    if (!factoryDraftOpen || !session) return null;
    const fac = session.factory;
    return buildFactoryZhihuDraft({
      factoryName: fac.name,
      city: fac.city,
      leadDays: fac.leadDays,
      specialties: fac.specialties,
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
  }, [factoryDraftOpen, session, orders]);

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
  }, [tab, activeOrder, activeRfq, groups, session?.factory.name]);

  const openAiWithTool = useCallback((tool: FactoryAiToolName, prompt?: string) => {
    setAiPending({ tool, prompt });
    setAiOpen(true);
  }, []);

  const handleOpenAi = useCallback(() => setAiOpen(true), []);

  const handleApplyAiTieredQuote = useCallback(
    (result: CalculateTieredQuoteResult) => {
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
    },
    [groups, rfqs, activeRfq],
  );

  const convertToProductionOrder = useCallback(
    async (params: { sourceType: "rfq" | "group"; rfqNo?: string; groupId?: string }) => {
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
    },
    [handleFactoryUnauthorized],
  );

  const handleAdvanceOrder = useCallback(
    async (order: FactoryOrderPublic, toStage: FactoryOrderStage, note: string, photoUrl?: string): Promise<boolean> => {
      setOrderBusyId(order.id);
      setOrderMessage(null);
      try {
        const res = await fetch(`/api/factory/orders/${encodeURIComponent(order.id)}/stage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage: toStage, note, ...(photoUrl ? { photoUrl } : {}) }),
        });
        if (res.status === 401) {
          handleFactoryUnauthorized();
          return false;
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
          text: `订单「${order.title}」已更新至「${stageLabelFor(toStage, order.destinationCountry)}」并记入车间审计日志${photoUrl ? "（含质检实拍图，已同步业主端）" : ""}。`,
        });
        return true;
      } catch (err) {
        setOrderMessage({ type: "error", text: (err as Error).message });
        return false;
      } finally {
        setOrderBusyId(null);
      }
    },
    [handleFactoryUnauthorized],
  );

  const handleResetDemoOrder = useCallback(
    async (order: FactoryOrderPublic) => {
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
    },
    [handleFactoryUnauthorized],
  );

  const handleGroupQuoteSaved = useCallback(
    (groupId: string, quote: GroupFactoryQuote, evaluation: GroupQuoteEval) => {
      setDesk((prev) =>
        prev
          ? {
              ...prev,
              groups: prev.groups.map((x) => (x.id === groupId ? { ...x, quote, eval: evaluation } : x)),
            }
          : prev,
      );
    },
    [],
  );

  const handleFactoryUpdated = useCallback((nextFactory: FactoryRecord) => {
    setSession((prev) => (prev ? { ...prev, factory: nextFactory } : prev));
    setDesk((prev) =>
      prev ? { ...prev, factory: nextFactory.name, city: nextFactory.city, factoryProfile: nextFactory } : prev,
    );
  }, []);

  const handleClearAiPrefillRfq = useCallback(() => setAiPrefillRfqPrices(undefined), []);
  const handleClearAiPrefillGroup = useCallback(() => setAiPrefillGroup(undefined), []);
  const handleRefreshDeskDefault = useCallback(() => refreshDesk(), [refreshDesk]);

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
                <p className="muted small">{bt("gateDesc")}</p>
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

        {/* Main Workspace Canvas — 5 React.memo Tab Modules */}
        <main className="fp2-canvas">
          {syncError && (
            <div className="login-alert error" role="alert" data-testid="factory-desk-sync-error" style={{ marginBottom: 12 }}>
              {syncError}
            </div>
          )}

          {tab === "overview" && (
            <FactoryOverviewTab
              b2bLang={b2bLang}
              factory={factory}
              desk={desk}
              orders={orders}
              activeOrdersCount={activeOrdersCount}
              avgUtilizationPct={avgUtilizationPct}
              totalBoardsInPlan={totalBoardsInPlan}
              groupPoolTotalCny={groupPoolTotalCny}
              onOpenAi={handleOpenAi}
              onOpenAiWithTool={openAiWithTool}
              onSelectOrder={setSelectedOrderId}
              onSwitchTab={setTab}
            />
          )}

          {tab === "rfqs" && (
            <FactoryRfqsTab
              b2bLang={b2bLang}
              factoryName={desk.factory}
              memberRole={member.role}
              permissions={permissions}
              desk={desk}
              activeOrdersCount={activeOrdersCount}
              avgUtilizationPct={avgUtilizationPct}
              groupPoolTotalCny={groupPoolTotalCny}
              selectedRfqNo={selectedRfqNo}
              onSelectRfqNo={setSelectedRfqNo}
              quotingRfq={quotingRfq}
              onSetQuotingRfq={setQuotingRfq}
              aiPrefillRfqPrices={aiPrefillRfqPrices}
              onClearAiPrefillRfqPrices={handleClearAiPrefillRfq}
              editingGroup={editingGroup}
              onSetEditingGroup={setEditingGroup}
              aiPrefillGroup={aiPrefillGroup}
              onClearAiPrefillGroup={handleClearAiPrefillGroup}
              convertBusyKey={convertBusyKey}
              rfqFeedback={rfqFeedback}
              onConvertToOrder={convertToProductionOrder}
              onOpenAiWithTool={openAiWithTool}
              onRefreshDesk={handleRefreshDeskDefault}
              onGroupQuoteSaved={handleGroupQuoteSaved}
            />
          )}

          {tab === "orders" && (
            <FactoryOrdersTab
              b2bLang={b2bLang}
              factory={factory}
              memberRole={member.role}
              permissions={permissions}
              orders={orders}
              activeOrder={activeOrder}
              orderDetailLoadingId={orderDetailLoadingId}
              orderBusyId={orderBusyId}
              orderMessage={orderMessage}
              onSelectOrder={setSelectedOrderId}
              onAdvanceOrder={handleAdvanceOrder}
              onResetDemoOrder={handleResetDemoOrder}
              onOpenAiWithTool={openAiWithTool}
              onUnauthorized={handleFactoryUnauthorized}
              onOrderMessage={setOrderMessage}
            />
          )}

          {tab === "team" && (
            <FactoryTeamTab
              memberRole={member.role}
              permissions={permissions}
              isDemoProtected={isDemoProtected}
              members={members}
              onMembersChange={setMembers}
              onUnauthorized={handleFactoryUnauthorized}
              onBusyChange={handleChildBusyChange}
            />
          )}

          {tab === "profile" && (
            <FactoryProfileTab
              b2bLang={b2bLang}
              factory={factory}
              memberRole={member.role}
              permissions={permissions}
              isDemoProtected={isDemoProtected}
              reviews={desk.reviews}
              privacyShield={desk.privacyShield}
              onFactoryUpdated={handleFactoryUpdated}
              onUnauthorized={handleFactoryUnauthorized}
              onBusyChange={handleChildBusyChange}
            />
          )}
        </main>
      </div>

      {/* Zhihu Factory Export Case Study Draft Modal (lazy-computed only when open) */}
      {factoryDraftOpen && factoryDraft && (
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
      )}

      {/* Dockable / Floating Foshan Factory AI Copilot (Two-Stage SSE + AbortController) */}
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
