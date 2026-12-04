// Villa Stage B-2 comprehensive unit & integration tests:
// 1. Per-level budget & CBM rollup + staircase BOM/costing + 20GP/40HQ container optimization on all 3 villa templates (incl. JP Ikkodate)
// 2. Floor-tagged Foshan packing marks (B1→1F→2F→3F) in RFQs, cabinet CSV/DXF cutlists, glTF vertical elevation offset & PII-free factory cutlist API
// 3. Multi-floor 2D Construction Sheet Pack PDF (sheetCount > 6, A-01-*/A-02-*, stairs & voids) & DXF (A-STAIR / A-VOID layers parsed via dxf-parser)
// 4. Level-aware AI agent tools (get_floorplan, place_item, place_items, auto_furnish, add_cabinet with level_index/floor_label, add_level_staircase spiral/void/roof/viewMode)
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import test from "node:test";
import DxfParser from "dxf-parser";
import { PDFDocument } from "pdf-lib";
import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { GET as orderCutlistGET } from "../src/app/api/factory/orders/[orderId]/cutlist/route";
import { runTool, TOOL_DEFS } from "../src/lib/agent/tools";
import { DEMO_FACTORY_PASS, ensureDemoFactoryAccounts } from "../src/lib/factoryAuth";
import { computeBudget, estimateStairCost, recommendVillaContainer, report } from "../src/lib/home/budget";
import { buildCabinetBom } from "../src/lib/home/cabinet";
import { buildCabinetPackingMarks, exportCabinetBomToCsv, exportCabinetsToGltf, exportCutlistToDxf } from "../src/lib/home/cabinet/export";
import { findItem } from "../src/lib/home/catalog";
import { validate } from "../src/lib/home/layout";
import { buildInitialVillaDesign, resolveLevelFloorplan, VILLA_TEMPLATES } from "../src/lib/home/levels";
import { findMarket, isDomesticMarket } from "../src/lib/home/markets";
import { exportPlanToDxf } from "../src/lib/home/plan2d/dxfExport";
import {
  buildSheetPackSummary,
  CONSTRUCTION_PACK_DXF_LAYERS,
  exportConstructionPackDxf,
  exportConstructionPackPdf,
} from "../src/lib/home/plan2d/sheetPack";
import { PRESETS } from "../src/lib/home/presets";
import { buildRfqs, CABINET_FACTORY_NAME, collectFloorPackingMarks } from "../src/lib/home/rfq";
import type { Design } from "../src/lib/home/types";

function makeVillaDesign(templateId: string, id = "villa_b2_test"): Design {
  const built = buildInitialVillaDesign(templateId);
  assert.ok(built, `Template ${templateId} must exist`);
  return {
    id,
    createdAt: 1700000000000,
    market: built.template.market,
    lang: "zh-Hans",
    floorplanId: built.template.id,
    levels: built.levels,
    placements: built.placements,
    cabinets: built.cabinets,
    messages: [],
    notes: [],
  };
}

test("Stage B-2.1: Per-level budget rollup, staircase BOM costing & 20GP/40HQ container optimization across all 3 villa templates", () => {
  for (const tpl of VILLA_TEMPLATES) {
    const d = makeVillaDesign(tpl.id, `b2_${tpl.id}`);
    const { budget } = report(d);

    assert.ok(budget.levelBreakdown, `${tpl.id} must emit levelBreakdown`);
    assert.equal(budget.levelBreakdown.length, 3, `${tpl.id} should have 3 floor entries`);
    // Strictly sorted ascending by levelIndex (B1 -> 1F -> 2F -> 3F)
    for (let i = 1; i < budget.levelBreakdown.length; i++) {
      assert.ok(budget.levelBreakdown[i].levelIndex > budget.levelBreakdown[i - 1].levelIndex);
    }

    // Verify per-level fields & stair costing
    const totalBreakdownItems = budget.levelBreakdown.reduce((s, l) => s + l.itemCount, 0);
    const totalBreakdownCabs = budget.levelBreakdown.reduce((s, l) => s + l.cabinetCount, 0);
    assert.equal(totalBreakdownItems, d.placements.length, `${tpl.id} item counts must roll up`);
    assert.equal(totalBreakdownCabs, d.cabinets!.items.length, `${tpl.id} cabinet counts must roll up`);
    assert.ok((budget.stairCny ?? 0) > 15000, `${tpl.id} must price multi-floor staircases`);
    assert.ok((budget.stairLocal ?? 0) > 0, `${tpl.id} must convert stair cost to local currency`);

    for (const lvl of budget.levelBreakdown) {
      assert.ok(lvl.areaM2 > 0, `${tpl.id} ${lvl.code} area > 0`);
      assert.ok(lvl.cbm >= 0, `${tpl.id} ${lvl.code} cbm >= 0`);
      const lvlDef = d.levels!.levels.find((x) => x.levelIndex === lvl.levelIndex)!;
      if (lvlDef.stairSpec) {
        assert.ok(lvl.stairLocal > 0 && lvl.stair && lvl.stair.riserCount >= 10, `${tpl.id} ${lvl.code} must price stairSpec`);
      }
    }

    // Automatic container/truck recommendation must exist with 3-way comparison
    const rec = budget.containerRecommendation;
    assert.ok(rec, `${tpl.id} must emit containerRecommendation`);
    assert.ok(rec.totalCbm > 5, `${tpl.id} total villa CBM > 5, got ${rec.totalCbm}`);
    const capSmall = isDomesticMarket(tpl.market) ? 18 : 28;
    const capLarge = isDomesticMarket(tpl.market) ? 38 : 68;
    assert.equal(rec.options.gp20.capacityCbm % capSmall, 0);
    assert.equal(rec.options.hq40.capacityCbm % capLarge, 0);
    assert.ok(rec.summary["zh-Hans"].includes("CBM"));
  }

  // Verify 40HQ trigger at 38.4 CBM (SG market): 1x40HQ beats both LCL and 2x20GP
  const sg = findMarket("SG")!;
  const rec40 = recommendVillaContainer(38.4, sg, { levelCount: 3 });
  assert.equal(rec40.recommendedMode, "40HQ");
  assert.equal(rec40.recommendedLabel, "1×40HQ");
  assert.equal(rec40.fcl40, 1);
  assert.equal(rec40.fcl20, 0);
  assert.ok(rec40.savingVsLclPct >= 20, `Expected significant saving vs LCL, got ${rec40.savingVsLclPct}%`);
  assert.match(rec40.summary["zh-Hans"], /整栋 38\.4 CBM · 推荐 1×40HQ 佛山整柜直发，较散货拼箱省约 \d+%/);

  // Verify 20GP trigger at 22 CBM (SG market)
  const rec20 = recommendVillaContainer(22, sg, { levelCount: 2 });
  assert.equal(rec20.recommendedMode, "20GP");
  assert.equal(rec20.recommendedLabel, "1×20GP");

  // Verify staircase material & kind price monotonicity (spiral > straight; floating_oak > concrete_wood)
  const baseStair = makeVillaDesign("villa-jp-ikkodate-3f").levels!.levels[0].stairSpec!;
  const costStraightConcrete = estimateStairCost({ ...baseStair, kind: "straight", material: "concrete_wood" }, sg);
  const costSpiralFloating = estimateStairCost({ ...baseStair, kind: "spiral", material: "floating_oak" }, sg);
  assert.ok(costSpiralFloating.totalCny > costStraightConcrete.totalCny);

  // Backward compatibility: flat apartment without levels returns undefined levelBreakdown
  const flatBudget = computeBudget([{ uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 1, z: 1, rot: 0 }], "SG");
  assert.equal(flatBudget.levelBreakdown, undefined);
  assert.equal(flatBudget.containerRecommendation, undefined);
});

test("Stage B-2.2: Floor-tagged Foshan packing marks in RFQs, cabinet CSV/DXF cutlists, glTF vertical alignment & PII-free factory cutlist API", async () => {
  const sgVilla = makeVillaDesign("villa-sg-gba-townhouse-3f", "villa_rfq_01");

  // 1. RFQs attach floor packing marks (B1 -> 1F -> 2F) and sort lines by floor
  const rfqs = buildRfqs(sgVilla);
  assert.ok(rfqs.length >= 2, "Expected furniture + cabinet RFQs");
  const cabRfq = rfqs.find((r) => r.factory === CABINET_FACTORY_NAME);
  assert.ok(cabRfq, "Custom cabinet RFQ must be included");
  assert.ok(cabRfq.text.includes("楼层分箱唛头"), "Cabinet RFQ must include Floor Packing Mark column");
  assert.ok(cabRfq.text.includes("B1→1F→2F→3F"), "Cabinet RFQ must include floor sorting requirement");

  for (const rfq of rfqs) {
    let prevLvl = -99;
    for (const line of rfq.lines) {
      assert.ok(line.packingMark, `RFQ ${rfq.no} line ${line.item.id} missing packingMark`);
      assert.match(line.packingMark!, /^(B\d+|\d+F)-.+-(F|CAB)\d{2}$/);
      assert.ok((line.levelIndex ?? 0) >= prevLvl, `RFQ ${rfq.no} lines must be sorted by floor ascending`);
      prevLvl = line.levelIndex ?? 0;
    }
  }

  // Helper collectFloorPackingMarks returns sorted marks across B1/1F/2F
  const marks = collectFloorPackingMarks(sgVilla);
  assert.ok(marks.some((m) => m.packingMark.startsWith("B1-")));
  assert.ok(marks.some((m) => m.packingMark.startsWith("1F-")));
  assert.ok(marks.some((m) => m.packingMark.startsWith("2F-")));

  // 2. Cabinet CSV BOM includes Floor & Floor Packing Mark columns sorted B1 -> 1F -> 2F
  const cabBom = buildCabinetBom(sgVilla.cabinets!, sgVilla.market);
  const csv = exportCabinetBomToCsv(cabBom, "zh-Hans", { levels: sgVilla.levels, floorplan: resolveLevelFloorplan(buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!.floorplan, sgVilla.levels, 0) });
  assert.ok(csv.includes("Floor,Floor Packing Mark,Cabinet ID"), "Multi-floor CSV must include Floor & Floor Packing Mark headers");
  assert.match(csv, /1F-[^,\r\n]+-CAB\d{2}/);
  assert.match(csv, /2F-[^,\r\n]+-CAB\d{2}/);
  // Check floor order in CSV rows: first 1F row appears before first 2F row
  assert.ok(csv.indexOf("1F,1F-") < csv.indexOf("2F,2F-"), "CSV rows must be sorted by floor ascending");

  // 3. Cabinet DXF cutlist stamps packing marks on C-LABEL text entities
  const packMap = buildCabinetPackingMarks(cabBom.decompositions, { levels: sgVilla.levels });
  const cabDxf = exportCutlistToDxf(cabBom.layout, { title: "SG Townhouse Cutlist", packingMarkByCabinetId: packMap });
  const parsedCabDxf = new DxfParser().parseSync(cabDxf);
  assert.ok(parsedCabDxf, "Cabinet cutlist DXF must parse cleanly");
  assert.ok(cabDxf.includes("[1F-") || cabDxf.includes("[2F-"), "DXF C-LABEL must contain floor packing mark tags");

  // 4. glTF cabinet export offsets Y position by each level's elevationM
  const gltf = exportCabinetsToGltf(cabBom.decompositions, { levels: sgVilla.levels });
  const elevByLevel = new Map(sgVilla.levels!.levels.map((l) => [l.levelIndex, l.elevationM]));
  const rootNodes = gltf.scenes[0].nodes.map((idx) => gltf.nodes[idx]);
  assert.equal(rootNodes.length, cabBom.decompositions.length);
  cabBom.decompositions.forEach((dec, idx) => {
    const node = rootNodes[idx];
    const expectedY = Math.round(((elevByLevel.get(dec.spec.levelIndex ?? 0) ?? 0) + (dec.spec.worldPos?.elevationM ?? 0)) * 1000) / 1000;
    assert.equal(node.translation?.[1], expectedY, `Cabinet ${dec.spec.id} on L${dec.spec.levelIndex} must sit at Y=${expectedY}m`);
  });

  // 5. /api/factory/orders/[orderId]/cutlist includes "楼层分箱贴标 (Floor Mark)" column, UTF-8 BOM & zero homeowner PII
  ensureDemoFactoryAccounts();
  const loginRes = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "foshan_prod", password: DEMO_FACTORY_PASS }),
    }),
  );
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get("set-cookie")?.split(";")[0] ?? "";
  const apiCutRes = await orderCutlistGET(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/cutlist", { headers: { cookie } }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(apiCutRes.status, 200);
  const buf = new Uint8Array(await apiCutRes.arrayBuffer());
  assert.deepEqual([...buf.slice(0, 3)], [0xef, 0xbb, 0xbf], "Must preserve UTF-8 BOM");
  const apiCsv = new TextDecoder("utf-8").decode(buf);
  assert.ok(apiCsv.includes("楼层分箱贴标 (Floor Mark)"), "Cutlist API must include Floor Mark column header");
  assert.match(apiCsv, /1F-[^,\r\n]+-CAB\d{2}/, "Cutlist API rows must contain floor marks");
  for (const pii of ["design_id", "owner_sid", "13912345678", "@example.com"]) {
    assert.ok(!apiCsv.includes(pii), `Cutlist API must remain zero-PII (found ${pii})`);
  }
});

test("Stage B-2.3: Multi-floor 2D SheetPack PDF (sheetCount > 6, A-01-*/A-02-*, stairs & voids) & DXF (A-STAIR / A-VOID layers)", async () => {
  const built = buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!;
  const packInput = {
    fp: built.floorplan,
    projectName: built.template.name.en,
    market: built.template.market,
    lang: "en" as const,
    units: "metric" as const,
    placements: built.placements,
    cabinets: built.cabinets,
    levels: built.levels,
  };

  // 1. Summary expands dynamically: 3 floors -> 3*3 + 3 = 12 sheets with A-01-B1/1F/2F, A-02-B1/1F/2F & A-05-B1/1F/2F
  const summary = buildSheetPackSummary(packInput);
  assert.equal(summary.isMultiFloor, true);
  assert.equal(summary.levelCount, 3);
  assert.equal(summary.sheetCount, 12, `Expected 12 sheets for 3-floor villa, got ${summary.sheetCount}`);
  const codes = summary.sheets.map((s) => s.code);
  assert.deepEqual(codes, [
    "A-01-B1",
    "A-01-1F",
    "A-01-2F",
    "A-02-B1",
    "A-02-1F",
    "A-02-2F",
    "A-03",
    "A-04",
    "A-05-B1",
    "A-05-1F",
    "A-05-2F",
    "A-06",
  ]);

  // 2. Multi-floor PDF emits exact 12 valid pages
  const pdfBytes = await exportConstructionPackPdf(packInput);
  assert.equal(Buffer.from(pdfBytes.slice(0, 5)).toString("ascii"), "%PDF-");
  const loadedPdf = await PDFDocument.load(pdfBytes);
  assert.equal(loadedPdf.getPageCount(), 12, "3-floor villa SheetPack PDF must have 12 pages");

  // 3. Construction Pack DXF declares and populates A-STAIR & A-VOID CAD layers
  assert.ok(CONSTRUCTION_PACK_DXF_LAYERS.some((l) => l.name === "A-STAIR"));
  assert.ok(CONSTRUCTION_PACK_DXF_LAYERS.some((l) => l.name === "A-VOID"));
  const packDxf = exportConstructionPackDxf(packInput);
  const parsedPack = new DxfParser().parseSync(packDxf);
  assert.ok(parsedPack, "Multi-floor SheetPack DXF must parse cleanly");
  const packLayers = new Set(parsedPack.entities.map((e) => e.layer));
  assert.ok(packLayers.has("A-STAIR"), "SheetPack DXF must emit A-STAIR layer entities");
  assert.ok(packLayers.has("A-VOID"), "SheetPack DXF must emit A-VOID layer entities");

  // 4. Standalone plan2d/dxfExport also emits A-STAIR & A-VOID layers across all floors
  const planDxf = exportPlanToDxf(built.floorplan, {
    levels: built.levels,
    placements: built.placements,
    lookup: findItem,
    title: "SG Townhouse Plan",
  });
  const parsedPlan = new DxfParser().parseSync(planDxf);
  assert.ok(parsedPlan, "Multi-floor plan DXF must parse cleanly");
  const planLayers = new Set(parsedPlan.entities.map((e) => e.layer));
  assert.ok(planLayers.has("A-STAIR"), "Plan DXF must emit A-STAIR layer");
  assert.ok(planLayers.has("A-VOID"), "Plan DXF must emit A-VOID layer");
  assert.ok(planDxf.includes("UP "), "Plan DXF must annotate stair UP direction + riser count");
  assert.ok(planDxf.includes("VOID"), "Plan DXF must annotate double-height VOID");

  // 5. Backward compatibility: flat apartment still produces exact 6 sheets
  const flatFp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const flatSummary = buildSheetPackSummary({ fp: flatFp, market: "SG" });
  assert.equal(flatSummary.sheetCount, 6);
});

test("Stage B-2.4: Level-aware AI agent tools (get_floorplan, place_item, place_items, auto_furnish, add_cabinet, add_level_staircase)", async () => {
  // Verify TOOL_DEFS exposes auto_furnish and level_index on placement & cabinet tools
  const toolByName = new Map(TOOL_DEFS.map((t) => [t.function.name, t]));
  assert.ok(toolByName.has("auto_furnish"), "auto_furnish must be registered in TOOL_DEFS");
  for (const name of ["place_item", "place_items", "auto_furnish", "add_cabinet"]) {
    const props = (toolByName.get(name)!.function.parameters as { properties?: Record<string, unknown> }).properties ?? {};
    assert.ok("level_index" in props, `${name} must declare level_index parameter`);
    assert.ok("floor_label" in props, `${name} must declare floor_label parameter`);
  }

  // Start with Japanese 3F Ikkodate (cleared of placements/cabinets on 2F so we test fresh AI placement)
  const jp = makeVillaDesign("villa-jp-ikkodate-3f", "villa_ai_jp");
  jp.placements = jp.placements.filter((p) => (p.levelIndex ?? 0) !== 1);
  jp.cabinets = { ...jp.cabinets!, items: jp.cabinets!.items.filter((c) => (c.levelIndex ?? 0) !== 1) };
  const ctx = { design: jp, zhihuCalls: 0 };

  // 1. get_floorplan reports all levels (1F/2F/3F), building_type, voids, stairs & per-level rooms
  const fpRes = await runTool("get_floorplan", {}, ctx);
  assert.equal(fpRes.ok, true);
  const fpData = fpRes.data as {
    building_type: string;
    active_level_index: number;
    levels: Array<{ level_index: number; floor_code: string; rooms: Array<{ room_id: string }> }>;
    stairs: unknown[];
    voids: unknown[];
  };
  assert.equal(fpData.building_type, "ikkodate");
  assert.equal(fpData.levels.length, 3);
  assert.deepEqual(fpData.levels.map((l) => l.floor_code), ["1F", "2F", "3F"]);
  assert.ok(fpData.stairs.length >= 2);
  assert.ok(fpData.voids.length >= 1);

  // 2. place_item on 2F Washitsu using floor_label: "2F" lands strictly on levelIndex 1 with zero clipping!
  const washitsu = jp.levels!.levels.find((l) => l.levelIndex === 1)!.rooms!.find((r) => r.kind === "washitsu")!;
  const placeRes = await runTool(
    "place_item",
    { item_id: "TBL-LOW-FOLD", room_id: washitsu.id, floor_label: "2F" },
    ctx,
  );
  assert.equal(placeRes.ok, true, `Expected 2F washitsu placement to succeed: ${JSON.stringify(placeRes.data)}`);
  const placedData = placeRes.data as { uid: string; level_index: number; floor_code: string };
  assert.equal(placedData.level_index, 1);
  assert.equal(placedData.floor_code, "2F");
  const savedP = jp.placements.find((p) => p.uid === placedData.uid)!;
  assert.equal(savedP.levelIndex, 1);
  const f2Fp = resolveLevelFloorplan(buildInitialVillaDesign("villa-jp-ikkodate-3f")!.floorplan, jp.levels, 1);
  assert.equal(validate(f2Fp, jp.placements.filter((q) => q.uid !== savedP.uid), savedP, { cabinets: jp.cabinets, levels: jp.levels, levelIndex: 1 }).ok, true);

  // 3. place_items with level_index: 1 places cushions near the 2F low table
  const batchRes = await runTool(
    "place_items",
    {
      level_index: 1,
      items: [{ item_id: "CUS-FLR", room_id: washitsu.id, qty: 2, near_uid: savedP.uid }],
    },
    ctx,
  );
  assert.equal(batchRes.ok, true);
  assert.ok(jp.placements.filter((p) => p.levelIndex === 1 && p.itemId === "CUS-FLR").length === 2);

  // 4. add_cabinet with level_index: 1 in 2F master bedroom lands strictly on 2F without stripping 1F/3F cabinet roomIds!
  const f2Master = jp.levels!.levels.find((l) => l.levelIndex === 1)!.rooms!.find((r) => r.kind === "bedroom")!;
  const prevCabCount = jp.cabinets!.items.length;
  const cabRes = await runTool(
    "add_cabinet",
    { kind: "wardrobe", room_id: f2Master.id, level_index: 1, width_mm: 1800, name: "2F 主卧衣柜" },
    ctx,
  );
  assert.equal(cabRes.ok, true, `add_cabinet on 2F failed: ${JSON.stringify(cabRes.data)}`);
  const cabData = cabRes.data as { cabinet_id: string; level_index: number; floor_code: string; room_id: string };
  assert.equal(cabData.level_index, 1);
  assert.equal(cabData.floor_code, "2F");
  assert.equal(cabData.room_id, f2Master.id);
  assert.equal(jp.cabinets!.items.length, prevCabCount + 1);
  const addedCab = jp.cabinets!.items.find((c) => c.id === cabData.cabinet_id)!;
  assert.equal(addedCab.levelIndex, 1);
  assert.ok(addedCab.worldPos, "2F cabinet must compute collision-free wall worldPos");
  // Existing 1F/3F cabinets retained their roomIds
  assert.ok(jp.cabinets!.items.some((c) => (c.levelIndex ?? 0) === 0 && Boolean(c.roomId)));

  // 5. auto_furnish with floor_label: "2F" populates remaining 2F rooms with zero clipping
  const furnishRes = await runTool("auto_furnish", { floor_label: "2F" }, ctx);
  assert.equal(furnishRes.ok, true);
  const furnishData = furnishRes.data as { level_index: number; placed_count: number };
  assert.equal(furnishData.level_index, 1);
  assert.ok(furnishData.placed_count >= 1);

  // 6. add_level_staircase supports spiral stair on 2F (level_index: 1), toggling double-height void, switching roof style & viewMode!
  const stairRes = await runTool(
    "add_level_staircase",
    {
      level_index: 1,
      stair_kind: "spiral",
      material: "glass_steel",
      width_m: 0.95,
      double_height_void: true,
      roof_style: "terrace",
      view_mode: "exploded",
    },
    ctx,
  );
  assert.equal(stairRes.ok, true, `add_level_staircase failed: ${JSON.stringify(stairRes.data)}`);
  const stairData = stairRes.data as {
    level_index: number;
    floor_code: string;
    view_mode: string;
    roof: { style: string };
    voids: Array<{ kind: string }>;
    stair: { kind: string; material: string };
  };
  assert.equal(stairData.level_index, 1);
  assert.equal(stairData.floor_code, "2F");
  assert.equal(stairData.stair.kind, "spiral");
  assert.equal(stairData.stair.material, "glass_steel");
  assert.equal(stairData.roof.style, "terrace");
  assert.equal(stairData.view_mode, "exploded");
  assert.ok(stairData.voids.some((v) => v.kind === "atrium"), "Double-height atrium void must be added");
  assert.equal(jp.levels!.levels.find((l) => l.levelIndex === 1)!.stairSpec!.kind, "spiral");
  assert.equal(jp.levels!.roof!.style, "terrace");
  assert.equal(jp.levels!.viewMode, "exploded");

  // 7. Reject placing a cabinet inside a double-height void room
  const sg = makeVillaDesign("villa-sg-gba-townhouse-3f", "villa_void_guard");
  const sgVoidRoom = sg.levels!.levels.find((l) => l.levelIndex === 1)!.rooms!.find((r) => r.kind === "void")!;
  const badCab = await runTool(
    "add_cabinet",
    { kind: "wardrobe", room_id: sgVoidRoom.id, level_index: 1 },
    { design: sg, zhihuCalls: 0 },
  );
  assert.equal(badCab.ok, false, "Must refuse placing a cabinet inside a double-height void");

  // 8. get_budget tool exposes level_breakdown & container_recommendation on multi-story homes
  const budRes = await runTool("get_budget", {}, ctx);
  assert.equal(budRes.ok, true);
  const budData = budRes.data as { level_breakdown?: unknown[]; container_recommendation?: { mode: string } };
  assert.equal(budData.level_breakdown?.length, 3);
  assert.ok(budData.container_recommendation?.mode);
});
