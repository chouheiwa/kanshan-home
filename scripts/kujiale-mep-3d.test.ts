// Unit Test Suite for Item #166: Kujiale-Grade 3D BIM MEP System
// Run: npx tsx --test scripts/kujiale-mep-3d.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { CATALOG, findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { detectMepFurnitureConflicts } from "../src/lib/home/mep/conflicts";
import { detectMepCrossings } from "../src/lib/home/mep/crossings";
import {
  DUAL_OUTLET_SPACING_M,
  FOIL_SHIELD_LENGTH_M,
  PARALLEL_LANE_PITCH_M,
  STRONG_WEAK_ISOLATION_M,
  assignParallelConduitLanes,
  buildCrossingBridgeData,
  buildMepInspectorSpec,
  buildSmoothRouteBundle,
  computeDrainFittings,
  computeDualWaterOutlets,
  computeWallBoxPoses,
  generateSmoothBendPolyline,
  getPipeSpec,
  selectDefaultHeightRulerTargets,
  type MepRawRouteInput,
} from "../src/lib/home/mep/parallelRouting";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { PRESETS } from "../src/lib/home/presets";

const lookup = (id: string) => findItem(id) ?? CATALOG.find((c) => c.id === id);
const fp = PRESETS.find((p) => p.id === "cn-3br-110") ?? PRESETS[0];

test("1. Parallel non-overlapping routing engine separates shared corridors by >=30mm (35mm pitch) and strong/weak by >=150mm", () => {
  const routes: MepRawRouteInput[] = [
    {
      id: "elec-C1",
      system: "power",
      segments: [
        { a: { x: 0, y: 0.03, z: 1.0 }, b: { x: 4.0, y: 0.03, z: 1.0 } },
        { a: { x: 4.0, y: 0.03, z: 1.0 }, b: { x: 4.0, y: 1.3, z: 1.0 } },
      ],
    },
    {
      id: "elec-C2",
      system: "power",
      segments: [
        { a: { x: 0, y: 0.03, z: 1.0 }, b: { x: 4.0, y: 0.03, z: 1.0 } },
        { a: { x: 4.0, y: 0.03, z: 1.0 }, b: { x: 4.0, y: 1.3, z: 1.0 } },
      ],
    },
    {
      id: "elec-C3",
      system: "power",
      segments: [
        { a: { x: 0, y: 0.03, z: 1.0 }, b: { x: 4.0, y: 0.03, z: 1.0 } },
      ],
    },
    {
      id: "elec-data",
      system: "data",
      segments: [
        { a: { x: 0, y: 0.03, z: 1.0 }, b: { x: 4.0, y: 0.03, z: 1.0 } },
      ],
    },
  ];

  const routed = assignParallelConduitLanes(routes, { ceilingH: 2.6, routingMode: "water_top_elec_floor" });
  assert.equal(routed.length, 4);

  // Horizontal corridor Z coordinates must all be distinct and >= 30mm apart (exact 35mm pitch)
  const zs = routed.map((r) => r.segments[0].a.z);
  const powerZs = zs.slice(0, 3).sort((a, b) => a - b);
  assert.ok(Math.abs(powerZs[1] - powerZs[0]) >= 0.03, `C1-C2 gap ${Math.abs(powerZs[1] - powerZs[0])} >= 30mm`);
  assert.ok(Math.abs(powerZs[2] - powerZs[1]) >= 0.03, `C2-C3 gap ${Math.abs(powerZs[2] - powerZs[1])} >= 30mm`);
  assert.ok(Math.abs(powerZs[1] - powerZs[0] - PARALLEL_LANE_PITCH_M) < 0.002, "exact 35mm parallel lane pitch");

  // Strong power vs weak data isolation band >= 150mm
  const dataZ = zs[3];
  const minStrongWeakGap = Math.min(...powerZs.map((z) => Math.abs(dataZ - z)));
  assert.ok(
    minStrongWeakGap >= STRONG_WEAK_ISOLATION_M - 0.002,
    `strong/weak gap ${(minStrongWeakGap * 1000).toFixed(1)}mm >= 150mm`,
  );

  // Vertical wall drops at x=4.0 must also separate >= 30mm with zero overlap
  const vertX0 = routed[0].segments[1].a.x;
  const vertX1 = routed[1].segments[1].a.x;
  assert.ok(Math.abs(vertX1 - vertX0) >= 0.03, `vertical wall drop gap ${Math.abs(vertX1 - vertX0)} >= 30mm`);
});

test("2. Overhead mode enforces strict vertical stratification (电上水下 & 热上冷下)", () => {
  const routes: MepRawRouteInput[] = [
    { id: "elec-C1", system: "power", segments: [{ a: { x: 0, y: 2.4, z: 1 }, b: { x: 3, y: 2.4, z: 1 } }] },
    { id: "elec-data", system: "data", segments: [{ a: { x: 0, y: 2.52, z: 1 }, b: { x: 3, y: 2.52, z: 1 } }] },
    { id: "plumb-hot", system: "hot", segments: [{ a: { x: 0, y: 2.48, z: 1 }, b: { x: 3, y: 2.48, z: 1 } }] },
    { id: "plumb-cold", system: "cold", segments: [{ a: { x: 0, y: 2.44, z: 1 }, b: { x: 3, y: 2.44, z: 1 } }] },
  ];
  const routed = assignParallelConduitLanes(routes, { ceilingH: 2.6, routingMode: "all_top" });
  const yPower = routed[0].segments[0].a.y;
  const yData = routed[1].segments[0].a.y;
  const yHot = routed[2].segments[0].a.y;
  const yCold = routed[3].segments[0].a.y;
  assert.ok(yPower > yData, `power (${yPower}) > data (${yData})`);
  assert.ok(yData > yHot, `data (${yData}) > hot (${yHot})`);
  assert.ok(yHot > yCold, `hot (${yHot}) > cold (${yCold})`);
});

test("3. Smooth circular-arc bend generator produces smooth 90° arcs with zero NaN or degenerate segments, plus pipe clamps & insulation", () => {
  const lBend = [
    { x: 0, y: 0.03, z: 0 },
    { x: 2.0, y: 0.03, z: 0 },
    { x: 2.0, y: 0.03, z: 2.0 },
    { x: 2.0, y: 1.3, z: 2.0 },
  ];
  const smooth = generateSmoothBendPolyline(lBend, { bendRadiusM: 0.1, arcSteps: 6 });
  assert.ok(smooth.length > lBend.length + 6, `Expected arc samples at two 90° bends, got ${smooth.length} pts`);

  for (let i = 0; i < smooth.length; i++) {
    const p = smooth[i];
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), "no NaN coordinates");
    if (i > 0) {
      const prev = smooth[i - 1];
      const len = Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
      assert.ok(len >= 0.0025, `no degenerate zero-length segment (got ${len})`);
    }
  }

  // Confirm smooth corner does not touch the sharp corner (2.0, 0.03, 0) directly
  const hitsSharpCorner = smooth.some(
    (p) => Math.hypot(p.x - 2.0, p.y - 0.03, p.z - 0.0) < 0.005,
  );
  assert.equal(hitsSharpCorner, false, "90° sharp corner replaced by smooth circular arc");

  // Hot water bundle should generate pipe clamps every ~0.88m AND elastomeric foam insulation sleeves
  const hotBundle = buildSmoothRouteBundle(
    [
      { a: { x: 0, y: 2.38, z: 0 }, b: { x: 2.4, y: 2.38, z: 0 } },
      { a: { x: 2.4, y: 2.38, z: 0 }, b: { x: 2.4, y: 2.38, z: 1.8 } },
    ],
    "hot",
  );
  assert.ok(hotBundle.clamps.length >= 3, `Expected >=3 clamps along 4.2m run, got ${hotBundle.clamps.length}`);
  assert.ok(hotBundle.insulationSegments.length >= 2, "Hot water produces thermal foam insulation segments");
  assert.ok(hotBundle.flowPolylines.length >= 1, "Produces continuous flow polylines for animation");
});

test("4. Strong × Weak crossing generates 3D raised bridge arch (>=25mm) and 300mm metallic silver foil shield", () => {
  const crossings = detectMepCrossings({
    circuits: [{ id: "C1", segments: [{ a: { x: 0, y: 0.03, z: 1.0 }, b: { x: 3.0, y: 0.03, z: 1.0 } }] }],
    dataRoute: { segments: [{ a: { x: 1.5, y: 0.03, z: 0 }, b: { x: 1.5, y: 0.03, z: 2.5 } }] },
  });
  assert.equal(crossings.length, 1);
  assert.equal(crossings[0].kind, "power_data_bridge");

  const bridge = buildCrossingBridgeData(crossings[0]);
  assert.ok(bridge.archLiftM >= 0.025, `Bridge arch lift ${bridge.archLiftM}m >= 25mm`);
  assert.equal(bridge.foilLengthM, FOIL_SHIELD_LENGTH_M, "Silver aluminum foil wrap is 300mm (0.30m)");
  assert.equal(bridge.foilMetalness, 0.85);
  assert.equal(bridge.foilRoughness, 0.25);
  assert.equal(bridge.archSegments.length, 8);
  assert.equal(bridge.tapePositions.length, 2);

  // Peak arch segment point must strictly rise above base crossing Y by archLiftM
  const maxY = Math.max(...bridge.archSegments.flatMap((s) => [s.a.y, s.b.y]));
  assert.ok(maxY >= crossings[0].y + 0.024, `Peak arch Y (${maxY}) lifts above base Y (${crossings[0].y})`);
});

test("5. Real physical pipe diameter mapping (Ø20/Ø25/Ø50/Ø110) & Kitchen/Bath Left-Hot/Right-Cold 150mm spacing", () => {
  const pRed = getPipeSpec("power", { powerStyle: "red" });
  const pYellow = getPipeSpec("power", { powerStyle: "yellow" });
  const data = getPipeSpec("data");
  const cold = getPipeSpec("cold");
  const hot = getPipeSpec("hot");
  const drain50 = getPipeSpec("drain", { dn: 50 });
  const drain75 = getPipeSpec("drain", { dn: 75 });
  const drain110 = getPipeSpec("drain", { dn: 110 });

  assert.equal(pRed.outerDiameterMm, 20);
  assert.equal(pRed.color, "#DC2626");
  assert.equal(pYellow.outerDiameterMm, 20);
  assert.equal(pYellow.color, "#EAB308");
  assert.equal(data.outerDiameterMm, 20);
  assert.equal(data.color, "#2563EB");
  assert.equal(cold.outerDiameterMm, 25);
  assert.equal(hot.outerDiameterMm, 25);
  assert.ok(hot.insulationColor, "Hot water has thermal insulation color");
  assert.equal(drain50.outerDiameterMm, 50);
  assert.equal(drain75.outerDiameterMm, 75);
  assert.equal(drain110.outerDiameterMm, 110);
  assert.equal(drain110.color, "#64748B");
  assert.ok(drain110.renderRadiusM > drain50.renderRadiusM && drain50.renderRadiusM > cold.renderRadiusM);

  const plumb = plumbingPlan({ fp, market: "CN", lookup });
  const dualOutlets = computeDualWaterOutlets(fp, plumb.fixtures);
  assert.ok(dualOutlets.length >= 2, `Expected kitchen/bath dual hot/cold outlets, got ${dualOutlets.length}`);
  for (const o of dualOutlets) {
    assert.ok(
      Math.abs(o.spacingM - DUAL_OUTLET_SPACING_M) < 0.002,
      `${o.fixtureId} (${o.kind}) spacing ${o.spacingM}m === 150mm`,
    );
  }

  const drainFittings = computeDrainFittings(plumb);
  assert.ok(drainFittings.some((f) => f.kind === "p_trap" || f.kind === "floor_drain_socket"), "Drain fittings include P-traps / floor drain sockets");
});

test("6. Single-circuit isolation spec card, wall-aligned 86 box poses & 3D height ruler targets", () => {
  const elec = electricalPlan({
    fp,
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
  const plumb = plumbingPlan({ fp, market: "CN", lookup });
  const conflicts = detectMepFurnitureConflicts(fp, [], null, elec, plumb, lookup);

  const boxPoses = computeWallBoxPoses(fp, elec.points, elec.settings.routingMode);
  assert.ok(boxPoses.length >= 10, `Wall-aligned 86 boxes computed (${boxPoses.length})`);

  // Circuit isolation spec card
  const firstCircuit = elec.circuits[0];
  const circuitSpec = buildMepInspectorSpec({
    electrical: elec,
    plumbing: plumb,
    conflicts,
    highlightedCircuitId: firstCircuit.id,
    highlightedRunId: null,
    powerStyle: "red",
    lang: "zh-Hans",
  });
  assert.ok(circuitSpec, "Circuit spec card generated");
  assert.equal(circuitSpec.kind, "circuit");
  assert.ok(circuitSpec.specLine.includes("Ø20mm"), "Includes Ø20mm pipe spec");
  assert.ok(circuitSpec.lengthM !== undefined && circuitSpec.lengthM > 0);

  // Plumbing run isolation spec card
  const hotRun = plumb.runs.find((r) => r.system === "hot") ?? plumb.runs[0];
  const runSpec = buildMepInspectorSpec({
    electrical: elec,
    plumbing: plumb,
    conflicts,
    highlightedCircuitId: null,
    highlightedRunId: hotRun.id,
    lang: "zh-Hans",
  });
  assert.ok(runSpec, "Plumbing run spec card generated");
  assert.equal(runSpec.kind, "run");
  assert.ok(runSpec.rulerTargets.length > 0, "Provides 3D height ruler targets");

  // Default height ruler targets when toggled without active selection
  const defaultRulers = selectDefaultHeightRulerTargets(elec, plumb, "red");
  assert.ok(defaultRulers.length >= 3, `Expected >=3 representative height ruler targets, got ${defaultRulers.length}`);
  assert.ok(defaultRulers.every((r) => r.heightMm > 0 && r.label.includes("H=")));
});
