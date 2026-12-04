// Track B (Item #133): MEP Whole-Home Budget Integration + Handover Pack (Sheet 04/05 PDF, CAD DXF & Cabinet Cutlist Cutouts) tests.
// Run: npx tsx --test scripts/mep-budget-handover.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import DxfParser from "dxf-parser";
import { PDFDocument } from "pdf-lib";
import { buildCabinetBom } from "../src/lib/home/cabinet";
import {
  collectCabinetMepPoints,
  exportCabinetBomToCsv,
  findCabinetMepCutouts,
  type CabinetMepPoint,
} from "../src/lib/home/cabinet/export";
import { createCabinetFromPreset, suggestCabinetsForFloorplan } from "../src/lib/home/cabinet/presets";
import { findItem } from "../src/lib/home/catalog";
import { defaultCeilingWallSettings } from "../src/lib/home/ceilingWall/presets";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { heatingPlan } from "../src/lib/home/heating";
import { buildInitialVillaDesign } from "../src/lib/home/levels";
import { buildMepBom, computeMepBudgetLocal } from "../src/lib/home/mepBom";
import { exportPlanToDxf } from "../src/lib/home/plan2d/dxfExport";
import {
  buildSheetPackSummary,
  CONSTRUCTION_PACK_DXF_LAYERS,
  exportConstructionPackDxf,
  exportConstructionPackPdf,
} from "../src/lib/home/plan2d/sheetPack";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { PRESETS } from "../src/lib/home/presets";
import { computeThemeCostBreakdown } from "../src/lib/home/themes/apply";
import type { Design, ElectricSettings } from "../src/lib/home/types";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;

function makeDesign(electric?: Partial<ElectricSettings>, market = "SG"): Design {
  return {
    id: "mep-budget-test",
    createdAt: 1700000000000,
    market,
    lang: "zh-Hans",
    floorplanId: hdb.id,
    placements: [],
    cabinets: suggestCabinetsForFloorplan(hdb, 2.6),
    electric: {
      smartLevel: "ready",
      waterHeater: "storage",
      kitchen: ["hob"],
      laundry: ["washer"],
      install: "concealed",
      routingMode: "water_top_elec_floor",
      acType: "split",
      protocol: "wifi",
      ...(electric ?? {}),
    },
    messages: [],
    notes: [],
  };
}

test("1. MEP budget deltas: acType, heating, smartLevel, waterHeater, install & mepStandard update computeThemeCostBreakdown().mepLocal and totalLocal", () => {
  const baseDesign = makeDesign({ mepStandard: "CN", install: "concealed", acType: "split", smartLevel: "none", waterHeater: "storage" }, "SG");
  const baseCost = computeThemeCostBreakdown(baseDesign, "SG", undefined, hdb);

  // 5-bucket arithmetic invariant
  const bucketSum =
    Math.round(
      (baseCost.hardDecorLocal + baseCost.tilingLocal + baseCost.cabinetsLocal + baseCost.furnitureLocal + baseCost.mepLocal) * 100,
    ) / 100;
  assert.ok(Math.abs(bucketSum - baseCost.totalLocal) < 0.05, `Expected 5 buckets (${bucketSum}) === totalLocal (${baseCost.totalLocal})`);
  assert.ok(baseCost.mepLocal > 0, "mepLocal must be strictly positive");

  // 1a. acType: split < multi < ducted
  const multiCost = computeThemeCostBreakdown(makeDesign({ ...baseDesign.electric, acType: "multi" }, "SG"), "SG", undefined, hdb);
  const ductedCost = computeThemeCostBreakdown(makeDesign({ ...baseDesign.electric, acType: "ducted" }, "SG"), "SG", undefined, hdb);
  assert.ok(multiCost.mepLocal > baseCost.mepLocal, `multi (${multiCost.mepLocal}) must exceed split (${baseCost.mepLocal})`);
  assert.ok(ductedCost.mepLocal > multiCost.mepLocal, `ducted (${ductedCost.mepLocal}) must exceed multi (${multiCost.mepLocal})`);
  assert.ok(
    Math.abs((ductedCost.totalLocal - baseCost.totalLocal) - (ductedCost.mepLocal - baseCost.mepLocal)) < 0.1,
    "acType delta must flow 1:1 into totalLocal",
  );

  // 1b. heating.enabled adds non-zero underfloor heating delta
  const ufhCost = computeThemeCostBreakdown(
    makeDesign({ ...baseDesign.electric, heating: { enabled: true, system: "hydronic", pattern: "spiral" } }, "SG"),
    "SG",
    undefined,
    hdb,
  );
  assert.ok(ufhCost.mepLocal > baseCost.mepLocal + 500, `UFH (${ufhCost.mepLocal}) must add material delta over base (${baseCost.mepLocal})`);
  assert.ok(ufhCost.totalLocal > baseCost.totalLocal + 500);

  // 1c. smartLevel: none < ready < wireless < wired
  const readyCost = computeThemeCostBreakdown(makeDesign({ ...baseDesign.electric, smartLevel: "ready" }, "SG"), "SG", undefined, hdb);
  const wirelessCost = computeThemeCostBreakdown(makeDesign({ ...baseDesign.electric, smartLevel: "wireless" }, "SG"), "SG", undefined, hdb);
  const wiredCost = computeThemeCostBreakdown(makeDesign({ ...baseDesign.electric, smartLevel: "wired" }, "SG"), "SG", undefined, hdb);
  assert.ok(readyCost.mepLocal > baseCost.mepLocal, `ready (${readyCost.mepLocal}) > none (${baseCost.mepLocal})`);
  assert.ok(wirelessCost.mepLocal > readyCost.mepLocal, `wireless (${wirelessCost.mepLocal}) > ready (${readyCost.mepLocal})`);
  assert.ok(wiredCost.mepLocal > wirelessCost.mepLocal, `wired KNX (${wiredCost.mepLocal}) > wireless (${wirelessCost.mepLocal})`);

  // 1d. install: surface PVC trunking (no chasing) < concealed wall chasing
  const trunkCost = computeThemeCostBreakdown(makeDesign({ ...baseDesign.electric, install: "trunking" }, "SG"), "SG", undefined, hdb);
  assert.ok(trunkCost.mepLocal < baseCost.mepLocal, `trunking (${trunkCost.mepLocal}) should cost less than concealed chasing (${baseCost.mepLocal})`);

  // 1e. waterHeater: none < storage
  const noHeaterCost = computeThemeCostBreakdown(makeDesign({ ...baseDesign.electric, waterHeater: "none" }, "SG"), "SG", undefined, hdb);
  assert.ok(noHeaterCost.mepLocal < baseCost.mepLocal, `waterHeater=none (${noHeaterCost.mepLocal}) < storage (${baseCost.mepLocal})`);

  // 1f. mepStandard: CN vs SG vs HK vs JP produce distinct realistic totals on the same currency
  const stdCn = computeMepBudgetLocal(makeDesign({ mepStandard: "CN", install: "concealed", acType: "split", smartLevel: "ready" }, "SG"), hdb, "SG");
  const stdSg = computeMepBudgetLocal(makeDesign({ mepStandard: "SG", install: "trunking", acType: "split", smartLevel: "ready" }, "SG"), hdb, "SG");
  const stdHk = computeMepBudgetLocal(makeDesign({ mepStandard: "HK", install: "concealed", acType: "split", smartLevel: "ready" }, "SG"), hdb, "SG");
  const stdJp = computeMepBudgetLocal(makeDesign({ mepStandard: "JP", install: "ceilingVoid", acType: "split", smartLevel: "ready" }, "SG"), hdb, "SG");

  assert.equal(stdCn.bom.standardRegion, "CN");
  assert.equal(stdSg.bom.standardRegion, "SG");
  assert.equal(stdHk.bom.standardRegion, "HK");
  assert.equal(stdJp.bom.standardRegion, "JP");
  assert.ok(stdHk.mepLocal > stdCn.mepLocal, `HK copper + WR1 (${stdHk.mepLocal}) must exceed CN PPR (${stdCn.mepLocal})`);
  assert.ok(stdJp.bom.lines.some((l) => l.code === "PL-HEADER"), "JP BOM must include PL-HEADER manifold box");
  assert.ok(stdHk.bom.lines.some((l) => l.code === "EL-CERT"), "HK BOM must include EL-CERT WR1 line");
  assert.ok(stdSg.bom.lines.some((l) => l.code === "EL-CERT"), "SG BOM must include EL-CERT LEW line");
  assert.notEqual(stdCn.mepLocal, stdSg.mepLocal);
  assert.notEqual(stdSg.mepLocal, stdHk.mepLocal);
  assert.notEqual(stdHk.mepLocal, stdJp.mepLocal);
  assert.ok(stdCn.mepLowLocal < stdCn.mepLocal && stdCn.mepLocal < stdCn.mepHighLocal);
});

test("2. Sheet 04/05 PDF & CAD DXF include E-HVAC, returnLegSegments, device elevation labels, DB circuit schedule & per-floor villa MEP sheets", async () => {
  // 2a. SG HDB with ducted AC (produces refrigerant + acOutdoors) + HK/SG 32A ring-final returnLegSegments + UFH + CeilingWall downlights
  const ductedSettings: ElectricSettings = {
    mepStandard: "SG",
    smartLevel: "wireless",
    waterHeater: "storage",
    kitchen: ["hob", "oven"],
    laundry: ["washer"],
    install: "trunking",
    routingMode: "all_top",
    acType: "ducted",
    protocol: "wifi",
    heating: { enabled: true, system: "hydronic", pattern: "spiral" },
  };
  const elecSg = electricalPlan({ fp: hdb, placements: [], settings: ductedSettings, market: "SG", mepRegion: "SG", lookup: findItem });
  const plumbSg = plumbingPlan({ fp: hdb, settings: ductedSettings, market: "SG", mepRegion: "SG" });
  const heatSg = heatingPlan({ fp: hdb, market: "SG", settings: ductedSettings.heating });

  assert.ok(elecSg.refrigerant && elecSg.refrigerant.segments.length > 0, "Ducted AC must generate refrigerant trunk segments");
  assert.ok(elecSg.acOutdoors.length > 0, "Ducted AC must generate outdoor condenser point");
  assert.ok(
    elecSg.circuits.some((c) => (c.returnLegSegments?.length ?? 0) > 0),
    "SG 13A Ring Final must include returnLegSegments",
  );

  // Build 6-sheet PDF with CeilingWall + MEP + UFH without throwing
  const cwSettings = defaultCeilingWallSettings(hdb, 2.75);
  const pdfBytes = await exportConstructionPackPdf({
    fp: hdb,
    projectName: "SG HDB Ducted MEP Handover",
    market: "SG",
    lang: "en",
    units: "metric",
    ceilingWall: cwSettings,
    electrical: elecSg,
    plumbing: plumbSg,
    heating: heatSg,
    electricSettings: ductedSettings,
  });
  assert.equal(Buffer.from(pdfBytes.slice(0, 5)).toString("ascii"), "%PDF-");
  const loaded = await PDFDocument.load(pdfBytes);
  assert.equal(loaded.getPageCount(), 6);

  // Construction Pack DXF includes E-HVAC layer, device elevation TEXT, plumbing fixtures, and parses cleanly
  assert.ok(CONSTRUCTION_PACK_DXF_LAYERS.some((l) => l.name === "E-HVAC"), "CONSTRUCTION_PACK_DXF_LAYERS must declare E-HVAC");
  const packDxf = exportConstructionPackDxf({
    fp: hdb,
    projectName: "SG HDB Ducted MEP Handover",
    market: "SG",
    lang: "en",
    ceilingWall: cwSettings,
    electrical: elecSg,
    plumbing: plumbSg,
    heating: heatSg,
    electricSettings: ductedSettings,
  });
  const parsedPack = new DxfParser().parseSync(packDxf);
  assert.ok(parsedPack, "SheetPack DXF must parse cleanly");
  const packLayers = new Set(parsedPack.entities.map((e) => e.layer));
  assert.ok(packLayers.has("E-HVAC"), "SheetPack DXF must emit E-HVAC entities for ducted AC");
  assert.ok(packDxf.includes("AC-OD"), "SheetPack DXF must emit AC-OD condenser label");
  assert.match(packDxf, /DB \+1\.\dm/, "SheetPack DXF must emit DB elevation tag");
  assert.match(packDxf, /SW \+1\.3m/, "SheetPack DXF must emit wall switch elevation label");
  assert.match(packDxf, /SNK \+0\.5m|BSN \+0\.6m|WC \+0\.3m/, "SheetPack DXF must emit plumbing fixture elevation labels");

  // Standalone plan2d/dxfExport also emits E-HVAC, JP HDR headerBox, and device elevation labels
  const elecJp = electricalPlan({ fp: hdb, placements: [], settings: { ...ductedSettings, mepStandard: "JP" }, market: "JP", mepRegion: "JP", lookup: findItem });
  const plumbJp = plumbingPlan({ fp: hdb, settings: { ...ductedSettings, mepStandard: "JP" }, market: "JP", mepRegion: "JP" });
  const planDxf = exportPlanToDxf(hdb, {
    electrical: elecJp,
    plumbing: plumbJp,
    heating: heatSg,
    title: "JP Header MEP Plan",
  });
  const parsedPlan = new DxfParser().parseSync(planDxf);
  assert.ok(parsedPlan, "Standalone plan DXF must parse cleanly");
  const planLayers = new Set(parsedPlan.entities.map((e) => e.layer));
  assert.ok(planLayers.has("E-HVAC"), "Standalone plan DXF must emit E-HVAC entities");
  assert.ok(planDxf.includes("HDR"), "JP standalone DXF must emit plumbing.headerBox HDR marker");
  assert.ok(planDxf.includes("AC-OD"), "Standalone DXF must emit AC-OD label");
  assert.match(planDxf, /DB \+1\.\dm/, "Standalone DXF must emit DB elevation tag");

  // 2b. Multi-story villa expands Sheet 05 per floor (A-05-B1, A-05-1F, A-05-2F) and includes risers
  const villa = buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!;
  const villaSummary = buildSheetPackSummary({
    fp: villa.floorplan,
    projectName: villa.template.name.en,
    market: villa.template.market,
    placements: villa.placements,
    cabinets: villa.cabinets,
    levels: villa.levels,
  });
  const mepSheets = villaSummary.sheets.filter((s) => s.id === "mep");
  assert.equal(mepSheets.length, 3, "3-floor villa must emit 3 per-floor Sheet 05 MEP pages");
  assert.deepEqual(
    mepSheets.map((s) => s.code),
    ["A-05-B1", "A-05-1F", "A-05-2F"],
  );
  const villaPdf = await exportConstructionPackPdf({
    fp: villa.floorplan,
    projectName: villa.template.name.en,
    market: villa.template.market,
    placements: villa.placements,
    cabinets: villa.cabinets,
    levels: villa.levels,
  });
  const loadedVillaPdf = await PDFDocument.load(villaPdf);
  assert.equal(loadedVillaPdf.getPageCount(), villaSummary.sheetCount);
});

test("3. Factory Cabinet Cutlist CSV appends MEP_Cutout back-panel notes when wall sockets/valves overlap cabinet spans (backwards-compatible when omitted)", () => {
  const kitchenCab = createCabinetFromPreset("kitchen_base_2400", {
    id: "cab-kit-1",
    roomId: "kitchen",
    worldPos: { x: 2.0, z: 0.3, rot: 0, elevationM: 0 },
  });
  const tvCab = createCabinetFromPreset("tv_wall_2800", {
    id: "cab-tv-1",
    roomId: "living",
    worldPos: { x: 4.0, z: 0.25, rot: 0, elevationM: 0 },
  });
  const bom = buildCabinetBom({ items: [kitchenCab, tvCab] }, "SG");

  // Backwards-compatible: without mepPoints, CSV does NOT add MEP_Cutout column
  const csvPlain = exportCabinetBomToCsv(bom, "zh-Hans");
  assert.ok(!csvPlain.includes("MEP_Cutout"), "Plain CSV without mepPoints must remain backwards-compatible");

  // Wall points falling behind kitchen_base (sink valve/drain + under_sink socket) and tv_wall (TV socket)
  const mepPoints: CabinetMepPoint[] = [
    { id: "p-sink", kind: "sink", trade: "plumbing", roomId: "kitchen", at: { x: 1.8, z: 0.0 }, h: 0.5, mount: "wall", drainDiameterMm: 50 },
    { id: "e-us", kind: "under_sink", trade: "electrical", roomId: "kitchen", at: { x: 2.2, z: 0.0 }, h: 0.45, mount: "wall" },
    { id: "e-tv", kind: "tv", trade: "electrical", roomId: "living", at: { x: 4.1, z: 0.0 }, h: 0.7, mount: "wall" },
    // Far-away point that must NOT match either cabinet
    { id: "e-far", kind: "socket", trade: "electrical", roomId: "master", at: { x: 9.0, z: 8.0 }, h: 0.3, mount: "wall" },
  ];

  const kitHits = findCabinetMepCutouts(kitchenCab, mepPoints);
  assert.equal(kitHits.length, 2, "kitchen_base should match both sink valve and under_sink socket");
  const tvHits = findCabinetMepCutouts(tvCab, mepPoints);
  assert.equal(tvHits.length, 1, "tv_wall should match TV socket");

  const csvZh = exportCabinetBomToCsv(bom, "zh-Hans", { mepPoints });
  assert.ok(csvZh.includes("MEP_Cutout"), "CSV with mepPoints must include MEP_Cutout column");
  assert.ok(csvZh.includes("背板水电开孔"), "Chinese CSV must include 背板水电开孔 notes");
  assert.ok(csvZh.includes("DN50"), "Cutout note must carry drain diameter DN50");
  assert.ok(csvZh.includes("MEP Back-Panel Cutout Cabinets,2"), "Summary must report 2 cabinets with MEP back-panel cutouts");

  const csvEn = exportCabinetBomToCsv(bom, "en", { mepPoints });
  assert.ok(csvEn.includes("MEP_Cutout [PLUMB] SINK DN50"), "English CSV must include structured plumbing cutout note");
  assert.ok(csvEn.includes("MEP_Cutout [ELEC] TV"), "English CSV must include structured TV cutout note");

  // Integration with live electricalPlan + plumbingPlan via collectCabinetMepPoints
  const elec = electricalPlan({ fp: hdb, placements: [], market: "SG", lookup: findItem });
  const plumb = plumbingPlan({ fp: hdb, market: "SG" });
  const collected = collectCabinetMepPoints(elec, plumb);
  assert.ok(collected.length > 5, "collectCabinetMepPoints must gather wall electrical and plumbing points");
  assert.ok(collected.every((p) => p.mount === "wall"), "Only wall-mounted points should be collected for back-panel cutouts");

  // Also ensure buildMepBom integrates cleanly with all fields
  const mepBom = buildMepBom({ electrical: elec, plumbing: plumb, market: "SG" });
  assert.ok(mepBom.totalLow > 0 && mepBom.totalHigh > mepBom.totalLow);
});
