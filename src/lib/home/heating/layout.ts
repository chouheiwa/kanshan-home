// Stage 2 + Item #54: Deterministic underfloor heating loop layout, zero-config manifold placement,
// keep-out polygon avoidance (cabinets/showers/toilets), and doorway-bundled supply/return twin trunks (50mm spacing).
import type { CabinetSettings } from "../cabinet/types";
import { roomInterior } from "../geometry";
import { footprint, pointInPolygon } from "../layout";
import { tr } from "../electric/labels";
import { along, dist, doorsOf, wallAt, wallIndex, type WallIndex } from "../electric/walls";
import { findMarket } from "../markets";
import { resolveMepOrigins } from "../mep/origins";
import { MEP_WALL_BOX_SPECS, isBoxContainedInSolidSpan } from "../mep/wallSpans";
import type { CatalogItem, Floorplan, I18n, Placement, Pt, Room, UtilityPoint } from "../types";
import {
  HEATING_PATTERNS,
  HEATING_SYSTEMS,
  type HeatingIssue,
  type HeatingLoop,
  type HeatingPattern,
  type HeatingPlan,
  type HeatingSettings,
  type HeatingSystem,
} from "./types";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Markets where winter radiant floor heating is practically relevant */
export const COLD_CLIMATE_MARKETS = new Set(["US", "JP", "AU", "CN"]);

/** Maximum hydraulic loop length (m) for standard PEX-a 16×2mm pipe before splitting a room into 2+ loops */
const MAX_LOOP_M = 100;
/** Wall edge inset (m) where pipes are not laid (0.15m from wall face) */
const EDGE_INSET_M = 0.15;
/** Twin trunk spacing (50mm = 0.05m) */
export const UFH_TRUNK_SPACING_M = 0.05;

type KeepOutBox = { minX: number; maxX: number; minZ: number; maxZ: number };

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
  return keepOuts.length ? subtractKeepOuts(out, z, keepOuts) : out;
}

/** Generate serpentine meander path clipped to a room polygon, keep-out zones, and optional x-slice [clipX0, clipX1]. */
function buildSerpentinePath(poly: Pt[], spacingM: number, clipX?: [number, number], keepOuts: KeepOutBox[] = []): Pt[] {
  const zs = poly.map((p) => p.z);
  const minZ = Math.min(...zs) + EDGE_INSET_M;
  const maxZ = Math.max(...zs) - EDGE_INSET_M;
  const pts: Pt[] = [];
  let dir = 1;
  for (let z = minZ; z <= maxZ + 1e-6; z += spacingM) {
    const segs = scanlineIntervals(poly, z, keepOuts)
      .map(([a, b]): [number, number] => [
        clipX ? Math.max(a, clipX[0]) : a,
        clipX ? Math.min(b, clipX[1]) : b,
      ])
      .filter(([a, b]) => b - a >= 0.18);
    if (!segs.length) continue;
    const [x0, x1] = segs.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0];
    if (dir > 0) {
      pts.push({ x: r2(x0), z: r2(z) }, { x: r2(x1), z: r2(z) });
    } else {
      pts.push({ x: r2(x1), z: r2(z) }, { x: r2(x0), z: r2(z) });
    }
    dir = -dir;
  }
  return pts;
}

/**
 * Generate counter-flow bifilar spiral (double spiral / 回字形双回盘管) path inside the largest
 * clear inscribed zone of a room slice, trimming away edge-aligned fixed wardrobes & cabinets first.
 * Falls back cleanly to keep-out-clipped serpentine when interior obstacles or concave shapes intrude.
 */
function buildSpiralPath(poly: Pt[], spacingM: number, clipX?: [number, number], keepOuts: KeepOutBox[] = []): Pt[] {
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  let x0 = Math.max(Math.min(...xs) + EDGE_INSET_M, clipX ? clipX[0] : -Infinity);
  let x1 = Math.min(Math.max(...xs) - EDGE_INSET_M, clipX ? clipX[1] : Infinity);
  let z0 = Math.min(...zs) + EDGE_INSET_M;
  let z1 = Math.max(...zs) - EDGE_INSET_M;

  // Trim inscribed spiral box cleanly away from wall-backed wardrobes / fixed cabinets
  if (keepOuts.length) {
    const pad = 0.08;
    for (const b of keepOuts) {
      if (b.maxX <= x0 + 0.02 || b.minX >= x1 - 0.02 || b.maxZ <= z0 + 0.02 || b.minZ >= z1 - 0.02) continue;
      // Evaluate 4 single-edge trims and choose the trim that keeps the largest clear area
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
        if (w >= spacingM * 2.5 && h >= spacingM * 2.5 && w * h > bestArea) {
          bestArea = w * h;
          best = c;
        }
      }
      if (best) {
        [x0, x1, z0, z1] = best;
      }
    }
    const stillHits = keepOuts.some((b) => b.maxX > x0 + 0.03 && b.minX < x1 - 0.03 && b.maxZ > z0 + 0.03 && b.minZ < z1 - 0.03);
    if (stillHits) {
      const serp = buildSerpentinePath(poly, spacingM, clipX, keepOuts);
      if (serp.length >= 4) return serp;
    }
  }

  const corners = [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ];
  if (x1 - x0 < spacingM * 2 || z1 - z0 < spacingM * 2 || !corners.every((c) => pointInPolygon(c, poly))) {
    return buildSerpentinePath(poly, spacingM, clipX, keepOuts);
  }

  const supply: Pt[] = [];
  const step = spacingM * 2;
  let lx = x0, rx = x1, tz = z0, bz = z1;
  while (rx - lx >= spacingM && bz - tz >= spacingM) {
    supply.push({ x: r2(lx), z: r2(tz) });
    supply.push({ x: r2(rx), z: r2(tz) });
    supply.push({ x: r2(rx), z: r2(bz) });
    if (bz - tz < step || rx - lx < step) break;
    supply.push({ x: r2(lx + step), z: r2(bz) });
    lx += step;
    tz += step;
    rx -= step;
    bz -= step;
  }
  const ret: Pt[] = [];
  lx = x0 + spacingM;
  tz = z0 + spacingM;
  rx = x1 - spacingM;
  bz = z1 - spacingM;
  while (rx - lx >= spacingM * 0.5 && bz - tz >= spacingM * 0.5) {
    ret.push({ x: r2(lx), z: r2(tz) });
    ret.push({ x: r2(rx), z: r2(tz) });
    ret.push({ x: r2(rx), z: r2(bz) });
    if (bz - tz < step || rx - lx < step) break;
    ret.push({ x: r2(lx + step), z: r2(bz) });
    lx += step;
    tz += step;
    rx -= step;
    bz -= step;
  }
  ret.reverse();
  return [...supply, ...ret];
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
    if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) > 0.008) {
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
  // 1. Bathroom shower & toilet keep-out zone (far 30% end from door)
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
  // 2. Floor-standing wardrobes / cabinets from furniture placements
  if (placements && lookup) {
    for (const p of placements) {
      if (p.roomId !== room.id) continue;
      const it = lookup(p.itemId);
      if (!it || (it.shape !== "wardrobe" && it.shape !== "cabinet")) continue;
      const fpBox = footprint(it, p.x, p.z, p.rot);
      boxes.push({ minX: fpBox.minX, maxX: fpBox.maxX, minZ: fpBox.minZ, maxZ: fpBox.maxZ });
    }
  }
  // 3. Built-in floor-standing custom cabinets (using exact worldPos footprint)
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

/** Orthogonalize a polyline (a -> b) into crisp L-bend segments when turning between room center / doorway / coil */
function orthogonalStep(a: Pt, b: Pt): Pt[] {
  if (Math.abs(a.x - b.x) < 0.03 || Math.abs(a.z - b.z) < 0.03) return [b];
  return [{ x: r3(b.x), z: r3(a.z) }, b];
}

/** Offset a polyline perpendicularly by `offsetM` (keeping endpoints anchored smoothly) */
function offsetPolyline(pts: Pt[], offsetM: number, startPt: Pt, endPt: Pt): Pt[] {
  if (pts.length < 2) return [startPt, endPt];
  const shifted: Pt[] = [startPt];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1], cur = pts[i], next = pts[i + 1];
    const d1x = cur.x - prev.x, d1z = cur.z - prev.z;
    const l1 = Math.hypot(d1x, d1z) || 1;
    const n1x = -d1z / l1, n1z = d1x / l1;
    const d2x = next.x - cur.x, d2z = next.z - cur.z;
    const l2 = Math.hypot(d2x, d2z) || 1;
    const n2x = -d2z / l2, n2z = d2x / l2;
    let nx = n1x + n2x, nz = n1z + n2z;
    const nl = Math.hypot(nx, nz);
    if (nl < 0.1) { nx = n1x; nz = n1z; } else { nx /= nl; nz /= nl; }
    shifted.push({ x: r3(cur.x + nx * offsetM), z: r3(cur.z + nz * offsetM) });
  }
  shifted.push(endPt);
  return shifted;
}

/**
 * Route real supply & return twin trunks from the UFH manifold through doorways (bundled with 50mm spacing)
 * directly to a heated room's coil entry and exit.
 */
function routeDoorwayTrunks(
  fp: Floorplan,
  idx: WallIndex,
  manifoldRoomId: string,
  manifoldAt: Pt,
  targetRoomId: string,
  coilEntry: Pt,
  coilExit: Pt,
  loopIndex: number,
  totalLoops: number,
  shelterRoomId?: string,
): { supplyTrunk: Pt[]; returnTrunk: Pt[] } {
  // Build room-to-room doorway adjacency graph
  type Step = { nextRoom: string; doorPt: Pt };
  const roomAdj = new Map<string, Step[]>();
  for (const room of fp.rooms) {
    if (room.id === shelterRoomId) continue;
    for (const d of doorsOf(fp, idx, room.id)) {
      if (!d.other || d.other.roomId === shelterRoomId) continue;
      roomAdj.set(room.id, [...(roomAdj.get(room.id) ?? []), { nextRoom: d.other.roomId, doorPt: d.at }]);
    }
  }
  // Also allow shared-wall adjacency fallback if a floorplan lacks an explicit interior door
  const doorConnected = new Set<string>();
  for (const [rid, list] of roomAdj) {
    for (const st of list) doorConnected.add(`${rid}|${st.nextRoom}`);
  }
  for (const sp of idx.shared) {
    if (sp.a.roomId === shelterRoomId || sp.b.roomId === shelterRoomId) continue;
    if (!doorConnected.has(`${sp.a.roomId}|${sp.b.roomId}`)) {
      const mid = along(sp.a, (sp.s0 + sp.s1) / 2);
      roomAdj.set(sp.a.roomId, [...(roomAdj.get(sp.a.roomId) ?? []), { nextRoom: sp.b.roomId, doorPt: mid }]);
      roomAdj.set(sp.b.roomId, [...(roomAdj.get(sp.b.roomId) ?? []), { nextRoom: sp.a.roomId, doorPt: mid }]);
    }
  }

  // BFS shortest room chain from manifoldRoomId -> targetRoomId
  const prevRoom = new Map<string, { from: string; doorPt: Pt }>();
  const visited = new Set<string>([manifoldRoomId]);
  const q: string[] = [manifoldRoomId];
  while (q.length) {
    const u = q.shift()!;
    if (u === targetRoomId) break;
    for (const edge of roomAdj.get(u) ?? []) {
      if (visited.has(edge.nextRoom)) continue;
      visited.add(edge.nextRoom);
      prevRoom.set(edge.nextRoom, { from: u, doorPt: edge.doorPt });
      q.push(edge.nextRoom);
    }
  }

  const waypoints: Pt[] = [manifoldAt];
  if (manifoldRoomId !== targetRoomId && visited.has(targetRoomId)) {
    const doors: Pt[] = [];
    let cur = targetRoomId;
    while (cur !== manifoldRoomId) {
      const step = prevRoom.get(cur);
      if (!step) break;
      doors.push(step.doorPt);
      cur = step.from;
    }
    doors.reverse();
    for (const dp of doors) {
      const last = waypoints[waypoints.length - 1];
      waypoints.push(...orthogonalStep(last, dp));
    }
  }

  // Bundle loops neatly with 50mm (0.05m) spacing between supply & return and across parallel loops
  const bundleCenter = (loopIndex - (totalLoops - 1) / 2) * (UFH_TRUNK_SPACING_M * 2);
  const clampedBase = Math.max(-0.28, Math.min(0.28, bundleCenter));
  const supplyOffset = clampedBase - UFH_TRUNK_SPACING_M * 0.5;
  const returnOffset = clampedBase + UFH_TRUNK_SPACING_M * 0.5;

  const supplyRaw = [...waypoints, ...orthogonalStep(waypoints[waypoints.length - 1], coilEntry)];
  const supplyStart: Pt = { x: r3(manifoldAt.x + supplyOffset * 0.6), z: r3(manifoldAt.z) };
  const returnEnd: Pt = { x: r3(manifoldAt.x + returnOffset * 0.6), z: r3(manifoldAt.z) };

  const supplyTrunk = offsetPolyline(supplyRaw, supplyOffset, supplyStart, coilEntry);
  const returnForwardRaw = [...waypoints, ...orthogonalStep(waypoints[waypoints.length - 1], coilExit)];
  const returnForward = offsetPolyline(returnForwardRaw, returnOffset, returnEnd, coilExit);
  const returnTrunk = [...returnForward].reverse(); // flows coilExit -> through doorways -> manifold

  return { supplyTrunk, returnTrunk };
}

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
  const origins = resolveMepOrigins(fp, utilityPoints, undefined, { shelterRoomId });
  const manualSupply = utilityPoints?.find((p) => p.kind === "supply");
  const manualUfh = utilityPoints?.find((p) => p.kind === "ufh_manifold");

  let manifoldLoc: { roomId: string; at: Pt; wallIndex?: number; inferred: boolean; reason: I18n } | undefined;
  if (manualUfh && origins.ufhManifold) {
    manifoldLoc = {
      roomId: origins.ufhManifold.roomId,
      at: { x: r3(origins.ufhManifold.x), z: r3(origins.ufhManifold.z) },
      wallIndex: origins.ufhManifold.wallIndex,
      inferred: false,
      reason: origins.ufhManifold.reason,
    };
  } else if (manualSupply && origins.supply) {
    // Only reuse manualSupply position for the wider UFH manifold cabinet if its host solid span fits the manifold width
    const supWall = wallAt(idx, origins.supply.roomId, origins.supply.wallIndex);
    const ufhSpec = MEP_WALL_BOX_SPECS.ufh_manifold;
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
        true,
      ).valid;
    if (fitsAtSupply) {
      manifoldLoc = {
        roomId: origins.supply.roomId,
        at: { x: r3(origins.supply.x), z: r3(origins.supply.z) },
        wallIndex: origins.supply.wallIndex,
        inferred: false,
        reason: tr(
          "Placed beside the marked main water supply for short boiler/heat-pump headers.",
          "靠近已标注的主进水口，缩短锅炉/热泵主干管距离。",
          "靠近已標註嘅主入水口，縮短鍋爐／熱泵主幹管距離。",
          "指定された給水元栓の近くに配置し、熱源ヘッダーを最短化しています。",
        ),
      };
    } else if (origins.ufhManifold) {
      manifoldLoc = {
        roomId: origins.ufhManifold.roomId,
        at: { x: r3(origins.ufhManifold.x), z: r3(origins.ufhManifold.z) },
        wallIndex: origins.ufhManifold.wallIndex,
        inferred: origins.ufhManifold.inferred,
        reason: origins.ufhManifold.reason,
      };
    }
  } else if (origins.ufhManifold) {
    manifoldLoc = {
      roomId: origins.ufhManifold.roomId,
      at: { x: r3(origins.ufhManifold.x), z: r3(origins.ufhManifold.z) },
      wallIndex: origins.ufhManifold.wallIndex,
      inferred: origins.ufhManifold.inferred,
      reason: origins.ufhManifold.reason,
    };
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

  type DraftLoop = {
    id: string;
    room: Room;
    zoneIndex: number;
    zoneCount: number;
    zoneArea: number;
    roomSpacingMm: number;
    path: Pt[];
    coilLengthM: number;
  };
  const draftLoops: DraftLoop[] = [];
  let loopSeq = 0;

  for (const room of targetRooms) {
    const roomSpacingMm = room.kind === "bathroom" ? Math.min(baseSpacingMm, 150) : baseSpacingMm;
    const spacingM = roomSpacingMm / 1000;
    const keepOuts = roomKeepOuts(room, fp, idx, placements, lookup, cabinets);
    const heatedAreaM2 = r2(Math.max(0.5, room.area * 0.82));
    const estCoilM = heatedAreaM2 / spacingM;
    const center = roomInterior(room.polygon);
    const tailDist = manifoldLoc ? Math.hypot(center.x - manifoldLoc.at.x, center.z - manifoldLoc.at.z) * 1.25 : 2.5;
    const estTotal = estCoilM + tailDist * 2;
    const zoneCount = Math.max(1, Math.ceil(estTotal / MAX_LOOP_M));

    const xs = room.polygon.map((p) => p.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const sliceW = (maxX - minX) / zoneCount;

    for (let z = 0; z < zoneCount; z++) {
      loopSeq++;
      const clipX: [number, number] | undefined =
        zoneCount > 1 ? [minX + sliceW * z + EDGE_INSET_M * 0.5, minX + sliceW * (z + 1) - EDGE_INSET_M * 0.5] : undefined;
      let path =
        pattern === "spiral"
          ? buildSpiralPath(room.polygon, spacingM, clipX, keepOuts)
          : buildSerpentinePath(room.polygon, spacingM, clipX, keepOuts);
      // Fallback without keep-outs if a tiny bathroom became empty
      if (path.length < 2) {
        path =
          pattern === "spiral"
            ? buildSpiralPath(room.polygon, spacingM, clipX)
            : buildSerpentinePath(room.polygon, spacingM, clipX);
      }
      if (path.length < 2) {
        const c = roomInterior(room.polygon);
        path = [{ x: r2(c.x - 0.15), z: r2(c.z) }, { x: r2(c.x + 0.15), z: r2(c.z) }];
      }
      const zoneArea = r2(heatedAreaM2 / zoneCount);
      const geomCoil = pathLengthM(path);
      const coilLengthM = r1(geomCoil > 2 ? geomCoil : zoneArea / spacingM);
      draftLoops.push({ id: `H${loopSeq}`, room, zoneIndex: z + 1, zoneCount, zoneArea, roomSpacingMm, path, coilLengthM });
    }
  }

  const loops: HeatingLoop[] = draftLoops.map((d, li) => {
    const coilEntry = d.path[0];
    const coilExit = d.path[d.path.length - 1];
    const trunks =
      manifoldLoc && system === "hydronic"
        ? routeDoorwayTrunks(
            fp,
            idx,
            manifoldLoc.roomId,
            manifoldLoc.at,
            d.room.id,
            coilEntry,
            coilExit,
            li,
            draftLoops.length,
            shelterRoomId,
          )
        : { supplyTrunk: [] as Pt[], returnTrunk: [] as Pt[] };

    const routedTailM = pathLengthM(trunks.supplyTrunk) + pathLengthM(trunks.returnTrunk);
    const tailLengthM = system === "hydronic" ? r1(routedTailM) : 0;
    const pipeLengthM = r1(d.coilLengthM + tailLengthM);
    const heatLoadW = Math.round(d.zoneArea * (HEAT_W_M2[d.room.kind] ?? 85));
    const pressureDropKpa = system === "hydronic" ? r1(pipeLengthM * 0.21) : 0;

    const pxs = d.path.map((p) => p.x);
    const pzs = d.path.map((p) => p.z);
    const underlayBox = d.path.length >= 2
      ? {
          minX: r2(Math.min(...pxs) - 0.08),
          maxX: r2(Math.max(...pxs) + 0.08),
          minZ: r2(Math.min(...pzs) - 0.08),
          maxZ: r2(Math.max(...pzs) + 0.08),
        }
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
      supplyTrunk: trunks.supplyTrunk,
      returnTrunk: trunks.returnTrunk,
      supplySegments: pathToSegments(trunks.supplyTrunk),
      returnSegments: pathToSegments(trunks.returnTrunk),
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
          ? `Pressure-test all ${loops.length} hydronic loops at 0.6 MPa for ≥ 24 h (drop ≤ 0.05 MPa) before pouring the 45–50 mm screed, and keep pipe pressurized during screeding.`
          : `Measure insulation resistance (≥ 100 MΩ) and loop ohm resistance on all ${loops.length} electric floor heating zones before and after tiling.`,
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
        ...(manifoldLoc.wallIndex !== undefined ? { wallIndex: manifoldLoc.wallIndex } : {}),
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
