// Item #161 Wave 3 Unit Tests:
// 1. 4 new living custom cabinet kinds (sideboard, balcony_laundry, bath_vanity, bay_window_desk) + 3D/BOM/cutlist/RFQ
// 2. Kitchen height-based high-low countertop ergonomics & 7-point kitchen/bath/balcony anti-pitfall audit
// 3. Whole-home effective storage volume (m³) & >=12% storage ratio audit engine
// 4. Whole-home child safety 3D spatial audit & low-VOC eco-auxiliary material checklist
// 5. Post-completion HCHO / TVOC GB/T 18883-2022 classification, decay curve & persistence sanitization
// 6. AI agent tools (audit_storage_and_kitchen_bath & audit_whole_home_child_safety_and_air)
// Run: npx tsx --test scripts/kitchen-storage-safety-air.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { TOOL_DEFS, runTool, selectToolsForTurn } from "../src/lib/agent/tools";
import {
  HCHO_KIDS_TARGET,
  HCHO_NATIONAL_LIMIT,
  TVOC_NATIONAL_LIMIT,
  buildDemoAirQualitySettings,
  classifyAirRecord,
  mergeAirQualitySettings,
  summarizeAirQuality,
} from "../src/lib/home/airQuality";
import {
  CABINET_KINDS,
  buildCabinetBom,
  createCabinetFromPreset,
  decomposeCabinet,
  mergeCabinetSettings,
  placeCabinetOnBestWall,
} from "../src/lib/home/cabinet";
import { auditKitchenBathLanding, computeKitchenHighLowCounter } from "../src/lib/home/kitchenBathAudit";
import { PRESETS } from "../src/lib/home/presets";
import { buildRfqs, CABINET_FACTORY_NAME } from "../src/lib/home/rfq";
import { auditWholeHomeStorage, computeCabinetEffectiveVolumeM3, GOLDEN_STORAGE_RATIO_PCT } from "../src/lib/home/storageAudit";
import type { Design } from "../src/lib/home/types";
import {
  ECO_MATERIAL_IDS,
  auditWholeHomeChildSafety,
  mergeWholeHomeSafetyState,
} from "../src/lib/home/wholeHomeChildSafety";

const fp4 = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;

test("4 new Wave 3 cabinet kinds decompose cleanly, nest onto standard sheets & roll into Foshan BOM/RFQ", () => {
  const newPresets = [
    { presetId: "sideboard_waterbar_1800", kind: "sideboard" },
    { presetId: "balcony_laundry_1800", kind: "balcony_laundry" },
    { presetId: "bath_vanity_1000", kind: "bath_vanity" },
    { presetId: "bay_window_desk_1800", kind: "bay_window_desk" },
  ] as const;

  for (const { kind } of newPresets) {
    assert.ok(CABINET_KINDS.includes(kind), `CABINET_KINDS includes ${kind}`);
  }

  const specs = newPresets.map(({ presetId }, idx) =>
    createCabinetFromPreset(presetId, { id: `wave3-${idx + 1}`, roomId: fp4.rooms[0].id }),
  );

  for (const spec of specs) {
    const dec = decomposeCabinet(spec);
    assert.ok(dec.panels.length >= 4, `${spec.kind} produces panels`);
    assert.ok(dec.hardware.length >= 2, `${spec.kind} produces hardware`);
    assert.ok(dec.meshes.length >= 4, `${spec.kind} produces 3D meshes`);
    assert.ok(dec.expandedPanelAreaM2 > dec.projectionAreaM2, `${spec.kind} expanded > projection`);
    for (const back of dec.panels.filter((p) => p.role === "back")) {
      assert.ok(back.widthMm <= 1200, `${spec.kind} back panel fits 1220mm sheet`);
    }
    for (const m of dec.meshes) {
      assert.ok(m.sx > 0 && m.sy > 0 && m.sz > 0, `${spec.kind} mesh positive extents`);
    }
  }

  // Full BOM & 2D cutlist nesting across all 4 new cabinet kinds
  const bom = buildCabinetBom({ items: specs, boardFormatId: "std_1220x2440", kerfMm: 3, minOffcutMm: 150 }, "CN");
  assert.equal(bom.totalCabinets, 4);
  assert.equal(bom.layout.unplacedPartIds.length, 0, "all Wave 3 cabinet panels nest cleanly on 1220x2440 sheets");
  assert.ok(bom.cost.factoryDirectCny > 1000, "factory-direct cost calculated");

  // Sanitization preserves bathOptions, highLowStepMm & kitchenChefHeightCm
  const merged = mergeCabinetSettings(
    undefined,
    {
      kitchenChefHeightCm: 172,
      items: [
        {
          id: "bath-1",
          kind: "bath_vanity",
          presetId: "bath_vanity_1000",
          roomId: fp4.rooms.find((r) => r.kind === "bathroom")?.id,
          bathOptions: { wallHungToilet: true, wetDryShowerCurb: true, underVanityLed: true, wallDrainCutout: true },
        },
        {
          id: "kit-1",
          kind: "kitchen_base",
          presetId: "kitchen_base_2400",
          highLowStepMm: 90,
        },
      ],
    },
    fp4,
  );
  assert.equal(merged.kitchenChefHeightCm, 172);
  assert.equal(merged.items[0].bathOptions?.wallHungToilet, true);
  assert.equal(merged.items[0].bathOptions?.wetDryShowerCurb, true);
  assert.equal(merged.items[1].highLowStepMm, 90);

  // RFQ includes all 4 new cabinets
  const design: Design = {
    id: "w3-rfq",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    floorplanId: fp4.id,
    cabinets: { items: specs },
    placements: [],
    messages: [],
    notes: [],
  };
  const rfqs = buildRfqs(design);
  const cabRfq = rfqs.find((r) => r.factory === CABINET_FACTORY_NAME);
  assert.ok(cabRfq, "Foshan custom cabinet RFQ generated");
  assert.equal(cabRfq.lines.length, 4);

  // Best-wall placement succeeds for bay_window_desk & sideboard inside rooms
  const living = fp4.rooms.find((r) => r.kind === "living")!;
  const placedSideboard = placeCabinetOnBestWall(living, fp4, {
    kind: "sideboard",
    depthMm: 400,
    maxWidthMm: 1800,
  });
  assert.ok(placedSideboard && placedSideboard.widthMm >= 800, "sideboard places safely in living/dining");
});

test("kitchen ergonomics computes golden high-low countertop by cook height & 7-point audit returns 3D coordinates", () => {
  for (const h of [155, 165, 178]) {
    const ergo = computeKitchenHighLowCounter(h);
    assert.equal(ergo.chefHeightCm, h);
    assert.ok(ergo.prepSinkRecommendedCm >= Math.round(h / 2 + 5) && ergo.prepSinkRecommendedCm <= Math.round(h / 2 + 10));
    assert.ok(ergo.stepDiffCm >= 8 && ergo.stepDiffCm <= 10, `step diff ${ergo.stepDiffCm}cm in 8-10cm golden window`);
    assert.equal(ergo.hobRecommendedCm, ergo.prepSinkRecommendedCm - ergo.stepDiffCm);
  }

  // Default 165cm -> prep 90cm, hob 81cm, diff 9cm
  const e165 = computeKitchenHighLowCounter(165);
  assert.equal(e165.prepSinkRecommendedCm, 90);
  assert.equal(e165.hobRecommendedCm, 81);
  assert.equal(e165.stepDiffCm, 9);

  const kitchen = fp4.rooms.find((r) => r.kind === "kitchen")!;
  const bath = fp4.rooms.find((r) => r.kind === "bathroom")!;
  const report = auditKitchenBathLanding({
    fp: fp4,
    chefHeightCm: 165,
    cabinets: {
      items: [
        createCabinetFromPreset("kitchen_base_2400", { id: "kb1", roomId: kitchen.id, highLowStepMm: 90 }),
        createCabinetFromPreset("balcony_laundry_1800", { id: "bl1" }),
        createCabinetFromPreset("bath_vanity_1000", {
          id: "bv1",
          roomId: bath.id,
          bathOptions: { wallHungToilet: true, wetDryShowerCurb: true, underVanityLed: true, wallDrainCutout: true },
        }),
      ],
    },
    electric: {
      smartLevel: "wireless",
      waterHeater: "gas",
      kitchen: ["hob", "oven", "purifier", "disposer"],
      laundry: ["washer", "dryer"],
      install: "concealed",
    },
  });

  assert.equal(report.checks.length, 7);
  assert.ok(report.score >= 80, `well-configured kitchen/bath scores high (${report.score})`);
  for (const chk of report.checks) {
    assert.ok(Number.isFinite(chk.focus3D.x) && Number.isFinite(chk.focus3D.z), `${chk.id} has valid 3D coords`);
    assert.ok(chk.standardRef.length > 3, `${chk.id} has standardRef`);
  }
  assert.equal(report.checks.find((c) => c.id === "high_low_counter")?.status, "pass");
  assert.equal(report.checks.find((c) => c.id === "balcony_laundry_setup")?.status, "pass");
  assert.equal(report.checks.find((c) => c.id === "bath_vanity_wall_toilet")?.status, "pass");
});

test("whole-home storage volume & ratio engine scales monotonically and hits >=12% golden benchmark", () => {
  const emptyAudit = auditWholeHomeStorage({
    fp: fp4,
    cabinets: { items: [] },
    placements: [],
    household: { members: [{ id: "m1", age: "adult" }, { id: "m2", age: "adult" }, { id: "m3", age: "child" }], shoes: 36 },
  });
  assert.equal(emptyAudit.totalEffectiveVolumeM3, 0);
  assert.equal(emptyAudit.storageRatioPct, 0);
  assert.equal(emptyAudit.meetsGoldenRatio, false);
  assert.equal(emptyAudit.categories.length, 5);
  assert.ok(emptyAudit.categories.every((c) => c.status === "shortage"));

  const fullCabinets = [
    createCabinetFromPreset("wardrobe_master_2400", { id: "w1", widthMm: 2600 }),
    createCabinetFromPreset("wardrobe_compact_1600", { id: "w2", widthMm: 1800 }),
    createCabinetFromPreset("wardrobe_compact_1600", { id: "w3", widthMm: 1800 }),
    createCabinetFromPreset("entryway_shoe_1400", { id: "e1", widthMm: 1600 }),
    createCabinetFromPreset("sideboard_waterbar_1800", { id: "s1", widthMm: 2000 }),
    createCabinetFromPreset("kitchen_base_2400", { id: "k1", widthMm: 2600 }),
    createCabinetFromPreset("kitchen_wall_2400", { id: "k2", widthMm: 2600 }),
    createCabinetFromPreset("tv_wall_3000", { id: "t1", widthMm: 3000 }),
    createCabinetFromPreset("balcony_laundry_1800", { id: "b1", widthMm: 1800 }),
    createCabinetFromPreset("bath_vanity_1000", { id: "v1", widthMm: 1000 }),
    createCabinetFromPreset("bay_window_desk_1800", { id: "d1", widthMm: 1800 }),
  ];

  const vSideboard = computeCabinetEffectiveVolumeM3(fullCabinets[4]);
  assert.ok(vSideboard.effectiveM3 > 1.0 && vSideboard.effectiveM3 < vSideboard.grossM3);

  const fullAudit = auditWholeHomeStorage({
    fp: fp4,
    cabinets: { items: fullCabinets },
    placements: [],
    household: { members: [{ id: "m1", age: "adult" }, { id: "m2", age: "adult" }, { id: "m3", age: "child" }], shoes: 36 },
  });
  assert.ok(fullAudit.totalEffectiveVolumeM3 > 14, `effective vol=${fullAudit.totalEffectiveVolumeM3} m³`);
  assert.ok(fullAudit.storageRatioPct >= GOLDEN_STORAGE_RATIO_PCT, `ratio ${fullAudit.storageRatioPct}% >= 12%`);
  assert.equal(fullAudit.meetsGoldenRatio, true);
});

test("whole-home child safety 3D audit generates 6 deterministic coordinates & syncs live with eco-material checklist", () => {
  const living = fp4.rooms.find((r) => r.kind === "living")!;
  const lowReport = auditWholeHomeChildSafety({
    fp: fp4,
    placements: [{ uid: "cof-1", itemId: "TBL-COF-WAL", roomId: living.id, x: 1, z: 1, rot: 0 }],
    state: { ecoMaterialsChecked: [], acknowledgedCheckIds: [] },
  });
  assert.equal(lowReport.checks.length, 6);
  assert.equal(lowReport.ecoMaterialScore, 0);
  for (const chk of lowReport.checks) {
    assert.ok(Number.isFinite(chk.focus3D.x) && Number.isFinite(chk.focus3D.y) && Number.isFinite(chk.focus3D.z));
  }

  const highState = mergeWholeHomeSafetyState(undefined, {
    ecoMaterialsChecked: [...ECO_MATERIAL_IDS, "invalid_ignored"],
    acknowledgedCheckIds: ["high_rise_window_guard", "door_pinch_guard_stopper", "sharp_corner_drawer_lock", "bath_antislip_thermostatic", "kitchen_gate_hob_lock"],
  });
  assert.equal(highState.ecoMaterialsChecked.length, ECO_MATERIAL_IDS.length);

  const highReport = auditWholeHomeChildSafety({
    fp: fp4,
    placements: [{ uid: "cof-1", itemId: "TBL-COF-WAL", roomId: living.id, x: 1, z: 1, rot: 0 }],
    state: highState,
  });
  assert.equal(highReport.ecoMaterialScore, 100);
  assert.equal(highReport.score, 100);
  assert.equal(highReport.counts.pass, 6);
  assert.ok(highReport.score > lowReport.score);
});

test("GB/T 18883-2022 air quality classification, multi-day decay curve & persistence sanitization", () => {
  assert.equal(HCHO_NATIONAL_LIMIT, 0.08);
  assert.equal(HCHO_KIDS_TARGET, 0.05);
  assert.equal(TVOC_NATIONAL_LIMIT, 0.6);

  // Strict kids-safe green
  assert.equal(classifyAirRecord({ hchoMgM3: 0.038, tvocMgM3: 0.24, sealed12h: true }), "pass");
  // Between 0.05 and 0.08 -> caution amber
  assert.equal(classifyAirRecord({ hchoMgM3: 0.068, tvocMgM3: 0.3, sealed12h: true }), "caution");
  // Low value but NOT sealed 12h -> caution amber
  assert.equal(classifyAirRecord({ hchoMgM3: 0.03, tvocMgM3: 0.18, sealed12h: false }), "caution");
  // Exceeds GB/T 18883-2022 0.08 HCHO -> fail red
  assert.equal(classifyAirRecord({ hchoMgM3: 0.095, tvocMgM3: 0.3, sealed12h: true }), "fail");
  // Exceeds GB/T 18883-2022 0.60 TVOC -> fail red
  assert.equal(classifyAirRecord({ hchoMgM3: 0.04, tvocMgM3: 0.72, sealed12h: true }), "fail");

  // Pre-seeded demo multi-day decay dataset
  const demoAir = buildDemoAirQualitySettings(fp4);
  assert.ok(demoAir.records.length >= 12);
  const summary = summarizeAirQuality(fp4, demoAir);
  assert.equal(summary.trend.length, 4, "4 time-series checkpoints");
  assert.ok(summary.trend[0].avgHcho > HCHO_NATIONAL_LIMIT, "Day 1 starts above GB limit");
  assert.ok(summary.trend[3].avgHcho < HCHO_KIDS_TARGET, "Day 60 avg decays below kids-safe 0.05 target");
  assert.ok(summary.passRooms >= 2, "multiple rooms pass");
  assert.ok(summary.cautionRooms >= 1, "at least one room shows amber caution");

  // Sanitization drops invalid room IDs & clamps values
  const validRoom = fp4.rooms[0].id;
  const sanitized = mergeAirQualitySettings(
    undefined,
    {
      records: [
        { id: "r1", roomId: validRoom, date: "2026-11-01", method: "cma_lab", hchoMgM3: 0.04, tvocMgM3: 0.25, tempC: 24, humidityPct: 50, sealed12h: true },
        { id: "bad", roomId: "nonexistent-room", date: "2026-11-01", method: "cma_lab", hchoMgM3: 0.04, tvocMgM3: 0.25, tempC: 24, humidityPct: 50, sealed12h: true },
      ],
    },
    fp4,
  );
  assert.equal(sanitized.records.length, 1);
  assert.equal(sanitized.records[0].roomId, validRoom);
});

test("Wave 3 AI agent tools are registered, routed by keywords, and execute deterministically", async () => {
  const names = new Set(TOOL_DEFS.map((t) => t.function.name));
  assert.ok(names.has("audit_storage_and_kitchen_bath"));
  assert.ok(names.has("audit_whole_home_child_safety_and_air"));

  const storageRouted = selectToolsForTurn("帮我评估一下全屋储物率够不够 12%，顺便算一下 168cm 身高的厨房高低台面").map(
    (t) => t.function.name,
  );
  assert.ok(storageRouted.includes("audit_storage_and_kitchen_bath"));

  const safetyAirRouted = selectToolsForTurn("查一下全屋适娃安全防撞和各房间甲醛 TVOC 达标没有").map(
    (t) => t.function.name,
  );
  assert.ok(safetyAirRouted.includes("audit_whole_home_child_safety_and_air"));

  const design: Design = {
    id: "w3-agent",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    floorplanId: fp4.id,
    cabinets: { items: [createCabinetFromPreset("sideboard_waterbar_1800", { id: "sb-1" })] },
    placements: [],
    messages: [],
    notes: [],
  };
  const ctx = { design, zhihuCalls: 0 };

  const r1 = await runTool("audit_storage_and_kitchen_bath", { chef_height_cm: 168 }, ctx);
  assert.equal(r1.ok, true);
  const d1 = r1.data as { storage: { storage_ratio_pct: number }; kitchen_ergonomics: { prep_sink_cm: number; hob_cm: number } };
  assert.ok(d1.storage.storage_ratio_pct > 0);
  assert.equal(d1.kitchen_ergonomics.prep_sink_cm, 92);
  assert.equal(d1.kitchen_ergonomics.hob_cm, 83);

  const r2 = await runTool("audit_whole_home_child_safety_and_air", {}, ctx);
  assert.equal(r2.ok, true);
  const d2 = r2.data as { whole_home_child_safety: { score: number }; air_quality: { rooms: unknown[] } };
  assert.ok(d2.whole_home_child_safety.score >= 0 && d2.whole_home_child_safety.score <= 100);
  assert.ok(d2.air_quality.rooms.length >= 4);
});
