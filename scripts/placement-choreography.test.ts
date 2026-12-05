// Unit tests for Unified 3D Staggered Placement Choreography & Spatial Layout Narration Engine
// Covers BOTH ?demo=1 walkthroughs AND formal AI chat (Studio/Scene3D/agent) shared logic.
import assert from "node:assert/strict";
import test from "node:test";
import { systemPrompt } from "../src/lib/agent/agent";
import { CATALOG } from "../src/lib/home/catalog";
import { buildConversationalDemoBundle, selectConversationalDemoState } from "../src/lib/home/demoScript";
import { listFloorplans } from "../src/lib/home/floorplan";
import {
  buildPlacementChoreography,
  diffNewPlacementIds,
  sortCabinetsBySpatialOrder,
  sortPlacementsBySpatialOrder,
  summarizeLayoutRationale,
} from "../src/lib/home/placementChoreography";
import { suggestCabinetsForFloorplan } from "../src/lib/home/cabinet/presets";
import type { Design, Placement } from "../src/lib/home/types";

const catalogMap = new Map(CATALOG.map((it) => [it.id, it]));
const sampleFp = listFloorplans()[0];

function makeBaseDesign(market: "SG" | "CN" = "SG"): Design {
  return {
    id: `design-choreo-${market}`,
    floorplanId: sampleFp.id,
    market,
    lang: "zh-Hans",
    placements: [],
    messages: [],
    notes: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

test("sortPlacementsBySpatialOrder orders Living/Dining anchors -> Master Bed -> Secondary Bed -> Kitchen/Bath -> Balcony", () => {
  const living = sampleFp.rooms.find((r) => r.kind === "living") ?? sampleFp.rooms[0];
  const bedrooms = sampleFp.rooms.filter((r) => r.kind === "bedroom").sort((a, b) => b.area - a.area);
  const master = bedrooms[0] ?? living;
  const bed2 = bedrooms[1] ?? master;
  const kitchen = sampleFp.rooms.find((r) => r.kind === "kitchen") ?? living;
  const bath = sampleFp.rooms.find((r) => r.kind === "bathroom") ?? living;

  const scrambled: Placement[] = [
    { uid: "p-toilet", itemId: "BTH-TOI-1PC", roomId: bath.id, x: 1, z: 1, rot: 0 },
    { uid: "p-lamp", itemId: "LMP-FLR-LINEN", roomId: living.id, x: 2, z: 2, rot: 0 },
    { uid: "p-fridge", itemId: "APP-FRIDGE-2D", roomId: kitchen.id, x: 3, z: 3, rot: 0 },
    { uid: "p-nightstand", itemId: "NS-OAK", roomId: master.id, x: 4, z: 4, rot: 0 },
    { uid: "p-bed2", itemId: "BED-S-90", roomId: bed2.id, x: 5, z: 5, rot: 0 },
    { uid: "p-chair", itemId: "CHR-DIN-WD", roomId: living.id, x: 2.2, z: 2.8, rot: 0 },
    { uid: "p-dining", itemId: "TBL-DIN-4", roomId: living.id, x: 2.5, z: 2.5, rot: 0 },
    { uid: "p-bed1", itemId: "BED-Q-OAK", roomId: master.id, x: 4.5, z: 4.5, rot: 0 },
    { uid: "p-tv", itemId: "CAB-TV-OAK", roomId: living.id, x: 2, z: 5.1, rot: 180 },
    { uid: "p-coffee", itemId: "TBL-COF-OAK", roomId: living.id, x: 2, z: 3.1, rot: 0 },
    { uid: "p-sofa", itemId: "SOF-JP-3", roomId: living.id, x: 2, z: 2.0, rot: 0 },
  ];

  const sorted = sortPlacementsBySpatialOrder(scrambled, catalogMap, sampleFp);
  const order = sorted.map((p) => p.uid);

  // Living anchors strictly precede dining, lamps, master bed, secondary bed, kitchen & bath
  assert.ok(order.indexOf("p-sofa") < order.indexOf("p-coffee"), "sofa before coffee table");
  assert.ok(order.indexOf("p-coffee") < order.indexOf("p-tv"), "coffee table before TV console");
  assert.ok(order.indexOf("p-tv") < order.indexOf("p-dining"), "TV console before dining table");
  assert.ok(order.indexOf("p-dining") < order.indexOf("p-chair"), "dining table before dining chair");
  assert.ok(order.indexOf("p-chair") < order.indexOf("p-lamp"), "dining chairs before floor lamp accent");
  assert.ok(order.indexOf("p-lamp") < order.indexOf("p-bed1"), "living zone before master bedroom");
  assert.ok(order.indexOf("p-bed1") < order.indexOf("p-nightstand"), "master bed before nightstand");
  if (bed2.id !== master.id) {
    assert.ok(order.indexOf("p-nightstand") < order.indexOf("p-bed2"), "master bedroom before secondary bedroom");
  }
  assert.ok(order.indexOf("p-bed2") < order.indexOf("p-fridge"), "bedrooms before kitchen");
  assert.ok(order.indexOf("p-fridge") < order.indexOf("p-toilet"), "kitchen before bathroom");
});

test("diffNewPlacementIds & buildPlacementChoreography work identically for single manual add, formal AI chat batch, and ?demo=1 Turn 2/3", () => {
  // 1. Single manual add -> 0ms stagger delay, smooth drop duration > 0
  const living = sampleFp.rooms.find((r) => r.kind === "living") ?? sampleFp.rooms[0];
  const single: Placement = { uid: "manual-sofa", itemId: "SOF-JP-3", roomId: living.id, x: 2, z: 2, rot: 0 };
  const singleDiff = diffNewPlacementIds(new Set(["existing-1"]), ["existing-1", "manual-sofa"]);
  assert.deepEqual(singleDiff, ["manual-sofa"]);

  const singlePlan = buildPlacementChoreography({
    newPlacements: [single],
    allPlacements: [single],
    catalog: catalogMap,
    floorplan: sampleFp,
    market: "SG",
    lang: "zh-Hans",
    speed: "1x",
    nowMs: 1000,
  });
  assert.equal(singlePlan.arrivals.length, 1);
  assert.equal(singlePlan.arrivals[0].delayMs, 0);
  assert.equal(singlePlan.arrivals[0].durationMs, 420);
  assert.equal(singlePlan.beats.length, 1);
  assert.match(singlePlan.beats[0].headline, /主沙发贴承重实墙/);

  // 2. Demo Turn 2 (35+ showroom pieces) & Formal AI Chat batch share the exact same staggered schedule
  const bundle = buildConversationalDemoBundle(sampleFp, makeBaseDesign("SG"));
  const turn2Placements = selectConversationalDemoState(bundle, 2, 2).design.placements;
  assert.ok(turn2Placements.length >= 15, "Demo Turn 2 should place full showroom batch");

  const plan1x = buildPlacementChoreography({
    newPlacements: turn2Placements,
    allPlacements: turn2Placements,
    catalog: catalogMap,
    floorplan: sampleFp,
    market: "SG",
    lang: "zh-Hans",
    speed: "1x",
    nowMs: 5000,
  });
  const plan2x = buildPlacementChoreography({
    newPlacements: turn2Placements,
    allPlacements: turn2Placements,
    catalog: catalogMap,
    floorplan: sampleFp,
    market: "SG",
    lang: "zh-Hans",
    speed: "2x",
    nowMs: 5000,
  });
  const planInstant = buildPlacementChoreography({
    newPlacements: turn2Placements,
    allPlacements: turn2Placements,
    catalog: catalogMap,
    floorplan: sampleFp,
    market: "SG",
    lang: "zh-Hans",
    speed: "instant",
    nowMs: 5000,
  });

  // Strictly monotonic stagger timestamps at 1x, faster at 2x, brisk ripple at instant
  for (let i = 1; i < plan1x.arrivals.length; i++) {
    assert.ok(plan1x.arrivals[i].delayMs > plan1x.arrivals[i - 1].delayMs, "1x delays must increase per piece");
  }
  assert.ok(plan2x.totalDurationMs < plan1x.totalDurationMs * 0.7, "2x should be substantially faster than 1x");
  assert.ok(planInstant.totalDurationMs < plan2x.totalDurationMs, "instant ripple should be faster than 2x");

  // Immediate settle mode (skip / deep-link / reduced-motion) settles everything to 0ms
  const planImmediate = buildPlacementChoreography({
    newPlacements: turn2Placements,
    allPlacements: turn2Placements,
    catalog: catalogMap,
    floorplan: sampleFp,
    market: "SG",
    lang: "zh-Hans",
    speed: "1x",
    nowMs: 5000,
    immediate: true,
  });
  assert.equal(planImmediate.totalDurationMs, 0);
  assert.ok(planImmediate.arrivals.every((a) => a.immediate && a.delayMs === 0));

  // 3. Custom cabinets also stagger cleanly with architectural ordering & rationale
  const suggestedCabs = suggestCabinetsForFloorplan(sampleFp).items;
  const sortedCabs = sortCabinetsBySpatialOrder(suggestedCabs, sampleFp);
  assert.equal(sortedCabs.length, suggestedCabs.length);
  const cabPlan = buildPlacementChoreography({
    newPlacements: [],
    allPlacements: turn2Placements,
    newCabinets: suggestedCabs,
    catalog: catalogMap,
    floorplan: sampleFp,
    market: "SG",
    lang: "zh-Hans",
    speed: "1x",
    nowMs: 2000,
  });
  assert.equal(cabPlan.arrivals.length, suggestedCabs.length);
  assert.ok(cabPlan.beats.some((b) => /86 开关插座|黄金三角/.test(b.headline)));
});

test("summarizeLayoutRationale generates real-metric localized rationales and agent systemPrompt mandates layout explanations for both CN & SG", () => {
  const bundle = buildConversationalDemoBundle(sampleFp, makeBaseDesign("SG"));
  const turn2Placements = selectConversationalDemoState(bundle, 2, 2).design.placements;
  const cabs = suggestCabinetsForFloorplan(sampleFp).items;

  const zhLines = summarizeLayoutRationale({
    placements: turn2Placements,
    cabinets: cabs,
    catalog: catalogMap,
    floorplan: sampleFp,
    market: "SG",
    lang: "zh-Hans",
    maxLines: 6,
  });
  assert.ok(zhLines.length >= 3, "should produce multi-zone rationale lines");
  assert.ok(zhLines.some((l) => /主沙发|观影距/.test(l)), "includes living sofa rationale");
  assert.ok(zhLines.some((l) => /实墙|落脚区|Queen/.test(l)), "includes bedroom rationale");

  const enLines = summarizeLayoutRationale({
    placements: turn2Placements,
    cabinets: cabs,
    catalog: catalogMap,
    floorplan: sampleFp,
    market: "SG",
    lang: "en",
    maxLines: 6,
  });
  assert.ok(enLines.length >= 3);
  assert.ok(enLines.some((l) => /solid wall|viewing distance|clearance/i.test(l)));

  // Formal AI Chat systemPrompt must require layout rationale for BOTH Mainland CN and Overseas SG markets
  const cnPrompt = systemPrompt(makeBaseDesign("CN"));
  const sgPrompt = systemPrompt(makeBaseDesign("SG"));
  assert.match(cnPrompt, /MANDATORY LAYOUT RATIONALE/);
  assert.match(cnPrompt, /排布逻辑/);
  assert.match(sgPrompt, /MANDATORY LAYOUT RATIONALE/);
  assert.match(sgPrompt, /85cm/);
});
