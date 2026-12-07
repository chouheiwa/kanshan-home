// Unit tests for Item #191: Four-Stage Renovation (毛坯 -> 硬装 -> 软装 -> 家具入场)
// - Single source of truth metadata & 4-language coverage
// - Exhaustive catalog category classification (soft decor vs loose furniture)
// - Pure view-layer visibility assertions across bare / hard / soft / furnish
// - Legacy 10-stage saved construction JSON state seamless migration to 12 stages & 4-stage aggregation
// - 12-stage Gantt click -> 3D houseStage & xray mapping assertions

import assert from "node:assert/strict";
import test from "node:test";
import { CATALOG } from "../src/lib/home/catalog";
import { phasedRenovationChecklists, RENO_PHASES } from "../src/lib/home/checklists";
import {
  buildConstructionGantt,
  buildSiteInspectionSummary,
  mergeConstructionState,
  stage3dLinkForPhase,
} from "../src/lib/home/constructionTracker";
import {
  CONSTRUCTION_STAGE_IDS,
  EXPENSE_CATEGORIES,
  type ConstructionCommandState,
} from "../src/lib/home/constructionTypes";
import { summarizeExpenseLedger } from "../src/lib/home/expenseLedger";
import { DEFAULT_FLOORPLAN, loadFloorplan } from "../src/lib/home/floorplan";
import {
  aggregateFourStageOverview,
  EXPENSE_CATEGORY_TO_PHASE,
  getHouseStageLayerPolicy,
  HOUSE_STAGES,
  INSPECTION_PHASE_TO_HOUSE_PHASE,
  isPlacementVisibleInStage,
  isSoftDecorCategory,
  RENOVATION_PHASES,
  SOFT_DECOR_CATEGORIES,
  STAGE_TO_3D_VIEW_LINK,
  STAGE_TO_HOUSE_PHASE,
} from "../src/lib/home/renovationStages";
import type { Design, Lang } from "../src/lib/home/types";

const SAMPLE_FP = loadFloorplan(DEFAULT_FLOORPLAN);
const LANGS: readonly Lang[] = ["en", "zh-Hans", "zh-Hant", "ja"];

function makeSampleDesign(overrides: Partial<Design> = {}): Design {
  return {
    id: "fourstage_test_01",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    floorplanId: SAMPLE_FP.id,
    placements: [
      { uid: "p1", itemId: "SOF-JP-3", roomId: SAMPLE_FP.rooms[0].id, x: 2, z: 2, rot: 0 },
      { uid: "p2", itemId: "RUG-WOOL-2x3", roomId: SAMPLE_FP.rooms[0].id, x: 2, z: 3, rot: 0 },
      { uid: "p3", itemId: "PLT-MONSTERA", roomId: SAMPLE_FP.rooms[0].id, x: 1, z: 1, rot: 0 },
      { uid: "p4", itemId: "LMP-FLR-PAPER", roomId: SAMPLE_FP.rooms[0].id, x: 3, z: 1, rot: 0 },
      { uid: "p5", itemId: "BED-Q-OAK", roomId: SAMPLE_FP.rooms[1]?.id ?? SAMPLE_FP.rooms[0].id, x: 5, z: 2, rot: 0 },
    ],
    messages: [],
    notes: [],
    renovationStatus: "rough",
    ...overrides,
  };
}

test("1. Four-stage metadata & bidirectional mappings cover all stages, inspection phases, and ledger buckets in 4 languages", () => {
  assert.deepEqual([...HOUSE_STAGES], ["bare", "hard", "soft", "furnish"]);
  assert.equal(RENOVATION_PHASES.length, 4);

  for (const ph of RENOVATION_PHASES) {
    for (const lang of LANGS) {
      assert.ok(ph.title[lang].length > 0, `missing title for ${ph.id}/${lang}`);
      assert.ok(ph.shortTitle[lang].length > 0, `missing shortTitle for ${ph.id}/${lang}`);
      assert.ok(ph.description[lang].length > 0, `missing description for ${ph.id}/${lang}`);
      assert.ok(ph.hiddenHint[lang].length > 0, `missing hiddenHint for ${ph.id}/${lang}`);
    }
  }

  // Every construction stage has an explicit house phase & 3D view link
  assert.equal(CONSTRUCTION_STAGE_IDS.length, 12);
  for (const sid of CONSTRUCTION_STAGE_IDS) {
    assert.ok(HOUSE_STAGES.includes(STAGE_TO_HOUSE_PHASE[sid]), `missing house phase for ${sid}`);
    assert.ok(HOUSE_STAGES.includes(STAGE_TO_3D_VIEW_LINK[sid].houseStage), `missing 3D link for ${sid}`);
  }

  // Every inspection phase maps to a house phase
  assert.equal(RENO_PHASES.length, 9);
  for (const rp of RENO_PHASES) {
    assert.ok(HOUSE_STAGES.includes(INSPECTION_PHASE_TO_HOUSE_PHASE[rp]), `missing inspection phase map for ${rp}`);
  }

  // Every expense category (including new soft_decor) maps to a house phase
  assert.ok(EXPENSE_CATEGORIES.includes("soft_decor"));
  for (const cat of EXPENSE_CATEGORIES) {
    assert.ok(HOUSE_STAGES.includes(EXPENSE_CATEGORY_TO_PHASE[cat]), `missing expense map for ${cat}`);
  }
});

test("2. Catalog category classification: every catalog category is classified sensibly between soft decor and furnishing", () => {
  const catalogCats = [...new Set(CATALOG.map((it) => it.category))];
  assert.ok(catalogCats.length >= 40, `expected >= 40 catalog categories, got ${catalogCats.length}`);

  // All canonical soft-decor categories must return true
  const expectedSoft = [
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
  ];
  for (const c of expectedSoft) {
    assert.equal(isSoftDecorCategory(c), true, `${c} should be soft decor`);
    assert.ok(SOFT_DECOR_CATEGORIES.has(c));
  }

  // Core large furniture & appliances must NOT be classified as soft decor
  const expectedFurnish = [
    "sofa",
    "bed",
    "bunk_bed",
    "crib",
    "kids_bed",
    "dining_table",
    "dining_chair",
    "coffee_table",
    "desk",
    "kids_desk",
    "tv_cabinet",
    "wardrobe",
    "shelf",
    "shoe_cabinet",
    "fridge",
    "armchair",
    "nightstand",
  ];
  for (const c of expectedFurnish) {
    assert.equal(isSoftDecorCategory(c), false, `${c} must NOT be soft decor`);
  }

  // Every catalog category produces a deterministic boolean
  for (const cat of catalogCats) {
    const soft = isSoftDecorCategory(cat);
    assert.equal(typeof soft, "boolean");
    assert.equal(isPlacementVisibleInStage(cat, "bare"), false);
    assert.equal(isPlacementVisibleInStage(cat, "hard"), false);
    assert.equal(isPlacementVisibleInStage(cat, "soft"), soft);
    assert.equal(isPlacementVisibleInStage(cat, "furnish"), true);
  }
});

test("3. 3D view-layer policies enforce exact bare / hard / soft / furnish visibility boundaries", () => {
  const bare = getHouseStageLayerPolicy("bare");
  assert.equal(bare.floorMaterial, "bare_concrete");
  assert.equal(bare.wallMaterial, "bare_plaster");
  assert.equal(bare.showCeilingAndFeatureWalls, false);
  assert.equal(bare.showCabinets, false);
  assert.equal(bare.showMepFinishedTerminals, false);
  assert.equal(bare.showCurtains, false);
  assert.equal(bare.showWallArt, false);
  assert.equal(bare.showSoftDecorPlacements, false);
  assert.equal(bare.showFurniturePlacements, false);
  assert.equal(bare.showRenovationMeshes, true);
  assert.equal(bare.showOpenings, true);

  const hard = getHouseStageLayerPolicy("hard");
  assert.equal(hard.floorMaterial, "finished");
  assert.equal(hard.wallMaterial, "finished");
  assert.equal(hard.showCeilingAndFeatureWalls, true);
  assert.equal(hard.showCabinets, true);
  assert.equal(hard.showMepFinishedTerminals, true);
  assert.equal(hard.showCurtains, false);
  assert.equal(hard.showWallArt, false);
  assert.equal(hard.showSoftDecorPlacements, false);
  assert.equal(hard.showFurniturePlacements, false);

  const soft = getHouseStageLayerPolicy("soft");
  assert.equal(soft.floorMaterial, "finished");
  assert.equal(soft.showCabinets, true);
  assert.equal(soft.showCurtains, true);
  assert.equal(soft.showWallArt, true);
  assert.equal(soft.showSoftDecorPlacements, true);
  assert.equal(soft.showFurniturePlacements, false);

  const furnish = getHouseStageLayerPolicy("furnish");
  assert.equal(furnish.floorMaterial, "finished");
  assert.equal(furnish.showCabinets, true);
  assert.equal(furnish.showCurtains, true);
  assert.equal(furnish.showWallArt, true);
  assert.equal(furnish.showSoftDecorPlacements, true);
  assert.equal(furnish.showFurniturePlacements, true);
});

test("4. Legacy 10-stage saved construction state migrates cleanly to 12 stages & 4-stage aggregation without errors", () => {
  // Simulate a pre-Item-#191 saved project containing ONLY the original 10 stages & 12 ledger categories
  const legacyState: ConstructionCommandState = {
    schedule: {
      startDate: "2026-06-01",
      includeDemolition: true,
      includeFloorHeating: true,
      includeBalconyEnclosure: true,
      stages: {
        prep_protection: { status: "passed", durationDays: 3 },
        demolition_masonry: { status: "passed", durationDays: 5 },
        windows_hvac_order: { status: "passed", durationDays: 4 },
        mep_rough_in: { status: "in_progress", durationDays: 8 },
        heating_waterproof: { status: "not_started", durationDays: 7 },
        tiling_masonry: { status: "not_started", durationDays: 12 },
        carpentry_cabinet_measure: { status: "not_started", durationDays: 10 },
        painting_putty: { status: "not_started", durationDays: 12 },
        install_grout: { status: "not_started", durationDays: 12 },
        cleaning_handover: { status: "not_started", durationDays: 18 },
      },
    },
    ledger: {
      expenses: [
        {
          id: "legacy_exp_1",
          category: "demolition",
          amountLocal: 6000,
          paymentKind: "final",
          vendor: "老存档拆改队",
          date: "2026-06-04",
          createdAt: 1,
        },
        {
          id: "legacy_exp_2",
          category: "mep",
          amountLocal: 12000,
          paymentKind: "progress",
          vendor: "老存档水电队",
          date: "2026-06-12",
          createdAt: 2,
        },
      ],
    },
  };

  // Merge/sanitize legacy payload must succeed without losing anything
  const sanitized = mergeConstructionState(undefined, legacyState);
  const design = makeSampleDesign({ construction: sanitized });

  const gantt = buildConstructionGantt(design, SAMPLE_FP, { asOfDate: "2026-06-15" });
  assert.equal(gantt.stages.length, 12);

  // Backfilled stages 11 & 12 exist, have valid dates after stage 10, and default to not_started
  const s10 = gantt.stages.find((s) => s.id === "cleaning_handover")!;
  const s11 = gantt.stages.find((s) => s.id === "soft_decor_install")!;
  const s12 = gantt.stages.find((s) => s.id === "furniture_move_in")!;
  assert.equal(s11.order, 11);
  assert.equal(s11.housePhase, "soft");
  assert.equal(s11.status, "not_started");
  assert.ok(s11.startDate >= s10.endDate);
  assert.equal(s12.order, 12);
  assert.equal(s12.housePhase, "furnish");
  assert.equal(s12.status, "not_started");
  assert.ok(s12.startDate >= s11.endDate);

  // Ledger safely computes soft_decor slot even for legacy design with zero soft_decor expenses
  const ledger = summarizeExpenseLedger(design, SAMPLE_FP);
  const softLine = ledger.categories.find((c) => c.category === "soft_decor")!;
  assert.ok(softLine, "soft_decor bucket must exist");
  assert.ok(softLine.budgetLocal > 0, "soft_decor budget should be auto-computed");
  assert.equal(softLine.paidLocal, 0);

  // 4-Stage overview aggregates all 4 phases cleanly
  const overview = aggregateFourStageOverview(gantt.stages, ledger.categories);
  assert.equal(overview.length, 4);
  const [bareOv, hardOv, softOv, furnishOv] = overview;
  assert.equal(bareOv.phase, "bare");
  assert.equal(bareOv.stageCount, 2);
  assert.equal(bareOv.completedStageCount, 2);
  assert.equal(bareOv.progressPct, 100);
  assert.equal(bareOv.paidLocal, 6000);

  assert.equal(hardOv.phase, "hard");
  assert.equal(hardOv.stageCount, 8);
  assert.equal(hardOv.completedStageCount, 1);
  assert.equal(hardOv.paidLocal, 12000);

  assert.equal(softOv.phase, "soft");
  assert.equal(softOv.stageCount, 1);
  assert.ok(softOv.budgetLocal > 0);

  assert.equal(furnishOv.phase, "furnish");
  assert.equal(furnishOv.stageCount, 1);
  assert.ok(furnishOv.budgetLocal > 0);

  // 9-phase inspection summary includes soft_decor & furnishing
  const checklists = phasedRenovationChecklists(design, SAMPLE_FP);
  assert.equal(checklists.length, 9);
  assert.ok(checklists.some((c) => c.phase === "soft_decor"));
  assert.ok(checklists.some((c) => c.phase === "furnishing"));
  const insSummary = buildSiteInspectionSummary(design, SAMPLE_FP);
  assert.equal(insSummary.phases.length, 9);
});

test("5. Gantt stage click -> 3D houseStage & xray link mapping matches exact four-stage rules", () => {
  const design = makeSampleDesign();
  const gantt = buildConstructionGantt(design, SAMPLE_FP, {
    asOfDate: "2026-06-15",
    stateOverride: { schedule: { startDate: "2026-06-01", includeDemolition: true, stages: {} } },
  });

  const byId = new Map(gantt.stages.map((s) => [s.id, s]));

  // Bare shell stages (no xray)
  assert.equal(byId.get("prep_protection")!.view3d.houseStage, "bare");
  assert.equal(byId.get("prep_protection")!.view3d.xray, false);
  assert.equal(byId.get("demolition_masonry")!.view3d.houseStage, "bare");
  assert.equal(byId.get("demolition_masonry")!.view3d.xray, false);

  // Concealed rough-in stages -> bare + xray = true
  assert.equal(byId.get("mep_rough_in")!.view3d.houseStage, "bare");
  assert.equal(byId.get("mep_rough_in")!.view3d.xray, true);
  assert.equal(byId.get("heating_waterproof")!.view3d.houseStage, "bare");
  assert.equal(byId.get("heating_waterproof")!.view3d.xray, true);

  // Hard finish stages -> hard + xray = false
  for (const id of [
    "windows_hvac_order",
    "tiling_masonry",
    "carpentry_cabinet_measure",
    "painting_putty",
    "install_grout",
    "cleaning_handover",
  ] as const) {
    assert.equal(byId.get(id)!.view3d.houseStage, "hard", `${id} should link to hard stage`);
    assert.equal(byId.get(id)!.view3d.xray, false, `${id} should disable xray`);
  }

  // Soft decor stage -> soft + xray = false
  assert.equal(byId.get("soft_decor_install")!.view3d.houseStage, "soft");
  assert.equal(byId.get("soft_decor_install")!.view3d.xray, false);
  assert.equal(stage3dLinkForPhase("soft_decor").houseStage, "soft");

  // Furnishing stage -> furnish + xray = false
  assert.equal(byId.get("furniture_move_in")!.view3d.houseStage, "furnish");
  assert.equal(byId.get("furniture_move_in")!.view3d.xray, false);
  assert.equal(stage3dLinkForPhase("furnishing").houseStage, "furnish");
});
