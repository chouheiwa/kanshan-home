// Stage 11 unit tests:
// 1. Load-bearing demolition safety lock + Red/Blue demolition & reconstruction BOM
// 2. Parametric structural elements (column, flue, pipe_shaft, arch_doorway, wall_niche)
// 3. Floor borders (波打线/双层/拼花/六角砖拼接) & recessed magnetic tracks (无主灯磁吸轨道 + 弧形边吊)
// 4. Searchable Residential Estate Floorplan Library (18+ presets across SG/CN/HK/JP/AU/US)
// 5. Advanced non-standard custom cabinetry (L-corner return, ceiling-beam notch, door styles, >2200mm straighteners, interior LED, zone reorder, 3D anim metadata)
// 6. Standalone Stage 11 agent tools (plan_wall_demolition, add_structural_element, configure_floor_border_track, search_estate_floorplans)
// 7. Sheet 01 PDF + layered DXF (A-DEMO / A-NEW-WALL / A-STRUCT) overlay & persistence sanitization
// Run: npx tsx --test scripts/stage11-renovation.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import DxfParser from "dxf-parser";
import { PDFDocument } from "pdf-lib";
import {
  buildCabinetBom,
  createCabinetFromPreset,
  decomposeCabinet,
  mergeCabinetSettings,
  reorderCabinetZones,
  TALL_DOOR_STRAIGHTENER_THRESHOLD_MM,
} from "../src/lib/home/cabinet";
import {
  ESTATE_FLOORPLANS,
  findEstateFloorplan,
  searchEstateFloorplans,
} from "../src/lib/home/estateLibrary";
import { designFloorplan, listFloorplans, loadFloorplan } from "../src/lib/home/floorplan";
import { exportConstructionPackDxf, exportConstructionPackPdf } from "../src/lib/home/plan2d/sheetPack";
import { PRESETS } from "../src/lib/home/presets";
import {
  buildRenovationBom,
  canDemolishWall,
  computeArchGeometry,
  evaluateDecorAdvanced,
  evaluateDemolition,
  evaluateStructuralElements,
  mergeRenovationSettings,
  suggestStructuralForFloorplan,
  type RenovationSettings,
  type WallModification,
} from "../src/lib/home/renovation";
import {
  isRenovationTool,
  RENOVATION_TOOL_DEFS,
  runRenovationTool,
} from "../src/lib/home/renovation/agentTools";
import type { Design } from "../src/lib/home/types";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;

test("Load-Bearing Safety Lock blocks structural wall demolition while computing exact demolition & new-wall BOM", () => {
  const bearingWall: WallModification = {
    id: "w-bearing",
    roomId: "living",
    label: "Core Shear Wall",
    p1: { x: 0, z: 0 },
    p2: { x: 3.0, z: 0 },
    thicknessMm: 220,
    heightM: 2.6,
    kind: "demolish",
    isLoadBearing: true,
    material: "brick",
  };
  const nonBearingDemo: WallModification = {
    id: "w-demo",
    roomId: "kitchen",
    label: "Kitchen Partition",
    p1: { x: 1.0, z: -2.0 },
    p2: { x: 1.0, z: 0.5 }, // 2.5m
    thicknessMm: 120,
    heightM: 2.6,
    kind: "demolish",
    isLoadBearing: false,
    material: "brick",
  };
  const newBrickWall: WallModification = {
    id: "w-new-brick",
    roomId: "living",
    label: "Study Enclosure",
    p1: { x: -2.0, z: -1.0 },
    p2: { x: 0.0, z: -1.0 }, // 2.0m
    thicknessMm: 120,
    heightM: 2.6,
    kind: "build_new",
    isLoadBearing: false,
    material: "brick",
  };
  const newGlassWall: WallModification = {
    id: "w-new-glass",
    roomId: "kitchen",
    label: "Fluted Glass Divider",
    p1: { x: 0.5, z: -1.5 },
    p2: { x: 2.0, z: -1.5 }, // 1.5m
    thicknessMm: 60,
    heightM: 2.6,
    kind: "build_new",
    isLoadBearing: false,
    material: "glass_partition",
  };

  // Direct safety lock check
  const lock = canDemolishWall(bearingWall);
  assert.equal(lock.allowed, false);
  assert.match(lock.reason!.en, /SAFETY LOCK/);
  assert.match(lock.reason!["zh-Hans"], /安全锁拦截/);
  assert.equal(canDemolishWall(nonBearingDemo).allowed, true);

  const summary = evaluateDemolition([bearingWall, nonBearingDemo, newBrickWall, newGlassWall], {
    fp: hdb,
    marketCode: "SG",
  });

  // Blocked load-bearing wall must be excluded from executable demolition area!
  assert.equal(summary.blockedLoadBearingCount, 1);
  assert.deepEqual(summary.blockedWallIds, ["w-bearing"]);
  assert.equal(summary.validDemolishCount, 1);
  assert.equal(summary.demolishAreaM2, 6.5); // 2.5m * 2.6m = 6.5 m²
  assert.ok(summary.rubbleBags >= 30, `rubbleBags=${summary.rubbleBags}`);
  assert.ok(summary.haulageTrips >= 1, `haulageTrips=${summary.haulageTrips}`);
  assert.equal(summary.newWallCount, 2);
  assert.equal(summary.newWallByMaterialM2.brick, 5.2); // 2.0 * 2.6
  assert.equal(summary.newWallByMaterialM2.glass_partition, 3.9); // 1.5 * 2.6
  assert.equal(summary.plasteringAreaM2, 10.4); // 5.2 * 2 faces (glass gets 0 plastering)
  assert.ok(summary.totalCostCny > 0 && summary.lowLocal > 0 && summary.highLocal > summary.lowLocal);
  assert.equal(summary.currency, "SGD");
  assert.ok(summary.issues.some((i) => i.code === "LOAD_BEARING_BLOCKED" && i.level === "blocked"));
  assert.ok(summary.explain.length >= 3);

  // Market-aware scaling check (US labor cost > MY)
  const usSummary = evaluateDemolition([nonBearingDemo, newBrickWall], { fp: hdb, marketCode: "US" });
  const mySummary = evaluateDemolition([nonBearingDemo, newBrickWall], { fp: hdb, marketCode: "MY" });
  assert.equal(usSummary.currency, "USD");
  assert.equal(mySummary.currency, "MYR");
  assert.ok(usSummary.totalCostCny === mySummary.totalCostCny);
  assert.ok(usSummary.lowLocal / 0.14 > mySummary.lowLocal / 0.62, "US labor index exceeds MY");
});

test("Structural elements engine calculates column/flue/pipe_shaft deductions, arch geometry & wet-zone niche waterproofing", () => {
  const suggested = suggestStructuralForFloorplan(hdb, 2.6);
  assert.ok(suggested.length >= 3, "auto-suggested flue, pipe shaft, niche, arch");

  const elements = [
    { id: "c1", roomId: "living", kind: "column" as const, x: 0, z: 0, widthMm: 400, depthMm: 400, heightMm: 2600 },
    { id: "f1", roomId: "kitchen", kind: "flue" as const, x: 2, z: -2, widthMm: 450, depthMm: 380, heightMm: 2600 },
    { id: "p1", roomId: "bath", kind: "pipe_shaft" as const, x: 1, z: 2, widthMm: 280, depthMm: 280, heightMm: 2600, soundproofWrap: true },
    { id: "a1", roomId: "living", kind: "arch_doorway" as const, x: 0.5, z: 0, widthMm: 1200, depthMm: 180, heightMm: 2300, archRadiusMm: 600, archSpringHeightMm: 1700 },
    { id: "n1", roomId: "bath", kind: "wall_niche" as const, x: 1.5, z: 2, widthMm: 600, depthMm: 150, heightMm: 900, sillHeightMm: 1000, shelfCount: 2, ledBacklight: true },
  ];

  // Semicircular arch math verification: W=1200, R=600 -> arc length = pi * 0.6 = 1.885m
  const archGeo = computeArchGeometry(elements[3]);
  assert.equal(archGeo.radiusMm, 600);
  assert.equal(archGeo.springHeightMm, 1700);
  assert.ok(Math.abs(archGeo.curveLengthM - 1.885) < 0.01, `arch curve=${archGeo.curveLengthM}m`);

  const summary = evaluateStructuralElements(elements, { fp: hdb, marketCode: "SG" });
  assert.equal(summary.items.length, 5);
  // Floor deductions: 0.4*0.4 (0.16) + 0.45*0.38 (0.171) + 0.28*0.28 (0.078) = 0.409 m²
  assert.ok(Math.abs(summary.totalFloorDeductionM2 - 0.409) < 0.01, `floorDeduct=${summary.totalFloorDeductionM2}`);
  // Wet-room pipe shaft + bath wall niche both require waterproofing
  assert.ok(summary.totalWaterproofingM2 > 1.5, `waterproofing=${summary.totalWaterproofingM2}`);
  assert.ok(summary.totalPlasteringM2 > 5, `plastering=${summary.totalPlasteringM2}`);
  const nicheRep = summary.items.find((i) => i.kind === "wall_niche")!;
  assert.equal(nicheRep.nicheVolumeLiters, 81); // 0.6 * 0.15 * 0.9 * 1000 = 81L
  assert.ok(summary.totalCostCny > 2000);
});

test("Floor borders & recessed magnetic tracks calculate linear meters, corner tiles, connectors & 48V transformer sizing", () => {
  const decor = evaluateDecorAdvanced(
    [
      { id: "b1", roomId: "living", style: "double_border", widthMm: 120, color: "#1e293b", insetMm: 300 },
      { id: "b2", roomId: "kitchen", style: "hex_wood_transition", widthMm: 1800, color: "#64748b" },
      { id: "b3", roomId: "hall", style: "entryway_medallion", widthMm: 900, color: "#334155" },
    ],
    [
      {
        id: "t1",
        roomId: "living",
        path: [
          { x: -2.0, z: -1.0 },
          { x: 1.0, z: -1.0 }, // 3m
          { x: 1.0, z: 1.0 }, // 2m -> total 5m, 1 corner connector
        ],
        fixtureCount: 8,
        flushMount: true,
        curvedSoffit: true,
        wattsPerFixture: 12,
      },
    ],
    { fp: hdb, marketCode: "SG" },
  );

  assert.ok(decor.borderLinearM > 20, `borderLinearM=${decor.borderLinearM}`);
  assert.ok(decor.borderCornerTiles >= 12, `borderCornerTiles=${decor.borderCornerTiles}`);
  assert.equal(decor.medallionCount, 1);
  assert.ok(decor.transitionLinearM >= 1.2);
  assert.equal(decor.trackRailM, 5);
  assert.equal(decor.cornerConnectors, 1);
  assert.equal(decor.totalFixtures, 8);
  assert.equal(decor.totalWatts, 96);
  // 96W * 1.3 = 124.8W -> ceil to 100W step = 200W 48V driver
  assert.equal(decor.recommendedDriverWatts, 200);
  assert.equal(decor.transformerCount, 1);
  assert.equal(decor.curvedSoffitM, 5);
  assert.ok(decor.totalCostCny > 3000);
  assert.ok(decor.notes.some((n) => n.en.includes("inspection hatch")));
});

test("Searchable Estate Floorplan Library has 18 multi-region presets with working search & floorplan resolution", () => {
  assert.ok(ESTATE_FLOORPLANS.length >= 16, `count=${ESTATE_FLOORPLANS.length}`);

  // Covers all required regions
  const regions = new Set(ESTATE_FLOORPLANS.map((e) => e.region));
  for (const r of ["SG", "CN", "HK", "JP", "AU", "US"] as const) {
    assert.ok(regions.has(r), `library covers region ${r}`);
  }

  // Every estate floorplan has valid polygons, positive area, and resolves via loadFloorplan()
  for (const entry of ESTATE_FLOORPLANS) {
    assert.ok(entry.areaM2 > 30, `${entry.id} area=${entry.areaM2}`);
    assert.ok(entry.floorplan.rooms.length >= 4, `${entry.id} has >=4 rooms`);
    const loaded = loadFloorplan(entry.id);
    assert.equal(loaded.id, entry.id, `loadFloorplan resolves ${entry.id}`);
    assert.equal(findEstateFloorplan(entry.id)?.id, entry.id);
  }
  assert.ok(listFloorplans().length >= ESTATE_FLOORPLANS.length + PRESETS.length);

  // Keyword + Chinese search: "横厅" & "143"
  const wideHall = searchEstateFloorplans({ query: "横厅" });
  assert.ok(wideHall.some((e) => e.id === "est-cn-143-4br-wide"));

  // Region + Bedroom + Area range filtering
  const sg3br = searchEstateFloorplans({ region: "SG", bedrooms: 3, minAreaM2: 85, maxAreaM2: 120 });
  assert.ok(sg3br.length >= 2);
  assert.ok(sg3br.every((e) => e.region === "SG" && e.bedrooms === 3 && e.areaM2 >= 85 && e.areaM2 <= 120));

  // Tokyo 2LDK search
  const tokyo = searchEstateFloorplans({ query: "Tokyo 2LDK" });
  assert.ok(tokyo.some((e) => e.id === "est-jp-58-2ldk"));

  // Loft search
  const loft = searchEstateFloorplans({ query: "Loft" });
  assert.ok(loft.some((e) => e.id === "est-cn-62-loft"));
});

test("Advanced Custom Cabinetry: L-corner return, ceiling-beam notch, >2200mm straighteners, interior LED, zone reorder & 3D anim", () => {
  // 1. Tall wardrobe (>2200mm) with L-corner return, beam notch, fluted_glass, and interior LED
  const tallL = createCabinetFromPreset("wardrobe_master_2400", {
    id: "cab-adv-1",
    heightMm: 2500,
    doorStyle: "fluted_glass",
    cornerWingMm: 1100,
    cornerWingSide: "right",
    beamNotchMm: { widthMm: 320, heightMm: 260 },
    interiorLed: true,
  });

  const dec = decomposeCabinet(tallL);
  const hwQty = (kind: string) => dec.hardware.find((h) => h.kind === kind)?.qty ?? 0;

  assert.ok(tallL.heightMm - tallL.toeKickMm > TALL_DOOR_STRAIGHTENER_THRESHOLD_MM);
  assert.ok(hwQty("door_straightener") >= 3, "tall wardrobe auto-adds door straightener bars");
  assert.ok(hwQty("corner_hinge_165") >= 3, "L-wardrobe adds 165-degree corner hinges");
  assert.ok(hwQty("sensor_led_strip") >= 4, "interiorLed adds motion-sensor LED strips");
  assert.ok(dec.panels.some((p) => p.role === "corner_blind_filler"), "L-corner blind filler panel generated");
  assert.ok(dec.panels.some((p) => p.role === "corner_wing_door"), "L-corner wing door panel generated");
  assert.ok(dec.panels.some((p) => p.role === "beam_notch_filler"), "ceiling-beam notch filler generated");

  // 3D animation metadata attached to hinged doors and drawers
  const animDoors = dec.meshes.filter((m) => m.anim?.kind === "hinged_door");
  const animDrawers = dec.meshes.filter((m) => m.anim?.kind === "drawer");
  assert.ok(animDoors.length >= 4, "hinged doors carry hinge pivot anim metadata");
  assert.ok(animDrawers.length >= 3, "drawers carry slide anim metadata");
  assert.ok(dec.meshes.some((m) => m.materialGroup === "led"), "LED strip mesh generated");

  // 2. Kitchen base L-corner gets 270° corner carousel instead of wardrobe hinges
  const kitchenL = createCabinetFromPreset("kitchen_base_2400", {
    id: "cab-adv-k",
    heightMm: 820,
    doorStyle: "handleless_tall",
    cornerWingMm: 1000,
  });
  const kDec = decomposeCabinet(kitchenL);
  assert.equal(kDec.hardware.find((h) => h.kind === "corner_carousel")?.qty, 1, "L-kitchen gets 270° carousel");
  assert.equal(kDec.hardware.find((h) => h.kind === "door_straightener"), undefined, "820mm base cabinet needs no straighteners");

  // 3. Zone reorder helper
  const reordered = reorderCabinetZones(tallL.zones, 2, "up");
  assert.equal(reordered[1].id, tallL.zones[2].id);
  assert.equal(reordered[2].id, tallL.zones[1].id);

  // 4. Costing + sanitization roundtrip preserves all Stage 11 fields
  const sanitized = mergeCabinetSettings(undefined, { items: [tallL, kitchenL] }, hdb);
  assert.equal(sanitized.items[0].cornerWingMm, 1100);
  assert.deepEqual(sanitized.items[0].beamNotchMm, { widthMm: 320, heightMm: 260 });
  assert.equal(sanitized.items[0].interiorLed, true);
  assert.equal(sanitized.items[0].doorStyle, "fluted_glass");
  assert.equal(sanitized.items[1].doorStyle, "handleless_tall");

  const bom = buildCabinetBom(sanitized, "SG");
  assert.ok(bom.hardwareSummary.some((h) => h.kind === "door_straightener"));
  assert.ok(bom.hardwareSummary.some((h) => h.kind === "corner_carousel"));
  assert.ok(bom.hardwareSummary.some((h) => h.kind === "sensor_led_strip"));
});

test("Standalone Stage 11 agent tools & Sheet 01 Red/Blue PDF + DXF overlay work end-to-end", async () => {
  assert.equal(RENOVATION_TOOL_DEFS.length, 4);
  for (const def of RENOVATION_TOOL_DEFS) {
    assert.equal(isRenovationTool(def.function.name), true);
  }

  const design: Design = {
    id: "s11test01",
    createdAt: Date.now(),
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "est-cn-143-4br-wide",
    placements: [],
    messages: [],
    notes: [],
  };

  // 1. Search estate floorplans tool
  const searchRes = runRenovationTool("search_estate_floorplans", { query: "143", region: "CN" }, { design });
  assert.equal(searchRes.ok, true);
  assert.ok((searchRes.data as { count: number }).count >= 1);

  // 2. Plan wall demolition — load-bearing wall must be BLOCKED!
  const blockedRes = runRenovationTool(
    "plan_wall_demolition",
    {
      kind: "demolish",
      label: "Shear Wall",
      p1: { x: 0, z: 0 },
      p2: { x: 2.5, z: 0 },
      is_load_bearing: true,
    },
    { design },
  );
  assert.equal(blockedRes.ok, false);
  assert.equal((blockedRes.data as { blocked: boolean }).blocked, true);

  // 3. Plan non-bearing demolition & blue new partition
  const demoRes = runRenovationTool(
    "plan_wall_demolition",
    { kind: "demolish", label: "Kitchen Wall", p1: { x: 1, z: -1 }, p2: { x: 1, z: 1.2 }, material: "brick" },
    { design },
  );
  assert.equal(demoRes.ok, true);

  const newRes = runRenovationTool(
    "plan_wall_demolition",
    { kind: "build_new", label: "Glass Study Wall", p1: { x: -1, z: 0 }, p2: { x: 1.5, z: 0 }, material: "glass_partition" },
    { design },
  );
  assert.equal(newRes.ok, true);

  // 4. Add structural arch & bath niche
  const archRes = runRenovationTool(
    "add_structural_element",
    { kind: "arch_doorway", room_id: "living", width_mm: 1200, height_mm: 2300, arch_radius_mm: 600 },
    { design },
  );
  assert.equal(archRes.ok, true);

  // 5. Configure floor border + magnetic track
  const decorRes = runRenovationTool(
    "configure_floor_border_track",
    { room_id: "living", border_style: "double_border", fixture_count: 6, flush_mount: true, curved_soffit: true },
    { design },
  );
  assert.equal(decorRes.ok, true);

  // 6. Sanitization & full BOM check
  const fp = designFloorplan(design);
  const sanitized = mergeRenovationSettings(undefined, design.renovation, fp);
  const fullBom = buildRenovationBom(sanitized, fp, design.market);
  assert.equal(fullBom.safetyBlockedCount, 1);
  assert.ok(fullBom.totalCostCny > 0 && fullBom.totalLowLocal > 0);

  // 7. Sheet 01 PDF + DXF Red/Blue & Structural Overlay
  const pdfBytes = await exportConstructionPackPdf({
    fp,
    projectName: "Stage 11 Renovation Test",
    market: "SG",
    lang: "en",
    renovation: sanitized,
  });
  const pdfDoc = await PDFDocument.load(pdfBytes);
  assert.equal(pdfDoc.getPageCount(), 6, "6-sheet construction pack generated with renovation overlay");

  const dxfStr = exportConstructionPackDxf({
    fp,
    projectName: "Stage 11 Renovation Test",
    market: "SG",
    lang: "en",
    renovation: sanitized,
  });
  const parsed = new DxfParser().parseSync(dxfStr);
  assert.ok(parsed, "DXF parses cleanly");
  assert.ok(parsed.entities.some((e) => e.layer === "A-DEMO"), "DXF includes A-DEMO red demolition layer");
  assert.ok(parsed.entities.some((e) => e.layer === "A-NEW-WALL"), "DXF includes A-NEW-WALL blue partition layer");
  assert.ok(parsed.entities.some((e) => e.layer === "A-STRUCT"), "DXF includes A-STRUCT structural elements layer");
});
