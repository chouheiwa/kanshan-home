// Stage 8: Parametric Windows/Doors & Balcony Enclosure domain types.
import type { I18n } from "../types";

export const OPENING_KINDS = [
  "casement_window",
  "sliding_window",
  "bay_window",
  "folding_door",
  "sliding_door",
  "fluted_glass_door",
  "solid_wood",
  "invisible",
  "pocket_sliding",
  "balcony_enclosure",
] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number];

/** Item #170: 4 selectable interior door styles with 3D geometry & takeoff. */
export const INTERIOR_DOOR_KINDS = [
  "solid_wood",
  "invisible",
  "fluted_glass_door",
  "pocket_sliding",
] as const;
export type InteriorDoorKind = (typeof INTERIOR_DOOR_KINDS)[number];

/** Item #170: Window sash opening mode (fixed floor-to-ceiling / tilt-turn / sliding / bay corner). */
export const WINDOW_SASH_MODES = [
  "fixed_floor_glass",
  "tilt_turn",
  "sliding",
  "bay_corner",
] as const;
export type WindowSashMode = (typeof WINDOW_SASH_MODES)[number];

export const TRANSOM_POSITIONS = ["none", "top", "bottom", "both"] as const;
export type TransomPosition = (typeof TRANSOM_POSITIONS)[number];

export const PROFILE_SERIES = ["al_70", "al_80", "al_108", "slim_16"] as const;
export type ProfileSeries = (typeof PROFILE_SERIES)[number];

export const GLASS_SPECS = [
  "double_clear",
  "double_lowe",
  "triple_lowe",
  "laminated_soundproof",
  "fluted_tempered",
] as const;
export type GlassSpec = (typeof GLASS_SPECS)[number];

export type OpeningWorldPos = {
  x: number;
  z: number;
  rot: number; // degrees around Y axis
  elevationM?: number;
};

export type OpeningConfig = {
  id: string;
  presetId?: string;
  roomId?: string;
  name?: string;
  kind: OpeningKind;
  profile: ProfileSeries;
  glass: GlassSpec;
  widthMm: number; // total developed width (400–12000 mm)
  heightMm: number; // opening height (400–3200 mm)
  sillHeightMm: number; // 0 for full-height doors; 450–1100 mm for windows/balcony parapet
  bayDepthMm?: number; // bay window sill depth (mm), used when kind === "bay_window"
  frameColor: string;
  mullionCols: number; // vertical bays (1–10; quick UI presets 1–5)
  transomRow?: boolean; // horizontal transom division (fixed bottom safety strip or top vent)
  /** Item #170: Upper fixed vent transom, lower safety guardrail transom, or both. */
  transomPosition?: "top" | "bottom" | "both";
  /** Item #170: Explicit sash mode for windows (fixed large glass / tilt-turn / sliding / bay corner). */
  sashMode?: WindowSashMode;
  openingSashes: number; // operable casement/sliding/folding leaves
  hasScreenMesh: boolean; // 304 stainless / HD diamond insect screen per operable sash
  cornerPosts: number; // 0–4 structural corner posts (L-balcony = 1, U-balcony/bay = 2)
  floorLevel: number; // building storey (1–60) for wind-load & crane hoisting checks
  /** Multi-story villa/house level index (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F); distinct from high-rise storey `floorLevel`. */
  villaLevelIndex?: number;
  removeOldWindow?: boolean; // demolition & haul-away of existing balcony railing / old frames
  needsCrane?: boolean; // force high-floor crane hoisting (also auto-flagged when oversized pane on high floor)
  waterproofSealant?: boolean; // structural weatherproof silicone & sill flashing
  worldPos?: OpeningWorldPos;
};

export type OpeningsSettings = {
  items: OpeningConfig[];
  buildingFloor?: number;
};

export type MullionCell = {
  col: number;
  row: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  paneAreaM2: number;
  operable: boolean;
  hasScreen: boolean;
  glass: GlassSpec;
  isTransom: boolean;
};

export type OpeningHardwareKind =
  | "handle"
  | "multipoint_lock"
  | "hinge_pair"
  | "screen_mesh"
  | "folding_track"
  | "sliding_roller"
  | "corner_post"
  | "sealant_tube"
  | "bay_sill_stone"
  | "magnetic_lock"
  | "hydraulic_hinge"
  | "door_casing"
  | "top_hanging_rail";

export type OpeningHardwareLine = {
  kind: OpeningHardwareKind;
  label: I18n;
  qty: number;
  unitCny: number;
  totalCny: number;
};

export type OpeningComplianceNote = {
  id: string;
  level: "info" | "warn" | "risk";
  message: I18n;
};

export type OpeningBreakdown = {
  config: OpeningConfig;
  grossAreaM2: number;
  billedAreaM2: number;
  glassAreaM2: number;
  profileLengthM: number;
  baySillAreaM2: number;
  cells: MullionCell[];
  maxSinglePaneAreaM2: number;
  craneRequired: boolean;
  hardware: OpeningHardwareLine[];
  baseUnitRateCny: number;
  baseAreaCny: number;
  openingSashSurchargeCny: number;
  glassUpgradeCny: number;
  cornerPostCny: number;
  screenMeshCny: number;
  craneAndRemovalCny: number;
  waterproofAndHardwareCny: number;
  totalCny: number;
  effectiveUnitCnyPerM2: number;
  hiddenAddonsPct: number;
  complianceNotes: OpeningComplianceNote[];
};

export type OpeningsBom = {
  market: string;
  currency: string;
  perCny: number;
  items: OpeningBreakdown[];
  totalOpenings: number;
  totalInteriorDoors: number;
  interiorDoorCny: number;
  windowEnclosureAreaM2: number;
  totalGrossAreaM2: number;
  totalBilledAreaM2: number;
  totalGlassAreaM2: number;
  totalProfileLengthM: number;
  totalOpeningSashes: number;
  totalCornerPosts: number;
  hardwareSummary: OpeningHardwareLine[];
  baseAreaCny: number;
  openingSashSurchargeCny: number;
  glassUpgradeCny: number;
  cornerPostCny: number;
  screenMeshCny: number;
  craneAndRemovalCny: number;
  waterproofAndHardwareCny: number;
  totalCny: number;
  totalLocal: number;
  effectiveUnitCnyPerM2: number;
  hiddenAddonsPct: number;
  complianceNotes: OpeningComplianceNote[];
  pitfallAlerts: I18n[];
};

export type BalconyQuoteVerdict = "fair" | "low_bait" | "missing_addons" | "high_markup";

export type BalconyEnclosureQuoteAudit = {
  verdict: BalconyQuoteVerdict;
  bomTotalCny: number;
  quotedTotalCny: number;
  deltaCny: number;
  deltaPct: number;
  quotedUnitRateCny?: number;
  effectiveUnitRateCny: number;
  suspectedHiddenAddonsCny: number;
  redFlags: I18n[];
  explain: I18n[];
  negotiationQuestions: I18n[];
};
