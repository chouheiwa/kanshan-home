// Unit tests for Item #159 Construction Command Center:
// - 10-stage hard-decor Gantt scheduling, duration scaling & procurement lead-time warnings
// - 7-phase site inspection activation (checklists.ts) + state persistence sanitization + HTML report export
// - Whole-home landing budget completion (OpeningsBom + RenovationBom + indoor.ts + fixtures/appliances)
// - Expense ledger >10% change-order redline alert & category overrun detection
// - Multi-vendor material comparison, one-click vendor selection & Gantt delay risk warnings
// - All 14 indoor.ts calculators execution against real floorplan
// - AI agent tool get_construction_status & site photo path-traversal security

import assert from "node:assert/strict";
import test from "node:test";
import { runTool } from "../src/lib/agent/tools";
import { CALCULATOR_IDS, runCalculator } from "../src/lib/home/calculators";
import { phasedRenovationChecklists } from "../src/lib/home/checklists";
import {
  buildConstructionGantt,
  buildDemoConstructionState,
  buildSiteInspectionSummary,
  CONSTRUCTION_STAGE_IDS,
  generateInspectionReportHtml,
  isSafeSitePhotoId,
  mergeConstructionState,
  nextStageStatus,
} from "../src/lib/home/constructionTracker";
import {
  evaluateMaterialComparisons,
  selectMaterialVendor,
  summarizeExpenseLedger,
} from "../src/lib/home/expenseLedger";
import { DEFAULT_FLOORPLAN, loadFloorplan } from "../src/lib/home/floorplan";
import { resolveSafeSitePhotoFile } from "../src/lib/home/sitePhotosFs";
import type { Design } from "../src/lib/home/types";

const SAMPLE_FP = loadFloorplan(DEFAULT_FLOORPLAN);

function makeSampleDesign(overrides: Partial<Design> = {}): Design {
  return {
    id: "abc123456789",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    floorplanId: SAMPLE_FP.id,
    placements: [],
    messages: [],
    notes: [],
    renovationStatus: "resale",
    electric: {
      smartLevel: "ready",
      waterHeater: "storage",
      kitchen: ["hob", "oven"],
      laundry: ["washer", "dryer"],
      install: "concealed",
      heating: {
        enabled: true,
        system: "hydronic",
        pattern: "spiral",
        supplyTempC: 45,
      },
    },
    openings: {
      items: [
        {
          id: "op_balc_1",
          roomId: SAMPLE_FP.rooms[0].id,
          kind: "balcony_enclosure",
          name: "南阳台断桥铝封窗",
          frameColor: "#2b2f36",
          widthMm: 4200,
          heightMm: 2200,
          sillHeightMm: 450,
          profile: "al_108",
          glass: "double_lowe",
          mullionCols: 4,
          openingSashes: 2,
          hasScreenMesh: true,
          transomRow: true,
          cornerPosts: 1,
          floorLevel: 12,
          removeOldWindow: true,
        },
      ],
    },
    renovation: {
      walls: [
        {
          id: "rw_1",
          kind: "demolish",
          p1: { x: 1, z: 1 },
          p2: { x: 3.5, z: 1 },
          thicknessMm: 120,
          heightM: 2.6,
          isLoadBearing: false,
          material: "light_partition",
          label: "拆除客厅阳台非承重垛",
        },
        {
          id: "rw_2",
          kind: "build_new",
          p1: { x: 1, z: 2 },
          p2: { x: 3, z: 2 },
          thicknessMm: 120,
          heightM: 2.6,
          isLoadBearing: false,
          material: "brick",
          label: "新砌干湿分离隔墙",
        },
      ],
      structural: [],
      floorBorders: [],
      magneticTracks: [],
    },
    ...overrides,
  };
}

test("1. Gantt engine: 10 stages, area/feature duration scaling, 3D linking & urgent procurement alerts", () => {
  const design = makeSampleDesign();
  const gantt = buildConstructionGantt(design, SAMPLE_FP, {
    asOfDate: "2026-05-10",
    stateOverride: {
      schedule: {
        startDate: "2026-05-01",
        includeDemolition: true,
        includeFloorHeating: true,
        includeBalconyEnclosure: true,
        stages: {
          prep_protection: { status: "passed", durationDays: 3 },
          demolition_masonry: { status: "passed", durationDays: 5 },
          mep_rough_in: { status: "in_progress", durationDays: 9 },
        },
      },
    },
  });

  assert.equal(gantt.stages.length, 12);
  assert.deepEqual(
    gantt.stages.map((s) => s.id),
    [...CONSTRUCTION_STAGE_IDS],
  );
  assert.equal(gantt.completedCount, 2);
  assert.equal(gantt.activeCount, 1);
  assert.ok(gantt.totalDays >= 80 && gantt.totalDays <= 160, `unexpected totalDays=${gantt.totalDays}`);

  // Verify 3D strong linking descriptors
  const mepStage = gantt.stages.find((s) => s.id === "mep_rough_in")!;
  assert.equal(mepStage.view3d.kind, "mep_xray");
  assert.equal(mepStage.view3d.xray, true);
  assert.equal(mepStage.durationDays, 9);

  const installStage = gantt.stages.find((s) => s.id === "install_grout")!;
  assert.equal(installStage.view3d.kind, "cabinets");
  assert.equal(installStage.view3d.openCabinetDoors, true);

  // Verify procurement reminders trigger urgent warnings when close to deadline and un-ordered
  assert.ok(gantt.urgentReminders.length >= 1, "expected urgent procurement reminders");
  assert.equal(nextStageStatus("not_started"), "in_progress");
  assert.equal(nextStageStatus("passed"), "not_started");

  // Skipping demolition reduces total days cleanly
  const noDemo = buildConstructionGantt(design, SAMPLE_FP, {
    asOfDate: "2026-05-10",
    stateOverride: {
      schedule: {
        startDate: "2026-05-01",
        includeDemolition: false,
        includeFloorHeating: false,
        stages: {},
      },
    },
  });
  const demoStage = noDemo.stages.find((s) => s.id === "demolition_masonry")!;
  assert.equal(demoStage.skipped, true);
  assert.equal(demoStage.durationDays, 0);
  assert.ok(noDemo.totalDays < gantt.totalDays);
});

test("2. 9-phase site inspection activates checklists.ts, tracks progress, sanitizes persistence & exports HTML", () => {
  const design = makeSampleDesign();
  const rawChecklists = phasedRenovationChecklists(design, SAMPLE_FP);
  assert.equal(rawChecklists.length, 9);

  const merged = mergeConstructionState(undefined, {
    inspections: {
      checks: {
        demo_loadbearing: { status: "passed", note: "承重墙零改动" },
        mep_pressure: { status: "passed", note: "0.8MPa 保压 35 分钟合格" },
        mep_electric_sep: { status: "needs_fix", note: "强弱电交叉处未包锡箔纸" },
        demo_debris: { status: "na" },
      },
    },
  });

  const summary = buildSiteInspectionSummary(design, SAMPLE_FP, merged);
  assert.equal(summary.phases.length, 9);
  assert.equal(summary.passedCount, 2);
  assert.equal(summary.needsFixCount, 1);
  assert.equal(summary.needsFixItems[0].itemId, "mep_electric_sep");
  assert.ok(summary.phases[1].checklist.items.some((i) => i.threshold?.includes("0.8 MPa")));

  // Exportable/printable HTML sheet includes thresholds and rectification notes
  const html = generateInspectionReportHtml(design, SAMPLE_FP, "zh-Hans", merged);
  assert.ok(html.includes("工地分阶段验收记录表"));
  assert.ok(html.includes("强弱电交叉处未包锡箔纸"));
  assert.ok(html.includes("0.8 MPa"));
});

test("3. Expense ledger: whole-home total completion (OpeningsBom + RenovationBom + calculators + appliances) & >10% change-order red alert", () => {
  const design = makeSampleDesign({
    construction: {
      ledger: {
        expenses: [
          {
            id: "e1",
            category: "mep",
            amountLocal: 10000,
            paymentKind: "progress",
            vendor: "水电工长",
            date: "2026-05-12",
            createdAt: Date.now(),
          },
          {
            id: "e2",
            category: "mep",
            amountLocal: 2500,
            paymentKind: "change_order",
            vendor: "水电工长",
            date: "2026-05-15",
            note: "现场增项改位",
            createdAt: Date.now(),
          },
          {
            id: "e3",
            category: "misc",
            amountLocal: 50000,
            paymentKind: "final",
            vendor: "杂费测试超支",
            date: "2026-05-16",
            createdAt: Date.now(),
          },
        ],
      },
    },
  });

  const ledger = summarizeExpenseLedger(design, SAMPLE_FP);
  assert.equal(ledger.categories.length, 13);

  // Verify OpeningsBom, RenovationBom, aux calculators, and appliances slots are transparently populated
  const windowsLine = ledger.categories.find((c) => c.category === "windows_doors")!;
  assert.equal(windowsLine.source, "openings_bom");
  assert.ok(windowsLine.budgetLocal > 0);

  const demoLine = ledger.categories.find((c) => c.category === "demolition")!;
  assert.equal(demoLine.source, "renovation_bom");
  assert.ok(demoLine.budgetLocal > 0);

  const paintLine = ledger.categories.find((c) => c.category === "carpentry_paint")!;
  assert.equal(paintLine.source, "indoor_calc");
  assert.ok(paintLine.budgetLocal > 0);

  const appliancesLine = ledger.categories.find((c) => c.category === "appliances")!;
  assert.ok(appliancesLine.budgetLocal > 0);

  // Verify misc over-budget alert triggered
  assert.ok(ledger.overBudgetCategories.includes("misc"));

  // Now verify >10% change-order redline alert explicitly
  const over10Design = makeSampleDesign({
    construction: {
      ledger: {
        expenses: [
          { id: "c1", category: "mep", amountLocal: 10000, paymentKind: "progress", vendor: "工长", date: "2026-05-10", createdAt: 1 },
          { id: "c2", category: "mep", amountLocal: 1800, paymentKind: "change_order", vendor: "工长", date: "2026-05-12", createdAt: 2 },
        ],
      },
    },
  });
  const over10Ledger = summarizeExpenseLedger(over10Design, SAMPLE_FP);
  assert.ok(over10Ledger.changeOrderShareOfPaidPct > 10, `expected >10%, got ${over10Ledger.changeOrderShareOfPaidPct}`);
  assert.equal(over10Ledger.changeOrderAlert, true);

  // Under 10% change-order should NOT trigger changeOrderAlert
  const under10Design = makeSampleDesign({
    construction: {
      ledger: {
        expenses: [
          { id: "c1", category: "mep", amountLocal: 20000, paymentKind: "progress", vendor: "工长", date: "2026-05-10", createdAt: 1 },
          { id: "c2", category: "mep", amountLocal: 1000, paymentKind: "change_order", vendor: "工长", date: "2026-05-12", createdAt: 2 },
        ],
      },
    },
  });
  const under10Ledger = summarizeExpenseLedger(under10Design, SAMPLE_FP);
  assert.ok(under10Ledger.changeOrderShareOfPaidPct <= 10);
  assert.equal(under10Ledger.changeOrderAlert, false);
});

test("4. Multi-vendor material comparison: one-click selection, savings calculation & Gantt delay warning", () => {
  const design = makeSampleDesign();
  const demoState = buildDemoConstructionState(design, SAMPLE_FP, "2026-05-15");
  const gantt = buildConstructionGantt(design, SAMPLE_FP, {
    asOfDate: "2026-05-15",
    stateOverride: demoState,
  });

  const before = evaluateMaterialComparisons(demoState.materials!.items, gantt, "2026-05-15");
  const tilesBefore = before.items.find((i) => i.id === "mat_demo_tiles")!;
  assert.equal(tilesBefore.status, "comparing");
  assert.equal(tilesBefore.delayRisk, "urgent", "tiles still comparing near tiling stage should be urgent");
  assert.ok(tilesBefore.delayMessage?.["zh-Hans"].includes("即将误工未下单"));

  // One-click select lowest vendor -> advances status to deposit_paid & clears urgent delay risk
  const updatedItems = selectMaterialVendor(demoState.materials!.items, "mat_demo_tiles", "v_tile_1");
  const after = evaluateMaterialComparisons(updatedItems, gantt, "2026-05-15");
  const tilesAfter = after.items.find((i) => i.id === "mat_demo_tiles")!;
  assert.equal(tilesAfter.selectedVendor?.id, "v_tile_1");
  assert.equal(tilesAfter.status, "deposit_paid");
  assert.equal(tilesAfter.delayRisk, "ok");
  assert.ok(tilesAfter.savingsVsHighestLocal > 0);
  assert.ok(after.totalSavingsLocal > before.totalSavingsLocal);
});

test("5. All 14 indoor.ts calculators execute cleanly against real floorplan geometry", () => {
  assert.equal(CALCULATOR_IDS.length, 14);
  for (const id of CALCULATOR_IDS) {
    const res = runCalculator(id, {
      fp: SAMPLE_FP,
      market: "CN",
      ceilingH: 2.7,
      baseCostLocal: 150000,
    });
    assert.equal(res.id, id);
    assert.equal(res.currency, "CNY");
    assert.ok(res.materials.length > 0, `calculator ${id} returned no materials`);
    assert.ok(res.costRange.high >= res.costRange.low && res.costRange.high > 0, `calculator ${id} invalid costRange`);
    assert.ok(res.explain.length > 0, `calculator ${id} missing explain`);
  }
});

test("6. AI agent tool get_construction_status returns structured progress, unpassed QC items & ledger alerts", async () => {
  const design = makeSampleDesign();
  design.construction = buildDemoConstructionState(design, SAMPLE_FP, "2026-05-15");

  const res = await runTool("get_construction_status", { phase: "mep_rough_in" }, { design, zhihuCalls: 0 });
  assert.equal(res.ok, true);
  const data = res.data as {
    gantt: { progress_pct: number };
    inspections: { needs_fix_count: number; phases: { phase: string; unpassed_items: { id: string; status: string }[] }[] };
    ledger: { change_order_over_10pct_alert: boolean; total_budget: number; total_paid: number };
  };
  assert.ok(data.gantt.progress_pct > 0);
  assert.equal(data.inspections.phases.length, 1);
  assert.equal(data.inspections.phases[0].phase, "mep_rough_in");
  assert.ok(data.inspections.phases[0].unpassed_items.some((u) => u.id === "mep_electric_sep" && u.status === "needs_fix"));
  assert.ok(data.ledger.total_budget > 0);
  assert.ok(data.ledger.total_paid > 0);
  assert.equal(data.ledger.change_order_over_10pct_alert, true);
});

test("7. Site photo storage path-traversal guard rejects malicious IDs", () => {
  assert.equal(isSafeSitePhotoId("abcdef0123456789"), true);
  assert.equal(isSafeSitePhotoId("../etc/passwd"), false);
  assert.equal(isSafeSitePhotoId("short"), false);
  assert.throws(() => resolveSafeSitePhotoFile("../evil", "abcdef0123456789", "jpg"));
  assert.throws(() => resolveSafeSitePhotoFile("abc123456789", "../../secret", "png"));
  const safePath = resolveSafeSitePhotoFile("abc123456789", "abcdef0123456789", "webp");
  assert.ok(safePath.endsWith("/abc123456789/site-photos/abcdef0123456789.webp"));
});
