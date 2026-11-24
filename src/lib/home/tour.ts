// Stage 7: Deterministic multi-room 720° hotspot panorama tour graph generator & spherical viewport projection.
// 100% clean-room pure TypeScript; zero server/designId coupling (strictly share-token safe).
import { roomInterior } from "./geometry";
import type { ThemeMetadata } from "./themes/types";
import type { Floorplan, I18n, Placement, Pt, Room } from "./types";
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
  const eyeHeightM = opts.eyeHeightM ?? 1.5;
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
