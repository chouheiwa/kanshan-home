// Item #168 (Kujiale Tier 1): Free Wall Drag / Resize + Non-Load-Bearing Wall Demolition/Merge/Split Engine
// Pure deterministic polygon geometry (zero Three.js dependency, shared by 2D Wall Editor, API, and unit tests).
import { tr } from "./electric/labels";
import {
  buildRoomLabelName,
  defaultRoomName,
  distanceToEdge,
  polygonArea,
  ROOM_KINDS,
} from "./importPlan";
import { pointInPolygon } from "./layout";
import { boundsOf, splitTJunctions } from "./presets";
import {
  checkWallDemolitionGuard,
  getEffectiveWallClues,
  isValidWallClueReason,
  type StructuralWallKind,
} from "./structuralGuard";
import type { Door, Floorplan, I18n, ImportedFloorplan, Pt, Room, RoomKind, WallClue } from "./types";

const EPS = 0.035;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r1 = (n: number) => Math.round(n * 10) / 10;

export type EditableWall = {
  id: string;
  a: Pt;
  b: Pt;
  mid: Pt;
  lengthM: number;
  lengthMm: number;
  orientation: "horizontal" | "vertical" | "angled";
  /** Normal movement axis: horizontal walls move along Z, vertical walls move along X. */
  moveAxis: "x" | "z" | null;
  coord: number;
  spanMin: number;
  spanMax: number;
  roomIds: string[];
  isExterior: boolean;
  isLoadBearing: boolean;
  structuralKind: StructuralWallKind;
  thicknessMm: number;
  loadBearingReason?: I18n;
  legalWarning?: I18n;
  canMerge: boolean;
  label: I18n;
};

export type RoomDimensionSummary = {
  roomId: string;
  name: I18n;
  kind: RoomKind;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  widthM: number;
  depthM: number;
  widthMm: number;
  depthMm: number;
  areaM2: number;
};

export type WallEditImpact = {
  beforeTotalAreaM2: number;
  afterTotalAreaM2: number;
  deltaAreaM2: number;
  beforeRoomCount: number;
  afterRoomCount: number;
  beforeWallPaintAreaM2: number;
  afterWallPaintAreaM2: number;
  deltaWallPaintAreaM2: number;
  beforeTilingAreaM2: number;
  afterTilingAreaM2: number;
  deltaTilingAreaM2: number;
  beforeTilingBoxes: number;
  afterTilingBoxes: number;
  deltaTilingBoxes: number;
  estimatedCostDeltaCny: number;
  roomDiffs: Array<{
    roomId: string;
    name: I18n;
    beforeAreaM2: number;
    afterAreaM2: number;
    deltaAreaM2: number;
    beforeWidthMm?: number;
    afterWidthMm?: number;
    beforeDepthMm?: number;
    afterDepthMm?: number;
  }>;
};

export type WallEditResult = {
  ok: boolean;
  blocked?: boolean;
  error?: string;
  errorI18n?: I18n;
  floorplan?: Floorplan;
  impact?: WallEditImpact;
};

function signedArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a.x * b.z - b.x * a.z;
  }
  return s / 2;
}

function ensureCCW(poly: Pt[]): Pt[] {
  return signedArea(poly) < 0 ? [...poly].reverse() : [...poly];
}

function cleanPolygon(raw: Pt[]): Pt[] {
  const deduped: Pt[] = [];
  for (const p of raw) {
    const pt = { x: r3(p.x), z: r3(p.z) };
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.z - prev.z) > 0.015) {
      deduped.push(pt);
    }
  }
  while (deduped.length > 2 && Math.hypot(deduped[0].x - deduped[deduped.length - 1].x, deduped[0].z - deduped[deduped.length - 1].z) <= 0.015) {
    deduped.pop();
  }
  // Remove redundant collinear vertices
  const out: Pt[] = [];
  const n = deduped.length;
  for (let i = 0; i < n; i++) {
    const prev = deduped[(i - 1 + n) % n];
    const cur = deduped[i];
    const next = deduped[(i + 1) % n];
    const v1x = cur.x - prev.x;
    const v1z = cur.z - prev.z;
    const v2x = next.x - cur.x;
    const v2z = next.z - cur.z;
    const l1 = Math.hypot(v1x, v1z);
    const l2 = Math.hypot(v2x, v2z);
    if (l1 < 0.01 || l2 < 0.01) continue;
    const cross = Math.abs(v1x * v2z - v1z * v2x) / (l1 * l2);
    const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
    if (cross < 0.015 && dot > 0) continue;
    out.push(cur);
  }
  return out;
}

function roomBounds(poly: Pt[]) {
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
}

/** Compute bounding width/depth/area dimensions for every room. */
export function getRoomDimensions(fp: Floorplan): RoomDimensionSummary[] {
  return fp.rooms.map((room) => {
    const b = roomBounds(room.polygon);
    const widthM = r3(b.maxX - b.minX);
    const depthM = r3(b.maxZ - b.minZ);
    return {
      roomId: room.id,
      name: room.name,
      kind: room.kind,
      minX: r3(b.minX),
      maxX: r3(b.maxX),
      minZ: r3(b.minZ),
      maxZ: r3(b.maxZ),
      widthM,
      depthM,
      widthMm: Math.round(widthM * 1000),
      depthMm: Math.round(depthM * 1000),
      areaM2: r1(polygonArea(room.polygon)),
    };
  });
}

function roomPairLabel(rooms: Room[]): I18n {
  if (rooms.length === 2) {
    return {
      en: `${rooms[0].name.en} ↔ ${rooms[1].name.en}`,
      "zh-Hans": `${rooms[0].name["zh-Hans"]} ↔ ${rooms[1].name["zh-Hans"]}`,
      "zh-Hant": `${rooms[0].name["zh-Hant"]} ↔ ${rooms[1].name["zh-Hant"]}`,
      ja: `${rooms[0].name.ja} ↔ ${rooms[1].name.ja}`,
    };
  }
  const r = rooms[0];
  return r
    ? {
        en: `${r.name.en} · Exterior Wall`,
        "zh-Hans": `${r.name["zh-Hans"]} · 外墙`,
        "zh-Hant": `${r.name["zh-Hant"]} · 外牆`,
        ja: `${r.name.ja}・外壁`,
      }
    : tr("Wall", "墙体", "牆體", "壁");
}

/**
 * Extract all unique editable wall handles from a floorplan, classifying:
 * - exterior perimeter walls (load-bearing locked against demolition, still resizable)
 * - blueprint thick/structural clues (load-bearing locked)
 * - interior shared non-load-bearing walls (drag-resizable AND knock-down mergeable!)
 */
export function extractEditableWalls(
  fp: Floorplan & { wallClues?: WallClue[] },
  opts?: { extraLoadBearingIds?: ReadonlySet<string>; shelterRoomId?: string; market?: string },
): EditableWall[] {
  const effectiveClues = getEffectiveWallClues(fp, { shelterRoomId: opts?.shelterRoomId });
  const effectiveFp = effectiveClues.length ? { ...fp, wallClues: effectiveClues } : fp;
  type RawEdge = {
    a: Pt;
    b: Pt;
    roomId: string;
    orientation: "horizontal" | "vertical" | "angled";
    moveAxis: "x" | "z" | null;
    coord: number;
    spanMin: number;
    spanMax: number;
  };
  const rawEdges: RawEdge[] = [];

  for (const room of fp.rooms) {
    const poly = room.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.15) continue;
      const isH = Math.abs(a.z - b.z) < EPS;
      const isV = Math.abs(a.x - b.x) < EPS;
      const orientation = isH ? "horizontal" : isV ? "vertical" : "angled";
      const moveAxis = isH ? "z" : isV ? "x" : null;
      const coord = isH ? r3((a.z + b.z) / 2) : isV ? r3((a.x + b.x) / 2) : 0;
      const spanMin = isH ? Math.min(a.x, b.x) : isV ? Math.min(a.z, b.z) : 0;
      const spanMax = isH ? Math.max(a.x, b.x) : isV ? Math.max(a.z, b.z) : 0;
      rawEdges.push({ a, b, roomId: room.id, orientation, moveAxis, coord, spanMin, spanMax });
    }
  }

  const walls: EditableWall[] = [];
  const seenKey = new Set<string>();

  for (let i = 0; i < rawEdges.length; i++) {
    const e = rawEdges[i];
    const len = Math.hypot(e.b.x - e.a.x, e.b.z - e.a.z);
    const mid = { x: r3((e.a.x + e.b.x) / 2), z: r3((e.a.z + e.b.z) / 2) };
    const nx = -(e.b.z - e.a.z) / (len || 1);
    const nz = (e.b.x - e.a.x) / (len || 1);

    // Probe both sides of the edge midpoint to find adjacent rooms
    const sideA = { x: mid.x + nx * 0.14, z: mid.z + nz * 0.14 };
    const sideB = { x: mid.x - nx * 0.14, z: mid.z - nz * 0.14 };
    const roomA = fp.rooms.find((r) => pointInPolygon(sideA, r.polygon));
    const roomB = fp.rooms.find((r) => pointInPolygon(sideB, r.polygon));
    const adjacentRooms = [roomA, roomB].filter((r): r is Room => Boolean(r));
    const roomIds = [...new Set(adjacentRooms.map((r) => r.id))].sort();
    if (!roomIds.length) roomIds.push(e.roomId);

    // Deduplicate identical edge segments shared by two rooms
    const p1 = `${Math.min(e.a.x, e.b.x).toFixed(2)},${Math.min(e.a.z, e.b.z).toFixed(2)}`;
    const p2 = `${Math.max(e.a.x, e.b.x).toFixed(2)},${Math.max(e.a.z, e.b.z).toFixed(2)}`;
    const dedupeKey = `${p1}|${p2}`;
    if (seenKey.has(dedupeKey)) continue;
    seenKey.add(dedupeKey);

    const id = `w-${e.orientation[0]}-${Math.round(mid.x * 100)}-${Math.round(mid.z * 100)}`;
    const forcedBearing = Boolean(opts?.extraLoadBearingIds?.has(id));
    const guard = checkWallDemolitionGuard(effectiveFp, { a: e.a, b: e.b }, {
      shelterRoomId: opts?.shelterRoomId,
      market: opts?.market ?? fp.market,
      forceLoadBearing: forcedBearing,
    });
    const isExterior = adjacentRooms.length < 2 || guard.classification.isExterior;
    const isLoadBearing = guard.isLoadBearing;

    const roomsForLabel = roomIds
      .map((rid) => fp.rooms.find((r) => r.id === rid))
      .filter((r): r is Room => Boolean(r));

    walls.push({
      id,
      a: { x: r3(e.a.x), z: r3(e.a.z) },
      b: { x: r3(e.b.x), z: r3(e.b.z) },
      mid,
      lengthM: r3(len),
      lengthMm: Math.round(len * 1000),
      orientation: e.orientation,
      moveAxis: e.moveAxis,
      coord: e.coord,
      spanMin: r3(e.spanMin),
      spanMax: r3(e.spanMax),
      roomIds,
      isExterior,
      isLoadBearing,
      structuralKind: guard.kind,
      thicknessMm: guard.classification.thicknessMm,
      loadBearingReason: isLoadBearing ? guard.reason : undefined,
      legalWarning: guard.legalWarning,
      canMerge: roomIds.length === 2 && !isLoadBearing,
      label: roomPairLabel(roomsForLabel),
    });
  }

  return walls;
}

/** Check if a simple polygon has self-intersecting non-adjacent edges. */
function hasSelfIntersection(poly: Pt[]): boolean {
  const n = poly.length;
  if (n < 4) return false;
  const ccw = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const segInter = (a: Pt, b: Pt, c: Pt, d: Pt) => {
    const o1 = ccw(a, b, c);
    const o2 = ccw(a, b, d);
    const o3 = ccw(c, d, a);
    const o4 = ccw(c, d, b);
    return o1 * o2 < -1e-6 && o3 * o4 < -1e-6;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segInter(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
    }
  }
  return false;
}

function estimateWallPaintAreaM2(fp: Floorplan, ceilingH = 2.6): number {
  let perim = 0;
  for (const r of fp.rooms) {
    for (let i = 0; i < r.polygon.length; i++) {
      const a = r.polygon[i];
      const b = r.polygon[(i + 1) % r.polygon.length];
      perim += Math.hypot(b.x - a.x, b.z - a.z);
    }
  }
  // Net paintable area ≈ 84% of gross perimeter × height (deducting door/window openings)
  return r1(perim * ceilingH * 0.84);
}

/** Compute area, tiling, paint & budget deltas before vs after a floorplan wall edit. */
export function computeWallEditImpact(beforeFp: Floorplan, afterFp: Floorplan, ceilingH = 2.6): WallEditImpact {
  const beforeTotalAreaM2 = r1(beforeFp.rooms.reduce((s, r) => s + polygonArea(r.polygon), 0));
  const afterTotalAreaM2 = r1(afterFp.rooms.reduce((s, r) => s + polygonArea(r.polygon), 0));
  const deltaAreaM2 = r1(afterTotalAreaM2 - beforeTotalAreaM2);

  const beforeWallPaintAreaM2 = estimateWallPaintAreaM2(beforeFp, ceilingH);
  const afterWallPaintAreaM2 = estimateWallPaintAreaM2(afterFp, ceilingH);
  const deltaWallPaintAreaM2 = r1(afterWallPaintAreaM2 - beforeWallPaintAreaM2);

  const beforeTilingAreaM2 = r1(beforeTotalAreaM2 * 1.05);
  const afterTilingAreaM2 = r1(afterTotalAreaM2 * 1.05);
  const deltaTilingAreaM2 = r1(afterTilingAreaM2 - beforeTilingAreaM2);

  const boxM2 = 1.44; // 600×600mm × 4 pcs
  const beforeTilingBoxes = Math.ceil(beforeTilingAreaM2 / boxM2);
  const afterTilingBoxes = Math.ceil(afterTilingAreaM2 / boxM2);
  const deltaTilingBoxes = afterTilingBoxes - beforeTilingBoxes;

  // Approximate renovation budget delta (flooring ~260 CNY/m² + paint ~58 CNY/m²)
  const estimatedCostDeltaCny = Math.round(deltaTilingAreaM2 * 260 + deltaWallPaintAreaM2 * 58);

  const beforeDims = new Map(getRoomDimensions(beforeFp).map((d) => [d.roomId, d]));
  const afterDims = new Map(getRoomDimensions(afterFp).map((d) => [d.roomId, d]));
  const allIds = [...new Set([...beforeDims.keys(), ...afterDims.keys()])];
  const roomDiffs: WallEditImpact["roomDiffs"] = [];
  for (const rid of allIds) {
    const b = beforeDims.get(rid);
    const a = afterDims.get(rid);
    const ba = b?.areaM2 ?? 0;
    const aa = a?.areaM2 ?? 0;
    if (Math.abs(aa - ba) >= 0.05 || !b || !a || b.widthMm !== a.widthMm || b.depthMm !== a.depthMm) {
      roomDiffs.push({
        roomId: rid,
        name: a?.name ?? b!.name,
        beforeAreaM2: ba,
        afterAreaM2: aa,
        deltaAreaM2: r1(aa - ba),
        beforeWidthMm: b?.widthMm,
        afterWidthMm: a?.widthMm,
        beforeDepthMm: b?.depthMm,
        afterDepthMm: a?.depthMm,
      });
    }
  }

  return {
    beforeTotalAreaM2,
    afterTotalAreaM2,
    deltaAreaM2,
    beforeRoomCount: beforeFp.rooms.length,
    afterRoomCount: afterFp.rooms.length,
    beforeWallPaintAreaM2,
    afterWallPaintAreaM2,
    deltaWallPaintAreaM2,
    beforeTilingAreaM2,
    afterTilingAreaM2,
    deltaTilingAreaM2,
    beforeTilingBoxes,
    afterTilingBoxes,
    deltaTilingBoxes,
    estimatedCostDeltaCny,
    roomDiffs,
  };
}

function roomsOverlapPairwise(rooms: Array<{ polygon: Pt[] }>): boolean {
  const inside = (p: Pt, poly: Pt[]) =>
    pointInPolygon(p, poly) &&
    poly.every((q, k) => distanceToEdge(p, q, poly[(k + 1) % poly.length]) > 0.025);
  const samples = (poly: Pt[]) =>
    poly.flatMap((p, k) => {
      const q = poly[(k + 1) % poly.length];
      return [p, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }];
    });
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const a = rooms[i].polygon;
      const b = rooms[j].polygon;
      if (samples(a).some((p) => inside(p, b)) || samples(b).some((p) => inside(p, a))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Push or pull an axis-aligned wall by `deltaM` (meters) along its normal axis.
 * Automatically shifts all collinear shared vertices across adjacent rooms so rooms stay 100% airtight,
 * shifts doors on the wall, and recomputes exact room areas & bounds.
 * When `correctionMode` is true (recognition correction on uploaded plans), exterior & misclassified shear walls
 * are unlocked while preserving non-overlap and minimum room span invariants.
 */
export function moveEditableWall(
  fp: Floorplan & { wallClues?: WallClue[] },
  wallId: string,
  deltaM: number,
  opts?: { minRoomSpanM?: number; shelterRoomId?: string; market?: string; correctionMode?: boolean },
): WallEditResult {
  const minSpan = opts?.minRoomSpanM ?? (opts?.correctionMode ? 0.65 : 1.0);
  if (!Number.isFinite(deltaM) || Math.abs(deltaM) < 0.005) {
    return { ok: true, floorplan: fp, impact: computeWallEditImpact(fp, fp) };
  }
  const walls = extractEditableWalls(fp, { shelterRoomId: opts?.shelterRoomId, market: opts?.market });
  const target = walls.find((w) => w.id === wallId);
  if (!target) {
    return {
      ok: false,
      error: "Wall not found.",
      errorI18n: tr("Wall not found.", "未找到该面墙体。", "未找到該面牆體。", "指定の壁が見つかりません。"),
    };
  }
  const blockInCurrentMode =
    target.isLoadBearing &&
    (!opts?.correctionMode || target.structuralKind === "shelter" || target.structuralKind === "counterweight");
  if (blockInCurrentMode) {
    const msg =
      target.legalWarning ??
      target.loadBearingReason ??
      tr(
        "Structural Safety Lock: Exterior, load-bearing, counterweight, and shelter walls cannot be shifted or demolished.",
        "承重安全锁拦截：外墙、承重剪力墙、配重墙及防空壕墙体严禁推拉位移或拆改！",
        "承重安全鎖攔截：外牆、承重剪力牆、配重牆及防空壕牆體嚴禁推拉位移或拆改！",
        "構造安全ロック：外壁・耐力壁・シェルター壁は移動・解体禁止です。",
      );
    return {
      ok: false,
      blocked: true,
      error: msg["zh-Hans"],
      errorI18n: msg,
    };
  }
  if (!target.moveAxis) {
    return {
      ok: false,
      error: "Only horizontal or vertical walls can be pushed/pulled.",
      errorI18n: tr(
        "Only horizontal or vertical walls support direct push/pull.",
        "仅支持水平或垂直墙体直接推拉改尺寸。",
        "僅支援水平或垂直牆體直接推拉改尺寸。",
        "水平または垂直の壁のみ直接スライド可能です。",
      ),
    };
  }

  const axis = target.moveAxis;
  const lineCoord = target.coord;

  // Collect all rooms that touch this collinear wall line within an overlapping span
  // Expand the coupled wall span across collinearly connected shared walls so T-junctions never tear open!
  let coupledMin = target.spanMin;
  let coupledMax = target.spanMax;
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const room of fp.rooms) {
      const poly = room.polygon;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const onLine =
          axis === "x"
            ? Math.abs(a.x - lineCoord) < EPS && Math.abs(b.x - lineCoord) < EPS
            : Math.abs(a.z - lineCoord) < EPS && Math.abs(b.z - lineCoord) < EPS;
        if (!onLine) continue;
        const s0 = axis === "x" ? Math.min(a.z, b.z) : Math.min(a.x, b.x);
        const s1 = axis === "x" ? Math.max(a.z, b.z) : Math.max(a.x, b.x);
        // Only couple edges that actually touch/overlap our active span
        if (s1 >= coupledMin - EPS && s0 <= coupledMax + EPS) {
          if (s0 < coupledMin - 1e-4) {
            coupledMin = s0;
            expanded = true;
          }
          if (s1 > coupledMax + 1e-4) {
            coupledMax = s1;
            expanded = true;
          }
        }
      }
    }
  }

  const nextRooms: Room[] = fp.rooms.map((room) => {
    const poly = room.polygon.map((pt) => {
      const onLine = axis === "x" ? Math.abs(pt.x - lineCoord) < EPS : Math.abs(pt.z - lineCoord) < EPS;
      const spanVal = axis === "x" ? pt.z : pt.x;
      if (onLine && spanVal >= coupledMin - EPS && spanVal <= coupledMax + EPS) {
        return axis === "x"
          ? { x: r3(pt.x + deltaM), z: pt.z }
          : { x: pt.x, z: r3(pt.z + deltaM) };
      }
      return { ...pt };
    });
    const cleaned = cleanPolygon(poly);
    const area = r1(polygonArea(cleaned));
    return { ...room, polygon: cleaned, area };
  });

  // Validate all rooms remain well-formed (>= minSpan, area >= 1.5 m² or 0.6 m² in correctionMode, no self-intersection, no overlap)
  const minAreaM2 = opts?.correctionMode ? 0.6 : 1.5;
  for (const r of nextRooms) {
    if (r.polygon.length < 3 || r.area < minAreaM2) {
      return {
        ok: false,
        error: `Room "${r.name["zh-Hans"]}" would become too small (< ${minAreaM2} m²).`,
        errorI18n: tr(
          `Room "${r.name.en}" would become too small (< ${minAreaM2} m²).`,
          `推拉过度：「${r.name["zh-Hans"]}」面积将小于 ${minAreaM2}㎡，已自动限位。`,
          `推拉過度：「${r.name["zh-Hant"]}」面積將小於 ${minAreaM2}㎡，已自動限位。`,
          `「${r.name.ja}」の面積が${minAreaM2}㎡未満になるため制限しました。`,
        ),
      };
    }
    const bb = roomBounds(r.polygon);
    if (bb.maxX - bb.minX < minSpan - 0.01 || bb.maxZ - bb.minZ < minSpan - 0.01) {
      return {
        ok: false,
        error: `Room "${r.name["zh-Hans"]}" width/depth cannot be smaller than ${Math.round(minSpan * 1000)}mm.`,
        errorI18n: tr(
          `Room "${r.name.en}" span cannot be smaller than ${Math.round(minSpan * 1000)}mm.`,
          `推拉过度：「${r.name["zh-Hans"]}」净宽/进深不能小于 ${Math.round(minSpan * 1000)}mm。`,
          `推拉過度：「${r.name["zh-Hant"]}」淨闊/進深不能小於 ${Math.round(minSpan * 1000)}mm。`,
          `「${r.name.ja}」の幅・奥行は${Math.round(minSpan * 1000)}mm以上必要です。`,
        ),
      };
    }
    if (hasSelfIntersection(r.polygon)) {
      return {
        ok: false,
        error: `Room "${r.name["zh-Hans"]}" geometry would self-intersect.`,
        errorI18n: tr(
          `Wall move causes "${r.name.en}" polygon to fold over itself.`,
          `该方向推拉会导致「${r.name["zh-Hans"]}」墙体交叉重叠，请减小移动幅度。`,
          `該方向推拉會導致「${r.name["zh-Hant"]}」牆體交叉重疊，請減小移動幅度。`,
          `壁の移動により「${r.name.ja}」の輪郭が交差します。`,
        ),
      };
    }
  }
  if (roomsOverlapPairwise(nextRooms)) {
    return {
      ok: false,
      error: "Wall move would cause adjacent rooms to overlap.",
      errorI18n: tr(
        "Wall move would overlap another room — reduce the offset or align the neighboring room first.",
        "该方向推拉会与其他房间重叠，请减小幅度或先调整相邻房间。",
        "該方向推拉會與其他房間重疊，請減小幅度或先調整相鄰房間。",
        "壁の移動により他の部屋と重なります。移動量を小さくしてください。",
      ),
    };
  }

  // Move any doors sitting on the shifted wall line so openings remain aligned
  const nextDoors: Door[] = fp.doors.map((d) => {
    const onLine = axis === "x" ? Math.abs(d.x - lineCoord) < 0.12 : Math.abs(d.z - lineCoord) < 0.12;
    const spanVal = axis === "x" ? d.z : d.x;
    if (onLine && spanVal >= coupledMin - 0.15 && spanVal <= coupledMax + 0.15) {
      return axis === "x" ? { ...d, x: r3(d.x + deltaM) } : { ...d, z: r3(d.z + deltaM) };
    }
    return { ...d };
  });

  const normalizedRooms = splitTJunctions(nextRooms).map((r) => ({
    ...r,
    area: r1(polygonArea(r.polygon)),
  }));
  const effectiveClues = getEffectiveWallClues(fp, { shelterRoomId: opts?.shelterRoomId });
  const nextFp: Floorplan = {
    ...fp,
    rooms: normalizedRooms,
    doors: nextDoors,
    bounds: boundsOf(normalizedRooms),
    ...(effectiveClues.length ? { wallClues: effectiveClues } : {}),
  };

  return {
    ok: true,
    floorplan: nextFp,
    impact: computeWallEditImpact(fp, nextFp),
  };
}

/**
 * Click a room's millimeter dimension label and type a target width/depth in mm
 * (e.g., set Master Bedroom width from 3600mm -> 3900mm).
 */
export function setRoomDimensionMm(
  fp: Floorplan & { wallClues?: WallClue[] },
  roomId: string,
  axis: "x" | "z",
  targetMm: number,
  opts?: { correctionMode?: boolean; shelterRoomId?: string; market?: string },
): WallEditResult {
  if (!Number.isFinite(targetMm) || targetMm < 1000 || targetMm > 20000) {
    return {
      ok: false,
      error: "Dimension must be between 1,000mm and 20,000mm.",
      errorI18n: tr(
        "Enter a dimension between 1,000mm and 20,000mm.",
        "请输入 1,000mm ~ 20,000mm 之间的有效尺寸。",
        "請輸入 1,000mm ~ 20,000mm 之間的有效尺寸。",
        "1,000mm〜20,000mmの間で入力してください。",
      ),
    };
  }
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!room) {
    return { ok: false, error: "Room not found." };
  }
  const bb = roomBounds(room.polygon);
  const currentM = axis === "x" ? bb.maxX - bb.minX : bb.maxZ - bb.minZ;
  const deltaM = r3(targetMm / 1000 - currentM);
  if (Math.abs(deltaM) < 0.005) {
    return { ok: true, floorplan: fp, impact: computeWallEditImpact(fp, fp) };
  }

  // Prefer non-load-bearing interior walls only; load-bearing/exterior walls remain locked
  const walls = extractEditableWalls(fp).filter((w) => w.moveAxis === axis && w.roomIds.includes(roomId));
  const maxCoord = axis === "x" ? bb.maxX : bb.maxZ;
  const minCoord = axis === "x" ? bb.minX : bb.minZ;
  const maxWall = walls.find((w) => Math.abs(w.coord - maxCoord) < EPS);
  const minWall = walls.find((w) => Math.abs(w.coord - minCoord) < EPS);

  const candidates: Array<{ wall: EditableWall; delta: number }> = [];
  if (maxWall && !maxWall.isLoadBearing) candidates.push({ wall: maxWall, delta: deltaM });
  if (minWall && !minWall.isLoadBearing) candidates.push({ wall: minWall, delta: -deltaM });
  if (maxWall && maxWall.isLoadBearing) candidates.push({ wall: maxWall, delta: deltaM });
  if (minWall && minWall.isLoadBearing) candidates.push({ wall: minWall, delta: -deltaM });

  let lastErr: WallEditResult = { ok: false, error: "No movable wall found for this room." };
  for (const cand of candidates) {
    const res = moveEditableWall(fp, cand.wall.id, cand.delta, opts);
    if (res.ok) return res;
    lastErr = res;
  }
  return lastErr;
}

/** Split polygon edges at any point from `extraPts` lying strictly on an edge. */
function splitPolygonAtPoints(poly: Pt[], extraPts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    out.push(a);
    if (len < 0.02) continue;
    const splits: Array<{ t: number; pt: Pt }> = [];
    for (const p of extraPts) {
      if (Math.hypot(p.x - a.x, p.z - a.z) < EPS || Math.hypot(p.x - b.x, p.z - b.z) < EPS) continue;
      if (distanceToEdge(p, a, b) < EPS) {
        const t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / (len * len);
        if (t > 0.01 && t < 0.99) {
          splits.push({ t, pt: { x: r3(a.x + dx * t), z: r3(a.z + dz * t) } });
        }
      }
    }
    splits.sort((u, v) => u.t - v.t);
    for (const s of splits) {
      const prev = out[out.length - 1];
      if (Math.hypot(s.pt.x - prev.x, s.pt.z - prev.z) > 0.015) out.push(s.pt);
    }
  }
  return out;
}

const ptKey = (p: Pt) => `${Math.round(p.x * 50)},${Math.round(p.z * 50)}`;

/** Compute the clean outer boundary union of two adjacent simple polygons sharing an edge. */
function unionAdjacentPolygons(polyA: Pt[], polyB: Pt[]): Pt[] | null {
  const aCCW = splitPolygonAtPoints(ensureCCW(polyA), polyB);
  const bCCW = splitPolygonAtPoints(ensureCCW(polyB), polyA);

  type DirEdge = { u: Pt; v: Pt; uk: string; vk: string; cancelled: boolean };
  const edges: DirEdge[] = [];
  const pushPoly = (poly: Pt[]) => {
    for (let i = 0; i < poly.length; i++) {
      const u = poly[i];
      const v = poly[(i + 1) % poly.length];
      if (Math.hypot(v.x - u.x, v.z - u.z) < 0.015) continue;
      edges.push({ u, v, uk: ptKey(u), vk: ptKey(v), cancelled: false });
    }
  };
  pushPoly(aCCW);
  pushPoly(bCCW);

  // Cancel opposing directed edges (the shared wall between room A and room B)
  let cancelledCount = 0;
  for (let i = 0; i < edges.length; i++) {
    if (edges[i].cancelled) continue;
    for (let j = i + 1; j < edges.length; j++) {
      if (edges[j].cancelled) continue;
      if (edges[i].uk === edges[j].vk && edges[i].vk === edges[j].uk) {
        edges[i].cancelled = true;
        edges[j].cancelled = true;
        cancelledCount += 2;
        break;
      }
    }
  }

  if (cancelledCount === 0) return null;

  const remaining = edges.filter((e) => !e.cancelled);
  if (remaining.length < 3) return null;

  // Chain remaining directed edges into a single closed loop
  const byStart = new Map<string, DirEdge[]>();
  for (const e of remaining) {
    const arr = byStart.get(e.uk) ?? [];
    arr.push(e);
    byStart.set(e.uk, arr);
  }

  const used = new Set<DirEdge>();
  const loop: Pt[] = [];
  let cur = remaining[0];
  used.add(cur);
  loop.push(cur.u);
  const startKey = cur.uk;

  for (let step = 0; step < remaining.length + 2; step++) {
    if (cur.vk === startKey) break;
    const candidates = (byStart.get(cur.vk) ?? []).filter((e) => !used.has(e));
    if (!candidates.length) return null;
    // If multiple outgoing edges exist at a pinch vertex, prefer turning right-most (outer boundary)
    const next = candidates[0];
    used.add(next);
    loop.push(next.u);
    cur = next;
  }

  if (cur.vk !== startKey) return null;
  const cleaned = cleanPolygon(loop);
  if (cleaned.length < 3) return null;

  // Sanity check: union area must equal sum of room A + room B within 5%
  const expected = polygonArea(polyA) + polygonArea(polyB);
  const actual = polygonArea(cleaned);
  if (Math.abs(actual - expected) > Math.max(0.4, expected * 0.06)) return null;
  return cleaned;
}

const ROOM_MERGE_PRIORITY: Partial<Record<RoomKind, number>> = {
  living: 100,
  dining: 80,
  bedroom: 70,
  kitchen: 60,
  study: 55,
  balcony: 20,
  other: 10,
};

/**
 * Knock down a non-load-bearing shared wall and merge its two adjacent rooms into a single open polygon.
 * Load-bearing / exterior walls are strictly rejected with Load-Bearing Safety Lock.
 */
export function mergeRoomsAcrossWall(
  fp: Floorplan & { wallClues?: WallClue[] },
  wallId: string,
  opts?: { extraLoadBearingIds?: ReadonlySet<string>; shelterRoomId?: string; market?: string; correctionMode?: boolean },
): WallEditResult {
  const walls = extractEditableWalls(fp, opts);
  const wall = walls.find((w) => w.id === wallId);
  if (!wall) {
    return {
      ok: false,
      error: "Shared wall not found.",
      errorI18n: tr("Shared wall not found.", "未找到对应隔墙。", "未找到對應隔牆。", "対象の壁が見つかりません。"),
    };
  }
  const blockMerge =
    wall.isLoadBearing &&
    (!opts?.correctionMode || wall.structuralKind === "shelter" || wall.structuralKind === "counterweight");
  if (blockMerge) {
    const msg =
      wall.legalWarning ??
      wall.loadBearingReason ??
      tr(
        "Load-Bearing Safety Lock: structural wall cannot be demolished!",
        "承重墙安全锁拦截：承重/外墙严禁拆改打通！",
        "承重牆安全鎖攔截：承重/外牆嚴禁拆改打通！",
        "耐力壁安全ロック：構造壁は解体できません。",
      );
    return {
      ok: false,
      blocked: true,
      error: msg["zh-Hans"],
      errorI18n: msg,
    };
  }
  if (wall.roomIds.length !== 2) {
    return {
      ok: false,
      error: "Select an interior wall shared by two rooms to merge.",
      errorI18n: tr(
        "Select an interior wall shared by two rooms to merge.",
        "请选择两间房之间的非承重共享墙进行打通合并。",
        "請選擇兩間房之間的非承重共享牆進行打通合併。",
        "2つの部屋に挟まれた非耐力壁を選択してください。",
      ),
    };
  }

  const rA = fp.rooms.find((r) => r.id === wall.roomIds[0]);
  const rB = fp.rooms.find((r) => r.id === wall.roomIds[1]);
  if (!rA || !rB) return { ok: false, error: "Adjacent rooms not found." };

  const mergedPoly = unionAdjacentPolygons(rA.polygon, rB.polygon);
  if (!mergedPoly) {
    return {
      ok: false,
      error: "Could not merge these two room polygons cleanly.",
      errorI18n: tr(
        "Could not merge these two room polygons cleanly.",
        "这两个房间共享边不连续，暂无法直接打通合并。",
        "這兩個房間共享邊不連續，暫無法直接打通合併。",
        "これら2部屋の輪郭を統合できませんでした。",
      ),
    };
  }

  const pA = (ROOM_MERGE_PRIORITY[rA.kind] ?? 30) * 100 + rA.area;
  const pB = (ROOM_MERGE_PRIORITY[rB.kind] ?? 30) * 100 + rB.area;
  const primary = pA >= pB ? rA : rB;
  const secondary = primary === rA ? rB : rA;

  const mergedRoom: Room = {
    id: primary.id,
    kind: primary.kind,
    name: {
      en: `${primary.name.en} + ${secondary.name.en}`,
      "zh-Hans": `${primary.name["zh-Hans"]}·${secondary.name["zh-Hans"]}打通`,
      "zh-Hant": `${primary.name["zh-Hant"]}·${secondary.name["zh-Hant"]}打通`,
      ja: `${primary.name.ja}＋${secondary.name.ja}`,
    },
    polygon: mergedPoly,
    area: r1(polygonArea(mergedPoly)),
  };

  const nextRoomsRaw = fp.rooms.flatMap((r) => {
    if (r.id === primary.id) return [mergedRoom];
    if (r.id === secondary.id) return [];
    return [r];
  });

  // Remove any door located on the demolished wall between rA and rB
  const nextDoors = fp.doors.filter((d) => distanceToEdge(d, wall.a, wall.b) > 0.18);

  const normalizedRooms = splitTJunctions(nextRoomsRaw).map((r) => ({
    ...r,
    area: r1(polygonArea(r.polygon)),
  }));

  const effectiveClues = getEffectiveWallClues(fp, { shelterRoomId: opts?.shelterRoomId });
  const nextFp: Floorplan = {
    ...fp,
    rooms: normalizedRooms,
    doors: nextDoors,
    bounds: boundsOf(normalizedRooms),
    ...(effectiveClues.length ? { wallClues: effectiveClues } : {}),
  };

  return {
    ok: true,
    floorplan: nextFp,
    impact: computeWallEditImpact(fp, nextFp),
  };
}

/** Sutherland-Hodgman half-plane clip for axis-aligned split line. */
function clipHalfPlane(poly: Pt[], axis: "x" | "z", coord: number, keepLower: boolean): Pt[] {
  const inside = (p: Pt) => (keepLower ? (axis === "x" ? p.x <= coord + 1e-6 : p.z <= coord + 1e-6) : (axis === "x" ? p.x >= coord - 1e-6 : p.z >= coord - 1e-6));
  const intersect = (a: Pt, b: Pt): Pt => {
    const va = axis === "x" ? a.x : a.z;
    const vb = axis === "x" ? b.x : b.z;
    const t = Math.abs(vb - va) < 1e-9 ? 0.5 : (coord - va) / (vb - va);
    return {
      x: axis === "x" ? r3(coord) : r3(a.x + (b.x - a.x) * t),
      z: axis === "z" ? r3(coord) : r3(a.z + (b.z - a.z) * t),
    };
  };

  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const s = poly[i];
    const e = poly[(i + 1) % poly.length];
    const sIn = inside(s);
    const eIn = inside(e);
    if (sIn && eIn) {
      out.push(e);
    } else if (sIn && !eIn) {
      out.push(intersect(s, e));
    } else if (!sIn && eIn) {
      out.push(intersect(s, e), e);
    }
  }
  return cleanPolygon(out);
}

/**
 * Split a room into two rooms by inserting a new interior partition wall along `axis` at `splitCoord`.
 * Automatically creates a doorway on the new partition wall and recomputes areas & bounds.
 */
export function splitRoomWithWall(
  fp: Floorplan,
  roomId: string,
  axis: "x" | "z",
  splitCoord: number,
  opts?: { newKind?: RoomKind; newLabel?: string },
): WallEditResult {
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!room) {
    return { ok: false, error: "Room not found." };
  }
  const bb = roomBounds(room.polygon);
  const loBound = axis === "x" ? bb.minX : bb.minZ;
  const hiBound = axis === "x" ? bb.maxX : bb.maxZ;
  if (splitCoord <= loBound + 0.95 || splitCoord >= hiBound - 0.95) {
    return {
      ok: false,
      error: "Split wall must leave at least 1,000mm width on both sides.",
      errorI18n: tr(
        "Split wall must leave at least 1,000mm width on both sides.",
        "新增隔墙两侧均须至少保留 1,000mm 净宽。",
        "新增隔牆兩側均須至少保留 1,000mm 淨闊。",
        "新設間仕切り壁の両側に1,000mm以上の幅が必要です。",
      ),
    };
  }

  const lowerPoly = clipHalfPlane(room.polygon, axis, splitCoord, true);
  const upperPoly = clipHalfPlane(room.polygon, axis, splitCoord, false);
  const lowerArea = r1(polygonArea(lowerPoly));
  const upperArea = r1(polygonArea(upperPoly));

  if (lowerPoly.length < 3 || upperPoly.length < 3 || lowerArea < 2.0 || upperArea < 2.0) {
    return {
      ok: false,
      error: "Both split rooms must be at least 2.0 m².",
      errorI18n: tr(
        "Both split rooms must be at least 2.0 m².",
        "拆分后的两间房面积均须不小于 2.0㎡。",
        "拆分後的兩間房面積均須不小於 2.0㎡。",
        "分割後の各部屋は2.0㎡以上必要です。",
      ),
    };
  }

  const newKind: RoomKind = opts?.newKind ?? "study";
  const existingIds = new Set(fp.rooms.map((r) => r.id));
  let suffix = 1;
  while (existingIds.has(`${room.id}_part${suffix}`)) suffix++;
  const newRoomId = `${room.id}_part${suffix}`;
  const newRoomName = opts?.newLabel?.trim()
    ? buildRoomLabelName(newKind, opts.newLabel, fp.rooms.length + 1)
    : defaultRoomName(newKind, fp.rooms.length + 1);

  // Keep original room id on the larger half
  const keepLowerAsOriginal = lowerArea >= upperArea;
  const originalUpdated: Room = {
    ...room,
    polygon: keepLowerAsOriginal ? lowerPoly : upperPoly,
    area: keepLowerAsOriginal ? lowerArea : upperArea,
  };
  const addedRoom: Room = {
    id: newRoomId,
    kind: newKind,
    name: newRoomName,
    polygon: keepLowerAsOriginal ? upperPoly : lowerPoly,
    area: keepLowerAsOriginal ? upperArea : lowerArea,
  };

  // Place a connecting doorway at the midpoint of the new partition wall
  const splitSpanPts = (keepLowerAsOriginal ? upperPoly : lowerPoly).filter((p) =>
    axis === "x" ? Math.abs(p.x - splitCoord) < EPS : Math.abs(p.z - splitCoord) < EPS,
  );
  const nextDoors = [...fp.doors];
  if (splitSpanPts.length >= 2) {
    const vals = splitSpanPts.map((p) => (axis === "x" ? p.z : p.x)).sort((a, b) => a - b);
    const midSpan = r3((vals[0] + vals[vals.length - 1]) / 2);
    const doorPt: Pt = axis === "x" ? { x: r3(splitCoord), z: midSpan } : { x: midSpan, z: r3(splitCoord) };
    nextDoors.push({
      id: `d-split-${Date.now().toString(36)}`,
      x: doorPt.x,
      z: doorPt.z,
      rad: axis === "x" ? Math.PI / 2 : 0,
    });
  }

  const nextRoomsRaw = fp.rooms.flatMap((r) => (r.id === room.id ? [originalUpdated, addedRoom] : [r]));
  const normalizedRooms = splitTJunctions(nextRoomsRaw).map((r) => ({
    ...r,
    area: r1(polygonArea(r.polygon)),
  }));

  const effectiveClues = getEffectiveWallClues(fp);
  const nextFp: Floorplan = {
    ...fp,
    rooms: normalizedRooms,
    doors: nextDoors,
    bounds: boundsOf(normalizedRooms),
    ...(effectiveClues.length ? { wallClues: effectiveClues } : {}),
  };

  return {
    ok: true,
    floorplan: nextFp,
    impact: computeWallEditImpact(fp, nextFp),
  };
}

/**
 * Drag a single room edge in pre-import / correction mode while automatically coupling collinear shared walls
 * across adjacent rooms so shared boundaries stay airtight without causing overlap errors or tearing gaps.
 */
export function dragRoomEdgeCoupled(
  fp: Floorplan & { wallClues?: WallClue[] },
  roomId: string,
  axis: "x" | "z",
  origVal: number,
  nextVal: number,
  edgeMin: number,
  edgeMax: number,
): WallEditResult {
  const deltaM = r3(nextVal - origVal);
  if (!Number.isFinite(deltaM) || Math.abs(deltaM) < 0.02) {
    return { ok: true, floorplan: fp, impact: computeWallEditImpact(fp, fp) };
  }
  const tol = 0.06;
  let coupledMin = Math.min(edgeMin, edgeMax);
  let coupledMax = Math.max(edgeMin, edgeMax);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const room of fp.rooms) {
      const poly = room.polygon;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const onLine =
          axis === "x"
            ? Math.abs(a.x - origVal) < tol && Math.abs(b.x - origVal) < tol
            : Math.abs(a.z - origVal) < tol && Math.abs(b.z - origVal) < tol;
        if (!onLine) continue;
        const s0 = axis === "x" ? Math.min(a.z, b.z) : Math.min(a.x, b.x);
        const s1 = axis === "x" ? Math.max(a.z, b.z) : Math.max(a.x, b.x);
        if (s1 >= coupledMin - tol && s0 <= coupledMax + tol) {
          if (s0 < coupledMin - 1e-4) {
            coupledMin = s0;
            expanded = true;
          }
          if (s1 > coupledMax + 1e-4) {
            coupledMax = s1;
            expanded = true;
          }
        }
      }
    }
  }

  const shiftSpan = (rooms: Room[], coord: number, target: number, sMin: number, sMax: number): Room[] =>
    rooms.map((room) => {
      const poly = room.polygon.map((pt) => {
        const onLine = axis === "x" ? Math.abs(pt.x - coord) < tol : Math.abs(pt.z - coord) < tol;
        const spanVal = axis === "x" ? pt.z : pt.x;
        if (onLine && spanVal >= sMin - tol && spanVal <= sMax + tol) {
          return axis === "x" ? { x: r3(target), z: pt.z } : { x: pt.x, z: r3(target) };
        }
        return { ...pt };
      });
      const cleaned = cleanPolygon(poly);
      return { ...room, polygon: cleaned, area: r1(polygonArea(cleaned)) };
    });

  let nextRooms: Room[] = shiftSpan(fp.rooms, origVal, nextVal, coupledMin, coupledMax);

  // Defense-in-depth for legacy persisted CV floorplans that still retain a thin physical wall gap (0.06m..0.42m):
  // if shifting the dragged face overlaps a neighbor sitting across a legacy wall gap, shift that opposing wall face too.
  if (roomsOverlapPairwise(nextRooms)) {
    const legacyWallLines: Array<{ coord: number; sMin: number; sMax: number }> = [];
    for (const room of fp.rooms) {
      if (room.id === roomId) continue;
      const poly = room.polygon;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const aligned =
          axis === "x"
            ? Math.abs(a.x - b.x) < tol && Math.abs(b.z - a.z) >= 0.25
            : Math.abs(a.z - b.z) < tol && Math.abs(b.x - a.x) >= 0.25;
        if (!aligned) continue;
        const c = axis === "x" ? (a.x + b.x) / 2 : (a.z + b.z) / 2;
        const signedGap = c - origVal;
        const inDragDir = deltaM > 0 ? signedGap > tol && signedGap <= 0.42 : signedGap < -tol && signedGap >= -0.42;
        if (!inDragDir) continue;
        const s0 = axis === "x" ? Math.min(a.z, b.z) : Math.min(a.x, b.x);
        const s1 = axis === "x" ? Math.max(a.z, b.z) : Math.max(a.x, b.x);
        const ov = Math.min(coupledMax, s1) - Math.max(coupledMin, s0);
        if (ov >= 0.25) {
          const existing = legacyWallLines.find((l) => Math.abs(l.coord - c) < tol);
          if (existing) {
            existing.sMin = Math.min(existing.sMin, s0);
            existing.sMax = Math.max(existing.sMax, s1);
          } else {
            legacyWallLines.push({ coord: c, sMin: s0, sMax: s1 });
          }
        }
      }
    }
    if (legacyWallLines.length > 0) {
      let coupledLegacy = nextRooms;
      for (const line of legacyWallLines) {
        coupledLegacy = shiftSpan(coupledLegacy, line.coord, r3(line.coord + deltaM), line.sMin, line.sMax);
      }
      if (!roomsOverlapPairwise(coupledLegacy)) {
        nextRooms = coupledLegacy;
      }
    }
  }

  // Verify the moved room and all coupled rooms stay valid & non-overlapping
  if (!nextRooms.some((r) => r.id === roomId)) {
    return { ok: false, error: "Room not found." };
  }
  for (const r of nextRooms) {
    const bb = roomBounds(r.polygon);
    if (
      r.polygon.length < 3 ||
      r.area < 0.5 ||
      bb.maxX - bb.minX < 0.5 ||
      bb.maxZ - bb.minZ < 0.5 ||
      hasSelfIntersection(r.polygon)
    ) {
      return {
        ok: false,
        error: "Edge drag would collapse or fold a room.",
        errorI18n: tr(
          "Edge drag would make a room too narrow or self-intersect.",
          "拖边幅度过大，会导致相邻房间过窄或交叉，已自动拦截。",
          "拖邊幅度過大，會導致相鄰房間過窄或交叉，已自動攔截。",
          "辺の移動により部屋が狭すぎるか交差してしまいます。",
        ),
      };
    }
  }
  if (roomsOverlapPairwise(nextRooms)) {
    return {
      ok: false,
      error: "Edge drag would cause rooms to overlap.",
      errorI18n: tr(
        "Edge drag overlaps another room — adjust the neighboring wall first.",
        "拖动后会与其他房间重叠，请先调整相邻房间边界。",
        "拖動後會與其他房間重疊，請先調整相鄰房間邊界。",
        "他の部屋と重なります。隣接する壁を先に調整してください。",
      ),
    };
  }

  const nextDoors: Door[] = fp.doors.map((d) => {
    const onLine = axis === "x" ? Math.abs(d.x - origVal) < 0.14 : Math.abs(d.z - origVal) < 0.14;
    const spanVal = axis === "x" ? d.z : d.x;
    if (onLine && spanVal >= coupledMin - 0.15 && spanVal <= coupledMax + 0.15) {
      return axis === "x" ? { ...d, x: r3(nextVal) } : { ...d, z: r3(nextVal) };
    }
    return { ...d };
  });

  const normalizedRooms = splitTJunctions(nextRooms).map((r) => ({
    ...r,
    area: r1(polygonArea(r.polygon)),
  }));
  const nextFp: Floorplan = {
    ...fp,
    rooms: normalizedRooms,
    doors: nextDoors,
    bounds: boundsOf(normalizedRooms),
  };
  return { ok: true, floorplan: nextFp, impact: computeWallEditImpact(fp, nextFp) };
}

/** Rename a room in recognition correction mode. */
export function renameCorrectionRoom(
  fp: Floorplan & { wallClues?: WallClue[] },
  roomId: string,
  nextLabel: string,
): WallEditResult {
  const cleaned = nextLabel.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 50);
  if (!cleaned) return { ok: false, error: "Room name cannot be empty." };
  if (!fp.rooms.some((r) => r.id === roomId)) return { ok: false, error: "Room not found." };
  const nextRooms = fp.rooms.map((r) =>
    r.id === roomId
      ? {
          ...r,
          importLabel: cleaned,
          name: { en: cleaned, "zh-Hans": cleaned, "zh-Hant": cleaned, ja: cleaned },
        }
      : r,
  );
  const nextFp: Floorplan = { ...fp, rooms: nextRooms };
  return { ok: true, floorplan: nextFp, impact: computeWallEditImpact(fp, nextFp) };
}

/** Change a room's functional kind in recognition correction mode. */
export function changeCorrectionRoomKind(
  fp: Floorplan & { wallClues?: WallClue[] },
  roomId: string,
  nextKind: RoomKind,
): WallEditResult {
  if (!ROOM_KINDS.includes(nextKind)) return { ok: false, error: "Invalid room kind." };
  if (!fp.rooms.some((r) => r.id === roomId)) return { ok: false, error: "Room not found." };
  const nextRooms = fp.rooms.map((r, idx) =>
    r.id === roomId
      ? {
          ...r,
          kind: nextKind,
          ...(r.importLabel ? {} : { name: defaultRoomName(nextKind, idx + 1) }),
        }
      : r,
  );
  const nextFp: Floorplan = { ...fp, rooms: nextRooms };
  return { ok: true, floorplan: nextFp, impact: computeWallEditImpact(fp, nextFp) };
}

/** Delete a hallucinated room in recognition correction mode (keeps at least 1 room). */
export function deleteCorrectionRoom(
  fp: Floorplan & { wallClues?: WallClue[] },
  roomId: string,
): WallEditResult {
  if (fp.rooms.length <= 1) {
    return {
      ok: false,
      error: "At least one room must remain.",
      errorI18n: tr("At least one room must remain.", "至少保留 1 个房间。", "至少保留 1 個房間。", "最低1部屋は残す必要があります。"),
    };
  }
  const remaining = fp.rooms.filter((r) => r.id !== roomId);
  if (remaining.length === fp.rooms.length) return { ok: false, error: "Room not found." };
  const normalizedRooms = splitTJunctions(remaining).map((r) => ({ ...r, area: r1(polygonArea(r.polygon)) }));
  const nextDoors = fp.doors.filter((d) =>
    normalizedRooms.some((r) =>
      r.polygon.some((a, i) => distanceToEdge(d, a, r.polygon[(i + 1) % r.polygon.length]) < 0.35),
    ),
  );
  const nextFp: Floorplan = { ...fp, rooms: normalizedRooms, doors: nextDoors, bounds: boundsOf(normalizedRooms) };
  return { ok: true, floorplan: nextFp, impact: computeWallEditImpact(fp, nextFp) };
}

/** Add a rectangular room in recognition correction mode (rejects overlaps & tiny slivers). */
export function addCorrectionRoom(
  fp: Floorplan & { wallClues?: WallClue[] },
  spec: { kind: RoomKind; label?: string; x1: number; z1: number; x2: number; z2: number },
): WallEditResult {
  if (fp.rooms.length >= 36) return { ok: false, error: "Maximum 36 rooms supported." };
  const x1 = r3(Math.min(spec.x1, spec.x2));
  const x2 = r3(Math.max(spec.x1, spec.x2));
  const z1 = r3(Math.min(spec.z1, spec.z2));
  const z2 = r3(Math.max(spec.z1, spec.z2));
  if (x2 - x1 < 0.6 || z2 - z1 < 0.6 || (x2 - x1) * (z2 - z1) < 0.6) {
    return {
      ok: false,
      error: "New room must be at least 0.6m × 0.6m.",
      errorI18n: tr("New room must be at least 0.6m × 0.6m.", "新增房间尺寸不能小于 0.6m × 0.6m。", "新增房間尺寸不能小於 0.6m × 0.6m。", "新しい部屋は 0.6m × 0.6m 以上必要です。"),
    };
  }
  const poly: Pt[] = [
    { x: x1, z: z1 },
    { x: x2, z: z1 },
    { x: x2, z: z2 },
    { x: x1, z: z2 },
  ];
  const existingIds = new Set(fp.rooms.map((r) => r.id));
  let idx = fp.rooms.length + 1;
  while (existingIds.has(`room-${idx}`)) idx++;
  const newRoom: Room = {
    id: `room-${idx}`,
    kind: ROOM_KINDS.includes(spec.kind) ? spec.kind : "other",
    name: spec.label?.trim() ? buildRoomLabelName(spec.kind, spec.label, idx) : defaultRoomName(spec.kind, idx),
    ...(spec.label?.trim() ? { importLabel: spec.label.trim().slice(0, 50) } : {}),
    polygon: poly,
    area: r1(polygonArea(poly)),
  };
  const nextRoomsRaw = [...fp.rooms, newRoom];
  if (roomsOverlapPairwise(nextRoomsRaw)) {
    return {
      ok: false,
      error: "New room overlaps an existing room.",
      errorI18n: tr(
        "New room overlaps an existing room — draw in an open area.",
        "新框与已有房间重叠，请在空白区域补画，或先删除误识房间。",
        "新框與已有房間重疊，請在空白區域補畫，或先刪除誤識房間。",
        "既存の部屋と重なっています。空きスペースに描いてください。",
      ),
    };
  }
  const normalizedRooms = splitTJunctions(nextRoomsRaw).map((r) => ({ ...r, area: r1(polygonArea(r.polygon)) }));
  const nextFp: Floorplan = { ...fp, rooms: normalizedRooms, bounds: boundsOf(normalizedRooms) };
  return { ok: true, floorplan: nextFp, impact: computeWallEditImpact(fp, nextFp) };
}

/** Convert an edited Floorplan into a valid ImportedFloorplan payload for PATCH /api/designs/[id]. */
export function toManualImportedFloorplan(
  fp: Floorplan & {
    wallClues?: WallClue[];
    format?: ImportedFloorplan["format"];
    recognition?: ImportedFloorplan["recognition"];
  },
): ImportedFloorplan {
  const rooms = splitTJunctions(fp.rooms).map((r) => ({
    ...r,
    area: r1(polygonArea(r.polygon)),
  }));
  const wallClues = getEffectiveWallClues(fp);
  return {
    id: fp.id.startsWith("custom-") ? fp.id : `custom-${fp.id}`,
    name: fp.name,
    blurb: fp.blurb,
    market: fp.market,
    source: fp.source || "Free Wall Editor",
    rooms,
    doors: fp.doors.map((d) => ({ ...d, x: r3(d.x), z: r3(d.z) })),
    bounds: boundsOf(rooms),
    format: fp.format ?? "dxf",
    wallClues,
    recognition: {
      ...(fp.recognition ?? {}),
      engine: "manual",
      confidence: "high",
    },
  };
}

/**
 * Strict server-side validator for `wallEditFloorplan` PATCH payloads.
 * Enforces identical coordinate, area, self-intersection & non-overlap invariants as `validateImportedPlan`,
 * while preserving stable room IDs (`living`, `master`, etc.) and i18n room names so `surfaceFinishes`,
 * `tiling`, `placements`, and `cabinets` remain cleanly linked.
 */
export function validateWallEditedPlan(
  input: unknown,
  opts?: { checkOverlap?: boolean },
): ImportedFloorplan {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Invalid wall-edited floor plan.");
  }
  const raw = input as Record<string, unknown>;
  if (!Array.isArray(raw.rooms) || raw.rooms.length === 0 || raw.rooms.length > 36) {
    throw new Error("Floor plan must have between 1 and 36 rooms.");
  }
  const seenIds = new Set<string>();
  const rooms: Room[] = raw.rooms.map((entry, idx) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("Invalid room entry.");
    }
    const r = entry as Record<string, unknown>;
    if (!Array.isArray(r.polygon) || r.polygon.length < 3 || r.polygon.length > 100) {
      throw new Error("Invalid room polygon.");
    }
    const polygon: Pt[] = r.polygon.map((p) => {
      if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error("Invalid point.");
      const pt = p as Record<string, unknown>;
      const x = Number(pt.x);
      const z = Number(pt.z);
      if (!Number.isFinite(x) || !Number.isFinite(z) || Math.max(Math.abs(x), Math.abs(z)) > 90) {
        throw new Error("Invalid room coordinates.");
      }
      return { x: r3(x), z: r3(z) };
    });
    const cleaned = cleanPolygon(polygon);
    const area = r1(polygonArea(cleaned));
    if (cleaned.length < 3 || area < 0.8 || area > 1000 || hasSelfIntersection(cleaned)) {
      throw new Error("Room outline is invalid or self-intersects.");
    }
    const rawId = typeof r.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(r.id) ? r.id : `room-${idx + 1}`;
    const id = seenIds.has(rawId) ? `${rawId}-${idx + 1}` : rawId;
    seenIds.add(id);
    const kind = (typeof r.kind === "string" ? r.kind : "other") as RoomKind;
    const rawName = r.name && typeof r.name === "object" && !Array.isArray(r.name) ? (r.name as Record<string, unknown>) : null;
    const fallback = defaultRoomName(kind, idx + 1);
    const name: I18n = {
      en: typeof rawName?.en === "string" && rawName.en.trim() ? rawName.en.trim().slice(0, 60) : fallback.en,
      "zh-Hans":
        typeof rawName?.["zh-Hans"] === "string" && rawName["zh-Hans"].trim()
          ? rawName["zh-Hans"].trim().slice(0, 60)
          : fallback["zh-Hans"],
      "zh-Hant":
        typeof rawName?.["zh-Hant"] === "string" && rawName["zh-Hant"].trim()
          ? rawName["zh-Hant"].trim().slice(0, 60)
          : fallback["zh-Hant"],
      ja: typeof rawName?.ja === "string" && rawName.ja.trim() ? rawName.ja.trim().slice(0, 60) : fallback.ja,
    };
    const importLabel =
      typeof r.importLabel === "string" && r.importLabel.trim()
        ? r.importLabel.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 55)
        : undefined;
    return { id, kind, name, polygon: cleaned, area, ...(importLabel ? { importLabel } : {}) };
  });

  if (opts?.checkOverlap && roomsOverlapPairwise(rooms)) {
    throw new Error("Room outlines overlap. Adjust boundaries before saving.");
  }

  const normalizedRooms = splitTJunctions(rooms).map((r) => ({
    ...r,
    area: r1(polygonArea(r.polygon)),
  }));
  const bounds = boundsOf(normalizedRooms);
  if (Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) > 60) {
    throw new Error("Floor plan exceeds 60m maximum span.");
  }

  const doors: Door[] = (Array.isArray(raw.doors) ? raw.doors : []).slice(0, 72).flatMap((d, i) => {
    if (!d || typeof d !== "object" || Array.isArray(d)) return [];
    const obj = d as Record<string, unknown>;
    const x = Number(obj.x);
    const z = Number(obj.z);
    const rad = Number(obj.rad ?? 0);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return [];
    const pt = { x: r3(x), z: r3(z) };
    const nearEdge = normalizedRooms.some((room) =>
      room.polygon.some((a, k) => distanceToEdge(pt, a, room.polygon[(k + 1) % room.polygon.length]) < 0.35),
    );
    if (!nearEdge) return [];
    return [{ id: typeof obj.id === "string" ? obj.id.slice(0, 32) : `door-${i + 1}`, x: pt.x, z: pt.z, rad: Number.isFinite(rad) ? rad : 0 }];
  });

  const wallClues: WallClue[] = (Array.isArray(raw.wallClues) ? raw.wallClues : []).slice(0, 140).flatMap((c) => {
    if (!c || typeof c !== "object" || Array.isArray(c)) return [];
    const obj = c as Record<string, unknown>;
    if (!isValidWallClueReason(obj.reason)) return [];
    const a = obj.a as Record<string, unknown> | undefined;
    const b = obj.b as Record<string, unknown> | undefined;
    const ax = Number(a?.x), az = Number(a?.z), bx = Number(b?.x), bz = Number(b?.z);
    if (![ax, az, bx, bz].every(Number.isFinite)) return [];
    return [{ a: { x: r3(ax), z: r3(az) }, b: { x: r3(bx), z: r3(bz) }, reason: obj.reason }];
  });

  const rawFmt = typeof raw.format === "string" ? raw.format : "dxf";
  const format: ImportedFloorplan["format"] =
    rawFmt === "png" || rawFmt === "jpg" || rawFmt === "webp" || rawFmt === "dxf" || rawFmt === "dwg" || rawFmt === "pdf"
      ? rawFmt
      : "dxf";

  const rawPlanName = raw.name && typeof raw.name === "object" && !Array.isArray(raw.name) ? (raw.name as Record<string, unknown>) : null;
  const planName: I18n = {
    en: typeof rawPlanName?.en === "string" ? rawPlanName.en.slice(0, 80) : "Custom Edited Floor Plan",
    "zh-Hans": typeof rawPlanName?.["zh-Hans"] === "string" ? rawPlanName["zh-Hans"].slice(0, 80) : "自由改墙自定义户型",
    "zh-Hant": typeof rawPlanName?.["zh-Hant"] === "string" ? rawPlanName["zh-Hant"].slice(0, 80) : "自由改牆自定義戶型",
    ja: typeof rawPlanName?.ja === "string" ? rawPlanName.ja.slice(0, 80) : "カスタム編集間取り",
  };
  const planBlurb: I18n = tr(
    "Custom wall dimensions & room layout",
    "已自由调整墙体尺寸/空间格局",
    "已自由調整牆體尺寸/空間格局",
    "壁寸法・間取りをカスタム編集済み",
  );
  const planId = typeof raw.id === "string" && /^[a-zA-Z0-9_-]{2,48}$/.test(raw.id) ? raw.id : "custom-edited";

  return {
    id: planId,
    name: planName,
    blurb: planBlurb,
    source: "wall-edit",
    format,
    rooms: normalizedRooms,
    doors,
    bounds,
    wallClues,
    recognition: { engine: "manual", confidence: "high" },
  };
}
