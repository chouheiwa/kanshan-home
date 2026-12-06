"use client";

// 佛山工厂实时履约进度卡片：挂载于 Studio 右侧「落单」抽屉与 /d/[id] 导出页。
// 通过 GET /api/designs/[id]/factory-progress 无刷新拉取佛山车间 6 阶段排产进度与审计流水。
import { useCallback, useEffect, useRef, useState } from "react";
import { isDomesticMarket } from "@/lib/home/markets";
import type { Lang } from "@/lib/home/types";

type StageKey = "confirmed" | "cutting" | "edge_banding" | "qc_passed" | "packed" | "shipped";

type FactoryEvent = {
  actorName: string;
  actorRole: string;
  fromStage: string | null;
  toStage: StageKey;
  note: string;
  photoUrl?: string;
  createdAt: string;
};

type FactoryOrderProgress = {
  orderId: string;
  rfqNo: string | null;
  title: string;
  factoryName: string;
  factoryCity: string;
  stage: StageKey;
  stageLabel: string;
  stageIndex: number;
  totalStages: number;
  etaDays: number | null;
  itemCount: number;
  cutlistSummary: {
    boardCount: number;
    utilizationPct: number;
    boardSpec: string;
    hardwareSummary: string;
    packagingNote: string;
  } | null;
  updatedAt: string;
  events: FactoryEvent[];
};

const STAGES: { key: StageKey; label: Record<Lang, string> }[] = [
  { key: "confirmed", label: { en: "Confirmed", "zh-Hans": "已确认", "zh-Hant": "已確認", ja: "受注確定" } },
  { key: "cutting", label: { en: "Cutting", "zh-Hans": "开料下料", "zh-Hant": "開料下料", ja: "板材カット" } },
  { key: "edge_banding", label: { en: "Edge Band", "zh-Hans": "封边打孔", "zh-Hant": "封邊打孔", ja: "エッジ・加工" } },
  { key: "qc_passed", label: { en: "QC Passed", "zh-Hans": "质检通过", "zh-Hant": "質檢通過", ja: "検品合格" } },
  { key: "packed", label: { en: "Packed", "zh-Hans": "打包入柜", "zh-Hant": "打包入櫃", ja: "梱包・積込" } },
  { key: "shipped", label: { en: "Shipped", "zh-Hans": "已装船出海", "zh-Hant": "已裝船出海", ja: "出航済み" } },
];

const STAGES_CN: { key: StageKey; label: Record<Lang, string> }[] = [
  { key: "confirmed", label: { en: "Confirmed", "zh-Hans": "已确认", "zh-Hant": "已確認", ja: "受注確定" } },
  { key: "cutting", label: { en: "Cutting", "zh-Hans": "开料下料", "zh-Hant": "開料下料", ja: "板材カット" } },
  { key: "edge_banding", label: { en: "Edge Band", "zh-Hans": "封边打孔", "zh-Hant": "封邊打孔", ja: "エッジ・加工" } },
  { key: "qc_passed", label: { en: "QC Passed", "zh-Hans": "质检通过", "zh-Hant": "質檢通過", ja: "検品合格" } },
  { key: "packed", label: { en: "Protective Pack", "zh-Hans": "防撞打包", "zh-Hant": "防撞打包", ja: "保護梱包" } },
  { key: "shipped", label: { en: "Line Dispatched", "zh-Hans": "专线发运", "zh-Hant": "專線發運", ja: "国内発送済み" } },
];

const STAGE_LABEL_MAP: Record<string, Record<Lang, string>> = Object.fromEntries(
  STAGES.map((s) => [s.key, s.label]),
);
const STAGE_LABEL_MAP_CN: Record<string, Record<Lang, string>> = Object.fromEntries(
  STAGES_CN.map((s) => [s.key, s.label]),
);

const L = {
  title: {
    en: "Foshan Factory Live Fulfillment",
    "zh-Hans": "佛山工厂实时履约进度",
    "zh-Hant": "佛山工廠即時履約進度",
    ja: "仏山工場リアルタイム製造進捗",
  },
  refresh: {
    en: "Refresh Progress",
    "zh-Hans": "刷新工厂进度",
    "zh-Hant": "重新整理進度",
    ja: "進捗を更新",
  },
  refreshing: {
    en: "Syncing…",
    "zh-Hans": "同步中…",
    "zh-Hant": "同步中…",
    ja: "同期中…",
  },
  openPortal: {
    en: "Open Factory Portal /factory ↗",
    "zh-Hans": "打开工厂工作台 /factory ↗",
    "zh-Hant": "開啟工廠工作台 /factory ↗",
    ja: "工場ポータル /factory ↗",
  },
  stepOf: {
    en: "Stage {cur}/{total}",
    "zh-Hans": "第 {cur}/{total} 道工序",
    "zh-Hant": "第 {cur}/{total} 道工序",
    ja: "工程 {cur}/{total}",
  },
  eta: {
    en: "Est. {days}d to port",
    "zh-Hans": "预计 {days} 天出仓",
    "zh-Hant": "預計 {days} 日出倉",
    ja: "出荷まで約 {days} 日",
  },
  items: {
    en: "{n} pcs",
    "zh-Hans": "{n} 件批次",
    "zh-Hant": "{n} 件批次",
    ja: "{n} 点",
  },
  cutlistBadge: {
    en: "1220×2440 Nesting · {boards} boards · {pct}% yield",
    "zh-Hans": "1220×2440 开料 · {boards} 张板 · 利用率 {pct}%",
    "zh-Hant": "1220×2440 開料 · {boards} 張板 · 利用率 {pct}%",
    ja: "1220×2440 裁断 · {boards} 枚 · 歩留 {pct}%",
  },
  cutlistPending: {
    en: "Awaiting factory CNC cutlist",
    "zh-Hans": "等待工厂拆单回传",
    "zh-Hant": "等待工廠拆單回傳",
    ja: "工場のCNC裁断データ待ち",
  },
  autoSync: {
    en: "Auto-sync every 5s · Updated {time}",
    "zh-Hans": "每 5 秒自动同步 · 上次更新 {time}",
    "zh-Hant": "每 5 秒自動同步 · 上次更新 {time}",
    ja: "5秒ごと自動同期 · 最終更新 {time}",
  },
  auditHeading: {
    en: "Latest Workshop Audit Trail",
    "zh-Hans": "最新佛山车间工序流水",
    "zh-Hant": "最新佛山車間工序流水",
    ja: "最新の工場工程ログ",
  },
  emptyTitle: {
    en: "No Foshan factory production order linked yet",
    "zh-Hans": "当前方案尚未关联佛山车间排产单",
    "zh-Hant": "目前方案尚未關聯佛山車間排產單",
    ja: "仏山工場の製造オーダーはまだ紐付いていません",
  },
  emptyDesc: {
    en: "Export your anonymized Chinese RFQ and send it to a Foshan partner factory (or join an estate group order). Once confirmed in /factory, all 6 production milestones and CNC nesting yields sync back here live.",
    "zh-Hans": "导出脱敏中文询价单发给佛山合作厂（或加入同楼盘拼单），工厂在 /factory 确认接单并推进开料、封边、质检、装船后，6 道工序进度与板材利用率会实时同步回这里。",
    "zh-Hant": "匯出脫敏中文詢價單發俾佛山合作廠（或加入同屋苑拼單），工廠喺 /factory 確認接單並推進開料、封邊、質檢、裝船後，6 道工序進度會即時同步返嚟。",
    ja: "匿名化された中国語見積依頼書を仏山工場へ送信（または近隣まとめ注文へ参加）し、/factory で受注確定すると6工程の進捗がリアルタイム同期されます。",
  },
  emptyDescCn: {
    en: "Export your anonymized Chinese RFQ and send it to a Foshan partner factory (or join a compound group buy). Once confirmed in /factory, all 6 production milestones and CNC nesting yields sync back here live.",
    "zh-Hans": "导出脱敏中文询价单发给佛山合作厂（或加入同小区团购拼单），工厂在 /factory 确认接单并推进开料、封边、质检、国内专线发运后，6 道工序进度与板材利用率会实时同步回这里。",
    "zh-Hant": "匯出脫敏中文詢價單發俾佛山合作廠（或加入同小區團購拼單），工廠喺 /factory 確認接單並推進開料、封邊、質檢、國內專線發運後，6 道工序進度會即時同步返嚟。",
    ja: "匿名化された中国語見積依頼書を仏山工場へ送信し、/factory で受注確定すると国内直納までの6工程がリアルタイム同期されます。",
  },
  etaCn: {
    en: "Est. {days}d dispatch",
    "zh-Hans": "预计 {days} 天发车",
    "zh-Hant": "預計 {days} 日發車",
    ja: "発送まで約 {days} 日",
  },
  exportRfqLink: {
    en: "View RFQ & Export Sheet ↗",
    "zh-Hans": "查看中文询价单 ↗",
    "zh-Hant": "查看中文詢價單 ↗",
    ja: "見積依頼書を見る ↗",
  },
  privacyNote: {
    en: "Bilateral sync · Only anonymized workshop stages shown (zero personal PII sent to factories)",
    "zh-Hans": "双边实时同步 · 仅回传车间脱敏工序，业主姓名/住址零泄露给工厂",
    "zh-Hant": "雙邊即時同步 · 僅回傳車間脫敏工序，業主私隱零洩露",
    ja: "双方向リアルタイム同期 · 工場工程のみ反映（個人情報は非開示）",
  },
  syncedAt: {
    en: "Synced",
    "zh-Hans": "已同步",
    "zh-Hant": "已同步",
    ja: "同期済",
  },
  loadError: {
    en: "Could not sync factory progress right now.",
    "zh-Hans": "暂时无法同步佛山工厂进度，请稍后重试。",
    "zh-Hant": "暫時無法同步佛山工廠進度，請稍後重試。",
    ja: "現在工場の進捗を同期できません。",
  },
  syncOffline: {
    en: "Offline / sync interrupted, retrying automatically",
    "zh-Hans": "离线/同步中断，将自动重试",
    "zh-Hant": "離線/同步中斷，將自動重試",
    ja: "オフライン / 同期待ち（自動再試行中）",
  },
} satisfies Record<string, Record<Lang, string>>;

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--:--";
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mi}:${ss}`;
}

function stageText(stage: string | null, lang: Lang, domestic = false): string {
  if (!stage) return "";
  return (domestic ? STAGE_LABEL_MAP_CN : STAGE_LABEL_MAP)[stage]?.[lang] ?? stage;
}

const ACTIVE_POLL_INTERVAL_MS = 5000;
const IDLE_POLL_INTERVAL_MS = 30_000;

export function FactoryFulfillmentCard({
  designId,
  lang,
  variant = "drawer",
  market,
}: {
  designId: string;
  lang: Lang;
  variant?: "drawer" | "export";
  market?: string;
}) {
  const cn = isDomesticMarket(market);
  const stages = cn ? STAGES_CN : STAGES;
  const [orders, setOrders] = useState<FactoryOrderProgress[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncedAt, setSyncedAt] = useState<string>("");
  const [syncFailed, setSyncFailed] = useState(false);
  const [error, setError] = useState("");
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const etagRef = useRef<string | null>(null);
  const hasActiveOrders = orders.length > 0;
  const t = (k: keyof typeof L) => L[k][lang];

  const fetchProgress = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      if (!opts?.silent) setSyncing(true);
      if (!opts?.silent) setError("");
      try {
        const headers: HeadersInit = etagRef.current ? { "If-None-Match": etagRef.current } : {};
        const res = await fetch(`/api/designs/${encodeURIComponent(designId)}/factory-progress`, {
          cache: "no-store",
          headers,
          signal: AbortSignal.timeout(12_000),
        });
        if (res.status === 304) {
          if (!mountedRef.current) return;
          setSyncedAt(new Date().toISOString());
          setSyncFailed(false);
          setError("");
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const nextEtag = res.headers.get("etag");
        if (nextEtag) etagRef.current = nextEtag;
        const data = (await res.json()) as { orders?: FactoryOrderProgress[]; syncedAt?: string };
        if (!mountedRef.current) return;
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        setSyncedAt(data.syncedAt ?? new Date().toISOString());
        setSyncFailed(false);
        setError("");
      } catch {
        if (!mountedRef.current) return;
        setSyncFailed(true);
        if (!opts?.silent) setError(L.loadError[lang]);
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current) {
          setLoaded(true);
          if (!opts?.silent) setSyncing(false);
        }
      }
    },
    [designId, lang],
  );

  useEffect(() => {
    mountedRef.current = true;
    etagRef.current = null;
    void fetchProgress();
    return () => {
      mountedRef.current = false;
    };
  }, [fetchProgress]);

  useEffect(() => {
    const intervalMs = hasActiveOrders ? ACTIVE_POLL_INTERVAL_MS : IDLE_POLL_INTERVAL_MS;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchProgress({ silent: true });
      }
    }, intervalMs);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchProgress({ silent: true });
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [fetchProgress, hasActiveOrders]);

  return (
    <section
      className={`s3-sync-card${variant === "export" ? " s3-sync-card--export" : ""}`}
      data-testid="factory-fulfillment-card"
      aria-label={t("title")}
    >
      <div className="s3-sync-head">
        <div className="s3-sync-title-wrap">
          <span
            className={`s3-sync-live-dot${syncFailed ? " offline" : ""}`}
            data-sync-status={syncFailed ? "offline" : "live"}
            style={syncFailed ? { background: "#dc2626", boxShadow: "none", animation: "none" } : undefined}
            aria-hidden="true"
          />
          <h3 className="s3-sync-title">{t("title")}</h3>
          {syncFailed ? (
            <span
              className="chip warn"
              role="status"
              data-testid="factory-progress-offline-badge"
              style={{ fontSize: 12 }}
            >
              {t("syncOffline")}
            </span>
          ) : (
            syncedAt && (
              <span className="s3-sync-synced" title={syncedAt} data-testid="factory-progress-autosync">
                {t("autoSync").replace("{time}", formatClock(syncedAt))}
              </span>
            )
          )}
        </div>
        <div className="s3-sync-actions no-print">
          <button
            type="button"
            className="s3-sync-btn"
            data-testid="factory-progress-refresh"
            disabled={syncing}
            onClick={() => void fetchProgress()}
          >
            <span className={syncing ? "s3-sync-spin" : ""} aria-hidden="true">↻</span>{" "}
            {syncing ? t("refreshing") : t("refresh")}
          </button>
          <a
            className="s3-sync-link"
            href="/factory"
            target="_blank"
            rel="noreferrer"
            data-testid="factory-progress-portal-link"
          >
            {t("openPortal")}
          </a>
        </div>
      </div>

      {error && (
        <div className="s3-sync-error" role="alert">
          {error}
        </div>
      )}

      {!loaded && !error && (
        <div className="s3-sync-loading">
          <span>{t("refreshing")}</span>
        </div>
      )}

      {loaded && !error && orders.length === 0 && (
        <div className="s3-sync-empty" data-testid="factory-progress-empty">
          <div className="s3-sync-empty-title">{t("emptyTitle")}</div>
          <p className="s3-sync-empty-desc">{t(cn ? "emptyDescCn" : "emptyDesc")}</p>
          <div className="s3-sync-empty-actions no-print">
            {variant === "drawer" && (
              <a className="s3-sync-btn" href={`/d/${designId}`} target="_blank" rel="noreferrer">
                {t("exportRfqLink")}
              </a>
            )}
            <a className="s3-sync-link" href="/factory" target="_blank" rel="noreferrer">
              {t("openPortal")}
            </a>
          </div>
        </div>
      )}

      {loaded && orders.length > 0 && (
        <div className="s3-sync-orders">
          {orders.map((ord) => (
            <article key={ord.orderId} className="s3-sync-order" data-testid={`factory-order-${ord.orderId}`}>
              <div className="s3-sync-order-top">
                <div className="s3-sync-order-badges">
                  <span className="s3-sync-factory-badge">
                    {ord.factoryName} · {ord.factoryCity}
                  </span>
                  {ord.rfqNo && <code className="s3-sync-rfq">{ord.rfqNo}</code>}
                </div>
                <div className="s3-sync-order-meta">
                  <span className="s3-sync-stage-pill" data-stage={ord.stage}>
                    {stageText(ord.stage, lang, cn)} · {t("stepOf").replace("{cur}", String(ord.stageIndex + 1)).replace("{total}", String(ord.totalStages))}
                  </span>
                </div>
              </div>

              <div className="s3-sync-order-title">
                <strong>{ord.title}</strong>
                <span className="s3-sync-order-sub">
                  {t("items").replace("{n}", String(ord.itemCount))}
                  {ord.etaDays !== null ? ` · ${t(cn ? "etaCn" : "eta").replace("{days}", String(ord.etaDays))}` : ""}
                </span>
              </div>

              {/* 6-Stage Responsive Horizontal Stepper */}
              <ol className="s3-sync-stepper" aria-label={t("title")}>
                {stages.map((st, idx) => {
                  const state = idx < ord.stageIndex ? "done" : idx === ord.stageIndex ? "current" : "upcoming";
                  return (
                    <li key={st.key} className={`s3-sync-step ${state}`} data-stage-step={st.key} data-state={state}>
                      <span className="s3-sync-step-node" aria-hidden="true">
                        {state === "done" ? "✓" : idx + 1}
                      </span>
                      <span className="s3-sync-step-label">{st.label[lang]}</span>
                    </li>
                  );
                })}
              </ol>

              {/* Cutlist Board Utilization Badge */}
              <div className="s3-sync-cutlist">
                {ord.cutlistSummary ? (
                  <>
                    <span className="s3-sync-cutlist-badge">
                      {t("cutlistBadge")
                        .replace("{boards}", String(ord.cutlistSummary.boardCount))
                        .replace("{pct}", String(ord.cutlistSummary.utilizationPct))}
                    </span>
                    {ord.cutlistSummary.boardSpec && (
                      <span className="s3-sync-cutlist-spec">{ord.cutlistSummary.boardSpec}</span>
                    )}
                  </>
                ) : (
                  <span className="s3-sync-cutlist-spec" data-testid="cutlist-pending">
                    {t("cutlistPending")}
                  </span>
                )}
              </div>

              {/* Latest Workshop Audit Trail */}
              {ord.events.length > 0 && (
                <div className="s3-sync-audit">
                  <div className="s3-sync-audit-head">{t("auditHeading")}</div>
                  <ul className="s3-sync-events">
                    {ord.events.slice(0, 3).map((ev, idx) => (
                      <li key={`${ev.createdAt}-${idx}`} className="s3-sync-event">
                        <div className="s3-sync-event-line">
                          <strong>{ev.actorName}</strong>
                          <span className="s3-sync-event-arrow">
                            {ev.fromStage ? `${stageText(ev.fromStage, lang, cn)} → ` : ""}
                            <b>{stageText(ev.toStage, lang, cn)}</b>
                          </span>
                          <time className="s3-sync-event-time">{formatTime(ev.createdAt)}</time>
                        </div>
                        {ev.note && <div className="s3-sync-event-note">{ev.note}</div>}
                        {ev.photoUrl && (
                          <div style={{ marginTop: 6 }}>
                            <a href={ev.photoUrl} target="_blank" rel="noreferrer" title="查看车间质检实拍大图">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`${ev.photoUrl}?thumb=1`}
                                alt="佛山车间质检/包装实拍"
                                loading="lazy"
                                decoding="async"
                                data-testid="factory-event-photo"
                                style={{
                                  width: 120,
                                  height: 84,
                                  objectFit: "cover",
                                  borderRadius: 6,
                                  border: "1px solid #cbd5e1",
                                  display: "block",
                                }}
                              />
                            </a>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <p className="s3-sync-foot">{t("privacyNote")}</p>
    </section>
  );
}
