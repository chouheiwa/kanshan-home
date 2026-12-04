// Stage 8 comprehensive unit & persistence tests:
// - Parametric openings area/mullion/sash math & hardware counts
// - Balcony enclosure hidden-fee breakdown (opening sashes, corner posts, Low-E, crane/removal) & 3C tempered glass safety rules
// - Balcony quote auditor (low_bait, missing_addons, high_markup, fair)
// - Straight / L-shaped / U-shaped staircase geometry & Blondel comfort + household safety validation
// - Multi-level floor switcher, gross floor area rollup & vertical wet-zone riser alignment check
// - Standalone Stage 8 agent tools & SQLite store + API PATCH round-trip persistence
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { loadFloorplan } from "../src/lib/home/floorplan";
import * as store from "../src/lib/home/store";
import { PATCH as patchDesignApi } from "../src/app/api/designs/[id]/route";
import {
  auditBalconyQuote,
  buildOpeningsBom,
  calculateOpening,
  computeMullionCells,
  createOpeningFromPreset,
  mergeOpeningsSettings,
  OPENING_PRESETS,
  suggestOpeningsForFloorplan,
  type OpeningConfig,
} from "../src/lib/home/openings";
import {
  isOpeningsLevelsTool,
  OPENINGS_LEVELS_TOOL_DEFS,
  runOpeningsLevelsTool,
} from "../src/lib/home/openings/agentTools";
import {
  checkVerticalRiserAlignment,
  computeStairGeometry,
  createDuplexTemplate,
  defaultLevelsFromFloorplan,
  mergeLevelsSettings,
  resolveLevelFloorplan,
  summarizeMultiLevel,
  type StairSpec,
} from "../src/lib/home/levels";

test("Stage 8 openings: mullion/sash division, glass & profile math, and hardware counts", () => {
  const cfg = createOpeningFromPreset("balcony_enclosure_108_lowe", {
    id: "bal-1",
    widthMm: 4000,
    heightMm: 2000,
    mullionCols: 4,
    openingSashes: 2,
    cornerPosts: 1,
    hasScreenMesh: true,
    floorLevel: 15,
    removeOldWindow: true,
    waterproofSealant: true,
  });

  const cells = computeMullionCells(cfg);
  assert.equal(cells.length, 4);
  assert.equal(cells.filter((c) => c.operable).length, 2);
  assert.equal(cells.filter((c) => c.hasScreen).length, 2);
  // Operable sashes placed symmetrically on outer columns (0 and 3)
  assert.equal(cells[0].operable, true);
  assert.equal(cells[3].operable, true);
  assert.equal(cells[1].operable, false);

  const bd = calculateOpening(cfg, "SG");
  assert.equal(bd.grossAreaM2, 8);
  assert.equal(bd.billedAreaM2, 8);
  assert.ok(bd.glassAreaM2 > 5.5 && bd.glassAreaM2 < 8);
  assert.ok(bd.profileLengthM > 20);
  // Hidden-fee breakdown separates base area vs opening sash surcharge, corner posts, Low-E, screen, crane/removal
  assert.equal(bd.baseAreaCny, 8 * 820);
  assert.equal(bd.openingSashSurchargeCny, 2 * 680);
  assert.equal(bd.glassUpgradeCny, 8 * 110);
  assert.ok(bd.cornerPostCny > 0);
  assert.equal(bd.screenMeshCny, 2 * 180);
  assert.ok(bd.craneRequired, "15F wide balcony with large panes triggers crane hoisting");
  assert.ok(bd.craneAndRemovalCny >= 1500 + 450);
  assert.ok(bd.effectiveUnitCnyPerM2 > bd.baseUnitRateCny * 1.4, "true all-in unit rate exposes hidden add-on gap");
  assert.ok(bd.hiddenAddonsPct >= 30);

  // Hardware counts match operable sashes
  const handles = bd.hardware.find((h) => h.kind === "handle");
  const locks = bd.hardware.find((h) => h.kind === "multipoint_lock");
  const screens = bd.hardware.find((h) => h.kind === "screen_mesh");
  assert.equal(handles?.qty, 2);
  assert.equal(locks?.qty, 2);
  assert.equal(screens?.qty, 2);

  // Verify 4-language compliance notes exist (3C tempered glass > 1.5 m² + humid climate drainage + addon gap)
  assert.ok(bd.maxSinglePaneAreaM2 > 1.5);
  assert.ok(bd.complianceNotes.some((n) => n.id.includes("pane-3c")));
  assert.ok(bd.complianceNotes.some((n) => n.id.includes("humid-drain")));
  assert.ok(bd.complianceNotes.some((n) => n.id.includes("addon-gap")));
  for (const note of bd.complianceNotes) {
    for (const lang of ["en", "zh-Hans", "zh-Hant", "ja"] as const) {
      assert.ok(note.message[lang].length > 5, `missing ${lang} message`);
    }
  }
});

test("Stage 8 openings: oversized >2.5m² pane, high-floor wind-load, low sill & bay window sill math", () => {
  const riskyWindow: OpeningConfig = {
    id: "risk-win",
    kind: "sliding_window",
    profile: "al_70",
    glass: "double_clear",
    widthMm: 3200,
    heightMm: 2200,
    sillHeightMm: 600,
    frameColor: "#2d3136",
    mullionCols: 2,
    transomRow: false,
    openingSashes: 2,
    hasScreenMesh: false,
    cornerPosts: 0,
    floorLevel: 22,
    waterproofSealant: true,
  };
  const bd = calculateOpening(riskyWindow, "US");
  assert.ok(bd.maxSinglePaneAreaM2 > 2.5);
  assert.ok(bd.complianceNotes.some((n) => n.id.includes("pane-thick") && n.level === "risk"));
  assert.ok(bd.complianceNotes.some((n) => n.id.includes("wind-load") && n.level === "risk"));
  assert.ok(bd.complianceNotes.some((n) => n.id.includes("low-sill") && n.level === "warn"));

  // Bay window includes stone sill area & transom cells
  const bay = createOpeningFromPreset("bay_window_sill_suite", { id: "bay-1" });
  const bayBd = calculateOpening(bay, "AU");
  assert.ok(bayBd.baySillAreaM2 > 1.2);
  assert.equal(bayBd.cells.filter((c) => c.isTransom).length, 3);
  assert.ok(bayBd.hardware.some((h) => h.kind === "bay_sill_stone"));
});

test("Stage 8 openings: balcony quote auditor exposes low-bait quotes, missing add-ons, high markup & fair quotes", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const suggested = suggestOpeningsForFloorplan(fp, 14);
  assert.ok(suggested.items.length >= 3);
  assert.equal(OPENING_PRESETS.length, 6);

  const bom = buildOpeningsBom(suggested, "SG");
  assert.ok(bom.totalCny > 0);
  assert.ok(bom.totalLocal > 0);
  assert.equal(bom.currency, "SGD");

  // 1. Low-bait quote: vendor quotes only 62% of all-in BOM with cheap ¥580/m² headline unit rate
  const lowBait = auditBalconyQuote(bom, Math.round(bom.totalCny * 0.62), 580);
  assert.equal(lowBait.verdict, "low_bait");
  assert.ok(lowBait.suspectedHiddenAddonsCny > 0);
  assert.ok(lowBait.redFlags.length >= 2);
  assert.ok(lowBait.explain.length >= 2);
  assert.ok(lowBait.negotiationQuestions.length >= 3);

  // 2. Missing add-ons (low total without headline rate)
  const missingAddons = auditBalconyQuote(bom, Math.round(bom.totalCny * 0.65));
  assert.equal(missingAddons.verdict, "missing_addons");

  // 3. High markup (+40%)
  const highMarkup = auditBalconyQuote(bom, Math.round(bom.totalCny * 1.4));
  assert.equal(highMarkup.verdict, "high_markup");
  assert.ok(highMarkup.deltaPct >= 39);

  // 4. Fair quote (+5%)
  const fair = auditBalconyQuote(bom, Math.round(bom.totalCny * 1.05));
  assert.equal(fair.verdict, "fair");
  assert.equal(fair.redFlags.length, 0);
});

test("Stage 8 levels: straight, L-shaped & U-shaped staircases + Blondel comfort & household safety checks", () => {
  const baseSpec: Omit<StairSpec, "id" | "kind"> = {
    origin: { x: 1, z: 1 },
    rotationDeg: 0,
    widthM: 1.05,
    floorToFloorM: 3.0,
    targetRiserMm: 167, // 18 risers -> 166.7mm
    treadDepthMm: 280, // 2*166.7 + 280 = 613.3mm (ideal [600, 630]!)
    slabThicknessM: 0.18,
    turnDirection: "right",
    hasHandrail: true,
    material: "oak_steel",
  };

  const straight = computeStairGeometry({ ...baseSpec, id: "s-str", kind: "straight" }, { ceilingHeightM: 2.82 });
  assert.equal(straight.riserCount, 18);
  assert.equal(straight.validation.blondelStatus, "ideal");
  assert.ok(straight.validation.blondelMm >= 600 && straight.validation.blondelMm <= 630);
  assert.equal(straight.validation.passed, true);
  assert.ok(straight.validation.headroomM >= 2.0);
  assert.equal(straight.footprintPolygon.length, 4);
  assert.ok(straight.boxes.some((b) => b.kind === "tread"));
  assert.ok(straight.boxes.some((b) => b.kind === "handrail"));

  const lShaped = computeStairGeometry({ ...baseSpec, id: "s-l", kind: "l_shaped" }, { ceilingHeightM: 2.82 });
  assert.equal(lShaped.validation.passed, true);
  assert.ok(lShaped.landing !== undefined);
  assert.equal(lShaped.footprintPolygon.length, 6);
  assert.ok(lShaped.boxes.some((b) => b.kind === "landing"));

  const uShaped = computeStairGeometry({ ...baseSpec, id: "s-u", kind: "u_shaped" }, { ceilingHeightM: 2.82 });
  assert.equal(uShaped.validation.passed, true);
  assert.ok(uShaped.landing !== undefined);
  assert.ok(uShaped.landing!.w > baseSpec.widthM * 2);

  // Unsafe steep stair + low ceiling headroom + elderly household without handrail
  const unsafe = computeStairGeometry(
    {
      ...baseSpec,
      id: "s-bad",
      kind: "straight",
      targetRiserMm: 215, // 14 risers -> 214.3mm > 185mm risk
      treadDepthMm: 230, // < 250mm risk; 2h + b = 658.6mm > 650mm uncomfortable
      hasHandrail: false,
      widthM: 0.78,
    },
    {
      ceilingHeightM: 2.25, // headroom = 2.25 - 2*0.214 = 1.82m < 2.0m risk
      household: { members: [{ id: "m1", age: "senior" }, { id: "m2", age: "child" }] },
    },
  );
  assert.equal(unsafe.validation.passed, false);
  assert.equal(unsafe.validation.blondelStatus, "uncomfortable");
  assert.ok(unsafe.validation.issues.some((i) => i.id.includes("riser-high") && i.level === "risk"));
  assert.ok(unsafe.validation.issues.some((i) => i.id.includes("tread-narrow") && i.level === "risk"));
  assert.ok(unsafe.validation.issues.some((i) => i.id.includes("headroom") && i.level === "risk"));
  assert.ok(unsafe.validation.issues.some((i) => i.id.includes("handrail") && i.level === "risk"));
});

test("Stage 8 levels: backward-compatible single-level, duplex gross area rollup & vertical wet-zone riser alignment", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const baseArea = Math.round(fp.rooms.reduce((s, r) => s + r.area, 0) * 10) / 10;

  // Backward compatibility: undefined or disabled levels resolves identically to base floorplan
  assert.deepEqual(resolveLevelFloorplan(fp, undefined), fp);
  const single = defaultLevelsFromFloorplan(fp);
  assert.equal(single.enabled, false);
  const singleSummary = summarizeMultiLevel(fp, single);
  assert.equal(singleSummary.levelCount, 1);
  assert.equal(singleSummary.totalGrossAreaM2, baseArea);
  assert.equal(singleSummary.riserAlignment.aligned, true);

  // Duplex template: 1F + 2F aligned bathrooms -> passes vertical riser check & doubles gross area
  const duplex = createDuplexTemplate(fp, { ceilingHeightM: 2.82, stairKind: "l_shaped" });
  const duplexSummary = summarizeMultiLevel(fp, duplex);
  assert.equal(duplexSummary.enabled, true);
  assert.equal(duplexSummary.levelCount, 2);
  assert.ok(duplexSummary.totalGrossAreaM2 > baseArea * 1.8);
  assert.equal(duplexSummary.riserAlignment.aligned, true);
  assert.ok(duplexSummary.riserAlignment.wetPairsChecked >= 1);

  // Switch active floorplan to 2F
  const fp2 = resolveLevelFloorplan(fp, { ...duplex, activeLevelIndex: 1 });
  assert.ok(fp2.id.endsWith("#L1"));
  assert.ok(fp2.rooms.some((r) => r.id.startsWith("f2-")));

  // Intentionally shift upper bathroom over downstairs living room (dry zone) -> MUST flag risk!
  const shifted = structuredClone(duplex);
  const lvl2 = shifted.levels.find((l) => l.levelIndex === 1)!;
  const living = fp.rooms.find((r) => r.kind === "living")!;
  const upBath = lvl2.rooms!.find((r) => r.kind === "bathroom")!;
  // Place upper bathroom polygon directly over living room polygon
  upBath.polygon = structuredClone(living.polygon);
  const riserReport = checkVerticalRiserAlignment(fp, shifted);
  assert.equal(riserReport.aligned, false);
  assert.ok(riserReport.misalignedCount >= 1);
  assert.ok(riserReport.issues.some((i) => i.upperRoomId === upBath.id && i.severity === "risk"));
});

test("Stage 8 agentTools & SQLite/API persistence round-trip", async () => {
  assert.equal(OPENINGS_LEVELS_TOOL_DEFS.length, 4);
  for (const def of OPENINGS_LEVELS_TOOL_DEFS) {
    assert.ok(isOpeningsLevelsTool(def.function.name));
  }

  const { user } = createIsolatedJudgeUser();
  const cookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  const { design } = await store.createHome({
    name: "Stage 8 Duplex Test",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: user.id,
  });

  // 1. auto_openings
  const autoRes = runOpeningsLevelsTool("auto_openings", { building_floor: 16 }, { design });
  assert.equal(autoRes.ok, true);
  assert.equal(autoRes.artifact?.kind, "openings");
  assert.ok((design.openings?.items.length ?? 0) >= 3);

  // 2. configure_opening
  const cfgRes = runOpeningsLevelsTool(
    "configure_opening",
    {
      preset_id: "kitchen_fluted_slim_door",
      width_mm: 1800,
      height_mm: 2250,
    },
    { design },
  );
  assert.equal(cfgRes.ok, true);
  assert.ok((design.openings?.items.length ?? 0) >= 4);

  // 3. audit_balcony_enclosure
  const bom = buildOpeningsBom(design.openings, design.market);
  const auditRes = runOpeningsLevelsTool(
    "audit_balcony_enclosure",
    { quoted_total_cny: Math.round(bom.totalCny * 0.6), quoted_unit_rate_cny: 550 },
    { design },
  );
  assert.equal(auditRes.ok, true);
  assert.equal((auditRes.data as { verdict: string }).verdict, "low_bait");

  // 4. add_level_staircase
  const lvlRes = runOpeningsLevelsTool(
    "add_level_staircase",
    { enable_duplex: true, include_basement: true, stair_kind: "u_shaped", floor_to_floor_m: 3.0, target_riser_mm: 167, tread_depth_mm: 280 },
    { design },
  );
  assert.equal(lvlRes.ok, true);
  assert.equal(design.levels?.levels.length, 3);
  assert.equal((lvlRes.data as { stair: { passed: boolean } }).stair.passed, true);

  // 5. Persist via API PATCH and reload from SQLite
  const patchRes = await patchDesignApi(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ openings: design.openings, levels: design.levels }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(patchRes.status, 200);
  const reloaded = await store.loadDesign(design.id);
  assert.ok(reloaded?.openings?.items.length);
  assert.equal(reloaded?.levels?.levels.length, 3);

  // 6. Sanitizers clamp extreme values safely
  const sanitizedOpenings = mergeOpeningsSettings(undefined, {
    buildingFloor: 999,
    items: [{ id: "bad!", kind: "casement_window", widthMm: 50, heightMm: 99999, mullionCols: 50, openingSashes: 99, cornerPosts: 20 }],
  });
  assert.equal(sanitizedOpenings.buildingFloor, 60);
  assert.equal(sanitizedOpenings.items[0].widthMm, 400);
  assert.equal(sanitizedOpenings.items[0].heightMm, 3200);
  assert.equal(sanitizedOpenings.items[0].mullionCols, 10);
  assert.equal(sanitizedOpenings.items[0].cornerPosts, 4);

  const sanitizedLevels = mergeLevelsSettings(undefined, {
    enabled: true,
    activeLevelIndex: 99,
    levels: [{ levelIndex: 0, ceilingHeightM: 10 }, { levelIndex: 1, ceilingHeightM: 1 }],
  });
  assert.equal(sanitizedLevels.levels[0].ceilingHeightM, 4.5);
  assert.equal(sanitizedLevels.levels[1].ceilingHeightM, 2.2);
  assert.equal(sanitizedLevels.activeLevelIndex, 0);
});
