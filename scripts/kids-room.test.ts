import assert from "node:assert/strict";
import { test } from "node:test";
import { runTool, selectToolsForTurn } from "../src/lib/agent/tools";
import { computeBudget } from "../src/lib/home/budget";
import { findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { windowFor } from "../src/lib/home/geometry";
import {
  KIDS_FACTORY_CRAFT_TAGS,
  KIDS_STAGES,
  KIDS_STYLE_KEYS,
  KIDS_THEME_IDS,
  auditKidsRoomSafety,
  buildKidsRoomFactorySummary,
  evolveKidsRoomLayout,
  resolveEffectiveKidsStyle,
  resolveKidsRoomPalette,
} from "../src/lib/home/kidsRoom";
import { validate } from "../src/lib/home/layout";
import { findMarket } from "../src/lib/home/markets";
import { PRESETS } from "../src/lib/home/presets";
import { itemSpecsCN } from "../src/lib/home/rfq";
import type { Design, Placement } from "../src/lib/home/types";

const fp4 = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;

function makeBaseDesign(): Design {
  const bed2 = fp4.rooms.find((r) => r.id === "bed2")!;
  const living = fp4.rooms.find((r) => r.id === "living")!;
  const master = fp4.rooms.find((r) => r.id === "master")!;
  const minX = Math.min(...bed2.polygon.map((p) => p.x));
  const minZ = Math.min(...bed2.polygon.map((p) => p.z));
  const livMinX = Math.min(...living.polygon.map((p) => p.x));
  const livMinZ = Math.min(...living.polygon.map((p) => p.z));
  const mstMinX = Math.min(...master.polygon.map((p) => p.x));
  const mstMinZ = Math.min(...master.polygon.map((p) => p.z));
  return {
    id: "test-kids-design",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    floorplanId: fp4.id,
    finishes: { wallColor: "#f6efe6", wallpaper: "plain", floor: "oak" },
    placements: [
      // Existing furniture in other rooms (must stay completely untouched)
      { uid: "liv-sofa", itemId: "SOF-JP-3", roomId: "living", x: livMinX + 2.0, z: livMinZ + 0.6, rot: 0 },
      { uid: "mst-bed", itemId: "BED-Q-OAK", roomId: "master", x: mstMinX + 1.2, z: mstMinZ + 1.5, rot: 90 },
      // Existing full-height wardrobe inside bed2 (west wall, away from north/east doors and south window)
      { uid: "bed2-existing-wdr", itemId: "WDR-NARROW", roomId: "bed2", x: Number((minX + 0.34).toFixed(3)), z: Number((minZ + 1.35).toFixed(3)), rot: 90 },
    ],
    messages: [],
    notes: [],
  };
}

test("3-stage growable kids room evolves cleanly inside bedroom bounds with zero clipping and preserves wardrobe & other rooms", () => {
  const base = makeBaseDesign();
  let currentPlacements = base.placements;

  for (const [idx, stage] of KIDS_STAGES.entries()) {
    const res = evolveKidsRoomLayout({
      fp: fp4,
      roomId: "bed2",
      stage,
      existingPlacements: currentPlacements,
      revision: idx + 1,
    });
    assert.equal(res.ok, true, `stage ${stage} should succeed`);
    assert.ok(res.addedPlacements.length >= 4, `stage ${stage} should place complete growable furniture set`);

    // 1. Other rooms' placements stay completely untouched
    const livSofa = res.placements.find((p) => p.uid === "liv-sofa");
    const mstBed = res.placements.find((p) => p.uid === "mst-bed");
    assert.ok(livSofa && mstBed, "other rooms' placements must be preserved");
    assert.equal(livSofa.x, base.placements[0].x);
    assert.equal(mstBed.x, base.placements[1].x);

    // 2. Existing full-height wardrobe inside bed2 is preserved intact (zero demolition)
    const keptWdr = res.placements.find((p) => p.uid === "bed2-existing-wdr");
    assert.ok(keptWdr, `stage ${stage} must preserve existing full-height wardrobe`);
    assert.equal(keptWdr.x, base.placements[2].x);
    assert.equal(keptWdr.z, base.placements[2].z);
    assert.deepEqual(res.preservedWardrobeUids, ["bed2-existing-wdr"]);

    // 3. Every single piece inside bed2 passes strict validate() (0 out-of-bounds, 0 overlap, 0 door clash)
    const bed2Items = res.placements.filter((p) => p.roomId === "bed2");
    for (const p of bed2Items) {
      const others = res.placements.filter((o) => o.uid !== p.uid);
      const chk = validate(fp4, others, p, { checkDoorSwing: true });
      assert.equal(chk.ok, true, `stage ${stage} item ${p.itemId} (${p.uid}) failed validation: ${chk.ok ? "" : chk.reason}`);
    }

    // 4. Stage-specific signature items exist
    const ids = new Set(res.addedPlacements.map((p) => p.itemId));
    if (stage === "preschool") {
      assert.ok(ids.has("KID-BED-LOW"), "preschool should place 120x170 low guard-rail bed");
      assert.ok(ids.has("KID-RUG-PLAY"), "preschool should place 150x150 play mat");
      assert.ok(ids.has("KID-SHF-BOOK"), "preschool should place low picture-book shelf");
      assert.ok(ids.has("KID-TBL-PLAY"), "preschool should place rounded activity table");
    } else if (stage === "primary") {
      assert.ok(ids.has("KID-BED-120"), "primary should place 120x200 growable single bed");
      assert.ok(ids.has("KID-DSK-GROW"), "primary should place 120x60 height-adjustable eye-care desk");
      assert.ok(ids.has("KID-CHR-ERGO"), "primary should place ergonomic study chair");
      assert.ok(ids.has("KID-SHF-TALL"), "primary should place wall-anchored tall bookcase");
    } else {
      assert.ok(ids.has("KID-BED-150"), "teen should place 150x200 standard bed");
      assert.ok(ids.has("KID-DSK-140"), "teen should place 140x65 wide PC desk");
      assert.ok(ids.has("KID-SHF-TALL"), "teen should keep tall bookcase storage");
    }

    assert.ok(res.narration["zh-Hans"].includes("衣柜") || res.narration["zh-Hans"].includes("砸墙"));
    currentPlacements = res.placements;
  }
});

test("all 7 whole-home styles and 5 curated low-saturation kids themes produce differentiated harmonized palettes", () => {
  const hexRe = /^#[0-9a-f]{6}$/i;

  // All 5 kids themes produce distinct wall, bedding, and rug colors under the same base style
  const themeWalls = new Set<string>();
  const themeBedding = new Set<string>();
  const themeRugs = new Set<string>();
  for (const tid of KIDS_THEME_IDS) {
    const pal = resolveKidsRoomPalette("cream_wood", tid);
    assert.match(pal.wallColor, hexRe);
    assert.match(pal.beddingDuvet, hexRe);
    assert.match(pal.rugColor, hexRe);
    assert.match(pal.woodColor, hexRe);
    assert.match(pal.wardrobeDoorColor, hexRe);
    themeWalls.add(pal.wallColor);
    themeBedding.add(pal.beddingDuvet);
    themeRugs.add(pal.rugColor);
  }
  assert.equal(themeWalls.size, 5, "all 5 kids themes must produce distinct wall colors");
  assert.equal(themeBedding.size, 5, "all 5 kids themes must produce distinct bedding colors");
  assert.equal(themeRugs.size, 5, "all 5 kids themes must produce distinct rug colors");

  // All 7 styles produce distinct wood/wall/material combinations under the same kids theme
  const styleSignatures = new Set<string>();
  for (const sk of KIDS_STYLE_KEYS) {
    const pal = resolveKidsRoomPalette(sk, "sage_cream");
    assert.match(pal.woodColor, hexRe);
    assert.match(pal.deskTopColor, hexRe);
    styleSignatures.add(`${pal.wallColor}|${pal.woodColor}|${pal.deskTopColor}`);
  }
  assert.equal(styleSignatures.size, 7, "all 7 whole-home styles must yield distinct harmonized palettes");

  // Whole-home themeMeta & finishes seamlessly map via resolveEffectiveKidsStyle
  assert.equal(resolveEffectiveKidsStyle({ themeId: "light_french" }), "light_french");
  assert.equal(resolveEffectiveKidsStyle({ themeId: "modern_minimal" }), "modern_minimal");
  assert.equal(resolveEffectiveKidsStyle({ themeId: "japandi_wabi" }), "japandi_wood");
  assert.equal(resolveEffectiveKidsStyle({ finishes: { wallColor: "#f0ebe5", wallpaper: "plain", floor: "walnut" } }), "modern_walnut");
  assert.equal(resolveEffectiveKidsStyle({ styleOverride: "nordic_fresh", themeId: "light_french" }), "nordic_fresh");
});

test("6-point children's safety 3D audit detects window climb, unanchored tall shelf, desk daylight, and returns valid 3D coordinates", () => {
  const bed2 = fp4.rooms.find((r) => r.id === "bed2")!;
  const win = windowFor(bed2, fp4)!;
  assert.ok(win, "bed2 must have an exterior window");

  // 1. Clean evolved primary layout should score high and return 6 valid 3D focus points
  const evolved = evolveKidsRoomLayout({
    fp: fp4,
    roomId: "bed2",
    stage: "primary",
    existingPlacements: makeBaseDesign().placements,
  });
  const elec = electricalPlan({
    fp: fp4,
    placements: evolved.placements,
    market: "CN",
    lookup: findItem,
  });
  const cleanReport = auditKidsRoomSafety({
    fp: fp4,
    roomId: "bed2",
    stage: "primary",
    placements: evolved.placements,
    electricPlan: elec,
  });
  assert.equal(cleanReport.checks.length, 6, "must return all 6 safety checks");
  assert.ok(cleanReport.score >= 80, `evolved primary kids room should score >= 80, got ${cleanReport.score}`);
  for (const chk of cleanReport.checks) {
    assert.ok(Number.isFinite(chk.focus3D.x) && Number.isFinite(chk.focus3D.y) && Number.isFinite(chk.focus3D.z), `check ${chk.id} must have finite 3D coordinates`);
    assert.ok(chk.focus3D.y > 0 && chk.focus3D.y < 2.6, `check ${chk.id} y coordinate must be inside room height`);
  }

  // 2. Deliberate hazards: bed pushed right against window sill + unanchored tall white bookcase + back-to-window desk
  const winMidX = (win.a.x + win.b.x) / 2;
  const winMidZ = (win.a.z + win.b.z) / 2;
  const minX = Math.min(...bed2.polygon.map((p) => p.x));
  const minZ = Math.min(...bed2.polygon.map((p) => p.z));
  const hazardousPlacements: Placement[] = [
    // Bed flush right against the south window (climb hazard!)
    { uid: "haz-bed", itemId: "KID-BED-LOW", roomId: "bed2", x: winMidX, z: winMidZ + win.inward.z * 0.72, rot: 180 },
    // Unanchored tall shelf >= 75cm without anti-tip kit
    { uid: "haz-shelf", itemId: "SHF-WHT-90", roomId: "bed2", x: minX + 0.25, z: minZ + 1.8, rot: 90 },
    // Desk facing away from south window (rot = 0 -> seated on +Z looking -Z -> back to south window!)
    { uid: "haz-desk", itemId: "DSK-OAK-12", roomId: "bed2", x: minX + 1.8, z: minZ + 1.8, rot: 0 },
  ];
  const hazReport = auditKidsRoomSafety({
    fp: fp4,
    roomId: "bed2",
    stage: "primary",
    placements: hazardousPlacements,
    electricPlan: elec,
  });
  const climbChk = hazReport.checks.find((c) => c.id === "window_climb")!;
  const tipChk = hazReport.checks.find((c) => c.id === "anti_tip")!;
  const daylightChk = hazReport.checks.find((c) => c.id === "desk_daylight")!;

  assert.equal(climbChk.status, "risk", "bed tight against window must trigger window_climb risk");
  assert.equal(climbChk.targetUid, "haz-bed");
  assert.equal(tipChk.status, "risk", "unanchored tall bookcase must trigger anti_tip risk");
  assert.equal(tipChk.targetUid, "haz-shelf");
  assert.equal(daylightChk.status, "warn", "desk facing away from window must trigger desk_daylight back-shadow warning");
  assert.ok(hazReport.score < cleanReport.score, "hazardous room must score lower than cleanly evolved room");
});

test("Foshan factory craft tags, live budget sync, and AI tool routing/execution work end-to-end", async () => {
  // 1. Factory craft tags & RFQ specs
  const cnMarket = findMarket("CN")!;
  const deskItem = findItem("KID-DSK-GROW")!;
  const bookcaseItem = findItem("KID-SHF-TALL")!;
  const deskSpecs = itemSpecsCN(deskItem, cnMarket);
  const bookSpecs = itemSpecsCN(bookcaseItem, cnMarket);
  assert.ok(deskSpecs.includes(KIDS_FACTORY_CRAFT_TAGS.enf));
  assert.ok(deskSpecs.includes(KIDS_FACTORY_CRAFT_TAGS.pur));
  assert.ok(deskSpecs.includes(KIDS_FACTORY_CRAFT_TAGS.r15));
  assert.ok(bookSpecs.includes(KIDS_FACTORY_CRAFT_TAGS.antiTip));

  // 2. AI tool router selects kids tools for natural language request
  const routed = selectToolsForTurn("帮我把卧室二改成 6-12 岁奶油原木儿童房");
  const toolNames = routed.map((t) => t.function.name);
  assert.ok(toolNames.includes("configure_kids_room"), "router must include configure_kids_room");
  assert.ok(toolNames.includes("check_kids_room_safety"), "router must include check_kids_room_safety");

  // 3. Running configure_kids_room evolves design, updates budget, and returns safety score + Foshan craft
  const d = makeBaseDesign();
  const beforeBudget = computeBudget(d.placements, d.market);
  const ctx = { design: d, zhihuCalls: 0 };
  const result = await runTool(
    "configure_kids_room",
    { room_id: "卧室二", stage: "primary", style: "cream_wood", kids_theme: "sage_cream" },
    ctx,
  );
  assert.equal(result.ok, true);
  assert.equal(d.kidsRoom?.enabled, true);
  assert.equal(d.kidsRoom?.roomId, "bed2");
  assert.equal(d.kidsRoom?.stage, "primary");
  assert.equal(d.kidsRoom?.kidsTheme, "sage_cream");

  const afterBudget = computeBudget(d.placements, d.market);
  assert.ok(afterBudget.goodsCny > beforeBudget.goodsCny, "whole-home budget must reflect added kids room furniture");

  const bom = buildKidsRoomFactorySummary({
    roomId: "bed2",
    stage: "primary",
    placements: d.placements,
  });
  assert.ok(bom.totalCny > 0);
  assert.equal(bom.preservedWardrobeCount, 1);
  assert.ok(bom.craftHighlights.includes(KIDS_FACTORY_CRAFT_TAGS.enf));
  assert.ok(bom.craftHighlights.includes(KIDS_FACTORY_CRAFT_TAGS.antiTip));
});
