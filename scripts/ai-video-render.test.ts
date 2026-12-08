// Item #202: MiniMax-H3-Image timeout + MiniMax-H3 AI Room Walkthrough Video unit & integration tests.
// Run: npx tsx --test scripts/ai-video-render.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { POST as videoPost } from "../src/app/api/render/video/route";
import { GET as videoTaskGet } from "../src/app/api/render/video/[taskId]/route";
import { GET as videoFileGet, HEAD as videoFileHead } from "../src/app/api/render/video/file/[id]/route";
import { T } from "../src/components/home/i18n";
import {
  DEFAULT_CLOUD_TIMEOUT_MS,
  MIN_CLOUD_TIMEOUT_MS,
  getCloudTimeoutMs,
  resolveAiRenderV1BaseUrl,
} from "../src/lib/home/aiRender/provider";
import {
  MINIMAX_H3_VIDEO_MODEL,
  SHOWCASE_DEMO_POSTER_URL,
  SHOWCASE_DEMO_VIDEO_URL,
  VIDEO_MOTION_PRESET_INFO,
  VIDEO_MOTION_PRESETS,
  VIDEO_PROGRESS_STEPS,
  VIDEO_STAGE_LABELS,
  VIDEO_TASK_STAGES,
  clearVideoTasksForTests,
  computeVideoCacheKey,
  getVideoStageLabel,
  isValidVideoCacheKey,
  isValidVideoTaskId,
  parseHttpRange,
  resolveCachedVideoPath,
  writeCachedVideoAtomic,
} from "../src/lib/home/aiVideoRender";
import { LANGS } from "../src/lib/home/types";

const FORBIDDEN_BRAND_RE = /酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|シムズ|\bBlender\b/i;

async function makeTestPngDataUrl(rgb: [number, number, number] = [196, 178, 152]): Promise<string> {
  const buf = Buffer.alloc(64 * 40 * 4);
  for (let i = 0; i < 64 * 40; i++) {
    buf[i * 4] = rgb[0];
    buf[i * 4 + 1] = rgb[1];
    buf[i * 4 + 2] = rgb[2];
    buf[i * 4 + 3] = 255;
  }
  const png = await sharp(buf, { raw: { width: 64, height: 40, channels: 4 } }).png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

test("MiniMax-H3-Image: default & floor timeout is >= 210_000ms and base URL normalizes /v1", () => {
  const prevTimeout = process.env.AI_RENDER_TIMEOUT_MS;
  try {
    delete process.env.AI_RENDER_TIMEOUT_MS;
    assert.ok(DEFAULT_CLOUD_TIMEOUT_MS >= 210_000, `expected default timeout >= 210_000, got ${DEFAULT_CLOUD_TIMEOUT_MS}`);
    assert.ok(MIN_CLOUD_TIMEOUT_MS >= 210_000);
    assert.equal(getCloudTimeoutMs(), 210_000);

    // Undersized legacy env values are clamped up to 210_000ms floor
    process.env.AI_RENDER_TIMEOUT_MS = "65000";
    assert.equal(getCloudTimeoutMs(), 210_000);

    // Larger explicit timeout is respected
    process.env.AI_RENDER_TIMEOUT_MS = "260000";
    assert.equal(getCloudTimeoutMs(), 260_000);

    // URL normalization supports both bare origin and /v1 suffix
    assert.equal(resolveAiRenderV1BaseUrl("http://127.0.0.1:8788"), "http://127.0.0.1:8788/v1");
    assert.equal(resolveAiRenderV1BaseUrl("http://127.0.0.1:8788/"), "http://127.0.0.1:8788/v1");
    assert.equal(resolveAiRenderV1BaseUrl("http://127.0.0.1:8788/v1"), "http://127.0.0.1:8788/v1");
  } finally {
    if (prevTimeout === undefined) delete process.env.AI_RENDER_TIMEOUT_MS;
    else process.env.AI_RENDER_TIMEOUT_MS = prevTimeout;
  }
});

test("MiniMax-H3 Video: deterministic SHA-256 cache key & path traversal rejection", () => {
  const k1 = computeVideoCacheKey({
    designId: "d_demo_01",
    cameraKey: "living",
    motionPreset: "push_in",
    duration: 5.0,
    hasLastFrame: false,
  });
  const k2 = computeVideoCacheKey({
    designId: "d_demo_01",
    cameraKey: "living",
    motionPreset: "push_in",
    duration: 5,
    hasLastFrame: false,
  });
  const k3 = computeVideoCacheKey({
    designId: "d_demo_01",
    cameraKey: "living",
    motionPreset: "pan_sweep",
    duration: 5.0,
    hasLastFrame: false,
  });
  const k4 = computeVideoCacheKey({
    designId: "d_demo_01",
    cameraKey: "living",
    motionPreset: "first_last_flythrough",
    duration: 5.0,
    hasLastFrame: true,
  });

  assert.equal(k1, k2, "identical parameters must produce identical cache key");
  assert.notEqual(k1, k3, "changing motion preset must change cache key");
  assert.notEqual(k1, k4, "changing hasLastFrame must change cache key");
  assert.equal(isValidVideoCacheKey(k1), true);
  assert.match(k1, /^[a-f0-9]{64}$/);
  assert.ok(resolveCachedVideoPath(k1)?.endsWith(`${path.sep}${k1}.mp4`));

  // Path traversal & invalid cache keys strictly rejected
  const badKeys = [
    "",
    "../secret",
    "..\\secret",
    "/etc/passwd",
    `${k1.slice(0, 62)}..`,
    `${k1}/../evil`,
    `${k1}\0.mp4`,
    "ABCDEF".repeat(10) + "ABCD", // uppercase not allowed
    "short123",
  ];
  for (const bad of badKeys) {
    assert.equal(isValidVideoCacheKey(bad), false, `expected invalid cache key: ${bad}`);
    assert.equal(resolveCachedVideoPath(bad), null, `expected null resolved path for: ${bad}`);
  }

  // Valid vs invalid task IDs
  assert.equal(isValidVideoTaskId("vid_abc123_XYZ-9"), true);
  assert.equal(isValidVideoTaskId("../vid_123"), false);
  assert.equal(isValidVideoTaskId("task_123"), false);
  assert.equal(isValidVideoTaskId("vid_a"), false);
  assert.equal(isValidVideoTaskId("vid_123/file"), false);
});

test("MiniMax-H3 Video: 4-language stage labels, presets, and i18n keys are complete with zero brand leaks", () => {
  for (const stage of VIDEO_TASK_STAGES) {
    assert.ok(VIDEO_STAGE_LABELS[stage], `missing stage entry for ${stage}`);
    for (const lang of LANGS) {
      const label = getVideoStageLabel(stage, lang);
      assert.equal(typeof label, "string");
      assert.ok(label.trim().length > 0, `empty stage label for ${stage}[${lang}]`);
      assert.equal(FORBIDDEN_BRAND_RE.test(label), false, `forbidden brand word in ${stage}[${lang}]: ${label}`);
    }
  }
  // Fallback for unknown stage never returns undefined
  for (const lang of LANGS) {
    assert.ok(getVideoStageLabel("unknown_stage_xyz", lang).length > 0);
    assert.ok(getVideoStageLabel(undefined, lang).length > 0);
  }

  for (const preset of VIDEO_MOTION_PRESETS) {
    const info = VIDEO_MOTION_PRESET_INFO[preset];
    for (const lang of LANGS) {
      assert.ok(info.label[lang].trim().length > 0);
      assert.ok(info.blurb[lang].trim().length > 0);
      assert.ok(info.badge[lang].trim().length > 0);
      assert.equal(FORBIDDEN_BRAND_RE.test(info.label[lang] + info.blurb[lang]), false);
    }
  }

  for (const step of VIDEO_PROGRESS_STEPS) {
    for (const lang of LANGS) {
      assert.ok(step.label[lang].trim().length > 0);
    }
  }

  // Verify key i18n entries for MiniMax-H3 Image & Video across all 4 languages
  const requiredI18nKeys: Array<keyof typeof T> = [
    "renderTabAiVideo",
    "aiRenderEngineImageBadge",
    "aiRenderEngineVideoBadge",
    "aiVideoSpecBadge",
    "aiVideoShowcaseCaption",
    "aiVideoDownloadMp4Btn",
  ];
  for (const key of requiredI18nKeys) {
    for (const lang of LANGS) {
      const text = T[key][lang];
      assert.ok(text && text.trim().length > 0, `missing T.${key}[${lang}]`);
      assert.equal(FORBIDDEN_BRAND_RE.test(text), false, `forbidden brand in T.${key}[${lang}]`);
    }
  }

  // Verify bundled real showcase demo media assets exist on disk
  assert.equal(
    fs.existsSync(path.join(process.cwd(), "public", SHOWCASE_DEMO_VIDEO_URL.replace(/^\/+/, ""))),
    true,
    "public/demos/minimax-h3-living-showcase.mp4 must exist",
  );
  assert.equal(
    fs.existsSync(path.join(process.cwd(), "public", SHOWCASE_DEMO_POSTER_URL.replace(/^\/+/, ""))),
    true,
    "public/demos/minimax-h3-living-poster.jpg must exist",
  );
});

test("MiniMax-H3 Video: HTTP Range header parsing and boundary validation", () => {
  assert.equal(parseHttpRange(null, 1000), null);
  assert.equal(parseHttpRange("", 1000), null);

  assert.deepEqual(parseHttpRange("bytes=0-99", 1000), {
    ok: true,
    start: 0,
    end: 99,
    chunkSize: 100,
    totalSize: 1000,
  });

  assert.deepEqual(parseHttpRange("bytes=500-", 1000), {
    ok: true,
    start: 500,
    end: 999,
    chunkSize: 500,
    totalSize: 1000,
  });

  assert.deepEqual(parseHttpRange("bytes=-200", 1000), {
    ok: true,
    start: 800,
    end: 999,
    chunkSize: 200,
    totalSize: 1000,
  });

  // End beyond file length clamps to totalSize - 1
  assert.deepEqual(parseHttpRange("bytes=900-5000", 1000), {
    ok: true,
    start: 900,
    end: 999,
    chunkSize: 100,
    totalSize: 1000,
  });

  // Out-of-bounds / malformed / inverted / multi-range -> unsatisfiable (416)
  for (const invalid of ["bytes=1000-1050", "bytes=500-200", "bytes=abc-def", "bytes=0-10,20-30", "items=0-10", "bytes=-0"]) {
    const parsed = parseHttpRange(invalid, 1000);
    assert.ok(parsed && !parsed.ok && parsed.unsatisfiable, `expected unsatisfiable for ${invalid}`);
  }
});

test("POST /api/render/video: showcase demo instant playback without login vs 401 auth gate on custom requests + full async proxy & Range streaming", async () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-video-cache-"));
  const prevCache = process.env.KANSHAN_VIDEO_CACHE;
  const prevRate = process.env.RATE_LIMIT;
  const prevKey = process.env.AI_RENDER_API_KEY;
  const prevBase = process.env.AI_RENDER_BASE_URL;

  const fakeMp4 = Buffer.concat([
    Buffer.from("00000018667479706d703432", "hex"),
    Buffer.alloc(4096, 0x5a),
  ]);
  let upstreamSubmitCalls = 0;
  let pollCount = 0;

  const server = http.createServer((req, res) => {
    if (req.url === "/v1/videos/generations" && req.method === "POST") {
      req.resume();
      req.on("end", () => {
        upstreamSubmitCalls += 1;
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            task_id: "vid_test_h3_001",
            status: "queued",
            width: 960,
            height: 544,
            num_frames: 124,
            fps: 24,
            duration_s: 5.17,
            status_url: "/v1/videos/tasks/vid_test_h3_001",
            video_url: "/v1/videos/tasks/vid_test_h3_001/file",
          }),
        );
      });
      return;
    }
    if (req.url === "/v1/videos/tasks/vid_test_h3_001" && req.method === "GET") {
      pollCount += 1;
      res.writeHead(200, { "Content-Type": "application/json" });
      if (pollCount === 1) {
        res.end(
          JSON.stringify({
            task_id: "vid_test_h3_001",
            status: "running",
            stage: "denoising",
            progress: 64,
            elapsed_s: 42.5,
            width: 960,
            height: 544,
            duration_s: 5.17,
            error: null,
          }),
        );
      } else {
        res.end(
          JSON.stringify({
            task_id: "vid_test_h3_001",
            status: "succeeded",
            stage: "done",
            progress: 100,
            elapsed_s: 75.3,
            width: 960,
            height: 544,
            duration_s: 5.17,
            error: null,
            video_url: "/v1/videos/tasks/vid_test_h3_001/file",
          }),
        );
      }
      return;
    }
    if (req.url === "/v1/videos/tasks/vid_test_h3_001/file" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": String(fakeMp4.byteLength) });
      res.end(fakeMp4);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  process.env.KANSHAN_VIDEO_CACHE = tmpCache;
  process.env.RATE_LIMIT = "0";
  process.env.AI_RENDER_API_KEY = "test-h3-key";
  process.env.AI_RENDER_BASE_URL = `http://127.0.0.1:${port}`;
  clearVideoTasksForTests();

  try {
    const sampleImg = await makeTestPngDataUrl();

    // 1. Showcase demo instant playback requires NO login
    const showcaseRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showcaseDemo: true }),
      }),
    );
    assert.equal(showcaseRes.status, 200);
    const showcaseJson = (await showcaseRes.json()) as {
      status: string;
      cached: boolean;
      videoUrl: string;
      model: string;
      durationSec: number;
    };
    assert.equal(showcaseJson.status, "succeeded");
    assert.equal(showcaseJson.cached, true);
    assert.equal(showcaseJson.videoUrl, SHOWCASE_DEMO_VIDEO_URL);
    assert.equal(showcaseJson.model, MINIMAX_H3_VIDEO_MODEL);
    assert.equal(showcaseJson.durationSec, 5.17);
    assert.equal(upstreamSubmitCalls, 0);

    // 2. Unauthenticated custom room video request MUST return 401 AUTH_REQUIRED
    const unauthRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          designId: "custom_design_01",
          cameraKey: "bedroom",
          motionPreset: "push_in",
          image: sampleImg,
        }),
      }),
    );
    assert.equal(unauthRes.status, 401);
    const unauthJson = (await unauthRes.json()) as { code?: string; error?: string };
    assert.equal(unauthJson.code, "AUTH_REQUIRED");
    assert.ok(unauthJson.error && unauthJson.error.includes("登录"));
    assert.equal(upstreamSubmitCalls, 0);

    // 3. Authenticated owner submits custom video task -> 202 Accepted
    const { AUTH_COOKIE, authenticateUser, createAuthSession, ensureDefaultAdmin } = await import("../src/lib/auth");
    ensureDefaultAdmin();
    const owner = authenticateUser("admin", "123456");
    assert.ok(owner);
    const ownerCookie = `${AUTH_COOKIE}=${createAuthSession(owner.id).token}`;

    const submitRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({
          designId: "custom_design_01",
          cameraKey: "living",
          motionPreset: "push_in",
          duration: 5.0,
          image: sampleImg,
        }),
      }),
    );
    assert.equal(submitRes.status, 202);
    const submitJson = (await submitRes.json()) as { taskId: string; cacheKey: string; status: string };
    assert.equal(submitJson.taskId, "vid_test_h3_001");
    assert.equal(submitJson.status, "queued");
    assert.equal(isValidVideoCacheKey(submitJson.cacheKey), true);
    assert.equal(upstreamSubmitCalls, 1);

    // 4. Poll 1: running denoising stage
    const poll1 = await videoTaskGet(
      new Request(`http://localhost/api/render/video/${submitJson.taskId}`, {
        headers: { cookie: ownerCookie },
      }),
      { params: Promise.resolve({ taskId: submitJson.taskId }) },
    );
    assert.equal(poll1.status, 200);
    const poll1Json = (await poll1.json()) as { status: string; stage: string; progress: number; elapsedSec: number };
    assert.equal(poll1Json.status, "running");
    assert.equal(poll1Json.stage, "denoising");
    assert.equal(poll1Json.progress, 64);
    assert.equal(poll1Json.elapsedSec, 42.5);

    // 5. Poll 2: succeeded -> downloads MP4 & persists atomically to cache
    const poll2 = await videoTaskGet(
      new Request(`http://localhost/api/render/video/${submitJson.taskId}`, {
        headers: { cookie: ownerCookie },
      }),
      { params: Promise.resolve({ taskId: submitJson.taskId }) },
    );
    assert.equal(poll2.status, 200);
    const poll2Json = (await poll2.json()) as { status: string; stage: string; progress: number; videoUrl: string };
    assert.equal(poll2Json.status, "succeeded");
    assert.equal(poll2Json.stage, "done");
    assert.equal(poll2Json.progress, 100);
    assert.equal(poll2Json.videoUrl, `/api/render/video/file/${submitJson.cacheKey}`);

    // 6. Repeat POST with same params hits persistent disk cache (200 OK, 0 new upstream calls)
    const cacheHitRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({
          designId: "custom_design_01",
          cameraKey: "living",
          motionPreset: "push_in",
          duration: 5.0,
          image: sampleImg,
        }),
      }),
    );
    assert.equal(cacheHitRes.status, 200);
    const cacheHitJson = (await cacheHitRes.json()) as { cached: boolean; videoUrl: string };
    assert.equal(cacheHitJson.cached, true);
    assert.equal(cacheHitJson.videoUrl, `/api/render/video/file/${submitJson.cacheKey}`);
    assert.equal(upstreamSubmitCalls, 1);

    // 7. File streaming route supports 200, 206 Partial Content, HEAD, 416, and path traversal rejection
    const fullFile = await videoFileGet(
      new Request(`http://localhost/api/render/video/file/${submitJson.cacheKey}`),
      { params: Promise.resolve({ id: submitJson.cacheKey }) },
    );
    assert.equal(fullFile.status, 200);
    assert.equal(fullFile.headers.get("content-type"), "video/mp4");
    assert.equal(fullFile.headers.get("accept-ranges"), "bytes");
    assert.equal((await fullFile.arrayBuffer()).byteLength, fakeMp4.byteLength);

    const partialFile = await videoFileGet(
      new Request(`http://localhost/api/render/video/file/${submitJson.cacheKey}`, {
        headers: { Range: "bytes=0-127" },
      }),
      { params: Promise.resolve({ id: submitJson.cacheKey }) },
    );
    assert.equal(partialFile.status, 206);
    assert.equal(partialFile.headers.get("content-range"), `bytes 0-127/${fakeMp4.byteLength}`);
    assert.equal(partialFile.headers.get("content-length"), "128");
    assert.equal((await partialFile.arrayBuffer()).byteLength, 128);

    const headPartial = await videoFileHead(
      new Request(`http://localhost/api/render/video/file/${submitJson.cacheKey}`, {
        method: "HEAD",
        headers: { Range: "bytes=10-29" },
      }),
      { params: Promise.resolve({ id: submitJson.cacheKey }) },
    );
    assert.equal(headPartial.status, 206);
    assert.equal(headPartial.headers.get("content-length"), "20");

    const badRange = await videoFileGet(
      new Request(`http://localhost/api/render/video/file/${submitJson.cacheKey}`, {
        headers: { Range: `bytes=${fakeMp4.byteLength + 100}-${fakeMp4.byteLength + 200}` },
      }),
      { params: Promise.resolve({ id: submitJson.cacheKey }) },
    );
    assert.equal(badRange.status, 416);

    const traversal = await videoFileGet(
      new Request("http://localhost/api/render/video/file/..%2F..%2Fetc%2Fpasswd"),
      { params: Promise.resolve({ id: "../../etc/passwd" }) },
    );
    assert.equal(traversal.status, 400);

    // Direct atomic write helper sanity check
    const extraKey = computeVideoCacheKey({
      designId: "d_atomic",
      cameraKey: "kitchen",
      motionPreset: "pan_sweep",
      duration: 5.0,
      hasLastFrame: false,
    });
    const wrote = writeCachedVideoAtomic(extraKey, fakeMp4, { designId: "d_atomic" });
    assert.equal(wrote.ok, true);
    assert.ok(wrote.filePath && fs.existsSync(wrote.filePath));
  } finally {
    clearVideoTasksForTests();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpCache, { recursive: true, force: true });
    if (prevCache === undefined) delete process.env.KANSHAN_VIDEO_CACHE;
    else process.env.KANSHAN_VIDEO_CACHE = prevCache;
    if (prevRate === undefined) delete process.env.RATE_LIMIT;
    else process.env.RATE_LIMIT = prevRate;
    if (prevKey === undefined) delete process.env.AI_RENDER_API_KEY;
    else process.env.AI_RENDER_API_KEY = prevKey;
    if (prevBase === undefined) delete process.env.AI_RENDER_BASE_URL;
    else process.env.AI_RENDER_BASE_URL = prevBase;
  }
});
