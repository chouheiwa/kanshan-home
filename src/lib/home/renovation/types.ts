// Stage 11: Wall Demolition/Reconstruction (Red/Blue), Structural Elements (Columns/Flues/Arches/Niches),
// Floor Borders (波打线/拼花/过渡), and Recessed Magnetic-Track Lighting (无主灯磁吸轨道) domain types.
import type { I18n, Pt } from "../types";

export const WALL_EDIT_KINDS = ["demolish", "build_new"] as const;
export type WallEditKind = (typeof WALL_EDIT_KINDS)[number];

export const WALL_MATERIALS = ["brick", "light_partition", "glass_partition"] as const;
export type WallMaterial = (typeof WALL_MATERIALS)[number];

export type WallModification = {
  id: string;
  roomId?: string;
  label?: string;
  /** World-coordinate start endpoint (metres). */
  p1: Pt;
  /** World-coordinate end endpoint (metres). */
  p2: Pt;
  /** Wall thickness in mm (e.g. 120 partition, 200 brick/structural, 60 glass). */
  thicknessMm: number;
  /** Wall height in metres (default 2.6). */
  heightM: number;
  /** Red = demolish, Blue = build_new. */
  kind: WallEditKind;
  /** Load-Bearing Safety Lock flag: when true, demolition is strictly blocked with a safety alert. */
  isLoadBearing: boolean;
  /** Construction material (used for new walls and rubble estimation on demolition). */
  material: WallMaterial;
};

export const STRUCTURAL_ELEMENT_KINDS = [
  "column",
  "flue",
  "pipe_shaft",
  "arch_doorway",
  "wall_niche",
] as const;
export type StructuralElementKind = (typeof STRUCTURAL_ELEMENT_KINDS)[number];

export type StructuralElement = {
  id: string;
  roomId?: string;
  label?: string;
  kind: StructuralElementKind;
  /** World center X in metres. */
  x: number;
  /** World center Z in metres. */
  z: number;
  /** Orientation around Y axis in degrees. */
  rotDeg?: number;
  /** Width along local X in mm (column/flue/shaft width or arch/niche clear opening width). */
  widthMm: number;
  /** Depth along local Z in mm (column/flue/shaft depth, arch wall depth, or niche recess depth). */
  depthMm: number;
  /** Height in mm (full height for vertical shafts/columns, opening height for arch, recess height for niche). */
  heightMm: number;
  /** Elevation from floor in mm (default 0 for column/flue/arch, ~900 for wall_niche). */
  sillHeightMm?: number;
  /** Arch curve radius in mm (defaults to widthMm / 2 for semicircular arch). */
  archRadiusMm?: number;
  /** Arch spring-line height from floor in mm (where straight jamb transitions to curved arch). */
  archSpringHeightMm?: number;
  /** Number of interior shelves inside a recessed wall_niche (0–5). */
  shelfCount?: number;
  /** Integrated low-voltage warm LED strip inside a recessed wall_niche. */
  ledBacklight?: boolean;
  /** Acoustic soundproofing & fireproof cladding wrap for pipe_shaft / flue. */
  soundproofWrap?: boolean;
};

export const FLOOR_BORDER_STYLES = [
  "border_line",
  "double_border",
  "entryway_medallion",
  "hex_wood_transition",
] as const;
export type FloorBorderStyle = (typeof FLOOR_BORDER_STYLES)[number];

export type FloorBorderSpec = {
  id: string;
  roomId: string;
  style: FloorBorderStyle;
  /** Strip width in mm (80–250 for border lines; 600–1600 for medallion/transition). */
  widthMm: number;
  /** Primary border tile/stone hex colour. */
  color: string;
  /** Optional brass/contrast inner accent hex colour. */
  accentColor?: string;
  /** Distance inset from room walls in mm (default 300). */
  insetMm?: number;
};

export type MagneticTrackSpec = {
  id: string;
  roomId: string;
  /** Polyline waypoints in world coordinates (metres, min 2 points). */
  path: Pt[];
  /** Number of magnetic LED modules (flood / grille / spotlight) snapped onto the rail. */
  fixtureCount: number;
  /** True = pre-embedded trimless recessed track (预埋无边框), false = surface-mounted (明装). */
  flushMount: boolean;
  /** Optional curved-soffit ceiling (弧形边吊) paired with the trimless magnetic track. */
  curvedSoffit?: boolean;
  /** Wattage per magnetic fixture module (default 12W). */
  wattsPerFixture?: number;
};

export type RenovationSettings = {
  walls: WallModification[];
  structural: StructuralElement[];
  floorBorders: FloorBorderSpec[];
  magneticTracks: MagneticTrackSpec[];
};

export type DemolitionSafetyIssue = {
  wallId: string;
  level: "blocked" | "warn" | "info";
  code: "LOAD_BEARING_BLOCKED" | "STRUCTURAL_CLUE_NEARBY" | "EXTERIOR_WALL_RISK" | "GLASS_ACOUSTIC_NOTE";
  message: I18n;
};

export type DemolitionSummary = {
  validDemolishCount: number;
  blockedLoadBearingCount: number;
  blockedWallIds: string[];
  newWallCount: number;
  demolishLengthM: number;
  demolishAreaM2: number;
  rubbleVolumeM3: number;
  rubbleBags: number;
  haulageTrips: number;
  newWallLengthM: number;
  newWallAreaM2: number;
  newWallByMaterialM2: Record<WallMaterial, number>;
  plasteringAreaM2: number;
  demolitionCostCny: number;
  rubbleHaulageCostCny: number;
  newWallCostCny: number;
  plasteringCostCny: number;
  totalCostCny: number;
  lowLocal: number;
  highLocal: number;
  currency: string;
  issues: DemolitionSafetyIssue[];
  explain: I18n[];
};

export type StructuralElementReport = {
  elementId: string;
  kind: StructuralElementKind;
  roomId?: string;
  floorDeductionM2: number;
  wallAreaDeltaM2: number;
  archCurveLengthM: number;
  archHeaderDropMm: number;
  nicheVolumeLiters: number;
  waterproofingAreaM2: number;
  plasteringAreaM2: number;
  costCny: number;
  notes: I18n[];
};

export type StructuralSummary = {
  items: StructuralElementReport[];
  totalFloorDeductionM2: number;
  totalWaterproofingM2: number;
  totalPlasteringM2: number;
  totalCostCny: number;
  lowLocal: number;
  highLocal: number;
  currency: string;
  notes: I18n[];
  explain: I18n[];
};

export type DecorAdvancedSummary = {
  borderCount: number;
  borderLinearM: number;
  borderCornerTiles: number;
  medallionCount: number;
  transitionLinearM: number;
  borderCostCny: number;
  trackCount: number;
  trackRailM: number;
  cornerConnectors: number;
  totalFixtures: number;
  totalWatts: number;
  recommendedDriverWatts: number;
  transformerCount: number;
  curvedSoffitM: number;
  trackCostCny: number;
  totalCostCny: number;
  lowLocal: number;
  highLocal: number;
  currency: string;
  notes: I18n[];
  explain: I18n[];
};

export type RenovationBom = {
  settings: RenovationSettings;
  market: string;
  currency: string;
  demolition: DemolitionSummary;
  structural: StructuralSummary;
  decor: DecorAdvancedSummary;
  totalCostCny: number;
  totalLowLocal: number;
  totalHighLocal: number;
  safetyBlockedCount: number;
  warningsCount: number;
  explain: I18n[];
};
