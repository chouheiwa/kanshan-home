// Item #208: Aliyun OSS + CDN unit & integration tests.
// Run: npx tsx --test scripts/aliyun-oss-cdn.test.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import zlib from "node:zlib";
import sharp from "sharp";
import { POST as videoPost } from "../src/app/api/render/video/route";
import { GET as videoTaskGet } from "../src/app/api/render/video/[taskId]/route";
import { getAssetBaseUrl, resolvePublicAssetUrl } from "../src/lib/home/assetUrl";
import {
  clearVideoTasksForTests,
  readCachedVideoStat,
  videoFileApiUrl,
} from "../src/lib/home/aiVideoRender";
import {
  persistRenderImageToOss,
  saveRenderArtifact,
} from "../src/lib/home/aiRender/store";
import { resolveWholeHouseShowcaseManifest } from "../src/lib/home/wholeHouseShowcase";
import {
  buildOssAuthHeader,
  buildOssObjectRequestUrl,
  isAliyunOssConfigured,
  uploadBufferToOss,
} from "../src/lib/storage/aliyunOss";

function withEnv(overrides: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    prev[key] = process.env[key];
    if (overrides[key] === undefined) delete process.env[key];
    else process.env[key] = overrides[key];
  }
  const restore = () => {
    for (const key of Object.keys(overrides)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  };
  try {
    const res = fn();
    if (res && typeof (res as Promise<void>).then === "function") {
      return (res as Promise<void>).finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

async function makeTestPngDataUrl(rgb: [number, number, number] = [180, 165, 145]): Promise<string> {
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

test("resolvePublicAssetUrl: unset env passthrough, CDN prefixing, trailing slash normalization & route safety", () => {
  // 1. Unset env -> exact passthrough
  withEnv({ NEXT_PUBLIC_ASSET_CDN_URL: undefined }, () => {
    assert.equal(getAssetBaseUrl(), "");
    assert.equal(resolvePublicAssetUrl("/models/Shelf_01/model.glb"), "/models/Shelf_01/model.glb");
    assert.equal(resolvePublicAssetUrl("/demos/minimax-h3-whole-house-showcase.mp4"), "/demos/minimax-h3-whole-house-showcase.mp4");
    assert.equal(resolvePublicAssetUrl("/showcase/hero-living.jpg"), "/showcase/hero-living.jpg");
    assert.equal(resolvePublicAssetUrl("/kanshan/greet.webp"), "/kanshan/greet.webp");
    assert.equal(resolvePublicAssetUrl("/pdf.worker.min.mjs"), "/pdf.worker.min.mjs");
    assert.equal(resolvePublicAssetUrl("/api/render/video/file/abc"), "/api/render/video/file/abc");
  });

  // 2. Configured CDN with trailing slashes -> normalized & only rewrites static asset paths
  withEnv({ NEXT_PUBLIC_ASSET_CDN_URL: "  https://cdn.kanshanhome.chouheiwa.top///  " }, () => {
    assert.equal(getAssetBaseUrl(), "https://cdn.kanshanhome.chouheiwa.top");

    // Rewritten static asset paths
    assert.equal(
      resolvePublicAssetUrl("/models/Shelf_01/model.glb"),
      "https://cdn.kanshanhome.chouheiwa.top/models/Shelf_01/model.glb",
    );
    assert.equal(
      resolvePublicAssetUrl("/demos/minimax-h3-whole-house-showcase.mp4"),
      "https://cdn.kanshanhome.chouheiwa.top/demos/minimax-h3-whole-house-showcase.mp4",
    );
    assert.equal(
      resolvePublicAssetUrl("/showcase/hero-living.jpg"),
      "https://cdn.kanshanhome.chouheiwa.top/showcase/hero-living.jpg",
    );
    assert.equal(
      resolvePublicAssetUrl("/kanshan/brand-icon-128.png"),
      "https://cdn.kanshanhome.chouheiwa.top/kanshan/brand-icon-128.png",
    );
    // PDF worker MUST stay same-origin even when CDN is enabled (browsers reject cross-origin ESM Worker with SecurityError)
    assert.equal(
      resolvePublicAssetUrl("/pdf.worker.min.mjs"),
      "/pdf.worker.min.mjs",
    );

    // Non-rewritten paths (API, page routes, absolute URLs, data/blob URLs)
    assert.equal(resolvePublicAssetUrl("/api/designs/d1/assets/a1"), "/api/designs/d1/assets/a1");
    assert.equal(resolvePublicAssetUrl("/api/render/video/file/abc"), "/api/render/video/file/abc");
    assert.equal(resolvePublicAssetUrl("/studio"), "/studio");
    assert.equal(resolvePublicAssetUrl("https://other.example/foo.glb"), "https://other.example/foo.glb");
    assert.equal(resolvePublicAssetUrl("http://127.0.0.1:3000/a.png"), "http://127.0.0.1:3000/a.png");
    assert.equal(resolvePublicAssetUrl("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
    assert.equal(resolvePublicAssetUrl("blob:https://kanshanhome.chouheiwa.top/123"), "blob:https://kanshanhome.chouheiwa.top/123");
    assert.equal(resolvePublicAssetUrl(""), "");
  });
});

test("resolveWholeHouseShowcaseManifest: respects NEXT_PUBLIC_ASSET_CDN_URL when configured", () => {
  withEnv({ NEXT_PUBLIC_ASSET_CDN_URL: undefined }, () => {
    const local = resolveWholeHouseShowcaseManifest();
    assert.ok(local.videoUrl.startsWith("/demos/"));
    assert.ok(local.posterUrl.startsWith("/demos/"));
    assert.ok(local.input3dUrl.startsWith("/demos/"));
  });

  withEnv({ NEXT_PUBLIC_ASSET_CDN_URL: "https://cdn.kanshanhome.chouheiwa.top/" }, () => {
    const cdn = resolveWholeHouseShowcaseManifest();
    assert.ok(cdn.videoUrl.startsWith("https://cdn.kanshanhome.chouheiwa.top/demos/"));
    assert.ok(cdn.posterUrl.startsWith("https://cdn.kanshanhome.chouheiwa.top/demos/"));
    assert.ok(cdn.input3dUrl.startsWith("https://cdn.kanshanhome.chouheiwa.top/demos/"));
  });
});

test("buildOssAuthHeader: deterministic Aliyun OSS V1 HMAC-SHA1 signature against known test vectors", () => {
  // Vector 1: Standard PUT without Content-MD5 or x-oss-* headers
  const date = "Wed, 08 Dec 2026 15:21:00 GMT";
  const secret = "test-secret-key-0123456789";
  const expectedString1 = `PUT\n\nvideo/mp4\n${date}\n/kanshan-assets/renders/videos/demo.mp4`;
  const expectedSig1 = crypto.createHmac("sha1", secret).update(expectedString1, "utf8").digest("base64");

  const header1 = buildOssAuthHeader({
    method: "put",
    contentType: "video/mp4",
    date,
    bucket: "kanshan-assets",
    objectKey: "/renders/videos/demo.mp4",
    accessKeyId: "LTAI5tTestKeyId",
    accessKeySecret: secret,
  });
  assert.equal(header1, `OSS LTAI5tTestKeyId:${expectedSig1}`);

  // Deterministic across repeated calls & leading-slash invariant
  const header1b = buildOssAuthHeader({
    method: "PUT",
    contentType: "video/mp4",
    date,
    bucket: "kanshan-assets",
    objectKey: "renders/videos/demo.mp4",
    accessKeyId: "LTAI5tTestKeyId",
    accessKeySecret: secret,
  });
  assert.equal(header1, header1b);

  // Vector 2: With Content-MD5 and unsorted x-oss-* headers
  const md5 = "1B2M2Y8AsgTpgAmY7PhCfg==";
  const expectedString2 =
    `PUT\n${md5}\nimage/png\n${date}\nx-oss-meta-author:kanshan\nx-oss-object-acl:public-read\n/kanshan-assets/renders/images/r1.png`;
  const expectedSig2 = crypto.createHmac("sha1", secret).update(expectedString2, "utf8").digest("base64");

  const header2 = buildOssAuthHeader({
    method: "PUT",
    contentMd5: md5,
    contentType: "image/png",
    date,
    bucket: "kanshan-assets",
    objectKey: "renders/images/r1.png",
    accessKeyId: "LTAI5tTestKeyId",
    accessKeySecret: secret,
    ossHeaders: {
      "X-OSS-Object-Acl": "public-read",
      "x-oss-meta-author": " kanshan ",
      "Content-Type": "ignored-non-oss-header",
    },
  });
  assert.equal(header2, `OSS LTAI5tTestKeyId:${expectedSig2}`);

  // Virtual-hosted request URL helper
  assert.equal(
    buildOssObjectRequestUrl(
      { bucket: "kanshan-assets", endpointProtocol: "https:", endpointHost: "oss-cn-beijing-internal.aliyuncs.com" },
      "renders/videos/my clip.mp4",
    ),
    "https://kanshan-assets.oss-cn-beijing-internal.aliyuncs.com/renders/videos/my%20clip.mp4",
  );
});

test("uploadBufferToOss: unconfigured skip, mocked PUT verification, and graceful fallback on 500/network error", async () => {
  // 1. Unconfigured returns null without touching network
  await withEnv(
    {
      ALIYUN_OSS_BUCKET: undefined,
      ALIYUN_OSS_ENDPOINT: undefined,
      ALIYUN_OSS_ACCESS_KEY_ID: undefined,
      ALIYUN_OSS_ACCESS_KEY_SECRET: undefined,
      ALIYUN_OSS_PUBLIC_BASE_URL: undefined,
    },
    async () => {
      assert.equal(isAliyunOssConfigured(), false);
      const res = await uploadBufferToOss({
        objectKey: "renders/images/test.png",
        body: Buffer.from("hello"),
        contentType: "image/png",
      });
      assert.equal(res, null);
    },
  );

  // 2. Configured: mocked fetch verifies virtual-hosted URL, headers, and returned CDN URL
  const origFetch = globalThis.fetch;
  const origWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args);
  };

  try {
    await withEnv(
      {
        ALIYUN_OSS_BUCKET: "kanshan-home-prod",
        ALIYUN_OSS_ENDPOINT: "https://oss-cn-beijing-internal.aliyuncs.com",
        ALIYUN_OSS_ACCESS_KEY_ID: "LTAI5tMockAccessId",
        ALIYUN_OSS_ACCESS_KEY_SECRET: "MockAccessSecretValue",
        ALIYUN_OSS_PUBLIC_BASE_URL: "https://cdn.kanshanhome.chouheiwa.top/",
      },
      async () => {
        assert.equal(isAliyunOssConfigured(), true);

        let capturedUrl = "";
        let capturedInit: RequestInit | undefined;

        globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
          capturedUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
          capturedInit = init;
          return new Response(null, { status: 200 });
        }) as typeof fetch;

        const ok = await uploadBufferToOss({
          objectKey: "renders/videos/abc123.mp4",
          body: Buffer.from("fake-mp4-bytes"),
          contentType: "video/mp4",
          cacheControl: "public, max-age=2592000",
        });

        assert.deepEqual(ok, {
          url: "https://cdn.kanshanhome.chouheiwa.top/renders/videos/abc123.mp4",
          objectKey: "renders/videos/abc123.mp4",
        });
        assert.equal(
          capturedUrl,
          "https://kanshan-home-prod.oss-cn-beijing-internal.aliyuncs.com/renders/videos/abc123.mp4",
        );
        assert.equal(capturedInit?.method, "PUT");
        const hdrs = capturedInit?.headers as Record<string, string>;
        assert.ok(hdrs.Authorization.startsWith("OSS LTAI5tMockAccessId:"));
        assert.ok(hdrs.Date && hdrs.Date.endsWith("GMT"));
        assert.equal(hdrs["Content-Type"], "video/mp4");
        assert.equal(hdrs["Cache-Control"], "public, max-age=2592000");

        // Verify signature matches Date header sent
        const expectedAuth = buildOssAuthHeader({
          method: "PUT",
          contentType: "video/mp4",
          date: hdrs.Date,
          bucket: "kanshan-home-prod",
          objectKey: "renders/videos/abc123.mp4",
          accessKeyId: "LTAI5tMockAccessId",
          accessKeySecret: "MockAccessSecretValue",
        });
        assert.equal(hdrs.Authorization, expectedAuth);

        // 3. Rejects traversal keys cleanly
        const traversal = await uploadBufferToOss({
          objectKey: "../etc/passwd",
          body: Buffer.from("x"),
          contentType: "text/plain",
        });
        assert.equal(traversal, null);

        // 4. Graceful null fallback on HTTP 500
        globalThis.fetch = (async () => new Response("Internal Error", { status: 500, statusText: "Internal Server Error" })) as typeof fetch;
        const fail500 = await uploadBufferToOss({
          objectKey: "renders/images/fail500.png",
          body: Buffer.from("png"),
          contentType: "image/png",
        });
        assert.equal(fail500, null);

        // 5. Graceful null fallback on network exception
        globalThis.fetch = (async () => {
          throw new Error("ECONNRESET");
        }) as typeof fetch;
        const failNet = await uploadBufferToOss({
          objectKey: "renders/images/failnet.png",
          body: Buffer.from("png"),
          contentType: "image/png",
        });
        assert.equal(failNet, null);

        // Ensure secrets were never logged in warnings
        const serializedWarnings = JSON.stringify(warnings);
        assert.equal(serializedWarnings.includes("MockAccessSecretValue"), false);
        assert.equal(serializedWarnings.includes("LTAI5tMockAccessId"), false);
      },
    );
  } finally {
    globalThis.fetch = origFetch;
    console.warn = origWarn;
  }
});

test("Video route integration: exposes CDN URL when OSS succeeds and falls back to /api/render/video/file/[id] when unconfigured", async () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-oss-vid-cache-"));
  const fakeMp4 = Buffer.concat([
    Buffer.from("00000018667479706d703432", "hex"),
    Buffer.alloc(2048, 0x42),
  ]);

  let taskCounter = 0;
  const server = http.createServer((req, res) => {
    if (req.url === "/v1/videos/generations" && req.method === "POST") {
      req.resume();
      req.on("end", () => {
        taskCounter += 1;
        const tid = `vid_oss_test_${taskCounter}`;
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            task_id: tid,
            status: "queued",
            width: 960,
            height: 544,
            fps: 24,
            duration_s: 5.17,
          }),
        );
      });
      return;
    }
    const taskMatch = /^\/v1\/videos\/tasks\/(vid_oss_test_\d+)$/.exec(req.url || "");
    if (taskMatch && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          task_id: taskMatch[1],
          status: "succeeded",
          stage: "done",
          progress: 100,
          width: 960,
          height: 544,
          fps: 24,
          duration_s: 5.17,
        }),
      );
      return;
    }
    const fileMatch = /^\/v1\/videos\/tasks\/(vid_oss_test_\d+)\/file$/.exec(req.url || "");
    if (fileMatch && req.method === "GET") {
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

  const { AUTH_COOKIE, authenticateUser, createAuthSession, ensureDefaultAdmin } = await import("../src/lib/auth");
  ensureDefaultAdmin();
  const owner = authenticateUser("admin", "123456");
  assert.ok(owner);
  const ownerCookie = `${AUTH_COOKIE}=${createAuthSession(owner.id).token}`;
  const sampleImg = await makeTestPngDataUrl();

  const origFetch = globalThis.fetch;

  try {
    // Case A: OSS configured & PUT succeeds -> returns CDN URL + caches ossUrl for subsequent hits
    const ossPutUrls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("oss-cn-beijing.aliyuncs.com") && init?.method === "PUT") {
        ossPutUrls.push(url);
        return new Response(null, { status: 200 });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    await withEnv(
      {
        KANSHAN_VIDEO_CACHE: tmpCache,
        RATE_LIMIT: "0",
        AI_RENDER_API_KEY: "test-oss-key",
        AI_RENDER_BASE_URL: `http://127.0.0.1:${port}`,
        ALIYUN_OSS_BUCKET: "kanshan-assets",
        ALIYUN_OSS_ENDPOINT: "https://oss-cn-beijing.aliyuncs.com",
        ALIYUN_OSS_ACCESS_KEY_ID: "LTAI5tTestVid",
        ALIYUN_OSS_ACCESS_KEY_SECRET: "TestVidSecret",
        ALIYUN_OSS_PUBLIC_BASE_URL: "https://cdn.kanshanhome.chouheiwa.top",
      },
      async () => {
        clearVideoTasksForTests();
        const submitRes = await videoPost(
          new Request("http://localhost/api/render/video", {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie: ownerCookie },
            body: JSON.stringify({
              designId: "oss_design_01",
              cameraKey: "living",
              motionPreset: "push_in",
              duration: 5.0,
              image: sampleImg,
            }),
          }),
        );
        assert.equal(submitRes.status, 202);
        const submitted = (await submitRes.json()) as { taskId: string; cacheKey: string };

        const pollRes = await videoTaskGet(
          new Request(`http://localhost/api/render/video/${submitted.taskId}`, {
            headers: { cookie: ownerCookie },
          }),
          { params: Promise.resolve({ taskId: submitted.taskId }) },
        );
        assert.equal(pollRes.status, 200);
        const done = (await pollRes.json()) as { status: string; videoUrl: string };
        const expectedCdnUrl = `https://cdn.kanshanhome.chouheiwa.top/renders/videos/${submitted.cacheKey}.mp4`;
        assert.equal(done.status, "succeeded");
        assert.equal(done.videoUrl, expectedCdnUrl);
        assert.equal(ossPutUrls.length, 1);
        assert.equal(
          ossPutUrls[0],
          `https://kanshan-assets.oss-cn-beijing.aliyuncs.com/renders/videos/${submitted.cacheKey}.mp4`,
        );

        // Metadata on disk preserves ossUrl
        const stat = readCachedVideoStat(submitted.cacheKey);
        assert.equal(stat?.meta?.ossUrl, expectedCdnUrl);

        // Subsequent cache hit via POST /api/render/video returns the CDN URL directly
        const cacheHitRes = await videoPost(
          new Request("http://localhost/api/render/video", {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie: ownerCookie },
            body: JSON.stringify({
              designId: "oss_design_01",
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
        assert.equal(cacheHitJson.videoUrl, expectedCdnUrl);
      },
    );

    // Case B: OSS unconfigured -> falls back cleanly to /api/render/video/file/[id]
    globalThis.fetch = origFetch;
    await withEnv(
      {
        KANSHAN_VIDEO_CACHE: tmpCache,
        RATE_LIMIT: "0",
        AI_RENDER_API_KEY: "test-oss-key",
        AI_RENDER_BASE_URL: `http://127.0.0.1:${port}`,
        ALIYUN_OSS_BUCKET: undefined,
        ALIYUN_OSS_ENDPOINT: undefined,
        ALIYUN_OSS_ACCESS_KEY_ID: undefined,
        ALIYUN_OSS_ACCESS_KEY_SECRET: undefined,
        ALIYUN_OSS_PUBLIC_BASE_URL: undefined,
      },
      async () => {
        clearVideoTasksForTests();
        const submitRes = await videoPost(
          new Request("http://localhost/api/render/video", {
            method: "POST",
            headers: { "Content-Type": "application/json", cookie: ownerCookie },
            body: JSON.stringify({
              designId: "oss_design_02",
              cameraKey: "bedroom",
              motionPreset: "pan_sweep",
              duration: 5.0,
              image: sampleImg,
            }),
          }),
        );
        assert.equal(submitRes.status, 202);
        const submitted = (await submitRes.json()) as { taskId: string; cacheKey: string };

        const pollRes = await videoTaskGet(
          new Request(`http://localhost/api/render/video/${submitted.taskId}`, {
            headers: { cookie: ownerCookie },
          }),
          { params: Promise.resolve({ taskId: submitted.taskId }) },
        );
        assert.equal(pollRes.status, 200);
        const done = (await pollRes.json()) as { status: string; videoUrl: string };
        assert.equal(done.status, "succeeded");
        assert.equal(done.videoUrl, videoFileApiUrl(submitted.cacheKey));
      },
    );
  } finally {
    globalThis.fetch = origFetch;
    clearVideoTasksForTests();
    server.close();
    fs.rmSync(tmpCache, { recursive: true, force: true });
  }
});

test("AI image render OSS persistence: uploads renders/images/<id>.png when configured and returns null when unconfigured", async () => {
  const tmpRenders = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-oss-img-"));
  const origFetch = globalThis.fetch;
  const pngBuf = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

  try {
    // Unconfigured -> null
    await withEnv(
      {
        KANSHAN_RENDERS: tmpRenders,
        ALIYUN_OSS_BUCKET: undefined,
        ALIYUN_OSS_ENDPOINT: undefined,
        ALIYUN_OSS_ACCESS_KEY_ID: undefined,
        ALIYUN_OSS_ACCESS_KEY_SECRET: undefined,
      },
      async () => {
        const url = await persistRenderImageToOss("air_test_001", pngBuf, "image/png");
        assert.equal(url, null);
      },
    );

    // Configured -> uploads to renders/images/<id>.png and stores cdnUrl on render artifact
    let uploadedKeyUrl = "";
    globalThis.fetch = (async (input: string | URL | Request) => {
      uploadedKeyUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    await withEnv(
      {
        KANSHAN_RENDERS: tmpRenders,
        ALIYUN_OSS_BUCKET: "kanshan-assets",
        ALIYUN_OSS_ENDPOINT: "https://oss-cn-beijing.aliyuncs.com",
        ALIYUN_OSS_ACCESS_KEY_ID: "LTAI5tImgKey",
        ALIYUN_OSS_ACCESS_KEY_SECRET: "ImgSecretKey",
        ALIYUN_OSS_PUBLIC_BASE_URL: "https://cdn.kanshanhome.chouheiwa.top",
      },
      async () => {
        const cdnUrl = await persistRenderImageToOss("air_test_002", pngBuf, "image/png");
        assert.equal(cdnUrl, "https://cdn.kanshanhome.chouheiwa.top/renders/images/air_test_002.png");
        assert.equal(
          uploadedKeyUrl,
          "https://kanshan-assets.oss-cn-beijing.aliyuncs.com/renders/images/air_test_002.png",
        );

        const rec = saveRenderArtifact({
          id: "air_test_002",
          designId: "design_oss_img",
          roomId: "living",
          quality: "ai_fast",
          pngBuffer: pngBuf,
          cdnUrl: cdnUrl ?? undefined,
        });
        assert.equal(rec.cdnUrl, cdnUrl);
      },
    );
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(tmpRenders, { recursive: true, force: true });
  }
});

test("scripts/sync-static-to-oss.mjs: exits 0 cleanly when OSS env vars are unset", () => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.ALIYUN_OSS_BUCKET;
  delete cleanEnv.ALIYUN_OSS_ENDPOINT;
  delete cleanEnv.ALIYUN_OSS_ACCESS_KEY_ID;
  delete cleanEnv.ALIYUN_OSS_ACCESS_KEY_SECRET;
  delete cleanEnv.ALIYUN_OSS_PUBLIC_BASE_URL;

  // Run from an empty temp dir so any local .env.local in repo root does not interfere
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-oss-sync-"));
  try {
    const scriptPath = path.join(process.cwd(), "scripts", "sync-static-to-oss.mjs");
    const result = spawnSync(process.execPath, [scriptPath], {
      cwd: tmpDir,
      env: cleanEnv,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, `expected exit 0, got ${result.status}: ${result.stderr}`);
    assert.match(result.stdout, /skipping static asset sync/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("scripts/sync-static-to-oss.mjs: pre-gzips .glb with Content-Encoding: gzip and compares compressed size on HEAD", async () => {
  const { collectSyncItems, prepareItemPayload, shouldSkipRemote, uploadItem } = await import(
    "./sync-static-to-oss.mjs"
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-oss-glb-"));
  const origFetch = globalThis.fetch;
  try {
    const modelDir = path.join(tmpDir, "public", "models", "test_chair");
    const showcaseDir = path.join(tmpDir, "public", "showcase");
    fs.mkdirSync(modelDir, { recursive: true });
    fs.mkdirSync(showcaseDir, { recursive: true });

    // Highly compressible synthetic GLB payload (starts with glTF magic header)
    const rawGlb = Buffer.concat([
      Buffer.from("glTF", "ascii"),
      Buffer.from("KANSHAN_MESH_VERTEX_DATA_".repeat(500), "utf8"),
    ]);
    const glbPath = path.join(modelDir, "model.glb");
    fs.writeFileSync(glbPath, rawGlb);

    const jpgBytes = Buffer.from("ffd8ffe000104a4649460001", "hex");
    fs.writeFileSync(path.join(showcaseDir, "cover.jpg"), jpgBytes);

    const items = collectSyncItems(tmpDir);
    const glbItem = items.find((it: { objectKey: string }) => it.objectKey === "models/test_chair/model.glb");
    const jpgItem = items.find((it: { objectKey: string }) => it.objectKey === "showcase/cover.jpg");
    assert.ok(glbItem, "expected .glb item to be collected");
    assert.ok(jpgItem, "expected .jpg item to be collected");
    assert.equal(glbItem.preGzip, true);
    assert.equal(glbItem.contentEncoding, "gzip");
    assert.equal(glbItem.contentType, "model/gltf-binary");
    assert.equal(jpgItem.preGzip, false);
    assert.equal(jpgItem.contentEncoding, undefined);

    const payload = prepareItemPayload(glbItem);
    assert.equal(payload.contentEncoding, "gzip");
    assert.ok(payload.size < rawGlb.byteLength, `expected gzipped size (${payload.size}) < raw (${rawGlb.byteLength})`);
    assert.deepEqual(zlib.gunzipSync(payload.body), rawGlb);

    const config = {
      bucket: "kanshan-home-assets",
      endpointProtocol: "https:",
      endpointHost: "oss-cn-beijing-internal.aliyuncs.com",
      accessKeyId: "LTAI5tTestGlb",
      accessKeySecret: "TestGlbSecret",
    };

    // 1. PUT sends Content-Encoding: gzip and compressed body bytes
    let putHeaders: Record<string, string> = {};
    let putBody = Buffer.alloc(0);
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      putHeaders = (init?.headers as Record<string, string>) || {};
      putBody = Buffer.from(init?.body as Uint8Array);
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const bytesSent = await uploadItem(config, glbItem, payload);
    assert.equal(bytesSent, payload.size);
    assert.equal(putHeaders["Content-Type"], "model/gltf-binary");
    assert.equal(putHeaders["Content-Encoding"], "gzip");
    assert.equal(putBody.byteLength, payload.size);
    assert.deepEqual(zlib.gunzipSync(putBody), rawGlb);

    // 2. Non-.glb PUT omits Content-Encoding
    let jpgHeaders: Record<string, string> = {};
    globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
      jpgHeaders = (init?.headers as Record<string, string>) || {};
      return new Response(null, { status: 200 });
    }) as typeof fetch;
    await uploadItem(config, jpgItem);
    assert.equal(jpgHeaders["Content-Encoding"], undefined);

    // 3. HEAD skip matches compressed Content-Length + Content-Encoding: gzip + compressed MD5 ETag
    const compressedMd5 = crypto.createHash("md5").update(payload.body).digest("hex");
    globalThis.fetch = (async () =>
      new Response(null, {
        status: 200,
        headers: {
          "content-length": String(payload.size),
          "content-encoding": "gzip",
          etag: `"${compressedMd5.toUpperCase()}"`,
        },
      })) as typeof fetch;
    assert.equal(await shouldSkipRemote(config, glbItem, payload), true);

    // 4. HEAD does NOT skip if remote is uncompressed (missing Content-Encoding or raw size)
    globalThis.fetch = (async () =>
      new Response(null, {
        status: 200,
        headers: {
          "content-length": String(rawGlb.byteLength),
        },
      })) as typeof fetch;
    assert.equal(await shouldSkipRemote(config, glbItem, payload), false);

    globalThis.fetch = (async () =>
      new Response(null, {
        status: 200,
        headers: {
          "content-length": String(payload.size),
          etag: `"${compressedMd5}"`,
        },
      })) as typeof fetch;
    assert.equal(await shouldSkipRemote(config, glbItem, payload), false);
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
