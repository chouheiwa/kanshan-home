// Pure deterministic 2D Blueprint -> 3D Extrusion Build Animation engine.
// Shared across Scene3D (60fps useFrame transforms), Studio (HUD & triggers),
// NewHome (one-shot handoff marker), and unit tests.

export type BuildAnimPhase = "idle" | "scan" | "extrude" | "camera" | "done";

export type BuildAnimStageSpec = {
  totalSec: number;
  scanStartSec: number;
  scanEndSec: number;
  extrudeStartSec: number;
  extrudeEndSec: number;
  openingStartSec: number;
  openingEndSec: number;
  cameraStartSec: number;
  cameraEndSec: number;
  wallMinScaleY: number;
};

export const BUILD_ANIM_SPEC: BuildAnimStageSpec = {
  totalSec: 2.4,
  scanStartSec: 0.0,
  scanEndSec: 0.65,
  extrudeStartSec: 0.55,
  extrudeEndSec: 1.65,
  openingStartSec: 1.1,
  openingEndSec: 1.75,
  cameraStartSec: 1.25,
  cameraEndSec: 2.4,
  wallMinScaleY: 0.02,
};

export type BuildAnimSnapshot = {
  elapsedSec: number;
  progress: number;
  phase: BuildAnimPhase;
  scanProgress: number;
  scanActive: boolean;
  openingReveal: number;
  cameraTilt: number;
  blueprintGridOpacity: number;
  done: boolean;
};

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function rangeProgress(elapsedSec: number, startSec: number, endSec: number): number {
  if (endSec <= startSec) return elapsedSec >= endSec ? 1 : 0;
  return clamp01((elapsedSec - startSec) / (endSec - startSec));
}

/**
 * Evaluate the global phase and channel values for a given animation timestamp.
 */
export function evaluateBuildAnim(elapsedSec: number, spec: BuildAnimStageSpec = BUILD_ANIM_SPEC): BuildAnimSnapshot {
  const t = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  const progress = clamp01(t / spec.totalSec);
  const done = t >= spec.totalSec;

  const scanProgress = rangeProgress(t, spec.scanStartSec, spec.scanEndSec);
  const scanActive = t >= spec.scanStartSec && t <= spec.scanEndSec + 0.12 && !done;
  const openingReveal = easeOutCubic(rangeProgress(t, spec.openingStartSec, spec.openingEndSec));
  const cameraTilt = easeInOutCubic(rangeProgress(t, spec.cameraStartSec, spec.cameraEndSec));

  // Subtle blueprint floor grid stays visible through scan + extrude, fades smoothly during camera tilt
  const blueprintGridOpacity = done
    ? 0
    : t < spec.scanEndSec
      ? 0.22 + 0.18 * Math.sin(scanProgress * Math.PI)
      : (1 - cameraTilt) * 0.28;

  let phase: BuildAnimPhase;
  if (done) phase = "done";
  else if (t < spec.extrudeStartSec) phase = "scan";
  else if (t < spec.cameraStartSec) phase = "extrude";
  else phase = "camera";

  return {
    elapsedSec: t,
    progress,
    phase,
    scanProgress,
    scanActive,
    openingReveal,
    cameraTilt,
    blueprintGridOpacity,
    done,
  };
}

/**
 * Staggered floor room tile reveal during Stage 1 (0.0s ~ 0.65s).
 * Returns 0..1 reveal factor for room `index` of `total`.
 */
export function evaluateRoomFloorReveal(
  elapsedSec: number,
  index: number,
  total: number,
  spec: BuildAnimStageSpec = BUILD_ANIM_SPEC,
): number {
  if (elapsedSec >= spec.scanEndSec) return 1;
  const count = Math.max(1, total);
  const safeIdx = Math.max(0, Math.min(count - 1, index));
  const span = spec.scanEndSec - spec.scanStartSec;
  const staggerShare = count > 1 ? span * 0.42 : 0;
  const itemDur = Math.max(0.18, span - staggerShare);
  const start = spec.scanStartSec + (count > 1 ? (safeIdx / (count - 1)) * staggerShare : 0);
  return easeOutCubic(rangeProgress(elapsedSec, start, start + itemDur));
}

/**
 * Staggered 3D wall extrusion scaleY during Stage 2 (0.55s ~ 1.65s).
 * Anchored at ground y=0, rises smoothly from `wallMinScaleY` (0.02) to 1.0 using easeOutCubic.
 */
export function evaluateWallExtrude(
  elapsedSec: number,
  index: number,
  total: number,
  spec: BuildAnimStageSpec = BUILD_ANIM_SPEC,
): { scaleY: number; glowOpacity: number; localProgress: number } {
  if (elapsedSec >= spec.extrudeEndSec) {
    return { scaleY: 1, glowOpacity: 0, localProgress: 1 };
  }
  if (elapsedSec <= spec.extrudeStartSec) {
    return { scaleY: spec.wallMinScaleY, glowOpacity: 0, localProgress: 0 };
  }
  const count = Math.max(1, total);
  const safeIdx = Math.max(0, Math.min(count - 1, index));
  const windowSec = spec.extrudeEndSec - spec.extrudeStartSec;
  // Gentle stagger across up to 28% of the window so walls rise in a coordinated architectural wave
  const maxStagger = count > 1 ? windowSec * 0.28 : 0;
  const wallDur = Math.max(0.35, windowSec - maxStagger);
  const start = spec.extrudeStartSec + (count > 1 ? (safeIdx / (count - 1)) * maxStagger : 0);
  const raw = rangeProgress(elapsedSec, start, start + wallDur);
  const eased = easeOutCubic(raw);
  const scaleY = spec.wallMinScaleY + (1 - spec.wallMinScaleY) * eased;
  // Soft Zhihu-blue growing ridge glow: bright while rising, fades cleanly as the wall settles at 1.0
  const glowOpacity = raw <= 0 || raw >= 1 ? 0 : Math.sin(raw * Math.PI) * 0.92;
  return { scaleY, glowOpacity, localProgress: raw };
}

/**
 * Interpolate camera position smoothly along a spherical-like orbit arc from near-top-down 2D
 * to the classic 45° 3D bird's-eye view, keeping target `[cx, cy, cz]` centered throughout.
 */
export function interpolateBuildCamera(
  tilt: number,
  topPos: { x: number; y: number; z: number },
  birdPos: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const t = clamp01(tilt);
  // Convert offsets around target into spherical coordinates (radius, polar phi, azimuth theta)
  const dx0 = topPos.x - target.x;
  const dy0 = topPos.y - target.y;
  const dz0 = topPos.z - target.z;
  const r0 = Math.max(0.01, Math.hypot(dx0, dy0, dz0));
  const phi0 = Math.acos(Math.max(-1, Math.min(1, dy0 / r0)));
  const theta0 = Math.atan2(dx0, dz0);

  const dx1 = birdPos.x - target.x;
  const dy1 = birdPos.y - target.y;
  const dz1 = birdPos.z - target.z;
  const r1 = Math.max(0.01, Math.hypot(dx1, dy1, dz1));
  const phi1 = Math.acos(Math.max(-1, Math.min(1, dy1 / r1)));
  const theta1 = Math.atan2(dx1, dz1);

  // Shortest angular arc for azimuth
  let dTheta = theta1 - theta0;
  while (dTheta > Math.PI) dTheta -= Math.PI * 2;
  while (dTheta < -Math.PI) dTheta += Math.PI * 2;

  const r = r0 + (r1 - r0) * t;
  const phi = phi0 + (phi1 - phi0) * t;
  const theta = theta0 + dTheta * t;

  return {
    x: target.x + r * Math.sin(phi) * Math.sin(theta),
    y: target.y + r * Math.cos(phi),
    z: target.z + r * Math.sin(phi) * Math.cos(theta),
  };
}

export const BUILD_ANIM_STORAGE_KEY = (designId: string) => `kanshan:build-anim:${designId}`;

/**
 * Mark a newly created custom-floorplan design so Studio triggers the 2D->3D build animation once on entry.
 */
export function markPendingBuildAnim(designId: string, storage?: Pick<Storage, "setItem"> | null): void {
  if (!designId) return;
  try {
    const store = storage ?? (typeof sessionStorage !== "undefined" ? sessionStorage : null);
    store?.setItem(BUILD_ANIM_STORAGE_KEY(designId), String(Date.now()));
  } catch {}
}

/**
 * Consume either `?buildAnim=1` query param or one-shot sessionStorage flag.
 * Returns `{ shouldPlay, cleanedSearch }` so callers can strip `?buildAnim=1` via history.replaceState
 * and guarantee refreshing the page never replays the intro animation unexpectedly.
 */
export function consumePendingBuildAnim(
  designId: string,
  search: string,
  storage?: Pick<Storage, "getItem" | "removeItem"> | null,
): { shouldPlay: boolean; cleanedSearch: string | null } {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const fromQuery = params.get("buildAnim") === "1" || params.get("buildAnim") === "true";
  let cleanedSearch: string | null = null;
  if (params.has("buildAnim")) {
    params.delete("buildAnim");
    const next = params.toString();
    cleanedSearch = next ? `?${next}` : "";
  }

  let fromStorage = false;
  if (designId) {
    try {
      const store = storage ?? (typeof sessionStorage !== "undefined" ? sessionStorage : null);
      const raw = store?.getItem(BUILD_ANIM_STORAGE_KEY(designId));
      if (raw) {
        store?.removeItem(BUILD_ANIM_STORAGE_KEY(designId));
        const ts = Number(raw);
        // Ignore stale entries older than 5 minutes
        fromStorage = !Number.isFinite(ts) || Date.now() - ts < 5 * 60_000;
      }
    } catch {}
  }

  return { shouldPlay: fromQuery || fromStorage, cleanedSearch };
}
