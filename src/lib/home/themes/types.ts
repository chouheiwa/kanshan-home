// Stage 7: Core domain types for One-Click Whole-Home Style Themes & Interactive Budget Sandbox.
// 100% clean-room native TypeScript; future-compatible ceilingStyle / lightingMood hints for Stage 5/6 integration.
import type { BoardMaterial, DoorStyle, GrainDirection, HardwareTier } from "../cabinet/types";
import type { DoorJoint, RoomFloorTiling } from "../tiling/types";
import type { Design, Finishes, I18n } from "../types";

export const STYLE_THEME_IDS = [
  "cream_wood",
  "modern_minimal",
  "japandi_wabi",
  "light_french",
  "senior_practical",
] as const;
export type StyleThemeId = (typeof STYLE_THEME_IDS)[number];

export const BUDGET_TIERS = ["economy", "standard", "premium"] as const;
export type BudgetTier = (typeof BUDGET_TIERS)[number];

/** Future-compatible ceiling造型 hint for Stage 5 integration & Sheet 04 RCP drawing. */
export type ThemeCeilingStyleHint =
  | "flat"
  | "eyelid_border"
  | "two_tier_cove"
  | "floating_trimless"
  | "french_moulding";

/** Future-compatible lighting mood hint for Stage 6 integration & 720° evening tour preview. */
export type ThemeLightingMoodHint =
  | "warm_home"
  | "daylight_crisp"
  | "wabi_amber"
  | "soft_romantic"
  | "senior_bright";

/** Optional persisted metadata on Design.themeMeta so Stage 5/6 & Sheet 04 consume it cleanly. */
export type ThemeMetadata = {
  themeId: StyleThemeId;
  ceilingStyle?: ThemeCeilingStyleHint;
  ceilingCoveLight?: boolean;
  lightingMood?: ThemeLightingMoodHint;
  colorTempK?: number;
  appliedAt?: number;
};

export type ThemeTilingProfile = {
  livingPresetId: string;
  livingOverrides?: Partial<RoomFloorTiling>;
  bedroomPresetId: string;
  bedroomOverrides?: Partial<RoomFloorTiling>;
  kitchenPresetId: string;
  kitchenOverrides?: Partial<RoomFloorTiling>;
  bathroomPresetId: string;
  bathroomOverrides?: Partial<RoomFloorTiling>;
  balconyPresetId: string;
  balconyOverrides?: Partial<RoomFloorTiling>;
  wallKitchenPresetId: string;
  wallBathroomPresetId: string;
  livingDoorJoint: DoorJoint;
};

export type ThemeCabinetProfile = {
  material: BoardMaterial;
  wetMaterial: BoardMaterial;
  doorStyle: DoorStyle;
  hardwareTier: HardwareTier;
  grainDirection: GrainDirection;
  carcassColor: string;
  doorColor: string;
  kitchenDoorColor: string;
};

export type StyleThemePreset = {
  id: StyleThemeId;
  name: I18n;
  tagline: I18n;
  highlights: I18n[];
  /** 4 coordinated colour swatches for C-end theme cards. */
  palette: [string, string, string, string];
  finishes: Finishes;
  tiling: ThemeTilingProfile;
  cabinets: ThemeCabinetProfile;
  /** Priority-ordered furniture catalog style tags (from catalog.ts). */
  furnitureStyles: string[];
  furniturePrefs?: {
    minSeatH?: number;
    requireArms?: boolean;
    preferTier?: "value" | "mid" | "premium";
  };
  /** Optional Phase II integration metadata for Stage 5 (ceiling) & Stage 6 (lighting). */
  ceilingStyle: ThemeCeilingStyleHint;
  ceilingCoveLight: boolean;
  lightingMood: ThemeLightingMoodHint;
  colorTempK: number;
  /** Baseline hard-decor prep/paint/moulding/ceiling allowance in CNY per m² of floor area. */
  hardDecorBaseCnyPerM2: number;
};

export type ThemeCostBreakdown = {
  market: string;
  currency: string;
  /** Wall/ceiling prep, paint/wallpaper, moulding/soffit estimate excluding MEP (local currency). */
  hardDecorLocal: number;
  /** Floor + wet-zone wall tiling materials, grout, adhesive, skirting, thresholds & labour (local currency). */
  tilingLocal: number;
  /** Custom cabinet factory-direct landed cost (local currency); 0 when no cabinets configured. */
  cabinetsLocal: number;
  /** Loose furniture landed cost (local currency, excluding cabinets to avoid double counting). */
  furnitureLocal: number;
  /** Electrical, Plumbing, HVAC & optional Underfloor Heating MEP estimate (local currency). */
  mepLocal: number;
  /** Concise MEP configuration summary (e.g., "[SG] split · ready"). */
  mepSummary?: string;
  /** Combined whole-home estimate = hardDecor + tiling + cabinets + furniture + mep (local currency). */
  totalLocal: number;
  totalCny: number;
  perM2Local: number;
  /** Combined furniture + custom cabinets landed total matching budget.ts `computeBudget`. */
  furnishingLandedLocal: number;
};

export type ThemeComparisonItem = {
  themeId: StyleThemeId;
  name: I18n;
  tagline: I18n;
  palette: [string, string, string, string];
  ceilingStyle: ThemeCeilingStyleHint;
  lightingMood: ThemeLightingMoodHint;
  colorTempK: number;
  cost: ThemeCostBreakdown;
  deltaVsCurrentLocal: number;
  deltaPct: number;
  swappedFurnitureCount: number;
  tileSpecCount: number;
  cabinetCount: number;
};

export type ThemeFurnitureSwap = {
  uid: string;
  fromItemId: string;
  toItemId: string;
};

export type ApplyStyleThemeResult = {
  theme: StyleThemePreset;
  design: Design;
  swappedFurniture: ThemeFurnitureSwap[];
  cost: ThemeCostBreakdown;
  comparison: ThemeComparisonItem[];
  explain: I18n[];
};

export type BudgetTradeoffItem = {
  category: "tiling" | "cabinets" | "furniture" | "hard_decor";
  action: "downgrade" | "keep" | "upgrade";
  beforeLabel: I18n;
  afterLabel: I18n;
  deltaLocal: number;
  reason: I18n;
};

export type BudgetSandboxBounds = {
  market: string;
  currency: string;
  currentLocal: number;
  minLocal: number;
  maxLocal: number;
  economyLocal: number;
  standardLocal: number;
  premiumLocal: number;
};

export type BudgetSandboxResult = {
  market: string;
  currency: string;
  tier: BudgetTier;
  targetBudgetLocal: number;
  originalTotalLocal: number;
  optimizedTotalLocal: number;
  deltaLocal: number;
  reachedTarget: boolean;
  minPossibleLocal: number;
  maxPossibleLocal: number;
  breakdown: ThemeCostBreakdown;
  design: Design;
  tradeoffs: BudgetTradeoffItem[];
  explain: I18n[];
};
