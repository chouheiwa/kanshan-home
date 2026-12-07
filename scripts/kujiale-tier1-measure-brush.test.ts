// Item #168 (Kujiale Tier 1) Unit Tests:
// 1. 3D/2D Laser Distance Measure Ruler (Euclidean + ΔX/ΔZ + magnetic snap) & 4-Way Clearance (<550mm walkway alert)
// 2. Free Wall Drag / Resize + Non-Load-Bearing Shared Wall Merge & Split (Load-Bearing Safety Lock + area/tiling/paint recalc)
// 3. Single-Surface Wall & Floor Material Brush + Eyedropper + Chevron (12%) / Herringbone (10%) wastage BOM
// 4. AI tool `apply_surface_material` + `PATCH /api/designs/[id]` persistence (surfaceFinishes & wallEditFloorplan)
// Run: npx tsx --test scripts/kujiale-tier1-measure-brush.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { GET as designGET, PATCH as designPATCH } from "../src/app/api/designs/[id]/route";
import { runTool } from "../src/lib/agent/tools";
import { CATALOG } from "../src/lib/home/catalog";
import {
  ERGONOMIC_PASSAGE_MIN_MM,
  collectSnapTargets,
  computeFourWayClearance,
  computeLaserMeasurement,
  findSnapPoint,
} from "../src/lib/home/measure";
import { PRESETS } from "../src/lib/home/presets";
import * as store from "../src/lib/home/store";
import {
  BASELINE_FLOOR_WASTAGE_PCT,
  SURFACE_MATERIALS,
  applyFloorSurface,
  applyRoomAllWalls,
  applyWallSurface,
  computeSurfaceFinishBom,
  eyedropSurfaceMaterial,
  findSurfaceMaterial,
  mergeSurfaceFinishes,
  wallSurfaceKey,
} from "../src/lib/home/surfaceBrush";
import {
  extractEditableWalls,
  getRoomDimensions,
  mergeRoomsAcrossWall,
  moveEditableWall,
  setRoomDimensionMm,
  splitRoomWithWall,
  toManualImportedFloorplan,
  validateWallEditedPlan,
} from "../src/lib/home/wallEdit";
import type { Design, Placement } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

const catalogMap = new Map(CATALOG.map((it) => [it.id, it]));
const fpHdb = PRESETS.find((p) => p.id === "sg-hdb-4rm") ?? PRESETS[0];
const fpCondo = PRESETS.find((p) => p.id === "sg-condo-2br") ?? fpHdb;

test("1. Laser distance ruler computes exact Euclidean distance, mm/m formatting, ΔX/ΔZ & magnetic snap", () => {
  const line = computeLaserMeasurement({ x: 1.0, z: 0.5 }, { x: 2.8, z: 2.16 }, "test-laser-1");
  // dx = 1.8m (1800mm), dz = 1.66m (1660mm), dist = hypot(1.8, 1.66) ≈ 2.4486m -> 2449mm
  assert.equal(line.dxMm, 1800);
  assert.equal(line.dzMm, 1660);
  assert.ok(Math.abs(line.distanceMm - 2449) <= 2, `Expected ~2449mm, got ${line.distanceMm}`);
  assert.ok(line.labelPrimary.includes("mm") && line.labelPrimary.includes("m"));
  assert.ok(line.labelDelta.includes("ΔX 1,800mm") && line.labelDelta.includes("ΔZ 1,660mm"));

  // Magnetic snapping should lock to room wall corners & door edges within radius
  const targets = collectSnapTargets(fpHdb, [], catalogMap);
  assert.ok(targets.some((t) => t.kind === "wall_corner"));
  assert.ok(targets.some((t) => t.kind === "door_edge"));
  assert.ok(targets.some((t) => t.kind === "wall_mid"));

  const corner0 = fpHdb.rooms[0].polygon[0];
  const snappedCorner = findSnapPoint({ x: corner0.x + 0.08, z: corner0.z + 0.06 }, fpHdb, targets, 0.24);
  assert.equal(snappedCorner.snapped, true);
  assert.equal(snappedCorner.kind, "wall_corner");
  assert.ok(Math.abs(snappedCorner.x - corner0.x) < 0.002);
  assert.ok(Math.abs(snappedCorner.z - corner0.z) < 0.002);

  // Far from any vertex/edge stays unsnapped (center of living room)
  const livDim = getRoomDimensions(fpHdb).find((d) => d.roomId === "living")!;
  const freePt = findSnapPoint(
    { x: (livDim.minX + livDim.maxX) / 2 + 0.37, z: (livDim.minZ + livDim.maxZ) / 2 + 0.29 },
    fpHdb,
    targets,
    0.2,
  );
  assert.equal(freePt.snapped, false);
});

test("2. Auto 4-way clearance detects adjacent furniture & walls and triggers <550mm walkway alert", () => {
  const sofa = CATALOG.find((c) => c.shape === "sofa")!;
  const coffee = CATALOG.find((c) => c.category.includes("coffee") || c.shape === "table")!;
  assert.ok(sofa && coffee, "Need sofa and table catalog items");

  // Place sofa near the left wall (right gap generous, front coffee table only ~420mm away -> <550mm alert!)
  const sofaPlacement: Placement = {
    uid: "p-sofa",
    itemId: sofa.id,
    roomId: "living",
    x: 2.2,
    z: 1.0,
    rot: 0,
  };
  const coffeeZ = 1.0 + sofa.d / 2 + coffee.d / 2 + 0.42; // 420mm clearance in front of sofa
  const coffeePlacement: Placement = {
    uid: "p-coffee",
    itemId: coffee.id,
    roomId: "living",
    x: 2.2,
    z: coffeeZ,
    rot: 0,
  };

  const res = computeFourWayClearance({
    fp: fpHdb,
    placements: [sofaPlacement, coffeePlacement],
    catalog: catalogMap,
    selectedPlacement: sofaPlacement,
  });

  assert.ok(res, "4-way clearance result should be computed");
  assert.equal(res.rays.length, 4, "Must emit all 4 directional rays (front/back/left/right)");

  const frontRay = res.rays.find((r) => r.side === "front")!;
  assert.equal(frontRay.targetKind, "furniture", "Front ray must hit the adjacent coffee table");
  assert.ok(
    Math.abs(frontRay.clearanceMm - 420) <= 15,
    `Expected ~420mm clearance to coffee table, got ${frontRay.clearanceMm}mm`,
  );
  assert.equal(frontRay.isWalkwayAlert, true, "420mm < 550mm must trigger ergonomic walkway alert");
  assert.ok(frontRay.status === "warn" || frontRay.status === "danger");
  assert.equal(res.hasWalkwayAlert, true);
  assert.ok(frontRay.clearanceMm < ERGONOMIC_PASSAGE_MIN_MM);

  // Live drag position override: moving sofa back increases front clearance above 550mm -> alert clears on front ray!
  const dragged = computeFourWayClearance({
    fp: fpHdb,
    placements: [sofaPlacement, coffeePlacement],
    catalog: catalogMap,
    selectedPlacement: sofaPlacement,
    livePos: { x: 2.2, z: 0.72 },
  });
  assert.ok(dragged);
  const frontDragged = dragged.rays.find((r) => r.side === "front")!;
  assert.ok(frontDragged.clearanceMm >= 680, `Expected >=680mm after live drag, got ${frontDragged.clearanceMm}mm`);
  assert.equal(frontDragged.isWalkwayAlert, false);
  assert.equal(frontDragged.status, "ok");
});

test("3. Free wall drag/resize keeps shared rooms airtight and recalculates areas, tiling & paint", () => {
  const beforeDims = getRoomDimensions(fpHdb);
  const masterBefore = beforeDims.find((d) => d.roomId === "master")!;
  const bed2Before = beforeDims.find((d) => d.roomId === "bed2")!;
  assert.equal(masterBefore.widthMm, 4200);
  assert.equal(bed2Before.widthMm, 3200);

  // Push Master Bedroom width from 4200mm -> 4500mm (+300mm) by shifting shared wall with Bedroom 2
  const resized = setRoomDimensionMm(fpHdb, "master", "x", 4500);
  assert.equal(resized.ok, true, resized.error);
  assert.ok(resized.floorplan && resized.impact);

  const afterDims = getRoomDimensions(resized.floorplan);
  const masterAfter = afterDims.find((d) => d.roomId === "master")!;
  const bed2After = afterDims.find((d) => d.roomId === "bed2")!;
  assert.equal(masterAfter.widthMm, 4500, "Master bedroom should now be 4500mm wide");
  assert.equal(bed2After.widthMm, 2900, "Adjacent Bedroom 2 shared wall must auto-sync to 2900mm (zero gap!)");
  assert.ok(masterAfter.areaM2 > masterBefore.areaM2, "Master room area must increase");
  assert.ok(bed2After.areaM2 < bed2Before.areaM2, "Bedroom 2 area must decrease symmetrically");

  // Item #197: Exterior perimeter walls are hard-locked by the structural guard and cannot be shifted
  const walls = extractEditableWalls(fpHdb);
  const rightOuter = walls.find((w) => w.isExterior && w.moveAxis === "x" && Math.abs(w.coord - fpHdb.bounds.maxX) < 0.05);
  assert.ok(rightOuter, "Should locate right exterior wall");
  const blockedOuter = moveEditableWall(fpHdb, rightOuter.id, 0.6);
  assert.equal(blockedOuter.ok, false, "Exterior wall must be locked against shifting");
  assert.equal(blockedOuter.blocked, true, "Exterior wall shift must report blocked=true");

  // Shifting an interior non-load-bearing shared wall recalculates room areas cleanly
  const livingKitchen = walls.find((w) => w.canMerge && w.roomIds.includes("living") && w.roomIds.includes("kitchen"));
  assert.ok(livingKitchen, "Should locate interior non-load-bearing living <-> kitchen partition");
  const shiftedPart = moveEditableWall(fpHdb, livingKitchen.id, 0.4);
  assert.equal(shiftedPart.ok, true, shiftedPart.error);
  assert.ok(shiftedPart.impact!.roomDiffs.length >= 2, "Adjacent rooms must update area symmetrically");
});

test("4. Non-load-bearing wall merge produces union polygon, load-bearing wall is strictly blocked, and room split works", () => {
  // sg-condo-2br has living + balcony sharing a non-load-bearing wall at z=0
  const walls = extractEditableWalls(fpCondo);
  const livingBalconyWall = walls.find(
    (w) => w.canMerge && w.roomIds.includes("living") && w.roomIds.includes("balcony"),
  );
  assert.ok(livingBalconyWall, "Living ↔ Balcony shared wall should be non-load-bearing & mergeable");

  const merged = mergeRoomsAcrossWall(fpCondo, livingBalconyWall.id);
  assert.equal(merged.ok, true, merged.error);
  assert.ok(merged.floorplan);
  assert.equal(merged.floorplan.rooms.length, fpCondo.rooms.length - 1, "Room count drops by 1 after merge");

  const livingBefore = fpCondo.rooms.find((r) => r.id === "living")!;
  const balconyBefore = fpCondo.rooms.find((r) => r.id === "balcony")!;
  const mergedLiving = merged.floorplan.rooms.find((r) => r.id === "living")!;
  assert.ok(
    Math.abs(mergedLiving.area - (livingBefore.area + balconyBefore.area)) <= 0.3,
    `Merged area ${mergedLiving.area} should equal living (${livingBefore.area}) + balcony (${balconyBefore.area})`,
  );

  // Load-bearing / exterior wall demolition must be strictly rejected
  const exteriorWall = walls.find((w) => w.isExterior)!;
  const blockedExt = mergeRoomsAcrossWall(fpCondo, exteriorWall.id);
  assert.equal(blockedExt.ok, false);
  assert.equal(blockedExt.blocked, true, "Exterior wall must trigger Load-Bearing Safety Lock");

  // Blueprint wallClue (thick shear wall) on an interior wall must ALSO be strictly rejected
  const fpWithShear = {
    ...fpCondo,
    wallClues: [{ a: livingBalconyWall.a, b: livingBalconyWall.b, reason: "thick" as const }],
  };
  const wallsWithShear = extractEditableWalls(fpWithShear);
  const lockedShear = wallsWithShear.find((w) => w.id === livingBalconyWall.id)!;
  assert.equal(lockedShear.isLoadBearing, true);
  assert.equal(lockedShear.canMerge, false);
  const blockedShear = mergeRoomsAcrossWall(fpWithShear, lockedShear.id);
  assert.equal(blockedShear.ok, false);
  assert.equal(blockedShear.blocked, true, "Shear wall from wallClues must be blocked from merging");

  // Splitting a large living room creates two rooms + connecting door and validates cleanly
  const livingDim = getRoomDimensions(fpHdb).find((d) => d.roomId === "living")!;
  const midX = (livingDim.minX + livingDim.maxX) / 2;
  const split = splitRoomWithWall(fpHdb, "living", "x", midX, { newKind: "study", newLabel: "开放书房" });
  assert.equal(split.ok, true, split.error);
  assert.equal(split.floorplan!.rooms.length, fpHdb.rooms.length + 1);
  assert.equal(split.floorplan!.doors.length, fpHdb.doors.length + 1, "New partition wall should add connecting doorway");
  const validated = validateWallEditedPlan(toManualImportedFloorplan(split.floorplan!));
  assert.equal(validated.rooms.length, fpHdb.rooms.length + 1);
});

test("5. Single-surface Material Brush, Eyedropper & Chevron (12%) / Herringbone (10%) wastage BOM calculation", () => {
  // Verify catalog has required authentic Chinese paints, accent walls & Chevron/Herringbone floors
  assert.ok(findSurfaceMaterial("paint-nippon-coco-milk")?.brandCode === "NN0930-4");
  assert.ok(findSurfaceMaterial("paint-dulux-apricot-gray")?.brandCode === "20YY 69/088");
  assert.ok(findSurfaceMaterial("wall-fluted-oak-slats"));
  assert.equal(findSurfaceMaterial("floor-chevron-oak")?.wastagePct, 0.12);
  assert.equal(findSurfaceMaterial("floor-herringbone-warm-oak")?.wastagePct, 0.10);
  assert.ok(SURFACE_MATERIALS.length >= 20);

  // Brush single living wall with fluted oak slats, all 4 walls of master bedroom with Apricot Gray,
  // living floor with French Chevron (12% waste), and master floor with Classic Herringbone (10% waste)
  let sf = applyWallSurface(undefined, "living", 0, "wall-fluted-oak-slats");
  sf = applyRoomAllWalls(sf, fpHdb, "master", "paint-dulux-apricot-gray");
  sf = applyFloorSurface(sf, "living", "floor-chevron-oak");
  sf = applyFloorSurface(sf, "master", "floor-herringbone-warm-oak");

  assert.equal(sf.walls[wallSurfaceKey("living", 0)], "wall-fluted-oak-slats");
  assert.equal(sf.walls[wallSurfaceKey("master", 0)], "paint-dulux-apricot-gray");
  assert.equal(sf.walls[wallSurfaceKey("master", 3)], "paint-dulux-apricot-gray");
  assert.equal(sf.floors.living, "floor-chevron-oak");

  // Eyedropper must pick back the exact material from wall or floor
  assert.equal(eyedropSurfaceMaterial(sf, { kind: "wall", roomId: "living", wallIndex: 0 })?.id, "wall-fluted-oak-slats");
  assert.equal(eyedropSurfaceMaterial(sf, { kind: "floor", roomId: "living" })?.id, "floor-chevron-oak");

  // BOM must compute exact 12% & 10% wastage and extra cost premium over 5% baseline
  const bom = computeSurfaceFinishBom(fpHdb, sf, 2.6);
  assert.equal(bom.overriddenWallCount, 5); // 1 living + 4 master
  assert.equal(bom.overriddenFloorCount, 2);
  const chevronLine = bom.lines.find((l) => l.materialId === "floor-chevron-oak")!;
  const herringLine = bom.lines.find((l) => l.materialId === "floor-herringbone-warm-oak")!;
  assert.equal(chevronLine.wastagePct, 0.12);
  assert.equal(herringLine.wastagePct, 0.10);
  assert.ok(
    chevronLine.extraWastageAreaM2 > 0 && chevronLine.extraWastageCostCny > 0,
    `Chevron must report positive wastage premium over ${BASELINE_FLOOR_WASTAGE_PCT * 100}% baseline`,
  );
  assert.ok(herringLine.extraWastageCostCny > 0, "Herringbone must report positive wastage premium");
  assert.ok(bom.totalExtraFloorWastageCostCny === chevronLine.extraWastageCostCny + herringLine.extraWastageCostCny);

  // Merge validator strips invalid roomIds/materialIds cleanly
  const sanitized = mergeSurfaceFinishes(
    undefined,
    {
      walls: { "living:0": "wall-fluted-oak-slats", "ghost:0": "wall-fluted-oak-slats", "living:1": "floor-chevron-oak" },
      floors: { living: "floor-chevron-oak", master: "paint-dulux-apricot-gray" },
    },
    fpHdb,
  );
  assert.deepEqual(Object.keys(sanitized.walls), ["living:0"]);
  assert.deepEqual(Object.keys(sanitized.floors), ["living"]);
});

test("6. AI tool `apply_surface_material` handles multi-room natural language instructions", async () => {
  const design: Design = {
    id: "ai-test-168",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    floorplanId: fpHdb.id,
    placements: [],
    messages: [],
    notes: [],
  };
  const res = await runTool(
    "apply_surface_material",
    {
      operations: [
        { room_id: "living", target: "wall", material: "原木木格栅", wall_index: 0 },
        { room_id: "master", target: "wall", material: "杏子灰", wall_index: 1 },
        { room_id: "living", target: "floor", material: "暖橡木人字拼" },
      ],
    },
    { design, zhihuCalls: 0 },
  );
  assert.equal(res.ok, true, JSON.stringify(res.data));
  assert.equal(design.surfaceFinishes?.walls["living:0"], "wall-fluted-oak-slats");
  assert.equal(design.surfaceFinishes?.walls["master:1"], "paint-dulux-apricot-gray");
  assert.equal(design.surfaceFinishes?.floors.living, "floor-herringbone-warm-oak");
});

test("7. PATCH /api/designs/[id] persists both `surfaceFinishes` and `wallEditFloorplan` end-to-end", async () => {
  const { user } = createIsolatedJudgeUser();
  const cookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  const { design } = await store.createHome({
    name: "Item #168 持久化验收测试屋",
    market: "CN",
    lang: "zh-Hans",
    floorplanId: "sg-condo-2br",
    userId: user.id,
  });

  // 1) Persist single-surface finishes via PATCH
  const patchBrush = await designPATCH(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        surfaceFinishes: {
          walls: { "living:0": "wall-fluted-oak-slats", "master:0": "paint-dulux-apricot-gray" },
          floors: { living: "floor-chevron-oak" },
        },
      }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(patchBrush.status, 200);
  const brushJson = (await patchBrush.json()) as { design: Design };
  assert.equal(brushJson.design.surfaceFinishes?.walls["living:0"], "wall-fluted-oak-slats");
  assert.equal(brushJson.design.surfaceFinishes?.floors.living, "floor-chevron-oak");

  // 2) Persist free wall edit (merge living + balcony) via PATCH while preserving surfaceFinishes!
  const wall = extractEditableWalls(fpCondo).find(
    (w) => w.canMerge && w.roomIds.includes("living") && w.roomIds.includes("balcony"),
  )!;
  const merged = mergeRoomsAcrossWall(fpCondo, wall.id);
  assert.equal(merged.ok, true);
  const payload = toManualImportedFloorplan(merged.floorplan!);

  const patchWall = await designPATCH(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ wallEditFloorplan: payload }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(patchWall.status, 200);
  const wallJson = (await patchWall.json()) as { design: Design };
  assert.equal(wallJson.design.importedFloorplan?.rooms.length, fpCondo.rooms.length - 1);
  // Existing living surfaceFinishes survived wall editing intact!
  assert.equal(wallJson.design.surfaceFinishes?.floors.living, "floor-chevron-oak");

  // 3) Read back via GET to confirm SQLite persistence
  const getRes = await designGET(
    new Request(`http://localhost/api/designs/${design.id}`, { headers: { cookie } }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(getRes.status, 200);
  const loaded = (await getRes.json()) as { design: Design };
  assert.equal(loaded.design.surfaceFinishes?.walls["living:0"], "wall-fluted-oak-slats");
  assert.equal(loaded.design.surfaceFinishes?.floors.living, "floor-chevron-oak");
  assert.equal(loaded.design.importedFloorplan?.rooms.length, fpCondo.rooms.length - 1);
});
