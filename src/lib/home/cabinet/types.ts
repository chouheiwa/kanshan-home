// Stage 3: Core domain types for the C-end Parametric Custom Cabinet Studio & 2D Cutlist Engine.
// Clean-room native TypeScript inspired by RajwanYair/WoodworkingShop (MIT).
// Panel dimensions are in millimetres (mm); world placement coordinates are in metres (m).
import type { I18n } from "../types";

export const CABINET_KINDS = [
  "wardrobe",
  "kitchen_base",
  "kitchen_wall",
  "kitchen_tall",
  "entryway",
  "tv_wall",
] as const;
export type CabinetKind = (typeof CABINET_KINDS)[number];

export const BOARD_MATERIALS = [
  "enf_particle",
  "plywood_multi",
  "osb_enf",
  "mdf_lacquer",
  "solid_oak",
] as const;
export type BoardMaterial = (typeof BOARD_MATERIALS)[number];

export const DOOR_STYLES = [
  "flat_matte",
  "pet_skin",
  "shaker",
  "glass_alu",
  "sliding",
  "open",
] as const;
export type DoorStyle = (typeof DOOR_STYLES)[number];

export const HARDWARE_TIERS = [
  "domestic_dtc",
  "mid_hettich",
  "premium_blum",
] as const;
export type HardwareTier = (typeof HARDWARE_TIERS)[number];

export const GRAIN_DIRECTIONS = ["vertical", "horizontal", "none"] as const;
export type GrainDirection = (typeof GRAIN_DIRECTIONS)[number];

export const ZONE_KINDS = [
  "hanging_long",
  "hanging_double",
  "shelves",
  "drawers",
  "appliance_bay",
  "shoe_rack",
  "tv_niche",
  "open_display",
] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

export type ZoneConfig = {
  id: string;
  kind: ZoneKind;
  /** Relative column width weight (e.g. 1, 1.5, 2). */
  widthRatio: number;
  /** Number of interior shelves in this zone (0–8). */
  shelves?: number;
  /** Number of interior drawers in this zone (0–6). */
  drawers?: number;
  /** Number of hanging rods (0–2). */
  hangingRods?: number;
  /** Explicit door leaf count for this bay (0–2); omit for automatic calculation. */
  doorCount?: number;
  /** Optional appliance tag for kitchen_tall / kitchen_base / tv_wall bays. */
  applianceLabel?: string;
};

export type BoardFormat = {
  id: string;
  label: I18n;
  /** Raw board width in mm (short side, e.g. 1220). */
  widthMm: number;
  /** Raw board length in mm (grain side, e.g. 2440). */
  lengthMm: number;
  /** Perimeter squaring trim in mm on each edge (default 10). */
  trimMm: number;
};

export type CabinetWorldPos = {
  /** World X center in metres. */
  x: number;
  /** World Z center in metres. */
  z: number;
  /** Rotation in degrees around Y axis (0 = facing +Z, 90 = facing +X, 180 = facing -Z, 270 = facing -X). */
  rot: number;
  /** Vertical elevation from floor in metres (e.g. 1.45 for kitchen_wall). */
  elevationM?: number;
};

export type CabinetSpec = {
  id: string;
  /** Optional link to Floorplan Room.id; detached cleanly on floorplanRevision bump. */
  roomId?: string;
  /** Optional custom homeowner label. */
  name?: string;
  kind: CabinetKind;
  presetId?: string;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  toeKickMm: number;
  carcassThicknessMm: number;
  backThicknessMm: number;
  doorThicknessMm: number;
  material: BoardMaterial;
  doorStyle: DoorStyle;
  hardwareTier: HardwareTier;
  grainDirection: GrainDirection;
  carcassColor: string;
  doorColor: string;
  zones: ZoneConfig[];
  worldPos?: CabinetWorldPos;
};

/** Persisted per-design custom cabinet configuration (stored on Design.cabinets). */
export type CabinetSettings = {
  items: CabinetSpec[];
  boardFormatId?: string;
  kerfMm?: number;
  minOffcutMm?: number;
};

export type MaterialGroup = "carcass" | "back" | "door";

export type PanelRole =
  | "side"
  | "top"
  | "bottom"
  | "divider"
  | "shelf"
  | "back"
  | "door"
  | "drawer_front"
  | "drawer_side"
  | "drawer_back"
  | "drawer_bottom"
  | "toe_kick"
  | "top_stretcher";

export type PanelPart = {
  id: string;
  cabinetId: string;
  role: PanelRole;
  label: I18n;
  /** Dimension across grain (mm). */
  widthMm: number;
  /** Dimension along grain (mm). */
  lengthMm: number;
  thicknessMm: number;
  materialGroup: MaterialGroup;
  material: BoardMaterial;
  color: string;
  /** When true, 90° rotation is prohibited during 2D sheet nesting. */
  grainLock: boolean;
  edgeBandEdges: { top: boolean; bottom: boolean; left: boolean; right: boolean };
  /** Total edge-banding length in mm for a single piece. */
  edgeBandMm: number;
  edgeBandThicknessMm: 1 | 2;
  qty: number;
  /** Area of one piece in m². */
  areaM2: number;
};

export type HardwareKind =
  | "hinge_soft_close"
  | "drawer_slide_pair"
  | "hanging_rod"
  | "shelf_pin"
  | "handle"
  | "cam_connector"
  | "sliding_track_set"
  | "anti_tip_bracket"
  | "adjustable_foot";

export type HardwareItem = {
  kind: HardwareKind;
  label: I18n;
  tier: HardwareTier;
  qty: number;
  unit: I18n;
  unitPriceCny: number;
  totalCny: number;
};

/** Axis-aligned box mesh primitive in cabinet-local metres (origin at bottom-center; front faces +Z). */
export type BoxMesh3D = {
  id: string;
  role: PanelRole | "rod" | "handle";
  cx: number;
  cy: number;
  cz: number;
  sx: number;
  sy: number;
  sz: number;
  color: string;
  materialGroup: MaterialGroup | "metal" | "glass";
};

export type CabinetDecomposition = {
  spec: CabinetSpec;
  panels: PanelPart[];
  hardware: HardwareItem[];
  meshes: BoxMesh3D[];
  projectionAreaM2: number;
  expandedPanelAreaM2: number;
  carcassAreaM2: number;
  doorAreaM2: number;
  backAreaM2: number;
  edgeBandingM: number;
  expandedToProjectionRatio: number;
};

export type PlacedCutRect = {
  partId: string;
  instanceIndex: number;
  cabinetId: string;
  label: string;
  role: PanelRole;
  xMm: number;
  yMm: number;
  widthMm: number;
  lengthMm: number;
  rotated: boolean;
  grainLock: boolean;
  color: string;
};

export type OffcutRect = {
  xMm: number;
  yMm: number;
  widthMm: number;
  lengthMm: number;
  areaM2: number;
};

export type CutSheet = {
  sheetIndex: number;
  materialGroup: MaterialGroup;
  material: BoardMaterial;
  thicknessMm: number;
  boardWidthMm: number;
  boardLengthMm: number;
  placements: PlacedCutRect[];
  offcuts: OffcutRect[];
  usedAreaM2: number;
  sheetAreaM2: number;
  utilizationPct: number;
};

export type OptimizerStrategy =
  | "maxrects_bssf"
  | "maxrects_baf"
  | "guillotine_bssf"
  | "guillotine_baf";

export type CutSheetLayout = {
  strategy: OptimizerStrategy;
  boardFormat: BoardFormat;
  kerfMm: number;
  minOffcutMm: number;
  sheets: CutSheet[];
  totalSheets: number;
  totalPartsPlaced: number;
  unplacedPartIds: string[];
  overallUtilizationPct: number;
  reusableOffcutCount: number;
  reusableOffcutAreaM2: number;
  byGroup: Record<MaterialGroup, { sheets: number; utilizationPct: number; thicknessMm: number }>;
  explain: I18n;
};

export type CabinetCostBreakdown = {
  market: string;
  currency: string;
  perCny: number;
  projectionAreaM2: number;
  expandedAreaM2: number;
  expandedRatio: number;
  /** Typical showroom quote priced by projection area (投影面积). */
  projectionQuoteCny: number;
  projectionQuoteLocal: number;
  /** Typical showroom quote priced by expanded panel area (展开面积) + hardware add-ons. */
  expandedQuoteCny: number;
  expandedQuoteLocal: number;
  /** Transparent GBA/Foshan factory-direct cutlist cost (actual sheets + edge banding + hardware + CNC). */
  factoryDirectCny: number;
  boardSheetsCostCny: number;
  edgeBandingCostCny: number;
  hardwareCostCny: number;
  cncProcessingCny: number;
  /** Estimated landed cost in destination market (factory direct + flat-pack sea freight + duty + tax + install). */
  factoryLandedCny: number;
  factoryLandedLocal: number;
  localRetailLowLocal: number;
  localRetailHighLocal: number;
  flatPackCbm: number;
  flatPackWeightKg: number;
  pitfallAlerts: I18n[];
  explain: I18n[];
};

export type CabinetBom = {
  settings: CabinetSettings;
  decompositions: CabinetDecomposition[];
  layout: CutSheetLayout;
  cost: CabinetCostBreakdown;
  totalCabinets: number;
  totalPanels: number;
  totalSheets: number;
  totalEdgeBandingM: number;
  hardwareSummary: HardwareItem[];
  flatPackCbm: number;
  flatPackWeightKg: number;
};
