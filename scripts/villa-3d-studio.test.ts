// Villa Stage B-1: 3D Multi-Story Renderer, Real Slab Cutouts (THREE.Shape.holes),
// Upper-Floor Glass Guardrails, Exploded Y-Offsets, Spiral/L/U/Straight 3D Staircases,
// and Architectural Gable/Terrace Roof Geometry Test Suite.
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  buildRoomFloorShape,
  clipCutoutToRoomPolygon,
  computeGuardrailSegments,
  computeLevelRenderOffsetY,
  computeRoofBounds,
  EXPLODED_GAP_M,
  getSlabCutoutPolygonsForLevel,
  GUARDRAIL_HEIGHT_M,
  isOpenAtriumGalleryEdge,
  resolveLevelViewMode,
} from "../src/components/home/OpeningsLevelsMeshes";
import {
  buildInitialVillaDesign,
  computeStairGeometry,
  createDuplexTemplate,
  resolveLevelFloorplan,
  type StairKind,
  type StairSpec,
} from "../src/lib/home/levels";
import { loadFloorplan } from "../src/lib/home/floorplan";

test("Villa Stage B-1: slab hole / void & stairwell cutout polygon clipping on JP Ikkodate, SG Townhouse & generic Duplex", () => {
  // 1. Japanese Ikkodate 3F: 1F has NO cutouts; 2F & 3F have real stairwell openings
  const jp = buildInitialVillaDesign("villa-jp-ikkodate-3f")!;
  assert.equal(getSlabCutoutPolygonsForLevel(jp.levels, 0).length, 0, "1F lowest level has no slab cutouts");

  const jp2Cutouts = getSlabCutoutPolygonsForLevel(jp.levels, 1);
  assert.ok(jp2Cutouts.length >= 1, "JP Ikkodate 2F must produce non-empty stairwell cutout");
  assert.ok(jp2Cutouts.some((c) => c.kind === "stairwell"));

  const jp2Fp = resolveLevelFloorplan(jp.floorplan, jp.levels, 1);
  const jp2StairRoom = jp2Fp.rooms.find((r) => r.kind === "stairwell")!;
  const jp2Master = jp2Fp.rooms.find((r) => r.id === "f2-master")!;
  assert.equal(
    buildRoomFloorShape(jp2StairRoom.polygon, jp2Cutouts),
    null,
    "Dedicated 2F stairwell room should be fully open (null floor slab)",
  );
  const jp2MasterShape = buildRoomFloorShape(jp2Master.polygon, jp2Cutouts);
  assert.ok(jp2MasterShape && jp2MasterShape.holeCount === 0, "Habitable 2F master bedroom stays solid");

  const jp3Cutouts = getSlabCutoutPolygonsForLevel(jp.levels, 2);
  assert.ok(jp3Cutouts.length >= 1, "JP Ikkodate 3F must produce stairwell cutout");

  // 2. SG/GBA Townhouse (B1 + 1F + 2F): B1 has 0 cutouts; 1F has stairwell from B1; 2F has BOTH atrium void AND stairwell!
  const sg = buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!;
  assert.equal(getSlabCutoutPolygonsForLevel(sg.levels, -1).length, 0, "B1 lowest floor has no cutouts");
  const sg1Cutouts = getSlabCutoutPolygonsForLevel(sg.levels, 0);
  assert.ok(sg1Cutouts.some((c) => c.kind === "stairwell"), "SG 1F above B1 must cut out B1 stairwell");

  const sg2Cutouts = getSlabCutoutPolygonsForLevel(sg.levels, 1);
  assert.ok(sg2Cutouts.some((c) => c.kind === "atrium"), "SG 2F must include double-height living atrium cutout");
  assert.ok(sg2Cutouts.some((c) => c.kind === "stairwell"), "SG 2F must include stairwell cutout");

  const sg2Fp = resolveLevelFloorplan(sg.floorplan, sg.levels, 1);
  const sg2VoidRoom = sg2Fp.rooms.find((r) => r.kind === "void")!;
  assert.equal(buildRoomFloorShape(sg2VoidRoom.polygon, sg2Cutouts), null, "2F atrium void room must be open");

  // Verify exposed atrium gallery edge omits opaque wall & generates 1.05m glass safety guardrail!
  const sg2Rails = computeGuardrailSegments(sg2Fp, sg2Cutouts);
  assert.ok(sg2Rails.length >= 1, "SG 2F atrium gallery must generate safety guardrails");
  assert.equal(GUARDRAIL_HEIGHT_M, 1.05);
  assert.ok(sg2Rails.some((r) => r.kind === "atrium" && r.length >= 2.0));

  // Gallery wall at shifted x = 3.5 - 4.0 = -0.5, z = 2.1 - 5.7 = -3.6 separates f2-void (-X) and f2-gallery (+X)
  assert.equal(
    isOpenAtriumGalleryEdge({ x: -0.5, z: -3.6 }, { x: 1, z: 0 }, sg2Fp, sg2Cutouts),
    true,
    "Atrium-to-gallery edge must open up for glass balustrade",
  );

  // 3. Generic Duplex (1F stair opens strictly INSIDE a larger 2F room) -> real THREE.Shape.holes cutout!
  const baseFlat = loadFloorplan("sg-hdb-4rm");
  const duplex = createDuplexTemplate(baseFlat, { ceilingHeightM: 2.8, stairKind: "straight" });
  const f2Cutouts = getSlabCutoutPolygonsForLevel(duplex, 1);
  assert.ok(f2Cutouts.length >= 1, "Duplex 2F must detect 1F stair cutout");

  // Explicitly test clipping a smaller interior cutout against a 6x5m room -> status === "hole" + valid THREE.ShapeGeometry!
  const bigRoom = [
    { x: 0, z: 0 },
    { x: 6, z: 0 },
    { x: 6, z: 5 },
    { x: 0, z: 5 },
  ];
  const innerCutout = [
    { x: 1.5, z: 1.0 },
    { x: 3.5, z: 1.0 },
    { x: 3.5, z: 3.2 },
    { x: 1.5, z: 3.2 },
  ];
  const clipped = clipCutoutToRoomPolygon(bigRoom, innerCutout);
  assert.equal(clipped.status, "hole");
  assert.ok(clipped.hole && clipped.hole.length >= 4);

  const builtShape = buildRoomFloorShape(bigRoom, [{ id: "test-hole", kind: "stairwell", polygon: innerCutout }]);
  assert.ok(builtShape, "Room with interior cutout must still produce a THREE.Shape");
  assert.equal(builtShape!.holeCount, 1);
  assert.equal(builtShape!.shape.holes.length, 1);
  const geom = new THREE.ShapeGeometry(builtShape!.shape);
  assert.ok(geom.attributes.position.count >= 8, "THREE.ShapeGeometry with hole must triangulate cleanly");
  geom.dispose();
});

test("Villa Stage B-1: exploded Y-offset & viewMode resolution (single vs stacked vs exploded)", () => {
  const sg = buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!;
  const jp = buildInitialVillaDesign("villa-jp-ikkodate-3f")!;

  assert.equal(EXPLODED_GAP_M, 2.0);
  assert.equal(resolveLevelViewMode({ ...sg.levels, viewMode: "single" }), "single");
  assert.equal(resolveLevelViewMode({ ...sg.levels, viewMode: "stacked" }), "stacked");
  assert.equal(resolveLevelViewMode({ ...sg.levels, viewMode: "exploded" }), "exploded");
  assert.equal(resolveLevelViewMode({ ...sg.levels, viewMode: undefined, showStacked3D: false }), "single");
  assert.equal(resolveLevelViewMode({ ...sg.levels, viewMode: undefined, showStacked3D: true }), "stacked");

  // Single mode: always 0 so active floor sits on ground plane & drag plane
  for (const idx of [-1, 0, 1]) {
    assert.equal(computeLevelRenderOffsetY(sg.levels, idx, "single"), 0);
  }

  // Stacked mode: exact elevationM
  assert.equal(computeLevelRenderOffsetY(sg.levels, -1, "stacked"), -3.0);
  assert.equal(computeLevelRenderOffsetY(sg.levels, 0, "stacked"), 0);
  assert.equal(computeLevelRenderOffsetY(sg.levels, 1, "stacked"), 3.45);

  // Exploded mode: elevationM + orderIndex * 2.0
  assert.equal(computeLevelRenderOffsetY(sg.levels, -1, "exploded"), -3.0); // orderIndex 0
  assert.equal(computeLevelRenderOffsetY(sg.levels, 0, "exploded"), 2.0); // 0 + 1 * 2.0
  assert.equal(computeLevelRenderOffsetY(sg.levels, 1, "exploded"), 7.45); // 3.45 + 2 * 2.0

  // JP Ikkodate 1F/2F/3F exploded offsets
  assert.equal(computeLevelRenderOffsetY(jp.levels, 0, "exploded"), 0);
  assert.equal(computeLevelRenderOffsetY(jp.levels, 1, "exploded"), 4.85); // 2.85 + 2.0
  assert.equal(computeLevelRenderOffsetY(jp.levels, 2, "exploded"), 9.7); // 5.7 + 4.0
});

test("Villa Stage B-1: straight, L-shaped, U-shaped & spiral staircase 3D step box validity", () => {
  const kinds: StairKind[] = ["straight", "l_shaped", "u_shaped", "spiral"];
  for (const kind of kinds) {
    const spec: StairSpec = {
      id: `test-stair-${kind}`,
      kind,
      origin: { x: 1.5, z: 1.2 },
      rotationDeg: 90,
      widthM: 0.95,
      floorToFloorM: 3.0,
      targetRiserMm: 170,
      treadDepthMm: 275,
      slabThicknessM: 0.2,
      landingDepthM: 0.95,
      turnDirection: "right",
      splitRatio: 0.5,
      innerRadiusM: 0.12,
      outerRadiusM: 1.07,
      totalSweepDeg: 360,
      hasHandrail: true,
      material: "oak_steel",
    };
    const geo = computeStairGeometry(spec, { ceilingHeightM: 2.8 });
    assert.ok(geo.boxes.length >= 20, `${kind} must emit full 3D boxes`);
    assert.ok(geo.footprintPolygon.length >= 4, `${kind} must emit valid 2D footprint`);
    assert.ok(geo.boxes.some((b) => b.kind === "tread"), `${kind} must have treads`);
    assert.ok(geo.boxes.some((b) => b.kind === "post"), `${kind} must have posts`);
    assert.ok(geo.boxes.some((b) => b.kind === "handrail"), `${kind} must have handrails`);

    if (kind === "spiral") {
      assert.ok(geo.boxes.some((b) => b.id.endsWith("-core")), "spiral must include central structural pole");
      assert.equal(geo.footprintPolygon.length, 16, "spiral footprint should be 16-gon");
    } else if (kind === "l_shaped" || kind === "u_shaped") {
      assert.ok(geo.boxes.some((b) => b.kind === "landing"), `${kind} must include landing slab`);
    }

    for (const box of geo.boxes) {
      assert.ok(Number.isFinite(box.cx) && Number.isFinite(box.cy) && Number.isFinite(box.cz), `${box.id} finite center`);
      assert.ok(box.sx > 0 && box.sy > 0 && box.sz > 0, `${box.id} positive extents`);
      assert.ok(Number.isFinite(box.rotY), `${box.id} finite rotY`);
    }
  }

  // Verify US Single-Family Villa 2F spiral stair builds cleanly
  const us = buildInitialVillaDesign("villa-us-single-family-3f")!;
  const us2f = us.levels.levels.find((l) => l.levelIndex === 1)!;
  assert.equal(us2f.stairSpec?.kind, "spiral");
  const usSpiral = computeStairGeometry(us2f.stairSpec!, { ceilingHeightM: us2f.ceilingHeightM });
  assert.equal(usSpiral.validation.passed, true);
  assert.ok(usSpiral.boxes.some((b) => b.id.endsWith("-core")));
});

test("Villa Stage B-1: roof gable & terrace geometry ridge & overhang bounds", () => {
  // 1. Japanese Ikkodate 3F Gable Roof (standing-seam metal, ridge 1.9m, overhang 0.45m)
  const jp = buildInitialVillaDesign("villa-jp-ikkodate-3f")!;
  const jpRoofStacked = computeRoofBounds(jp.floorplan, jp.levels, "stacked");
  assert.ok(jpRoofStacked, "JP Ikkodate must compute gable roof bounds");
  assert.equal(jpRoofStacked!.style, "gable");
  assert.equal(jpRoofStacked!.material, "metal_seam");
  assert.equal(jpRoofStacked!.overhangM, 0.45);
  assert.equal(jpRoofStacked!.ridgeHeightM, 1.9);
  // Overhang adds 2 * 0.45 = 0.90m to both width and depth
  assert.ok(Math.abs(jpRoofStacked!.width - (jpRoofStacked!.wallWidth + 0.9)) < 0.01);
  assert.ok(Math.abs(jpRoofStacked!.depth - (jpRoofStacked!.wallDepth + 0.9)) < 0.01);
  // Top floor 3F is at elevationM = 5.7, ceilingHeightM = 2.4 -> baseY = 8.1, ridgeY = 10.0
  assert.equal(jpRoofStacked!.baseY, 8.1);
  assert.equal(jpRoofStacked!.ridgeY, 10.0);
  // 3F enclosed rooms span 6.4m (X) x 3.2m (Z) -> ridge runs along X
  assert.equal(jpRoofStacked!.ridgeAxis, "x");

  // Exploded view shifts roof up cleanly by 2 * EXPLODED_GAP_M = +4.0m
  const jpRoofExploded = computeRoofBounds(jp.floorplan, jp.levels, "exploded")!;
  assert.equal(jpRoofExploded.baseY, 12.1);
  assert.equal(jpRoofExploded.ridgeY, 14.0);

  // 2. SG/GBA Townhouse Terrace Roof (ridgeHeightM = 0)
  const sg = buildInitialVillaDesign("villa-sg-gba-townhouse-3f")!;
  const sgRoof = computeRoofBounds(sg.floorplan, sg.levels, "stacked")!;
  assert.equal(sgRoof.style, "terrace");
  assert.equal(sgRoof.ridgeHeightM, 0);
  assert.equal(sgRoof.baseY, sgRoof.ridgeY);
  assert.equal(sgRoof.baseY, 6.45); // 2F elevation 3.45 + ceiling 3.0

  // 3. US Single-Family Detached Villa Gable Roof (slate tile, ridge 2.2m, overhang 0.5m)
  const us = buildInitialVillaDesign("villa-us-single-family-3f")!;
  const usRoof = computeRoofBounds(us.floorplan, us.levels, "stacked")!;
  assert.equal(usRoof.style, "gable");
  assert.equal(usRoof.material, "tile_slate");
  assert.equal(usRoof.overhangM, 0.5);
  assert.equal(usRoof.baseY, 8.8); // 3F elevation 6.3 + ceiling 2.5
  assert.equal(usRoof.ridgeY, 11.0);
});
