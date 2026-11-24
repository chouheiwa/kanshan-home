import assert from "node:assert/strict";
import test from "node:test";
import DxfParser from "dxf-parser";
import { PDFDocument } from "pdf-lib";
import { parseDxf } from "../src/lib/home/cad";
import { findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { roomInterior } from "../src/lib/home/geometry";
import { validateImportedPlan } from "../src/lib/home/importPlan";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import {
  addWallOpening,
  addWallSegment,
  computeDimensionChains,
  computeQuantities,
  computeWallMitres,
  detectClosedRooms,
  exportPlanToDxf,
  fromFloorplan,
  removeWallOpening,
  setWallLength,
  setWallThickness,
  toFloorplan,
} from "../src/lib/home/plan2d";
import {
  appendDimensionCheck,
  calibrateFromPageWidth,
  calibrateFromRatio,
  calibrateFromTwoPoints,
  captureRoomAtPoint,
  createProvenance,
  exportMarkedPdf,
  inspectPdfBytes,
  isPdfBytes,
  parseScaleRatio,
  pixelToWorld,
  sanitizeScaleProvenance,
  toPdfSafeText,
  verifyDimensionCheck,
  worldToPixel,
  type GrayscaleRaster,
} from "../src/lib/home/takeoff";

// ---------- Helpers for synthetic rasters ----------

function makeRaster(width: number, height: number, fill = 255): GrayscaleRaster {
  return { pixels: new Uint8Array(width * height).fill(fill), width, height };
}

function drawRectOutline(r: GrayscaleRaster, x0: number, y0: number, x1: number, y1: number, thickness: number, value = 10) {
  for (let t = 0; t < thickness; t++) {
    for (let x = x0; x <= x1; x++) {
      if (y0 + t >= 0 && y0 + t < r.height) r.pixels[(y0 + t) * r.width + x] = value;
      if (y1 - t >= 0 && y1 - t < r.height) r.pixels[(y1 - t) * r.width + x] = value;
    }
    for (let y = y0; y <= y1; y++) {
      if (x0 + t >= 0 && x0 + t < r.width) r.pixels[y * r.width + (x0 + t)] = value;
      if (x1 - t >= 0 && x1 - t < r.width) r.pixels[y * r.width + (x1 - t)] = value;
    }
  }
}

function drawVLine(r: GrayscaleRaster, x: number, y0: number, y1: number, thickness: number, value = 10) {
  for (let y = y0; y <= y1; y++) {
    for (let t = 0; t < thickness; t++) {
      const px = x + t;
      if (px >= 0 && px < r.width && y >= 0 && y < r.height) r.pixels[y * r.width + px] = value;
    }
  }
}

function drawHLine(r: GrayscaleRaster, x0: number, x1: number, y: number, thickness: number, value = 10) {
  for (let x = x0; x <= x1; x++) {
    for (let t = 0; t < thickness; t++) {
      const py = y + t;
      if (x >= 0 && x < r.width && py >= 0 && py < r.height) r.pixels[py * r.width + x] = value;
    }
  }
}

// ---------- 1. Scale calibration, dimension check & provenance ----------

test("scale calibration, architectural ratio parsing, dimension check & provenance", () => {
  // Architectural scale label parsing (metric + imperial)
  assert.deepEqual(parseScaleRatio("FLOOR PLAN SCALE 1:100"), { ratio: 100, label: "1:100" });
  assert.deepEqual(parseScaleRatio("1 : 50"), { ratio: 50, label: "1:50" });
  assert.deepEqual(parseScaleRatio('Scale: 1/4" = 1\'-0"'), { ratio: 48, label: '1/4" = 1\'-0"' });
  assert.equal(parseScaleRatio("No scale here"), null);

  // Two-point calibration: 200px = 4.0m -> 50 px/m
  const cal = calibrateFromTwoPoints({ x: 100, y: 50 }, { x: 300, y: 50 }, 4.0, { pageNumber: 2, dpi: 150 });
  assert.equal(cal.pixelsPerMetre, 50);
  assert.equal(cal.metresPerPixel, 0.02);
  assert.equal(cal.method, "two_point");

  // Pixel <-> World roundtrip
  const origin = { x: 50, y: 50 };
  const world = pixelToWorld({ x: 250, y: 200 }, origin, cal);
  assert.deepEqual(world, { x: 4, z: 3 });
  assert.deepEqual(worldToPixel(world, origin, cal), { x: 250, y: 200 });

  // Dimension check: PASS (<= 2%), WARN (2%..5%), FAIL (> 5%, e.g. 2x scale mistake)
  const passCheck = verifyDimensionCheck({ x: 0, y: 0 }, { x: 0, y: 151 }, 3.0, cal);
  assert.equal(passCheck.status, "pass");
  assert.ok(passCheck.errorPct < 1.0);

  const warnCheck = verifyDimensionCheck({ x: 0, y: 0 }, { x: 0, y: 155 }, 3.0, cal);
  assert.equal(warnCheck.status, "warn");
  assert.ok(warnCheck.errorPct > 2.0 && warnCheck.errorPct <= 5.0);

  const failCheck = verifyDimensionCheck({ x: 0, y: 0 }, { x: 0, y: 300 }, 3.0, cal);
  assert.equal(failCheck.status, "fail");
  assert.equal(failCheck.errorPct, 100);

  // Provenance tracking & sanitization
  const prov0 = createProvenance(cal, "pdf", { sourceName: "bto-brochure.pdf", pageNumber: 2 });
  assert.equal(prov0.verified, false);
  const prov1 = appendDimensionCheck(prov0, passCheck);
  assert.equal(prov1.verified, true);
  assert.equal(prov1.checks.length, 1);

  const sanitized = sanitizeScaleProvenance(JSON.parse(JSON.stringify(prov1)));
  assert.ok(sanitized);
  assert.equal(sanitized.verified, true);
  assert.equal(sanitized.calibration.pixelsPerMetre, 50);

  // Ratio calibration sanity: 1:100 at 150 DPI
  const ratioCal = calibrateFromRatio(100, 150);
  assert.ok(Math.abs(ratioCal.metresPerPixel - (0.0254 / 150) * 100) < 1e-5);
});

// ---------- 2. Hatch/grid-resistant one-click room capture ----------

test("one-click room capture resists 1px tile grids, 45° diagonal hatches, and interior text", () => {
  const r = makeRaster(260, 200);
  // Thick 6px walls enclosing a 180×120 interior room (x: 36..224, y: 36..164)
  drawRectOutline(r, 30, 30, 230, 170, 6, 15);

  // Draw dense 1px bathroom tile grid every 14px inside the room
  for (let x = 44; x < 224; x += 14) drawVLine(r, x, 36, 164, 1, 40);
  for (let y = 44; y < 164; y += 14) drawHLine(r, 36, 224, y, 1, 40);

  const cal = calibrateFromPageWidth(200, 5.0); // 40 px/m -> interior ~4.7m × 3.2m = ~15 m²
  const res = captureRoomAtPoint(r, { x: 120, y: 100 }, { calibration: cal, originPx: { x: 30, y: 30 } });
  assert.equal(res.ok, true);
  assert.equal(res.fallbackUsed, false);
  assert.ok(res.hatchFilteredPx > 500, `expected hatch pixels filtered, got ${res.hatchFilteredPx}`);
  assert.ok(res.pixelPolygon.length >= 4 && res.pixelPolygon.length <= 8);
  assert.ok(res.areaM2 && res.areaM2 > 13.5 && res.areaM2 < 16.5, `unexpected area ${res.areaM2}`);

  // Diagonal 45° hatch inside a room
  const diag = makeRaster(240, 200);
  drawRectOutline(diag, 24, 24, 216, 176, 6, 10);
  for (let k = -200; k < 300; k += 10) {
    for (let x = 31; x < 210; x++) {
      const y = x + k;
      if (y >= 31 && y < 170) diag.pixels[y * diag.width + x] = 30;
    }
  }
  const diagRes = captureRoomAtPoint(diag, { x: 120, y: 100 }, { calibration: cal });
  assert.equal(diagRes.ok, true);
  assert.ok(diagRes.hatchFilteredPx > 400);
  assert.ok(diagRes.areaPx > 20_000, `diagonal hatch should not fragment fill; areaPx=${diagRes.areaPx}`);
});

test("one-click capture seals doorway gaps, handles thin-line fallback, and detects border leaks", () => {
  // Two adjacent rooms separated by a thick partition with a doorway gap
  const r = makeRaster(300, 180);
  drawRectOutline(r, 20, 20, 280, 160, 6, 10);
  // Vertical partition at x=147..152 with a 24px doorway gap at y=78..102
  drawVLine(r, 147, 20, 77, 6, 10);
  drawVLine(r, 147, 103, 160, 6, 10);

  const leftRoom = captureRoomAtPoint(r, { x: 80, y: 90 }, { doorMinPx: 14, doorMaxPx: 40 });
  assert.equal(leftRoom.ok, true);
  // Left room interior width is ~121px × 128px ≈ 15,500 px (not both rooms ~31,000 px)
  assert.ok(leftRoom.areaPx > 12_000 && leftRoom.areaPx < 19_000, `doorway should stay sealed; areaPx=${leftRoom.areaPx}`);

  // Clicking outside the floorplan detects a leak cleanly
  const outside = captureRoomAtPoint(r, { x: 5, y: 5 });
  assert.equal(outside.ok, false);
  assert.equal(outside.reason, "leaked");

  // Crisp 1px thin-line CAD drawing triggers graceful fallback and still succeeds
  const thin = makeRaster(180, 140);
  drawRectOutline(thin, 25, 25, 155, 115, 1, 10);
  const thinRes = captureRoomAtPoint(thin, { x: 90, y: 70 });
  assert.equal(thinRes.ok, true);
  assert.equal(thinRes.fallbackUsed, true);
  assert.ok(thinRes.areaPx > 10_000 && thinRes.areaPx < 12_500);
});

// ---------- 3. Plan2D wall-graph topology, mitres, room closure & Floorplan roundtrip ----------

test("fromFloorplan <-> toFloorplan lossless roundtrip, wall mitres, room closure & edits", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const model = fromFloorplan(fp, { includeInferredWindows: true });

  assert.equal(model.rooms.length, fp.rooms.length);
  assert.ok(model.walls.length > fp.rooms.length);
  assert.equal(model.openings.filter((o) => o.kind === "door").length, fp.doors.length);
  assert.ok(model.openings.filter((o) => o.kind === "window").length >= 1);

  // Mitre joint polygons generated for every wall with valid 4+ vertex geometry
  const mitres = computeWallMitres(model);
  assert.equal(mitres.length, model.walls.length);
  for (const m of mitres) {
    assert.equal(m.outline.length, 4);
    assert.ok(m.length > 0.1);
  }

  // Planar room closure detection recovers every room face
  const closed = detectClosedRooms(model.nodes, model.walls);
  assert.equal(closed.length, fp.rooms.length);
  const totalClosedArea = closed.reduce((s, r) => s + r.area, 0);
  const totalOrigArea = fp.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(Math.abs(totalClosedArea - totalOrigArea) < 0.6);

  // Roundtrip to Floorplan preserves rooms, areas, bounds, and doors
  const roundtrip = toFloorplan(model);
  assert.equal(roundtrip.rooms.length, fp.rooms.length);
  assert.equal(roundtrip.doors.length, fp.doors.length);
  assert.deepEqual(roundtrip.bounds, fp.bounds);
  for (let i = 0; i < fp.rooms.length; i++) {
    assert.equal(roundtrip.rooms[i].id, fp.rooms[i].id);
    assert.equal(roundtrip.rooms[i].kind, fp.rooms[i].kind);
    assert.ok(Math.abs(roundtrip.rooms[i].area - fp.rooms[i].area) < 0.15);
  }

  // Interactive 2D editing: resize wall, change thickness, add/remove opening, add T-junction wall
  const firstWall = model.walls[0];
  const resized = setWallLength(model, firstWall.id, 5.25);
  const thick = setWallThickness(resized, firstWall.id, 0.24);
  assert.equal(thick.walls.find((w) => w.id === firstWall.id)?.thickness, 0.24);

  const withDoor = addWallOpening(thick, firstWall.id, "door", 1.5, 0.9, { id: "test-door" });
  assert.ok(withDoor.openings.some((o) => o.id === "test-door"));
  const removedDoor = removeWallOpening(withDoor, "test-door");
  assert.equal(removedDoor.openings.some((o) => o.id === "test-door"), false);

  // Add a partition splitting a single 6×4 room into two 3×4 rooms
  const single = fromFloorplan({
    id: "single",
    name: { en: "Studio", "zh-Hans": "开间", "zh-Hant": "開放式", ja: "ワンルーム" },
    blurb: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" },
    source: "test",
    rooms: [{
      id: "r1",
      kind: "living",
      name: { en: "Living", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
      polygon: [{ x: 0, z: 0 }, { x: 6, z: 0 }, { x: 6, z: 4 }, { x: 0, z: 4 }],
      area: 24,
    }],
    doors: [],
    bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 4 },
  });
  const split = addWallSegment(single, { x: 3, z: 0 }, { x: 3, z: 4 });
  const detected = detectClosedRooms(split.nodes, split.walls);
  assert.equal(detected.length, 2);
  assert.ok(detected.every((r) => Math.abs(r.area - 12) < 0.05));
});

// ---------- 4. Deterministic dimension chains & quantities ----------

test("dimension chains and room quantities support metric and imperial units", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const qty = computeQuantities(fp);
  assert.equal(qty.rooms.length, fp.rooms.length);
  assert.ok(qty.totalAreaM2 > 90 && qty.totalAreaM2 < 105);
  assert.ok(qty.totalWallLengthM > 40);
  assert.equal(qty.doorCount, fp.doors.length);
  assert.equal(qty.overallWidthM, 11.8);
  assert.equal(qty.overallDepthM, 8.4);

  const metricDims = computeDimensionChains(fp, { units: "metric" });
  const overall = metricDims.filter((d) => d.kind === "exterior_overall");
  assert.equal(overall.length, 2);
  assert.ok(overall.some((d) => d.label === "11.80 m"));
  assert.ok(overall.some((d) => d.label === "8.40 m"));
  assert.ok(metricDims.some((d) => d.kind === "exterior_segment"));
  assert.ok(metricDims.some((d) => d.kind === "interior"));

  const imperialDims = computeDimensionChains(fp, { units: "imperial" });
  assert.ok(imperialDims.some((d) => d.label.includes("′")));
});

// ---------- 5. Pure-TS ASCII DXF export & roundtrip with dxf-parser + parseDxf ----------

test("ASCII DXF export includes architectural, furniture & MEP layers and roundtrips cleanly", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const livingCenter = roomInterior(fp.rooms.find((r) => r.id === "living")!.polygon);
  const kitchenCenter = roomInterior(fp.rooms.find((r) => r.id === "kitchen")!.polygon);
  const bathCenter = roomInterior(fp.rooms.find((r) => r.id === "bath")!.polygon);
  const placements = [{ uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: livingCenter.x, z: livingCenter.z, rot: 0 }];
  const utilityPoints = [
    { kind: "panel" as const, x: livingCenter.x, z: livingCenter.z },
    { kind: "supply" as const, x: kitchenCenter.x, z: kitchenCenter.z },
    { kind: "stack" as const, x: bathCenter.x, z: bathCenter.z },
  ];
  const elec = electricalPlan({ fp, placements, utilityPoints, market: "SG", lookup: findItem });
  const plumb = plumbingPlan({ fp, utilityPoints, market: "SG" });

  const dxfText = exportPlanToDxf(fp, {
    lang: "en",
    units: "metric",
    placements,
    lookup: findItem,
    electrical: elec,
    plumbing: plumb,
  });

  // Valid ASCII DXF parsed by dxf-parser
  const parsed = new DxfParser().parseSync(dxfText);
  assert.ok(parsed);
  assert.equal(parsed.header?.$INSUNITS, 4);
  const layers = new Set(parsed.entities.map((e) => e.layer));
  assert.ok(layers.has("A-WALL"), "missing A-WALL layer");
  assert.ok(layers.has("A-ROOM"), "missing A-ROOM layer");
  assert.ok(layers.has("A-DOOR"), "missing A-DOOR layer");
  assert.ok(layers.has("A-WIND"), "missing A-WIND layer");
  assert.ok(layers.has("A-DIM"), "missing A-DIM layer");
  assert.ok(layers.has("A-FURN"), "missing A-FURN layer");
  assert.ok(layers.has("E-ELEC"), "missing E-ELEC layer");
  assert.ok(layers.has("P-WATER"), "missing P-WATER layer");
  assert.ok(layers.has("P-DRAIN"), "missing P-DRAIN layer");

  // Roundtrip through kanshan's own CAD importer (cad.ts -> parseDxf)
  const reimported = parseDxf(dxfText);
  assert.equal(reimported.rooms.length, fp.rooms.length);
  assert.equal(reimported.doors.length, fp.doors.length);
  const reimportedArea = reimported.rooms.reduce((s, r) => s + r.area, 0);
  const origArea = fp.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(Math.abs(reimportedArea - origArea) < 0.5, `area mismatch: ${reimportedArea} vs ${origArea}`);
});

// ---------- 6. Annotated PDF export, PDF metadata inspection & pdf format validation ----------

test("annotated PDF export generates a valid readable PDF with provenance and CJK-safe labels", async () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const cal = calibrateFromTwoPoints({ x: 0, y: 0 }, { x: 200, y: 0 }, 4.0, { pageNumber: 1, dpi: 150 });
  const prov = appendDimensionCheck(
    createProvenance(cal, "pdf", { sourceName: "hdb-4rm-floorplan.pdf", pageNumber: 1 }),
    verifyDimensionCheck({ x: 0, y: 0 }, { x: 0, y: 150 }, 3.0, cal),
  );

  // Ensure CJK & typographic characters never crash StandardFonts WinAnsi encoding
  assert.equal(toPdfSafeText("客饭厅 · 30.8 ㎡", "Living"), "30.8 m2");
  assert.equal(toPdfSafeText("13′ 9″"), `13' 9"`);

  const pdfBytes = await exportMarkedPdf(fp, {
    lang: "zh-Hans",
    units: "metric",
    provenance: prov,
    placements: [{ uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 3.5, z: 1.0, rot: 0 }],
    lookup: findItem,
  });

  assert.equal(isPdfBytes(pdfBytes), true);
  assert.ok(pdfBytes.byteLength > 2000);

  // Inspect with our pdfIngest helper and pdf-lib
  const info = await inspectPdfBytes(pdfBytes);
  assert.equal(info.pageCount, 1);
  assert.ok(info.pages[0].widthPt > info.pages[0].heightPt, "A4 landscape expected");

  const loaded = await PDFDocument.load(pdfBytes);
  assert.equal(loaded.getPageCount(), 1);

  // validateImportedPlan accepts format: "pdf" and retains scaleProvenance
  const imported = validateImportedPlan({
    format: "pdf",
    rooms: [{
      kind: "living",
      label: "Living Room",
      polygon: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 4 }, { x: 0, z: 4 }],
    }],
    doors: [{ x: 2.5, z: 0 }],
    wallClues: [],
    scaleProvenance: prov,
  });
  assert.equal(imported.format, "pdf");
  assert.equal(imported.source, "PDF");
  assert.equal(imported.scaleProvenance?.verified, true);
});
