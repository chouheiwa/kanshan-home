// Stage 4 unit & integration tests: Spatial Usage-Field Clearance Kernel + Local MCP JSON-RPC 2.0 Adapter.
// Run: npx tsx --test scripts/stage4-spatial-mcp.test.ts
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createMcpServer, JSONRPC_ERRORS } from "../src/lib/agent/mcp";
import { TOOL_DEFS, runTool } from "../src/lib/agent/tools";
import { createCabinetFromPreset } from "../src/lib/home/cabinet/presets";
import type { CabinetSettings } from "../src/lib/home/cabinet/types";
import { autoPlace, validate } from "../src/lib/home/layout";
import { checkRules } from "../src/lib/home/rules";
import {
  analyzeFloorplanUsage,
  buildRoomUsageField,
  makeOrientedBox,
  obbDoorSwingPenetration,
  obbInsidePolygon,
  pointToSegmentDist,
  resolveRoomDoorSwings,
  roomHasAngledWalls,
  sampleUsageFieldAt,
} from "../src/lib/home/spatial";
import * as store from "../src/lib/home/store";
import { LANGS, type Door, type Floorplan, type Placement, type Room } from "../src/lib/home/types";

const nameOf = (en: string) => ({ en, "zh-Hans": en, "zh-Hant": en, ja: en });

// ---------- 1. Angled / Non-Rectangular Room Polygon Clearance & Boundary Distance ----------

test("spatial: angled/chamfered room polygon detects angled walls, exact boundary distances & angled autoPlace", () => {
  // Pentagon / chamfered room: 4.4m x 4.0m with a 45-degree angled bay wall from (3.0, 0) to (4.4, 1.4)
  const chamfered: Room = {
    id: "bay-living",
    kind: "living",
    name: nameOf("Bay Living Room"),
    area: 16.6,
    polygon: [
      { x: 0, z: 0 },
      { x: 3.0, z: 0 },
      { x: 4.4, z: 1.4 },
      { x: 4.4, z: 4.0 },
      { x: 0, z: 4.0 },
    ],
  };
  const doors: Door[] = [{ id: "d-entry", x: 1.2, z: 4.0, rad: 0 }];
  const fp: Floorplan = {
    id: "angled-test",
    name: nameOf("Angled Flat"),
    blurb: nameOf("Test"),
    source: "unit-test",
    rooms: [chamfered],
    doors,
    bounds: { minX: 0, maxX: 4.4, minZ: 0, maxZ: 4.0 },
  };

  assert.equal(roomHasAngledWalls(chamfered.polygon), true);

  // Exact point-to-segment distance to 45-degree wall (3.0, 0) -> (4.4, 1.4): line is x - z = 3.0
  // For point (3.0, 1.0), perpendicular distance is |3.0 - 1.0 - 3.0| / sqrt(2) = 1 / sqrt(2) ≈ 0.7071m
  const exactDist = pointToSegmentDist({ x: 3.0, z: 1.0 }, { x: 3.0, z: 0 }, { x: 4.4, z: 1.4 });
  assert.ok(Math.abs(exactDist - Math.SQRT1_2) < 1e-4, `expected ~0.7071m, got ${exactDist}`);

  const field = buildRoomUsageField(chamfered, doors, [], { cellSizeM: 0.05 });
  assert.equal(field.hasAngledWalls, true);
  assert.equal(field.passed, true);

  // Point outside the chamfered triangle corner (4.1, 0.3) must be outside the polygon
  assert.equal(sampleUsageFieldAt(field, { x: 4.1, z: 0.3 }).inside, false);

  // Point inside near the angled wall (3.0, 1.0) should report wallClearanceM close to 0.707m
  const sample = sampleUsageFieldAt(field, { x: 3.0, z: 1.0 });
  assert.equal(sample.inside, true);
  assert.ok(Math.abs(sample.wallClearanceM - Math.SQRT1_2) < 0.08, `wall clearance near angled wall: ${sample.wallClearanceM}`);

  // Angled OBB rotated 315 degrees (inward normal (-0.707, +0.707)) parallel to the bay wall fits cleanly inside
  const angledObb = makeOrientedBox(3.5, 0.9, 1.0, 0.4, 315);
  assert.equal(obbInsidePolygon(angledObb, chamfered.polygon), true);

  // Room with ONLY angled walls (diamond / 45-degree rotated 4m x 4m room) can still autoPlace wall-aligned furniture!
  const diamond: Room = {
    id: "diamond",
    kind: "bedroom",
    name: nameOf("Diamond Studio"),
    area: 16,
    polygon: [
      { x: 2.83, z: 0 },
      { x: 5.66, z: 2.83 },
      { x: 2.83, z: 5.66 },
      { x: 0, z: 2.83 },
    ],
  };
  const diamondFp: Floorplan = {
    id: "diamond-fp",
    name: nameOf("Diamond"),
    blurb: nameOf("Diamond"),
    source: "unit-test",
    rooms: [diamond],
    doors: [{ id: "d1", x: 1.415, z: 4.245, rad: 0 }],
    bounds: { minX: 0, maxX: 5.66, minZ: 0, maxZ: 5.66 },
  };
  const placed = autoPlace(diamondFp, [], "p-desk", "DSK-OAK-12", "diamond");
  assert.ok(placed, "autoPlace should place wall-aligned desk against an angled wall");
  assert.equal(placed!.rot % 90 === 0, false, `expected non-orthogonal rotation on angled wall, got ${placed!.rot}`);
  assert.equal(validate(diamondFp, [], placed!).ok, true);
});

// ---------- 2. Door-Swing Collision Detection (Furniture & Custom Cabinets) ----------

test("spatial: detects door-swing collisions against furniture & floor cabinets, ignores upper wall cabinets & sliding doors", () => {
  const room: Room = {
    id: "bed1",
    kind: "bedroom",
    name: { en: "Bedroom 1", "zh-Hans": "主卧", "zh-Hant": "主人房", ja: "主寝室" },
    area: 12,
    polygon: [
      { x: 0, z: 0 },
      { x: 4.0, z: 0 },
      { x: 4.0, z: 3.0 },
      { x: 0, z: 3.0 },
    ],
  };
  const doors: Door[] = [{ id: "d-bed1", x: 1.0, z: 0, rad: 0 }];
  const fp: Floorplan = {
    id: "door-test",
    name: nameOf("Door Test"),
    blurb: nameOf("Test"),
    source: "unit-test",
    rooms: [room],
    doors,
    bounds: { minX: 0, maxX: 4.0, minZ: 0, maxZ: 3.0 },
  };

  // Place a nightstand right inside the 0.82m inward door swing arc (distance from door ~0.55m)
  const blockingPiece: Placement = { uid: "ns1", itemId: "NS-OAK", roomId: "bed1", x: 1.0, z: 0.65, rot: 0 };
  const swings = resolveRoomDoorSwings(room, doors, { fp });
  assert.equal(swings.length, 1);
  assert.equal(swings[0].swingType, "inward");
  const pen = obbDoorSwingPenetration(makeOrientedBox(1.0, 0.65, 0.45, 0.4, 0), swings[0]);
  assert.ok(pen > 0.1, `expected door swing penetration > 0.1m, got ${pen}`);

  const fieldFurn = buildRoomUsageField(room, doors, [blockingPiece], { fp });
  assert.equal(fieldFurn.passed, false);
  assert.equal(fieldFurn.doorSwingConflicts.length, 1);
  assert.equal(fieldFurn.doorSwingConflicts[0].obstacleSource, "furniture");
  for (const lang of LANGS) {
    assert.ok(fieldFurn.doorSwingConflicts[0].message[lang].length > 10, `missing ${lang} conflict message`);
  }

  // validate(..., { checkDoorSwing: true }) rejects the door-swing collision cleanly
  const checkStrict = validate(fp, [], blockingPiece, { checkDoorSwing: true });
  assert.equal(checkStrict.ok, false);

  // Now test a floor-level custom cabinet blocking the door swing vs an elevated wall cabinet (elevationM = 1.48)
  const blockingCab = createCabinetFromPreset("wardrobe_master_2400", {
    id: "cab-block",
    roomId: "bed1",
    widthMm: 1000,
    depthMm: 600,
    worldPos: { x: 1.2, z: 0.55, rot: 0 },
  });
  const elevatedWallCab = createCabinetFromPreset("kitchen_wall_2400", {
    id: "cab-upper",
    roomId: "bed1",
    widthMm: 1000,
    depthMm: 350,
    worldPos: { x: 1.0, z: 0.35, rot: 0, elevationM: 1.48 },
  });
  const fieldCab = buildRoomUsageField(room, doors, [], {
    fp,
    cabinets: { items: [blockingCab, elevatedWallCab] },
  });
  assert.equal(fieldCab.passed, false);
  assert.equal(fieldCab.doorSwingConflicts.length, 1, "only floor-level cabinet should collide with door swing");
  assert.equal(fieldCab.doorSwingConflicts[0].obstacleSource, "cabinet");
  assert.equal(fieldCab.doorSwingConflicts[0].obstacleId, "cab:cab-block");

  // Sliding door cluster (adjacent door points on same wall) has NO inward swing arc conflict
  const slidingDoors: Door[] = [
    { id: "s1", x: 1.2, z: 0, rad: 0 },
    { id: "s2", x: 2.0, z: 0, rad: 0 },
  ];
  const fieldSlide = buildRoomUsageField(room, slidingDoors, [{ uid: "ns2", itemId: "NS-OAK", roomId: "bed1", x: 1.2, z: 0.72, rot: 0 }]);
  assert.equal(fieldSlide.doorSwingConflicts.length, 0);
});

// ---------- 3. Continuous Walkable Path & 90cm Wheelchair Reachability ----------

test("spatial: 90cm wheelchair reachability passes wide corridor and fails narrow bottleneck + reaches bathroom fixtures", () => {
  // 4.2m x 3.6m bedroom with door at (0.9, 0), bed against far wall (x=3.2, z=2.5)
  const room: Room = {
    id: "master",
    kind: "bedroom",
    name: { en: "Master bedroom", "zh-Hans": "主卧", "zh-Hant": "主人房", ja: "主寝室" },
    area: 15.1,
    polygon: [
      { x: 0, z: 0 },
      { x: 4.2, z: 0 },
      { x: 4.2, z: 3.6 },
      { x: 0, z: 3.6 },
    ],
  };
  const doors: Door[] = [{ id: "d-master", x: 0.9, z: 0, rad: 0 }];

  const bed: Placement = { uid: "bed1", itemId: "BED-Q-OAK", roomId: "master", x: 3.25, z: 2.45, rot: 0 };

  // Open layout: plenty of room (> 1.2m corridor) -> passes both 60cm and 90cm wheelchair modes
  const openField = buildRoomUsageField(room, doors, [bed], { requiredClearanceM: 0.9, mobilityAid: "wheelchair" });
  assert.equal(openField.passed, true, openField.explain.map((e) => e.en).join("; "));
  assert.equal(openField.unreachableTargets.length, 0);
  assert.ok((openField.minCorridorClearanceM ?? 0) >= 0.88);
  assert.ok(openField.maxOpenDiameterM >= 1.5, "open room should satisfy 1.5m wheelchair turning diameter");

  // Create a 0.55m pinch-point corridor using a custom cabinet + wardrobe partitioning the room at z=1.5
  // Left block spans x=[0, 1.85], right block spans x=[2.40, 4.2] -> gap between them is 0.55m!
  const leftCab = createCabinetFromPreset("wardrobe_master_2400", {
    id: "div-left",
    roomId: "master",
    widthMm: 1800,
    depthMm: 600,
    worldPos: { x: 0.92, z: 1.5, rot: 0 },
  });
  const rightCab = createCabinetFromPreset("wardrobe_master_2400", {
    id: "div-right",
    roomId: "master",
    widthMm: 1800,
    depthMm: 600,
    worldPos: { x: 3.28, z: 1.5, rot: 0 },
  });
  const cabinets: CabinetSettings = { items: [leftCab, rightCab] };

  // Gap is ~0.56m: fails 90cm wheelchair mode (and even 60cm standard!)
  const blockedWheelchair = buildRoomUsageField(room, doors, [bed], {
    requiredClearanceM: 0.9,
    mobilityAid: "wheelchair",
    cabinets,
    cellSizeM: 0.05,
  });
  assert.equal(blockedWheelchair.passed, false);
  const bedTarget = blockedWheelchair.targets.find((t) => t.targetId === "bed1")!;
  assert.ok(bedTarget);
  assert.equal(bedTarget.reachable, false);
  assert.ok(bedTarget.bottleneckWidthM < 0.7, `expected bottleneck < 0.70m, got ${bedTarget.bottleneckWidthM}`);
  assert.ok(blockedWheelchair.explain.length > 0);
  for (const lang of LANGS) {
    assert.ok(blockedWheelchair.explain.some((e) => e[lang].length > 10));
  }

  // Widen gap to ~0.76m (left x=0.82 -> right edge 1.72, right x=3.38 -> left edge 2.48 => gap 0.76m):
  // Passes 60cm standard mode, FAILS 90cm wheelchair mode!
  const midCabinets: CabinetSettings = {
    items: [
      { ...leftCab, worldPos: { x: 0.82, z: 1.5, rot: 0 } },
      { ...rightCab, worldPos: { x: 3.38, z: 1.5, rot: 0 } },
    ],
  };
  const standardPass = buildRoomUsageField(room, doors, [bed], { requiredClearanceM: 0.6, cabinets: midCabinets, cellSizeM: 0.05 });
  const wheelchairFail = buildRoomUsageField(room, doors, [bed], { requiredClearanceM: 0.9, mobilityAid: "wheelchair", cabinets: midCabinets, cellSizeM: 0.05 });
  assert.equal(standardPass.targets.find((t) => t.targetId === "bed1")!.reachable, true, "76cm gap passes 60cm standard");
  assert.equal(wheelchairFail.targets.find((t) => t.targetId === "bed1")!.reachable, false, "76cm gap fails 90cm wheelchair");

  // Bathroom fixture reachability check
  const bath: Room = {
    id: "bath1",
    kind: "bathroom",
    name: { en: "Bathroom", "zh-Hans": "浴室", "zh-Hant": "浴室", ja: "浴室" },
    area: 4.0,
    polygon: [
      { x: 0, z: 0 },
      { x: 2.0, z: 0 },
      { x: 2.0, z: 2.0 },
      { x: 0, z: 2.0 },
    ],
  };
  const bathField = buildRoomUsageField(bath, [{ id: "db", x: 1.0, z: 0, rad: 0 }], [], { requiredClearanceM: 0.6 });
  assert.equal(bathField.targets.filter((t) => t.kind === "bathroom_fixture").length, 3);
  assert.equal(bathField.passed, true);
});

// ---------- 4. Integration with rules.ts & layout.ts ----------

test("integration: rules.ts checkRules & layout.ts validate detect custom cabinet overlaps, door-swing conflicts & wheelchair blocks", () => {
  const customPlan: Floorplan = {
    id: "custom-rules-fp",
    name: nameOf("Rules Test Flat"),
    blurb: nameOf("Test"),
    source: "unit-test",
    rooms: [
      {
        id: "master",
        kind: "bedroom",
        name: { en: "Master bedroom", "zh-Hans": "主卧", "zh-Hant": "主人房", ja: "主寝室" },
        area: 14,
        polygon: [
          { x: 0, z: 0 },
          { x: 4.0, z: 0 },
          { x: 4.0, z: 3.5 },
          { x: 0, z: 3.5 },
        ],
      },
    ],
    doors: [{ id: "d-m", x: 1.0, z: 0, rad: 0 }],
    bounds: { minX: 0, maxX: 4.0, minZ: 0, maxZ: 3.5 },
  };

  const cab = createCabinetFromPreset("wardrobe_master_2400", {
    id: "cab-m1",
    roomId: "master",
    widthMm: 1600,
    depthMm: 600,
    worldPos: { x: 1.1, z: 0.45, rot: 0 }, // overlaps inward door swing at (1.0, 0)
  });
  const bed: Placement = { uid: "bed-m1", itemId: "BED-Q-OAK", roomId: "master", x: 3.0, z: 2.2, rot: 0 };

  // layout.ts validate rejects placing furniture overlapping the custom cabinet (placed well clear of doorway)
  const overlappingChair: Placement = { uid: "c1", itemId: "CHR-DIN-WD", roomId: "master", x: 1.75, z: 0.65, rot: 0 };
  const val = validate(customPlan, [bed], overlappingChair, { cabinets: { items: [cab] } });
  assert.equal(val.ok, false);
  assert.match(val.reason, /custom cabinet/i);

  // rules.ts checkRules surfaces door-swing conflict in all 4 languages
  const issues = checkRules({
    market: "SG",
    placements: [bed],
    importedFloorplan: { ...customPlan, format: "dxf", wallClues: [] },
    cabinets: { items: [cab] },
    household: { members: [{ id: "m1", age: "senior", mobility: "wheelchair", roomId: "master" }] },
  });
  const doorIssue = issues.find((i) => /door swing/i.test(i.message.en));
  assert.ok(doorIssue, `expected door swing warning from checkRules, got: ${issues.map((i) => i.message.en).join(" | ")}`);
  for (const lang of LANGS) {
    assert.ok(doorIssue!.message[lang].length > 5);
  }

  // Whole-floorplan analyzeFloorplanUsage automatically switches to mobility mode from household
  const whole = analyzeFloorplanUsage(customPlan, [bed], {
    cabinets: { items: [cab] },
    household: { members: [{ id: "m1", age: "senior", mobility: "wheelchair", roomId: "master" }] },
  });
  assert.equal(whole.accessibilityMode, "mobility");
  assert.equal(whole.requiredClearanceM, 0.9);
  assert.equal(whole.doorSwingConflicts.length, 1);

  // TOOL_DEFS exposes check_spatial_clearance
  assert.ok(TOOL_DEFS.some((t) => t.function.name === "check_spatial_clearance"));
});

// ---------- 5. MCP JSON-RPC 2.0 Protocol & Deterministic Tool Execution ----------

test("mcp: initialize, ping, resources, tools/list, tools/call (materials, tiling, cabinet BOM, spatial) & error handling", async () => {
  const { design } = await store.createHome({
    name: "MCP Sandbox Flat",
    market: "SG",
    lang: "en",
    floorplanId: "sg-hdb-4rm",
  });
  const { design: otherDesign } = await store.createHome({
    name: "Other Private Flat",
    market: "SG",
    lang: "en",
    floorplanId: "sg-hdb-3rm",
  });

  const server = createMcpServer({ designId: design.id });

  // 1. initialize
  const initResp = await server.handleRequest({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2024-11-05", clientInfo: { name: "test-client", version: "1.0.0" } },
  });
  assert.ok(initResp && !initResp.error);
  const initResult = initResp.result as { protocolVersion: string; serverInfo: { name: string }; capabilities: { tools: unknown; resources: unknown } };
  assert.equal(initResult.protocolVersion, "2024-11-05");
  assert.equal(initResult.serverInfo.name, "kanshan-home");
  assert.ok(initResult.capabilities.tools && initResult.capabilities.resources);

  // 2. notifications/initialized returns null (JSON-RPC notification)
  const notifResp = await server.handleRequest({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(notifResp, null);

  // 3. ping
  const pingResp = await server.handleRequest({ jsonrpc: "2.0", id: 2, method: "ping" });
  assert.deepEqual(pingResp, { jsonrpc: "2.0", id: 2, result: {} });

  // 4. tools/list includes core deterministic tools
  const listResp = await server.handleRequest({ jsonrpc: "2.0", id: 3, method: "tools/list" });
  const tools = (listResp?.result as { tools: { name: string }[] }).tools;
  const toolNames = new Set(tools.map((t) => t.name));
  for (const requiredTool of ["estimate_materials", "auto_tiling", "auto_cabinets", "get_cabinet_bom", "check_spatial_clearance", "place_item"]) {
    assert.ok(toolNames.has(requiredTool), `MCP tools/list missing ${requiredTool}`);
  }

  // 5. tools/call: estimate_materials (read-only deterministic calculation)
  const matResp = await server.handleRequest({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "estimate_materials", arguments: { calculators: ["paint", "tile_fast"] } },
  });
  assert.ok(matResp && !matResp.error);
  const matRes = matResp.result as { isError: boolean; structuredContent: { ok: boolean; data: { calculators: unknown[] } } };
  assert.equal(matRes.isError, false);
  assert.equal(matRes.structuredContent.ok, true);
  assert.equal(matRes.structuredContent.data.calculators.length, 2);

  // 6. tools/call: auto_tiling (mutating — persists via SQLite store.updateDesign!)
  const tileResp = await server.handleRequest({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: { name: "auto_tiling", arguments: { reset: true } },
  });
  assert.ok(tileResp && !tileResp.error);
  const tileRes = tileResp.result as { isError: boolean; structuredContent: { ok: boolean; data: { totals: { total_buy_tiles: number } } } };
  assert.equal(tileRes.isError, false);
  assert.ok(tileRes.structuredContent.data.totals.total_buy_tiles > 0);

  // 7. tools/call: auto_cabinets + get_cabinet_bom (mutating + read-only roundtrip)
  const autoCabResp = await server.handleRequest({
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: { name: "auto_cabinets", arguments: { reset: true } },
  });
  assert.ok(autoCabResp && !autoCabResp.error);
  const bomResp = await server.handleRequest({
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: { name: "get_cabinet_bom", arguments: {} },
  });
  assert.ok(bomResp && !bomResp.error);
  const bomRes = bomResp.result as { isError: boolean; structuredContent: { ok: boolean; data: { total_cabinets: number; total_sheets: number } } };
  assert.equal(bomRes.isError, false);
  assert.ok(bomRes.structuredContent.data.total_cabinets >= 3);
  assert.ok(bomRes.structuredContent.data.total_sheets >= 1);

  // Verify SQLite persistence after mutating MCP calls
  const persisted = await store.loadDesign(design.id);
  assert.ok(persisted?.tiling, "auto_tiling must persist to SQLite");
  assert.ok(persisted?.cabinets?.items?.length, "auto_cabinets must persist to SQLite");

  // 8. tools/call: check_spatial_clearance
  const spResp = await server.handleRequest({
    jsonrpc: "2.0",
    id: 8,
    method: "tools/call",
    params: { name: "check_spatial_clearance", arguments: {} },
  });
  assert.ok(spResp && !spResp.error);
  const spRes = spResp.result as { isError: boolean; structuredContent: { ok: boolean; data: { rooms: unknown[] } } };
  assert.equal(spRes.isError, false);
  assert.ok(spRes.structuredContent.data.rooms.length > 0);

  // 9. resources/list & resources/read (summary + spatial)
  const rList = await server.handleRequest({ jsonrpc: "2.0", id: 9, method: "resources/list" });
  const resources = (rList?.result as { resources: { uri: string }[] }).resources;
  assert.equal(resources.length, 2);
  assert.equal(resources[0].uri, `kanshan://design/${design.id}/summary`);
  const rRead = await server.handleRequest({
    jsonrpc: "2.0",
    id: 10,
    method: "resources/read",
    params: { uri: resources[0].uri },
  });
  assert.ok(rRead && !rRead.error);
  const contents = (rRead.result as { contents: { text: string; mimeType: string }[] }).contents;
  assert.equal(contents[0].mimeType, "application/json");
  const parsedSummary = JSON.parse(contents[0].text) as { designId: string; cabinets: { totalCabinets: number } };
  assert.equal(parsedSummary.designId, design.id);
  assert.ok(parsedSummary.cabinets.totalCabinets >= 3);

  // 10. Strict scoping & error handling
  // 10a. Cross-design tool call rejected
  const crossTool = await server.handleRequest({
    jsonrpc: "2.0",
    id: 11,
    method: "tools/call",
    params: { name: "get_floorplan", arguments: { design_id: otherDesign.id } },
  });
  assert.equal(crossTool?.error?.code, JSONRPC_ERRORS.INVALID_PARAMS);

  // 10b. Cross-design resource read rejected
  const crossRes = await server.handleRequest({
    jsonrpc: "2.0",
    id: 12,
    method: "resources/read",
    params: { uri: `kanshan://design/${otherDesign.id}/summary` },
  });
  assert.equal(crossRes?.error?.code, JSONRPC_ERRORS.INVALID_PARAMS);

  // 10c. Unknown method -> -32601
  const badMethod = await server.handleRequest({ jsonrpc: "2.0", id: 13, method: "nonexistent/method" });
  assert.equal(badMethod?.error?.code, JSONRPC_ERRORS.METHOD_NOT_FOUND);

  // 10d. Unknown tool & bad arguments -> -32602
  const badTool = await server.handleRequest({ jsonrpc: "2.0", id: 14, method: "tools/call", params: { name: "drop_table" } });
  assert.equal(badTool?.error?.code, JSONRPC_ERRORS.INVALID_PARAMS);
  const badArgs = await server.handleRequest({ jsonrpc: "2.0", id: 15, method: "tools/call", params: { name: "get_floorplan", arguments: "not-an-object" } });
  assert.equal(badArgs?.error?.code, JSONRPC_ERRORS.INVALID_PARAMS);

  // 10e. Malformed JSON line -> -32700 Parse error
  const parseErrLine = await server.handleLine("{bad json");
  assert.ok(parseErrLine);
  assert.equal(JSON.parse(parseErrLine!).error.code, JSONRPC_ERRORS.PARSE_ERROR);

  // 10f. Read-only mode blocks mutating tools cleanly
  const roServer = createMcpServer({ designId: design.id, readOnly: true });
  const roBlocked = await roServer.handleRequest({
    jsonrpc: "2.0",
    id: 16,
    method: "tools/call",
    params: { name: "auto_tiling", arguments: {} },
  });
  assert.equal(roBlocked?.error?.code, JSONRPC_ERRORS.INVALID_PARAMS);

  // 10g. Domain validation failure (unknown item_id) returns isError: true without mutating DB
  const beforeCount = (await store.loadDesign(design.id))!.placements.length;
  const badItem = await server.handleRequest({
    jsonrpc: "2.0",
    id: 17,
    method: "tools/call",
    params: { name: "place_item", arguments: { item_id: "DOES-NOT-EXIST", room_id: "living" } },
  });
  assert.ok(badItem && !badItem.error);
  assert.equal((badItem.result as { isError: boolean }).isError, true);
  assert.equal((await store.loadDesign(design.id))!.placements.length, beforeCount);

  // 11. Direct runTool check_spatial_clearance smoke check
  const direct = await runTool("check_spatial_clearance", {}, { design: persisted!, zhihuCalls: 0 });
  assert.equal(direct.ok, true);
});

test("mcp stdio CLI: scripts/mcp-server.ts handles JSON-RPC over stdin/stdout against an isolated temp SQLite DB", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-mcp-test-"));
  const dbPath = path.join(tmpDir, "test.db");

  try {
    // Seed an isolated SQLite DB via a quick child or env? Wait: we are in :memory: in this process,
    // so run initialize + ping + tools/list over stdio against the fresh temp DB cleanly.
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/mcp-server.ts", "--db", dbPath, "--read-only"], {
      cwd: process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });

    const requests = [
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } }),
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }),
      JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
    ];
    child.stdin.write(`${requests.join("\n")}\n`);
    child.stdin.end();

    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    assert.equal(code, 0);

    const lines = stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { id: number; result?: Record<string, unknown>; error?: unknown });
    assert.equal(lines.length, 3, "notifications/initialized must produce no stdout response");
    assert.equal(lines[0].id, 1);
    assert.equal((lines[0].result?.serverInfo as { name: string }).name, "kanshan-home");
    assert.equal(lines[1].id, 2);
    assert.deepEqual(lines[1].result, {});
    assert.equal(lines[2].id, 3);
    const roTools = (lines[2].result?.tools as { name: string }[]).map((t) => t.name);
    assert.ok(roTools.includes("estimate_materials"));
    assert.ok(!roTools.includes("place_item"), "read-only CLI must not expose mutating tools");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
