// Native TypeScript tiling & material takeoff engine unit tests: npx tsx --test scripts/tiling.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { findItem } from "../src/lib/home/catalog";
import { applyConversationPlan } from "../src/lib/home/conversation";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { wallElevation as elecWallElevation } from "../src/lib/home/electric/elevation";
import { wallIndex as elecWallIndex } from "../src/lib/home/electric/walls";
import { autoPlace } from "../src/lib/home/layout";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { PRESETS } from "../src/lib/home/presets";
import { areaSqFt, classify, normaliseLines, parseRenoText, reviewRenoQuote } from "../src/lib/home/renoQuote";
import { createDesign, createDesignInHome, loadDesign, updateDesign } from "../src/lib/home/store";
import {
  clipTileToConvexParts,
  convexDecompose,
  defaultRoomFloorTiling,
  defaultTilingSettings,
  findTilingPreset,
  floorFromPreset,
  mergeTilingSettings,
  offsetPolygonInward,
  optimizeAllOrigins,
  optimizeGroupOrigin,
  packOffcuts,
  paveMergeGroup,
  polygonArea,
  prepareRoom,
  rectMinusHoles,
  tilingPlan,
  type RoomFloorTiling,
} from "../src/lib/home/tiling";
import type { Design, Floorplan, Placement, Pt } from "../src/lib/home/types";
import { wallElevation, wallIndex } from "../src/lib/home/walls";
import { runTool } from "../src/lib/agent/tools";
import { buildRenderScene } from "../src/lib/render/scene";

process.env.KANSHAN_DB = ":memory:";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;

function makeTwoRoomPlan(): Floorplan {
  return {
    id: "test-2rm",
    name: { en: "Two Room", "zh-Hans": "两房", "zh-Hant": "兩房", ja: "2室" },
    blurb: { en: "test", "zh-Hans": "test", "zh-Hant": "test", ja: "test" },
    source: "unit-test",
    rooms: [
      {
        id: "r1",
        name: { en: "Living", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
        kind: "living",
        polygon: [{ x: 0, z: 0 }, { x: 3.0, z: 0 }, { x: 3.0, z: 2.4 }, { x: 0, z: 2.4 }],
        area: 7.2,
      },
      {
        id: "r2",
        name: { en: "Hall", "zh-Hans": "走廊", "zh-Hant": "走廊", ja: "廊下" },
        kind: "other",
        polygon: [{ x: 3.0, z: 0 }, { x: 5.0, z: 0 }, { x: 5.0, z: 2.4 }, { x: 3.0, z: 2.4 }],
        area: 4.8,
      },
    ],
    doors: [
      { id: "d-entry", x: 1.5, z: 0, rad: 0 },
      { id: "d-mid", x: 3.0, z: 1.2, rad: 0 },
    ],
    bounds: { minX: 0, maxX: 5.0, minZ: 0, maxZ: 2.4 },
  };
}

test("shared walls.ts re-exports match electric/walls.ts and electric/elevation.ts", () => {
  assert.equal(wallIndex, elecWallIndex);
  assert.equal(wallElevation, elecWallElevation);
  const idx = wallIndex(hdb);
  assert.equal(idx.byRoom.size, hdb.rooms.length);
  assert.ok(idx.shared.length > 0);
});

test("2D geometry: inward offset, concave L-room decomposition + clipping, and rectMinusHoles", () => {
  // Inward offset of a 4m × 3m room by 10mm (0.01m) yields 3.98m × 2.98m
  const rect: Pt[] = [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 3 }, { x: 0, z: 3 }];
  const inset = offsetPolygonInward(rect, 0.01);
  assert.ok(Math.abs(polygonArea(inset) - 3.98 * 2.98) < 1e-4);

  // Concave L-shaped polygon: (0,0)-(4,0)-(4,2)-(2,2)-(2,4)-(0,4), area = 4*2 + 2*2 = 12 m²
  const lRoom: Pt[] = [
    { x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 2 },
    { x: 2, z: 2 }, { x: 2, z: 4 }, { x: 0, z: 4 },
  ];
  assert.ok(Math.abs(polygonArea(lRoom) - 12) < 1e-6);
  const parts = convexDecompose(lRoom);
  assert.ok(parts.length >= 2, "concave L-shape decomposes into multiple convex triangles");
  const sumPartArea = parts.reduce((s, p) => s + polygonArea(p), 0);
  assert.ok(Math.abs(sumPartArea - 12) < 1e-5);

  // Tile covering the concave notch [1.5, 2.5] × [1.5, 2.5] should clip to 0.75 m² (missing top-right 0.5×0.5)
  const tile: Pt[] = [{ x: 1.5, z: 1.5 }, { x: 2.5, z: 1.5 }, { x: 2.5, z: 2.5 }, { x: 1.5, z: 2.5 }];
  const clipped = clipTileToConvexParts(tile, parts);
  assert.ok(Math.abs(clipped.areaM2 - 0.75) < 1e-4, `expected 0.75, got ${clipped.areaM2}`);

  // Wall rectangle 4m × 2.6m minus a 0.9m × 2.1m door and 1.2m × 1.0m window
  const solid = rectMinusHoles(4, 0, 2.6, [
    { x0: 0.5, y0: 0, x1: 1.4, y1: 2.1 },
    { x0: 2.2, y0: 0.9, x1: 3.4, y1: 1.9 },
  ]);
  const solidArea = solid.reduce((s, r) => s + (r.x1 - r.x0) * (r.y1 - r.y0), 0);
  const expected = 4 * 2.6 - 0.9 * 2.1 - 1.2 * 1.0;
  assert.ok(Math.abs(solidArea - expected) < 1e-5);
});

test("all 4 floor paving patterns (straight, brick, stagger_369, diagonal) cover room accurately", () => {
  const fp: Floorplan = {
    id: "single",
    name: { en: "Single", "zh-Hans": "单间", "zh-Hant": "單間", ja: "単室" },
    blurb: { en: "test", "zh-Hans": "test", "zh-Hant": "test", ja: "test" },
    source: "test",
    rooms: [{
      id: "r1",
      name: { en: "Room", "zh-Hans": "房间", "zh-Hant": "房間", ja: "部屋" },
      kind: "living",
      polygon: [{ x: 0, z: 0 }, { x: 3.2, z: 0 }, { x: 3.2, z: 2.4 }, { x: 0, z: 2.4 }],
      area: 7.68,
    }],
    doors: [],
    bounds: { minX: 0, maxX: 3.2, minZ: 0, maxZ: 2.4 },
  };
  const baseSpec: RoomFloorTiling = {
    ...floorFromPreset(findTilingPreset("porcelain-800")!),
    groutMm: 0,
    expansionGapMm: 0,
    originX: 0,
    originZ: 0,
  };

  // Straight: 3.2m × 2.4m with exact 800×800mm zero-grout -> exactly 4 × 3 = 12 full tiles, 0 cuts
  const straight = tilingPlan({ fp, settings: { rooms: { r1: { ...baseSpec, pattern: "straight" } } } });
  assert.equal(straight.rooms[0].fullCount, 12);
  assert.equal(straight.rooms[0].cutCount, 0);

  // Brick 1/2 stagger: odd row shifts by 400mm -> adds cut pieces on left/right edges while area matches 7.68 m²
  const brick = tilingPlan({ fp, settings: { rooms: { r1: { ...baseSpec, pattern: "brick" } } } });
  assert.ok(brick.rooms[0].cutCount > 0, "brick stagger produces edge cuts");
  const brickArea = brick.rooms[0].tiles.reduce((s, t) => s + t.areaM2, 0);
  assert.ok(Math.abs(brickArea - 7.68) < 0.02, `brick covered area ${brickArea}`);

  // 369 1/3 stagger
  const s369 = tilingPlan({ fp, settings: { rooms: { r1: { ...baseSpec, pattern: "stagger_369" } } } });
  assert.ok(s369.rooms[0].cutCount > 0);
  const s369Area = s369.rooms[0].tiles.reduce((s, t) => s + t.areaM2, 0);
  assert.ok(Math.abs(s369Area - 7.68) < 0.02);

  // Diagonal 45°
  const diag = tilingPlan({ fp, settings: { rooms: { r1: { ...baseSpec, pattern: "diagonal" } } } });
  assert.ok(diag.rooms[0].fullCount > 0 && diag.rooms[0].cutCount > 0);
  const diagArea = diag.rooms[0].tiles.reduce((s, t) => s + t.areaM2, 0);
  assert.ok(Math.abs(diagArea - 7.68) < 0.03, `diagonal covered area ${diagArea}`);
});

test("cross-door continuous paving merges lattice and never double-counts doorway tiles", () => {
  const fp = makeTwoRoomPlan();
  const spec: RoomFloorTiling = {
    ...floorFromPreset(findTilingPreset("porcelain-800")!),
    groutMm: 0,
    expansionGapMm: 0,
    originX: 0,
    originZ: 0,
  };
  // Total combined room is 5.0m × 2.4m. Shared wall is at x = 3.0m!
  // With 800mm tiles starting at x=0: cols span [0,0.8], [0.8,1.6], [1.6,2.4], [2.4,3.2] (STRADDLES x=3.0!), [3.2,4.0], [4.0,4.8], [4.8,5.0]
  // So col 3 ([2.4, 3.2]) crosses the doorway across all 3 rows!
  // In continuous mode: 7 columns × 3 rows = 21 total tiles (no double counting of col 3!).
  const cont = tilingPlan({
    fp,
    settings: {
      rooms: { r1: spec, r2: spec },
      doors: { "d-mid": "continuous" },
    },
  });
  assert.equal(cont.mergeGroups.length, 1);
  assert.deepEqual(cont.mergeGroups[0].sort(), ["r1", "r2"]);
  const contTotal = cont.rooms.reduce((s, r) => s + r.fullCount + r.cutCount, 0);
  assert.equal(contTotal, 21, `continuous paving must count straddling doorway tiles once (expected 21, got ${contTotal})`);
  assert.equal(cont.bom.thresholdCount, 0);

  // In threshold mode: rooms are separate -> r1 uses 4×3=12 tiles, r2 uses 3×3=9 (or 4×3=12 if unaligned)
  // Specifically r1=[0,3.0] needs ceil(3.0/0.8)=4 cols -> 12 tiles; r2=[3.0,5.0] with origin 3.0 needs ceil(2.0/0.8)=3 cols -> 9,
  // or with origin 0 on both (align) r2 starts at 2.4..3.2 so r2 uses 4 cols -> 12+12=24 tiles (3 extra cut tiles compared to continuous 21!).
  const aligned = tilingPlan({
    fp,
    settings: {
      rooms: { r1: spec, r2: spec },
      doors: { "d-mid": "align" },
    },
  });
  assert.equal(aligned.mergeGroups.length, 2);
  const alignedTotal = aligned.rooms.reduce((s, r) => s + r.fullCount + r.cutCount, 0);
  assert.equal(alignedTotal, 24);
  assert.ok(contTotal < alignedTotal, "continuous deduplication eliminates double counting at doorway");

  const thresh = tilingPlan({
    fp,
    settings: {
      rooms: { r1: spec, r2: spec },
      doors: { "d-mid": "threshold" },
    },
  });
  assert.equal(thresh.bom.thresholdCount, 1);

  const strip = tilingPlan({
    fp,
    settings: {
      rooms: { r1: spec, r2: spec },
      doors: { "d-mid": "strip" },
    },
  });
  assert.equal(strip.bom.stripCount, 1);
});

test("deterministic origin optimizer reduces narrow slivers with doorway anchor & doorless corner fallback", () => {
  // Room 3.26m × 2.46m with 800×800mm tile and origin (0,0) leaves ugly 60mm slivers along both far walls!
  const fp: Floorplan = {
    id: "sliver-test",
    name: { en: "Sliver", "zh-Hans": "窄条测试", "zh-Hant": "窄條測試", ja: "細幅テスト" },
    blurb: { en: "test", "zh-Hans": "test", "zh-Hant": "test", ja: "test" },
    source: "test",
    rooms: [{
      id: "living",
      name: { en: "Living", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
      kind: "living",
      polygon: [{ x: 0, z: 0 }, { x: 3.26, z: 0 }, { x: 3.26, z: 2.46 }, { x: 0, z: 2.46 }],
      area: 8.02,
    }],
    doors: [{ id: "d1", x: 1.63, z: 0, rad: 0 }],
    bounds: { minX: 0, maxX: 3.26, minZ: 0, maxZ: 2.46 },
  };
  const badSpec: RoomFloorTiling = {
    ...floorFromPreset(findTilingPreset("porcelain-800")!),
    groutMm: 2,
    expansionGapMm: 0,
    originX: 0,
    originZ: 0,
  };
  const beforePlan = tilingPlan({ fp, settings: { rooms: { living: badSpec } } });
  assert.ok(beforePlan.rooms[0].sliverCount > 0, "unoptimized origin should have narrow 60mm slivers");

  const opt = optimizeAllOrigins(fp, { rooms: { living: badSpec } });
  assert.ok(opt.sliversAfter < opt.sliversBefore, `expected slivers to decrease (${opt.sliversBefore} -> ${opt.sliversAfter})`);
  assert.equal(opt.sliversAfter, 0, "centered/nudged origin eliminates all 60mm slivers by splitting evenly into ~430mm edge cuts");

  // Doorless room fallback
  const doorless: Floorplan = { ...fp, doors: [] };
  const wIdx = wallIndex(doorless);
  const pr = prepareRoom(doorless.rooms[0], badSpec, doorless, wIdx);
  const res = optimizeGroupOrigin([pr], [], badSpec, "living");
  assert.equal(res.anchorReason, "corner");
  assert.ok(res.after.sliverCount < res.before.sliverCount);
});

test("2D guillotine offcut packer respects kerf, minOffcut, grain orientation, and diagonal pairing", () => {
  // Two 390×800mm strips fit into a single 800×800mm tile with 3mm kerf (390 + 3 + 390 = 783 <= 800)
  const p1 = packOffcuts([{ w: 390, h: 800 }, { w: 390, h: 800 }], 800, 800, { kerfMm: 3, minOffcutMm: 40 });
  assert.equal(p1.sheetsUsed, 1);
  assert.equal(p1.offcutSaved, 1);

  // Two 400×800mm strips CANNOT fit in 800×800mm once 3mm kerf is enforced (400 + 3 + 400 = 803 > 800)
  const p2 = packOffcuts([{ w: 400, h: 800 }, { w: 400, h: 800 }], 800, 800, { kerfMm: 3, minOffcutMm: 40 });
  assert.equal(p2.sheetsUsed, 2);
  assert.equal(p2.offcutSaved, 0);

  // Four 380×380mm corner squares pack into ONE 800×800mm tile!
  const p3 = packOffcuts(
    [{ w: 380, h: 380 }, { w: 380, h: 380 }, { w: 380, h: 380 }, { w: 380, h: 380 }],
    800, 800, { kerfMm: 3, minOffcutMm: 40 },
  );
  assert.equal(p3.sheetsUsed, 1);
  assert.equal(p3.offcutSaved, 3);

  // Grain-preserving: a 250×700mm strip cannot be rotated into a 700×250mm remaining strip
  const p4 = packOffcuts([{ w: 800, h: 500 }, { w: 250, h: 700 }], 800, 800, { kerfMm: 3, minOffcutMm: 40 });
  assert.equal(p4.sheetsUsed, 2);
  assert.equal(p4.offcutSaved, 0);

  // Diagonal triangle pairing: 4 small diagonal edge triangles pair into 2 full tiles
  const p5 = packOffcuts(
    Array.from({ length: 4 }, () => ({ w: 400, h: 400, isDiagonal: true })),
    800, 800, { kerfMm: 3 },
  );
  assert.equal(p5.sheetsUsed, 2);
  assert.equal(p5.offcutSaved, 2);
});

test("wall tiling subtracts openings and counts MEP electrical/plumbing drill holes via wallElevation()", () => {
  const placements: Placement[] = [];
  const put = (uid: string, itemId: string, roomId: string) => {
    const p = autoPlace(hdb, placements, uid, itemId, roomId);
    if (p) placements.push(p);
  };
  put("sofa", "SOF-JP-3", "living");
  put("bed", "BED-Q-OAK", "master");

  const utilityPoints = [
    { kind: "panel" as const, x: hdb.doors[0].x + 0.6, z: hdb.doors[0].z + 0.2 },
    { kind: "supply" as const, x: 7.5, z: 0.2 },
    { kind: "stack" as const, x: 7.6, z: 4.6 },
  ];
  const elec = electricalPlan({ fp: hdb, placements, utilityPoints, market: "SG", lookup: findItem });
  const plumb = plumbingPlan({ fp: hdb, utilityPoints, market: "SG" });
  const plan = tilingPlan({ fp: hdb, placements, lookup: findItem, elecPlan: elec, plumbPlan: plumb });

  // Kitchen + both bathrooms should have wall faces tiled by default
  assert.ok(plan.walls.length >= 8, `expected wet-zone wall faces, got ${plan.walls.length}`);
  assert.ok(plan.walls.some((w) => w.openingAreaM2 > 0), "wall openings (doors/windows) are subtracted");
  for (const w of plan.walls) {
    assert.ok(Math.abs(w.grossAreaM2 - w.openingAreaM2 - w.netAreaM2) < 0.02);
  }
  assert.ok(plan.bom.drillHoleCount > 0, `expected MEP drill holes on kitchen/bath tiled walls, got ${plan.bom.drillHoleCount}`);

  // Unified spec codes present (CT*, WD*, WT*)
  const codes = plan.bom.lines.map((l) => l.specCode);
  assert.ok(codes.some((c) => c.startsWith("CT")), `missing floor ceramic code in ${codes}`);
  assert.ok(codes.some((c) => c.startsWith("WD")), `missing wood plank code in ${codes}`);
  assert.ok(codes.some((c) => c.startsWith("WT")), `missing wall tile code in ${codes}`);
  assert.ok(plan.bom.totalGroutLengthM > 0 && plan.bom.totalGroutTubes > 0);
  assert.ok(plan.bom.skirtingLengthM > 0 && plan.bom.skirtingPieces > 0);
  assert.ok(plan.bom.totalAdhesiveBags > 0);
  assert.ok(plan.bom.totalWeightKg > 0 && plan.bom.totalCbm > 0);
  assert.ok(plan.bom.explain.every((e) => e.en && e["zh-Hans"] && e["zh-Hant"] && e.ja));
});

test("persistence: Design.tiling saves, duplicates in same home, and resets on floorplanRevision bump", async () => {
  const d = await createDesign("SG", "en", "sg-hdb-4rm");
  const initialTiling = defaultTilingSettings(hdb);
  const updated = await updateDesign(d.id, (cur) => ({
    ...cur,
    tiling: mergeTilingSettings(cur.tiling, initialTiling, hdb),
  }));
  assert.ok(updated?.tiling?.rooms?.living);

  const reloaded = await loadDesign(d.id);
  assert.equal(reloaded?.tiling?.rooms?.living?.tileW, 800);

  // Duplicating a plan in the same home preserves tiling
  const copy = await createDesignInHome(d.homeId!, "en", { from: d.id, title: "Variant B" });
  assert.equal(copy?.tiling?.rooms?.living?.tileW, 800);

  // Switching floorplan clears stale room-specific tiling IDs
  const hdb3 = PRESETS.find((p) => p.id === "sg-hdb-3rm")!;
  const switched = await updateDesign(d.id, (cur) => {
    applyConversationPlan(cur, hdb3, false);
    return cur;
  });
  assert.equal(switched?.tiling, undefined);

  // Other variant in the same home also sees its stale tiling cleared on assemble() due to plan_key mismatch!
  const copyAfterSwitch = await loadDesign(copy!.id);
  assert.equal(copyAfterSwitch?.tiling, undefined);
});

test("agent tools: auto_tiling, set_room_tiling, set_wall_tiling & scope enforcement", async () => {
  const d: Design = {
    id: "tileagent1",
    createdAt: 0,
    market: "SG",
    lang: "en",
    floorplanId: "sg-hdb-4rm",
    placements: [],
    messages: [],
    notes: [],
  };

  // auto_tiling populates Design.tiling and returns tiling artifact
  const autoRes = await runTool("auto_tiling", {}, { design: d, zhihuCalls: 0 });
  assert.equal(autoRes.ok, true);
  assert.equal(autoRes.artifact?.kind, "tiling");
  assert.ok(d.tiling?.rooms?.living?.originX !== undefined);

  // set_room_tiling respects room scope
  const outScope = await runTool("set_room_tiling", { room_id: "master", preset_id: "wood-walnut-1220x195" }, { design: d, zhihuCalls: 0, rooms: ["living"] });
  assert.equal(outScope.ok, false);

  // set_room_tiling in scope updates room & door joint
  const inScope = await runTool("set_room_tiling", { room_id: "living", preset_id: "porcelain-600x1200", pattern: "brick", door_joint: "continuous" }, { design: d, zhihuCalls: 0, rooms: ["living"] });
  assert.equal(inScope.ok, true);
  assert.equal(d.tiling?.rooms?.living?.tileW, 1200);
  assert.equal(d.tiling?.rooms?.living?.pattern, "brick");

  // set_wall_tiling enables wall tiles on bathroom
  const wallRes = await runTool("set_wall_tiling", { room_id: "bath", preset_id: "wall-600x1200", bottom_m: 0, top_m: 2.4 }, { design: d, zhihuCalls: 0 });
  assert.equal(wallRes.ok, true);
  assert.equal(d.tiling?.walls?.bath?.tileW, 1200);
  assert.equal(d.tiling?.walls?.bath?.topM, 2.4);

  // show_result supports kind="tiling"
  const showRes = await runTool("show_result", { kind: "tiling" }, { design: d, zhihuCalls: 0 });
  assert.equal(showRes.ok, true);
  assert.equal(showRes.artifact?.kind, "tiling");
});

test("renoQuote audit: classifies floor_tiling, wall_tiling, skirting, grout and cross-checks against tilingPlan", () => {
  assert.equal(classify("Supply & lay homogeneous floor tiles 1,000 sqft @ $12 = $12,000"), "floor_tiling");
  assert.equal(classify("Kitchen & bathroom wall tiling 420 sq ft @ $14 = $5,880"), "wall_tiling");
  assert.equal(classify("Porcelain tile skirting 150 ft @ $10 = $1,500"), "skirting");
  assert.equal(classify("Epoxy grout all bathrooms & living 30 tubes @ $35 = $1,050"), "grout");
  assert.equal(areaSqFt("Floor tiling 100 m²")?.qty, 1076.4);

  const plan = tilingPlan({ fp: hdb });
  const quoteText = [
    "XYZ Tiling Pte Ltd",
    "1. Supply & lay floor tiles 2,200 sqft @ $24 = $52,800",
    "2. Bathroom & kitchen wall tiling 950 sqft @ $15 = $14,250",
    "3. Tile skirting 520 ft @ $12 = $6,240",
    "4. Epoxy grout 90 tubes @ $30 = $2,700",
    "Total: $75,990",
  ].join("\n");
  const parsed = parseRenoText(quoteText);
  assert.equal(parsed.lines.length, 4);
  assert.equal(parsed.lines[0].qtyUnit, "sqft");
  assert.equal(parsed.lines[2].qtyUnit, "ft");

  const review = reviewRenoQuote({ ...parsed, text: quoteText }, null, "SG", "SGD", hdb, plan);
  const codes = review.issues.map((i) => `${i.code}:${i.cat ?? ""}`);
  assert.ok(codes.includes("over_area:floor_tiling"), `expected over_area:floor_tiling in ${codes}`);
  assert.ok(codes.includes("unit_high:floor_tiling"), `expected unit_high:floor_tiling in ${codes}`);
  assert.ok(codes.includes("over_skirting:skirting"), `expected over_skirting:skirting in ${codes}`);
  assert.ok(codes.includes("over_grout:grout"), `expected over_grout:grout in ${codes}`);
  assert.ok(!codes.some((c) => c.startsWith("lew") || c.startsWith("no_plan")), "tiling-only quote must not trigger electrical warnings");

  // Metric m² LLM line normalizes cleanly to sqft
  const [norm] = normaliseLines([{ text: "地面铺砖 50 m²", category: "floor_tiling", qty: 50, qty_unit: "m²", unit_price: 150, amount: 7500 }]);
  assert.equal(norm.qtyUnit, "sqft");
  assert.ok(Math.abs((norm.qty ?? 0) - 538.2) < 0.2);
  assert.ok(Math.abs((norm.unit ?? 0) - 13.94) < 0.1);
});

test("render scene sync: passes per-room floorTiling & wallTiling when design.tiling is set and omits them when absent", () => {
  const baseDesign: Design = {
    id: "render-tiling-test",
    createdAt: Date.now(),
    market: "SG",
    lang: "en",
    floorplanId: hdb.id,
    placements: [],
    messages: [],
    notes: [],
  };

  // Without design.tiling -> clean fallback (no floorTiling/wallTiling emitted)
  const fallbackScene = buildRenderScene(baseDesign, "living", "preview", "/tmp/out.png");
  assert.equal(fallbackScene.rooms.length, hdb.rooms.length);
  assert.ok(fallbackScene.rooms.every((r) => r.floorTiling === undefined && r.wallTiling === undefined));

  // With design.tiling -> per-room floorTiling & enabled wallTiling synced into RenderScene.rooms[]
  const tiledDesign: Design = { ...baseDesign, tiling: defaultTilingSettings(hdb) };
  const tiledScene = buildRenderScene(tiledDesign, "living", "preview", "/tmp/out-tiled.png");
  const living = tiledScene.rooms.find((r) => r.id === "living");
  assert.ok(living?.floorTiling, "living room floorTiling should be present");
  assert.equal(living!.floorTiling!.tileW, tiledDesign.tiling!.rooms!.living.tileW);
  const bath = tiledScene.rooms.find((r) => r.kind === "bathroom");
  assert.ok(bath?.wallTiling, "bathroom enabled wallTiling should be synced");
  assert.ok(bath!.wallTiling!.tileW > 0 && bath!.wallTiling!.tileH > 0);
});
