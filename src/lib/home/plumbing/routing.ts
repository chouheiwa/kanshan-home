// 水路正交走线引擎：
// - 冷水 / 热水：沿墙顶部通道（水走顶，冷水 H-0.16m、热水 H-0.22m，避免与强电顶部通道 H-0.10m 冲突），竖直落到用水点位。
// - 排水：沿墙底（y = 0.05m）重力坡度走管，支持多根排水立管（每个排水点自动选择最近可达立管），穿越干区（客厅/卧室）施加高惩罚。
// - 疑似承重墙与防空房（shelterRoomId）一律不穿、不走。
import { distanceToEdge } from "../importPlan";
import type { Floorplan, ImportedFloorplan, Pt, Room, WallClue } from "../types";
import { routeTree, type Network, type P3 } from "../electric/routing";
import { along, dist, doorsOf, project, wallAt, type Wall, type WallIndex } from "../electric/walls";
import type { PlumbFixture } from "./fixtures";

export const PLUMB_INSET = 0.08;
const DOOR_PENALTY = 0.3;
const WALL_PENALTY = 0.9;
const DRY_ROOM_MULTIPLIER = 4.0; // 重力排水尽量留在湿区，穿干区成本 ×4

const WET_KINDS = new Set<Room["kind"]>(["bathroom", "kitchen", "balcony"]);

function crossesClue(a: Pt, b: Pt, clue: WallClue): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const opposite = (x: number, y: number) => (x < -1e-7 && y > 1e-7) || (x > 1e-7 && y < -1e-7);
  return opposite(side(clue.a, clue.b, a), side(clue.a, clue.b, b)) && opposite(side(a, b, clue.a), side(a, b, clue.b));
}

function inset(walls: Wall[], d: number): Pt[] {
  return walls.map((w, i) => {
    const prev = walls[(i + walls.length - 1) % walls.length];
    const n1 = prev.n, n2 = w.n;
    const k = 1 + n1.x * n2.x + n1.z * n2.z;
    const m = k < 0.2 ? { x: n2.x * d, z: n2.z * d } : { x: ((n1.x + n2.x) * d) / k, z: ((n1.z + n2.z) * d) / k };
    return { x: w.a.x + m.x, z: w.a.z + m.z };
  });
}

export type PlumbNetworkOpts = {
  bandY: number;
  shelter?: string;
  penalizeDryRooms?: boolean;
};

/** 构建水路正交沿墙通道图 */
export function buildPlumbNetwork(fp: Floorplan, idx: WallIndex, fixtures: PlumbFixture[], opts: PlumbNetworkOpts): Network & { nodeRoom: string[] } {
  const clues = ((fp as Partial<ImportedFloorplan>).wallClues ?? []).filter((c) => c.reason === "label" || c.reason === "thick");
  const roomKind = new Map(fp.rooms.map((r) => [r.id, r.kind]));
  const nodes: Network["nodes"] = [];
  const nodeRoom: string[] = [];
  const adj: Network["adj"] = [];
  const deviceNode = new Map<string, number>();

  const add = (p: P3, roomId: string, device?: string) => {
    nodes.push(device ? { p, device } : { p });
    nodeRoom.push(roomId);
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

  type Ring = { wall: Wall; a: Pt; b: Pt; stops: { t: number; node: number }[] };
  const rings = new Map<Wall, Ring>();
  for (const room of fp.rooms) {
    if (room.id === opts.shelter) continue;
    const walls = idx.byRoom.get(room.id) ?? [];
    if (walls.length < 3) continue;
    const pts = inset(walls, PLUMB_INSET);
    const corner = pts.map((p) => add({ x: p.x, y: opts.bandY, z: p.z }, room.id));
    walls.forEach((w, i) => {
      const j = (i + 1) % walls.length;
      rings.set(w, { wall: w, a: pts[i], b: pts[j], stops: [{ t: 0, node: corner[i] }, { t: 1, node: corner[j] }] });
    });
  }

  const stop = (w: Wall, s: number) => {
    const ring = rings.get(w);
    if (!ring) return -1;
    const p = { x: w.a.x + w.u.x * s + w.n.x * PLUMB_INSET, z: w.a.z + w.u.z * s + w.n.z * PLUMB_INSET };
    const rx = ring.b.x - ring.a.x, rz = ring.b.z - ring.a.z;
    const t = Math.max(0.001, Math.min(0.999, ((p.x - ring.a.x) * rx + (p.z - ring.a.z) * rz) / (rx * rx + rz * rz || 1)));
    const near = ring.stops.find((x) => Math.abs(x.t - t) * Math.hypot(rx, rz) < 0.01);
    if (near) return near.node;
    const node = add({ x: ring.a.x + rx * t, y: opts.bandY, z: ring.a.z + rz * t }, w.roomId);
    ring.stops.push({ t, node });
    return node;
  };

  // 门洞连接
  for (const room of fp.rooms) {
    if (room.id === opts.shelter) continue;
    for (const d of doorsOf(fp, idx, room.id)) {
      if (!d.other || d.other.roomId === opts.shelter || room.id > d.other.roomId || nearClue(d.at)) continue;
      const a = stop(d.wall, d.s), b = stop(d.other, project(d.other, d.at).s);
      if (a >= 0 && b >= 0) {
        const len = dist(flat(a), flat(b));
        link(a, b, len, len + DOOR_PENALTY);
      }
    }
  }
  // 普通隔墙穿管（避开疑似承重墙和门洞）
  for (const sp of idx.shared) {
    if (sp.a.roomId === opts.shelter || sp.b.roomId === opts.shelter) continue;
    const span = sp.s1 - sp.s0;
    const at = span > 0.8 ? [sp.s0 + 0.3, (sp.s0 + sp.s1) / 2, sp.s1 - 0.3] : [(sp.s0 + sp.s1) / 2];
    for (const s of at) {
      const p = along(sp.a, s);
      if (nearClue(p) || fp.doors.some((d) => dist(d, p) < 0.6)) continue;
      const a = stop(sp.a, s), b = stop(sp.b, project(sp.b, p).s);
      if (a >= 0 && b >= 0) {
        const len = dist(flat(a), flat(b));
        link(a, b, len, len + WALL_PENALTY);
      }
    }
  }

  // 挂接所有水路器具与起点
  for (const fx of fixtures) {
    if (fx.roomId === opts.shelter) continue;
    const node = add({ x: fx.at.x, y: fx.h, z: fx.at.z }, fx.roomId, fx.id);
    deviceNode.set(fx.id, node);
    if (fx.mount === "wall" && fx.wall !== undefined && fx.s !== undefined) {
      const w = wallAt(idx, fx.roomId, fx.wall);
      const top = w ? stop(w, fx.s) : -1;
      if (top >= 0) {
        const d = Math.abs(opts.bandY - fx.h) + PLUMB_INSET;
        link(node, top, d, d);
      }
      continue;
    }
    // 地面点位（地漏 / 立管 / 未贴墙起点）：垂直接到同房间最近墙的通道
    const walls = idx.byRoom.get(fx.roomId) ?? [];
    const best = walls.map((w) => {
      const s = Math.max(0.05, Math.min(w.len - 0.05, project(w, fx.at).s));
      const foot = along(w, s);
      return { w, s, d: dist(foot, fx.at) };
    }).filter((c) => !blocked(fx.at, along(c.w, c.s))).sort((a, b) => a.d - b.d)[0];
    if (!best) continue;
    const top = stop(best.w, best.s);
    const run = Math.max(0, best.d - PLUMB_INSET) + Math.abs(opts.bandY - fx.h);
    if (top >= 0) link(node, top, run, run);
  }

  // 串起每段沿墙通道（重力排水穿干区加权）
  for (const ring of rings.values()) {
    ring.stops.sort((a, b) => a.t - b.t);
    const isDry = opts.penalizeDryRooms && !WET_KINDS.has(roomKind.get(ring.wall.roomId) ?? "other");
    const mult = isDry ? DRY_ROOM_MULTIPLIER : 1;
    for (let i = 1; i < ring.stops.length; i++) {
      const [a, b] = [ring.stops[i - 1].node, ring.stops[i].node];
      if (a === b || blocked(flat(a), flat(b))) continue;
      const len = dist(flat(a), flat(b));
      link(a, b, len, len * mult);
    }
  }

  return { nodes, nodeRoom, adj, deviceNode };
}

/** 单源最短路代价，用于多根排水立管时给每个排水点分配最近的立管 */
export function shortestCost(net: Network, root: number): number[] {
  const n = net.nodes.length;
  const d = Array<number>(n).fill(Infinity);
  const seen = new Uint8Array(n);
  d[root] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!seen[i] && d[i] < (u < 0 ? Infinity : d[u])) u = i;
    if (u < 0) break;
    seen[u] = 1;
    for (const e of net.adj[u]) if (d[u] + e.cost < d[e.to]) d[e.to] = d[u] + e.cost;
  }
  return d;
}

/** 路由一棵水管树，并返回经过的房间、逐边管径（仅通向马桶的干管按 DN110，其余支管按 DN50）与逐终端精确最大落差 */
export function routePlumbTree(
  net: Network & { nodeRoom: string[] },
  root: number,
  terminals: number[],
  toiletNodes?: Set<number>,
) {
  const tree = routeTree(net, root, terminals);
  const rooms = new Set<string>();

  // 建树邻接表并从 root BFS 定父子关系，用于自底向上标记 DN110 干管和逐终端计算坡度落差
  const adj = new Map<number, { to: number; len: number }[]>();
  const segLen = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  for (const [a, b] of tree.edges) {
    const len = segLen(net.nodes[a].p, net.nodes[b].p);
    adj.set(a, [...(adj.get(a) ?? []), { to: b, len }]);
    adj.set(b, [...(adj.get(b) ?? []), { to: a, len }]);
  }
  const parent = new Map<number, number>();
  const depthLen = new Map<number, number>([[root, 0]]);
  const order: number[] = [root];
  for (let i = 0; i < order.length; i++) {
    const u = order[i];
    for (const { to, len } of adj.get(u) ?? []) {
      if (to === parent.get(u) || depthLen.has(to)) continue;
      parent.set(to, u);
      depthLen.set(to, depthLen.get(u)! + len);
      order.push(to);
    }
  }
  const hasToiletBelow = new Set<number>();
  if (toiletNodes?.size) {
    for (let i = order.length - 1; i >= 0; i--) {
      const u = order[i];
      if (toiletNodes.has(u)) hasToiletBelow.add(u);
      if (hasToiletBelow.has(u)) {
        const p = parent.get(u);
        if (p !== undefined) hasToiletBelow.add(p);
      }
    }
  }

  let drain50M = 0;
  let drain110M = 0;
  const segments = tree.edges.map(([a, b]) => {
    rooms.add(net.nodeRoom[a]);
    rooms.add(net.nodeRoom[b]);
    const child = parent.get(b) === a ? b : a;
    const dn: 50 | 110 | undefined = toiletNodes ? (hasToiletBelow.has(child) ? 110 : 50) : undefined;
    const len = segLen(net.nodes[a].p, net.nodes[b].p);
    if (dn === 110) drain110M += len;
    else if (dn === 50) drain50M += len;
    return dn ? { a: net.nodes[a].p, b: net.nodes[b].p, dn } : { a: net.nodes[a].p, b: net.nodes[b].p };
  });

  // 逐终端计算所需落差：马桶支路按 1.5% (15 mm/m)，普通排水按 2% (20 mm/m)，取最大值
  let maxFallMm = 0;
  if (toiletNodes) {
    for (const t of terminals) {
      const d = depthLen.get(t);
      if (d === undefined) continue;
      const slope = toiletNodes.has(t) ? 15 : 20;
      maxFallMm = Math.max(maxFallMm, Math.round(d * slope));
    }
  }

  return { ...tree, rooms: [...rooms], segments, drain50M, drain110M, maxFallMm };
}
