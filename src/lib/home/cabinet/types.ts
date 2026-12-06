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
  // Item #161 Wave 3: 4 high-frequency living custom cabinetry kinds
  "sideboard",
  "balcony_laundry",
  "bath_vanity",
  "bay_window_desk",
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
  "louver",
  "glass_alu",
  "sliding",
  "open",
  // Stage 11: extended door front styles
  "flat",
  "fluted_glass",
  "handleless_tall",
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
  // Item #161 Wave 3: specialized zones for sideboard, balcony laundry, bathroom vanity & bay-window desk
  "water_bar",
  "washer_dryer_stack",
  "cleaning_tall",
  "vanity_basin",
  "bay_desk",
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
  /** Multi-story floor level index (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F). Defaults to 0 when omitted. */
  levelIndex?: number;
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
  // Stage 11: Advanced non-standard custom cabinetry (100% backward-compatible)
  /** L-shaped corner return wing length in mm (0 or 600–2400). */
  cornerWingMm?: number;
  /** Which end the L-corner return wing extends forward from (default "right"). */
  cornerWingSide?: "left" | "right";
  /** Top ceiling-beam cutout notch dimensions in mm for full-height wardrobes. */
  beamNotchMm?: { widthMm: number; heightMm: number };
  /** Integrated interior motion-sensor LED strips. */
  interiorLed?: boolean;
  /** Item #161: Bathroom floating vanity + mirror cabinet + wall-hung toilet & wet/dry curb preview options. */
  bathOptions?: {
    wallHungToilet?: boolean;
    wetDryShowerCurb?: boolean;
    underVanityLed?: boolean;
    wallDrainCutout?: boolean;
  };
  /** Item #161: Optional kitchen high-low countertop step height in mm (e.g. 80–100mm). */
  highLowStepMm?: number;
  /** Item #169: Interactive free-grid recursive interior divisions (horizontal shelves, vertical sub-dividers, drawers, trouser racks, per-cell LEDs). */
  customGrid?: import("../cabinetCustom").CabinetGridNode;
  /** Item #169: Handle / handleless craft (bevel_45 / push_open / gola_profile / classic_handle). */
  handleCraft?: import("../cabinetCustom").HandleCraft;
  /** P0-6: Set when free wall edit shifts/shrinks room bounds over an existing cabinet. */
  needsRemeasure?: boolean;
  remeasureReason?: string;
};

/** Persisted per-design custom cabinet configuration (stored on Design.cabinets). */
export type CabinetSettings = {
  items: CabinetSpec[];
  boardFormatId?: string;
  kerfMm?: number;
  minOffcutMm?: number;
  /** Item #161: Primary cook's height in cm (140–205, default 165) for ergonomic high-low kitchen countertop calculation. */
  kitchenChefHeightCm?: number;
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
  | "top_stretcher"
  // Stage 11: L-corner & ceiling-beam notch panel roles
  | "corner_wing_side"
  | "corner_wing_shelf"
  | "corner_wing_door"
  | "corner_blind_filler"
  | "beam_notch_filler";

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
  | "adjustable_foot"
  // Stage 11: Advanced hardware
  | "door_straightener"
  | "corner_carousel"
  | "corner_hinge_165"
  | "sensor_led_strip"
  // Item #169: Free-grid & handleless/glass door craft hardware
  | "trouser_rack"
  | "push_opener"
  | "gola_profile_m"
  | "led_driver"
  | "alu_glass_m2";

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
  role: PanelRole | "rod" | "handle" | "door_frame" | "louver_slat" | "gola_profile" | "trouser_rack";
  cx: number;
  cy: number;
  cz: number;
  sx: number;
  sy: number;
  sz: number;
  color: string;
  materialGroup: MaterialGroup | "metal" | "glass" | "led";
  /** Optional door surface craft tag for procedural 3D textures (e.g., fluted glass vertical ribs). */
  surfaceCraft?: "flat" | "shaker" | "louver" | "fluted_glass";
  // Stage 11: optional interactive 3D door/drawer open-close animation metadata
  anim?: {
    kind: "hinged_door" | "sliding_door" | "drawer";
    hingeX?: number;
    hingeZ?: number;
    swingSign?: 1 | -1;
    slideAxis?: "x" | "z";
    slideDist?: number;
  };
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
