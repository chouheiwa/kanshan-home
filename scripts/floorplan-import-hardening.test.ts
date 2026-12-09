// Comprehensive regression suite for Phase 1 + Phase 2 + Phase 3 floorplan import hardening:
// 1. Topology connectivity & isolated floating room detection -> confidence="low"
// 2. Orphan wallClues detection & dropping (never keeping unsnapped floating structural walls)
// 3. Semantic sanity alerts (duplicate kitchen vs legitimate dual Chinese/Western kitchen, oversized bathroom)
// 4. Auto-estimated width (`estimatedWidth`) preserves printed totalAreaM2 calibration
// 5. CV Manhattan wall peak snapping + 1x VLM self-check retry + CV-VLM hybrid fusion fallback
// 6. Same-image SHA-256 deterministic cache + forceRefresh bypass + engine=cv override
// 7. Coupled shared-wall edge dragging (`dragRoomEdgeCoupled`) + correction room helpers
// 8. Persisted floorplan source underlay image storage & auth-protected streaming API
// 9. Recognition Correction Mode vs standard Load-Bearing Safety Lock strict isolation
// 10. LightingRig 2D top-down shadow suppression & centered directional light target

import assert from "node:assert/strict";
import fs from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";
process.env.FLOORPLAN_VISION_BASE_URL = "";
process.env.FLOORPLAN_VISION_MODEL = "";
const TEST_UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-fp-hardening-"));
process.env.KANSHAN_UPLOADS_DIR = TEST_UPLOADS_DIR;

import { AUTH_COOKIE, createAuthSession, registerUser } from "../src/lib/auth";
import { resolvePublicAssetUrl } from "../src/lib/home/assetUrl";
import { evaluateFloorplanQuality, resolveAdjacencyGapTolM } from "../src/lib/home/importPlan";
import { analyzeRasterStructure, snapAdjacentRoomWallsToCenterline } from "../src/lib/home/rasterPlan";
import { clearPlanRecognitionCache, readUploadedPlan } from "../src/lib/home/readPlan";
import {
  buildSheetRecognitionQuery,
  dataUrlToBlob,
  encodeCanvasForFloorplanUpload,
} from "../src/lib/home/takeoff/pdfIngest";
import {
  extractVisionJsonText,
  fuseCvGeometryWithVlmLabels,
  prepareImageForVision,
  resolveFloorplanVisionMaxTokens,
  resolveFloorplanVisionReasoningEffort,
  stitchVisionFloorplan,
} from "../src/lib/home/visionPlan";
import {
  addCorrectionRoom,
  changeCorrectionRoomKind,
  deleteCorrectionRoom,
  dragRoomEdgeCoupled,
  extractEditableWalls,
  mergeRoomsAcrossWall,
  moveEditableWall,
  renameCorrectionRoom,
  toManualImportedFloorplan,
} from "../src/lib/home/wallEdit";
import { resolveDirectionalLightingConfig } from "../src/components/home/LightingRig";
import { POST as postFloorplanImport } from "../src/app/api/floorplan/import/route";
import { POST as postHomes } from "../src/app/api/homes/route";
import { PATCH as patchDesign } from "../src/app/api/designs/[id]/route";
import { GET as getFloorplanImage } from "../src/app/api/designs/[id]/floorplan-image/route";

test.after(() => {
  fs.rmSync(TEST_UPLOADS_DIR, { recursive: true, force: true });
});

const CLEAN_4ROOM_SVG = Buffer.from(`
<svg width="860" height="620" xmlns="http://www.w3.org/2000/svg">
  <rect width="860" height="620" fill="#ffffff"/>
  <text x="430" y="42" font-size="22" fill="#444" text-anchor="middle">标准四房户型 · 建面约100㎡</text>
  <rect x="110" y="90" width="320" height="220" fill="#f5ead8"/>
  <rect x="430" y="90" width="310" height="220" fill="#e6eef5"/>
  <rect x="110" y="310" width="320" height="230" fill="#efe2cd"/>
  <rect x="430" y="310" width="310" height="230" fill="#e9f2e9"/>
  <g stroke="#111111" stroke-width="14" stroke-linecap="square" fill="none">
    <path d="M110 90 H740 V540 H110 Z"/>
    <path d="M430 90 V165 M430 235 V380 M430 450 V540"/>
    <path d="M110 310 H230 M300 310 H555 M625 310 H740"/>
  </g>
</svg>
`);

function makeOwnerCookie(username: string) {
  const reg = registerUser(username, "pass1234", "Hardening Test Owner");
  assert.ok(reg.ok, `registerUser(${username}) failed`);
  return `${AUTH_COOKIE}=${createAuthSession(reg.user.id).token}`;
}

test("Phase 1: Production Run-2 failure (floating 卧室C, duplicate 厨房, oversized 卫生间A, orphan wallClues) downgrades confidence to low and drops unsnapped clues", () => {
  // Reproduces exact topology of production Run 2 (f5356206fa340fcd2bdd)
  const brokenVlm = {
    rooms: [
      { kind: "bathroom", label: "卫生间", bbox: [200, 150, 350, 330] as [number, number, number, number] },
      { kind: "kitchen", label: "厨房", bbox: [350, 150, 560, 330] as [number, number, number, number] },
      { kind: "kitchen", label: "厨房", bbox: [560, 150, 780, 360] as [number, number, number, number] },
      { kind: "living", label: "客厅", bbox: [350, 330, 660, 580] as [number, number, number, number] },
      { kind: "bathroom", label: "卫生间A", bbox: [660, 360, 860, 580] as [number, number, number, number] },
      { kind: "bedroom", label: "卧室A", bbox: [660, 580, 860, 860] as [number, number, number, number] },
      // Detached floating island room in bottom-left with large gap to living & bathroom!
      { kind: "bedroom", label: "卧室C", bbox: [200, 680, 350, 920] as [number, number, number, number] },
    ],
    wallClues: [
      // Valid structural clue sitting on top wall of 卫生间
      { a: { x: 200, z: 150 }, b: { x: 350, z: 150 }, reason: "solid_fill" },
      // Two orphan structural clues floating in the missing-room voids!
      { a: { x: 370, z: 890 }, b: { x: 610, z: 910 }, reason: "solid_fill" },
      { a: { x: 270, z: 540 }, b: { x: 295, z: 650 }, reason: "solid_fill" },
    ],
  };

  const plan = stitchVisionFloorplan(brokenVlm, {
    aspect: 0.75,
    fallbackWidthMetres: 11.5,
    explicitWidthMetres: 11.5,
    format: "jpg",
    model: "test-vlm",
  });

  assert.equal(plan.recognition?.confidence, "low", "Disconnected island + orphan clues must force confidence=low");
  assert.equal(plan.recognition?.connectedComponents, 2, "Must detect 2 disconnected components");
  assert.equal(plan.recognition?.isolatedRoomIds?.length, 1, "Must flag floating 卧室C as isolated");
  assert.equal(plan.recognition?.orphanWallCluesCount, 2, "Must count 2 unsnapped orphan wall clues");
  // Unsnapped floating wall clues must be stripped from final wallClues
  assert.equal(plan.wallClues.length, 1, "Only the snapped structural clue on a real room wall should survive");

  const codes = new Set((plan.recognition?.issues ?? []).map((i) => i.code));
  assert.ok(codes.has("isolated_room"), "Should emit isolated_room issue");
  assert.ok(codes.has("orphan_wall_clues"), "Should emit orphan_wall_clues issue");
  assert.ok(codes.has("duplicate_kitchen"), "Should emit duplicate_kitchen issue");
  assert.ok(codes.has("low_bbox_fill"), "Should emit low_bbox_fill issue");
});

test("Phase 1: Legitimate dual Chinese/Western kitchens (中厨 + 西厨) do NOT trigger false duplicate_kitchen warning", () => {
  const dualKitchenPlan = stitchVisionFloorplan(
    {
      rooms: [
        { kind: "living", label: "客厅", bbox: [100, 100, 600, 500] },
        { kind: "kitchen", label: "中厨", bbox: [600, 100, 900, 300] },
        { kind: "kitchen", label: "西厨", bbox: [600, 300, 900, 500] },
        { kind: "bedroom", label: "主卧", bbox: [100, 500, 500, 850] },
        { kind: "bedroom", label: "次卧", bbox: [500, 500, 900, 850] },
      ],
    },
    { aspect: 0.85, fallbackWidthMetres: 11, format: "jpg" },
  );

  assert.equal(dualKitchenPlan.recognition?.confidence, "high");
  assert.equal(dualKitchenPlan.recognition?.connectedComponents, 1);
  assert.equal(
    Boolean(dualKitchenPlan.recognition?.issues?.some((i) => i.code === "duplicate_kitchen")),
    false,
    "Explicit 中厨/西厨 must not raise duplicate_kitchen warning",
  );
});

test("Phase 1: Auto-estimated width (estimatedWidth) does NOT override printed totalAreaM2 calibration, while explicit width does", async () => {
  clearPlanRecognitionCache();
  const server = createServer(async (req, res) => {
    for await (const _chunk of req) {
      // drain
    }
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                envelope: [120, 120, 880, 880],
                totalAreaM2: 100,
                areaKind: "net",
                rooms: [
                  { kind: "living", label: "客厅", bbox: [120, 120, 500, 500] },
                  { kind: "kitchen", label: "厨房", bbox: [500, 120, 880, 500] },
                  { kind: "bedroom", label: "主卧", bbox: [120, 500, 500, 880] },
                  { kind: "bedroom", label: "次卧", bbox: [500, 500, 880, 880] },
                ],
                doors: [{ x: 500, z: 300 }, { x: 300, z: 500 }],
              }),
            },
          },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const jpg = await sharp(CLEAN_4ROOM_SVG).jpeg({ quality: 86 }).toBuffer();

  const prevBase = process.env.FLOORPLAN_VISION_BASE_URL;
  const prevModel = process.env.FLOORPLAN_VISION_MODEL;
  const prevKey = process.env.FLOORPLAN_VISION_API_KEY;
  process.env.FLOORPLAN_VISION_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.FLOORPLAN_VISION_MODEL = "mock-vlm-scale";
  process.env.FLOORPLAN_VISION_API_KEY = "test-key";

  try {
    // 1. Auto-estimated width=15m should NOT override printed totalAreaM2=100m² (net)
    const autoPlan = await readUploadedPlan(jpg, "jpg", undefined, undefined, {
      estimatedWidthMetres: 15,
    });
    const autoTotal = autoPlan.rooms.reduce((s, r) => s + r.area, 0);
    assert.ok(
      Math.abs(autoTotal - 100) < 3,
      `estimatedWidth must let printed 100m² net calibrate area, got ${autoTotal}`,
    );

    // 2. Explicit width=15m MUST take top priority over printed totalAreaM2
    const explicitPlan = await readUploadedPlan(jpg, "jpg", 15, undefined, { forceRefresh: true });
    const explicitWidth = explicitPlan.bounds.maxX - explicitPlan.bounds.minX;
    assert.ok(
      Math.abs(explicitWidth - 15) < 0.05,
      `Explicit width=15m must stay 15m, got ${explicitWidth}`,
    );
  } finally {
    server.close();
    clearPlanRecognitionCache();
    if (prevBase === undefined) delete process.env.FLOORPLAN_VISION_BASE_URL;
    else process.env.FLOORPLAN_VISION_BASE_URL = prevBase;
    if (prevModel === undefined) delete process.env.FLOORPLAN_VISION_MODEL;
    else process.env.FLOORPLAN_VISION_MODEL = prevModel;
    if (prevKey === undefined) delete process.env.FLOORPLAN_VISION_API_KEY;
    else process.env.FLOORPLAN_VISION_API_KEY = prevKey;
  }
});

test("Phase 2: Manhattan CV wall peak snapping aligns drifted VLM coordinates onto exact CV wall peaks", () => {
  const plan = stitchVisionFloorplan(
    {
      rooms: [
        // Drifted by ~18 units from true CV wall peaks at x=100, 500, 900 and z=100, 500, 900
        { kind: "living", label: "客厅", bbox: [115, 112, 486, 514] },
        { kind: "kitchen", label: "厨房", bbox: [516, 108, 888, 492] },
        { kind: "bedroom", label: "主卧", bbox: [109, 515, 492, 885] },
        { kind: "bedroom", label: "次卧", bbox: [512, 509, 892, 890] },
      ],
    },
    {
      aspect: 1,
      fallbackWidthMetres: 10,
      explicitWidthMetres: 10,
      format: "jpg",
      cvWallPeaks: { xs: [100, 500, 900], zs: [100, 500, 900] },
    },
  );

  assert.equal(plan.recognition?.confidence, "high");
  assert.equal(plan.recognition?.connectedComponents, 1);
  // All 4 rooms should snap to exact 5m × 5m = 25m² quadrants
  for (const r of plan.rooms) {
    assert.ok(Math.abs(r.area - 25) < 0.5, `Room ${r.name["zh-Hans"]} should snap to ~25m², got ${r.area}`);
  }
});

test("Phase 2: Self-check retry rescues broken VLM pass, and CV-VLM hybrid fusion rescues persistent floating islands + SHA-256 cache & forceRefresh", async () => {
  clearPlanRecognitionCache();
  let callCount = 0;
  let scenario: "retry_fixes" | "always_broken" = "retry_fixes";
  let sawCorrectionPrompt = false;
  let sawDefaultReasoningMedium = false;
  let sawDefaultMaxTokens24k = false;
  let sawUnsafeSampling = false;

  const brokenPayload = {
    totalAreaM2: 100,
    areaKind: "net",
    rooms: [
      { kind: "living", label: "客厅", bbox: [120, 120, 480, 480] },
      { kind: "kitchen", label: "厨房", bbox: [480, 120, 860, 480] },
      { kind: "kitchen", label: "厨房", bbox: [480, 500, 860, 860] },
      // Floating island in bottom-left with big gap!
      { kind: "bedroom", label: "主卧", bbox: [120, 660, 350, 880] },
    ],
  };

  const fixedPayload = {
    totalAreaM2: 100,
    areaKind: "net",
    rooms: [
      { kind: "living", label: "客厅", bbox: [120, 120, 500, 500] },
      { kind: "kitchen", label: "厨房", bbox: [500, 120, 880, 500] },
      { kind: "bedroom", label: "主卧", bbox: [120, 500, 500, 880] },
      { kind: "bedroom", label: "次卧", bbox: [500, 500, 880, 880] },
    ],
  };

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    callCount++;
    if (body.reasoning_effort === "medium") sawDefaultReasoningMedium = true;
    if (body.max_tokens === 24576) sawDefaultMaxTokens24k = true;
    if (body.top_p !== undefined || body.seed !== undefined || body.temperature === 0) sawUnsafeSampling = true;
    const textPart = body.messages?.[0]?.content?.[0]?.text ?? "";
    if (typeof textPart === "string" && textPart.includes("CORRECTION PASS")) {
      sawCorrectionPrompt = true;
    }

    res.setHeader("Content-Type", "application/json");
    const reply =
      scenario === "retry_fixes" && sawCorrectionPrompt
        ? fixedPayload
        : brokenPayload;
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const jpg = await sharp(CLEAN_4ROOM_SVG).jpeg({ quality: 86 }).toBuffer();

  const prevBase = process.env.FLOORPLAN_VISION_BASE_URL;
  const prevModel = process.env.FLOORPLAN_VISION_MODEL;
  const prevKey = process.env.FLOORPLAN_VISION_API_KEY;
  process.env.FLOORPLAN_VISION_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.FLOORPLAN_VISION_MODEL = "mock-vlm-retry";
  process.env.FLOORPLAN_VISION_API_KEY = "test-key";

  try {
    // 1. First pass broken -> automatic 1x self-check retry fixes it!
    scenario = "retry_fixes";
    const rescued = await readUploadedPlan(jpg, "jpg", undefined, undefined, { estimatedWidthMetres: 10 });
    assert.equal(sawDefaultReasoningMedium, true, "Must default to reasoning_effort=medium for accuracy-first spatial reasoning");
    assert.equal(sawDefaultMaxTokens24k, true, "Must default to max_tokens=24576 headroom");
    assert.equal(sawUnsafeSampling, false, "Must NEVER send top_p, seed, or temperature=0");
    assert.equal(sawCorrectionPrompt, true, "Must trigger 1x CORRECTION PASS self-check retry on broken topology");
    assert.equal(callCount, 2, "Expected 2 calls (initial + 1 self-check retry)");
    assert.equal(rescued.recognition?.engine, "vision_ai");
    assert.equal(rescued.recognition?.connectedComponents, 1);
    assert.equal(rescued.recognition?.confidence, "high");

    // 2. Same image repeated -> hits SHA-256 deterministic cache (0 extra VLM calls!)
    const cached = await readUploadedPlan(jpg, "jpg", undefined, undefined, { estimatedWidthMetres: 10 });
    assert.equal(callCount, 2, "Repeated identical upload must hit SHA-256 cache with 0 VLM calls");
    assert.deepEqual(cached.rooms.map((r) => r.name["zh-Hans"]), rescued.rooms.map((r) => r.name["zh-Hans"]));

    // 3. forceRefresh=true bypasses cache; when VLM stays broken on retry, CV-VLM hybrid fusion rescues connectivity!
    scenario = "always_broken";
    sawCorrectionPrompt = false;
    const hybrid = await readUploadedPlan(jpg, "jpg", undefined, undefined, {
      estimatedWidthMetres: 10,
      forceRefresh: true,
    });
    assert.equal(callCount, 4, "forceRefresh must bypass cache and run VLM + 1x retry");
    assert.equal(hybrid.recognition?.engine, "cv_vlm_hybrid", "Persistent VLM island must fall back to connected CV-VLM hybrid");
    assert.equal(hybrid.recognition?.connectedComponents, 1, "Hybrid plan must be 100% topologically connected");
    assert.ok(hybrid.rooms.some((r) => r.name["zh-Hans"] === "客厅"), "Hybrid plan must retain VLM Chinese room labels");
    const hybridKitchens = hybrid.rooms.filter((r) => r.kind === "kitchen").length;
    assert.ok(hybridKitchens <= 1, `Hybrid fusion must prevent duplicate kitchen transfer, got ${hybridKitchens}`);

    // 4. engine="cv" skips VLM completely (0 extra VLM calls!)
    const cvOnly = await readUploadedPlan(jpg, "jpg", 10, undefined, { engine: "cv" });
    assert.equal(callCount, 4, "engine=cv must not call VLM");
    assert.equal(cvOnly.recognition?.engine, "cv_enhanced");
    assert.equal(cvOnly.rooms.length, 4);
  } finally {
    server.close();
    clearPlanRecognitionCache();
    if (prevBase === undefined) delete process.env.FLOORPLAN_VISION_BASE_URL;
    else process.env.FLOORPLAN_VISION_BASE_URL = prevBase;
    if (prevModel === undefined) delete process.env.FLOORPLAN_VISION_MODEL;
    else process.env.FLOORPLAN_VISION_MODEL = prevModel;
    if (prevKey === undefined) delete process.env.FLOORPLAN_VISION_API_KEY;
    else process.env.FLOORPLAN_VISION_API_KEY = prevKey;
  }
});

test("Phase 3: Coupled edge dragging (dragRoomEdgeCoupled) shifts shared wall across adjacent rooms cleanly without overlap or gaps", () => {
  const fp = stitchVisionFloorplan(
    {
      rooms: [
        { kind: "living", label: "客厅", bbox: [0, 0, 500, 1000] },
        { kind: "bedroom", label: "主卧", bbox: [500, 0, 1000, 1000] },
      ],
      doors: [{ x: 500, z: 500, kind: "interior" }],
    },
    { aspect: 0.6, fallbackWidthMetres: 10, explicitWidthMetres: 10, format: "jpg" },
  );

  // Drag shared wall at x=5.0m to x=6.0m from room-1's side -> BOTH room-1 and room-2 must move together!
  const dragged = dragRoomEdgeCoupled(fp, fp.rooms[0].id, "x", 5.0, 6.0, 0, 6.0);
  assert.equal(dragged.ok, true, dragged.error);
  assert.ok(dragged.floorplan);
  const r1 = dragged.floorplan!.rooms[0];
  const r2 = dragged.floorplan!.rooms[1];
  const r1MaxX = Math.max(...r1.polygon.map((p) => p.x));
  const r2MinX = Math.min(...r2.polygon.map((p) => p.x));
  assert.equal(r1MaxX, 6);
  assert.equal(r2MinX, 6, "Neighboring room shared wall must couple cleanly with zero gap & zero overlap");
  assert.equal(dragged.floorplan!.doors[0].x, 6, "Door on shared wall must follow coupled edge drag");

  const q = evaluateFloorplanQuality(dragged.floorplan!.rooms, dragged.floorplan!.bounds);
  assert.equal(q.connectedComponents, 1);
  assert.equal(q.confidence, "high");
});

test("Phase 3: Persisted floorplan underlay image + Recognition Correction Mode vs standard Load-Bearing Safety Lock isolation", async () => {
  const ownerCookie = makeOwnerCookie("phase3_owner");
  const otherCookie = makeOwnerCookie("phase3_other");
  const jpg = await sharp(CLEAN_4ROOM_SVG).jpeg({ quality: 82 }).toBuffer();
  const dataUrl = `data:image/jpeg;base64,${jpg.toString("base64")}`;

  // Import via HTTP endpoint with estimatedWidth
  const impRes = await postFloorplanImport(
    new Request("http://localhost/api/floorplan/import?format=jpg&estimatedWidth=10&engine=cv", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", Cookie: ownerCookie },
      body: new Uint8Array(jpg),
    }),
  );
  assert.equal(impRes.status, 200);
  const importedPlan = await impRes.json();

  // Create home with persisted floorplanSourceImageDataUrl
  const createRes = await postHomes(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        name: "Underlay Correction Home",
        market: "CN",
        lang: "zh-Hans",
        floorplanId: null,
        importedFloorplan: importedPlan,
        floorplanSourceImageDataUrl: dataUrl,
      }),
    }),
  );
  assert.equal(createRes.status, 200);
  const created = await createRes.json();
  const designId = created.design.id as string;
  assert.ok(
    created.home.importedFloorplan.recognition.sourceImageAsset?.id,
    "Persisted sourceImageAsset must be saved on home",
  );

  // Owner can stream the persisted underlay image; other user is strictly denied (403/404)
  const imgOwnerRes = await getFloorplanImage(
    new Request(`http://localhost/api/designs/${designId}/floorplan-image`, {
      headers: { Cookie: ownerCookie },
    }),
    { params: Promise.resolve({ id: designId }) },
  );
  assert.equal(imgOwnerRes.status, 200);
  assert.equal(imgOwnerRes.headers.get("content-type"), "image/jpeg");
  const imgBytes = Buffer.from(await imgOwnerRes.arrayBuffer());
  assert.ok(imgBytes.byteLength > 1000 && imgBytes.byteLength <= 350 * 1024, "Compressed underlay must be <= 350KB");

  const imgOtherRes = await getFloorplanImage(
    new Request(`http://localhost/api/designs/${designId}/floorplan-image`, {
      headers: { Cookie: otherCookie },
    }),
    { params: Promise.resolve({ id: designId }) },
  );
  assert.ok(imgOtherRes.status === 403 || imgOtherRes.status === 404, "Other user must not access private underlay");

  // Build an exterior wall move (extending rightmost exterior wall by +0.5m)
  const currentFp = created.design.importedFloorplan;
  // Standard mode: moveEditableWall MUST block exterior wall move!
  const { extractEditableWalls } = await import("../src/lib/home/wallEdit");
  // Pick the rightmost exterior vertical wall (coord === maxX) so moving +0.5m expands cleanly outward
  const extWall = extractEditableWalls(currentFp, { market: "CN" })
    .filter((w) => w.isExterior && w.moveAxis === "x")
    .sort((a, b) => b.coord - a.coord)[0];
  assert.ok(extWall, "Must find an exterior vertical wall");
  const blockedLocal = moveEditableWall(currentFp, extWall!.id, 0.5, { market: "CN" });
  assert.equal(blockedLocal.ok, false);
  assert.equal(blockedLocal.blocked, true, "Standard renovation mode must block exterior wall shift");

  // Recognition Correction Mode: moveEditableWall allows fixing exterior boundary + rename + kind change + add/delete
  const correctedMove = moveEditableWall(currentFp, extWall!.id, 0.5, { market: "CN", correctionMode: true });
  assert.equal(correctedMove.ok, true, correctedMove.error);
  const renamed = renameCorrectionRoom(correctedMove.floorplan!, currentFp.rooms[0].id, "主客厅");
  assert.equal(renamed.ok, true);
  const rekinded = changeCorrectionRoomKind(renamed.floorplan!, currentFp.rooms[1].id, "bedroom");
  assert.equal(rekinded.ok, true);
  const added = addCorrectionRoom(rekinded.floorplan!, {
    kind: "balcony",
    label: "南阳台",
    x1: currentFp.bounds.maxX + 0.5,
    z1: 0,
    x2: currentFp.bounds.maxX + 2.0,
    z2: 3.0,
  });
  assert.equal(added.ok, true, added.error);
  const deleted = deleteCorrectionRoom(added.floorplan!, added.floorplan!.rooms.at(-1)!.id);
  assert.equal(deleted.ok, true);

  const editedPayload = toManualImportedFloorplan(rekinded.floorplan!);

  // 1) Server PATCH WITHOUT floorplanCorrectionMode MUST reject exterior wall shift (400 LOAD_BEARING_BLOCKED)
  const stdPatchRes = await patchDesign(
    new Request(`http://localhost/api/designs/${designId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({ wallEditFloorplan: editedPayload }),
    }),
    { params: Promise.resolve({ id: designId }) },
  );
  assert.equal(stdPatchRes.status, 400, "Standard PATCH must reject exterior wall shift");
  const stdErr = await stdPatchRes.json();
  assert.equal(stdErr.code, "LOAD_BEARING_BLOCKED");
  assert.equal(stdErr.blocked, true);

  // 2) Server PATCH WITH floorplanCorrectionMode: true on imported home SUCCEEDS and preserves sourceImageAsset!
  const corrPatchRes = await patchDesign(
    new Request(`http://localhost/api/designs/${designId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({ wallEditFloorplan: editedPayload, floorplanCorrectionMode: true }),
    }),
    { params: Promise.resolve({ id: designId }) },
  );
  assert.equal(corrPatchRes.status, 200);
  const corrBody = await corrPatchRes.json();
  assert.equal(corrBody.design.importedFloorplan.rooms[0].name["zh-Hans"], "主客厅");
  assert.equal(
    corrBody.design.importedFloorplan.recognition.sourceImageAsset.id,
    created.home.importedFloorplan.recognition.sourceImageAsset.id,
    "Persisted underlay asset must survive correction save",
  );

  // 3) Built-in preset home MUST NOT bypass load-bearing lock even if client passes floorplanCorrectionMode: true!
  const presetHomeRes = await postHomes(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        name: "Built-in Preset Home",
        market: "CN",
        lang: "zh-Hans",
        floorplanId: "est-cn-105-3br2b",
      }),
    }),
  );
  assert.equal(presetHomeRes.status, 200);
  const presetCreated = await presetHomeRes.json();
  const presetDesignId = presetCreated.design.id as string;
  const { designFloorplan } = await import("../src/lib/home/floorplan");
  const presetFp = designFloorplan(presetCreated.design);
  const presetExtWall = extractEditableWalls(presetFp, { market: "CN" })
    .filter((w) => w.isExterior && w.moveAxis === "x")
    .sort((a, b) => b.coord - a.coord)[0];
  assert.ok(presetExtWall);
  const spoofedMove = moveEditableWall(presetFp, presetExtWall!.id, 0.5, { market: "CN", correctionMode: true });
  assert.equal(spoofedMove.ok, true);
  const spoofPatch = await patchDesign(
    new Request(`http://localhost/api/designs/${presetDesignId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        wallEditFloorplan: toManualImportedFloorplan(spoofedMove.floorplan!),
        floorplanCorrectionMode: true,
      }),
    }),
    { params: Promise.resolve({ id: presetDesignId }) },
  );
  assert.equal(spoofPatch.status, 400, "Built-in preset home must NEVER bypass load-bearing lock");
  const spoofErr = await spoofPatch.json();
  assert.equal(spoofErr.code, "LOAD_BEARING_BLOCKED");

  // 4) Even AFTER a legal non-load-bearing partition edit on a built-in preset home, a 2nd spoofed
  // `floorplanCorrectionMode: true` request MUST STILL be blocked (400 LOAD_BEARING_BLOCKED)!
  const { detectStructuralViolationInFloorplanEdit } = await import("../src/lib/home/structuralGuard");
  const legalMove = extractEditableWalls(presetFp, { market: "CN" })
    .filter((w) => !w.isLoadBearing && w.moveAxis !== null)
    .map((w) => moveEditableWall(presetFp, w.id, 0.1, { market: "CN" }))
    .find(
      (res) =>
        res.ok &&
        res.floorplan &&
        !detectStructuralViolationInFloorplanEdit(presetFp, toManualImportedFloorplan(res.floorplan), { market: "CN" }),
    );
  assert.ok(legalMove?.ok && legalMove.floorplan, "Built-in preset should have a legal movable partition");
  const legalPatch = await patchDesign(
    new Request(`http://localhost/api/designs/${presetDesignId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({ wallEditFloorplan: toManualImportedFloorplan(legalMove.floorplan!) }),
    }),
    { params: Promise.resolve({ id: presetDesignId }) },
  );
  assert.equal(legalPatch.status, 200, "Legal partition edit on preset home should succeed");
  const afterLegalBody = await legalPatch.json();
  const afterLegalFp = afterLegalBody.design.importedFloorplan;
  const afterExtWall = extractEditableWalls(afterLegalFp, { market: "CN" })
    .filter((w) => w.isExterior && w.moveAxis === "x")
    .sort((a, b) => b.coord - a.coord)[0];
  assert.ok(afterExtWall);
  const secondSpoofMove = moveEditableWall(afterLegalFp, afterExtWall!.id, 0.4, { market: "CN", correctionMode: true });
  assert.equal(secondSpoofMove.ok, true);
  const secondSpoofPatch = await patchDesign(
    new Request(`http://localhost/api/designs/${presetDesignId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        wallEditFloorplan: toManualImportedFloorplan(secondSpoofMove.floorplan!),
        floorplanCorrectionMode: true,
      }),
    }),
    { params: Promise.resolve({ id: presetDesignId }) },
  );
  assert.equal(
    secondSpoofPatch.status,
    400,
    "Built-in preset home must NEVER gain correctionMode privilege after a standard wall edit",
  );
  const secondSpoofErr = await secondSpoofPatch.json();
  assert.equal(secondSpoofErr.code, "LOAD_BEARING_BLOCKED");
});

test("Phase 1: LightingRig centers directional light target on floorplan center [cx,0,cz] and disables oblique shadows in 2D top-down mode", () => {
  const bounds = { minX: 0, maxX: 11.5, minZ: 0, maxZ: 12.652 };
  const baseInput = {
    bounds,
    sunVector3D: [0.5, 0.74, 0.45] as [number, number, number],
    altitudeDeg: 47.8,
    isDaylight: true,
    sunIntensityScale: 1.1,
    ambientMultiplier: 0.65,
    isNightMode: false,
    panorama: false,
  };

  // 3D mode: directional shadows ON, target strictly centered at [5.75, 0, 6.326]
  const cfg3d = resolveDirectionalLightingConfig({ ...baseInput, top: false });
  assert.equal(cfg3d.castShadow, true);
  assert.ok(Math.abs(cfg3d.target[0] - 5.75) < 0.001);
  assert.equal(cfg3d.target[1], 0);
  assert.ok(Math.abs(cfg3d.target[2] - 6.326) < 0.001);

  // 2D plan mode (`top: true`): directional oblique shadows strictly OFF, overhead flat position centered above floorplan
  const cfg2d = resolveDirectionalLightingConfig({ ...baseInput, top: true });
  assert.equal(cfg2d.castShadow, false, "2D plan view must disable directional wall shadows");
  assert.ok(Math.abs(cfg2d.position[0] - 5.75) < 0.001);
  assert.ok(Math.abs(cfg2d.position[2] - 6.326) < 0.001);
  assert.ok(cfg2d.position[1] >= 18);
  assert.ok(cfg2d.hemiIntensity >= 0.9);
});

test("Phase 2: analyzeRasterStructure extracts normalized mainBounds & Manhattan wall peaks from raster image", async () => {
  const jpg = await sharp(CLEAN_4ROOM_SVG).jpeg({ quality: 88 }).toBuffer();
  const { data: rgbBuf, info } = await sharp(jpg).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const rgb = new Uint8Array(rgbBuf.buffer, rgbBuf.byteOffset, rgbBuf.byteLength);
  const pixels = new Uint8Array(info.width * info.height);
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = Math.round(0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]);
  }
  const structure = analyzeRasterStructure({ pixels, rgb, width: info.width, height: info.height });
  assert.ok(structure.mainBounds, "Must extract normalized main wall bounding box");
  assert.ok(structure.vPeaks.length >= 3, `Expected >= 3 vertical wall peaks, got ${structure.vPeaks.length}`);
  assert.ok(structure.hPeaks.length >= 3, `Expected >= 3 horizontal wall peaks, got ${structure.hPeaks.length}`);

  // Also test fuseCvGeometryWithVlmLabels directly
  const cvPlan = await readUploadedPlan(jpg, "jpg", 10, undefined, { engine: "cv" });
  const vlmLabeled = stitchVisionFloorplan(
    {
      rooms: [
        { kind: "living", label: "大客厅", bbox: [120, 140, 500, 500] },
        { kind: "kitchen", label: "厨房", bbox: [500, 140, 860, 500] },
        { kind: "bedroom", label: "主卧", bbox: [120, 500, 500, 880] },
        { kind: "bedroom", label: "次卧", bbox: [500, 500, 860, 880] },
      ],
    },
    { aspect: info.height / info.width, fallbackWidthMetres: 10, format: "jpg" },
  );
  const fused = fuseCvGeometryWithVlmLabels(cvPlan, vlmLabeled);
  assert.equal(fused.recognition?.engine, "cv_vlm_hybrid");
  assert.equal(fused.recognition?.connectedComponents, 1);
  assert.ok(fused.rooms.some((r) => r.name["zh-Hans"] === "大客厅"), "Must transfer VLM labels onto CV polygons");

  // Also verify CV-VLM hybrid fused plan itself now has zero-gap shared walls & supports direct room merge!
  const sharedHybridWall = extractEditableWalls(fused).find((w) => w.roomIds.length === 2);
  assert.ok(sharedHybridWall, "Centerline-snapped CV-VLM hybrid plan must expose zero-gap shared walls");
  const mergedHybrid = mergeRoomsAcrossWall(fused, sharedHybridWall!.id, { correctionMode: true });
  assert.equal(mergedHybrid.ok, true, mergedHybrid.error);
  assert.equal(mergedHybrid.floorplan!.rooms.length, fused.rooms.length - 1);
});

test("P1 Regression: CV raster centerline snapping closes 12px-18px physical wall gaps to zero-gap shared walls while still catching >1m floating islands", async () => {
  clearPlanRecognitionCache();

  // 1. Realistic 4-room raster floorplan: thick 16px exterior walls + 11px (~0.17m) interior partition walls with doorways
  const REALISTIC_4ROOM_SVG = Buffer.from(`
    <svg width="860" height="620" xmlns="http://www.w3.org/2000/svg">
      <rect width="860" height="620" fill="#ffffff"/>
      <rect x="110" y="90" width="320" height="220" fill="#f5ead8"/>
      <rect x="430" y="90" width="310" height="220" fill="#e6eef5"/>
      <rect x="110" y="310" width="320" height="230" fill="#efe2cd"/>
      <rect x="430" y="310" width="310" height="230" fill="#e9f2e9"/>
      <path d="M110 90 H740 V540 H110 Z" stroke="#111111" stroke-width="16" stroke-linecap="square" fill="none"/>
      <path d="M430 90 V165 M430 235 V380 M430 450 V540" stroke="#111111" stroke-width="11" stroke-linecap="square" fill="none"/>
      <path d="M110 310 H230 M300 310 H555 M625 310 H740" stroke="#111111" stroke-width="11" stroke-linecap="square" fill="none"/>
    </svg>
  `);
  const jpg4 = await sharp(REALISTIC_4ROOM_SVG).jpeg({ quality: 88 }).toBuffer();
  const cvPlan = await readUploadedPlan(jpg4, "jpg", undefined, undefined, {
    estimatedWidthMetres: 10,
    engine: "cv",
  });

  assert.equal(cvPlan.recognition?.engine, "cv_enhanced");
  assert.equal(cvPlan.rooms.length, 4);

  // Strict 0.14m tolerance (same as VLM/DXF) MUST pass with 1 connected component & confidence="high"
  const strictQuality = evaluateFloorplanQuality(cvPlan.rooms, cvPlan.bounds, {
    adjacencyGapTolM: 0.14,
    minSharedEdgeM: 0.35,
  });
  assert.equal(strictQuality.connectedComponents, 1, `Expected 1 connected component under strict 0.14m tol, got ${strictQuality.connectedComponents}`);
  assert.equal(strictQuality.confidence, "high", `Expected high confidence, got ${strictQuality.confidence} (${JSON.stringify(strictQuality.issues)})`);
  assert.equal(strictQuality.isolatedRoomIds.length, 0);

  // P1-2: extractEditableWalls must detect shared interior non-load-bearing walls (roomIds.length === 2, canMerge === true)
  const walls = extractEditableWalls(cvPlan, { market: "CN" });
  const sharedWalls = walls.filter((w) => w.roomIds.length === 2);
  const nonBearingShared = sharedWalls.filter((w) => !w.isLoadBearing && w.canMerge);
  assert.ok(sharedWalls.length >= 4, `Expected >= 4 shared interior walls on 4-room CV plan, got ${sharedWalls.length}`);
  assert.ok(nonBearingShared.length >= 2, `Expected >= 2 non-load-bearing mergeable interior walls, got ${nonBearingShared.length}`);

  // P1-1: dragRoomEdgeCoupled shifts shared interior wall cleanly across adjacent rooms with zero overlap & conserved total area
  const dragWall = nonBearingShared.find((w) => w.moveAxis === "x") ?? sharedWalls.find((w) => w.moveAxis !== null)!;
  assert.ok(dragWall && dragWall.moveAxis);
  const totalAreaBefore = cvPlan.rooms.reduce((s, r) => s + r.area, 0);
  const dragged = dragRoomEdgeCoupled(
    cvPlan,
    dragWall.roomIds[0],
    dragWall.moveAxis!,
    dragWall.coord,
    dragWall.coord + 0.35,
    dragWall.spanMin,
    dragWall.spanMax,
  );
  assert.equal(dragged.ok, true, `Coupled drag on CV shared wall must succeed: ${dragged.error}`);
  const totalAreaAfter = dragged.floorplan!.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(
    Math.abs(totalAreaAfter - totalAreaBefore) <= 0.3,
    `Total area must be conserved during coupled drag (${totalAreaBefore} -> ${totalAreaAfter})`,
  );

  // P1-2: mergeRoomsAcrossWall succeeds in standard mode (no correctionMode needed) on non-load-bearing CV wall
  const merged = mergeRoomsAcrossWall(cvPlan, nonBearingShared[0].id, { market: "CN" });
  assert.equal(merged.ok, true, `Standard merge on non-load-bearing CV wall must succeed: ${merged.error}`);
  assert.equal(merged.floorplan!.rooms.length, 3);

  // P1-3: Persisting a correction save on this CV home MUST keep confidence="high" and connectedComponents=1
  const ownerCookie = makeOwnerCookie("cv_p1_owner");
  const createRes = await postHomes(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        name: "CV Centerline Snapped Home",
        market: "CN",
        lang: "zh-Hans",
        floorplanId: null,
        importedFloorplan: cvPlan,
      }),
    }),
  );
  assert.equal(createRes.status, 200);
  const created = await createRes.json();
  const designId = created.design.id as string;
  const extWall = extractEditableWalls(created.design.importedFloorplan, { market: "CN" })
    .filter((w) => w.isExterior && w.moveAxis === "x")
    .sort((a, b) => b.coord - a.coord)[0];
  assert.ok(extWall);
  const movedExt = moveEditableWall(created.design.importedFloorplan, extWall!.id, 0.3, {
    market: "CN",
    correctionMode: true,
  });
  assert.equal(movedExt.ok, true, movedExt.error);
  const corrRes = await patchDesign(
    new Request(`http://localhost/api/designs/${designId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        wallEditFloorplan: toManualImportedFloorplan(movedExt.floorplan!),
        floorplanCorrectionMode: true,
      }),
    }),
    { params: Promise.resolve({ id: designId }) },
  );
  assert.equal(corrRes.status, 200);
  const corrBody = await corrRes.json();
  assert.equal(corrBody.design.importedFloorplan.recognition.connectedComponents, 1);
  assert.equal(corrBody.design.importedFloorplan.recognition.confidence, "high");
  assert.equal(corrBody.design.importedFloorplan.recognition.isolatedRoomIds, undefined);

  // 2. True floating-island raster image (> 1.1m open void between 2 connected rooms and detached 3rd room) MUST NOT be bridged!
  const ISLAND_SVG = Buffer.from(`
    <svg width="900" height="560" xmlns="http://www.w3.org/2000/svg">
      <rect width="900" height="560" fill="#ffffff"/>
      <rect x="60" y="90" width="220" height="320" fill="#f5ead8"/>
      <rect x="280" y="90" width="220" height="320" fill="#e6eef5"/>
      <rect x="610" y="120" width="210" height="290" fill="#efe2cd"/>
      <g stroke="#111111" stroke-width="14" stroke-linecap="square" fill="none">
        <path d="M60 90 H500 V410 H60 Z M280 90 V210 M280 290 V410"/>
        <path d="M610 120 H820 V410 H610 Z"/>
        <!-- Thin bottom baseline keeps detached room inside main drawing footprint while leaving 110px (~1.7m) empty void between rooms -->
        <path d="M500 410 H610"/>
      </g>
    </svg>
  `);
  const islandJpg = await sharp(ISLAND_SVG).jpeg({ quality: 88 }).toBuffer();
  const islandPlan = await readUploadedPlan(islandJpg, "jpg", undefined, undefined, {
    estimatedWidthMetres: 12,
    engine: "cv",
  });
  assert.equal(islandPlan.rooms.length, 3, "Island raster should detect 3 rooms");
  assert.equal(islandPlan.recognition?.confidence, "low", "True >1m floating island must remain confidence=low");
  assert.ok(
    (islandPlan.recognition?.connectedComponents ?? 1) >= 2,
    `True >1m island must stay disconnected, got connectedComponents=${islandPlan.recognition?.connectedComponents}`,
  );
  assert.ok((islandPlan.recognition?.isolatedRoomIds?.length ?? 0) >= 1, "Detached island room must be listed in isolatedRoomIds");

  // 3. Defense-in-depth for legacy persisted CV floorplans with 0.18m gaps: dragRoomEdgeCoupled & resolveAdjacencyGapTolM
  const legacyGappedFp = {
    ...cvPlan,
    rooms: [
      { ...cvPlan.rooms[0], id: "r1", polygon: [{ x: 0, z: 0 }, { x: 4.0, z: 0 }, { x: 4.0, z: 4.0 }, { x: 0, z: 4.0 }], area: 16 },
      { ...cvPlan.rooms[1], id: "r2", polygon: [{ x: 4.18, z: 0 }, { x: 8.18, z: 0 }, { x: 8.18, z: 4.0 }, { x: 4.18, z: 4.0 }], area: 16 },
    ],
    doors: [],
    bounds: { minX: 0, maxX: 8.18, minZ: 0, maxZ: 4.0 },
  };
  const legacyDragged = dragRoomEdgeCoupled(legacyGappedFp, "r1", "x", 4.0, 4.5, 0, 4.0);
  assert.equal(legacyDragged.ok, true, `Legacy 0.18m gapped CV drag must succeed without overlap: ${legacyDragged.error}`);
  assert.equal(resolveAdjacencyGapTolM(legacyGappedFp), 0.42);
  // Direct unit check on snapAdjacentRoomWallsToCenterline: closes 0.18m gap to 0.000m, leaves 1.2m gap untouched
  const directSnap = snapAdjacentRoomWallsToCenterline([
    [{ x: 0, z: 0 }, { x: 4.0, z: 0 }, { x: 4.0, z: 4.0 }, { x: 0, z: 4.0 }],
    [{ x: 4.18, z: 0 }, { x: 8.18, z: 0 }, { x: 8.18, z: 4.0 }, { x: 4.18, z: 4.0 }],
    [{ x: 9.4, z: 0 }, { x: 12.0, z: 0 }, { x: 12.0, z: 4.0 }, { x: 9.4, z: 4.0 }],
  ]);
  const r0MaxX = Math.max(...directSnap[0].map((p) => p.x));
  const r1MinX = Math.min(...directSnap[1].map((p) => p.x));
  const r1MaxX = Math.max(...directSnap[1].map((p) => p.x));
  const r2MinX = Math.min(...directSnap[2].map((p) => p.x));
  assert.equal(r0MaxX, 4.09);
  assert.equal(r1MinX, 4.09, "0.18m wall gap must snap to exact centerline 4.09m");
  assert.ok(r2MinX - r1MaxX > 1.0, "1.22m floating island gap must NEVER be bridged");
});

test("Phase 2: Vision gateway auto-degrades when optional parameters (response_format/seed/temperature) are rejected with 400/422", async () => {
  clearPlanRecognitionCache();
  let attempts = 0;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    attempts++;
    if (body.response_format || body.seed !== undefined) {
      res.statusCode = 422;
      res.end(JSON.stringify({ error: { message: "Unsupported parameter: response_format / seed" } }));
      return;
    }
    if (body.top_p !== undefined || body.temperature !== undefined) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: { message: "Invalid parameter: temperature not supported" } }));
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                envelope: [120, 120, 880, 880],
                totalAreaM2: 96,
                areaKind: "net",
                rooms: [
                  { kind: "living", label: "客厅", bbox: [120, 120, 500, 500] },
                  { kind: "kitchen", label: "厨房", bbox: [500, 120, 880, 500] },
                  { kind: "bedroom", label: "主卧", bbox: [120, 500, 500, 880] },
                  { kind: "bedroom", label: "次卧", bbox: [500, 500, 880, 880] },
                ],
              }),
            },
          },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const jpg = await sharp(CLEAN_4ROOM_SVG).jpeg({ quality: 86 }).toBuffer();

  const prevBase = process.env.FLOORPLAN_VISION_BASE_URL;
  const prevModel = process.env.FLOORPLAN_VISION_MODEL;
  const prevKey = process.env.FLOORPLAN_VISION_API_KEY;
  process.env.FLOORPLAN_VISION_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.FLOORPLAN_VISION_MODEL = "mock-strict-gateway";
  process.env.FLOORPLAN_VISION_API_KEY = "test-key";

  try {
    const plan = await readUploadedPlan(jpg, "jpg", undefined, undefined, { estimatedWidthMetres: 10 });
    assert.equal(attempts, 5, "Should degrade cleanly across 5 payload variants (24576 json -> 24576 -> 16384 -> 8192 -> minimal) until minimal payload succeeds");
    assert.equal(plan.recognition?.engine, "vision_ai");
    assert.equal(plan.recognition?.confidence, "high");
    assert.equal(plan.rooms.length, 4);
  } finally {
    server.close();
    clearPlanRecognitionCache();
    if (prevBase === undefined) delete process.env.FLOORPLAN_VISION_BASE_URL;
    else process.env.FLOORPLAN_VISION_BASE_URL = prevBase;
    if (prevModel === undefined) delete process.env.FLOORPLAN_VISION_MODEL;
    else process.env.FLOORPLAN_VISION_MODEL = prevModel;
    if (prevKey === undefined) delete process.env.FLOORPLAN_VISION_API_KEY;
    else process.env.FLOORPLAN_VISION_API_KEY = prevKey;
  }
});

test("P0-1: Vision config defaults (reasoning_effort=medium, max_tokens=24576), env overrides up to 65536, unclosed <think> guard, and 24576->16384->8192 fallback", async () => {
  const prevMax = process.env.FLOORPLAN_VISION_MAX_TOKENS;
  const prevEff = process.env.FLOORPLAN_VISION_REASONING_EFFORT;
  try {
    delete process.env.FLOORPLAN_VISION_MAX_TOKENS;
    delete process.env.FLOORPLAN_VISION_REASONING_EFFORT;
    assert.equal(resolveFloorplanVisionMaxTokens(), 24576);
    assert.equal(resolveFloorplanVisionReasoningEffort(), "medium");

    process.env.FLOORPLAN_VISION_MAX_TOKENS = "65536";
    process.env.FLOORPLAN_VISION_REASONING_EFFORT = "high";
    assert.equal(resolveFloorplanVisionMaxTokens(), 65536);
    assert.equal(resolveFloorplanVisionReasoningEffort(), "high");

    process.env.FLOORPLAN_VISION_MAX_TOKENS = "999999";
    process.env.FLOORPLAN_VISION_REASONING_EFFORT = "none";
    assert.equal(resolveFloorplanVisionMaxTokens(), 65536, "Must clamp max_tokens at 65536");
    assert.equal(resolveFloorplanVisionReasoningEffort(), null, "none disables reasoning_effort");
  } finally {
    if (prevMax === undefined) delete process.env.FLOORPLAN_VISION_MAX_TOKENS;
    else process.env.FLOORPLAN_VISION_MAX_TOKENS = prevMax;
    if (prevEff === undefined) delete process.env.FLOORPLAN_VISION_REASONING_EFFORT;
    else process.env.FLOORPLAN_VISION_REASONING_EFFORT = prevEff;
  }

  // Unclosed <think> with embedded example JSON must be rejected as truncatedThink (never plucked)
  const unclosed = extractVisionJsonText('<think>Let me output {"rooms":[{"kind":"living","bbox":[0,0,500,500]}]} soon...');
  assert.equal(unclosed.truncatedThink, true);
  assert.equal(unclosed.json, "");

  // Closed <think>...</think> followed by real JSON extracts cleanly
  const closed = extractVisionJsonText('<think>thinking {"dummy":1}</think>\n```json\n{"rooms":[]}\n```');
  assert.equal(closed.truncatedThink, false);
  assert.equal(closed.json, '{"rooms":[]}');

  // Gateway stepping across Variant 0 (base_resp) -> Variant 1 (24576 cap) -> Variant 2 (16384 cap + reasoning_effort) -> Variant 3 (8192)
  clearPlanRecognitionCache();
  const seenBodies: Array<Record<string, unknown>> = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
    seenBodies.push(body);
    res.setHeader("Content-Type", "application/json");
    if (seenBodies.length === 1) {
      // HTTP 200 with provider-level base_resp error and null choices
      res.end(JSON.stringify({ base_resp: { status_code: 2013, status_msg: "参数不合法" }, choices: null }));
      return;
    }
    if (seenBodies.length === 2) {
      // Localized Chinese HTTP 400 rejection on 24576 max_tokens cap
      res.statusCode = 400;
      res.end(JSON.stringify({ message: "max_tokens 超限：最大 16384" }));
      return;
    }
    if (seenBodies.length === 3) {
      // Localized Chinese HTTP 400 rejection on reasoning_effort / 16384
      res.statusCode = 400;
      res.end(JSON.stringify({ message: "不支持的参数：reasoning_effort 或 max_tokens 超限" }));
      return;
    }
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              reasoning_content: "step-by-step floorplan analysis",
              content: JSON.stringify({
                envelope: [120, 120, 880, 880],
                totalAreaM2: 97,
                areaKind: "gross",
                rooms: [
                  { kind: "living", label: "客厅", bbox: [120, 120, 500, 500] },
                  { kind: "kitchen", label: "厨房", bbox: [500, 120, 880, 500] },
                  { kind: "bedroom", label: "主卧", bbox: [120, 500, 500, 880] },
                  { kind: "bedroom", label: "次卧", bbox: [500, 500, 880, 880] },
                ],
              }),
            },
          },
        ],
        usage: { prompt_tokens: 900, completion_tokens: 420 },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const jpg = await sharp(CLEAN_4ROOM_SVG).jpeg({ quality: 86 }).toBuffer();

  const prevBase = process.env.FLOORPLAN_VISION_BASE_URL;
  const prevModel = process.env.FLOORPLAN_VISION_MODEL;
  const prevKey = process.env.FLOORPLAN_VISION_API_KEY;
  process.env.FLOORPLAN_VISION_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.FLOORPLAN_VISION_MODEL = "mock-thinking-model";
  process.env.FLOORPLAN_VISION_API_KEY = "test-key";

  try {
    const plan = await readUploadedPlan(jpg, "jpg", undefined, undefined, { estimatedWidthMetres: 11.5 });
    assert.equal(seenBodies.length, 4, "Must step cleanly 24576(json) -> 24576 -> 16384 -> 8192");
    assert.equal(seenBodies[0].reasoning_effort, "medium");
    assert.equal(seenBodies[0].max_tokens, 24576);
    assert.equal(seenBodies[0].temperature, 0.1);
    assert.equal(seenBodies[0].top_p, undefined);
    assert.equal(seenBodies[0].seed, undefined);
    assert.deepEqual(seenBodies[0].response_format, { type: "json_object" });

    assert.equal(seenBodies[1].response_format, undefined);
    assert.equal(seenBodies[1].reasoning_effort, "medium");
    assert.equal(seenBodies[1].max_tokens, 24576);

    assert.equal(seenBodies[2].response_format, undefined);
    assert.equal(seenBodies[2].reasoning_effort, "medium");
    assert.equal(seenBodies[2].max_tokens, 16384);

    assert.equal(seenBodies[3].reasoning_effort, undefined);
    assert.equal(seenBodies[3].max_tokens, 8192);
    assert.equal(seenBodies[3].temperature, 0.1, "Must NEVER send temperature=0 on any variant");

    assert.equal(plan.recognition?.engine, "vision_ai");
    assert.equal(plan.rooms.length, 4);
  } finally {
    server.close();
    clearPlanRecognitionCache();
    if (prevBase === undefined) delete process.env.FLOORPLAN_VISION_BASE_URL;
    else process.env.FLOORPLAN_VISION_BASE_URL = prevBase;
    if (prevModel === undefined) delete process.env.FLOORPLAN_VISION_MODEL;
    else process.env.FLOORPLAN_VISION_MODEL = prevModel;
    if (prevKey === undefined) delete process.env.FLOORPLAN_VISION_API_KEY;
    else process.env.FLOORPLAN_VISION_API_KEY = prevKey;
  }
});

test("P0-2: prepareImageForVision skips CV pre-crop on low-CV-fill 533x399 brochure (preserving outer mm dimensions) & hybrid arbitration keeps complete VLM over incomplete CV", async () => {
  // 533x399 brochure with outer mm dimension lines, dark furniture blocks, and wide open bottom glazing so CV leaks
  const BROCHURE_533_SVG = Buffer.from(`
  <svg width="533" height="399" xmlns="http://www.w3.org/2000/svg">
    <rect width="533" height="399" fill="#ffffff"/>
    <text x="266" y="18" font-size="11" fill="#333" text-anchor="middle">1250  1480  2755  2555  825</text>
    <text x="266" y="388" font-size="11" fill="#333" text-anchor="middle">850  1505  950  2030  1805</text>
    <text x="16" y="200" font-size="11" fill="#333">9390</text>
    <text x="500" y="200" font-size="11" fill="#333">10115</text>
    <!-- Top two small enclosed rooms -->
    <rect x="145" y="55" width="90" height="80" fill="#eef1f5" stroke="#111111" stroke-width="7"/>
    <rect x="235" y="55" width="110" height="80" fill="#f7eed8" stroke="#111111" stroke-width="7"/>
    <!-- Lower living + bedrooms with wide unsealed bottom bay-window openings so CV flood-fill leaks out -->
    <rect x="145" y="135" width="240" height="190" fill="#fbf3dc"/>
    <path d="M145 135 V325 M385 135 V325" stroke="#111111" stroke-width="7" fill="none"/>
    <!-- Dark furniture block inside lower area -->
    <rect x="295" y="210" width="70" height="45" fill="#50443c"/>
  </svg>
  `);
  const jpg = await sharp(BROCHURE_533_SVG).jpeg({ quality: 88 }).toBuffer();
  const { data: rgbBuf, info } = await sharp(jpg).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const rgb = new Uint8Array(rgbBuf.buffer, rgbBuf.byteOffset, rgbBuf.byteLength);
  const pixels = new Uint8Array(info.width * info.height);
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = Math.round(0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]);
  }

  const cvStruct = analyzeRasterStructure({ pixels, rgb, width: info.width, height: info.height });
  assert.equal(cvStruct.cvCropReliable, false, "Leaking brochure with low CV room count/fill must NOT mark cvCropReliable");

  const prep = await prepareImageForVision(jpg, cvStruct);
  const prepMeta = await sharp(prep.jpeg).metadata();
  assert.equal(prep.appliedCvCrop, false, "Must skip CV pre-crop when CV structure is unreliable");
  assert.equal(prep.cvWallPeaks, undefined, "Must NOT inject noisy CV peaks when CV pre-crop is skipped");
  assert.ok(prep.trimBox.w >= 0.78 && prep.trimBox.h >= 0.78, `Outer mm dimensions must remain inside trimBox, got ${JSON.stringify(prep.trimBox)}`);
  assert.ok(Math.max(prepMeta.width ?? 0, prepMeta.height ?? 0) >= 1536 && Math.max(prepMeta.width ?? 0, prepMeta.height ?? 0) <= 1600, "Small 533x399 brochure should upscale into 1536..1600px for crisp OCR");

  // Soft cv_bounds_mismatch + low_bbox_fill on a connected L-shaped VLM plan must stay medium (NOT downgraded to low)
  const lShapeRooms = [
    { id: "r1", kind: "living" as const, area: 28, polygon: [{ x: 2, z: 0 }, { x: 6, z: 0 }, { x: 6, z: 7 }, { x: 2, z: 7 }] },
    { id: "r2", kind: "bedroom" as const, area: 14, polygon: [{ x: 6, z: 0 }, { x: 9.5, z: 0 }, { x: 9.5, z: 4 }, { x: 6, z: 4 }] },
    { id: "r3", kind: "bedroom" as const, area: 12, polygon: [{ x: 0, z: 4 }, { x: 2, z: 4 }, { x: 2, z: 10 }, { x: 0, z: 10 }] },
  ];
  const lBounds = { minX: 0, maxX: 9.5, minZ: 0, maxZ: 10 };
  const lQuality = evaluateFloorplanQuality(lShapeRooms, lBounds, { cvBoundsMismatchRatio: 0.4 });
  assert.equal(lQuality.connectedComponents, 1);
  assert.equal(lQuality.confidence, "medium", "Soft cv_bounds_mismatch + low_bbox_fill must NOT downgrade connected plan to low");

  // Hybrid arbitration must NOT overwrite a 5-room VLM plan with an incomplete 2-room CV fragment
  clearPlanRecognitionCache();
  const server = createServer(async (req, res) => {
    for await (const _c of req) {
      // drain
    }
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                envelope: [120, 120, 880, 880],
                totalAreaM2: 97,
                areaKind: "gross",
                rooms: [
                  { kind: "bathroom", label: "卫生间B", bbox: [250, 120, 420, 340] },
                  { kind: "kitchen", label: "厨房", bbox: [420, 120, 620, 340] },
                  { kind: "bedroom", label: "卧室B", bbox: [620, 120, 820, 340] },
                  { kind: "living", label: "客厅", bbox: [320, 340, 660, 820] },
                  { kind: "bedroom", label: "卧室A", bbox: [660, 480, 850, 820] },
                  // Intentionally slightly detached room so arbitration runs against incomplete 2-room CV
                  { kind: "bedroom", label: "卧室C", bbox: [100, 620, 240, 860] },
                ],
              }),
            },
          },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const prevBase = process.env.FLOORPLAN_VISION_BASE_URL;
  const prevModel = process.env.FLOORPLAN_VISION_MODEL;
  const prevKey = process.env.FLOORPLAN_VISION_API_KEY;
  process.env.FLOORPLAN_VISION_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.FLOORPLAN_VISION_MODEL = "mock-vlm-arbitration";
  process.env.FLOORPLAN_VISION_API_KEY = "test-key";

  try {
    const plan = await readUploadedPlan(jpg, "jpg", undefined, undefined, { estimatedWidthMetres: 11.5 });
    assert.equal(plan.recognition?.engine, "vision_ai", "Incomplete 2-room CV must NEVER hijack 6-room VLM via cv_vlm_hybrid");
    assert.equal(plan.rooms.length, 6);
  } finally {
    server.close();
    clearPlanRecognitionCache();
    if (prevBase === undefined) delete process.env.FLOORPLAN_VISION_BASE_URL;
    else process.env.FLOORPLAN_VISION_BASE_URL = prevBase;
    if (prevModel === undefined) delete process.env.FLOORPLAN_VISION_MODEL;
    else process.env.FLOORPLAN_VISION_MODEL = prevModel;
    if (prevKey === undefined) delete process.env.FLOORPLAN_VISION_API_KEY;
    else process.env.FLOORPLAN_VISION_API_KEY = prevKey;
  }
});

test("P0-3: PDF worker stays same-origin under CDN, JPEG upload encoder falls back cleanly when canvas.toBlob returns null, and sheet query preserves area & aspect ratio", async () => {
  // 1. /pdf.worker.min.mjs must never be rewritten to a cross-origin CDN
  const prevCdn = process.env.NEXT_PUBLIC_ASSET_CDN_URL;
  process.env.NEXT_PUBLIC_ASSET_CDN_URL = "https://cdn.kanshanhome.chouheiwa.top";
  try {
    assert.equal(resolvePublicAssetUrl("/pdf.worker.min.mjs"), "/pdf.worker.min.mjs");
  } finally {
    if (prevCdn === undefined) delete process.env.NEXT_PUBLIC_ASSET_CDN_URL;
    else process.env.NEXT_PUBLIC_ASSET_CDN_URL = prevCdn;
  }

  // 2. Compressed JPEG encoding + Safari null-toBlob dataUrl fallback
  const sampleJpeg = await sharp(CLEAN_4ROOM_SVG).resize(320, 240).jpeg({ quality: 82 }).toBuffer();
  const sampleDataUrl = `data:image/jpeg;base64,${sampleJpeg.toString("base64")}`;
  const decoded = dataUrlToBlob(sampleDataUrl);
  assert.ok(decoded && decoded.size === sampleJpeg.length && decoded.type === "image/jpeg");

  const normalEnc = await encodeCanvasForFloorplanUpload({
    toDataURL: () => sampleDataUrl,
    toBlob: (cb, mime) => cb(new Blob([new Uint8Array(sampleJpeg)], { type: mime ?? "image/jpeg" })),
  });
  assert.equal(normalEnc.format, "jpg");
  assert.ok(normalEnc.blob && normalEnc.blob.size === sampleJpeg.length);

  const safariFallbackEnc = await encodeCanvasForFloorplanUpload({
    toDataURL: () => sampleDataUrl,
    toBlob: (cb) => cb(null), // simulate Safari memory-pressure null return
  });
  assert.equal(safariFallbackEnc.format, "jpg");
  assert.ok(safariFallbackEnc.blob && safariFallbackEnc.blob.size === sampleJpeg.length, "Must fall back to dataUrlToBlob when canvas.toBlob returns null");

  // 3. buildSheetRecognitionQuery passes area, explicit width, calibration, and aspect-aware estimatedWidth (never hardcoded 10)
  const qArea = buildSheetRecognitionQuery({ uploadFormat: "jpg", width: 1272, height: 1800, rawArea: "97" });
  assert.equal(qArea.query.get("format"), "jpg");
  assert.equal(qArea.query.get("area"), "97");
  assert.equal(qArea.query.get("estimatedWidth"), null);

  const qAspectWide = buildSheetRecognitionQuery({ uploadFormat: "jpg", width: 1600, height: 1000 });
  assert.equal(qAspectWide.query.get("autoScale"), "1");
  assert.equal(qAspectWide.query.get("estimatedWidth"), "13.5");
  assert.equal(qAspectWide.estimatedWidthM, 13.5);

  const qCal = buildSheetRecognitionQuery({
    uploadFormat: "jpg",
    width: 1555,
    height: 2200,
    calibration: { metresPerPixel: 0.008 },
  });
  assert.equal(qCal.query.get("width"), "12.44");
  assert.equal(qCal.query.get("autoScale"), null);
});
