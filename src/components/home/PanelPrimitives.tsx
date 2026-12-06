"use client";

// Modern Pure-White Tech unified panel primitives shared across Stage 1–8 workbench drawers.
import type { ReactNode } from "react";
import type { Lang } from "@/lib/home/types";

export type PanelStatus = "idle" | "unsaved" | "saving" | "saved" | "error";

const STATUS_COPY: Record<Exclude<PanelStatus, "idle">, Record<Lang, string>> = {
  unsaved: { en: "Unsaved changes", "zh-Hans": "有未保存更改", "zh-Hant": "有未儲存更改", ja: "未保存の変更あり" },
  saving: { en: "Saving…", "zh-Hans": "保存中…", "zh-Hant": "儲存中…", ja: "保存中…" },
  saved: { en: "Saved", "zh-Hans": "已保存", "zh-Hant": "已儲存", ja: "保存済み" },
  error: { en: "Save failed", "zh-Hans": "保存失败", "zh-Hant": "儲存失敗", ja: "保存失敗" },
};

/** Unified editorial panel header: serif title, plain-language subtitle, status pill, and wrapping action bar. */
export function PanelHeader({
  title,
  subtitle,
  status,
  statusText,
  lang = "zh-Hans",
  actions,
}: {
  title: string;
  subtitle?: string;
  status?: PanelStatus;
  statusText?: string;
  lang?: Lang;
  actions?: ReactNode;
}) {
  const showStatus = status && status !== "idle";
  const label = statusText ?? (showStatus ? STATUS_COPY[status][lang] : "");
  const tone = status === "saved" ? "ok" : status === "error" ? "risk" : status === "unsaved" ? "warn" : "plain";

  return (
    <header className="ks-panel-head">
      <div className="ks-panel-head-main">
        <div className="ks-panel-title-row">
          <h3 className="ks-panel-title serif">{title}</h3>
          {showStatus && (
            <span className={`chip ${tone} ks-status-chip`} role="status">
              {status === "saved" ? `✓ ${label}` : label}
            </span>
          )}
        </div>
        {subtitle && <p className="ks-panel-sub muted">{subtitle}</p>}
      </div>
      {actions && <div className="ks-panel-actions">{actions}</div>}
    </header>
  );
}

export type SegmentedTabOption<T extends string> = {
  id: T;
  label: string;
  badge?: number | string;
  badgeTone?: "plain" | "ok" | "warn" | "risk";
  testId?: string;
};

/** Unified segmented tab control (.ks-segmented) shared across all Stage 1–11 panels. */
export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = "",
  compact = false,
  columns,
}: {
  items: readonly SegmentedTabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  className?: string;
  compact?: boolean;
  /** Render as a multi-row grid (2 or 3 columns) so labels never truncate in narrow sidebars. */
  columns?: 2 | 3;
}) {
  return (
    <div
      className={`ks-segmented${compact ? " compact" : ""}${columns ? ` cols-${columns}` : ""}${className ? ` ${className}` : ""}`}
      role="tablist"
      aria-label={ariaLabel}
      data-count={items.length}
    >
      {items.map((item) => {
        const active = item.id === value;
        const showBadge = item.badge !== undefined && item.badge !== 0 && item.badge !== "";
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={active ? "active" : undefined}
            data-testid={item.testId}
            onClick={() => onChange(item.id)}
          >
            <span>{item.label}</span>
            {showBadge && <em className={`tab-badge ${item.badgeTone ?? "plain"}`}>{item.badge}</em>}
          </button>
        );
      })}
    </div>
  );
}

export type MetricItem = {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "default" | "ok" | "warn" | "risk";
};

/** Compact tabular KPI strip using warm-gallery tokens. */
export function MetricStrip({
  items,
  className = "",
}: {
  items: readonly MetricItem[];
  className?: string;
}) {
  return (
    <div className={`ks-metrics${className ? ` ${className}` : ""}`}>
      {items.map((m, idx) => (
        <div key={idx} className={`ks-metric${m.tone && m.tone !== "default" ? ` tone-${m.tone}` : ""}`}>
          <small>{m.label}</small>
          <b>{m.value}</b>
          {m.sub && <span className="muted tiny">{m.sub}</span>}
        </div>
      ))}
    </div>
  );
}

/** Progressive-disclosure wrapper for engineering/mm/CNC/circuit details (collapsed by default). */
export function CollapsibleAdvanced({
  title,
  badge,
  defaultOpen = false,
  className = "",
  children,
}: {
  title: string;
  badge?: string | number;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details className={`ks-advanced${className ? ` ${className}` : ""}`} open={defaultOpen}>
      <summary>
        <span className="ks-advanced-title">{title}</span>
        {badge !== undefined && <span className="chip plain">{badge}</span>}
      </summary>
      <div className="ks-advanced-body">{children}</div>
    </details>
  );
}
