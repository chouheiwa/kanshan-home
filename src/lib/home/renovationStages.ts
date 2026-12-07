// Single source of truth for Kanshan Home's 4-stage renovation pipeline:
// 1. Bare Shell (毛坯) -> 2. Hard Finish (硬装) -> 3. Soft Decor (软装) -> 4. Furnishing (家具入场)
// Shared by 3D view-layer filtering, Gantt schedule aggregation, site inspections, and expense ledger.

import type { RenoPhase } from "./checklists";
import type { ConstructionStageId, ExpenseCategory } from "./constructionTypes";
import { tr } from "./electric/labels";
import type { I18n } from "./types";

export const HOUSE_STAGES = ["bare", "hard", "soft", "furnish"] as const;
export type HouseStage = (typeof HOUSE_STAGES)[number];

export type HouseStageLayerPolicy = {
  /** Floor surface rendering strategy (when X-Ray is OFF). */
  floorMaterial: "bare_concrete" | "finished";
  /** Wall surface rendering strategy (when X-Ray is OFF). */
  wallMaterial: "bare_plaster" | "finished";
  /** Show suspended ceilings & decorative feature walls (still obeys bird's-eye vs 720° rules). */
  showCeilingAndFeatureWalls: boolean;
  /** Show parametric whole-home custom cabinets (CabinetMeshes). */
  showCabinets: boolean;
  /** Show finished wall switches, sockets & sanitary terminals (MepFinishedTerminals3D). */
  showMepFinishedTerminals: boolean;
  /** Show window drapery / curtains. */
  showCurtains: boolean;
  /** Show framed showroom wall art. */
  showWallArt: boolean;
  /** Show decorative dining pendant fixtures in 720° interior view. */
  showDiningPendants: boolean;
  /** Show soft-decor catalog placements (rugs, plants, lamps, mirrors, cushions, screens). */
  showSoftDecorPlacements: boolean;
  /** Show loose furniture & appliance placements (sofas, beds, tables, loose cabinets, etc.). */
  showFurniturePlacements: boolean;
  /** Always keep demolition/masonry overlays visible for spatial continuity. */
  showRenovationMeshes: boolean;
  /** Always keep structural window/door openings visible. */
  showOpenings: boolean;
};

export type RenovationPhaseMeta = {
  id: HouseStage;
  order: 1 | 2 | 3 | 4;
  title: I18n;
  shortTitle: I18n;
  description: I18n;
  /** Shown in the lightweight 3D banner when furniture/layers are hidden. */
  hiddenHint: I18n;
  accentColor: string;
  badgeBg: string;
  layers: HouseStageLayerPolicy;
};

export const RENOVATION_PHASES: readonly RenovationPhaseMeta[] = [
  {
    id: "bare",
    order: 1,
    title: tr("1. Bare Shell", "1. 毛坯", "1. 毛坯", "1. スケルトン"),
    shortTitle: tr("Bare Shell", "毛坯", "毛坯", "スケルトン"),
    description: tr(
      "Handover concrete shell, wall demolition/masonry, and concealed rough-in baseline.",
      "交房空房 / 拆改砌墙 / 隐蔽工程基准",
      "交樓空房 / 拆改砌牆 / 隱蔽工程基準",
      "引渡し素地・解体造作・隠蔽配管の基準",
    ),
    hiddenHint: tr(
      "Showing bare concrete shell (finishes, cabinets, soft decor & furniture hidden)",
      "已隐藏精装饰面、定制柜、软装与成品家具",
      "已隱藏精裝飾面、定制櫃、軟裝與成品傢俬",
      "内装仕上げ・造作収納・軟装・家具を非表示中",
    ),
    accentColor: "#64748B",
    badgeBg: "#F1F5F9",
    layers: {
      floorMaterial: "bare_concrete",
      wallMaterial: "bare_plaster",
      showCeilingAndFeatureWalls: false,
      showCabinets: false,
      showMepFinishedTerminals: false,
      showCurtains: false,
      showWallArt: false,
      showDiningPendants: false,
      showSoftDecorPlacements: false,
      showFurniturePlacements: false,
      showRenovationMeshes: true,
      showOpenings: true,
    },
  },
  {
    id: "hard",
    order: 2,
    title: tr("2. Hard Finish", "2. 硬装", "2. 硬裝", "2. 内装工事"),
    shortTitle: tr("Hard Finish", "硬装", "硬裝", "内装"),
    description: tr(
      "MEP & HVAC, tiling, wall finishes, ceilings, doors/windows, and custom cabinetry.",
      "水电暖通 / 铺砖墙漆 / 吊顶门窗 / 定制柜安装",
      "水電暖通 / 鋪磚牆漆 / 假天花門窗 / 定制櫃安裝",
      "設備・タイル・壁塗装・天井・建具・造作収納",
    ),
    hiddenHint: tr(
      "Showing completed hard finishes & custom cabinets (soft decor & loose furniture hidden)",
      "已隐藏窗帘挂画、软装与成品家具",
      "已隱藏窗簾掛畫、軟裝與成品傢俬",
      "カーテン・アート・軟装・置き家具を非表示中",
    ),
    accentColor: "#D97706",
    badgeBg: "#FEF3C7",
    layers: {
      floorMaterial: "finished",
      wallMaterial: "finished",
      showCeilingAndFeatureWalls: true,
      showCabinets: true,
      showMepFinishedTerminals: true,
      showCurtains: false,
      showWallArt: false,
      showDiningPendants: false,
      showSoftDecorPlacements: false,
      showFurniturePlacements: false,
      showRenovationMeshes: true,
      showOpenings: true,
    },
  },
  {
    id: "soft",
    order: 3,
    title: tr("3. Soft Decor", "3. 软装", "3. 軟裝", "3. ソフト装飾"),
    shortTitle: tr("Soft Decor", "软装", "軟裝", "ソフト装飾"),
    description: tr(
      "Curtains & drapery, framed wall art, rugs, indoor plants, lamps, and mirrors.",
      "窗帘布艺 / 墙面挂画 / 地毯绿植 / 装饰灯镜",
      "窗簾布藝 / 牆面掛畫 / 地氈綠植 / 裝飾燈鏡",
      "カーテン・アート・ラグ・観葉植物・照明・鏡",
    ),
    hiddenHint: tr(
      "Showing hard finishes + soft decor (large loose furniture hidden)",
      "已隐藏沙发、床、餐桌等大件成品家具",
      "已隱藏梳化、床、餐枱等大件成品傢俬",
      "ソファ・ベッド・テーブル等の大型家具を非表示中",
    ),
    accentColor: "#7C3AED",
    badgeBg: "#F3E8FF",
    layers: {
      floorMaterial: "finished",
      wallMaterial: "finished",
      showCeilingAndFeatureWalls: true,
      showCabinets: true,
      showMepFinishedTerminals: true,
      showCurtains: true,
      showWallArt: true,
      showDiningPendants: true,
      showSoftDecorPlacements: true,
      showFurniturePlacements: false,
      showRenovationMeshes: true,
      showOpenings: true,
    },
  },
  {
    id: "furnish",
    order: 4,
    title: tr("4. Furnishing", "4. 家具入场", "4. 傢俬入場", "4. 家具搬入"),
    shortTitle: tr("Furnishing", "家具入场", "傢俬入場", "家具搬入"),
    description: tr(
      "Sofas, beds, dining & study furniture, freestanding storage, delivery & final handover.",
      "沙发床具 / 餐桌书桌 / 成品柜入场与验收",
      "梳化床具 / 餐枱書枱 / 成品櫃入場與驗收",
      "ソファ・ベッド・ダイニング・収納搬入と検収",
    ),
    hiddenHint: tr(
      "Full move-in ready showroom view",
      "当前为完整精装入住视图",
      "目前為完整精裝入住視圖",
      "すべての家具を表示中の完成ビュー",
    ),
    accentColor: "#059669",
    badgeBg: "#ECFDF5",
    layers: {
      floorMaterial: "finished",
      wallMaterial: "finished",
      showCeilingAndFeatureWalls: true,
      showCabinets: true,
      showMepFinishedTerminals: true,
      showCurtains: true,
      showWallArt: true,
      showDiningPendants: true,
      showSoftDecorPlacements: true,
      showFurniturePlacements: true,
      showRenovationMeshes: true,
      showOpenings: true,
    },
  },
] as const;

export const RENOVATION_PHASE_MAP: Readonly<Record<HouseStage, RenovationPhaseMeta>> = {
  bare: RENOVATION_PHASES[0],
  hard: RENOVATION_PHASES[1],
  soft: RENOVATION_PHASES[2],
  furnish: RENOVATION_PHASES[3],
};

export function getRenovationPhaseMeta(stage: HouseStage): RenovationPhaseMeta {
  return RENOVATION_PHASE_MAP[stage] ?? RENOVATION_PHASE_MAP.furnish;
}

export function getHouseStageLayerPolicy(stage: HouseStage): HouseStageLayerPolicy {
  return getRenovationPhaseMeta(stage).layers;
}

/**
 * Complete set of soft-decor catalog categories (covering every category in src/lib/home/catalog.ts
 * plus decorative wall_art / decor aliases).
 *
 * Catalog audit (47 categories):
 * - Soft decor (9 in catalog + wall_art alias):
 *   rug, kids_rug, plant, planter_box, floor_lamp, table_lamp, mirror, floor_cushion, screen, wall_art
 * - Loose furniture / appliances / movable fixtures (38 in catalog -> visible in 'furnish'):
 *   sofa, armchair, chair, dining_chair, kids_chair, kids_lounge, outdoor_chair,
 *   bed, bunk_bed, crib, kids_bed,
 *   coffee_table, dining_table, floor_table, desk, kids_desk, kids_table, outdoor_table,
 *   nightstand, kids_nightstand,
 *   tv_cabinet, wardrobe, shelf, kids_shelf, shoe_cabinet, altar_cabinet,
 *   fridge, kitchen_counter, bath_vanity, toilet, shower_enclosure,
 *   pet_bed, pet_bowl_basic, pet_cat_tree, pet_feeder_auto, pet_litter_auto, pet_litter_basic, pet_water_auto
 */
export const SOFT_DECOR_CATEGORIES: ReadonlySet<string> = new Set([
  "rug",
  "kids_rug",
  "plant",
  "planter_box",
  "floor_lamp",
  "table_lamp",
  "mirror",
  "floor_cushion",
  "screen",
  "wall_art",
]);

export function isSoftDecorCategory(category: string): boolean {
  return SOFT_DECOR_CATEGORIES.has(category);
}

/**
 * Pure visibility predicate for catalog placements across the 4 renovation stages:
 * - bare:    false (all furniture & soft decor hidden)
 * - hard:    false (all soft decor & loose furniture hidden; custom cabinets/MEP/openings render in dedicated layers)
 * - soft:    isSoftDecorCategory(category) (soft decor only; sofas/beds/tables/loose cabinets hidden)
 * - furnish: true (everything visible)
 */
export function isPlacementVisibleInStage(category: string, stage: HouseStage): boolean {
  if (stage === "furnish") return true;
  if (stage === "soft") return isSoftDecorCategory(category);
  return false;
}

/**
 * Canonical mapping from the 12 construction Gantt stages to the 4 top-level renovation phases.
 * - Stages 1–2:  bare
 * - Stages 3–10: hard
 * - Stage 11:    soft
 * - Stage 12:    furnish
 */
export const STAGE_TO_HOUSE_PHASE: Readonly<Record<ConstructionStageId, HouseStage>> = {
  prep_protection: "bare",
  demolition_masonry: "bare",
  windows_hvac_order: "hard",
  mep_rough_in: "hard",
  heating_waterproof: "hard",
  tiling_masonry: "hard",
  carpentry_cabinet_measure: "hard",
  painting_putty: "hard",
  install_grout: "hard",
  cleaning_handover: "hard",
  soft_decor_install: "soft",
  furniture_move_in: "furnish",
};

/**
 * Canonical 3D viewport state when clicking a Gantt stage in Construction Command Center.
 * Note: MEP rough-in & UFH/waterproofing belong to Hard Finish schedule/budget, but their 3D
 * inspection view opens Bare Shell + X-Ray so concealed conduits & heating loops are crystal clear.
 */
export const STAGE_TO_3D_VIEW_LINK: Readonly<
  Record<ConstructionStageId, { houseStage: HouseStage; xray: boolean }>
> = {
  prep_protection: { houseStage: "bare", xray: false },
  demolition_masonry: { houseStage: "bare", xray: false },
  windows_hvac_order: { houseStage: "hard", xray: false },
  mep_rough_in: { houseStage: "bare", xray: true },
  heating_waterproof: { houseStage: "bare", xray: true },
  tiling_masonry: { houseStage: "hard", xray: false },
  carpentry_cabinet_measure: { houseStage: "hard", xray: false },
  painting_putty: { houseStage: "hard", xray: false },
  install_grout: { houseStage: "hard", xray: false },
  cleaning_handover: { houseStage: "hard", xray: false },
  soft_decor_install: { houseStage: "soft", xray: false },
  furniture_move_in: { houseStage: "furnish", xray: false },
};

/**
 * Canonical mapping from the 9 site-inspection phases (checklists.ts) to the 4 top-level renovation phases.
 */
export const INSPECTION_PHASE_TO_HOUSE_PHASE: Readonly<Record<RenoPhase, HouseStage>> = {
  demolition: "bare",
  mep_rough_in: "hard",
  waterproofing: "hard",
  tiling: "hard",
  carpentry: "hard",
  painting: "hard",
  handover: "hard",
  soft_decor: "soft",
  furnishing: "furnish",
};

/**
 * Canonical mapping from the 13 expense ledger buckets to the 4 top-level renovation phases.
 */
export const EXPENSE_CATEGORY_TO_PHASE: Readonly<Record<ExpenseCategory, HouseStage>> = {
  demolition: "bare",
  mep: "hard",
  tiling_waterproof: "hard",
  carpentry_paint: "hard",
  windows_doors: "hard",
  custom_cabinets: "hard",
  sanitary_bath: "hard",
  lighting_switches: "hard",
  design_supervision: "hard",
  misc: "hard",
  soft_decor: "soft",
  appliances: "furnish",
  furniture: "furnish",
};

export function stagesForHousePhase(phase: HouseStage): ConstructionStageId[] {
  return (Object.keys(STAGE_TO_HOUSE_PHASE) as ConstructionStageId[]).filter(
    (id) => STAGE_TO_HOUSE_PHASE[id] === phase,
  );
}

export function expenseCategoriesForHousePhase(phase: HouseStage): ExpenseCategory[] {
  return (Object.keys(EXPENSE_CATEGORY_TO_PHASE) as ExpenseCategory[]).filter(
    (cat) => EXPENSE_CATEGORY_TO_PHASE[cat] === phase,
  );
}

export function inspectionPhasesForHousePhase(phase: HouseStage): RenoPhase[] {
  return (Object.keys(INSPECTION_PHASE_TO_HOUSE_PHASE) as RenoPhase[]).filter(
    (p) => INSPECTION_PHASE_TO_HOUSE_PHASE[p] === phase,
  );
}

export type PhaseProgressSummary = {
  phase: HouseStage;
  meta: RenovationPhaseMeta;
  totalDays: number;
  startDate?: string;
  endDate?: string;
  stageCount: number;
  completedStageCount: number;
  progressPct: number;
  budgetLocal: number;
  paidLocal: number;
};

export function aggregateFourStageOverview(
  stages: readonly {
    id: ConstructionStageId;
    skipped: boolean;
    durationDays: number;
    startDate: string;
    endDate: string;
    status: string;
  }[],
  categories: readonly {
    category: ExpenseCategory;
    budgetLocal: number;
    paidLocal: number;
  }[],
): PhaseProgressSummary[] {
  return RENOVATION_PHASES.map((meta) => {
    const pStages = stages.filter((s) => STAGE_TO_HOUSE_PHASE[s.id] === meta.id && !s.skipped);
    const totalDays = pStages.reduce((sum, s) => sum + s.durationDays, 0);
    const completedStageCount = pStages.filter((s) => s.status === "passed").length;
    const progressPct = pStages.length > 0 ? Math.round((completedStageCount / pStages.length) * 100) : 0;
    const pCats = categories.filter((c) => EXPENSE_CATEGORY_TO_PHASE[c.category] === meta.id);
    const budgetLocal = Math.round(pCats.reduce((sum, c) => sum + c.budgetLocal, 0));
    const paidLocal = Math.round(pCats.reduce((sum, c) => sum + c.paidLocal, 0) * 100) / 100;

    return {
      phase: meta.id,
      meta,
      totalDays,
      startDate: pStages[0]?.startDate,
      endDate: pStages[pStages.length - 1]?.endDate,
      stageCount: pStages.length,
      completedStageCount,
      progressPct,
      budgetLocal,
      paidLocal,
    };
  });
}
