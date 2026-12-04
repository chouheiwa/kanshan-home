// Stage 5: Core domain types for the Ceiling & Feature Wall Builder.
// Clean-room native TypeScript. Plan coordinates are in metres (m); detail dimensions in millimetres (mm).
import type { I18n, Pt } from "../types";

export const CEILING_STYLES = ["flat", "double_eyelid", "cove", "suspended"] as const;
export type CeilingStyle = (typeof CEILING_STYLES)[number];

export const CURTAIN_BOX_MODES = ["none", "single", "double"] as const;
export type CurtainBoxMode = (typeof CURTAIN_BOX_MODES)[number];

export const FEATURE_WALL_STYLES = [
  "wood_slats",
  "stone_split",
  "french_molding",
  "floating_tv",
] as const;
export type FeatureWallStyle = (typeof FEATURE_WALL_STYLES)[number];

export type RoomCeilingConfig = {
  roomId: string;
  style: CeilingStyle;
  /** Main ceiling drop below structural slab in mm (0–450). */
  dropMm: number;
  /** Recessed curtain track pocket along the room's window wall. */
  curtainBox: CurtainBoxMode;
  /** Include recessed warm linear LED cove lighting. */
  coveLed: boolean;
  /** Number of recessed no-main-light downlights (0–32). */
  downlightCount: number;
  /** Local AC plenum / duct soffit drop in mm (0–400). */
  acSoffitMm: number;
  /** Perimeter border width (double_eyelid / cove) or shadow gap (suspended) in mm. */
  borderWidthMm?: number;
  /** Use moisture-resistant gypsum board (recommended for kitchen/bathroom/balcony). */
  moistureResistant?: boolean;
  /** Optional ceiling paint colour hex. */
  accentColor?: string;
};

export type FeatureWallConfig = {
  id: string;
  roomId: string;
  /** Matches Wall.index from wallIndex(fp). */
  wallIndex: number;
  style: FeatureWallStyle;
  /** Vertical wood slat width in mm (15–80). */
  slatWidthMm: number;
  /** Gap between adjacent wood slats in mm (8–60). */
  slatGapMm: number;
  /** Primary accent colour hex (wood tone, stone tint, or paint colour). */
  accentColor: string;
  /** Include cantilevered floating TV / media console. */
  includeFloatingConsole: boolean;
  /** Optional secondary surface colour hex for split / backing zones. */
  secondaryColor?: string;
  /** Optional floating console length override in mm (clamped to clear wall span). */
  consoleLengthMm?: number;
  /** Include hidden vertical or under-console LED accent backlight. */
  ledBacklight?: boolean;
};

/** Persisted per-design ceiling & feature-wall configuration (stored on Design.ceilingWall). */
export type CeilingWallSettings = {
  /** Optional structural slab height override in metres (default from design.electric.ceilingH or 2.60 m). */
  ceilingHeightM?: number;
  /** Per-room ceiling configuration keyed by Room.id. */
  rooms: Record<string, RoomCeilingConfig>;
  /** Configured architectural feature walls. */
  featureWalls: FeatureWallConfig[];
};

export type ClearHeightCheck = {
  slabHeightM: number;
  mainClearHeightM: number;
  minClearHeightM: number;
  effectiveDropMm: number;
  status: "ok" | "warn" | "risk";
  warning?: I18n;
};

export type CurtainBoxGeometry = {
  wallIndex: number;
  a: Pt;
  b: Pt;
  inward: Pt;
  lengthM: number;
  depthMm: number;
  dropMm: number;
  mode: Exclude<CurtainBoxMode, "none">;
};

export type LedCoveSegment = {
  a: Pt;
  b: Pt;
  lengthM: number;
  elevationM: number;
};

export type DownlightPoint = {
  id: string;
  x: number;
  z: number;
  y: number;
  beamDeg: number;
  watt: number;
  wallOffsetM: number;
};

export type AcSoffitGeometry = {
  wallIndex: number;
  a: Pt;
  b: Pt;
  inward: Pt;
  lengthM: number;
  /** Horizontal projection from wall centerline into room (m). */
  depthM: number;
  /** Vertical drop depth below structural slab (mm). */
  dropMm: number;
  /** Linear supply/return diffuser grille centre in world XZ. */
  grilleCenter: Pt;
  /** Linear diffuser grille length (m). */
  grilleLengthM: number;
  /** Bottom elevation Y of the soffit / flush grille mount (m). */
  grilleY: number;
  /** True when the soffit is required/driven by ducted AC (linear diffuser grilles mount here). */
  ducted: boolean;
};

export type MepCeilingClash = {
  id: string;
  roomId: string;
  roomName: I18n;
  kind: "ducted_ac" | "cold_water" | "hot_water" | "refrigerant" | "overhead_conduit";
  requiredDropMm: number;
  actualDropMm: number;
  protrusionMm: number;
  severity: "warn" | "risk";
  message: I18n;
  suggestion: I18n;
};

export type RoomCeilingGeometry = {
  roomId: string;
  config: RoomCeilingConfig;
  polygon: Pt[];
  innerPolygon: Pt[];
  areaM2: number;
  perimeterM: number;
  /** Net gypsum board surface area (horizontal + vertical fascia risers) in m². */
  gypsumNetAreaM2: number;
  clearHeight: ClearHeightCheck;
  curtainBox: CurtainBoxGeometry | null;
  acSoffit?: AcSoffitGeometry | null;
  coveSegments: LedCoveSegment[];
  covePerimeterM: number;
  downlights: DownlightPoint[];
  /** Two-tier eyelid drop depths [outerTierMm, innerTierMm] when style === "double_eyelid". */
  eyelidStepsMm: [number, number] | null;
};

export type FeatureWallOpening = {
  kind: "door" | "window";
  s0: number;
  s1: number;
  bottom: number;
  top: number;
};

export type SlatStrip = {
  s0: number;
  s1: number;
  y0: number;
  y1: number;
};

export type MoldingFrameRect = {
  s0: number;
  s1: number;
  y0: number;
  y1: number;
  perimeterM: number;
};

export type AccentPanelRect = {
  s0: number;
  s1: number;
  y0: number;
  y1: number;
  areaM2: number;
  role: "stone" | "wood" | "paint" | "backing";
  color: string;
};

export type FloatingConsoleSpec = {
  s0: number;
  s1: number;
  widthM: number;
  depthM: number;
  heightM: number;
  elevationM: number;
  color: string;
};

export type SocketClearanceAlert = {
  pointId: string;
  device: string;
  s: number;
  h: number;
  status: "clear" | "conflict";
  message: I18n;
};

export type FeatureWallGeometry = {
  config: FeatureWallConfig;
  roomId: string;
  wallIndex: number;
  wallA: Pt;
  wallB: Pt;
  wallU: Pt;
  inward: Pt;
  lenM: number;
  heightM: number;
  grossAreaM2: number;
  openingAreaM2: number;
  netAreaM2: number;
  openings: FeatureWallOpening[];
  slats: SlatStrip[];
  slatCount: number;
  slatLinearM: number;
  moldingFrames: MoldingFrameRect[];
  moldingLinearM: number;
  panels: AccentPanelRect[];
  accentPanelAreaM2: number;
  floatingConsole: FloatingConsoleSpec | null;
  ledBacklightM: number;
  socketChecks: SocketClearanceAlert[];
};

export type CeilingWallBomLine = {
  key: string;
  category: "ceiling" | "lighting" | "feature_wall";
  label: I18n;
  qty: number;
  unit: I18n;
  unitCode: "sheet" | "m" | "m2" | "pcs" | "set";
  cnyLow: number;
  cnyHigh: number;
  localLow: number;
  localHigh: number;
};

export type CeilingWallBom = {
  market: string;
  currency: string;
  perCny: number;
  /** Total gypsum area including 10% wastage (m²). */
  gypsumAreaM2: number;
  /** Standard 1200×2400 mm (2.88 m²) gypsum sheets. */
  gypsumBoards: number;
  /** Moisture-resistant gypsum sheets (subset of gypsumBoards). */
  moistureGypsumBoards: number;
  /** Light-steel keel linear metres (main + secondary + perimeter). */
  lightSteelKeelM: number;
  /** Total curtain-box carpentry linear metres. */
  curtainBoxM: number;
  /** Total recessed LED strip linear metres (coves + feature-wall backlights). */
  ledStripM: number;
  /** 24V constant-voltage LED drivers (1 per 10 m). */
  ledDrivers: number;
  /** Total recessed downlights. */
  downlightCount: number;
  /** Total wood slat pieces across all feature walls. */
  woodSlatCount: number;
  /** Total wood slat linear metres (incl. 10% cut waste). */
  woodSlatLinearM: number;
  /** Total sintered stone / decorative accent panel area (incl. 8% waste, m²). */
  accentPanelAreaM2: number;
  /** Total PU / gypsum molding linear metres (incl. 10% mitre waste). */
  moldingLinearM: number;
  floatingConsoleCount: number;
  floatingConsoleLinearM: number;
  lines: CeilingWallBomLine[];
  totalCnyRange: [number, number];
  totalLocalRange: [number, number];
  ceilingLocalRange: [number, number];
  featureWallLocalRange: [number, number];
  explain: I18n[];
};

export type CeilingWallPlan = {
  settings: CeilingWallSettings;
  slabHeightM: number;
  rooms: RoomCeilingGeometry[];
  featureWalls: FeatureWallGeometry[];
  clearHeightWarnings: { roomId: string; clearHeight: ClearHeightCheck }[];
  mepClashes: MepCeilingClash[];
  bom: CeilingWallBom;
};
