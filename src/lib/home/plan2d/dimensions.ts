// Deterministic interior/exterior dimension chains & room area/perimeter quantities.
// Clean-room pure TypeScript inspired by laurent512/opencalque (MIT).

import { polygonArea } from "../importPlan";
import { fmtRoomLen } from "../units";
import type { Floorplan, I18n, Pt, Room, Units } from "../types";
import { fromFloorplan, nodeMapOf, polygonPerimeter, wallEndpoints, type Plan2DModel } from "./walls";

export type DimensionOrientation = "horizontal" | "vertical" | "angled";

export type DimensionLine = {
  id: string;
  kind: "exterior_overall" | "exterior_segment" | "interior";
  /** Anchor points on the measured feature (world metres). */
  a: Pt;
  b: Pt;
  /** Offset dimension line endpoints where ticks & label are drawn (world metres). */
  offsetA: Pt;
  offsetB: Pt;
  lengthM: number;
  label: string;
  orientation: DimensionOrientation;
  roomId?: string;
  wallId?: string;
};

export type RoomQuantity = {
  roomId: string;
  name: I18n;
  kind: Room["kind"];
  areaM2: number;
  perimeterM: number;
  grossWallAreaM2: number;
  netWallAreaM2: number;
  doorCount: number;
  windowCount: number;
  boundingW: number;
  boundingD: number;
};

export type PlanQuantities = {
  rooms: RoomQuantity[];
  totalAreaM2: number;
  totalPerimeterM: number;
  totalWallLengthM: number;
  exteriorWallLengthM: number;
  interiorWallLengthM: number;
  totalGrossWallAreaM2: number;
  totalNetWallAreaM2: number;
  doorCount: number;
  windowCount: number;
  overallWidthM: number;
  overallDepthM: number;
};

export type DimensionOptions = {
  units?: Units;
  /** Offset (m) of exterior segmented chain outside the building footprint. Default 0.55. */
  exteriorOffset?: number;
  /** Offset (m) of exterior overall total chain outside the building footprint. Default 1.05. */
  overallOffset?: number;
  /** Inset (m) for interior room dimension bars. Default 0.22. */
  interiorInset?: number;
  includeOverall?: boolean;
  includeSegments?: boolean;
  includeInterior?: boolean;
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;

function asModel(input: Plan2DModel | Floorplan): Plan2DModel {
  return "walls" in input && "nodes" in input ? input : fromFloorplan(input);
}

function formatDimLabel(lengthM: number, units: Units): string {
  if (units === "metric") {
    return `${(Math.round(lengthM * 100) / 100).toFixed(2)} m`;
  }
  return fmtRoomLen(lengthM, "imperial");
}

function uniqueSorted(values: number[], tol = 0.08): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (!out.length || v - out[out.length - 1] > tol) out.push(r3(v));
  }
  return out;
}

/**
 * Compute deterministic interior & exterior dimension chains for 2D plan editing, DXF, and annotated PDF export.
 */
export function computeDimensionChains(
  input: Plan2DModel | Floorplan,
  opts: DimensionOptions = {},
): DimensionLine[] {
  const model = asModel(input);
  if (!model.rooms.length) return [];

  const units = opts.units ?? "metric";
  const extOff = opts.exteriorOffset ?? 0.55;
  const ovOff = opts.overallOffset ?? 1.05;
  const intInset = opts.interiorInset ?? 0.22;
  const includeOverall = opts.includeOverall !== false;
  const includeSegments = opts.includeSegments !== false;
  const includeInterior = opts.includeInterior !== false;

  const allPts = model.rooms.flatMap((r) => r.polygon);
  const minX = Math.min(...allPts.map((p) => p.x));
  const maxX = Math.max(...allPts.map((p) => p.x));
  const minZ = Math.min(...allPts.map((p) => p.z));
  const maxZ = Math.max(...allPts.map((p) => p.z));

  const dims: DimensionLine[] = [];
  let seq = 1;

  const pushDim = (
    kind: DimensionLine["kind"],
    a: Pt,
    b: Pt,
    offsetA: Pt,
    offsetB: Pt,
    orientation: DimensionOrientation,
    extra?: { roomId?: string; wallId?: string },
  ) => {
    const lengthM = r3(Math.hypot(b.x - a.x, b.z - a.z));
    if (lengthM < 0.25) return;
    dims.push({
      id: `dim-${seq++}`,
      kind,
      a: { x: r3(a.x), z: r3(a.z) },
      b: { x: r3(b.x), z: r3(b.z) },
      offsetA: { x: r3(offsetA.x), z: r3(offsetA.z) },
      offsetB: { x: r3(offsetB.x), z: r3(offsetB.z) },
      lengthM,
      label: formatDimLabel(lengthM, units),
      orientation,
      ...extra,
    });
  };

  // 1. Exterior segmented chains along top/bottom (X breaks) and left/right (Z breaks)
  if (includeSegments) {
    const nodeById = nodeMapOf(model);
    const topXs: number[] = [minX, maxX];
    const botXs: number[] = [minX, maxX];
    const leftZs: number[] = [minZ, maxZ];
    const rightZs: number[] = [minZ, maxZ];

    for (const wall of model.walls) {
      if (wall.role === "interior") continue;
      const g = wallEndpoints(wall, nodeById);
      if (!g) continue;
      if (Math.abs(g.start.z - minZ) < 0.25 && Math.abs(g.end.z - minZ) < 0.25) {
        topXs.push(g.start.x, g.end.x);
      }
      if (Math.abs(g.start.z - maxZ) < 0.25 && Math.abs(g.end.z - maxZ) < 0.25) {
        botXs.push(g.start.x, g.end.x);
      }
      if (Math.abs(g.start.x - minX) < 0.25 && Math.abs(g.end.x - minX) < 0.25) {
        leftZs.push(g.start.z, g.end.z);
      }
      if (Math.abs(g.start.x - maxX) < 0.25 && Math.abs(g.end.x - maxX) < 0.25) {
        rightZs.push(g.start.z, g.end.z);
      }
    }

    const addHorizontalChain = (xs: number[], baseZ: number, lineZ: number) => {
      const stops = uniqueSorted(xs);
      if (stops.length < 3) return; // Single span is already covered by overall chain
      for (let i = 0; i + 1 < stops.length; i++) {
        pushDim(
          "exterior_segment",
          { x: stops[i], z: baseZ },
          { x: stops[i + 1], z: baseZ },
          { x: stops[i], z: lineZ },
          { x: stops[i + 1], z: lineZ },
          "horizontal",
        );
      }
    };

    const addVerticalChain = (zs: number[], baseX: number, lineX: number) => {
      const stops = uniqueSorted(zs);
      if (stops.length < 3) return;
      for (let i = 0; i + 1 < stops.length; i++) {
        pushDim(
          "exterior_segment",
          { x: baseX, z: stops[i] },
          { x: baseX, z: stops[i + 1] },
          { x: lineX, z: stops[i] },
          { x: lineX, z: stops[i + 1] },
          "vertical",
        );
      }
    };

    addHorizontalChain(topXs, minZ, minZ - extOff);
    addHorizontalChain(botXs, maxZ, maxZ + extOff);
    addVerticalChain(leftZs, minX, minX - extOff);
    addVerticalChain(rightZs, maxX, maxX + extOff);
  }

  // 2. Exterior overall chains (top width + left depth)
  if (includeOverall) {
    pushDim(
      "exterior_overall",
      { x: minX, z: minZ },
      { x: maxX, z: minZ },
      { x: minX, z: minZ - ovOff },
      { x: maxX, z: minZ - ovOff },
      "horizontal",
    );
    pushDim(
      "exterior_overall",
      { x: minX, z: minZ },
      { x: minX, z: maxZ },
      { x: minX - ovOff, z: minZ },
      { x: minX - ovOff, z: maxZ },
      "vertical",
    );
  }

  // 3. Interior room width & depth dimension bars
  if (includeInterior) {
    for (const room of model.rooms) {
      const xs = room.polygon.map((p) => p.x);
      const zs = room.polygon.map((p) => p.z);
      const rMinX = Math.min(...xs);
      const rMaxX = Math.max(...xs);
      const rMinZ = Math.min(...zs);
      const rMaxZ = Math.max(...zs);
      const w = rMaxX - rMinX;
      const d = rMaxZ - rMinZ;
      if (w >= 0.8) {
        const zBar = rMinZ + Math.min(intInset, d * 0.25);
        pushDim(
          "interior",
          { x: rMinX, z: zBar },
          { x: rMaxX, z: zBar },
          { x: rMinX, z: zBar },
          { x: rMaxX, z: zBar },
          "horizontal",
          { roomId: room.id },
        );
      }
      if (d >= 0.8) {
        const xBar = rMinX + Math.min(intInset, w * 0.25);
        pushDim(
          "interior",
          { x: xBar, z: rMinZ },
          { x: xBar, z: rMaxZ },
          { x: xBar, z: rMinZ },
          { x: xBar, z: rMaxZ },
          "vertical",
          { roomId: room.id },
        );
      }
    }
  }

  return dims;
}

/**
 * Compute per-room and whole-home area, perimeter, wall length, and net wall surface quantities.
 */
export function computeQuantities(input: Plan2DModel | Floorplan, ceilingH = 2.6): PlanQuantities {
  const model = asModel(input);
  const nodeById = nodeMapOf(model);

  const wallLengths = new Map<string, number>();
  let totalWallLengthM = 0;
  let exteriorWallLengthM = 0;
  let interiorWallLengthM = 0;

  for (const wall of model.walls) {
    const g = wallEndpoints(wall, nodeById);
    if (!g) continue;
    wallLengths.set(wall.id, g.length);
    totalWallLengthM += g.length;
    if (wall.role === "interior") interiorWallLengthM += g.length;
    else exteriorWallLengthM += g.length;
  }

  // Map openings to walls to subtract opening areas from room walls
  const openingsByWall = new Map<string, typeof model.openings>();
  for (const op of model.openings) {
    const list = openingsByWall.get(op.wallId) ?? [];
    list.push(op);
    openingsByWall.set(op.wallId, list);
  }

  const wallByEdgeKey = new Map<string, string>();
  for (const w of model.walls) {
    const k = w.startId < w.endId ? `${w.startId}|${w.endId}` : `${w.endId}|${w.startId}`;
    wallByEdgeKey.set(k, w.id);
  }

  const rooms: RoomQuantity[] = model.rooms.map((room) => {
    const areaM2 = r2(polygonArea(room.polygon));
    const perimeterM = r2(polygonPerimeter(room.polygon));
    const xs = room.polygon.map((p) => p.x);
    const zs = room.polygon.map((p) => p.z);
    const boundingW = r2(Math.max(...xs) - Math.min(...xs));
    const boundingD = r2(Math.max(...zs) - Math.min(...zs));

    let doorCount = 0;
    let windowCount = 0;
    let openingArea = 0;

    for (let i = 0; i < room.nodeIds.length; i++) {
      const a = room.nodeIds[i];
      const b = room.nodeIds[(i + 1) % room.nodeIds.length];
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      const wallId = wallByEdgeKey.get(k);
      if (!wallId) continue;
      for (const op of openingsByWall.get(wallId) ?? []) {
        if (op.kind === "door") {
          doorCount++;
          openingArea += op.width * (op.height ?? 2.1);
        } else {
          windowCount++;
          openingArea += op.width * (op.height ?? 1.75);
        }
      }
    }

    const grossWallAreaM2 = r2(perimeterM * ceilingH);
    const netWallAreaM2 = r2(Math.max(0, grossWallAreaM2 - openingArea));

    return {
      roomId: room.id,
      name: room.name,
      kind: room.kind,
      areaM2,
      perimeterM,
      grossWallAreaM2,
      netWallAreaM2,
      doorCount,
      windowCount,
      boundingW,
      boundingD,
    };
  });

  const allPts = model.rooms.flatMap((r) => r.polygon);
  const overallWidthM = allPts.length ? r2(Math.max(...allPts.map((p) => p.x)) - Math.min(...allPts.map((p) => p.x))) : 0;
  const overallDepthM = allPts.length ? r2(Math.max(...allPts.map((p) => p.z)) - Math.min(...allPts.map((p) => p.z))) : 0;

  return {
    rooms,
    totalAreaM2: r2(rooms.reduce((s, r) => s + r.areaM2, 0)),
    totalPerimeterM: r2(rooms.reduce((s, r) => s + r.perimeterM, 0)),
    totalWallLengthM: r2(totalWallLengthM),
    exteriorWallLengthM: r2(exteriorWallLengthM),
    interiorWallLengthM: r2(interiorWallLengthM),
    totalGrossWallAreaM2: r2(rooms.reduce((s, r) => s + r.grossWallAreaM2, 0)),
    totalNetWallAreaM2: r2(rooms.reduce((s, r) => s + r.netWallAreaM2, 0)),
    doorCount: model.openings.filter((o) => o.kind === "door").length,
    windowCount: model.openings.filter((o) => o.kind === "window").length,
    overallWidthM,
    overallDepthM,
  };
}
