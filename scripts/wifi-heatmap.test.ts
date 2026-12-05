// Item #139: Whole-Home Networking Planner & 3D 5GHz Wi-Fi Signal Heatmap unit tests.
// Run: npx tsx --test scripts/wifi-heatmap.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { defaultWifiTopology, mergeElectric, resolveElectric } from "../src/lib/home/electric/settings";
import { roomInterior, windowFor } from "../src/lib/home/geometry";
import { pointInPolygon } from "../src/lib/home/layout";
import { buildInitialVillaDesign, resolveLevelFloorplan } from "../src/lib/home/levels";
import { doorsOf, project, toSegment, wallIndex } from "../src/lib/home/electric/walls";
import {
  computeWifiCoverage,
  evaluateRaySignalDbm,
  type WifiBackhaulRun,
  type WifiWallSegment,
} from "../src/lib/home/mep/wifiHeatmap";
import { buildMepBom } from "../src/lib/home/mepBom";
import { PRESETS } from "../src/lib/home/presets";
import { computeThemeCostBreakdown } from "../src/lib/home/themes/apply";
import type { Design, ElectricSettings, Floorplan, Placement, Room, WifiTopology } from "../src/lib/home/types";

const hdb4 = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
const hdb5 = PRESETS.find((p) => p.id === "sg-hdb-5rm")!;
const jp2ldk = PRESETS.find((p) => p.id === "jp-2ldk")!;

/** Synthetic 143㎡ 4-bedroom luxury flat (15.0m × 9.6m) for large-flat 5GHz propagation testing. */
function makeLargeFlat143(): Floorplan {
  const mkRoom = (id: string, kind: Room["kind"], nameZh: string, x0: number, z0: number, x1: number, z1: number): Room => ({
    id,
    kind,
    name: { en: id, "zh-Hans": nameZh, "zh-Hant": nameZh, ja: nameZh },
    polygon: [
      { x: x0, z: z0 },
      { x: x1, z: z0 },
      { x: x1, z: z1 },
      { x: x0, z: z1 },
    ],
    area: Math.round((x1 - x0) * (z1 - z0) * 10) / 10,
  });
  const rooms: Room[] = [
    mkRoom("living", "living", "客餐厅", 0, 0, 8.2, 5.0),
    mkRoom("kitchen", "kitchen", "厨房", 8.2, 0, 11.4, 3.2),
    mkRoom("dining", "dining", "西厨岛台", 11.4, 0, 15.0, 3.2),
    mkRoom("hall", "other", "过道", 8.2, 3.2, 15.0, 5.0),
    mkRoom("master", "bedroom", "主卧套房", 0, 5.0, 4.6, 9.6),
    mkRoom("master_bath", "bathroom", "主卫", 4.6, 5.0, 6.8, 7.3),
    mkRoom("bath2", "bathroom", "公卫", 4.6, 7.3, 6.8, 9.6),
    mkRoom("bed2", "bedroom", "次卧", 6.8, 5.0, 10.6, 9.6),
    mkRoom("bed3", "bedroom", "儿童房", 10.6, 5.0, 15.0, 7.3),
    mkRoom("study", "study", "书房", 10.6, 7.3, 15.0, 9.6),
  ];
  return {
    id: "cn-flat-143",
    name: { en: "143m² 4BR Flat", "zh-Hans": "143㎡ 四房两卫大平层", "zh-Hant": "143㎡ 四房大平層", ja: "143㎡ 4LDK" },
    blurb: { en: "Large 143m² flat", "zh-Hans": "143㎡ 大平层", "zh-Hant": "143㎡ 大平層", ja: "143㎡" },
    market: "CN",
    source: "test",
    rooms,
    doors: [
      { id: "d0", x: 7.4, z: 0, rad: 0 },
      { id: "d1", x: 8.2, z: 1.6, rad: 0 },
      { id: "d2", x: 11.4, z: 1.6, rad: 0 },
      { id: "d3", x: 8.2, z: 4.1, rad: 0 },
      { id: "d4", x: 3.6, z: 5.0, rad: 0 },
      { id: "d5", x: 4.6, z: 6.1, rad: 0 },
      { id: "d6", x: 5.7, z: 5.0, rad: 0 },
      { id: "d7", x: 8.6, z: 5.0, rad: 0 },
      { id: "d8", x: 12.2, z: 5.0, rad: 0 },
      { id: "d9", x: 12.8, z: 7.3, rad: 0 },
    ],
    bounds: { minX: 0, maxX: 15.0, minZ: 0, maxZ: 9.6 },
  };
}

function makeDesign(fp: Floorplan, electric?: Partial<ElectricSettings>, market = "SG"): Design {
  return {
    id: "wifi-test-design",
    createdAt: 1700000000000,
    market,
    lang: "zh-Hans",
    floorplanId: fp.id,
    placements: [],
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

test("1. single_router produces measurably lower 5GHz coverage and more weak/dead rooms than wired_mesh, ac_poe_ap, and fttr on SG Tengah & 143㎡ flat", () => {
  const flat143 = makeLargeFlat143();
  for (const fp of [hdb4, hdb5, flat143]) {
    const single = computeWifiCoverage(fp, { wifiTopology: "single_router" });
    const mesh = computeWifiCoverage(fp, { wifiTopology: "wired_mesh" });
    const ap = computeWifiCoverage(fp, { wifiTopology: "ac_poe_ap" });
    const fttr = computeWifiCoverage(fp, { wifiTopology: "fttr" });

    assert.ok(single.deadRoomCount >= 2, `${fp.id}: single_router must expose >= 2 dead rooms (got ${single.deadRoomCount})`);
    assert.ok(
      single.overallCoveragePct < mesh.overallCoveragePct,
      `${fp.id}: single_router (${single.overallCoveragePct}%) must be lower than wired_mesh (${mesh.overallCoveragePct}%)`,
    );
    assert.ok(
      single.overallCoveragePct < ap.overallCoveragePct,
      `${fp.id}: single_router (${single.overallCoveragePct}%) must be lower than ac_poe_ap (${ap.overallCoveragePct}%)`,
    );
    assert.ok(
      single.overallCoveragePct < fttr.overallCoveragePct,
      `${fp.id}: single_router (${single.overallCoveragePct}%) must be lower than fttr (${fttr.overallCoveragePct}%)`,
    );
    assert.ok(
      single.deadRoomCount > mesh.deadRoomCount,
      `${fp.id}: single_router dead rooms (${single.deadRoomCount}) must exceed wired_mesh (${mesh.deadRoomCount})`,
    );
    assert.ok(
      ap.overallCoveragePct >= 90,
      `${fp.id}: ac_poe_ap must achieve >= 90% coverage (got ${ap.overallCoveragePct}%)`,
    );
    assert.equal(ap.deadRoomCount, 0, `${fp.id}: ac_poe_ap must have 0 dead rooms`);
    assert.ok(
      fttr.overallCoveragePct >= 90,
      `${fp.id}: fttr must achieve >= 90% coverage (got ${fttr.overallCoveragePct}%)`,
    );
    assert.equal(fttr.deadRoomCount, 0, `${fp.id}: fttr must have 0 dead rooms`);

    // Backhaul runs must connect active nodes cleanly back to Weak-Current Box (including main router TV-wall Cat6A uplink)
    assert.equal(single.backhaulRuns.length, 1);
    assert.ok(single.totalBackhaulM > 0);
    assert.ok(mesh.backhaulRuns.length >= 2 && mesh.totalBackhaulM > 0);
    assert.ok(ap.backhaulRuns.length >= 3 && ap.totalBackhaulM > 0);
    assert.ok(fttr.backhaulRuns.every((r) => r.kind === "fiber") && fttr.totalBackhaulM > 0);
  }
});

test("2. Concrete/load-bearing walls attenuate more strongly than normal partitions and open doorways", () => {
  const src = { x: 1, z: 2 };
  const dst = { x: 5, z: 2 };

  const concreteWall: WifiWallSegment[] = [
    { a: { x: 3, z: 0 }, b: { x: 3, z: 4 }, len: 4, isStructural: true, isExterior: false, doorIntervals: [] },
  ];
  const partitionWall: WifiWallSegment[] = [
    { a: { x: 3, z: 0 }, b: { x: 3, z: 4 }, len: 4, isStructural: false, isExterior: false, doorIntervals: [] },
  ];
  const doorwayWall: WifiWallSegment[] = [
    { a: { x: 3, z: 0 }, b: { x: 3, z: 4 }, len: 4, isStructural: true, isExterior: false, doorIntervals: [[1.55, 2.45]] },
  ];

  const sigFree = evaluateRaySignalDbm(src, dst, []);
  const sigDoor = evaluateRaySignalDbm(src, dst, doorwayWall);
  const sigPartition = evaluateRaySignalDbm(src, dst, partitionWall);
  const sigConcrete = evaluateRaySignalDbm(src, dst, concreteWall);
  const sigUpperFloor = evaluateRaySignalDbm(src, dst, [], { floorDelta: 1 });

  assert.ok(sigFree.dbm > sigDoor.dbm, "Doorway must attenuate relative to free space");
  assert.ok(sigDoor.dbm > sigPartition.dbm, "Interior partition must attenuate more than open doorway");
  assert.ok(sigPartition.dbm > sigConcrete.dbm, "Concrete structural wall must attenuate more than interior partition");
  assert.ok(Math.abs((sigFree.dbm - sigDoor.dbm) - 2.0) < 0.01, "Doorway loss must equal 2.0 dB");
  assert.ok(Math.abs((sigFree.dbm - sigPartition.dbm) - 7.5) < 0.01, "Partition loss must equal 7.5 dB");
  assert.ok(Math.abs((sigFree.dbm - sigConcrete.dbm) - 12.0) < 0.01, "Concrete wall loss must equal 12.0 dB");
  assert.ok(Math.abs((sigFree.dbm - sigUpperFloor.dbm) - 18.0) < 0.01, "Inter-floor slab penalty must equal 18.0 dB");
});

test("3. Switching wifiTopology deterministically updates buildMepBom() and computeThemeCostBreakdown().mepLocal", () => {
  const topos: WifiTopology[] = ["single_router", "wired_mesh", "ac_poe_ap", "fttr"];
  const bomMidpoints: number[] = [];
  const mepLocals: number[] = [];
  const totalLocals: number[] = [];

  for (const topo of topos) {
    const design = makeDesign(hdb4, { wifiTopology: topo }, "SG");
    const el = electricalPlan({
      fp: hdb4,
      placements: [],
      settings: design.electric,
      market: "SG",
      lookup: findItem,
    });
    const bom = buildMepBom({ electrical: el, market: "SG" });
    const wifiLine = bom.lines.find((l) => l.code === "EL-WIFI");
    assert.ok(wifiLine, `EL-WIFI line must exist for ${topo}`);
    bomMidpoints.push((wifiLine.totalLow + wifiLine.totalHigh) / 2);

    const cost = computeThemeCostBreakdown(design, "SG", undefined, hdb4);
    const sumBuckets =
      Math.round((cost.hardDecorLocal + cost.tilingLocal + cost.cabinetsLocal + cost.furnitureLocal + cost.mepLocal) * 100) / 100;
    assert.ok(Math.abs(sumBuckets - cost.totalLocal) < 0.05, "5-bucket whole-home total invariant must hold");
    mepLocals.push(cost.mepLocal);
    totalLocals.push(cost.totalLocal);
  }

  for (let i = 1; i < topos.length; i++) {
    assert.ok(
      bomMidpoints[i] > bomMidpoints[i - 1],
      `EL-WIFI ${topos[i]} (${bomMidpoints[i]}) must exceed ${topos[i - 1]} (${bomMidpoints[i - 1]})`,
    );
    assert.ok(
      mepLocals[i] > mepLocals[i - 1],
      `mepLocal ${topos[i]} (${mepLocals[i]}) must exceed ${topos[i - 1]} (${mepLocals[i - 1]})`,
    );
    assert.ok(
      totalLocals[i] > totalLocals[i - 1],
      `totalLocal ${topos[i]} (${totalLocals[i]}) must exceed ${topos[i - 1]} (${totalLocals[i - 1]})`,
    );
  }
});

test("4. Multi-floor villa rooms compute valid nodes & coverage per floor without NaN or out-of-bounds coordinates", () => {
  const villa = buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!;
  assert.ok(villa && villa.levels.levels.length >= 2, "Villa preset must have multiple floors");
  const totalLevels = villa.levels.levels.length;

  for (const lvl of villa.levels.levels) {
    const levelFp = resolveLevelFloorplan(villa.floorplan, villa.levels, lvl.levelIndex);
    const single = computeWifiCoverage(levelFp, { wifiTopology: "single_router" }, lvl.levelIndex, totalLevels);
    const ap = computeWifiCoverage(levelFp, { wifiTopology: "ac_poe_ap" }, lvl.levelIndex, totalLevels);
    const fttr = computeWifiCoverage(levelFp, { wifiTopology: "fttr" }, lvl.levelIndex, totalLevels);

    for (const res of [single, ap, fttr]) {
      assert.ok(Number.isFinite(res.overallCoveragePct), `Floor ${lvl.levelIndex} coveragePct must be finite`);
      assert.ok(res.nodes.length >= 1, `Floor ${lvl.levelIndex} must have >= 1 node`);
      assert.ok(res.roomStats.length >= 1, `Floor ${lvl.levelIndex} must have roomStats`);
      for (const n of res.nodes) {
        assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z), `Node ${n.id} must be finite`);
        assert.ok(
          n.x >= levelFp.bounds.minX - 0.05 &&
            n.x <= levelFp.bounds.maxX + 0.05 &&
            n.z >= levelFp.bounds.minZ - 0.05 &&
            n.z <= levelFp.bounds.maxZ + 0.05,
          `Node ${n.id} (${n.x}, ${n.z}) must stay within floor bounds`,
        );
        const hostRoom = levelFp.rooms.find((r) => r.id === n.roomId);
        assert.ok(hostRoom, `Node ${n.id} roomId ${n.roomId} must exist`);
        assert.ok(pointInPolygon({ x: n.x, z: n.z }, hostRoom.polygon), `Node ${n.id} must lie strictly inside its room polygon`);
      }
      for (const rs of res.roomStats) {
        assert.ok(Number.isFinite(rs.avgDbm) && Number.isFinite(rs.minDbm), `Room ${rs.roomId} dBm must be finite`);
      }
    }

    // Upper/lower floors on single_router suffer inter-floor slab penalty vs dedicated floor APs
    if (lvl.levelIndex !== 0) {
      assert.ok(
        ap.overallCoveragePct > single.overallCoveragePct,
        `Villa level ${lvl.levelIndex}: ac_poe_ap (${ap.overallCoveragePct}%) must outperform single_router (${single.overallCoveragePct}%)`,
      );
      assert.ok(ap.overallCoveragePct >= 90, `Villa level ${lvl.levelIndex}: ac_poe_ap must reach >= 90%`);
      assert.equal(ap.deadRoomCount, 0, `Villa level ${lvl.levelIndex}: ac_poe_ap must have 0 dead rooms`);
    }
  }
});

test("5. Area-based defaults, mergeElectric validation & strict interior grid clipping", () => {
  assert.equal(defaultWifiTopology(jp2ldk, 1), "single_router", "Small studio < 65㎡ defaults to single_router");
  assert.equal(defaultWifiTopology(hdb4, 1), "wired_mesh", "Standard ~95㎡ flat defaults to wired_mesh");
  assert.equal(defaultWifiTopology(makeLargeFlat143(), 1), "ac_poe_ap", "Large >= 135㎡ flat defaults to ac_poe_ap");
  assert.equal(defaultWifiTopology(hdb4, 3), "ac_poe_ap", "Multi-story villa defaults to ac_poe_ap");

  const resolved = resolveElectric(undefined, hdb4, "SG");
  assert.equal(resolved.wifiTopology, "wired_mesh");

  const merged = mergeElectric(undefined, { wifiTopology: "fttr" }, hdb4, "SG");
  assert.equal(merged.wifiTopology, "fttr");
  assert.throws(() => mergeElectric(undefined, { wifiTopology: "invalid_mode" }, hdb4, "SG"));

  // Strict interior clipping: non-NaN grid cells must all lie inside a room polygon
  const cov = computeWifiCoverage(hdb4, { wifiTopology: "ac_poe_ap" });
  const { minX, maxX, minZ, maxZ, cols, rows, cells } = cov.grid;
  const spanW = maxX - minX;
  const spanD = maxZ - minZ;
  let checkedValid = 0;
  for (let r = 0; r < rows; r++) {
    const gz = minZ + (r + 0.5) * (spanD / rows);
    for (let c = 0; c < cols; c++) {
      const val = cells[r * cols + c];
      if (Number.isNaN(val)) continue;
      checkedValid++;
      const gx = minX + (c + 0.5) * (spanW / cols);
      assert.ok(
        hdb4.rooms.some((room) => pointInPolygon({ x: gx, z: gz }, room.polygon)),
        `Valid cell (${gx.toFixed(2)}, ${gz.toFixed(2)}) must lie inside a room polygon`,
      );
    }
  }
  assert.ok(checkedValid > 100, "Heatmap grid must evaluate > 100 interior cells");
});

function assertStrictOrthogonalRun(run: WifiBackhaulRun, ctx: string) {
  assert.ok(run.points.length >= 2, `${ctx}: run ${run.id} must have >= 2 points`);
  for (let i = 1; i < run.points.length; i++) {
    const a = run.points[i - 1];
    const b = run.points[i];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    const dz = Math.abs(b.z - a.z);
    // Pure vertical (dx === 0 && dz === 0) OR pure horizontal along X or Z (dy === 0 && (dx === 0 || dz === 0))
    const isVertical = dx < 1e-4 && dz < 1e-4;
    const isHorizX = dy < 1e-4 && dz < 1e-4;
    const isHorizZ = dy < 1e-4 && dx < 1e-4;
    assert.ok(
      isVertical || isHorizX || isHorizZ,
      `${ctx}: run ${run.id} segment ${i - 1}->${i} (${a.x},${a.y},${a.z})->(${b.x},${b.y},${b.z}) must be strictly orthogonal (dx=${dx}, dy=${dy}, dz=${dz})`,
    );
  }
}

function minDistToRoomWall(fp: Floorplan, roomId: string, pt: { x: number; z: number }): number {
  const idx = wallIndex(fp);
  const walls = idx.byRoom.get(roomId) ?? [];
  assert.ok(walls.length > 0, `Room ${roomId} must have walls`);
  return Math.min(...walls.map((w) => toSegment(w, pt)));
}

function isInDoorOrWindowOpening(fp: Floorplan, room: Room, pt: { x: number; z: number }): boolean {
  const idx = wallIndex(fp);
  const walls = idx.byRoom.get(room.id) ?? [];
  const closestWall = [...walls].sort((a, b) => toSegment(a, pt) - toSegment(b, pt))[0];
  if (!closestWall) return false;
  const s = project(closestWall, pt).s;
  for (const d of doorsOf(fp, idx, room.id)) {
    if (d.wall === closestWall && Math.abs(s - d.s) < 0.44) return true;
  }
  const win = windowFor(room, fp);
  if (win && toSegment(closestWall, win.a) < 0.08 && toSegment(closestWall, win.b) < 0.08) {
    const [s0, s1] = [project(closestWall, win.a).s, project(closestWall, win.b).s].sort((a, b) => a - b);
    if (s >= s0 + 0.02 && s <= s1 - 0.02) return true;
  }
  return false;
}

test("6. Real home-renovation placement rules: no center routers/Mesh, flush 86 wall APs avoiding openings, ceiling-only center APs, and 100% orthogonal routing", () => {
  const flat143 = makeLargeFlat143();
  const topologies: WifiTopology[] = ["single_router", "wired_mesh", "ac_poe_ap", "fttr"];

  for (const fp of [hdb4, hdb5, jp2ldk, flat143]) {
    for (const topo of topologies) {
      const res = computeWifiCoverage(fp, { wifiTopology: topo });

      // 1. Weak-current box must sit flush on a solid wall (y ≈ 0.45m, <= 0.04m from wall, never in door/window)
      assert.equal(res.networkBox.mountType, "wall_box", `${fp.id}/${topo}: networkBox mountType`);
      assert.ok(Math.abs(res.networkBox.y - 0.45) < 0.02, `${fp.id}/${topo}: networkBox y must be ~0.45m`);
      const netWallDist = minDistToRoomWall(fp, res.networkBox.roomId, res.networkBox);
      assert.ok(netWallDist <= 0.045, `${fp.id}/${topo}: networkBox must be flush on wall (dist=${netWallDist})`);
      const netRoom = fp.rooms.find((r) => r.id === res.networkBox.roomId)!;
      assert.ok(
        !isInDoorOrWindowOpening(fp, netRoom, res.networkBox),
        `${fp.id}/${topo}: networkBox must not sit inside a door or window opening`,
      );

      // 2. Check every placed node against mountType geometric invariants
      for (const n of res.nodes) {
        const room = fp.rooms.find((r) => r.id === n.roomId)!;
        const center = roomInterior(room.polygon);
        const distFromCenter = Math.hypot(n.x - center.x, n.z - center.z);
        const distFromWall = minDistToRoomWall(fp, n.roomId, n);

        assert.ok(n.mountLabel["zh-Hans"].length > 4 && n.mountLabel.en.length > 4, `${fp.id}/${topo}/${n.id}: mountLabel must be populated`);
        assert.ok(n.wiringLabel["zh-Hans"].length > 4, `${fp.id}/${topo}/${n.id}: wiringLabel must be populated`);

        if (n.mountType === "ceiling") {
          // ONLY ceiling APs may sit in room center, and must be at ceiling height (>= 2.3m)
          assert.equal(n.kind, "ceiling_ap", `${fp.id}/${topo}/${n.id}: only ceiling_ap may have mountType=ceiling`);
          assert.ok(n.y >= 2.3, `${fp.id}/${topo}/${n.id}: ceiling AP must have y >= 2.3m (got ${n.y})`);
        } else if (n.mountType === "wall_86") {
          // 86 wall-plate APs must sit strictly flush on solid wall at y = 0.35m, clear of doors & windows
          assert.ok(Math.abs(n.y - 0.35) < 0.02, `${fp.id}/${topo}/${n.id}: wall_86 y must be ~0.35m (got ${n.y})`);
          assert.ok(distFromWall <= 0.045, `${fp.id}/${topo}/${n.id}: wall_86 must be flush on wall (dist=${distFromWall})`);
          assert.ok(
            !isInDoorOrWindowOpening(fp, room, n),
            `${fp.id}/${topo}/${n.id}: wall_86 must not sit inside a door or window opening`,
          );
          assert.ok(distFromCenter > 0.35, `${fp.id}/${topo}/${n.id}: wall_86 must not sit in room center`);
        } else if (n.mountType === "furniture_top") {
          // Main router & Mesh nodes must sit against a solid wall / console edge, NEVER in room center!
          assert.ok(distFromWall <= 0.38, `${fp.id}/${topo}/${n.id}: furniture_top router/Mesh must hug wall/console (dist=${distFromWall})`);
          assert.ok(
            distFromCenter > 0.45,
            `${fp.id}/${topo}/${n.id}: router/Mesh must NEVER sit in room center (distFromCenter=${distFromCenter.toFixed(2)}m)`,
          );
          assert.ok(n.y >= 0.42 && n.y <= 1.15, `${fp.id}/${topo}/${n.id}: furniture_top y must be console height (got ${n.y})`);
        }
      }

      // 3. Zero diagonal segments across ALL backhaul cable runs
      for (const run of res.backhaulRuns) {
        assertStrictOrthogonalRun(run, `${fp.id}/${topo}`);
        const targetNode = res.nodes.find((n) => n.id === run.nodeId)!;
        if (targetNode.mountType === "ceiling") {
          assert.equal(run.craft, "ceiling_run");
          assert.ok(
            run.points.some((p) => p.y >= 2.3),
            `${fp.id}/${topo}/${run.id}: ceiling AP run must route at ceiling height`,
          );
        } else {
          assert.equal(run.craft, "floor_wall");
          assert.ok(
            run.points.some((p) => Math.abs(p.y - 0.04) < 0.02),
            `${fp.id}/${topo}/${run.id}: wall/furniture node run must route along floor (y=0.04m)`,
          );
        }
      }
    }
  }
});

test("7. Furniture-aware placement: living TV cabinet anchors main router, bedroom desk/nightstand anchors Mesh, and wall_86 avoids wardrobe", () => {
  const roomBox = (id: string) => {
    const r = hdb4.rooms.find((x) => x.id === id)!;
    const xs = r.polygon.map((p) => p.x);
    const zs = r.polygon.map((p) => p.z);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  };
  const liv = roomBox("living");
  const mas = roomBox("master");
  const b3 = roomBox("bed3");

  // Place a TV cabinet on living top solid wall, bed + nightstand + wardrobe in master, and desk + wardrobe in bed3
  const tvX = +(liv.minX + 2.6).toFixed(3);
  const tvZ = +(liv.minZ + 0.21).toFixed(3);
  const bedX = +((mas.minX + mas.maxX) / 2).toFixed(3);
  const bedZ = +(mas.maxZ - 1.1).toFixed(3);
  const nsX = +(mas.minX + 0.9).toFixed(3);
  const nsZ = +(mas.maxZ - 0.22).toFixed(3);
  const masWdrX = +(mas.maxX - 0.3).toFixed(3);
  const masWdrZ = +((mas.minZ + mas.maxZ) / 2).toFixed(3);
  const deskX = +(b3.maxX - 0.35).toFixed(3);
  const deskZ = +((b3.minZ + b3.maxZ) / 2).toFixed(3);
  const b3WdrX = +(b3.minX + 0.3).toFixed(3);
  const b3WdrZ = +((b3.minZ + b3.maxZ) / 2).toFixed(3);

  const placements: Placement[] = [
    { uid: "tv-1", itemId: "CAB-TV-OAK", roomId: "living", x: tvX, z: tvZ, rot: 0 },
    { uid: "bed-1", itemId: "BED-Q-OAK", roomId: "master", x: bedX, z: bedZ, rot: 180 },
    { uid: "ns-1", itemId: "NS-OAK", roomId: "master", x: nsX, z: nsZ, rot: 180 },
    { uid: "wdr-1", itemId: "WDR-2D-OAK", roomId: "master", x: masWdrX, z: masWdrZ, rot: 270 },
    { uid: "desk-1", itemId: "DSK-OAK-12", roomId: "bed3", x: deskX, z: deskZ, rot: 270 },
    { uid: "wdr-3", itemId: "WDR-2D-OAK", roomId: "bed3", x: b3WdrX, z: b3WdrZ, rot: 90 },
  ];

  // Single router must snap directly onto the TV cabinet top (y = 0.54m)
  const single = computeWifiCoverage(hdb4, { wifiTopology: "single_router" }, 0, 1, undefined, placements, findItem);
  const mainNode = single.nodes[0];
  assert.equal(mainNode.mountType, "furniture_top");
  assert.ok(
    Math.abs(mainNode.x - tvX) < 0.25 && Math.abs(mainNode.z - tvZ) < 0.25,
    `Main router must sit on TV cabinet (${tvX}, ${tvZ}) (got ${mainNode.x}, ${mainNode.z})`,
  );
  assert.ok(Math.abs(mainNode.y - 0.54) < 0.02, `Main router y must match CAB-TV-OAK top height 0.54m (got ${mainNode.y})`);
  assert.ok(mainNode.mountLabel["zh-Hans"].includes("电视柜"), `Label must mention TV cabinet: ${mainNode.mountLabel["zh-Hans"]}`);
  for (const run of single.backhaulRuns) assertStrictOrthogonalRun(run, "furn/single");

  // Wired Mesh satellites in bedrooms must snap onto placed desk/nightstand (never on bed center!)
  const mesh = computeWifiCoverage(hdb4, { wifiTopology: "wired_mesh" }, 0, 1, undefined, placements, findItem);
  const bed3Mesh = mesh.nodes.find((n) => n.roomId === "bed3");
  if (bed3Mesh) {
    assert.equal(bed3Mesh.mountType, "furniture_top");
    assert.ok(Math.hypot(bed3Mesh.x - deskX, bed3Mesh.z - deskZ) < 0.65, `bed3 Mesh must sit on desk (got ${bed3Mesh.x}, ${bed3Mesh.z})`);
    assert.ok(Math.abs(bed3Mesh.y - 0.75) < 0.02, `bed3 Mesh y must match desk height 0.75m (got ${bed3Mesh.y})`);
  }
  const masterMesh = mesh.nodes.find((n) => n.roomId === "master");
  if (masterMesh) {
    assert.ok(Math.hypot(masterMesh.x - bedX, masterMesh.z - bedZ) > 0.6, "master Mesh must NOT sit on top of the bed");
  }
  for (const run of mesh.backhaulRuns) assertStrictOrthogonalRun(run, "furn/mesh");

  // AC + PoE AP: wall_86 in master/bed3 must avoid wardrobe back walls
  const ap = computeWifiCoverage(hdb4, { wifiTopology: "ac_poe_ap" }, 0, 1, undefined, placements, findItem);
  const masterAp = ap.nodes.find((n) => n.roomId === "master");
  assert.ok(masterAp && masterAp.mountType === "wall_86", "master must have wall_86 AP");
  assert.ok(
    Math.hypot(masterAp.x - mas.maxX, masterAp.z - masWdrZ) > 0.5,
    "master 86 wall AP must avoid wardrobe on right wall",
  );
  for (const run of ap.backhaulRuns) assertStrictOrthogonalRun(run, "furn/ap");
});
