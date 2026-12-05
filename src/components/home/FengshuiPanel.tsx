"use client";

// 格局风水抽屉面板：纯白 Coohom 风格 · 罗盘刻度盘 + 评分环 + 双视角发现卡 + 一键空间化解。
import { useMemo, useState } from "react";
import type { FengshuiFinding, FengshuiReport, FengshuiSeverity } from "@/lib/home/fengshui";
import type { Lang } from "@/lib/home/types";
import { T } from "./i18n";
import { SegmentedTabs } from "./PanelPrimitives";
import { Icon } from "./ui";

type Filter = "all" | "warn" | "good";

const SEV_TONE: Record<FengshuiSeverity, "warn" | "plain" | "ok"> = { warning: "warn", advisory: "plain", good: "ok" };

function CompassDial({ northDeg, sitting, facing, hasBearing, lang }: { northDeg: number; sitting: string; facing: string; hasBearing: boolean; lang: Lang }) {
  const t = (k: keyof typeof T) => T[k][lang];
  return (
    <div className="fs-compass" data-testid="fs-compass">
      <svg width={86} height={86} viewBox="0 0 100 100" role="img" aria-label={`${t("fsSitting")}${sitting} ${t("fsFacing")}${facing}`}>
        <circle cx={50} cy={50} r={46} fill="#FFFFFF" stroke="#E2E8F0" strokeWidth={1.5} />
        <circle cx={50} cy={50} r={38} fill="none" stroke="#EEF2F6" strokeWidth={1} />
        {Array.from({ length: 24 }).map((_, i) => {
          const a = (i * 15 * Math.PI) / 180;
          const major = i % 6 === 0;
          const r0 = major ? 38 : 42;
          return (
            <line
              key={i}
              x1={50 + Math.sin(a) * r0}
              y1={50 - Math.cos(a) * r0}
              x2={50 + Math.sin(a) * 45}
              y2={50 - Math.cos(a) * 45}
              stroke={major ? "#94A3B8" : "#CBD5E1"}
              strokeWidth={major ? 1.6 : 1}
            />
          );
        })}
        <g transform={`rotate(${northDeg} 50 50)`}>
          <path d="M50 12 L55 44 L50 40 L45 44 Z" fill="#DC2626" />
          <path d="M50 88 L55 56 L50 60 L45 56 Z" fill="#CBD5E1" />
          <text x={50} y={9} textAnchor="middle" fontSize={9} fontWeight={700} fill="#DC2626">N</text>
        </g>
        <circle cx={50} cy={50} r={3.2} fill="#111827" />
      </svg>
      <div className="fs-compass-meta">
        <span className="fs-bearing-chip" data-testid="fs-bearing">
          {t("fsSitting")}{sitting} · {t("fsFacing")}{facing}
        </span>
        <span className="muted tiny">{hasBearing ? `${northDeg}°` : t("fsNorthNotSet")}</span>
      </div>
    </div>
  );
}

function ScoreRing({ score, grade, lang }: { score: number; grade: string; lang: Lang }) {
  const t = (k: keyof typeof T) => T[k][lang];
  const r = 34;
  const c = 2 * Math.PI * r;
  const tone = score >= 85 ? "#059669" : score >= 70 ? "#2563EB" : score >= 55 ? "#D97706" : "#DC2626";
  return (
    <div className="fs-score" data-testid="fs-score">
      <svg width={92} height={92} viewBox="0 0 92 92" role="img" aria-label={`${t("fsScore")} ${score}/100`}>
        <circle cx={46} cy={46} r={r} fill="none" stroke="#EEF2F6" strokeWidth={7} />
        <circle
          cx={46}
          cy={46}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`}
          transform="rotate(-90 46 46)"
          style={{ transition: "stroke-dasharray 600ms cubic-bezier(0.22, 1, 0.36, 1), stroke 400ms" }}
        />
        <text x={46} y={44} textAnchor="middle" fontSize={24} fontWeight={700} fill="#111827" className="fs-score-num">{score}</text>
        <text x={46} y={60} textAnchor="middle" fontSize={9} fill="#64748B">/ 100</text>
      </svg>
      <div className="fs-score-meta">
        <b>{t("fsScore")}</b>
        <span className="fs-grade" style={{ color: tone }}>{grade}</span>
      </div>
    </div>
  );
}

export function FengshuiPanel({
  report,
  lang,
  activeFindingId,
  onSelectFinding,
  showOverlay,
  onToggleOverlay,
  onApplyRemedy,
  applyingId,
  locked,
  onAskAi,
  onBlockedAction,
}: {
  report: FengshuiReport;
  lang: Lang;
  activeFindingId: string | null;
  onSelectFinding: (id: string | null) => void;
  showOverlay: boolean;
  onToggleOverlay: (v: boolean) => void;
  onApplyRemedy: (findingId: string) => void;
  applyingId?: string | null;
  locked?: boolean;
  onAskAi: () => void;
  onBlockedAction?: (actionLabel: string) => void;
}) {
  const t = (k: keyof typeof T) => T[k][lang];
  const [filter, setFilter] = useState<Filter>("all");
  const shown = useMemo(() => {
    if (filter === "warn") return report.findings.filter((f) => f.severity !== "good");
    if (filter === "good") return report.findings.filter((f) => f.severity === "good");
    return report.findings;
  }, [report, filter]);

  const sevTag = (s: FengshuiSeverity) => (s === "warning" ? t("fsWarningTag") : s === "advisory" ? t("fsAdvisoryTag") : t("fsGoodTag"));

  return (
    <div className="fs-panel" data-testid="fs-panel">
      <div className="soft-card fs-head-card">
        <div className="fs-head-row">
          <CompassDial
            northDeg={report.compass.northDeg}
            sitting={report.compass.sittingLabel[lang]}
            facing={report.compass.facingLabel[lang]}
            hasBearing={report.compass.hasBearing}
            lang={lang}
          />
          <ScoreRing score={report.score} grade={report.gradeLabel[lang]} lang={lang} />
        </div>
        <div className="fs-counters">
          <span className="fs-counter warn"><i />{report.counts.warning + report.counts.advisory} {t("fsRemedyCount")}</span>
          <span className="fs-counter ok"><i />{report.counts.good} {t("fsGoodCount")}</span>
        </div>
        {report.entry?.inferred && <p className="muted tiny fs-inferred">{t("fsEntryInferred")}</p>}
        <button
          type="button"
          className={`fs-overlay-toggle${showOverlay ? " on" : ""}`}
          aria-pressed={showOverlay}
          disabled={locked}
          data-testid="fs-overlay-toggle"
          onClick={() => onToggleOverlay(!showOverlay)}
        >
          <Icon name="compass" size={14} />
          <span>{t("fsOverlayToggle")}</span>
          <em className="fs-switch" aria-hidden="true"><i /></em>
        </button>
      </div>

      <SegmentedTabs<Filter>
        value={filter}
        onChange={setFilter}
        ariaLabel={t("railFengshui")}
        compact
        items={[
          { id: "all", label: t("fsFilterAll"), badge: report.findings.length },
          { id: "warn", label: t("fsFilterWarn"), badge: report.counts.warning + report.counts.advisory, badgeTone: "warn", testId: "fs-filter-warn" },
          { id: "good", label: t("fsFilterGood"), badge: report.counts.good, badgeTone: "ok", testId: "fs-filter-good" },
        ]}
      />

      <div className="fs-cards">
        {shown.map((f) => (
          <FindingCard
            key={f.id}
            f={f}
            lang={lang}
            active={activeFindingId === f.id}
            applying={applyingId === f.id}
            locked={locked}
            hasBlockedHandler={Boolean(onBlockedAction)}
            sevTag={sevTag(f.severity)}
            onSelect={() => onSelectFinding(activeFindingId === f.id ? null : f.id)}
            onApply={() => {
              if (locked && onBlockedAction) {
                onBlockedAction(f.action?.label[lang] ?? t("fsOneClick"));
                return;
              }
              onApplyRemedy(f.id);
            }}
          />
        ))}
        {!shown.length && <p className="muted small fs-empty">—</p>}
      </div>

      <button
        type="button"
        className="btn-pill primary fs-ask-ai"
        data-testid="fs-ask-ai"
        disabled={locked && !onBlockedAction}
        onClick={() => {
          if (locked && onBlockedAction) {
            onBlockedAction(t("fsAskAi"));
            return;
          }
          onAskAi();
        }}
      >
        <Icon name="chat" size={14} />
        <span>{t("fsAskAi")}</span>
      </button>
      {locked && <p className="muted tiny fs-readonly">{t("fsReadOnlyHint")}</p>}
      <p className="fs-disclaimer muted tiny">{report.disclaimer[lang]}</p>
    </div>
  );
}

function FindingCard({
  f,
  lang,
  active,
  applying,
  locked,
  hasBlockedHandler,
  sevTag,
  onSelect,
  onApply,
}: {
  f: FengshuiFinding;
  lang: Lang;
  active: boolean;
  applying: boolean;
  locked?: boolean;
  hasBlockedHandler?: boolean;
  sevTag: string;
  onSelect: () => void;
  onApply: () => void;
}) {
  const t = (k: keyof typeof T) => T[k][lang];
  return (
    <article
      className={`fs-card sev-${f.severity}${active ? " active" : ""}`}
      data-testid="fs-finding-card"
      data-finding-id={f.id}
      data-severity={f.severity}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      role="button"
      tabIndex={0}
      aria-pressed={active}
    >
      <header className="fs-card-head">
        <span className={`chip ${SEV_TONE[f.severity]} fs-sev-chip`}>{sevTag}</span>
        <h4>{f.title[lang]}</h4>
        {f.ruleId === "wealth_corner_spot" && <span className="fs-wealth-dot" aria-hidden="true" />}
      </header>
      <div className="fs-dual">
        <p className="fs-trad">
          <b>{t("fsTraditional")}</b>
          <span>{f.traditional[lang]}</span>
        </p>
        <p className="fs-sci">
          <b>{t("fsScientific")}</b>
          <span>{f.scientific[lang]}</span>
        </p>
      </div>
      {f.advice && <p className="fs-advice muted small">{f.advice[lang]}</p>}
      {f.action && (
        <button
          type="button"
          className="btn-pill small fs-remedy-btn"
          disabled={applying || (locked && !hasBlockedHandler)}
          title={f.action.label[lang]}
          data-testid="fs-remedy-btn"
          onClick={(e) => {
            e.stopPropagation();
            onApply();
          }}
        >
          {applying ? "…" : t("fsOneClick")}
        </button>
      )}
    </article>
  );
}