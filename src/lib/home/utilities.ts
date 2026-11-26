import { distanceToEdge, metricPoint, object } from "./importPlan";
import { pointInPolygon } from "./layout";
import { UTILITY_KINDS, type Floorplan, type ImportedFloorplan, type Pt, type Room, type UtilityPoint, type WallClue } from "./types";

const sourceKind = { power: "panel", water: "supply", drain: "stack" } as const;
const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

function nearRoomEdge(p: Pt, fp: Floorplan, maxDist: number): boolean {
  return fp.rooms.some((r) =>
    r.polygon.some((a, i) => distanceToEdge(p, a, r.polygon[(i + 1) % r.polygon.length]) <= maxDist),
  );
}

export function validateUtilityPoints(input: unknown, fp: Floorplan): UtilityPoint[] {
  if (!Array.isArray(input) || input.length > 48) throw new Error("Use up to 48 service points.");
  const origins = new Set<string>();
  const multiCounts: Record<string, number> = {};
  return input.map((item) => {
    const raw = object(item);
    const kind = UTILITY_KINDS.find((k) => k === raw.kind);
    const point = metricPoint(raw);
    const inside = fp.rooms.some((r) => pointInPolygon(point, r.polygon));
    const allowedOutside = kind === "ac_outdoor" && nearRoomEdge(point, fp, 0.85);
    if (!kind || (!inside && !allowedOutside)) throw new Error("Place each service point inside a room.");
    if (kind === "panel" || kind === "supply" || kind === "network" || kind === "ufh_manifold") {
      if (origins.has(kind)) throw new Error("Mark one existing origin per service.");
      origins.add(kind);
    } else if (kind === "stack" || kind === "ac_outdoor") {
      multiCounts[kind] = (multiCounts[kind] ?? 0) + 1;
      if (multiCounts[kind] > 4) throw new Error("Mark up to 4 drain stacks or outdoor AC units.");
    }
    return { ...point, kind };
  });
}

function roomAnchor(room: Room, p: Pt, maxDistance: number): Pt | null {
  if (pointInPolygon(p, room.polygon)) return p;
  for (const radius of [0.04, 0.1, 0.18, 0.28].filter((value) => value <= maxDistance)) {
    for (let j = 0; j < 16; j++) {
      const angle = Math.PI * j / 8;
      const q = { x: p.x + Math.cos(angle) * radius, z: p.z + Math.sin(angle) * radius };
      if (pointInPolygon(q, room.polygon)) return q;
    }
  }
  return null;
}

function within(a: Pt, b: Pt, polygon: Pt[]): boolean {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (distance(a, b) < 1e-6) return true;
  const cuts = [0, 1];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    const sx = q.x - p.x, sz = q.z - p.z;
    const cross = dx * sz - dz * sx;
    if (Math.abs(cross) < 1e-9) continue;
    const t = ((p.x - a.x) * sz - (p.z - a.z) * sx) / cross;
    const u = ((p.x - a.x) * dz - (p.z - a.z) * dx) / cross;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
  }
  cuts.sort((x, y) => x - y);
  return cuts.slice(1).every((end, i) => {
    const mid = (end + cuts[i]) / 2;
    return pointInPolygon({ x: a.x + dx * mid, z: a.z + dz * mid }, polygon);
  });
}

function crossesWall(a: Pt, b: Pt, wall: WallClue): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const opposite = (x: number, y: number) => (x < -1e-7 && y > 1e-7) || (x > 1e-7 && y < -1e-7);
  return opposite(side(wall.a, wall.b, a), side(wall.a, wall.b, b))
    && opposite(side(a, b, wall.a), side(a, b, wall.b));
}

export type UtilityRoute = { point: UtilityPoint; path: Pt[] | null };

export function utilityRoutes(fp: Floorplan, points: UtilityPoint[]): UtilityRoute[] {
  const graph: { p: Pt; edges: { to: number; cost: number }[] }[] = [];
  function add(p: Pt) { return graph.push({ p, edges: [] }) - 1; }
  function connect(a: number, b: number) {
    const cost = distance(graph[a].p, graph[b].p);
    graph[a].edges.push({ to: b, cost });
    graph[b].edges.push({ to: a, cost });
  }
  const pointNodes = points.map(add);
  const doorNodes = fp.doors.map(add);
  const clues = (fp as Partial<ImportedFloorplan>).wallClues ?? [];
  const usable = fp.doors.map((p) => !clues.some((line) => distanceToEdge(p, line.a, line.b) < 0.12));
  for (const room of fp.rooms) {
    const nodes = pointNodes.filter((node) => pointInPolygon(graph[node].p, room.polygon));
    fp.doors.forEach((p, i) => {
      if (!usable[i]) return;
      if (!room.polygon.some((a, j) => distanceToEdge(p, a, room.polygon[(j + 1) % room.polygon.length]) < 0.29)) return;
      const inside = roomAnchor(room, p, 0.28);
      if (!inside) return;
      const node = add(inside);
      connect(node, doorNodes[i]);
      nodes.push(node);
    });
    if (nodes.length < 2) continue;
    const signedArea = room.polygon.reduce((area, p, i) => {
      const q = room.polygon[(i + 1) % room.polygon.length];
      return area + p.x * q.z - p.z * q.x;
    }, 0);
    for (let i = 0; i < room.polygon.length; i++) {
      const a = room.polygon[(i + room.polygon.length - 1) % room.polygon.length], p = room.polygon[i], b = room.polygon[(i + 1) % room.polygon.length];
      const turn = (p.x - a.x) * (b.z - p.z) - (p.z - a.z) * (b.x - p.x);
      if (turn * signedArea >= -1e-7) continue;
      const corner = roomAnchor(room, p, 0.1);
      if (corner) nodes.push(add(corner));
    }
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = graph[nodes[i]].p, b = graph[nodes[j]].p;
      if (within(a, b, room.polygon) && !clues.some((wall) => crossesWall(a, b, wall))) connect(nodes[i], nodes[j]);
    }
  }

  const paths = new Map<number, { previous: number[]; totals: number[] }>();
  function shortest(origin: number) {
    const previous = Array<number>(graph.length).fill(-1);
    const totals = Array<number>(graph.length).fill(Infinity);
    const visited = new Uint8Array(graph.length);
    totals[origin] = 0;
    for (;;) {
      let best = -1;
      for (let i = 0; i < graph.length; i++) if (!visited[i] && totals[i] < (best === -1 ? Infinity : totals[best])) best = i;
      if (best === -1) return { previous, totals };
      visited[best] = 1;
      for (const { to, cost } of graph[best].edges) {
        if (totals[best] + cost >= totals[to]) continue;
        totals[to] = totals[best] + cost;
        previous[to] = best;
      }
    }
  }

  return points.flatMap((point, i): UtilityRoute[] => {
    if (point.kind !== "power" && point.kind !== "water" && point.kind !== "drain") return [];
    const source = sourceKind[point.kind];
    const originIndices = points.flatMap((p, idx) => (p.kind === source ? [idx] : []));
    if (!originIndices.length) return [{ point, path: null }];
    let bestPrev: number[] | null = null;
    let bestCost = Infinity;
    for (const origin of originIndices) {
      let sp = paths.get(origin);
      if (!sp) { sp = shortest(origin); paths.set(origin, sp); }
      if (sp.previous[i] >= 0 && sp.totals[i] < bestCost) {
        bestCost = sp.totals[i];
        bestPrev = sp.previous;
      }
    }
    if (!bestPrev) return [{ point, path: null }];
    const result: Pt[] = [];
    for (let node = i; node >= 0; node = bestPrev[node]) result.push(graph[node].p);
    return [{ point, path: result.reverse() }];
  });
}
