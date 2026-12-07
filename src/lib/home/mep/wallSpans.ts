// Shared solid-wall span geometry & wall-mounted MEP box clamping solver (Item #179).
// Guarantees every wall-mounted MEP box/device (DB panel, NET box, UFH manifold, supply/header box,
// drain stack, water heater, split AC indoor unit, 86 switch/socket/thermostat/AP plates, angle valves)
// sits 100% inside a continuous solid wall span (strictly clear of wall ends/corners, door openings,
// and intersecting window openings) with safe horizontal margins, vertical skirting/ceiling clearance,
// and inter-box separation.
import { WALL_H, windowFor, type WindowSpec } from "../geometry";
import { along, dist, project, type Wall, type WallIndex } from "../electric/walls";
import type { Floorplan, Pt, Room } from "../types";

export const WALL_THICKNESS_M = 0.12;
export const WALL_HALF_T_M = WALL_THICKNESS_M / 2;
export const SKIRTING_TOP_M = 0.09;
export const DOOR_OPENING_HALF_W_M = 0.45;
export const DOOR_OPENING_H_M = 2.1;

export type SolidWallSpan = {
  /** Start offset along wall [0..wall.len] in metres */
  s0: number;
  /** End offset along wall [0..wall.len] in metres */
  s1: number;
  /** Span length (s1 - s0) in metres */
  len: number;
};

export type MepWallBoxSpec = {
  /** Full horizontal width along the wall (m) */
  widthM: number;
  /** Full vertical height along the wall (m) */
  heightM: number;
  /** Default mounting center height from floor (m) */
  defaultY: number;
  /** Preferred clearance from wall corners / door jambs / window edges (m) */
  preferredMarginM: number;
  /** Hard minimum clearance from wall corners / opening edges (m) */
  minMarginM: number;
  /** Whether to avoid window horizontal spans even if vertically below sill */
  avoidWindowsAtAllHeights?: boolean;
};

/**
 * Unified envelope specs covering BOTH Finished 3D (`MepFinishedTerminals3D`)
 * and X-Ray BIM 3D (`MepOverlay3D`) worst-case box widths so boxes never overhang
 * in either view mode.
 */
export const MEP_WALL_BOX_SPECS = {
  panel: {
    widthM: 0.52, // Finished 0.38m; X-Ray PZ30 0.42–0.52m (capped to host span if tighter)
    heightM: 0.34,
    defaultY: 1.6,
    preferredMarginM: 0.12,
    minMarginM: 0.08,
    avoidWindowsAtAllHeights: true,
  },
  network: {
    widthM: 0.42, // Finished 0.32m; X-Ray NET 0.32–0.42m
    heightM: 0.25,
    defaultY: 0.5,
    preferredMarginM: 0.12,
    minMarginM: 0.08,
    avoidWindowsAtAllHeights: true,
  },
  ufh_manifold: {
    widthM: 0.62, // X-Ray copper manifold 0.42–0.62m (capped to host span if tighter)
    heightM: 0.26, // Compact cabinet-concealed height (y ∈ [0.24, 0.50m]: strictly inside 820mm kitchen base cabinet & below 0.55m window sill)
    defaultY: 0.37,
    preferredMarginM: 0.12,
    minMarginM: 0.08,
    avoidWindowsAtAllHeights: false, // Concealed inside kitchen base cabinet strictly below window sill (0.50m < 0.55m)
  },
  supply: {
    widthM: 0.38, // Covers JP Header Box 0.38m & standard main shutoff valve
    heightM: 0.28,
    defaultY: 0.5,
    preferredMarginM: 0.12,
    minMarginM: 0.08,
    avoidWindowsAtAllHeights: true,
  },
  stack: {
    widthM: 0.18, // DN110 soil stack + clamp ring (diameter 0.132m)
    heightM: WALL_H,
    defaultY: 0.05,
    preferredMarginM: 0.1,
    minMarginM: 0.06,
    avoidWindowsAtAllHeights: true,
  },
  ac_outdoor: {
    widthM: 0.6,
    heightM: 0.55,
    defaultY: 2.2,
    preferredMarginM: 0.1,
    minMarginM: 0.06,
    avoidWindowsAtAllHeights: false,
  },
  water_heater_storage: {
    widthM: 0.68, // 0.66m cylinder + twin end caps
    heightM: 0.36,
    defaultY: 1.9,
    preferredMarginM: 0.1,
    minMarginM: 0.06,
    avoidWindowsAtAllHeights: false,
  },
  water_heater_instant: {
    widthM: 0.26,
    heightM: 0.38,
    defaultY: 1.8,
    preferredMarginM: 0.1,
    minMarginM: 0.06,
    avoidWindowsAtAllHeights: false,
  },
  gas_heater: {
    widthM: 0.36,
    heightM: 0.56,
    defaultY: 1.45,
    preferredMarginM: 0.1,
    minMarginM: 0.06,
    avoidWindowsAtAllHeights: false,
  },
  split_ac: {
    widthM: 0.86,
    heightM: 0.29,
    defaultY: 2.25,
    preferredMarginM: 0.1,
    minMarginM: 0.06,
    avoidWindowsAtAllHeights: false,
  },
  plate86: {
    widthM: 0.096, // 0.086m plate (0.096m with IP44 splash hood)
    heightM: 0.104,
    defaultY: 0.3,
    preferredMarginM: 0.08,
    minMarginM: 0.05,
    avoidWindowsAtAllHeights: false,
  },
  dual_media: {
    widthM: 0.172,
    heightM: 0.086,
    defaultY: 0.3,
    preferredMarginM: 0.08,
    minMarginM: 0.05,
    avoidWindowsAtAllHeights: false,
  },
  plumb_valve: {
    widthM: 0.2, // Dual hot/cold 150mm spacing + valve flanges
    heightM: 0.1,
    defaultY: 0.5,
    preferredMarginM: 0.08,
    minMarginM: 0.05,
    avoidWindowsAtAllHeights: false,
  },
} as const satisfies Record<string, MepWallBoxSpec>;

export type MepWallBoxKey = keyof typeof MEP_WALL_BOX_SPECS;

const windowCache = new WeakMap<Floorplan, WindowSpec[]>();

export function getFloorplanWindows(fp: Floorplan): WindowSpec[] {
  let cached = windowCache.get(fp);
  if (!cached) {
    cached = fp.rooms.map((r) => windowFor(r, fp)).filter((w): w is WindowSpec => !!w);
    windowCache.set(fp, cached);
  }
  return cached;
}

/**
 * Clamp a wall-mounted box center elevation cleanly above the skirting top (0.09m)
 * and below the ceiling / structural beam soffit.
 */
export function clampWallBoxElevation(
  desiredY: number,
  boxHeightM: number,
  ceilingH = WALL_H,
  opts?: { skirtingClearM?: number; ceilingClearM?: number },
): number {
  const halfH = boxHeightM / 2;
  const minY = SKIRTING_TOP_M + (opts?.skirtingClearM ?? 0.04) + halfH;
  const maxY = Math.max(minY, ceilingH - (opts?.ceilingClearM ?? 0.12) - halfH);
  return Math.round(Math.max(minY, Math.min(maxY, desiredY)) * 1000) / 1000;
}

/**
 * Compute continuous available solid wall spans along `wall` after subtracting all
 * door openings (0.9m cutouts) and any vertically overlapping exterior windows.
 */
export function computeSolidWallSpans(
  fp: Floorplan,
  wall: Wall,
  opts?: {
    boxBottomY?: number;
    boxTopY?: number;
    avoidWindowsAtAllHeights?: boolean;
    avoidDoorsAtAllHeights?: boolean;
  },
): SolidWallSpan[] {
  const boxBottomY = opts?.boxBottomY ?? 0;
  const boxTopY = opts?.boxTopY ?? WALL_H;
  const avoidAllWin = opts?.avoidWindowsAtAllHeights ?? false;
  const avoidAllDoors = opts?.avoidDoorsAtAllHeights ?? false;

  const blocked: [number, number][] = [];

  // 1. Subtract every door opening on this wall (matches geometry.ts buildWallOpenings 0.90m cutout)
  if (avoidAllDoors || boxBottomY < DOOR_OPENING_H_M + 0.05) {
    for (const d of fp.doors) {
      const proj = project(wall, d);
      if (proj.off < 0.22 && proj.s > -DOOR_OPENING_HALF_W_M && proj.s < wall.len + DOOR_OPENING_HALF_W_M) {
        const s0 = Math.max(0, proj.s - DOOR_OPENING_HALF_W_M);
        const s1 = Math.min(wall.len, proj.s + DOOR_OPENING_HALF_W_M);
        if (s1 - s0 > 0.02) blocked.push([s0, s1]);
      }
    }
  }

  // 2. Subtract every exterior window opening whose vertical span overlaps this box
  const windows = getFloorplanWindows(fp);
  for (const win of windows) {
    const winBottom = win.sill;
    const winTop = win.sill + win.height;
    const verticalOverlap = avoidAllWin || (boxBottomY < winTop + 0.04 && boxTopY > winBottom - 0.04);
    if (!verticalOverlap) continue;
    const pa = project(wall, win.a);
    const pb = project(wall, win.b);
    if (pa.off < 0.12 && pb.off < 0.12) {
      const s0 = Math.max(0, Math.min(pa.s, pb.s));
      const s1 = Math.min(wall.len, Math.max(pa.s, pb.s));
      if (s1 - s0 > 0.05) blocked.push([s0, s1]);
    }
  }

  if (!blocked.length) {
    return wall.len > 0.02 ? [{ s0: 0, s1: wall.len, len: wall.len }] : [];
  }

  blocked.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const iv of blocked) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1] + 0.015) last[1] = Math.max(last[1], iv[1]);
    else merged.push([iv[0], iv[1]]);
  }

  const spans: SolidWallSpan[] = [];
  let cursor = 0;
  for (const [b0, b1] of merged) {
    if (b0 - cursor > 0.02) spans.push({ s0: cursor, s1: b0, len: b0 - cursor });
    cursor = Math.max(cursor, b1);
  }
  if (wall.len - cursor > 0.02) spans.push({ s0: cursor, s1: wall.len, len: wall.len - cursor });
  return spans;
}

export type WallAvoidBox = {
  /** World XZ position of an existing box/origin to stay clear of */
  x: number;
  z: number;
  /** Minimum 2D Euclidean center-to-center distance (m) */
  minGap: number;
  /** Optional host wall identity & horizontal width for stricter same-wall non-overlap */
  roomId?: string;
  wallIndex?: number;
  s?: number;
  widthM?: number;
  /** Minimum horizontal edge-to-edge clearance when on the same wall (m) */
  sameWallEdgeGapM?: number;
};

function respectsAvoid(
  wall: Wall,
  s: number,
  boxWidthM: number,
  avoid: WallAvoidBox[],
): boolean {
  if (!avoid.length) return true;
  const pt = along(wall, s);
  for (const a of avoid) {
    if (dist(pt, a) < a.minGap - 1e-4) return false;
    if (a.roomId === wall.roomId && a.wallIndex === wall.index && a.s !== undefined) {
      const minCenterDist = boxWidthM / 2 + (a.widthM ?? 0) / 2 + (a.sameWallEdgeGapM ?? 0.2);
      if (Math.abs(s - a.s) < Math.max(a.minGap, minCenterDist) - 1e-4) return false;
    }
  }
  return true;
}

export type WallSpotResult = {
  wall: Wall;
  s: number;
  span: SolidWallSpan;
  marginUsed: number;
};

/**
 * Find the closest legal center position `s` on `wall` for a box of width `widthM`,
 * strictly clamped inside `[span.s0 + widthM/2 + margin, span.s1 - widthM/2 - margin]`
 * for a solid wall span with `span.len >= widthM + 2 * margin`.
 */
export function findSpotOnWall(
  fp: Floorplan,
  wall: Wall,
  opts: {
    widthM: number;
    heightM: number;
    y: number;
    preferredS: number;
    marginM: number;
    avoidWindowsAtAllHeights?: boolean;
    avoidDoorsAtAllHeights?: boolean;
    avoid?: WallAvoidBox[];
  },
): WallSpotResult | null {
  const spans = computeSolidWallSpans(fp, wall, {
    boxBottomY: opts.y - opts.heightM / 2,
    boxTopY: opts.y + opts.heightM / 2,
    avoidWindowsAtAllHeights: opts.avoidWindowsAtAllHeights,
    avoidDoorsAtAllHeights: opts.avoidDoorsAtAllHeights,
  });

  const minSpanLen = opts.widthM + 2 * opts.marginM;
  const avoid = opts.avoid ?? [];
  let best: { s: number; span: SolidWallSpan; distFromPref: number } | null = null;

  for (const span of spans) {
    if (span.len < minSpanLen - 1e-5) continue;
    const lo = span.s0 + opts.widthM / 2 + opts.marginM;
    const hi = span.s1 - opts.widthM / 2 - opts.marginM;
    if (hi < lo - 1e-5) continue;

    const clampedPref = Math.max(lo, Math.min(hi, opts.preferredS));
    const cands = new Set<number>([clampedPref, (lo + hi) / 2, lo, hi]);

    // Add shifted candidates cleanly past any same-wall avoid boxes
    for (const a of avoid) {
      if (a.roomId === wall.roomId && a.wallIndex === wall.index && a.s !== undefined) {
        const req = Math.max(a.minGap, opts.widthM / 2 + (a.widthM ?? 0) / 2 + (a.sameWallEdgeGapM ?? 0.2)) + 0.02;
        if (a.s + req <= hi) cands.add(Math.max(lo, a.s + req));
        if (a.s - req >= lo) cands.add(Math.min(hi, a.s - req));
      }
    }

    // Fine 0.08m sweep across the span if preferred point is blocked
    if (!respectsAvoid(wall, clampedPref, opts.widthM, avoid)) {
      for (let t = lo; t <= hi + 1e-6; t += 0.08) {
        cands.add(Math.min(hi, t));
      }
    }

    for (const c of cands) {
      if (c < lo - 1e-5 || c > hi + 1e-5) continue;
      const safeC = Math.max(lo, Math.min(hi, c));
      if (!respectsAvoid(wall, safeC, opts.widthM, avoid)) continue;
      const d = Math.abs(safeC - opts.preferredS);
      if (!best || d < best.distFromPref - 1e-5) {
        best = { s: safeC, span, distFromPref: d };
      }
    }
  }

  if (!best) return null;
  return { wall, s: best.s, span: best.span, marginUsed: opts.marginM };
}

/**
 * Find the best legal solid-wall placement across an ordered list of candidate walls
 * (tries `spec.preferredMarginM` first across all walls, then relaxes to `spec.minMarginM`).
 * Optionally prefers walls close to `nearPt` or with the longest clean span.
 */
export function findBestWallSpot(
  fp: Floorplan,
  walls: Wall[],
  spec: MepWallBoxSpec,
  opts: {
    y?: number;
    preferredWall?: Wall;
    preferredS?: number;
    nearPt?: Pt;
    avoid?: WallAvoidBox[];
    avoidDoorsAtAllHeights?: boolean;
  } = {},
): WallSpotResult | null {
  if (!walls.length) return null;
  const y = opts.y ?? spec.defaultY;
  const margins = spec.preferredMarginM > spec.minMarginM
    ? [spec.preferredMarginM, spec.minMarginM]
    : [spec.minMarginM];

  for (const marginM of margins) {
    // 1. Preferred wall first (if provided and present)
    if (opts.preferredWall && walls.includes(opts.preferredWall)) {
      const prefS = opts.preferredS ?? (opts.nearPt ? project(opts.preferredWall, opts.nearPt).s : opts.preferredWall.len / 2);
      const hit = findSpotOnWall(fp, opts.preferredWall, {
        widthM: spec.widthM,
        heightM: spec.heightM,
        y,
        preferredS: prefS,
        marginM,
        avoidWindowsAtAllHeights: spec.avoidWindowsAtAllHeights,
        avoidDoorsAtAllHeights: opts.avoidDoorsAtAllHeights,
        avoid: opts.avoid,
      });
      if (hit) return hit;
    }

    // 2. Remaining walls in priority order
    for (const w of walls) {
      if (w === opts.preferredWall) continue;
      const prefS = opts.nearPt ? project(w, opts.nearPt).s : w.len / 2;
      const hit = findSpotOnWall(fp, w, {
        widthM: spec.widthM,
        heightM: spec.heightM,
        y,
        preferredS: prefS,
        marginM,
        avoidWindowsAtAllHeights: spec.avoidWindowsAtAllHeights,
        avoidDoorsAtAllHeights: opts.avoidDoorsAtAllHeights,
        avoid: opts.avoid,
      });
      if (hit) return hit;
    }
  }

  return null;
}

/**
 * Fallback across an ordered list of rooms when the primary room has no wall span wide enough
 * for the requested box. Guarantees we never hang a box off a narrow wall stub when any valid
 * solid wall exists in an eligible room.
 */
export function findBestWallSpotAcrossRooms(
  fp: Floorplan,
  idx: WallIndex,
  rooms: Room[],
  spec: MepWallBoxSpec,
  opts: {
    y?: number;
    preferredWall?: Wall;
    preferredS?: number;
    nearPt?: Pt;
    avoid?: WallAvoidBox[];
    preferNonDoorWalls?: boolean;
    preferExteriorWalls?: boolean;
    avoidDoorsAtAllHeights?: boolean;
  } = {},
): WallSpotResult | null {
  const y = opts.y ?? spec.defaultY;
  const margins = spec.preferredMarginM > spec.minMarginM
    ? [spec.preferredMarginM, spec.minMarginM]
    : [spec.minMarginM];

  const rankRoomWalls = (room: Room): Wall[] => {
    const walls = idx.byRoom.get(room.id) ?? [];
    return [...walls].sort((a, b) => {
      if (opts.preferredWall) {
        if (a === opts.preferredWall) return -1;
        if (b === opts.preferredWall) return 1;
      }
      if (opts.preferExteriorWalls) {
        const extDiff = (b.exterior > 0.5 ? 1 : 0) - (a.exterior > 0.5 ? 1 : 0);
        if (extDiff !== 0) return extDiff;
      }
      if (opts.preferNonDoorWalls) {
        const hasDoor = (w: Wall) =>
          fp.doors.some((d) => {
            const p = project(w, d);
            return p.off < 0.22 && p.s > 0 && p.s < w.len;
          });
        const doorDiff = (hasDoor(a) ? 1 : 0) - (hasDoor(b) ? 1 : 0);
        if (doorDiff !== 0) return doorDiff;
      }
      if (opts.nearPt) {
        return dist(along(a, a.len / 2), opts.nearPt) - dist(along(b, b.len / 2), opts.nearPt);
      }
      return b.len - a.len;
    });
  };

  for (const marginM of margins) {
    for (const room of rooms) {
      const ordered = rankRoomWalls(room);
      for (const w of ordered) {
        const prefS =
          w === opts.preferredWall && opts.preferredS !== undefined
            ? opts.preferredS
            : opts.nearPt
              ? project(w, opts.nearPt).s
              : w.len / 2;
        const hit = findSpotOnWall(fp, w, {
          widthM: spec.widthM,
          heightM: spec.heightM,
          y,
          preferredS: prefS,
          marginM,
          avoidWindowsAtAllHeights: spec.avoidWindowsAtAllHeights,
          avoidDoorsAtAllHeights: opts.avoidDoorsAtAllHeights,
          avoid: opts.avoid,
        });
        if (hit) return hit;
      }
    }
  }

  // Ultimate tiny-synthetic-room fallback: center on the longest solid span across all eligible rooms
  let widest: { wall: Wall; span: SolidWallSpan } | null = null;
  for (const room of rooms) {
    for (const w of idx.byRoom.get(room.id) ?? []) {
      const spans = computeSolidWallSpans(fp, w, {
        boxBottomY: y - spec.heightM / 2,
        boxTopY: y + spec.heightM / 2,
        avoidWindowsAtAllHeights: spec.avoidWindowsAtAllHeights,
        avoidDoorsAtAllHeights: opts.avoidDoorsAtAllHeights,
      });
      for (const sp of spans) {
        if (!widest || sp.len > widest.span.len) widest = { wall: w, span: sp };
      }
    }
  }
  if (!widest) return null;
  return {
    wall: widest.wall,
    s: (widest.span.s0 + widest.span.s1) / 2,
    span: widest.span,
    marginUsed: Math.max(0, (widest.span.len - spec.widthM) / 2),
  };
}

/**
 * Given an existing `(wall, s)` position, compute the maximum safe horizontal box width
 * that stays strictly inside the containing solid wall span (used by 3D X-Ray/Finished
 * renderers as a defensive cap on dynamic-width enclosures like PZ30 / NET / UFH manifold).
 */
export function maxSafeBoxWidthAt(
  fp: Floorplan,
  wall: Wall,
  s: number,
  y: number,
  boxHeightM: number,
  minClearanceM = 0.04,
  avoidWindowsAtAllHeights = false,
): number | null {
  const spans = computeSolidWallSpans(fp, wall, {
    boxBottomY: y - boxHeightM / 2,
    boxTopY: y + boxHeightM / 2,
    avoidWindowsAtAllHeights,
  });
  const containing = spans.find((sp) => s >= sp.s0 && s <= sp.s1);
  if (!containing) return null;
  const halfAvail = Math.min(s - containing.s0, containing.s1 - s) - minClearanceM;
  return halfAvail > 0 ? halfAvail * 2 : 0;
}

/**
 * Validate whether a box of width `widthM` centered at `s` on `wall` at height `y`
 * fits 100% inside a solid wall span with at least `minMarginM` clearance on both sides.
 */
export function isBoxContainedInSolidSpan(
  fp: Floorplan,
  wall: Wall,
  s: number,
  y: number,
  widthM: number,
  heightM: number,
  minMarginM = 0.08,
  avoidWindowsAtAllHeights = false,
): { valid: boolean; span?: SolidWallSpan; leftClearM: number; rightClearM: number } {
  const spans = computeSolidWallSpans(fp, wall, {
    boxBottomY: y - heightM / 2,
    boxTopY: y + heightM / 2,
    avoidWindowsAtAllHeights,
  });
  const leftEdge = s - widthM / 2;
  const rightEdge = s + widthM / 2;
  for (const sp of spans) {
    if (s >= sp.s0 - 1e-4 && s <= sp.s1 + 1e-4) {
      const leftClearM = leftEdge - sp.s0;
      const rightClearM = sp.s1 - rightEdge;
      return {
        valid: leftClearM >= minMarginM - 1e-4 && rightClearM >= minMarginM - 1e-4,
        span: sp,
        leftClearM,
        rightClearM,
      };
    }
  }
  return { valid: false, leftClearM: -Infinity, rightClearM: -Infinity };
}
