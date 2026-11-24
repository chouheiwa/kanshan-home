// Stage 5 unit tests: Ceiling & Feature Wall Builder (clear height, curtain box, LED cove,
// downlight grid, feature wall opening deduction & socket clearance, carpentry BOM, renoQuote audit,
// standalone agent tools, and floorplanRevision room-ref detachment).
import assert from "node:assert/strict";
import test from "node:test";
import { findItem } from "../src/lib/home/catalog";
import {
  ceilingWallPlan,
  checkClearHeight,
  defaultCeilingWallSettings,
  detachCeilingWallRoomRefs,
  fmtHeightM,
  fmtMm,
  mergeCeilingWallSettings,
} from "../src/lib/home/ceilingWall";
import {
  CEILING_WALL_TOOL_DEFS,
  isCeilingWallTool,
  runCeilingWallTool,
} from "../src/lib/home/ceilingWall/agentTools";
import { applyConversationPlan } from "../src/lib/home/conversation";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { pointInPolygon } from "../src/lib/home/layout";
import { MARKETS } from "../src/lib/home/markets";
import { parseRenoText, reviewRenoQuote } from "../src/lib/home/renoQuote";
import type { Design, Floorplan } from "../src/lib/home/types";
import { doorsOf, wallIndex } from "../src/lib/home/walls";

const FP = loadFloorplan("sg-hdb-4rm");

function makeDesign(fp: Floorplan = FP): Design {
  return {
    id: "testdesign01",
    createdAt: Date.now(),
    market: "SG",
    lang: "en",
    floorplanId: fp.id,
    floorplanRevision: 1,
    placements: [],
    messages: [],
    notes: [],
  };
}

test("Clear-height check flags <2.40m warn and <2.20m risk with 4-language warnings & unit formatters", () => {
  const ok = checkClearHeight(2.7, 180, 260);
  assert.equal(ok.status, "ok");
  assert.equal(ok.minClearHeightM, 2.44);
  assert.equal(ok.warning, undefined);

  const warn = checkClearHeight(2.6, 220, 0);
  assert.equal(warn.status, "warn");
  assert.equal(warn.minClearHeightM, 2.38);
  assert.ok(warn.warning?.en.includes("2.38"));
  assert.ok(warn.warning?.["zh-Hans"].includes("2.38"));
  assert.ok(warn.warning?.["zh-Hant"].includes("2.38"));
  assert.ok(warn.warning?.ja.includes("2.38"));

  const risk = checkClearHeight(2.5, 180, 340);
  assert.equal(risk.status, "risk");
  assert.equal(risk.minClearHeightM, 2.16);
  assert.ok(risk.warning?.en.includes("< 2.20"));

  assert.equal(fmtMm(180, "metric"), "180 mm");
  assert.equal(fmtMm(180, "imperial"), "7.1 in");
  assert.equal(fmtHeightM(2.44, "metric"), "2.44 m");
  assert.equal(fmtHeightM(2.44, "imperial"), "8′ 0″");
});

test("Ceiling engine generates curtain boxes on window walls, recessed LED coves, and interior wall-offset downlight grids", () => {
  const settings = defaultCeilingWallSettings(FP, 2.75);
  const plan = ceilingWallPlan({ fp: FP, settings, market: "SG" });

  assert.equal(plan.rooms.length, FP.rooms.length);
  const living = plan.rooms.find((r) => r.roomId === FP.rooms.find((x) => x.kind === "living")!.id)!;
  assert.equal(living.config.style, "double_eyelid");
  assert.ok(living.innerPolygon.length >= 3, "double_eyelid produces an inner recessed contour");
  assert.ok(living.coveSegments.length >= 3, "coveLed enabled emits recessed LED cove segments");
  assert.ok(living.covePerimeterM > 4, "cove perimeter is positive");
  assert.ok(living.curtainBox !== null, "living room with window gets a curtain box");
  assert.equal(living.curtainBox?.depthMm, 220, "double track curtain box is 220mm deep");
  assert.ok((living.curtainBox?.lengthM ?? 0) > 1.0);
  assert.equal(living.downlights.length, living.config.downlightCount);

  for (const r of plan.rooms) {
    const room = FP.rooms.find((x) => x.id === r.roomId)!;
    for (const dl of r.downlights) {
      assert.ok(pointInPolygon({ x: dl.x, z: dl.z }, room.polygon), `downlight ${dl.id} is inside room polygon`);
      assert.ok(dl.wallOffsetM >= 0.2, `downlight ${dl.id} respects minimum wall/beam clearance`);
    }
  }

  // Flat ceiling with coveLed=true still produces 0 cove segments; single curtain box is 150mm deep
  const flatSettings = mergeCeilingWallSettings(
    settings,
    {
      rooms: {
        [living.roomId]: {
          ...living.config,
          style: "flat",
          dropMm: 0,
          curtainBox: "single",
          coveLed: true,
        },
      },
    },
    FP,
  );
  const flatPlan = ceilingWallPlan({ fp: FP, settings: flatSettings, market: "SG" });
  const flatLiving = flatPlan.rooms.find((r) => r.roomId === living.roomId)!;
  assert.equal(flatLiving.coveSegments.length, 0);
  assert.equal(flatLiving.curtainBox?.depthMm, 150);
});

test("Feature wall engine deducts door/window openings accurately across wood_slats, stone_split, french_molding & floating_tv", () => {
  const wIdx = wallIndex(FP);
  const living = FP.rooms.find((r) => r.kind === "living")!;
  const livingDoors = doorsOf(FP, wIdx, living.id);
  assert.ok(livingDoors.length > 0, "living room has at least one door on a wall");
  const doorWallIdx = livingDoors[0].wall.index;

  const settings = mergeCeilingWallSettings(
    defaultCeilingWallSettings(FP, 2.7),
    {
      featureWalls: [
        {
          id: "fw-slats-door",
          roomId: living.id,
          wallIndex: doorWallIdx,
          style: "wood_slats",
          slatWidthMm: 30,
          slatGapMm: 15,
          accentColor: "#b88b5a",
          includeFloatingConsole: false,
        },
        {
          id: "fw-stone",
          roomId: living.id,
          wallIndex: livingDoors[0].wall.index,
          style: "stone_split",
          slatWidthMm: 30,
          slatGapMm: 15,
          accentColor: "#dfd9ce",
          includeFloatingConsole: true,
        },
        {
          id: "fw-molding",
          roomId: living.id,
          wallIndex: livingDoors[0].wall.index,
          style: "french_molding",
          slatWidthMm: 30,
          slatGapMm: 15,
          accentColor: "#ece7df",
          includeFloatingConsole: false,
        },
        {
          id: "fw-tv",
          roomId: living.id,
          wallIndex: livingDoors[0].wall.index,
          style: "floating_tv",
          slatWidthMm: 30,
          slatGapMm: 15,
          accentColor: "#b88b5a",
          includeFloatingConsole: true,
          ledBacklight: true,
        },
      ],
    },
    FP,
  );

  const plan = ceilingWallPlan({ fp: FP, settings, market: "SG" });
  const slatsFw = plan.featureWalls.find((f) => f.config.id === "fw-slats-door")!;
  assert.ok(slatsFw.openings.length >= 1, "door opening detected on wall");
  assert.ok(slatsFw.openingAreaM2 > 1.5, "door opening area deducted");
  assert.ok(slatsFw.netAreaM2 < slatsFw.grossAreaM2);
  assert.ok(slatsFw.slatCount > 10);

  // Verify zero wood slats intrude inside any opening rectangle
  for (const sl of slatsFw.slats) {
    const cx = (sl.s0 + sl.s1) / 2;
    for (const op of slatsFw.openings) {
      const horizOverlap = cx > op.s0 + 0.005 && cx < op.s1 - 0.005;
      const vertOverlap = sl.y1 > op.bottom + 0.005 && sl.y0 < op.top - 0.005;
      assert.ok(!(horizOverlap && vertOverlap), "wood slat must never overlap door/window opening");
    }
  }

  const stoneFw = plan.featureWalls.find((f) => f.config.id === "fw-stone")!;
  assert.ok(stoneFw.accentPanelAreaM2 > 0, "stone_split computes sintered stone slab area");
  assert.ok(stoneFw.slatCount > 0, "stone_split includes flanking wood slats");

  const moldFw = plan.featureWalls.find((f) => f.config.id === "fw-molding")!;
  assert.ok(moldFw.moldingFrames.length >= 2, "french_molding generates upper & lower molding frames");
  assert.ok(moldFw.moldingLinearM > 5, "french_molding computes molding linear metres");

  const tvFw = plan.featureWalls.find((f) => f.config.id === "fw-tv")!;
  assert.ok(tvFw.floatingConsole !== null, "floating_tv generates cantilevered TV console");
  assert.ok(tvFw.ledBacklightM > 2, "floating_tv with backlight computes LED strip metres");
});

test("Feature wall checks MEP socket/switch clearance via wallElevation and flags floating console conflicts", () => {
  const living = FP.rooms.find((r) => r.kind === "living")!;
  const wIdx = wallIndex(FP);
  const cleanWall = (wIdx.byRoom.get(living.id) ?? []).sort((a, b) => b.len - a.len)[0];
  const midPt = {
    x: cleanWall.a.x + cleanWall.u.x * (cleanWall.len / 2),
    z: cleanWall.a.z + cleanWall.u.z * (cleanWall.len / 2),
  };

  // Place a wall power utility point right at the wall midpoint; electricalPlan gives wall sockets h = 0.35m (clashes with floating console y=[0.24..0.52])
  const elec = electricalPlan({
    fp: FP,
    placements: [],
    utilityPoints: [{ x: midPt.x, z: midPt.z, kind: "power" }],
    market: "SG",
    lookup: (id) => findItem(id),
  });
  // Inject a deterministic wall socket right behind the floating console
  elec.points.push({
    id: "sock-clash-test",
    device: "tv",
    cls: "general",
    roomId: living.id,
    mount: "wall",
    wall: cleanWall.index,
    s: cleanWall.len / 2,
    h: 0.36,
    loadW: 200,
    at: midPt,
    reason: { en: "TV", "zh-Hans": "电视", "zh-Hant": "電視", ja: "TV" },
  });

  const settings = mergeCeilingWallSettings(
    defaultCeilingWallSettings(FP, 2.7),
    {
      featureWalls: [
        {
          id: "fw-clash",
          roomId: living.id,
          wallIndex: cleanWall.index,
          style: "floating_tv",
          slatWidthMm: 30,
          slatGapMm: 15,
          accentColor: "#b88b5a",
          includeFloatingConsole: true,
        },
      ],
    },
    FP,
  );
  const plan = ceilingWallPlan({ fp: FP, settings, market: "SG", elecPlan: elec });
  const fw = plan.featureWalls[0];
  const clash = fw.socketChecks.find((c) => c.pointId === "sock-clash-test");
  assert.ok(clash, "socket on feature wall is audited");
  assert.equal(clash?.status, "conflict", "socket at h=0.36m behind floating console triggers conflict warning");
});

test("Carpentry BOM computes deterministic quantities and scales cleanly across all 7 markets", () => {
  const settings = defaultCeilingWallSettings(FP, 2.75);
  const sgPlan = ceilingWallPlan({ fp: FP, settings, market: "SG" });

  assert.ok(sgPlan.bom.gypsumAreaM2 > 0);
  assert.ok(sgPlan.bom.gypsumBoards > 0);
  assert.ok(sgPlan.bom.moistureGypsumBoards > 0, "wet zones produce moisture-resistant gypsum boards");
  assert.ok(sgPlan.bom.lightSteelKeelM > 10);
  assert.ok(sgPlan.bom.curtainBoxM > 0);
  assert.ok(sgPlan.bom.ledStripM > 0);
  assert.equal(sgPlan.bom.ledDrivers, Math.max(1, Math.ceil(sgPlan.bom.ledStripM / 10)));
  assert.ok(sgPlan.bom.downlightCount >= 8);
  assert.ok(sgPlan.bom.woodSlatCount > 0);
  assert.ok(sgPlan.bom.totalLocalRange[0] > 0 && sgPlan.bom.totalLocalRange[1] > sgPlan.bom.totalLocalRange[0]);
  assert.equal(sgPlan.bom.explain.length, 4);

  for (const m of MARKETS) {
    const mp = ceilingWallPlan({ fp: FP, settings, market: m.code });
    assert.equal(mp.bom.currency, m.currency);
    assert.equal(mp.bom.gypsumBoards, sgPlan.bom.gypsumBoards, "physical quantities are market-invariant");
    assert.ok(mp.bom.totalLocalRange[1] > mp.bom.totalLocalRange[0]);
  }
});

test("renoQuote cross-checks drywall ceiling & feature wall lines against ceilingWall BOM without breaking existing behavior", () => {
  const settings = defaultCeilingWallSettings(FP, 2.75);
  const cwPlan = ceilingWallPlan({ fp: FP, settings, market: "SG" });

  const inflatedQuoteText = `Contractor Carpentry & Ceiling Quote
1. False ceiling & gypsum L-box 1,400 sqft @ $18 = $25,200
2. TV console with feature wall 18 ft @ $750 = $13,500
Total: $38,700`;
  const parsed = parseRenoText(inflatedQuoteText);

  const reviewWithCw = reviewRenoQuote(
    { ...parsed, text: inflatedQuoteText },
    null,
    "SG",
    "SGD",
    FP,
    null,
    null,
    cwPlan,
  );
  const codes = new Set(reviewWithCw.issues.map((i) => i.code));
  assert.ok(codes.has("over_finish_area"), "excess ceiling sq ft flagged against ceilingWall gypsumAreaM2");
  assert.ok(codes.has("cw_ceiling_high"), "inflated ceiling amount flagged against ceilingWall BOM range");
  assert.ok(codes.has("cw_cove_led_check"), "missing LED strip/driver reminder emitted when coveLed is planned");
  assert.ok(codes.has("cw_feature_wall_high"), "inflated feature-wall amount flagged against featureWall BOM range");

  // Backward compatibility: omitting ceilingWall still works cleanly with no cw_* issues
  const reviewWithoutCw = reviewRenoQuote({ ...parsed, text: inflatedQuoteText }, null, "SG", "SGD", FP);
  assert.ok(!reviewWithoutCw.issues.some((i) => i.code.startsWith("cw_")));
});

test("Standalone agent tools (set_room_ceiling, set_feature_wall, auto_ceiling_wall) mutate Design deterministically and respect scope", () => {
  assert.equal(CEILING_WALL_TOOL_DEFS.length, 3);
  assert.ok(isCeilingWallTool("set_room_ceiling"));
  assert.ok(isCeilingWallTool("set_feature_wall"));
  assert.ok(isCeilingWallTool("auto_ceiling_wall"));
  assert.ok(!isCeilingWallTool("unknown_tool"));

  const design = makeDesign(FP);
  const living = FP.rooms.find((r) => r.kind === "living")!;
  const bedroom = FP.rooms.find((r) => r.kind === "bedroom")!;

  const autoRes = runCeilingWallTool("auto_ceiling_wall", { ceiling_height_m: 2.7, living_style: "suspended" }, { design });
  assert.equal(autoRes.ok, true);
  assert.equal(autoRes.artifact?.kind, "ceiling_wall");
  assert.equal(design.ceilingWall?.rooms[living.id]?.style, "suspended");

  const ceilRes = runCeilingWallTool(
    "set_room_ceiling",
    { room_id: bedroom.id, style: "cove", drop_mm: 360, curtain_box: "double", cove_led: true, downlight_count: 6 },
    { design },
  );
  assert.equal(ceilRes.ok, true);
  const ceilData = ceilRes.data as { clear_status: string; downlight_count: number };
  assert.equal(ceilData.clear_status, "warn", "2.70m - 0.36m = 2.34m triggers clear-height warn");
  assert.equal(ceilData.downlight_count, 6);

  // Scope guard blocks out-of-scope room edits
  const blocked = runCeilingWallTool("set_room_ceiling", { room_id: bedroom.id, style: "flat" }, { design, scope: [living.id] });
  assert.equal(blocked.ok, false);

  // Add & remove feature wall
  const fwRes = runCeilingWallTool(
    "set_feature_wall",
    { room_id: bedroom.id, style: "french_molding", accent_color: "#ece7df", include_floating_console: false },
    { design },
  );
  assert.equal(fwRes.ok, true);
  assert.ok((fwRes.data as { molding_linear_m: number }).molding_linear_m > 0);

  const countBefore = design.ceilingWall!.featureWalls.length;
  const rmRes = runCeilingWallTool("set_feature_wall", { room_id: bedroom.id, remove: true }, { design });
  assert.equal(rmRes.ok, true);
  assert.equal(design.ceilingWall!.featureWalls.length, countBefore - 1);
});

test("Floorplan replacement bumps floorplanRevision and detaches room-linked ceilingWall refs cleanly", () => {
  const design = makeDesign(FP);
  design.ceilingWall = defaultCeilingWallSettings(FP, 2.8);
  assert.ok(Object.keys(design.ceilingWall.rooms).length > 0);
  assert.ok(design.ceilingWall.featureWalls.length > 0);

  const detached = detachCeilingWallRoomRefs(design.ceilingWall);
  assert.deepEqual(detached?.rooms, {});
  assert.deepEqual(detached?.featureWalls, []);
  assert.equal(detached?.ceilingHeightM, 2.8);

  const otherFp = loadFloorplan("sg-condo-2br");
  applyConversationPlan(design, otherFp, false);
  assert.equal(design.floorplanRevision, 2);
  assert.deepEqual(design.ceilingWall?.rooms, {});
  assert.deepEqual(design.ceilingWall?.featureWalls, []);
});
