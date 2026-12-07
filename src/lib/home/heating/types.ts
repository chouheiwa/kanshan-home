// Stage 2 + Item #54: Underfloor heating layout, doorway-routed twin supply/return trunks & hydraulic balance types.
import type { I18n, Pt } from "../types";

export const HEATING_SYSTEMS = ["hydronic", "electric_mat"] as const;
export type HeatingSystem = (typeof HEATING_SYSTEMS)[number];

export const HEATING_PATTERNS = ["spiral", "serpentine"] as const;
export type HeatingPattern = (typeof HEATING_PATTERNS)[number];

export type HeatingSettings = {
  enabled?: boolean;
  system?: HeatingSystem;
  pattern?: HeatingPattern;
  /** Pipe center-to-center spacing in mm (100–300, default 150 for bathrooms, 200 for living/bedrooms) */
  spacingMm?: number;
  /** Target room IDs to heat; omitted = all living + bedrooms + bathrooms (excluding balcony & shelter) */
  rooms?: string[];
  /** Supply water temperature in °C for hydronic (default 45°C) */
  supplyTempC?: number;
  /** Item #171: When true, lay coils only in dry habitable zones (living/dining/bedrooms/study), auto-excluding wet bathrooms & kitchen cabinets */
  dryZonesOnly?: boolean;
};

export type HeatingDoorwaySleeve = {
  a: Pt;
  b: Pt;
  kind: "supply" | "return";
  doorId?: string;
};

export type HeatingManifoldPort = {
  portIndex: number;
  supplyAt: Pt;
  returnAt: Pt;
};

export type HeatingLoop = {
  id: string;
  roomId: string;
  roomName: I18n;
  zoneIndex: number;
  roomAreaM2: number;
  heatedAreaM2: number;
  spacingMm: number;
  /** Coil length inside the room (m) */
  coilLengthM: number;
  /** Feed + return tails from manifold to room entry (m) */
  tailLengthM: number;
  /** Total pipe length = coilLengthM + tailLengthM (m) */
  pipeLengthM: number;
  heatLoadW: number;
  /** Estimated hydraulic pressure drop (kPa) for DN16 PEX-a */
  pressureDropKpa: number;
  balanced: boolean;
  /** 2D path coordinates on floor plane (for 2D SVG & 3D X-ray visualization) */
  path: Pt[];
  segments: { a: Pt; b: Pt }[];
  /** Vertex index in `path` where supply half reaches center turnaround and transitions to return half */
  coilSplitIndex?: number;
  /** Routed supply trunk (red-orange) from UFH manifold through doorways to coil entry */
  supplyTrunk: Pt[];
  /** Routed return trunk (amber-blue) from coil exit through doorways back to UFH manifold (50mm spacing) */
  returnTrunk: Pt[];
  supplySegments: { a: Pt; b: Pt }[];
  returnSegments: { a: Pt; b: Pt }[];
  /** Exact world XY floor projection of this loop's manifold supply/return riser ports */
  manifoldPort?: HeatingManifoldPort;
  /** JGJ 142 doorway protective corrugated sleeve segments along supply/return threshold crossings */
  doorwaySleeves?: HeatingDoorwaySleeve[];
  /** True only when a floorplan lacked an explicit interior door into this room */
  usedWallFallback?: boolean;
  /** Bounding zone of the heated coil area (for rendering silver reflective grid underlay mat) */
  underlayBox?: { minX: number; maxX: number; minZ: number; maxZ: number };
};

export type HeatingIssue = {
  level: "info" | "warn" | "risk";
  code: string;
  message: I18n;
  loopId?: string;
};

export type UfhManifoldEnclosureKind =
  | "kitchen_base"
  | "kitchen_counter"
  | "kitchen_cabinet_zone"
  | "utility_cabinet"
  | "recessed_box";

export type HeatingPlan = {
  enabled: boolean;
  recommendedForMarket: boolean;
  climateNote: I18n;
  system: HeatingSystem;
  pattern: HeatingPattern;
  spacingMm: number;
  supplyTempC: number;
  originsInferred?: boolean;
  manifold?: {
    roomId: string;
    at: Pt;
    /** Center height above floor in meters (default 0.37m, concealed inside 820mm kitchen base cabinet) */
    h?: number;
    wallIndex?: number;
    wallNormal?: Pt;
    barDir?: Pt;
    barLenM?: number;
    /** How the manifold is concealed (inside kitchen base cabinet, kitchen counter, cabinet zone, or utility box) */
    enclosureKind?: UfhManifoldEnclosureKind;
    /** ID of the enclosing custom kitchen_base / utility cabinet when matched */
    enclosedInCabinetId?: string;
    ports: number;
    inferred?: boolean;
    reason: I18n;
  };
  loops: HeatingLoop[];
  issues: HeatingIssue[];
  totals: {
    heatedAreaM2: number;
    loopCount: number;
    pipeLengthM: number;
    totalHeatLoadW: number;
    manifoldPorts: number;
    thermostats: number;
    insulationM2: number;
    screedM3: number;
    maxLoopM: number;
    minLoopM: number;
    balanceRatio: number;
  };
  explain: I18n[];
};
