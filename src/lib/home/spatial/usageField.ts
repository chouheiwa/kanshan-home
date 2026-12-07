// Stage 4: Deterministic 2D Spatial Usage-Field & Accessibility Clearance Kernel.
// Clean-room native TypeScript inspired by pascalorg/editor (MIT) spatial/usage-field concepts.
// Supports arbitrary angled / non-axis-aligned room polygons, oriented furniture & custom cabinet
// footprints, swept door-swing arcs, widest-path corridor bottleneck calculation, and
// connected-component reachability (60cm default; 90cm wheelchair/walker accessibility mode).

import type { CabinetSettings, CabinetSpec } from "../cabinet/types";
import {
  CABINET_DOOR_CLEARANCE_HINGED_M,
  CABINET_DOOR_CLEARANCE_SLIDING_M,
  CABINET_ELEVATED_THRESHOLD_M,
  cabinetBodyObb,
  cabinetDoorClearanceDepthM,
  cabinetDoorClearanceObb,
  checkFurnitureCabinetConflict,
  furnitureBlocksCabinetDoor,
  isFloorStandingCabinet,
  oppositeWallOrientation,
  sameWallOrientation,
  type CabinetConflictResult,
} from "../cabinet/clearance";
import { CABINET_KIND_LABEL } from "../cabinet/presets";
import { findItem } from "../catalog";
import { tr } from "../electric/labels";
import { fmtLen } from "../units";
import type { Door, Floorplan, Household, I18n, Placement, Pt, Room, Units } from "../types";

export const DEFAULT_CLEARANCE_M = 0.6;
export const MOBILITY_CLEARANCE_M = 0.9;
export const WHEELCHAIR_TURNING_DIAMETER_M = 1.5;
export const DEFAULT_DOOR_OPENING_M = 0.9;
export const DEFAULT_DOOR_LEAF_M = 0.82;
const DEFAULT_CELL_SIZE_M = 0.06;
const ELEVATED_CABINET_THRESHOLD_M = 1.2;
const REACH_TOLERANCE_M = 0.025;
const NOT_FLOOR_OBSTACLE = new Set(["rug", "cushion"]);

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

// ---------- Pure 2D Geometry Primitives (Angled-Wall & OBB Native) ----------

export type OrientedBox = {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  rotDeg: number;
  /** Local +X axis (width direction) */
  ux: number;
  uz: number;
  /** Local +Z axis (front/facing direction) */
  fx: number;
  fz: number;
};

export function makeOrientedBox(cx: number, cz: number, width: number, depth: number, rotDeg: number): OrientedBox {
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    cx,
    cz,
    halfW: width / 2,
    halfD: depth / 2,
    rotDeg: ((rotDeg % 360) + 360) % 360,
    ux: c,
    uz: -s,
    fx: s,
    fz: c,
  };
}

export function obbCorners(obb: OrientedBox): [Pt, Pt, Pt, Pt] {
  const wx = obb.ux * obb.halfW;
  const wz = obb.uz * obb.halfW;
  const dx = obb.fx * obb.halfD;
  const dz = obb.fz * obb.halfD;
  return [
    { x: obb.cx - wx - dx, z: obb.cz - wz - dz },
    { x: obb.cx + wx - dx, z: obb.cz + wz - dz },
    { x: obb.cx + wx + dx, z: obb.cz + wz + dz },
    { x: obb.cx - wx + dx, z: obb.cz - wz + dz },
  ];
}

export function obbAabb(obb: OrientedBox): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const ex = Math.abs(obb.ux) * obb.halfW + Math.abs(obb.fx) * obb.halfD;
  const ez = Math.abs(obb.uz) * obb.halfW + Math.abs(obb.fz) * obb.halfD;
  return {
    minX: obb.cx - ex,
    maxX: obb.cx + ex,
    minZ: obb.cz - ez,
    maxZ: obb.cz + ez,
  };
}

export function pointInPolygon2D(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function pointToSegmentDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

export function pointToPolygonBoundaryDist(p: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = pointToSegmentDist(p, poly[i], poly[(i + 1) % poly.length]);
    if (d < best) best = d;
  }
  return best;
}

export function pointToObbDist(p: Pt, obb: OrientedBox): number {
  const rx = p.x - obb.cx;
  const rz = p.z - obb.cz;
  const lx = rx * obb.ux + rz * obb.uz;
  const lz = rx * obb.fx + rz * obb.fz;
  const dx = Math.max(Math.abs(lx) - obb.halfW, 0);
  const dz = Math.max(Math.abs(lz) - obb.halfD, 0);
  return Math.hypot(dx, dz);
}

/** Separating Axis Theorem (SAT) overlap test between two 2D oriented bounding boxes. */
export function obbOverlaps(a: OrientedBox, b: OrientedBox, eps = 0.005): boolean {
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  const axes: [number, number][] = [
    [a.ux, a.uz],
    [a.fx, a.fz],
    [b.ux, b.uz],
    [b.fx, b.fz],
  ];
  for (const [ax, az] of axes) {
    const dist = Math.abs(dx * ax + dz * az);
    const ra = Math.abs(a.ux * ax + a.uz * az) * a.halfW + Math.abs(a.fx * ax + a.fz * az) * a.halfD;
    const rb = Math.abs(b.ux * ax + b.uz * az) * b.halfW + Math.abs(b.fx * ax + b.fz * az) * b.halfD;
    if (dist >= ra + rb - eps) return false;
  }
  return true;
}

function segmentsProperlyIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const cross = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.z - o.z) - (p.z - o.z) * (q.x - o.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

/** True polygon containment check for an arbitrarily rotated OBB (works on angled & concave walls). */
export function obbInsidePolygon(obb: OrientedBox, poly: Pt[], inset = 0.01): boolean {
  const hw = Math.max(0, obb.halfW - inset);
  const hd = Math.max(0, obb.halfD - inset);
  const shrunk: OrientedBox = { ...obb, halfW: hw, halfD: hd };
  const steps = [-1, -0.5, 0, 0.5, 1];
  for (const sx of steps) {
    for (const sz of steps) {
      const p: Pt = {
        x: shrunk.cx + shrunk.ux * hw * sx + shrunk.fx * hd * sz,
        z: shrunk.cz + shrunk.uz * hw * sx + shrunk.fz * hd * sz,
      };
      if (!pointInPolygon2D(p, poly)) return false;
    }
  }
  const corners = obbCorners(shrunk);
  for (let i = 0; i < 4; i++) {
    const ca = corners[i];
    const cb = corners[(i + 1) % 4];
    for (let j = 0; j < poly.length; j++) {
      if (segmentsProperlyIntersect(ca, cb, poly[j], poly[(j + 1) % poly.length])) return false;
    }
  }
  return true;
}

/** Check whether a room polygon contains any non-axis-aligned (angled) wall segments. */
export function roomHasAngledWalls(poly: Pt[], tolDeg = 1): boolean {
  const sinTol = Math.sin((tolDeg * Math.PI) / 180);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.05) continue;
    const dx = Math.abs(b.x - a.x) / len;
    const dz = Math.abs(b.z - a.z) / len;
    if (dx > sinTol && dz > sinTol) return true;
  }
  return false;
}

// ---------- Door Swing Arc Geometry ----------

export type DoorSwingType = "inward" | "outward" | "sliding";

export type DoorSwingGeometry = {
  doorId: string;
  center: Pt;
  wallIndex: number;
  wallStart: Pt;
  wallEnd: Pt;
  /** Unit vector along wall edge */
  tangent: Pt;
  /** Unit normal pointing into this room */
  inward: Pt;
  openingWidthM: number;
  leafRadiusM: number;
  swingType: DoorSwingType;
  /** Hinge position along wall (for inward-swinging doors) */
  hinge: Pt;
  /** Unit vector from hinge toward latch along wall */
  latchDir: Pt;
};

export type DoorSwingConflict = {
  doorId: string;
  roomId: string;
  roomName: I18n;
  obstacleId: string;
  obstacleSource: "furniture" | "cabinet";
  obstacleItemId: string;
  obstacleLabel: I18n;
  penetrationM: number;
  message: I18n;
};

const ROOM_SWING_PRIORITY: Record<Room["kind"], number> = {
  bathroom: 4,
  laundry: 4,
  bedroom: 3,
  washitsu: 3,
  study: 3,
  kitchen: 2,
  balcony: 2,
  terrace: 2,
  garage: 2,
  basement: 2,
  genkan: 2,
  courtyard: 1,
  dining: 1,
  other: 1,
  stairwell: 0,
  void: 0,
  living: 0,
};

function wallInwardNormal(a: Pt, b: Pt, poly: Pt[]): Pt {
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const ux = (b.x - a.x) / len;
  const uz = (b.z - a.z) / len;
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  let nx = -uz;
  let nz = ux;
  if (!pointInPolygon2D({ x: mid.x + nx * 0.1, z: mid.z + nz * 0.1 }, poly)) {
    nx = -nx;
    nz = -nz;
  }
  return { x: nx, z: nz };
}

/** Resolve all doors touching a room's polygon edges and compute their swept swing geometry. */
export function resolveRoomDoorSwings(
  room: Room,
  doors: Door[],
  opts: {
    fp?: Floorplan;
    doorOpeningM?: number;
    doorLeafM?: number;
    doorSwingMode?: "auto" | "inward";
  } = {},
): DoorSwingGeometry[] {
  const poly = room.polygon;
  const openingM = opts.doorOpeningM ?? DEFAULT_DOOR_OPENING_M;
  const leafM = opts.doorLeafM ?? DEFAULT_DOOR_LEAF_M;
  const mode = opts.doorSwingMode ?? "auto";
  const matched: { door: Door; edgeIdx: number; a: Pt; b: Pt; t: number; len: number; u: Pt; inward: Pt }[] = [];

  for (const door of doors) {
    let best: (typeof matched)[number] | null = null;
    let bestDist = 0.25;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.2) continue;
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      const t = (door.x - a.x) * ux + (door.z - a.z) * uz;
      const perp = Math.abs((door.x - a.x) * -uz + (door.z - a.z) * ux);
      if (perp < bestDist && t > 0.05 && t < len - 0.05) {
        bestDist = perp;
        best = {
          door,
          edgeIdx: i,
          a,
          b,
          t,
          len,
          u: { x: ux, z: uz },
          inward: wallInwardNormal(a, b, poly),
        };
      }
    }
    if (best) matched.push(best);
  }

  return matched.map((m) => {
    const isSliding = matched.some(
      (other) => other.door.id !== m.door.id && other.edgeIdx === m.edgeIdx && Math.abs(other.t - m.t) <= 1.05,
    );

    let swingType: DoorSwingType = "inward";
    if (isSliding) {
      swingType = "sliding";
    } else if (mode === "auto" && opts.fp) {
      const outside: Pt = { x: m.door.x - m.inward.x * 0.35, z: m.door.z - m.inward.z * 0.35 };
      const adj = opts.fp.rooms.find((r) => r.id !== room.id && pointInPolygon2D(outside, r.polygon));
      if (adj) {
        const myPrio = ROOM_SWING_PRIORITY[room.kind];
        const adjPrio = ROOM_SWING_PRIORITY[adj.kind];
        const swingsIntoMe =
          myPrio > adjPrio ||
          (myPrio === adjPrio && (room.area < adj.area || (room.area === adj.area && room.id < adj.id)));
        swingType = swingsIntoMe ? "inward" : "outward";
      }
    }

    // Place hinge toward the nearer wall corner so the open door leaf rests against the adjacent wall.
    const hingeTowardStart = m.t <= m.len / 2;
    const sign = hingeTowardStart ? -1 : 1;
    const halfLeaf = leafM / 2;
    const hinge: Pt = {
      x: m.door.x + m.u.x * sign * halfLeaf,
      z: m.door.z + m.u.z * sign * halfLeaf,
    };
    const latchDir: Pt = {
      x: -m.u.x * sign,
      z: -m.u.z * sign,
    };

    return {
      doorId: m.door.id,
      center: { x: m.door.x, z: m.door.z },
      wallIndex: m.edgeIdx,
      wallStart: m.a,
      wallEnd: m.b,
      tangent: m.u,
      inward: m.inward,
      openingWidthM: openingM,
      leafRadiusM: leafM,
      swingType,
      hinge,
      latchDir,
    };
  });
}

/** Check whether a world point falls inside a hinged door's 90° inward swept arc. */
export function pointInDoorSwing(p: Pt, swing: DoorSwingGeometry): boolean {
  if (swing.swingType !== "inward") return false;
  const rx = p.x - swing.hinge.x;
  const rz = p.z - swing.hinge.z;
  const d = Math.hypot(rx, rz);
  if (d > swing.leafRadiusM) return false;
  const alongInward = rx * swing.inward.x + rz * swing.inward.z;
  const alongLatch = rx * swing.latchDir.x + rz * swing.latchDir.z;
  return alongInward >= 0.02 && alongLatch >= -0.02;
}

/**
 * Exact intersection test between an oriented obstacle box and an inward-swinging door arc.
 * Returns penetration depth in metres (> 0 if colliding, 0 if clear).
 */
export function obbDoorSwingPenetration(obb: OrientedBox, swing: DoorSwingGeometry): number {
  if (swing.swingType !== "inward") return 0;
  // Fast bounding-circle rejection
  if (pointToObbDist(swing.hinge, obb) >= swing.leafRadiusM - 0.015) return 0;

  let maxPen = 0;

  // 1. Sample OBB boundary & interior points against the quarter-circle sector
  for (const sx of [-1, -0.5, 0, 0.5, 1]) {
    for (const sz of [-1, -0.5, 0, 0.5, 1]) {
      const p: Pt = {
        x: obb.cx + obb.ux * obb.halfW * sx + obb.fx * obb.halfD * sz,
        z: obb.cz + obb.uz * obb.halfW * sx + obb.fz * obb.halfD * sz,
      };
      if (pointInDoorSwing(p, swing)) {
        const dist = Math.hypot(p.x - swing.hinge.x, p.z - swing.hinge.z);
        const pen = swing.leafRadiusM - dist;
        if (pen > maxPen) maxPen = pen;
      }
    }
  }

  // 2. Sample rays across the 90° swept arc against the OBB (catches long flat edges cutting the arc)
  const angleSteps = 12;
  const radialSteps = 8;
  for (let ai = 1; ai <= angleSteps; ai++) {
    const theta = (ai / (angleSteps + 1)) * (Math.PI / 2);
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    const dirX = swing.latchDir.x * ct + swing.inward.x * st;
    const dirZ = swing.latchDir.z * ct + swing.inward.z * st;
    for (let ri = 1; ri <= radialSteps; ri++) {
      const r = (ri / radialSteps) * (swing.leafRadiusM - 0.01);
      const q: Pt = { x: swing.hinge.x + dirX * r, z: swing.hinge.z + dirZ * r };
      if (pointToObbDist(q, obb) <= 0.01) {
        const pen = swing.leafRadiusM - r;
        if (pen > maxPen) maxPen = pen;
      }
    }
  }

  return maxPen > 0.015 ? r3(maxPen) : 0;
}

// ---------- Obstacles & Reachability Targets ----------

export type SpatialObstacle = {
  id: string;
  source: "furniture" | "cabinet";
  itemId: string;
  label: I18n;
  category: string;
  obb: OrientedBox;
  blocksFloor: boolean;
};

export type SpatialTargetKind = "bed" | "sofa" | "dining" | "desk" | "bathroom_fixture" | "cabinet" | "wardrobe";

export type InteractionSide = "front" | "left" | "right" | "back" | "any";

export type SpatialFixture = {
  id: string;
  roomId: string;
  kind: "toilet" | "basin" | "shower" | "tub" | "fixture";
  label: I18n;
  at: Pt;
  radiusM?: number;
};

export type SpatialTarget = {
  id: string;
  kind: SpatialTargetKind;
  source: "furniture" | "cabinet" | "fixture";
  itemId?: string;
  label: I18n;
  obb: OrientedBox;
  interactionSides: InteractionSide[];
};

export {
  CABINET_DOOR_CLEARANCE_HINGED_M,
  CABINET_DOOR_CLEARANCE_SLIDING_M,
  CABINET_ELEVATED_THRESHOLD_M,
  cabinetBodyObb,
  cabinetDoorClearanceDepthM,
  cabinetDoorClearanceObb,
  checkFurnitureCabinetConflict,
  furnitureBlocksCabinetDoor,
  isFloorStandingCabinet,
  oppositeWallOrientation,
  sameWallOrientation,
  type CabinetConflictResult,
};

export function cabinetFloorObb(spec: CabinetSpec): OrientedBox | null {
  return cabinetBodyObb(spec);
}

export function cabinetLabel(spec: CabinetSpec): I18n {
  if (spec.name?.trim()) {
    const n = spec.name.trim();
    return tr(n, n, n, n);
  }
  return CABINET_KIND_LABEL[spec.kind];
}

function collectRoomObstaclesAndTargets(
  room: Room,
  placements: Placement[],
  cabinets: CabinetSettings | undefined,
  doors: DoorSwingGeometry[],
  fixtures: SpatialFixture[] | undefined,
  includeBathroomFixtures: boolean,
): { obstacles: SpatialObstacle[]; targets: SpatialTarget[] } {
  const obstacles: SpatialObstacle[] = [];
  const targets: SpatialTarget[] = [];

  for (const p of placements) {
    if (p.roomId !== room.id) continue;
    const item = findItem(p.itemId);
    if (!item) continue;
    const obb = makeOrientedBox(p.x, p.z, item.w, item.d, p.rot);
    const blocksFloor = !NOT_FLOOR_OBSTACLE.has(item.shape);
    obstacles.push({
      id: p.uid,
      source: "furniture",
      itemId: item.id,
      label: item.name,
      category: item.category,
      obb,
      blocksFloor,
    });

    if (!blocksFloor || item.shape === "lamp" || item.shape === "nightstand" || item.category === "coffee_table" || item.category === "floor_table" || item.category === "dining_chair") {
      continue;
    }

    if (item.shape === "bed" && !item.infant) {
      targets.push({ id: p.uid, kind: "bed", source: "furniture", itemId: item.id, label: item.name, obb, interactionSides: ["left", "right"] });
    } else if (item.shape === "sofa" || item.category === "armchair") {
      targets.push({ id: p.uid, kind: "sofa", source: "furniture", itemId: item.id, label: item.name, obb, interactionSides: ["front", "left", "right"] });
    } else if (item.category === "dining_table" || item.shape === "table") {
      targets.push({ id: p.uid, kind: "dining", source: "furniture", itemId: item.id, label: item.name, obb, interactionSides: ["any"] });
    } else if (item.shape === "desk") {
      targets.push({ id: p.uid, kind: "desk", source: "furniture", itemId: item.id, label: item.name, obb, interactionSides: ["front", "left", "right"] });
    } else if (item.shape === "wardrobe" || item.shape === "cabinet" || item.shape === "shelf") {
      targets.push({ id: p.uid, kind: item.shape === "wardrobe" ? "wardrobe" : "cabinet", source: "furniture", itemId: item.id, label: item.name, obb, interactionSides: ["front"] });
    }
  }

  // Custom cabinets from Stage 3 (Design.cabinets)
  for (const cab of cabinets?.items ?? []) {
    const obb = cabinetFloorObb(cab);
    if (!obb) continue;
    const belongs = cab.roomId ? cab.roomId === room.id : pointInPolygon2D({ x: obb.cx, z: obb.cz }, room.polygon);
    if (!belongs) continue;
    const label = cabinetLabel(cab);
    const obsId = `cab:${cab.id}`;
    obstacles.push({
      id: obsId,
      source: "cabinet",
      itemId: `CAB-CUSTOM-${cab.id.toUpperCase()}`,
      label,
      category: cab.kind,
      obb,
      blocksFloor: true,
    });
    targets.push({
      id: obsId,
      kind: "cabinet",
      source: "cabinet",
      itemId: `CAB-CUSTOM-${cab.id.toUpperCase()}`,
      label,
      obb,
      interactionSides: ["front"],
    });
  }

  // Bathroom / explicit fixtures
  const explicit = (fixtures ?? []).filter((f) => f.roomId === room.id);
  if (explicit.length) {
    for (const fx of explicit) {
      const sz = (fx.radiusM ?? 0.22) * 2;
      targets.push({
        id: fx.id,
        kind: "bathroom_fixture",
        source: "fixture",
        label: fx.label,
        obb: makeOrientedBox(fx.at.x, fx.at.z, sz, sz, 0),
        interactionSides: ["any"],
      });
    }
  } else if (includeBathroomFixtures && room.kind === "bathroom" && doors.length > 0) {
    // Synthesize canonical bathroom fixtures (basin near door, toilet mid-wall, shower far end)
    const poly = room.polygon;
    const doorPt = doors[0].center;
    let bestWall: { a: Pt; b: Pt; len: number; inward: Pt } | null = null;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.8) continue;
      if (doors.some((d) => d.wallIndex === i)) continue;
      if (!bestWall || len > bestWall.len) {
        bestWall = { a, b, len, inward: wallInwardNormal(a, b, poly) };
      }
    }
    if (bestWall) {
      const dA = Math.hypot(bestWall.a.x - doorPt.x, bestWall.a.z - doorPt.z);
      const dB = Math.hypot(bestWall.b.x - doorPt.x, bestWall.b.z - doorPt.z);
      const nearEnd = dA <= dB ? bestWall.a : bestWall.b;
      const farEnd = dA <= dB ? bestWall.b : bestWall.a;
      const placeAlong = (frac: number, inset: number): Pt => ({
        x: nearEnd.x + (farEnd.x - nearEnd.x) * frac + bestWall!.inward.x * inset,
        z: nearEnd.z + (farEnd.z - nearEnd.z) * frac + bestWall!.inward.z * inset,
      });
      const fxList: { id: string; frac: number; label: I18n }[] = [
        { id: `${room.id}:basin`, frac: 0.25, label: tr("Basin", "洗手盆", "洗手盆", "洗面台") },
        { id: `${room.id}:toilet`, frac: 0.55, label: tr("Toilet", "马桶", "坐廁", "トイレ") },
        { id: `${room.id}:shower`, frac: 0.85, label: tr("Shower", "淋浴区", "淋浴區", "シャワー") },
      ];
      for (const fx of fxList) {
        const pt = placeAlong(fx.frac, 0.25);
        if (pointInPolygon2D(pt, poly)) {
          targets.push({
            id: fx.id,
            kind: "bathroom_fixture",
            source: "fixture",
            label: fx.label,
            obb: makeOrientedBox(pt.x, pt.z, 0.35, 0.35, 0),
            interactionSides: ["any"],
          });
        }
      }
    }
  }

  return { obstacles, targets };
}

// ---------- Solid Wall Segments (With Door Openings Subtracted) ----------

type WallSeg = { a: Pt; b: Pt };

function solidWallSegments(room: Room, doors: DoorSwingGeometry[]): WallSeg[] {
  const poly = room.polygon;
  const out: WallSeg[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.02) continue;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    const edgeDoors = doors.filter((d) => d.wallIndex === i);
    if (!edgeDoors.length) {
      out.push({ a, b });
      continue;
    }
    const spans: [number, number][] = edgeDoors
      .map((d): [number, number] => {
        const t = (d.center.x - a.x) * ux + (d.center.z - a.z) * uz;
        const half = d.openingWidthM / 2;
        return [Math.max(0, t - half), Math.min(len, t + half)];
      })
      .sort((p, q) => p[0] - q[0]);
    let cursor = 0;
    for (const [s0, s1] of spans) {
      if (s0 > cursor + 0.02) {
        out.push({
          a: { x: a.x + ux * cursor, z: a.z + uz * cursor },
          b: { x: a.x + ux * s0, z: a.z + uz * s0 },
        });
      }
      cursor = Math.max(cursor, s1);
    }
    if (len > cursor + 0.02) {
      out.push({
        a: { x: a.x + ux * cursor, z: a.z + uz * cursor },
        b,
      });
    }
  }
  return out;
}

// ---------- Binary Max-Heap for Widest-Path Dijkstra ----------

class MaxHeap {
  private keys: number[] = [];
  private vals: number[] = [];

  get size() {
    return this.keys.length;
  }

  push(key: number, val: number) {
    this.keys.push(key);
    this.vals.push(val);
    let i = this.keys.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] >= this.keys[i]) break;
      this.swap(i, p);
      i = p;
    }
  }

  pop(): [number, number] {
    const k = this.keys[0];
    const v = this.vals[0];
    const lk = this.keys.pop()!;
    const lv = this.vals.pop()!;
    if (this.keys.length > 0) {
      this.keys[0] = lk;
      this.vals[0] = lv;
      let i = 0;
      const n = this.keys.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let largest = i;
        if (l < n && this.keys[l] > this.keys[largest]) largest = l;
        if (r < n && this.keys[r] > this.keys[largest]) largest = r;
        if (largest === i) break;
        this.swap(i, largest);
        i = largest;
      }
    }
    return [k, v];
  }

  private swap(i: number, j: number) {
    const tk = this.keys[i];
    this.keys[i] = this.keys[j];
    this.keys[j] = tk;
    const tv = this.vals[i];
    this.vals[i] = this.vals[j];
    this.vals[j] = tv;
  }
}

// ---------- Public Types & Room Usage-Field Kernel ----------

export type UsageFieldOptions = {
  /** Minimum required corridor/passage width in metres (default 0.60m; 0.90m for wheelchair/walker). */
  requiredClearanceM?: number;
  /** Grid resolution in metres (clamped 0.04..0.20, default 0.06m). */
  cellSizeM?: number;
  /** Door leaf swing radius in metres (default 0.82m). */
  doorLeafM?: number;
  /** Door rough opening width in metres (default 0.90m). */
  doorOpeningM?: number;
  /** Swing resolution mode: "auto" uses adjacent room priority; "inward" forces inward into this room. */
  doorSwingMode?: "auto" | "inward";
  /** Optional full floorplan context for multi-room door swing direction resolution. */
  fp?: Floorplan;
  /** Optional custom cabinets from Design.cabinets. */
  cabinets?: CabinetSettings;
  /** Optional explicit bathroom/kitchen fixture targets. */
  fixtures?: SpatialFixture[];
  /** Auto-synthesize canonical bathroom fixture targets when room.kind === "bathroom" (default true). */
  includeBathroomFixtures?: boolean;
  /** Units for human-readable explain strings (default "metric"). */
  units?: Units;
  /** Accessibility label context ("standard" | "walker" | "wheelchair"). */
  mobilityAid?: "walker" | "wheelchair";
};

export type DoorAnalysis = DoorSwingGeometry & {
  entryBlocked: boolean;
  entryClearanceM: number;
  conflicts: DoorSwingConflict[];
};

export type TargetReachability = {
  targetId: string;
  kind: SpatialTargetKind;
  source: "furniture" | "cabinet" | "fixture";
  itemId?: string;
  label: I18n;
  reachable: boolean;
  requiredWidthM: number;
  /** Widest passable corridor width (m) along the best continuous path from an entrance door to this target. */
  bottleneckWidthM: number;
  entranceDoorId?: string;
};

export type ObstacleOverlap = {
  aId: string;
  aLabel: I18n;
  bId: string;
  bLabel: I18n;
  message: I18n;
};

export type RoomUsageField = {
  roomId: string;
  roomName: I18n;
  roomKind: Room["kind"];
  hasAngledWalls: boolean;
  requiredClearanceM: number;
  cellSizeM: number;
  originX: number;
  originZ: number;
  cols: number;
  rows: number;
  /** Per-cell interior mask (1 = inside room polygon, 0 = outside). */
  insideMask: Uint8Array;
  /** Per-cell Euclidean distance (m) to nearest solid wall segment. */
  wallClearanceGrid: Float32Array;
  /** Per-cell Euclidean distance (m) to nearest floor-blocking obstacle (furniture/cabinet). */
  obstacleClearanceGrid: Float32Array;
  /** Per-cell maximum passable diameter (m) = 2 * min(wallClearance, obstacleClearance). */
  passableWidthGrid: Float32Array;
  /** Per-cell widest-path corridor width (m) reachable from any room entrance door. */
  reachableWidthGrid: Float32Array;
  /** Per-cell door-swing mask (1 = inside an inward door-swing arc). */
  doorSwingMask: Uint8Array;
  doors: DoorAnalysis[];
  obstacles: SpatialObstacle[];
  targets: TargetReachability[];
  doorSwingConflicts: DoorSwingConflict[];
  unreachableTargets: TargetReachability[];
  obstacleOverlaps: ObstacleOverlap[];
  /** Exact minimum corridor clearance across key targets (or null if room has no doors/targets). */
  minCorridorClearanceM: number | null;
  /** Largest unobstructed inscribed circle diameter (m) in the room (e.g. ≥ 1.5m for wheelchair turn). */
  maxOpenDiameterM: number;
  walkableAreaM2: number;
  blockedAreaM2: number;
  doorSwingAreaM2: number;
  passed: boolean;
  explain: I18n[];
};

export type PointClearanceSample = {
  inside: boolean;
  wallClearanceM: number;
  obstacleClearanceM: number;
  passableWidthM: number;
  reachableWidthM: number;
  inDoorSwing: boolean;
};

/** Sample the continuous/grid usage field at any world point (x, z). */
export function sampleUsageFieldAt(field: RoomUsageField, p: Pt): PointClearanceSample {
  const c = Math.floor((p.x - field.originX) / field.cellSizeM);
  const r = Math.floor((p.z - field.originZ) / field.cellSizeM);
  if (c < 0 || c >= field.cols || r < 0 || r >= field.rows) {
    return { inside: false, wallClearanceM: 0, obstacleClearanceM: 0, passableWidthM: 0, reachableWidthM: 0, inDoorSwing: false };
  }
  const idx = r * field.cols + c;
  if (!field.insideMask[idx]) {
    return { inside: false, wallClearanceM: 0, obstacleClearanceM: 0, passableWidthM: 0, reachableWidthM: 0, inDoorSwing: false };
  }
  return {
    inside: true,
    wallClearanceM: r3(field.wallClearanceGrid[idx]),
    obstacleClearanceM: r3(field.obstacleClearanceGrid[idx]),
    passableWidthM: r3(field.passableWidthGrid[idx]),
    reachableWidthM: r3(field.reachableWidthGrid[idx]),
    inDoorSwing: field.doorSwingMask[idx] === 1,
  };
}

function pointMatchesInteractionSide(p: Pt, target: SpatialTarget): boolean {
  if (target.interactionSides.includes("any")) return true;
  const rx = p.x - target.obb.cx;
  const rz = p.z - target.obb.cz;
  const lx = rx * target.obb.ux + rz * target.obb.uz;
  const lz = rx * target.obb.fx + rz * target.obb.fz;
  const pad = 0.25;
  for (const side of target.interactionSides) {
    if (side === "front" && lz >= target.obb.halfD - 0.1 && Math.abs(lx) <= target.obb.halfW + pad) return true;
    if (side === "back" && lz <= -target.obb.halfD + 0.1 && Math.abs(lx) <= target.obb.halfW + pad) return true;
    if (side === "right" && lx >= target.obb.halfW - 0.1 && Math.abs(lz) <= target.obb.halfD + pad) return true;
    if (side === "left" && lx <= -target.obb.halfW + 0.1 && Math.abs(lz) <= target.obb.halfD + pad) return true;
  }
  return false;
}

/**
 * Build a deterministic 2D spatial usage & clearance field for a single room polygon.
 * Accurately handles angled walls, custom cabinets, furniture placements, door-swing arcs,
 * and continuous widest-path corridor reachability from entrance doors to key room targets.
 */
export function buildRoomUsageField(
  room: Room,
  doors: Door[],
  placements: Placement[],
  opts: UsageFieldOptions = {},
): RoomUsageField {
  const requiredClearanceM = Math.max(0.3, Math.min(2.0, opts.requiredClearanceM ?? DEFAULT_CLEARANCE_M));
  const cellSizeM = Math.max(0.04, Math.min(0.2, opts.cellSizeM ?? DEFAULT_CELL_SIZE_M));
  const units: Units = opts.units ?? "metric";
  const fmt = (m: number) => fmtLen(m, units);

  const poly = room.polygon;
  const hasAngledWalls = roomHasAngledWalls(poly);
  const doorSwings = resolveRoomDoorSwings(room, doors, {
    fp: opts.fp,
    doorOpeningM: opts.doorOpeningM,
    doorLeafM: opts.doorLeafM,
    doorSwingMode: opts.doorSwingMode,
  });

  const { obstacles, targets } = collectRoomObstaclesAndTargets(
    room,
    placements,
    opts.cabinets,
    doorSwings,
    opts.fixtures,
    opts.includeBathroomFixtures !== false,
  );
  const floorObstacles = obstacles.filter((o) => o.blocksFloor);

  // Check pairwise custom-cabinet vs furniture overlaps (or cabinet vs cabinet)
  const obstacleOverlaps: ObstacleOverlap[] = [];
  for (let i = 0; i < floorObstacles.length; i++) {
    for (let j = i + 1; j < floorObstacles.length; j++) {
      const a = floorObstacles[i];
      const b = floorObstacles[j];
      if (a.source === "furniture" && b.source === "furniture") continue;
      if (obbOverlaps(a.obb, b.obb, 0.01)) {
        obstacleOverlaps.push({
          aId: a.id,
          aLabel: a.label,
          bId: b.id,
          bLabel: b.label,
          message: tr(
            `${room.name.en}: ${a.label.en} overlaps ${b.label.en}. Adjust cabinet or furniture position.`,
            `${room.name["zh-Hans"]}：${a.label["zh-Hans"]}与${b.label["zh-Hans"]}位置重叠，请调整柜体或家具位置。`,
            `${room.name["zh-Hant"]}：${a.label["zh-Hant"]}與${b.label["zh-Hant"]}位置重疊，請調整櫃體或傢俬位置。`,
            `${room.name.ja}：${a.label.ja}と${b.label.ja}が重なっています。配置を調整してください。`,
          ),
        });
      }
    }
  }

  // Exact door-swing collision checks against every floor-blocking furniture & cabinet obstacle
  const doorSwingConflicts: DoorSwingConflict[] = [];
  const doorConflictsByDoor = new Map<string, DoorSwingConflict[]>();
  for (const swing of doorSwings) {
    const conflicts: DoorSwingConflict[] = [];
    if (swing.swingType === "inward") {
      for (const obs of floorObstacles) {
        const pen = obbDoorSwingPenetration(obs.obb, swing);
        if (pen > 0) {
          const conflict: DoorSwingConflict = {
            doorId: swing.doorId,
            roomId: room.id,
            roomName: room.name,
            obstacleId: obs.id,
            obstacleSource: obs.source,
            obstacleItemId: obs.itemId,
            obstacleLabel: obs.label,
            penetrationM: pen,
            message: tr(
              `${room.name.en}: ${obs.label.en} obstructs the inward door swing arc by ${fmt(pen)}. Shift it clear of the door leaf (${fmt(swing.leafRadiusM)} radius).`,
              `${room.name["zh-Hans"]}：${obs.label["zh-Hans"]}挡住了房门内开旋转弧线（侵入约 ${fmt(pen)}），请移出 ${fmt(swing.leafRadiusM)} 门扇回转区。`,
              `${room.name["zh-Hant"]}：${obs.label["zh-Hant"]}擋住咗房門內開旋轉弧線（侵入約 ${fmt(pen)}），請移出 ${fmt(swing.leafRadiusM)} 門扇迴轉區。`,
              `${room.name.ja}：${obs.label.ja}が内開きドアの開閉軌跡に約 ${fmt(pen)} 干渉しています。半径 ${fmt(swing.leafRadiusM)} の外へ移動してください。`,
            ),
          };
          conflicts.push(conflict);
          doorSwingConflicts.push(conflict);
        }
      }
    }
    doorConflictsByDoor.set(swing.doorId, conflicts);
  }

  // Grid bounding box
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  const originX = Math.min(...xs);
  const originZ = Math.min(...zs);
  const maxX = Math.max(...xs);
  const maxZ = Math.max(...zs);
  const cols = Math.max(1, Math.ceil((maxX - originX) / cellSizeM));
  const rows = Math.max(1, Math.ceil((maxZ - originZ) / cellSizeM));
  const total = cols * rows;

  const insideMask = new Uint8Array(total);
  const wallClearanceGrid = new Float32Array(total);
  const obstacleClearanceGrid = new Float32Array(total);
  const passableWidthGrid = new Float32Array(total);
  const reachableWidthGrid = new Float32Array(total);
  const reachDoorIdx = new Int32Array(total);
  reachDoorIdx.fill(-1);
  const doorSwingMask = new Uint8Array(total);

  const solidWalls = solidWallSegments(room, doorSwings);
  const inwardSwings = doorSwings.filter((d) => d.swingType === "inward");

  let interiorCells = 0;
  let walkableCells = 0;
  let blockedCells = 0;
  let doorSwingCells = 0;
  let maxClearanceR = 0;

  for (let r = 0; r < rows; r++) {
    const z = originZ + (r + 0.5) * cellSizeM;
    for (let c = 0; c < cols; c++) {
      const x = originX + (c + 0.5) * cellSizeM;
      const idx = r * cols + c;
      const p: Pt = { x, z };
      if (!pointInPolygon2D(p, poly)) continue;

      insideMask[idx] = 1;
      interiorCells++;

      let wDist = Infinity;
      for (let wi = 0; wi < solidWalls.length; wi++) {
        const seg = solidWalls[wi];
        const d = pointToSegmentDist(p, seg.a, seg.b);
        if (d < wDist) wDist = d;
      }
      if (!Number.isFinite(wDist)) wDist = pointToPolygonBoundaryDist(p, poly);

      let oDist = Infinity;
      for (let oi = 0; oi < floorObstacles.length; oi++) {
        const d = pointToObbDist(p, floorObstacles[oi].obb);
        if (d < oDist) oDist = d;
        if (oDist <= 0) break;
      }

      const rawWallDist = pointToPolygonBoundaryDist(p, poly);
      const turningR = Math.min(rawWallDist, oDist);
      if (turningR > maxClearanceR) maxClearanceR = turningR;

      const clearanceR = Math.min(wDist, oDist);
      const passW = clearanceR > 0 ? 2 * clearanceR : 0;

      wallClearanceGrid[idx] = wDist;
      obstacleClearanceGrid[idx] = Number.isFinite(oDist) ? oDist : wDist;
      passableWidthGrid[idx] = passW;

      if (oDist <= 0.005) {
        blockedCells++;
      } else {
        walkableCells++;
      }

      for (let di = 0; di < inwardSwings.length; di++) {
        if (pointInDoorSwing(p, inwardSwings[di])) {
          doorSwingMask[idx] = 1;
          doorSwingCells++;
          break;
        }
      }
    }
  }

  // Widest-path (maximin Dijkstra) from all room entrance doors
  const heap = new MaxHeap();
  const doorEntryMaxW = new Float32Array(doorSwings.length);

  for (let di = 0; di < doorSwings.length; di++) {
    const dr = doorSwings[di];
    const seedRadius = 0.55;
    const minC = Math.max(0, Math.floor((dr.center.x - seedRadius - originX) / cellSizeM));
    const maxC = Math.min(cols - 1, Math.ceil((dr.center.x + seedRadius - originX) / cellSizeM));
    const minR = Math.max(0, Math.floor((dr.center.z - seedRadius - originZ) / cellSizeM));
    const maxR = Math.min(rows - 1, Math.ceil((dr.center.z + seedRadius - originZ) / cellSizeM));

    let bestDoorW = 0;
    for (let r = minR; r <= maxR; r++) {
      const z = originZ + (r + 0.5) * cellSizeM;
      for (let c = minC; c <= maxC; c++) {
        const idx = r * cols + c;
        if (!insideMask[idx]) continue;
        const x = originX + (c + 0.5) * cellSizeM;
        const vx = x - dr.center.x;
        const vz = z - dr.center.z;
        const inwardProj = vx * dr.inward.x + vz * dr.inward.z;
        const tangentProj = Math.abs(vx * dr.tangent.x + vz * dr.tangent.z);
        if (inwardProj < 0 || inwardProj > 0.52 || tangentProj > dr.openingWidthM * 0.55) continue;

        const w = Math.min(passableWidthGrid[idx], dr.openingWidthM);
        if (w > bestDoorW) bestDoorW = w;
        if (w > reachableWidthGrid[idx] + 1e-6) {
          reachableWidthGrid[idx] = w;
          reachDoorIdx[idx] = di;
          heap.push(w, idx);
        }
      }
    }
    doorEntryMaxW[di] = bestDoorW;
  }

  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  while (heap.size > 0) {
    const [curW, idx] = heap.pop();
    if (curW < reachableWidthGrid[idx] - 1e-6) continue;
    const r = Math.floor(idx / cols);
    const c = idx - r * cols;
    const dIdx = reachDoorIdx[idx];

    for (let k = 0; k < dirs.length; k++) {
      const dc = dirs[k][0];
      const dr = dirs[k][1];
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nidx = nr * cols + nc;
      if (!insideMask[nidx]) continue;
      const pw = passableWidthGrid[nidx];
      if (pw <= 0.005) continue;
      // Prevent diagonal corner-cutting between two blocked orthogonal cells
      if (dc !== 0 && dr !== 0) {
        const o1 = r * cols + nc;
        const o2 = nr * cols + c;
        const ok1 = insideMask[o1] && passableWidthGrid[o1] > 0.005;
        const ok2 = insideMask[o2] && passableWidthGrid[o2] > 0.005;
        if (!ok1 && !ok2) continue;
      }
      const nextW = curW < pw ? curW : pw;
      if (nextW > reachableWidthGrid[nidx] + 1e-6) {
        reachableWidthGrid[nidx] = nextW;
        reachDoorIdx[nidx] = dIdx;
        heap.push(nextW, nidx);
      }
    }
  }

  // Evaluate door entry status
  const doorAnalyses: DoorAnalysis[] = doorSwings.map((dr, di) => {
    const entryClearanceM = r2(doorEntryMaxW[di]);
    return {
      ...dr,
      entryBlocked: entryClearanceM < requiredClearanceM - REACH_TOLERANCE_M,
      entryClearanceM,
      conflicts: doorConflictsByDoor.get(dr.doorId) ?? [],
    };
  });

  // Evaluate connected-component reachability & exact bottleneck corridor width for each key target
  const targetResults: TargetReachability[] = targets.map((target) => {
    if (!doorSwings.length) {
      return {
        targetId: target.id,
        kind: target.kind,
        source: target.source,
        itemId: target.itemId,
        label: target.label,
        reachable: true,
        requiredWidthM: requiredClearanceM,
        bottleneckWidthM: r2(maxClearanceR * 2),
      };
    }

    const box = obbAabb(target.obb);
    const searchPad = Math.max(requiredClearanceM, 1.0) + cellSizeM * 2;
    const minC = Math.max(0, Math.floor((box.minX - searchPad - originX) / cellSizeM));
    const maxC = Math.min(cols - 1, Math.ceil((box.maxX + searchPad - originX) / cellSizeM));
    const minR = Math.max(0, Math.floor((box.minZ - searchPad - originZ) / cellSizeM));
    const maxR = Math.min(rows - 1, Math.ceil((box.maxZ + searchPad - originZ) / cellSizeM));

    let bestW = 0;
    let bestDoorId: string | undefined;

    for (let r = minR; r <= maxR; r++) {
      const z = originZ + (r + 0.5) * cellSizeM;
      for (let c = minC; c <= maxC; c++) {
        const idx = r * cols + c;
        if (!insideMask[idx]) continue;
        const rw = reachableWidthGrid[idx];
        if (rw <= bestW) continue;
        const p: Pt = { x: originX + (c + 0.5) * cellSizeM, z };
        if (!pointMatchesInteractionSide(p, target)) continue;
        const dToTarget = pointToObbDist(p, target.obb);
        // Agent circle of diameter rw has center at distance rw/2 from the target edge when touching it
        const arriveLimit = Math.max(rw / 2, requiredClearanceM / 2) + cellSizeM * 2 + 0.08;
        if (dToTarget <= arriveLimit) {
          bestW = rw;
          const di = reachDoorIdx[idx];
          bestDoorId = di >= 0 ? doorSwings[di]?.doorId : undefined;
        }
      }
    }

    const bottleneckWidthM = r2(bestW);
    return {
      targetId: target.id,
      kind: target.kind,
      source: target.source,
      itemId: target.itemId,
      label: target.label,
      reachable: bottleneckWidthM >= requiredClearanceM - REACH_TOLERANCE_M,
      requiredWidthM: requiredClearanceM,
      bottleneckWidthM,
      ...(bestDoorId ? { entranceDoorId: bestDoorId } : {}),
    };
  });

  const unreachableTargets = targetResults.filter((t) => !t.reachable);
  const minCorridorClearanceM = targetResults.length
    ? r2(Math.min(...targetResults.map((t) => t.bottleneckWidthM)))
    : doorAnalyses.length
      ? r2(Math.max(...doorAnalyses.map((d) => d.entryClearanceM)))
      : null;
  const maxOpenDiameterM = r2(maxClearanceR * 2);

  const cellArea = cellSizeM * cellSizeM;
  const walkableAreaM2 = r2(walkableCells * cellArea);
  const blockedAreaM2 = r2(blockedCells * cellArea);
  const doorSwingAreaM2 = r2(doorSwingCells * cellArea);

  const anyBlockedEntry = doorAnalyses.length > 0 && doorAnalyses.every((d) => d.entryBlocked);
  const passed = doorSwingConflicts.length === 0 && unreachableTargets.length === 0 && obstacleOverlaps.length === 0 && !anyBlockedEntry;

  // Build deterministic 4-language explain findings
  const explain: I18n[] = [];
  const aid = opts.mobilityAid
    ? tr(
        opts.mobilityAid === "wheelchair" ? "wheelchair" : "walker",
        opts.mobilityAid === "wheelchair" ? "轮椅" : "助行器",
        opts.mobilityAid === "wheelchair" ? "輪椅" : "助行架",
        opts.mobilityAid === "wheelchair" ? "車いす" : "歩行器",
      )
    : null;

  for (const c of doorSwingConflicts) {
    explain.push(c.message);
  }
  for (const ov of obstacleOverlaps) {
    explain.push(ov.message);
  }
  if (anyBlockedEntry) {
    const worst = doorAnalyses[0];
    explain.push(
      tr(
        `${room.name.en}: entrance doorway clearance is only ${fmt(worst.entryClearanceM)} (needs ${fmt(requiredClearanceM)}${aid ? ` for a ${aid.en}` : ""}).`,
        `${room.name["zh-Hans"]}：房间门口净通行宽度仅 ${fmt(worst.entryClearanceM)}（需要 ${fmt(requiredClearanceM)}${aid ? `，供${aid["zh-Hans"]}通行` : ""}）。`,
        `${room.name["zh-Hant"]}：房間門口淨通行闊度得 ${fmt(worst.entryClearanceM)}（需要 ${fmt(requiredClearanceM)}${aid ? `，供${aid["zh-Hant"]}通行` : ""}）。`,
        `${room.name.ja}：入口の有効通行幅が ${fmt(worst.entryClearanceM)} しかありません（${aid ? `${aid.ja}用に ` : ""}${fmt(requiredClearanceM)} 必要）。`,
      ),
    );
  }
  for (const t of unreachableTargets) {
    explain.push(
      t.bottleneckWidthM < 0.05
        ? tr(
            `${room.name.en}: no continuous walkable path from the doorway to ${t.label.en} (needs ${fmt(t.requiredWidthM)}${aid ? ` for a ${aid.en}` : ""}).`,
            `${room.name["zh-Hans"]}：从房门到${t.label["zh-Hans"]}没有连续可通行路径（需要 ${fmt(t.requiredWidthM)}${aid ? ` ${aid["zh-Hans"]}通道` : " 通道"}）。`,
            `${room.name["zh-Hant"]}：由房門去${t.label["zh-Hant"]}冇連續可通行路徑（需要 ${fmt(t.requiredWidthM)}${aid ? ` ${aid["zh-Hant"]}通道` : " 通道"}）。`,
            `${room.name.ja}：入口から${t.label.ja}まで連続した通行経路がありません（${aid ? `${aid.ja}用 ` : ""}${fmt(t.requiredWidthM)} 必要）。`,
          )
        : tr(
            `${room.name.en}: route to ${t.label.en} narrows to ${fmt(t.bottleneckWidthM)} (needs ${fmt(t.requiredWidthM)}${aid ? ` for a ${aid.en}` : ""}).`,
            `${room.name["zh-Hans"]}：通往${t.label["zh-Hans"]}的动线最窄处仅 ${fmt(t.bottleneckWidthM)}（需要 ${fmt(t.requiredWidthM)}${aid ? `，供${aid["zh-Hans"]}通行` : ""}）。`,
            `${room.name["zh-Hant"]}：去${t.label["zh-Hant"]}嘅動線最窄得 ${fmt(t.bottleneckWidthM)}（需要 ${fmt(t.requiredWidthM)}${aid ? `，供${aid["zh-Hant"]}通行` : ""}）。`,
            `${room.name.ja}：${t.label.ja}への経路の最狭部が ${fmt(t.bottleneckWidthM)} です（${aid ? `${aid.ja}用に ` : ""}${fmt(t.requiredWidthM)} 必要）。`,
          ),
    );
  }

  if (passed && interiorCells > 0) {
    const clearTxt = minCorridorClearanceM !== null ? fmt(minCorridorClearanceM) : fmt(maxOpenDiameterM);
    explain.push(
      tr(
        `${room.name.en}: spatial clearance passed — minimum passage ${clearTxt} (≥ ${fmt(requiredClearanceM)}), zero door-swing conflicts${hasAngledWalls ? ", angled walls verified" : ""}.`,
        `${room.name["zh-Hans"]}：空间净空校验通过——最小通道 ${clearTxt}（≥ ${fmt(requiredClearanceM)}），无门扇碰撞${hasAngledWalls ? "，已按斜墙精确计算" : ""}。`,
        `${room.name["zh-Hant"]}：空間淨空校驗通過——最窄通道 ${clearTxt}（≥ ${fmt(requiredClearanceM)}），冇門扇碰撞${hasAngledWalls ? "，已按斜牆精確計算" : ""}。`,
        `${room.name.ja}：空間クリアランス適合 — 最小通路幅 ${clearTxt}（${fmt(requiredClearanceM)} 以上）、ドア干渉なし${hasAngledWalls ? "（斜め壁対応）" : ""}。`,
      ),
    );
  }

  return {
    roomId: room.id,
    roomName: room.name,
    roomKind: room.kind,
    hasAngledWalls,
    requiredClearanceM,
    cellSizeM,
    originX,
    originZ,
    cols,
    rows,
    insideMask,
    wallClearanceGrid,
    obstacleClearanceGrid,
    passableWidthGrid,
    reachableWidthGrid,
    doorSwingMask,
    doors: doorAnalyses,
    obstacles,
    targets: targetResults,
    doorSwingConflicts,
    unreachableTargets,
    obstacleOverlaps,
    minCorridorClearanceM,
    maxOpenDiameterM,
    walkableAreaM2,
    blockedAreaM2,
    doorSwingAreaM2,
    passed,
    explain,
  };
}

// ---------- Whole-Floorplan Spatial Usage Analysis ----------

export type FloorplanUsageOptions = {
  /** Explicit uniform required clearance (m). Omit to auto-resolve 60cm standard / 90cm mobility from household. */
  requiredClearanceM?: number;
  cellSizeM?: number;
  doorLeafM?: number;
  doorOpeningM?: number;
  doorSwingMode?: "auto" | "inward";
  cabinets?: CabinetSettings;
  household?: Household;
  fixtures?: SpatialFixture[];
  includeBathroomFixtures?: boolean;
  /** Optional subset of room IDs to analyze; defaults to all rooms in floorplan. */
  roomIds?: string[];
  units?: Units;
};

export type FloorplanUsageReport = {
  requiredClearanceM: number;
  accessibilityMode: "standard" | "mobility";
  mobilityAid?: "walker" | "wheelchair";
  rooms: RoomUsageField[];
  doorSwingConflicts: DoorSwingConflict[];
  unreachableTargets: (TargetReachability & { roomId: string; roomName: I18n })[];
  obstacleOverlaps: (ObstacleOverlap & { roomId: string; roomName: I18n })[];
  angledWallRooms: string[];
  minCorridorClearanceM: number | null;
  passed: boolean;
  explain: I18n[];
};

/** Resolve which rooms require 90cm mobility clearance from household members (matching members.ts). */
export function resolveMobilityContext(fp: Floorplan, household?: Household): {
  hasMobilityNeed: boolean;
  aid?: "walker" | "wheelchair";
  mobilityRoomIds: Set<string>;
} {
  const members = household?.members ?? [];
  const mobile = members.filter((m) => m.mobility === "wheelchair" || m.mobility === "walker");
  if (!mobile.length) {
    return { hasMobilityNeed: false, mobilityRoomIds: new Set() };
  }
  const aid: "walker" | "wheelchair" = mobile.some((m) => m.mobility === "wheelchair") ? "wheelchair" : "walker";
  const roomIds = new Set<string>();
  for (const r of fp.rooms) {
    if (r.kind === "living") roomIds.add(r.id);
  }
  for (const m of mobile) {
    if (m.roomId && fp.rooms.some((r) => r.id === m.roomId)) roomIds.add(m.roomId);
  }
  return { hasMobilityNeed: true, aid, mobilityRoomIds: roomIds };
}

/** Run the spatial usage-field kernel across all (or selected) rooms of a Floorplan. */
export function analyzeFloorplanUsage(
  fp: Floorplan,
  placements: Placement[],
  opts: FloorplanUsageOptions = {},
): FloorplanUsageReport {
  const units: Units = opts.units ?? "metric";
  const mobility = resolveMobilityContext(fp, opts.household);
  const explicitClear = opts.requiredClearanceM;
  const globalReq = explicitClear ?? (mobility.hasMobilityNeed ? MOBILITY_CLEARANCE_M : DEFAULT_CLEARANCE_M);

  const selectedRooms = opts.roomIds?.length
    ? fp.rooms.filter((r) => opts.roomIds!.includes(r.id))
    : fp.rooms;

  const rooms: RoomUsageField[] = selectedRooms.map((room) => {
    const useMobilityHere = explicitClear === undefined && mobility.hasMobilityNeed && mobility.mobilityRoomIds.has(room.id);
    const req = explicitClear ?? (useMobilityHere ? MOBILITY_CLEARANCE_M : DEFAULT_CLEARANCE_M);
    const aid = explicitClear !== undefined && explicitClear >= MOBILITY_CLEARANCE_M
      ? (mobility.aid ?? "wheelchair")
      : useMobilityHere
        ? mobility.aid
        : undefined;
    return buildRoomUsageField(room, fp.doors, placements, {
      requiredClearanceM: req,
      cellSizeM: opts.cellSizeM,
      doorLeafM: opts.doorLeafM,
      doorOpeningM: opts.doorOpeningM,
      doorSwingMode: opts.doorSwingMode,
      fp,
      cabinets: opts.cabinets,
      fixtures: opts.fixtures,
      includeBathroomFixtures: opts.includeBathroomFixtures,
      units,
      mobilityAid: aid,
    });
  });

  const doorSwingConflicts = rooms.flatMap((r) => r.doorSwingConflicts);
  const unreachableTargets = rooms.flatMap((r) =>
    r.unreachableTargets.map((t) => ({ ...t, roomId: r.roomId, roomName: r.roomName })),
  );
  const obstacleOverlaps = rooms.flatMap((r) =>
    r.obstacleOverlaps.map((o) => ({ ...o, roomId: r.roomId, roomName: r.roomName })),
  );
  const angledWallRooms = rooms.filter((r) => r.hasAngledWalls).map((r) => r.roomId);

  const mins = rooms.map((r) => r.minCorridorClearanceM).filter((v): v is number => v !== null);
  const minCorridorClearanceM = mins.length ? r2(Math.min(...mins)) : null;
  const passed = rooms.every((r) => r.passed);

  const explain: I18n[] = [];
  for (const r of rooms) {
    if (!r.passed) {
      explain.push(...r.explain);
    }
  }
  if (passed) {
    const fmt = (m: number) => fmtLen(m, units);
    const minStr = minCorridorClearanceM !== null ? fmt(minCorridorClearanceM) : fmt(globalReq);
    explain.push(
      tr(
        `All ${rooms.length} checked rooms passed spatial clearance (min passage ${minStr}, target ≥ ${fmt(globalReq)}, zero door-swing or cabinet collisions).`,
        `已检查的 ${rooms.length} 间房全部通过空间动线与净空校验（最窄通道 ${minStr}，要求 ≥ ${fmt(globalReq)}，无门扇或定制柜碰撞）。`,
        `已檢查嘅 ${rooms.length} 間房全部通過空間動線同淨空校驗（最窄通道 ${minStr}，要求 ≥ ${fmt(globalReq)}，冇門扇或訂造櫃碰撞）。`,
        `対象 ${rooms.length} 室すべてが空間クリアランス基準に適合しました（最小通路幅 ${minStr}、基準 ${fmt(globalReq)} 以上、ドア・造作家具の干渉なし）。`,
      ),
    );
  }

  return {
    requiredClearanceM: globalReq,
    accessibilityMode: mobility.hasMobilityNeed || globalReq >= MOBILITY_CLEARANCE_M ? "mobility" : "standard",
    ...(mobility.aid ? { mobilityAid: mobility.aid } : {}),
    rooms,
    doorSwingConflicts,
    unreachableTargets,
    obstacleOverlaps,
    angledWallRooms,
    minCorridorClearanceM,
    passed,
    explain,
  };
}
