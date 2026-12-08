// Cinematic 3D AI Render unit & integration tests:
// npx tsx --test scripts/ai-render-cinematic.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { POST as aiRenderPost } from "../src/app/api/designs/[id]/ai-render/route";
import { computeInteriorPhotoCamera } from "../src/lib/home/aiRender";
import {
  DEFAULT_AI_RENDER_SIZE,
  DEFAULT_CLOUD_TIMEOUT_MS,
  getCloudRenderSize,
  getCloudTimeoutMs,
  renderWithProvider,
} from "../src/lib/home/aiRender/provider";
import {
  cloudCacheDir,
  computeCloudRenderCacheKey,
  readCloudRenderCache,
  writeCloudRenderCache,
} from "../src/lib/home/aiRender/store";
import { CATALOG } from "../src/lib/home/catalog";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { pointInPolygon } from "../src/lib/home/layout";
import { createHome, deleteHome } from "../src/lib/home/store";
import type { CatalogItem, Placement, Pt } from "../src/lib/home/types";

async function makePngBuffer(width: number, height: number, rgb: [number, number, number]): Promise<Buffer> {
  const buf = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const accent = x > width * 0.55 && y > height * 0.2 && y < height * 0.65;
      buf[o] = accent ? Math.min(255, rgb[0] + 45) : rgb[0];
      buf[o + 1] = accent ? Math.min(255, rgb[1] + 45) : rgb[1];
      buf[o + 2] = accent ? Math.min(255, rgb[2] + 45) : rgb[2];
      buf[o + 3] = 255;
    }
  }
  return sharp(buf, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

async function makePngDataUrl(width: number, height: number, rgb: [number, number, number]): Promise<string> {
  const png = await makePngBuffer(width, height, rgb);
  return `data:image/png;base64,${png.toString("base64")}`;
}

function pointToSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

function minWallDist(p: Pt, poly: Pt[]): number {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const segD = pointToSegDist(p, poly[i], poly[(i + 1) % poly.length]);
    if (segD < d) d = segD;
  }
  return d;
}

test("Cinematic AI Render: timeout & landscape size defaults and env overrides", () => {
  const prevTimeout = process.env.AI_RENDER_TIMEOUT_MS;
  const prevSize = process.env.AI_RENDER_SIZE;
  try {
    delete process.env.AI_RENDER_TIMEOUT_MS;
    delete process.env.AI_RENDER_SIZE;
    assert.equal(getCloudTimeoutMs(), DEFAULT_CLOUD_TIMEOUT_MS);
    assert.equal(DEFAULT_CLOUD_TIMEOUT_MS, 210_000);
    assert.deepEqual(getCloudRenderSize(), { sizeStr: DEFAULT_AI_RENDER_SIZE, width: 1344, height: 832 });

    // Lower env values respect the 210_000ms MiniMax-H3-Image floor; higher values apply directly
    process.env.AI_RENDER_TIMEOUT_MS = "90000";
    assert.equal(getCloudTimeoutMs(), 210_000);
    process.env.AI_RENDER_TIMEOUT_MS = "240000";
    process.env.AI_RENDER_SIZE = "1280x768";
    assert.equal(getCloudTimeoutMs(), 240_000);
    assert.deepEqual(getCloudRenderSize(), { sizeStr: "1280x768", width: 1280, height: 768 });
  } finally {
    if (prevTimeout === undefined) delete process.env.AI_RENDER_TIMEOUT_MS;
    else process.env.AI_RENDER_TIMEOUT_MS = prevTimeout;
    if (prevSize === undefined) delete process.env.AI_RENDER_SIZE;
    else process.env.AI_RENDER_SIZE = prevSize;
  }
});

test("Cinematic AI Render: provider.ts parses both b64_json and url upstream responses and keeps landscape framing", async () => {
  const b64Png = await makePngBuffer(160, 100, [48, 124, 188]);
  const urlPng = await makePngBuffer(160, 100, [188, 102, 48]);
  const sourceUrl = await makePngDataUrl(640, 400, [215, 205, 192]);

  let mode: "b64" | "url" | "error" = "b64";
  let lastBodyText = "";
  let imageUrlFetchCount = 0;

  const server = http.createServer((req, res) => {
    if (req.url === "/cdn/rendered.png") {
      imageUrlFetchCount += 1;
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(urlPng);
      return;
    }
    if (req.url === "/v1/images/edits" && req.method === "POST") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        lastBodyText = Buffer.concat(chunks).toString("latin1");
        if (mode === "error") {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "GPU busy" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        if (mode === "b64") {
          res.end(JSON.stringify({ data: [{ b64_json: b64Png.toString("base64") }] }));
        } else {
          const addr = server.address();
          const port = typeof addr === "object" && addr ? addr.port : 0;
          res.end(JSON.stringify({ data: [{ url: `http://127.0.0.1:${port}/cdn/rendered.png` }] }));
        }
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  const prevKey = process.env.AI_RENDER_API_KEY;
  const prevBase = process.env.AI_RENDER_BASE_URL;
  const prevModel = process.env.AI_RENDER_MODEL;
  const prevSize = process.env.AI_RENDER_SIZE;

  try {
    process.env.AI_RENDER_API_KEY = "test-cloud-key";
    process.env.AI_RENDER_BASE_URL = `http://127.0.0.1:${port}/v1`;
    process.env.AI_RENDER_MODEL = "realvisxl-v5-controlnet";
    delete process.env.AI_RENDER_SIZE;

    // 1. b64_json response
    mode = "b64";
    const b64Res = await renderWithProvider({
      kind: "fast_render",
      style: "cream_wood",
      sourceDataUrl: sourceUrl,
      prompt: "cinematic warm oak living room",
      negativePrompt: "blurry",
    });
    assert.equal(b64Res.mode, "cloud_ai");
    assert.match(b64Res.afterDataUrl, /^data:image\/png;base64,/);
    assert.match(lastBodyText, /1344x832/);
    assert.match(lastBodyText, /realvisxl-v5-controlnet/);

    // 2. url response (fetches image bytes and normalizes to local PNG data URL)
    mode = "url";
    const urlRes = await renderWithProvider({
      kind: "fast_render",
      style: "warm_evening",
      sourceDataUrl: sourceUrl,
      prompt: "warm evening living room",
      negativePrompt: "blurry",
    });
    assert.equal(urlRes.mode, "cloud_ai");
    assert.equal(imageUrlFetchCount, 1);
    assert.match(urlRes.afterDataUrl, /^data:image\/png;base64,/);
    assert.notEqual(urlRes.afterDataUrl, b64Res.afterDataUrl);

    // 3. Upstream 503 smoothly degrades to studio_preview without throwing
    mode = "error";
    const fallbackRes = await renderWithProvider({
      kind: "fast_render",
      style: "japandi",
      sourceDataUrl: sourceUrl,
      prompt: "japandi bedroom",
      negativePrompt: "blurry",
    });
    assert.equal(fallbackRes.mode, "studio_preview");
    assert.match(fallbackRes.afterDataUrl, /^data:image\/png;base64,/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevKey === undefined) delete process.env.AI_RENDER_API_KEY;
    else process.env.AI_RENDER_API_KEY = prevKey;
    if (prevBase === undefined) delete process.env.AI_RENDER_BASE_URL;
    else process.env.AI_RENDER_BASE_URL = prevBase;
    if (prevModel === undefined) delete process.env.AI_RENDER_MODEL;
    else process.env.AI_RENDER_MODEL = prevModel;
    if (prevSize === undefined) delete process.env.AI_RENDER_SIZE;
    else process.env.AI_RENDER_SIZE = prevSize;
  }
});

test("Cinematic AI Render: persistent disk cache hits with 0 upstream calls, bypassCache refreshes, and studio_preview never pollutes cache", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-cinematic-cache-"));
  const prevRenders = process.env.KANSHAN_RENDERS;
  const prevRate = process.env.RATE_LIMIT;
  const prevKey = process.env.AI_RENDER_API_KEY;
  const prevBase = process.env.AI_RENDER_BASE_URL;
  const prevModel = process.env.AI_RENDER_MODEL;

  let upstreamCalls = 0;
  let shouldFailUpstream = false;

  const server = http.createServer(async (req, res) => {
    if (req.url === "/v1/images/edits" && req.method === "POST") {
      req.resume();
      upstreamCalls += 1;
      if (shouldFailUpstream) {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "colab sleeping" }));
        return;
      }
      // Return distinct PNG per upstream call so we can verify bypassCache actually refreshes
      const png = await makePngBuffer(160, 100, upstreamCalls === 1 ? [34, 150, 100] : [170, 50, 140]);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ b64_json: png.toString("base64") }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  process.env.KANSHAN_RENDERS = tmpDir;
  process.env.RATE_LIMIT = "0";
  process.env.AI_RENDER_API_KEY = "test-cloud-key";
  process.env.AI_RENDER_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.AI_RENDER_MODEL = "realvisxl-v5-test";

  const { AUTH_COOKIE, authenticateUser, createAuthSession, ensureDefaultAdmin } = await import("../src/lib/auth");
  ensureDefaultAdmin();
  const owner = authenticateUser("admin", "123456");
  assert.ok(owner);
  const ownerCookie = `${AUTH_COOKIE}=${createAuthSession(owner.id).token}`;

  const { home, design } = await createHome({
    name: "Cinematic Cache Test Home",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: owner.id,
  });

  try {
    const fp = loadFloorplan("sg-hdb-4rm");
    const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
    const sourceUrl = await makePngDataUrl(240, 150, [210, 200, 186]);

    // Direct invariant: writeCloudRenderCache strictly refuses studio_preview
    const dummyKey = computeCloudRenderCacheKey({
      designStructuralHash: "abc",
      roomId: living.id,
      style: "cream_wood",
      lighting: "default",
      mode: "fast_render",
      normalizedPrompt: "test",
      maskHash: "none",
      modelName: "realvisxl-v5-test",
    });
    const dummyBuf = await makePngBuffer(64, 40, [120, 120, 120]);
    assert.equal(
      writeCloudRenderCache({
        cacheKey: dummyKey,
        mode: "studio_preview",
        kind: "fast_render",
        style: "cream_wood",
        roomId: living.id,
        pngBuffer: dummyBuf,
        providerLabel: "Studio",
        modelName: "realvisxl-v5-test",
      }),
      false,
    );
    assert.equal(readCloudRenderCache(dummyKey), null);

    const makeReq = (extra: Record<string, unknown> = {}) =>
      aiRenderPost(
        new Request(`http://localhost/api/designs/${design.id}/ai-render`, {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: ownerCookie },
          body: JSON.stringify({
            kind: "fast_render",
            roomId: living.id,
            style: "cream_wood",
            sourceImageDataUrl: sourceUrl,
            promptOverride: "Soft morning daylight",
            ...extra,
          }),
        }),
        { params: Promise.resolve({ id: design.id }) },
      );

    // 1st request: cloud cache miss -> calls upstream once, persists to disk
    const r1 = await makeReq();
    assert.equal(r1.status, 200);
    const j1 = (await r1.json()) as { mode: string; cacheHit?: boolean; afterDataUrl: string };
    assert.equal(j1.mode, "cloud_ai");
    assert.equal(j1.cacheHit, false);
    assert.equal(upstreamCalls, 1);
    assert.ok(fs.existsSync(cloudCacheDir()));
    const cachedFilesAfterFirst = fs.readdirSync(cloudCacheDir()).filter((f) => f.endsWith(".png"));
    assert.equal(cachedFilesAfterFirst.length, 1);

    // 2nd request (even with AI_RENDER_API_KEY removed to simulate Colab sleeping):
    // MUST hit persistent disk cache with 0 additional upstream calls!
    delete process.env.AI_RENDER_API_KEY;
    const r2 = await makeReq();
    assert.equal(r2.status, 200);
    const j2 = (await r2.json()) as { mode: string; cacheHit?: boolean; afterDataUrl: string };
    assert.equal(j2.mode, "cloud_ai");
    assert.equal(j2.cacheHit, true);
    assert.equal(j2.afterDataUrl, j1.afterDataUrl);
    assert.equal(upstreamCalls, 1, "expected 0 upstream fetches on persistent cache hit");

    // 3rd request with bypassCache: true -> forces fresh cloud render & updates cache
    process.env.AI_RENDER_API_KEY = "test-cloud-key";
    const r3 = await makeReq({ bypassCache: true });
    assert.equal(r3.status, 200);
    const j3 = (await r3.json()) as { mode: string; cacheHit?: boolean; afterDataUrl: string };
    assert.equal(j3.mode, "cloud_ai");
    assert.equal(j3.cacheHit, false);
    assert.equal(upstreamCalls, 2, "expected bypassCache to invoke upstream cloud provider");
    assert.notEqual(j3.afterDataUrl, j1.afterDataUrl);

    // 4th request with degraded studio_preview (different style while upstream fails):
    // MUST NEVER be written into cloud disk cache!
    shouldFailUpstream = true;
    const r4 = await makeReq({ style: "warm_evening" });
    assert.equal(r4.status, 200);
    const j4 = (await r4.json()) as { mode: string; cacheHit?: boolean };
    assert.equal(j4.mode, "studio_preview");
    assert.equal(j4.cacheHit, false);
    const cachedFilesAfterDegraded = fs.readdirSync(cloudCacheDir()).filter((f) => f.endsWith(".png"));
    assert.equal(
      cachedFilesAfterDegraded.length,
      1,
      "studio_preview fallback must never be persisted into cloud render cache",
    );
  } finally {
    await deleteHome(home.id);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevRenders === undefined) delete process.env.KANSHAN_RENDERS;
    else process.env.KANSHAN_RENDERS = prevRenders;
    if (prevRate === undefined) delete process.env.RATE_LIMIT;
    else process.env.RATE_LIMIT = prevRate;
    if (prevKey === undefined) delete process.env.AI_RENDER_API_KEY;
    else process.env.AI_RENDER_API_KEY = prevKey;
    if (prevBase === undefined) delete process.env.AI_RENDER_BASE_URL;
    else process.env.AI_RENDER_BASE_URL = prevBase;
    if (prevModel === undefined) delete process.env.AI_RENDER_MODEL;
    else process.env.AI_RENDER_MODEL = prevModel;
  }
});

test("Cinematic AI Render: computeInteriorPhotoCamera produces valid non-wall-piercing eye-level cameras across all room types", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const catalogList = CATALOG;
  const catalog = new Map<string, CatalogItem>(catalogList.map((it) => [it.id, it]));

  const sofa = catalogList.find((c) => /sofa/i.test(c.id)) ?? catalogList[0];
  const bed = catalogList.find((c) => /bed/i.test(c.id)) ?? catalogList[0];

  const living = fp.rooms.find((r) => r.kind === "living");
  const bedroom = fp.rooms.find((r) => r.kind === "bedroom");
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen");
  const bathroom = fp.rooms.find((r) => r.kind === "bathroom");
  assert.ok(living && bedroom && kitchen && bathroom, "expected sg-hdb-4rm to have living/bedroom/kitchen/bathroom");

  const centerOf = (poly: Pt[]) => ({
    x: poly.reduce((s, p) => s + p.x, 0) / poly.length,
    z: poly.reduce((s, p) => s + p.z, 0) / poly.length,
  });

  const placements: Placement[] = [
    { uid: "p-living", itemId: sofa.id, roomId: living.id, ...centerOf(living.polygon), rot: 0 },
    { uid: "p-bed", itemId: bed.id, roomId: bedroom.id, ...centerOf(bedroom.polygon), rot: 90 },
  ];

  for (const room of [living, bedroom, kitchen, bathroom]) {
    const spec = computeInteriorPhotoCamera({
      floorplan: fp,
      roomId: room.id,
      placements,
      catalog,
      ceilingH: 2.6,
    });
    assert.ok(spec, `expected camera spec for room ${room.id}`);
    assert.equal(spec.roomId, room.id);
    assert.equal(spec.fallbackToCurrentView, false, `room ${room.id} should not fall back`);
    assert.ok(spec.fov >= 62 && spec.fov <= 66, `expected 62..66° wide-angle FOV for ${room.id}, got ${spec.fov}`);
    assert.ok(spec.pos[1] >= 1.35 && spec.pos[1] <= 1.5, `expected ~1.45m eye height, got ${spec.pos[1]}`);

    const camPt = { x: spec.pos[0], z: spec.pos[2] };
    const tgtPt = { x: spec.target[0], z: spec.target[2] };
    assert.equal(
      pointInPolygon(camPt, room.polygon),
      true,
      `camera for ${room.id} (${camPt.x.toFixed(2)}, ${camPt.z.toFixed(2)}) must lie strictly inside room polygon`,
    );
    const wallClearance = minWallDist(camPt, room.polygon);
    assert.ok(
      wallClearance >= 0.18,
      `camera for ${room.id} too close to wall (clearance=${wallClearance.toFixed(3)}m)`,
    );

    // Verify sightline from camera to target does not pierce any wall
    for (let step = 1; step < 10; step++) {
      const t = step / 10;
      const sample = { x: camPt.x + (tgtPt.x - camPt.x) * t, z: camPt.z + (tgtPt.z - camPt.z) * t };
      assert.equal(
        pointInPolygon(sample, room.polygon),
        true,
        `camera-to-target ray pierced wall in room ${room.id} at t=${t}`,
      );
    }
  }

  // Unknown room -> null
  assert.equal(
    computeInteriorPhotoCamera({ floorplan: fp, roomId: "does-not-exist", placements, catalog }),
    null,
  );

  // Cramped tiny closet -> flags fallbackToCurrentView: true
  const tinyFp = {
    ...fp,
    rooms: [
      {
        id: "tiny-closet",
        kind: "other" as const,
        name: { en: "Closet", "zh-Hans": "储藏间", "zh-Hant": "儲藏間", ja: "収納" },
        area: 0.49,
        polygon: [
          { x: 0, z: 0 },
          { x: 0.7, z: 0 },
          { x: 0.7, z: 0.7 },
          { x: 0, z: 0.7 },
        ],
      },
    ],
  };
  const tinySpec = computeInteriorPhotoCamera({ floorplan: tinyFp, roomId: "tiny-closet", placements: [], catalog });
  assert.ok(tinySpec);
  assert.equal(tinySpec.fallbackToCurrentView, true);
});
