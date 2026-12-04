"use client";

// Visual Architectural Ceiling Selector Gallery (Modern Kujiale / Coohom aesthetic)
// Renders a 2-column grid of custom architectural cross-section SVG cards for 100% of CEILING_STYLES,
// complete with drop-height annotations, homeowner-friendly tags, active #2563EB highlight + checkmark,
// and a 1-click "进屋仰视 3D 吊顶" interior ceiling inspection CTA.
import { useId } from "react";
import {
  CEILING_STYLES,
  CEILING_STYLE_LABEL,
  fmtMm,
  type CeilingStyle,
} from "@/lib/home/ceilingWall";
import { tr } from "@/lib/home/electric/labels";
import type { I18n, Lang, Units } from "@/lib/home/types";

const G = {
  heading: tr("Ceiling style", "吊顶款式", "吊頂款式", "天井スタイル"),
  lookUpBtn: tr("Look Up 3D Ceiling", "进屋仰视 3D 吊顶", "入屋仰視 3D 吊頂", "室内から天井を見る"),
  exitLookUpBtn: tr("Back to Bird's-Eye 3D", "返回鸟瞰 3D", "返回鳥瞰 3D", "俯瞰 3D へ戻る"),
  dropPrefix: tr("Drop", "下吊", "下吊", "下がり"),
  noDrop: tr("0 mm (No drop)", "0mm 无下吊", "0mm 無下吊", "0mm フラット"),
  selectedAria: tr("Selected", "已选", "已選", "選択中"),
};

type StyleMeta = {
  defaultDropMm: number;
  tags: [I18n, I18n];
};

const STYLE_META: Record<CeilingStyle, StyleMeta> = {
  flat: {
    defaultDropMm: 0,
    tags: [
      tr("Max headroom", "省层高", "省樓底", "天井高確保"),
      tr("Clean & timeless", "极简耐看", "極簡耐看", "ミニマル"),
    ],
  },
  double_eyelid: {
    defaultDropMm: 180,
    tags: [
      tr("Dust-free", "防积灰", "防積塵", "埃が溜まらない"),
      tr("Preserves height", "省层高", "省樓底", "圧迫感なし"),
    ],
  },
  cove: {
    defaultDropMm: 200,
    tags: [
      tr("Hidden LED wash", "见光不见灯", "見光不見燈", "間接照明"),
      tr("Soft ambience", "氛围柔和", "氣氛柔和", "柔らか陰影"),
    ],
  },
  suspended: {
    defaultDropMm: 220,
    tags: [
      tr("No-main-light halo", "无主灯见光不见灯", "無主燈見光不見燈", "間接スリット光"),
      tr("Floating modern", "悬浮高级感", "懸浮高級感", "浮かぶ意匠"),
    ],
  },
};

function CeilingCrossSectionSvg({
  style,
  active,
  dropLabel,
  coveGlow,
}: {
  style: CeilingStyle;
  active: boolean;
  dropLabel: string;
  coveGlow: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const hatchId = `cs-hatch-${uid}`;
  const glowUpId = `cs-glow-up-${uid}`;
  const glowDownId = `cs-glow-dn-${uid}`;
  const coneId = `cs-cone-${uid}`;

  const accentStroke = active ? "#2563EB" : "#475569";
  const gypsumFill = "#FFFFFF";
  const gypsumStroke = active ? "#1E40AF" : "#334155";
  const stepFill = "#F1F5F9";

  return (
    <svg
      className="csg-svg"
      viewBox="0 0 180 96"
      role="img"
      aria-hidden="true"
    >
      <defs>
        <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#CBD5E1" strokeWidth="1.2" />
        </pattern>
        <linearGradient id={glowUpId} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#FDE68A" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={glowDownId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#FDE68A" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={coneId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#FEF3C7" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Interior room background */}
      <rect x="20" y="18" width="140" height="72" fill="#FFFFFF" />

      {/* Structural concrete slab (top) */}
      <rect x="8" y="6" width="164" height="12" fill="#F1F5F9" />
      <rect x="8" y="6" width="164" height="12" fill={`url(#${hatchId})`} />
      <line x1="8" y1="18" x2="172" y2="18" stroke="#94A3B8" strokeWidth="1.2" />

      {/* Left & right structural walls */}
      <rect x="8" y="18" width="12" height="72" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="1" />
      <rect x="160" y="18" width="12" height="72" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="1" />

      {/* Style-specific architectural ceiling cross-section */}
      {style === "flat" && (
        <g>
          {/* Flush gypsum skim / minimal flat ceiling */}
          <rect x="20" y="18" width="140" height="5" fill={gypsumFill} stroke={gypsumStroke} strokeWidth="1.2" />
          {/* Two clean recessed downlights with soft warm beams */}
          {[62, 118].map((cx) => (
            <g key={cx}>
              <polygon points={`${cx - 4},23 ${cx + 4},23 ${cx + 15},66 ${cx - 15},66`} fill={`url(#${coneId})`} />
              <rect x={cx - 5} y="21" width="10" height="3" rx="1" fill="#1E293B" />
              <rect x={cx - 3.5} y="23" width="7" height="1.5" fill="#F59E0B" />
            </g>
          ))}
          {/* Full headroom indicator */}
          <line x1="90" y1="26" x2="90" y2="80" stroke={accentStroke} strokeWidth="0.9" strokeDasharray="2.5 2" />
          <path d="M87.5 30 L90 25.5 L92.5 30" fill="none" stroke={accentStroke} strokeWidth="1" />
          <path d="M87.5 76 L90 80.5 L92.5 76" fill="none" stroke={accentStroke} strokeWidth="1" />
        </g>
      )}

      {style === "double_eyelid" && (
        <g>
          {/* Warm linear wash tucked at inner step */}
          {coveGlow && (
            <>
              <rect x="44" y="21" width="16" height="16" fill={`url(#${glowUpId})`} opacity="0.7" />
              <rect x="120" y="21" width="16" height="16" fill={`url(#${glowUpId})`} opacity="0.7" />
            </>
          )}
          {/* Left double-eyelid: lower outer tier + upper inner tier step */}
          <rect x="20" y="18" width="22" height="24" fill={gypsumFill} stroke={gypsumStroke} strokeWidth="1.2" />
          <rect x="42" y="18" width="13" height="15" fill={stepFill} stroke={gypsumStroke} strokeWidth="1.2" />
          {/* Right double-eyelid: mirrored two-tier step */}
          <rect x="138" y="18" width="22" height="24" fill={gypsumFill} stroke={gypsumStroke} strokeWidth="1.2" />
          <rect x="125" y="18" width="13" height="15" fill={stepFill} stroke={gypsumStroke} strokeWidth="1.2" />
          {/* Warm LED accent dots on step edge */}
          {coveGlow && (
            <>
              <circle cx="55" cy="31" r="2" fill="#F59E0B" />
              <circle cx="125" cy="31" r="2" fill="#F59E0B" />
            </>
          )}
          {/* Two clean downlights in open center vault */}
          {[72, 108].map((cx) => (
            <g key={cx}>
              <polygon points={`${cx - 3.5},19 ${cx + 3.5},19 ${cx + 12},58 ${cx - 12},58`} fill={`url(#${coneId})`} />
              <rect x={cx - 4.5} y="17.5" width="9" height="2.6" rx="0.8" fill="#1E293B" />
            </g>
          ))}
          {/* Drop-height dimension arrow on left edge */}
          <line x1="25" y1="42" x2="48" y2="42" stroke={accentStroke} strokeWidth="0.7" strokeDasharray="2 2" />
          <line x1="48" y1="18" x2="48" y2="42" stroke={accentStroke} strokeWidth="1" />
          <circle cx="48" cy="18" r="1.4" fill={accentStroke} />
          <circle cx="48" cy="42" r="1.4" fill={accentStroke} />
        </g>
      )}

      {style === "cove" && (
        <g>
          {/* Warm indirect upward glow washing across center ceiling vault */}
          <path d="M56 36 L68 18 L112 18 L124 36 Z" fill={`url(#${glowUpId})`} />
          {/* Left perimeter cove box with recessed light-trough lip */}
          <path
            d="M20 18 L52 18 L52 38 L62 38 L62 34 L56 34 L56 43 L20 43 Z"
            fill={gypsumFill}
            stroke={gypsumStroke}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Right perimeter cove box (mirrored) */}
          <path
            d="M160 18 L128 18 L128 38 L118 38 L118 34 L124 34 L124 43 L160 43 Z"
            fill={gypsumFill}
            stroke={gypsumStroke}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Glowing recessed LED strips nested inside pockets */}
          <rect x="54.5" y="34" width="6.5" height="3.2" rx="1" fill="#F59E0B" />
          <rect x="119" y="34" width="6.5" height="3.2" rx="1" fill="#F59E0B" />
          {/* Perimeter recessed downlights */}
          {[36, 144].map((cx) => (
            <g key={cx}>
              <polygon points={`${cx - 3.5},43 ${cx + 3.5},43 ${cx + 11},76 ${cx - 11},76`} fill={`url(#${coneId})`} />
              <rect x={cx - 4.5} y="41.5" width="9" height="2.6" rx="0.8" fill="#1E293B" />
            </g>
          ))}
          {/* Drop dimension marker */}
          <line x1="68" y1="18" x2="68" y2="43" stroke={accentStroke} strokeWidth="0.9" />
          <line x1="64" y1="43" x2="72" y2="43" stroke={accentStroke} strokeWidth="0.9" />
        </g>
      )}

      {style === "suspended" && (
        <g>
          {/* Warm halo LED glow washing down both side walls through shadow gaps */}
          <polygon points="20,24 34,24 34,74 20,74" fill={`url(#${glowDownId})`} />
          <polygon points="146,24 160,24 160,74 146,74" fill={`url(#${glowDownId})`} />
          {/* Steel keel suspension rods */}
          <line x1="56" y1="18" x2="56" y2="27" stroke="#94A3B8" strokeWidth="1.3" />
          <line x1="124" y1="18" x2="124" y2="27" stroke="#94A3B8" strokeWidth="1.3" />
          {/* Floating central gypsum island slab with crisp shadow gap from walls */}
          <rect
            x="34"
            y="27"
            width="112"
            height="15"
            rx="1.5"
            fill={gypsumFill}
            stroke={gypsumStroke}
            strokeWidth="1.3"
          />
          {/* Hidden perimeter LED halo strips tucked at island edges */}
          <rect x="30.5" y="27.5" width="3.5" height="6" rx="1" fill="#F59E0B" />
          <rect x="146" y="27.5" width="3.5" height="6" rx="1" fill="#F59E0B" />
          {/* Flush no-main-light downlight array */}
          {[60, 90, 120].map((cx) => (
            <g key={cx}>
              <polygon points={`${cx - 3.5},42 ${cx + 3.5},42 ${cx + 11},76 ${cx - 11},76`} fill={`url(#${coneId})`} />
              <rect x={cx - 4.5} y="40.5" width="9" height="2.6" rx="0.8" fill="#1E293B" />
            </g>
          ))}
        </g>
      )}

      {/* Drop-height technical annotation pill in bottom-right corner */}
      <g>
        <rect x="106" y="75" width="52" height="14" rx="4" fill={active ? "#EFF6FF" : "#F8FAFC"} stroke={active ? "#93C5FD" : "#CBD5E1"} strokeWidth="0.9" />
        <text
          x="132"
          y="85"
          textAnchor="middle"
          fontSize="7.5"
          fontWeight="600"
          fill={active ? "#1D4ED8" : "#334155"}
        >
          {dropLabel}
        </text>
      </g>
    </svg>
  );
}

export type CeilingStyleGalleryProps = {
  activeStyle: CeilingStyle;
  activeRoomId: string;
  activeRoomName: string;
  currentDropMm: number;
  coveLed: boolean;
  moistureResistant?: boolean;
  units: Units;
  lang: Lang;
  locked: boolean;
  isCeilingLookUpActive?: boolean;
  onSelectStyle: (style: CeilingStyle) => void;
  onToggleCeilingLookUp?: (roomId: string) => void;
};

export function CeilingStyleGallery({
  activeStyle,
  activeRoomId,
  activeRoomName,
  currentDropMm,
  coveLed,
  moistureResistant,
  units,
  lang,
  locked,
  isCeilingLookUpActive = false,
  onSelectStyle,
  onToggleCeilingLookUp,
}: CeilingStyleGalleryProps) {
  const t = (x: I18n) => x[lang];

  const dropAnnotation = (st: CeilingStyle): string => {
    const mm =
      st === activeStyle
        ? currentDropMm
        : st === "flat"
        ? moistureResistant
          ? 120
          : 0
        : STYLE_META[st].defaultDropMm;
    if (mm <= 0) return lang === "en" ? "0 mm" : "0mm";
    const formatted = fmtMm(mm, units).replace(/\s+/g, "");
    return lang === "en" ? `↓ ${formatted}` : `${t(G.dropPrefix)} ${formatted}`;
  };

  return (
    <div className="csg-wrap">
      <div className="csg-header">
        <span className="cw-section-label">{t(G.heading)}</span>
        {onToggleCeilingLookUp && (
          <button
            type="button"
            className={`csg-lookup-btn${isCeilingLookUpActive ? " active" : ""}`}
            data-testid="ceiling-lookup-btn"
            aria-pressed={isCeilingLookUpActive}
            disabled={locked}
            title={`${t(isCeilingLookUpActive ? G.exitLookUpBtn : G.lookUpBtn)} · ${activeRoomName}`}
            onClick={() => onToggleCeilingLookUp(activeRoomId)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {isCeilingLookUpActive ? (
                <>
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                  <line x1="12" y1="22.08" x2="12" y2="12" />
                </>
              ) : (
                <>
                  <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
                  <circle cx="12" cy="12" r="3" />
                </>
              )}
            </svg>
            <span>{t(isCeilingLookUpActive ? G.exitLookUpBtn : G.lookUpBtn)}</span>
          </button>
        )}
      </div>

      <div className="csg-grid" role="group" aria-label={t(G.heading)}>
        {CEILING_STYLES.map((st) => {
          const isActive = activeStyle === st;
          const meta = STYLE_META[st];
          const showCove = st === "cove" || st === "suspended" || (st === "double_eyelid" && (isActive ? coveLed : true));
          return (
            <button
              key={st}
              type="button"
              disabled={locked}
              className={`csg-card${isActive ? " active" : ""}`}
              data-testid={`ceiling-card-${st}`}
              aria-pressed={isActive}
              onClick={() => onSelectStyle(st)}
            >
              {isActive && (
                <span className="csg-check" aria-label={t(G.selectedAria)}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </span>
              )}
              <div className="csg-diagram">
                <CeilingCrossSectionSvg
                  style={st}
                  active={isActive}
                  dropLabel={dropAnnotation(st)}
                  coveGlow={showCove}
                />
              </div>
              <div className="csg-meta">
                <b className="csg-title">{t(CEILING_STYLE_LABEL[st])}</b>
                <div className="csg-tags">
                  {meta.tags.map((tag, idx) => (
                    <span key={idx} className="csg-tag">
                      {t(tag)}
                    </span>
                  ))}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default CeilingStyleGallery;
