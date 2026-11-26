// 水路正交走线引擎（遵循 GB/T 50786-2012 & GB/T 50106-2010 与 5 区域水电规范）：
// - 冷水 / 热水：水走顶且严格「电上水下 + 热上冷下」（热水管 RH 在 H-0.22m，冷水管 J 在 H-0.34m，垂直分离 120mm 防冷管冷凝水滴落），混水阀双竖管遵循「左热右冷 150mm」标准间距。
// - 日本「さや管ヘッダー工法」：集中分水器（Header Box）向每个用水点发出独立无接头保护鞘管 PEX 星型直连（墙内零三通 tees = 0）。
// - 排水：沿墙底连续单调重力坡度（DN110 干管 1.5%、DN50 支管 2.0%）流向主排污立管，带显式存水弯竖直落管，穿干区成本 ×4。
// - 疑似承重墙与防空房（shelterRoomId）一律不穿、不走。
import { distanceToEdge } from "../importPlan";
import type { Floorplan, ImportedFloorplan, Pt, Room, WallClue } from "../types";
import { routeTree, type Network, type P3 } from "../electric/routing";
import { along, dist, doorsOf, project, wallAt, type Wall, type WallIndex } from "../electric/walls";
import type { PlumbFixture } from "./fixtures";

export const PLUMB_INSET = 0.08;
export const MIXER_HALF_SPACING = 0.075; // 150mm total left-hot / right-cold spacing
const DOOR_PENALTY = 0.3;
const WALL_PENALTY = 0.9;
const DRY_ROOM_MULTIPLIER = 4.0; // 重力排水尽量留在湿区，穿干区成本 ×4

const WET_KINDS = new Set<Room["kind"]>(["bathroom", "kitchen", "balcony", "laundry"]);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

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
    return { x: r3(w.a.x + m.x), z: r3(w.a.z + m.z) };
  });
}

/**
 * Facing the wall from inside the room (looking along -n with Y up), right vector is (-n) × (0,1,0) = (n.z, -n.x).
 * Returns +1 if wall tangent `u` points to the right, -1 if `u` points to the left.
 */
function wallRightSign(w: Wall): 1 | -1 {
  const dot = w.u.x * w.n.z - w.u.z * w.n.x;
  return dot >= 0 ? 1 : -1;
}

export type PlumbNetworkOpts = {
  bandY: number;
  insetM?: number;
  shelter?: string;
  penalizeDryRooms?: boolean;
  /** Offset wall-mounted dual-supply mixer drops: "hot" -> left -75mm, "cold" -> right +75mm (150mm total) */
  mixerSide?: "cold" | "hot";
};

/** 构建水路正交沿墙通道图 */
export function buildPlumbNetwork(
  fp: Floorplan,
  idx: WallIndex,
  fixtures: PlumbFixture[],
  opts: PlumbNetworkOpts,
): Network & { nodeRoom: string[]; fixtureNodeIds: Set<number> } {
  const clues = ((fp as Partial<ImportedFloorplan>).wallClues ?? []).filter((c) => c.reason === "label" || c.reason === "thick");
  const roomKind = new Map(fp.rooms.map((r) => [r.id, r.kind]));
  const pipeInset = Math.max(0.05, Math.min(0.22, opts.insetM ?? PLUMB_INSET));
  const nodes: Network["nodes"] = [];
  const nodeRoom: string[] = [];
  const adj: Network["adj"] = [];
  const deviceNode = new Map<string, number>();
  const fixtureNodeIds = new Set<number>();

  const add = (p: P3, roomId: string, device?: string) => {
    nodes.push(device ? { p: { x: r3(p.x), y: r3(p.y), z: r3(p.z) }, device } : { p: { x: r3(p.x), y: r3(p.y), z: r3(p.z) } });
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

  type Ring = { wall: Wall; a: Pt; b: Pt; insetD: number; stops: { t: number; node: number }[] };
  const rings = new Map<Wall, Ring>();
  for (const room of fp.rooms) {
    if (room.id === opts.shelter) continue;
    const walls = idx.byRoom.get(room.id) ?? [];
    if (walls.length < 3) continue;
    const xs = room.polygon.map((p) => p.x);
    const zs = room.polygon.map((p) => p.z);
    const minSpan = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const roomInset = Math.min(pipeInset, Math.max(0.05, minSpan * 0.28));
    const pts = inset(walls, roomInset);
    const corner = pts.map((p) => add({ x: p.x, y: opts.bandY, z: p.z }, room.id));
    walls.forEach((w, i) => {
      const j = (i + 1) % walls.length;
      rings.set(w, { wall: w, a: pts[i], b: pts[j], insetD: roomInset, stops: [{ t: 0, node: corner[i] }, { t: 1, node: corner[j] }] });
    });
  }

  const stop = (w: Wall, s: number) => {
    const ring = rings.get(w);
    if (!ring) return -1;
    const p = { x: w.a.x + w.u.x * s + w.n.x * ring.insetD, z: w.a.z + w.u.z * s + w.n.z * ring.insetD };
    const rx = ring.b.x - ring.a.x, rz = ring.b.z - ring.a.z;
    const t = Math.max(0.001, Math.min(0.999, ((p.x - ring.a.x) * rx + (p.z - ring.a.z) * rz) / (rx * rx + rz * rz || 1)));
    const near = ring.stops.find((x) => Math.abs(x.t - t) * Math.hypot(rx, rz) < 0.008);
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

  // 挂接所有水路器具与起点（冷热混水点按左热右冷 150mm 分离双竖管）
  for (const fx of fixtures) {
    if (fx.roomId === opts.shelter) continue;
    if (fx.mount === "wall" && fx.wall !== undefined && fx.s !== undefined) {
      const w = wallAt(idx, fx.roomId, fx.wall);
      let effectiveS = fx.s;
      let effectiveAt = fx.at;
      if (w && opts.mixerSide && fx.systems.includes("cold") && fx.systems.includes("hot") && fx.kind !== "water_heater") {
        const sign = wallRightSign(w) * (opts.mixerSide === "cold" ? 1 : -1);
        effectiveS = Math.max(0.12, Math.min(w.len - 0.12, fx.s + sign * MIXER_HALF_SPACING));
        effectiveAt = along(w, effectiveS);
      }
      const node = add({ x: effectiveAt.x, y: fx.h, z: effectiveAt.z }, fx.roomId, fx.id);
      deviceNode.set(fx.id, node);
      fixtureNodeIds.add(node);
      const top = w ? stop(w, effectiveS) : -1;
      if (top >= 0) {
        const vertLen = Math.abs(opts.bandY - fx.h);
        const horizLen = dist(effectiveAt, flat(top));
        if (vertLen > 0.015 && horizLen > 0.015) {
          const elbow = add({ x: effectiveAt.x, y: opts.bandY, z: effectiveAt.z }, fx.roomId);
          link(node, elbow, vertLen, vertLen);
          link(elbow, top, horizLen, horizLen);
        } else {
          link(node, top, vertLen + horizLen, vertLen + horizLen);
        }
      }
      continue;
    }

    // 地面点位（地漏 / 立管 / 未贴墙起点）：垂直接到同房间最近墙的通道
    const node = add({ x: fx.at.x, y: fx.h, z: fx.at.z }, fx.roomId, fx.id);
    deviceNode.set(fx.id, node);
    fixtureNodeIds.add(node);
    const walls = idx.byRoom.get(fx.roomId) ?? [];
    const best = walls.map((w) => {
      const s = Math.max(0.05, Math.min(w.len - 0.05, project(w, fx.at).s));
      const foot = along(w, s);
      return { w, s, d: dist(foot, fx.at) };
    }).filter((c) => !blocked(fx.at, along(c.w, c.s))).sort((a, b) => a.d - b.d)[0];
    if (!best) continue;
    const top = stop(best.w, best.s);
    const run = Math.max(0, best.d - pipeInset) + Math.abs(opts.bandY - fx.h);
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

  return { nodes, nodeRoom, adj, deviceNode, fixtureNodeIds };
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

/**
 * 路由一棵水管树，返回经过的房间、逐边管径（DN110/DN50）、精确最大落差、
 * 以及连续单调重力坡度标高（排水树从每个存水弯竖直落管，沿支管按 1.5%–2.0% 单调降坡流向立管）。
 */
export function routePlumbTree(
  net: Network & { nodeRoom: string[]; fixtureNodeIds?: Set<number> },
  root: number,
  terminals: number[],
  toiletNodes?: Set<number>,
) {
  const tree = routeTree(net, root, terminals);
  const rooms = new Set<string>();
  const isDrain = toiletNodes !== undefined;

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

  // 重力排水树：从立管 root (y = 0.03m) 向上游按 1.5% (DN110) / 2.0% (DN50) 连续单调抬升标高
  const slopedY = new Map<number, number>();
  if (isDrain) {
    const terminalSet = new Set(terminals);
    slopedY.set(root, 0.03);
    for (const u of order) {
      if (u === root) continue;
      const p = parent.get(u)!;
      const pY = slopedY.get(p) ?? 0.03;
      const pa = net.nodes[p].p;
      const pb = net.nodes[u].p;
      const hLen = Math.hypot(pb.x - pa.x, pb.z - pa.z);
      const slope = hasToiletBelow.has(u) ? 0.015 : 0.02;
      if (terminalSet.has(u)) {
        // 终端存水弯保留自身离地高度（至少高于上游坡度管顶 20mm，确保有显式竖直落管）
        const floorTarget = pY + hLen * slope;
        slopedY.set(u, Math.max(net.nodes[u].p.y, floorTarget + 0.02));
      } else {
        slopedY.set(u, r3(pY + hLen * slope));
      }
    }
  }

  const posOf = (u: number): P3 => {
    const base = net.nodes[u].p;
    if (!isDrain) return base;
    return { x: base.x, y: r3(slopedY.get(u) ?? base.y), z: base.z };
  };

  let drain50M = 0;
  let drain110M = 0;
  const segments: { a: P3; b: P3; dn?: 50 | 110 }[] = [];
  const terminalSet = new Set(terminals);

  for (const [rawA, rawB] of tree.edges) {
    rooms.add(net.nodeRoom[rawA]);
    rooms.add(net.nodeRoom[rawB]);
    const isParentAB = parent.get(rawB) === rawA;
    const par = isParentAB ? rawA : rawB;
    const child = isParentAB ? rawB : rawA;
    const dn: 50 | 110 | undefined = isDrain ? (hasToiletBelow.has(child) ? 110 : 50) : undefined;

    if (isDrain) {
      // 排水段方向统一为 上游(child) -> 下游(par)，确保重力流向 Y 严格单调递减
      const pChild = posOf(child);
      const pPar = posOf(par);
      const hDist = Math.hypot(pChild.x - pPar.x, pChild.z - pPar.z);
      // 若终端存水弯与坡度管之间存在水平位移，拆分「竖直落管 + 坡度横管」两段
      if (terminalSet.has(child) && hDist > 0.015 && Math.abs(pChild.y - pPar.y) > 0.02) {
        const slope = dn === 110 ? 0.015 : 0.02;
        const elbowY = r3(pPar.y + hDist * slope);
        const elbow: P3 = { x: pChild.x, y: elbowY, z: pChild.z };
        const s1Len = segLen(pChild, elbow);
        const s2Len = segLen(elbow, pPar);
        if (dn === 110) drain110M += s1Len + s2Len;
        else drain50M += s1Len + s2Len;
        segments.push({ a: pChild, b: elbow, dn });
        segments.push({ a: elbow, b: pPar, dn });
      } else {
        const len = segLen(pChild, pPar);
        if (dn === 110) drain110M += len;
        else drain50M += len;
        segments.push({ a: pChild, b: pPar, dn });
      }
    } else {
      // 给水管方向统一为 起点(par) -> 终端(child)
      segments.push({ a: posOf(par), b: posOf(child) });
    }
  }

  // 逐终端计算所需落差：马桶支路按 1.5% (15 mm/m)，普通排水按 2% (20 mm/m)，取最大值
  let maxFallMm = 0;
  if (isDrain) {
    for (const t of terminals) {
      const d = depthLen.get(t);
      if (d === undefined) continue;
      const slope = toiletNodes.has(t) ? 15 : 20;
      maxFallMm = Math.max(maxFallMm, Math.round(d * slope));
    }
  }

  return { ...tree, rooms: [...rooms], segments, drain50M, drain110M, maxFallMm };
}

export type HeaderStarBranch = {
  fixtureId: string;
  lengthM: number;
  segments: { a: P3; b: P3 }[];
};

export type HeaderStarResult = {
  reached: Set<number>;
  rooms: string[];
  lengthM: number;
  farthestM: number;
  bends: number;
  junctions: number; // Always 0: zero mid-wall tee joints in さや管ヘッダー工法
  segments: { a: P3; b: P3 }[];
  branches: HeaderStarBranch[];
};

/**
 * Japan `さや管ヘッダー工法` (Header Plumbing Star Topology):
 * Routes an independent, joint-free sleeved PEX pipe directly from the central Header Box (`root`)
 * to EVERY individual fixture terminal with ZERO intermediate branch tees (`junctions === 0`).
 * Each branch is cleanly staggered in parallel within its elevation band so fan-out lines are clearly
 * visible in 3D & 2D while preserving universal `电上水下` & `热上冷下` elevation invariants.
 */
export function routeHeaderStar(
  net: Network & { nodeRoom: string[]; fixtureNodeIds?: Set<number> },
  root: number,
  terminals: number[],
  opts?: { bandY?: number },
): HeaderStarResult {
  const n = net.nodes.length;
  const reached = new Set<number>();
  const rooms = new Set<string>([net.nodeRoom[root]]);
  const allSegments: { a: P3; b: P3 }[] = [];
  const branches: HeaderStarBranch[] = [];
  let totalLen = 0;
  let farthestM = 0;
  let totalBends = 0;

  // Single-source Dijkstra from Header Box (`root`) to every node (prevents routing through other fixtures)
  const distArr = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const seen = new Uint8Array(n);
  distArr[root] = 0;

  for (;;) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!seen[i] && distArr[i] < best) {
        best = distArr[i];
        u = i;
      }
    }
    if (u < 0) break;
    seen[u] = 1;
    // Do not route through intermediate fixture nodes (only pass through manifold root & wall/ceiling conduits)
    if (u !== root && net.fixtureNodeIds?.has(u)) continue;
    for (const e of net.adj[u]) {
      const next = distArr[u] + e.cost;
      if (next < distArr[e.to]) {
        distArr[e.to] = next;
        prev[e.to] = u;
      }
    }
  }

  const bandY = opts?.bandY;
  const segLen3 = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  terminals.forEach((term, idx) => {
    if (term === root || !Number.isFinite(distArr[term])) return;
    const nodeChain: number[] = [];
    for (let cur = term; cur >= 0; cur = prev[cur]) {
      nodeChain.push(cur);
      if (cur === root) break;
    }
    if (nodeChain[nodeChain.length - 1] !== root) return;
    nodeChain.reverse();
    reached.add(term);

    // Subtle vertical fan-out stagger (±14mm max inside the hot/cold band) so parallel sleeved PEX lines
    // running from the Header Box never z-fight while preserving strict 热上冷下 (hotY > coldY) & 电上水下!
    const yStagger = ((idx % 5) - 2) * 0.007;
    const shiftPoint = (u: number): P3 => {
      const p = net.nodes[u].p;
      if (bandY !== undefined && u !== root && u !== term && Math.abs(p.y - bandY) < 0.025) {
        return { x: p.x, y: r3(p.y + yStagger), z: p.z };
      }
      return { ...p };
    };

    const branchSegs: { a: P3; b: P3 }[] = [];
    let branchLen = 0;
    for (let i = 1; i < nodeChain.length; i++) {
      const u = nodeChain[i - 1];
      const v = nodeChain[i];
      rooms.add(net.nodeRoom[u]);
      rooms.add(net.nodeRoom[v]);
      const a = shiftPoint(u);
      const b = shiftPoint(v);
      branchSegs.push({ a, b });
      allSegments.push({ a, b });
      branchLen += segLen3(a, b);
    }

    // Count bends along this dedicated PEX run (continuous pipe bends — zero tees)
    for (let i = 1; i < branchSegs.length; i++) {
      const s1 = branchSegs[i - 1];
      const s2 = branchSegs[i];
      const v1 = { x: s1.b.x - s1.a.x, y: s1.b.y - s1.a.y, z: s1.b.z - s1.a.z };
      const v2 = { x: s2.b.x - s2.a.x, y: s2.b.y - s2.a.y, z: s2.b.z - s2.a.z };
      const l1 = Math.hypot(v1.x, v1.y, v1.z);
      const l2 = Math.hypot(v2.x, v2.y, v2.z);
      if (l1 > 1e-6 && l2 > 1e-6 && (v1.x * v2.x + v1.y * v2.y + v1.z * v2.z) / (l1 * l2) < 0.9) {
        totalBends++;
      }
    }

    const fixtureId = net.nodes[term].device ?? `fx-${term}`;
    branches.push({
      fixtureId,
      lengthM: Math.round(branchLen * 10) / 10,
      segments: branchSegs,
    });
    totalLen += branchLen;
    farthestM = Math.max(farthestM, branchLen);
  });

  return {
    reached,
    rooms: [...rooms],
    lengthM: totalLen,
    farthestM,
    bends: totalBends,
    junctions: 0,
    segments: allSegments,
    branches,
  };
}
