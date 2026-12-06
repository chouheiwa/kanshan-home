// Item #168 (Kujiale Tier 1): 3D/2D Laser Distance Measure Ruler + Real-Time 4-Way Clearance Engine
// Pure deterministic TypeScript geometry (zero Three.js dependency, shared by Scene3D, UI, and tests).
import type { CabinetSettings, CabinetSpec } from "./cabinet/types";
import { CABINET_KIND_LABEL } from "./cabinet/presets";
import { tr } from "./electric/labels";
import { getEffectivePlacementSize } from "./furnitureSizing";
import { pointInPolygon } from "./layout";
import type { CatalogItem, Floorplan, I18n, Lang, Placement, Pt, Room } from "./types";

/** Ergonomic minimum walkway clearance (mm): below 550mm triggers amber/red warning. */
export const ERGONOMIC_PASSAGE_MIN_MM = 550;
/** Severe squeeze / blocked clearance threshold (mm): below 350mm triggers red alert. */
export const ERGONOMIC_PASSAGE_DANGER_MM = 350;

export type SnapTargetKind =
  | "wall_corner"
  | "door_edge"
  | "wall_mid"
  | "furniture_corner"
  | "wall_edge";

export type SnapTarget = {
  x: number;
  z: number;
  kind: SnapTargetKind;
  label?: string;
};

export type SnapResult = {
  x: number;
  z: number;
  snapped: boolean;
  kind?: SnapTargetKind;
  label?: string;
  distanceM: number;
};

export type LaserMeasureLine = {
  id: string;
  a: Pt;
  b: Pt;
  distanceM: number;
  distanceMm: number;
  dxM: number;
  dzM: number;
  dxMm: number;
  dzMm: number;
  angleRad: number;
  mid: Pt;
  labelPrimary: string;
  labelDelta: string;
};

export type ClearanceDirection = "front" | "back" | "left" | "right";
export type ClearanceTargetKind = "wall" | "furniture" | "cabinet";
export type ClearanceStatus = "ok" | "warn" | "danger";

export type FourWayClearanceRay = {
  side: ClearanceDirection;
  start: Pt;
  end: Pt;
  clearanceM: number;
  clearanceMm: number;
  targetKind: ClearanceTargetKind;
  targetName: I18n;
  status: ClearanceStatus;
  /** True when clearance < 550mm and not an intentional wall-aligned back flush (< 100mm). */
  isWalkwayAlert: boolean;
  label: I18n;
};

export type FourWayClearanceResult = {
  targetId: string;
  targetType: "furniture" | "cabinet";
  targetName: I18n;
  center: Pt;
  size: { w: number; d: number; h: number };
  rotDeg: number;
  rays: FourWayClearanceRay[];
  hasWalkwayAlert: boolean;
  minPassageMm: number;
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function formatMm(mm: number): string {
  return Math.round(mm).toLocaleString("en-US");
}

/** Build a formatted laser measurement record with Euclidean distance + ΔX/ΔZ components. */
export function computeLaserMeasurement(a: Pt, b: Pt, id = `m-${Date.now().toString(36)}`): LaserMeasureLine {
  const dxM = r3(b.x - a.x);
  const dzM = r3(b.z - a.z);
  const distanceM = r3(Math.hypot(dxM, dzM));
  const distanceMm = Math.round(distanceM * 1000);
  const dxMm = Math.round(Math.abs(dxM) * 1000);
  const dzMm = Math.round(Math.abs(dzM) * 1000);
  const angleRad = Math.atan2(dzM, dxM);
  const mid = { x: r3((a.x + b.x) / 2), z: r3((a.z + b.z) / 2) };
  const labelPrimary = `${formatMm(distanceMm)} mm · ${distanceM.toFixed(2)} m`;
  const labelDelta = `ΔX ${formatMm(dxMm)}mm · ΔZ ${formatMm(dzMm)}mm`;
  return {
    id,
    a: { x: r3(a.x), z: r3(a.z) },
    b: { x: r3(b.x), z: r3(b.z) },
    distanceM,
    distanceMm,
    dxM,
    dzM,
    dxMm,
    dzMm,
    angleRad,
    mid,
    labelPrimary,
    labelDelta,
  };
}

/** Oriented 2D rectangle corners matching Scene3D (local +X = w, local +Z = d, rot around Y in degrees). */
function obbCorners(cx: number, cz: number, w: number, d: number, rotDeg: number): [Pt, Pt, Pt, Pt] {
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const ux = c;
  const uz = -s;
  const fx = s;
  const fz = c;
  const hw = w / 2;
  const hd = d / 2;
  return [
    { x: cx - ux * hw - fx * hd, z: cz - uz * hw - fz * hd },
    { x: cx + ux * hw - fx * hd, z: cz + uz * hw - fz * hd },
    { x: cx + ux * hw + fx * hd, z: cz + uz * hw + fz * hd },
    { x: cx - ux * hw + fx * hd, z: cz - uz * hw + fz * hd },
  ];
}

/** Collect all magnetic snap targets (wall corners, wall midpoints, door edges, furniture/cabinet corners). */
export function collectSnapTargets(
  fp: Floorplan,
  placements: Placement[],
  catalog: Map<string, CatalogItem>,
  cabinets?: CabinetSettings,
): SnapTarget[] {
  const out: SnapTarget[] = [];
  const seen = new Set<string>();
  const add = (x: number, z: number, kind: SnapTargetKind, label?: string) => {
    const rx = r3(x);
    const rz = r3(z);
    const k = `${kind}:${rx.toFixed(2)},${rz.toFixed(2)}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ x: rx, z: rz, kind, label });
  };

  // 1. Wall corners & wall midpoints
  for (const room of fp.rooms) {
    const poly = room.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      add(a.x, a.z, "wall_corner", "墙角");
      add((a.x + b.x) / 2, (a.z + b.z) / 2, "wall_mid", "墙中线");
    }
  }

  // 2. Door centers & jamb edges (standard 0.9m door opening => ±0.45m)
  for (const door of fp.doors) {
    const dx = Math.cos(door.rad) * 0.45;
    const dz = Math.sin(door.rad) * 0.45;
    add(door.x - dx, door.z - dz, "door_edge", "门洞边缘");
    add(door.x + dx, door.z + dz, "door_edge", "门洞边缘");
    add(door.x, door.z, "door_edge", "门洞中心");
  }

  // 3. Furniture corners (exclude rugs)
  for (const p of placements) {
    const item = catalog.get(p.itemId);
    if (!item || item.shape === "rug") continue;
    const sz = getEffectivePlacementSize(p, item);
    for (const corner of obbCorners(p.x, p.z, sz.w, sz.d, p.rot)) {
      add(corner.x, corner.z, "furniture_corner", "家具角点");
    }
  }

  // 4. Custom cabinet corners
  for (const cab of cabinets?.items ?? []) {
    if (!cab.worldPos) continue;
    const w = cab.widthMm / 1000;
    const d = cab.depthMm / 1000;
    for (const corner of obbCorners(cab.worldPos.x, cab.worldPos.z, w, d, cab.worldPos.rot)) {
      add(corner.x, corner.z, "furniture_corner", "柜体角点");
    }
  }

  return out;
}

const SNAP_PRIORITY: Record<SnapTargetKind, number> = {
  wall_corner: 0,
  door_edge: 1,
  furniture_corner: 2,
  wall_mid: 3,
  wall_edge: 4,
};

function projectToSegment(p: Pt, a: Pt, b: Pt): { pt: Pt; dist: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-9) return { pt: a, dist: Math.hypot(p.x - a.x, p.z - a.z) };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  const pt = { x: a.x + dx * t, z: a.z + dz * t };
  return { pt, dist: Math.hypot(p.x - pt.x, p.z - pt.z) };
}

/**
 * Snap a world point (x, z) to the highest-priority magnetic target within `radiusM`,
 * falling back to wall edge projection, or returning the raw point when outside snap radius.
 */
export function findSnapPoint(
  raw: Pt,
  fp: Floorplan,
  targets: readonly SnapTarget[],
  radiusM = 0.24,
): SnapResult {
  let best: SnapTarget | null = null;
  let bestScore = Infinity;
  let bestDist = Infinity;

  for (const t of targets) {
    const d = Math.hypot(raw.x - t.x, raw.z - t.z);
    if (d > radiusM) continue;
    // Slight priority bias so corners win over nearby midpoints
    const score = d + SNAP_PRIORITY[t.kind] * 0.025;
    if (score < bestScore) {
      bestScore = score;
      bestDist = d;
      best = t;
    }
  }

  if (best) {
    return {
      x: best.x,
      z: best.z,
      snapped: true,
      kind: best.kind,
      label: best.label,
      distanceM: r3(bestDist),
    };
  }

  // Fallback: snap to closest wall centerline/edge if within 65% of radius
  let edgePt: Pt | null = null;
  let edgeDist = radiusM * 0.68;
  for (const room of fp.rooms) {
    const poly = room.polygon;
    for (let i = 0; i < poly.length; i++) {
      const proj = projectToSegment(raw, poly[i], poly[(i + 1) % poly.length]);
      if (proj.dist < edgeDist) {
        edgeDist = proj.dist;
        edgePt = proj.pt;
      }
    }
  }
  if (edgePt) {
    return {
      x: r3(edgePt.x),
      z: r3(edgePt.z),
      snapped: true,
      kind: "wall_edge",
      label: "墙面中心线",
      distanceM: r3(edgeDist),
    };
  }

  return {
    x: r3(raw.x),
    z: r3(raw.z),
    snapped: false,
    distanceM: 0,
  };
}

/** Ray (origin + t*dir, t >= 0) vs segment (a -> b) intersection distance t, or null. */
function raySegmentIntersect(origin: Pt, dir: Pt, a: Pt, b: Pt): number | null {
  const sx = b.x - a.x;
  const sz = b.z - a.z;
  const denom = dir.x * sz - dir.z * sx;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = a.x - origin.x;
  const qpz = a.z - origin.z;
  const t = (qpx * sz - qpz * sx) / denom;
  const u = (qpx * dir.z - qpz * dir.x) / denom;
  if (t >= -0.015 && u >= -0.005 && u <= 1.005) {
    return Math.max(0, t);
  }
  return null;
}

const WALL_SIDE_LABEL: Record<ClearanceDirection, I18n> = {
  front: tr("front wall", "前墙", "前牆", "前壁"),
  back: tr("back wall", "后墙", "後牆", "後ろ壁"),
  left: tr("left wall", "左侧墙", "左側牆", "左壁"),
  right: tr("right wall", "右侧墙", "右側牆", "右壁"),
};

/** Short readable furniture name (strip long brand/material modifiers so 3D pills stay crisp). */
function shortObstacleName(name: I18n): I18n {
  const shorten = (s: string, maxLen: number) => {
    const clean = s.split(/[·•(（/]/)[0].trim();
    return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
  };
  return {
    en: shorten(name.en, 14),
    "zh-Hans": shorten(name["zh-Hans"], 6),
    "zh-Hant": shorten(name["zh-Hant"], 6),
    ja: shorten(name.ja, 7),
  };
}

function buildClearanceLabel(
  side: ClearanceDirection,
  targetKind: ClearanceTargetKind,
  targetName: I18n,
  clearanceMm: number,
): I18n {
  const mmStr = `${Math.round(clearanceMm)}mm`;
  const who = targetKind === "wall" ? WALL_SIDE_LABEL[side] : targetName;
  return {
    en: `${who.en} ${mmStr}`,
    "zh-Hans": `距${who["zh-Hans"]} ${mmStr}`,
    "zh-Hant": `距${who["zh-Hant"]} ${mmStr}`,
    ja: `${who.ja}まで ${mmStr}`,
  };
}

function findHostRoom(pt: Pt, rooms: Room[], preferredRoomId?: string): Room | undefined {
  if (preferredRoomId) {
    const pref = rooms.find((r) => r.id === preferredRoomId);
    if (pref && pointInPolygon(pt, pref.polygon)) return pref;
  }
  return rooms.find((r) => pointInPolygon(pt, r.polygon)) ?? rooms.find((r) => r.id === preferredRoomId) ?? rooms[0];
}

/**
 * Compute Kujiale-style real-time 4-way clearance laser lines from a selected/dragged
 * furniture piece or custom cabinet to the nearest walls and adjacent furniture/cabinets.
 */
export function computeFourWayClearance(opts: {
  fp: Floorplan;
  placements: Placement[];
  catalog: Map<string, CatalogItem>;
  cabinets?: CabinetSettings;
  selectedPlacement?: Placement | null;
  selectedCabinet?: CabinetSpec | null;
  livePos?: { x: number; z: number } | null;
}): FourWayClearanceResult | null {
  const { fp, placements, catalog, cabinets, selectedPlacement, selectedCabinet, livePos } = opts;

  let targetId = "";
  let targetType: "furniture" | "cabinet" = "furniture";
  let targetName: I18n = tr("Furniture", "家具", "傢俬", "家具");
  let cx = 0;
  let cz = 0;
  let w = 1;
  let d = 1;
  let h = 0.8;
  let rotDeg = 0;
  let roomId: string | undefined;
  let wallAligned = false;

  if (selectedPlacement) {
    const item = catalog.get(selectedPlacement.itemId);
    if (!item || item.shape === "rug") return null;
    const eff = getEffectivePlacementSize(selectedPlacement, item);
    targetId = selectedPlacement.uid;
    targetType = "furniture";
    targetName = shortObstacleName(item.name);
    cx = livePos?.x ?? selectedPlacement.x;
    cz = livePos?.z ?? selectedPlacement.z;
    w = eff.w;
    d = eff.d;
    h = eff.h;
    rotDeg = selectedPlacement.rot;
    roomId = selectedPlacement.roomId;
    wallAligned = item.wallAligned;
  } else if (selectedCabinet?.worldPos) {
    targetId = selectedCabinet.id;
    targetType = "cabinet";
    targetName = CABINET_KIND_LABEL[selectedCabinet.kind] ?? tr("Cabinet", "定制柜", "訂製櫃", "造作収納");
    cx = livePos?.x ?? selectedCabinet.worldPos.x;
    cz = livePos?.z ?? selectedCabinet.worldPos.z;
    w = selectedCabinet.widthMm / 1000;
    d = selectedCabinet.depthMm / 1000;
    h = selectedCabinet.heightMm / 1000;
    rotDeg = selectedCabinet.worldPos.rot;
    roomId = selectedCabinet.roomId;
    wallAligned = true;
  } else {
    return null;
  }

  const hostRoom = findHostRoom({ x: cx, z: cz }, fp.rooms, roomId);
  if (!hostRoom) return null;

  type SegObstacle = {
    a: Pt;
    b: Pt;
    kind: ClearanceTargetKind;
    name: I18n;
  };
  const obstacles: SegObstacle[] = [];

  // 1. Host room walls (always include host room polygon; also include other room walls if open/merged)
  const wallRooms = hostRoom ? [hostRoom] : fp.rooms;
  for (const room of wallRooms) {
    const poly = room.polygon;
    for (let i = 0; i < poly.length; i++) {
      obstacles.push({
        a: poly[i],
        b: poly[(i + 1) % poly.length],
        kind: "wall",
        name: tr("wall", "墙面", "牆面", "壁"),
      });
    }
  }

  // 2. Other furniture in the same room (or within 6m)
  for (const p of placements) {
    if (targetType === "furniture" && p.uid === targetId) continue;
    const it = catalog.get(p.itemId);
    if (!it || it.shape === "rug") continue;
    if (Math.hypot(p.x - cx, p.z - cz) > 8) continue;
    const eff = getEffectivePlacementSize(p, it);
    const corners = obbCorners(p.x, p.z, eff.w, eff.d, p.rot);
    const label = shortObstacleName(it.name);
    for (let i = 0; i < 4; i++) {
      obstacles.push({
        a: corners[i],
        b: corners[(i + 1) % 4],
        kind: "furniture",
        name: label,
      });
    }
  }

  // 3. Other custom cabinets
  for (const cab of cabinets?.items ?? []) {
    if (targetType === "cabinet" && cab.id === targetId) continue;
    if (!cab.worldPos) continue;
    if (Math.hypot(cab.worldPos.x - cx, cab.worldPos.z - cz) > 8) continue;
    const corners = obbCorners(cab.worldPos.x, cab.worldPos.z, cab.widthMm / 1000, cab.depthMm / 1000, cab.worldPos.rot);
    const label = CABINET_KIND_LABEL[cab.kind] ?? tr("Cabinet", "定制柜", "訂製櫃", "造作収納");
    for (let i = 0; i < 4; i++) {
      obstacles.push({
        a: corners[i],
        b: corners[(i + 1) % 4],
        kind: "cabinet",
        name: label,
      });
    }
  }

  const rad = (rotDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uz = -Math.sin(rad);
  const fx = Math.sin(rad);
  const fz = Math.cos(rad);

  const sideSpecs: Array<{
    side: ClearanceDirection;
    dir: Pt;
    tangent: Pt;
    outDist: number;
    halfSpan: number;
  }> = [
    { side: "front", dir: { x: fx, z: fz }, tangent: { x: ux, z: uz }, outDist: d / 2, halfSpan: w / 2 },
    { side: "back", dir: { x: -fx, z: -fz }, tangent: { x: ux, z: uz }, outDist: d / 2, halfSpan: w / 2 },
    { side: "left", dir: { x: -ux, z: -uz }, tangent: { x: fx, z: fz }, outDist: w / 2, halfSpan: d / 2 },
    { side: "right", dir: { x: ux, z: uz }, tangent: { x: fx, z: fz }, outDist: w / 2, halfSpan: d / 2 },
  ];

  const rays: FourWayClearanceRay[] = [];
  let hasWalkwayAlert = false;
  let minPassageMm = Infinity;

  for (const spec of sideSpecs) {
    const faceMid: Pt = {
      x: cx + spec.dir.x * spec.outDist,
      z: cz + spec.dir.z * spec.outDist,
    };
    // Cast 3 parallel probes across the face to accurately detect narrow obstacles (e.g. coffee table legs/edges)
    const sampleOffsets = [0, -spec.halfSpan * 0.65, spec.halfSpan * 0.65];
    let bestT = Infinity;
    let bestKind: ClearanceTargetKind = "wall";
    let bestName: I18n = WALL_SIDE_LABEL[spec.side];

    for (const off of sampleOffsets) {
      const origin: Pt = {
        x: faceMid.x + spec.tangent.x * off,
        z: faceMid.z + spec.tangent.z * off,
      };
      for (const ob of obstacles) {
        const t = raySegmentIntersect(origin, spec.dir, ob.a, ob.b);
        if (t !== null && t < bestT) {
          bestT = t;
          bestKind = ob.kind;
          bestName = ob.kind === "wall" ? WALL_SIDE_LABEL[spec.side] : ob.name;
        }
      }
    }

    if (!Number.isFinite(bestT)) {
      bestT = 0;
    }
    // Cap visual display length to 8m so rays never shoot into infinity on malformed polygons
    const clampedT = Math.min(8, Math.max(0, bestT));
    const clearanceM = r3(clampedT);
    const clearanceMm = Math.round(clearanceM * 1000);
    const end: Pt = {
      x: r3(faceMid.x + spec.dir.x * clampedT),
      z: r3(faceMid.z + spec.dir.z * clampedT),
    };

    // Wall-aligned furniture (sofa/bed/cabinet) flush with back wall (<=120mm) is intentional, not a walkway violation
    const isIntentionalWallBack = wallAligned && spec.side === "back" && bestKind === "wall" && clearanceMm <= 120;
    const isWalkwayAlert = !isIntentionalWallBack && clearanceMm < ERGONOMIC_PASSAGE_MIN_MM;
    let status: ClearanceStatus = "ok";
    if (isWalkwayAlert) {
      status = clearanceMm < ERGONOMIC_PASSAGE_DANGER_MM ? "danger" : "warn";
      hasWalkwayAlert = true;
    }
    if (!isIntentionalWallBack) {
      minPassageMm = Math.min(minPassageMm, clearanceMm);
    }

    rays.push({
      side: spec.side,
      start: { x: r3(faceMid.x), z: r3(faceMid.z) },
      end,
      clearanceM,
      clearanceMm,
      targetKind: bestKind,
      targetName: bestName,
      status,
      isWalkwayAlert,
      label: buildClearanceLabel(spec.side, bestKind, bestName, clearanceMm),
    });
  }

  return {
    targetId,
    targetType,
    targetName,
    center: { x: r3(cx), z: r3(cz) },
    size: { w: r3(w), d: r3(d), h: r3(h) },
    rotDeg,
    rays,
    hasWalkwayAlert,
    minPassageMm: Number.isFinite(minPassageMm) ? minPassageMm : 0,
  };
}

export function formatClearanceSummary(res: FourWayClearanceResult, lang: Lang): string {
  return res.rays.map((r) => r.label[lang]).join(" · ");
}
