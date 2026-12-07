// Stage 2 + Item #54 + Item #180 + Item #189:
// JGJ 142 deterministic underfloor heating (UFH) layout engine:
// 1. Exact wall-aligned brass manifold port geometry (shared single source of truth for 2D & 3D).
// 2. Doorway-only weighted shortest room tree (prefers corridors/living, avoids solid walls).
// 3. Automatic perimeter Trunk Highway Strip reservation BEFORE laying room coils (0 trunk-over-coil crossings).
// 4. Doorway-aligned dihedral counter-flow bifilar double-spiral coils (even M×N lattice, 0 acute/diagonal/self-intersections).
// 5. Room-local 50mm wall-safe orthogonal A* planar bus router with occupied-lane stacking & JGJ 142 doorway sleeves.
import type { CabinetSettings } from "../cabinet/types";
import { roomInterior } from "../geometry";
import { footprint, pointInPolygon } from "../layout";
import { tr } from "../electric/labels";
import { along, dist, doorsOf, project, toSegment, wallAt, wallIndex, type Wall, type WallIndex } from "../electric/walls";
import { findMarket } from "../markets";
import { resolveMepOrigins } from "../mep/origins";
import { MEP_WALL_BOX_SPECS, isBoxContainedInSolidSpan, maxSafeBoxWidthAt } from "../mep/wallSpans";
import type { CatalogItem, Floorplan, I18n, Placement, Pt, Room, UtilityPoint } from "../types";
import {
  HEATING_PATTERNS,
  HEATING_SYSTEMS,
  type HeatingDoorwaySleeve,
  type HeatingIssue,
  type HeatingLoop,
  type HeatingManifoldPort,
  type HeatingPattern,
  type HeatingPlan,
  type HeatingSettings,
  type HeatingSystem,
  type UfhManifoldEnclosureKind,
} from "./types";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const ceilMm = (n: number) => Math.ceil(n * 1000 - 1e-9) / 1000;
const floorMm = (n: number) => Math.floor(n * 1000 + 1e-9) / 1000;

/** Markets where winter radiant floor heating is practically relevant */
export const COLD_CLIMATE_MARKETS = new Set(["US", "JP", "AU", "CN"]);

/** Maximum hydraulic loop length (m) for standard PEX-a 16×2mm pipe before splitting a room into 2+ loops */
const MAX_LOOP_M = 100;
/** Wall edge inset (m) where coil pipes are not laid (0.15m from wall face per JGJ 142) */
const EDGE_INSET_M = 0.15;
/** Twin trunk spacing (50mm = 0.05m) */
export const UFH_TRUNK_SPACING_M = 0.05;
/** Default PE-RT / PEX-a smooth bend radius (75mm, compliant with JGJ 142 >= 5×D_outer) */
export const UFH_DEFAULT_BEND_RADIUS_M = 0.075;
/** Standard interior door cutout half-width in geometry.ts (0.90m / 2) */
const DOOR_HALF_WIDTH_M = 0.45;
/** Safe margin inside each door jamb for passing UFH pipes */
const DOOR_JAMB_MARGIN_M = 0.09;
/** Planar grid resolution for room-local orthogonal A* trunk bus routing (50mm = exact lane pitch) */
const TRUNK_GRID_M = 0.05;

type KeepOutBox = { minX: number; maxX: number; minZ: number; maxZ: number };
type Side = "N" | "S" | "W" | "E";

/** Specific design heat load (W/m²) by room kind */
const HEAT_W_M2: Record<Room["kind"], number> = {
  bathroom: 110,
  living: 95,
  dining: 90,
  bedroom: 80,
  washitsu: 80,
  study: 85,
  basement: 95,
  kitchen: 70,
  laundry: 70,
  genkan: 65,
  other: 80,
  balcony: 0,
  terrace: 0,
  courtyard: 0,
  garage: 0,
  stairwell: 0,
  void: 0,
};

export function isHeatingRecommended(market: string): boolean {
  const code = market.toUpperCase();
  if (COLD_CLIMATE_MARKETS.has(code)) return true;
  const m = findMarket(code);
  return m ? !m.humid : false;
}

export function mergeHeatingSettings(
  base: HeatingSettings | undefined,
  input: unknown,
  fp?: Floorplan,
): HeatingSettings {
  const out: HeatingSettings = { ...base };
  if (!input || typeof input !== "object") return out;
  const raw = input as Record<string, unknown>;
  if (typeof raw.enabled === "boolean") out.enabled = raw.enabled;
  if (HEATING_SYSTEMS.includes(raw.system as HeatingSystem)) out.system = raw.system as HeatingSystem;
  if (HEATING_PATTERNS.includes(raw.pattern as HeatingPattern)) out.pattern = raw.pattern as HeatingPattern;
  if (typeof raw.spacingMm === "number" && Number.isFinite(raw.spacingMm)) {
    out.spacingMm = Math.round(Math.max(100, Math.min(300, raw.spacingMm)) / 10) * 10;
  }
  if (typeof raw.supplyTempC === "number" && Number.isFinite(raw.supplyTempC)) {
    out.supplyTempC = Math.round(Math.max(30, Math.min(55, raw.supplyTempC)));
  }
  if (Array.isArray(raw.rooms)) {
    const valid = fp ? new Set(fp.rooms.map((r) => r.id)) : null;
    out.rooms = [...new Set(raw.rooms.filter((id): id is string => typeof id === "string" && (!valid || valid.has(id))))];
  } else if (raw.rooms === null) {
    delete out.rooms;
  }
  if (typeof raw.dryZonesOnly === "boolean") out.dryZonesOnly = raw.dryZonesOnly;
  return out;
}

// ---------------- Geometric Utilities ----------------

const ORTHO_EPS = 1e-4;

/**
 * Remove zero-length duplicates, merge collinear consecutive segments, and collapse
 * any zero-spacing 180° reversal so every remaining turn is strictly 90°.
 */
function cleanOrthogonalPath(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const raw of pts) {
    if (!Number.isFinite(raw.x) || !Number.isFinite(raw.z)) continue;
    const p: Pt = { x: r3(raw.x), z: r3(raw.z) };
    if (out.length && Math.hypot(p.x - out[out.length - 1].x, p.z - out[out.length - 1].z) < ORTHO_EPS) {
      continue;
    }
    out.push(p);
  }
  let changed = true;
  while (changed && out.length >= 3) {
    changed = false;
    for (let i = 1; i < out.length - 1; i++) {
      const a = out[i - 1];
      const b = out[i];
      const c = out[i + 1];
      const sameX = Math.abs(a.x - b.x) < ORTHO_EPS && Math.abs(b.x - c.x) < ORTHO_EPS;
      const sameZ = Math.abs(a.z - b.z) < ORTHO_EPS && Math.abs(b.z - c.z) < ORTHO_EPS;
      if (sameX || sameZ) {
        out.splice(i, 1);
        if (i < out.length && Math.hypot(out[i].x - out[i - 1].x, out[i].z - out[i - 1].z) < ORTHO_EPS) {
          out.splice(i, 1);
        }
        changed = true;
        break;
      }
    }
  }
  return out;
}

function distPointToSeg2D(p: Pt, a: Pt, b: Pt): number {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const len2 = vx * vx + vz * vz;
  if (len2 < 1e-12) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / len2));
  return Math.hypot(p.x - (a.x + t * vx), p.z - (a.z + t * vz));
}

function distToPolyBoundary(p: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    best = Math.min(best, distPointToSeg2D(p, poly[i], poly[(i + 1) % poly.length]));
  }
  return best;
}

function isPointSafeInsidePolygon(p: Pt, poly: Pt[], minWallDist = EDGE_INSET_M - 0.002): boolean {
  if (!pointInPolygon(p, poly)) return false;
  for (let i = 0; i < poly.length; i++) {
    if (distPointToSeg2D(p, poly[i], poly[(i + 1) % poly.length]) < minWallDist) return false;
  }
  return true;
}

function isBoxInsidePolygon(x0: number, x1: number, z0: number, z1: number, poly: Pt[], minWallDist = EDGE_INSET_M - 0.002): boolean {
  if (x1 <= x0 || z1 <= z0) return false;
  const cx = (x0 + x1) * 0.5;
  const cz = (z0 + z1) * 0.5;
  const samples: Pt[] = [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
    { x: cx, z: z0 },
    { x: cx, z: z1 },
    { x: x0, z: cz },
    { x: x1, z: cz },
    { x: cx, z: cz },
  ];
  const nx = Math.max(2, Math.ceil((x1 - x0) / 0.35));
  const nz = Math.max(2, Math.ceil((z1 - z0) / 0.35));
  for (let i = 1; i < nx; i++) {
    const x = x0 + ((x1 - x0) * i) / nx;
    samples.push({ x, z: z0 }, { x, z: z1 });
  }
  for (let j = 1; j < nz; j++) {
    const z = z0 + ((z1 - z0) * j) / nz;
    samples.push({ x: x0, z }, { x: x1, z });
  }
  return samples.every((p) => isPointSafeInsidePolygon(p, poly, minWallDist));
}

function polyBounds(poly: Pt[]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

function snapCardinal(v: Pt): Pt {
  if (Math.abs(v.x) >= Math.abs(v.z)) {
    return { x: v.x >= 0 ? 1 : -1, z: 0 };
  }
  return { x: 0, z: v.z >= 0 ? 1 : -1 };
}

function orthoSegsIntersect(a1: Pt, a2: Pt, b1: Pt, b2: Pt, tol = 1e-4): boolean {
  const aHoriz = Math.abs(a1.z - a2.z) < 1e-3;
  const bHoriz = Math.abs(b1.z - b2.z) < 1e-3;
  if (aHoriz && bHoriz) {
    if (Math.abs(a1.z - b1.z) > tol) return false;
    return Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x)) - Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x)) > -tol;
  }
  if (!aHoriz && !bHoriz) {
    if (Math.abs(a1.x - b1.x) > tol) return false;
    return Math.min(Math.max(a1.z, a2.z), Math.max(b1.z, b2.z)) - Math.max(Math.min(a1.z, a2.z), Math.min(b1.z, b2.z)) > -tol;
  }
  const h1 = aHoriz ? a1 : b1;
  const h2 = aHoriz ? a2 : b2;
  const v1 = aHoriz ? b1 : a1;
  const v2 = aHoriz ? b2 : a2;
  const hxLo = Math.min(h1.x, h2.x);
  const hxHi = Math.max(h1.x, h2.x);
  const vzLo = Math.min(v1.z, v2.z);
  const vzHi = Math.max(v1.z, v2.z);
  return v1.x >= hxLo - tol && v1.x <= hxHi + tol && h1.z >= vzLo - tol && h1.z <= vzHi + tol;
}

function polylinesCrossCount(pA: Pt[], pB: Pt[]): number {
  let count = 0;
  for (let i = 0; i < pA.length - 1; i++) {
    for (let j = 0; j < pB.length - 1; j++) {
      if (orthoSegsIntersect(pA[i], pA[i + 1], pB[j], pB[j + 1])) count++;
    }
  }
  return count;
}

function pointInKeepOuts(p: Pt, keepOuts: KeepOutBox[]): boolean {
  return keepOuts.some((b) => p.x > b.minX + 0.01 && p.x < b.maxX - 0.01 && p.z > b.minZ + 0.01 && p.z < b.maxZ - 0.01);
}

function subtractKeepOuts(intervals: [number, number][], z: number, keepOuts: KeepOutBox[]): [number, number][] {
  let cur = intervals;
  for (const b of keepOuts) {
    if (z < b.minZ || z > b.maxZ) continue;
    const next: [number, number][] = [];
    for (const [a, c] of cur) {
      if (c <= b.minX || a >= b.maxX) {
        next.push([a, c]);
      } else {
        if (b.minX - a >= 0.2) next.push([a, b.minX]);
        if (c - b.maxX >= 0.2) next.push([b.maxX, c]);
      }
    }
    cur = next;
  }
  return cur;
}

/** Clip a horizontal scanline at z against polygon (and keep-out boxes) to get sorted interior x-intervals [x0, x1]. */
function scanlineIntervals(poly: Pt[], z: number, keepOuts: KeepOutBox[] = []): [number, number][] {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((a.z > z) === (b.z > z)) continue;
    const x = a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z);
    xs.push(x);
  }
  xs.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const x0 = xs[i] + EDGE_INSET_M;
    const x1 = xs[i + 1] - EDGE_INSET_M;
    if (x1 - x0 >= 0.2) out.push([x0, x1]);
  }
  const edgeKeepOuts: KeepOutBox[] = keepOuts.length ? [...keepOuts] : [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (Math.abs(a.z - b.z) < 1e-4 && Math.abs(z - a.z) < EDGE_INSET_M - 1e-4) {
      edgeKeepOuts.push({
        minX: Math.min(a.x, b.x) - EDGE_INSET_M,
        maxX: Math.max(a.x, b.x) + EDGE_INSET_M,
        minZ: a.z - EDGE_INSET_M,
        maxZ: a.z + EDGE_INSET_M,
      });
    }
  }
  return edgeKeepOuts.length ? subtractKeepOuts(out, z, edgeKeepOuts) : out;
}

/**
 * Trim an inset room bounding box away from wall-aligned keep-out zones (wardrobes, cabinets, showers,
 * and reserved perimeter trunk highway strips), returning the largest clear axis-aligned rectangle.
 */
function computeTrimmedClearBox(
  poly: Pt[],
  spacingM: number,
  clipBox?: { minX?: number; maxX?: number; minZ?: number; maxZ?: number },
  keepOuts: KeepOutBox[] = [],
): { x0: number; x1: number; z0: number; z1: number; stillHits: boolean } {
  const bnd = polyBounds(poly);
  let x0 = Math.max(bnd.minX + EDGE_INSET_M, clipBox?.minX ?? -Infinity);
  let x1 = Math.min(bnd.maxX - EDGE_INSET_M, clipBox?.maxX ?? Infinity);
  let z0 = Math.max(bnd.minZ + EDGE_INSET_M, clipBox?.minZ ?? -Infinity);
  let z1 = Math.min(bnd.maxZ - EDGE_INSET_M, clipBox?.maxZ ?? Infinity);

  if (keepOuts.length) {
    const pad = 0.05;
    const minSide = Math.max(0.22, spacingM * 1.15);
    for (const b of keepOuts) {
      if (b.maxX <= x0 + 0.01 || b.minX >= x1 - 0.01 || b.maxZ <= z0 + 0.01 || b.minZ >= z1 - 0.01) continue;
      const cands: Array<[number, number, number, number]> = [
        [Math.max(x0, b.maxX + pad), x1, z0, z1],
        [x0, Math.min(x1, b.minX - pad), z0, z1],
        [x0, x1, Math.max(z0, b.maxZ + pad), z1],
        [x0, x1, z0, Math.min(z1, b.minZ - pad)],
      ];
      let best: [number, number, number, number] | null = null;
      let bestArea = 0;
      for (const c of cands) {
        const w = c[1] - c[0];
        const h = c[3] - c[2];
        if (w >= minSide && h >= minSide && w * h > bestArea) {
          bestArea = w * h;
          best = c;
        }
      }
      if (best) {
        [x0, x1, z0, z1] = best;
      }
    }
  }
  const stillHits = keepOuts.some(
    (b) => b.maxX > x0 + 0.03 && b.minX < x1 - 0.03 && b.maxZ > z0 + 0.03 && b.minZ < z1 - 0.03,
  );
  return { x0: ceilMm(x0), x1: floorMm(x1), z0: ceilMm(z0), z1: floorMm(z1), stillHits };
}

/**
 * For concave (e.g. L-shaped) polygons, find the largest clear axis-aligned rectangle
 * strictly inside `poly` and clear of `keepOuts` so L-shaped living rooms still get crisp
 * concentric double-spiral coils instead of jagged meanders.
 */
function findLargestInscribedRect(
  poly: Pt[],
  clipBox?: { minX?: number; maxX?: number; minZ?: number; maxZ?: number },
  keepOuts: KeepOutBox[] = [],
): { x0: number; x1: number; z0: number; z1: number } | null {
  const bnd = polyBounds(poly);
  const bx0 = Math.max(bnd.minX + EDGE_INSET_M, clipBox?.minX ?? -Infinity);
  const bx1 = Math.min(bnd.maxX - EDGE_INSET_M, clipBox?.maxX ?? Infinity);
  const bz0 = Math.max(bnd.minZ + EDGE_INSET_M, clipBox?.minZ ?? -Infinity);
  const bz1 = Math.min(bnd.maxZ - EDGE_INSET_M, clipBox?.maxZ ?? Infinity);
  if (bx1 - bx0 < 0.3 || bz1 - bz0 < 0.3) return null;

  // Candidate edge coordinates from polygon vertices + keep-outs + inset walls
  const candX = new Set<number>([ceilMm(bx0), floorMm(bx1)]);
  const candZ = new Set<number>([ceilMm(bz0), floorMm(bz1)]);
  for (const p of poly) {
    for (const dx of [-EDGE_INSET_M, EDGE_INSET_M]) {
      const vx = r3(p.x + dx);
      if (vx > bx0 + 0.05 && vx < bx1 - 0.05) candX.add(vx);
    }
    for (const dz of [-EDGE_INSET_M, EDGE_INSET_M]) {
      const vz = r3(p.z + dz);
      if (vz > bz0 + 0.05 && vz < bz1 - 0.05) candZ.add(vz);
    }
  }
  for (const b of keepOuts) {
    for (const vx of [r3(b.minX - 0.05), r3(b.maxX + 0.05)]) {
      if (vx > bx0 + 0.05 && vx < bx1 - 0.05) candX.add(vx);
    }
    for (const vz of [r3(b.minZ - 0.05), r3(b.maxZ + 0.05)]) {
      if (vz > bz0 + 0.05 && vz < bz1 - 0.05) candZ.add(vz);
    }
  }
  const xs = [...candX].sort((a, b) => a - b);
  const zs = [...candZ].sort((a, b) => a - b);
  if (xs.length > 16 || zs.length > 16) return null;

  let best: { x0: number; x1: number; z0: number; z1: number } | null = null;
  let bestArea = 0;
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const x0 = ceilMm(xs[i]), x1 = floorMm(xs[j]);
      if (x1 - x0 < 0.35) continue;
      for (let p = 0; p < zs.length; p++) {
        for (let q = p + 1; q < zs.length; q++) {
          const z0 = ceilMm(zs[p]), z1 = floorMm(zs[q]);
          if (z1 - z0 < 0.35) continue;
          const area = (x1 - x0) * (z1 - z0);
          if (area <= bestArea) continue;
          const hitsKeep = keepOuts.some((k) => k.maxX > x0 + 0.02 && k.minX < x1 - 0.02 && k.maxZ > z0 + 0.02 && k.minZ < z1 - 0.02);
          if (hitsKeep) continue;
          if (isBoxInsidePolygon(x0, x1, z0, z1, poly)) {
            bestArea = area;
            best = { x0, x1, z0, z1 };
          }
        }
      }
    }
  }
  return best;
}

// ---------------- Concentric Double-Spiral & Serpentine Coil Generators ----------------

/** Choose an even number of pipe tracks (>= 2) whose pitch stays close to spacingM without over-crowding bends. */
function pickEvenTracks(span: number, spacingM: number): number {
  const minPitch = Math.max(0.11, spacingM * 0.72);
  const ideal = span / spacingM + 1;
  const lo = Math.max(2, Math.floor(ideal / 2) * 2);
  const hi = lo + 2;
  const pitchLo = span / (lo - 1);
  const pitchHi = span / (hi - 1);
  if (pitchHi >= minPitch && Math.abs(pitchHi - spacingM) < Math.abs(pitchLo - spacingM)) {
    return hi;
  }
  return lo;
}

type CoilResult = { path: Pt[]; splitIndex: number; box?: { x0: number; x1: number; z0: number; z1: number } };

/**
 * Provably orthogonal, non-self-intersecting counter-flow bifilar double-spiral (双回字盘管)
 * on an M × N even-grid lattice (M >= 2, N >= 2, both even), automatically oriented across
 * all 8 dihedral symmetries so its twin entry/exit tails face directly toward `entryTarget` / `entrySide`.
 */
function buildEvenGridBifilarSpiral(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  spacingM: number,
  entryTarget?: Pt,
  entrySide?: Side,
): CoilResult {
  const W = x1 - x0;
  const H = z1 - z0;
  if (W < 0.14 || H < 0.14) {
    if (W >= H && W >= 0.08) {
      const midZ = r3((z0 + z1) * 0.5);
      const pts = cleanOrthogonalPath([{ x: x0, z: midZ }, { x: x1, z: midZ }]);
      return { path: pts, splitIndex: Math.floor(pts.length / 2), box: { x0, x1, z0, z1 } };
    }
    if (H >= 0.08) {
      const midX = r3((x0 + x1) * 0.5);
      const pts = cleanOrthogonalPath([{ x: midX, z: z0 }, { x: midX, z: z1 }]);
      return { path: pts, splitIndex: Math.floor(pts.length / 2), box: { x0, x1, z0, z1 } };
    }
    return { path: [], splitIndex: 0 };
  }

  const M = pickEvenTracks(W, spacingM);
  const N = pickEvenTracks(H, spacingM);
  const xs: number[] = Array.from({ length: M }, (_, i) => (i === 0 ? x0 : i === M - 1 ? x1 : r3(x0 + (W * i) / (M - 1))));
  const zs: number[] = Array.from({ length: N }, (_, j) => (j === 0 ? z0 : j === N - 1 ? z1 : r3(z0 + (H * j) / (N - 1))));

  // Build canonical bifilar spiral on arbitrary (cols, rows) even lattice:
  // Entry is (0, 0), exit is (0, 1) — both on the c=0 edge, near r=0 corner.
  const buildCanonical = (cols: number, rows: number): { sup: Array<[number, number]>; ret: Array<[number, number]> } => {
    const sup: Array<[number, number]> = [];
    const ret: Array<[number, number]> = [];
    let lx = 0, rx = cols - 1, tz = 0, bz = rows - 1;
    while (true) {
      const w = rx - lx + 1;
      const h = bz - tz + 1;
      if (h === 2) {
        sup.push([lx, tz], [rx, tz]);
        ret.push([lx, tz + 1], [rx, tz + 1]);
        break;
      }
      if (w === 2) {
        sup.push([lx, tz], [lx + 1, tz], [lx + 1, bz]);
        ret.push([lx, tz + 1], [lx, bz]);
        break;
      }
      if (h === 4) {
        sup.push([lx, tz], [rx, tz], [rx, bz], [lx, bz], [lx, tz + 2], [rx - 1, tz + 2]);
        ret.push([lx, tz + 1], [rx - 1, tz + 1]);
        break;
      }
      if (w === 4) {
        sup.push([lx, tz], [rx, tz], [rx, bz], [lx, bz], [lx, tz + 2], [lx + 1, tz + 2], [lx + 1, bz - 1]);
        ret.push([lx, tz + 1], [lx + 2, tz + 1], [lx + 2, bz - 1]);
        break;
      }
      sup.push([lx, tz], [rx, tz], [rx, bz], [lx, bz], [lx, tz + 2]);
      ret.push([lx, tz + 1], [rx - 1, tz + 1], [rx - 1, bz - 1], [lx + 1, bz - 1], [lx + 1, tz + 3]);
      lx += 2;
      rx -= 2;
      tz += 2;
      bz -= 2;
    }
    ret.reverse();
    return { sup, ret };
  };

  // Evaluate all 8 dihedral orientations so twin entry/exit sits on the edge & corner nearest to doorway!
  type Orient = { transpose: boolean; flipX: boolean; flipZ: boolean; faceSide: Side };
  const orientations: Orient[] = [
    { transpose: false, flipX: false, flipZ: false, faceSide: "W" },
    { transpose: false, flipX: false, flipZ: true, faceSide: "W" },
    { transpose: false, flipX: true, flipZ: false, faceSide: "E" },
    { transpose: false, flipX: true, flipZ: true, faceSide: "E" },
    { transpose: true, flipX: false, flipZ: false, faceSide: "N" },
    { transpose: true, flipX: true, flipZ: false, faceSide: "N" },
    { transpose: true, flipX: false, flipZ: true, faceSide: "S" },
    { transpose: true, flipX: true, flipZ: true, faceSide: "S" },
  ];

  const mapIdx = (c: number, r: number, o: Orient): Pt => {
    const gx = o.transpose ? r : c;
    const gz = o.transpose ? c : r;
    const ix = o.flipX ? M - 1 - gx : gx;
    const iz = o.flipZ ? N - 1 - gz : gz;
    return { x: xs[ix], z: zs[iz] };
  };

  let chosen = orientations[0];
  if (entryTarget || entrySide) {
    let bestScore = Infinity;
    for (const o of orientations) {
      const pEntry = mapIdx(0, 0, o);
      const pExit = mapIdx(0, 1, o);
      const mid = { x: (pEntry.x + pExit.x) * 0.5, z: (pEntry.z + pExit.z) * 0.5 };
      const d = entryTarget ? Math.hypot(mid.x - entryTarget.x, mid.z - entryTarget.z) : 0;
      const sidePenalty = entrySide && o.faceSide !== entrySide ? 2.5 : 0;
      const score = d + sidePenalty;
      if (score < bestScore) {
        bestScore = score;
        chosen = o;
      }
    }
  }

  const { sup, ret } = chosen.transpose ? buildCanonical(N, M) : buildCanonical(M, N);
  const supPts = cleanOrthogonalPath(sup.map(([c, r]) => mapIdx(c, r, chosen)));
  const retPts = cleanOrthogonalPath(ret.map(([c, r]) => mapIdx(c, r, chosen)));
  const full = cleanOrthogonalPath([...supPts, ...retPts]);
  // Find exact split vertex near end of supply half
  const splitPt = supPts[supPts.length - 1];
  let splitIndex = Math.floor(full.length / 2);
  if (splitPt) {
    let bestD = Infinity;
    for (let i = 1; i < full.length - 1; i++) {
      const d = Math.hypot(full[i].x - splitPt.x, full[i].z - splitPt.z);
      if (d < bestD) {
        bestD = d;
        splitIndex = i;
      }
    }
  }
  return { path: full, splitIndex, box: { x0, x1, z0, z1 } };
}

/** Generate a strictly orthogonal rectangular serpentine along the room's longer axis, oriented toward entryTarget. */
function buildRectSerpentine(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  spacingM: number,
  entryTarget?: Pt,
): CoilResult {
  const W = x1 - x0;
  const H = z1 - z0;
  if (W < 0.14 || H < 0.14) {
    if (W >= H && W >= 0.08) {
      const midZ = r3((z0 + z1) * 0.5);
      const pts = cleanOrthogonalPath([{ x: x0, z: midZ }, { x: x1, z: midZ }]);
      return { path: pts, splitIndex: 1, box: { x0, x1, z0, z1 } };
    }
    if (H >= 0.08) {
      const midX = r3((x0 + x1) * 0.5);
      const pts = cleanOrthogonalPath([{ x: midX, z: z0 }, { x: midX, z: z1 }]);
      return { path: pts, splitIndex: 1, box: { x0, x1, z0, z1 } };
    }
    return { path: [], splitIndex: 0 };
  }

  const minPitch = Math.max(0.11, spacingM * 0.72);
  const buildBase = (flipX: boolean, flipZ: boolean): Pt[] => {
    const pts: Pt[] = [];
    if (W >= H) {
      let rows = Math.max(2, Math.round(H / spacingM) + 1);
      while (rows > 2 && H / (rows - 1) < minPitch) rows--;
      const zs = Array.from({ length: rows }, (_, j) => (j === 0 ? z0 : j === rows - 1 ? z1 : r3(z0 + (H * j) / (rows - 1))));
      if (flipZ) zs.reverse();
      let dir = flipX ? -1 : 1;
      for (const z of zs) {
        if (dir > 0) pts.push({ x: x0, z }, { x: x1, z });
        else pts.push({ x: x1, z }, { x: x0, z });
        dir = -dir;
      }
    } else {
      let cols = Math.max(2, Math.round(W / spacingM) + 1);
      while (cols > 2 && W / (cols - 1) < minPitch) cols--;
      const xs = Array.from({ length: cols }, (_, i) => (i === 0 ? x0 : i === cols - 1 ? x1 : r3(x0 + (W * i) / (cols - 1))));
      if (flipX) xs.reverse();
      let dir = flipZ ? -1 : 1;
      for (const x of xs) {
        if (dir > 0) pts.push({ x, z: z0 }, { x, z: z1 });
        else pts.push({ x, z: z1 }, { x, z: z0 });
        dir = -dir;
      }
    }
    return cleanOrthogonalPath(pts);
  };

  let bestPts = buildBase(false, false);
  if (entryTarget) {
    let bestScore = Infinity;
    for (const fx of [false, true]) {
      for (const fz of [false, true]) {
        const cand = buildBase(fx, fz);
        if (cand.length < 2) continue;
        const score =
          Math.hypot(cand[0].x - entryTarget.x, cand[0].z - entryTarget.z) +
          Math.hypot(cand[cand.length - 1].x - entryTarget.x, cand[cand.length - 1].z - entryTarget.z);
        if (score < bestScore) {
          bestScore = score;
          bestPts = cand;
        }
      }
    }
  }
  return { path: bestPts, splitIndex: Math.floor(bestPts.length / 2), box: { x0, x1, z0, z1 } };
}

/** Generate strictly orthogonal serpentine meander path clipped to a room polygon, keep-out zones, and optional slice. */
function buildSerpentinePath(
  poly: Pt[],
  spacingM: number,
  clipBox?: { minX?: number; maxX?: number; minZ?: number; maxZ?: number },
  keepOuts: KeepOutBox[] = [],
  entryTarget?: Pt,
): CoilResult {
  const box = computeTrimmedClearBox(poly, spacingM, clipBox, keepOuts);
  if (!box.stillHits && box.x1 - box.x0 >= 0.14 && box.z1 - box.z0 >= 0.14 && isBoxInsidePolygon(box.x0, box.x1, box.z0, box.z1, poly)) {
    return buildRectSerpentine(box.x0, box.x1, box.z0, box.z1, spacingM, entryTarget);
  }

  const bnd = polyBounds(poly);
  const minZ = ceilMm(Math.max(bnd.minZ + EDGE_INSET_M, clipBox?.minZ ?? -Infinity));
  const maxZ = floorMm(Math.min(bnd.maxZ - EDGE_INSET_M, clipBox?.maxZ ?? Infinity));
  const spanZ = maxZ - minZ;
  if (spanZ < 0.04) return { path: [], splitIndex: 0 };
  const stepCount = Math.max(1, Math.floor(spanZ / spacingM));
  const rowStep = spanZ / stepCount;

  type ScanRow = { z: number; a: number; b: number };
  const rows: ScanRow[] = [];
  for (let i = 0; i <= stepCount; i++) {
    const z = i === 0 ? minZ : i === stepCount ? maxZ : r3(minZ + rowStep * i);
    const segs = scanlineIntervals(poly, z, keepOuts)
      .map(([a, b]): [number, number] => [
        ceilMm(clipBox?.minX !== undefined ? Math.max(a, clipBox.minX) : a),
        floorMm(clipBox?.maxX !== undefined ? Math.min(b, clipBox.maxX) : b),
      ])
      .filter(([a, b]) => b - a >= 0.18);
    if (!segs.length) continue;
    const [a, b] = segs.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0];
    rows.push({ z, a, b });
  }
  if (!rows.length) return { path: [], splitIndex: 0 };
  if (rows.length === 1) {
    const pts = cleanOrthogonalPath([{ x: rows[0].a, z: rows[0].z }, { x: rows[0].b, z: rows[0].z }]);
    return { path: pts, splitIndex: 1 };
  }

  const buildChain = (slice: ScanRow[]): Pt[] => {
    const pts: Pt[] = [];
    let dir = 1;
    let curStartX = slice[0].a;
    for (let i = 0; i < slice.length; i++) {
      const row = slice[i];
      let endX = dir > 0 ? row.b : row.a;
      if (i + 1 < slice.length) {
        const next = slice[i + 1];
        const turnX = dir > 0 ? Math.min(row.b, next.b) : Math.max(row.a, next.a);
        const turnValid =
          (dir > 0 ? turnX - curStartX >= 0.1 : curStartX - turnX >= 0.1) &&
          (dir > 0 ? turnX - next.a >= 0.1 : next.b - turnX >= 0.1);
        const midPt = { x: turnX, z: (row.z + next.z) * 0.5 };
        if (!turnValid || !pointInPolygon(midPt, poly) || pointInKeepOuts(midPt, keepOuts)) {
          if (dir > 0 ? endX - curStartX >= 0.08 : curStartX - endX >= 0.08) {
            pts.push({ x: curStartX, z: row.z }, { x: endX, z: row.z });
          }
          break;
        }
        endX = turnX;
      }
      if (dir > 0 ? endX - curStartX < 0.08 : curStartX - endX < 0.08) break;
      pts.push({ x: curStartX, z: row.z }, { x: endX, z: row.z });
      curStartX = endX;
      dir = -dir;
    }
    return cleanOrthogonalPath(pts);
  };

  let bestPath: Pt[] = [];
  let bestLen = 0;
  for (let start = 0; start < rows.length; start++) {
    const cand = buildChain(rows.slice(start));
    const len = pathLengthM(cand);
    if (len > bestLen) {
      bestLen = len;
      bestPath = cand;
    }
  }
  return { path: bestPath, splitIndex: Math.floor(bestPath.length / 2) };
}

/**
 * Generate doorway-aligned counter-flow bifilar spiral (回字形双回盘管) inside the largest
 * clear inscribed rectangle of a room slice (including concave L-shaped rooms!).
 */
function buildSpiralPath(
  poly: Pt[],
  spacingM: number,
  clipBox?: { minX?: number; maxX?: number; minZ?: number; maxZ?: number },
  keepOuts: KeepOutBox[] = [],
  entryTarget?: Pt,
  entrySide?: Side,
): CoilResult {
  const box = computeTrimmedClearBox(poly, spacingM, clipBox, keepOuts);
  if (!box.stillHits && box.x1 - box.x0 >= 0.14 && box.z1 - box.z0 >= 0.14 && isBoxInsidePolygon(box.x0, box.x1, box.z0, box.z1, poly)) {
    return buildEvenGridBifilarSpiral(box.x0, box.x1, box.z0, box.z1, spacingM, entryTarget, entrySide);
  }

  // Try largest inscribed clear rectangle (handles concave L-shaped rooms & interior keep-outs cleanly!)
  const inscribed = findLargestInscribedRect(poly, clipBox, keepOuts);
  if (inscribed) {
    const bnd = polyBounds(poly);
    const fullArea = Math.max(0.25, (bnd.maxX - bnd.minX) * (bnd.maxZ - bnd.minZ));
    const rectArea = (inscribed.x1 - inscribed.x0) * (inscribed.z1 - inscribed.z0);
    if (rectArea >= fullArea * 0.32 || rectArea >= 1.2) {
      return buildEvenGridBifilarSpiral(inscribed.x0, inscribed.x1, inscribed.z0, inscribed.z1, spacingM, entryTarget, entrySide);
    }
  }

  return buildSerpentinePath(poly, spacingM, clipBox, keepOuts, entryTarget);
}

// ---------------- Smooth 2D SVG / Canvas Circular-Arc Converters ----------------

/**
 * Convert an orthogonal UFH coil/trunk polyline into an SVG `<path d="...">` string with
 * smooth circular-arc bends (`R` clamped to <= 0.48 × adjacent segment lengths per JGJ 142).
 */
export function heatingPathToSvgD(pts: Pt[], bendRadiusM = UFH_DEFAULT_BEND_RADIUS_M): string {
  const clean = cleanOrthogonalPath(pts);
  if (clean.length < 2) return "";
  const parts: string[] = [`M ${r4(clean[0].x)} ${r4(clean[0].z)}`];
  for (let i = 1; i < clean.length - 1; i++) {
    const prev = clean[i - 1];
    const curr = clean[i];
    const next = clean[i + 1];
    const inX = curr.x - prev.x;
    const inZ = curr.z - prev.z;
    const outX = next.x - curr.x;
    const outZ = next.z - curr.z;
    const lenIn = Math.hypot(inX, inZ);
    const lenOut = Math.hypot(outX, outZ);
    if (lenIn < 0.01 || lenOut < 0.01) {
      parts.push(`L ${r4(curr.x)} ${r4(curr.z)}`);
      continue;
    }
    const uInX = inX / lenIn;
    const uInZ = inZ / lenIn;
    const uOutX = outX / lenOut;
    const uOutZ = outZ / lenOut;
    const dot = Math.max(-1, Math.min(1, uInX * uOutX + uInZ * uOutZ));
    if (dot > 0.99 || dot < -0.99) {
      parts.push(`L ${r4(curr.x)} ${r4(curr.z)}`);
      continue;
    }
    const theta = Math.acos(dot);
    const tanHalf = Math.tan(theta * 0.5);
    const setback = Math.min(bendRadiusM * tanHalf, lenIn * 0.48, lenOut * 0.48);
    const radius = setback / tanHalf;
    if (setback < 0.005 || radius < 0.005) {
      parts.push(`L ${r4(curr.x)} ${r4(curr.z)}`);
      continue;
    }
    const pStartX = curr.x - uInX * setback;
    const pStartZ = curr.z - uInZ * setback;
    const pEndX = curr.x + uOutX * setback;
    const pEndZ = curr.z + uOutZ * setback;
    const cross = uInX * uOutZ - uInZ * uOutX;
    const sweep = cross > 0 ? 1 : 0;
    parts.push(`L ${r4(pStartX)} ${r4(pStartZ)}`);
    parts.push(`A ${r4(radius)} ${r4(radius)} 0 0 ${sweep} ${r4(pEndX)} ${r4(pEndZ)}`);
  }
  const last = clean[clean.length - 1];
  parts.push(`L ${r4(last.x)} ${r4(last.z)}`);
  return parts.join(" ");
}

/**
 * Sample a 2D UFH polyline into smooth circular-arc points for Canvas / PDF renderers.
 */
export function sampleSmoothHeatingPath2D(pts: Pt[], bendRadiusM = UFH_DEFAULT_BEND_RADIUS_M, arcSteps = 6): Pt[] {
  const clean = cleanOrthogonalPath(pts);
  if (clean.length <= 2) return clean;
  const out: Pt[] = [clean[0]];
  for (let i = 1; i < clean.length - 1; i++) {
    const prev = clean[i - 1];
    const curr = clean[i];
    const next = clean[i + 1];
    const inX = curr.x - prev.x;
    const inZ = curr.z - prev.z;
    const outX = next.x - curr.x;
    const outZ = next.z - curr.z;
    const lenIn = Math.hypot(inX, inZ);
    const lenOut = Math.hypot(outX, outZ);
    if (lenIn < 0.01 || lenOut < 0.01) {
      out.push(curr);
      continue;
    }
    const uInX = inX / lenIn;
    const uInZ = inZ / lenIn;
    const uOutX = outX / lenOut;
    const uOutZ = outZ / lenOut;
    const dot = Math.max(-1, Math.min(1, uInX * uOutX + uInZ * uOutZ));
    if (dot > 0.99 || dot < -0.99) {
      out.push(curr);
      continue;
    }
    const theta = Math.acos(dot);
    const halfTheta = theta * 0.5;
    const tanHalf = Math.tan(halfTheta);
    const setback = Math.min(bendRadiusM * tanHalf, lenIn * 0.48, lenOut * 0.48);
    if (setback < 0.005) {
      out.push(curr);
      continue;
    }
    const pStart = { x: curr.x - uInX * setback, z: curr.z - uInZ * setback };
    const pEnd = { x: curr.x + uOutX * setback, z: curr.z + uOutZ * setback };
    const w = Math.cos(halfTheta);
    for (let s = 0; s <= arcSteps; s++) {
      const t = s / arcSteps;
      const omt = 1 - t;
      const b0 = omt * omt;
      const b1 = 2 * omt * t * w;
      const b2 = t * t;
      const denom = b0 + b1 + b2 || 1;
      const pt = {
        x: r4((b0 * pStart.x + b1 * curr.x + b2 * pEnd.x) / denom),
        z: r4((b0 * pStart.z + b1 * curr.z + b2 * pEnd.z) / denom),
      };
      if (Math.hypot(pt.x - out[out.length - 1].x, pt.z - out[out.length - 1].z) > 0.002) {
        out.push(pt);
      }
    }
  }
  const last = clean[clean.length - 1];
  if (Math.hypot(last.x - out[out.length - 1].x, last.z - out[out.length - 1].z) > 0.002) {
    out.push(last);
  }
  return out;
}

function pathLengthM(pts: Pt[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    sum += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }
  return sum;
}

function pathToSegments(pts: Pt[]): { a: Pt; b: Pt }[] {
  const segs: { a: Pt; b: Pt }[] = [];
  for (let i = 1; i < pts.length; i++) {
    if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) > 0.004) {
      segs.push({ a: pts[i - 1], b: pts[i] });
    }
  }
  return segs;
}

/** Build room keep-out rectangles for fixed wardrobes/cabinets, bathroom showers, and toilets */
function roomKeepOuts(
  room: Room,
  fp: Floorplan,
  idx: WallIndex,
  placements?: Placement[],
  lookup?: (id: string) => CatalogItem | undefined,
  cabinets?: CabinetSettings,
): KeepOutBox[] {
  const boxes: KeepOutBox[] = [];
  if (room.kind === "bathroom") {
    const door = doorsOf(fp, idx, room.id)[0];
    const walls = idx.byRoom.get(room.id) ?? [];
    if (door && walls.length) {
      const farWall = [...walls].sort((a, b) => dist(along(b, b.len / 2), door.at) - dist(along(a, a.len / 2), door.at))[0];
      if (farWall) {
        const p1 = farWall.a;
        const p2 = farWall.b;
        const p3 = { x: farWall.b.x + farWall.n.x * 0.72, z: farWall.b.z + farWall.n.z * 0.72 };
        const p4 = { x: farWall.a.x + farWall.n.x * 0.72, z: farWall.a.z + farWall.n.z * 0.72 };
        boxes.push({
          minX: Math.min(p1.x, p2.x, p3.x, p4.x),
          maxX: Math.max(p1.x, p2.x, p3.x, p4.x),
          minZ: Math.min(p1.z, p2.z, p3.z, p4.z),
          maxZ: Math.max(p1.z, p2.z, p3.z, p4.z),
        });
      }
    }
  }
  if (placements && lookup) {
    for (const p of placements) {
      if (p.roomId !== room.id) continue;
      const it = lookup(p.itemId);
      if (!it || (it.shape !== "wardrobe" && it.shape !== "cabinet")) continue;
      const fpBox = footprint(it, p.x, p.z, p.rot);
      boxes.push({ minX: fpBox.minX, maxX: fpBox.maxX, minZ: fpBox.minZ, maxZ: fpBox.maxZ });
    }
  }
  if (cabinets?.items?.length) {
    for (const cab of cabinets.items) {
      if (cab.roomId !== room.id || !cab.worldPos) continue;
      if (cab.kind === "kitchen_wall" || (cab.worldPos.elevationM ?? 0) > 0.3) continue;
      const wM = cab.widthMm / 1000;
      const dM = cab.depthMm / 1000;
      const rad = (cab.worldPos.rot * Math.PI) / 180;
      const hw = (Math.abs(Math.cos(rad)) * wM + Math.abs(Math.sin(rad)) * dM) / 2;
      const hd = (Math.abs(Math.sin(rad)) * wM + Math.abs(Math.cos(rad)) * dM) / 2;
      boxes.push({
        minX: cab.worldPos.x - hw,
        maxX: cab.worldPos.x + hw,
        minZ: cab.worldPos.z - hd,
        maxZ: cab.worldPos.z + hd,
      });
    }
  }
  return boxes;
}

// ---------------- Stage 1: Doorway-Only Weighted Room Tree ----------------

type DoorTreeEdge = {
  id: string;
  doorId?: string;
  fromRoomId: string;
  toRoomId: string;
  at: Pt;
  /** Unit tangent along shared doorway wall (cardinal-snapped) */
  tangent: Pt;
  /** Unit normal pointing from fromRoomId into toRoomId (cardinal-snapped) */
  normalIntoTo: Pt;
  /** Safe half-width along `tangent` strictly inside both rooms' shared opening */
  usableHalfM: number;
  isFallback: boolean;
};

function roomTransitCost(kind: Room["kind"]): number {
  if (kind === "other" || kind === "genkan") return 1.0;
  if (kind === "living" || kind === "dining") return 1.25;
  if (kind === "kitchen" || kind === "laundry") return 1.5;
  if (kind === "bathroom") return 6.0;
  return 8.5; // bedroom / study / washitsu — avoid transiting unless it's the only doorway
}

function buildDoorwayRoomTree(
  fp: Floorplan,
  idx: WallIndex,
  manifoldRoomId: string,
  targetRoomIds: string[],
  shelterRoomId?: string,
): Map<string, DoorTreeEdge> {
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const roomCenters = new Map(fp.rooms.map((r) => [r.id, roomInterior(r.polygon)]));

  const makeEdge = (
    fromRoomId: string,
    toRoomId: string,
    wall: Wall,
    sOnWall: number,
    atRaw: Pt,
    doorId: string | undefined,
    isFallback: boolean,
  ): DoorTreeEdge => {
    // Clamp doorway point cleanly onto the shared span between fromRoomId and toRoomId
    let spanMin = 0;
    let spanMax = wall.len;
    for (const sp of idx.shared) {
      if (sp.a === wall && sp.b.roomId === toRoomId) {
        spanMin = Math.max(spanMin, sp.s0);
        spanMax = Math.min(spanMax, sp.s1);
        break;
      }
      if (sp.b === wall && sp.a.roomId === toRoomId) {
        const p0 = project(wall, along(sp.a, sp.s0)).s;
        const p1 = project(wall, along(sp.a, sp.s1)).s;
        spanMin = Math.max(spanMin, Math.min(p0, p1));
        spanMax = Math.min(spanMax, Math.max(p0, p1));
        break;
      }
    }
    const clampedS = Math.max(spanMin + 0.08, Math.min(spanMax - 0.08, sOnWall));
    const snappedAt = along(wall, clampedS);
    const maxHalfDoor = DOOR_HALF_WIDTH_M - DOOR_JAMB_MARGIN_M; // 0.36m
    const availLeft = Math.max(0.03, clampedS - (spanMin + 0.07));
    const availRight = Math.max(0.03, (spanMax - 0.07) - clampedS);
    const usableHalfM = Math.max(0.03, Math.min(maxHalfDoor, availLeft, availRight));

    const tangent = snapCardinal(wall.u);
    // wall.n points INTO fromRoomId, so -wall.n points INTO toRoomId
    const normalIntoTo = snapCardinal({ x: -wall.n.x, z: -wall.n.z });
    const edgeKey = `${fromRoomId}->${toRoomId}@${r2(snappedAt.x)},${r2(snappedAt.z)}`;
    return {
      id: edgeKey,
      doorId,
      fromRoomId,
      toRoomId,
      at: { x: r3(snappedAt.x), z: r3(snappedAt.z) },
      tangent,
      normalIntoTo,
      usableHalfM,
      isFallback,
    };
  };

  // Build real-doorway adjacency first
  const adj = new Map<string, Array<{ edge: DoorTreeEdge; cost: number }>>();
  const addAdj = (u: string, edge: DoorTreeEdge, baseCost: number) => {
    const list = adj.get(u) ?? [];
    list.push({ edge, cost: baseCost });
    adj.set(u, list);
  };

  for (const room of fp.rooms) {
    if (room.id === shelterRoomId) continue;
    for (const d of doorsOf(fp, idx, room.id)) {
      if (!d.other || d.other.roomId === shelterRoomId || d.other.roomId === room.id) continue;
      const otherRoom = roomById.get(d.other.roomId);
      if (!otherRoom) continue;
      const edge = makeEdge(room.id, d.other.roomId, d.wall, d.s, d.at, d.doorId, false);
      const cA = roomCenters.get(room.id)!;
      const cB = roomCenters.get(otherRoom.id)!;
      const w = roomTransitCost(otherRoom.kind) + Math.hypot(cB.x - cA.x, cB.z - cA.z) * 0.12;
      addAdj(room.id, edge, w);
    }
  }

  const runDijkstra = (): { distMap: Map<string, number>; parentEdge: Map<string, DoorTreeEdge> } => {
    const distMap = new Map<string, number>([[manifoldRoomId, 0]]);
    const parentEdge = new Map<string, DoorTreeEdge>();
    const visited = new Set<string>();
    while (true) {
      let bestU: string | null = null;
      let bestD = Infinity;
      for (const [u, d] of distMap) {
        if (!visited.has(u) && d < bestD) {
          bestD = d;
          bestU = u;
        }
      }
      if (bestU === null) break;
      visited.add(bestU);
      for (const { edge, cost } of adj.get(bestU) ?? []) {
        const nd = bestD + cost;
        if (nd < (distMap.get(edge.toRoomId) ?? Infinity)) {
          distMap.set(edge.toRoomId, nd);
          parentEdge.set(edge.toRoomId, edge);
        }
      }
    }
    return { distMap, parentEdge };
  };

  let res = runDijkstra();

  // Only if any target heated room is completely unreachable via real doors (e.g. doorless synthetic plan),
  // add high-cost shared-wall fallback edges for disconnected rooms.
  const hasUnreachable = targetRoomIds.some((rid) => rid !== manifoldRoomId && !res.parentEdge.has(rid));
  if (hasUnreachable) {
    for (const sp of idx.shared) {
      if (sp.a.roomId === shelterRoomId || sp.b.roomId === shelterRoomId) continue;
      const midS = (sp.s0 + sp.s1) * 0.5;
      const midPt = along(sp.a, midS);
      const midSB = project(sp.b, midPt).s;
      const eAB = makeEdge(sp.a.roomId, sp.b.roomId, sp.a, midS, midPt, undefined, true);
      const eBA = makeEdge(sp.b.roomId, sp.a.roomId, sp.b, midSB, midPt, undefined, true);
      addAdj(sp.a.roomId, eAB, 50);
      addAdj(sp.b.roomId, eBA, 50);
    }
    res = runDijkstra();
  }

  return res.parentEdge;
}

// ---------------- Stage 2: Perimeter Side & Trunk Highway Strip Reservation ----------------

function pointSideInBox(p: Pt, b: { minX: number; maxX: number; minZ: number; maxZ: number }): Side {
  const dN = Math.abs(p.z - b.minZ);
  const dS = Math.abs(p.z - b.maxZ);
  const dW = Math.abs(p.x - b.minX);
  const dE = Math.abs(p.x - b.maxX);
  const m = Math.min(dN, dS, dW, dE);
  if (m === dN) return "N";
  if (m === dS) return "S";
  if (m === dW) return "W";
  return "E";
}

/**
 * Find the shortest set of perimeter walls of rectangular box `b` connecting `inPt` to `outPt`
 * (clockwise vs counter-clockwise around the perimeter).
 */
function perimeterSidesBetween(
  inPt: Pt,
  outPt: Pt,
  b: { minX: number; maxX: number; minZ: number; maxZ: number },
): Side[] {
  const sIn = pointSideInBox(inPt, b);
  const sOut = pointSideInBox(outPt, b);
  if (sIn === sOut) return [sIn];

  const W = b.maxX - b.minX;
  const H = b.maxZ - b.minZ;
  const perim = 2 * (W + H);
  // Parameterize perimeter clockwise starting from NW corner (minX, minZ):
  // N: [0, W], E: [W, W+H], S: [W+H, 2W+H], W: [2W+H, 2W+2H]
  const toPerimT = (p: Pt, s: Side): number => {
    const cx = Math.max(b.minX, Math.min(b.maxX, p.x));
    const cz = Math.max(b.minZ, Math.min(b.maxZ, p.z));
    if (s === "N") return cx - b.minX;
    if (s === "E") return W + (cz - b.minZ);
    if (s === "S") return W + H + (b.maxX - cx);
    return 2 * W + H + (b.maxZ - cz);
  };

  const t1 = toPerimT(inPt, sIn);
  const t2 = toPerimT(outPt, sOut);
  const cwDist = (t2 - t1 + perim) % perim;
  const ccwDist = (t1 - t2 + perim) % perim;
  const order: Side[] = ["N", "E", "S", "W"];
  const idx1 = order.indexOf(sIn);
  const idx2 = order.indexOf(sOut);

  const sides: Side[] = [sIn];
  if (cwDist <= ccwDist) {
    let i = idx1;
    while (i !== idx2) {
      i = (i + 1) % 4;
      sides.push(order[i]);
    }
  } else {
    let i = idx1;
    while (i !== idx2) {
      i = (i + 3) % 4;
      sides.push(order[i]);
    }
  }
  return sides;
}

function makePerimeterStripBox(
  b: { minX: number; maxX: number; minZ: number; maxZ: number },
  side: Side,
  depthM: number,
): KeepOutBox {
  if (side === "N") return { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.minZ + depthM };
  if (side === "S") return { minX: b.minX, maxX: b.maxX, minZ: b.maxZ - depthM, maxZ: b.maxZ };
  if (side === "W") return { minX: b.minX, maxX: b.minX + depthM, minZ: b.minZ, maxZ: b.maxZ };
  return { minX: b.maxX - depthM, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
}

// ---------------- Stage 3: Room-Local 50mm Wall-Safe Orthogonal A* Planar Router ----------------

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, val: number): void {
    const ks = this.keys;
    const vs = this.vals;
    let i = ks.length;
    ks.push(key);
    vs.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (ks[p] <= ks[i]) break;
      ks[i] = ks[p];
      vs[i] = vs[p];
      ks[p] = key;
      vs[p] = val;
      i = p;
    }
  }
  pop(): number {
    const ks = this.keys;
    const vs = this.vals;
    const top = vs[0];
    const lastK = ks.pop()!;
    const lastV = vs.pop()!;
    if (ks.length > 0) {
      ks[0] = lastK;
      vs[0] = lastV;
      let i = 0;
      const n = ks.length;
      while (true) {
        let l = (i << 1) + 1;
        let r = l + 1;
        let sm = i;
        if (l < n && ks[l] < ks[sm]) sm = l;
        if (r < n && ks[r] < ks[sm]) sm = r;
        if (sm === i) break;
        const tk = ks[i];
        const tv = vs[i];
        ks[i] = ks[sm];
        vs[i] = vs[sm];
        ks[sm] = tk;
        vs[sm] = tv;
        i = sm;
      }
    }
    return top;
  }
}

type RoomPipeJob = {
  id: string;
  loopIdx: number;
  kind: "supply" | "return";
  start: Pt;
  end: Pt;
  /** True if this pipe terminates at a coil inside this room (vs transiting to an exit door) */
  isLocalCoil: boolean;
  /** Preferred routing priority (lower = routed earlier, hugs wall tighter) */
  priority: number;
};

type RoomGrid = {
  nx: number;
  nz: number;
  originX: number;
  originZ: number;
  step: number;
  walkable: Uint8Array;
  baseCost: Float32Array;
  occupied: Uint16Array;
  portReserved: Uint16Array;
  poly: Pt[];
};

function buildRoomGrid(
  room: Room,
  highwayBoxes: KeepOutBox[],
  coilBoxes: KeepOutBox[],
  furnitureKeepOuts: KeepOutBox[],
  gatePoints: Pt[],
): RoomGrid {
  const b = polyBounds(room.polygon);
  const step = TRUNK_GRID_M;
  // Align grid to 50mm world lattice so parallel tracks snap cleanly
  const originX = Math.floor(b.minX / step) * step;
  const originZ = Math.floor(b.minZ / step) * step;
  const nx = Math.max(3, Math.ceil((b.maxX - originX) / step) + 1);
  const nz = Math.max(3, Math.ceil((b.maxZ - originZ) / step) + 1);
  const total = nx * nz;
  const walkable = new Uint8Array(total);
  const baseCost = new Float32Array(total);
  const occupied = new Uint16Array(total);
  const portReserved = new Uint16Array(total);

  const minWallMargin = 0.055;
  for (let iz = 0; iz < nz; iz++) {
    const z = r3(originZ + iz * step);
    for (let ix = 0; ix < nx; ix++) {
      const x = r3(originX + ix * step);
      const p: Pt = { x, z };
      const idx = iz * nx + ix;
      if (!pointInPolygon(p, room.polygon)) continue;
      const wDist = distToPolyBoundary(p, room.polygon);
      const nearGate = gatePoints.some((g) => Math.hypot(g.x - x, g.z - z) <= 0.24);
      if (wDist < minWallMargin && !nearGate) continue;

      walkable[idx] = 1;

      const inHighway = highwayBoxes.some(
        (hb) => x >= hb.minX - 0.02 && x <= hb.maxX + 0.02 && z >= hb.minZ - 0.02 && z <= hb.maxZ + 0.02,
      );
      const inCoil = coilBoxes.some(
        (cb) => x > cb.minX + 0.01 && x < cb.maxX - 0.01 && z > cb.minZ + 0.01 && z < cb.maxZ - 0.01,
      );
      const inFurn = furnitureKeepOuts.some(
        (fb) => x > fb.minX + 0.01 && x < fb.maxX - 0.01 && z > fb.minZ + 0.01 && z < fb.maxZ - 0.01,
      );

      if (inCoil) {
        baseCost[idx] = 2400; // Virtually forbidden: trunks never cross coils
      } else if (inHighway) {
        // Gentle wall-hugging gradient inside highway strip so pipes stack tightly side-by-side!
        baseCost[idx] = 10 + Math.min(6, wDist * 8);
      } else if (inFurn) {
        baseCost[idx] = 65;
      } else {
        baseCost[idx] = 24 + Math.min(8, wDist * 4);
      }
    }
  }

  return { nx, nz, originX, originZ, step, walkable, baseCost, occupied, portReserved, poly: room.polygon };
}

function nearestWalkableCell(grid: RoomGrid, p: Pt): [number, number] | null {
  const gx = Math.max(0, Math.min(grid.nx - 1, Math.round((p.x - grid.originX) / grid.step)));
  const gz = Math.max(0, Math.min(grid.nz - 1, Math.round((p.z - grid.originZ) / grid.step)));
  if (grid.walkable[gz * grid.nx + gx]) return [gx, gz];
  // Spiral ring search up to 6 cells
  for (let rad = 1; rad <= 8; rad++) {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dz = -rad; dz <= rad; dz++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (Math.abs(dx) !== rad && Math.abs(dz) !== rad) continue;
        const ix = gx + dx;
        const iz = gz + dz;
        if (ix < 0 || ix >= grid.nx || iz < 0 || iz >= grid.nz) continue;
        if (!grid.walkable[iz * grid.nx + ix]) continue;
        const cx = grid.originX + ix * grid.step;
        const cz = grid.originZ + iz * grid.step;
        const d = Math.hypot(cx - p.x, cz - p.z);
        if (d < bestD) {
          bestD = d;
          best = [ix, iz];
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Connect two close points orthogonally while keeping the intermediate corner inside `poly`. */
function safeOrthoConnect(a: Pt, b: Pt, poly: Pt[]): Pt[] {
  const ax = r3(a.x), az = r3(a.z), bx = r3(b.x), bz = r3(b.z);
  if (Math.abs(ax - bx) < ORTHO_EPS && Math.abs(az - bz) < ORTHO_EPS) return [];
  if (Math.abs(ax - bx) < ORTHO_EPS || Math.abs(az - bz) < ORTHO_EPS) return [{ x: bx, z: bz }];
  const c1: Pt = { x: bx, z: az };
  const c2: Pt = { x: ax, z: bz };
  const ok1 = pointInPolygon(c1, poly);
  const ok2 = pointInPolygon(c2, poly);
  if (ok1 && !ok2) return [c1, { x: bx, z: bz }];
  if (ok2 && !ok1) return [c2, { x: bx, z: bz }];
  // Both inside (or both on boundary): pick the corner further from walls
  return distToPolyBoundary(c1, poly) >= distToPolyBoundary(c2, poly)
    ? [c1, { x: bx, z: bz }]
    : [c2, { x: bx, z: bz }];
}

/**
 * Direction-aware orthogonal A* inside `grid` from `start` to `end`:
 * - 4 states per cell (direction 0..3: E, W, S, N) for exact turn penalties!
 * - Avoids occupied lanes (+1800) & coils (+2400) so parallel pipes stack cleanly at 50mm spacing.
 * - Guaranteed strictly inside `room.polygon` (zero solid-wall crossings).
 */
function astarRoomGrid(grid: RoomGrid, start: Pt, end: Pt, markOccupied: boolean): Pt[] {
  const sCell = nearestWalkableCell(grid, start);
  const eCell = nearestWalkableCell(grid, end);
  if (!sCell || !eCell) {
    return cleanOrthogonalPath([start, ...safeOrthoConnect(start, end, grid.poly)]);
  }
  const [sx, sz] = sCell;
  const [ex, ez] = eCell;
  if (sx === ex && sz === ez) {
    return cleanOrthogonalPath([start, ...safeOrthoConnect(start, end, grid.poly)]);
  }

  const { nx, nz, walkable, baseCost, occupied, portReserved } = grid;
  const cellCount = nx * nz;
  const stateCount = cellCount * 4;
  const gScore = new Float32Array(stateCount);
  gScore.fill(1e12);
  const parent = new Int32Array(stateCount);
  parent.fill(-1);
  const closed = new Uint8Array(stateCount);
  const heap = new MinHeap();

  const DX = [1, -1, 0, 0];
  const DZ = [0, 0, 1, -1];
  const TURN_COST = 16;

  const sIdx = sz * nx + sx;
  const eIdx = ez * nx + ex;
  const h0 = (Math.abs(ex - sx) + Math.abs(ez - sz)) * 10;
  for (let d = 0; d < 4; d++) {
    const st = sIdx * 4 + d;
    gScore[st] = 0;
    heap.push(h0, st);
  }

  let goalState = -1;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cIdx = cur >> 2;
    const cDir = cur & 3;
    if (cIdx === eIdx) {
      goalState = cur;
      break;
    }
    const cx = cIdx % nx;
    const cz = (cIdx - cx) / nx;
    const curG = gScore[cur];

    for (let nd = 0; nd < 4; nd++) {
      // Disallow instant 180° reversal
      if ((cDir ^ 1) === nd && parent[cur] !== -1) continue;
      const nxPos = cx + DX[nd];
      const nzPos = cz + DZ[nd];
      if (nxPos < 0 || nxPos >= nx || nzPos < 0 || nzPos >= nz) continue;
      const nIdx = nzPos * nx + nxPos;
      if (!walkable[nIdx]) continue;
      const nSt = nIdx * 4 + nd;
      if (closed[nSt]) continue;

      let stepCost = baseCost[nIdx];
      if (nIdx !== eIdx) {
        if (occupied[nIdx] > 0) stepCost += 1800 * occupied[nIdx];
        if (portReserved[nIdx] > 0) stepCost += 260;
      }
      if (nd !== cDir && parent[cur] !== -1) stepCost += TURN_COST;

      const tentG = curG + stepCost;
      if (tentG < gScore[nSt]) {
        gScore[nSt] = tentG;
        parent[nSt] = cur;
        const h = (Math.abs(ex - nxPos) + Math.abs(ez - nzPos)) * 10;
        heap.push(tentG + h, nSt);
      }
    }
  }

  if (goalState === -1) {
    return cleanOrthogonalPath([start, ...safeOrthoConnect(start, end, grid.poly)]);
  }

  // Reconstruct cell path
  const cells: number[] = [];
  let st = goalState;
  while (st !== -1) {
    cells.push(st >> 2);
    st = parent[st];
  }
  cells.reverse();

  if (markOccupied) {
    for (let i = 1; i < cells.length - 1; i++) {
      occupied[cells[i]]++;
    }
  }

  const pts: Pt[] = [start];
  const firstX = r3(grid.originX + (cells[0] % nx) * grid.step);
  const firstZ = r3(grid.originZ + Math.floor(cells[0] / nx) * grid.step);
  pts.push(...safeOrthoConnect(start, { x: firstX, z: firstZ }, grid.poly));

  for (let i = 1; i < cells.length; i++) {
    const c = cells[i];
    const x = r3(grid.originX + (c % nx) * grid.step);
    const z = r3(grid.originZ + Math.floor(c / nx) * grid.step);
    pts.push({ x, z });
  }
  const lastGrid = pts[pts.length - 1];
  pts.push(...safeOrthoConnect(lastGrid, end, grid.poly));
  return cleanOrthogonalPath(pts);
}

// ---------------- Main Entry Point: heatingPlan() ----------------

export function heatingPlan(input: {
  fp: Floorplan;
  market: string;
  settings?: HeatingSettings;
  utilityPoints?: UtilityPoint[];
  shelterRoomId?: string;
  placements?: Placement[];
  cabinets?: CabinetSettings;
  lookup?: (id: string) => CatalogItem | undefined;
}): HeatingPlan {
  const { fp, market, utilityPoints, shelterRoomId, placements, cabinets, lookup } = input;
  const recommended = isHeatingRecommended(market);
  const enabled = input.settings?.enabled ?? false;
  const system: HeatingSystem = input.settings?.system ?? "hydronic";
  const pattern: HeatingPattern = input.settings?.pattern ?? "spiral";
  const baseSpacingMm = Math.round(Math.max(100, Math.min(300, input.settings?.spacingMm ?? 200)) / 10) * 10;
  const supplyTempC = Math.round(Math.max(30, Math.min(55, input.settings?.supplyTempC ?? 45)));

  const climateNote: I18n = recommended
    ? tr(
        `Underfloor heating is well suited for ${market.toUpperCase()} winter climates (hydronic heat-pump / condensing boiler loop at ${supplyTempC} °C).`,
        `${market.toUpperCase()} 市场冬季有采暖需求，适合铺设水地暖（建议供水 ${supplyTempC} °C，配冷凝炉或空气能热泵）。`,
        `${market.toUpperCase()} 市場冬季有採暖需求，適合鋪設水地暖（建議供水 ${supplyTempC} °C）。`,
        `${market.toUpperCase()} 地域の冬季暖房に適した床暖房プランです（推奨往き温度 ${supplyTempC} °C）。`,
      )
    : tr(
        `${market.toUpperCase()} has a warm/tropical climate — underfloor heating is off by default and generally unnecessary except for optional bathroom floor warming.`,
        `${market.toUpperCase()} 属于热带/温暖气候，地暖默认关闭；除卫生间防潮电热膜外一般无需全屋铺设。`,
        `${market.toUpperCase()} 屬於熱帶／溫暖氣候，地暖預設關閉；除浴室防潮電熱外一般無需全屋鋪設。`,
        `${market.toUpperCase()} は温暖・熱帯気候のため床暖房は既定オフです（必要な場合のみ浴室等に任意設定）。`,
      );

  if (!enabled) {
    return {
      enabled: false,
      recommendedForMarket: recommended,
      climateNote,
      system,
      pattern,
      spacingMm: baseSpacingMm,
      supplyTempC,
      loops: [],
      issues: [{ level: "info", code: "heating_disabled", message: climateNote }],
      totals: {
        heatedAreaM2: 0,
        loopCount: 0,
        pipeLengthM: 0,
        totalHeatLoadW: 0,
        manifoldPorts: 0,
        thermostats: 0,
        insulationM2: 0,
        screedM3: 0,
        maxLoopM: 0,
        minLoopM: 0,
        balanceRatio: 1,
      },
      explain: [climateNote],
    };
  }

  const idx = wallIndex(fp);
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const origins = resolveMepOrigins(fp, utilityPoints, undefined, {
    shelterRoomId,
    cabinets,
    placements,
    lookup,
  });
  const manualSupply = utilityPoints?.find((p) => p.kind === "supply");
  const manualUfh = utilityPoints?.find((p) => p.kind === "ufh_manifold");

  let manifoldLoc:
    | {
        roomId: string;
        at: Pt;
        h: number;
        wallIndex?: number;
        enclosureKind?: UfhManifoldEnclosureKind;
        enclosedInCabinetId?: string;
        inferred: boolean;
        reason: I18n;
      }
    | undefined;
  const ufhSpec = MEP_WALL_BOX_SPECS.ufh_manifold;
  if (manualUfh && origins.ufhManifold) {
    manifoldLoc = {
      roomId: origins.ufhManifold.roomId,
      at: { x: r3(origins.ufhManifold.x), z: r3(origins.ufhManifold.z) },
      h: origins.ufhManifold.h,
      wallIndex: origins.ufhManifold.wallIndex,
      enclosureKind: origins.ufhManifold.enclosureKind,
      enclosedInCabinetId: origins.ufhManifold.enclosedInCabinetId,
      inferred: false,
      reason: origins.ufhManifold.reason,
    };
  } else if (origins.ufhManifold) {
    // Always prioritize cabinet-concealed UFH manifold (kitchen_base / kitchen_counter / kitchen_cabinet_zone / utility_cabinet)
    // over a raw wall-mounted main water supply valve so the manifold is NEVER stranded naked on an opposite aisle wall!
    manifoldLoc = {
      roomId: origins.ufhManifold.roomId,
      at: { x: r3(origins.ufhManifold.x), z: r3(origins.ufhManifold.z) },
      h: origins.ufhManifold.h,
      wallIndex: origins.ufhManifold.wallIndex,
      enclosureKind: origins.ufhManifold.enclosureKind,
      enclosedInCabinetId: origins.ufhManifold.enclosedInCabinetId,
      inferred: origins.ufhManifold.inferred,
      reason: origins.ufhManifold.reason,
    };
  } else if (manualSupply && origins.supply) {
    const supWall = wallAt(idx, origins.supply.roomId, origins.supply.wallIndex);
    const fitsAtSupply =
      supWall &&
      origins.supply.s !== undefined &&
      isBoxContainedInSolidSpan(
        fp,
        supWall,
        origins.supply.s,
        ufhSpec.defaultY,
        ufhSpec.widthM,
        ufhSpec.heightM,
        ufhSpec.minMarginM,
        ufhSpec.avoidWindowsAtAllHeights,
      ).valid;
    if (fitsAtSupply) {
      manifoldLoc = {
        roomId: origins.supply.roomId,
        at: { x: r3(origins.supply.x), z: r3(origins.supply.z) },
        h: ufhSpec.defaultY,
        wallIndex: origins.supply.wallIndex,
        enclosureKind: "recessed_box",
        inferred: false,
        reason: tr(
          "Placed beside the marked main water supply for short boiler/heat-pump headers.",
          "靠近已标注的主进水口，缩短锅炉/热泵主干管距离。",
          "靠近已標註嘅主入水口，縮短鍋爐／熱泵主幹管距離。",
          "指定された給水元栓の近くに配置し、熱源ヘッダーを最短化しています。",
        ),
      };
    }
  }

  // Resolve manifold host wall & exact 3D-aligned coordinate frame
  let manifoldWall: Wall | undefined;
  let manifoldNormal: Pt = { x: 0, z: 1 };
  let manifoldBarDir: Pt = { x: 1, z: 0 };
  let manifoldMaxSafeW: number | undefined;
  if (manifoldLoc) {
    const rWalls = idx.byRoom.get(manifoldLoc.roomId) ?? [];
    manifoldWall =
      (manifoldLoc.wallIndex !== undefined ? wallAt(idx, manifoldLoc.roomId, manifoldLoc.wallIndex) : undefined) ??
      [...rWalls].sort((a, b) => toSegment(a, manifoldLoc!.at) - toSegment(b, manifoldLoc!.at))[0];
    if (manifoldWall) {
      manifoldNormal = snapCardinal(manifoldWall.n);
      // Matches Three.js rotY = Math.atan2(n.x, n.z) local +X axis = (cos(rotY), -sin(rotY)) = (n.z, -n.x)
      manifoldBarDir = { x: manifoldNormal.z, z: -manifoldNormal.x };
      const sOnWall = project(manifoldWall, manifoldLoc.at).s;
      const safeW = maxSafeBoxWidthAt(
        fp,
        manifoldWall,
        sOnWall,
        manifoldLoc.h,
        ufhSpec.heightM,
        0.04,
        ufhSpec.avoidWindowsAtAllHeights,
      );
      if (safeW !== null && safeW > 0.28) manifoldMaxSafeW = safeW;
    }
  }

  const selectedIds = input.settings?.rooms?.length ? new Set(input.settings.rooms) : null;
  const dryZonesOnly = Boolean(input.settings?.dryZonesOnly);
  const targetRooms = fp.rooms.filter((r) => {
    if (r.id === shelterRoomId || r.kind === "balcony" || r.kind === "terrace" || r.kind === "courtyard" || r.kind === "void" || r.kind === "garage" || r.kind === "stairwell") return false;
    if (dryZonesOnly && (r.kind === "bathroom" || r.kind === "kitchen" || r.kind === "laundry")) return false;
    if (selectedIds) return selectedIds.has(r.id);
    if (dryZonesOnly) {
      return r.kind === "living" || r.kind === "dining" || r.kind === "bedroom" || r.kind === "study" || r.kind === "washitsu" || (r.kind === "other" && r.area >= 4);
    }
    return r.kind === "living" || r.kind === "dining" || r.kind === "bedroom" || r.kind === "bathroom" || r.kind === "study" || r.kind === "washitsu" || r.kind === "other";
  });

  // ---- Stage 1: Doorway-Only Weighted Room Tree & Zone Counts ----
  const parentEdgeByRoom = manifoldLoc
    ? buildDoorwayRoomTree(fp, idx, manifoldLoc.roomId, targetRooms.map((r) => r.id), shelterRoomId)
    : new Map<string, DoorTreeEdge>();

  // Trace full room/door chain from manifoldRoomId -> targetRoomId
  const doorChainForRoom = (roomId: string): DoorTreeEdge[] => {
    if (!manifoldLoc || roomId === manifoldLoc.roomId) return [];
    const chain: DoorTreeEdge[] = [];
    let cur = roomId;
    const seen = new Set<string>([cur]);
    while (cur !== manifoldLoc.roomId) {
      const e = parentEdgeByRoom.get(cur);
      if (!e || seen.has(e.fromRoomId)) break;
      chain.push(e);
      cur = e.fromRoomId;
      seen.add(cur);
    }
    chain.reverse();
    return chain;
  };

  // Pre-compute zoneCount per target room
  type RoomZonePlan = {
    room: Room;
    roomSpacingMm: number;
    spacingM: number;
    heatedAreaM2: number;
    zoneCount: number;
    doorChain: DoorTreeEdge[];
    furnKeepOuts: KeepOutBox[];
  };
  const roomPlans: RoomZonePlan[] = targetRooms.map((room) => {
    const roomSpacingMm = room.kind === "bathroom" ? Math.min(baseSpacingMm, 150) : baseSpacingMm;
    const spacingM = roomSpacingMm / 1000;
    const furnKeepOuts = roomKeepOuts(room, fp, idx, placements, lookup, cabinets);
    const heatedAreaM2 = r2(Math.max(0.5, room.area * 0.82));
    const estCoilM = heatedAreaM2 / spacingM;
    const center = roomInterior(room.polygon);
    const tailDist = manifoldLoc ? Math.hypot(center.x - manifoldLoc.at.x, center.z - manifoldLoc.at.z) * 1.25 : 2.5;
    const estTotal = estCoilM + tailDist * 2;
    const zoneCount = Math.max(1, Math.ceil(estTotal / MAX_LOOP_M));
    return {
      room,
      roomSpacingMm,
      spacingM,
      heatedAreaM2,
      zoneCount,
      doorChain: doorChainForRoom(room.id),
      furnKeepOuts,
    };
  });

  // ---- Stage 2: Reserve Perimeter Trunk Highway Strips BEFORE Laying Coils ----
  // Count how many transit pipes pass along each perimeter side of each room!
  const roomHighwaySides = new Map<string, Map<Side, number>>();
  const addHighwaySidePipes = (roomId: string, side: Side, pipes: number) => {
    let m = roomHighwaySides.get(roomId);
    if (!m) {
      m = new Map();
      roomHighwaySides.set(roomId, m);
    }
    m.set(side, (m.get(side) ?? 0) + pipes);
  };

  if (manifoldLoc && system === "hydronic") {
    for (const rp of roomPlans) {
      const pipeCount = rp.zoneCount * 2;
      const chain = rp.doorChain;
      // For every intermediate transit room along the chain (from manifoldRoom to parent of rp.room)
      for (let i = 0; i < chain.length; i++) {
        const outEdge = chain[i];
        const transitRoom = roomById.get(outEdge.fromRoomId);
        if (!transitRoom) continue;
        const b = polyBounds(transitRoom.polygon);
        const inPt = i === 0 ? manifoldLoc.at : chain[i - 1].at;
        const outPt = outEdge.at;
        const sides = perimeterSidesBetween(inPt, outPt, b);
        for (const s of sides) {
          addHighwaySidePipes(transitRoom.id, s, pipeCount);
        }
      }
      // If this room has multiple zones (e.g. large living room split into Zone 1 + Zone 2),
      // reserve a compact highway strip on the entry door side so Zone 1 trunks never cross Zone 2!
      if (rp.zoneCount > 1 && chain.length > 0) {
        const b = polyBounds(rp.room.polygon);
        const entryDoor = chain[chain.length - 1];
        const entrySide = pointSideInBox(entryDoor.at, b);
        addHighwaySidePipes(rp.room.id, entrySide, rp.zoneCount * 2);
      }
    }
    // Also reserve a clean manifold apron strip on the manifold wall inside manifoldRoom
    const mRoom = roomById.get(manifoldLoc.roomId);
    if (mRoom) {
      const mb = polyBounds(mRoom.polygon);
      const mSide = pointSideInBox(manifoldLoc.at, mb);
      const totalLoopsEst = roomPlans.reduce((acc, rp) => acc + rp.zoneCount, 0);
      addHighwaySidePipes(mRoom.id, mSide, Math.min(8, totalLoopsEst));
    }
  }

  // Convert reserved highway pipe counts into concrete KeepOutBoxes per room
  const roomHighwayKeepOuts = new Map<string, KeepOutBox[]>();
  for (const [roomId, sideMap] of roomHighwaySides.entries()) {
    const room = roomById.get(roomId);
    if (!room) continue;
    const b = polyBounds(room.polygon);
    const W = b.maxX - b.minX;
    const H = b.maxZ - b.minZ;
    const strips: KeepOutBox[] = [];
    for (const [side, pipes] of sideMap.entries()) {
      const span = side === "N" || side === "S" ? H : W;
      // Don't starve very narrow rooms; cap strip to 36% of span
      const rawDepth = EDGE_INSET_M + Math.min(pipes, 10) * UFH_TRUNK_SPACING_M + 0.08;
      const depth = r3(Math.min(span * 0.36, rawDepth));
      if (depth >= 0.20 && span - depth >= 0.55) {
        strips.push(makePerimeterStripBox(b, side, depth));
      }
    }
    roomHighwayKeepOuts.set(roomId, strips);
  }

  // ---- Stage 3: Generate Doorway-Aligned Coils Strictly Outside Reserved Trunk Highways ----
  type DraftLoop = {
    id: string;
    room: Room;
    zoneIndex: number;
    zoneCount: number;
    zoneArea: number;
    roomSpacingMm: number;
    path: Pt[];
    coilSplitIndex: number;
    coilBox?: { x0: number; x1: number; z0: number; z1: number };
    coilLengthM: number;
    doorChain: DoorTreeEdge[];
    usedWallFallback: boolean;
  };
  const draftLoops: DraftLoop[] = [];
  let loopSeq = 0;

  // Helper: clockwise perimeter parameter [0, perim) starting from `refPt` around box `b`
  const cwPerimOffset = (refPt: Pt, targetPt: Pt, b: { minX: number; maxX: number; minZ: number; maxZ: number }): number => {
    const W = Math.max(0.01, b.maxX - b.minX);
    const H = Math.max(0.01, b.maxZ - b.minZ);
    const perim = 2 * (W + H);
    const toT = (p: Pt): number => {
      const s = pointSideInBox(p, b);
      const cx = Math.max(b.minX, Math.min(b.maxX, p.x));
      const cz = Math.max(b.minZ, Math.min(b.maxZ, p.z));
      if (s === "N") return cx - b.minX;
      if (s === "E") return W + (cz - b.minZ);
      if (s === "S") return W + H + (b.maxX - cx);
      return 2 * W + H + (b.maxZ - cz);
    };
    return (toT(targetPt) - toT(refPt) + perim) % perim;
  };

  for (const rp of roomPlans) {
    const { room, roomSpacingMm, spacingM, heatedAreaM2, zoneCount, doorChain, furnKeepOuts } = rp;
    const b = polyBounds(room.polygon);
    const highwayBoxes = roomHighwayKeepOuts.get(room.id) ?? [];
    const highwaySides = roomHighwaySides.get(room.id);

    // Entry reference point inside this room (either last doorway into room, or manifold if same room)
    const entryDoor = doorChain.length ? doorChain[doorChain.length - 1] : undefined;
    const entryRef: Pt | undefined = entryDoor
      ? entryDoor.at
      : manifoldLoc && manifoldLoc.roomId === room.id
        ? manifoldLoc.at
        : undefined;
    const entrySide: Side | undefined = entryRef ? pointSideInBox(entryRef, b) : undefined;

    // For leaf single-zone rooms with enough depth, add a subtle 0.22m entry-wall apron so twin
    // trunks enter cleanly along the door wall into the nearest coil corner with zero coil overlap
    const extraApron: KeepOutBox[] = [];
    if (entryDoor && entrySide && !highwayBoxes.length && system === "hydronic") {
      const span = entrySide === "N" || entrySide === "S" ? b.maxZ - b.minZ : b.maxX - b.minX;
      if (span >= 1.8) {
        extraApron.push(makePerimeterStripBox(b, entrySide, 0.22));
      }
    }

    const allKeepOuts = [...furnKeepOuts, ...highwayBoxes, ...extraApron];

    // Compute clear available box for multi-zone slicing along the LONGER clear axis!
    const clearForSlice = computeTrimmedClearBox(room.polygon, spacingM, undefined, [...highwayBoxes, ...extraApron]);
    const sliceAlongX = (clearForSlice.x1 - clearForSlice.x0) >= (clearForSlice.z1 - clearForSlice.z0);
    const sliceSpan = sliceAlongX ? clearForSlice.x1 - clearForSlice.x0 : clearForSlice.z1 - clearForSlice.z0;
    const zoneGap = Math.max(0.14, spacingM * 0.8);

    // If this room has a reserved Trunk Highway Strip on a long edge (e.g. South wall of living room),
    // align multi-zone coils to face that highway edge so Zone 1 trunks peel straight off the highway!
    let preferredZoneSide: Side | undefined = entrySide;
    if (zoneCount > 1 && highwaySides && highwaySides.size > 0) {
      const longSideCandidates: Side[] = sliceAlongX ? ["S", "N"] : ["E", "W"];
      let bestP = 0;
      for (const s of longSideCandidates) {
        const p = highwaySides.get(s) ?? 0;
        if (p > bestP) {
          bestP = p;
          preferredZoneSide = s;
        }
      }
    }

    for (let z = 0; z < zoneCount; z++) {
      loopSeq++;
      let clipBox: { minX?: number; maxX?: number; minZ?: number; maxZ?: number } | undefined;
      if (zoneCount > 1 && sliceSpan >= 0.6) {
        const subW = (sliceSpan - zoneGap * (zoneCount - 1)) / zoneCount;
        const startPos = (sliceAlongX ? clearForSlice.x0 : clearForSlice.z0) + z * (subW + zoneGap);
        const endPos = startPos + subW;
        clipBox = sliceAlongX
          ? { minX: startPos, maxX: endPos, minZ: clearForSlice.z0, maxZ: clearForSlice.z1 }
          : { minX: clearForSlice.x0, maxX: clearForSlice.x1, minZ: startPos, maxZ: endPos };
      }

      // Compute best entry side & target for this zone's coil (facing highway/doorway!)
      const zoneEntrySide = preferredZoneSide;
      const zoneEntryRef: Pt | undefined =
        zoneEntrySide && zoneEntrySide !== entrySide && clipBox && entryRef
          ? {
              x: zoneEntrySide === "W" ? b.minX : zoneEntrySide === "E" ? b.maxX : Math.max(clipBox.minX ?? b.minX, Math.min(clipBox.maxX ?? b.maxX, entryRef.x)),
              z: zoneEntrySide === "N" ? b.minZ : zoneEntrySide === "S" ? b.maxZ : Math.max(clipBox.minZ ?? b.minZ, Math.min(clipBox.maxZ ?? b.maxZ, entryRef.z)),
            }
          : entryRef;
      let coil =
        pattern === "spiral"
          ? buildSpiralPath(room.polygon, spacingM, clipBox, allKeepOuts, zoneEntryRef, zoneEntrySide)
          : buildSerpentinePath(room.polygon, spacingM, clipBox, allKeepOuts, zoneEntryRef);

      // Graceful fallback 1: drop extraApron & furniture keep-outs if tight room became empty (still keep highway!)
      if (coil.path.length < 2) {
        coil =
          pattern === "spiral"
            ? buildSpiralPath(room.polygon, spacingM, clipBox, highwayBoxes, zoneEntryRef, zoneEntrySide)
            : buildSerpentinePath(room.polygon, spacingM, clipBox, highwayBoxes, zoneEntryRef);
      }
      // Graceful fallback 2: drop all keep-outs for ultra-tiny rooms
      if (coil.path.length < 2) {
        coil =
          pattern === "spiral"
            ? buildSpiralPath(room.polygon, spacingM, clipBox, [], zoneEntryRef, zoneEntrySide)
            : buildSerpentinePath(room.polygon, spacingM, clipBox, [], zoneEntryRef);
      }
      if (coil.path.length < 2) {
        const c = roomInterior(room.polygon);
        coil = {
          path: [{ x: r2(c.x - 0.15), z: r2(c.z) }, { x: r2(c.x + 0.15), z: r2(c.z) }],
          splitIndex: 1,
        };
      }

      const zoneArea = r2(heatedAreaM2 / zoneCount);
      const geomCoil = pathLengthM(coil.path);
      const coilLengthM = r1(geomCoil > 2 ? geomCoil : zoneArea / spacingM);
      draftLoops.push({
        id: `H${loopSeq}`,
        room,
        zoneIndex: z + 1,
        zoneCount,
        zoneArea,
        roomSpacingMm,
        path: coil.path,
        coilSplitIndex: coil.splitIndex,
        coilBox: coil.box,
        coilLengthM,
        doorChain,
        usedWallFallback: doorChain.some((e) => e.isFallback),
      });
    }
  }

  // ---- Stage 4: Planar Clockwise DFS Ribbon Ordering, Manifold Ports & 50mm-Snapped Doorway Gates ----
  const loopCount = draftLoops.length;
  const nManifoldPorts = Math.max(3, Math.min(10, Math.max(loopCount, 1)));
  const rawBarLen = Math.max(0.32, Math.min(0.56, 0.12 + nManifoldPorts * 0.052));
  const rawBoxW = rawBarLen + 0.1;
  const boxW = manifoldMaxSafeW ? Math.min(rawBoxW, Math.max(0.34, manifoldMaxSafeW)) : rawBoxW;
  const barLenM = r3(Math.max(0.24, boxW - 0.1));
  const portSpanM = Math.max(0.14, barLenM - 0.09);

  // Build planar clockwise DFS order of ALL loops from manifoldRoom through the doorway tree!
  // Every room orders its outgoing child doors + local coils clockwise around its boundary from its entry gate.
  // Because cwDir = (inNormal.z, -inNormal.x) is orientation-preserving across every 90° left/right turn,
  // ordering lanes from +cwDir (index 0) to -cwDir (index L-1) makes the entire bundle a ZERO-CROSSING flat ribbon!
  const loopOrder: number[] = [];
  const planarRank = new Map<number, number>();
  if (manifoldLoc && loopCount > 0) {
    // Build room tree children (roomId -> child edges) & loops directly terminating in each room
    const childEdgesByRoom = new Map<string, DoorTreeEdge[]>();
    const seenEdgeIds = new Set<string>();
    const localLoopsByRoom = new Map<string, number[]>();
    for (let li = 0; li < draftLoops.length; li++) {
      const dl = draftLoops[li];
      const list = localLoopsByRoom.get(dl.room.id) ?? [];
      list.push(li);
      localLoopsByRoom.set(dl.room.id, list);
      for (const e of dl.doorChain) {
        if (seenEdgeIds.has(e.id)) continue;
        seenEdgeIds.add(e.id);
        const ce = childEdgesByRoom.get(e.fromRoomId) ?? [];
        ce.push(e);
        childEdgesByRoom.set(e.fromRoomId, ce);
      }
    }

    const dfsPlanar = (roomId: string, entryPt: Pt) => {
      const room = roomById.get(roomId);
      const b = room ? polyBounds(room.polygon) : { minX: entryPt.x - 1, maxX: entryPt.x + 1, minZ: entryPt.z - 1, maxZ: entryPt.z + 1 };
      const perim = 2 * (Math.max(0.01, b.maxX - b.minX) + Math.max(0.01, b.maxZ - b.minZ));
      type Branch = { kind: "edge"; edge: DoorTreeEdge; cwT: number } | { kind: "loop"; loopIdx: number; cwT: number };
      const edgeBranches: Array<Extract<Branch, { kind: "edge" }>> = [];
      const loopBranches: Array<Extract<Branch, { kind: "loop" }>> = [];
      for (const e of childEdgesByRoom.get(roomId) ?? []) {
        edgeBranches.push({ kind: "edge", edge: e, cwT: cwPerimOffset(entryPt, e.at, b) });
      }
      for (const li of localLoopsByRoom.get(roomId) ?? []) {
        const lp = draftLoops[li];
        const midPt = lp.path.length
          ? { x: (lp.path[0].x + lp.path[lp.path.length - 1].x) * 0.5, z: (lp.path[0].z + lp.path[lp.path.length - 1].z) * 0.5 }
          : entryPt;
        loopBranches.push({ kind: "loop", loopIdx: li, cwT: cwPerimOffset(entryPt, midPt, b) });
      }
      // Partition outgoing doorways into CW-wall exits (0 < cwT <= perim/2) vs CCW-wall exits (cwT > perim/2)!
      // CW exits take the +cwDir (lowest rank) wall-hugging ribbon edge; local coils sit in the interior middle;
      // CCW exits take the -cwDir (highest rank) wall-hugging ribbon edge!
      const cwEdges = edgeBranches.filter((e) => e.cwT <= perim * 0.5).sort((a, b) => a.cwT - b.cwT);
      const ccwEdges = edgeBranches.filter((e) => e.cwT > perim * 0.5).sort((a, b) => a.cwT - b.cwT);
      // Sort local coils to peel cleanly from whichever side carries fewer transit pipes
      if (ccwEdges.length > cwEdges.length) {
        loopBranches.sort((a, b) => a.cwT - b.cwT);
      } else {
        loopBranches.sort((a, b) => b.cwT - a.cwT);
      }
      for (const br of [...cwEdges, ...loopBranches, ...ccwEdges]) {
        if (br.kind === "loop") {
          planarRank.set(br.loopIdx, loopOrder.length);
          loopOrder.push(br.loopIdx);
        } else {
          dfsPlanar(br.edge.toRoomId, br.edge.at);
        }
      }
    };
    dfsPlanar(manifoldLoc.roomId, manifoldLoc.at);
    // Append any unreachable loop safely
    for (let li = 0; li < loopCount; li++) {
      if (!planarRank.has(li)) {
        planarRank.set(li, loopOrder.length);
        loopOrder.push(li);
      }
    }
  } else {
    for (let li = 0; li < loopCount; li++) {
      planarRank.set(li, li);
      loopOrder.push(li);
    }
  }

  // Exact manifold port coordinates + textbook JGJ 142 stepped organ-pipe fan-out apron:
  // `manifoldBarDir` equals `cwDir(manifoldNormal)`, so rank 0 sits at +portSpanM/2 (+cwDir) and rank L-1 at -portSpanM/2 (-cwDir)!
  // Each pipe fans perpendicularly out from its exact brass port onto its OWN distinct 50mm-spaced lane
  // so pipes going +cwDir (left) and -cwDir (right) peel off cleanly like a comb with ZERO grid collisions or crossings!
  const manifoldPortByLoop = new Map<number, HeatingManifoldPort & { supplyElbow: Pt; returnElbow: Pt; supplyFloor: Pt; returnFloor: Pt }>();
  if (manifoldLoc && system === "hydronic" && loopCount > 0) {
    // Determine whether each loop goes toward +cwDir (left/CW) or -cwDir (right/CCW) from the manifold
    const goesCw = new Map<number, boolean>();
    for (let li = 0; li < loopCount; li++) {
      const dl = draftLoops[li];
      const target = dl.doorChain.length ? dl.doorChain[0].at : dl.path[0];
      const proj = (target.x - manifoldLoc.at.x) * manifoldBarDir.x + (target.z - manifoldLoc.at.z) * manifoldBarDir.z;
      goesCw.set(li, proj >= -0.05);
    }
    const cwRanks: number[] = [];
    const ccwRanks: number[] = [];
    loopOrder.forEach((loopIdx, rank) => {
      if (goesCw.get(loopIdx)) cwRanks.push(rank);
      else ccwRanks.push(rank);
    });
    // Left-going (+cwDir) pipes step out from rank 0 (closest to wall) outward;
    // Right-going (-cwDir) pipes step out from rank L-1 (closest to wall) outward.
    const pipeStepDepth = new Map<string, number>();
    const snap50 = (v: number) => r3(Math.round(v / TRUNK_GRID_M) * TRUNK_GRID_M);
    const mRoomForDepth = roomById.get(manifoldLoc.roomId);
    const mBnd = mRoomForDepth ? polyBounds(mRoomForDepth.polygon) : null;
    const mRoomDepth = mBnd
      ? Math.abs(manifoldNormal.x) > 0.5
        ? mBnd.maxX - mBnd.minX
        : mBnd.maxZ - mBnd.minZ
      : 2.0;
    const maxFanDepth = Math.max(0.25, mRoomDepth - 0.2);

    cwRanks.forEach((rank, idxInGroup) => {
      const dS = Math.min(maxFanDepth, 0.16 + idxInGroup * 2 * TRUNK_GRID_M);
      const dR = Math.min(maxFanDepth, 0.16 + (idxInGroup * 2 + 1) * TRUNK_GRID_M);
      pipeStepDepth.set(`${rank}|S`, dS);
      pipeStepDepth.set(`${rank}|R`, dR);
    });
    [...ccwRanks].reverse().forEach((rank, idxInGroup) => {
      const dR = Math.min(maxFanDepth, 0.16 + idxInGroup * 2 * TRUNK_GRID_M);
      const dS = Math.min(maxFanDepth, 0.16 + (idxInGroup * 2 + 1) * TRUNK_GRID_M);
      pipeStepDepth.set(`${rank}|R`, dR);
      pipeStepDepth.set(`${rank}|S`, dS);
    });

    // Edge clear of the manifold box along +cwDir / -cwDir so every pipe enters the 50mm grid cleanly separated
    const fanClearLat = r3(portSpanM * 0.5 + 0.08);
    const baseNormalCoord = Math.abs(manifoldNormal.x) > 0.5 ? manifoldLoc.at.x : manifoldLoc.at.z;

    loopOrder.forEach((loopIdx, rank) => {
      const xLocal = loopCount === 1 ? 0 : portSpanM / 2 - (portSpanM * rank) / (loopCount - 1);
      const halfPair = Math.min(0.011, loopCount > 1 ? (portSpanM / (loopCount - 1)) * 0.24 : 0.011);
      const wallDropOff = 0.095; // Exact match to CopperUfhManifold header bar local Z = 0.095m (in front of 60mm wall half-thickness, strictly inside 600mm cabinet cavity!)
      const dS = pipeStepDepth.get(`${rank}|S`) ?? 0.18;
      const dR = pipeStepDepth.get(`${rank}|R`) ?? 0.23;
      // Snap floor landing normal coordinate cleanly onto the 50mm world grid!
      const landNormS = snap50(baseNormalCoord + manifoldNormal.x * dS + manifoldNormal.z * dS) - baseNormalCoord;
      const landNormR = snap50(baseNormalCoord + manifoldNormal.x * dR + manifoldNormal.z * dR) - baseNormalCoord;
      const effDS = Math.max(0.14, Math.min(maxFanDepth, Math.abs(landNormS)));
      const effDR = Math.max(0.14, Math.min(maxFanDepth, Math.abs(landNormR)));

      const supplyAt: Pt = {
        x: r3(manifoldLoc!.at.x + manifoldNormal.x * wallDropOff + manifoldBarDir.x * (xLocal + halfPair)),
        z: r3(manifoldLoc!.at.z + manifoldNormal.z * wallDropOff + manifoldBarDir.z * (xLocal + halfPair)),
      };
      const returnAt: Pt = {
        x: r3(manifoldLoc!.at.x + manifoldNormal.x * wallDropOff + manifoldBarDir.x * (xLocal - halfPair)),
        z: r3(manifoldLoc!.at.z + manifoldNormal.z * wallDropOff + manifoldBarDir.z * (xLocal - halfPair)),
      };
      // Elbow point straight out from brass port at this pipe's dedicated 50mm depth, then clear of manifold comb!
      const isCw = goesCw.get(loopIdx) ?? true;
      const sideSign = isCw ? 1 : -1;
      const rawFloorS: Pt = {
        x: r3(manifoldLoc!.at.x + manifoldNormal.x * effDS + manifoldBarDir.x * (sideSign * fanClearLat)),
        z: r3(manifoldLoc!.at.z + manifoldNormal.z * effDS + manifoldBarDir.z * (sideSign * fanClearLat)),
      };
      const rawFloorR: Pt = {
        x: r3(manifoldLoc!.at.x + manifoldNormal.x * effDR + manifoldBarDir.x * (sideSign * fanClearLat)),
        z: r3(manifoldLoc!.at.z + manifoldNormal.z * effDR + manifoldBarDir.z * (sideSign * fanClearLat)),
      };
      const supplyElbow: Pt = {
        x: r3(manifoldLoc!.at.x + manifoldNormal.x * effDS + manifoldBarDir.x * (xLocal + halfPair)),
        z: r3(manifoldLoc!.at.z + manifoldNormal.z * effDS + manifoldBarDir.z * (xLocal + halfPair)),
      };
      const returnElbow: Pt = {
        x: r3(manifoldLoc!.at.x + manifoldNormal.x * effDR + manifoldBarDir.x * (xLocal - halfPair)),
        z: r3(manifoldLoc!.at.z + manifoldNormal.z * effDR + manifoldBarDir.z * (xLocal - halfPair)),
      };
      // Only fan laterally if the lateral point stays safely inside manifoldRoom polygon
      const supplyFloor: Pt =
        mRoomForDepth && isPointSafeInsidePolygon(rawFloorS, mRoomForDepth.polygon, 0.07)
          ? rawFloorS
          : supplyElbow;
      const returnFloor: Pt =
        mRoomForDepth && isPointSafeInsidePolygon(rawFloorR, mRoomForDepth.polygon, 0.07)
          ? rawFloorR
          : returnElbow;
      manifoldPortByLoop.set(loopIdx, { portIndex: rank, supplyAt, returnAt, supplyElbow, returnElbow, supplyFloor, returnFloor });
    });
  }

  // Allocate exact perpendicular 50mm-grid-aligned threshold gates for every doorway traversed by loops
  type LoopDoorThreshold = {
    edge: DoorTreeEdge;
    supBefore: Pt;
    supAfter: Pt;
    retBefore: Pt;
    retAfter: Pt;
  };
  const loopsPerEdge = new Map<string, { edge: DoorTreeEdge; loopIndices: number[] }>();
  for (let li = 0; li < draftLoops.length; li++) {
    for (const edge of draftLoops[li].doorChain) {
      const entry = loopsPerEdge.get(edge.id);
      if (entry) entry.loopIndices.push(li);
      else loopsPerEdge.set(edge.id, { edge, loopIndices: [li] });
    }
  }

  const thresholdMap = new Map<string, LoopDoorThreshold>(); // key: `${loopIdx}|${edge.id}`
  for (const { edge, loopIndices } of loopsPerEdge.values()) {
    // Use the EXACT global planar DFS rank so ribbon order NEVER braids at any doorway!
    const sorted = [...loopIndices].sort((ia, ib) => (planarRank.get(ia) ?? 0) - (planarRank.get(ib) ?? 0));
    const totalPipes = sorted.length * 2;
    const usableSpan = edge.usableHalfM * 2;
    const pitch = totalPipes <= 1 ? UFH_TRUNK_SPACING_M : Math.min(UFH_TRUNK_SPACING_M, usableSpan / (totalPipes - 1));
    const totalW = (totalPipes - 1) * pitch;

    // Orientation-preserving CW direction of destination room: cwDir = (normalIntoTo.z, -normalIntoTo.x)
    const cwDir: Pt = { x: edge.normalIntoTo.z, z: -edge.normalIntoTo.x };

    // Choose apron depth safely inside both rooms
    const roomFrom = roomById.get(edge.fromRoomId);
    const roomTo = roomById.get(edge.toRoomId);
    const fromB = roomFrom ? polyBounds(roomFrom.polygon) : null;
    const toB = roomTo ? polyBounds(roomTo.polygon) : null;
    const minDimFrom = fromB ? Math.min(fromB.maxX - fromB.minX, fromB.maxZ - fromB.minZ) : 1;
    const minDimTo = toB ? Math.min(toB.maxX - toB.minX, toB.maxZ - toB.minZ) : 1;
    const apronFrom = Math.min(0.12, minDimFrom * 0.22);
    const apronTo = Math.min(0.12, minDimTo * 0.22);

    // Snap center offset along cwDir to 50mm grid when pitch === 0.05m so doorway pipes glide dead-straight with zero 25mm jogs!
    const snapCoord = (v: number) => r3(Math.round(v / TRUNK_GRID_M) * TRUNK_GRID_M);
    const centerCoord = Math.abs(cwDir.x) > 0.5 ? edge.at.x : edge.at.z;
    const rawFirst = centerCoord + (Math.abs(cwDir.x) > 0.5 ? cwDir.x : cwDir.z) * (totalW * 0.5);
    const snappedShift = pitch >= 0.049 ? snapCoord(rawFirst) - rawFirst : 0;
    const maxShift = Math.max(0, edge.usableHalfM - totalW * 0.5);
    const clampedShift = Math.max(-maxShift, Math.min(maxShift, snappedShift));

    sorted.forEach((li, k) => {
      // Rank 0 at +cwDir, rank L-1 at -cwDir; supply at 2k, return at 2k+1 (matches manifold handedness!)
      const supLat = totalW * 0.5 - (k * 2) * pitch;
      const retLat = totalW * 0.5 - (k * 2 + 1) * pitch;
      const mkPt = (lat: number, normOff: number): Pt => ({
        x: r3(edge.at.x + cwDir.x * lat + (Math.abs(cwDir.x) > 0.5 ? clampedShift : 0) + edge.normalIntoTo.x * normOff),
        z: r3(edge.at.z + cwDir.z * lat + (Math.abs(cwDir.z) > 0.5 ? clampedShift : 0) + edge.normalIntoTo.z * normOff),
      });
      thresholdMap.set(`${li}|${edge.id}`, {
        edge,
        supBefore: mkPt(supLat, -apronFrom),
        supAfter: mkPt(supLat, apronTo),
        retBefore: mkPt(retLat, -apronFrom),
        retAfter: mkPt(retLat, apronTo),
      });
    });
  }

  // ---- Stage 5: Room-Local 50mm Wall-Safe Orthogonal A* Planar Bus Routing ----
  const supplyWaypointsByLoop: Pt[][] = draftLoops.map(() => []);
  const returnWaypointsByLoop: Pt[][] = draftLoops.map(() => []);
  const sleevesByLoop: HeatingDoorwaySleeve[][] = draftLoops.map(() => []);

  type HopKey = string; // `${loopIdx}|${kind}|${hopIdx}`
  const routedHopPaths = new Map<HopKey, Pt[]>();

  if (manifoldLoc && system === "hydronic" && draftLoops.length > 0) {
    const jobsByRoom = new Map<string, Array<RoomPipeJob & { hopKey: HopKey }>>();
    const addRoomJob = (roomId: string, job: RoomPipeJob & { hopKey: HopKey }) => {
      const list = jobsByRoom.get(roomId) ?? [];
      list.push(job);
      jobsByRoom.set(roomId, list);
    };

    // Match coil orientation (forward vs reversed) to arriving supply/return handedness for zero local crossing
    for (let li = 0; li < draftLoops.length; li++) {
      const dl = draftLoops[li];
      const chain = dl.doorChain;
      const lastThresh = chain.length ? thresholdMap.get(`${li}|${chain[chain.length - 1].id}`) : undefined;
      const mPort = manifoldPortByLoop.get(li);
      const sIn = lastThresh ? lastThresh.supAfter : mPort?.supplyFloor;
      const rIn = lastThresh ? lastThresh.retAfter : mPort?.returnFloor;
      if (sIn && rIn && dl.path.length >= 2) {
        const entry = dl.path[0];
        const exit = dl.path[dl.path.length - 1];
        const fwdCross = polylinesCrossCount(
          [sIn, ...safeOrthoConnect(sIn, entry, dl.room.polygon)],
          [rIn, ...safeOrthoConnect(rIn, exit, dl.room.polygon)],
        );
        const revCross = polylinesCrossCount(
          [sIn, ...safeOrthoConnect(sIn, exit, dl.room.polygon)],
          [rIn, ...safeOrthoConnect(rIn, entry, dl.room.polygon)],
        );
        const fwdDist = Math.hypot(sIn.x - entry.x, sIn.z - entry.z) + Math.hypot(rIn.x - exit.x, rIn.z - exit.z);
        const revDist = Math.hypot(sIn.x - exit.x, sIn.z - exit.z) + Math.hypot(rIn.x - entry.x, rIn.z - entry.z);
        if (revCross < fwdCross || (revCross === fwdCross && revDist + 0.05 < fwdDist)) {
          dl.path = [...dl.path].reverse();
          dl.coilSplitIndex = Math.max(1, dl.path.length - 1 - dl.coilSplitIndex);
        }
      }
    }

    // Build intra-room routing jobs for every loop and every room along its chain.
    // Route in STRICT PLANAR RIBBON ORDER (rank 0 -> rank L-1, supply before return):
    // Rank 0 sits on the wall-hugging (+cwDir) outer edge of the flat ribbon and peels off FIRST into CW doors,
    // so routing rank 0, 1, 2... sequentially makes every subsequent pipe stack concentrically at 50mm spacing with ZERO crossings!
    for (let li = 0; li < draftLoops.length; li++) {
      const dl = draftLoops[li];
      const chain = dl.doorChain;
      const mPort = manifoldPortByLoop.get(li)!;
      const rank = planarRank.get(li) ?? li;
      const coilEntry = dl.path[0];
      const coilExit = dl.path[dl.path.length - 1];

      const hopCount = chain.length + 1;
      for (let h = 0; h < hopCount; h++) {
        const roomId = h === 0 ? manifoldLoc.roomId : chain[h - 1].toRoomId;
        const sStart = h === 0 ? mPort.supplyFloor : thresholdMap.get(`${li}|${chain[h - 1].id}`)!.supAfter;
        const sEnd = h < chain.length ? thresholdMap.get(`${li}|${chain[h].id}`)!.supBefore : coilEntry;
        const rStart = h === 0 ? mPort.returnFloor : thresholdMap.get(`${li}|${chain[h - 1].id}`)!.retAfter;
        const rEnd = h < chain.length ? thresholdMap.get(`${li}|${chain[h].id}`)!.retBefore : coilExit;

        const isLocalCoil = h === chain.length;
        // Check if this hop travels along the CW half or CCW half of `roomId`!
        // CW-hugging pipes route in ascending rank (0 -> L-1, supply before return);
        // CCW-hugging pipes route in descending rank (L-1 -> 0, return before supply) so the outer wall-hugging pipe ALWAYS routes first!
        const hopRoom = roomById.get(roomId);
        const hopB = hopRoom ? polyBounds(hopRoom.polygon) : null;
        const hopPerim = hopB ? 2 * (Math.max(0.01, hopB.maxX - hopB.minX) + Math.max(0.01, hopB.maxZ - hopB.minZ)) : 1;
        const hopCwT = hopB ? cwPerimOffset(sStart, sEnd, hopB) : 0;
        const isCcwHop = !isLocalCoil && hopCwT > hopPerim * 0.5;
        const prioS = isCcwHop ? (loopCount - 1 - rank) * 2 + 1 : rank * 2;
        const prioR = isCcwHop ? (loopCount - 1 - rank) * 2 : rank * 2 + 1;

        addRoomJob(roomId, {
          id: `${dl.id}-h${h}-S`,
          loopIdx: li,
          kind: "supply",
          start: sStart,
          end: sEnd,
          isLocalCoil,
          priority: (isLocalCoil ? loopCount * 4 : 0) + prioS,
          hopKey: `${li}|S|${h}`,
        });
        addRoomJob(roomId, {
          id: `${dl.id}-h${h}-R`,
          loopIdx: li,
          kind: "return",
          start: rStart,
          end: rEnd,
          isLocalCoil,
          priority: (isLocalCoil ? loopCount * 4 : 0) + prioR,
          hopKey: `${li}|R|${h}`,
        });
      }
    }

    // Route each room independently on its 50mm wall-safe orthogonal grid!
    for (const [roomId, jobs] of jobsByRoom.entries()) {
      const room = roomById.get(roomId);
      if (!room) continue;
      const highwayBoxes = roomHighwayKeepOuts.get(roomId) ?? [];
      // Inside the manifold room (kitchen), floor heating trunks at y = 0.032m run cleanly underneath
      // the 100mm kitchen base cabinet toe-kick, so don't penalize the host cabinet footprint!
      const furnKeepOuts = roomId === manifoldLoc.roomId ? [] : roomKeepOuts(room, fp, idx, placements, lookup, cabinets);
      // Mark every coil box inside this room as high-cost obstacle so trunks NEVER cross coils
      const coilBoxes: KeepOutBox[] = draftLoops
        .filter((dl) => dl.room.id === roomId && dl.path.length >= 2)
        .map((dl) => {
          const xs = dl.path.map((p) => p.x);
          const zs = dl.path.map((p) => p.z);
          return {
            minX: Math.min(...xs) - 0.01,
            maxX: Math.max(...xs) + 0.01,
            minZ: Math.min(...zs) - 0.01,
            maxZ: Math.max(...zs) + 0.01,
          };
        });

      const gatePts: Pt[] = [];
      for (const job of jobs) {
        gatePts.push(job.start, job.end);
      }

      const grid = buildRoomGrid(room, highwayBoxes, coilBoxes, furnKeepOuts, gatePts);

      // Protect all job endpoints temporarily so earlier routes don't sit on later ports
      const endpointCells = new Map<string, [number, number][]>();
      for (const job of jobs) {
        const sc = nearestWalkableCell(grid, job.start);
        const ec = nearestWalkableCell(grid, job.end);
        const pts: [number, number][] = [];
        if (sc) {
          grid.portReserved[sc[1] * grid.nx + sc[0]]++;
          pts.push(sc);
        }
        if (ec) {
          grid.portReserved[ec[1] * grid.nx + ec[0]]++;
          pts.push(ec);
        }
        endpointCells.set(job.hopKey, pts);
      }

      jobs.sort((a, b) => a.priority - b.priority);

      // Group local coil S/R pairs so each target coil tests forward vs swapped endpoints on the live grid
      // and picks the guaranteed 0-crossing orientation!
      const routedSet = new Set<string>();
      for (const job of jobs) {
        if (routedSet.has(job.hopKey)) continue;
        if (job.isLocalCoil) {
          const siblingKind = job.kind === "supply" ? "return" : "supply";
          const siblingKey = `${job.loopIdx}|${siblingKind === "supply" ? "S" : "R"}|${job.hopKey.split("|")[2]}`;
          const sibling = jobs.find((j) => j.hopKey === siblingKey && !routedSet.has(j.hopKey));
          if (sibling) {
            // Release both endpoints
            for (const k of [job.hopKey, sibling.hopKey]) {
              for (const [gx, gz] of endpointCells.get(k) ?? []) {
                const idxCell = gz * grid.nx + gx;
                if (grid.portReserved[idxCell] > 0) grid.portReserved[idxCell]--;
              }
            }
            const supJob = job.kind === "supply" ? job : sibling;
            const retJob = job.kind === "return" ? job : sibling;
            // Test all 4 combinations: (forward vs reversed coil) × (supply-first vs return-first)
            // so the inner-corner pipe ALWAYS hugs the wall first and the outer pipe wraps concentrically with 0 crossings!
            const snapOcc = new Uint16Array(grid.occupied);
            const candidates: Array<{ rev: boolean; supFirst: boolean }> = [
              { rev: false, supFirst: true },
              { rev: false, supFirst: false },
              { rev: true, supFirst: true },
              { rev: true, supFirst: false },
            ];
            let bestChoice: { rev: boolean; supPath: Pt[]; retPath: Pt[]; cross: number; len: number; occ: Uint16Array } | null = null;
            for (const c of candidates) {
              grid.occupied.set(snapOcc);
              const sTarget = c.rev ? retJob.end : supJob.end;
              const rTarget = c.rev ? supJob.end : retJob.end;
              let sPath: Pt[];
              let rPath: Pt[];
              if (c.supFirst) {
                sPath = astarRoomGrid(grid, supJob.start, sTarget, true);
                rPath = astarRoomGrid(grid, retJob.start, rTarget, true);
              } else {
                rPath = astarRoomGrid(grid, retJob.start, rTarget, true);
                sPath = astarRoomGrid(grid, supJob.start, sTarget, true);
              }
              const cross = polylinesCrossCount(sPath, rPath);
              const len = pathLengthM(sPath) + pathLengthM(rPath);
              if (
                !bestChoice ||
                cross < bestChoice.cross ||
                (cross === bestChoice.cross && len + 0.01 < bestChoice.len)
              ) {
                bestChoice = { rev: c.rev, supPath: sPath, retPath: rPath, cross, len, occ: new Uint16Array(grid.occupied) };
                if (cross === 0 && !c.rev) {
                  // Still check the other order for shorter path, then stop once we have 0-crossing!
                }
              }
            }
            if (bestChoice) {
              grid.occupied.set(bestChoice.occ);
              if (bestChoice.rev) {
                const dl = draftLoops[job.loopIdx];
                dl.path = [...dl.path].reverse();
                dl.coilSplitIndex = Math.max(1, dl.path.length - 1 - dl.coilSplitIndex);
              }
              routedHopPaths.set(supJob.hopKey, bestChoice.supPath);
              routedHopPaths.set(retJob.hopKey, bestChoice.retPath);
              routedSet.add(supJob.hopKey);
              routedSet.add(retJob.hopKey);
              continue;
            }
          }
        }
        // Release this job's own endpoint protection before routing it
        for (const [gx, gz] of endpointCells.get(job.hopKey) ?? []) {
          const idxCell = gz * grid.nx + gx;
          if (grid.portReserved[idxCell] > 0) grid.portReserved[idxCell]--;
        }
        const routed = astarRoomGrid(grid, job.start, job.end, true);
        routedHopPaths.set(job.hopKey, routed);
        routedSet.add(job.hopKey);
      }
    }

    // Stitch full supply & return trunks across manifold port -> room hops -> doorway thresholds -> coil!
    for (let li = 0; li < draftLoops.length; li++) {
      const dl = draftLoops[li];
      const chain = dl.doorChain;
      const mPort = manifoldPortByLoop.get(li)!;

      const supPts: Pt[] = [mPort.supplyAt, mPort.supplyElbow, mPort.supplyFloor];
      const retFwdPts: Pt[] = [mPort.returnAt, mPort.returnElbow, mPort.returnFloor];
      const sleeves: HeatingDoorwaySleeve[] = [];

      for (let h = 0; h <= chain.length; h++) {
        const segS = routedHopPaths.get(`${li}|S|${h}`) ?? [];
        const segR = routedHopPaths.get(`${li}|R|${h}`) ?? [];
        supPts.push(...segS);
        retFwdPts.push(...segR);

        if (h < chain.length) {
          const th = thresholdMap.get(`${li}|${chain[h].id}`)!;
          // Strictly perpendicular doorway threshold crossing!
          supPts.push(th.supBefore, th.supAfter);
          retFwdPts.push(th.retBefore, th.retAfter);
          sleeves.push(
            { a: th.supBefore, b: th.supAfter, kind: "supply", doorId: chain[h].doorId },
            { a: th.retAfter, b: th.retBefore, kind: "return", doorId: chain[h].doorId },
          );
        }
      }

      // Guarantee exact endpoint anchoring to coilEntry & coilExit
      const coilEntry = dl.path[0];
      const coilExit = dl.path[dl.path.length - 1];
      if (supPts.length && Math.hypot(supPts[supPts.length - 1].x - coilEntry.x, supPts[supPts.length - 1].z - coilEntry.z) > ORTHO_EPS) {
        supPts.push(...safeOrthoConnect(supPts[supPts.length - 1], coilEntry, dl.room.polygon));
      }
      if (retFwdPts.length && Math.hypot(retFwdPts[retFwdPts.length - 1].x - coilExit.x, retFwdPts[retFwdPts.length - 1].z - coilExit.z) > ORTHO_EPS) {
        retFwdPts.push(...safeOrthoConnect(retFwdPts[retFwdPts.length - 1], coilExit, dl.room.polygon));
      }

      supplyWaypointsByLoop[li] = cleanOrthogonalPath(supPts);
      returnWaypointsByLoop[li] = cleanOrthogonalPath([...retFwdPts].reverse());
      sleevesByLoop[li] = sleeves;
    }
  }

  // ---- Finalize Loops & Hydraulic Totals ----
  const loops: HeatingLoop[] = draftLoops.map((d, li) => {
    const supplyTrunk = supplyWaypointsByLoop[li];
    const returnTrunk = returnWaypointsByLoop[li];
    const routedTailM = pathLengthM(supplyTrunk) + pathLengthM(returnTrunk);
    const tailLengthM = system === "hydronic" ? r1(routedTailM) : 0;
    const pipeLengthM = r1(d.coilLengthM + tailLengthM);
    const heatLoadW = Math.round(d.zoneArea * (HEAT_W_M2[d.room.kind] ?? 85));
    const pressureDropKpa = system === "hydronic" ? r1(pipeLengthM * 0.21) : 0;

    // Clamp underlay reflective foil mat cleanly inside room bounding box (with wall inset)
    const rb = polyBounds(d.room.polygon);
    const pxs = d.path.map((p) => p.x);
    const pzs = d.path.map((p) => p.z);
    const underlayBox =
      d.path.length >= 2
        ? {
            minX: r2(Math.max(rb.minX + 0.06, Math.min(...pxs) - 0.08)),
            maxX: r2(Math.min(rb.maxX - 0.06, Math.max(...pxs) + 0.08)),
            minZ: r2(Math.max(rb.minZ + 0.06, Math.min(...pzs) - 0.08)),
            maxZ: r2(Math.min(rb.maxZ - 0.06, Math.max(...pzs) + 0.08)),
          }
        : undefined;

    const mPortFull = manifoldPortByLoop.get(li);
    const manifoldPort: HeatingManifoldPort | undefined = mPortFull
      ? { portIndex: mPortFull.portIndex, supplyAt: mPortFull.supplyAt, returnAt: mPortFull.returnAt }
      : undefined;

    return {
      id: d.id,
      roomId: d.room.id,
      roomName: d.room.name,
      zoneIndex: d.zoneIndex,
      roomAreaM2: r2(d.room.area / d.zoneCount),
      heatedAreaM2: d.zoneArea,
      spacingMm: d.roomSpacingMm,
      coilLengthM: d.coilLengthM,
      tailLengthM,
      pipeLengthM,
      heatLoadW,
      pressureDropKpa,
      balanced: true,
      path: d.path,
      segments: pathToSegments(d.path),
      coilSplitIndex: d.coilSplitIndex,
      supplyTrunk,
      returnTrunk,
      supplySegments: pathToSegments(supplyTrunk),
      returnSegments: pathToSegments(returnTrunk),
      ...(manifoldPort ? { manifoldPort } : {}),
      ...(sleevesByLoop[li].length ? { doorwaySleeves: sleevesByLoop[li] } : {}),
      ...(d.usedWallFallback ? { usedWallFallback: true } : {}),
      ...(underlayBox ? { underlayBox } : {}),
    };
  });

  const issues: HeatingIssue[] = [];
  if (!recommended) {
    issues.push({
      level: "info",
      code: "tropical_climate",
      message: tr(
        `Underfloor heating was enabled manually in a warm/tropical market (${market.toUpperCase()}). Confirm whether bathroom-only electric warming mats are more cost-effective.`,
        `当前在温暖/热带市场（${market.toUpperCase()}）手动开启了地暖，建议确认是否仅在卫生间局部使用电热地垫更划算。`,
        `目前喺溫暖／熱帶市場（${market.toUpperCase()}）手動開啟地暖，建議確認係咪只喺浴室局部用電熱更划算。`,
        `温暖地域（${market.toUpperCase()}）で床暖房が手動有効化されています。浴室のみの電気式もご検討ください。`,
      ),
    });
  }

  const lengths = loops.map((l) => l.pipeLengthM);
  const maxLoopM = lengths.length ? Math.max(...lengths) : 0;
  const minLoopM = lengths.length ? Math.min(...lengths) : 0;
  const avgLoopM = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0;
  const balanceRatio = minLoopM > 0 ? r2(maxLoopM / minLoopM) : 1;

  for (const loop of loops) {
    if (system === "hydronic" && loop.pipeLengthM > 120) {
      loop.balanced = false;
      issues.push({
        level: "warn",
        code: "loop_too_long",
        loopId: loop.id,
        message: tr(
          `${loop.id} (${loop.roomName.en}): ${loop.pipeLengthM} m exceeds the 120 m PEX-a DN16 limit. Split into an additional loop or move the manifold closer.`,
          `${loop.id}（${loop.roomName["zh-Hans"]}）：单路管长 ${loop.pipeLengthM} m 超过 DN16 地暖管 120 m 上限，建议拆分回路或调整分集水器位置。`,
          `${loop.id}（${loop.roomName["zh-Hant"]}）：單路管長 ${loop.pipeLengthM} m 超過 120 m 上限，建議拆分迴路。`,
          `${loop.id}（${loop.roomName.ja}）：配管長 ${loop.pipeLengthM} m が上限 120 m を超えています。ループ分割またはヘッダー位置の見直しを。`,
        ),
      });
    } else if (system === "hydronic" && avgLoopM > 0 && Math.abs(loop.pipeLengthM - avgLoopM) / avgLoopM > 0.35) {
      loop.balanced = false;
    }
  }

  if (system === "hydronic" && loops.length > 1 && balanceRatio > 1.5) {
    issues.push({
      level: "warn",
      code: "loop_imbalance",
      message: tr(
        `Loop length ratio is ${balanceRatio}:1 (shortest ${minLoopM} m vs longest ${maxLoopM} m). Fit flow-meter balancing valves on the manifold to prevent cold rooms.`,
        `各回路管长极差比 ${balanceRatio}:1（最短 ${minLoopM} m，最长 ${maxLoopM} m）。分集水器须配带流量计的平衡阀，防止远端房间不热。`,
        `各迴路管長極差比 ${balanceRatio}:1（最短 ${minLoopM} m，最長 ${maxLoopM} m）。分集水器須配流量計平衡閥。`,
        `ループ長比が ${balanceRatio}:1（最短 ${minLoopM} m・最長 ${maxLoopM} m）です。流量計付きバランス弁で流量調整してください。`,
      ),
    });
  } else if (loops.length > 0) {
    issues.push({
      level: "info",
      code: "heating_pressure_test",
      message: tr(
        system === "hydronic"
          ? `Pressure-test all ${loops.length} hydronic loops at 0.6 MPa for >= 24 h (drop <= 0.05 MPa) before pouring the 45–50 mm screed, and keep pipe pressurized during screeding.`
          : `Measure insulation resistance (>= 100 MΩ) and loop ohm resistance on all ${loops.length} electric floor heating zones before and after tiling.`,
        system === "hydronic"
          ? `回填豆石混凝土前，${loops.length} 路水地暖须按 0.6 MPa 保压 24 小时（压降 ≤ 0.05 MPa），且带压回填以防施工损伤漏水。`
          : `铺砖前后须测 ${loops.length} 个电地暖回路的绝缘电阻（≥ 100 MΩ）和标称阻值并留档。`,
        system === "hydronic"
          ? `回填前 ${loops.length} 路水地暖須 0.6 MPa 保壓 24 小時（壓降 ≤ 0.05 MPa），並帶壓回填。`
          : `鋪磚前後須測試 ${loops.length} 個電地暖迴路嘅絕緣電阻同阻值。`,
        system === "hydronic"
          ? `モルタル打設前に全 ${loops.length} ループを 0.6 MPa で24時間耐圧試験（低下 ≤ 0.05 MPa）し、加圧状態で打設してください。`
          : `タイル施工前後に全 ${loops.length} ゾーンの絶縁抵抗（100 MΩ以上）と抵抗値を測定してください。`,
      ),
    });
  }

  const heatedAreaM2 = r2(loops.reduce((s, l) => s + l.heatedAreaM2, 0));
  const pipeLengthM = r1(loops.reduce((s, l) => s + l.pipeLengthM, 0));
  const totalHeatLoadW = loops.reduce((s, l) => s + l.heatLoadW, 0);
  const insulationM2 = r2(heatedAreaM2 * 1.08);
  const screedM3 = system === "hydronic" ? r2(heatedAreaM2 * 0.05) : 0;
  const thermostats = new Set(loops.map((l) => l.roomId)).size;

  const manifold = manifoldLoc
    ? {
        roomId: manifoldLoc.roomId,
        at: manifoldLoc.at,
        h: manifoldLoc.h,
        ...(manifoldLoc.wallIndex !== undefined ? { wallIndex: manifoldLoc.wallIndex } : {}),
        wallNormal: manifoldNormal,
        barDir: manifoldBarDir,
        barLenM,
        ...(manifoldLoc.enclosureKind ? { enclosureKind: manifoldLoc.enclosureKind } : {}),
        ...(manifoldLoc.enclosedInCabinetId ? { enclosedInCabinetId: manifoldLoc.enclosedInCabinetId } : {}),
        ports: loops.length,
        inferred: manifoldLoc.inferred,
        reason: manifoldLoc.reason,
      }
    : undefined;

  const explain: I18n[] = [
    tr(
      `${system === "hydronic" ? "Hydronic PEX-a" : "Electric radiant"} (${pattern} layout, ${baseSpacingMm} mm pitch): ${loops.length} loop(s) covering ${heatedAreaM2} m² heated area, total pipe ${pipeLengthM} m, design load ${(totalHeatLoadW / 1000).toFixed(2)} kW.`,
      `${system === "hydronic" ? "水地暖 PEX-a" : "电地暖"}（${pattern === "spiral" ? "双回字形" : "蛇形"}盘管，间距 ${baseSpacingMm} mm）：共 ${loops.length} 路，有效采暖面积 ${heatedAreaM2} m²，管长 ${pipeLengthM} m，总热负荷 ${(totalHeatLoadW / 1000).toFixed(2)} kW。`,
      `${system === "hydronic" ? "水地暖 PEX-a" : "電地暖"}（${pattern === "spiral" ? "雙回字形" : "蛇形"}盤管，間距 ${baseSpacingMm} mm）：共 ${loops.length} 路，有效面積 ${heatedAreaM2} m²，管長 ${pipeLengthM} m，熱負荷 ${(totalHeatLoadW / 1000).toFixed(2)} kW。`,
      `${system === "hydronic" ? "温水床暖房 PEX-a" : "電気式床暖房"}（${pattern === "spiral" ? "渦巻き" : "蛇行"}・ピッチ ${baseSpacingMm} mm）：${loops.length} ループ、暖房面積 ${heatedAreaM2} m²、配管長 ${pipeLengthM} m、熱負荷 ${(totalHeatLoadW / 1000).toFixed(2)} kW。`,
    ),
    tr(
      `Loop balance: min ${minLoopM} m / max ${maxLoopM} m (ratio ${balanceRatio}:1). Insulation board ~${insulationM2} m²${screedM3 > 0 ? `, screed ~${screedM3} m³ (50 mm)` : ""}, ${thermostats} room thermostat(s).`,
      `水力平衡：最短 ${minLoopM} m / 最长 ${maxLoopM} m（极差比 ${balanceRatio}:1）；挤塑保温板约 ${insulationM2} m²${screedM3 > 0 ? `，回填豆石层约 ${screedM3} m³（50mm 厚）` : ""}，温控器 ${thermostats} 个。`,
      `水力平衡：最短 ${minLoopM} m / 最長 ${maxLoopM} m（比值 ${balanceRatio}:1）；保溫板約 ${insulationM2} m²${screedM3 > 0 ? `，回填約 ${screedM3} m³` : ""}，溫控器 ${thermostats} 個。`,
      `バランス比 ${balanceRatio}:1（${minLoopM}〜${maxLoopM} m）。断熱材約 ${insulationM2} m²${screedM3 > 0 ? `、モルタル約 ${screedM3} m³` : ""}、サーモスタット ${thermostats} 台。`,
    ),
  ];

  return {
    enabled: true,
    recommendedForMarket: recommended,
    climateNote,
    system,
    pattern,
    spacingMm: baseSpacingMm,
    supplyTempC,
    originsInferred: manifoldLoc?.inferred,
    manifold,
    loops,
    issues,
    totals: {
      heatedAreaM2,
      loopCount: loops.length,
      pipeLengthM,
      totalHeatLoadW,
      manifoldPorts: system === "hydronic" ? loops.length : 0,
      thermostats,
      insulationM2,
      screedM3,
      maxLoopM,
      minLoopM,
      balanceRatio,
    },
    explain,
  };
}
