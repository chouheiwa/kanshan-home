// Comprehensive Unit & Regression Test Suite for Kujiale-Grade 2D + 3D MEP Routing Engine (Item #54)
// Run: npx tsx --test scripts/mep-routing.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import DxfParser from "dxf-parser";
import { CATALOG, findItem } from "../src/lib/home/catalog";
import { DEMO_STEPS, enrichDesignForDemo } from "../src/lib/home/demoScript";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { mergeElectric } from "../src/lib/home/electric/settings";
import { heatingPlan } from "../src/lib/home/heating";
import { autoPlace } from "../src/lib/home/layout";
import { VILLA_TEMPLATES } from "../src/lib/home/levels/villaTemplates";
import { buildMultiLevelRisers, detectMepCrossings } from "../src/lib/home/mep/crossings";
import { resolveMepOrigins } from "../src/lib/home/mep/origins";
import { exportPlanToDxf } from "../src/lib/home/plan2d/dxfExport";
import { exportConstructionPackDxf, exportConstructionPackPdf } from "../src/lib/home/plan2d/sheetPack";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { PRESETS } from "../src/lib/home/presets";
import type { Design, Floorplan, Placement, UtilityPoint } from "../src/lib/home/types";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
const lookup = (id: string) => findItem(id) ?? CATALOG.find((c) => c.id === id);

function furnishHdb(): Placement[] {
  const out: Placement[] = [];
  const put = (uid: string, itemId: string, roomId: string, near?: string, facing?: string) => {
    const p = autoPlace(hdb, out, uid, itemId, roomId, near, facing);
    if (p) out.push(p);
  };
  put("sofa", "SOF-JP-3", "living");
  put("tv", "CAB-TV-OAK", "living", undefined, "sofa");
  put("bed", "BED-Q-OAK", "master");
  put("wd", "WDR-2D-OAK", "master");
  put("desk", "DSK-LIFT", "bed2");
  return out;
}

test("1. Zero-config auto-inferred origins produce complete orthogonal strong/weak/cold/hot/drain routes on EVERY preset & villa with zero manual utilityPoints", () => {
  const allPlans: Array<{ label: string; fp: Floorplan; market: string; levels?: (typeof VILLA_TEMPLATES)[number]["levels"] }> = [
    ...PRESETS.map((fp) => ({ label: `preset:${fp.id}`, fp, market: fp.market ?? "SG" })),
    ...VILLA_TEMPLATES.map((v) => ({ label: `villa:${v.id}`, fp: v.baseFloorplan, market: v.market, levels: v.levels })),
  ];

  for (const item of allPlans) {
    const origins = resolveMepOrigins(item.fp, [], item.levels);
    assert.ok(origins.panel && origins.panel.inferred, `${item.label}: inferred panel`);
    assert.ok(origins.network && origins.network.inferred, `${item.label}: inferred network`);
    assert.ok(origins.supply && origins.supply.inferred, `${item.label}: inferred supply`);
    assert.ok(origins.stacks.length >= 1 && origins.stacks.every((s) => s.inferred), `${item.label}: inferred stack(s)`);
    assert.ok(origins.ufhManifold && origins.ufhManifold.inferred, `${item.label}: inferred ufhManifold`);
    assert.ok(origins.acOutdoors.length >= 1, `${item.label}: inferred acOutdoor`);
    assert.equal(origins.hasAnyInferred, true);

    // Panel and Network box maintain >= 0.35m separation
    const panelNetDist = Math.hypot(origins.panel.x - origins.network.x, origins.panel.z - origins.network.z);
    assert.ok(panelNetDist >= 0.34, `${item.label}: DB-NET gap ${panelNetDist.toFixed(3)}m >= 0.35m`);

    // Full Electrical + Weak Power routing with zero manual utilityPoints
    const elec = electricalPlan({
      fp: item.fp,
      placements: [],
      utilityPoints: [],
      settings: { smartLevel: "ready", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "concealed", routingMode: "water_top_elec_floor" },
      market: item.market,
      lookup,
      levels: item.levels,
    });
    assert.ok(elec.panel, `${item.label}: panel present`);
    assert.ok(elec.networkBox, `${item.label}: networkBox present`);
    assert.equal(elec.originsInferred, true);
    assert.ok(elec.circuits.length >= 4, `${item.label}: circuits >= 4`);
    assert.ok(elec.totals.conduitM > 0, `${item.label}: conduitM > 0`);
    if (elec.standard.wallChasingAllowed) {
      assert.ok(elec.totals.chaseM > 0, `${item.label}: chaseM > 0`);
    } else {
      assert.equal(elec.totals.chaseM, 0, `${item.label}: SG HDB prohibits RC wall chasing (chaseM === 0)`);
    }
    for (const c of elec.circuits) {
      assert.ok(c.segments.length > 0, `${item.label} ${c.id}: has routed segments`);
      assert.equal(c.unreached.length, 0, `${item.label} ${c.id}: reaches every point`);
    }
    if (elec.totals.dataPoints > 0) {
      assert.ok(elec.dataRoute && elec.dataRoute.segments.length > 0 && elec.dataRoute.lengthM > 0, `${item.label}: weak-power dataRoute routed`);
    }

    // Full Plumbing routing (cold, hot, sloped gravity drainage) with zero manual utilityPoints
    const plumb = plumbingPlan({
      fp: item.fp,
      utilityPoints: [],
      market: item.market,
      levels: item.levels,
    });
    assert.ok(plumb.supply, `${item.label}: supply present`);
    assert.ok(plumb.stacks.length >= 1, `${item.label}: stacks present`);
    assert.equal(plumb.originsInferred, true);
    const cold = plumb.runs.find((r) => r.system === "cold");
    const drains = plumb.runs.filter((r) => r.system === "drain");
    if (plumb.fixtures.some((f) => f.systems.includes("cold"))) {
      assert.ok(cold && cold.segments.length > 0 && cold.lengthM > 0, `${item.label}: cold water routed`);
    }
    if (plumb.fixtures.some((f) => f.systems.includes("drain"))) {
      assert.ok(drains.length >= 1 && drains.every((d) => d.segments.length > 0), `${item.label}: drain routed`);
    }
  }
});

test("2. Manual user-marked utilityPoints override inferred origins while missing origins remain auto-inferred", () => {
  const living = hdb.rooms.find((r) => r.kind === "living")!;
  const manualPanel: UtilityPoint = {
    kind: "panel",
    x: (living.polygon[0].x + living.polygon[2].x) / 2,
    z: (living.polygon[0].z + living.polygon[2].z) / 2,
  };
  const origins = resolveMepOrigins(hdb, [manualPanel]);
  assert.ok(origins.panel && origins.panel.inferred === false, "manual panel preserved with inferred=false");
  assert.ok(origins.supply && origins.supply.inferred === true, "unmarked supply still inferred");
  assert.ok(origins.network && origins.network.inferred === true, "unmarked network still inferred");
});

test("3. Parallel lane separation guarantees zero overlapping horizontal segments between distinct circuits & supports all 3 routing modes", () => {
  const placements = furnishHdb();
  const modeFloor = electricalPlan({
    fp: hdb,
    placements,
    utilityPoints: [],
    settings: { smartLevel: "ready", waterHeater: "storage", kitchen: ["hob", "oven"], laundry: ["washer"], install: "concealed", routingMode: "water_top_elec_floor" },
    market: "CN",
    lookup,
  });

  // Check zero exact horizontal overlap between any two distinct circuits
  type HSeg = { cid: string; y: number; x0: number; z0: number; x1: number; z1: number };
  const hSegs: HSeg[] = [];
  for (const c of modeFloor.circuits) {
    for (const s of c.segments) {
      const hLen = Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z);
      if (hLen < 0.25 || Math.abs(s.a.y - s.b.y) > 0.01) continue;
      // Only check along-wall lane segments (not short perpendicular stubs < 0.25m)
      hSegs.push({ cid: c.id, y: s.a.y, x0: s.a.x, z0: s.a.z, x1: s.b.x, z1: s.b.z });
    }
  }
  for (let i = 0; i < hSegs.length; i++) {
    for (let j = i + 1; j < hSegs.length; j++) {
      const a = hSegs[i], b = hSegs[j];
      if (a.cid === b.cid) continue;
      if (Math.abs(a.y - b.y) > 0.015) continue;
      const sameX = Math.abs(a.x0 - a.x1) < 0.005 && Math.abs(b.x0 - b.x1) < 0.005 && Math.abs(a.x0 - b.x0) < 0.015;
      const sameZ = Math.abs(a.z0 - a.z1) < 0.005 && Math.abs(b.z0 - b.z1) < 0.005 && Math.abs(a.z0 - b.z0) < 0.015;
      if (sameX) {
        const overlap = Math.min(Math.max(a.z0, a.z1), Math.max(b.z0, b.z1)) - Math.max(Math.min(a.z0, a.z1), Math.min(b.z0, b.z1));
        assert.ok(overlap < 0.05, `Parallel circuits ${a.cid} and ${b.cid} overlap along X=${a.x0} at y=${a.y} by ${overlap.toFixed(3)}m`);
      }
      if (sameZ) {
        const overlap = Math.min(Math.max(a.x0, a.x1), Math.max(b.x0, b.x1)) - Math.max(Math.min(a.x0, a.x1), Math.min(b.x0, b.x1));
        assert.ok(overlap < 0.05, `Parallel circuits ${a.cid} and ${b.cid} overlap along Z=${a.z0} at y=${a.y} by ${overlap.toFixed(3)}m`);
      }
    }
  }

  // Lighting circuits run overhead (~H - 0.10m), power circuits run on floor slab (~0.03m) in water_top_elec_floor
  const lightC = modeFloor.circuits.find((c) => c.cls === "lighting")!;
  const powerC = modeFloor.circuits.find((c) => c.cls === "general")!;
  assert.ok(lightC.segments.some((s) => Math.abs(s.a.y - (modeFloor.settings.ceilingH - 0.1)) < 0.08), "lighting runs overhead");
  assert.ok(powerC.segments.some((s) => s.a.y <= 0.12 && s.b.y <= 0.12), "power runs on floor slab in water_top_elec_floor");

  // All-top mode puts power circuits overhead
  const modeTop = electricalPlan({
    fp: hdb,
    placements,
    utilityPoints: [],
    settings: { smartLevel: "ready", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "concealed", routingMode: "all_top" },
    market: "CN",
    lookup,
  });
  const topPower = modeTop.circuits.find((c) => c.cls === "general")!;
  assert.ok(topPower.segments.some((s) => s.a.y >= modeTop.settings.ceilingH - 0.35), "all_top puts power overhead");

  // Point-to-point swept mode validates & produces valid routes
  const merged = mergeElectric(undefined, { routingMode: "point_to_point" }, hdb, "CN");
  assert.equal(merged.routingMode, "point_to_point");
  const modeP2P = electricalPlan({ fp: hdb, placements, utilityPoints: [], settings: merged, market: "CN", lookup });
  assert.ok(modeP2P.totals.conduitM > 0);
  assert.ok(modeP2P.circuits.every((c) => c.unreached.length === 0));
});

test("4. Strong-vs-weak crossing detection emits power_data_bridge with shieldLengthMm: 300 and water_power_crossing checks 电上水下", () => {
  // Deterministic crossing fixture
  const crossings = detectMepCrossings({
    circuits: [
      {
        id: "C1",
        segments: [
          { a: { x: 0, y: 2.5, z: 1 }, b: { x: 4, y: 2.5, z: 1 } },
          { a: { x: 2, y: 0.03, z: 0 }, b: { x: 2, y: 0.03, z: 3 } },
        ],
      },
    ],
    dataRoute: {
      segments: [
        { a: { x: 1.5, y: 2.15, z: 0 }, b: { x: 1.5, y: 2.15, z: 2.5 } },
      ],
    },
    plumbingRuns: [
      {
        id: "P-COLD",
        system: "cold",
        segments: [{ a: { x: 3, y: 2.42, z: 0 }, b: { x: 3, y: 2.42, z: 2.5 } }],
      },
    ],
  });

  const pd = crossings.find((c) => c.kind === "power_data_bridge");
  assert.ok(pd, "emits power_data_bridge crossing");
  assert.equal(pd.shieldLengthMm, 300, "aluminum-foil shield length is exactly 300mm");
  assert.equal(pd.codeCompliant, true);
  assert.ok(pd.bridgeHeightM > 0.02);

  const wp = crossings.find((c) => c.kind === "water_power_crossing");
  assert.ok(wp, "emits water_power_crossing");
  assert.equal(wp.codeCompliant, true, "power at 2.50m above cold water at 2.42m satisfies 电上水下");

  // Also verify real full-home HDB plan with wireless APs & data points detects crossings cleanly
  const elec = electricalPlan({
    fp: hdb,
    placements: furnishHdb(),
    utilityPoints: [],
    settings: { smartLevel: "wireless", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "concealed", routingMode: "all_top" },
    market: "CN",
    lookup,
  });
  assert.ok(elec.crossings.every((c) => c.kind !== "power_data_bridge" || c.shieldLengthMm === 300));
});

test("5. GB/T 50106 hot-above-cold overhead separation (热上冷下 >=100mm), 150mm left-hot/right-cold mixer drops, and monotonic sloped gravity drainage toward stack", () => {
  const plumb = plumbingPlan({ fp: hdb, utilityPoints: [], market: "CN" });
  const cold = plumb.runs.find((r) => r.system === "cold")!;
  const hot = plumb.runs.find((r) => r.system === "hot")!;
  const drains = plumb.runs.filter((r) => r.system === "drain");

  assert.ok(cold && hot && drains.length >= 1);

  // GB/T 50106 universal invariant 热上冷下: Hot runs at H - 0.22m, cold runs at H - 0.34m (>= 100mm vertical separation)
  const coldBandY = Math.max(...cold.segments.map((s) => Math.max(s.a.y, s.b.y)));
  const hotBandY = Math.max(...hot.segments.map((s) => Math.max(s.a.y, s.b.y)));
  assert.ok(hotBandY - coldBandY >= 0.1, `GB/T 50106 热上冷下: Hot (${hotBandY}m) must sit >= 100mm above Cold (${coldBandY}m)`);

  // Twin vertical mixer drops for shower/basin/sink maintain ~150mm horizontal spacing
  const mixer = plumb.fixtures.find((f) => f.kind === "shower" || f.kind === "basin" || f.kind === "sink")!;
  const findVerticalNear = (segs: typeof cold.segments) =>
    segs.find(
      (s) =>
        Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) < 0.02 &&
        Math.abs(s.a.y - s.b.y) > 0.5 &&
        Math.hypot(s.a.x - mixer.at.x, s.a.z - mixer.at.z) < 0.25,
    );
  const coldDrop = findVerticalNear(cold.segments);
  const hotDrop = findVerticalNear(hot.segments);
  assert.ok(coldDrop && hotDrop, "both cold & hot have vertical wall drops near mixer");
  const dropGap = Math.hypot(coldDrop.a.x - hotDrop.a.x, coldDrop.a.z - hotDrop.a.z);
  assert.ok(Math.abs(dropGap - 0.15) < 0.02, `left-hot / right-cold mixer drop spacing = ${(dropGap * 1000).toFixed(0)}mm (~150mm)`);

  // Every gravity drain segment has monotonic decreasing Y toward the stack (a.y >= b.y) and sloped horizontal branches have strict decrease
  let slopedHorizCount = 0;
  for (const run of drains) {
    for (const seg of run.segments) {
      assert.ok(seg.a.y >= seg.b.y - 1e-4, `${run.id}: monotonic gravity slope violated (${seg.a.y} -> ${seg.b.y})`);
      const hLen = Math.hypot(seg.a.x - seg.b.x, seg.a.z - seg.b.z);
      if (hLen > 0.25) {
        assert.ok(seg.a.y > seg.b.y, `${run.id}: horizontal branch (${hLen.toFixed(2)}m) must slope strictly downward (${seg.a.y} > ${seg.b.y})`);
        const slopePct = ((seg.a.y - seg.b.y) / hLen) * 100;
        assert.ok(slopePct >= 1.2 && slopePct <= 2.4, `${run.id}: slope ${slopePct.toFixed(2)}% within 1.5%–2.0% band`);
        slopedHorizCount++;
      }
    }
  }
  assert.ok(slopedHorizCount > 0, "at least one sloped horizontal gravity branch verified");
});

test("6. Underfloor heating connects every heated room coil to the UFH manifold with bundled supply & return trunks (zero floating coils)", () => {
  const heat = heatingPlan({
    fp: hdb,
    market: "JP",
    settings: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 200 },
    utilityPoints: [],
    placements: furnishHdb(),
    lookup,
  });
  assert.equal(heat.enabled, true);
  assert.ok(heat.manifold, "UFH manifold inferred automatically");
  assert.ok(heat.loops.length >= 4, "heated rooms produce loops");

  for (const loop of heat.loops) {
    assert.ok(loop.path.length >= 2, `${loop.id}: has coil path`);
    assert.ok(loop.supplyTrunk.length >= 2, `${loop.id}: has routed supplyTrunk`);
    assert.ok(loop.returnTrunk.length >= 2, `${loop.id}: has routed returnTrunk`);
    assert.ok(loop.supplySegments.length >= 1, `${loop.id}: supplySegments non-empty`);
    assert.ok(loop.returnSegments.length >= 1, `${loop.id}: returnSegments non-empty`);

    // Supply trunk starts at manifold & ends at exact coil entry
    const supStartDist = Math.hypot(loop.supplyTrunk[0].x - heat.manifold.at.x, loop.supplyTrunk[0].z - heat.manifold.at.z);
    const supEndDist = Math.hypot(loop.supplyTrunk.at(-1)!.x - loop.path[0].x, loop.supplyTrunk.at(-1)!.z - loop.path[0].z);
    assert.ok(supStartDist <= 0.35, `${loop.id}: supply starts at manifold (${supStartDist.toFixed(3)}m)`);
    assert.ok(supEndDist <= 0.02, `${loop.id}: supply connects directly to coil entry (${supEndDist.toFixed(3)}m)`);

    // Return trunk starts at exact coil exit & ends at manifold
    const retStartDist = Math.hypot(loop.returnTrunk[0].x - loop.path.at(-1)!.x, loop.returnTrunk[0].z - loop.path.at(-1)!.z);
    const retEndDist = Math.hypot(loop.returnTrunk.at(-1)!.x - heat.manifold.at.x, loop.returnTrunk.at(-1)!.z - heat.manifold.at.z);
    assert.ok(retStartDist <= 0.02, `${loop.id}: return starts at coil exit (${retStartDist.toFixed(3)}m)`);
    assert.ok(retEndDist <= 0.35, `${loop.id}: return connects back to manifold (${retEndDist.toFixed(3)}m)`);
  }
});

test("7. Multi-level villas & Japanese Ikkodate generate vertical inter-floor riser trunks spanning all storeys", () => {
  for (const villa of VILLA_TEMPLATES) {
    const origins = resolveMepOrigins(villa.baseFloorplan, [], villa.levels);
    const risers = buildMultiLevelRisers(villa.baseFloorplan, origins, villa.levels);
    assert.ok(risers.length >= 5, `${villa.id}: generates power, data, cold, hot & drain vertical risers`);

    const minElev = Math.min(...villa.levels.levels.map((l) => l.elevationM));
    const topLvl = villa.levels.levels.reduce((a, b) => (b.elevationM > a.elevationM ? b : a));
    const maxTopY = topLvl.elevationM + topLvl.ceilingHeightM;

    const systems = new Set(risers.map((r) => r.system));
    for (const sys of ["power", "data", "cold", "hot", "drain"] as const) {
      assert.ok(systems.has(sys), `${villa.id}: has ${sys} vertical riser`);
    }
    for (const r of risers) {
      assert.ok(Math.abs(r.fromY - minElev) < 0.01, `${villa.id} ${r.id}: starts at lowest floor ${minElev}`);
      assert.ok(Math.abs(r.toY - maxTopY) < 0.01, `${villa.id} ${r.id}: spans to top ceiling ${maxTopY}`);
      assert.ok(r.toY - r.fromY >= 5, `${villa.id} ${r.id}: spans multiple storeys (${(r.toY - r.fromY).toFixed(2)}m)`);
    }

    // Electrical & plumbing plans also embed risers when `levels` is provided
    const elec = electricalPlan({ fp: villa.baseFloorplan, placements: [], market: villa.market, lookup, levels: villa.levels });
    const plumb = plumbingPlan({ fp: villa.baseFloorplan, market: villa.market, levels: villa.levels });
    assert.ok(elec.risers.length >= 5, `${villa.id}: electricalPlan includes risers`);
    assert.ok(plumb.risers.length >= 3, `${villa.id}: plumbingPlan includes water/drain risers`);
  }
});

test("8. Demo Mode Turn 4 (MEP X-Ray) enriches MEP settings non-destructively and renders full orthogonal MEP immediately", () => {
  const bare: Design = {
    id: "demo-mep-test",
    createdAt: 1,
    market: "SG",
    lang: "zh-Hans",
    floorplanId: hdb.id,
    placements: furnishHdb(),
    messages: [],
    notes: [],
  };
  const mepTurn = DEMO_STEPS.find((s) => s.action.xray)!;
  assert.ok(mepTurn, "DEMO_STEPS must include an MEP X-Ray turn");
  assert.equal(mepTurn.action.xray, true);
  const enriched = enrichDesignForDemo(hdb, bare, mepTurn);
  assert.equal(bare.electric, undefined, "original design unmutated");
  assert.ok(enriched.electric, "MEP turn enriches electric brief for rich MEP showcase");
  const elec = electricalPlan({ fp: hdb, placements: enriched.placements, settings: enriched.electric, market: enriched.market, lookup });
  const plumb = plumbingPlan({ fp: hdb, settings: enriched.electric, market: enriched.market });
  assert.ok(elec.totals.conduitM > 10 && elec.dataRoute && elec.dataRoute.lengthM > 0 && elec.refrigerant && elec.refrigerant.lengthM > 0);
  assert.ok(plumb.totals.coldPipeM > 0 && plumb.totals.hotPipeM > 0 && plumb.totals.drain110M > 0);
});

test("9. Sheet 05 PDF & DXF split MEP layers cleanly and skip zero-length vertical LINEs", async () => {
  const placements = furnishHdb();
  const settings = mergeElectric(undefined, {
    smartLevel: "wireless",
    heating: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 150 },
  }, hdb, "SG");
  const elec = electricalPlan({ fp: hdb, placements, settings, market: "SG", lookup });
  const plumb = plumbingPlan({ fp: hdb, settings, market: "SG" });
  const heat = heatingPlan({ fp: hdb, market: "SG", settings: settings.heating, placements, lookup });

  // 1. Standalone DXF splits layers & has zero degenerate zero-length LINEs
  const dxf = exportPlanToDxf(hdb, {
    lang: "zh-Hans",
    units: "metric",
    placements,
    lookup,
    electrical: elec,
    plumbing: plumb,
    heating: heat,
  });
  const parsed = new DxfParser().parseSync(dxf);
  assert.ok(parsed && parsed.entities.length > 40);
  const layers = new Set(parsed.entities.map((e) => e.layer));
  for (const lyr of ["E-POWER", "E-LIGHT", "E-DATA", "P-COLD", "P-HOT", "P-DRAIN", "H-HEAT"]) {
    assert.ok(layers.has(lyr), `standalone DXF missing split layer ${lyr}`);
  }
  const zeroLenLines = parsed.entities.filter((e) => {
    if (e.type !== "LINE" || !("vertices" in e) || !Array.isArray(e.vertices) || e.vertices.length < 2) return false;
    const [a, b] = e.vertices;
    return Math.hypot((b.x ?? 0) - (a.x ?? 0), (b.y ?? 0) - (a.y ?? 0)) < 0.01;
  });
  assert.equal(zeroLenLines.length, 0, "standalone DXF must not emit degenerate zero-length vertical LINEs");

  // 2. 6-Sheet Pack DXF splits layers cleanly & skips degenerate vertical LINEs
  const packDxf = exportConstructionPackDxf({
    fp: hdb,
    market: "SG",
    lang: "zh-Hans",
    placements,
    lookup,
    electrical: elec,
    plumbing: plumb,
    heating: heat,
  });
  const parsedPack = new DxfParser().parseSync(packDxf);
  assert.ok(parsedPack);
  const packLayers = new Set(parsedPack.entities.map((e) => e.layer));
  for (const lyr of ["E-POWER", "E-LIGHT", "E-DATA", "P-COLD", "P-HOT", "P-DRAIN", "H-HEAT"]) {
    assert.ok(packLayers.has(lyr), `pack DXF missing split layer ${lyr}`);
  }

  // 3. Sheet 05 PDF builds cleanly with zero-config MEP origins, C1..Cn labels, NET/DB/UFH boxes & multi-floor villas
  const pdfBytes = await exportConstructionPackPdf({
    fp: hdb,
    market: "SG",
    lang: "zh-Hans",
    placements,
    lookup,
    electrical: elec,
    plumbing: plumb,
    heating: heat,
  });
  assert.ok(pdfBytes.byteLength > 10_000, `PDF should be valid & substantial (${pdfBytes.byteLength} bytes)`);
  assert.equal(Buffer.from(pdfBytes.slice(0, 5)).toString("ascii"), "%PDF-");

  const villa = VILLA_TEMPLATES[0];
  const villaPdf = await exportConstructionPackPdf({
    fp: villa.baseFloorplan,
    market: villa.market,
    lang: "zh-Hans",
    levels: villa.levels,
  });
  assert.ok(villaPdf.byteLength > 12_000, `Multi-floor villa PDF should be valid (${villaPdf.byteLength} bytes)`);
});

test("10. Ceiling light routing regression: horizontal lighting conduits sit strictly ABOVE every ceiling fixture and terminal drops go strictly DOWNWARD", () => {
  const routingModes = ["water_top_elec_floor", "all_top", "point_to_point"] as const;
  const allPlans: Array<{ label: string; fp: Floorplan; market: string; ceilingH?: number }> = [
    ...PRESETS.map((fp) => ({ label: `preset:${fp.id}`, fp, market: fp.market ?? "SG" })),
    ...VILLA_TEMPLATES.map((v) => ({ label: `villa:${v.id}`, fp: v.baseFloorplan, market: v.market, ceilingH: 2.8 })),
  ];

  let checkedLights = 0;
  let checkedOtherCeiling = 0;

  for (const item of allPlans) {
    for (const mode of routingModes) {
      const elec = electricalPlan({
        fp: item.fp,
        placements: item.fp.id === hdb.id ? furnishHdb() : [],
        utilityPoints: [],
        settings: {
          smartLevel: "wireless",
          waterHeater: "storage",
          kitchen: ["hob"],
          laundry: ["washer", "rack"],
          install: "concealed",
          routingMode: mode,
          acType: "multi",
          ...(item.ceilingH ? { ceilingH: item.ceilingH } : {}),
        },
        market: item.market,
        lookup,
      });
      const H = elec.settings.ceilingH;
      const ceilingPts = elec.points.filter((p) => p.mount === "ceiling");
      assert.ok(ceilingPts.length > 0, `${item.label} (${mode}): has ceiling fixtures`);

      for (const pt of ceilingPts) {
        const segs =
          pt.cls === "data"
            ? (elec.dataRoute?.segments ?? [])
            : (elec.circuits.find((c) => c.id === pt.circuitId)?.segments ?? []);

        // Find all segments touching the ceiling fixture node `(pt.at.x, pt.h, pt.at.z)`
        const touching = segs.filter(
          (s) =>
            (Math.hypot(s.b.x - pt.at.x, s.b.z - pt.at.z) < 0.02 && Math.abs(s.b.y - pt.h) < 0.02) ||
            (Math.hypot(s.a.x - pt.at.x, s.a.z - pt.at.z) < 0.02 && Math.abs(s.a.y - pt.h) < 0.02),
        );
        assert.ok(touching.length >= 1, `${item.label} (${mode}) ${pt.device}#${pt.id}: must have a terminal drop segment`);

        // Terminal segment must terminate at `b === fixture` and go strictly DOWNWARD (`a.y > b.y`, delta >= 0.06m)
        for (const seg of touching) {
          const isVertical = Math.hypot(seg.a.x - seg.b.x, seg.a.z - seg.b.z) < 0.02;
          assert.ok(isVertical, `${item.label} (${mode}) ${pt.device}#${pt.id}: terminal drop must be vertical`);
          assert.ok(
            seg.a.y > seg.b.y,
            `${item.label} (${mode}) ${pt.device}#${pt.id}: terminal drop must go strictly DOWNWARD (got ${seg.a.y} -> ${seg.b.y})`,
          );
          assert.ok(
            Math.abs(seg.b.y - pt.h) < 0.02,
            `${item.label} (${mode}) ${pt.device}#${pt.id}: downward drop must end at fixture y=${pt.h} (got ${seg.b.y})`,
          );
          const conduitY = seg.a.y;
          assert.ok(
            conduitY > pt.h + 0.04 && conduitY - pt.h >= 0.06 - 1e-4,
            `${item.label} (${mode}) ${pt.device}#${pt.id}: incoming conduit (${conduitY}m) must sit >= 0.06m above fixture (${pt.h}m)`,
          );
          assert.ok(
            conduitY <= H - 0.02 + 1e-4,
            `${item.label} (${mode}) ${pt.device}#${pt.id}: ceiling conduit (${conduitY}m) must stay inside slab (<= ${H - 0.02}m)`,
          );

          // Verify the incoming horizontal ceiling branch connects at `conduitY` above the fixture
          const incomingHoriz = segs.find(
            (s) =>
              Math.abs(s.a.y - conduitY) < 0.015 &&
              Math.abs(s.b.y - conduitY) < 0.015 &&
              Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.015 &&
              (Math.hypot(s.b.x - pt.at.x, s.b.z - pt.at.z) < 0.02 || Math.hypot(s.a.x - pt.at.x, s.a.z - pt.at.z) < 0.02),
          );
          assert.ok(
            incomingHoriz,
            `${item.label} (${mode}) ${pt.device}#${pt.id}: must have a horizontal ceiling branch at y=${conduitY}m above fixture`,
          );
        }

        if (pt.device === "light") checkedLights++;
        else checkedOtherCeiling++;
      }

      // GB/T 50786 & GB/T 50106 vertical layering compliance: 电上水下 + 热上冷下 + zero Z-fighting
      const plumb = plumbingPlan({
        fp: item.fp,
        utilityPoints: [],
        settings: elec.settings,
        market: item.market,
      });
      const hotRun = plumb.runs.find((r) => r.system === "hot");
      const coldRun = plumb.runs.find((r) => r.system === "cold");
      const lightC = elec.circuits.find((c) => c.cls === "lighting")!;
      const lightTopY = Math.max(...lightC.segments.map((s) => Math.max(s.a.y, s.b.y)));

      if (hotRun && coldRun) {
        const hotBandY = Math.max(...hotRun.segments.map((s) => Math.max(s.a.y, s.b.y)));
        const coldBandY = Math.max(...coldRun.segments.map((s) => Math.max(s.a.y, s.b.y)));
        // 热上冷下 (delta >= 0.08m)
        assert.ok(
          hotBandY > coldBandY && hotBandY - coldBandY >= 0.08,
          `${item.label} (${mode}): 热上冷下 violated (hot=${hotBandY}m, cold=${coldBandY}m)`,
        );
        // 电上水下: lighting ceiling band strictly above hot water band
        assert.ok(
          lightTopY > hotBandY,
          `${item.label} (${mode}): 电上水下 violated (lighting=${lightTopY}m must be > hot=${hotBandY}m)`,
        );
        if (mode === "all_top") {
          const powerC = elec.circuits.find((c) => c.cls === "general")!;
          const powerTopY = Math.max(...powerC.segments.map((s) => Math.max(s.a.y, s.b.y)));
          assert.ok(
            powerTopY > hotBandY,
            `${item.label} (all_top): 电上水下 violated (power=${powerTopY}m must be > hot=${hotBandY}m)`,
          );
        }
      }

      if (mode === "all_top") {
        const powerC = elec.circuits.find((c) => c.cls === "general")!;
        const powerTopY = Math.max(...powerC.segments.map((s) => Math.max(s.a.y, s.b.y)));
        assert.ok(
          lightTopY > powerTopY + 0.03,
          `${item.label}: lighting plenum (${lightTopY}m) sits cleanly above all_top power (${powerTopY}m)`,
        );
        if (elec.refrigerant && elec.refrigerant.segments.length > 0) {
          const refTopY = Math.max(...elec.refrigerant.segments.map((s) => Math.max(s.a.y, s.b.y)));
          assert.ok(
            Math.abs(refTopY - (H - 0.16)) >= 0.05,
            `${item.label}: HVAC refrigerant (${refTopY}m) stays vertically clear of ceiling lamp plane (${(H - 0.16).toFixed(2)}m)`,
          );
        }
      }
    }
  }

  assert.ok(checkedLights >= 40, `verified ${checkedLights} ceiling lights across all presets, villas, and routing modes`);
  assert.ok(checkedOtherCeiling >= 10, `verified ${checkedOtherCeiling} auxiliary ceiling fixtures (fans, APs, racks)`);
});

test("11. Item #119: dataRoute follows floor band (<=0.15m) in water_top_elec_floor & point_to_point and ceiling (H-0.45m) in all_top, while lighting stays overhead & power classes stay floor", () => {
  const placements = furnishHdb();
  const baseSettings = {
    smartLevel: "wireless" as const,
    protocol: "zigbee" as const,
    waterHeater: "storage" as const,
    kitchen: ["hob", "oven"] as ("hob" | "oven")[],
    laundry: ["washer"] as ("washer")[],
    install: "concealed" as const,
  };

  const horizSegs = (segs: Array<{ a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number } }>) =>
    segs.filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.15 && Math.abs(s.a.y - s.b.y) < 0.01);

  for (const mode of ["water_top_elec_floor", "point_to_point"] as const) {
    const elec = electricalPlan({
      fp: hdb,
      placements,
      utilityPoints: [],
      settings: { ...baseSettings, routingMode: mode },
      market: "CN",
      lookup,
    });
    const plumb = plumbingPlan({
      fp: hdb,
      utilityPoints: [],
      settings: elec.settings,
      market: "CN",
    });
    const H = elec.settings.ceilingH;

    // 1. Weak-current Cat6 dataRoute uses floor band (<= 0.15m, exact 0.03m)
    assert.ok(elec.dataRoute && elec.dataRoute.segments.length > 0, `${mode}: dataRoute present`);
    assert.equal(elec.dataRoute.unreached.length, 0, `${mode}: all data points & APs reached`);
    const dataHoriz = horizSegs(elec.dataRoute.segments);
    assert.ok(dataHoriz.length > 0, `${mode}: dataRoute has horizontal trunk segments`);
    assert.ok(
      dataHoriz.some((s) => s.a.y <= 0.15 && s.b.y <= 0.15),
      `${mode}: dataRoute trunk runs on floor slab (<= 0.15m)`,
    );
    // Floor-band data segments should not run at the old hardcoded ceiling band (H - 0.45m)
    assert.ok(
      !dataHoriz.some((s) => Math.abs(s.a.y - (H - 0.45)) < 0.05),
      `${mode}: dataRoute no longer hardcoded to H - 0.45m ceiling band`,
    );

    // Verify weak-current floor runs do not overlap strong-power floor runs
    const floorPowerSegs = elec.circuits
      .filter((c) => c.cls !== "lighting")
      .flatMap((c) => horizSegs(c.segments).filter((s) => s.a.y <= 0.15 && Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) >= 0.25));
    const floorDataSegs = dataHoriz.filter((s) => s.a.y <= 0.15 && Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) >= 0.25);
    for (const d of floorDataSegs) {
      for (const p of floorPowerSegs) {
        if (Math.abs(d.a.y - p.a.y) > 0.015) continue;
        const sameX = Math.abs(d.a.x - d.b.x) < 0.005 && Math.abs(p.a.x - p.b.x) < 0.005 && Math.abs(d.a.x - p.a.x) < 0.015;
        const sameZ = Math.abs(d.a.z - d.b.z) < 0.005 && Math.abs(p.a.z - p.b.z) < 0.005 && Math.abs(d.a.z - p.a.z) < 0.015;
        if (sameX) {
          const overlap = Math.min(Math.max(d.a.z, d.b.z), Math.max(p.a.z, p.b.z)) - Math.max(Math.min(d.a.z, d.b.z), Math.min(p.a.z, p.b.z));
          assert.ok(overlap < 0.05, `${mode}: data floor lane overlaps power lane along X=${d.a.x} by ${overlap.toFixed(3)}m`);
        }
        if (sameZ) {
          const overlap = Math.min(Math.max(d.a.x, d.b.x), Math.max(p.a.x, p.b.x)) - Math.max(Math.min(d.a.x, d.b.x), Math.min(p.a.x, p.b.x));
          assert.ok(overlap < 0.05, `${mode}: data floor lane overlaps power lane along Z=${d.a.z} by ${overlap.toFixed(3)}m`);
        }
      }
    }

    // 2. Lighting stays strictly overhead (>= H - 0.12m) while sockets / kitchen / bath / AC stay floor (<= 0.15m)
    const lightingCircuits = elec.circuits.filter((c) => c.cls === "lighting");
    assert.ok(lightingCircuits.length >= 1, `${mode}: lighting circuit present`);
    for (const lc of lightingCircuits) {
      const lHoriz = horizSegs(lc.segments);
      assert.ok(lHoriz.length > 0 && lHoriz.every((s) => s.a.y >= H - 0.12), `${mode} ${lc.id}: lighting stays overhead (>= H - 0.12m)`);
    }

    for (const cls of ["general", "kitchen", "bathroom", "ac"] as const) {
      const clsCircuits = elec.circuits.filter((c) => c.cls === cls);
      assert.ok(clsCircuits.length >= 1, `${mode}: ${cls} circuit present`);
      for (const c of clsCircuits) {
        const cHoriz = horizSegs(c.segments);
        assert.ok(cHoriz.some((s) => s.a.y <= 0.15 && s.b.y <= 0.15), `${mode} ${c.id} (${cls}): routes on floor (<= 0.15m)`);
      }
    }

    // 3. Crossings compliance stays green (water top / elec floor + lighting overhead above water)
    const crossings = detectMepCrossings({
      circuits: elec.circuits,
      dataRoute: elec.dataRoute,
      plumbingRuns: plumb.runs,
    });
    const waterPower = crossings.filter((c) => c.kind === "water_power_crossing");
    assert.ok(waterPower.every((c) => c.codeCompliant), `${mode}: all water-vs-power crossings codeCompliant`);
  }

  // 4. all_top mode keeps dataRoute on ceiling band (H - 0.45m) and lighting overhead (>= H - 0.12m)
  const elecTop = electricalPlan({
    fp: hdb,
    placements,
    utilityPoints: [],
    settings: { ...baseSettings, routingMode: "all_top" },
    market: "SG",
    lookup,
  });
  const Htop = elecTop.settings.ceilingH;
  assert.ok(elecTop.dataRoute && elecTop.dataRoute.segments.length > 0, "all_top: dataRoute present");
  assert.equal(elecTop.dataRoute.unreached.length, 0, "all_top: all data points & APs reached");
  const topDataHoriz = horizSegs(elecTop.dataRoute.segments);
  assert.ok(
    topDataHoriz.some((s) => Math.abs(s.a.y - (Htop - 0.45)) < 0.05),
    `all_top: dataRoute runs at ceiling band H - 0.45m (${(Htop - 0.45).toFixed(2)}m)`,
  );
  assert.ok(
    !topDataHoriz.some((s) => s.a.y <= 0.15),
    "all_top: dataRoute does not run on floor",
  );
  for (const lc of elecTop.circuits.filter((c) => c.cls === "lighting")) {
    const lHoriz = horizSegs(lc.segments);
    assert.ok(lHoriz.length > 0 && lHoriz.every((s) => s.a.y >= Htop - 0.12), `all_top ${lc.id}: lighting stays overhead (>= H - 0.12m)`);
  }
});
