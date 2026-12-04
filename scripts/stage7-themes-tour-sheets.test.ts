// Stage 7 Unit & Integration Tests:
// 1. All 5 curated whole-home style themes (non-destructive apply, cost comparison, multi-market, senior ergonomics)
// 2. Interactive Budget Slider Sandbox (tier presets, numeric target, below-floor handling, trade-off explain, humid protection)
// 3. Standalone Agent Tools (apply_style_theme, compare_style_themes, optimize_budget_sandbox)
// 4. Multi-Room 720° Hotspot Panorama Tour graph reachability, doorway symmetry & spherical viewport projection
// 5. Kujiale-Standard 6-Sheet Construction Drawing Pack (6-page pdf-lib PDF + layered dxf-parser DXF)
// 6. Share-mode privacy boundary verification (zero designId leak in share exports & PanoramaTour)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import DxfParser from "dxf-parser";
import { PDFDocument } from "pdf-lib";
import { suggestCabinetsForFloorplan } from "../src/lib/home/cabinet/presets";
import { findItem } from "../src/lib/home/catalog";
import { pointInPolygon, validate } from "../src/lib/home/layout";
import { MARKETS } from "../src/lib/home/markets";
import {
  buildSheetPackSummary,
  CONSTRUCTION_PACK_DXF_LAYERS,
  CONSTRUCTION_SHEETS,
  exportConstructionPackDxf,
  exportConstructionPackPdf,
} from "../src/lib/home/plan2d/sheetPack";
import { PRESETS } from "../src/lib/home/presets";
import {
  applyStyleTheme,
  compareStyleThemes,
  computeThemeCostBreakdown,
  getBudgetSandboxBounds,
  optimizeForBudget,
  STYLE_THEME_IDS,
  STYLE_THEMES,
} from "../src/lib/home/themes";
import {
  isThemeTool,
  runThemeTool,
  THEME_TOOL_DEFS,
  THEME_TOOL_NAMES,
} from "../src/lib/home/themes/agentTools";
import {
  azimuthBetween,
  buildTourGraph,
  getTourLightingPalette,
  projectHotspotToViewport,
} from "../src/lib/home/tour";
import type { Design } from "../src/lib/home/types";

function makeSampleDesign(opts: { market?: string; withCabinets?: boolean; withHeating?: boolean } = {}): Design {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const living = fp.rooms.find((r) => r.id === "living")!;
  const master = fp.rooms.find((r) => r.id === "master")!;
  const bed2 = fp.rooms.find((r) => r.id === "bed2")!;

  const lx = (Math.min(...living.polygon.map((p) => p.x)) + Math.max(...living.polygon.map((p) => p.x))) / 2;
  const lz = (Math.min(...living.polygon.map((p) => p.z)) + Math.max(...living.polygon.map((p) => p.z))) / 2;
  const mx = (Math.min(...master.polygon.map((p) => p.x)) + Math.max(...master.polygon.map((p) => p.x))) / 2;
  const mz = (Math.min(...master.polygon.map((p) => p.z)) + Math.max(...master.polygon.map((p) => p.z))) / 2;
  const bx = (Math.min(...bed2.polygon.map((p) => p.x)) + Math.max(...bed2.polygon.map((p) => p.x))) / 2;
  const bz = (Math.min(...bed2.polygon.map((p) => p.z)) + Math.max(...bed2.polygon.map((p) => p.z))) / 2;

  return {
    id: "SECRET_DESIGN_ID_STAGE7_9991",
    homeId: "SECRET_HOME_ID_STAGE7_8881",
    createdAt: 1732400000000,
    market: opts.market ?? "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    finishes: { wallColor: "#f6f3ee", wallpaper: "plain", floor: "oak" },
    ...(opts.withCabinets ? { cabinets: suggestCabinetsForFloorplan(fp, 2.6) } : {}),
    electric: {
      smartLevel: "ready",
      waterHeater: "instant",
      kitchen: ["hob", "oven"],
      laundry: ["washer"],
      install: "concealed",
      ceilingH: 2.6,
      ...(opts.withHeating ? { heating: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 200 } } : {}),
    },
    utilityPoints: [
      { kind: "panel", x: lx + 1.5, z: lz - 1.8 },
      { kind: "supply", x: 3.1, z: -2.8 },
      { kind: "stack", x: 3.2, z: -2.6 },
    ],
    north: 35,
    placements: [
      { uid: "u-sofa", itemId: "SOF-JP-3", roomId: "living", x: lx - 1.2, z: lz, rot: 0 },
      { uid: "u-cof", itemId: "TBL-COF-OAK", roomId: "living", x: lx - 1.2, z: lz + 1.15, rot: 0 },
      { uid: "u-din", itemId: "TBL-DIN-4", roomId: "living", x: lx + 1.4, z: lz, rot: 0 },
      { uid: "u-bed1", itemId: "BED-Q-OAK", roomId: "master", x: mx, z: mz, rot: 0 },
      { uid: "u-bed2", itemId: "BED-Q-PINE", roomId: "bed2", x: bx, z: bz, rot: 0 },
    ],
    messages: [],
    notes: [],
  };
}

test("Stage 7 Themes: all 5 curated themes apply non-destructively with valid geometry, coordinated specs & side-by-side comparison", () => {
  assert.equal(STYLE_THEMES.length, 5);
  assert.deepEqual(
    STYLE_THEMES.map((t) => t.id),
    [...STYLE_THEME_IDS],
  );

  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const orig = makeSampleDesign({ withCabinets: true });
  const origSnapshot = JSON.stringify(orig);

  const totals = new Map<string, number>();

  for (const themeId of STYLE_THEME_IDS) {
    const res = applyStyleTheme(orig, themeId);

    // Non-destructive check
    assert.equal(JSON.stringify(orig), origSnapshot, "applyStyleTheme must not mutate input design");

    // Finishes, tiling, cabinets, and future-compatible themeMeta populated
    assert.equal(res.design.themeMeta?.themeId, themeId);
    assert.ok(res.design.themeMeta?.ceilingStyle);
    assert.ok(res.design.themeMeta?.lightingMood);
    assert.ok((res.design.themeMeta?.colorTempK ?? 0) >= 2700);
    assert.ok(res.design.tiling?.rooms && Object.keys(res.design.tiling.rooms).length === fp.rooms.length);
    assert.ok(res.design.cabinets?.items.length === orig.cabinets?.items.length);

    // Kitchen custom cabinets preserve moisture-resistant wetMaterial
    for (const cab of res.design.cabinets!.items) {
      if (cab.kind.startsWith("kitchen_")) {
        assert.equal(cab.material, res.theme.cabinets.wetMaterial);
      }
    }

    // All restyled placements remain geometrically valid & collision-free
    for (const p of res.design.placements) {
      const others = res.design.placements.filter((q) => q.uid !== p.uid);
      assert.equal(validate(fp, others, p).ok, true, `Placement ${p.uid} (${p.itemId}) invalid under theme ${themeId}`);
    }

    // Cost breakdown arithmetic invariant (5 non-overlapping buckets: hardDecor + tiling + cabinets + furniture + mep)
    const sumParts =
      Math.round(
        (res.cost.hardDecorLocal + res.cost.tilingLocal + res.cost.cabinetsLocal + res.cost.furnitureLocal + res.cost.mepLocal) * 100,
      ) / 100;
    assert.ok(Math.abs(sumParts - res.cost.totalLocal) < 0.05);
    assert.ok(res.cost.hardDecorLocal > 0);
    assert.ok(res.cost.tilingLocal > 0);
    assert.ok(res.cost.cabinetsLocal > 0);
    assert.ok(res.cost.furnitureLocal > 0);
    assert.ok(res.cost.mepLocal > 0);

    // Side-by-side comparison includes all 5 themes
    assert.equal(res.comparison.length, 5);
    assert.ok(res.explain.length >= 2);
    for (const exp of res.explain) {
      assert.ok(exp.en && exp["zh-Hans"] && exp["zh-Hant"] && exp.ja);
    }

    totals.set(themeId, res.cost.totalLocal);
  }

  // Senior practical theme should upgrade sofa & bed to high-seat accessible variants (>= 45cm)
  const seniorRes = applyStyleTheme(orig, "senior_practical", { includeComparison: false });
  const seniorSofa = findItem(seniorRes.design.placements.find((p) => p.uid === "u-sofa")!.itemId)!;
  const seniorBed = findItem(seniorRes.design.placements.find((p) => p.uid === "u-bed1")!.itemId)!;
  assert.ok((seniorSofa.seatH ?? 0) >= 0.45, `Expected senior sofa seatH >= 0.45, got ${seniorSofa.seatH}`);
  assert.ok((seniorBed.seatH ?? 0) >= 0.45, `Expected senior bed seatH >= 0.45, got ${seniorBed.seatH}`);
  assert.equal(seniorRes.design.tiling?.rooms?.kitchen?.presetId, "antislip-300");

  // Light French (Shaker + Blum + Walnut + French moulding) should cost more than Senior Practical (flat + ceramic 600 + DTC)
  assert.ok(
    totals.get("light_french")! > totals.get("senior_practical")!,
    `Expected light_french (${totals.get("light_french")}) > senior_practical (${totals.get("senior_practical")})`,
  );

  // Multi-market verification across all 7 supported markets
  for (const m of MARKETS) {
    const cost = computeThemeCostBreakdown(orig, m.code);
    assert.equal(cost.market, m.code);
    assert.equal(cost.currency, m.currency);
    assert.ok(cost.totalLocal > 0);
  }
});

test("Stage 7 Budget Sandbox: tier presets, exact numeric target, below-floor handling & transparent 4-lang trade-offs", () => {
  const orig = makeSampleDesign({ market: "SG", withCabinets: true });
  const bounds = getBudgetSandboxBounds(orig, "SG");

  assert.equal(bounds.currency, "SGD");
  assert.ok(bounds.minLocal > 0);
  assert.ok(bounds.minLocal <= bounds.standardLocal);
  assert.ok(bounds.standardLocal <= bounds.maxLocal);
  assert.ok(bounds.maxLocal > bounds.minLocal, "Premium ceiling must strictly exceed economy floor");

  // 1. Economy preset
  const eco = optimizeForBudget(orig, "economy", "SG");
  assert.equal(eco.tier, "economy");
  assert.equal(eco.reachedTarget, true);
  assert.ok(Math.abs(eco.optimizedTotalLocal - bounds.minLocal) < 1);
  assert.ok(eco.tradeoffs.length >= 4);
  // Humid SG market protects kitchen base/wall cabinets with moisture-resistant plywood even in economy
  for (const cab of eco.design.cabinets!.items) {
    if (cab.kind.startsWith("kitchen_")) {
      assert.equal(cab.material, "plywood_multi");
    }
  }

  // 2. Premium preset
  const prem = optimizeForBudget(orig, "premium", "SG");
  assert.equal(prem.tier, "premium");
  assert.equal(prem.reachedTarget, true);
  assert.ok(prem.optimizedTotalLocal > eco.optimizedTotalLocal);

  // 3. Exact numeric midpoint target
  const midTarget = Math.round((bounds.minLocal + bounds.maxLocal) * 0.48);
  const mid = optimizeForBudget(orig, midTarget, "SG");
  assert.equal(mid.reachedTarget, true);
  assert.ok(mid.optimizedTotalLocal <= midTarget + 1);
  assert.ok(mid.optimizedTotalLocal >= bounds.minLocal - 1);
  for (const trItem of mid.tradeoffs) {
    assert.ok(trItem.reason.en && trItem.reason["zh-Hans"] && trItem.reason["zh-Hant"] && trItem.reason.ja);
  }

  // 4. Below-floor target reports reachedTarget=false gracefully
  const impossible = optimizeForBudget(orig, Math.round(bounds.minLocal * 0.4), "SG");
  assert.equal(impossible.reachedTarget, false);
  assert.ok(Math.abs(impossible.optimizedTotalLocal - bounds.minLocal) < 1);
});

test("Stage 7 Standalone Agent Tools: apply_style_theme, compare_style_themes & optimize_budget_sandbox", () => {
  assert.deepEqual([...THEME_TOOL_NAMES], ["apply_style_theme", "compare_style_themes", "optimize_budget_sandbox"]);
  assert.equal(THEME_TOOL_DEFS.length, 3);
  assert.equal(isThemeTool("apply_style_theme"), true);
  assert.equal(isThemeTool("unknown_tool"), false);

  const d = makeSampleDesign({ withCabinets: true });

  // Compare themes (read-only)
  const cmp = runThemeTool("compare_style_themes", {}, { design: d });
  assert.equal(cmp.ok, true);
  assert.equal((cmp.data as { themes: unknown[] }).themes.length, 5);
  assert.equal(d.themeMeta, undefined, "compare_style_themes must not mutate design");

  // Apply theme
  const app = runThemeTool("apply_style_theme", { theme_id: "japandi_wabi" }, { design: d });
  assert.equal(app.ok, true);
  assert.equal((d as Design).themeMeta?.themeId, "japandi_wabi");
  assert.equal(d.finishes?.wallpaper, "linen");
  assert.equal(app.artifact?.kind, "design");

  // Optimize budget sandbox
  const opt = runThemeTool("optimize_budget_sandbox", { tier: "economy", apply: true }, { design: d });
  assert.equal(opt.ok, true);
  assert.equal((opt.data as { tier: string; applied: boolean }).tier, "economy");
  assert.equal((opt.data as { applied: boolean }).applied, true);

  // Invalid theme rejected cleanly
  const bad = runThemeTool("apply_style_theme", { theme_id: "cyberpunk_neon" }, { design: d });
  assert.equal(bad.ok, false);
});

test("Stage 7 Tour Graph: multi-room reachability, bidirectional doorway hotspots, azimuth math & projection", () => {
  // Check azimuth cardinal directions
  assert.equal(azimuthBetween({ x: 0, z: 0 }, { x: 0, z: -2 }), 0); // North (-Z)
  assert.equal(azimuthBetween({ x: 0, z: 0 }, { x: 2, z: 0 }), 90); // East (+X)
  assert.equal(azimuthBetween({ x: 0, z: 0 }, { x: 0, z: 2 }), 180); // South (+Z)
  assert.equal(azimuthBetween({ x: 0, z: 0 }, { x: -2, z: 0 }), 270); // West (-X)

  // Every built-in multi-room preset must have 100% room reachability & valid interior viewpoints
  for (const fp of PRESETS) {
    const graph = buildTourGraph(fp);
    assert.equal(graph.nodes.length, fp.rooms.length, `Node count mismatch for ${fp.id}`);
    assert.equal(graph.allReachable, true, `Expected all rooms reachable in ${fp.id}, got components: ${JSON.stringify(graph.connectedComponents)}`);
    assert.equal(graph.connectedComponents.length, 1);
    assert.ok(graph.nodeById[graph.startRoomId], `Invalid startRoomId in ${fp.id}`);

    for (const node of graph.nodes) {
      const room = fp.rooms.find((r) => r.id === node.roomId)!;
      assert.equal(pointInPolygon(node.center, room.polygon), true, `Viewpoint outside room ${room.id} in ${fp.id}`);
      for (const hs of node.hotspots) {
        assert.ok(hs.azimuthDeg >= 0 && hs.azimuthDeg < 360);
        assert.ok(hs.distanceM > 0);
        // Bidirectional check: target room must have a hotspot back to current room
        const targetNode = graph.nodeById[hs.toRoomId];
        assert.ok(targetNode, `Missing target node ${hs.toRoomId}`);
        assert.ok(
          targetNode.hotspots.some((rev) => rev.toRoomId === node.roomId),
          `Missing reverse hotspot from ${hs.toRoomId} back to ${node.roomId} in ${fp.id}`,
        );
      }
    }
  }

  // Multi-point sliding doors in sg-condo-2br (balcony <-> living has 3 door points) merge into 1 hotspot
  const condo = PRESETS.find((p) => p.id === "sg-condo-2br")!;
  const condoGraph = buildTourGraph(condo);
  const livingToBalcony = condoGraph.nodeById.living.hotspots.filter((h) => h.toRoomId === "balcony");
  assert.equal(livingToBalcony.length, 1);

  // Spherical projection: hotspot directly ahead is centered & visible; directly behind is hidden
  const ahead = projectHotspotToViewport(90, -5, 90, -5, 78);
  assert.equal(ahead.visible, true);
  assert.ok(Math.abs(ahead.xPct - 50) < 0.5);
  assert.ok(Math.abs(ahead.yPct - 50) < 0.5);

  const behind = projectHotspotToViewport(270, -5, 90, -5, 78);
  assert.equal(behind.visible, false);

  // Day vs evening palette
  const dayPal = getTourLightingPalette("day");
  const evePal = getTourLightingPalette("evening", { themeId: "japandi_wabi", colorTempK: 2700 });
  assert.ok(evePal.lampGlowAlpha > dayPal.lampGlowAlpha);
  assert.equal(evePal.colorTempK, 2700);
});

test("Stage 7 6-Sheet Construction Pack: 6-page PDF generation & layered DXF roundtrip parse via dxf-parser", async () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const design = applyStyleTheme(makeSampleDesign({ withCabinets: true, withHeating: true }), "cream_wood").design;

  const summary = buildSheetPackSummary({
    fp,
    projectName: fp.name["zh-Hans"], // test CJK safe handling
    market: design.market,
    lang: "zh-Hans",
    units: "metric",
    placements: design.placements,
    tiling: design.tiling,
    cabinets: design.cabinets,
    themeMeta: design.themeMeta,
    electricSettings: design.electric,
    utilityPoints: design.utilityPoints,
    northDeg: design.north,
  });

  assert.equal(summary.sheetCount, 6);
  assert.equal(CONSTRUCTION_SHEETS.length, 6);
  assert.deepEqual(
    summary.sheets.map((s) => s.sheetNo),
    ["01/06", "02/06", "03/06", "04/06", "05/06", "06/06"],
  );
  assert.ok(summary.lightingFixtureCount > 0);
  assert.ok(summary.tileSpecCount > 0);
  assert.ok(summary.cabinetCount > 0);

  // 1. Export 6-page PDF (with cabinets + heating)
  const pdfBytes = await exportConstructionPackPdf({
    fp,
    projectName: fp.name.en,
    market: design.market,
    lang: "en",
    units: "metric",
    placements: design.placements,
    tiling: design.tiling,
    cabinets: design.cabinets,
    themeMeta: design.themeMeta,
    electricSettings: design.electric,
    utilityPoints: design.utilityPoints,
    northDeg: design.north,
  });

  assert.ok(pdfBytes instanceof Uint8Array);
  assert.ok(pdfBytes.byteLength > 8000, `Expected substantial 6-sheet PDF, got ${pdfBytes.byteLength} bytes`);
  assert.equal(Buffer.from(pdfBytes.slice(0, 5)).toString("ascii"), "%PDF-");

  const loadedPdf = await PDFDocument.load(pdfBytes);
  assert.equal(loadedPdf.getPageCount(), 6, "6-sheet construction pack PDF must have exactly 6 pages");

  // 2. Also verify graceful fallback when NO custom cabinets & imperial units (US market)
  const noCabDesign = makeSampleDesign({ market: "US", withCabinets: false, withHeating: false });
  const pdfNoCab = await exportConstructionPackPdf({
    fp,
    projectName: "US Residence — 测试户型",
    market: "US",
    lang: "ja",
    units: "imperial",
    placements: noCabDesign.placements,
    electricSettings: noCabDesign.electric,
  });
  const loadedNoCab = await PDFDocument.load(pdfNoCab);
  assert.equal(loadedNoCab.getPageCount(), 6);

  // 3. Export layered ASCII DXF and parse via dxf-parser
  const dxfStr = exportConstructionPackDxf({
    fp,
    projectName: fp.name.en,
    market: design.market,
    lang: "en",
    units: "metric",
    placements: design.placements,
    tiling: design.tiling,
    cabinets: design.cabinets,
    themeMeta: design.themeMeta,
    electricSettings: design.electric,
    utilityPoints: design.utilityPoints,
    northDeg: design.north,
  });

  const parser = new DxfParser();
  const parsed = parser.parseSync(dxfStr);
  assert.ok(parsed, "dxf-parser must parse 6-sheet construction pack DXF cleanly");
  assert.ok(parsed.entities.length > 50, `Expected >50 DXF entities, got ${parsed.entities.length}`);

  const usedLayers = new Set(parsed.entities.map((e) => e.layer));
  for (const requiredLayer of [
    "A-WALL",
    "A-ROOM",
    "A-ROOM-TEXT",
    "A-DOOR",
    "A-DIM",
    "A-FURN",
    "A-TILE",
    "A-TILE-TEXT",
    "A-CEIL",
    "E-LIGHT",
    "E-ELEC",
    "P-WATER",
    "P-DRAIN",
    "H-HEAT",
    "A-CAB",
    "A-ELEV",
    "A-TITLE",
  ]) {
    assert.ok(usedLayers.has(requiredLayer), `Expected DXF layer ${requiredLayer} to be populated`);
  }
  assert.ok(CONSTRUCTION_PACK_DXF_LAYERS.length >= 18);
});

test("Stage 7 Privacy: share-mode construction pack & PanoramaTour never leak designId or homeId", async () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const secretDesign = makeSampleDesign({ withCabinets: true });

  // Simulate exact share-mode props passed by ExportView.tsx when mode === "share"
  const sharePdf = await exportConstructionPackPdf({
    fp,
    projectName: fp.name.en,
    market: secretDesign.market,
    lang: "en",
    units: "metric",
    placements: secretDesign.placements,
    tiling: secretDesign.tiling,
    cabinets: secretDesign.cabinets,
    themeMeta: secretDesign.themeMeta,
    electricSettings: secretDesign.electric,
    utilityPoints: secretDesign.utilityPoints,
  });
  const shareDxf = exportConstructionPackDxf({
    fp,
    projectName: fp.name.en,
    market: secretDesign.market,
    lang: "en",
    units: "metric",
    placements: secretDesign.placements,
    tiling: secretDesign.tiling,
    cabinets: secretDesign.cabinets,
    themeMeta: secretDesign.themeMeta,
    electricSettings: secretDesign.electric,
    utilityPoints: secretDesign.utilityPoints,
  });

  const pdfAscii = Buffer.from(sharePdf).toString("latin1");
  for (const secret of [secretDesign.id, secretDesign.homeId!]) {
    assert.ok(!pdfAscii.includes(secret), `Share-mode 6-sheet PDF leaked secret: ${secret}`);
    assert.ok(!shareDxf.includes(secret), `Share-mode 6-sheet DXF leaked secret: ${secret}`);
  }

  // Static guard: PanoramaTour.tsx must never reference designId or /api/designs/
  const tourSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/home/PanoramaTour.tsx"),
    "utf8",
  );
  assert.ok(!tourSrc.includes("designId"), "PanoramaTour must never accept or reference designId");
  assert.ok(!tourSrc.includes("/api/designs/"), "PanoramaTour must never call private /api/designs/ endpoints");

  // Static guard: ExportView.tsx preserves owner-gated filenameBase for share mode
  const exportSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/home/ExportView.tsx"),
    "utf8",
  );
  assert.ok(
    exportSrc.includes('filenameBase={owner ? `kanshan-${d.id}` : `kanshan-${fp.id}`}'),
    "ExportView must gate designId out of filenameBase in share mode",
  );
});
