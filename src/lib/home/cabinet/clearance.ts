// Shared single-source-of-truth geometry & clearance rules for custom cabinets vs furniture.
// Used identically across auto-layout, style themes, cabinet auto-placement, interactive drag,
// furniture fit overlays, fengshui remedies, and invariant regression tests.
import type { CatalogItem } from "../types";
import type { CabinetKind, CabinetSpec } from "./types";

export const CABINET_ELEVATED_THRESHOLD_M = 1.2;
/** Required front door-opening clearance for hinged/drawer floor-standing cabinets (550mm). */
export const CABINET_DOOR_CLEARANCE_HINGED_M = 0.55;
/** Required front door-opening clearance for sliding-door or open floor-standing cabinets (500mm). */
export const CABINET_DOOR_CLEARANCE_SLIDING_M = 0.5;

export type ClearanceObb = {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  rotDeg: number;
  /** Local +X axis (width direction). */
  ux: number;
  uz: number;
  /** Local +Z axis (front/facing direction). */
  fx: number;
  fz: number;
};

export type CabinetConflictResult = {
  kind: "body" | "door_clearance";
  cabinet: CabinetSpec;
  clearanceM: number;
  reason: string;
};

const CABINET_KIND_EN: Record<CabinetKind, string> = {
  wardrobe: "Wardrobe",
  kitchen_base: "Kitchen Base Cabinet",
  kitchen_wall: "Kitchen Wall Cabinet",
  kitchen_tall: "Kitchen Tall Appliance Tower",
  entryway: "Entryway Shoe Cabinet",
  tv_wall: "TV Storage Wall",
  sideboard: "Dining Sideboard",
  balcony_laundry: "Balcony Laundry Cabinet",
  bath_vanity: "Bathroom Vanity",
  bay_window_desk: "Bay-Window Desk Cabinet",
};

const DOOR_CLEARANCE_EXEMPT_SHAPES = new Set(["rug", "cushion"]);
const DOOR_CLEARANCE_EXEMPT_CATEGORIES = new Set([
  "dining_chair",
  "outdoor_chair",
  "kids_chair",
  "floor_lamp",
  "table_lamp",
  "plant",
  "pet_bowl_basic",
  "pet_water_auto",
  "pet_feeder_auto",
]);

export function makeClearanceObb(
  cx: number,
  cz: number,
  width: number,
  depth: number,
  rotDeg: number,
): ClearanceObb {
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    cx,
    cz,
    halfW: width / 2,
    halfD: depth / 2,
    rotDeg,
    ux: c,
    uz: -s,
    fx: s,
    fz: c,
  };
}

export function clearanceObbOverlaps(a: ClearanceObb, b: ClearanceObb, eps = 0.005): boolean {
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

/** True when a custom cabinet occupies floor space (excludes elevated wall-hung cabinets >= 1.2m). */
export function isFloorStandingCabinet(spec: Pick<CabinetSpec, "kind" | "worldPos">): boolean {
  if (!spec.worldPos) return false;
  if (spec.kind === "kitchen_wall") return false;
  return (spec.worldPos.elevationM ?? 0) < CABINET_ELEVATED_THRESHOLD_M;
}

/** Front door/drawer opening clearance depth in metres for a cabinet (0 for elevated wall cabinets). */
export function cabinetDoorClearanceDepthM(
  spec: Pick<CabinetSpec, "kind" | "doorStyle" | "worldPos">,
): number {
  if (!isFloorStandingCabinet(spec)) return 0;
  if (spec.doorStyle === "sliding" || spec.doorStyle === "open") {
    return CABINET_DOOR_CLEARANCE_SLIDING_M;
  }
  return CABINET_DOOR_CLEARANCE_HINGED_M;
}

/** Oriented 2D footprint of a floor-standing cabinet carcass (null for elevated/unplaced cabinets). */
export function cabinetBodyObb(spec: CabinetSpec): ClearanceObb | null {
  if (!isFloorStandingCabinet(spec) || !spec.worldPos) return null;
  return makeClearanceObb(
    spec.worldPos.x,
    spec.worldPos.z,
    spec.widthMm / 1000,
    spec.depthMm / 1000,
    spec.worldPos.rot,
  );
}

/**
 * Oriented 2D door-opening clearance zone directly in front of a floor-standing cabinet.
 * Returns null for elevated wall cabinets or unplaced cabinets.
 */
export function cabinetDoorClearanceObb(
  spec: CabinetSpec,
  opts?: { depthOverrideM?: number; insetWidthM?: number },
): ClearanceObb | null {
  if (!isFloorStandingCabinet(spec) || !spec.worldPos) return null;
  const clearDepth = opts?.depthOverrideM ?? cabinetDoorClearanceDepthM(spec);
  if (clearDepth <= 0) return null;
  const rad = (spec.worldPos.rot * Math.PI) / 180;
  const fx = Math.sin(rad);
  const fz = Math.cos(rad);
  const depthM = spec.depthMm / 1000;
  const insetW = opts?.insetWidthM ?? 0.04;
  const widthM = Math.max(0.2, spec.widthMm / 1000 - insetW);
  const cx = spec.worldPos.x + fx * (depthM / 2 + clearDepth / 2);
  const cz = spec.worldPos.z + fz * (depthM / 2 + clearDepth / 2);
  return makeClearanceObb(cx, cz, widthM, clearDepth, spec.worldPos.rot);
}

/**
 * True if a catalog item is substantial enough to block a cabinet door if placed inside its
 * front opening clearance zone. Excludes flat rugs/cushions and light movable dining chairs/lamps/plants.
 */
export function furnitureBlocksCabinetDoor(item: Pick<CatalogItem, "shape" | "category">): boolean {
  if (DOOR_CLEARANCE_EXEMPT_SHAPES.has(item.shape)) return false;
  if (DOOR_CLEARANCE_EXEMPT_CATEGORIES.has(item.category)) return false;
  return true;
}

/** True when two wall-backed objects face the same direction (i.e. backed onto the same wall orientation). */
export function sameWallOrientation(rotADeg: number, rotBDeg: number, cosThreshold = 0.7): boolean {
  const ra = (rotADeg * Math.PI) / 180;
  const rb = (rotBDeg * Math.PI) / 180;
  return Math.sin(ra) * Math.sin(rb) + Math.cos(ra) * Math.cos(rb) > cosThreshold;
}

/** True when two wall-backed objects face opposite directions (facing each other across a room). */
export function oppositeWallOrientation(rotADeg: number, rotBDeg: number, cosThreshold = 0.5): boolean {
  const ra = (rotADeg * Math.PI) / 180;
  const rb = (rotBDeg * Math.PI) / 180;
  return Math.sin(ra) * Math.sin(rb) + Math.cos(ra) * Math.cos(rb) < -cosThreshold;
}

/**
 * Unified cabinet collision + door-clearance checker shared by validate(), drag resolution,
 * theme restyling, furniture fit overlays, and regression tests.
 */
export function checkFurnitureCabinetConflict(
  candObb: ClearanceObb,
  item: Pick<CatalogItem, "shape" | "category">,
  cabinets: readonly CabinetSpec[],
  opts?: {
    roomId?: string;
    levelIndex?: number;
    labelOf?: (cab: CabinetSpec) => string;
    skipDoorClearance?: boolean;
  },
): CabinetConflictResult | null {
  if (item.shape === "rug" || !cabinets.length) return null;
  const targetLevel = opts?.levelIndex ?? 0;
  const checksDoor = !opts?.skipDoorClearance && furnitureBlocksCabinetDoor(item);
  const nameOf = (cab: CabinetSpec) => opts?.labelOf?.(cab) ?? (cab.name?.trim() || CABINET_KIND_EN[cab.kind]);

  for (const cab of cabinets) {
    if ((cab.levelIndex ?? 0) !== targetLevel) continue;
    if (opts?.roomId && cab.roomId && cab.roomId !== opts.roomId) continue;
    const bodyObb = cabinetBodyObb(cab);
    if (!bodyObb) continue;
    if (clearanceObbOverlaps(candObb, bodyObb, 0.005)) {
      return {
        kind: "body",
        cabinet: cab,
        clearanceM: 0,
        reason: `overlaps custom cabinet ${nameOf(cab)}`,
      };
    }
    if (checksDoor) {
      const clearDepth = cabinetDoorClearanceDepthM(cab);
      const doorObb = cabinetDoorClearanceObb(cab, { depthOverrideM: clearDepth });
      if (doorObb && clearanceObbOverlaps(candObb, doorObb, 0.01)) {
        return {
          kind: "door_clearance",
          cabinet: cab,
          clearanceM: clearDepth,
          reason: `blocks custom cabinet door clearance (${nameOf(cab)}, needs ${Math.round(clearDepth * 100)}cm)`,
        };
      }
    }
  }
  return null;
}
