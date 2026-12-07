// Item #192: Whole-library geometric invariant regression suite for custom cabinets vs furniture clearance.
// Verifies across all 30 built-in floorplan templates, 4 multi-story villa templates, demo showrooms,
// all 5 style themes, interactive drag collision, and FurnitureFitOverlay evaluation:
//   1. ZERO carcass overlaps between any furniture piece and any floor-standing custom cabinet;
//   2. ZERO cabinet door-opening clearance blockages (>=550mm hinged / >=500mm sliding) by heavy furniture;
//   3. ZERO bedroom wardrobes placed on a bed's headboard wall, and ZERO TV walls placed behind a sofa;
//   4. 100% bedroom bed completeness (no missing/displaced beds in master or secondary bedrooms).
import assert from "node:assert/strict";
import test from "node:test";
import { runTool } from "../src/lib/agent/tools";
import { CATALOG, findItem } from "../src/lib/home/catalog";
import {
  CABINET_DOOR_CLEARANCE_HINGED_M,
  CABINET_DOOR_CLEARANCE_SLIDING_M,
  cabinetBodyObb,
  cabinetDoorClearanceDepthM,
  cabinetDoorClearanceObb,
  checkFurnitureCabinetConflict,
  clearanceObbOverlaps,
  furnitureBlocksCabinetDoor,
  isFloorStandingCabinet,
  makeClearanceObb,
  sameWallOrientation,
} from "../src/lib/home/cabinet/clearance";
import {
  createCabinetFromPreset,
  placeCabinetOnBestWall,
  suggestCabinetsForFloorplan,
} from "../src/lib/home/cabinet/presets";
import type { CabinetSpec } from "../src/lib/home/cabinet/types";
import { buildConversationalDemoBundle } from "../src/lib/home/demoScript";
import { defaultElectric } from "../src/lib/home/electric/settings";
import { listFloorplans, loadFloorplan } from "../src/lib/home/floorplan";
import { evaluateFurnitureFit, getEffectivePlacementSize } from "../src/lib/home/furnitureSizing";
import { resolveMovedPlacement, validate } from "../src/lib/home/layout";
import { resolveLevelFloorplan } from "../src/lib/home/levels/multiLevel";
import { buildInitialVillaDesign, VILLA_TEMPLATES } from "../src/lib/home/levels/villaTemplates";
import { PRESETS } from "../src/lib/home/presets";
import { applyStyleTheme } from "../src/lib/home/themes/apply";
import { STYLE_THEMES } from "../src/lib/home/themes/presets";
import type { Design, Floorplan, Placement } from "../src/lib/home/types";

const catalogMap = new Map(CATALOG.map((it) => [it.id, it]));

function makeBaseDesign(fp: Floorplan): Design {
  const id = fp.id;
  const market =
    id.includes("-cn-") || id.startsWith("cn")
      ? "CN"
      : id.includes("-jp-") || id.startsWith("jp")
        ? "JP"
        : id.includes("-us-")
          ? "US"
          : id.includes("-au-")
            ? "AU"
            : id.includes("-hk-")
              ? "HK"
              : "SG";
  return {
    id: `inv-${id}`,
    homeId: `home-${id}`,
    title: `Invariant ${id}`,
    market,
    lang: "zh-Hans",
    floorplanId: id,
    finishes: { wallColor: "#efe9de", wallpaper: "plain", floor: "oak" },
    placements: [],
    messages: [],
    notes: [],
    quotes: [],
    createdAt: 1,
    updatedAt: 1,
    electric: defaultElectric(market),
  };
}

/**
 * Assert all geometric & architectural invariants on a single floorplan level:
 * - Zero furniture-vs-cabinet carcass overlap
 * - Zero blocking of any floor-standing cabinet's >=500mm/550mm front door clearance zone
 * - Zero bedroom wardrobe sharing a bed's headboard wall
 * - Zero living room TV wall sharing a sofa's back wall
 * - Every bedroom has an intact bed placement
 */
function assertCabinetFurnitureInvariants(
  label: string,
  fp: Floorplan,
  placements: Placement[],
  cabinets: CabinetSpec[],
  opts: { levelIndex?: number; requireBeds?: boolean } = {},
) {
  const levelIndex = opts.levelIndex ?? 0;
  const requireBeds = opts.requireBeds ?? true;
  const levelP = placements.filter((p) => (p.levelIndex ?? 0) === levelIndex);
  const levelC = cabinets.filter((c) => (c.levelIndex ?? 0) === levelIndex);
  const violations: string[] = [];

  if (requireBeds) {
    for (const room of fp.rooms) {
      if (room.kind !== "bedroom") continue;
      const beds = levelP.filter((p) => p.roomId === room.id && findItem(p.itemId)?.shape === "bed");
      if (beds.length === 0) {
        violations.push(`MISSING_BED in bedroom "${room.id}" (${room.area}m²)`);
      }
    }
  }

  for (const cab of levelC) {
    if (!isFloorStandingCabinet(cab) || !cab.worldPos) continue;
    const bodyObb = cabinetBodyObb(cab);
    assert.ok(bodyObb, `${label}: floor-standing cabinet ${cab.id} must have body OBB`);
    const clearDepth = cabinetDoorClearanceDepthM(cab);
    assert.ok(
      clearDepth >= CABINET_DOOR_CLEARANCE_SLIDING_M,
      `${label}: floor-standing cabinet ${cab.id} clearance must be >= 500mm`,
    );
    const doorObb = cabinetDoorClearanceObb(cab, { depthOverrideM: clearDepth });

    for (const p of levelP) {
      if (cab.roomId && p.roomId !== cab.roomId) continue;
      const it = findItem(p.itemId);
      if (!it || it.shape === "rug") continue;
      const eff = getEffectivePlacementSize(p, it);
      const pObb = makeClearanceObb(p.x, p.z, eff.w, eff.d, p.rot);

      if (clearanceObbOverlaps(bodyObb, pObb, 0.005)) {
        violations.push(
          `OVERLAP ${cab.id}(${cab.kind}@${cab.roomId}) <-> ${p.itemId}(${it.category}@${p.roomId})`,
        );
        continue;
      }
      if (doorObb && furnitureBlocksCabinetDoor(it) && clearanceObbOverlaps(doorObb, pObb, 0.01)) {
        violations.push(
          `DOOR_BLOCKED ${cab.id}(${cab.kind},${cab.doorStyle},clear=${Math.round(clearDepth * 1000)}mm@${cab.roomId} rot=${cab.worldPos.rot}) blocked by ${p.itemId}(${it.category} rot=${p.rot})`,
        );
      }
      if (cab.kind === "wardrobe" && it.shape === "bed" && sameWallOrientation(p.rot, cab.worldPos.rot, 0.7)) {
        violations.push(
          `SAME_WALL_BED_WARDROBE ${cab.id}(rot=${cab.worldPos.rot}) & ${p.itemId}(rot=${p.rot}) in ${p.roomId}`,
        );
      }
      if (cab.kind === "tv_wall" && it.shape === "sofa" && sameWallOrientation(p.rot, cab.worldPos.rot, 0.5)) {
        violations.push(
          `SAME_WALL_SOFA_TVWALL ${cab.id}(rot=${cab.worldPos.rot}) & ${p.itemId}(rot=${p.rot}) in ${p.roomId}`,
        );
      }
    }
  }

  assert.equal(
    violations.length,
    0,
    `${label} failed cabinet-furniture clearance invariants (${violations.length}):\n  - ${violations.join("\n  - ")}`,
  );
}

test("All 30 built-in floorplan templates pass zero-overlap, zero-door-block & bedroom bed invariants in BOTH generation orders", async () => {
  const fps = listFloorplans();
  assert.ok(fps.length >= 25, `Expected full built-in library (>=25 floorplans), got ${fps.length}`);

  for (const fp of fps) {
    // Order A: auto_furnish -> suggestCabinetsForFloorplan
    const ctxA = { design: makeBaseDesign(fp), zhihuCalls: 2 };
    const resA = await runTool("auto_furnish", {}, ctxA);
    assert.equal(resA.ok, true, `${fp.id} Order A auto_furnish must succeed`);
    const cabsA = suggestCabinetsForFloorplan(fp, 2.6, { placements: ctxA.design.placements });
    assertCabinetFurnitureInvariants(
      `${fp.id} [Order A: auto_furnish -> suggestCabinets]`,
      fp,
      ctxA.design.placements,
      cabsA.items,
    );

    // Order B: suggestCabinetsForFloorplan (empty) -> auto_furnish
    const ctxB = { design: makeBaseDesign(fp), zhihuCalls: 2 };
    ctxB.design.cabinets = suggestCabinetsForFloorplan(fp, 2.6, { placements: [] });
    const resB = await runTool("auto_furnish", {}, ctxB);
    assert.equal(resB.ok, true, `${fp.id} Order B auto_furnish must succeed`);
    assertCabinetFurnitureInvariants(
      `${fp.id} [Order B: suggestCabinets -> auto_furnish]`,
      fp,
      ctxB.design.placements,
      ctxB.design.cabinets.items,
    );
  }
});

test("All 7 built-in presets pass Demo Bundle (Turn 3 & post-Fengshui Turn 5) and all 5 Style Themes with zero cabinet-door blockage", async () => {
  for (const fp of PRESETS) {
    const base = makeBaseDesign(fp);
    const bundle = buildConversationalDemoBundle(fp, base);

    assertCabinetFurnitureInvariants(
      `${fp.id} [Demo Turn 3]`,
      fp,
      bundle.turn3Design.placements,
      bundle.turn3Design.cabinets?.items ?? [],
    );
    assertCabinetFurnitureInvariants(
      `${fp.id} [Demo Turn 5 post-Fengshui]`,
      fp,
      bundle.turn5Design.placements,
      bundle.turn5Design.cabinets?.items ?? [],
    );

    for (const theme of STYLE_THEMES) {
      const applied = applyStyleTheme(bundle.turn5Design, theme.id, {
        ensureCabinets: true,
        includeComparison: false,
        fp,
      });
      assertCabinetFurnitureInvariants(
        `${fp.id} [Theme: ${theme.id}]`,
        fp,
        applied.design.placements,
        applied.design.cabinets?.items ?? [],
      );
    }
  }
});

test("All 4 multi-story Villa Templates pass cabinet-furniture clearance invariants on every floor level", () => {
  assert.ok(VILLA_TEMPLATES.length >= 4);
  for (const tpl of VILLA_TEMPLATES) {
    const seed = buildInitialVillaDesign(tpl.id);
    assert.ok(seed, `buildInitialVillaDesign(${tpl.id}) must succeed`);
    for (const lvl of seed.levels.levels) {
      const lvlFp = resolveLevelFloorplan(seed.floorplan, seed.levels, lvl.levelIndex);
      assertCabinetFurnitureInvariants(
        `${tpl.id} [L${lvl.levelIndex}]`,
        lvlFp,
        seed.placements,
        seed.cabinets.items,
        { levelIndex: lvl.levelIndex },
      );
    }
  }
});

test("Wall selection hard rules: wardrobe never picks bed headboard wall, TV wall never picks sofa back wall, and wall-hung/dining-chair exemptions behave accurately", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const bed2 = fp.rooms.find((r) => r.id === "bed2")!;
  const living = fp.rooms.find((r) => r.id === "living")!;

  // Bed backed on left wall of bed2 (rot=90)
  const bedOnLeft: Placement[] = [
    { uid: "b1", itemId: "BED-Q-PINE", roomId: "bed2", x: -0.59, z: 2.21, rot: 90 },
  ];
  const wdr = placeCabinetOnBestWall(bed2, fp, {
    kind: "wardrobe",
    depthMm: 600,
    maxWidthMm: 2400,
    placements: bedOnLeft,
  });
  assert.ok(wdr, "Should find a valid wardrobe wall in bed2");
  assert.equal(
    sameWallOrientation(wdr.worldPos.rot, 90, 0.7),
    false,
    "Bedroom wardrobe must NEVER be placed on the bed's headboard wall (rot=90)",
  );

  // Sofa backed on top wall of living room (rot=0)
  const sofaOnTop: Placement[] = [
    { uid: "s1", itemId: "SOF-JP-3", roomId: "living", x: -4.15, z: -3.69, rot: 0 },
  ];
  const tvWall = placeCabinetOnBestWall(living, fp, {
    kind: "tv_wall",
    depthMm: 380,
    maxWidthMm: 3000,
    placements: sofaOnTop,
  });
  assert.ok(tvWall, "Should find a valid TV wall in living room");
  assert.equal(
    sameWallOrientation(tvWall.worldPos.rot, 0, 0.5),
    false,
    "Living room TV wall must NEVER be placed on the sofa's back wall (rot=0)",
  );
  assert.equal(tvWall.worldPos.rot, 180, "TV wall should face the sofa from the opposite wall (rot=180)");

  // Elevated kitchen_wall cabinet (>= 1.2m) must NOT report floor clearance conflict
  const upperCab = createCabinetFromPreset("kitchen_wall_2400", {
    id: "upper-1",
    roomId: "kitchen",
    worldPos: { x: 2.79, z: -3.96, rot: 0, elevationM: 1.48 },
  });
  assert.equal(isFloorStandingCabinet(upperCab), false);
  assert.equal(cabinetDoorClearanceDepthM(upperCab), 0);
  assert.equal(cabinetDoorClearanceObb(upperCab), null);

  // Light movable dining chair is exempt from cabinet door blockage, while heavy sofa/bed/desk are strictly blocked
  assert.equal(furnitureBlocksCabinetDoor(findItem("CHR-DIN-WD")!), false);
  assert.equal(furnitureBlocksCabinetDoor(findItem("BED-Q-OAK")!), true);
  assert.equal(furnitureBlocksCabinetDoor(findItem("SOF-JP-3")!), true);
  assert.equal(furnitureBlocksCabinetDoor(findItem("DSK-OAK-12")!), true);
  assert.equal(furnitureBlocksCabinetDoor(findItem("TBL-DIN-4")!), true);
});

test("Interactive drag (resolveMovedPlacement), validate(), and FurnitureFitOverlay (evaluateFurnitureFit) strictly reject blocking custom cabinet doors", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  // Place a hinged wardrobe along the top wall of master bedroom: z = 0.2 + 0.065 + 0.30 = 0.565, front face at z = 0.865
  // 550mm hinged door clearance spans z = 0.865 .. 1.415, x = -5.73 .. -3.13
  const wardrobe = createCabinetFromPreset("wardrobe_master_2400", {
    id: "cab-master-test",
    roomId: "master",
    widthMm: 2600,
    depthMm: 600,
    doorStyle: "pet_skin",
    worldPos: { x: -4.43, z: 0.565, rot: 0 },
  });
  const cabinets = { items: [wardrobe] };

  const bed: Placement = {
    uid: "bed-master",
    itemId: "BED-Q-OAK", // 1.6 x 2.1
    roomId: "master",
    x: -2.81,
    z: 2.5,
    rot: 270, // spans z = 1.70 .. 3.30 (well clear of z = 1.415)
  };

  // Clear spot passes validate(), drag, and evaluateFurnitureFit
  assert.equal(validate(fp, [], bed, { cabinets }).ok, true, "Clear bed spot should pass validate()");
  const moveOk = resolveMovedPlacement(fp, [bed], bed, -2.81, 2.4, { cabinets });
  assert.equal(moveOk.ok, true, "Dragging bed to >=550mm clear spot should succeed");

  // Blocking spot: bed center at (-4.4, 2.0) rot=0 -> headboard at z = 2.0 - 1.05 = 0.95 (only 8.5cm from wardrobe door!)
  const blockingBed: Placement = { ...bed, x: -4.4, z: 2.0, rot: 0 };
  const valBlocked = validate(fp, [], blockingBed, { cabinets });
  assert.equal(valBlocked.ok, false, "Bed blocking wardrobe doors must fail validate()");
  assert.match(valBlocked.reason, /door clearance/i);

  const dragBlocked = resolveMovedPlacement(fp, [blockingBed], { ...blockingBed, z: 2.8 }, -4.4, 2.0, { cabinets });
  assert.equal(dragBlocked.ok, false, "Dragging bed into wardrobe door-opening zone must be rejected");
  assert.match(dragBlocked.reason, /door clearance/i);

  // FurnitureFitOverlay report also detects the cabinet door blockage as a conflict
  const fitBlocked = evaluateFurnitureFit(blockingBed, catalogMap, fp.rooms, fp.doors, [blockingBed], cabinets);
  assert.equal(fitBlocked.status, "conflict", "evaluateFurnitureFit must flag cabinet door blockage as conflict");
  assert.ok(
    fitBlocked.issues.some((msg) => msg.includes("柜门开启区")),
    `Expected cabinet door clearance issue in FurnitureFitReport, got: ${JSON.stringify(fitBlocked.issues)}`,
  );

  // Shared helper checkFurnitureCabinetConflict agrees with exact clearance depth
  const conflict = checkFurnitureCabinetConflict(
    makeClearanceObb(blockingBed.x, blockingBed.z, 1.6, 2.1, blockingBed.rot),
    findItem("BED-Q-OAK")!,
    cabinets.items,
    { roomId: "master" },
  );
  assert.ok(conflict && conflict.kind === "door_clearance");
  assert.equal(conflict.clearanceM, CABINET_DOOR_CLEARANCE_HINGED_M);
});
