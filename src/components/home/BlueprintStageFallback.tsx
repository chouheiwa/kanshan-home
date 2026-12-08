"use client";

import { memo, useMemo } from "react";
import {
  SCENE_LOADING_COPY,
  activeMilestoneIndex,
  buildBlueprintSvgModel,
  stageLabelFor,
  type SceneLoadingState,
} from "@/lib/home/sceneLoading";
import type { CatalogItem, Floorplan, Lang, Placement } from "@/lib/home/types";

export type BlueprintStageFallbackProps = {
  floorplan: Floorplan | null | undefined;
  placements?: Placement[];
  catalog?: Map<string, CatalogItem>;
  lang: Lang;
  loadingState: SceneLoadingState;
  /** "loading" = frosted 3D progress overlay over instant blueprint; "plan2d" = clean full-clarity 2D blueprint escape hatch. */
  mode: "loading" | "plan2d";
  /** Offset right padding on desktop when Demo Director dock occupies the right side. */
  withDemoDock?: boolean;
  onSwitchTo2D: () => void;
  onSwitchTo3D: () => void;
  onRetry3D: () => void;
};

export const BlueprintStageFallback = memo(function BlueprintStageFallback({
  floorplan,
  placements,
  catalog,
  lang,
  loadingState,
  mode,
  withDemoDock = false,
  onSwitchTo2D,
  onSwitchTo3D,
  onRetry3D,
}: BlueprintStageFallbackProps) {
  const copy = SCENE_LOADING_COPY[lang] ?? SCENE_LOADING_COPY["zh-Hans"];
  const model = useMemo(
    () => buildBlueprintSvgModel(floorplan, lang, placements, catalog),
    [floorplan, lang, placements, catalog],
  );

  const isReady = loadingState.stage === "ready";
  const isError = loadingState.stage === "error";
  const isStalled = loadingState.stage === "stalled";
  const isRecovery = isError || isStalled;
  const activeStep = activeMilestoneIndex(loadingState.stage);
  const stageText = stageLabelFor(loadingState.stage, lang);
  const isPlan2D = mode === "plan2d";

  return (
    <div
      className={[
        "bp-stage-overlay",
        isPlan2D ? "bp-stage-overlay--plan2d" : "bp-stage-overlay--loading",
        isReady ? "bp-stage-overlay--ready" : "",
        withDemoDock ? "bp-stage-overlay--with-demo" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-testid="scene-blueprint-fallback"
      data-loading-stage={loadingState.stage}
      data-fallback-mode={mode}
      aria-hidden={isReady ? true : undefined}
    >
      {/* Subtle architectural blueprint paper grid */}
      <div className="bp-grid-bg" aria-hidden="true" />

      {/* 0ms Instant Architectural Floorplan SVG Silhouette (or wireframe skeleton) */}
      <div className="bp-svg-wrap" aria-hidden={!isPlan2D}>
        <svg
          className={`bp-svg${model.hasFloorplan ? "" : " bp-svg--skeleton"}`}
          viewBox={model.viewBox}
          preserveAspectRatio="xMidYMid meet"
          role={isPlan2D ? "img" : undefined}
          aria-label={isPlan2D ? copy.instantPlanBadge : undefined}
        >
          {/* Room fills & crisp architectural walls */}
          {model.rooms.map((r) => (
            <g key={r.id}>
              <polygon
                points={r.points}
                fill={r.fill}
                stroke={isPlan2D ? "#1E293B" : "#3B82F6"}
                strokeOpacity={isPlan2D ? 0.85 : model.hasFloorplan ? 0.55 : 0.35}
                strokeWidth={isPlan2D ? model.strokeW * 1.15 : model.strokeW}
                strokeLinejoin="round"
              />
            </g>
          ))}

          {/* Furniture ghost footprints */}
          {model.furniture.map((f) => (
            <g key={f.uid} transform={`translate(${f.x} ${f.z}) rotate(${f.rot})`}>
              <rect
                x={-f.w / 2}
                y={-f.d / 2}
                width={f.w}
                height={f.d}
                rx={Math.min(f.w, f.d) * 0.12}
                fill={isPlan2D ? "rgba(0, 102, 255, 0.08)" : "rgba(0, 102, 255, 0.05)"}
                stroke={isPlan2D ? "#2563EB" : "#60A5FA"}
                strokeOpacity={isPlan2D ? 0.52 : 0.35}
                strokeWidth={model.strokeW * 0.55}
              />
            </g>
          ))}

          {/* Window glazing double-ticks */}
          {model.windows.map((w, idx) => (
            <line
              key={`w-${idx}`}
              x1={w.x1}
              y1={w.y1}
              x2={w.x2}
              y2={w.y2}
              stroke="#0EA5E9"
              strokeWidth={model.strokeW * 1.45}
              strokeLinecap="round"
              strokeOpacity={isPlan2D ? 0.9 : 0.65}
            />
          ))}

          {/* Door openings */}
          {model.doors.map((d, idx) => (
            <line
              key={`d-${idx}`}
              x1={d.x1}
              y1={d.y1}
              x2={d.x2}
              y2={d.y2}
              stroke="#FFFFFF"
              strokeWidth={model.strokeW * 1.35}
              strokeLinecap="butt"
              strokeDasharray={`${model.strokeW * 1.6} ${model.strokeW * 0.9}`}
            />
          ))}

          {/* Room labels & area annotations */}
          {model.hasFloorplan &&
            model.rooms.map((r) => (
              <g key={`lbl-${r.id}`} className="bp-room-text-group">
                <text
                  x={r.cx}
                  y={r.cz - model.fontSize * 0.12}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={model.fontSize}
                  fontWeight={600}
                  fill={isPlan2D ? "#0F172A" : "#334155"}
                  fillOpacity={isPlan2D ? 0.9 : 0.62}
                >
                  {r.name}
                </text>
                {r.areaM2 > 0 && (
                  <text
                    x={r.cx}
                    y={r.cz + model.fontSize * 0.96}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={model.fontSize * 0.78}
                    fontWeight={500}
                    fill={isPlan2D ? "#475569" : "#64748B"}
                    fillOpacity={isPlan2D ? 0.88 : 0.56}
                  >
                    {`${r.areaM2} m²`}
                  </text>
                )}
              </g>
            ))}
        </svg>
      </div>

      {/* Mode A: Frosted Floating 3D Loading Status Card */}
      {!isPlan2D && (
        <div className="bp-card-anchor">
          <div
            className={`bp-load-card${isRecovery ? " bp-load-card--recovery" : ""}`}
            role="status"
            aria-live="polite"
            data-testid="scene-loading-card"
          >
            <div className="bp-card-top">
              <span className="bp-pill-badge">
                <span className={`bp-pulse-dot${isRecovery ? " is-warn" : ""}`} aria-hidden="true" />
                <span>{copy.blueprintBadge}</span>
                {model.hasFloorplan && model.totalAreaM2 > 0 && (
                  <span className="bp-badge-meta">
                    {`${model.totalAreaM2} m² · ${copy.roomsUnit(model.roomCount)}`}
                  </span>
                )}
              </span>
              {!isError && (
                <span className="bp-pct-badge" data-testid="scene-loading-pct">
                  {`${loadingState.progressPct}%`}
                </span>
              )}
            </div>

            <div className="bp-stage-row">
              {!isRecovery ? (
                <span className="bp-spinner" aria-hidden="true" />
              ) : (
                <span className="bp-warn-icon" aria-hidden="true">!</span>
              )}
              <p className="bp-stage-title" data-testid="scene-loading-stage-text">
                {model.hasFloorplan ? stageText : copy.skeletonSubtitle}
              </p>
            </div>

            {!isError && (
              <div
                className="bp-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={loadingState.progressPct}
                aria-label={stageText}
              >
                <div
                  className={`bp-progress-fill${isStalled ? " is-stalled" : ""}`}
                  style={{ width: `${Math.max(6, Math.min(100, loadingState.progressPct))}%` }}
                />
              </div>
            )}

            {!isRecovery && (
              <div className="bp-milestones" aria-hidden="true">
                {copy.milestones.map((label, idx) => {
                  const stepNum = idx + 1;
                  const done = activeStep > stepNum;
                  const active = activeStep === stepNum;
                  return (
                    <span
                      key={label}
                      className={`bp-milestone${done ? " is-done" : active ? " is-active" : ""}`}
                    >
                      <span className="bp-milestone-dot">{done ? "✓" : stepNum}</span>
                      <span>{label}</span>
                    </span>
                  );
                })}
              </div>
            )}

            {loadingState.isSlowNetwork && !isRecovery && (
              <p className="bp-slow-hint" data-testid="scene-slow-network-hint">
                {copy.slowHint}
              </p>
            )}

            {isStalled && (
              <p className="bp-recovery-hint" data-testid="scene-stalled-hint">
                {copy.stalledHint}
              </p>
            )}

            {isError && (
              <p className="bp-recovery-hint" data-testid="scene-error-hint">
                {copy.errorHint}
              </p>
            )}

            <div className="bp-card-actions">
              {isRecovery && (
                <button
                  type="button"
                  className="bp-btn bp-btn--primary"
                  data-testid="scene-retry-3d-btn"
                  onClick={onRetry3D}
                >
                  {copy.retry3d}
                </button>
              )}
              <button
                type="button"
                className={`bp-btn${isRecovery ? " bp-btn--secondary" : " bp-btn--escape"}`}
                data-testid="scene-fallback-2d-btn"
                onClick={onSwitchTo2D}
              >
                {copy.switchTo2d}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mode B: Instant 2D Floorplan Escape Hatch (non-blocking corner status pill) */}
      {isPlan2D && (
        <div className="bp-plan2d-hud" data-testid="scene-instant-2d-hud">
          <span className="bp-plan2d-tag">
            <span className="bp-pulse-dot" aria-hidden="true" />
            <span>{copy.instantPlanBadge}</span>
            {model.hasFloorplan && model.totalAreaM2 > 0 && (
              <span className="bp-badge-meta">
                {`${model.totalAreaM2} m² · ${copy.roomsUnit(model.roomCount)}`}
              </span>
            )}
          </span>
          <div className="bp-plan2d-actions">
            {isRecovery ? (
              <button
                type="button"
                className="bp-btn bp-btn--primary bp-btn--sm"
                data-testid="scene-retry-3d-btn"
                onClick={() => {
                  onRetry3D();
                  onSwitchTo3D();
                }}
              >
                {copy.retry3d}
              </button>
            ) : (
              <button
                type="button"
                className="bp-btn bp-btn--secondary bp-btn--sm"
                data-testid="scene-back-to-3d-btn"
                onClick={onSwitchTo3D}
              >
                {isReady ? copy.backTo3d : `${copy.bgLoading3d} ${loadingState.progressPct}%`}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
