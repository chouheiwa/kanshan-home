// Item #160: True 3D Central AC Multi-Split (Indoor Units / Grilles / 350x350 Access Hatches / Condensate)
// + Whole-Home Fresh Air ERV System (Host / Supply & Return Ducts / Beam-Crossing Adapters / Clash Audits).
import type { I18n, Pt } from "../types";

export const ERV_MODES = [
  "none",
  "ceiling_supply_return",
  "floor_supply_ceiling_return",
  "wall_mounted",
] as const;
export type ErvMode = (typeof ERV_MODES)[number];

export type HvacSettings = {
  /** Whole-home fresh air ERV topology */
  ervMode?: ErvMode;
  /** Optional manual override of ERV airflow (m³/h: 150 / 250 / 350 / 500) */
  ervAirflowM3h?: number;
  /** Optional preferred host room ID (kitchen / balcony / bathroom ceiling) */
  ervHostRoomId?: string;
  /** Effective soffit/ceiling drop depth in mm (200–500, defaults to ceilingWall or 300mm) */
  ceilingDropMm?: number;
};

export type P3 = { x: number; y: number; z: number };

export type CentralAcIndoorUnit = {
  id: string;
  roomId: string;
  roomName: I18n;
  roomAreaM2: number;
  /** Rated tonnage in HP (匹): 1.0 / 1.5 / 2.5 / 3.0 */
  hp: number;
  /** Rated cooling capacity (kW) */
  coolingKw: number;
  /** Realistic indoor chassis dimensions (mm) */
  widthMm: number;
  depthMm: number;
  heightMm: number;
  /** Minimum soffit drop required (chassis height + 50mm clearance + 30mm keel) */
  requiredDropMm: number;
  /** Effective configured ceiling drop (mm) */
  effectiveDropMm: number;
  /** World center of indoor unit chassis */
  center: P3;
  /** Rotation around Y axis (radians) so +Z faces into the room */
  rotY: number;
  /** Inward room-facing blow unit vector */
  blowDir: Pt;
  /** Side supply grille world center & size */
  supplyGrille: { center: P3; widthM: number; heightM: number };
  /** Bottom return grille world center & size */
  returnGrille: { center: P3; widthM: number; depthM: number };
  /** Mandatory 350×350 mm maintenance inspection hatch */
  accessHatch: {
    center: P3;
    sizeM: number;
    blocked: boolean;
    blockerName?: I18n;
  };
  /** Soffit enclosure box for translucent 3D visualization */
  soffit: { center: P3; widthM: number; depthM: number; heightM: number };
  /** Sloped condensate drain pipe segments to nearest wet-zone stack */
  condensateSegments: { a: P3; b: P3 }[];
  condensateLengthM: number;
  /** Whether supply air blows directly onto a bed headboard or sofa */
  directBlowTarget?: { kind: "bed" | "sofa"; name: I18n; at: Pt };
};

export type ErvDuctSegment = {
  a: P3;
  b: P3;
  diameterMm: number;
  flat?: boolean;
  kind: "supply" | "return";
  roomId?: string;
};

export type ErvTerminal = {
  id: string;
  kind: "supply" | "return" | "outdoor_intake" | "outdoor_exhaust";
  roomId: string;
  roomName: I18n;
  at: P3;
  mount: "ceiling" | "floor" | "wall";
  airflowM3h: number;
};

export type ErvBeamCrossing = {
  id: string;
  at: P3;
  fromRoomId: string;
  toRoomId: string;
  ductKind: "supply" | "return";
  diameterMm: number;
  adapterType: "beam_sleeve" | "over_beam_adapter";
  label: I18n;
  warning: I18n;
};

export type HvacCollision = {
  id: string;
  severity: "risk" | "warn" | "info";
  code:
    | "ac_hatch_blocked"
    | "ac_return_blocked"
    | "ac_ceiling_drop_short"
    | "ac_headroom_low"
    | "ac_direct_blow"
    | "erv_beam_crossing"
    | "erv_ac_duct_clash"
    | "erv_outdoor_spacing";
  roomId: string;
  roomName: I18n;
  at: P3;
  title: I18n;
  detail: I18n;
};

export type ErvPlan = {
  enabled: boolean;
  mode: ErvMode;
  recommendedAirflowM3h: number;
  airflowM3h: number;
  peopleCount: number;
  totalAreaM2: number;
  host?: {
    roomId: string;
    roomName: I18n;
    center: P3;
    rotY: number;
    widthM: number;
    depthM: number;
    heightM: number;
    outdoorIntake: P3;
    outdoorExhaust: P3;
    outdoorSpacingM: number;
    outdoorSpacingOk: boolean;
  };
  supplySegments: ErvDuctSegment[];
  returnSegments: ErvDuctSegment[];
  terminals: ErvTerminal[];
  beamCrossings: ErvBeamCrossing[];
  totals: {
    supplyDuctM: number;
    returnDuctM: number;
    totalDuctM: number;
    supplyGrilles: number;
    returnGrilles: number;
    beamAdapters: number;
  };
};

export type HvacPlan = {
  acType: "split" | "multi" | "ducted";
  isCentralAc: boolean;
  ceilingH: number;
  ceilingDropMm: number;
  acUnits: CentralAcIndoorUnit[];
  erv: ErvPlan;
  collisions: HvacCollision[];
  totals: {
    acUnitCount: number;
    totalCoolingKw: number;
    totalHp: number;
    condensatePipeM: number;
    ervDuctM: number;
    ervGrilles: number;
    beamCrossings: number;
    riskCount: number;
    warnCount: number;
  };
};
