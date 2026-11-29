// Stage 10 unit & integration tests:
// npx tsx --test scripts/stage10-ai-render-video.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { POST as aiRenderPost, GET as aiRenderGet } from "../src/app/api/designs/[id]/ai-render/route";
import { POST as legacyRenderPost } from "../src/app/api/designs/[id]/renders/route";
import {
  AI_RENDER_STYLES,
  AI_RENDER_STYLE_PRESETS,
  buildArchitecturalPrompt,
  buildVirtualStagingPrompt,
  buildVirtualStagingSummary,
  computeSobelGuideFromRgba,
} from "../src/lib/home/aiRender";
import { AI_RENDER_TOOL_DEFS, isAiRenderTool, runAiRenderTool } from "../src/lib/home/aiRender/agentTools";
import { renderStudioPreview } from "../src/lib/home/aiRender/provider";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { createHome, deleteHome, loadDesign } from "../src/lib/home/store";
import type { Design } from "../src/lib/home/types";
import {
  buildMepGrowthTimeline,
  evaluateMepGrowth,
  generateWalkthroughSpline,
  sampleWalkthroughSpline,
} from "../src/lib/home/videoExport";

async function makeSyntheticRoomPngDataUrl(width = 160, height = 100): Promise<string> {
  const buf = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const isWindow = x > 95 && x < 145 && y > 18 && y < 60;
      const isFloor = y > 68;
      buf[o] = isWindow ? 235 : isFloor ? 175 : 220;
      buf[o + 1] = isWindow ? 242 : isFloor ? 148 : 214;
      buf[o + 2] = isWindow ? 250 : isFloor ? 116 : 202;
      buf[o + 3] = 255;
    }
  }
  const png = await sharp(buf, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

async function makeCenterMaskPngDataUrl(width = 160, height = 100): Promise<string> {
  const buf = Buffer.alloc(width * height * 4, 0);
  for (let y = 30; y < 70; y++) {
    for (let x = 30; x < 90; x++) {
      const o = (y * width + x) * 4;
      buf[o] = 255;
      buf[o + 1] = 255;
      buf[o + 2] = 255;
      buf[o + 3] = 255;
    }
  }
  const png = await sharp(buf, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

test("Stage 10: Architectural prompt builder pulls real room geometry, finishes, tiling, cabinets & furniture", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const design: Design = {
    id: "test-stage10-design",
    createdAt: Date.now(),
    market: "SG",
    lang: "zh-Hans",
    floorplanId: fp.id,
    finishes: { wallColor: "#F2ECE1", wallpaper: "linen", floor: "oak" },
    placements: [
      { uid: "p1", itemId: "sofa-japandi-3", roomId: living.id, x: 2.0, z: 2.0, rot: 0 },
    ],
    messages: [],
    notes: [],
  };

  for (const style of AI_RENDER_STYLES) {
    assert.ok(AI_RENDER_STYLE_PRESETS[style].label["zh-Hans"].length > 0);
    assert.ok(AI_RENDER_STYLE_PRESETS[style].label["zh-Hant"].length > 0);
    assert.ok(AI_RENDER_STYLE_PRESETS[style].label.en.length > 0);
    assert.ok(AI_RENDER_STYLE_PRESETS[style].label.ja.length > 0);
  }

  const bundle = buildArchitecturalPrompt(design, fp, {
    roomId: living.id,
    style: "cream_wood",
    promptOverride: "soft morning light on sheer curtains",
  });
  assert.equal(bundle.roomId, living.id);
  assert.ok(bundle.roomDimsM.areaM2 > 0);
  assert.equal(bundle.furnitureCount, 1);
  assert.match(bundle.prompt, /GEOMETRY-CONSTRAINED RENDER/);
  assert.match(bundle.prompt, /#F2ECE1/);
  assert.match(bundle.prompt, /oak flooring/);
  assert.match(bundle.prompt, /soft morning light on sheer curtains/);

  const maskBundle = buildArchitecturalPrompt(design, fp, {
    roomId: living.id,
    style: "warm_evening",
    hasMask: true,
    promptOverride: "walnut slatted accent wall",
  });
  assert.match(maskBundle.prompt, /LOCAL MASK INPAINTING/);
  assert.match(maskBundle.prompt, /walnut slatted accent wall/);
});

test("Stage 10: Virtual Staging prompt & matched material/cost summary are deterministic across markets", () => {
  const built = buildVirtualStagingPrompt({
    roomKind: "living",
    style: "luxury_stone",
    roomAreaM2: 28,
    customPrompt: "curved beige sofa",
  });
  assert.match(built.prompt, /STRICT STRUCTURAL LOCK/);
  assert.match(built.prompt, /28m²/);
  assert.match(built.prompt, /curved beige sofa/);

  const sgSummary = buildVirtualStagingSummary({
    roomKind: "living",
    style: "luxury_stone",
    roomAreaM2: 28,
    marketCode: "SG",
  });
  assert.equal(sgSummary.currency, "SGD");
  assert.equal(sgSummary.materials.length, 4);
  assert.ok(sgSummary.estimatedLowCny > 0);
  assert.ok(sgSummary.estimatedHighCny > sgSummary.estimatedLowCny);
  assert.ok(sgSummary.estimatedHighLocal > sgSummary.estimatedLowLocal);
});

test("Stage 10: Sobel edge/lineart + depth guide extractor detects real architectural contrast", () => {
  const w = 64;
  const h = 48;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const dark = x > 20 && x < 44 && y > 10 && y < 34;
      const v = dark ? 40 : 230;
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
  }
  const guide = computeSobelGuideFromRgba(rgba, w, h);
  assert.equal(guide.lineart.length, w * h * 4);
  assert.equal(guide.depth.length, w * h * 4);
  assert.equal(guide.combinedGuide.length, w * h * 4);
  assert.ok(guide.edgeDensity > 0.02, `expected positive edge density, got ${guide.edgeDensity}`);
});

test("Stage 10: Deterministic Studio Grade Enhancer produces valid PNG & preserves unmasked regions during local inpaint", async () => {
  const srcUrl = await makeSyntheticRoomPngDataUrl(160, 100);
  const maskUrl = await makeCenterMaskPngDataUrl(160, 100);

  const fullRes = await renderStudioPreview({
    kind: "fast_render",
    style: "warm_evening",
    sourceDataUrl: srcUrl,
    prompt: "test",
    negativePrompt: "none",
  });
  assert.equal(fullRes.mode, "studio_preview");
  assert.ok(fullRes.afterDataUrl.startsWith("data:image/png;base64,"));
  assert.ok(fullRes.afterDataUrl !== srcUrl);

  const maskRes = await renderStudioPreview({
    kind: "inpaint",
    style: "cream_wood",
    sourceDataUrl: srcUrl,
    maskDataUrl: maskUrl,
    prompt: "change to walnut wood",
    negativePrompt: "none",
    promptOverride: "walnut wood",
  });
  assert.equal(maskRes.mode, "studio_preview");
  assert.ok(maskRes.afterDataUrl.startsWith("data:image/png;base64,"));

  // Verify corner pixel (5,5) outside mask stays virtually identical while center (60,50) changes noticeably
  const srcRaw = await sharp(Buffer.from(srcUrl.split(",")[1], "base64")).ensureAlpha().raw().toBuffer();
  const outRaw = await sharp(Buffer.from(maskRes.afterDataUrl.split(",")[1], "base64")).ensureAlpha().raw().toBuffer();
  const cornerIdx = (5 * 160 + 5) * 4;
  const centerIdx = (50 * 160 + 60) * 4;
  const cornerDiff = Math.abs(srcRaw[cornerIdx] - outRaw[cornerIdx]) + Math.abs(srcRaw[cornerIdx + 2] - outRaw[cornerIdx + 2]);
  const centerDiff = Math.abs(srcRaw[centerIdx] - outRaw[centerIdx]) + Math.abs(srcRaw[centerIdx + 2] - outRaw[centerIdx + 2]);
  assert.ok(cornerDiff <= 6, `unmasked corner should stay preserved, diff=${cornerDiff}`);
  assert.ok(centerDiff >= 10, `masked center should visibly change, diff=${centerDiff}`);
});

test("Stage 10: Catmull-Rom 3D Camera Spline generates smooth multi-room walkthrough keyframes", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const spline = generateWalkthroughSpline(fp, { durationSec: 10, fps: 24 });
  assert.ok(spline.keyframes.length >= 60);
  assert.ok(spline.roomSequence.length >= 3, "should traverse multiple rooms");
  assert.ok(spline.totalLengthM > 3, "total spline length should span rooms");

  // Verify monotonic timestamps and bounded smoothness (no teleport spikes)
  let maxStep = 0;
  for (let i = 1; i < spline.keyframes.length; i++) {
    const prev = spline.keyframes[i - 1];
    const cur = spline.keyframes[i];
    assert.ok(cur.time >= prev.time);
    assert.ok(cur.progress >= prev.progress);
    const step = Math.hypot(cur.pos.x - prev.pos.x, cur.pos.y - prev.pos.y, cur.pos.z - prev.pos.z);
    if (step > maxStep) maxStep = step;
  }
  assert.ok(maxStep < 0.85, `expected smooth frame steps without teleporting, maxStep=${maxStep}`);

  const mid = sampleWalkthroughSpline(spline, 0.5);
  assert.ok(mid);
  assert.ok(Number.isFinite(mid.pos.x) && Number.isFinite(mid.target.z));
});

test("Stage 10: 5-Stage MEP Growth Timeline evaluates exact 0-20-40-60-80-100% stage reveals", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const design: Design = {
    id: "test-mep-growth",
    createdAt: Date.now(),
    market: "SG",
    lang: "zh-Hans",
    floorplanId: fp.id,
    placements: [],
    messages: [],
    notes: [],
  };
  const timeline = buildMepGrowthTimeline(fp, design, { totalDurationSec: 10, includeHeatingPreview: true });
  assert.equal(timeline.stages.length, 5);
  assert.ok(timeline.counts.rooms >= 3);
  assert.ok(timeline.counts.walls >= 6);
  assert.ok(timeline.counts.electricalPoints > 0);
  assert.ok(timeline.counts.heatingLoops > 0);

  const s0 = evaluateMepGrowth(timeline, 0.1);
  assert.equal(s0.activeStage.id, "slab");
  assert.ok(s0.slabProgress > 0 && s0.wallsProgress === 0);

  const s1 = evaluateMepGrowth(timeline, 0.3);
  assert.equal(s1.activeStage.id, "walls");
  assert.equal(s1.slabProgress, 1);
  assert.ok(s1.wallsProgress > 0 && s1.electricalProgress === 0);

  const s2 = evaluateMepGrowth(timeline, 0.5);
  assert.equal(s2.activeStage.id, "electrical");
  assert.ok(s2.electricalProgress > 0 && s2.plumbingProgress === 0);

  const s3 = evaluateMepGrowth(timeline, 0.7);
  assert.equal(s3.activeStage.id, "plumbing");
  assert.ok(s3.plumbingProgress > 0 && s3.heatingProgress === 0);

  const s4 = evaluateMepGrowth(timeline, 0.95);
  assert.equal(s4.activeStage.id, "heating_furniture");
  assert.equal(s4.plumbingProgress, 1);
  assert.ok(s4.heatingProgress > 0.8 && s4.furnitureProgress > 0.5);
});

test("Stage 10: Standalone agent tools (generate_ai_render, virtual_stage_room) validate & return structured briefs", () => {
  assert.equal(AI_RENDER_TOOL_DEFS.length, 2);
  assert.equal(isAiRenderTool("generate_ai_render"), true);
  assert.equal(isAiRenderTool("virtual_stage_room"), true);
  assert.equal(isAiRenderTool("unknown_tool"), false);

  const fp = loadFloorplan("sg-hdb-4rm");
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const design: Design = {
    id: "tool-test-d1",
    createdAt: Date.now(),
    market: "SG",
    lang: "en",
    floorplanId: fp.id,
    placements: [],
    messages: [],
    notes: [],
  };

  const okRes = runAiRenderTool(
    "generate_ai_render",
    { room_id: living.id, style: "japandi", prompt_override: "warm tatami glow" },
    { design },
  );
  assert.equal(okRes.ok, true);
  assert.match(okRes.summary, /Japandi/);

  const badRoom = runAiRenderTool("generate_ai_render", { room_id: "nonexistent", style: "cream_wood" }, { design });
  assert.equal(badRoom.ok, false);

  const outOfScope = runAiRenderTool(
    "generate_ai_render",
    { room_id: living.id, style: "cream_wood" },
    { design, scope: ["other-room"] },
  );
  assert.equal(outOfScope.ok, false);

  const stageRes = runAiRenderTool(
    "virtual_stage_room",
    { room_kind: "bedroom", style: "light_french", room_area_m2: 16 },
    { design },
  );
  assert.equal(stageRes.ok, true);
  assert.match(stageRes.summary, /Light French/);
});

test("Stage 10: /api/designs/[id]/ai-render validates inputs, executes Studio Preview fallback, and tracks history", async () => {
  const prevRateLimit = process.env.RATE_LIMIT;
  const prevApiKey = process.env.AI_RENDER_API_KEY;
  process.env.RATE_LIMIT = "0";
  delete process.env.AI_RENDER_API_KEY;

  const { AUTH_COOKIE, authenticateUser, createAuthSession, ensureDefaultAdmin } = await import("../src/lib/auth");
  ensureDefaultAdmin();
  const owner = authenticateUser("admin", "123456");
  assert.ok(owner);
  const ownerCookie = `${AUTH_COOKIE}=${createAuthSession(owner.id).token}`;

  const { home, design } = await createHome({
    name: "Stage 10 API Test Home",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: owner.id,
  });

  try {
    const loaded = await loadDesign(design.id);
    assert.ok(loaded);
    const srcUrl = await makeSyntheticRoomPngDataUrl(140, 90);

    // Invalid style -> 400
    const badStyleRes = await aiRenderPost(
      new Request(`http://localhost/api/designs/${design.id}/ai-render`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({ kind: "fast_render", roomId: "living", style: "invalid_style", sourceImageDataUrl: srcUrl }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(badStyleRes.status, 400);

    // Valid fast render -> 200 studio_preview
    const fp = loadFloorplan("sg-hdb-4rm");
    const firstRoomId = fp.rooms[0].id;
    const fastRes = await aiRenderPost(
      new Request(`http://localhost/api/designs/${design.id}/ai-render`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({
          kind: "fast_render",
          roomId: firstRoomId,
          style: "cream_wood",
          sourceImageDataUrl: srcUrl,
        }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(fastRes.status, 200);
    const fastJson = (await fastRes.json()) as { mode: string; afterDataUrl: string; style: string };
    assert.equal(fastJson.mode, "studio_preview");
    assert.equal(fastJson.style, "cream_wood");
    assert.ok(fastJson.afterDataUrl.startsWith("data:image/png;base64,"));

    // Valid Virtual Staging -> 200 + stagingSummary
    const stageRes = await aiRenderPost(
      new Request(`http://localhost/api/designs/${design.id}/ai-render`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({
          kind: "virtual_staging",
          roomKind: "living",
          roomAreaM2: 24,
          style: "modern_minimal",
          rawPhotoDataUrl: srcUrl,
        }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(stageRes.status, 200);
    const stageJson = (await stageRes.json()) as { mode: string; stagingSummary?: { materials: unknown[] } };
    assert.equal(stageJson.mode, "studio_preview");
    assert.equal(stageJson.stagingSummary?.materials.length, 4);

    // GET history lists both recent renders
    const histRes = await aiRenderGet(
      new Request(`http://localhost/api/designs/${design.id}/ai-render`, {
        headers: { cookie: ownerCookie },
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(histRes.status, 200);
    const histJson = (await histRes.json()) as { items: unknown[]; cloudConfigured: boolean };
    assert.ok(histJson.items.length >= 2);
    assert.equal(histJson.cloudConfigured, false);

    // Pure-TS /api/designs/[id]/renders endpoint completes immediately with zero external binaries
    const instantRes = await legacyRenderPost(
      new Request(`http://localhost/api/designs/${design.id}/renders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({ roomId: firstRoomId, quality: "preview" }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(instantRes.status, 200);
    const instantJson = (await instantRes.json()) as { id: string; status: string; mode: string };
    assert.equal(instantJson.status, "done");
    assert.equal(instantJson.mode, "studio_preview");
  } finally {
    await deleteHome(home.id);
    if (prevRateLimit === undefined) delete process.env.RATE_LIMIT;
    else process.env.RATE_LIMIT = prevRateLimit;
    if (prevApiKey !== undefined) process.env.AI_RENDER_API_KEY = prevApiKey;
  }
});
