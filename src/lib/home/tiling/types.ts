// Core domain types for the native TypeScript tiling & material takeoff engine.
// World coordinates are always in metres ({ x, z }); tile & joint dimensions are in millimetres (mm).
import type { I18n, Pt } from "../types";

export const TILING_MATERIALS = ["ceramic", "porcelain", "wood", "stone", "wallboard"] as const;
export type TilingMaterial = (typeof TILING_MATERIALS)[number];

export const TILING_PATTERNS = ["straight", "brick", "stagger_369", "diagonal"] as const;
export type TilingPattern = (typeof TILING_PATTERNS)[number];

export const WALL_TILING_PATTERNS = ["straight", "brick", "vbrick"] as const;
export type WallTilingPattern = (typeof WALL_TILING_PATTERNS)[number];

export const DOOR_JOINTS = ["continuous", "threshold", "align", "strip", "hard"] as const;
export type DoorJoint = (typeof DOOR_JOINTS)[number];

export type RoomFloorTiling = {
  material: TilingMaterial;
  presetId?: string;
  tileW: number; // mm (along X when rotationDeg = 0)
  tileH: number; // mm (along Z when rotationDeg = 0)
  pattern: TilingPattern;
  groutMm: number; // mm, 0–15
  groutColor: string; // #rrggbb
  color: string; // #rrggbb base surface colour
  originX?: number; // metres in floorplan world coordinates
  originZ?: number; // metres in floorplan world coordinates
  rotationDeg?: number; // optional extra rotation in degrees (0 or 90)
  expansionGapMm?: number; // perimeter gap in mm (default 3 tile / 8 wood)
  wastagePct?: number; // extra buy percentage (e.g. 8, 10, 15)
  skirting?: boolean; // whether skirting runs along non-door walls
  skirtingHeightMm?: number; // default 80mm
  skirtingLenMm?: number; // piece length in mm (default 800 tile / 2400 wood)
  pcsPerBox?: number; // pieces per carton
  kgPerM2?: number; // weight estimate kg/m²
  thicknessMm?: number; // slab/plank thickness in mm
};

export type WallFaceTiling = {
  enabled: boolean;
  material: TilingMaterial;
  presetId?: string;
  tileW: number; // mm (horizontal width along wall)
  tileH: number; // mm (vertical height along wall)
  pattern: WallTilingPattern;
  groutMm: number;
  groutColor: string;
  color: string;
  bottomM?: number; // start height in metres (default 0)
  topM?: number; // end height in metres (default ceilingH)
  wastagePct?: number;
  pcsPerBox?: number;
  kgPerM2?: number;
  thicknessMm?: number;
};

/** Persisted per-design tiling configuration (stored on Design.tiling). */
export type TilingSettings = {
  rooms?: Record<string, RoomFloorTiling>;
  walls?: Record<string, WallFaceTiling>; // keyed by roomId (applies to all walls of that room)
  doors?: Record<string, DoorJoint>; // keyed by doorId
  kerfMm?: number; // saw blade kerf for offcut reuse (default 3)
  minOffcutMm?: number; // minimum usable offcut dimension (default 40)
};

export type ResolvedDoorJoint = {
  doorId: string;
  at: Pt;
  roomA: string;
  roomB?: string; // undefined for exterior doors
  wallAIndex: number;
  wallBIndex?: number;
  axis: Pt; // unit vector along the wall
  normal: Pt; // unit normal into roomA
  widthM: number; // doorway span in metres (default 0.9)
  joint: DoorJoint;
  continuousMerged: boolean;
};

export type TilePoly = {
  id: string;
  roomId: string; // owner room for counting
  renderRoomId: string; // room polygon this clipped shape lies inside
  kind: "full" | "cut";
  poly: Pt[];
  areaM2: number;
  widthMm: number;
  heightMm: number;
  isSliver: boolean;
  gridCol: number;
  gridRow: number;
  /** True for secondary clipped fragments of a cross-door continuous tile already counted in owner room. */
  dedupFragment?: boolean;
};

export type RoomTilingResult = {
  roomId: string;
  spec: RoomFloorTiling;
  specCode: string;
  groupId: string;
  origin: Pt;
  netAreaM2: number;
  tiles: TilePoly[];
  fullCount: number;
  cutCount: number;
  sliverCount: number;
  skirtingLengthM: number;
  skirtingPieces: number;
};

export type WallTileRect = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  kind: "full" | "cut";
  dedupFragment?: boolean;
};

export type WallDrillHole = {
  kind: "electric" | "plumbing";
  id: string;
  label: I18n;
  s: number; // distance along wall (m)
  h: number; // height above floor (m)
};

export type WallTilingFaceResult = {
  roomId: string;
  wallIndex: number;
  lenM: number;
  ceilingH: number;
  bottomM: number;
  topM: number;
  grossAreaM2: number;
  openingAreaM2: number;
  netAreaM2: number;
  openings: { kind: "door" | "window"; s0: number; s1: number; bottom: number; top: number }[];
  tiles: WallTileRect[];
  fullCount: number;
  cutCount: number;
  drillHoles: WallDrillHole[];
  specCode: string;
  spec: WallFaceTiling;
};

export type SpecBomLine = {
  specCode: string;
  role: "floor" | "wall";
  material: TilingMaterial;
  label: I18n;
  tileW: number;
  tileH: number;
  pattern: string;
  color: string;
  roomIds: string[];
  netAreaM2: number;
  fullCount: number;
  cutCount: number;
  offcutSaved: number;
  rawNeeded: number;
  wastagePct: number;
  buyCount: number;
  pcsPerBox: number;
  boxes: number;
  buyAreaM2: number;
  groutLengthM: number;
  groutTubes: number;
  adhesiveAreaM2: number;
  adhesiveBags: number;
  weightKg: number;
  cbm: number;
  explain: I18n;
};

export type TilingBom = {
  lines: SpecBomLine[];
  totalFloorAreaM2: number;
  totalWallAreaM2: number;
  totalFloorBuyAreaM2: number;
  totalWallBuyAreaM2: number;
  totalBuyAreaM2: number;
  totalFullTiles: number;
  totalCutTiles: number;
  totalOffcutSaved: number;
  totalBuyTiles: number;
  totalBoxes: number;
  totalGroutLengthM: number;
  totalGroutTubes: number;
  totalAdhesiveAreaM2: number;
  totalAdhesiveBags: number;
  skirtingLengthM: number;
  skirtingPieces: number;
  thresholdCount: number;
  stripCount: number;
  drillHoleCount: number;
  totalWeightKg: number;
  totalCbm: number;
  explain: I18n[];
};

export type TilingPlan = {
  settings: TilingSettings;
  rooms: RoomTilingResult[];
  doors: ResolvedDoorJoint[];
  mergeGroups: string[][];
  walls: WallTilingFaceResult[];
  bom: TilingBom;
};
