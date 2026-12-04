// First-Person Walkthrough Collision & Navigation Unit Tests
// Run: npx tsx --test scripts/walk-collision.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CEILING_STYLES } from "../src/lib/home/ceilingWall/types";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { pointInPolygon } from "../src/lib/home/layout";
import type { CatalogItem, Floorplan, Placement, Room } from "../src/lib/home/types";
import {
  DEFAULT_WALK_RADIUS_M,
  extractWalkCollisionSegments,
  findRoomAtPoint,
  getRoomInitialYaw,
  getRoomSpawnPoint,
  resolveWalkMovement,
} from "../src/lib/home/walkCollision";

function makeTwoRoomPlan(): Floorplan {
  const roomA: Room = {
    id: "living",
    kind: "living",
    name: { en: "Living", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
    polygon: [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 4 },
      { x: 0, z: 4 },
    ],
    area: 16,
  };
  const roomB: Room = {
    id: "bedroom",
    kind: "bedroom",
    name: { en: "Bedroom", "zh-Hans": "主卧", "zh-Hant": "主臥", ja: "主寝室" },
    polygon: [
      { x: 4, z: 0 },
      { x: 8, z: 0 },
      { x: 8, z: 4 },
      { x: 4, z: 4 },
    ],
    area: 16,
  };
  return {
    id: "test-two-room",
    name: { en: "Two Room", "zh-Hans": "两室测试", "zh-Hant": "兩室測試", ja: "テスト" },
    blurb: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" },
    source: "unit-test",
    rooms: [roomA, roomB],
    doors: [
      { id: "d-interior", x: 4, z: 2, rad: 0 }, // Interior door between living & bedroom
      { id: "d-exterior", x: 2, z: 0, rad: 0 }, // Exterior front door facing void (z < 0)
    ],
    bounds: { minX: 0, maxX: 8, minZ: 0, maxZ: 4 },
  };
}

test("solid wall blocks forward movement and slides smoothly along the wall", () => {
  const fp = makeTwoRoomPlan();
  const segments = extractWalkCollisionSegments(fp);

  // Move diagonally against the solid west wall (x = 0)
  const start = { x: 0.4, z: 1.0 };
  const target = { x: -1.2, z: 2.5 };
  const next = resolveWalkMovement(start, target, segments, DEFAULT_WALK_RADIUS_M);

  assert.ok(next.x >= DEFAULT_WALK_RADIUS_M - 1e-3, `Expected x >= ${DEFAULT_WALK_RADIUS_M}, got ${next.x}`);
  assert.ok(next.x < 0.5, `Expected x to slide close to wall, got ${next.x}`);
  assert.ok(next.z > 2.2, `Expected tangential slide along +z toward 2.5, got ${next.z}`);

  // Large single-frame step cannot tunnel through a solid wall section (x = 4, z = 0.6 away from door at z = 2)
  const tunnelAttempt = resolveWalkMovement({ x: 3.5, z: 0.6 }, { x: 6.5, z: 0.6 }, segments, DEFAULT_WALK_RADIUS_M);
  assert.ok(
    tunnelAttempt.x <= 4 - DEFAULT_WALK_RADIUS_M + 1e-3,
    `Player tunneled through solid wall! x=${tunnelAttempt.x}`,
  );
});

test("corner clamping prevents penetration and never locks up movement", () => {
  const fp = makeTwoRoomPlan();
  const segments = extractWalkCollisionSegments(fp);

  // Push straight into the bottom-left corner (x = 0, z = 4)
  const inCorner = resolveWalkMovement({ x: 0.5, z: 3.5 }, { x: -1.0, z: 5.5 }, segments, DEFAULT_WALK_RADIUS_M);
  assert.ok(inCorner.x >= DEFAULT_WALK_RADIUS_M - 1e-3, `Corner x clipped: ${inCorner.x}`);
  assert.ok(inCorner.z <= 4 - DEFAULT_WALK_RADIUS_M + 1e-3, `Corner z clipped: ${inCorner.z}`);

  // Immediately walk back out of the corner
  const escaped = resolveWalkMovement(inCorner, { x: 1.2, z: 2.8 }, segments, DEFAULT_WALK_RADIUS_M);
  assert.ok(escaped.x > 1.0 && escaped.z < 3.0, `Corner locked up! escaped=${JSON.stringify(escaped)}`);
});

test("interior doorway opening allows smooth walking from Room A to Room B while exterior door blocks void exit", () => {
  const fp = makeTwoRoomPlan();
  const segments = extractWalkCollisionSegments(fp);

  // Walk smoothly from Living (x = 2.5, z = 2.0) straight through interior doorway (x = 4, z = 2) into Bedroom (x = 5.5, z = 2.0)
  let pos = { x: 2.5, z: 2.0 };
  for (let i = 0; i < 30; i++) {
    pos = resolveWalkMovement(pos, { x: pos.x + 0.1, z: 2.0 }, segments, DEFAULT_WALK_RADIUS_M);
  }
  assert.ok(pos.x > 5.2, `Expected to pass freely through interior doorway to x > 5.2, stuck at x=${pos.x}`);
  assert.equal(findRoomAtPoint(pos.x, pos.z, fp.rooms)?.id, "bedroom");

  // Exterior entrance door at (x = 2, z = 0) must NOT allow walking out into empty void (z < 0)
  const extAttempt = resolveWalkMovement({ x: 2.0, z: 0.5 }, { x: 2.0, z: -1.5 }, segments, DEFAULT_WALK_RADIUS_M);
  assert.ok(
    extAttempt.z >= DEFAULT_WALK_RADIUS_M - 1e-3,
    `Player walked through exterior door into void! z=${extAttempt.z}`,
  );
});

test("real preset floorplan (sg-hdb-4rm) allows walking through every interior doorway without getting stuck", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const segments = extractWalkCollisionSegments(fp);

  let interiorDoorsTested = 0;
  for (const door of fp.doors) {
    // Probe 4 cardinal directions to find the two rooms connected by this door
    const pairs: [ { x: number; z: number }, { x: number; z: number } ][] = [
      [{ x: door.x - 0.5, z: door.z }, { x: door.x + 0.5, z: door.z }],
      [{ x: door.x, z: door.z - 0.5 }, { x: door.x, z: door.z + 0.5 }],
    ];
    for (const [pA, pB] of pairs) {
      const rA = fp.rooms.find((r) => pointInPolygon(pA, r.polygon));
      const rB = fp.rooms.find((r) => pointInPolygon(pB, r.polygon));
      if (!rA || !rB || rA.id === rB.id) continue;

      interiorDoorsTested++;
      const end = resolveWalkMovement(pA, pB, segments, DEFAULT_WALK_RADIUS_M);
      const distToTarget = Math.hypot(end.x - pB.x, end.z - pB.z);
      assert.ok(
        distToTarget < 0.12,
        `Door ${door.id} (${rA.id} -> ${rB.id}) blocked walking! reached (${end.x.toFixed(2)}, ${end.z.toFixed(2)}) vs target (${pB.x.toFixed(2)}, ${pB.z.toFixed(2)})`,
      );
      break;
    }
  }
  assert.ok(interiorDoorsTested >= 6, `Expected at least 6 interior doors tested in sg-hdb-4rm, got ${interiorDoorsTested}`);
});

test("findRoomAtPoint identifies rooms accurately and returns null outside floorplan", () => {
  const fp = makeTwoRoomPlan();
  assert.equal(findRoomAtPoint(1.5, 2.0, fp.rooms)?.id, "living");
  assert.equal(findRoomAtPoint(6.2, 2.5, fp.rooms)?.id, "bedroom");
  // Exactly on doorway threshold still resolves to an adjacent room without flickering to null
  assert.ok(findRoomAtPoint(4.0, 2.0, fp.rooms) !== null);
  // Far outside returns null
  assert.equal(findRoomAtPoint(-5.0, -5.0, fp.rooms), null);
});

test("getRoomSpawnPoint returns valid interior coordinates avoiding furniture footprints and concave voids", () => {
  const fp = makeTwoRoomPlan();
  const segments = extractWalkCollisionSegments(fp);
  const living = fp.rooms[0];

  // Place a giant sofa right over the room center (2, 2)
  const sofaItem: CatalogItem = {
    id: "sofa-big",
    category: "sofa",
    shape: "sofa",
    name: { en: "Sofa", "zh-Hans": "沙发", "zh-Hant": "沙發", ja: "ソファ" },
    styles: ["modern"],
    w: 2.2,
    d: 1.2,
    h: 0.8,
    color: "#ccc",
    material: "fabric",
    priceCny: 3000,
    factory: "test",
    city: "Foshan",
    leadDays: 7,
    cbm: 1,
    wallAligned: true,
  };
  const catalog = new Map<string, CatalogItem>([[sofaItem.id, sofaItem]]);
  const placements: Placement[] = [
    { uid: "p1", itemId: "sofa-big", roomId: "living", x: 2.0, z: 2.0, rot: 0 },
  ];

  const spawn = getRoomSpawnPoint(living, { placements, catalog, segments });
  assert.ok(pointInPolygon(spawn, living.polygon), "Spawn point must be inside room polygon");
  // Sofa spans x in [0.9, 3.1], z in [1.4, 2.6] -> spawn should avoid the sofa box
  const insideSofa = spawn.x > 0.9 && spawn.x < 3.1 && spawn.z > 1.4 && spawn.z < 2.6;
  assert.equal(insideSofa, false, `Spawn point (${spawn.x.toFixed(2)}, ${spawn.z.toFixed(2)}) landed inside sofa footprint!`);

  // Concave L-shaped room whose bounding-box center lies outside the polygon
  const lRoom: Room = {
    id: "l-room",
    kind: "living",
    name: { en: "L Room", "zh-Hans": "L型客厅", "zh-Hant": "L型客廳", ja: "L字リビング" },
    polygon: [
      { x: 0, z: 0 },
      { x: 5, z: 0 },
      { x: 5, z: 2 },
      { x: 2, z: 2 },
      { x: 2, z: 5 },
      { x: 0, z: 5 },
    ],
    area: 16,
  };
  const lSpawn = getRoomSpawnPoint(lRoom);
  assert.ok(pointInPolygon(lSpawn, lRoom.polygon), `Concave room spawn (${lSpawn.x}, ${lSpawn.z}) must stay inside polygon`);
  const yaw = getRoomInitialYaw(lRoom, lSpawn);
  assert.ok(Number.isFinite(yaw), "Initial yaw must be finite");
});

test("CeilingStyleGallery covers 100% of CEILING_STYLES and exposes required E2E test hooks", () => {
  const gallerySrc = readFileSync(new URL("../src/components/home/CeilingStyleGallery.tsx", import.meta.url), "utf8");
  for (const style of CEILING_STYLES) {
    assert.ok(gallerySrc.includes(`${style}:`), `CeilingStyleGallery missing metadata for style: ${style}`);
    assert.ok(gallerySrc.includes(`style === "${style}"`), `CeilingStyleGallery missing cross-section SVG for style: ${style}`);
  }
  assert.ok(gallerySrc.includes("ceiling-card-${st}"), "Missing ceiling-card-<style> testid");
  assert.ok(gallerySrc.includes('data-testid="ceiling-lookup-btn"'), "Missing ceiling-lookup-btn testid");

  const fpHudSrc = readFileSync(new URL("../src/components/home/FirstPersonHUD.tsx", import.meta.url), "utf8");
  assert.ok(fpHudSrc.includes('data-testid="fp-hud"'), "Missing fp-hud testid");
  assert.ok(fpHudSrc.includes('data-testid="fp-minimap"'), "Missing fp-minimap testid");

  const studioSrc = readFileSync(new URL("../src/components/home/Studio.tsx", import.meta.url), "utf8");
  assert.ok(studioSrc.includes('"view-mode-walk"'), "Missing view-mode-walk testid in Studio.tsx");
});
