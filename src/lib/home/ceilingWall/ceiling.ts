// Stage 5: Deterministic per-room ceiling geometry, clear-height verification (<2.40m warning),
// window-wall curtain box placement, recessed LED cove perimeter, and beam/wall-offset downlight grid.
import { tr } from "../electric/labels";
import { WALL_H, roomInterior, windowFor } from "../geometry";
import { pointInPolygon } from "../layout";
import {
  ensureCCW,
  offsetPolygonInward,
  polygonArea,
  polygonBounds,
  polygonPerimeter,
} from "../tiling/geometry";
import type { Floorplan, Pt, Room } from "../types";
import { project, toSegment, wallIndex, type WallIndex } from "../walls";
import { defaultRoomCeilingConfig } from "./presets";
import type {
  CeilingStyle,
  CeilingWallSettings,
  ClearHeightCheck,
  CurtainBoxGeometry,
  DownlightPoint,
  LedCoveSegment,
  RoomCeilingConfig,
  RoomCeilingGeometry,
} from "./types";

/** LED cove strips are offset this far horizontally from the slab/ring vertical edge so they never straddle it. */
export const COVE_EDGE_OFFSET_M = 0.015;
/** Each cove segment end is trimmed back this far so 90° corners never overlap / Z-fight
 *  (trim > offset keeps inward-offset segments clear past the 45° corner crossing). */
export const COVE_END_TRIM_M = 0.02;
/** Minimum cove segment length kept after offset & trim. */
export const COVE_MIN_SEGMENT_M = 0.05;

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export const MIN_COMFORT_CLEAR_H_M = 2.4;
export const RISK_CLEAR_H_M = 2.2;

/** Verify remaining clear height after ceiling drop & AC soffit; warns below 2.40 m. */
export function checkClearHeight(
  slabHeightM: number,
  dropMm: number,
  acSoffitMm = 0,
): ClearHeightCheck {
  const effectiveDropMm = Math.max(0, dropMm, acSoffitMm);
  const mainClearHeightM = r3(Math.max(1.5, slabHeightM - Math.max(0, dropMm) / 1000));
  const minClearHeightM = r3(Math.max(1.5, slabHeightM - effectiveDropMm / 1000));

  if (minClearHeightM < RISK_CLEAR_H_M) {
    return {
      slabHeightM: r2(slabHeightM),
      mainClearHeightM,
      minClearHeightM,
      effectiveDropMm,
      status: "risk",
      warning: tr(
        `Clear height drops to ${minClearHeightM.toFixed(2)} m (< 2.20 m) — will feel cramped. Reduce ceiling/AC drop or switch to a perimeter double-eyelid ceiling.`,
        `吊顶/空调风口下吊后局部净高仅 ${minClearHeightM.toFixed(2)} m（低于 2.20 m），压抑感明显。建议减小下吊高度或改用周边双眼皮边吊。`,
        `吊頂／冷氣下吊後局部淨高僅 ${minClearHeightM.toFixed(2)} m（低於 2.20 m），壓迫感明顯。建議減細下吊或改用雙眼皮邊吊。`,
        `天井・空調下がり後の有効天井高が ${minClearHeightM.toFixed(2)} m（2.20 m 未満）となり圧迫感が出ます。下がり寸法を抑えるか二段ボーダーをご検討ください。`,
      ),
    };
  }
  if (minClearHeightM < MIN_COMFORT_CLEAR_H_M) {
    return {
      slabHeightM: r2(slabHeightM),
      mainClearHeightM,
      minClearHeightM,
      effectiveDropMm,
      status: "warn",
      warning: tr(
        `Remaining clear height is ${minClearHeightM.toFixed(2)} m (< 2.40 m comfort threshold). Consider trimming drop depth or keeping the centre slab exposed.`,
        `下吊后剩余净高 ${minClearHeightM.toFixed(2)} m（低于 2.40 m 舒适线）。建议控制下吊厚度，或中间保留原始平顶仅做边吊。`,
        `下吊後剩餘淨高 ${minClearHeightM.toFixed(2)} m（低於 2.40 m 舒適線）。建議控制下吊厚度，或中間留原始平頂只做邊吊。`,
        `有効天井高が ${minClearHeightM.toFixed(2)} m（快適目安 2.40 m 未満）です。下がり幅を抑えるか中央部をフラットに保つのがおすすめです。`,
      ),
    };
  }
  return {
    slabHeightM: r2(slabHeightM),
    mainClearHeightM,
    minClearHeightM,
    effectiveDropMm,
    status: "ok",
  };
}

function pointToPolygonEdgeDist(p: Pt, poly: Pt[]): number {
  let minD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
    const d = Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
    if (d < minD) minD = d;
  }
  return minD;
}

/** Place curtain-box pocket along the room's exterior window wall using windowFor(). */
function computeCurtainBox(
  room: Room,
  fp: Floorplan,
  config: RoomCeilingConfig,
  wIdx: WallIndex,
): CurtainBoxGeometry | null {
  if (config.curtainBox === "none") return null;
  const win = windowFor(room, fp);
  if (!win) return null;

  const walls = wIdx.byRoom.get(room.id) ?? [];
  let matched = walls.find((w) => toSegment(w, win.a) < 0.12 && toSegment(w, win.b) < 0.12);
  if (!matched && walls.length) {
    // Fallback to nearest wall to window midpoint
    const wMid = { x: (win.a.x + win.b.x) / 2, z: (win.a.z + win.b.z) / 2 };
    matched = [...walls].sort((a, b) => toSegment(a, wMid) - toSegment(b, wMid))[0];
  }
  if (!matched) return null;

  // Full wall-to-wall curtain box (Kujiale standard: looks seamless and hides stacked drapery)
  const pA = project(matched, win.a).s;
  const pB = project(matched, win.b).s;
  const winS0 = Math.max(0, Math.min(pA, pB));
  const winS1 = Math.min(matched.len, Math.max(pA, pB));
  const s0 = Math.max(0.05, winS0 - 0.35);
  const s1 = Math.min(matched.len - 0.05, winS1 + 0.35);
  const useFullWall = matched.len <= 4.8;
  const startS = useFullWall ? 0.04 : s0;
  const endS = useFullWall ? Math.max(0.1, matched.len - 0.04) : Math.max(s0 + 0.4, s1);
  const lengthM = r2(Math.max(0.5, endS - startS));

  const a: Pt = { x: r3(matched.a.x + matched.u.x * startS), z: r3(matched.a.z + matched.u.z * startS) };
  const b: Pt = { x: r3(matched.a.x + matched.u.x * endS), z: r3(matched.a.z + matched.u.z * endS) };

  return {
    wallIndex: matched.index,
    a,
    b,
    inward: matched.n,
    lengthM,
    depthMm: config.curtainBox === "double" ? 220 : 150,
    dropMm: Math.max(config.dropMm, 180),
    mode: config.curtainBox,
  };
}

/** Generate beam & wall-offset no-main-light downlight grid inside room polygon. */
function computeDownlightGrid(
  room: Room,
  poly: Pt[],
  count: number,
  mountY: number,
): DownlightPoint[] {
  if (count <= 0) return [];
  const bounds = polygonBounds(poly);
  const spanX = Math.max(0.4, bounds.maxX - bounds.minX);
  const spanZ = Math.max(0.4, bounds.maxZ - bounds.minZ);
  // Safe offset from perimeter beams/walls: 0.45 m for standard rooms, relaxed for narrow baths
  const minDim = Math.min(spanX, spanZ);
  const wallMargin = minDim >= 2.2 ? 0.45 : Math.max(0.24, minDim * 0.22);

  const interior = roomInterior(poly);
  const watt = room.kind === "living" ? 9 : room.kind === "kitchen" ? 9 : 7;
  const beamDeg = room.kind === "living" ? 36 : 45;

  if (count === 1) {
    return [
      {
        id: `${room.id}-dl-1`,
        x: r3(interior.x),
        z: r3(interior.z),
        y: r3(mountY),
        beamDeg,
        watt,
        wallOffsetM: r2(pointToPolygonEdgeDist(interior, poly)),
      },
    ];
  }

  // Choose rows & cols matching room aspect ratio
  const aspect = spanX / spanZ;
  let cols = Math.max(1, Math.round(Math.sqrt(count * aspect)));
  let rows = Math.max(1, Math.ceil(count / cols));
  while (cols * rows < count) {
    if (spanX / cols >= spanZ / rows) cols++;
    else rows++;
  }

  const x0 = bounds.minX + wallMargin;
  const x1 = bounds.maxX - wallMargin;
  const z0 = bounds.minZ + wallMargin;
  const z1 = bounds.maxZ - wallMargin;

  const sampleAxis = (lo: number, hi: number, n: number): number[] => {
    if (n <= 1 || hi <= lo + 0.05) return [(lo + hi) / 2];
    const step = (hi - lo) / (n - 1);
    return Array.from({ length: n }, (_, i) => lo + i * step);
  };

  const xs = sampleAxis(x0, x1, cols);
  const zs = sampleAxis(z0, z1, rows);

  const candidates: { pt: Pt; wallDist: number; centerDist: number }[] = [];
  for (const z of zs) {
    for (const x of xs) {
      const pt = { x, z };
      if (!pointInPolygon(pt, poly)) continue;
      const wd = pointToPolygonEdgeDist(pt, poly);
      if (wd < Math.min(0.22, wallMargin * 0.6)) continue;
      const cd = Math.hypot(x - interior.x, z - interior.z);
      candidates.push({ pt, wallDist: wd, centerDist: cd });
    }
  }

  // If concave room clipped some grid cells, add finer interior points deterministically
  if (candidates.length < count) {
    const subCols = cols + 2;
    const subRows = rows + 2;
    for (const z of sampleAxis(bounds.minZ + 0.25, bounds.maxZ - 0.25, subRows)) {
      for (const x of sampleAxis(bounds.minX + 0.25, bounds.maxX - 0.25, subCols)) {
        const pt = { x, z };
        if (!pointInPolygon(pt, poly)) continue;
        if (candidates.some((c) => Math.hypot(c.pt.x - x, c.pt.z - z) < 0.35)) continue;
        candidates.push({
          pt,
          wallDist: pointToPolygonEdgeDist(pt, poly),
          centerDist: Math.hypot(x - interior.x, z - interior.z),
        });
      }
    }
  }

  if (!candidates.length) {
    return [
      {
        id: `${room.id}-dl-1`,
        x: r3(interior.x),
        z: r3(interior.z),
        y: r3(mountY),
        beamDeg,
        watt,
        wallOffsetM: r2(pointToPolygonEdgeDist(interior, poly)),
      },
    ];
  }

  // Select `count` evenly distributed points: prioritize good wall clearance & balanced spread
  let chosen = candidates;
  if (candidates.length > count) {
    // Deterministic stride selection preserving grid symmetry
    const sorted = [...candidates].sort((a, b) => a.pt.z - b.pt.z || a.pt.x - b.pt.x);
    chosen = [];
    const step = sorted.length / count;
    for (let i = 0; i < count; i++) {
      chosen.push(sorted[Math.min(sorted.length - 1, Math.floor((i + 0.5) * step))]);
    }
  }

  return chosen.map((c, i) => ({
    id: `${room.id}-dl-${i + 1}`,
    x: r3(c.pt.x),
    z: r3(c.pt.z),
    y: r3(mountY),
    beamDeg,
    watt,
    wallOffsetM: r2(c.wallDist),
  }));
}

/**
 * Build recessed LED cove segments along the inner polygon edges with zero Z-fighting:
 * - each segment is offset COVE_EDGE_OFFSET_M AWAY from the neighbouring solid (suspended slab edge →
 *   outward into the shadow-gap pocket; ring styles → inward into the open centre),
 * - both ends are trimmed by COVE_END_TRIM_M so adjacent segments at 90° corners never overlap.
 */
export function buildCoveSegments(
  innerPolygon: Pt[],
  style: CeilingStyle,
  elevationM: number,
): LedCoveSegment[] {
  const segs: LedCoveSegment[] = [];
  if (innerPolygon.length < 3) return segs;
  const dir = style === "suspended" ? -1 : 1; // suspended: pocket sits between slab edge & wall
  for (let i = 0; i < innerPolygon.length; i++) {
    const a = innerPolygon[i];
    const b = innerPolygon[(i + 1) % innerPolygon.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < COVE_MIN_SEGMENT_M + COVE_END_TRIM_M * 2) continue;
    const ux = dx / len;
    const uz = dz / len;
    // Inward normal for a CCW polygon
    const nx = -uz;
    const nz = ux;
    const ax = a.x + nx * COVE_EDGE_OFFSET_M * dir + ux * COVE_END_TRIM_M;
    const az = a.z + nz * COVE_EDGE_OFFSET_M * dir + uz * COVE_END_TRIM_M;
    const bx = b.x + nx * COVE_EDGE_OFFSET_M * dir - ux * COVE_END_TRIM_M;
    const bz = b.z + nz * COVE_EDGE_OFFSET_M * dir - uz * COVE_END_TRIM_M;
    const segLen = Math.hypot(bx - ax, bz - az);
    if (segLen < COVE_MIN_SEGMENT_M) continue;
    segs.push({
      a: { x: r3(ax), z: r3(az) },
      b: { x: r3(bx), z: r3(bz) },
      lengthM: r2(segLen),
      elevationM,
    });
  }
  return segs;
}

/** Compute deterministic ceiling geometry for a single room. */
export function computeRoomCeiling(opts: {
  room: Room;
  fp: Floorplan;
  config: RoomCeilingConfig;
  slabHeightM: number;
  wIdx: WallIndex;
}): RoomCeilingGeometry {
  const { room, fp, config, slabHeightM, wIdx } = opts;
  const poly = ensureCCW(room.polygon);
  const areaM2 = r2(polygonArea(poly) || room.area);
  const perimeterM = r2(polygonPerimeter(poly));
  const bounds = polygonBounds(poly);
  const minSpan = Math.min(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);

  // Compute safe inner contour for double_eyelid / cove / suspended
  const reqBorderM =
    config.style === "suspended"
      ? Math.min(0.24, Math.max(0.14, (config.borderWidthMm ?? 200) / 1000))
      : (config.borderWidthMm ?? (config.style === "cove" ? 360 : 300)) / 1000;
  const safeOffsetM = Math.min(reqBorderM, Math.max(0.12, minSpan * 0.24));

  let innerPolygon: Pt[] = [];
  if (config.style !== "flat" && minSpan >= 0.8) {
    const candidate = offsetPolygonInward(poly, safeOffsetM);
    const innerA = polygonArea(candidate);
    if (candidate.length >= 3 && innerA > 0.15 && innerA < areaM2 * 0.96) {
      innerPolygon = candidate;
    }
  }

  const innerArea = innerPolygon.length >= 3 ? polygonArea(innerPolygon) : 0;
  const innerPerim = innerPolygon.length >= 3 ? polygonPerimeter(innerPolygon) : 0;
  const dropM = config.dropMm / 1000;

  // Net gypsum surface area (horizontal faces + vertical step/riser faces)
  let gypsumNetAreaM2 = 0;
  if (config.style === "flat") {
    gypsumNetAreaM2 = config.dropMm > 0 ? areaM2 : 0;
  } else if (config.style === "double_eyelid") {
    const bandArea = innerArea > 0 ? Math.max(0, areaM2 - innerArea) : areaM2 * 0.35;
    // Two-step gypsum fascia (~drop + 40mm upper step)
    const verticalArea = (innerPerim || perimeterM) * (dropM + 0.04);
    gypsumNetAreaM2 = bandArea + verticalArea;
  } else if (config.style === "cove") {
    const bandArea = innerArea > 0 ? Math.max(0, areaM2 - innerArea) : areaM2 * 0.42;
    const riserArea = (innerPerim || perimeterM) * (dropM + 0.06);
    gypsumNetAreaM2 = bandArea + riserArea;
  } else {
    // suspended floating ceiling slab + vertical edge
    const slabArea = innerArea > 0 ? innerArea : areaM2 * 0.82;
    const edgeArea = (innerPerim || perimeterM) * Math.max(0.08, dropM);
    gypsumNetAreaM2 = slabArea + edgeArea;
  }

  // Extra local AC soffit plenum boxing along one wall if acSoffitMm > dropMm
  if (config.acSoffitMm > config.dropMm) {
    const extraDropM = (config.acSoffitMm - config.dropMm) / 1000;
    const soffitLenM = Math.min(3.2, Math.max(1.4, (bounds.maxX - bounds.minX) * 0.65));
    gypsumNetAreaM2 += soffitLenM * (0.45 + extraDropM);
  }

  const clearHeight = checkClearHeight(slabHeightM, config.dropMm, config.acSoffitMm);
  const curtainBox = computeCurtainBox(room, fp, config, wIdx);

  // Recessed LED cove segments along inner polygon edges (offset off the slab edge & corner-trimmed)
  const coveSegments: LedCoveSegment[] = [];
  let covePerimeterM = 0;
  if (config.coveLed && config.style !== "flat" && innerPolygon.length >= 3) {
    const coveElev = Math.min(r3(slabHeightM - dropM + 0.03), slabHeightM - 0.05);
    for (const seg of buildCoveSegments(innerPolygon, config.style, coveElev)) {
      coveSegments.push(seg);
      covePerimeterM += seg.lengthM;
    }
  }

  const downlightY =
    config.style === "double_eyelid" || config.style === "cove"
      ? slabHeightM - Math.min(0.06, dropM * 0.35)
      : slabHeightM - dropM;
  const downlights = computeDownlightGrid(room, poly, config.downlightCount, downlightY);

  const eyelidStepsMm: [number, number] | null =
    config.style === "double_eyelid"
      ? [Math.max(40, config.dropMm - 35), Math.max(70, config.dropMm)]
      : null;

  return {
    roomId: room.id,
    config,
    polygon: poly,
    innerPolygon,
    areaM2,
    perimeterM,
    gypsumNetAreaM2: r2(gypsumNetAreaM2),
    clearHeight,
    curtainBox,
    coveSegments,
    covePerimeterM: r2(covePerimeterM),
    downlights,
    eyelidStepsMm,
  };
}

/** Compute ceilings for every room in the floorplan. */
export function computeAllCeilings(opts: {
  fp: Floorplan;
  settings: CeilingWallSettings;
  ceilingH?: number;
  wIdx?: WallIndex;
}): { slabHeightM: number; rooms: RoomCeilingGeometry[] } {
  const { fp, settings } = opts;
  const wIdx = opts.wIdx ?? wallIndex(fp);
  const slabHeightM = settings.ceilingHeightM ?? opts.ceilingH ?? WALL_H;

  const rooms = fp.rooms.map((room) => {
    const cfg = settings.rooms[room.id] ?? defaultRoomCeilingConfig(room, !!windowFor(room, fp));
    return computeRoomCeiling({ room, fp, config: cfg, slabHeightM, wIdx });
  });

  return { slabHeightM, rooms };
}
