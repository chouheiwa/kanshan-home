// Unit Test Suite for Item #171: GB Template-Site 3D MEP Multi-Conduit Highway, Star Weak-Current,
// Overhead Engineering-Yellow Lighting & One-Click Dry-Zone Bifilar Spiral Floor Heating
// Run: npx tsx --test scripts/mep-multiconduit-floorheat.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { CATALOG, findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { heatingPlan } from "../src/lib/home/heating";
import { autoPlace } from "../src/lib/home/layout";
import { detectMepFurnitureConflicts } from "../src/lib/home/mep/conflicts";
import {
  GANG_STRAP_INTERVAL_M,
  PARALLEL_LANE_PITCH_M,
  STRONG_WEAK_ISOLATION_M,
  TWIN_PPR_HANGER_INTERVAL_M,
  assignParallelConduitLanes,
  buildGangPipeStraps,
  buildMepInspectorSpec,
  buildTwinPprHangers,
  getPipeSpec,
  type MepRawRouteInput,
} from "../src/lib/home/mep/parallelRouting";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { PRESETS } from "../src/lib/home/presets";
import type { Placement } from "../src/lib/home/types";

const lookup = (id: string) => findItem(id) ?? CATALOG.find((c) => c.id === id);
const cn3br = PRESETS.find((p) => p.id === "cn-89-3br") ?? PRESETS[0];
const cn4br = PRESETS.find((p) => p.id === "cn-143-4br") ?? PRESETS[0];

function furnishCn4br(): Placement[] {
  const out: Placement[] = [];
  const put = (uid: string, itemId: string, roomId: string, near?: string, facing?: string) => {
    const p = autoPlace(cn4br, out, uid, itemId, roomId, near, facing);
    if (p) out.push(p);
  };
  put("sofa", "SOF-JP-3", "living");
  put("tv", "CAB-TV-OAK", "living", undefined, "sofa");
  put("bed", "BED-Q-OAK", "master");
  put("wd", "WDR-2D-OAK", "master");
  put("desk", "DSK-LIFT", "study");
  return out;
}

test("1. Strong-power circuits split independently (>=8–14 conduits) with zero corridor overlap and galvanized gang pipe straps", () => {
  for (const fp of [cn3br, cn4br]) {
    const elec = electricalPlan({
      fp,
      placements: fp === cn4br ? furnishCn4br() : [],
      market: "CN",
      lookup,
      settings: {
        smartLevel: "ready",
        waterHeater: "storage",
        kitchen: ["hob"],
        laundry: ["washer"],
        install: "concealed",
        routingMode: "water_top_elec_floor",
      },
    });

    const strongCircuits = elec.circuits.filter((c) => c.cls !== "lighting");
    assert.ok(
      strongCircuits.length >= 8,
      `${fp.id}: expected >=8 independent strong-power circuits, got ${strongCircuits.length}`,
    );

    // Must independently split living sockets, bedroom sockets, kitchen, dedicated fridge, bathrooms, laundry & AC
    assert.ok(strongCircuits.some((c) => c.role === "general_living"), `${fp.id}: living general circuit`);
    assert.ok(strongCircuits.some((c) => c.role === "fridge"), `${fp.id}: dedicated 24h fridge circuit`);
    assert.ok(strongCircuits.some((c) => c.role === "kitchen_main"), `${fp.id}: dedicated kitchen circuit`);
    assert.ok(strongCircuits.some((c) => c.role?.startsWith("general_") && c.role !== "general_living"), `${fp.id}: independent bedroom socket circuit`);
    assert.ok(strongCircuits.filter((c) => c.cls === "ac").length >= 3, `${fp.id}: independent per-room AC circuits`);

    // Verify ZERO corridor overlap between distinct strong-power circuits on the same horizontal plane
    type HSeg = { cid: string; y: number; x0: number; z0: number; x1: number; z1: number };
    const hSegs: HSeg[] = [];
    for (const c of strongCircuits) {
      assert.equal(c.unreached.length, 0, `${fp.id} ${c.id}: reaches all points`);
      for (const s of c.segments) {
        const len = Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z);
        if (len < 0.25 || Math.abs(s.a.y - s.b.y) > 0.01) continue;
        hSegs.push({ cid: c.id, y: s.a.y, x0: s.a.x, z0: s.a.z, x1: s.b.x, z1: s.b.z });
      }
    }
    for (let i = 0; i < hSegs.length; i++) {
      for (let j = i + 1; j < hSegs.length; j++) {
        const a = hSegs[i];
        const b = hSegs[j];
        if (a.cid === b.cid || Math.abs(a.y - b.y) > 0.015) continue;
        const sameX = Math.abs(a.x0 - a.x1) < 0.005 && Math.abs(b.x0 - b.x1) < 0.005 && Math.abs(a.x0 - b.x0) < 0.015;
        const sameZ = Math.abs(a.z0 - a.z1) < 0.005 && Math.abs(b.z0 - b.z1) < 0.005 && Math.abs(a.z0 - b.z0) < 0.015;
        if (sameX) {
          const ov = Math.min(Math.max(a.z0, a.z1), Math.max(b.z0, b.z1)) - Math.max(Math.min(a.z0, a.z1), Math.min(b.z0, b.z1));
          assert.ok(ov < 0.05, `${fp.id}: ${a.cid} and ${b.cid} overlap along X=${a.x0}`);
        }
        if (sameZ) {
          const ov = Math.min(Math.max(a.x0, a.x1), Math.max(b.x0, b.x1)) - Math.max(Math.min(a.x0, a.x1), Math.min(b.x0, b.x1));
          assert.ok(ov < 0.05, `${fp.id}: ${a.cid} and ${b.cid} overlap along Z=${a.z0}`);
        }
      }
    }

    // Parallel combing + multi-conduit gang pipe straps (every 750–850mm)
    const rawInputs: MepRawRouteInput[] = strongCircuits.map((c) => ({
      id: `elec-${c.id}`,
      system: "power",
      segments: c.segments,
    }));
    const combed = assignParallelConduitLanes(rawInputs, {
      ceilingH: elec.settings.ceilingH,
      routingMode: "water_top_elec_floor",
    });
    const gangStraps = buildGangPipeStraps(combed, { intervalM: GANG_STRAP_INTERVAL_M });
    assert.ok(gangStraps.length >= 2, `${fp.id}: expected multi-conduit gang pipe straps, got ${gangStraps.length}`);
    assert.ok(
      gangStraps.every((g) => g.pipeCount >= 2 && g.screwPositions.length === 2 && g.widthM >= PARALLEL_LANE_PITCH_M),
      `${fp.id}: every gang strap holds >=2 pipes with twin flange screws`,
    );
  }
});

test("2. Weak-current enforces strict GB star topology (every data/AP point runs independently to NET box, zero multi-room daisy chaining)", () => {
  const elec = electricalPlan({
    fp: cn4br,
    placements: furnishCn4br(),
    market: "CN",
    lookup,
    settings: {
      smartLevel: "wireless",
      waterHeater: "storage",
      kitchen: ["hob"],
      laundry: ["washer"],
      install: "concealed",
      routingMode: "water_top_elec_floor",
    },
  });

  assert.ok(elec.networkBox, "NET weak-current box present");
  assert.ok(elec.dataRoute, "dataRoute present");
  assert.equal(elec.dataRoute.topology, "star", "strict GB star topology active");
  assert.equal(elec.dataRoute.unreached.length, 0, "all star weak-current terminals reached");

  const dataPts = elec.points.filter((p) => p.cls === "data");
  assert.ok(dataPts.length >= 4, `expected >=4 weak-current terminals (got ${dataPts.length})`);
  assert.ok(elec.dataRoute.branches && elec.dataRoute.branches.length === dataPts.length, "1-to-1 dedicated blue conduit per weak-current terminal");

  const seenPointIds = new Set<string>();
  for (const br of elec.dataRoute.branches!) {
    assert.ok(!seenPointIds.has(br.pointId), `${br.id}: unique pointId`);
    seenPointIds.add(br.pointId);
    assert.ok(br.segments.length >= 1 && br.lengthM > 0, `${br.id}: has positive routed conduit`);

    // Every single branch must directly connect back to NET box AND terminate at its single target point (never daisy-chaining another room's data point)
    const pt = dataPts.find((p) => p.id === br.pointId)!;
    const touchesNet = br.segments.some(
      (s) =>
        Math.hypot(s.a.x - elec.networkBox!.at.x, s.a.z - elec.networkBox!.at.z) < 0.05 ||
        Math.hypot(s.b.x - elec.networkBox!.at.x, s.b.z - elec.networkBox!.at.z) < 0.05,
    );
    const touchesTarget = br.segments.some(
      (s) =>
        Math.hypot(s.a.x - pt.at.x, s.a.z - pt.at.z) < 0.05 ||
        Math.hypot(s.b.x - pt.at.x, s.b.z - pt.at.z) < 0.05,
    );
    assert.ok(touchesNet, `${br.id}: originates directly at NET box`);
    assert.ok(touchesTarget, `${br.id}: terminates directly at ${pt.id} (${pt.roomId})`);
  }

  // Parallel lane engine keeps star blue conduits >= 150mm away from strong-power red conduits
  const combInputs: MepRawRouteInput[] = [
    { id: "elec-C3", system: "power", segments: [{ a: { x: 0, y: 0.018, z: 1.0 }, b: { x: 4, y: 0.018, z: 1.0 } }] },
    { id: "elec-C4", system: "power", segments: [{ a: { x: 0, y: 0.018, z: 1.0 }, b: { x: 4, y: 0.018, z: 1.0 } }] },
    { id: "elec-data-TD-1", system: "data", segments: [{ a: { x: 0, y: 0.018, z: 1.0 }, b: { x: 4, y: 0.018, z: 1.0 } }] },
    { id: "elec-data-TD-2", system: "data", segments: [{ a: { x: 0, y: 0.018, z: 1.0 }, b: { x: 4, y: 0.018, z: 1.0 } }] },
    { id: "elec-data-TD-3", system: "data", segments: [{ a: { x: 0, y: 0.018, z: 1.0 }, b: { x: 4, y: 0.018, z: 1.0 } }] },
  ];
  const combed = assignParallelConduitLanes(combInputs, { ceilingH: 2.6, routingMode: "water_top_elec_floor" });
  const maxPowerZ = Math.max(combed[0].segments[0].a.z, combed[1].segments[0].a.z);
  const minDataZ = Math.min(combed[2].segments[0].a.z, combed[3].segments[0].a.z, combed[4].segments[0].a.z);
  assert.ok(
    Math.abs(minDataZ - maxPowerZ) >= STRONG_WEAK_ISOLATION_M - 0.002,
    `strong/weak corridor gap ${(Math.abs(minDataZ - maxPowerZ) * 1000).toFixed(1)}mm >= 150mm`,
  );

  // Star branch single-conduit inspector spec card works cleanly
  const plumb = plumbingPlan({ fp: cn4br, market: "CN", lookup });
  const td1Spec = buildMepInspectorSpec({
    electrical: elec,
    plumbing: plumb,
    conflicts: [],
    highlightedCircuitId: "TD-1",
    highlightedRunId: null,
    lang: "zh-Hans",
  });
  assert.ok(td1Spec && td1Spec.badge.includes("弱电") && td1Spec.specLine.includes("星型"));
});

test("3. Overhead lighting circuits use dedicated engineering yellow conduit (ceiling - 0.06m) strictly separated from red power circuits", () => {
  const lightSpec = getPipeSpec("lighting");
  const powerSpec = getPipeSpec("power", { powerStyle: "red" });
  assert.equal(lightSpec.outerDiameterMm, 20);
  assert.equal(lightSpec.color, "#F59E0B");
  assert.notEqual(lightSpec.color, powerSpec.color, "lighting yellow is visually distinct from red power");

  const elec = electricalPlan({
    fp: cn3br,
    placements: [],
    market: "CN",
    lookup,
    settings: {
      smartLevel: "ready",
      waterHeater: "storage",
      kitchen: ["hob"],
      laundry: ["washer"],
      install: "concealed",
      routingMode: "water_top_elec_floor",
    },
  });

  const lightingCircuits = elec.circuits.filter((c) => c.cls === "lighting");
  assert.ok(lightingCircuits.length >= 2, `expected L1 + L2 lighting circuits, got ${lightingCircuits.length}`);

  const H = elec.settings.ceilingH;
  for (const lc of lightingCircuits) {
    // Every lighting point in lc must belong exclusively to lighting class (never mixed with power outlets)
    const pts = lc.points.map((id) => elec.points.find((p) => p.id === id)!);
    assert.ok(pts.every((p) => p.cls === "lighting"), `${lc.id}: strictly contains lighting devices only`);

    const horiz = lc.segments.filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.2 && Math.abs(s.a.y - s.b.y) < 0.01);
    assert.ok(horiz.length > 0, `${lc.id}: has overhead horizontal runs`);
    assert.ok(
      horiz.every((s) => Math.abs(s.a.y - (H - 0.06)) <= 0.04),
      `${lc.id}: overhead runs sit cleanly near ceiling - 0.06m (${(H - 0.06).toFixed(2)}m)`,
    );
  }

  // Lighting isolation spec card reports 照明黄管
  const plumb = plumbingPlan({ fp: cn3br, market: "CN", lookup });
  const lSpec = buildMepInspectorSpec({
    electrical: elec,
    plumbing: plumb,
    conflicts: [],
    highlightedCircuitId: lightingCircuits[0].id,
    highlightedRunId: null,
    lang: "zh-Hans",
  });
  assert.ok(lSpec, "lighting spec card generated");
  assert.equal(lSpec.badge, "照明黄管");
  assert.equal(lSpec.color, "#F59E0B");
});

test("4. Dry-zone bifilar spiral floor heating covers living/bedrooms/study, avoids bathrooms & fixed wardrobes, converges to brass manifold, and pairs with 600mm twin PPR hangers", () => {
  const placements = furnishCn4br();
  const heat = heatingPlan({
    fp: cn4br,
    market: "CN",
    settings: {
      enabled: true,
      system: "hydronic",
      pattern: "spiral",
      spacingMm: 180,
      dryZonesOnly: true,
    },
    utilityPoints: [],
    placements,
    lookup,
  });

  assert.equal(heat.enabled, true);
  assert.ok(heat.manifold, "3D copper/brass manifold placed");
  assert.ok(heat.loops.length >= 4, `expected >=4 dry-zone spiral loops, got ${heat.loops.length}`);
  assert.ok(heat.totals.heatedAreaM2 > 20, `heated area ${heat.totals.heatedAreaM2}m2 > 20m2`);
  assert.ok(heat.totals.pipeLengthM > 80, `total PE-RT coil pipe length ${heat.totals.pipeLengthM}m > 80m`);
  assert.equal(heat.totals.loopCount, heat.loops.length);

  // Must exclude wet zones (bathroom / kitchen / balcony)
  const roomKindById = new Map(cn4br.rooms.map((r) => [r.id, r.kind]));
  for (const loop of heat.loops) {
    const kind = roomKindById.get(loop.roomId);
    assert.notEqual(kind, "bathroom", `${loop.id}: dryZonesOnly excludes bathroom`);
    assert.notEqual(kind, "kitchen", `${loop.id}: dryZonesOnly excludes kitchen`);
    assert.notEqual(kind, "balcony", `${loop.id}: dryZonesOnly excludes balcony`);
    assert.ok(loop.underlayBox, `${loop.id}: exports silver reflective foil underlay bounding box`);
    // Every loop supply & return trunk converges cleanly to the brass manifold
    const supStart = Math.hypot(loop.supplyTrunk[0].x - heat.manifold.at.x, loop.supplyTrunk[0].z - heat.manifold.at.z);
    const retEnd = Math.hypot(loop.returnTrunk.at(-1)!.x - heat.manifold.at.x, loop.returnTrunk.at(-1)!.z - heat.manifold.at.z);
    assert.ok(supStart <= 0.35 && retEnd <= 0.35, `${loop.id}: supply & return trunks converge to brass manifold`);
  }

  // Wardrobe keep-out check in master bedroom: master UFH coil points must not intrude inside wardrobe footprint
  const wd = placements.find((p) => p.uid === "wd");
  if (wd) {
    const wdIt = lookup(wd.itemId)!;
    const masterLoops = heat.loops.filter((l) => l.roomId === "master");
    assert.ok(masterLoops.length >= 1, "master bedroom has UFH loop");
    const rad = (wd.rot * Math.PI) / 180;
    const hw = (Math.abs(Math.cos(rad)) * wdIt.w + Math.abs(Math.sin(rad)) * wdIt.d) / 2 - 0.04;
    const hd = (Math.abs(Math.sin(rad)) * wdIt.w + Math.abs(Math.cos(rad)) * wdIt.d) / 2 - 0.04;
    for (const lp of masterLoops) {
      for (const pt of lp.path) {
        const insideWd: boolean = Math.abs(pt.x - wd.x) < hw && Math.abs(pt.z - wd.z) < hd;
        assert.equal(insideWd, false, `master UFH coil point (${pt.x},${pt.z}) stays clear of wardrobe`);
      }
    }
  }

  // UFH inspector spec card shows heated area, loop count & total coil meters
  const elec = electricalPlan({ fp: cn4br, placements, market: "CN", lookup });
  const plumb = plumbingPlan({ fp: cn4br, market: "CN", lookup });
  const conflicts = detectMepFurnitureConflicts(cn4br, placements, null, elec, plumb, lookup);
  const ufhSpec = buildMepInspectorSpec({
    electrical: elec,
    plumbing: plumb,
    heating: heat,
    conflicts,
    highlightedCircuitId: null,
    highlightedRunId: "UFH-MANIFOLD",
    lang: "zh-Hans",
  });
  assert.ok(ufhSpec && ufhSpec.kind === "heating");
  assert.equal(ufhSpec.areaM2, heat.totals.heatedAreaM2);
  assert.equal(ufhSpec.loopCount, heat.totals.loopCount);
  assert.equal(ufhSpec.lengthM, heat.totals.pipeLengthM);

  // Cold & Hot PPR Twin Ceiling Pipe Hangers every 600mm
  const pprInputs: MepRawRouteInput[] = plumb.runs
    .filter((r) => r.system === "cold" || r.system === "hot")
    .map((r) => ({ id: `plumb-${r.id}`, system: r.system as "cold" | "hot", segments: r.segments }));
  const pprCombed = assignParallelConduitLanes(pprInputs, { ceilingH: elec.settings.ceilingH, routingMode: "water_top_elec_floor" });
  const hangers = buildTwinPprHangers(pprCombed, elec.settings.ceilingH, { intervalM: TWIN_PPR_HANGER_INTERVAL_M });
  assert.ok(hangers.length >= 4, `expected >=4 overhead PPR ceiling hangers every 600mm, got ${hangers.length}`);
  assert.ok(hangers.some((h) => h.isTwin), "includes paired hot+cold twin ceiling hangers");
});
