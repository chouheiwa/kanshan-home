// Main orchestrator for the native TypeScript tiling & material takeoff engine.
import type { ElectricalPlan } from "../electric/plan";
import type { PlumbingPlan } from "../plumbing/plan";
import type { CatalogItem, Floorplan, Placement } from "../types";
import { wallIndex } from "../walls";
import { assignSpecCodes, buildTilingBom } from "./bom";
import { buildMergeGroups, resolveDoors } from "./doors";
import { defaultGroupOrigin, paveMergeGroup, prepareRoom, type PreparedRoom } from "./lattice";
import { defaultRoomFloorTiling, defaultTilingSettings } from "./presets";
import type { RoomFloorTiling, RoomTilingResult, TilingPlan, TilingSettings, WallFaceTiling } from "./types";
import { computeWallTiling } from "./wallTiling";

export * from "./types";
export * from "./presets";
export * from "./geometry";
export * from "./doors";
export * from "./lattice";
export * from "./optimize";
export * from "./wallTiling";
export * from "./bom";

/**
 * Compute the full deterministic tiling plan (floor layouts, cross-door continuous merge groups,
 * wall elevations with MEP drill-hole counts, and offcut-reusing BOM) for a floorplan.
 */
export function tilingPlan(opts: {
  fp: Floorplan;
  settings?: TilingSettings;
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  elecPlan?: ElectricalPlan | null;
  plumbPlan?: PlumbingPlan | null;
  ceilingH?: number;
}): TilingPlan {
  const { fp, placements, lookup, elecPlan, plumbPlan, ceilingH } = opts;
  const defaults = defaultTilingSettings(fp);
  const resolved: TilingSettings = {
    rooms: { ...defaults.rooms, ...(opts.settings?.rooms ?? {}) },
    walls: { ...(opts.settings ? (opts.settings.walls ?? {}) : defaults.walls) },
    doors: { ...(opts.settings?.doors ?? {}) },
    kerfMm: opts.settings?.kerfMm ?? 3,
    minOffcutMm: opts.settings?.minOffcutMm ?? 40,
  };

  const roomSpecs = new Map<string, RoomFloorTiling>();
  const wallSpecs = new Map<string, WallFaceTiling>();
  for (const r of fp.rooms) {
    const rs = resolved.rooms![r.id] ?? defaultRoomFloorTiling(r.kind);
    resolved.rooms![r.id] = rs;
    roomSpecs.set(r.id, rs);
    const ws = resolved.walls?.[r.id];
    if (ws) wallSpecs.set(r.id, ws);
  }

  const wIdx = wallIndex(fp);
  const doors = resolveDoors(fp, roomSpecs, resolved, wIdx);
  const { mergeGroups, originGroupOfRoom } = buildMergeGroups(fp, doors);
  const { floorCodes, wallCodes } = assignSpecCodes(roomSpecs, wallSpecs);

  const preparedById = new Map<string, PreparedRoom>(
    fp.rooms.map((r) => [r.id, prepareRoom(r, roomSpecs.get(r.id)!, fp, wIdx)]),
  );

  // Share aligned origin across `align` doors when a partner group has an explicit origin
  const originByOriginGroup = new Map<string, { x: number; z: number }>();
  for (const roomIds of mergeGroups) {
    const groupRooms = roomIds.map((id) => preparedById.get(id)!).filter(Boolean);
    if (!groupRooms.length) continue;
    const ogId = originGroupOfRoom.get(roomIds[0]) ?? roomIds[0];
    if (!originByOriginGroup.has(ogId)) {
      originByOriginGroup.set(ogId, defaultGroupOrigin(groupRooms, doors));
    }
  }

  const roomsById = new Map<string, RoomTilingResult>();
  for (const roomIds of mergeGroups) {
    const groupId = roomIds[0];
    const groupRooms = roomIds.map((id) => preparedById.get(id)!).filter(Boolean);
    if (!groupRooms.length) continue;
    const ogId = originGroupOfRoom.get(groupId) ?? groupId;
    const groupHasExplicitOrigin = groupRooms.some((pr) => pr.spec.originX !== undefined && pr.spec.originZ !== undefined);
    const origin = groupHasExplicitOrigin ? defaultGroupOrigin(groupRooms, doors) : (originByOriginGroup.get(ogId) ?? defaultGroupOrigin(groupRooms, doors));

    const { results } = paveMergeGroup(groupRooms, origin, groupRooms[0].spec, groupId, floorCodes, true);
    for (const r of results) roomsById.set(r.roomId, r);
  }

  const rooms = fp.rooms.map((r) => roomsById.get(r.id)!).filter(Boolean);

  const walls = computeWallTiling({
    fp,
    settings: resolved,
    wallSpecCodes: wallCodes,
    placements,
    lookup,
    elecPlan,
    plumbPlan,
    ceilingH,
    wIdx,
  });

  const bom = buildTilingBom({
    rooms,
    walls,
    doors,
    kerfMm: resolved.kerfMm,
    minOffcutMm: resolved.minOffcutMm,
  });

  return {
    settings: resolved,
    rooms,
    doors,
    mergeGroups,
    walls,
    bom,
  };
}
