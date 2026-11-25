// Stage 3 unit tests: Parametric custom cabinet decomposition, 2D sheet cutlist optimizer (MaxRects + Guillotine),
// grain-direction lock, transparent anti-pitfall costing, DXF (verified with dxf-parser) / CSV / glTF 2.0 exports,
// agent tools, floorplanRevision room-ref reset, and RFQ / budget integration.
// Run: npx tsx --test scripts/cabinet.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import DxfParser from "dxf-parser";
import { computeBudget, report } from "../src/lib/home/budget";
import {
  CABINET_KINDS,
  CABINET_PRESETS,
  buildCabinetBom,
  createCabinetFromPreset,
  decomposeCabinet,
  detachCabinetRoomRefs,
  exportCabinetBomToCsv,
  exportCabinetsToGltf,
  exportCutlistToDxf,
  mergeCabinetSettings,
  optimizeCutlist,
  suggestCabinetsForFloorplan,
  type CabinetSpec,
  type PanelPart,
} from "../src/lib/home/cabinet";
import { runCabinetTool } from "../src/lib/home/cabinet/agentTools";
import { TOOL_DEFS, runTool } from "../src/lib/agent/tools";
import { applyConversationPlan } from "../src/lib/home/conversation";
import { designFloorplan, listFloorplans } from "../src/lib/home/floorplan";
import { buildRfqs, CABINET_FACTORY_NAME, rfqFromSnapshot, snapshotRfq } from "../src/lib/home/rfq";
import type { Design } from "../src/lib/home/types";

test("parametric panel decomposition covers all 6 cabinet kinds with valid clearances & 3D meshes", () => {
  for (const kind of CABINET_KINDS) {
    const preset = CABINET_PRESETS.find((p) => p.kind === kind)!;
    assert.ok(preset, `preset exists for ${kind}`);
    const spec = createCabinetFromPreset(preset.id, { id: `test-${kind}` });
    const dec = decomposeCabinet(spec);

    assert.ok(dec.panels.length >= 4, `${kind} produces panels`);
    assert.ok(dec.hardware.length >= 2, `${kind} produces hardware`);
    assert.ok(dec.meshes.length >= 4, `${kind} produces 3D box meshes`);
    assert.ok(dec.projectionAreaM2 > 0, `${kind} projection area > 0`);
    assert.ok(dec.expandedPanelAreaM2 > dec.projectionAreaM2, `${kind} expanded area > projection area`);
    assert.ok(dec.edgeBandingM > 0, `${kind} edge banding > 0`);

    // Back panel sections should never exceed 1200mm width so they fit standard 1220mm boards
    for (const back of dec.panels.filter((p) => p.role === "back")) {
      assert.ok(back.widthMm <= 1200, `${kind} back section ${back.widthMm}mm fits 1220mm sheet`);
      assert.equal(back.thicknessMm, spec.backThicknessMm);
    }

    // Kitchen base uses front/rear top stretchers instead of solid top panel
    if (kind === "kitchen_base") {
      assert.ok(dec.panels.some((p) => p.role === "top_stretcher"), "kitchen_base uses top stretchers");
      assert.ok(dec.hardware.some((h) => h.kind === "adjustable_foot"), "kitchen_base has adjustable feet");
    }
    // Kitchen wall has zero toe-kick and no floor anti-tip brackets
    if (kind === "kitchen_wall") {
      assert.ok(!dec.panels.some((p) => p.role === "toe_kick"), "kitchen_wall has no toe-kick");
    }
    // Every 3D mesh has strictly positive dimensions
    for (const m of dec.meshes) {
      assert.ok(m.sx > 0 && m.sy > 0 && m.sz > 0, `${kind} mesh ${m.id} has positive extents`);
    }
  }
});

test("hardware BOM & edge banding accurately reflect drawers, door heights, rods, and sliding tracks", () => {
  const master = createCabinetFromPreset("wardrobe_master_2400", { id: "w-master", heightMm: 2400 });
  const dec = decomposeCabinet(master);
  const hw = (kind: string) => dec.hardware.find((h) => h.kind === kind)?.qty ?? 0;

  assert.equal(hw("drawer_slide_pair"), 3, "3 drawers -> 3 slide pairs");
  assert.equal(hw("hanging_rod"), 3, "1 long + 2 double -> 3 hanging rods");
  assert.ok(hw("hinge_soft_close") >= 20, "tall 2400mm hinged doors use 5 hinges per leaf");
  assert.ok(hw("shelf_pin") >= 20, "4 shelf pins per shelf");
  assert.ok(hw("cam_connector") >= 16, "structural cam connectors included");
  assert.ok(hw("anti_tip_bracket") >= 2, "tall wardrobe includes anti-tip brackets");

  // Sliding wardrobe replaces hinges with sliding track set
  const sliding = createCabinetFromPreset("wardrobe_sliding_2000", { id: "w-slide" });
  const slideDec = decomposeCabinet(sliding);
  assert.equal(slideDec.hardware.find((h) => h.kind === "hinge_soft_close"), undefined);
  assert.equal(slideDec.hardware.find((h) => h.kind === "sliding_track_set")?.qty, 1);
});

test("2D cutlist optimizer: zero overlaps, kerf respected, utilization & reusable offcuts reported", () => {
  const specs: CabinetSpec[] = [
    createCabinetFromPreset("wardrobe_master_2400", { id: "c1" }),
    createCabinetFromPreset("kitchen_base_2400", { id: "c2" }),
  ];
  const bom = buildCabinetBom({ items: specs, boardFormatId: "std_1220x2440", kerfMm: 3, minOffcutMm: 150 }, "SG");
  const layout = bom.layout;

  assert.equal(layout.unplacedPartIds.length, 0, "all standard panels fit onto 1220x2440 sheets");
  assert.ok(layout.totalSheets >= 3, "needs multiple sheets across carcass/door/back groups");
  assert.ok(layout.overallUtilizationPct > 40 && layout.overallUtilizationPct <= 100, `util=${layout.overallUtilizationPct}%`);
  assert.ok(layout.reusableOffcutCount > 0 && layout.reusableOffcutAreaM2 > 0, "reusable offcuts tracked");

  // Verify zero overlaps and bounds within trimmed usable sheet area on every sheet
  const trim = layout.boardFormat.trimMm;
  for (const sh of layout.sheets) {
    for (let i = 0; i < sh.placements.length; i++) {
      const a = sh.placements[i];
      assert.ok(a.xMm >= trim && a.yMm >= trim, "within left/bottom trim");
      assert.ok(a.xMm + a.widthMm <= sh.boardWidthMm - trim, "within right trim");
      assert.ok(a.yMm + a.lengthMm <= sh.boardLengthMm - trim, "within top trim");
      for (let j = i + 1; j < sh.placements.length; j++) {
        const b = sh.placements[j];
        const overlap =
          a.xMm < b.xMm + b.widthMm + layout.kerfMm &&
          a.xMm + a.widthMm + layout.kerfMm > b.xMm &&
          a.yMm < b.yMm + b.lengthMm + layout.kerfMm &&
          a.yMm + a.lengthMm + layout.kerfMm > b.yMm;
        assert.equal(overlap, false, `sheet ${sh.sheetIndex} parts ${a.partId} and ${b.partId} do not overlap (incl. kerf)`);
      }
    }
  }
});

test("2D cutlist optimizer strictly enforces grain-direction lock vs free rotation", () => {
  // Panel of width 1400mm x length 600mm on a 1220x2440 sheet:
  // - With grainLock = true: cannot rotate -> must be UNPLACED (1400 > 1200 usable width)
  // - With grainLock = false: rotates 90 deg to 600x1400 -> PLACED with rotated = true!
  const makePart = (grainLock: boolean): PanelPart => ({
    id: grainLock ? "locked-1" : "free-1",
    cabinetId: "c-grain",
    role: "door",
    label: { en: "Wide panel", "zh-Hans": "宽板", "zh-Hant": "闊板", ja: "幅広板" },
    widthMm: 1400,
    lengthMm: 600,
    thicknessMm: 18,
    materialGroup: "door",
    material: "enf_particle",
    color: "#f0ece4",
    grainLock,
    edgeBandEdges: { top: true, bottom: true, left: true, right: true },
    edgeBandMm: 4000,
    edgeBandThicknessMm: 2,
    qty: 1,
    areaM2: 0.84,
  });

  const lockedLayout = optimizeCutlist([makePart(true)], { boardFormatId: "std_1220x2440", kerfMm: 3 });
  assert.deepEqual(lockedLayout.unplacedPartIds, ["locked-1"], "grain-locked wide panel refuses illegal 90 deg rotation");

  const freeLayout = optimizeCutlist([makePart(false)], { boardFormatId: "std_1220x2440", kerfMm: 3 });
  assert.equal(freeLayout.unplacedPartIds.length, 0, "grain-free panel rotates cleanly to fit");
  assert.equal(freeLayout.sheets[0].placements[0].rotated, true);
  assert.equal(freeLayout.sheets[0].placements[0].widthMm, 600);
  assert.equal(freeLayout.sheets[0].placements[0].lengthMm, 1400);

  // Also ensure locked vertical wardrobe doors NEVER rotate even when mixed with many parts
  const wardrobe = createCabinetFromPreset("wardrobe_master_2400", { id: "w-grain", grainDirection: "vertical" });
  const wBom = buildCabinetBom({ items: [wardrobe], boardFormatId: "std_1220x2440" }, "SG");
  for (const sh of wBom.layout.sheets) {
    for (const p of sh.placements) {
      if (p.grainLock) {
        assert.equal(p.rotated, false, `grain-locked part ${p.partId} must never rotate`);
      }
    }
  }
});

test("transparent anti-pitfall costing compares projection vs expanded vs factory direct and flags traps", () => {
  // Deliberately configure 5mm thin back + particle board kitchen in humid SG to trigger anti-pitfall alerts
  const wardrobe = createCabinetFromPreset("wardrobe_master_2400", { id: "c1", backThicknessMm: 5 });
  const kitchen = createCabinetFromPreset("kitchen_base_2400", { id: "c2", material: "enf_particle" });
  const bom = buildCabinetBom({ items: [wardrobe, kitchen], boardFormatId: "std_1220x2440" }, "SG");

  assert.ok(bom.cost.projectionAreaM2 > 0);
  assert.ok(bom.cost.expandedRatio >= 3.0, `expandedRatio=${bom.cost.expandedRatio}`);
  assert.ok(bom.cost.factoryDirectCny > 0);
  assert.ok(bom.cost.projectionQuoteCny > bom.cost.factoryDirectCny, "showroom projection quote exceeds factory direct");
  assert.ok(bom.cost.expandedQuoteCny > bom.cost.factoryDirectCny, "showroom expanded quote exceeds factory direct");
  assert.ok(bom.cost.factoryLandedLocal > 0 && bom.cost.localRetailLowLocal > 0);
  assert.ok(bom.flatPackCbm > 0 && bom.flatPackWeightKg > 50);

  const alertsEn = bom.cost.pitfallAlerts.map((a) => a.en).join("\n");
  assert.match(alertsEn, /Thin \(<9mm\) back panel/);
  assert.match(alertsEn, /Expanded-to-projection ratio/);
  assert.match(alertsEn, /drawers/);
  assert.match(alertsEn, /Humid climate/);
});

test("DXF cut-sheet export parses cleanly with dxf-parser; CSV BOM and glTF 2.0 JSON are valid", () => {
  const wardrobe = createCabinetFromPreset("wardrobe_master_2400", { id: "w1" });
  const bom = buildCabinetBom({ items: [wardrobe], boardFormatId: "std_1220x2440" }, "SG");

  // 1. DXF parsed by dxf-parser
  const dxfText = exportCutlistToDxf(bom.layout, { title: "Master Wardrobe Cutlist" });
  const parsed = new DxfParser().parseSync(dxfText);
  assert.ok(parsed, "dxf-parser parsed output");
  assert.equal(Number(parsed.header?.$INSUNITS), 4, "DXF units are millimetres ($INSUNITS=4)");
  const sheetPolys = parsed.entities.filter((e) => e.type === "LWPOLYLINE" && e.layer === "C-SHEET");
  const partPolys = parsed.entities.filter((e) => e.type === "LWPOLYLINE" && e.layer === "C-PART");
  assert.equal(sheetPolys.length, bom.layout.totalSheets, "one C-SHEET outline per sheet");
  assert.equal(partPolys.length, bom.layout.totalPartsPlaced, "one C-PART outline per nested panel");

  // 2. CSV BOM
  const csv = exportCabinetBomToCsv(bom, "zh-Hans");
  assert.match(csv, /# SECTION: PANEL CUTLIST/);
  assert.match(csv, /# SECTION: HARDWARE BOM/);
  assert.match(csv, /# SECTION: SUMMARY/);
  assert.match(csv, /Total Sheets,/);

  // 3. Minimal valid glTF 2.0 JSON
  const gltf = exportCabinetsToGltf(bom.decompositions);
  assert.equal(gltf.asset.version, "2.0");
  assert.equal(gltf.scenes.length, 1);
  assert.equal(gltf.scenes[0].nodes.length, 1);
  assert.ok(gltf.nodes.length > 5 && gltf.meshes.length >= 2 && gltf.materials.length >= 2);
  assert.equal(gltf.buffers.length, 1);
  assert.ok(gltf.buffers[0].uri.startsWith("data:application/octet-stream;base64,"));
  const decoded = Buffer.from(gltf.buffers[0].uri.split(",")[1], "base64");
  assert.equal(decoded.byteLength, gltf.buffers[0].byteLength, "embedded base64 buffer length matches header");
  assert.equal(decoded.byteLength % 4, 0, "glTF binary buffer is 4-byte aligned");
});

test("agent tools, floorplanRevision room-ref reset, and RFQ / budget integration work end-to-end", () => {
  const baseDesign: Design = {
    id: "cabtest01",
    createdAt: 0,
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    placements: [{ uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 1, z: 1, rot: 0 }],
    messages: [],
    notes: [],
  };

  // Baseline without cabinets stays identical
  const baseBudget = computeBudget(baseDesign.placements, baseDesign.market);
  const baseRfqs = buildRfqs(baseDesign);
  assert.ok(!baseRfqs.some((r) => r.factory === CABINET_FACTORY_NAME));

  // Run auto_cabinets agent tool
  const autoRes = runCabinetTool("auto_cabinets", { reset: true }, { design: baseDesign });
  assert.equal(autoRes.ok, true);
  assert.equal(autoRes.artifact?.kind, "cabinets");
  assert.ok((baseDesign.cabinets?.items.length ?? 0) >= 3, "auto_cabinets generated room-linked cabinets");
  const autoData = autoRes.data as {
    currency: string;
    currency_note: string;
    showroom_projection_cny: number;
    showroom_projection_local: number;
    showroom_expanded_cny: number;
    showroom_expanded_local: number;
    local_retail_range_local: [number, number];
  };
  const sgBomAfterAuto = buildCabinetBom(baseDesign.cabinets!, "SG");
  assert.equal(autoData.currency, "SGD");
  assert.match(autoData.currency_note, /All \*_local fields are in SGD/);
  assert.equal(autoData.showroom_projection_local, Math.round(autoData.showroom_projection_cny * sgBomAfterAuto.cost.perCny * 100) / 100);
  assert.equal(autoData.showroom_expanded_local, Math.round(autoData.showroom_expanded_cny * sgBomAfterAuto.cost.perCny * 100) / 100);
  assert.ok(autoData.showroom_projection_local < autoData.local_retail_range_local[1], "showroom projection local must not exceed local retail due to CNY/SGD mix-up");

  // Add an extra entryway shoe cabinet via add_cabinet
  const addRes = runCabinetTool(
    "add_cabinet",
    { preset_id: "entryway_shoe_1400", width_mm: 1500, hardware_tier: "mid_hettich" },
    { design: baseDesign },
  );
  assert.equal(addRes.ok, true);
  const addData = addRes.data as {
    currency: string;
    currency_note: string;
    showroom_projection_cny: number;
    showroom_projection_local: number;
    showroom_expanded_cny: number;
    showroom_expanded_local: number;
    local_retail_range_local: [number, number];
  };
  const sgBomAfterAdd = buildCabinetBom(baseDesign.cabinets!, "SG");
  assert.equal(addData.currency, "SGD");
  assert.match(addData.currency_note, /Never report \*_cny figures with the local currency label/);
  assert.equal(addData.showroom_projection_local, Math.round(addData.showroom_projection_cny * sgBomAfterAdd.cost.perCny * 100) / 100);
  assert.equal(addData.showroom_expanded_local, Math.round(addData.showroom_expanded_cny * sgBomAfterAdd.cost.perCny * 100) / 100);
  assert.ok(addData.showroom_expanded_local < addData.local_retail_range_local[1], "showroom expanded local stays below SG local retail upper bound");

  // Inspect BOM via get_cabinet_bom
  const bomRes = runCabinetTool("get_cabinet_bom", {}, { design: baseDesign });
  assert.equal(bomRes.ok, true);
  const bomData = bomRes.data as {
    cost: {
      currency: string;
      currency_note: string;
      factory_landed_local: number;
      showroom_projection_cny: number;
      showroom_projection_local: number;
      showroom_expanded_cny: number;
      showroom_expanded_local: number;
      local_retail_range_local: [number, number];
    };
  };
  assert.equal(bomData.cost.currency, "SGD");
  assert.match(bomData.cost.currency_note, /All \*_local fields are in SGD; all \*_cny fields are in CNY/);
  assert.equal(
    bomData.cost.showroom_projection_local,
    Math.round(bomData.cost.showroom_projection_cny * sgBomAfterAdd.cost.perCny * 100) / 100,
  );
  assert.equal(
    bomData.cost.showroom_expanded_local,
    Math.round(bomData.cost.showroom_expanded_cny * sgBomAfterAdd.cost.perCny * 100) / 100,
  );
  assert.ok(
    bomData.cost.showroom_projection_local < bomData.cost.local_retail_range_local[1] &&
      bomData.cost.showroom_expanded_local < bomData.cost.local_retail_range_local[1],
    "converted showroom local quotes stay consistent with SG local retail range",
  );

  // RFQ integration: appends GBA/Foshan custom cabinet factory RFQ with board/edge/hardware/CBM details
  const rfqs = buildRfqs(baseDesign);
  const cabRfq = rfqs.find((r) => r.factory === CABINET_FACTORY_NAME);
  assert.ok(cabRfq, "custom cabinet factory RFQ added");
  assert.equal(cabRfq.lines.length, baseDesign.cabinets!.items.length);
  assert.match(cabRfq.text, /板材开料/);
  assert.match(cabRfq.text, /PUR 封边/);
  assert.match(cabRfq.text, /五金明细/);
  assert.match(cabRfq.text, /平板出口包装/);

  // Snapshot roundtrip for custom cabinet RFQ
  const snap = snapshotRfq(cabRfq, baseDesign.market);
  const restored = rfqFromSnapshot(snap);
  assert.equal(restored.lines.length, cabRfq.lines.length);

  // Budget integration: custom cabinets contribute goods, CBM, assembly, and landed cost
  const withCabBudget = report(baseDesign).budget;
  assert.ok(withCabBudget.goodsCny > baseBudget.goodsCny, "cabinet factory cost added to budget");
  assert.ok(withCabBudget.cbm > baseBudget.cbm, "flat-pack cabinet CBM added to shipping volume");
  assert.ok(withCabBudget.lines.some((l) => l.itemId.startsWith("CAB-CUSTOM-")), "cabinet budget lines present");

  // Switching floorplan bumps floorplanRevision and cleanly detaches room-linked cabinet refs
  const otherPlan = listFloorplans().find((p) => p.id !== baseDesign.floorplanId)!;
  const fullOther = designFloorplan({ ...baseDesign, floorplanId: otherPlan.id });
  assert.ok(baseDesign.cabinets!.items.some((c) => c.roomId), "had room-linked cabinets before switch");
  applyConversationPlan(baseDesign, fullOther, false);
  assert.ok(baseDesign.cabinets!.items.length > 0, "cabinet specs preserved on floorplan switch");
  assert.ok(baseDesign.cabinets!.items.every((c) => c.roomId === undefined && c.worldPos === undefined), "stale roomId & worldPos detached");

  // Sanitization check
  const sanitized = mergeCabinetSettings(undefined, {
    items: [{ id: "bad room", kind: "wardrobe", roomId: "nonexistent", widthMm: 99999, carcassColor: "not-hex" }],
  }, fullOther);
  assert.equal(sanitized.items[0].widthMm, 6000);
  assert.equal(sanitized.items[0].roomId, undefined);
  assert.match(sanitized.items[0].carcassColor, /^#[0-9a-f]{6}$/);

  // Explicit helper check
  const detached = detachCabinetRoomRefs(suggestCabinetsForFloorplan(fullOther));
  assert.ok(detached?.items.every((c) => !c.roomId && !c.worldPos));
});

test("Stage 3 agent hooks are wired into src/lib/agent/tools.ts (TOOL_DEFS, runTool & show_result)", async () => {
  const names = new Set(TOOL_DEFS.map((t) => t.function.name));
  assert.ok(names.has("add_cabinet"), "TOOL_DEFS includes add_cabinet");
  assert.ok(names.has("auto_cabinets"), "TOOL_DEFS includes auto_cabinets");
  assert.ok(names.has("get_cabinet_bom"), "TOOL_DEFS includes get_cabinet_bom");

  const d: Design = {
    id: "cabwire01",
    createdAt: 0,
    market: "SG",
    lang: "en",
    floorplanId: "sg-hdb-4rm",
    placements: [],
    messages: [],
    notes: [],
  };
  const ctx = { design: d, zhihuCalls: 0 };

  const auto = await runTool("auto_cabinets", { reset: true }, ctx);
  assert.equal(auto.ok, true);
  assert.equal(auto.artifact?.kind, "cabinets");
  assert.ok((d.cabinets?.items.length ?? 0) >= 3);

  const added = await runTool("add_cabinet", { preset_id: "kitchen_base_2400", width_mm: 2200 }, ctx);
  assert.equal(added.ok, true);

  const bom = await runTool("get_cabinet_bom", {}, ctx);
  assert.equal(bom.ok, true);

  const shown = await runTool("show_result", { kind: "cabinets" }, ctx);
  assert.equal(shown.ok, true);
  assert.equal(shown.artifact?.kind, "cabinets");
});
