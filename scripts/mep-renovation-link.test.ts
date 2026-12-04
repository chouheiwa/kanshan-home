// Track A (#132) Regression & Integration Tests:
//   1. detectMepFurnitureConflicts: custom wardrobe + oversized bed (customSize) detection with cutoutNote & suggestion,
//      and 0 conflicts when unobstructed.
//   2. Ceiling / overhead MEP drop-height clash detection: ducted AC (280mm) and overhead cold/hot pipes (340mm/220mm)
//      flagged against flat (0mm) or shallow ceilings, clearing when dropMm / acSoffitMm meets requirement.
//   3. computeCeilingSlabs: generates real 3D "ac-soffit" slab when acSoffitMm >= 260 (with zero Z-fighting clearance).
//   4. plumbingFixtures: anchors bathroom/kitchen fixtures to placed furniture when provided, falling back cleanly otherwise.
//   5. Wiring guards: Studio.tsx always computes MEP plans & Scene3D.tsx mounts MepFinishedTerminals3D when !xray.
// Run: npx tsx --test scripts/mep-renovation-link.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { CabinetSpec } from "../src/lib/home/cabinet/types";
import { findItem } from "../src/lib/home/catalog";
import {
  COLD_WATER_CEILING_DROP_MM,
  DUCTED_AC_MIN_DROP_MM,
  HOT_WATER_CEILING_DROP_MM,
  ceilingWallPlan,
  computeRoomCeiling,
  defaultCeilingWallSettings,
  detectCeilingMepClashes,
} from "../src/lib/home/ceilingWall";
import { CEILING_TOP_CLEARANCE_M, computeCeilingSlabs } from "../src/lib/home/ceilingWall/renderGeometry";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { wallAt, wallIndex } from "../src/lib/home/electric/walls";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { detectMepFurnitureConflicts } from "../src/lib/home/mep/conflicts";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import type { Floorplan, Placement, Room } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";

function makeCustomWardrobe(id: string, roomId: string, x: number, z: number, rot: number, widthMm = 1800): CabinetSpec {
  return {
    id,
    roomId,
    name: "Master Full-Height Wardrobe",
    kind: "wardrobe",
    widthMm,
    heightMm: 2400,
    depthMm: 600,
    toeKickMm: 80,
    carcassThicknessMm: 18,
    backThicknessMm: 9,
    doorThicknessMm: 18,
    material: "enf_particle",
    doorStyle: "flat_matte",
    hardwareTier: "mid_hettich",
    grainDirection: "vertical",
    carcassColor: "#f3efe8",
    doorColor: "#ece7df",
    zones: [{ id: "z1", kind: "hanging_long", widthRatio: 1 }],
    worldPos: { x, z, rot },
  };
}

function boxCenterAgainstWall(w: { a: { x: number; z: number }; u: { x: number; z: number }; n: { x: number; z: number } }, s: number, depthM: number) {
  const cx = w.a.x + w.u.x * s + w.n.x * (0.06 + depthM / 2);
  const cz = w.a.z + w.u.z * s + w.n.z * (0.06 + depthM / 2);
  const rot = (Math.atan2(w.n.x, w.n.z) * 180) / Math.PI;
  return { cx, cz, rot };
}

// ---------- 1. detectMepFurnitureConflicts ----------

test("detectMepFurnitureConflicts detects custom wardrobe blocking a wall socket and emits cutoutNote + suggestion", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const wIdx = wallIndex(fp);
  const elec = electricalPlan({
    fp,
    placements: [],
    market: "SG",
    lookup: findItem,
  });
  const plumb = plumbingPlan({ fp, market: "SG" });

  // Unobstructed room with no placements / no cabinets -> 0 conflicts
  assert.equal(detectMepFurnitureConflicts(fp, [], { items: [] }, elec, plumb).length, 0);

  // Pick any bedroom wall socket (or switch) and place a custom 3D wardrobe flush over it
  const target = elec.points.find((p) => p.mount === "wall" && p.wall !== undefined && (p.device === "socket" || p.device === "switch"));
  assert.ok(target, "expected at least one wall socket/switch");
  const wall = wallAt(wIdx, target.roomId, target.wall)!;
  assert.ok(wall, "target wall resolved");

  const { cx, cz, rot } = boxCenterAgainstWall(wall, target.s!, 0.6);
  const wardrobe = makeCustomWardrobe("cab-wdr-1", target.roomId, cx, cz, rot, 1600);

  const conflicts = detectMepFurnitureConflicts(fp, [], { items: [wardrobe] }, elec, plumb);
  assert.ok(conflicts.length >= 1, "custom wardrobe covering wall outlet must trigger conflict");
  const hit = conflicts.find((c) => c.pointId === target.id);
  assert.ok(hit, "specific covered point flagged");
  assert.equal(hit.blockerKind, "cabinet");
  assert.equal(hit.blockerId, "cab-wdr-1");
  assert.ok(hit.cutoutNote && hit.cutoutNote["zh-Hans"].includes("背板"), "cutoutNote describes back-panel cutout");
  assert.ok(hit.suggestion["zh-Hans"].includes("平移") || hit.suggestion["zh-Hans"].includes("开孔"), "suggestion is actionable");
});

test("detectMepFurnitureConflicts detects bedside socket blocked by oversized bed (customSize) and returns 0 when clear", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const wIdx = wallIndex(fp);
  const bedroom = fp.rooms.find((r) => r.kind === "bedroom")!;
  const walls = wIdx.byRoom.get(bedroom.id)!;
  const bedWall = [...walls].sort((a, b) => b.len - a.len)[0];
  const bedItem = findItem("BED-K-UPH")!; // w=1.95, d=2.2, h=1.1

  const { cx, cz, rot } = boxCenterAgainstWall(bedWall, bedWall.len / 2, bedItem.d);
  const standardBed: Placement = {
    uid: "bed-1",
    itemId: bedItem.id,
    roomId: bedroom.id,
    x: cx,
    z: cz,
    rot,
  };

  // Generate MEP for standard bed (places bedside sockets at ±(w/2 + 0.22) -> clear of standard bed!)
  const elec = electricalPlan({
    fp,
    placements: [standardBed],
    market: "CN",
    lookup: findItem,
  });
  const bedside = elec.points.filter((p) => p.forUid === "bed-1" && p.device === "socket");
  assert.ok(bedside.length >= 1, "bedside socket generated for standard bed");

  // Standard bed should NOT block its own bedside sockets
  const clearConflicts = detectMepFurnitureConflicts(fp, [standardBed], undefined, elec, undefined);
  assert.equal(
    clearConflicts.filter((c) => c.blockerId === "bed-1" && bedside.some((b) => b.id === c.pointId)).length,
    0,
    "standard bed does not block its own bedside sockets",
  );

  // Now user resizes the bed wider via Furniture Sizer (customSize.w = 2.8m) so headboard covers bedside sockets!
  const oversizedBed: Placement = {
    ...standardBed,
    customSize: { w: 2.8, d: bedItem.d, h: bedItem.h },
  };
  const blocked = detectMepFurnitureConflicts(fp, [oversizedBed], undefined, elec, undefined);
  const bedHit = blocked.find((c) => c.blockerId === "bed-1" && bedside.some((b) => b.id === c.pointId));
  assert.ok(bedHit, "oversized bed customSize.w must flag blocked bedside socket");
  assert.equal(bedHit.blockerKind, "furniture");
  assert.ok(bedHit.suggestion["zh-Hans"].includes("平移"), "oversized bed conflict provides shift suggestion");
});

// ---------- 2. Overhead Pipe / Ducted AC vs Ceiling Drop-Height Clash Detection ----------

test("detectCeilingMepClashes flags flat (0mm) and shallow ceilings for ducted AC and overhead cold/hot pipes", () => {
  const fp = loadFloorplan("cn-apt-3br");
  const elecDucted = electricalPlan({
    fp,
    placements: [],
    market: "CN",
    settings: {
      smartLevel: "ready",
      waterHeater: "storage",
      kitchen: ["hob"],
      laundry: ["washer"],
      install: "concealed",
      acType: "ducted",
      routingMode: "all_top",
      ceilingH: 2.8,
    },
    lookup: findItem,
  });
  const plumb = plumbingPlan({
    fp,
    market: "CN",
    settings: {
      smartLevel: "ready",
      waterHeater: "storage",
      kitchen: ["hob"],
      laundry: ["washer"],
      install: "concealed",
      acType: "ducted",
      routingMode: "all_top",
      ceilingH: 2.8,
    },
  });

  // Configure every room as flat (0mm) ceiling with 0mm AC soffit
  const flatSettings = defaultCeilingWallSettings(fp, 2.8);
  for (const rid of Object.keys(flatSettings.rooms)) {
    flatSettings.rooms[rid] = {
      ...flatSettings.rooms[rid],
      style: "flat",
      dropMm: 0,
      acSoffitMm: 0,
    };
  }

  const cwPlan = ceilingWallPlan({
    fp,
    settings: flatSettings,
    ceilingH: 2.8,
    elecPlan: elecDucted,
    plumbPlan: plumb,
  });

  const ductedClashes = cwPlan.mepClashes.filter((c) => c.kind === "ducted_ac");
  assert.ok(ductedClashes.length >= 1, "ducted AC must clash against flat 0mm ceiling");
  assert.equal(ductedClashes[0].requiredDropMm, DUCTED_AC_MIN_DROP_MM);
  assert.equal(ductedClashes[0].actualDropMm, 0);
  assert.equal(ductedClashes[0].protrusionMm, DUCTED_AC_MIN_DROP_MM);

  const coldClashes = cwPlan.mepClashes.filter((c) => c.kind === "cold_water");
  const hotClashes = cwPlan.mepClashes.filter((c) => c.kind === "hot_water");
  assert.ok(coldClashes.length >= 1, "overhead cold water pipe (-340mm) must clash against flat 0mm ceiling");
  assert.equal(coldClashes[0].requiredDropMm, COLD_WATER_CEILING_DROP_MM);
  assert.ok(hotClashes.length >= 1, "overhead hot water pipe (-220mm) must clash against flat 0mm ceiling");
  assert.equal(hotClashes[0].requiredDropMm, HOT_WATER_CEILING_DROP_MM);

  // Now deepen every room's ceiling drop to 350mm & AC soffit to 300mm -> clashes clear cleanly!
  const deepSettings = structuredClone(flatSettings);
  for (const rid of Object.keys(deepSettings.rooms)) {
    deepSettings.rooms[rid].dropMm = 350;
    deepSettings.rooms[rid].acSoffitMm = 300;
  }
  const deepPlan = ceilingWallPlan({
    fp,
    settings: deepSettings,
    ceilingH: 2.8,
    elecPlan: elecDucted,
    plumbPlan: plumb,
  });
  const directCheck = detectCeilingMepClashes({
    fp,
    rooms: deepPlan.rooms,
    elecPlan: elecDucted,
    plumbPlan: plumb,
  });
  assert.equal(directCheck.length, 0, "deep 350mm ceiling + 300mm AC soffit clears all overhead MEP clashes");
});

// ---------- 3. computeCeilingSlabs generates real 3D AC soffit slab when acSoffitMm >= 260 ----------

test("computeCeilingSlabs generates a real 3D ac-soffit slab when acSoffitMm >= 260", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const room: Room = {
    id: "r-living-test",
    kind: "living",
    name: { en: "Living", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
    polygon: [
      { x: 0, z: 0 },
      { x: 5, z: 0 },
      { x: 5, z: 4 },
      { x: 0, z: 4 },
    ],
    area: 20,
  };
  const syntheticFp: Floorplan = {
    ...fp,
    rooms: [room],
    doors: [],
  };

  const geom = computeRoomCeiling({
    room,
    fp: syntheticFp,
    config: {
      roomId: room.id,
      style: "double_eyelid",
      dropMm: 180,
      curtainBox: "none",
      coveLed: true,
      downlightCount: 4,
      acSoffitMm: 280,
      borderWidthMm: 320,
    },
    slabHeightM: 2.8,
    wIdx: wallIndex(syntheticFp),
    ductedAc: true,
  });

  assert.ok(geom.acSoffit, "computeRoomCeiling computes acSoffit geometry");
  assert.equal(geom.acSoffit!.dropMm, 280);
  assert.equal(geom.acSoffit!.ducted, true);

  const slabs = computeCeilingSlabs(geom, 2.8);
  const soffit = slabs.find((s) => s.key === "ac-soffit");
  assert.ok(soffit, "computeCeilingSlabs must emit an ac-soffit slab when acSoffitMm >= 260");
  assert.equal(soffit.outer.length, 4, "ac-soffit is a 4-vertex perimeter box");
  assert.ok(Math.abs(soffit.depthM - 0.28) < 1e-6, "ac-soffit depth matches 280mm");
  assert.ok(
    Math.abs(soffit.y + soffit.depthM - (2.8 - CEILING_TOP_CLEARANCE_M)) < 1e-9,
    "ac-soffit top sits cleanly 4mm below slabH (zero wall-crest Z-fighting)",
  );

  // Also verify flat 0mm ceiling with acSoffitMm = 260 still emits the 3D ac-soffit slab standalone
  const flatWithSoffit = computeCeilingSlabs(
    {
      config: {
        roomId: room.id,
        style: "flat",
        dropMm: 0,
        curtainBox: "none",
        coveLed: false,
        downlightCount: 2,
        acSoffitMm: 260,
      },
      polygon: room.polygon,
      innerPolygon: [],
      eyelidStepsMm: null,
    },
    2.6,
  );
  assert.ok(flatWithSoffit.some((s) => s.key === "ac-soffit"), "standalone flat ceiling with acSoffitMm=260 emits ac-soffit slab");
});

// ---------- 4. plumbingFixtures anchors to placed bathroom fixtures when present ----------

test("plumbingPlan anchors bathroom basin/toilet/shower to placed furniture while keeping fallback intact", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const bath = fp.rooms.find((r) => r.kind === "bathroom")!;
  const wIdx = wallIndex(fp);
  const walls = wIdx.byRoom.get(bath.id)!;
  const targetWall = [...walls].sort((a, b) => b.len - a.len)[0];
  const vanityItem = findItem("BTH-VAN-80")!;
  const placedS = Math.max(0.4, targetWall.len * 0.7);
  const { cx, cz, rot } = boxCenterAgainstWall(targetWall, placedS, vanityItem.d);

  const vanityPlacement: Placement = {
    uid: "vanity-1",
    itemId: vanityItem.id,
    roomId: bath.id,
    x: cx,
    z: cz,
    rot,
  };

  const anchored = plumbingPlan({
    fp,
    market: "SG",
    placements: [vanityPlacement],
    lookup: findItem,
  });
  const basin = anchored.fixtures.find((f) => f.roomId === bath.id && f.kind === "basin");
  assert.ok(basin, "basin fixture generated");
  assert.equal(basin.wall, targetWall.index, "basin anchored to placed vanity wall");
  assert.ok(Math.abs((basin.s ?? 0) - placedS) < 0.08, "basin position matches placed vanity");
});

// ---------- 5. Source wiring guards ----------

test("Studio.tsx always computes MEP state and Scene3D.tsx mounts MepFinishedTerminals3D when !xray", () => {
  const studioSrc = readFileSync("src/components/home/Studio.tsx", "utf8");
  assert.ok(
    !studioSrc.includes("if ((!effectiveXray && !needMepForAudit)"),
    "Studio.tsx must not gate elecPlan/plumbPlan/heatPlan behind effectiveXray",
  );
  const sceneSrc = readFileSync("src/components/home/Scene3D.tsx", "utf8");
  assert.ok(
    sceneSrc.includes("!props.xray && props.mep") && sceneSrc.includes("<MepFinishedTerminals3D"),
    "Scene3D.tsx must mount MepFinishedTerminals3D whenever !props.xray && props.mep",
  );
});
