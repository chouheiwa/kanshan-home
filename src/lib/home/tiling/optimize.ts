// Deterministic tiling origin optimizer (zero LLM):
// Prioritizes aligning full tiles to the widest / primary doorway center and searches bounded offsets
// to eliminate ugly narrow slivers (< max(100mm, tileSpan/3)), falling back to the best inner corner when doorless.
import type { Floorplan, Pt } from "../types";
import { wallIndex } from "../walls";
import { buildMergeGroups, resolveDoors } from "./doors";
import { defaultGroupOrigin, paveMergeGroup, prepareRoom, type GroupLatticeMetrics, type PreparedRoom } from "./lattice";
import { defaultRoomFloorTiling, defaultTilingSettings } from "./presets";
import type { ResolvedDoorJoint, RoomFloorTiling, TilingSettings } from "./types";

export type OriginOptResult = {
  groupId: string;
  roomIds: string[];
  origin: Pt;
  before: GroupLatticeMetrics;
  after: GroupLatticeMetrics;
  improved: boolean;
  anchorReason: "doorway" | "corner";
};

function scoreMetrics(m: GroupLatticeMetrics, doorPenalty = 0): number {
  return m.sliverCount * 150000 + m.cutCount * 120 - m.fullCount * 35 + m.wasteRatio * 2500 + doorPenalty;
}

/**
 * Find the optimal lattice origin for a merge group of 1 or more rooms.
 * Evaluates:
 *   1. Primary doorway center (preferring main exterior entrance or widest shared doorway) aligned to tile center / seam,
 *      plus bounded nudges in [-0.24, +0.24] * tileStep to eliminate narrow slivers.
 *   2. Inner wall corners & half-tile corner offsets (always evaluated as fallback / comparison, especially when doorless).
 */
export function optimizeGroupOrigin(
  groupRooms: PreparedRoom[],
  groupDoors: ResolvedDoorJoint[],
  spec: RoomFloorTiling,
  groupId: string,
): OriginOptResult {
  const tileWm = spec.tileW / 1000;
  const tileHm = spec.tileH / 1000;
  const groutM = Math.max(0, spec.groutMm) / 1000;
  const stepX = tileWm + groutM;
  const stepZ = tileHm + groutM;

  const initialOrigin = defaultGroupOrigin(groupRooms, groupDoors);
  const before = paveMergeGroup(groupRooms, initialOrigin, spec, groupId, new Map(), false).metrics;

  const candidates: { origin: Pt; reason: "doorway" | "corner"; penalty: number }[] = [];
  const seen = new Set<string>();
  const addCand = (x: number, z: number, reason: "doorway" | "corner", penalty = 0) => {
    const rx = Math.round(x * 1000) / 1000;
    const rz = Math.round(z * 1000) / 1000;
    const key = `${rx},${rz}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ origin: { x: rx, z: rz }, reason, penalty });
  };

  // Pick primary doorway: prefer exterior main door, else continuous interior door, else widest door
  const sortedDoors = [...groupDoors].sort((a, b) => {
    const aExt = a.roomB ? 0 : 2;
    const bExt = b.roomB ? 0 : 2;
    if (aExt !== bExt) return bExt - aExt;
    const aCont = a.continuousMerged ? 1 : 0;
    const bCont = b.continuousMerged ? 1 : 0;
    if (aCont !== bCont) return bCont - aCont;
    return b.widthM - a.widthM;
  });

  if (sortedDoors.length > 0) {
    const primary = sortedDoors[0];
    // Align doorway center to a full tile center AND to tile seam, then search bounded nudges (±0.24 × step)
    const anchors: Pt[] = [
      { x: primary.at.x - tileWm / 2, z: primary.at.z - tileHm / 2 }, // full tile centered on doorway
      { x: primary.at.x, z: primary.at.z }, // seam centered on doorway
    ];
    const fractions = [0, -0.12, 0.12, -0.24, 0.24];
    for (const anchor of anchors) {
      for (const fx of fractions) {
        for (const fz of fractions) {
          const penalty = (Math.abs(fx) + Math.abs(fz)) * 20;
          addCand(anchor.x + fx * stepX, anchor.z + fz * stepZ, "doorway", penalty);
        }
      }
    }
  }

  // Fallback & comparison candidates: room bounding corners + subtle fractional shifts
  const minX = Math.min(...groupRooms.map((pr) => pr.bounds.minX));
  const maxX = Math.max(...groupRooms.map((pr) => pr.bounds.maxX));
  const minZ = Math.min(...groupRooms.map((pr) => pr.bounds.minZ));
  const maxZ = Math.max(...groupRooms.map((pr) => pr.bounds.maxZ));

  const corners: Pt[] = [
    { x: minX, z: minZ },
    { x: maxX - tileWm, z: minZ },
    { x: minX, z: maxZ - tileHm },
    { x: maxX - tileWm, z: maxZ - tileHm },
    { x: (minX + maxX) / 2 - tileWm / 2, z: (minZ + maxZ) / 2 - tileHm / 2 },
  ];
  const cornerPenalty = sortedDoors.length > 0 ? 15 : 0;
  for (const c of corners) {
    addCand(c.x, c.z, "corner", cornerPenalty);
    addCand(c.x + stepX * 0.5, c.z, "corner", cornerPenalty + 5);
    addCand(c.x, c.z + stepZ * 0.5, "corner", cornerPenalty + 5);
    addCand(c.x + stepX * 0.5, c.z + stepZ * 0.5, "corner", cornerPenalty + 8);
  }

  // Fine grid sweep within [0, step) for rooms that still have slivers at the coarse anchors
  const gridSteps = [0.2, 0.4, 0.6, 0.8];
  for (const fx of gridSteps) {
    for (const fz of gridSteps) {
      addCand(minX + fx * stepX, minZ + fz * stepZ, "corner", cornerPenalty + 25);
    }
  }

  let bestOrigin = initialOrigin;
  let bestMetrics = before;
  let bestScore = scoreMetrics(before, 50);
  let bestReason: "doorway" | "corner" = sortedDoors.length > 0 ? "doorway" : "corner";

  for (const cand of candidates) {
    const m = paveMergeGroup(groupRooms, cand.origin, spec, groupId, new Map(), false).metrics;
    const sc = scoreMetrics(m, cand.penalty);
    if (sc < bestScore) {
      bestScore = sc;
      bestOrigin = cand.origin;
      bestMetrics = m;
      bestReason = cand.reason;
    }
  }

  const improved =
    bestMetrics.sliverCount < before.sliverCount ||
    (bestMetrics.sliverCount === before.sliverCount && scoreMetrics(bestMetrics) < scoreMetrics(before));

  return {
    groupId,
    roomIds: groupRooms.map((pr) => pr.room.id),
    origin: improved ? bestOrigin : initialOrigin,
    before,
    after: improved ? bestMetrics : before,
    improved,
    anchorReason: bestReason,
  };
}

/**
 * Run deterministic origin optimization across all rooms / continuous merge groups in a floorplan.
 * Returns updated TilingSettings with optimized `originX` and `originZ` written onto each room spec,
 * plus per-group before/after metrics.
 */
export function optimizeAllOrigins(
  fp: Floorplan,
  inputSettings?: TilingSettings,
): { settings: TilingSettings; groups: OriginOptResult[]; sliversBefore: number; sliversAfter: number } {
  const base = inputSettings ? structuredClone(inputSettings) : defaultTilingSettings(fp);
  base.rooms = base.rooms ?? {};
  const roomSpecs = new Map<string, RoomFloorTiling>();
  for (const r of fp.rooms) {
    const spec = base.rooms[r.id] ?? defaultRoomFloorTiling(r.kind);
    base.rooms[r.id] = spec;
    roomSpecs.set(r.id, spec);
  }

  const wIdx = wallIndex(fp);
  const doors = resolveDoors(fp, roomSpecs, base, wIdx);
  const { mergeGroups } = buildMergeGroups(fp, doors);
  const preparedById = new Map<string, PreparedRoom>(
    fp.rooms.map((r) => [r.id, prepareRoom(r, roomSpecs.get(r.id)!, fp, wIdx)]),
  );

  const groups: OriginOptResult[] = [];
  let sliversBefore = 0;
  let sliversAfter = 0;

  for (const roomIds of mergeGroups) {
    const groupId = roomIds[0];
    const groupRooms = roomIds.map((id) => preparedById.get(id)!).filter(Boolean);
    if (!groupRooms.length) continue;
    const roomSet = new Set(roomIds);
    const groupDoors = doors.filter((d) => roomSet.has(d.roomA) || (d.roomB ? roomSet.has(d.roomB) : false));
    const spec = groupRooms[0].spec;

    const res = optimizeGroupOrigin(groupRooms, groupDoors, spec, groupId);
    groups.push(res);
    sliversBefore += res.before.sliverCount;
    sliversAfter += res.after.sliverCount;

    for (const id of roomIds) {
      base.rooms[id] = {
        ...base.rooms[id],
        originX: res.origin.x,
        originZ: res.origin.z,
      };
    }
  }

  return { settings: base, groups, sliversBefore, sliversAfter };
}
