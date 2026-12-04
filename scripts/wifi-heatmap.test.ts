// Item #139: Whole-Home Networking Planner & 3D 5GHz Wi-Fi Signal Heatmap unit tests.
// Run: npx tsx --test scripts/wifi-heatmap.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { defaultWifiTopology, mergeElectric, resolveElectric } from "../src/lib/home/electric/settings";
import { pointInPolygon } from "../src/lib/home/layout";
import { buildInitialVillaDesign, resolveLevelFloorplan } from "../src/lib/home/levels";
import {
  computeWifiCoverage,
  evaluateRaySignalDbm,
  type WifiWallSegment,
} from "../src/lib/home/mep/wifiHeatmap";
import { buildMepBom } from "../src/lib/home/mepBom";
import { PRESETS } from "../src/lib/home/presets";
import { computeThemeCostBreakdown } from "../src/lib/home/themes/apply";
import type { Design, ElectricSettings, Floorplan, Room, WifiTopology } from "../src/lib/home/types";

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

    // Backhaul runs must connect every satellite node cleanly back to Weak-Current Box
    assert.equal(single.backhaulRuns.length, 0);
    assert.ok(mesh.backhaulRuns.length >= 1 && mesh.totalBackhaulM > 0);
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
