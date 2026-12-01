// Ceiling Render Fix Regression Suite
// Verifies the three fixes for Item #102:
//   1. Bird's-eye 3D never renders opaque ceiling lids (Kujiale/Coohom dollhouse standard); Demo Step 4
//      (hardfinish_pulse) may inspect ceilings only as an underside-only (BackSide) preview.
//   2. Zero ceiling/cove/wall-top Z-fighting: slab tops 4 mm below slab height, outer polygons tucked
//      5 mm inside wall faces, double-eyelid step tier inset 45 mm, cove strips offset 18 mm off the slab
//      edge and corner-trimmed 15 mm; walls only become transparent materials when opacity < 0.995.
//   3. DemoSpotlight callout clamping keeps the pill inside [12, vw-12] × [12, vh-12] on every viewport.
// Run: npx tsx --test scripts/ceiling-render-fix.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildCoveSegments,
  computeRoomCeiling,
  COVE_EDGE_OFFSET_M,
  COVE_END_TRIM_M,
} from "../src/lib/home/ceilingWall/ceiling";
import { ceilingWallPlan } from "../src/lib/home/ceilingWall/index";
import {
  CEILING_TOP_CLEARANCE_M,
  CEILING_WALL_INSET_M,
  computeCeilingSlabs,
  EYELID_STEP_INSET_M,
  resolveCeilingVisibility,
} from "../src/lib/home/ceilingWall/renderGeometry";
import {
  computeCalloutPlacement,
  DEMO_CALLOUT_VIEWPORT_PAD,
} from "../src/lib/home/demoSpotlightPlacement";
import { enrichDesignForDemo } from "../src/lib/home/demoScript";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { applyStyleTheme } from "../src/lib/home/themes/apply";
import type { Pt, Room } from "../src/lib/home/types";
import { resolveWallMaterialFlags, WALL_OPAQUE_OPACITY } from "../src/lib/home/wallOpacity";
import { wallIndex } from "../src/lib/home/walls";

process.env.KANSHAN_DB = ":memory:";

// ---------- small geometry helpers ----------

function pointSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

function segsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const cross = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.z - o.z) - (p.z - o.z) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segsIntersect(a, b, c, d)) return 0;
  return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
}

/** Minimum distance between any edge of poly A and any edge of poly B (0 if coplanar/overlapping). */
function polyPairMinDist(a: Pt[], b: Pt[]): number {
  let min = Infinity;
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i];
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j];
      const b2 = b[(j + 1) % b.length];
      min = Math.min(min, segSegDist(a1, a2, b1, b2));
    }
  }
  return min;
}

function edgeLen(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function makeRoom(id: string, polygon: Pt[], kind: Room["kind"] = "living"): Room {
  // shoelace area in x-z plane
  let area = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i];
    const q = polygon[(i + 1) % polygon.length];
    area += p.x * q.z - q.x * p.z;
  }
  return {
    id,
    kind,
    name: { en: id, "zh-Hans": id, "zh-Hant": id, ja: id },
    polygon,
    area: Math.abs(area) / 2,
  };
}

const SQUARE_ROOM = makeRoom("r-living", [
  { x: 0, z: 0 },
  { x: 5, z: 0 },
  { x: 5, z: 4 },
  { x: 0, z: 4 },
]);

function ceilingFor(style: "flat" | "double_eyelid" | "cove" | "suspended", dropMm: number) {
  const fp = loadFloorplan("sg-hdb-4rm");
  return computeRoomCeiling({
    room: SQUARE_ROOM,
    fp,
    config: {
      roomId: SQUARE_ROOM.id,
      style,
      dropMm,
      curtainBox: "none",
      coveLed: true,
      downlightCount: 4,
      acSoffitMm: 0,
      borderWidthMm: 320,
      accentColor: "#f8f6f1",
    },
    slabHeightM: 2.6,
    wIdx: wallIndex(fp),
  });
}

// ---------- 1. double-eyelid tiers are never coplanar ----------

test("double_eyelid outer vs step tiers are horizontally distinct (zero coplanar vertical faces)", () => {
  const room = ceilingFor("double_eyelid", 180);
  const slabs = computeCeilingSlabs(room, 2.6);
  const keys = slabs.map((s) => s.key).sort();
  assert.deepEqual(keys, ["eyelid-outer", "eyelid-step"]);

  const outer = slabs.find((s) => s.key === "eyelid-outer")!;
  const step = slabs.find((s) => s.key === "eyelid-step")!;

  // Step tier must exist with a hole
  assert.ok(step.outer.length >= 3 && step.hole && step.hole.length >= 3, "step tier is a ring");

  // EVERY face pair between the two tiers keeps a clean positive gap (no shared edge lines at all)
  const polysOuter = [outer.outer, outer.hole!];
  const polysStep = [step.outer, step.hole!];
  for (const po of polysOuter) {
    for (const ps of polysStep) {
      const d = polyPairMinDist(po, ps);
      assert.ok(
        d > 0.02,
        `eyelid tiers must be >20 mm apart, got ${(d * 1000).toFixed(1)} mm between an outer-tier edge and a step-tier edge`,
      );
    }
  }

  // Step tier sits EYELID_STEP_INSET_M inside the outer tier on both edges
  const outerToStepOuter = polyPairMinDist(outer.outer, step.outer);
  assert.ok(
    Math.abs(outerToStepOuter - (EYELID_STEP_INSET_M - CEILING_WALL_INSET_M)) < 0.01,
    `step outer edge expected ~${((EYELID_STEP_INSET_M - CEILING_WALL_INSET_M) * 1000).toFixed(0)} mm inside outer ring, got ${(outerToStepOuter * 1000).toFixed(1)} mm`,
  );
  const holeToStepHole = polyPairMinDist(outer.hole!, step.hole!);
  assert.ok(
    Math.abs(holeToStepHole - EYELID_STEP_INSET_M) < 0.012,
    `step hole expected ~${(EYELID_STEP_INSET_M * 1000).toFixed(0)} mm inside outer hole, got ${(holeToStepHole * 1000).toFixed(1)} mm`,
  );

  // Regression: old code reused the exact same shape for both tiers (100% coplanar)
  assert.notDeepEqual(step.outer, outer.outer, "step outer polygon must differ from outer polygon");
  assert.notDeepEqual(step.hole, outer.hole, "step hole polygon must differ from outer hole");
});

// ---------- 2a. ceiling tops below slab height + outer polygons tucked inside walls ----------

test("all ceiling slab tops sit 4 mm below slab height and outer rings tuck 5 mm inside wall faces", () => {
  for (const [style, dropMm] of [
    ["flat", 120],
    ["double_eyelid", 180],
    ["cove", 200],
    ["suspended", 180],
  ] as const) {
    const room = ceilingFor(style, dropMm);
    const slabs = computeCeilingSlabs(room, 2.6);
    assert.ok(slabs.length >= 1, `${style} produces at least one slab`);
    for (const s of slabs) {
      const top = s.y + s.depthM;
      if (s.key === "eyelid-step") {
        // Step tier is recessed 12 mm below the outer-ring top by design
        assert.ok(
          Math.abs(top - (2.6 - CEILING_TOP_CLEARANCE_M - 0.012)) < 1e-9,
          `${style}/${s.key}: step top must be slabH - ${CEILING_TOP_CLEARANCE_M} - 0.012 m, got ${top.toFixed(4)}`,
        );
      } else {
        assert.ok(
          Math.abs(top - (2.6 - CEILING_TOP_CLEARANCE_M)) < 1e-9,
          `${style}/${s.key}: top must be slabH - ${CEILING_TOP_CLEARANCE_M} m, got ${top.toFixed(4)}`,
        );
      }
      assert.ok(s.depthM > 0.02, `${style}/${s.key}: extrusion depth sane`);
    }
    // Outer rings (not the suspended centre slab) tuck inside the wall faces
    if (style !== "suspended") {
      const ring = slabs[0];
      const d = polyPairMinDist(room.polygon, ring.outer);
      assert.ok(
        d >= CEILING_WALL_INSET_M - 0.001 && d < 0.012,
        `${style}: outer ring must tuck ~${(CEILING_WALL_INSET_M * 1000).toFixed(0)} mm inside wall faces, got ${(d * 1000).toFixed(1)} mm`,
      );
    }
  }
});

// ---------- 2b. cove segments: offset off slab edge + corner-trimmed ----------

test("coveSegments are offset 15 mm off the slab edge, trimmed 20 mm at ends, and never overlap at 90° corners", () => {
  const inner: Pt[] = [
    { x: 0, z: 0 },
    { x: 4, z: 0 },
    { x: 4, z: 4 },
    { x: 0, z: 4 },
  ];
  for (const style of ["double_eyelid", "cove", "suspended"] as const) {
    const segs = buildCoveSegments(inner, style, 2.45);
    assert.equal(segs.length, 4, `${style}: square inner polygon → 4 cove segments`);

    for (let i = 0; i < 4; i++) {
      const seg = segs[i];
      const a = inner[i];
      const b = inner[(i + 1) % 4];
      const len = edgeLen(a, b);
      // Offset: segment midpoint must sit COVE_EDGE_OFFSET_M to the chosen side of the original edge
      const mid = { x: (seg.a.x + seg.b.x) / 2, z: (seg.a.z + seg.b.z) / 2 };
      const edgeMid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      const nx = -uz; // inward normal (CCW)
      const nz = ux;
      const signed = (mid.x - edgeMid.x) * nx + (mid.z - edgeMid.z) * nz;
      const expect = style === "suspended" ? -COVE_EDGE_OFFSET_M : COVE_EDGE_OFFSET_M;
      assert.ok(
        Math.abs(signed - expect) < 0.002,
        `${style}: segment offset expected ${(expect * 1000).toFixed(0)} mm, got ${(signed * 1000).toFixed(1)} mm`,
      );
      // Trim: both endpoints stay ≥ trim distance away from the original corner vertices
      const cornerDistA = Math.min(edgeLen(seg.a, a), edgeLen(seg.a, b));
      const cornerDistB = Math.min(edgeLen(seg.b, a), edgeLen(seg.b, b));
      assert.ok(cornerDistA >= COVE_END_TRIM_M - 0.002, `${style}: endpoint A corner-trimmed`);
      assert.ok(cornerDistB >= COVE_END_TRIM_M - 0.002, `${style}: endpoint B corner-trimmed`);
      // Length: original minus 2× trim (± rounding)
      const segLen = edgeLen(seg.a, seg.b);
      assert.ok(
        Math.abs(segLen - (len - 2 * COVE_END_TRIM_M)) < 0.005,
        `${style}: segment length expected ~${(len - 2 * COVE_END_TRIM_M).toFixed(3)} m, got ${segLen.toFixed(3)} m`,
      );
      assert.ok(Math.abs(seg.lengthM - segLen) < 0.01, "lengthM field consistent");
      assert.equal(seg.elevationM, 2.45);
    }

    // Corner overlap: adjacent trimmed segments must never touch (old code shared the corner point)
    for (let i = 0; i < 4; i++) {
      const s1 = segs[i];
      const s2 = segs[(i + 1) % 4];
      const d = segSegDist(s1.a, s1.b, s2.a, s2.b);
      assert.ok(
        d > 0.004,
        `${style}: adjacent cove segments must keep a clean corner gap, got ${(d * 1000).toFixed(1)} mm`,
      );
    }
    // Non-adjacent (opposite) segments obviously must not touch either
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const cyclicGap = Math.min((j - i + 4) % 4, (i - j + 4) % 4);
        if (cyclicGap === 1) continue; // adjacent pair already checked
        const d = segSegDist(segs[i].a, segs[i].b, segs[j].a, segs[j].b);
        assert.ok(d > 0.5, `${style}: non-adjacent segments far apart, got ${d.toFixed(3)} m`);
      }
    }
  }
});

test("computeRoomCeiling routes cove strips through the anti-Z-fighting builder (integration)", () => {
  const room = ceilingFor("double_eyelid", 180);
  assert.ok(room.coveSegments.length >= 4, "cove strips generated for cove-lit double_eyelid room");
  assert.ok(room.covePerimeterM > 0);
  const vertexDist = (p: Pt) => Math.min(...room.innerPolygon.map((v) => edgeLen(p, v)));
  const edgeDist = (p: Pt) => {
    let min = Infinity;
    for (let i = 0; i < room.innerPolygon.length; i++) {
      min = Math.min(min, pointSegDist(p, room.innerPolygon[i], room.innerPolygon[(i + 1) % room.innerPolygon.length]));
    }
    return min;
  };
  for (const seg of room.coveSegments) {
    // Corner-trimmed: every endpoint stays ≥ trim away from every inner-polygon corner vertex
    assert.ok(vertexDist(seg.a) >= COVE_END_TRIM_M - 0.002, "segment start is corner-trimmed");
    assert.ok(vertexDist(seg.b) >= COVE_END_TRIM_M - 0.002, "segment end is corner-trimmed");
    // Offset off the ring's inner vertical face (perpendicular distance ≈ COVE_EDGE_OFFSET_M)
    const dEdge = Math.min(edgeDist(seg.a), edgeDist(seg.b));
    assert.ok(
      dEdge >= COVE_EDGE_OFFSET_M - 0.002,
      `cove endpoints must clear the ring face by the edge offset, got ${(dEdge * 1000).toFixed(1)} mm`,
    );
  }
  // Adjacent segments never touch at corners
  for (let i = 0; i < room.coveSegments.length; i++) {
    const s1 = room.coveSegments[i];
    const s2 = room.coveSegments[(i + 1) % room.coveSegments.length];
    const d = segSegDist(s1.a, s1.b, s2.a, s2.b);
    assert.ok(d > 0.004, `adjacent cove segments keep a clean gap, got ${(d * 1000).toFixed(1)} mm`);
  }
});

// ---------- 1/3. ceiling visibility: bird's-eye never shows opaque lids ----------

test("resolveCeilingVisibility: opaque ceilings only in panorama; Step 4 preview is underside-only", () => {
  // 720° panorama / first-person
  assert.deepEqual(resolveCeilingVisibility({ eye: true, top: false, cutaway: false }), {
    show: true,
    undersideOnly: false,
  });
  // Every normal overhead bird's-eye combination must NOT show opaque ceiling lids
  const overheadCases = [
    { eye: false, top: true, cutaway: false },
    { eye: false, top: false, cutaway: true },
    { eye: false, top: false, cutaway: false },
    { eye: false, top: true, cutaway: true },
  ];
  for (const v of overheadCases) {
    assert.deepEqual(resolveCeilingVisibility(v), { show: false, undersideOnly: false }, JSON.stringify(v));
  }
  // Demo Step 2 style cycling: design viewport, no cutaway → hidden
  assert.deepEqual(
    resolveCeilingVisibility({ eye: false, top: false, cutaway: false, demoHardfinishPulse: false }),
    { show: false, undersideOnly: false },
  );
  // Demo Step 4 hardfinish pulse: shown ONLY as underside preview
  assert.deepEqual(
    resolveCeilingVisibility({ eye: false, top: false, cutaway: false, demoHardfinishPulse: true }),
    { show: true, undersideOnly: true },
  );
  // …and even Step 4 respects top/cutaway modes (never an opaque cap)
  assert.deepEqual(
    resolveCeilingVisibility({ eye: false, top: true, cutaway: false, demoHardfinishPulse: true }),
    { show: false, undersideOnly: false },
  );
  assert.deepEqual(
    resolveCeilingVisibility({ eye: false, top: false, cutaway: true, demoHardfinishPulse: true }),
    { show: false, undersideOnly: false },
  );
});

test("Demo Step 2 modern_minimal repro: suspended 180 mm slab exists in plan but stays hidden in bird's-eye", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const design = {
    id: "ceilfix-demo",
    createdAt: 0,
    market: "SG",
    lang: "zh-Hans" as const,
    floorplanId: fp.id,
    placements: [],
    messages: [],
    notes: [],
  };
  const enriched = enrichDesignForDemo(fp, design);
  const modern = applyStyleTheme(enriched, "modern_minimal", {
    ensureCabinets: true,
    includeComparison: false,
    fp,
  });
  const plan = ceilingWallPlan({ fp, settings: modern.design.ceilingWall, ceilingH: 2.6 });
  assert.ok(plan.rooms.some((r) => r.config.style === "suspended"), "modern_minimal produces a suspended room");
  const suspended = plan.rooms.find((r) => r.config.style === "suspended")!;
  assert.equal(suspended.config.dropMm, 180, "floating_trimless maps to suspended dropMm=180");
  // The opaque suspended slab WOULD cover the room interior if shown in bird's-eye…
  const slabs = computeCeilingSlabs(suspended, plan.slabHeightM);
  assert.deepEqual(slabs.map((s) => s.key), ["suspended-slab"]);
  // …but Step 2 (style_cycle) runs with demoHardfinishPulse=false → ceilings hidden ✓
  assert.equal(
    resolveCeilingVisibility({ eye: false, top: false, cutaway: false, demoHardfinishPulse: false }).show,
    false,
  );
});

// ---------- 2c. wall transparency pops ----------

test("resolveWallMaterialFlags: transparent ONLY when opacity < 0.995", () => {
  assert.equal(WALL_OPAQUE_OPACITY, 0.995);
  // Fully opaque settle point → truly opaque material (no transparent-list depth-sort pops)
  assert.deepEqual(resolveWallMaterialFlags(1), { transparent: false, depthWrite: true });
  assert.deepEqual(resolveWallMaterialFlags(0.995), { transparent: false, depthWrite: true });
  // Any translucent value stays transparent
  assert.deepEqual(resolveWallMaterialFlags(0.994), { transparent: true, depthWrite: true });
  assert.deepEqual(resolveWallMaterialFlags(0.91), { transparent: true, depthWrite: true });
  // Mostly-opaque band keeps depthWrite off below 0.9 (pre-existing halo guard unchanged)
  assert.deepEqual(resolveWallMaterialFlags(0.9), { transparent: true, depthWrite: false });
  assert.deepEqual(resolveWallMaterialFlags(0.5), { transparent: true, depthWrite: false });
  assert.deepEqual(resolveWallMaterialFlags(0.16), { transparent: true, depthWrite: false });
  assert.deepEqual(resolveWallMaterialFlags(0.06), { transparent: true, depthWrite: false });
});

// ---------- 3. DemoSpotlight viewport clamping ----------

test("computeCalloutPlacement keeps the pill inside [12, vw-12] × [12, vh-12] on every viewport", () => {
  const viewports = [
    { vw: 1440, vh: 900 },
    { vw: 1280, vh: 800 },
    { vw: 390, vh: 844 },
  ];
  const boxes = [
    { left: 4, top: 4, width: 200, height: 60 },
    { left: 100, top: 100, width: 320, height: 200 },
    { left: 250, top: 60, width: 120, height: 60 },
    { left: 600, top: 400, width: 400, height: 300 },
    { left: 900, top: 700, width: 300, height: 100 },
  ];
  const calloutSizes = [
    { w: 120, h: 30 },
    { w: 260, h: 32 },
    { w: 400, h: 60 },
  ];
  for (const { vw, vh } of viewports) {
    for (const box of boxes) {
      for (const size of calloutSizes) {
        const calloutW = Math.min(size.w, vw - 2 * DEMO_CALLOUT_VIEWPORT_PAD);
        const p = computeCalloutPlacement(box, calloutW, size.h, vw, vh);
        const absLeft = box.left + p.relLeft;
        const absTop = box.top + p.relTop;
        assert.ok(
          absLeft >= DEMO_CALLOUT_VIEWPORT_PAD - 1e-6 && absLeft + calloutW <= vw - DEMO_CALLOUT_VIEWPORT_PAD + 1e-6,
          `left clip: vw=${vw} box=${JSON.stringify(box)} size=${calloutW}x${size.h} side=${p.side} absLeft=${absLeft.toFixed(1)}`,
        );
        assert.ok(
          absTop >= DEMO_CALLOUT_VIEWPORT_PAD - 1e-6 && absTop + size.h <= vh - DEMO_CALLOUT_VIEWPORT_PAD + 1e-6,
          `top/bottom clip: vh=${vh} box=${JSON.stringify(box)} size=${calloutW}x${size.h} side=${p.side} absTop=${absTop.toFixed(1)}`,
        );
      }
    }
  }
});

test("computeCalloutPlacement regression: side-left no longer clips left when 240 < left < 412", () => {
  // Old bug: vw=390, left=250 → side-left fired (left > 240) and the pill hung off-screen left.
  const vw = 390;
  const vh = 844;
  const box = { left: 250, top: 100, width: 120, height: 60 };
  const p = computeCalloutPlacement(box, 260, 32, vw, vh);
  assert.notEqual(p.side, "left", "side-left must be rejected when the pill cannot fit");
  const absLeft = box.left + p.relLeft;
  assert.ok(absLeft >= DEMO_CALLOUT_VIEWPORT_PAD);
  assert.ok(absLeft + 260 <= vw - DEMO_CALLOUT_VIEWPORT_PAD);
  // Desktop drawer target: side-left still chosen when it truly fits
  const p2 = computeCalloutPlacement({ left: 900, top: 200, width: 320, height: 400 }, 300, 32, 1280, 800);
  assert.equal(p2.side, "left");
  assert.equal(p2.relLeft, -312);
});

// ---------- source wiring: Scene3D / DemoSpotlight actually use the fixed helpers ----------

test("Scene3D wires resolveCeilingVisibility + resolveWallMaterialFlags and drops the old inline logic", () => {
  const src = readFileSync(new URL("../src/components/home/Scene3D.tsx", import.meta.url), "utf8");
  assert.ok(src.includes("resolveCeilingVisibility"), "Scene3D must use resolveCeilingVisibility");
  assert.ok(
    !src.includes("!!eye || (!top && !props.cutaway"),
    "old inline showCeiling expression must be gone",
  );
  assert.ok(src.includes("ceiling={!!eye}"), "RoomFloor keeps panorama-only ceilings");
  assert.ok(src.includes("undersideOnly={ceilingVis.undersideOnly}"), "underside-only preview plumbed");
  assert.ok(src.includes('import { resolveWallMaterialFlags } from "@/lib/home/wallOpacity";'));
  assert.ok(
    src.includes("mat.transparent !== flags.transparent"),
    "transparent flag must toggle with needsUpdate only on actual change",
  );
  assert.ok(!src.includes("mat.depthWrite = next > 0.9;"), "old unconditional depthWrite line gone");
});

test("DemoSpotlight + globals.css wire the clamped placement (no unclamped side-* anchoring remains)", () => {
  const tsx = readFileSync(new URL("../src/components/home/DemoSpotlight.tsx", import.meta.url), "utf8");
  assert.ok(tsx.includes("computeCalloutPlacement"), "DemoSpotlight must use computeCalloutPlacement");
  assert.ok(tsx.includes("demo-spotlight-callout-measure"), "off-screen measurer present");
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.ok(css.includes("--callout-left"), "callout positioned via clamped custom properties");
  assert.ok(css.includes("max-width: min(400px, calc(100vw - 24px))"), "callout width capped to viewport");
  assert.ok(!css.includes("right: calc(100% + 12px)"), "old unclamped side-left anchoring gone");
});
