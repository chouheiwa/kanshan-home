// Item #170 (Tier 3 Finale) Comprehensive Unit & Integration Tests:
// 1. Per-room A/B/C/D 4-way wall elevation engine (dimensions, ceiling drop/clear height, neutral finishes,
//    openings + mullions, cabinets, MEP mm heights), vector SVG, DXF parse via dxf-parser, and PDF pack export
// 2. Window free mullion division (1-5 bays, top/bottom/both transom, sash mode, glass) & 4 interior door styles
//    (solid_wood / invisible / fluted_glass_door / pocket_sliding) BOM, hardware & API PATCH persistence + 401 guard
// 3. Multi-camera bookmarks, 4 recommended presets, Catmull-Rom keyframe trajectory smoothness (t in [0, 1]),
//    and 720° room adjacency hotspots (y = 1.62m) + neutral material annotations
// 4. Strict third-party commercial brand prohibition audit across all newly added modules & generated outputs

process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import DxfParser from "dxf-parser";
import { PDFDocument } from "pdf-lib";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { PATCH as patchDesignApi } from "../src/app/api/designs/[id]/route";
import { suggestCabinetsForFloorplan } from "../src/lib/home/cabinet/presets";
import {
  autoNameCameraBookmark,
  generateDefaultTourKeyframes,
  generateRecommendedBookmarks,
  mergeCameraBookmarks,
  sampleKeyframeTrajectory,
} from "../src/lib/home/cameraPresets";
import { defaultCeilingWallSettings } from "../src/lib/home/ceilingWall/presets";
import { findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import {
  buildAllRoomElevations,
  buildRoomFourWayElevations,
  ELEVATION_DIRECTIONS,
  exportRoomElevationsDxf,
  renderWallElevationSvg,
  sanitizeNeutralLabel,
} from "../src/lib/home/elevations";
import { loadFloorplan } from "../src/lib/home/floorplan";
import {
  buildOpeningsBom,
  calculateOpening,
  computeMullionCells,
  createOpeningFromPreset,
  INTERIOR_DOOR_KINDS,
  INTERIOR_DOOR_PRESETS,
  isInteriorDoorKind,
  mergeOpeningsSettings,
} from "../src/lib/home/openings";
import { exportPlanToDxf } from "../src/lib/home/plan2d/dxfExport";
import { exportConstructionPackDxf, exportConstructionPackPdf, exportRoomElevationsPdf } from "../src/lib/home/plan2d/sheetPack";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import * as store from "../src/lib/home/store";
import { applyFloorSurface, applyWallSurface } from "../src/lib/home/surfaceBrush";
import { buildRoomMaterialAnnotations, buildTourGraph } from "../src/lib/home/tour";

const FORBIDDEN_BRAND_RE =
  /酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|立邦|多乐士|多樂士|\bNippon\b|\bDulux\b/i;

test("Item #170 Elevations: generates A/B/C/D 4-way wall elevations with ceiling clear height, openings, cabinets, MEP mm heights, valid SVG, DXF & PDF", async () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const cabinets = suggestCabinetsForFloorplan(fp, 2.75);
  const ceilingWall = defaultCeilingWallSettings(fp, 2.75);
  // Intentionally apply a legacy paint ID to verify brand-neutral sanitization on elevation output!
  let surfaceFinishes = applyWallSurface(undefined, living.id, 0, "paint-nippon-coco-milk");
  surfaceFinishes = applyWallSurface(surfaceFinishes, living.id, 1, "wall-fluted-oak-slats");
  surfaceFinishes = applyFloorSurface(surfaceFinishes, living.id, "floor-chevron-oak");

  const openings = {
    buildingFloor: 12,
    items: [
      createOpeningFromPreset("balcony_enclosure_108_lowe", {
        id: "win-liv",
        roomId: living.id,
        mullionCols: 4,
        transomRow: true,
        transomPosition: "top",
        sashMode: "tilt_turn",
        openingSashes: 2,
      }),
      createOpeningFromPreset("interior_invisible_door", {
        id: "door-inv",
        roomId: living.id,
      }),
    ],
  };

  const elecPlan = electricalPlan({
    fp,
    placements: [],
    settings: {
      smartLevel: "ready",
      waterHeater: "instant",
      kitchen: ["hob", "oven"],
      laundry: ["washer"],
      install: "concealed",
      ceilingH: 2.75,
    },
    market: "CN",
    lookup: findItem,
  });
  const plumbPlan = plumbingPlan({
    fp,
    settings: elecPlan.settings,
    market: "CN",
  });

  const livingElev = buildRoomFourWayElevations({
    fp,
    roomId: living.id,
    finishes: { wallColor: "#f6f3ee", wallpaper: "plain", floor: "oak" },
    surfaceFinishes,
    ceilingWall,
    cabinets,
    openings,
    elecPlan,
    plumbPlan,
    ceilingH: 2.75,
  });

  assert.ok(livingElev, "living room 4-way elevation must build");
  assert.equal(livingElev.ordered.length, 4);
  assert.deepEqual(
    livingElev.ordered.map((w) => w.direction),
    [...ELEVATION_DIRECTIONS],
  );

  // Verify ceiling heights, wall lengths, finishes, openings, cabinets, and MEP mm heights
  let totalOpenings = 0;
  let totalMep = 0;
  for (const w of livingElev.ordered) {
    assert.ok(w.lengthMm >= 800, `wall ${w.direction} length must be >= 800mm`);
    assert.equal(w.ceilingHeightMm, 2750);
    assert.ok(w.clearCeilingHeightMm <= w.ceilingHeightMm && w.clearCeilingHeightMm >= 2100);
    assert.ok(w.wallFinish.code.length >= 3);
    assert.equal(FORBIDDEN_BRAND_RE.test(w.wallFinish.name["zh-Hans"]), false, `Wall finish name leaked brand: ${w.wallFinish.name["zh-Hans"]}`);
    assert.equal(FORBIDDEN_BRAND_RE.test(w.wallFinish.name.en), false, `Wall finish EN leaked brand: ${w.wallFinish.name.en}`);
    totalOpenings += w.openings.length;
    totalMep += w.mepPoints.length;

    // Render SVG and verify valid markup + mm labels + zero forbidden brand names
    const svg = renderWallElevationSvg(w, { lang: "zh-Hans" });
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
    assert.ok(svg.includes(`H=${w.ceilingHeightMm}mm`));
    assert.ok(svg.includes(`W = ${w.lengthMm} mm`));
    assert.equal(FORBIDDEN_BRAND_RE.test(svg), false, "Rendered elevation SVG must contain zero third-party brands");
  }
  assert.ok(totalOpenings >= 2, "Expected at least window + door openings projected across living room walls");
  assert.ok(totalMep >= 2, "Expected wall-mounted MEP points with mm heights across living room walls");

  const allRooms = buildAllRoomElevations({
    fp,
    surfaceFinishes,
    ceilingWall,
    cabinets,
    openings,
    elecPlan,
    plumbPlan,
    ceilingH: 2.75,
  });
  assert.equal(allRooms.length, fp.rooms.length);

  // Verify standalone DXF + full plan DXF + 6-sheet pack DXF parse cleanly via dxf-parser
  const parser = new DxfParser();
  const elevDxf = exportRoomElevationsDxf(allRooms, "Tier3 Elevations");
  const parsedElev = parser.parseSync(elevDxf);
  assert.ok(parsedElev && parsedElev.entities.length > 30, "Standalone 4-way elevation DXF must parse with >30 entities");
  assert.ok(parsedElev.entities.some((e) => e.layer === "A-ELEV"));
  assert.ok(parsedElev.entities.some((e) => e.layer === "A-DIM"));
  assert.equal(FORBIDDEN_BRAND_RE.test(elevDxf), false);

  const planDxf = exportPlanToDxf(fp, { electrical: elecPlan, plumbing: plumbPlan, roomElevations: allRooms });
  const parsedPlan = parser.parseSync(planDxf);
  assert.ok(parsedPlan && parsedPlan.entities.some((e) => e.layer === "A-ELEV"));

  const packDxf = exportConstructionPackDxf({
    fp,
    openings,
    surfaceFinishes,
    ceilingWall,
    cabinets,
    electrical: elecPlan,
    plumbing: plumbPlan,
    ceilingH: 2.75,
  });
  const parsedPack = parser.parseSync(packDxf);
  assert.ok(parsedPack && parsedPack.entities.some((e) => e.layer === "A-ELEV"));

  // Verify multi-page Room 4-Way Elevation PDF + Pack PDF with elevation pages
  const elevPdf = await exportRoomElevationsPdf({
    fp,
    openings,
    surfaceFinishes,
    ceilingWall,
    cabinets,
    electrical: elecPlan,
    plumbing: plumbPlan,
    ceilingH: 2.75,
  });
  const loadedElevPdf = await PDFDocument.load(elevPdf);
  assert.equal(loadedElevPdf.getPageCount(), fp.rooms.length, "1 elevation sheet per room");

  const packWithElevPdf = await exportConstructionPackPdf({
    fp,
    openings,
    surfaceFinishes,
    ceilingWall,
    cabinets,
    electrical: elecPlan,
    plumbing: plumbPlan,
    ceilingH: 2.75,
    includeRoomElevationPages: true,
  });
  const loadedPackElev = await PDFDocument.load(packWithElevPdf);
  assert.equal(loadedPackElev.getPageCount(), 6 + fp.rooms.length);
});

test("Item #170 Openings & 4 Interior Doors: free mullion bays (1-5), top/bottom transoms, glass upgrades, 4 door styles BOM & PATCH persistence + 401 guard", async () => {
  // 1. Free window mullions (1-5 bays + top/bottom/both transom + fixed_floor_glass vs tilt_turn)
  const baseWin = createOpeningFromPreset("bedroom_soundproof_casement", {
    id: "w-1",
    widthMm: 2600,
    heightMm: 1800,
    mullionCols: 5,
    transomRow: true,
    transomPosition: "both",
    sashMode: "tilt_turn",
    openingSashes: 2,
    glass: "triple_lowe",
    frameColor: "#c5a880",
  });
  const cells5Both = computeMullionCells(baseWin);
  assert.equal(cells5Both.length, 15, "5 columns × 3 rows (top transom + main + bottom transom) = 15 cells");
  assert.equal(cells5Both.filter((c) => c.operable).length, 2);
  assert.equal(cells5Both.filter((c) => c.isTransom).length, 10);

  const fixedFloorWin = { ...baseWin, sashMode: "fixed_floor_glass" as const, transomPosition: "top" as const };
  const cellsFixed = computeMullionCells(fixedFloorWin);
  assert.equal(cellsFixed.filter((c) => c.operable).length, 0, "fixed_floor_glass mode must have 0 operable sashes");
  assert.equal(cellsFixed.length, 10, "5 columns × 2 rows (top transom + main)");

  const bdTilt = calculateOpening(baseWin, "CN");
  const bdFixed = calculateOpening(fixedFloorWin, "CN");
  assert.ok(bdTilt.openingSashSurchargeCny > 0);
  assert.equal(bdFixed.openingSashSurchargeCny, 0);
  assert.ok(bdTilt.totalCny > bdFixed.totalCny, "2 tilt-turn sashes must cost more than fixed glass");

  // 2. All 4 interior door styles (solid_wood, invisible, fluted_glass_door, pocket_sliding)
  assert.equal(INTERIOR_DOOR_KINDS.length, 4);
  assert.equal(INTERIOR_DOOR_PRESETS.length, 4);

  const doorConfigs = INTERIOR_DOOR_PRESETS.map((p, i) =>
    createOpeningFromPreset(p.id, { id: `door-${i + 1}`, roomId: "master" }),
  );
  for (const dc of doorConfigs) {
    assert.equal(isInteriorDoorKind(dc.kind), true);
  }

  const solidBd = calculateOpening(doorConfigs.find((d) => d.kind === "solid_wood")!, "CN");
  const invisBd = calculateOpening(doorConfigs.find((d) => d.kind === "invisible")!, "CN");
  const flutedBd = calculateOpening(doorConfigs.find((d) => d.kind === "fluted_glass_door")!, "CN");
  const pocketBd = calculateOpening(doorConfigs.find((d) => d.kind === "pocket_sliding")!, "CN");

  assert.ok(solidBd.hardware.some((h) => h.kind === "magnetic_lock"), "solid_wood includes magnetic_lock");
  assert.ok(solidBd.hardware.some((h) => h.kind === "door_casing"), "solid_wood includes door_casing");
  assert.ok(invisBd.hardware.some((h) => h.kind === "hydraulic_hinge"), "invisible door includes hydraulic_hinge");
  assert.ok(!invisBd.hardware.some((h) => h.kind === "door_casing"), "invisible door has NO door_casing");
  assert.ok(invisBd.totalCny > solidBd.totalCny, "invisible wall-flush craft + hydraulic hinges costs more than standard solid wood");
  assert.ok(flutedBd.totalCny > 0);
  assert.ok(pocketBd.hardware.some((h) => h.kind === "top_hanging_rail"), "pocket_sliding includes top_hanging_rail");

  const bom = buildOpeningsBom({ items: [baseWin, ...doorConfigs], buildingFloor: 12 }, "CN");
  assert.equal(bom.totalOpenings, 5);
  assert.equal(bom.totalInteriorDoors, 4);
  assert.ok(bom.interiorDoorCny > 5000);
  assert.ok(bom.windowEnclosureAreaM2 > 4.5);

  // 3. Persistence roundtrip via PATCH /api/designs/[id] + 401 unauthorized guard
  const { user: judgeUser } = createIsolatedJudgeUser();
  const session = createAuthSession(judgeUser.id);
  const { design } = await store.createHome({
    name: "Tier3 Openings Test",
    market: "CN",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: judgeUser.id,
  });

  // Unauthenticated PATCH must return 401
  const unauthRes = await patchDesignApi(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ openings: { items: doorConfigs, buildingFloor: 10 } }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(unauthRes.status, 401);

  // Authenticated PATCH saves both openings (4 interior doors + custom mullions) & cameraBookmarks
  const merged = mergeOpeningsSettings(undefined, { items: [baseWin, ...doorConfigs], buildingFloor: 12 });
  const bookmarks = generateRecommendedBookmarks(loadFloorplan("sg-hdb-4rm"), [], "zh-Hans");
  const authRes = await patchDesignApi(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: `${AUTH_COOKIE}=${session.token}` },
      body: JSON.stringify({ openings: merged, cameraBookmarks: bookmarks }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(authRes.status, 200);
  const reloaded = await store.loadDesign(design.id);
  assert.equal(reloaded?.openings?.items.length, 5);
  assert.equal(reloaded?.openings?.items[0].transomPosition, "both");
  assert.equal(reloaded?.openings?.items[0].sashMode, "tilt_turn");
  assert.equal(reloaded?.cameraBookmarks?.length, 4);
});

test("Item #170 Camera Bookmarks, Keyframe Trajectory Interpolation & 720° Room Hotspots + Material Annotations", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const presets = generateRecommendedBookmarks(fp, [], "zh-Hans");
  assert.equal(presets.length, 4, "Must generate 4 flagship camera presets");

  const auto = autoNameCameraBookmark(fp, presets[0].pos, presets[0].target, 0, "zh-Hans");
  assert.ok(auto.name.length >= 3);

  const sanitized = mergeCameraBookmarks(undefined, presets);
  assert.equal(sanitized.length, 4);

  // Keyframe trajectory interpolation continuity over t in [0, 1]
  const tourFrames = generateDefaultTourKeyframes(fp, [], "zh-Hans");
  assert.ok(tourFrames.length >= 3);

  const p0 = sampleKeyframeTrajectory(tourFrames, 0, { secPerSegment: 3 })!;
  const p1 = sampleKeyframeTrajectory(tourFrames, 1, { secPerSegment: 3 })!;
  assert.deepEqual(p0.pos, tourFrames[0].pos, "t=0 must match start keyframe exact position");
  assert.deepEqual(p1.pos, tourFrames[tourFrames.length - 1].pos, "t=1 must match end keyframe exact position");

  // Sample 41 points and assert strict continuity (no NaN, no sudden teleport jumps)
  let prev = p0;
  for (let i = 1; i <= 40; i++) {
    const cur = sampleKeyframeTrajectory(tourFrames, i / 40, { secPerSegment: 3 })!;
    assert.ok(Number.isFinite(cur.pos[0]) && Number.isFinite(cur.pos[1]) && Number.isFinite(cur.pos[2]));
    assert.ok(Number.isFinite(cur.target[0]) && Number.isFinite(cur.target[1]) && Number.isFinite(cur.target[2]));
    const stepDist = Math.hypot(cur.pos[0] - prev.pos[0], cur.pos[1] - prev.pos[1], cur.pos[2] - prev.pos[2]);
    assert.ok(stepDist < 2.2, `Trajectory jump too large at i=${i}: ${stepDist}m`);
    prev = cur;
  }

  // 720° tour graph at y=1.62m + reachability + brand-neutral material annotations
  const graph = buildTourGraph(fp);
  assert.equal(graph.allReachable, true);
  assert.equal(graph.nodes[0].eyeHeightM, 1.62);
  for (const node of graph.nodes) {
    assert.ok(node.hotspots.length >= 1, `Room ${node.roomId} must have at least 1 clickable floor hotspot`);
  }

  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  let sf = applyFloorSurface(undefined, living.id, "floor-chevron-oak");
  sf = applyWallSurface(sf, living.id, 0, "paint-dulux-apricot-gray");
  const anns = buildRoomMaterialAnnotations({
    fp,
    roomId: living.id,
    surfaceFinishes: sf,
    cabinets: suggestCabinetsForFloorplan(fp, 2.7),
  });
  assert.ok(anns.length >= 2, "Must generate floor + wall/cabinet material annotations");
  const serializedAnns = JSON.stringify(anns);
  assert.equal(FORBIDDEN_BRAND_RE.test(serializedAnns), false, `720° material annotations leaked forbidden brand: ${serializedAnns}`);
  assert.ok(serializedAnns.includes("法式鱼骨拼") && serializedAnns.includes("12%"));
});

test("Item #170 Brand Compliance Gate: zero third-party commercial brand names in all newly added Tier 3 files", () => {
  assert.equal(sanitizeNeutralLabel("立邦·可可蛋奶"), "可可蛋奶");
  assert.equal(sanitizeNeutralLabel("多乐士·杏子灰"), "杏子灰");

  const newFiles = [
    "src/lib/home/elevations.ts",
    "src/lib/home/cameraPresets.ts",
    "src/components/home/RoomElevationPanel.tsx",
    "src/components/home/ShareTourSection.tsx",
  ];
  for (const rel of newFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    // Strip the sanitizer regex lines inside elevations.ts itself (which list forbidden terms solely to remove them)
    const stripped = rel.endsWith("elevations.ts")
      ? content.replace(/export function sanitizeNeutralLabel[\s\S]*?\n\}/, "")
      : content;
    assert.equal(
      FORBIDDEN_BRAND_RE.test(stripped),
      false,
      `Forbidden commercial brand term detected in ${rel}`,
    );
  }
});
