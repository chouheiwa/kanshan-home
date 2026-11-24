// Floor paving lattice generator: straight, brick (1/2), stagger_369 (1/3), diagonal (45°).
// Handles cross-room continuous paving (通铺) via single-lattice generation & doorway-tile deduplication.
import type { Floorplan, Pt, Room } from "../types";
import { doorsOf, type WallIndex } from "../walls";
import {
  clipTileToConvexParts,
  convexDecompose,
  offsetPolygonInward,
  polygonArea,
  polygonBounds,
  polygonPerimeter,
} from "./geometry";
import type { ResolvedDoorJoint, RoomFloorTiling, RoomTilingResult, TilePoly } from "./types";

const DEG2RAD = Math.PI / 180;
const DOOR_OPENING_M = 0.9;

export type PreparedRoom = {
  room: Room;
  spec: RoomFloorTiling;
  insetPoly: Pt[];
  convexParts: Pt[][];
  netAreaM2: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  doorCount: number;
};

export function prepareRoom(room: Room, spec: RoomFloorTiling, fp: Floorplan, wIdx: WallIndex): PreparedRoom {
  const gapM = (spec.expansionGapMm ?? (spec.material === "wood" ? 8 : 3)) / 1000;
  const insetPoly = offsetPolygonInward(room.polygon, gapM);
  const convexParts = convexDecompose(insetPoly);
  const netAreaM2 = Math.round(polygonArea(room.polygon) * 1000) / 1000;
  const doorCount = doorsOf(fp, wIdx, room.id).length;
  return {
    room,
    spec,
    insetPoly,
    convexParts,
    netAreaM2,
    bounds: polygonBounds(insetPoly),
    doorCount,
  };
}

function latticeAngleRad(spec: RoomFloorTiling): number {
  const baseDeg = spec.pattern === "diagonal" ? 45 : 0;
  return (baseDeg + (spec.rotationDeg ?? 0)) * DEG2RAD;
}

function sliverThresholdMm(fullDimMm: number): number {
  return Math.min(fullDimMm * 0.48, Math.max(100, fullDimMm / 3));
}

function isSliverPiece(widthMm: number, heightMm: number, tileW: number, tileH: number): boolean {
  const cutW = widthMm < tileW - 2;
  const cutH = heightMm < tileH - 2;
  if (cutW && widthMm < sliverThresholdMm(tileW)) return true;
  if (cutH && heightMm < sliverThresholdMm(tileH)) return true;
  return false;
}

export type GroupLatticeMetrics = {
  fullCount: number;
  cutCount: number;
  sliverCount: number;
  totalTiles: number;
  tileAreaSumM2: number;
  netAreaSumM2: number;
  wasteRatio: number;
};

/**
 * Evaluate a single lattice origin for a merge group (1 or more continuous rooms).
 * When `collectPolys` is false (used inside origin optimizer), skips polygon allocation for speed.
 */
export function paveMergeGroup(
  groupRooms: PreparedRoom[],
  origin: Pt,
  spec: RoomFloorTiling,
  groupId: string,
  specCodes: Map<string, string>,
  collectPolys = true,
): { results: RoomTilingResult[]; metrics: GroupLatticeMetrics } {
  const tileWm = spec.tileW / 1000;
  const tileHm = spec.tileH / 1000;
  const groutM = Math.max(0, spec.groutMm) / 1000;
  const stepU = tileWm + groutM;
  const stepV = tileHm + groutM;
  const fullAreaM2 = tileWm * tileHm;

  const ang = latticeAngleRad(spec);
  const cosA = Math.cos(ang);
  const sinA = Math.sin(ang);

  const toWorld = (u: number, v: number): Pt => ({
    x: origin.x + u * cosA - v * sinA,
    z: origin.z + u * sinA + v * cosA,
  });
  const toLocal = (p: Pt): { u: number; v: number } => {
    const dx = p.x - origin.x;
    const dz = p.z - origin.z;
    return {
      u: dx * cosA + dz * sinA,
      v: -dx * sinA + dz * cosA,
    };
  };

  // Compute union bounding box in local (u, v) coordinates
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const pr of groupRooms) {
    for (const p of pr.insetPoly) {
      const { u, v } = toLocal(p);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
  }

  const rowStart = Math.floor(minV / stepV) - 1;
  const rowEnd = Math.ceil(maxV / stepV) + 1;
  const colStartBase = Math.floor(minU / stepU) - 2;
  const colEndBase = Math.ceil(maxU / stepU) + 2;

  // Guard against degenerate tiny tiles creating millions of cells
  const MAX_CELLS = 25000;
  let cellCount = 0;

  const roomTiles = new Map<string, TilePoly[]>(groupRooms.map((pr) => [pr.room.id, []]));
  const roomFull = new Map<string, number>(groupRooms.map((pr) => [pr.room.id, 0]));
  const roomCut = new Map<string, number>(groupRooms.map((pr) => [pr.room.id, 0]));
  const roomSliver = new Map<string, number>(groupRooms.map((pr) => [pr.room.id, 0]));

  let totalFull = 0;
  let totalCut = 0;
  let totalSliver = 0;

  for (let row = rowStart; row <= rowEnd && cellCount < MAX_CELLS; row++) {
    let staggerU = 0;
    if (spec.pattern === "brick") {
      staggerU = (((row % 2) + 2) % 2) * (stepU * 0.5);
    } else if (spec.pattern === "stagger_369") {
      staggerU = (((row % 3) + 3) % 3) * (stepU / 3);
    }
    const v0 = row * stepV;
    const v1 = v0 + tileHm;

    for (let col = colStartBase; col <= colEndBase && cellCount < MAX_CELLS; col++) {
      cellCount++;
      const u0 = col * stepU + staggerU;
      const u1 = u0 + tileWm;

      // Tile corners in CCW order in (x, z)
      const q0 = toWorld(u0, v0);
      const q1 = toWorld(u1, v0);
      const q2 = toWorld(u1, v1);
      const q3 = toWorld(u0, v1);
      const tileQuad: Pt[] = [q0, q1, q2, q3];

      // Fast AABB rejection per room
      const tMinX = Math.min(q0.x, q1.x, q2.x, q3.x);
      const tMaxX = Math.max(q0.x, q1.x, q2.x, q3.x);
      const tMinZ = Math.min(q0.z, q1.z, q2.z, q3.z);
      const tMaxZ = Math.max(q0.z, q1.z, q2.z, q3.z);

      const hits: { roomId: string; polys: Pt[][]; areaM2: number }[] = [];
      let combinedArea = 0;

      for (const pr of groupRooms) {
        if (tMaxX < pr.bounds.minX - 1e-5 || tMinX > pr.bounds.maxX + 1e-5 || tMaxZ < pr.bounds.minZ - 1e-5 || tMinZ > pr.bounds.maxZ + 1e-5) {
          continue;
        }
        const clipped = clipTileToConvexParts(tileQuad, pr.convexParts);
        if (clipped.areaM2 > 1e-5) {
          hits.push({ roomId: pr.room.id, polys: clipped.polys, areaM2: clipped.areaM2 });
          combinedArea += clipped.areaM2;
        }
      }

      if (!hits.length) continue;

      // Attribute a cross-door continuous tile ONCE to the room with the largest overlap area
      let owner = hits[0];
      for (let i = 1; i < hits.length; i++) {
        if (hits[i].areaM2 > owner.areaM2) owner = hits[i];
      }

      // Compute combined piece dimensions in the tile's own local (u, v) axes
      let pMinU = Infinity, pMaxU = -Infinity, pMinV = Infinity, pMaxV = -Infinity;
      for (const h of hits) {
        for (const poly of h.polys) {
          for (const pt of poly) {
            const loc = toLocal(pt);
            if (loc.u < pMinU) pMinU = loc.u;
            if (loc.u > pMaxU) pMaxU = loc.u;
            if (loc.v < pMinV) pMinV = loc.v;
            if (loc.v > pMaxV) pMaxV = loc.v;
          }
        }
      }
      const widthMm = Math.min(spec.tileW, Math.round((pMaxU - pMinU) * 1000 * 10) / 10);
      const heightMm = Math.min(spec.tileH, Math.round((pMaxV - pMinV) * 1000 * 10) / 10);

      // Ignore microscopic numerical dust (< 5mm on either axis or < 0.0005 m²)
      if (widthMm < 5 || heightMm < 5 || combinedArea < 0.0005) continue;

      // Cross-door tiles have a tiny 2*expansionGap seam across the shared wall; allow slight area tolerance
      const fullRatio = hits.length > 1 ? 0.94 : 0.985;
      const kind: "full" | "cut" = combinedArea >= fullAreaM2 * fullRatio ? "full" : "cut";
      const sliver = kind === "cut" && isSliverPiece(widthMm, heightMm, spec.tileW, spec.tileH);

      if (kind === "full") {
        totalFull++;
        roomFull.set(owner.roomId, (roomFull.get(owner.roomId) ?? 0) + 1);
      } else {
        totalCut++;
        roomCut.set(owner.roomId, (roomCut.get(owner.roomId) ?? 0) + 1);
        if (sliver) {
          totalSliver++;
          roomSliver.set(owner.roomId, (roomSliver.get(owner.roomId) ?? 0) + 1);
        }
      }

      if (collectPolys) {
        for (const h of hits) {
          const arr = roomTiles.get(h.roomId)!;
          const isSecondary = h.roomId !== owner.roomId;
          for (let pi = 0; pi < h.polys.length; pi++) {
            arr.push({
              id: `${groupId}:${col}:${row}:${h.roomId}:${pi}`,
              roomId: owner.roomId,
              renderRoomId: h.roomId,
              kind,
              poly: h.polys[pi],
              areaM2: Math.round(h.areaM2 * 10000) / 10000,
              widthMm,
              heightMm,
              isSliver: sliver,
              gridCol: col,
              gridRow: row,
              ...(isSecondary || pi > 0 ? { dedupFragment: true } : {}),
            });
          }
        }
      }
    }
  }

  const netAreaSumM2 = groupRooms.reduce((s, pr) => s + pr.netAreaM2, 0);
  const totalTiles = totalFull + totalCut;
  const tileAreaSumM2 = totalTiles * fullAreaM2;
  const wasteRatio = netAreaSumM2 > 0 ? Math.max(0, (tileAreaSumM2 - netAreaSumM2) / netAreaSumM2) : 0;

  const results: RoomTilingResult[] = groupRooms.map((pr) => {
    const perim = polygonPerimeter(pr.room.polygon);
    const skirtingLen = pr.spec.skirting !== false ? Math.max(0, Math.round((perim - pr.doorCount * DOOR_OPENING_M) * 100) / 100) : 0;
    const pieceLenM = Math.max(0.2, (pr.spec.skirtingLenMm ?? (pr.spec.material === "wood" ? 2400 : 800)) / 1000);
    const skirtingPieces = skirtingLen > 0 ? Math.ceil((skirtingLen * 1.05) / pieceLenM) : 0;
    return {
      roomId: pr.room.id,
      spec: pr.spec,
      specCode: specCodes.get(pr.room.id) ?? "CT1",
      groupId,
      origin: { x: Math.round(origin.x * 1000) / 1000, z: Math.round(origin.z * 1000) / 1000 },
      netAreaM2: pr.netAreaM2,
      tiles: roomTiles.get(pr.room.id) ?? [],
      fullCount: roomFull.get(pr.room.id) ?? 0,
      cutCount: roomCut.get(pr.room.id) ?? 0,
      sliverCount: roomSliver.get(pr.room.id) ?? 0,
      skirtingLengthM: skirtingLen,
      skirtingPieces,
    };
  });

  return {
    results,
    metrics: {
      fullCount: totalFull,
      cutCount: totalCut,
      sliverCount: totalSliver,
      totalTiles,
      tileAreaSumM2,
      netAreaSumM2,
      wasteRatio,
    },
  };
}

/** Pick default unoptimized origin for a merge group: user-configured origin if present, else min corner of group bounds. */
export function defaultGroupOrigin(groupRooms: PreparedRoom[], doors: ResolvedDoorJoint[]): Pt {
  for (const pr of groupRooms) {
    if (pr.spec.originX !== undefined && pr.spec.originZ !== undefined) {
      return { x: pr.spec.originX, z: pr.spec.originZ };
    }
  }
  const minX = Math.min(...groupRooms.map((pr) => pr.bounds.minX));
  const minZ = Math.min(...groupRooms.map((pr) => pr.bounds.minZ));
  // Reference doors parameter to keep signature consistent for callers
  void doors;
  return { x: Math.round(minX * 1000) / 1000, z: Math.round(minZ * 1000) / 1000 };
}
