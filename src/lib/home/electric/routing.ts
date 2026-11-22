// 电线走线：沿墙的顶部通道图 + 每个回路一棵树。
// 通道 = 每个房间墙内侧 6cm、离天花 10cm 的一圈（安全区里的顶部水平带）；房间之间只在门洞上方或普通隔墙的顶部穿过。
// 点位从顶部通道竖直落下；天花上的灯垂直于最近的墙接到通道。疑似承重墙和防空房不穿、不走。
import { distanceToEdge } from "../importPlan";
import type { Floorplan, ImportedFloorplan, Pt, WallClue } from "../types";
import type { ElecPoint } from "./fixtures";
import { along, dist, doorsOf, project, wallAt, type Wall, type WallIndex } from "./walls";

export type P3 = { x: number; y: number; z: number };
type Edge = { to: number; cost: number; len: number };
export type Network = { nodes: { p: P3; device?: string }[]; adj: Edge[][]; deviceNode: Map<string, number> };

export const INSET = 0.06;
const DOOR_PENALTY = 0.3; // 门洞上方穿过
const WALL_PENALTY = 0.8; // 普通隔墙顶部开孔

function crossesClue(a: Pt, b: Pt, clue: WallClue): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const opposite = (x: number, y: number) => (x < -1e-7 && y > 1e-7) || (x > 1e-7 && y < -1e-7);
  return opposite(side(clue.a, clue.b, a), side(clue.a, clue.b, b)) && opposite(side(a, b, clue.a), side(a, b, clue.b));
}

/** 房间多边形向内缩 d（斜接），第 i 个点对应原多边形第 i 个顶点 */
function inset(walls: Wall[], d: number): Pt[] {
  return walls.map((w, i) => {
    const prev = walls[(i + walls.length - 1) % walls.length];
    const n1 = prev.n, n2 = w.n;
    const k = 1 + n1.x * n2.x + n1.z * n2.z;
    const m = k < 0.2 ? { x: n2.x * d, z: n2.z * d } : { x: ((n1.x + n2.x) * d) / k, z: ((n1.z + n2.z) * d) / k };
    return { x: w.a.x + m.x, z: w.a.z + m.z };
  });
}

export function buildNetwork(fp: Floorplan, idx: WallIndex, points: ElecPoint[], opts: { H: number; install: string; shelter?: string; panel?: ElecPoint; bandY?: number; includeData?: boolean }): Network {
  const band = opts.bandY ?? opts.H - 0.1;
  const crossCost = opts.install === "trunking" ? 2 : 1; // 明线槽横穿天花中间难看，代价加倍
  const clues = ((fp as Partial<ImportedFloorplan>).wallClues ?? []).filter((c) => c.reason === "label" || c.reason === "thick");
  const nodes: Network["nodes"] = [];
  const adj: Edge[][] = [];
  const deviceNode = new Map<string, number>();
  const add = (p: P3, device?: string) => {
    nodes.push(device ? { p, device } : { p });
    adj.push([]);
    return nodes.length - 1;
  };
  const link = (a: number, b: number, len: number, cost: number) => {
    adj[a].push({ to: b, cost, len });
    adj[b].push({ to: a, cost, len });
  };
  const flat = (n: number): Pt => ({ x: nodes[n].p.x, z: nodes[n].p.z });
  const blocked = (a: Pt, b: Pt) => clues.some((c) => crossesClue(a, b, c));
  const nearClue = (p: Pt) => clues.some((c) => distanceToEdge(p, c.a, c.b) < 0.12);

  // 每段墙对应一段顶部通道，通道上挂着若干节点（按沿墙比例 t 排序后串起来）
  type Ring = { wall: Wall; a: Pt; b: Pt; stops: { t: number; node: number }[] };
  const rings = new Map<Wall, Ring>();
  for (const room of fp.rooms) {
    if (room.id === opts.shelter) continue;
    const walls = idx.byRoom.get(room.id) ?? [];
    if (walls.length < 3) continue;
    const pts = inset(walls, INSET);
    const corner = pts.map((p) => add({ x: p.x, y: band, z: p.z }));
    walls.forEach((w, i) => {
      const j = (i + 1) % walls.length;
      rings.set(w, { wall: w, a: pts[i], b: pts[j], stops: [{ t: 0, node: corner[i] }, { t: 1, node: corner[j] }] });
    });
  }
  /** 在墙 w 的顶部通道上、沿墙距离 s 处挂一个节点 */
  const stop = (w: Wall, s: number) => {
    const ring = rings.get(w);
    if (!ring) return -1;
    // 墙上的点垂直投到通道上（通道比墙短两个缩进量，不能直接用 s / 墙长）
    const p = { x: w.a.x + w.u.x * s + w.n.x * INSET, z: w.a.z + w.u.z * s + w.n.z * INSET };
    const rx = ring.b.x - ring.a.x, rz = ring.b.z - ring.a.z;
    const t = Math.max(0.001, Math.min(0.999, ((p.x - ring.a.x) * rx + (p.z - ring.a.z) * rz) / (rx * rx + rz * rz || 1)));
    const near = ring.stops.find((x) => Math.abs(x.t - t) * Math.hypot(rx, rz) < 0.01);
    if (near) return near.node;
    const node = add({ x: ring.a.x + (ring.b.x - ring.a.x) * t, y: band, z: ring.a.z + (ring.b.z - ring.a.z) * t });
    ring.stops.push({ t, node });
    return node;
  };

  // 门洞上方：门两侧房间的通道相连
  for (const room of fp.rooms) {
    if (room.id === opts.shelter) continue;
    for (const d of doorsOf(fp, idx, room.id)) {
      if (!d.other || d.other.roomId === opts.shelter || room.id > d.other.roomId || nearClue(d.at)) continue;
      const a = stop(d.wall, d.s), b = stop(d.other, project(d.other, d.at).s);
      if (a >= 0 && b >= 0) link(a, b, dist(flat(a), flat(b)), dist(flat(a), flat(b)) + DOOR_PENALTY);
    }
  }
  // 普通隔墙顶部开孔：共用墙段两端和中间各一个候选
  for (const sp of idx.shared) {
    if (sp.a.roomId === opts.shelter || sp.b.roomId === opts.shelter) continue;
    const span = sp.s1 - sp.s0;
    const at = span > 0.8 ? [sp.s0 + 0.3, (sp.s0 + sp.s1) / 2, sp.s1 - 0.3] : [(sp.s0 + sp.s1) / 2];
    for (const s of at) {
      const p = along(sp.a, s);
      if (nearClue(p) || fp.doors.some((d) => dist(d, p) < 0.6)) continue;
      const a = stop(sp.a, s), b = stop(sp.b, project(sp.b, p).s);
      if (a >= 0 && b >= 0) link(a, b, dist(flat(a), flat(b)), dist(flat(a), flat(b)) + WALL_PENALTY);
    }
  }

  // 点位：墙上的点竖直落到顶部通道；天花上的点垂直接到最近的墙
  const all = opts.panel ? [opts.panel, ...points] : points;
  for (const pt of all) {
    if (pt.roomId === opts.shelter || (!opts.includeData && pt.cls === "data")) continue;
    const walls = idx.byRoom.get(pt.roomId) ?? [];
    const node = add({ x: pt.at.x, y: pt.h, z: pt.at.z }, pt.id);
    deviceNode.set(pt.id, node);
    if (pt.mount === "wall") {
      const w = wallAt(idx, pt.roomId, pt.wall);
      const top = w ? stop(w, pt.s!) : -1;
      if (top >= 0) link(node, top, Math.abs(band - pt.h) + INSET, Math.abs(band - pt.h) + INSET);
      continue;
    }
    const best = walls.map((w) => {
      const s = Math.max(0.05, Math.min(w.len - 0.05, project(w, pt.at).s));
      const foot = along(w, s);
      return { w, s, d: dist(foot, pt.at) };
    }).filter((c) => !blocked(pt.at, along(c.w, c.s))).sort((a, b) => a.d - b.d)[0];
    if (!best) continue;
    const top = stop(best.w, best.s);
    const run = Math.max(0, best.d - INSET);
    link(node, top, run + (opts.H - band), run * crossCost + (opts.H - band));
  }
  // 同一面墙上、同一高度的相邻低位点（安全区里点位所在的水平线）可以横向直连
  const byWall = new Map<string, ElecPoint[]>();
  for (const pt of points) {
    if (pt.mount !== "wall" || pt.h > 1.5 || (!opts.includeData && pt.cls === "data") || pt.roomId === opts.shelter) continue;
    const key = `${pt.roomId}#${pt.wall}`;
    byWall.set(key, [...(byWall.get(key) ?? []), pt]);
  }
  for (const [key, list] of byWall) {
    const [roomId, wi] = key.split("#");
    const w = wallAt(idx, roomId, Number(wi));
    if (!w || fp.rooms.find((r) => r.id === roomId)?.kind === "bathroom") continue;
    const doorAt = fp.doors.filter((d) => project(w, d).off < 0.2).map((d) => project(w, d).s);
    list.sort((a, b) => a.s! - b.s!);
    for (let i = 1; i < list.length; i++) {
      const [a, b] = [list[i - 1], list[i]];
      if (Math.abs(a.h - b.h) > 0.05 || doorAt.some((s) => s > a.s! - 0.5 && s < b.s! + 0.5)) continue;
      const len = b.s! - a.s!;
      link(deviceNode.get(a.id)!, deviceNode.get(b.id)!, len, len);
    }
  }
  // 串起每段通道
  for (const ring of rings.values()) {
    ring.stops.sort((a, b) => a.t - b.t);
    for (let i = 1; i < ring.stops.length; i++) {
      const [a, b] = [ring.stops[i - 1].node, ring.stops[i].node];
      if (a === b || blocked(flat(a), flat(b))) continue;
      const len = dist(flat(a), flat(b));
      link(a, b, len, len);
    }
  }
  return { nodes, adj, deviceNode };
}

/** 小顶堆 */
class Heap {
  private items: [number, number][] = [];
  get size() { return this.items.length; }
  push(cost: number, node: number) {
    const a = this.items;
    a.push([cost, node]);
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.items;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

export type Tree = { edges: [number, number, number][]; reached: Set<number>; lengthM: number; farthestM: number; bends: number; junctions: number };

/**
 * 一个回路的走线树：从配电箱出发，每次把离现有线路最近的点用最短路接上（Steiner 树的常用近似）。
 * 一管一回路：只能经过自己回路的点位，不能穿过别的回路的接线盒。
 */
export function routeTree(net: Network, root: number, terminals: number[]): Tree {
  const own = new Set([root, ...terminals]);
  const inTree = new Set([root]);
  const remaining = new Set(terminals.filter((t) => t !== root));
  const edges: [number, number, number][] = [];
  const n = net.nodes.length;
  while (remaining.size) {
    const cost = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const prevLen = new Float64Array(n);
    const heap = new Heap();
    for (const t of inTree) {
      cost[t] = 0;
      heap.push(0, t);
    }
    let hit = -1;
    while (heap.size) {
      const [c, u] = heap.pop();
      if (c > cost[u]) continue;
      if (remaining.has(u)) {
        hit = u;
        break;
      }
      if (net.nodes[u].device && !own.has(u)) continue;
      for (const e of net.adj[u]) {
        if (net.nodes[e.to].device && !own.has(e.to)) continue;
        const next = c + e.cost;
        if (next < cost[e.to]) {
          cost[e.to] = next;
          prev[e.to] = u;
          prevLen[e.to] = e.len;
          heap.push(next, e.to);
        }
      }
    }
    if (hit < 0) break;
    for (let v = hit; !inTree.has(v); v = prev[v]) {
      edges.push([prev[v], v, prevLen[v]]);
      inTree.add(v);
    }
    remaining.delete(hit);
  }

  // 长度、离配电箱最远的点、弯头和分支接线盒
  const tadj = new Map<number, { to: number; len: number }[]>();
  for (const [a, b, len] of edges) {
    tadj.set(a, [...(tadj.get(a) ?? []), { to: b, len }]);
    tadj.set(b, [...(tadj.get(b) ?? []), { to: a, len }]);
  }
  const far = new Map([[root, 0]]);
  const queue = [root];
  while (queue.length) {
    const u = queue.shift()!;
    for (const e of tadj.get(u) ?? []) if (!far.has(e.to)) {
      far.set(e.to, far.get(u)! + e.len);
      queue.push(e.to);
    }
  }
  const reached = new Set(terminals.filter((t) => far.has(t)));
  let bends = 0, junctions = 0;
  for (const [u, list] of tadj) {
    if (list.length >= 3 && !net.nodes[u].device) junctions++;
    if (list.length !== 2) continue;
    const [p, q] = list.map((e) => net.nodes[e.to].p);
    const o = net.nodes[u].p;
    const v1 = { x: o.x - p.x, y: o.y - p.y, z: o.z - p.z }, v2 = { x: q.x - o.x, y: q.y - o.y, z: q.z - o.z };
    const l1 = Math.hypot(v1.x, v1.y, v1.z), l2 = Math.hypot(v2.x, v2.y, v2.z);
    if (l1 > 1e-6 && l2 > 1e-6 && (v1.x * v2.x + v1.y * v2.y + v1.z * v2.z) / (l1 * l2) < 0.9) bends++;
  }
  return {
    edges, reached,
    lengthM: edges.reduce((sum, e) => sum + e[2], 0),
    farthestM: Math.max(0, ...[...reached].map((t) => far.get(t)!)),
    bends, junctions,
  };
}
