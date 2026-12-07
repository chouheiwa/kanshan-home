// Comprehensive Geometric Compliance Test Suite for Item #180:
// Verifies 2D/3D Underfloor Heating (UFH) bifilar double-spiral & serpentine coil generation
// across all built-in floorplans (presets, estate library, multi-story villas) and extreme synthetic rooms.
// Run: npx tsx --test scripts/ufh-coil-geometry.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { CATALOG, findItem } from "../src/lib/home/catalog";
import { suggestCabinetsForFloorplan } from "../src/lib/home/cabinet/presets";
import { wallIndex } from "../src/lib/home/electric/walls";
import { ESTATE_FLOORPLANS } from "../src/lib/home/estateLibrary";
import {
  UFH_DEFAULT_BEND_RADIUS_M,
  heatingPathToSvgD,
  heatingPlan,
  sampleSmoothHeatingPath2D,
} from "../src/lib/home/heating";
import { autoPlace, pointInPolygon } from "../src/lib/home/layout";
import { resolveLevelFloorplan } from "../src/lib/home/levels/multiLevel";
import { VILLA_TEMPLATES } from "../src/lib/home/levels/villaTemplates";
import { buildSmoothRouteBundle } from "../src/lib/home/mep/parallelRouting";
import { PRESETS } from "../src/lib/home/presets";
import type { Floorplan, Placement, Pt, Room } from "../src/lib/home/types";

const EPS = 1e-4;
const EDGE_INSET_M = 0.15;
const lookup = (id: string) => findItem(id) ?? CATALOG.find((c) => c.id === id);

/** Minimum Euclidean distance from point p to segment a-b */
function distPointToSeg(p: Pt, a: Pt, b: Pt): number {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const len2 = vx * vx + vz * vz;
  if (len2 < 1e-12) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.z - a.z) * vz) / len2));
  return Math.hypot(p.x - (a.x + t * vx), p.z - (a.z + t * vz));
}

/** Distance from point p to polygon boundary */
function distToPolyBoundary(p: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    best = Math.min(best, distPointToSeg(p, a, b));
  }
  return best;
}

/** Check whether two axis-aligned segments intersect or overlap (excluding shared endpoints when adjacent) */
function orthoSegmentsIntersect(
  a1: Pt,
  a2: Pt,
  b1: Pt,
  b2: Pt,
): boolean {
  const aHoriz = Math.abs(a1.z - a2.z) < EPS;
  const bHoriz = Math.abs(b1.z - b2.z) < EPS;
  const tol = 1e-4;
  if (aHoriz && bHoriz) {
    if (Math.abs(a1.z - b1.z) > tol) return false;
    const loA = Math.min(a1.x, a2.x);
    const hiA = Math.max(a1.x, a2.x);
    const loB = Math.min(b1.x, b2.x);
    const hiB = Math.max(b1.x, b2.x);
    return Math.min(hiA, hiB) - Math.max(loA, loB) > -tol;
  }
  if (!aHoriz && !bHoriz) {
    if (Math.abs(a1.x - b1.x) > tol) return false;
    const loA = Math.min(a1.z, a2.z);
    const hiA = Math.max(a1.z, a2.z);
    const loB = Math.min(b1.z, b2.z);
    const hiB = Math.max(b1.z, b2.z);
    return Math.min(hiA, hiB) - Math.max(loA, loB) > -tol;
  }
  const h1 = aHoriz ? a1 : b1;
  const h2 = aHoriz ? a2 : b2;
  const v1 = aHoriz ? b1 : a1;
  const v2 = aHoriz ? b2 : a2;
  const hxLo = Math.min(h1.x, h2.x);
  const hxHi = Math.max(h1.x, h2.x);
  const vzLo = Math.min(v1.z, v2.z);
  const vzHi = Math.max(v1.z, v2.z);
  return v1.x >= hxLo - tol && v1.x <= hxHi + tol && h1.z >= vzLo - tol && h1.z <= vzHi + tol;
}

/** Assert every hard geometric invariant on a coil polyline inside its room */
function assertCoilCompliance(
  label: string,
  pts: Pt[],
  room: Room,
  opts?: { checkWallInset?: boolean },
): void {
  assert.ok(pts.length >= 2, `${label}: coil must have >= 2 vertices (got ${pts.length})`);

  // 1. Zero degenerate zero-length steps & zero diagonal segments
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = Math.abs(b.x - a.x);
    const dz = Math.abs(b.z - a.z);
    const len = Math.hypot(dx, dz);
    assert.ok(len >= 1e-4, `${label}: zero-length degenerate step at idx ${i} (${a.x},${a.z}) -> (${b.x},${b.z})`);
    assert.ok(
      dx < 1e-4 || dz < 1e-4,
      `${label}: diagonal segment at idx ${i} (${a.x},${a.z}) -> (${b.x},${b.z}), dx=${dx.toFixed(4)} dz=${dz.toFixed(4)}`,
    );
  }

  // 2. Zero acute angles (< 89°) and zero 180° hairpin reversals (only crisp 90° bends allowed)
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const ux = prev.x - curr.x;
    const uz = prev.z - curr.z;
    const vx = next.x - curr.x;
    const vz = next.z - curr.z;
    const lu = Math.hypot(ux, uz);
    const lv = Math.hypot(vx, vz);
    const cos = Math.max(-1, Math.min(1, (ux * vx + uz * vz) / (lu * lv)));
    const deg = (Math.acos(cos) * 180) / Math.PI;
    assert.ok(
      deg >= 89 && deg <= 91,
      `${label}: non-90° bend (${deg.toFixed(2)}°) at vertex ${i} (${curr.x},${curr.z})`,
    );
  }

  // 3. Zero self-intersections or overlapping tracks across all non-adjacent segments
  const segCount = pts.length - 1;
  for (let i = 0; i < segCount; i++) {
    for (let j = i + 2; j < segCount; j++) {
      assert.equal(
        orthoSegmentsIntersect(pts[i], pts[i + 1], pts[j], pts[j + 1]),
        false,
        `${label}: self-intersection between seg ${i} [(${pts[i].x},${pts[i].z})->(${pts[i + 1].x},${pts[i + 1].z})] and seg ${j} [(${pts[j].x},${pts[j].z})->(${pts[j + 1].x},${pts[j + 1].z})]`,
      );
    }
  }

  // 4. Zero out-of-bounds: every vertex inside room polygon with wall inset margin
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    assert.ok(
      pointInPolygon(p, room.polygon),
      `${label}: vertex ${i} (${p.x},${p.z}) outside room ${room.id} polygon`,
    );
    if (opts?.checkWallInset !== false) {
      const wallDist = distToPolyBoundary(p, room.polygon);
      assert.ok(
        wallDist >= EDGE_INSET_M - 0.005,
        `${label}: vertex ${i} (${p.x},${p.z}) too close to wall (${wallDist.toFixed(4)}m < ${EDGE_INSET_M}m)`,
      );
    }
  }
}

/** Assert trunks are also strictly orthogonal (zero diagonal segments, zero acute angles) */
function assertTrunkOrthogonal(label: string, pts: Pt[]): void {
  for (let i = 1; i < pts.length; i++) {
    const dx = Math.abs(pts[i].x - pts[i - 1].x);
    const dz = Math.abs(pts[i].z - pts[i - 1].z);
    assert.ok(
      dx < 1e-4 || dz < 1e-4,
      `${label}: diagonal trunk segment at idx ${i} (${pts[i - 1].x},${pts[i - 1].z})->(${pts[i].x},${pts[i].z})`,
    );
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const ux = pts[i - 1].x - pts[i].x;
    const uz = pts[i - 1].z - pts[i].z;
    const vx = pts[i + 1].x - pts[i].x;
    const vz = pts[i + 1].z - pts[i].z;
    const lu = Math.hypot(ux, uz);
    const lv = Math.hypot(vx, vz);
    if (lu < 1e-4 || lv < 1e-4) continue;
    const cos = Math.max(-1, Math.min(1, (ux * vx + uz * vz) / (lu * lv)));
    const deg = (Math.acos(cos) * 180) / Math.PI;
    assert.ok(deg >= 89, `${label}: acute trunk bend (${deg.toFixed(2)}°) at idx ${i}`);
  }
}

function makeSyntheticFloorplan(
  id: string,
  rooms: Array<{ id: string; kind: Room["kind"]; w: number; h: number; poly?: Pt[] }>,
): Floorplan {
  let cursorX = 0;
  const builtRooms: Room[] = [];
  const doors: Floorplan["doors"] = [];
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    const polygon: Pt[] =
      r.poly ?? [
        { x: cursorX, z: 0 },
        { x: cursorX + r.w, z: 0 },
        { x: cursorX + r.w, z: r.h },
        { x: cursorX, z: r.h },
      ];
    const xs = polygon.map((p) => p.x);
    const zs = polygon.map((p) => p.z);
    const area = Math.round((Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs)) * 10) / 10;
    builtRooms.push({
      id: r.id,
      kind: r.kind,
      name: { en: r.id, "zh-Hans": r.id, "zh-Hant": r.id, ja: r.id },
      polygon,
      area,
    });
    doors.push({ id: `d${i}`, x: cursorX, z: Math.min(r.h * 0.5, 1.0), rad: 0 });
    cursorX += r.w;
  }
  const allPts = builtRooms.flatMap((r) => r.polygon);
  return {
    id,
    name: { en: id, "zh-Hans": id, "zh-Hant": id, ja: id },
    blurb: { en: id, "zh-Hans": id, "zh-Hant": id, ja: id },
    market: "CN",
    source: "synthetic-test",
    rooms: builtRooms,
    doors,
    bounds: {
      minX: Math.min(...allPts.map((p) => p.x)),
      maxX: Math.max(...allPts.map((p) => p.x)),
      minZ: Math.min(...allPts.map((p) => p.z)),
      maxZ: Math.max(...allPts.map((p) => p.z)),
    },
  };
}

test("1. All built-in floorplans (presets, estate library, multi-story villas): 0 diagonals, 0 acute angles, 0 self-intersections, 0 out-of-bounds", () => {
  const allFloorplans: Array<{ label: string; fp: Floorplan }> = [
    ...PRESETS.map((fp) => ({ label: `preset:${fp.id}`, fp })),
    ...ESTATE_FLOORPLANS.map((e) => ({ label: `estate:${e.id}`, fp: e.floorplan })),
    ...VILLA_TEMPLATES.flatMap((v) =>
      v.levels.levels.map((lv) => ({
        label: `villa:${v.id}:L${lv.levelIndex}`,
        fp: resolveLevelFloorplan(v.baseFloorplan, v.levels, lv.levelIndex),
      })),
    ),
  ];

  assert.ok(allFloorplans.length >= 40, `expected >= 40 built-in floorplans, got ${allFloorplans.length}`);

  let checkedLoops = 0;
  for (const { label, fp } of allFloorplans) {
    const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
    for (const pattern of ["spiral", "serpentine"] as const) {
      for (const spacingMm of [150, 200] as const) {
        const plan = heatingPlan({
          fp,
          market: "CN",
          settings: { enabled: true, system: "hydronic", pattern, spacingMm },
        });
        assert.equal(plan.enabled, true);
        for (const loop of plan.loops) {
          const room = roomById.get(loop.roomId);
          assert.ok(room, `${label}: loop ${loop.id} references existing room ${loop.roomId}`);
          assertCoilCompliance(`${label}/${pattern}/${spacingMm}mm/${loop.id}(${loop.roomId})`, loop.path, room);
          assertTrunkOrthogonal(`${label}/${pattern}/${spacingMm}mm/${loop.id}/supplyTrunk`, loop.supplyTrunk);
          assertTrunkOrthogonal(`${label}/${pattern}/${spacingMm}mm/${loop.id}/returnTrunk`, loop.returnTrunk);
          checkedLoops++;
        }
      }
    }
  }
  assert.ok(checkedLoops >= 900, `expected >= 900 audited loops, checked ${checkedLoops}`);
});

test("2. Regression Item #180 (sg-hdb-4rm hallway, bath2, bed3 + furnished wardrobes): clean counter-flow coils & zero acute hooks", () => {
  const hdb4 = PRESETS.find((p) => p.id === "sg-hdb-4rm");
  assert.ok(hdb4, "sg-hdb-4rm preset exists");

  // Furnish bed3 & master with wardrobes/beds just like the Demo floorplan
  const placements: Placement[] = [];
  const put = (uid: string, itemId: string, roomId: string) => {
    const p = autoPlace(hdb4, placements, uid, itemId, roomId);
    if (p) placements.push(p);
  };
  put("b1", "BED-Q-OAK", "master");
  put("w1", "WDR-2D-OAK", "master");
  put("b3", "BED-S-OAK", "bed3");
  put("w3", "WDR-2D-OAK", "bed3");

  const plan = heatingPlan({
    fp: hdb4,
    market: "CN",
    settings: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 200 },
    placements,
    lookup,
  });

  const roomById = new Map(hdb4.rooms.map((r) => [r.id, r]));
  for (const targetRoomId of ["hall", "bath", "bath2", "bed3"]) {
    const roomLoops = plan.loops.filter((l) => l.roomId === targetRoomId);
    assert.ok(roomLoops.length >= 1, `sg-hdb-4rm ${targetRoomId} has UFH loop`);
    for (const lp of roomLoops) {
      assertCoilCompliance(`sg-hdb-4rm/${targetRoomId}/${lp.id}`, lp.path, roomById.get(targetRoomId)!);
      assert.ok(lp.segments.length >= 3, `sg-hdb-4rm ${targetRoomId} coil has meaningful segments (${lp.segments.length})`);
    }
  }
});

test("3. Extreme synthetic room dimensions & odd/even spacings (narrow corridors, narrow baths, small squares, large split living, L-shape)", () => {
  const syntheticCases: Array<{
    name: string;
    room: { id: string; kind: Room["kind"]; w: number; h: number; poly?: Pt[] };
  }> = [
    { name: "narrow-horiz-corridor-4.8x1.0", room: { id: "cor1", kind: "other", w: 4.8, h: 1.0 } },
    { name: "narrow-horiz-corridor-4.2x0.85", room: { id: "cor2", kind: "other", w: 4.2, h: 0.85 } },
    { name: "ultra-narrow-corridor-4.2x0.65", room: { id: "cor3", kind: "other", w: 4.2, h: 0.65 } },
    { name: "narrow-vert-bath-1.3x2.5", room: { id: "vbath", kind: "bathroom", w: 1.3, h: 2.5 } },
    { name: "narrow-vert-strip-0.85x3.2", room: { id: "vstrip", kind: "other", w: 0.85, h: 3.2 } },
    { name: "small-square-1.8x1.8", room: { id: "sq", kind: "bedroom", w: 1.8, h: 1.8 } },
    { name: "large-living-7.0x4.4", room: { id: "liv", kind: "living", w: 7.0, h: 4.4 } },
    {
      name: "concave-L-room",
      room: {
        id: "lroom",
        kind: "living",
        w: 4.6,
        h: 4.0,
        poly: [
          { x: 0, z: 0 },
          { x: 4.6, z: 0 },
          { x: 4.6, z: 2.0 },
          { x: 2.2, z: 2.0 },
          { x: 2.2, z: 4.0 },
          { x: 0, z: 4.0 },
        ],
      },
    },
  ];

  const spacings = [120, 150, 170, 200, 230, 250, 300] as const;

  for (const sc of syntheticCases) {
    const fp = makeSyntheticFloorplan(sc.name, [sc.room]);
    const room = fp.rooms[0];
    for (const pattern of ["spiral", "serpentine"] as const) {
      for (const spacingMm of spacings) {
        const plan = heatingPlan({
          fp,
          market: "CN",
          settings: { enabled: true, system: "hydronic", pattern, spacingMm },
        });
        assert.ok(plan.loops.length >= 1, `${sc.name}/${pattern}/${spacingMm}mm produces >= 1 loop`);
        for (const lp of plan.loops) {
          assertCoilCompliance(`${sc.name}/${pattern}/${spacingMm}mm/${lp.id}`, lp.path, room);
        }
        // Multi-zone loops in the same room must never intersect each other
        for (let a = 0; a < plan.loops.length; a++) {
          for (let b = a + 1; b < plan.loops.length; b++) {
            const pA = plan.loops[a].path;
            const pB = plan.loops[b].path;
            for (let i = 0; i < pA.length - 1; i++) {
              for (let j = 0; j < pB.length - 1; j++) {
                assert.equal(
                  orthoSegmentsIntersect(pA[i], pA[i + 1], pB[j], pB[j + 1]),
                  false,
                  `${sc.name}/${pattern}/${spacingMm}mm: zone ${a + 1} intersects zone ${b + 1}`,
                );
              }
            }
          }
        }
      }
    }
  }
});

test("4. Unified 2D SVG arc renderer & 3D smooth bend bundle produce valid JGJ 142 rounded bends (R in 0.06–0.08m clamped <= 0.48×seg)", () => {
  assert.ok(UFH_DEFAULT_BEND_RADIUS_M >= 0.06 && UFH_DEFAULT_BEND_RADIUS_M <= 0.08, "default UFH bend radius is 60–80mm");
  const hdb4 = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const plan = heatingPlan({
    fp: hdb4,
    market: "CN",
    settings: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 200 },
  });
  const roomById = new Map(hdb4.rooms.map((r) => [r.id, r]));

  for (const loop of plan.loops) {
    const svgD = heatingPathToSvgD(loop.path);
    assert.ok(svgD.startsWith("M "), `${loop.id}: valid SVG path start`);
    assert.ok(svgD.includes(" A "), `${loop.id}: emits smooth circular arc bends in 2D SVG`);
    assert.ok(!svgD.includes("NaN") && !svgD.includes("Infinity"), `${loop.id}: no NaN/Infinity in SVG path`);

    // Sampled 2D smooth points stay finite and inside room polygon
    const sampled = sampleSmoothHeatingPath2D(loop.path);
    assert.ok(sampled.length > loop.path.length, `${loop.id}: sampled smooth path subdivides bends`);
    const room = roomById.get(loop.roomId)!;
    for (const pt of sampled) {
      assert.ok(pointInPolygon(pt, room.polygon), `${loop.id}: smooth arc point (${pt.x},${pt.z}) stays inside room`);
    }

    // 3D smooth route bundle produces clean finite arc-subdivided tube segments
    const segs3d = loop.segments.map((s) => ({
      a: { x: s.a.x, y: 0.032, z: s.a.z },
      b: { x: s.b.x, y: 0.032, z: s.b.z },
    }));
    const bundle = buildSmoothRouteBundle(segs3d, "heating_supply");
    assert.ok(bundle.segments.length > segs3d.length, `${loop.id}: 3D bundle generates curved bend segments`);
    for (const s of bundle.segments) {
      assert.ok(
        Number.isFinite(s.a.x) && Number.isFinite(s.a.z) && Number.isFinite(s.b.x) && Number.isFinite(s.b.z),
        `${loop.id}: finite 3D bend segment`,
      );
    }
  }
});

/** Proper open-interval 2D segment intersection check (returns hit point or null) */
function properSegIntersect(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const rx = b.x - a.x;
  const rz = b.z - a.z;
  const sx = d.x - c.x;
  const sz = d.z - c.z;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = c.x - a.x;
  const qpz = c.z - a.z;
  const t = (qpx * sz - qpz * sx) / denom;
  const u = (qpx * rz - qpz * rx) / denom;
  if (t > 1e-3 && t < 1 - 1e-3 && u > 1e-3 && u < 1 - 1e-3) {
    return { x: a.x + t * rx, z: a.z + t * rz };
  }
  return null;
}

test("5. Item #189 JGJ 142 Invariants across ALL built-in floorplans: 0 solid-wall crossings, 100% closed-loop manifold port continuity & doorway sleeves", () => {
  const allFloorplans: Array<{ label: string; fp: Floorplan }> = [
    ...PRESETS.map((fp) => ({ label: `preset:${fp.id}`, fp })),
    ...ESTATE_FLOORPLANS.map((e) => ({ label: `estate:${e.id}`, fp: e.floorplan })),
    ...VILLA_TEMPLATES.flatMap((v) =>
      v.levels.levels.map((lv) => ({
        label: `villa:${v.id}:L${lv.levelIndex}`,
        fp: resolveLevelFloorplan(v.baseFloorplan, v.levels, lv.levelIndex),
      })),
    ),
  ];

  for (const { label, fp } of allFloorplans) {
    const plan = heatingPlan({
      fp,
      market: "CN",
      settings: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 180, dryZonesOnly: true },
    });
    assert.ok(plan.manifold, `${label}: manifold exists`);
    const idx = wallIndex(fp);
    const allWalls = [...idx.byRoom.values()].flat();

    for (const loop of plan.loops) {
      // 1. Exact closed-loop continuity: manifoldPort -> supplyTrunk -> coil -> returnTrunk -> manifoldPort
      assert.ok(loop.manifoldPort, `${label}/${loop.id}: has exact manifoldPort`);
      assert.ok(loop.supplyTrunk.length >= 2 && loop.returnTrunk.length >= 2, `${label}/${loop.id}: non-empty supply/return trunks`);

      const supStartErr = Math.hypot(
        loop.supplyTrunk[0].x - loop.manifoldPort.supplyAt.x,
        loop.supplyTrunk[0].z - loop.manifoldPort.supplyAt.z,
      );
      const retEndErr = Math.hypot(
        loop.returnTrunk.at(-1)!.x - loop.manifoldPort.returnAt.x,
        loop.returnTrunk.at(-1)!.z - loop.manifoldPort.returnAt.z,
      );
      const supCoilErr = Math.hypot(
        loop.supplyTrunk.at(-1)!.x - loop.path[0].x,
        loop.supplyTrunk.at(-1)!.z - loop.path[0].z,
      );
      const retCoilErr = Math.hypot(
        loop.returnTrunk[0].x - loop.path.at(-1)!.x,
        loop.returnTrunk[0].z - loop.path.at(-1)!.z,
      );
      assert.ok(supStartErr <= 0.002, `${label}/${loop.id}: supplyTrunk[0] anchored to manifoldPort (${supStartErr})`);
      assert.ok(retEndErr <= 0.002, `${label}/${loop.id}: returnTrunk[last] anchored to manifoldPort (${retEndErr})`);
      assert.ok(supCoilErr <= 0.002, `${label}/${loop.id}: supplyTrunk[last] anchored to coil entry (${supCoilErr})`);
      assert.ok(retCoilErr <= 0.002, `${label}/${loop.id}: returnTrunk[0] anchored to coil exit (${retCoilErr})`);

      // Manifold port lies strictly on the room-interior side of the manifold wall
      if (plan.manifold.wallNormal) {
        const dotS =
          (loop.manifoldPort.supplyAt.x - plan.manifold.at.x) * plan.manifold.wallNormal.x +
          (loop.manifoldPort.supplyAt.z - plan.manifold.at.z) * plan.manifold.wallNormal.z;
        const dotR =
          (loop.manifoldPort.returnAt.x - plan.manifold.at.x) * plan.manifold.wallNormal.x +
          (loop.manifoldPort.returnAt.z - plan.manifold.at.z) * plan.manifold.wallNormal.z;
        assert.ok(dotS > 0.02 && dotR > 0.02, `${label}/${loop.id}: manifold port faces strictly into room`);
      }

      // 2. Doorway protective sleeves present whenever loop exits manifold room
      if (loop.roomId !== plan.manifold.roomId && !loop.usedWallFallback) {
        assert.ok((loop.doorwaySleeves?.length ?? 0) >= 2, `${label}/${loop.id}: emits red/blue doorway sleeves`);
      }

      // 3. ZERO solid-wall crossings (any wall intersection must lie inside a real 0.90m door cutout)
      if (!loop.usedWallFallback) {
        for (const seg of [...loop.supplySegments, ...loop.returnSegments]) {
          for (const w of allWalls) {
            const hit = properSegIntersect(seg.a, seg.b, w.a, w.b);
            if (!hit) continue;
            const insideDoorOpening = fp.doors.some((d) => Math.hypot(d.x - hit.x, d.z - hit.z) <= 0.48);
            assert.ok(
              insideDoorOpening,
              `${label}/${loop.id}: solid-wall penetration at (${hit.x.toFixed(3)}, ${hit.z.toFixed(3)})`,
            );
          }
        }
      }
    }
  }
});

test("6. Item #189 Preset Trunk-vs-Coil Planar Separation: 0 trunks plow across any room heating coil", () => {
  for (const fp of PRESETS) {
    const plan = heatingPlan({
      fp,
      market: "CN",
      settings: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 180, dryZonesOnly: true },
    });
    for (const lp of plan.loops) {
      const trunkSegs = [...lp.supplySegments, ...lp.returnSegments];
      for (const seg of trunkSegs) {
        for (const other of plan.loops) {
          for (const cseg of other.segments) {
            const hit = properSegIntersect(seg.a, seg.b, cseg.a, cseg.b);
            assert.equal(
              hit,
              null,
              `preset:${fp.id} trunk ${lp.id} crosses coil ${other.id} (${other.roomId}) at ${hit ? `${hit.x.toFixed(2)},${hit.z.toFixed(2)}` : ""}`,
            );
          }
        }
      }
    }
  }
});

test("7. Item #189 UFH Manifold Concealed Inside Kitchen Base Cabinet (350–500mm height, strictly inside cabinet width & depth, never exposed in living/bedroom)", () => {
  for (const fp of PRESETS) {
    const cabs = suggestCabinetsForFloorplan(fp, 2.6);
    const kb = cabs.items.find((c) => c.kind === "kitchen_base" && c.worldPos);
    assert.ok(kb?.worldPos, `preset:${fp.id} has generated kitchen_base cabinet`);

    // Test both WITH custom cabinets (Tier 1: strictly inside kitchen_base) AND WITHOUT cabinets (Tier 3: pre-aligned kitchen cabinet zone)
    const planWithCab = heatingPlan({
      fp,
      market: "CN",
      settings: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 180, dryZonesOnly: true },
      cabinets: cabs,
    });
    const m = planWithCab.manifold;
    assert.ok(m, `preset:${fp.id}: manifold exists`);
    assert.equal(m.roomId, kb.roomId, `preset:${fp.id}: manifold placed inside kitchen room`);
    assert.equal(m.enclosureKind, "kitchen_base", `preset:${fp.id}: manifold tagged as kitchen_base enclosure`);
    assert.equal(m.enclosedInCabinetId, kb.id, `preset:${fp.id}: manifold linked to kitchen_base cabinet ${kb.id}`);

    // Elevation strictly inside 350–500mm cabinet cavity (above 100mm toe-kick & below countertop/window sill)
    const mh = m.h ?? 0;
    assert.ok(mh >= 0.35 && mh <= 0.5, `preset:${fp.id}: manifold height ${mh}m in [0.35, 0.50]m`);

    // Horizontal position strictly inside the kitchen_base cabinet's lateral span & flush with cabinet back wall
    const rad = (kb.worldPos.rot * Math.PI) / 180;
    const inX = Math.sin(rad);
    const inZ = Math.cos(rad);
    const rightX = Math.cos(rad);
    const rightZ = -Math.sin(rad);
    const relX = m.at.x - kb.worldPos.x;
    const relZ = m.at.z - kb.worldPos.z;
    const lateralOff = Math.abs(relX * rightX + relZ * rightZ);
    const depthOff = relX * inX + relZ * inZ; // back wall sits around -(depth/2 + wallHalfT)
    assert.ok(
      lateralOff <= kb.widthMm / 2000 - 0.12,
      `preset:${fp.id}: manifold lateral offset ${lateralOff.toFixed(3)}m exceeds cabinet half-width ${(kb.widthMm / 2000).toFixed(3)}m`,
    );
    assert.ok(
      depthOff <= -kb.depthMm / 2000 + 0.12 && depthOff >= -kb.depthMm / 2000 - 0.18,
      `preset:${fp.id}: manifold sits on cabinet rear wall (depthOff=${depthOff.toFixed(3)}m)`,
    );

    // Every loop trunk still maintains 0 solid-wall crossings & 0 coil crossings when routed from inside kitchen_base!
    const idx = wallIndex(fp);
    const allWalls = [...idx.byRoom.values()].flat();
    for (const lp of planWithCab.loops) {
      assert.ok(lp.manifoldPort, `preset:${fp.id}/${lp.id}: manifoldPort present`);
      for (const seg of [...lp.supplySegments, ...lp.returnSegments]) {
        for (const w of allWalls) {
          const hit = properSegIntersect(seg.a, seg.b, w.a, w.b);
          if (!hit) continue;
          const insideDoor = fp.doors.some((d) => Math.hypot(d.x - hit.x, d.z - hit.z) <= 0.48);
          assert.ok(insideDoor, `preset:${fp.id}/${lp.id}: solid-wall crossing from cabinet manifold at (${hit.x.toFixed(2)},${hit.z.toFixed(2)})`);
        }
        for (const other of planWithCab.loops) {
          for (const cseg of other.segments) {
            assert.equal(
              properSegIntersect(seg.a, seg.b, cseg.a, cseg.b),
              null,
              `preset:${fp.id}/${lp.id}: trunk from cabinet manifold crosses coil ${other.id}`,
            );
          }
        }
      }
    }

    // Without cabinets placed yet: still stays in kitchen cabinet zone (NEVER naked in living/bedroom or balcony!)
    const planNoCab = heatingPlan({
      fp,
      market: "CN",
      settings: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 180, dryZonesOnly: true },
    });
    assert.ok(planNoCab.manifold, `preset:${fp.id} (no cabinets): manifold exists`);
    const hostRoom = fp.rooms.find((r) => r.id === planNoCab.manifold!.roomId);
    assert.equal(hostRoom?.kind, "kitchen", `preset:${fp.id} (no cabinets): manifold stays in kitchen cabinet zone (got ${hostRoom?.kind})`);
    assert.equal(planNoCab.manifold.enclosureKind, "kitchen_cabinet_zone");
  }
});
