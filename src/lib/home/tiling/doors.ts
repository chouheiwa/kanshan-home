// Cross-door adjacency & joint resolution using shared wallIndex/doorsOf primitives,
// plus Union-Find mergeGroups for cross-room continuous paving (通铺).
import type { Floorplan, Room } from "../types";
import { doorsOf, wallIndex, type WallIndex } from "../walls";
import { defaultDoorJoint, specsCompatibleForContinuous } from "./presets";
import type { DoorJoint, ResolvedDoorJoint, RoomFloorTiling, TilingSettings } from "./types";

const DEFAULT_DOOR_W = 0.9;

class UnionFind {
  private parent = new Map<string, string>();
  constructor(ids: string[]) {
    for (const id of ids) this.parent.set(id, id);
  }
  find(x: string): string {
    const p = this.parent.get(x);
    if (!p || p === x) return x;
    const root = this.find(p);
    this.parent.set(x, root);
    return root;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
}

/**
 * Resolve every door in the floorplan to its adjacent rooms, wall axis/normal, and DoorJoint mode.
 * Interior doors appear once (deduplicated across both adjacent rooms).
 */
export function resolveDoors(
  fp: Floorplan,
  roomSpecs: Map<string, RoomFloorTiling>,
  settings: TilingSettings,
  idx?: WallIndex,
): ResolvedDoorJoint[] {
  const wIdx = idx ?? wallIndex(fp);
  const roomById = new Map<string, Room>(fp.rooms.map((r) => [r.id, r]));
  const seen = new Set<string>();
  const out: ResolvedDoorJoint[] = [];

  for (const room of fp.rooms) {
    for (const d of doorsOf(fp, wIdx, room.id)) {
      if (seen.has(d.doorId)) continue;
      seen.add(d.doorId);
      const roomB = d.other ? roomById.get(d.other.roomId) : undefined;
      const specA = roomSpecs.get(room.id)!;
      const specB = roomB ? roomSpecs.get(roomB.id) : undefined;
      const configured: DoorJoint | undefined = settings.doors?.[d.doorId];
      const joint = configured ?? defaultDoorJoint(room, roomB, specA, specB);
      const compatible = !!roomB && !!specB && specsCompatibleForContinuous(specA, specB);
      out.push({
        doorId: d.doorId,
        at: d.at,
        roomA: room.id,
        roomB: roomB?.id,
        wallAIndex: d.wall.index,
        wallBIndex: d.other?.index,
        axis: d.wall.u,
        normal: d.wall.n,
        widthM: DEFAULT_DOOR_W,
        joint,
        continuousMerged: joint === "continuous" && compatible,
      });
    }
  }
  return out;
}

export type MergeGroupTopology = {
  mergeGroups: string[][];
  groupOfRoom: Map<string, string>;
  originGroupOfRoom: Map<string, string>;
};

/**
 * Build cross-room continuous paving groups via Union-Find:
 * - `continuous` doors with matching specs merge into one shared lattice (`mergeGroups`) so doorway tiles are laid once and never double-counted.
 * - `align` doors additionally share an origin group so seams line up cleanly across the doorway.
 */
export function buildMergeGroups(
  fp: Floorplan,
  resolvedDoors: ResolvedDoorJoint[],
): MergeGroupTopology {
  const roomIds = fp.rooms.map((r) => r.id);
  const mergeUf = new UnionFind(roomIds);
  const originUf = new UnionFind(roomIds);

  for (const d of resolvedDoors) {
    if (!d.roomB) continue;
    if (d.continuousMerged) {
      mergeUf.union(d.roomA, d.roomB);
      originUf.union(d.roomA, d.roomB);
    } else if (d.joint === "align") {
      originUf.union(d.roomA, d.roomB);
    }
  }

  const groupsMap = new Map<string, string[]>();
  const groupOfRoom = new Map<string, string>();
  const originGroupOfRoom = new Map<string, string>();

  for (const id of roomIds) {
    const root = mergeUf.find(id);
    const list = groupsMap.get(root);
    if (list) list.push(id);
    else groupsMap.set(root, [id]);
    groupOfRoom.set(id, root);
    originGroupOfRoom.set(id, originUf.find(id));
  }

  return {
    mergeGroups: [...groupsMap.values()],
    groupOfRoom,
    originGroupOfRoom,
  };
}
