// Geometric Boundary Regression Test Suite for Item #179:
// Verifies every wall-mounted 3D MEP enclosure & terminal (PZ30 DB panel, NET weak-current box,
// UFH manifold, water supply / JP header box, drain stacks, water heaters, switches, sockets, valves)
// is 100% contained inside a continuous solid wall span across ALL built-in floorplans (presets,
// estates, multi-story villas), legacy & fresh Demo homes, and synthetic narrow-pier/doorway edge cases,
// and verifies conduit/pipe trunk origins follow the final clamped box coordinates.
// Run: npx tsx --test scripts/mep-box-wall-clamp.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { project, toSegment, wallAt, wallIndex, type Wall } from "../src/lib/home/electric/walls";
import { ESTATE_FLOORPLANS } from "../src/lib/home/estateLibrary";
import { roomInterior } from "../src/lib/home/geometry";
import { heatingPlan } from "../src/lib/home/heating/layout";
import { resolveLevelFloorplan } from "../src/lib/home/levels/multiLevel";
import { VILLA_TEMPLATES } from "../src/lib/home/levels/villaTemplates";
import { resolveMepOrigins } from "../src/lib/home/mep/origins";
import {
  MEP_WALL_BOX_SPECS,
  SKIRTING_TOP_M,
  clampWallBoxElevation,
  computeSolidWallSpans,
  isBoxContainedInSolidSpan,
  maxSafeBoxWidthAt,
} from "../src/lib/home/mep/wallSpans";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { PRESETS, boundsOf, splitTJunctions } from "../src/lib/home/presets";
import type { Floorplan, Pt, Room, UtilityPoint } from "../src/lib/home/types";

function hostWallFor(
  fp: Floorplan,
  roomId: string,
  wallIdx: number | undefined,
  at: Pt,
): Wall {
  const idx = wallIndex(fp);
  const roomWalls = idx.byRoom.get(roomId) ?? [];
  const wall =
    (wallIdx !== undefined ? wallAt(idx, roomId, wallIdx) : undefined) ??
    [...roomWalls].sort((a, b) => toSegment(a, at) - toSegment(b, at))[0];
  assert.ok(wall, `Expected host wall for room=${roomId} wall=${wallIdx}`);
  return wall;
}

function assertBoxStrictlyInSolidSpan(
  label: string,
  fp: Floorplan,
  roomId: string,
  wallIdx: number | undefined,
  at: Pt,
  y: number,
  widthM: number,
  heightM: number,
  minMarginM: number,
  avoidWindows = false,
  ceilingH = 2.6,
) {
  const wall = hostWallFor(fp, roomId, wallIdx, at);
  const proj = project(wall, at);
  assert.ok(proj.off <= 0.02, `${label}: box center off host wall line by ${proj.off.toFixed(3)}m`);

  const check = isBoxContainedInSolidSpan(
    fp,
    wall,
    proj.s,
    y,
    widthM,
    heightM,
    minMarginM,
    avoidWindows,
  );
  assert.ok(
    check.valid,
    `${label}: box [${(proj.s - widthM / 2).toFixed(3)}, ${(proj.s + widthM / 2).toFixed(3)}] (w=${widthM}m) ` +
      `not contained with >=${minMarginM}m margin on room=${roomId} wall=${wall.index} (len=${wall.len.toFixed(2)}m, ` +
      `leftClear=${check.leftClearM.toFixed(3)}m, rightClear=${check.rightClearM.toFixed(3)}m, ` +
      `spans=${JSON.stringify(computeSolidWallSpans(fp, wall, { boxBottomY: y - heightM / 2, boxTopY: y + heightM / 2, avoidWindowsAtAllHeights: avoidWindows }))})`,
  );

  // Vertical clearance check for wall-mounted panels/boxes (skip full-height drain stack at y=0.05)
  if (heightM < 2.0) {
    assert.ok(
      y - heightM / 2 >= SKIRTING_TOP_M + 0.02 - 1e-4,
      `${label}: bottom ${(y - heightM / 2).toFixed(3)}m must clear skirting top ${SKIRTING_TOP_M}m`,
    );
    assert.ok(
      y + heightM / 2 <= ceilingH - 0.05 + 1e-4,
      `${label}: top ${(y + heightM / 2).toFixed(3)}m must clear ceiling ${ceilingH}m`,
    );
  }
}

function assertSegmentsTouchPoint(
  label: string,
  segments: { a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number } }[],
  target: { x: number; y: number; z: number },
  tolM = 0.03,
) {
  let minD = Infinity;
  for (const seg of segments) {
    const da = Math.hypot(seg.a.x - target.x, seg.a.y - target.y, seg.a.z - target.z);
    const db = Math.hypot(seg.b.x - target.x, seg.b.y - target.y, seg.b.z - target.z);
    minD = Math.min(minD, da, db);
  }
  assert.ok(
    minD <= tolM,
    `${label}: expected conduit/pipe trunk to originate at (${target.x}, ${target.y}, ${target.z}), nearest endpoint was ${minD.toFixed(3)}m away`,
  );
}

test("1. All built-in floorplans (presets, estate library, multi-story villas): zero MEP box/fixture wall overhang, zero door/window overlap, synced trunk origins", () => {
  const targets: { name: string; fp: Floorplan; market: string }[] = [];
  for (const p of PRESETS) {
    targets.push({ name: `PRESET:${p.id}`, fp: p, market: p.market ?? "SG" });
  }
  for (const e of ESTATE_FLOORPLANS) {
    if (!targets.some((t) => t.fp.id === e.floorplan.id)) {
      targets.push({ name: `ESTATE:${e.id}`, fp: e.floorplan, market: e.market });
    }
  }
  for (const v of VILLA_TEMPLATES) {
    for (const lvl of v.levels.levels) {
      const lvlFp = resolveLevelFloorplan(v.baseFloorplan, v.levels, lvl.levelIndex);
      targets.push({ name: `VILLA:${v.id}:L${lvl.levelIndex}`, fp: lvlFp, market: v.market });
    }
  }

  assert.ok(targets.length >= 30, `Expected comprehensive built-in floorplan coverage, got ${targets.length}`);

  for (const t of targets) {
    const elec = electricalPlan({
      fp: t.fp,
      placements: [],
      settings: {
        smartLevel: "wireless",
        acType: "split",
        waterHeater: "storage",
        kitchen: ["hob", "oven", "dishwasher", "purifier"],
        laundry: ["washer", "dryer"],
        install: "concealed",
      },
      market: t.market,
      lookup: findItem,
    });
    const plumb = plumbingPlan({
      fp: t.fp,
      settings: {
        smartLevel: "wireless",
        acType: "split",
        waterHeater: "storage",
        kitchen: ["hob", "oven", "dishwasher", "purifier"],
        laundry: ["washer", "dryer"],
        install: "concealed",
      },
      market: t.market,
    });
    const heat = heatingPlan({
      fp: t.fp,
      market: t.market,
      settings: { enabled: true },
    });

    // Strong-power DB panel (PZ30)
    assert.ok(elec.panel, `${t.name}: panel must exist`);
    assertBoxStrictlyInSolidSpan(
      `${t.name} DB_PANEL`,
      t.fp,
      elec.panel.roomId,
      elec.panel.wall,
      elec.panel.at,
      elec.panel.h,
      MEP_WALL_BOX_SPECS.panel.widthM,
      MEP_WALL_BOX_SPECS.panel.heightM,
      MEP_WALL_BOX_SPECS.panel.minMarginM,
      true,
    );

    // Weak-current NET box
    assert.ok(elec.networkBox, `${t.name}: networkBox must exist`);
    assertBoxStrictlyInSolidSpan(
      `${t.name} NET_BOX`,
      t.fp,
      elec.networkBox.roomId,
      elec.networkBox.wall,
      elec.networkBox.at,
      elec.networkBox.h,
      MEP_WALL_BOX_SPECS.network.widthM,
      MEP_WALL_BOX_SPECS.network.heightM,
      MEP_WALL_BOX_SPECS.network.minMarginM,
      true,
    );

    // DB panel & NET box must never overlap (horizontal edge clearance >= 0.25m on same wall, Euclidean >= 0.44m)
    const dbNetDist = Math.hypot(elec.panel.at.x - elec.networkBox.at.x, elec.panel.at.z - elec.networkBox.at.z);
    assert.ok(dbNetDist >= 0.44, `${t.name}: DB-NET distance ${dbNetDist.toFixed(3)}m >= 0.44m`);
    if (elec.panel.roomId === elec.networkBox.roomId && elec.panel.wall === elec.networkBox.wall) {
      const sameWallCenterGap = Math.abs((elec.panel.s ?? 0) - (elec.networkBox.s ?? 0));
      const minCenterGap = (MEP_WALL_BOX_SPECS.panel.widthM + MEP_WALL_BOX_SPECS.network.widthM) / 2 + 0.25;
      assert.ok(
        sameWallCenterGap >= minCenterGap - 1e-3,
        `${t.name}: same-wall DB-NET center gap ${sameWallCenterGap.toFixed(3)}m >= ${minCenterGap.toFixed(3)}m`,
      );
    }

    // Conduit trunk origins MUST start at final DB panel & NET box coordinates
    for (const c of elec.circuits) {
      if (c.segments.length > 0) {
        assertSegmentsTouchPoint(`${t.name} circuit ${c.id}`, c.segments, {
          x: elec.panel.at.x,
          y: elec.panel.h,
          z: elec.panel.at.z,
        });
      }
    }
    if (elec.dataRoute?.branches && elec.dataRoute.branches.length > 0) {
      for (const br of elec.dataRoute.branches) {
        if (br.segments.length > 0) {
          assertSegmentsTouchPoint(`${t.name} data branch ${br.id}`, br.segments, {
            x: elec.networkBox.at.x,
            y: elec.networkBox.h,
            z: elec.networkBox.at.z,
          });
        }
      }
    }

    // UFH Manifold (concealed inside kitchen base cabinet at y=0.37m, h=0.26m -> strictly below window sill)
    if (heat.manifold) {
      assertBoxStrictlyInSolidSpan(
        `${t.name} UFH_MANIFOLD`,
        t.fp,
        heat.manifold.roomId,
        heat.manifold.wallIndex,
        heat.manifold.at,
        heat.manifold.h ?? MEP_WALL_BOX_SPECS.ufh_manifold.defaultY,
        MEP_WALL_BOX_SPECS.ufh_manifold.widthM,
        MEP_WALL_BOX_SPECS.ufh_manifold.heightM,
        MEP_WALL_BOX_SPECS.ufh_manifold.minMarginM,
        MEP_WALL_BOX_SPECS.ufh_manifold.avoidWindowsAtAllHeights,
      );
      // UFH supply/return trunks connect to the manifold
      for (const loop of heat.loops) {
        if (loop.supplyTrunk.length > 0) {
          const start = loop.supplyTrunk[0];
          const d = Math.hypot(start.x - heat.manifold.at.x, start.z - heat.manifold.at.z);
          assert.ok(d <= 0.4, `${t.name} UFH ${loop.id} supply trunk starts ${d.toFixed(3)}m from manifold`);
        }
      }
    }

    // Water supply / JP Header Box
    if (plumb.supply) {
      assertBoxStrictlyInSolidSpan(
        `${t.name} SUPPLY`,
        t.fp,
        plumb.supply.roomId,
        plumb.supply.wall,
        plumb.supply.at,
        plumb.supply.h,
        MEP_WALL_BOX_SPECS.supply.widthM,
        MEP_WALL_BOX_SPECS.supply.heightM,
        MEP_WALL_BOX_SPECS.supply.minMarginM,
        true,
      );
    }

    // Every wall-mounted electrical device (sockets, switches, thermostats, water heaters, etc.)
    for (const pt of elec.points) {
      if (pt.mount !== "wall" || pt.device === "ac_outdoor") continue;
      const w = pt.device === "tv" ? 0.172 : pt.device === "water_heater" ? 0.68 : 0.096;
      const h = pt.device === "water_heater" ? 0.36 : 0.104;
      assertBoxStrictlyInSolidSpan(`${t.name} PT:${pt.device}(${pt.id})`, t.fp, pt.roomId, pt.wall, pt.at, pt.h, w, h, 0.045);

      // Must not visually collide with DB panel or NET box on the same wall
      const reservedBoxes: Array<{ label: string; box: { roomId: string; wall?: number; s?: number; h: number } | undefined; bw: number; bh: number }> = [
        { label: "DB_PANEL", box: elec.panel, bw: MEP_WALL_BOX_SPECS.panel.widthM, bh: MEP_WALL_BOX_SPECS.panel.heightM },
        { label: "NET_BOX", box: elec.networkBox, bw: MEP_WALL_BOX_SPECS.network.widthM, bh: MEP_WALL_BOX_SPECS.network.heightM },
      ];
      for (const { label: boxLabel, box, bw, bh } of reservedBoxes) {
        if (box && pt.roomId === box.roomId && pt.wall === box.wall && pt.s !== undefined && box.s !== undefined) {
          const horizOverlap = Math.abs(pt.s - box.s) < (w + bw) / 2 + 0.01;
          const vertOverlap = Math.abs(pt.h - box.h) < (h + bh) / 2 + 0.01;
          assert.equal(
            horizOverlap && vertOverlap,
            false,
            `${t.name}: PT:${pt.device}(${pt.id}) at s=${pt.s},h=${pt.h} overlaps ${boxLabel} at s=${box.s},h=${box.h}`,
          );
        }
      }
    }

    // Every wall-mounted plumbing fixture (water heaters, shower mixers, angle valves, washer taps)
    for (const fx of plumb.fixtures) {
      if (fx.mount !== "wall") continue;
      const w = fx.kind === "water_heater" ? 0.68 : fx.kind === "gas_heater" ? 0.36 : 0.2;
      const h = fx.kind === "water_heater" ? 0.36 : fx.kind === "gas_heater" ? 0.56 : 0.1;
      assertBoxStrictlyInSolidSpan(`${t.name} PLUMB:${fx.kind}(${fx.id})`, t.fp, fx.roomId, fx.wall, fx.at, fx.h, w, h, 0.045);
    }
  }
});

test("2. Regression Item #179: Legacy saved Demo utilityPoints (network right on master door edge) auto-heal into solid wall span with synced Cat6 trunks", () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const living = fp.rooms.find((r) => r.kind === "living")!;
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen")!;
  const livC = roomInterior(living.polygon);
  const kitC = roomInterior(kitchen.polygon);
  const livMinX = Math.min(...living.polygon.map((p) => p.x));
  const livMaxZ = Math.max(...living.polygon.map((p) => p.z));
  const kitMaxX = Math.max(...kitchen.polygon.map((p) => p.x));

  // Reproduce the exact legacy utilityPoints that caused the screenshot overhang bug
  const legacyDemoPoints: UtilityPoint[] = [
    { kind: "panel", x: Math.round((livMinX + 0.35) * 100) / 100, z: Math.round((livMaxZ - 0.35) * 100) / 100 },
    { kind: "network", x: Math.round((livC.x - 0.3) * 100) / 100, z: Math.round((livMaxZ - 0.35) * 100) / 100 },
    { kind: "supply", x: Math.round(kitC.x * 100) / 100, z: Math.round(kitC.z * 100) / 100 },
    { kind: "stack", x: Math.round((kitMaxX - 0.25) * 100) / 100, z: Math.round(kitC.z * 100) / 100 },
  ];

  const elec = electricalPlan({
    fp,
    placements: [],
    utilityPoints: legacyDemoPoints,
    settings: { smartLevel: "wireless", acType: "multi", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "trunking" },
    market: "SG",
    lookup: findItem,
  });

  assert.ok(elec.panel && elec.networkBox, "panel and networkBox resolved");
  assertBoxStrictlyInSolidSpan(
    "LEGACY_DEMO DB_PANEL",
    fp,
    elec.panel.roomId,
    elec.panel.wall,
    elec.panel.at,
    elec.panel.h,
    MEP_WALL_BOX_SPECS.panel.widthM,
    MEP_WALL_BOX_SPECS.panel.heightM,
    MEP_WALL_BOX_SPECS.panel.minMarginM,
    true,
  );
  assertBoxStrictlyInSolidSpan(
    "LEGACY_DEMO NET_BOX",
    fp,
    elec.networkBox.roomId,
    elec.networkBox.wall,
    elec.networkBox.at,
    elec.networkBox.h,
    MEP_WALL_BOX_SPECS.network.widthM,
    MEP_WALL_BOX_SPECS.network.heightM,
    MEP_WALL_BOX_SPECS.network.minMarginM,
    true,
  );

  // Weak-current Cat6 branches MUST start at the healed NET box coordinates (no orphaned floating conduits)
  assert.ok(elec.dataRoute?.branches && elec.dataRoute.branches.length > 0, "dataRoute routed");
  for (const br of elec.dataRoute.branches) {
    assertSegmentsTouchPoint(`LEGACY_DEMO data ${br.id}`, br.segments, {
      x: elec.networkBox.at.x,
      y: elec.networkBox.h,
      z: elec.networkBox.at.z,
    });
  }
});

test("3. Synthetic narrow-pier & door-choked foyer: DB & NET reject narrow wall stubs, fall back to valid adjacent solid wall, and relocate conduit origins", () => {
  // Construct a synthetic 2-room floorplan where the foyer (genkan) has doors on almost every wall
  // leaving only <= 0.40m stubs (too narrow for 0.52m DB panel + margins), while the adjacent living
  // room has wide solid walls.
  const rect = (x0: number, z0: number, x1: number, z1: number): Pt[] => [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ];
  const rooms: Room[] = splitTJunctions([
    {
      id: "foyer",
      kind: "genkan",
      name: { en: "Foyer", "zh-Hans": "玄关", "zh-Hant": "玄關", ja: "玄関" },
      polygon: rect(0, 0, 1.3, 1.4),
      area: 1.8,
    },
    {
      id: "living",
      kind: "living",
      name: { en: "Living", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
      polygon: rect(1.3, 0, 6.3, 4.4),
      area: 22.0,
    },
  ]);
  const syntheticFp: Floorplan = {
    id: "synthetic-narrow-foyer",
    name: { en: "Synthetic Narrow Foyer", "zh-Hans": "合成窄玄关", "zh-Hant": "合成窄玄關", ja: "合成玄関" },
    blurb: { en: "Test", "zh-Hans": "测试", "zh-Hant": "測試", ja: "テスト" },
    market: "CN",
    source: "unit-test",
    rooms,
    doors: [
      { id: "d-entry", x: 0.65, z: 0, rad: 0 }, // Chokes top wall [0..1.3] into [0..0.20] & [1.10..1.30]
      { id: "d-side", x: 0, z: 0.7, rad: 0 }, // Chokes left wall [0..1.4] into [0..0.25] & [1.15..1.40]
      { id: "d-inner", x: 1.3, z: 0.7, rad: 0 }, // Chokes right wall [0..1.4] into [0..0.25] & [1.15..1.40]
      { id: "d-bottom", x: 0.65, z: 1.4, rad: 0 }, // Chokes bottom wall [0..1.3] into [0..0.20] & [1.10..1.30]
    ],
    bounds: boundsOf(rooms),
  };

  const elec = electricalPlan({
    fp: syntheticFp,
    placements: [],
    settings: { smartLevel: "ready", acType: "split", waterHeater: "none", kitchen: [], laundry: [], install: "concealed" },
    market: "CN",
    lookup: findItem,
  });

  assert.ok(elec.panel, "DB panel placed via fallback");
  assert.ok(elec.networkBox, "NET box placed via fallback");
  assert.equal(elec.panel.roomId, "living", "DB panel must reject all <=0.25m foyer stubs and fall back to living room");
  assert.equal(elec.networkBox.roomId, "living", "NET box must reject all <=0.25m foyer stubs and fall back to living room");

  assertBoxStrictlyInSolidSpan(
    "SYNTHETIC DB_PANEL",
    syntheticFp,
    elec.panel.roomId,
    elec.panel.wall,
    elec.panel.at,
    elec.panel.h,
    MEP_WALL_BOX_SPECS.panel.widthM,
    MEP_WALL_BOX_SPECS.panel.heightM,
    MEP_WALL_BOX_SPECS.panel.minMarginM,
    true,
  );
  assertBoxStrictlyInSolidSpan(
    "SYNTHETIC NET_BOX",
    syntheticFp,
    elec.networkBox.roomId,
    elec.networkBox.wall,
    elec.networkBox.at,
    elec.networkBox.h,
    MEP_WALL_BOX_SPECS.network.widthM,
    MEP_WALL_BOX_SPECS.network.heightM,
    MEP_WALL_BOX_SPECS.network.minMarginM,
    true,
  );

  // Every routed circuit must reach all points and originate from the relocated DB panel in living room
  for (const c of elec.circuits) {
    assert.equal(c.unreached.length, 0, `circuit ${c.id} reaches all points from relocated DB panel`);
    if (c.segments.length > 0) {
      assertSegmentsTouchPoint(`SYNTHETIC ${c.id}`, c.segments, {
        x: elec.panel.at.x,
        y: elec.panel.h,
        z: elec.panel.at.z,
      });
    }
  }
});

test("4. Manual clicks inside doorways, wall corners, or on top of each other clamp safely & maintain separation", () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const living = fp.rooms.find((r) => r.kind === "living")!;
  const minX = Math.min(...living.polygon.map((p) => p.x));
  const minZ = Math.min(...living.polygon.map((p) => p.z));
  const entryDoor = fp.doors[0];

  // Click DB right inside the entrance door opening, and click NET right on the exact same corner/spot!
  const origins = resolveMepOrigins(fp, [
    { kind: "panel", x: entryDoor.x, z: entryDoor.z + 0.08 },
    { kind: "network", x: minX + 0.02, z: minZ + 0.02 },
  ]);
  assert.ok(origins.panel && origins.network);
  assert.equal(origins.panel.inferred, false);
  assert.equal(origins.network.inferred, false);

  assertBoxStrictlyInSolidSpan(
    "MANUAL_DOOR_CLICK DB",
    fp,
    origins.panel.roomId,
    origins.panel.wallIndex,
    origins.panel,
    origins.panel.h,
    MEP_WALL_BOX_SPECS.panel.widthM,
    MEP_WALL_BOX_SPECS.panel.heightM,
    MEP_WALL_BOX_SPECS.panel.minMarginM,
    true,
  );
  assertBoxStrictlyInSolidSpan(
    "MANUAL_CORNER_CLICK NET",
    fp,
    origins.network.roomId,
    origins.network.wallIndex,
    origins.network,
    origins.network.h,
    MEP_WALL_BOX_SPECS.network.widthM,
    MEP_WALL_BOX_SPECS.network.heightM,
    MEP_WALL_BOX_SPECS.network.minMarginM,
    true,
  );

  // Also test clicking both panel & network at the exact same interior wall coordinate
  const sameSpot = resolveMepOrigins(fp, [
    { kind: "panel", x: minX + 1.5, z: minZ + 0.1 },
    { kind: "network", x: minX + 1.5, z: minZ + 0.1 },
  ]);
  assert.ok(sameSpot.panel && sameSpot.network);
  const gap = Math.hypot(sameSpot.panel.x - sameSpot.network.x, sameSpot.panel.z - sameSpot.network.z);
  assert.ok(gap >= 0.44, `Co-located manual DB & NET must auto-separate (>=0.44m, got ${gap.toFixed(3)}m)`);

  // Also test autoInferOrigins: false path (snapMarkedPoint in electric/plan.ts)
  const manualOnly = electricalPlan({
    fp,
    placements: [],
    utilityPoints: [
      { kind: "panel", x: entryDoor.x, z: entryDoor.z + 0.08 },
      { kind: "network", x: minX + 0.02, z: minZ + 0.02 },
    ],
    autoInferOrigins: false,
    market: "SG",
    lookup: findItem,
  });
  assert.ok(manualOnly.panel && manualOnly.networkBox);
  assertBoxStrictlyInSolidSpan(
    "MANUAL_ONLY DB",
    fp,
    manualOnly.panel.roomId,
    manualOnly.panel.wall,
    manualOnly.panel.at,
    manualOnly.panel.h,
    MEP_WALL_BOX_SPECS.panel.widthM,
    MEP_WALL_BOX_SPECS.panel.heightM,
    MEP_WALL_BOX_SPECS.panel.minMarginM,
    true,
  );
  assertBoxStrictlyInSolidSpan(
    "MANUAL_ONLY NET",
    fp,
    manualOnly.networkBox.roomId,
    manualOnly.networkBox.wall,
    manualOnly.networkBox.at,
    manualOnly.networkBox.h,
    MEP_WALL_BOX_SPECS.network.widthM,
    MEP_WALL_BOX_SPECS.network.heightM,
    MEP_WALL_BOX_SPECS.network.minMarginM,
    true,
  );
});

test("5. Elevation clamping & defensive maxSafeBoxWidthAt guard rails", () => {
  // Low ceiling (2.2m): high box must not poke into ceiling slab
  const highY = clampWallBoxElevation(2.3, 0.34, 2.2);
  assert.ok(highY + 0.17 <= 2.2 - 0.11, `highY=${highY} clears 2.2m ceiling`);

  // Low box: bottom must strictly clear 0.09m skirting
  const lowY = clampWallBoxElevation(0.1, 0.25, 2.6);
  assert.ok(lowY - 0.125 >= SKIRTING_TOP_M + 0.03, `lowY=${lowY} clears skirting`);

  // maxSafeBoxWidthAt returns exact symmetric available width inside solid span
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const idx = wallIndex(fp);
  const livingWalls = idx.byRoom.get("living")!;
  const topWall = livingWalls[0]; // len = 7.0m, door at s = 6.2 -> solid span [0, 5.75]
  const safeAtCenter = maxSafeBoxWidthAt(fp, topWall, 2.5, 1.6, 0.34, 0.04, true);
  assert.ok(safeAtCenter !== null && safeAtCenter >= 4.0, `Wide center safe width=${safeAtCenter}`);
  const safeInsideDoor = maxSafeBoxWidthAt(fp, topWall, 6.2, 1.6, 0.34, 0.04, true);
  assert.equal(safeInsideDoor, null, "Inside doorway returns null");
});
