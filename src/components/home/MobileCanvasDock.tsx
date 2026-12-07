"use client";

import { useEffect } from "react";
import { Icon } from "./ui";
import {
  countActiveMobileDrawerTools,
  formatMobileStagePill,
  MOBILE_DOCK_COPY,
  type MobileDockOverlay,
} from "@/lib/home/mobileStudioToolbar";
import {
  getRenovationPhaseMeta,
  RENOVATION_PHASES,
  type HouseStage,
} from "@/lib/home/renovationStages";
import type { Lang } from "@/lib/home/types";

export type MobileCanvasDockProps = {
  lang: Lang;
  viewport: "design" | "plan" | "panorama" | "walk" | "photo";
  demoActive: boolean;
  overlay: MobileDockOverlay;
  onOverlayChange: (next: MobileDockOverlay) => void;

  // 4-Stage renovation state
  houseStage: HouseStage;
  onSelectHouseStage: (stage: HouseStage) => void;

  // Quick toggles on single-row capsule
  xray: boolean;
  onToggleXray: () => void;
  nightMode: boolean;
  onToggleDayNight: () => void;

  // Drawer tools state & actions
  cutaway: boolean;
  onToggleCutaway: () => void;
  showWifiHeatmap: boolean;
  onToggleWifiHeatmap: () => void;
  showHvacOverlay: boolean;
  onToggleHvacOverlay: () => void;
  bookmarkBarOpen: boolean;
  bookmarkCount: number;
  onToggleBookmarks: () => void;
  onToggleFullscreen: () => void;
  hasImportedFloorplan: boolean;
  buildAnimPlaying: boolean;
  onReplayBuildAnim: () => void;

  freeLightPlaceActive: boolean;
  onToggleFreeLight: () => void;
  measureActive: boolean;
  onToggleMeasure: () => void;
  brushMode: "brush" | "eyedropper" | null;
  onToggleBrush: () => void;
  wallEditOpen: boolean;
  onOpenWallEdit: () => void;
  isGuest: boolean;
  busyLocked: boolean;
  onOpenAssetUpload: () => void;
  locked: boolean;
  undoCount: number;
  redoCount: number;
  onUndo: () => void;
  onRedo: () => void;

  // One-tap reset active drawer modes
  onResetDefaultView: () => void;
  closeLabel: string;
};

/** Compact SVG icons tuned specifically for the mobile single-row capsule & 3-col tool tiles */
function DockSvg({ kind, size = 16 }: { kind: string; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };
  switch (kind) {
    case "bolt":
      return (
        <svg {...common}>
          <path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12L13 2Z" />
        </svg>
      );
    case "sun":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
        </svg>
      );
    case "moon":
      return (
        <svg {...common}>
          <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
        </svg>
      );
    case "tools":
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.8" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.8" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.8" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.8" />
        </svg>
      );
    case "caret":
      return (
        <svg {...common} strokeWidth={2.2}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      );
    case "cutaway":
      return (
        <svg {...common}>
          <path d="M3.5 10.5 12 5l8.5 5.5v8L12 22l-8.5-3.5v-8Z" />
          <path d="M3.5 10.5 12 15l8.5-4.5M12 15v7" />
        </svg>
      );
    case "wifi":
      return (
        <svg {...common}>
          <path d="M5 12.6a10 10 0 0 1 14 0" />
          <path d="M8.5 16.1a5.2 5.2 0 0 1 7 0" />
          <path d="M2.2 9.4a14 14 0 0 1 19.6 0" />
          <circle cx="12" cy="19.5" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "hvac":
      return (
        <svg {...common}>
          <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "camera":
      return (
        <svg {...common}>
          <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-2h5.2l1.3 2h1.6A2.5 2.5 0 0 1 20 8.5v9A2.5 2.5 0 0 1 17.5 20h-11A2.5 2.5 0 0 1 4 17.5v-9Z" />
          <circle cx="12" cy="13" r="3.2" />
        </svg>
      );
    case "lamp":
      return (
        <svg {...common}>
          <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.7.6 1.3 1.4 1.5 2.4h4.6c.2-1 .8-1.8 1.5-2.4A6 6 0 0 0 12 3Z" />
        </svg>
      );
    case "ruler":
      return (
        <svg {...common}>
          <path d="m16.5 3.5 4 4-13 13-4-4 13-13Z" />
          <path d="m13.5 6.5 2 2M10.5 9.5l2 2M7.5 12.5l2 2" />
        </svg>
      );
    case "brush":
      return (
        <svg {...common}>
          <path d="m18.5 3.5 2 2-9.5 9.5-2-2 9.5-9.5Z" />
          <path d="M9 13c-2.2.3-3.5 1.8-3.8 4.2-.2 1.2-1.1 2-2.2 2.3 1.8 1.2 4.6 1.2 6.5-.5 1.1-1 1.6-2.4 1.5-4" />
        </svg>
      );
    case "wall":
      return (
        <svg {...common}>
          <rect x="3.5" y="4.5" width="17" height="15" rx="1.8" />
          <path d="M3.5 9.5h17M3.5 14.5h17M12 4.5v5M8.5 9.5v5M15.5 9.5v5M12 14.5v5" />
        </svg>
      );
    case "undo":
      return (
        <svg {...common}>
          <path d="M9 7 4 12l5 5" />
          <path d="M4 12h10.5a5.5 5.5 0 0 1 0 11H11" />
        </svg>
      );
    case "redo":
      return (
        <svg {...common}>
          <path d="m15 7 5 5-5 5" />
          <path d="M20 12H9.5a5.5 5.5 0 0 0 0 11H13" />
        </svg>
      );
    case "replay":
      return (
        <svg {...common}>
          <path d="M12 3 19.5 7.3v9.4L12 21l-7.5-4.3V7.3L12 3Z" />
          <path d="M12 12v9M12 12l7.5-4.7M12 12 4.5 7.3" />
        </svg>
      );
    default:
      return null;
  }
}

/**
 * Single-row floating translucent capsule bar rendered on mobile (<768px)
 * directly above the bottom navigation bar (<= 44px height).
 */
export function MobileCanvasCapsule(props: Pick<
  MobileCanvasDockProps,
  | "lang"
  | "viewport"
  | "demoActive"
  | "overlay"
  | "onOverlayChange"
  | "houseStage"
  | "xray"
  | "onToggleXray"
  | "nightMode"
  | "onToggleDayNight"
  | "cutaway"
  | "showWifiHeatmap"
  | "showHvacOverlay"
  | "bookmarkBarOpen"
  | "freeLightPlaceActive"
  | "measureActive"
  | "brushMode"
  | "wallEditOpen"
>) {
  const {
    lang,
    viewport,
    demoActive,
    overlay,
    onOverlayChange,
    houseStage,
    xray,
    onToggleXray,
    nightMode,
    onToggleDayNight,
    cutaway,
    showWifiHeatmap,
    showHvacOverlay,
    bookmarkBarOpen,
    freeLightPlaceActive,
    measureActive,
    brushMode,
    wallEditOpen,
  } = props;

  const phaseMeta = getRenovationPhaseMeta(houseStage);
  const activeToolCount = countActiveMobileDrawerTools({
    viewport,
    cutaway,
    showWifiHeatmap,
    showHvacOverlay,
    bookmarkBarOpen,
    freeLightPlaceActive,
    measureActive,
    brushActive: Boolean(brushMode),
    wallEditOpen,
  });

  return (
    <div
      className="wb-mobile-dock"
      role="toolbar"
      aria-label={MOBILE_DOCK_COPY.dockAriaLabel[lang]}
      data-testid="mobile-canvas-dock"
    >
      {!demoActive && (
        <button
          type="button"
          className={`wb-mdock-btn wb-mdock-stage${overlay === "stage" ? " open" : ""}`}
          aria-expanded={overlay === "stage"}
          aria-haspopup="dialog"
          data-testid="mobile-dock-stage-btn"
          onClick={() => onOverlayChange(overlay === "stage" ? null : "stage")}
        >
          <span
            className="wb-mdock-stage-dot"
            style={{ background: phaseMeta.accentColor }}
            aria-hidden="true"
          />
          <span className="wb-mdock-label">{formatMobileStagePill(houseStage, lang)}</span>
          <span className="wb-mdock-caret" aria-hidden="true">
            <DockSvg kind="caret" size={12} />
          </span>
        </button>
      )}

      <button
        type="button"
        className={`wb-mdock-btn${xray ? " on" : ""}`}
        aria-pressed={xray}
        data-testid="mobile-dock-xray-btn"
        onClick={() => {
          onOverlayChange(null);
          onToggleXray();
        }}
      >
        <DockSvg kind="bolt" size={14} />
        <span className="wb-mdock-label">{MOBILE_DOCK_COPY.xrayShort[lang]}</span>
      </button>

      <button
        type="button"
        className={`wb-mdock-btn${nightMode ? " on-night" : ""}`}
        aria-pressed={nightMode}
        data-testid="mobile-dock-daynight-btn"
        onClick={() => {
          onOverlayChange(null);
          onToggleDayNight();
        }}
      >
        <DockSvg kind={nightMode ? "moon" : "sun"} size={14} />
        <span className="wb-mdock-label">
          {nightMode ? MOBILE_DOCK_COPY.nightOnShort[lang] : MOBILE_DOCK_COPY.dayNightShort[lang]}
        </span>
      </button>

      <button
        type="button"
        className={`wb-mdock-btn wb-mdock-tools${overlay === "tools" ? " open" : ""}${activeToolCount > 0 ? " has-active" : ""}`}
        aria-expanded={overlay === "tools"}
        aria-haspopup="dialog"
        data-testid="mobile-dock-tools-btn"
        onClick={() => onOverlayChange(overlay === "tools" ? null : "tools")}
      >
        <DockSvg kind="tools" size={14} />
        <span className="wb-mdock-label">{MOBILE_DOCK_COPY.toolsShort[lang]}</span>
        <span className="wb-mdock-caret" aria-hidden="true">
          <DockSvg kind="caret" size={12} />
        </span>
        {activeToolCount > 0 && (
          <span
            className="wb-mdock-badge"
            data-testid="mobile-dock-tools-badge"
            aria-label={`${activeToolCount}`}
          >
            {activeToolCount}
          </span>
        )}
      </button>
    </div>
  );
}

/**
 * Root-mounted mobile (<768px) popovers & sheets for the 4-stage selector and 3-column tools grid.
 * Rendered at `.wb-shell` root so `position: fixed` is never clipped by canvas overflow rules.
 */
export function MobileCanvasOverlays(props: MobileCanvasDockProps) {
  const {
    lang,
    viewport,
    overlay,
    onOverlayChange,
    houseStage,
    onSelectHouseStage,
    cutaway,
    onToggleCutaway,
    showWifiHeatmap,
    onToggleWifiHeatmap,
    showHvacOverlay,
    onToggleHvacOverlay,
    bookmarkBarOpen,
    bookmarkCount,
    onToggleBookmarks,
    onToggleFullscreen,
    hasImportedFloorplan,
    buildAnimPlaying,
    onReplayBuildAnim,
    freeLightPlaceActive,
    onToggleFreeLight,
    measureActive,
    onToggleMeasure,
    brushMode,
    onToggleBrush,
    wallEditOpen,
    onOpenWallEdit,
    isGuest,
    busyLocked,
    onOpenAssetUpload,
    locked,
    undoCount,
    redoCount,
    onUndo,
    onRedo,
    onResetDefaultView,
    closeLabel,
  } = props;

  useEffect(() => {
    if (!overlay) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOverlayChange(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [overlay, onOverlayChange]);

  if (!overlay) return null;

  const activeToolCount = countActiveMobileDrawerTools({
    viewport,
    cutaway,
    showWifiHeatmap,
    showHvacOverlay,
    bookmarkBarOpen,
    freeLightPlaceActive,
    measureActive,
    brushActive: Boolean(brushMode),
    wallEditOpen,
  });

  if (overlay === "stage") {
    return (
      <div
        className="wb-mobile-overlay-backdrop wb-mobile-stage-backdrop"
        data-testid="mobile-stage-backdrop"
        onClick={() => onOverlayChange(null)}
      >
        <div
          className="wb-mobile-stage-popover"
          role="dialog"
          aria-modal="true"
          aria-label={MOBILE_DOCK_COPY.stagePopoverTitle[lang]}
          data-testid="mobile-stage-popover"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="wb-mstage-head">
            <span className="wb-mstage-title">{MOBILE_DOCK_COPY.stagePopoverTitle[lang]}</span>
            <button
              type="button"
              className="wb-moverlay-close"
              aria-label={closeLabel}
              onClick={() => onOverlayChange(null)}
            >
              <Icon name="close" size={15} />
            </button>
          </div>
          <div className="wb-mstage-grid" role="radiogroup" aria-label={MOBILE_DOCK_COPY.stagePopoverTitle[lang]}>
            {RENOVATION_PHASES.map((ph) => {
              const active = houseStage === ph.id;
              return (
                <button
                  key={ph.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`mobile-stage-card-${ph.id}`}
                  className={`wb-mstage-card${active ? " active" : ""}`}
                  style={
                    {
                      "--stage-accent": ph.accentColor,
                      "--stage-bg": ph.badgeBg,
                    } as React.CSSProperties
                  }
                  onClick={() => {
                    onSelectHouseStage(ph.id);
                    onOverlayChange(null);
                  }}
                >
                  <div className="wb-mstage-card-top">
                    <span className="wb-mstage-num" style={{ background: ph.accentColor }}>
                      {ph.order}
                    </span>
                    <strong className="wb-mstage-name">{ph.shortTitle[lang]}</strong>
                    {active && (
                      <span className="wb-mstage-check" aria-hidden="true">
                        <Icon name="check" size={13} />
                      </span>
                    )}
                  </div>
                  <p className="wb-mstage-desc">{ph.description[lang]}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // overlay === "tools"
  return (
    <div
      className="wb-mobile-overlay-backdrop wb-mobile-tools-backdrop"
      data-testid="mobile-tools-backdrop"
      onClick={() => onOverlayChange(null)}
    >
      <div
        className="wb-mobile-tools-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={MOBILE_DOCK_COPY.toolsSheetTitle[lang]}
        data-testid="mobile-tools-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="wb-mtools-handle-btn"
          aria-label={closeLabel}
          onClick={() => onOverlayChange(null)}
        >
          <span className="wb-sheet-handle" aria-hidden="true" />
        </button>

        <div className="wb-mtools-head">
          <div className="wb-mtools-head-left">
            <h3 className="wb-mtools-title">{MOBILE_DOCK_COPY.toolsSheetTitle[lang]}</h3>
            {activeToolCount > 0 && (
              <span className="wb-mtools-active-pill">
                {activeToolCount} {MOBILE_DOCK_COPY.activeCountSuffix[lang]}
              </span>
            )}
          </div>
          <div className="wb-mtools-head-right">
            {activeToolCount > 0 && (
              <button
                type="button"
                className="wb-mtools-reset-btn"
                data-testid="mobile-tools-reset-btn"
                onClick={() => {
                  onResetDefaultView();
                  onOverlayChange(null);
                }}
              >
                {MOBILE_DOCK_COPY.resetDefaultView[lang]}
              </button>
            )}
            <button
              type="button"
              className="wb-moverlay-close"
              aria-label={closeLabel}
              onClick={() => onOverlayChange(null)}
            >
              <Icon name="close" size={15} />
            </button>
          </div>
        </div>

        <div className="wb-mtools-body">
          {/* Group 1: Spatial Analysis & View */}
          <div className="wb-mtools-group">
            <div className="wb-mtools-group-label">{MOBILE_DOCK_COPY.groupAnalysis[lang]}</div>
            <div className="wb-mtools-grid">
              <button
                type="button"
                className={`wb-mtool-tile${viewport === "design" && cutaway ? " on" : ""}`}
                aria-pressed={viewport === "design" && cutaway}
                disabled={viewport !== "design"}
                data-testid="mobile-tool-cutaway"
                onClick={onToggleCutaway}
              >
                <span className="wb-mtool-icon">
                  <DockSvg kind="cutaway" size={19} />
                </span>
                <span className="wb-mtool-name">{MOBILE_DOCK_COPY.toolCutaway[lang]}</span>
              </button>

              <button
                type="button"
                className={`wb-mtool-tile${showWifiHeatmap ? " on" : ""}`}
                aria-pressed={showWifiHeatmap}
                data-testid="mobile-tool-wifi"
                onClick={onToggleWifiHeatmap}
              >
                <span className="wb-mtool-icon">
                  <DockSvg kind="wifi" size={19} />
                </span>
                <span className="wb-mtool-name">{MOBILE_DOCK_COPY.toolWifi[lang]}</span>
              </button>

              <button
                type="button"
                className={`wb-mtool-tile${showHvacOverlay ? " on" : ""}`}
                aria-pressed={showHvacOverlay}
                data-testid="mobile-tool-hvac"
                onClick={onToggleHvacOverlay}
              >
                <span className="wb-mtool-icon">
                  <DockSvg kind="hvac" size={19} />
                </span>
                <span className="wb-mtool-name">{MOBILE_DOCK_COPY.toolHvac[lang]}</span>
              </button>

              <button
                type="button"
                className={`wb-mtool-tile${bookmarkBarOpen ? " on" : ""}`}
                aria-pressed={bookmarkBarOpen}
                data-testid="mobile-tool-bookmarks"
                onClick={() => {
                  onToggleBookmarks();
                  onOverlayChange(null);
                }}
              >
                <span className="wb-mtool-icon">
                  <DockSvg kind="camera" size={19} />
                </span>
                <span className="wb-mtool-name">
                  {MOBILE_DOCK_COPY.toolBookmarks[lang]}
                  {bookmarkCount > 0 ? ` (${bookmarkCount})` : ""}
                </span>
              </button>

              <button
                type="button"
                className="wb-mtool-tile"
                data-testid="mobile-tool-fullscreen"
                onClick={() => {
                  onOverlayChange(null);
                  onToggleFullscreen();
                }}
              >
                <span className="wb-mtool-icon">
                  <Icon name="fullscreen" size={18} />
                </span>
                <span className="wb-mtool-name">{MOBILE_DOCK_COPY.toolFullscreen[lang]}</span>
              </button>

              {hasImportedFloorplan && (
                <button
                  type="button"
                  className={`wb-mtool-tile${buildAnimPlaying ? " on" : ""}`}
                  data-testid="mobile-tool-replay"
                  onClick={() => {
                    onOverlayChange(null);
                    onReplayBuildAnim();
                  }}
                >
                  <span className="wb-mtool-icon">
                    <DockSvg kind="replay" size={19} />
                  </span>
                  <span className="wb-mtool-name">{MOBILE_DOCK_COPY.toolReplayBuild[lang]}</span>
                </button>
              )}
            </div>
          </div>

          {/* Group 2: Interactive Edit & Tools */}
          <div className="wb-mtools-group">
            <div className="wb-mtools-group-label">{MOBILE_DOCK_COPY.groupEdit[lang]}</div>
            <div className="wb-mtools-grid">
              <button
                type="button"
                className={`wb-mtool-tile${freeLightPlaceActive ? " on" : ""}`}
                aria-pressed={freeLightPlaceActive}
                data-testid="mobile-tool-freelight"
                onClick={() => {
                  onOverlayChange(null);
                  onToggleFreeLight();
                }}
              >
                <span className="wb-mtool-icon">
                  <DockSvg kind="lamp" size={19} />
                </span>
                <span className="wb-mtool-name">{MOBILE_DOCK_COPY.toolFreeLight[lang]}</span>
              </button>

              <button
                type="button"
                className={`wb-mtool-tile${measureActive ? " on" : ""}`}
                aria-pressed={measureActive}
                data-testid="mobile-tool-measure"
                onClick={() => {
                  onOverlayChange(null);
                  onToggleMeasure();
                }}
              >
                <span className="wb-mtool-icon">
                  <DockSvg kind="ruler" size={19} />
                </span>
                <span className="wb-mtool-name">{MOBILE_DOCK_COPY.toolMeasure[lang]}</span>
              </button>

              <button
                type="button"
                className={`wb-mtool-tile${brushMode ? " on" : ""}`}
                aria-pressed={Boolean(brushMode)}
                data-testid="mobile-tool-brush"
                onClick={() => {
                  onOverlayChange(null);
                  onToggleBrush();
                }}
              >
                <span className="wb-mtool-icon">
                  <DockSvg kind="brush" size={19} />
                </span>
                <span className="wb-mtool-name">{MOBILE_DOCK_COPY.toolBrush[lang]}</span>
              </button>

              {viewport === "plan" && (
                <button
                  type="button"
                  className={`wb-mtool-tile${wallEditOpen ? " on" : ""}`}
                  aria-pressed={wallEditOpen}
                  data-testid="mobile-tool-walledit"
                  onClick={() => {
                    onOverlayChange(null);
                    onOpenWallEdit();
                  }}
                >
                  <span className="wb-mtool-icon">
                    <DockSvg kind="wall" size={19} />
                  </span>
                  <span className="wb-mtool-name">{MOBILE_DOCK_COPY.toolWallEdit[lang]}</span>
                </button>
              )}

              <button
                type="button"
                className="wb-mtool-tile"
                disabled={busyLocked}
                data-testid="mobile-tool-upload"
                onClick={() => {
                  onOverlayChange(null);
                  onOpenAssetUpload();
                }}
              >
                <span className="wb-mtool-icon">
                  <Icon name="upload" size={18} />
                </span>
                <span className="wb-mtool-name">
                  {isGuest ? "🔒 " : ""}
                  {MOBILE_DOCK_COPY.toolUpload[lang]}
                </span>
              </button>

              <button
                type="button"
                className="wb-mtool-tile"
                disabled={locked || undoCount === 0}
                data-testid="mobile-tool-undo"
                onClick={onUndo}
              >
                <span className="wb-mtool-icon">
                  <DockSvg kind="undo" size={18} />
                </span>
                <span className="wb-mtool-name">
                  {MOBILE_DOCK_COPY.toolUndo[lang]}
                  {undoCount > 0 ? ` (${undoCount})` : ""}
                </span>
              </button>

              <button
                type="button"
                className="wb-mtool-tile"
                disabled={locked || redoCount === 0}
                data-testid="mobile-tool-redo"
                onClick={onRedo}
              >
                <span className="wb-mtool-icon">
                  <DockSvg kind="redo" size={18} />
                </span>
                <span className="wb-mtool-name">
                  {MOBILE_DOCK_COPY.toolRedo[lang]}
                  {redoCount > 0 ? ` (${redoCount})` : ""}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
