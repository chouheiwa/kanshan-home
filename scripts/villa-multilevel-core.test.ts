// Villa Stage A comprehensive core unit, zero-clipping & persistence tests:
// - All 3 multi-story templates (JP Ikkodate 3F, SG/GBA Townhouse B1+1F+2F, US Detached Villa 1F+2F+3F)
// - Spiral staircase geometry, 2/3-R Blondel comfort, headroom & polygonal footprint
// - Zero 2D/3D collisions between placements, custom cabinets, stairwells, doors, walls & double-height voids on EVERY floor
// - mergeLevelsSettings bugfix preserving FloorLevel.doors, multi-level stairSpec, voids, roof, exterior & viewMode across PATCH + undo/redo
// - Level-aware layout & cabinet scoping (different floors don't falsely collide; stairwell/void polygons always blocked)
// - Villa & Japanese Ikkodate anti-pitfall rules in rules.ts
// - POST /api/homes with villaTemplateId & custom per-floor initialLevels
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { POST as createHomeApi } from "../src/app/api/homes/route";
import { PATCH as patchDesignApi } from "../src/app/api/designs/[id]/route";
import { findItem } from "../src/lib/home/catalog";
import { ESTATE_FLOORPLANS, searchEstateFloorplans } from "../src/lib/home/estateLibrary";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { obbOverlapsPolygon, validate } from "../src/lib/home/layout";
import {
  buildInitialVillaDesign,
  checkVerticalRiserAlignment,
  computeStairGeometry,
  filterCabinetsForLevel,
  filterPlacementsForLevel,
  findVillaTemplate,
  getBlockedFloorPolygonsForLevel,
  getEffectiveLevelIndex,
  mergeLevelsSettings,
  resolveLevelFloorplan,
  summarizeMultiLevel,
  VILLA_TEMPLATES,
  type StairSpec,
} from "../src/lib/home/levels";
import { checkRules } from "../src/lib/home/rules";
import {
  cabinetFloorObb,
  makeOrientedBox,
  obbInsidePolygon,
  obbOverlaps,
} from "../src/lib/home/spatial/usageField";
import * as store from "../src/lib/home/store";
import type { Placement } from "../src/lib/home/types";

test("Villa Stage A: spiral staircase geometry, 2/3-R Blondel check, headroom & circular footprint", () => {
  const goodSpiral: StairSpec = {
    id: "sp-good",
    kind: "spiral",
    origin: { x: 2.0, z: -1.5 },
    rotationDeg: 0,
    widthM: 0.95,
    innerRadiusM: 0.12,
    outerRadiusM: 1.07,
    totalSweepDeg: 360,
    floorToFloorM: 3.05,
    targetRiserMm: 170,
    treadDepthMm: 265,
    slabThicknessM: 0.25,
    turnDirection: "right",
    hasHandrail: true,
    material: "oak_steel",
  };
  const geo = computeStairGeometry(goodSpiral, { ceilingHeightM: 2.8 });
  assert.equal(geo.validation.passed, true, `Expected valid spiral stair: ${JSON.stringify(geo.validation.issues)}`);
  assert.equal(geo.validation.blondelStatus, "ideal");
  assert.ok(geo.validation.blondelMm >= 600 && geo.validation.blondelMm <= 630, `blondel=${geo.validation.blondelMm}`);
  assert.ok(geo.validation.headroomM >= 2.0, `headroom=${geo.validation.headroomM}`);
  assert.equal(geo.footprintPolygon.length, 16, "spiral footprint should be a 16-sided circular polygon");
  assert.ok(geo.boxes.some((b) => b.id.endsWith("-core") && b.kind === "post"), "must include central column");
  assert.ok(geo.boxes.filter((b) => b.kind === "tread").length >= 12, "must emit radial step boxes");
  assert.ok(geo.boxes.some((b) => b.kind === "handrail"), "must emit outer handrail segments");
  // Bounding box centered on origin with radius outerRadiusM
  assert.ok(Math.abs(geo.boundingBox.maxX - geo.boundingBox.minX - 2.14) < 0.05);

  // Over-wound tight spiral (540 deg with small outer radius) fails headroom & narrow tread at 2/3 R!
  const tightSpiral: StairSpec = {
    ...goodSpiral,
    id: "sp-tight",
    outerRadiusM: 0.85,
    totalSweepDeg: 540,
    hasHandrail: false,
  };
  const badGeo = computeStairGeometry(tightSpiral, {
    ceilingHeightM: 2.6,
    household: { members: [{ id: "m1", age: "senior" }] },
  });
  assert.equal(badGeo.validation.passed, false);
  assert.ok(badGeo.validation.issues.some((i) => i.id.includes("headroom") && i.level === "risk"));
  assert.ok(badGeo.validation.issues.some((i) => i.id.includes("handrail") && i.level === "risk"));
});

test("Villa Stage A: all villa templates have valid structure, stairs, vertical risers & ZERO collisions on every floor", () => {
  assert.ok(VILLA_TEMPLATES.length >= 4);
  const expectedIds = [
    "villa-jp-ikkodate-3f",
    "villa-sg-gba-townhouse-3f",
    "villa-us-single-family-3f",
    "villa-cn-courtyard-3f",
  ];
  for (const id of expectedIds) {
    const tpl = findVillaTemplate(id);
    assert.ok(tpl, `Missing template ${id}`);
    // Integrated into EstateFloorplanLibrary & loadFloorplan
    assert.ok(ESTATE_FLOORPLANS.some((e) => e.id === id), `${id} should be in ESTATE_FLOORPLANS`);
    assert.equal(loadFloorplan(id).id, id);

    const built = buildInitialVillaDesign(id);
    assert.ok(built, `buildInitialVillaDesign failed for ${id}`);
    const { floorplan, levels, placements, cabinets } = built;

    assert.equal(levels.enabled, true);
    assert.equal(levels.levels.length, 3, `${id} should have 3 levels`);
    assert.ok(levels.roof, `${id} should define a roof`);
    assert.ok((levels.exterior?.length ?? 0) >= 3, `${id} should have exterior features`);
    assert.ok((levels.voids?.length ?? 0) >= 1, `${id} should define voids`);

    // Verify vertical wet-zone riser alignment passes cleanly!
    const riser = checkVerticalRiserAlignment(floorplan, levels);
    assert.equal(riser.aligned, true, `${id} riser alignment failed: ${JSON.stringify(riser.issues)}`);

    // Verify multi-level rollup & all staircases pass validation
    const summary = summarizeMultiLevel(floorplan, levels);
    assert.equal(summary.levelCount, 3);
    assert.ok(summary.totalGrossAreaM2 >= 115, `${id} area too small: ${summary.totalGrossAreaM2}`);
    for (const lvl of levels.levels) {
      assert.ok((lvl.rooms?.length ?? 0) >= 3, `${id} L${lvl.levelIndex} needs rooms`);
      assert.ok((lvl.doors?.length ?? 0) >= 2, `${id} L${lvl.levelIndex} needs doors`);
      if (lvl.stairSpec) {
        const sg = computeStairGeometry(lvl.stairSpec, { ceilingHeightM: lvl.ceilingHeightM });
        assert.equal(
          sg.validation.passed,
          true,
          `${id} L${lvl.levelIndex} stair failed: ${JSON.stringify(sg.validation.issues)}`,
        );
      }
    }

    // Verify ZERO 2D/3D collisions on EVERY floor between placements, cabinets, walls, doors, stairwells & voids!
    assert.ok(placements.length >= 6, `${id} should have initial placements across floors`);
    assert.ok(cabinets.items.length >= 3, `${id} should have initial custom cabinets across floors`);

    for (const lvl of levels.levels) {
      const idx = lvl.levelIndex;
      const lvlFp = resolveLevelFloorplan(floorplan, levels, idx);
      const lvlPlacements = filterPlacementsForLevel(placements, idx);
      const lvlCabs = filterCabinetsForLevel(cabinets, idx);
      const blockedPolys = getBlockedFloorPolygonsForLevel(levels, idx);

      // 1. Validate every placement against room walls, doors, other same-floor placements, same-floor cabinets & blocked stair/void polygons
      for (const p of lvlPlacements) {
        assert.equal(getEffectiveLevelIndex(p), idx);
        const others = placements.filter((q) => q.uid !== p.uid);
        const chk = validate(lvlFp, others, p, {
          cabinets,
          levels,
          levelIndex: idx,
          checkDoorSwing: true,
        });
        assert.equal(
          chk.ok,
          true,
          `${id} L${idx} placement ${p.uid} (${p.itemId} in ${p.roomId}) failed: ${chk.ok ? "" : chk.reason}`,
        );
      }

      // 2. Validate every floor-level cabinet stays inside its room, never overlaps another same-floor cabinet,
      //    never overlaps same-floor furniture, and NEVER enters a stairwell or atrium void!
      const floorCabs = lvlCabs.filter((c) => (c.worldPos?.elevationM ?? 0) < 1.2);
      for (let i = 0; i < floorCabs.length; i++) {
        const cab = floorCabs[i];
        const cabObb = cabinetFloorObb(cab);
        assert.ok(cabObb, `${id} L${idx} cabinet ${cab.id} missing worldPos`);
        const room = lvlFp.rooms.find((r) => r.id === cab.roomId);
        assert.ok(room, `${id} L${idx} cabinet ${cab.id} room ${cab.roomId} not found`);
        assert.ok(
          obbInsidePolygon(cabObb, room.polygon, 0.005),
          `${id} L${idx} cabinet ${cab.id} clips outside room ${room.id}`,
        );
        for (const bp of blockedPolys) {
          assert.equal(
            obbOverlapsPolygon(cabObb, bp, 0.01),
            false,
            `${id} L${idx} cabinet ${cab.id} overlaps stairwell/void!`,
          );
        }
        for (let j = i + 1; j < floorCabs.length; j++) {
          const otherObb = cabinetFloorObb(floorCabs[j]);
          if (otherObb) {
            assert.equal(
              obbOverlaps(cabObb, otherObb, 0.005),
              false,
              `${id} L${idx} cabinets ${cab.id} and ${floorCabs[j].id} overlap!`,
            );
          }
        }
        for (const p of lvlPlacements) {
          const it = findItem(p.itemId);
          if (!it || it.shape === "rug") continue;
          const pObb = makeOrientedBox(p.x, p.z, it.w, it.d, p.rot);
          assert.equal(
            obbOverlaps(cabObb, pObb, 0.005),
            false,
            `${id} L${idx} cabinet ${cab.id} overlaps furniture ${p.itemId}!`,
          );
        }
      }
    }
  }

  // Verify Estate Library search finds Japanese Ikkodate & SG Townhouse
  const jpHits = searchEstateFloorplans({ query: "一户建", region: "JP" });
  assert.ok(jpHits.some((e) => e.id === "villa-jp-ikkodate-3f"));
  const sgHits = searchEstateFloorplans({ query: "联排", region: "SG" });
  assert.ok(sgHits.some((e) => e.id === "villa-sg-gba-townhouse-3f"));
});

test("Villa Stage A: mergeLevelsSettings preserves doors, multi-level stairSpec, voids, roof & exterior across PATCH + restore", async () => {
  const built = buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!;
  // Direct unit check on mergeLevelsSettings
  const merged = mergeLevelsSettings(undefined, built.levels, built.floorplan);
  assert.equal(merged.buildingType, "townhouse");
  assert.equal(merged.viewMode, "stacked");
  assert.equal(merged.showExteriorShell, true);
  assert.deepEqual(merged.roof, built.levels.roof);
  assert.equal(merged.exterior?.length, built.levels.exterior?.length);
  assert.equal(merged.voids?.length, built.levels.voids?.length);
  for (let i = 0; i < built.levels.levels.length; i++) {
    const orig = built.levels.levels[i];
    const next = merged.levels[i];
    assert.equal(next.levelIndex, orig.levelIndex);
    assert.equal(next.doors?.length, orig.doors?.length, `L${orig.levelIndex} doors must NOT be dropped!`);
    assert.equal(next.rooms?.length, orig.rooms?.length, `L${orig.levelIndex} rooms must be preserved`);
    assert.equal(Boolean(next.stairSpec), Boolean(orig.stairSpec), `L${orig.levelIndex} stairSpec must be preserved`);
  }

  // Partial patch (only switching activeLevelIndex) must NOT clobber doors, stairs, voids, roof, or exterior
  const switched = mergeLevelsSettings(merged, { activeLevelIndex: 1 }, built.floorplan);
  assert.equal(switched.activeLevelIndex, 1);
  assert.equal(switched.buildingType, "townhouse");
  assert.equal(switched.voids?.length, built.levels.voids?.length);
  assert.equal(switched.exterior?.length, built.levels.exterior?.length);
  assert.ok(switched.levels.find((l) => l.levelIndex === -1)?.stairSpec, "B1 stairSpec preserved");
  assert.ok(switched.levels.find((l) => l.levelIndex === 0)?.stairSpec, "1F stairSpec preserved");
  assert.ok((switched.levels.find((l) => l.levelIndex === 1)?.doors?.length ?? 0) >= 4, "2F doors preserved");

  // Full PATCH /api/designs/[id] & undo/redo restore round-trip through SQLite
  const { user: villaU } = createIsolatedJudgeUser();
  const villaCookie = `${AUTH_COOKIE}=${createAuthSession(villaU.id).token}`;
  const { design } = await store.createHome({
    name: "SG Townhouse Roundtrip",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "villa-sg-gba-townhouse-3f",
    villaTemplateId: "villa-sg-gba-townhouse-3f",
    userId: villaU.id,
  });
  const patchRes = await patchDesignApi(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: villaCookie },
      body: JSON.stringify({
        levels: { ...design.levels, activeLevelIndex: -1, viewMode: "exploded" },
      }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(patchRes.status, 200);
  const reloaded = await store.loadDesign(design.id);
  assert.equal(reloaded?.levels?.activeLevelIndex, -1);
  assert.equal(reloaded?.levels?.viewMode, "exploded");
  assert.equal(reloaded?.levels?.voids?.length, built.levels.voids?.length);
  assert.equal(reloaded?.levels?.exterior?.length, built.levels.exterior?.length);
  assert.ok((reloaded?.levels?.levels.find((l) => l.levelIndex === 1)?.doors?.length ?? 0) >= 4);

  // Restore snapshot preserves multi-level placements, cabinets & levels intact
  const restoreRes = await patchDesignApi(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: villaCookie },
      body: JSON.stringify({
        restore: {
          fullSnapshot: true,
          placements: reloaded!.placements,
          cabinets: reloaded!.cabinets,
          levels: reloaded!.levels,
        },
      }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(restoreRes.status, 200);
  const afterRestore = await store.loadDesign(design.id);
  assert.equal(afterRestore?.placements.length, reloaded!.placements.length);
  assert.equal(afterRestore?.cabinets?.items.length, reloaded!.cabinets?.items.length);
  assert.equal(afterRestore?.levels?.levels.length, 3);
});

test("Villa Stage A: level-aware validation allows vertical stacking across floors & blocks stairwell/atrium voids", () => {
  const built = buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!;
  const { floorplan, levels } = built;

  // 1. Two pieces at the exact same (x, z) on DIFFERENT floors (B1 vs 1F) do NOT collide!
  const b1Fp = resolveLevelFloorplan(floorplan, levels, -1);
  const f1Fp = resolveLevelFloorplan(floorplan, levels, 0);
  const mediaRoom = b1Fp.rooms.find((r) => r.id === "b1-media")!;
  const diningRoom = f1Fp.rooms.find((r) => r.id === "f1-dining")!;
  // Pick a point inside both b1-media and f1-dining (e.g., unshifted (2.0, 7.0) -> shifted (-2.0, 1.3))
  const sharedPt = { x: -2.0, z: 1.3 };
  const pB1: Placement = { uid: "p-b1", itemId: "TBL-COF-OAK", roomId: mediaRoom.id, x: sharedPt.x, z: sharedPt.z, rot: 0, levelIndex: -1 };
  const p1F: Placement = { uid: "p-1f", itemId: "TBL-COF-OAK", roomId: diningRoom.id, x: sharedPt.x, z: sharedPt.z, rot: 0, levelIndex: 0 };
  assert.equal(validate(f1Fp, [pB1], p1F, { levels, levelIndex: 0 }).ok, true, "Different floors must not collide");

  // Same (x, z) on the SAME floor MUST fail!
  const p1FClash: Placement = { uid: "p-1f-2", itemId: "TBL-COF-OAK", roomId: diningRoom.id, x: sharedPt.x, z: sharedPt.z, rot: 0, levelIndex: 0 };
  assert.equal(validate(f1Fp, [p1F], p1FClash, { levels, levelIndex: 0 }).ok, false, "Same floor must collide");

  // 2. Attempting to place furniture inside 2F atrium void or stairwell MUST be rejected!
  const f2Fp = resolveLevelFloorplan(floorplan, levels, 1);
  const voidRoom = f2Fp.rooms.find((r) => r.kind === "void")!;
  const stairRoom = f2Fp.rooms.find((r) => r.kind === "stairwell")!;
  assert.equal(
    validate(f2Fp, [], { uid: "bad-void", itemId: "TBL-COF-OAK", roomId: voidRoom.id, x: -2.2, z: -3.5, rot: 0, levelIndex: 1 }, { levels, levelIndex: 1 }).ok,
    false,
    "Must block placements inside atrium void",
  );
  assert.equal(
    validate(f2Fp, [], { uid: "bad-stair", itemId: "TBL-COF-OAK", roomId: stairRoom.id, x: 2.0, z: -4.0, rot: 0, levelIndex: 1 }, { levels, levelIndex: 1 }).ok,
    false,
    "Must block placements inside stairwell",
  );
});

test("Villa Stage A: Villa & Japanese Ikkodate anti-pitfall rules trigger accurately in rules.ts", () => {
  // 1. Japanese Ikkodate -> narrow stair hoist + 100V 50/60Hz + JIS seismic anchor + outdoor weathering
  const jp = buildInitialVillaDesign("villa-jp-ikkodate-3f")!;
  const jpIssues = checkRules({
    placements: jp.placements,
    cabinets: jp.cabinets,
    levels: jp.levels,
    market: "JP",
    floorplanId: "villa-jp-ikkodate-3f",
  });
  assert.ok(jpIssues.some((i) => i.itemId === "VILLA-JP-STAIR-HOIST"), "Must flag JP narrow stair hoisting");
  assert.ok(jpIssues.some((i) => i.itemId === "VILLA-JP-VOLTAGE-FREQ"), "Must flag JP 100V 50/60Hz");
  assert.ok(jpIssues.some((i) => i.itemId === "VILLA-JP-SEISMIC-ANCHOR"), "Must flag JP JIS seismic anchoring");
  assert.ok(jpIssues.some((i) => i.itemId === "VILLA-OUTDOOR-WEATHERING"), "Must flag outdoor roof terrace weathering");
  assert.ok(!jpIssues.some((i) => i.itemId === "VILLA-BASEMENT-DAMP"), "JP 3F has no basement");

  // 2. SG/GBA Townhouse -> basement dampness + double-height atrium + outdoor courtyard weathering
  const sg = buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!;
  const sgIssues = checkRules({
    placements: sg.placements,
    cabinets: sg.cabinets,
    levels: sg.levels,
    market: "SG",
    floorplanId: "villa-sg-gba-townhouse-3f",
  });
  assert.ok(sgIssues.some((i) => i.itemId === "VILLA-BASEMENT-DAMP"), "Must flag B1 basement dampness & ERV");
  assert.ok(sgIssues.some((i) => i.itemId === "VILLA-ATRIUM-HEIGHT"), "Must flag double-height atrium curtains/hoist/guardrail");
  assert.ok(sgIssues.some((i) => i.itemId === "VILLA-OUTDOOR-WEATHERING"), "Must flag courtyard weathering");
  assert.ok(!sgIssues.some((i) => i.itemId === "VILLA-JP-STAIR-HOIST"), "SG townhouse must not trigger JP rule");

  // 3. Unsafe staircase on B1 surfaces directly in rules.ts!
  const badLevels = structuredClone(sg.levels);
  const b1 = badLevels.levels.find((l) => l.levelIndex === -1)!;
  b1.stairSpec!.targetRiserMm = 215; // steep > 185mm
  b1.stairSpec!.treadDepthMm = 225; // narrow < 250mm
  b1.stairSpec!.hasHandrail = false;
  const badStairIssues = checkRules({
    placements: sg.placements,
    cabinets: sg.cabinets,
    levels: badLevels,
    market: "SG",
    floorplanId: "villa-sg-gba-townhouse-3f",
  });
  assert.ok(
    badStairIssues.some((i) => i.itemId.startsWith("STAIR-L-1-") && i.level === "risk"),
    "Unsafe B1 stair issues must surface in rules.ts",
  );

  // 4. Backward compatibility: standard flat apartment triggers NONE of the villa rules!
  const flatIssues = checkRules({
    placements: [],
    market: "SG",
    floorplanId: "sg-hdb-4rm",
  });
  assert.ok(!flatIssues.some((i) => i.itemId.startsWith("VILLA-")));
});

test("Villa Stage A: POST /api/homes creates full 3-floor Japanese Ikkodate & custom per-floor villa atomically", async () => {
  const { user: apiU } = createIsolatedJudgeUser();
  const apiCookie = `${AUTH_COOKIE}=${createAuthSession(apiU.id).token}`;
  // 1. Built-in villaTemplateId
  const res = await createHomeApi(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: apiCookie },
      body: JSON.stringify({
        name: "世田谷三层木造一户建",
        market: "JP",
        lang: "zh-Hans",
        villaTemplateId: "villa-jp-ikkodate-3f",
      }),
    }),
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as { home: { id: string; market: string }; design: { id: string; levels?: { buildingType?: string; levels: unknown[]; roof?: { style: string } }; placements: Placement[]; cabinets?: { items: unknown[] } } };
  assert.equal(body.home.market, "JP");
  assert.equal(body.design.levels?.buildingType, "ikkodate");
  assert.equal(body.design.levels?.levels.length, 3);
  assert.equal(body.design.levels?.roof?.style, "gable");
  assert.ok(body.design.placements.length >= 6);
  assert.ok(body.design.placements.some((p) => (p.levelIndex ?? 0) === 0), "1F placements present");
  assert.ok(body.design.placements.some((p) => p.levelIndex === 1), "2F placements present");
  assert.ok(body.design.placements.some((p) => p.levelIndex === 2), "3F placements present");
  assert.ok((body.design.cabinets?.items.length ?? 0) >= 3);

  // Reload from SQLite to confirm atomic persistence
  const reloaded = await store.loadDesign(body.design.id);
  assert.equal(reloaded?.levels?.buildingType, "ikkodate");
  assert.equal(reloaded?.levels?.levels.length, 3);
  assert.equal(reloaded?.placements.length, body.design.placements.length);

  // 2. Custom per-floor initialLevels upload via POST /api/homes
  const customRes = await createHomeApi(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: apiCookie },
      body: JSON.stringify({
        name: "自建双层独栋",
        market: "US",
        lang: "en",
        floorplanId: "sg-hdb-4rm",
        initialLevels: {
          enabled: true,
          activeLevelIndex: 0,
          buildingType: "villa",
          levels: [
            {
              id: "lvl-0",
              levelIndex: 0,
              elevationM: 0,
              ceilingHeightM: 3.1,
              uploadedPlanName: "1F-plan.pdf",
              doors: [{ id: "cd1", x: 1, z: 0, rad: 0 }],
            },
            {
              id: "lvl-1",
              levelIndex: 1,
              elevationM: 3.3,
              ceilingHeightM: 2.9,
              uploadedPlanName: "2F-plan.pdf",
              doors: [{ id: "cd2", x: 1, z: 0, rad: 0 }],
            },
          ],
        },
      }),
    }),
  );
  assert.equal(customRes.status, 200);
  const customBody = (await customRes.json()) as { design: { id: string; levels?: { buildingType?: string; levels: Array<{ uploadedPlanName?: string; doors?: unknown[] }> } } };
  assert.equal(customBody.design.levels?.buildingType, "villa");
  assert.equal(customBody.design.levels?.levels.length, 2);
  assert.equal(customBody.design.levels?.levels[0].uploadedPlanName, "1F-plan.pdf");
  assert.equal(customBody.design.levels?.levels[1].uploadedPlanName, "2F-plan.pdf");
  assert.equal(customBody.design.levels?.levels[1].doors?.length, 1);
});
