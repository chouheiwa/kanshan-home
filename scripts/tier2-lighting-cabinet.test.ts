// Item #169 unit tests:
// 1. Free Ceiling Lighting Editor (6 fixture kinds, add/edit/delete, 300mm wall-wash array, one-click no-main-light,
//    IES wall-wash projection geometry, and 55/75mm Cutout & Procurement BOM).
// 2. Interactive Custom Cabinet Free-Grid (horizontal/vertical splits, 2/3 drawers, hanging rods, trouser rack,
//    per-cell 3000K LED strips, merge), 4 Door Crafts (flat/shaker/louver/fluted_glass), 3 Handleless + Classic
//    Handle Crafts (bevel_45/push_open/gola_profile/classic_handle), and Foshan Cutlist BOM recalculation.
// 3. API PATCH persistence (unauth 401 + auth save + restore undo/redo), AI Copilot tools, & brand-compliance guard.
// Run: npx tsx --test scripts/tier2-lighting-cabinet.test.ts
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { PATCH as patchDesignApi } from "../src/app/api/designs/[id]/route";
import { TOOL_DEFS, runTool } from "../src/lib/agent/tools";
import {
  buildCabinetBom,
  createCabinetFromPreset,
  decomposeCabinet,
  initCabinetGrid,
  layoutCabinetGrid,
  listGridLeafCells,
  mergeGridCell,
  setGridCellContent,
  splitGridCellHorizontal,
  splitGridCellVertical,
  summarizeCabinetCraftBom,
  toggleGridCellLed,
} from "../src/lib/home/cabinet";
import { listFloorplans } from "../src/lib/home/floorplan";
import {
  CUSTOM_LIGHT_KINDS,
  addCustomLight,
  analyzeLighting,
  buildLightingCutoutBom,
  buildLightingCutoutHandoverHtml,
  computeWallWashProjections,
  createCustomLight,
  defaultLightingSettings,
  generateNoMainLightPlan,
  generateWallWashArray,
  mergeLightingSettings,
  removeCustomLight,
  updateCustomLight,
} from "../src/lib/home/lighting";
import { resolveSkyDomePalette } from "../src/lib/home/pbrAssets";
import * as store from "../src/lib/home/store";

test("Item #169 Lighting: 6 fixture types CRUD, 300mm wall-wash array, IES projection & 55/75mm cutout BOM", () => {
  const fp = listFloorplans()[0];
  assert.ok(fp && fp.rooms.length >= 2, "sample floorplan loaded");
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];

  // 1. One-click whole-home no-main-light plan generates realistic multi-fixture scheme
  const nml = generateNoMainLightPlan(fp, "all");
  assert.ok(nml.length >= 6, `expected >= 6 fixtures in whole-home no-main-light plan, got ${nml.length}`);
  assert.ok(nml.some((l) => l.kind === "spotlight"), "includes wall-wash spotlights");
  assert.ok(nml.some((l) => l.kind === "linear"), "includes recessed linear bar");

  // 2. Wall-wash array (2/3/4/5) places spotlights evenly at ~300mm off feature wall and produces IES projections
  for (const cnt of [2, 3, 4, 5] as const) {
    const arr = generateWallWashArray(fp, living.id, cnt, {
      kelvin: 3000,
      beamAngleDeg: 24,
      cutoutMm: "75mm",
    });
    assert.equal(arr.length, cnt, `array count ${cnt}`);
    const projections = computeWallWashProjections(arr, fp, 2.6, 0.65);
    assert.equal(projections.length, cnt, `all ${cnt} wall-wash spots project IES scallops onto wall`);
    for (const p of projections) {
      assert.ok(p.wallDistM >= 0.2 && p.wallDistM <= 0.45, `wallDistM=${p.wallDistM} within 200-450mm`);
      assert.equal(p.beamAngleDeg, 24);
      assert.equal(p.kelvin, 3000);
    }
  }

  // 3. Free CRUD across all 6 fixture kinds + Kelvin & beam angle update
  let list = generateWallWashArray(fp, living.id, 3, { kelvin: 3000, beamAngleDeg: 24, cutoutMm: "55mm" });
  const addedKinds = CUSTOM_LIGHT_KINDS.filter((k) => k !== "spotlight");
  for (const kind of addedKinds) {
    const lt = createCustomLight(kind, living.id, { x: list[0].x, z: list[0].z });
    list = addCustomLight(list, lt);
  }
  assert.equal(list.length, 3 + addedKinds.length, "all 6 fixture kinds present");

  const spotId = list[0].id;
  list = updateCustomLight(list, spotId, { kelvin: 2700, beamAngleDeg: 15, cutoutMm: "75mm", watts: 10 });
  const edited = list.find((l) => l.id === spotId)!;
  assert.equal(edited.kelvin, 2700);
  assert.equal(edited.beamAngleDeg, 15);
  assert.equal(edited.cutoutMm, "75mm");
  assert.equal(edited.watts, 10);

  // Wider beam angle widens IES wall-wash scallop width
  const narrowProj = computeWallWashProjections([edited], fp, 2.6)[0];
  const wideEdited = { ...edited, beamAngleDeg: 36 as const };
  const wideProj = computeWallWashProjections([wideEdited], fp, 2.6)[0];
  assert.ok(wideProj.widthM > narrowProj.widthM, `36° scallop (${wideProj.widthM}m) wider than 15° (${narrowProj.widthM}m)`);

  // 4. Cutout aperture & procurement BOM accurately counts 55/75mm holes, linear meters, Ra>=97 & CNY total
  const bom = buildLightingCutoutBom(list, fp);
  assert.equal(bom.totalFixtures, list.length);
  assert.ok(bom.totalCutoutHoles >= 4, `expected >= 4 circular cutouts (spots + downlight), got ${bom.totalCutoutHoles}`);
  assert.ok(bom.totalLinearMeters >= 1.5, `linear slot meters tracked: ${bom.totalLinearMeters}`);
  assert.ok(bom.estimatedTotalCny > 1000, `estimated CNY total > 1000: ¥${bom.estimatedTotalCny}`);
  assert.ok(bom.items.every((it) => it.cri >= 97), "all items meet Ra>=97");
  assert.ok(bom.items.some((it) => it.cutoutMm === "55mm"), "tracks Ø55mm cutouts");
  assert.ok(bom.items.some((it) => it.cutoutMm === "75mm"), "tracks Ø75mm cutouts");
  assert.ok(bom.items.some((it) => it.cutoutMm === "slot_20mm"), "tracks 20mm linear slot");
  assert.ok(bom.items.some((it) => it.cutoutMm === "300x600mm"), "tracks 300×600mm yuba cutout");

  const html = buildLightingCutoutHandoverHtml(bom, "测试方案");
  assert.match(html, /灯具开孔径/);
  assert.match(html, /Ra≥97/);

  // 5. Removing light updates list & illuminance analysis integrates customLights + Night Mode sky palette
  const removed = removeCustomLight(list, spotId);
  assert.equal(removed.length, list.length - 1);

  const nightSettings = mergeLightingSettings(defaultLightingSettings(), { nightMode: true, customLights: removed }, fp);
  const analysis = analyzeLighting({ fp, market: "CN", settings: nightSettings });
  const livingRep = analysis.rooms.find((r) => r.roomId === living.id)!;
  assert.equal(livingRep.fixtureCount, removed.length, "analyzeLighting uses customLights for living room");

  const dayPal = resolveSkyDomePalette({ ...nightSettings, nightMode: false, mood: "daylight", hour: 11 });
  const nightPal = resolveSkyDomePalette(nightSettings);
  assert.equal(nightPal.phase, "twilight");
  assert.ok(nightPal.envIntensity < dayPal.envIntensity, "night mode lowers HDRI envIntensity for interior contrast");
});

test("Item #169 Cabinet: Free-grid splits/drawers/trouser-rack/LED, 4 door crafts, 3 handleless crafts & Foshan BOM", () => {
  const baseWardrobe = createCabinetFromPreset("wardrobe_master_2400", {
    id: "w-custom-1",
    doorStyle: "flat",
    handleCraft: "classic_handle",
  });
  const baseBom = buildCabinetBom({ items: [baseWardrobe], boardFormatId: "std_1220x2440" }, "CN");
  const baseSummary = summarizeCabinetCraftBom(baseBom);

  // Initialize free-grid from wardrobe & perform interactive splits + interior functional upgrades
  let grid = initCabinetGrid(baseWardrobe);
  const initialLeaves = listGridLeafCells(grid);
  assert.ok(initialLeaves.length >= 4, "initial wardrobe grid has multiple editable cells");

  // Horizontal split adds a shelf board; vertical split adds a vertical divider board
  const c0 = initialLeaves[0].id;
  grid = splitGridCellHorizontal(grid, c0);
  const afterH = listGridLeafCells(grid);
  assert.equal(afterH.length, initialLeaves.length + 1, "horizontal split increments leaf count by 1");

  const c1 = afterH[1].id;
  grid = splitGridCellVertical(grid, c1);
  const afterV = listGridLeafCells(grid);
  assert.equal(afterV.length, afterH.length + 1, "vertical split increments leaf count by 1");

  // Convert cells to 3-drawer stack, pull-out trouser rack, hanging rod & toggle 3000K cell LED strips
  grid = setGridCellContent(grid, afterV[0].id, "drawers", { drawerCount: 3 });
  grid = setGridCellContent(grid, afterV[1].id, "trouser_rack");
  grid = setGridCellContent(grid, afterV[2].id, "hanging_long");
  grid = toggleGridCellLed(grid, afterV[0].id, true);
  grid = toggleGridCellLed(grid, afterV[1].id, true);

  const layout = layoutCabinetGrid(grid, 2364, 2284, 18);
  assert.ok(layout.shelves.length >= 3, "horizontal shelf boards laid out");
  assert.ok(layout.dividers.length >= 3, "vertical divider boards laid out");
  assert.ok(layout.totalDrawers >= 3, "drawers counted");
  assert.equal(layout.totalTrouserRacks, 1, "trouser rack counted");
  assert.equal(layout.ledCellCount, 2, "2 cells have 3000K LED strips");
  assert.ok(layout.ledTotalMeters > 0.5, "LED meters computed");

  // Test merge cell restores count cleanly
  const mergedGrid = mergeGridCell(grid, afterV[1].id);
  assert.equal(listGridLeafCells(mergedGrid).length, afterV.length - 1, "merge reduces leaf count by 1");

  // Verify all 4 door styles generate distinct 3D geometry & BOM pricing
  for (const style of ["flat", "shaker", "louver", "fluted_glass"] as const) {
    const dec = decomposeCabinet({ ...baseWardrobe, customGrid: grid, doorStyle: style });
    if (style === "shaker") {
      assert.ok(dec.meshes.some((m) => m.role === "door_frame"), "shaker door emits 3D raised frame meshes");
    } else if (style === "louver") {
      assert.ok(dec.meshes.filter((m) => m.role === "louver_slat").length >= 6, "louver door emits 3D horizontal slats");
    } else if (style === "fluted_glass") {
      assert.ok(dec.meshes.some((m) => m.materialGroup === "glass" && m.surfaceCraft === "fluted_glass"), "fluted_glass emits translucent ribbed glass pane");
      assert.ok(dec.meshes.some((m) => m.role === "door_frame" && m.materialGroup === "metal"), "fluted_glass emits slim aluminum frame");
      assert.ok(dec.hardware.some((h) => h.kind === "alu_glass_m2"), "fluted_glass adds alu_glass_m2 to BOM");
    }
  }

  // Verify 3 handleless crafts: push_open, gola_profile, bevel_45
  const pushBom = buildCabinetBom({ items: [{ ...baseWardrobe, customGrid: grid, doorStyle: "fluted_glass", handleCraft: "push_open" }] }, "CN");
  assert.ok(pushBom.hardwareSummary.some((h) => h.kind === "push_opener"), "push_open adds push_opener hardware");
  assert.ok(!pushBom.hardwareSummary.some((h) => h.kind === "handle"), "push_open has zero exterior classic handles");

  const golaBom = buildCabinetBom({ items: [{ ...baseWardrobe, customGrid: grid, doorStyle: "fluted_glass", handleCraft: "gola_profile" }] }, "CN");
  const golaDec = golaBom.decompositions[0];
  assert.ok(golaDec.meshes.some((m) => m.role === "gola_profile"), "gola_profile emits 3D metallic recessed Gola bars");
  assert.ok(golaBom.hardwareSummary.some((h) => h.kind === "gola_profile_m"), "gola_profile adds gola_profile_m to BOM");
  assert.ok(golaBom.hardwareSummary.some((h) => h.kind === "trouser_rack"), "customGrid trouser_rack reflected in BOM");
  assert.ok(golaBom.hardwareSummary.some((h) => h.kind === "led_driver"), "LED strips auto-include 24V led_driver in BOM");

  const golaSummary = summarizeCabinetCraftBom(golaBom);
  assert.ok(
    golaSummary.factoryDirectCny > baseSummary.factoryDirectCny,
    `upgraded fluted-glass + Gola + trouser rack + LED (¥${golaSummary.factoryDirectCny}) costs more than base flat wardrobe (¥${baseSummary.factoryDirectCny})`,
  );

  const bevelBom = buildCabinetBom({ items: [{ ...baseWardrobe, customGrid: grid, doorStyle: "flat", handleCraft: "bevel_45" }] }, "CN");
  const classicBom = buildCabinetBom({ items: [{ ...baseWardrobe, customGrid: grid, doorStyle: "flat", handleCraft: "classic_handle" }] }, "CN");
  assert.ok(
    bevelBom.cost.cncProcessingCny > classicBom.cost.cncProcessingCny,
    "bevel_45 adds 45° CNC chamfer processing fee",
  );
});

test("Item #169 Persistence (401 guard, PATCH save, undo/redo restore) & AI Copilot tools", async () => {
  const { user } = createIsolatedJudgeUser();
  const cookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  const fp = listFloorplans()[0];
  const { design: created } = await store.createHome({
    name: "Tier 2 QA Home",
    market: "CN",
    lang: "zh-Hans",
    floorplanId: fp.id,
    userId: user.id,
  });

  // 1. Unauthenticated PATCH returns 401
  const unauthRes = await patchDesignApi(
    new Request(`http://localhost/api/designs/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lighting: { nightMode: true } }),
    }),
    { params: Promise.resolve({ id: created.id }) },
  );
  assert.equal(unauthRes.status, 401, "unauthenticated PATCH must return 401");

  // 2. Authenticated PATCH saves customLights + nightMode + customGrid + fluted_glass + gola_profile
  const nml = generateNoMainLightPlan(fp, "all");
  const wardrobe = createCabinetFromPreset("wardrobe_master_2400", {
    id: "w-api-1",
    roomId: fp.rooms.find((r) => r.kind === "bedroom")?.id,
    doorStyle: "fluted_glass",
    handleCraft: "gola_profile",
  });
  let grid = initCabinetGrid(wardrobe);
  const leaves = listGridLeafCells(grid);
  grid = setGridCellContent(grid, leaves[0].id, "trouser_rack");
  grid = toggleGridCellLed(grid, leaves[0].id, true);
  wardrobe.customGrid = grid;

  const saveRes = await patchDesignApi(
    new Request(`http://localhost/api/designs/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        lighting: { mood: "warm_home", season: "equinox", hour: 20, nightMode: true, customLights: nml },
        cabinets: { items: [wardrobe], boardFormatId: "std_1220x2440" },
      }),
    }),
    { params: Promise.resolve({ id: created.id }) },
  );
  assert.equal(saveRes.status, 200, "authenticated PATCH succeeds");
  const savedJson = (await saveRes.json()) as { design: Awaited<ReturnType<typeof store.loadDesign>> };
  assert.equal(savedJson.design?.lighting?.nightMode, true);
  assert.equal(savedJson.design?.lighting?.customLights?.length, nml.length);
  assert.equal(savedJson.design?.cabinets?.items[0].doorStyle, "fluted_glass");
  assert.equal(savedJson.design?.cabinets?.items[0].handleCraft, "gola_profile");
  assert.ok(savedJson.design?.cabinets?.items[0].customGrid, "customGrid persisted");

  // 3. Undo/Redo restore snapshot round-trip preserves lighting.customLights and cabinets.customGrid
  const restoreRes = await patchDesignApi(
    new Request(`http://localhost/api/designs/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        restore: {
          fullSnapshot: true,
          placements: [],
          lighting: savedJson.design?.lighting,
          cabinets: savedJson.design?.cabinets,
        },
      }),
    }),
    { params: Promise.resolve({ id: created.id }) },
  );
  assert.equal(restoreRes.status, 200);
  const restored = await store.loadDesign(created.id);
  assert.equal(restored?.lighting?.nightMode, true);
  assert.equal(restored?.lighting?.customLights?.length, nml.length);
  assert.equal(restored?.cabinets?.items[0].handleCraft, "gola_profile");

  // 4. AI Copilot tools registered & executable via runTool
  assert.ok(TOOL_DEFS.some((t) => t.function.name === "configure_room_lighting"), "configure_room_lighting registered");
  assert.ok(TOOL_DEFS.some((t) => t.function.name === "customize_cabinet_interior"), "customize_cabinet_interior registered");

  const lightToolRes = await runTool(
    "configure_room_lighting",
    { action: "wall_wash_array", room_id: fp.rooms[0].id, count: 4, kelvin: 3000, beam_angle_deg: 24, night_mode: true },
    { design: restored!, zhihuCalls: 0 },
  );
  assert.equal(lightToolRes.ok, true, "configure_room_lighting succeeds");

  const cabToolRes = await runTool(
    "customize_cabinet_interior",
    {
      door_style: "shaker",
      handle_craft: "push_open",
      split_horizontal: true,
      add_drawers: 3,
      add_trouser_rack: true,
      enable_led: true,
    },
    { design: restored!, zhihuCalls: 0 },
  );
  assert.equal(cabToolRes.ok, true, "customize_cabinet_interior succeeds");
  assert.equal(restored?.cabinets?.items[0].doorStyle, "shaker");
  assert.equal(restored?.cabinets?.items[0].handleCraft, "push_open");
});

test("Item #169 Brand Compliance: zero third-party competitor brand names in all new modules & UI copy", () => {
  const FORBIDDEN = /酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|Sims-style|シムズ/i;
  const filesToCheck = [
    "src/lib/home/lighting/customLights.ts",
    "src/lib/home/cabinetCustom.ts",
    "src/components/home/LightingOverlay3D.tsx",
    "src/components/home/LightingPanel.tsx",
    "src/components/home/CabinetStudio.tsx",
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.equal(FORBIDDEN.test(content), false, `${rel} must contain zero third-party brand terms`);
  }
});
