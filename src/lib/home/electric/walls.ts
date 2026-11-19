// 墙面几何：每个房间的墙段、朝房内的法线、哪些墙段和别的房间共用（剩下的算外墙）。
import { pointInPolygon } from "../layout";
import type { Floorplan, Pt, Room } from "../types";

export type Wall = { roomId: string; index: number; a: Pt; b: Pt; len: number; u: Pt; n: Pt; exterior: number };
export type SharedSpan = { a: Wall; b: Wall; s0: number; s1: number }; // s 是沿 a 墙的距离（米）

export const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.z - q.z);
export const along = (w: Wall, s: number): Pt => ({ x: w.a.x + w.u.x * s, z: w.a.z + w.u.z * s });
/** 点在墙线上的投影位置（沿墙距离，未截断）和到墙线的垂距 */
export const project = (w: Wall, p: Pt) => ({
  s: (p.x - w.a.x) * w.u.x + (p.z - w.a.z) * w.u.z,
  off: Math.abs((p.x - w.a.x) * -w.u.z + (p.z - w.a.z) * w.u.x),
});
/** 点到墙段的距离 */
export function toSegment(w: Wall, p: Pt): number {
  const { s, off } = project(w, p);
  if (s >= 0 && s <= w.len) return off;
  return Math.min(dist(p, w.a), dist(p, w.b));
}

/** 房间的墙段：多边形里共线相连的边（T 形接头切开的）合并成一段整墙 */
function rawWalls(room: Room): Wall[] {
  const poly = room.polygon;
  const edges = poly.map((a, index) => ({ index, a, b: poly[(index + 1) % poly.length] })).filter((e) => dist(e.a, e.b) >= 0.05);
  if (!edges.length) return [];
  const dir = (e: { a: Pt; b: Pt }) => {
    const len = dist(e.a, e.b);
    return { x: (e.b.x - e.a.x) / len, z: (e.b.z - e.a.z) / len };
  };
  // 共线才合并：方向相同，而且后一条边落在前一条的直线上（跳过的极短边会留下错位，不能并）
  const straight = (e: { a: Pt; b: Pt }, f: { a: Pt; b: Pt }) => {
    const u = dir(e), v = dir(f);
    const off = (p: Pt) => Math.abs((p.x - e.a.x) * -u.z + (p.z - e.a.z) * u.x);
    return Math.abs(u.x * v.z - u.z * v.x) < 0.01 && u.x * v.x + u.z * v.z > 0 && off(f.a) < 0.01 && off(f.b) < 0.01;
  };
  // 从一个真正的拐角开始，把后面共线的边并进来
  const start = edges.findIndex((e, i) => !straight(edges[(i + edges.length - 1) % edges.length], e));
  const order = start < 0 ? edges : [...edges.slice(start), ...edges.slice(0, start)];
  const runs: { index: number; a: Pt; b: Pt }[] = [];
  for (const e of order) {
    const last = runs[runs.length - 1];
    if (last && start >= 0 && straight(last, e)) last.b = e.b;
    else runs.push({ ...e });
  }
  return runs.map(({ index, a, b }) => {
    const len = dist(a, b);
    const u = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    let n = { x: -u.z, z: u.x };
    if (!pointInPolygon({ x: mid.x + n.x * 0.05, z: mid.z + n.z * 0.05 }, poly)) n = { x: -n.x, z: -n.z };
    return { roomId: room.id, index, a, b, len, u, n, exterior: 1 };
  });
}

export type WallIndex = { byRoom: Map<string, Wall[]>; shared: SharedSpan[] };
/** 按房间多边形的边序号取墙段（太短的边会被跳过，所以不能直接用数组下标） */
export const wallAt = (idx: WallIndex, roomId: string, index: number | undefined) => idx.byRoom.get(roomId)?.find((w) => w.index === index);

/** 所有房间的墙段，以及相邻房间共线重叠的共用墙段 */
export function wallIndex(fp: Floorplan): WallIndex {
  const byRoom = new Map(fp.rooms.map((r) => [r.id, rawWalls(r)]));
  const all = [...byRoom.values()].flat();
  const shared: SharedSpan[] = [];
  const sharedLen = new Map<Wall, number>();
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (a.roomId === b.roomId) continue;
    if (Math.abs(a.u.x * b.u.z - a.u.z * b.u.x) > 0.02) continue;
    const pa = project(a, b.a), pb = project(a, b.b);
    if (pa.off > 0.06 || pb.off > 0.06) continue;
    const s0 = Math.max(0, Math.min(pa.s, pb.s));
    const s1 = Math.min(a.len, Math.max(pa.s, pb.s));
    if (s1 - s0 < 0.05) continue;
    shared.push({ a, b, s0, s1 });
    sharedLen.set(a, (sharedLen.get(a) ?? 0) + s1 - s0);
    sharedLen.set(b, (sharedLen.get(b) ?? 0) + s1 - s0);
  }
  for (const w of all) w.exterior = Math.max(0, 1 - (sharedLen.get(w) ?? 0) / w.len);
  return { byRoom, shared };
}

/** 墙上某点隔壁是哪个房间（外墙返回 undefined） */
export function neighbourAt(idx: WallIndex, w: Wall, s: number): Wall | undefined {
  for (const sp of idx.shared) {
    if (sp.a === w && s >= sp.s0 - 0.01 && s <= sp.s1 + 0.01) return sp.b;
    if (sp.b === w) {
      const p = project(sp.a, along(w, s));
      if (p.s >= sp.s0 - 0.01 && p.s <= sp.s1 + 0.01) return sp.a;
    }
  }
  return undefined;
}

export type DoorOnWall = { doorId: string; at: Pt; wall: Wall; s: number; other?: Wall };

/** 每扇门落在哪个房间的哪段墙上、通往哪个房间 */
export function doorsOf(fp: Floorplan, idx: WallIndex, roomId: string): DoorOnWall[] {
  const walls = idx.byRoom.get(roomId) ?? [];
  return fp.doors.flatMap((d) => {
    const w = walls.find((x) => toSegment(x, d) < 0.2);
    if (!w) return [];
    const s = Math.max(0, Math.min(w.len, project(w, d).s));
    return [{ doorId: d.id, at: { x: d.x, z: d.z }, wall: w, s, other: neighbourAt(idx, w, s) }];
  });
}
