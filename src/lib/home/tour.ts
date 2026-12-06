// Stage 7: Deterministic multi-room 720° hotspot panorama tour graph generator & spherical viewport projection.
// 100% clean-room pure TypeScript; zero server/designId coupling (strictly share-token safe).
import { findItem } from "./catalog";
import { sanitizeNeutralI18n, sanitizeNeutralLabel } from "./elevations";
import { tr } from "./electric/labels";
import { roomInterior } from "./geometry";
import type { CabinetSettings } from "./cabinet/types";
import { BOARD_MATERIAL_LABEL, CABINET_KIND_LABEL, DOOR_STYLE_LABEL } from "./cabinet/presets";
import { findSurfaceMaterial, wallSurfaceKey, type SurfaceFinishesState } from "./surfaceBrush";
import type { ThemeMetadata } from "./themes/types";
import type { TilingSettings } from "./tiling/types";
import type { CatalogItem, Finishes, Floorplan, I18n, Placement, Pt, Room } from "./types";
import { doorsOf, wallIndex } from "./walls";

export type TourLightingMode = "day" | "evening";

export type TourHotspot = {
  id: string;
  doorId: string;
  fromRoomId: string;
  toRoomId: string;
  toRoomName: I18n;
  doorAt: Pt;
  /** Compass azimuth in degrees from viewpoint center toward doorway (0 = -Z/North, 90 = +X/East, 180 = +Z/South, 270 = -X/West). */
  azimuthDeg: number;
  /** Slight downward pitch in degrees toward the doorway threshold. */
  pitchDeg: number;
  /** Horizontal distance in metres from room viewpoint to doorway. */
  distanceM: number;
  /** Initial viewing yaw in degrees upon entering target room (looking into the room interior). */
  arrivalYawDeg: number;
};

export type TourNode = {
  roomId: string;
  roomName: I18n;
  kind: Room["kind"];
  areaM2: number;
  center: Pt;
  eyeHeightM: number;
  defaultYawDeg: number;
  hotspots: TourHotspot[];
};

export type TourEdge = {
  fromRoomId: string;
  toRoomId: string;
  doorId: string;
  doorAt: Pt;
};

export type TourGraph = {
  startRoomId: string;
  nodes: TourNode[];
  nodeById: Record<string, TourNode>;
  edges: TourEdge[];
  connectedComponents: string[][];
  allReachable: boolean;
};

export type ProjectedHotspot = {
  visible: boolean;
  /** Horizontal viewport coordinate in percent (0..100). */
  xPct: number;
  /** Vertical viewport coordinate in percent (0..100). */
  yPct: number;
  /** Signed shortest horizontal angle difference in degrees (-180..180). */
  angleDiffDeg: number;
};

export type TourLightingPalette = {
  mode: TourLightingMode;
  skyTop: string;
  skyBottom: string;
  ceilingTint: string;
  wallAmbient: number;
  floorAmbient: number;
  warmOverlay: string;
  lampGlowAlpha: number;
  colorTempK: number;
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Normalize any angle in degrees to [0, 360). */
export function normDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Signed shortest angular difference (a - b) in (-180, 180]. */
export function shortestAngleDelta(targetDeg: number, currentDeg: number): number {
  let d = (targetDeg - currentDeg) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** Compass azimuth in degrees from `from` toward `to` (0° = -Z/up, 90° = +X/right, 180° = +Z/down, 270° = -X/left). */
export function azimuthBetween(from: Pt, to: Pt): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (Math.hypot(dx, dz) < 1e-6) return 0;
  return r1(normDeg((Math.atan2(dx, -dz) * 180) / Math.PI));
}

/**
 * Deterministically build the multi-room 720° panorama tour graph from a Floorplan:
 * - Each room interior center becomes a tour viewpoint node.
 * - Each shared interior doorway becomes a pair of directional teleport hotspots with exact azimuth & arrival heading.
 * - Adjacent multi-point sliding doors between the same room pair are merged cleanly into one doorway hotspot.
 */
export function buildTourGraph(
  fp: Floorplan,
  opts: { placements?: Placement[]; eyeHeightM?: number } = {},
): TourGraph {
  const eyeHeightM = opts.eyeHeightM ?? 1.62;
  const idx = wallIndex(fp);
  const roomById = new Map<string, Room>(fp.rooms.map((r) => [r.id, r]));
  const centerById = new Map<string, Pt>(fp.rooms.map((r) => [r.id, roomInterior(r.polygon)]));

  const edges: TourEdge[] = [];
  const edgeDedup = new Set<string>();
  const nodes: TourNode[] = [];
  const nodeById: Record<string, TourNode> = {};

  for (const room of fp.rooms) {
    const center = centerById.get(room.id)!;
    // Group interior doors by target room so multi-point sliding doors merge into one hotspot
    const byTarget = new Map<string, { doorIds: string[]; pts: Pt[] }>();

    for (const d of doorsOf(fp, idx, room.id)) {
      const otherRoomId = d.other?.roomId;
      if (!otherRoomId || otherRoomId === room.id || !roomById.has(otherRoomId)) continue;
      let bucket = byTarget.get(otherRoomId);
      if (!bucket) {
        bucket = { doorIds: [], pts: [] };
        byTarget.set(otherRoomId, bucket);
      }
      bucket.doorIds.push(d.doorId);
      bucket.pts.push(d.at);
    }

    const hotspots: TourHotspot[] = [];
    for (const [toRoomId, group] of byTarget) {
      const targetRoom = roomById.get(toRoomId)!;
      const targetCenter = centerById.get(toRoomId)!;
      const doorAt: Pt = {
        x: r2(group.pts.reduce((s, p) => s + p.x, 0) / group.pts.length),
        z: r2(group.pts.reduce((s, p) => s + p.z, 0) / group.pts.length),
      };
      const distanceM = r2(Math.hypot(doorAt.x - center.x, doorAt.z - center.z));
      const az = azimuthBetween(center, doorAt);
      const pitchDeg = r1((-Math.atan2(eyeHeightM * 0.45, Math.max(0.6, distanceM)) * 180) / Math.PI);
      const arrivalYawDeg = azimuthBetween(doorAt, targetCenter);
      const primaryDoorId = [...group.doorIds].sort()[0];

      hotspots.push({
        id: `hs-${room.id}-to-${toRoomId}`,
        doorId: primaryDoorId,
        fromRoomId: room.id,
        toRoomId,
        toRoomName: targetRoom.name,
        doorAt,
        azimuthDeg: az,
        pitchDeg,
        distanceM,
        arrivalYawDeg,
      });

      const edgeKey = [room.id, toRoomId].sort().join("<->");
      if (!edgeDedup.has(edgeKey)) {
        edgeDedup.add(edgeKey);
        edges.push({ fromRoomId: room.id, toRoomId, doorId: primaryDoorId, doorAt });
      }
    }

    hotspots.sort((a, b) => a.azimuthDeg - b.azimuthDeg || a.toRoomId.localeCompare(b.toRoomId));

    // Default yaw faces the room's furniture cluster if present, otherwise faces the first doorway or North
    const roomItems = (opts.placements ?? []).filter((p) => p.roomId === room.id);
    let defaultYawDeg = 0;
    if (roomItems.length) {
      const fx = roomItems.reduce((s, p) => s + p.x, 0) / roomItems.length;
      const fz = roomItems.reduce((s, p) => s + p.z, 0) / roomItems.length;
      if (Math.hypot(fx - center.x, fz - center.z) > 0.15) {
        defaultYawDeg = azimuthBetween(center, { x: fx, z: fz });
      }
    } else if (hotspots.length) {
      defaultYawDeg = hotspots[0].azimuthDeg;
    }

    const node: TourNode = {
      roomId: room.id,
      roomName: room.name,
      kind: room.kind,
      areaM2: room.area,
      center,
      eyeHeightM,
      defaultYawDeg,
      hotspots,
    };
    nodes.push(node);
    nodeById[room.id] = node;
  }

  // Fallback for open-plan / balcony rooms with shared wall edges but no explicit door marker:
  // add mutual adjacent-room hotspots so every room is reachable via glowing floor rings!
  const roomsById = new Map(fp.rooms.map((r) => [r.id, r]));
  for (const node of nodes) {
    if (node.hotspots.length > 0 || nodes.length <= 1) continue;
    const myRoom = roomsById.get(node.roomId);
    if (!myRoom) continue;
    let nearest: TourNode | null = null;
    let bestD = Infinity;
    for (const other of nodes) {
      if (other.roomId === node.roomId) continue;
      const d = Math.hypot(other.center.x - node.center.x, other.center.z - node.center.z);
      if (d < bestD) {
        bestD = d;
        nearest = other;
      }
    }
    if (nearest) {
      const midPt: Pt = {
        x: r2((node.center.x + nearest.center.x) / 2),
        z: r2((node.center.z + nearest.center.z) / 2),
      };
      const addLink = (from: TourNode, to: TourNode) => {
        if (from.hotspots.some((h) => h.toRoomId === to.roomId)) return;
        const distM = r2(Math.hypot(midPt.x - from.center.x, midPt.z - from.center.z));
        from.hotspots.push({
          id: `hs-${from.roomId}-to-${to.roomId}`,
          doorId: `open-${from.roomId}-${to.roomId}`,
          fromRoomId: from.roomId,
          toRoomId: to.roomId,
          toRoomName: to.roomName,
          doorAt: midPt,
          azimuthDeg: azimuthBetween(from.center, midPt),
          pitchDeg: r1((-Math.atan2(eyeHeightM * 0.48, Math.max(0.6, distM)) * 180) / Math.PI),
          distanceM: distM,
          arrivalYawDeg: azimuthBetween(midPt, to.center),
        });
      };
      addLink(node, nearest);
      addLink(nearest, node);
      const edgeKey = [node.roomId, nearest.roomId].sort().join("<->");
      if (!edgeDedup.has(edgeKey)) {
        edgeDedup.add(edgeKey);
        edges.push({ fromRoomId: node.roomId, toRoomId: nearest.roomId, doorId: `open-${node.roomId}-${nearest.roomId}`, doorAt: midPt });
      }
    }
  }

  // BFS connected components for reachability verification
  const visited = new Set<string>();
  const connectedComponents: string[][] = [];
  for (const node of nodes) {
    if (visited.has(node.roomId)) continue;
    const comp: string[] = [];
    const queue = [node.roomId];
    visited.add(node.roomId);
    while (queue.length) {
      const curId = queue.shift()!;
      comp.push(curId);
      const curNode = nodeById[curId];
      if (!curNode) continue;
      for (const hs of curNode.hotspots) {
        if (!visited.has(hs.toRoomId)) {
          visited.add(hs.toRoomId);
          queue.push(hs.toRoomId);
        }
      }
    }
    connectedComponents.push(comp);
  }

  const startRoom = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  return {
    startRoomId: startRoom?.id ?? "",
    nodes,
    nodeById,
    edges,
    connectedComponents,
    allReachable: connectedComponents.length <= 1,
  };
}

/**
 * Project a doorway hotspot (azimuth, pitch) into 2D screen percentages given camera yaw, pitch, and horizontal FOV.
 */
export function projectHotspotToViewport(
  hotspotAzimuthDeg: number,
  hotspotPitchDeg: number,
  yawDeg: number,
  pitchDeg: number,
  fovDeg = 78,
): ProjectedHotspot {
  const dYaw = shortestAngleDelta(hotspotAzimuthDeg, yawDeg);
  const dPitch = hotspotPitchDeg - pitchDeg;
  const halfH = Math.max(20, Math.min(60, fovDeg / 2));
  const halfV = halfH * 0.68;

  if (Math.abs(dYaw) > halfH * 0.96 || Math.abs(dPitch) > halfV * 1.15) {
    return { visible: false, xPct: 50, yPct: 50, angleDiffDeg: r1(dYaw) };
  }

  const dYawRad = (dYaw * Math.PI) / 180;
  const dPitchRad = (dPitch * Math.PI) / 180;
  const tanH = Math.tan((halfH * Math.PI) / 180);
  const tanV = Math.tan((halfV * Math.PI) / 180);

  const xPct = r1(50 + (Math.tan(dYawRad) / tanH) * 50);
  const yPct = r1(50 - (Math.tan(dPitchRad) / tanV) * 50);

  return {
    visible: xPct >= 4 && xPct <= 96 && yPct >= 8 && yPct <= 92,
    xPct,
    yPct,
    angleDiffDeg: r1(dYaw),
  };
}

/** Deterministic daylight vs evening preview lighting palette, respecting optional theme color temperature. */
export function getTourLightingPalette(
  mode: TourLightingMode,
  themeMeta?: ThemeMetadata,
): TourLightingPalette {
  const cct = themeMeta?.colorTempK ?? 3200;
  if (mode === "evening") {
    const isAmber = cct <= 3000;
    return {
      mode: "evening",
      skyTop: "#131b2e",
      skyBottom: "#2a3552",
      ceilingTint: isAmber ? "#f2dec4" : "#ece7dc",
      wallAmbient: 0.72,
      floorAmbient: 0.68,
      warmOverlay: isAmber ? "rgba(255, 194, 118, 0.14)" : "rgba(255, 224, 178, 0.10)",
      lampGlowAlpha: 0.55,
      colorTempK: cct,
    };
  }
  return {
    mode: "day",
    skyTop: "#8ec5eb",
    skyBottom: "#e9f3fa",
    ceilingTint: "#fbfaf7",
    wallAmbient: 1.0,
    floorAmbient: 1.0,
    warmOverlay: "rgba(255, 250, 240, 0.03)",
    lampGlowAlpha: 0.08,
    colorTempK: 5200,
  };
}

// ---------- Item #170: 720° Tour Material & Budget Annotation Cards (100% Brand-Neutral) ----------

export type TourMaterialAnnotation = {
  id: string;
  roomId: string;
  category: "floor" | "wall" | "cabinet" | "furniture";
  title: I18n;
  spec: I18n;
  badge: I18n;
  swatchHex: string;
  pos: { x: number; y: number; z: number };
  azimuthDeg: number;
  pitchDeg: number;
};

/**
 * Deterministically build floating material & budget annotation pins for a room in 720° panoramic view.
 * Strictly brand-neutral and share-token safe.
 */
export function buildRoomMaterialAnnotations(opts: {
  fp: Floorplan;
  roomId: string;
  placements?: Placement[];
  catalog?: CatalogItem[] | Map<string, CatalogItem>;
  finishes?: Finishes;
  surfaceFinishes?: SurfaceFinishesState;
  tiling?: TilingSettings;
  cabinets?: CabinetSettings;
  eyeHeightM?: number;
}): TourMaterialAnnotation[] {
  const { fp, roomId, placements = [], finishes, surfaceFinishes, tiling, cabinets } = opts;
  const eyeY = opts.eyeHeightM ?? 1.62;
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!room) return [];

  const catalogMap = opts.catalog
    ? opts.catalog instanceof Map
      ? opts.catalog
      : new Map(opts.catalog.map((c) => [c.id, c]))
    : null;
  const lookup = (id: string) => catalogMap?.get(id) ?? findItem(id);

  const center = roomInterior(room.polygon);
  const out: TourMaterialAnnotation[] = [];

  const toAngles = (pos: { x: number; y: number; z: number }) => {
    const horiz = Math.max(0.35, Math.hypot(pos.x - center.x, pos.z - center.z));
    const az = azimuthBetween(center, { x: pos.x, z: pos.z });
    const pitch = r1((Math.atan2(pos.y - eyeY, horiz) * 180) / Math.PI);
    return { azimuthDeg: az, pitchDeg: pitch };
  };

  // 1. Floor material annotation (surfaceFinishes -> tiling -> default floor)
  const floorMatId = surfaceFinishes?.floors?.[room.id];
  const floorSpec = findSurfaceMaterial(floorMatId);
  const floorPinPos = { x: r2(center.x + 0.65), y: 0.12, z: r2(center.z + 0.55) };
  if (floorSpec) {
    const ang = toAngles(floorPinPos);
    const wastePct = Math.round(floorSpec.wastagePct * 100);
    out.push({
      id: `ann-floor-${room.id}`,
      roomId: room.id,
      category: "floor",
      title: sanitizeNeutralI18n(floorSpec.name),
      spec: tr(
        `Wastage ${wastePct}% · Ref ¥${floorSpec.unitPriceCnyM2}/m²`,
        `损耗 ${wastePct}% · 参考 ¥${floorSpec.unitPriceCnyM2}/㎡`,
        `損耗 ${wastePct}% · 參考 ¥${floorSpec.unitPriceCnyM2}/㎡`,
        `ロス率 ${wastePct}%・参考 ¥${floorSpec.unitPriceCnyM2}/㎡`,
      ),
      badge: tr("Floor Finish", "地面主材", "地面主材", "床仕上"),
      swatchHex: floorSpec.swatchHex,
      pos: floorPinPos,
      ...ang,
    });
  } else {
    const roomTile = tiling?.rooms?.[room.id];
    const floorKind = finishes?.floor ?? "oak";
    const fTitle = roomTile
      ? tr(
          `${roomTile.tileW}×${roomTile.tileH}mm Tile / Plank`,
          `${roomTile.tileW}×${roomTile.tileH}mm 地面铺贴`,
          `${roomTile.tileW}×${roomTile.tileH}mm 地面鋪貼`,
          `${roomTile.tileW}×${roomTile.tileH}mm 床仕上`,
        )
      : floorKind === "walnut"
        ? tr("Smoked Walnut Wood Floor", "烟熏胡桃实木复合地板", "煙燻胡桃實木複合地板", "ウォールナット複合フローリング")
        : floorKind === "tile"
          ? tr("750×1500 Soft-Matte Porcelain Tile", "750×1500 柔光大板瓷砖", "750×1500 柔光大板瓷磚", "750×1500ソフトマットタイル")
          : tr("French Chevron / Natural Oak Floor", "原木色实木复合地板", "原木色實木複合地板", "ナチュラルオークフローリング");
    const ang = toAngles(floorPinPos);
    out.push({
      id: `ann-floor-${room.id}`,
      roomId: room.id,
      category: "floor",
      title: fTitle,
      spec: tr("Wastage 6% · ENF Eco Grade", "损耗 6% · ENF 环保级", "損耗 6% · ENF 環保級", "ロス率 6%・ENF環境等級"),
      badge: tr("Floor Finish", "地面主材", "地面主材", "床仕上"),
      swatchHex: roomTile?.color ?? (floorKind === "walnut" ? "#7C553A" : floorKind === "tile" ? "#DDD7CD" : "#C9A173"),
      pos: floorPinPos,
      ...ang,
    });
  }

  // 2. Accent / brushed wall material annotation
  let wallAnnotated = false;
  for (let i = 0; i < room.polygon.length; i++) {
    const matId = surfaceFinishes?.walls?.[wallSurfaceKey(room.id, i)];
    const spec = findSurfaceMaterial(matId);
    if (!spec) continue;
    const a = room.polygon[i];
    const b = room.polygon[(i + 1) % room.polygon.length];
    const pos = { x: r2((a.x + b.x) / 2), y: 1.55, z: r2((a.z + b.z) / 2) };
    const ang = toAngles(pos);
    out.push({
      id: `ann-wall-${room.id}-${i}`,
      roomId: room.id,
      category: "wall",
      title: sanitizeNeutralI18n(spec.name),
      spec: tr(
        `${spec.brandCode ?? "KS-WALL"} · Ref ¥${spec.unitPriceCnyM2}/m²`,
        `色号 ${spec.brandCode ?? "KS-WALL"} · 参考 ¥${spec.unitPriceCnyM2}/㎡`,
        `色號 ${spec.brandCode ?? "KS-WALL"} · 參考 ¥${spec.unitPriceCnyM2}/㎡`,
        `品番 ${spec.brandCode ?? "KS-WALL"}・参考 ¥${spec.unitPriceCnyM2}/㎡`,
      ),
      badge: tr("Wall Finish", "墙面饰面", "牆面飾面", "壁仕上"),
      swatchHex: spec.swatchHex,
      pos,
      ...ang,
    });
    wallAnnotated = true;
    break;
  }
  if (!wallAnnotated && room.polygon.length >= 2) {
    const a = room.polygon[0];
    const b = room.polygon[1];
    const pos = { x: r2((a.x + b.x) / 2), y: 1.58, z: r2((a.z + b.z) / 2) };
    const ang = toAngles(pos);
    const hex = finishes?.wallColor ?? "#F4EFE6";
    out.push({
      id: `ann-wall-${room.id}-default`,
      roomId: room.id,
      category: "wall",
      title: tr("Low-VOC Matte Wall Paint", "环保哑光墙面乳胶漆", "環保啞光牆面乳膠漆", "低VOCマット塗装壁"),
      spec: tr(`Code KS-${hex.replace("#", "").toUpperCase()} · 2 Coats`, `色号 KS-${hex.replace("#", "").toUpperCase()} · 一底两面`, `色號 KS-${hex.replace("#", "").toUpperCase()} · 一底兩面`, `品番 KS-${hex.replace("#", "").toUpperCase()}`),
      badge: tr("Wall Finish", "墙面饰面", "牆面飾面", "壁仕上"),
      swatchHex: hex,
      pos,
      ...ang,
    });
  }

  // 3. Custom cabinets in this room
  const roomCabs = (cabinets?.items ?? []).filter((c) => c.roomId === room.id).slice(0, 2);
  for (const cab of roomCabs) {
    const pos = cab.worldPos
      ? { x: r2(cab.worldPos.x), y: r2(Math.min(1.85, cab.heightMm / 2000)), z: r2(cab.worldPos.z) }
      : { x: r2(center.x - 0.7), y: 1.4, z: r2(center.z - 0.7) };
    const ang = toAngles(pos);
    const craftTxt = DOOR_STYLE_LABEL[cab.doorStyle]?.["zh-Hans"] ?? CABINET_KIND_LABEL[cab.kind]["zh-Hans"];
    const boardTxt = BOARD_MATERIAL_LABEL[cab.material]?.["zh-Hans"] ?? "ENF 环保板材";
    out.push({
      id: `ann-cab-${cab.id}`,
      roomId: room.id,
      category: "cabinet",
      title: tr(
        `${sanitizeNeutralLabel(cab.name || CABINET_KIND_LABEL[cab.kind].en)}`,
        `${sanitizeNeutralLabel(cab.name || craftTxt)}`,
        `${sanitizeNeutralLabel(cab.name || craftTxt)}`,
        `${sanitizeNeutralLabel(cab.name || CABINET_KIND_LABEL[cab.kind].ja)}`,
      ),
      spec: tr(
        `ENF Eco · ${cab.widthMm}×${cab.heightMm}mm`,
        `${boardTxt} · ENF 级 · ${cab.widthMm}×${cab.heightMm}mm`,
        `${boardTxt} · ENF 級 · ${cab.widthMm}×${cab.heightMm}mm`,
        `ENF等級・${cab.widthMm}×${cab.heightMm}mm`,
      ),
      badge: tr("Custom Cabinet", "全屋定制", "全屋訂造", "造作収納"),
      swatchHex: cab.doorColor || "#E4DDD2",
      pos,
      ...ang,
    });
  }

  // 4. Key furniture pieces in this room (up to 2)
  const roomFurn = placements.filter((p) => p.roomId === room.id);
  let furnAdded = 0;
  for (const p of roomFurn) {
    if (furnAdded >= 2) break;
    const item = lookup(p.itemId);
    if (!item || item.shape === "rug") continue;
    const pos = { x: r2(p.x), y: r2(Math.min(1.5, item.h + 0.25)), z: r2(p.z) };
    const ang = toAngles(pos);
    out.push({
      id: `ann-furn-${p.uid}`,
      roomId: room.id,
      category: "furniture",
      title: sanitizeNeutralI18n(item.name),
      spec: tr(
        `${sanitizeNeutralLabel(item.material)} · Factory ¥${item.priceCny.toLocaleString("en")}`,
        `${sanitizeNeutralLabel(item.material)} · 出厂参考 ¥${item.priceCny.toLocaleString("en")}`,
        `${sanitizeNeutralLabel(item.material)} · 出廠參考 ¥${item.priceCny.toLocaleString("en")}`,
        `${sanitizeNeutralLabel(item.material)}・参考 ¥${item.priceCny.toLocaleString("en")}`,
      ),
      badge: tr("Furniture", "软装家具", "軟裝傢俬", "家具"),
      swatchHex: item.color || "#BFA588",
      pos,
      ...ang,
    });
    furnAdded++;
  }

  return out;
}
