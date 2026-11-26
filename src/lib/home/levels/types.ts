// Stage 8 + Villa Stage A: Multi-Level Floorplans, Villa Architecture & Parametric Staircases domain types.
import type { Door, I18n, Pt, Room } from "../types";

export const STAIR_KINDS = ["straight", "l_shaped", "u_shaped", "spiral"] as const;
export type StairKind = (typeof STAIR_KINDS)[number];

export const STAIR_MATERIALS = ["oak_steel", "concrete_wood", "floating_oak", "glass_steel"] as const;
export type StairMaterial = (typeof STAIR_MATERIALS)[number];

export const BUILDING_TYPES = ["apartment", "duplex", "townhouse", "villa", "ikkodate"] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];

export const LEVEL_VIEW_MODES = ["single", "stacked", "exploded"] as const;
export type LevelViewMode = (typeof LEVEL_VIEW_MODES)[number];

export const ROOF_STYLES = ["flat", "gable", "terrace"] as const;
export type RoofStyle = (typeof ROOF_STYLES)[number];

export const ROOF_MATERIALS = ["tile_slate", "metal_seam", "terracotta", "concrete_deck"] as const;
export type RoofMaterial = (typeof ROOF_MATERIALS)[number];

export type RoofSpec = {
  style: RoofStyle;
  ridgeHeightM: number;
  overhangM: number;
  material: RoofMaterial;
};

export const EXTERIOR_FEATURE_KINDS = [
  "courtyard_lawn",
  "wood_deck",
  "perimeter_fence",
  "plunge_pool",
  "carport",
] as const;
export type ExteriorFeatureKind = (typeof EXTERIOR_FEATURE_KINDS)[number];

export type ExteriorFeature = {
  id: string;
  kind: ExteriorFeatureKind;
  label: string;
  polygon: Array<[number, number]>;
  elevationM?: number;
};

export type VoidPolygon = {
  id: string;
  label: string;
  kind: "atrium" | "stairwell";
  fromLevelIndex: number;
  toLevelIndex: number;
  polygon: Array<[number, number]>;
};

export type WindowOpening = {
  id: string;
  x: number;
  z: number;
  widthM?: number;
  sillHeightM?: number;
  rad?: number;
};

export type StairSpec = {
  id: string;
  kind: StairKind;
  origin: Pt; // world-space start of bottom riser (or center column for spiral) (m)
  rotationDeg: number; // orientation around Y axis in degrees
  widthM: number; // clear flight width (0.75–1.80 m)
  floorToFloorM: number; // total vertical rise to next floor top (2.4–4.5 m)
  targetRiserMm?: number; // desired riser height h (140–210 mm, default 172)
  treadDepthMm?: number; // tread going b (220–340 mm, default 280)
  slabThicknessM?: number; // upper slab thickness (m, default 0.18)
  landingDepthM?: number; // landing depth for L/U stairs (defaults to widthM)
  turnDirection?: "left" | "right";
  splitRatio?: number; // fraction of risers before landing (0.25–0.75, default 0.5)
  /** Spiral staircase inner core column radius (m, default 0.12). */
  innerRadiusM?: number;
  /** Spiral staircase outer radius (m, defaults to innerRadiusM + widthM). */
  outerRadiusM?: number;
  /** Spiral staircase total angular sweep in degrees (180–540, default 360). */
  totalSweepDeg?: number;
  hasHandrail: boolean;
  material?: StairMaterial;
};

export type FloorLevel = {
  id: string;
  levelIndex: number; // -1 basement, 0 = 1F, 1 = 2F, 2 = 3F
  label: I18n;
  elevationM: number; // floor slab top elevation relative to 1F (0.0 m)
  ceilingHeightM: number; // clear height of this level (m)
  slabThicknessM?: number; // structural slab thickness (default 0.18 m)
  rooms?: Room[]; // optional per-level room geometry; omitted on level 0 -> inherits base Floorplan.rooms
  doors?: Door[]; // optional per-level doors
  windows?: WindowOpening[]; // optional per-level window openings
  stairSpec?: StairSpec; // staircase ascending from this level to levelIndex + 1
  uploadedPlanName?: string; // original uploaded file name for per-floor custom floorplan
  floorAreaM2?: number; // cached gross area of this floor
};

export type LevelsSettings = {
  enabled: boolean;
  activeLevelIndex: number;
  showStacked3D?: boolean;
  buildingType?: BuildingType;
  viewMode?: LevelViewMode;
  showExteriorShell?: boolean;
  roof?: RoofSpec;
  exterior?: ExteriorFeature[];
  voids?: VoidPolygon[];
  levels: FloorLevel[];
};

export type StairStepBox = {
  id: string;
  kind: "tread" | "riser" | "landing" | "stringer" | "handrail" | "post";
  cx: number;
  cy: number;
  cz: number;
  sx: number;
  sy: number;
  sz: number;
  rotY: number;
  color: string;
};

export type StairValidationIssue = {
  id: string;
  level: "info" | "warn" | "risk";
  message: I18n;
};

export type StairValidation = {
  passed: boolean;
  blondelMm: number; // 2h + b
  blondelStatus: "ideal" | "acceptable" | "uncomfortable";
  riserHeightMm: number;
  treadDepthMm: number;
  riserCount: number;
  pitchDeg: number;
  headroomM: number;
  requiresHandrail: boolean;
  issues: StairValidationIssue[];
};

export type StairGeometry = {
  spec: StairSpec;
  riserCount: number;
  riserHeightMm: number;
  treadDepthMm: number;
  totalRunM: number;
  footprintAreaM2: number;
  footprintPolygon: Pt[];
  boundingBox: { minX: number; maxX: number; minZ: number; maxZ: number };
  landing?: { cx: number; cy: number; cz: number; w: number; d: number };
  boxes: StairStepBox[];
  validation: StairValidation;
};

export type RiserAlignmentIssue = {
  lowerLevelIndex: number;
  upperLevelIndex: number;
  upperRoomId: string;
  upperRoomName: I18n;
  upperRoomKind: Room["kind"];
  nearestLowerWetRoomId?: string;
  nearestLowerWetRoomName?: I18n;
  horizontalOffsetM: number;
  severity: "ok" | "warn" | "risk";
  message: I18n;
};

export type RiserAlignmentReport = {
  aligned: boolean;
  wetPairsChecked: number;
  misalignedCount: number;
  issues: RiserAlignmentIssue[];
  summary: I18n;
};

export type LevelRollupItem = {
  levelIndex: number;
  id: string;
  label: I18n;
  elevationM: number;
  ceilingHeightM: number;
  roomCount: number;
  areaM2: number;
  hasStair: boolean;
  stairPassed?: boolean;
};

export type MultiLevelSummary = {
  enabled: boolean;
  levelCount: number;
  activeLevelIndex: number;
  totalGrossAreaM2: number;
  perLevel: LevelRollupItem[];
  riserAlignment: RiserAlignmentReport;
};
