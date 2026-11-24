// Stage 2: Pure-TS indoor material calculator types (metric-native, imperial display, 7-market pricing).
import type { Floorplan, I18n, Room, Units } from "../types";

export const CALCULATOR_IDS = [
  "paint",
  "wallpaper",
  "drywall_ceiling",
  "tile_fast",
  "laminate_flooring",
  "hardwood_flooring",
  "epoxy_flooring",
  "carpet",
  "waterproofing",
  "electrical_fast",
  "plumbing_fast",
  "kitchen_remodel",
  "bathroom_remodel",
  "markup_contingency",
] as const;

export type CalculatorId = (typeof CALCULATOR_IDS)[number];

export type RemodelTier = "economy" | "mid" | "premium";
export type FastTilePattern = "straight" | "diagonal" | "herringbone";

export type RoomGeometryMetrics = {
  roomId: string;
  roomName: I18n;
  kind: Room["kind"];
  floorAreaM2: number;
  perimeterM: number;
  ceilingH: number;
  grossWallAreaM2: number;
  openingAreaM2: number;
  netWallAreaM2: number;
  ceilingAreaM2: number;
  usableWallLengthM: number;
  doorCount: number;
  hasWindow: boolean;
  isWetZone: boolean;
  waterproofFloorM2: number;
  waterproofWallM2: number;
  waterproofTotalM2: number;
};

export type FloorplanMetrics = {
  ceilingH: number;
  rooms: RoomGeometryMetrics[];
  totalFloorAreaM2: number;
  totalPerimeterM: number;
  totalGrossWallAreaM2: number;
  totalOpeningAreaM2: number;
  totalNetWallAreaM2: number;
  totalCeilingAreaM2: number;
  totalWaterproofAreaM2: number;
  wetRoomCount: number;
  bathroomCount: number;
  kitchenCount: number;
};

export type MaterialLine = {
  code: string;
  label: I18n;
  qty: number;
  unit: string;
  displayQty: string;
  unitLow: number;
  unitHigh: number;
  totalLow: number;
  totalHigh: number;
};

export type CalculatorResult = {
  id: CalculatorId;
  label: I18n;
  market: string;
  currency: string;
  units: Units;
  basisAreaM2: number;
  basisAreaDisplay: string;
  quantities: Record<string, number>;
  materials: MaterialLine[];
  costRange: { low: number; high: number; currency: string };
  explain: I18n[];
  roomBreakdown?: { roomId: string; name: I18n; areaM2: number; areaDisplay: string }[];
};

export type CalculatorInput = {
  fp?: Floorplan | null;
  roomIds?: string[];
  market?: string;
  units?: Units;
  ceilingH?: number;
  /** Optional manual overrides when not reading from a Floorplan */
  areaM2?: number;
  wallAreaM2?: number;
  perimeterM?: number;
  /** Paint options */
  coats?: number;
  includePrimer?: boolean;
  includeCeiling?: boolean;
  /** Wallpaper options */
  rollWidthM?: number;
  rollLengthM?: number;
  patternRepeatCm?: number;
  /** Tile / flooring / carpet options */
  tilePattern?: FastTilePattern;
  wastePct?: number;
  rollWidthCarpetM?: number;
  /** Waterproofing options */
  showerWallH?: number;
  /** Remodel tier */
  tier?: RemodelTier;
  /** Markup / contingency inputs */
  baseCostLocal?: number;
  overheadPct?: number;
  profitPct?: number;
  contingencyPct?: number;
  includeTax?: boolean;
};

export type WholeHomeEstimate = {
  market: string;
  currency: string;
  units: Units;
  metrics: FloorplanMetrics;
  calculators: CalculatorResult[];
  subtotalLow: number;
  subtotalHigh: number;
  markup: CalculatorResult;
  grandTotalLow: number;
  grandTotalHigh: number;
  explain: I18n[];
};
