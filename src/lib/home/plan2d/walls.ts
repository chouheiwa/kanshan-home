// 2D architectural wall-graph topology: walls with thickness, mitre joints, room closure,
// door/window wall-host attachment, and lossless Floorplan <-> Plan2DModel adapter.
// Clean-room pure TypeScript inspired by laurent512/opencalque (MIT).

import { windowFor } from "../geometry";
import { distanceToEdge, polygonArea } from "../importPlan";
import { boundsOf, splitTJunctions } from "../presets";
import { getEffectiveWallClues } from "../structuralGuard";
import type { Door, Floorplan, I18n, Pt, Room, WallClue } from "../types";

export const DEFAULT_INTERIOR_WALL_M = 0.12;
export const DEFAULT_EXTERIOR_WALL_M = 0.2;
export const DEFAULT_STRUCTURAL_WALL_M = 0.24;
export const DEFAULT_WALL_HEIGHT_M = 2.6;
export const DEFAULT_DOOR_WIDTH_M = 0.9;
export const DEFAULT_WINDOW_WIDTH_M = 1.4;
export const DEFAULT_WINDOW_SILL_M = 0.55;
export const DEFAULT_WINDOW_HEIGHT_M = 1.75;

export type WallNode = { id: string; x: number; z: number };
export type WallRole = "exterior" | "interior" | "structural";

export type WallEdge = {
  id: string;
  startId: string;
  endId: string;
  thickness: number;
  height: number;
  role: WallRole;
};

export type OpeningKind = "door" | "window";
export type DoorStyle = "swing" | "sliding" | "double" | "opening";
export type WindowStyle = "casement" | "sliding" | "bay" | "fixed";

export type WallOpening = {
  id: string;
  kind: OpeningKind;
  wallId: string;
  /** Distance (m) from wall start node toward end node to the center of the opening. */
  offset: number;
  width: number;
  sill?: number;
  height?: number;
  style?: DoorStyle | WindowStyle;
  swingDir?: 1 | -1;
  rad?: number;
};

export type Plan2DRoom = {
  id: string;
  name: I18n;
  kind: Room["kind"];
  nodeIds: string[];
  polygon: Pt[];
  area: number;
  perimeter: number;
  importLabel?: string;
};

export type MitrePolygon = {
  wallId: string;
  outline: Pt[];
  startMitre: [Pt, Pt];
  endMitre: [Pt, Pt];
  length: number;
  thickness: number;
};

export type Plan2DModel = {
  id: string;
  name: I18n;
  blurb: I18n;
  market?: string;
  source: string;
  nodes: WallNode[];
  walls: WallEdge[];
  openings: WallOpening[];
  rooms: Plan2DRoom[];
  wallClues?: WallClue[];
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10) / 10;

export function polygonPerimeter(poly: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return sum;
}

export function nodeMapOf(model: Pick<Plan2DModel, "nodes">): Map<string, WallNode> {
  return new Map(model.nodes.map((n) => [n.id, n]));
}

export function wallEndpoints(wall: WallEdge, nodes: Map<string, WallNode>): { start: Pt; end: Pt; length: number; ux: number; uz: number; nx: number; nz: number } | null {
  const start = nodes.get(wall.startId);
  const end = nodes.get(wall.endId);
  if (!start || !end) return null;
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return null;
  const ux = dx / length;
  const uz = dz / length;
  return { start, end, length, ux, uz, nx: -uz, nz: ux };
}

export function openingWorldEndpoints(
  opening: WallOpening,
  model: Pick<Plan2DModel, "nodes" | "walls">,
): { center: Pt; a: Pt; b: Pt; ux: number; uz: number; nx: number; nz: number } | null {
  const wall = model.walls.find((w) => w.id === opening.wallId);
  if (!wall) return null;
  const geom = wallEndpoints(wall, nodeMapOf(model));
  if (!geom) return null;
  const half = Math.min(opening.width / 2, geom.length / 2);
  const clampedOffset = Math.max(half, Math.min(geom.length - half, opening.offset));
  const center: Pt = { x: r3(geom.start.x + geom.ux * clampedOffset), z: r3(geom.start.z + geom.uz * clampedOffset) };
  const a: Pt = { x: r3(center.x - geom.ux * half), z: r3(center.z - geom.uz * half) };
  const b: Pt = { x: r3(center.x + geom.ux * half), z: r3(center.z + geom.uz * half) };
  return { center, a, b, ux: geom.ux, uz: geom.uz, nx: geom.nx, nz: geom.nz };
}

function edgeKey(aId: string, bId: string): string {
  return aId < bId ? `${aId}|${bId}` : `${bId}|${aId}`;
}

function clueMatchesSegment(clue: WallClue, a: Pt, b: Pt): boolean {
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  return distanceToEdge(mid, clue.a, clue.b) < 0.14;
}

export type FromFloorplanOptions = {
  defaultInteriorThickness?: number;
  defaultExteriorThickness?: number;
  defaultStructuralThickness?: number;
  includeInferredWindows?: boolean;
};

/**
 * Lift a Floorplan into a topological 2D wall-graph model with thicknesses, roles, and wall-hosted openings.
 */
export function fromFloorplan(
  fp: Floorplan & { wallClues?: WallClue[] },
  opts: FromFloorplanOptions = {},
): Plan2DModel {
  const interiorT = opts.defaultInteriorThickness ?? DEFAULT_INTERIOR_WALL_M;
  const exteriorT = opts.defaultExteriorThickness ?? DEFAULT_EXTERIOR_WALL_M;
  const structuralT = opts.defaultStructuralThickness ?? DEFAULT_STRUCTURAL_WALL_M;

  // Ensure T-junctions are split so adjacent room edges match 1-to-1
  const splitRooms = splitTJunctions(fp.rooms);
  const nodes: WallNode[] = [];
  const snapTol = 0.005;

  const internNode = (p: Pt): string => {
    const x = r3(p.x);
    const z = r3(p.z);
    const existing = nodes.find((n) => Math.hypot(n.x - x, n.z - z) <= snapTol);
    if (existing) return existing.id;
    const id = `n-${nodes.length + 1}`;
    nodes.push({ id, x, z });
    return id;
  };

  const wallUsage = new Map<string, { startId: string; endId: string; roomCount: number }>();
  const rooms: Plan2DRoom[] = splitRooms.map((room) => {
    const nodeIds = room.polygon.map(internNode);
    for (let i = 0; i < nodeIds.length; i++) {
      const aId = nodeIds[i];
      const bId = nodeIds[(i + 1) % nodeIds.length];
      if (aId === bId) continue;
      const k = edgeKey(aId, bId);
      const existing = wallUsage.get(k);
      if (existing) existing.roomCount++;
      else wallUsage.set(k, { startId: aId, endId: bId, roomCount: 1 });
    }
    return {
      id: room.id,
      name: { ...room.name },
      kind: room.kind,
      nodeIds,
      polygon: room.polygon.map((p) => ({ x: r3(p.x), z: r3(p.z) })),
      area: room.area,
      perimeter: r2(polygonPerimeter(room.polygon)),
      importLabel: room.importLabel,
    };
  });

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const wallClues = getEffectiveWallClues(fp);
  const walls: WallEdge[] = [];

  for (const { startId, endId, roomCount } of wallUsage.values()) {
    const a = nodeById.get(startId)!;
    const b = nodeById.get(endId)!;
    const isStructural = wallClues.some((c) => clueMatchesSegment(c, a, b));
    const role: WallRole = isStructural ? "structural" : roomCount === 1 ? "exterior" : "interior";
    const thickness = role === "structural" ? structuralT : role === "exterior" ? exteriorT : interiorT;
    walls.push({
      id: `w-${walls.length + 1}`,
      startId,
      endId,
      thickness,
      height: DEFAULT_WALL_HEIGHT_M,
      role,
    });
  }

  const openings: WallOpening[] = [];
  const attachPointToWall = (p: Pt): { wall: WallEdge; offset: number; dist: number; length: number } | null => {
    let best: { wall: WallEdge; offset: number; dist: number; length: number } | null = null;
    for (const wall of walls) {
      const g = wallEndpoints(wall, nodeById);
      if (!g) continue;
      const proj = (p.x - g.start.x) * g.ux + (p.z - g.start.z) * g.uz;
      const clamped = Math.max(0, Math.min(g.length, proj));
      const cx = g.start.x + g.ux * clamped;
      const cz = g.start.z + g.uz * clamped;
      const dist = Math.hypot(p.x - cx, p.z - cz);
      if (!best || dist < best.dist) {
        best = { wall, offset: clamped, dist, length: g.length };
      }
    }
    return best;
  };

  for (const door of fp.doors) {
    const host = attachPointToWall(door);
    if (!host || host.dist > 0.35) continue;
    const width = Math.min(DEFAULT_DOOR_WIDTH_M, Math.max(0.5, host.length - 0.1));
    openings.push({
      id: door.id,
      kind: "door",
      wallId: host.wall.id,
      offset: r3(Math.max(width / 2, Math.min(host.length - width / 2, host.offset))),
      width: r3(width),
      height: 2.1,
      style: "swing",
      swingDir: 1,
      rad: door.rad,
    });
  }

  if (opts.includeInferredWindows) {
    for (const room of fp.rooms) {
      const win = windowFor(room, fp);
      if (!win) continue;
      const mid = { x: (win.a.x + win.b.x) / 2, z: (win.a.z + win.b.z) / 2 };
      const host = attachPointToWall(mid);
      if (!host || host.dist > 0.2 || host.wall.role === "interior") continue;
      const clampedW = Math.min(win.width, Math.max(0.6, host.length - 0.2));
      openings.push({
        id: `win-${room.id}`,
        kind: "window",
        wallId: host.wall.id,
        offset: r3(Math.max(clampedW / 2, Math.min(host.length - clampedW / 2, host.offset))),
        width: r3(clampedW),
        sill: win.sill,
        height: win.height,
        style: "casement",
      });
    }
  }

  return {
    id: fp.id,
    name: { ...fp.name },
    blurb: { ...fp.blurb },
    market: fp.market,
    source: fp.source,
    nodes,
    walls,
    openings,
    rooms,
    wallClues: wallClues.length ? wallClues.map((c) => ({ a: { ...c.a }, b: { ...c.b }, reason: c.reason })) : undefined,
  };
}

/**
 * Project a Plan2DModel back to the canonical Floorplan Single Source of Truth.
 * Preserves full backward compatibility with Scene3D, layout.ts, electric/, and plumbing/.
 */
export function toFloorplan(model: Plan2DModel): Floorplan {
  const nodeById = nodeMapOf(model);
  const rooms: Room[] = model.rooms.map((r) => {
    const resolved = r.nodeIds.length >= 3
      ? r.nodeIds.map((nid) => nodeById.get(nid)).filter((n): n is WallNode => !!n).map((n) => ({ x: r3(n.x), z: r3(n.z) }))
      : r.polygon.map((p) => ({ x: r3(p.x), z: r3(p.z) }));
    const polygon = resolved.length >= 3 ? resolved : r.polygon;
    const computedArea = r1(polygonArea(polygon));
    return {
      id: r.id,
      name: { ...r.name },
      kind: r.kind,
      polygon,
      area: computedArea > 0 ? computedArea : r.area,
      ...(r.importLabel ? { importLabel: r.importLabel } : {}),
    };
  });

  const doors: Door[] = [];
  for (const op of model.openings) {
    if (op.kind !== "door") continue;
    const world = openingWorldEndpoints(op, model);
    if (!world) continue;
    doors.push({
      id: op.id,
      x: world.center.x,
      z: world.center.z,
      rad: op.rad ?? 0,
    });
  }

  return {
    id: model.id,
    name: { ...model.name },
    blurb: { ...model.blurb },
    ...(model.market ? { market: model.market } : {}),
    source: model.source,
    rooms,
    doors,
    bounds: rooms.length ? boundsOf(rooms) : { minX: 0, maxX: 0, minZ: 0, maxZ: 0 },
  };
}

function intersectLines(p1: Pt, d1: Pt, p2: Pt, d2: Pt): Pt | null {
  const cross = d1.x * d2.z - d1.z * d2.x;
  if (Math.abs(cross) < 1e-5) return null;
  const rx = p2.x - p1.x;
  const rz = p2.z - p1.z;
  const t = (rx * d2.z - rz * d2.x) / cross;
  return { x: p1.x + d1.x * t, z: p1.z + d1.z * t };
}

/**
 * Compute crisp thick-wall mitre polygons for every wall in the 2D wall graph.
 * Handles L-corners, T-junctions, X-crossings, and arbitrary angles with miter-limit clamping.
 */
export function computeWallMitres(model: Pick<Plan2DModel, "nodes" | "walls">): MitrePolygon[] {
  const nodeById = nodeMapOf(model);
  type Incident = { wallId: string; angle: number; dir: Pt; halfT: number; isStart: boolean };
  const incidentByNode = new Map<string, Incident[]>();

  for (const wall of model.walls) {
    const g = wallEndpoints(wall, nodeById);
    if (!g) continue;
    const halfT = wall.thickness / 2;
    const add = (nodeId: string, dir: Pt, isStart: boolean) => {
      const list = incidentByNode.get(nodeId) ?? [];
      list.push({ wallId: wall.id, angle: Math.atan2(dir.z, dir.x), dir, halfT, isStart });
      incidentByNode.set(nodeId, list);
    };
    add(wall.startId, { x: g.ux, z: g.uz }, true);
    add(wall.endId, { x: -g.ux, z: -g.uz }, false);
  }

  for (const list of incidentByNode.values()) {
    list.sort((a, b) => a.angle - b.angle);
  }

  const miterCorner = (nodeId: string, wallId: string, side: "left" | "right"): Pt => {
    const node = nodeById.get(nodeId)!;
    const list = incidentByNode.get(nodeId) ?? [];
    const idx = list.findIndex((item) => item.wallId === wallId);
    if (idx < 0) return { x: node.x, z: node.z };
    const cur = list[idx];
    // Left of outgoing ray (dx, dz) in screen/world XZ is (-dz, dx)
    const curN: Pt = side === "left" ? { x: -cur.dir.z, z: cur.dir.x } : { x: cur.dir.z, z: -cur.dir.x };
    const fallback: Pt = { x: r3(node.x + curN.x * cur.halfT), z: r3(node.z + curN.z * cur.halfT) };

    if (list.length < 2) return fallback;

    // Neighbor on the requested angular side
    const neighborIdx = side === "left"
      ? (idx + 1) % list.length
      : (idx - 1 + list.length) % list.length;
    const nb = list[neighborIdx];
    const nbN: Pt = side === "left" ? { x: nb.dir.z, z: -nb.dir.x } : { x: -nb.dir.z, z: nb.dir.x };

    const p1: Pt = { x: node.x + curN.x * cur.halfT, z: node.z + curN.z * cur.halfT };
    const p2: Pt = { x: node.x + nbN.x * nb.halfT, z: node.z + nbN.z * nb.halfT };
    const hit = intersectLines(p1, cur.dir, p2, nb.dir);
    if (!hit) return fallback;

    const maxExtend = Math.max(cur.halfT, nb.halfT) * 2.5;
    if (Math.hypot(hit.x - node.x, hit.z - node.z) > maxExtend) {
      return fallback;
    }
    return { x: r3(hit.x), z: r3(hit.z) };
  };

  const out: MitrePolygon[] = [];
  for (const wall of model.walls) {
    const g = wallEndpoints(wall, nodeById);
    if (!g) continue;
    // Outgoing from start: left is (+nx, +nz), right is (-nx, -nz).
    // Outgoing from end (reverse dir): its "right" is wall's (+nx, +nz) and its "left" is wall's (-nx, -nz).
    const startLeft = miterCorner(wall.startId, wall.id, "left");
    const startRight = miterCorner(wall.startId, wall.id, "right");
    const endLeft = miterCorner(wall.endId, wall.id, "right");
    const endRight = miterCorner(wall.endId, wall.id, "left");

    out.push({
      wallId: wall.id,
      outline: [startLeft, endLeft, endRight, startRight],
      startMitre: [startLeft, startRight],
      endMitre: [endLeft, endRight],
      length: r3(g.length),
      thickness: wall.thickness,
    });
  }
  return out;
}

function signedArea(poly: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

/**
 * Detect minimal closed room polygons from a planar wall graph via half-edge face traversal.
 */
export function detectClosedRooms(nodes: WallNode[], walls: WallEdge[], minAreaM2 = 0.4): { nodeIds: string[]; polygon: Pt[]; area: number }[] {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  type HalfEdge = { id: string; from: string; to: string; angle: number };
  const outgoing = new Map<string, HalfEdge[]>();
  const allHalfEdges: HalfEdge[] = [];

  for (const w of walls) {
    const a = nodeById.get(w.startId);
    const b = nodeById.get(w.endId);
    if (!a || !b || w.startId === w.endId) continue;
    const h1: HalfEdge = { id: `${w.startId}->${w.endId}`, from: w.startId, to: w.endId, angle: Math.atan2(b.z - a.z, b.x - a.x) };
    const h2: HalfEdge = { id: `${w.endId}->${w.startId}`, from: w.endId, to: w.startId, angle: Math.atan2(a.z - b.z, a.x - b.x) };
    allHalfEdges.push(h1, h2);
    const l1 = outgoing.get(w.startId) ?? []; l1.push(h1); outgoing.set(w.startId, l1);
    const l2 = outgoing.get(w.endId) ?? []; l2.push(h2); outgoing.set(w.endId, l2);
  }

  for (const list of outgoing.values()) {
    list.sort((a, b) => a.angle - b.angle);
  }

  const nextEdge = (he: HalfEdge): HalfEdge | null => {
    const list = outgoing.get(he.to);
    if (!list || list.length === 0) return null;
    const revIdx = list.findIndex((e) => e.to === he.from);
    if (revIdx < 0) return null;
    // Choose the immediately preceding edge in CCW order (rightmost turn => minimal interior face)
    return list[(revIdx - 1 + list.length) % list.length];
  };

  const visited = new Set<string>();
  const faces: { nodeIds: string[]; polygon: Pt[]; signed: number; area: number }[] = [];

  for (const start of allHalfEdges) {
    if (visited.has(start.id)) continue;
    const cycleNodes: string[] = [];
    const seenInWalk = new Set<string>();
    let cur: HalfEdge | null = start;
    let closed = false;

    while (cur && !seenInWalk.has(cur.id)) {
      seenInWalk.add(cur.id);
      visited.add(cur.id);
      cycleNodes.push(cur.from);
      cur = nextEdge(cur);
      if (cur && cur.id === start.id) {
        closed = true;
        break;
      }
      if (cycleNodes.length > 200) break;
    }

    if (!closed || cycleNodes.length < 3) continue;
    const polygon = cycleNodes.map((id) => nodeById.get(id)!).map((n) => ({ x: r3(n.x), z: r3(n.z) }));
    const signed = signedArea(polygon);
    const area = Math.abs(signed);
    if (area >= minAreaM2) {
      faces.push({ nodeIds: cycleNodes, polygon, signed, area: r2(area) });
    }
  }

  // Filter out the unbounded outer perimeter face (which has the opposite orientation and largest area)
  if (!faces.length) return [];
  const interior = faces.filter((f) => f.signed > 0);
  const chosen = interior.length ? interior : faces.sort((a, b) => a.area - b.area).slice(0, -1);
  return chosen.map(({ nodeIds, polygon, area }) => ({ nodeIds, polygon, area }));
}

function refreshRoomsFromNodes(model: Plan2DModel): Plan2DModel {
  const nodeById = nodeMapOf(model);
  const rooms = model.rooms.map((room) => {
    if (room.nodeIds.length < 3) return room;
    const polygon = room.nodeIds
      .map((id) => nodeById.get(id))
      .filter((n): n is WallNode => !!n)
      .map((n) => ({ x: r3(n.x), z: r3(n.z) }));
    if (polygon.length < 3) return room;
    return {
      ...room,
      polygon,
      area: r1(polygonArea(polygon)),
      perimeter: r2(polygonPerimeter(polygon)),
    };
  });
  return { ...model, rooms };
}

/**
 * Move a wall node to a new world coordinate, updating all connected room polygons and areas.
 */
export function moveWallNode(model: Plan2DModel, nodeId: string, nextPos: Pt): Plan2DModel {
  const nodes = model.nodes.map((n) => (n.id === nodeId ? { ...n, x: r3(nextPos.x), z: r3(nextPos.z) } : n));
  // Clamp hosted openings on affected walls so they never overhang after resizing
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const openings = model.openings.map((op) => {
    const wall = model.walls.find((w) => w.id === op.wallId);
    if (!wall || (wall.startId !== nodeId && wall.endId !== nodeId)) return op;
    const g = wallEndpoints(wall, nodeById);
    if (!g) return op;
    const width = Math.min(op.width, Math.max(0.4, g.length - 0.1));
    const offset = Math.max(width / 2, Math.min(g.length - width / 2, op.offset));
    return { ...op, width: r3(width), offset: r3(offset) };
  });
  return refreshRoomsFromNodes({ ...model, nodes, openings });
}

/**
 * Set a wall's exact length in metres by shifting its end node (or start / both symmetrically).
 */
export function setWallLength(
  model: Plan2DModel,
  wallId: string,
  targetLengthMetres: number,
  anchor: "start" | "center" | "end" = "start",
): Plan2DModel {
  if (!Number.isFinite(targetLengthMetres) || targetLengthMetres < 0.3 || targetLengthMetres > 40) {
    throw new Error("Wall length must be between 0.3 m and 40 m.");
  }
  const wall = model.walls.find((w) => w.id === wallId);
  if (!wall) return model;
  const g = wallEndpoints(wall, nodeMapOf(model));
  if (!g) return model;
  const delta = targetLengthMetres - g.length;

  if (anchor === "start") {
    return moveWallNode(model, wall.endId, { x: g.end.x + g.ux * delta, z: g.end.z + g.uz * delta });
  }
  if (anchor === "end") {
    return moveWallNode(model, wall.startId, { x: g.start.x - g.ux * delta, z: g.start.z - g.uz * delta });
  }
  const half = delta / 2;
  const mid = moveWallNode(model, wall.startId, { x: g.start.x - g.ux * half, z: g.start.z - g.uz * half });
  return moveWallNode(mid, wall.endId, { x: g.end.x + g.ux * half, z: g.end.z + g.uz * half });
}

export function setWallThickness(model: Plan2DModel, wallId: string, thicknessMetres: number): Plan2DModel {
  const clamped = r3(Math.max(0.06, Math.min(0.6, thicknessMetres)));
  return {
    ...model,
    walls: model.walls.map((w) => (w.id === wallId ? { ...w, thickness: clamped } : w)),
  };
}

/**
 * Add a new wall segment, snapping endpoints to nearby existing nodes or splitting T-junctions on existing walls.
 */
export function addWallSegment(
  model: Plan2DModel,
  a: Pt,
  b: Pt,
  opts?: { thickness?: number; role?: WallRole; snapTol?: number },
): Plan2DModel {
  if (Math.hypot(b.x - a.x, b.z - a.z) < 0.15) return model;
  const snapTol = opts?.snapTol ?? 0.15;
  let nodes = [...model.nodes];
  let walls = [...model.walls];
  let openings = [...model.openings];

  const resolveEndpoint = (pt: Pt): string => {
    const existing = nodes.find((n) => Math.hypot(n.x - pt.x, n.z - pt.z) <= snapTol);
    if (existing) return existing.id;

    // Check if point lands on an existing wall segment (T-junction split)
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      const g = wallEndpoints(w, nodeById);
      if (!g) continue;
      const d = distanceToEdge(pt, g.start, g.end);
      if (d > snapTol) continue;
      const t = (pt.x - g.start.x) * g.ux + (pt.z - g.start.z) * g.uz;
      if (t <= snapTol || t >= g.length - snapTol) continue;
      const splitId = `n-${nodes.length + 1}`;
      const splitPt: WallNode = { id: splitId, x: r3(g.start.x + g.ux * t), z: r3(g.start.z + g.uz * t) };
      nodes = [...nodes, splitPt];
      const w1: WallEdge = { ...w, endId: splitId };
      const w2: WallEdge = { ...w, id: `w-${walls.length + 1}`, startId: splitId };
      walls = [...walls.slice(0, i), w1, w2, ...walls.slice(i + 1)];
      // Re-host openings on the split wall onto the appropriate half
      openings = openings.map((op) => {
        if (op.wallId !== w.id) return op;
        if (op.offset <= t) return op;
        return { ...op, wallId: w2.id, offset: r3(op.offset - t) };
      });
      return splitId;
    }

    const newId = `n-${nodes.length + 1}`;
    nodes = [...nodes, { id: newId, x: r3(pt.x), z: r3(pt.z) }];
    return newId;
  };

  const startId = resolveEndpoint(a);
  const endId = resolveEndpoint(b);
  if (startId === endId) return model;

  const duplicate = walls.some((w) => edgeKey(w.startId, w.endId) === edgeKey(startId, endId));
  if (duplicate) return { ...model, nodes, walls, openings };

  const role = opts?.role ?? "interior";
  const thickness = opts?.thickness ?? (role === "structural" ? DEFAULT_STRUCTURAL_WALL_M : role === "exterior" ? DEFAULT_EXTERIOR_WALL_M : DEFAULT_INTERIOR_WALL_M);
  const nextWall: WallEdge = {
    id: `w-${walls.length + 1}`,
    startId,
    endId,
    thickness,
    height: DEFAULT_WALL_HEIGHT_M,
    role,
  };

  return { ...model, nodes, walls: [...walls, nextWall], openings };
}

/**
 * Host a door or window opening onto a wall, clamping cleanly within the wall length.
 */
export function addWallOpening(
  model: Plan2DModel,
  wallId: string,
  kind: OpeningKind,
  offset: number,
  width = kind === "door" ? DEFAULT_DOOR_WIDTH_M : DEFAULT_WINDOW_WIDTH_M,
  opts?: { id?: string; style?: DoorStyle | WindowStyle; sill?: number; height?: number; swingDir?: 1 | -1; rad?: number },
): Plan2DModel {
  const wall = model.walls.find((w) => w.id === wallId);
  if (!wall) return model;
  const g = wallEndpoints(wall, nodeMapOf(model));
  if (!g || g.length < 0.45) return model;
  const clampedW = r3(Math.max(0.4, Math.min(width, g.length - 0.1)));
  const clampedOffset = r3(Math.max(clampedW / 2, Math.min(g.length - clampedW / 2, offset)));
  const id = opts?.id ?? `${kind}-${model.openings.length + 1}`;
  const opening: WallOpening = {
    id,
    kind,
    wallId,
    offset: clampedOffset,
    width: clampedW,
    sill: kind === "window" ? (opts?.sill ?? DEFAULT_WINDOW_SILL_M) : 0,
    height: opts?.height ?? (kind === "door" ? 2.1 : DEFAULT_WINDOW_HEIGHT_M),
    style: opts?.style ?? (kind === "door" ? "swing" : "casement"),
    swingDir: opts?.swingDir ?? 1,
    rad: opts?.rad ?? 0,
  };
  return { ...model, openings: [...model.openings, opening] };
}

export function removeWallOpening(model: Plan2DModel, openingId: string): Plan2DModel {
  return { ...model, openings: model.openings.filter((o) => o.id !== openingId) };
}
