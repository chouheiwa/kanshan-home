// 电线走线：多通道正交沿墙通道图（支持水走顶电走地 / 全走顶横平竖直 / 活线大弯点对点）+ 每个回路一棵树。
// 每个回路分配独立平行通道（28mm 间距），彻底消除 3D 重叠闪烁，并精确统计线管米数与墙面竖向开槽米数。
import { distanceToEdge } from "../importPlan";
import { pointInPolygon } from "../layout";
import type { Floorplan, ImportedFloorplan, Pt, RoutingMode, WallClue } from "../types";
import type { ElecPoint } from "./fixtures";
import { along, dist, doorsOf, project, wallAt, type Wall, type WallIndex } from "./walls";

export type P3 = { x: number; y: number; z: number };
type Edge = { to: number; cost: number; len: number };
export type Network = { nodes: { p: P3; device?: string; isWallFace?: boolean }[]; adj: Edge[][]; deviceNode: Map<string, number> };

export const INSET = 0.06;
export const LANE_PITCH = 0.028; // 28mm parallel conduit pitch (DN16/DN20 pipe + clamp clearance)
const DOOR_PENALTY = 0.3; // 门洞上方/门槛穿过
const WALL_PENALTY = 0.8; // 普通隔墙穿孔

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function crossesClue(a: Pt, b: Pt, clue: WallClue): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const opposite = (x: number, y: number) => (x < -1e-7 && y > 1e-7) || (x > 1e-7 && y < -1e-7);
  return opposite(side(clue.a, clue.b, a), side(clue.a, clue.b, b)) && opposite(side(a, b, clue.a), side(a, b, clue.b));
}

function segmentInsidePolygon(a: Pt, b: Pt, poly: Pt[]): boolean {
  for (const t of [0.2, 0.5, 0.8]) {
    if (!pointInPolygon({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, poly)) return false;
  }
  return true;
}

/** 房间多边形向内缩 d（斜接），第 i 个点对应原多边形第 i 个顶点 */
function inset(walls: Wall[], d: number): Pt[] {
  return walls.map((w, i) => {
    const prev = walls[(i + walls.length - 1) % walls.length];
    const n1 = prev.n, n2 = w.n;
    const k = 1 + n1.x * n2.x + n1.z * n2.z;
    const m = k < 0.2 ? { x: n2.x * d, z: n2.z * d } : { x: ((n1.x + n2.x) * d) / k, z: ((n1.z + n2.z) * d) / k };
    return { x: r3(w.a.x + m.x), z: r3(w.a.z + m.z) };
  });
}

export type BuildNetworkOpts = {
  H: number;
  install: string;
  shelter?: string;
  panel?: ElecPoint;
  bandY?: number;
  insetM?: number;
  /** Column index (0..15) for side-by-side 28–32mm conduit combing through doorways & shared walls */
  laneCol?: number;
  /** Optional total parallel lanes for symmetric doorway comb centering */
  laneCount?: number;
  /** Optional lateral shift (m) for doorway/wall pass-through separation (e.g. strong vs weak >=150mm) */
  passOffsetM?: number;
  includeData?: boolean;
  routingMode?: RoutingMode;
};

export function buildNetwork(fp: Floorplan, idx: WallIndex, points: ElecPoint[], opts: BuildNetworkOpts): Network {
  const band = r3(opts.bandY ?? opts.H - 0.045);
  const laneInset = Math.max(0.04, Math.min(0.56, opts.insetM ?? INSET));
  const centerIdx = opts.laneCount !== undefined ? (opts.laneCount - 1) * 0.5 : 2;
  const rawStagger = opts.laneCol !== undefined ? (opts.laneCol - centerIdx) * LANE_PITCH : 0;
  const passStagger = Math.max(-0.36, Math.min(0.36, rawStagger + (opts.passOffsetM ?? 0)));
  const isPointToPoint = opts.routingMode === "point_to_point";
  const crossCost = opts.install === "trunking" ? 2 : 1; // 明线槽横穿天花中间难看，代价加倍
  const clues = ((fp as Partial<ImportedFloorplan>).wallClues ?? []).filter((c) => c.reason === "label" || c.reason === "thick");
  const nodes: Network["nodes"] = [];
  const adj: Edge[][] = [];
  const deviceNode = new Map<string, number>();
  const add = (p: P3, device?: string, isWallFace?: boolean) => {
    nodes.push({ p: { x: r3(p.x), y: r3(p.y), z: r3(p.z) }, ...(device ? { device } : {}), ...(isWallFace ? { isWallFace } : {}) });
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

  // 每段墙对应一段沿墙通道，通道上挂着若干节点（按沿墙比例 t 排序后串起来）
  type Ring = { wall: Wall; a: Pt; b: Pt; insetD: number; stops: { t: number; node: number }[] };
  const rings = new Map<Wall, Ring>();
  const roomChannelNodes = new Map<string, number[]>();
  for (const room of fp.rooms) {
    if (room.id === opts.shelter) continue;
    const walls = idx.byRoom.get(room.id) ?? [];
    if (walls.length < 3) continue;
    const xs = room.polygon.map((p) => p.x);
    const zs = room.polygon.map((p) => p.z);
    const minSpan = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const roomInset = Math.min(laneInset, Math.max(0.04, minSpan * 0.42));
    const pts = inset(walls, roomInset);
    const corner = pts.map((p) => add({ x: p.x, y: band, z: p.z }));
    roomChannelNodes.set(room.id, [...corner]);
    walls.forEach((w, i) => {
      const j = (i + 1) % walls.length;
      rings.set(w, { wall: w, a: pts[i], b: pts[j], insetD: roomInset, stops: [{ t: 0, node: corner[i] }, { t: 1, node: corner[j] }] });
    });
  }
  /** 在墙 w 的通道上、沿墙距离 s 处挂一个节点 */
  const stop = (w: Wall, s: number) => {
    const ring = rings.get(w);
    if (!ring) return -1;
    const p = { x: w.a.x + w.u.x * s + w.n.x * ring.insetD, z: w.a.z + w.u.z * s + w.n.z * ring.insetD };
    const rx = ring.b.x - ring.a.x, rz = ring.b.z - ring.a.z;
    const t = Math.max(0.001, Math.min(0.999, ((p.x - ring.a.x) * rx + (p.z - ring.a.z) * rz) / (rx * rx + rz * rz || 1)));
    const near = ring.stops.find((x) => Math.abs(x.t - t) * Math.hypot(rx, rz) < 0.008);
    if (near) return near.node;
    const node = add({ x: ring.a.x + rx * t, y: band, z: ring.a.z + rz * t });
    ring.stops.push({ t, node });
    roomChannelNodes.get(w.roomId)?.push(node);
    return node;
  };

  // 门洞连接：门两侧房间的通道正交相连（多路并行穿门按 28mm 排布成梳状，零重叠）
  for (const room of fp.rooms) {
    if (room.id === opts.shelter) continue;
    for (const d of doorsOf(fp, idx, room.id)) {
      if (!d.other || d.other.roomId === opts.shelter || room.id > d.other.roomId || nearClue(d.at)) continue;
      const ds = Math.max(0.12, Math.min(d.wall.len - 0.12, d.s + passStagger));
      const dp = along(d.wall, ds);
      const a = stop(d.wall, ds), b = stop(d.other, project(d.other, dp).s);
      if (a >= 0 && b >= 0) link(a, b, dist(flat(a), flat(b)), dist(flat(a), flat(b)) + DOOR_PENALTY);
    }
  }
  // 普通隔墙穿孔：共用墙段两端和中间各一个候选（同样按 28mm 排布）
  for (const sp of idx.shared) {
    if (sp.a.roomId === opts.shelter || sp.b.roomId === opts.shelter) continue;
    const span = sp.s1 - sp.s0;
    const at = span > 0.8 ? [sp.s0 + 0.3, (sp.s0 + sp.s1) / 2, sp.s1 - 0.3] : [(sp.s0 + sp.s1) / 2];
    for (const rawS of at) {
      const s = Math.max(sp.s0 + 0.08, Math.min(sp.s1 - 0.08, rawS + passStagger));
      const p = along(sp.a, s);
      if (nearClue(p) || fp.doors.some((d) => dist(d, p) < 0.6)) continue;
      const a = stop(sp.a, s), b = stop(sp.b, project(sp.b, p).s);
      if (a >= 0 && b >= 0) link(a, b, dist(flat(a), flat(b)), dist(flat(a), flat(b)) + WALL_PENALTY);
    }
  }

  // 点位：墙上的点用「墙面竖向开槽 → 水平垂直出墙短段」两段正交 L 弯接到沿墙通道
  const all = opts.panel ? [opts.panel, ...points] : points;
  for (const pt of all) {
    if (pt.roomId === opts.shelter || (!opts.includeData && pt.cls === "data")) continue;
    const walls = idx.byRoom.get(pt.roomId) ?? [];
    const node = add({ x: pt.at.x, y: pt.h, z: pt.at.z }, pt.id, pt.mount === "wall");
    deviceNode.set(pt.id, node);
    if (pt.mount === "wall") {
      const w = wallAt(idx, pt.roomId, pt.wall);
      const top = w ? stop(w, pt.s!) : -1;
      if (top >= 0) {
        const vertLen = Math.abs(band - pt.h);
        const horizLen = dist(pt.at, flat(top));
        if (vertLen > 0.015 && horizLen > 0.015) {
          // 显式 L 弯拐点（墙面处 y = band），保证竖向开槽纯竖直、出墙短段纯水平且横平竖直
          const elbow = add({ x: pt.at.x, y: band, z: pt.at.z }, undefined, true);
          link(node, elbow, vertLen, vertLen);
          link(elbow, top, horizLen, horizLen);
        } else {
          link(node, top, vertLen + horizLen, vertLen + horizLen);
        }
      }
      continue;
    }
    const best = walls.map((w) => {
      const s = Math.max(0.05, Math.min(w.len - 0.05, project(w, pt.at).s));
      const foot = along(w, s);
      return { w, s, d: dist(foot, pt.at) };
    }).filter((c) => !blocked(pt.at, along(c.w, c.s))).sort((a, b) => a.d - b.d)[0];
    if (!best) continue;
    const top = stop(best.w, best.s);
    if (top < 0) continue;
    // Universal physics invariant across all 5 regions:
    // 天花点位（顶灯/排气扇/吸顶AP/电动晾衣架）必须从上方顶面线管通过八角接线盒「严格向下」引出到灯具顶部：
    // conduitY >= pt.h + 0.06m 且最终竖向支段 fromY > toY。
    const minDropM = 0.06;
    const runH = dist(pt.at, flat(top));
    if (band >= pt.h + minDropM) {
      const dropV = r3(band - pt.h);
      if (runH > 0.015) {
        const ceilKnee = add({ x: pt.at.x, y: band, z: pt.at.z });
        link(ceilKnee, node, dropV, dropV);
        link(top, ceilKnee, runH, runH * crossCost);
      } else {
        link(top, node, dropV, dropV);
      }
    } else {
      // 当前回路主干低于天花灯具（如水走顶电走地下的阳台电动晾衣架、或 H-0.45 弱电顶带下的吸顶 AP）：
      // 先沿墙竖直上升至吊顶空腔（ceilRunY > pt.h + 0.06m），再水平穿顶至点位正上方，最后严格向下下引至器具顶部。
      const ceilRunY = r3(Math.min(opts.H - 0.03, Math.max(pt.h + 0.095, band + minDropM)));
      const wallPos = flat(top);
      const wallRiser = add({ x: wallPos.x, y: ceilRunY, z: wallPos.z });
      const riseV = Math.abs(ceilRunY - band);
      const dropV = Math.max(0.02, r3(ceilRunY - pt.h));
      link(top, wallRiser, riseV, riseV);
      if (runH > 0.015) {
        const ceilKnee = add({ x: pt.at.x, y: ceilRunY, z: pt.at.z });
        link(wallRiser, ceilKnee, runH, runH * crossCost);
        link(ceilKnee, node, dropV, dropV);
      } else {
        link(wallRiser, node, dropV, dropV);
      }
    }
  }

  // 同一面墙上、同一高度的相邻低位点可以横向直连（电走顶/暗埋同墙短连）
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
      // 水走顶电走地时优先走地面通道再竖直上墙，避免横槽过长（仅允许 <= 0.65m 短横向跳线）
      if (band < 0.3 && len > 0.65) continue;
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

  // 活线大弯点对点模式：同一房间内无承重墙阻挡时，允许沿地面/顶面大弯斜向捷径直连
  if (isPointToPoint) {
    for (const room of fp.rooms) {
      if (room.id === opts.shelter) continue;
      const ch = roomChannelNodes.get(room.id) ?? [];
      for (let i = 0; i < ch.length; i++) {
        for (let j = i + 1; j < ch.length; j++) {
          const pa = flat(ch[i]), pb = flat(ch[j]);
          const d = dist(pa, pb);
          if (d < 0.25) continue;
          if (!blocked(pa, pb) && segmentInsidePolygon(pa, pb, room.polygon)) {
            link(ch[i], ch[j], d, d * 0.92);
          }
        }
      }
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

export type Tree = {
  edges: [number, number, number][];
  reached: Set<number>;
  lengthM: number;
  chaseM: number;
  farthestM: number;
  bends: number;
  junctions: number;
};

/**
 * 将点对点大弯模式下的 90° 水平锐角折弯替换为 45° 大弯倒角段（利于穿线抽换）
 */
export function sweepHorizontalBends(segments: { a: P3; b: P3 }[], chamferM = 0.16): { a: P3; b: P3 }[] {
  if (segments.length < 2) return segments;
  const keyOf = (p: P3) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)},${Math.round(p.z * 1000)}`;
  const deg = new Map<string, number>();
  for (const s of segments) {
    const ka = keyOf(s.a), kb = keyOf(s.b);
    deg.set(ka, (deg.get(ka) ?? 0) + 1);
    deg.set(kb, (deg.get(kb) ?? 0) + 1);
  }

  // Group horizontal segments into chains by degree-2 junctions
  const segList = segments.map((s) => ({ a: { ...s.a }, b: { ...s.b } }));
  const added: { a: P3; b: P3 }[] = [];

  for (let i = 0; i < segList.length; i++) {
    for (let j = i + 1; j < segList.length; j++) {
      const s1 = segList[i], s2 = segList[j];
      if (Math.abs(s1.a.y - s1.b.y) > 0.02 || Math.abs(s2.a.y - s2.b.y) > 0.02 || Math.abs(s1.a.y - s2.a.y) > 0.02) continue;
      // Find shared endpoint
      let shared: P3 | null = null;
      let end1: "a" | "b" = "b";
      let end2: "a" | "b" = "a";
      if (keyOf(s1.b) === keyOf(s2.a)) { shared = s1.b; end1 = "b"; end2 = "a"; }
      else if (keyOf(s1.b) === keyOf(s2.b)) { shared = s1.b; end1 = "b"; end2 = "b"; }
      else if (keyOf(s1.a) === keyOf(s2.a)) { shared = s1.a; end1 = "a"; end2 = "a"; }
      else if (keyOf(s1.a) === keyOf(s2.b)) { shared = s1.a; end1 = "a"; end2 = "b"; }
      if (!shared || (deg.get(keyOf(shared)) ?? 0) !== 2) continue;

      const other1 = end1 === "b" ? s1.a : s1.b;
      const other2 = end2 === "a" ? s2.b : s2.a;
      const v1x = other1.x - shared.x, v1z = other1.z - shared.z;
      const v2x = other2.x - shared.x, v2z = other2.z - shared.z;
      const l1 = Math.hypot(v1x, v1z), l2 = Math.hypot(v2x, v2z);
      if (l1 < chamferM * 2.2 || l2 < chamferM * 2.2) continue;
      const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
      if (Math.abs(dot) > 0.35) continue; // only chamfer ~90 deg turns

      const p1: P3 = { x: r3(shared.x + (v1x / l1) * chamferM), y: shared.y, z: r3(shared.z + (v1z / l1) * chamferM) };
      const p2: P3 = { x: r3(shared.x + (v2x / l2) * chamferM), y: shared.y, z: r3(shared.z + (v2z / l2) * chamferM) };
      if (end1 === "b") s1.b = p1; else s1.a = p1;
      if (end2 === "a") s2.a = p2; else s2.b = p2;
      added.push({ a: p1, b: p2 });
      deg.set(keyOf(shared), 0); // mark consumed
    }
  }
  return [...segList, ...added];
}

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
    const branch: [number, number, number][] = [];
    for (let v = hit; !inTree.has(v); v = prev[v]) {
      branch.push([prev[v], v, prevLen[v]]);
      inTree.add(v);
    }
    branch.reverse();
    edges.push(...branch);
    remaining.delete(hit);
  }

  // 长度、墙面竖向开槽米数、离配电箱最远的点、弯头和分支接线盒
  const tadj = new Map<number, { to: number; len: number }[]>();
  let chaseM = 0;
  for (const [a, b, len] of edges) {
    tadj.set(a, [...(tadj.get(a) ?? []), { to: b, len }]);
    tadj.set(b, [...(tadj.get(b) ?? []), { to: a, len }]);
    const pa = net.nodes[a].p, pb = net.nodes[b].p;
    const hDist = Math.hypot(pa.x - pb.x, pa.z - pb.z);
    const vDist = Math.abs(pa.y - pb.y);
    if (hDist < 0.03 && vDist > 0.02) chaseM += vDist;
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
    chaseM,
    farthestM: Math.max(0, ...[...reached].map((t) => far.get(t)!)),
    bends, junctions,
  };
}

export type RingTree = Tree & {
  ringClosed: boolean;
  returnEdges: [number, number, number][];
  returnLegM: number;
};

/**
 * HK EMSD CoP / SG SS 638 13A Ring Final Circuit (`13A 环形最终电路`):
 * Leaves DB (`root`) on the outgoing leg, chains every socket terminal in nearest-neighbor orthogonal order,
 * and explicitly closes the loop with a dedicated return leg (`last -> root`) penalizing already-used edges
 * so the return leg physically completes a loop around the floorplan back to DB.
 */
export function routeRingFinal(net: Network, root: number, terminals: number[]): RingTree {
  const uniqueTerms = [...new Set(terminals.filter((t) => t !== root))];
  if (!uniqueTerms.length) {
    return {
      edges: [],
      reached: new Set(),
      lengthM: 0,
      chaseM: 0,
      farthestM: 0,
      bends: 0,
      junctions: 0,
      ringClosed: false,
      returnEdges: [],
      returnLegM: 0,
    };
  }

  const own = new Set([root, ...uniqueTerms]);
  const n = net.nodes.length;
  const edgeKey = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);

  const shortestPath = (
    src: number,
    targets: Set<number>,
    penalizedEdges?: Set<string>,
    penaltyMult = 4.0,
  ): { hit: number; path: [number, number, number][] } | null => {
    const cost = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const prevLen = new Float64Array(n);
    const heap = new Heap();
    cost[src] = 0;
    heap.push(0, src);

    let hit = -1;
    while (heap.size) {
      const [c, u] = heap.pop();
      if (c > cost[u]) continue;
      if (u !== src && targets.has(u)) {
        hit = u;
        break;
      }
      if (u !== src && net.nodes[u].device && !own.has(u)) continue;
      for (const e of net.adj[u]) {
        if (net.nodes[e.to].device && !own.has(e.to)) continue;
        const mult = penalizedEdges?.has(edgeKey(u, e.to)) ? penaltyMult : 1;
        const next = c + e.cost * mult;
        if (next < cost[e.to]) {
          cost[e.to] = next;
          prev[e.to] = u;
          prevLen[e.to] = e.len;
          heap.push(next, e.to);
        }
      }
    }
    if (hit < 0) return null;
    const path: [number, number, number][] = [];
    for (let v = hit; v !== src; v = prev[v]) {
      path.push([prev[v], v, prevLen[v]]);
    }
    path.reverse();
    return { hit, path };
  };

  // 1. Outgoing chain: DB -> t1 -> t2 -> ... -> tk
  const remaining = new Set(uniqueTerms);
  const reached = new Set<number>();
  const outgoingEdges: [number, number, number][] = [];
  const usedEdgeKeys = new Set<string>();
  let cur = root;
  let cumulativeLen = 0;
  let maxLegFromDb = 0;
  let lastReached = root;

  while (remaining.size) {
    const res = shortestPath(cur, remaining);
    if (!res) break;
    for (const edge of res.path) {
      outgoingEdges.push(edge);
      usedEdgeKeys.add(edgeKey(edge[0], edge[1]));
      cumulativeLen += edge[2];
    }
    reached.add(res.hit);
    remaining.delete(res.hit);
    maxLegFromDb = Math.max(maxLegFromDb, cumulativeLen);
    cur = res.hit;
    lastReached = res.hit;
  }

  // Fallback for any disconnected clusters that could be reached directly from root
  if (remaining.size) {
    const fallback = routeTree(net, root, [...remaining]);
    for (const edge of fallback.edges) {
      outgoingEdges.push(edge);
      usedEdgeKeys.add(edgeKey(edge[0], edge[1]));
    }
    for (const r of fallback.reached) {
      reached.add(r);
      lastReached = r;
    }
  }

  // 2. Explicit return leg back to DB (`lastReached -> root`), preferring distinct return walls to close the ring
  let returnEdges: [number, number, number][] = [];
  let ringClosed = false;
  if (lastReached !== root) {
    const back = shortestPath(lastReached, new Set([root]), usedEdgeKeys, 4.0);
    if (back && back.path.length > 0) {
      returnEdges = back.path;
      ringClosed = true;
    }
  }

  const edges: [number, number, number][] = [...outgoingEdges, ...returnEdges];
  const returnLegM = returnEdges.reduce((sum, e) => sum + e[2], 0);
  const totalLengthM = edges.reduce((sum, e) => sum + e[2], 0);

  let chaseM = 0;
  const tadj = new Map<number, { to: number; len: number }[]>();
  const seenAdj = new Set<string>();
  for (const [a, b, len] of edges) {
    const pa = net.nodes[a].p, pb = net.nodes[b].p;
    const hDist = Math.hypot(pa.x - pb.x, pa.z - pb.z);
    const vDist = Math.abs(pa.y - pb.y);
    if (hDist < 0.03 && vDist > 0.02) chaseM += vDist;
    const ek = edgeKey(a, b);
    if (!seenAdj.has(ek)) {
      seenAdj.add(ek);
      tadj.set(a, [...(tadj.get(a) ?? []), { to: b, len }]);
      tadj.set(b, [...(tadj.get(b) ?? []), { to: a, len }]);
    }
  }

  let bends = 0;
  let junctions = 0;
  for (const [u, list] of tadj) {
    if (list.length >= 3 && !net.nodes[u].device) junctions++;
    if (list.length !== 2) continue;
    const [p, q] = list.map((e) => net.nodes[e.to].p);
    const o = net.nodes[u].p;
    const v1 = { x: o.x - p.x, y: o.y - p.y, z: o.z - p.z };
    const v2 = { x: q.x - o.x, y: q.y - o.y, z: q.z - o.z };
    const l1 = Math.hypot(v1.x, v1.y, v1.z), l2 = Math.hypot(v2.x, v2.y, v2.z);
    if (l1 > 1e-6 && l2 > 1e-6 && (v1.x * v2.x + v1.y * v2.y + v1.z * v2.z) / (l1 * l2) < 0.9) bends++;
  }

  // On a closed ring final circuit, worst-case electrical distance to midpoint is half the total loop length
  const farthestM = ringClosed ? totalLengthM / 2 : maxLegFromDb;

  return {
    edges,
    reached,
    lengthM: totalLengthM,
    chaseM,
    farthestM,
    bends,
    junctions,
    ringClosed,
    returnEdges,
    returnLegM,
  };
}
