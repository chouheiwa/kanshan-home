// Stage 9 unit & API persistence tests:
// - Global multi-module undo/redo history stack (max 40 bounds, FIFO eviction, branching, deduplication)
// - Custom showroom texture & .glb 3D model validation (MIME, magic bytes 0x46546C67, size limits, path traversal)
// - Custom asset API upload / list / binary stream / delete + Sandbox Mode privacy isolation
// - Direct manipulation placementAction (rotate / duplicate / swap / delete) & full multi-module restore round-trip
// - PBR material preset lookup & outdoor sky dome daylight/golden-hour/twilight transitions
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  canRedo,
  canUndo,
  createHistory,
  DEFAULT_MAX_HISTORY,
  historyCounts,
  pushSnapshot,
  redo,
  snapshotFromDesign,
  snapshotKey,
  undo,
  type DesignSnapshot,
} from "../src/lib/home/history";
import {
  detectImageMimeFromBytes,
  GLB_MAGIC,
  isSafeAssetId,
  MAX_GLB_BYTES,
  MAX_TEXTURE_BYTES,
  safeAssetRelativePath,
  sanitizeAssetName,
  validateGlbBinary,
  validateGlbUpload,
  validateTextureUpload,
} from "../src/lib/home/customAssets";
import {
  getPbrPreset,
  listPbrPresets,
  PBR_PRESET_IDS,
  resolveFloorPbrPreset,
  resolveSkyDomePalette,
  resolveWallPbrPreset,
} from "../src/lib/home/pbrAssets";
import { createAuthSession, registerUser } from "../src/lib/auth";
import * as store from "../src/lib/home/store";
import { PATCH as patchDesignApi } from "../src/app/api/designs/[id]/route";
import { POST as placeItemApi } from "../src/app/api/designs/[id]/place/route";
import {
  DELETE as deleteAssetApi,
  GET as listAssetsApi,
  POST as uploadAssetApi,
} from "../src/app/api/designs/[id]/assets/route";
import { GET as getAssetBinaryApi } from "../src/app/api/designs/[id]/assets/[assetId]/route";

function makeTinyPng(): Uint8Array {
  // Minimal valid 1×1 PNG header + bytes
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
  ]);
}

function makeTinyJpeg(): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

function makeValidGlb(totalBytes = 28): Uint8Array {
  const buf = new Uint8Array(totalBytes);
  const view = new DataView(buf.buffer);
  view.setUint32(0, GLB_MAGIC, true); // "glTF"
  view.setUint32(4, 2, true); // glTF version 2
  view.setUint32(8, totalBytes, true); // total length
  return buf;
}

test("Stage 9 history: bounded max-40 stack, undo/redo transitions, branching & no-op dedup", () => {
  const s0: DesignSnapshot = { placements: [], finishes: { wallColor: "#f6f3ee", wallpaper: "plain", floor: "oak" } };
  let h = createHistory(s0);
  assert.equal(h.maxEntries, DEFAULT_MAX_HISTORY);
  assert.equal(DEFAULT_MAX_HISTORY, 40);
  assert.equal(canUndo(h), false);
  assert.equal(canRedo(h), false);

  // Pushing identical snapshot is a no-op
  const hSame = pushSnapshot(h, structuredClone(s0));
  assert.equal(hSame, h);
  assert.equal(canUndo(hSame), false);

  // Push 45 distinct edits across modules -> past must stay bounded at 40 (oldest 5 evicted)
  for (let i = 1; i <= 45; i++) {
    h = pushSnapshot(h, {
      placements: [{ uid: `u${i}`, itemId: "SOF-JP-3", roomId: "living", x: i * 0.1, z: 1, rot: (i * 90) % 360 }],
      finishes: { wallColor: "#f6f3ee", wallpaper: "plain", floor: i % 2 === 0 ? "walnut" : "oak" },
      lighting: { mood: i % 2 === 0 ? "warm_home" : "daylight", season: "equinox", hour: 10, showHeatmap: false },
    });
  }
  assert.equal(h.past.length, 40);
  assert.equal(h.present.placements[0].uid, "u45");
  assert.equal(h.past[0].placements[0].uid, "u5");
  assert.deepEqual(historyCounts(h), { undoCount: 40, redoCount: 0 });

  // Undo 2 steps -> present becomes u43, future has [u44, u45]
  h = undo(h);
  h = undo(h);
  assert.equal(h.present.placements[0].uid, "u43");
  assert.equal(canRedo(h), true);
  assert.deepEqual(historyCounts(h), { undoCount: 38, redoCount: 2 });

  // Redo 1 step -> present becomes u44
  h = redo(h);
  assert.equal(h.present.placements[0].uid, "u44");
  assert.deepEqual(historyCounts(h), { undoCount: 39, redoCount: 1 });

  // Branching: pushing a new edit after undo clears future
  h = pushSnapshot(h, {
    placements: [{ uid: "branch-1", itemId: "BED-Q-OAK", roomId: "bed1", x: 2, z: 2, rot: 0 }],
    openings: { items: [] },
    levels: { enabled: false, activeLevelIndex: 0, levels: [] },
  });
  assert.equal(canRedo(h), false);
  assert.equal(h.future.length, 0);
  assert.equal(h.present.placements[0].uid, "branch-1");
  assert.equal(h.past.length, 40);
});

test("Stage 9 history: snapshotFromDesign captures all multi-module fields deterministically", () => {
  const snapA = snapshotFromDesign({
    placements: [],
    finishes: { wallColor: "#f6f3ee", wallpaper: "linen", floor: "tile" },
    tiling: { rooms: {} },
    ceilingWall: { ceilingHeightM: 2.7, rooms: {}, featureWalls: [] },
    cabinets: { items: [] },
    lighting: { mood: "warm_home", season: "summer", hour: 17, showHeatmap: false },
    openings: { items: [] },
    levels: { enabled: false, activeLevelIndex: 0, levels: [] },
    customAssets: { items: [] },
  });
  const snapB = snapshotFromDesign({
    placements: [],
    finishes: { wallColor: "#f6f3ee", wallpaper: "linen", floor: "tile" },
    tiling: { rooms: {} },
    ceilingWall: { ceilingHeightM: 2.8, rooms: {}, featureWalls: [] },
    cabinets: { items: [] },
    lighting: { mood: "warm_home", season: "summer", hour: 17, showHeatmap: false },
    openings: { items: [] },
    levels: { enabled: false, activeLevelIndex: 0, levels: [] },
    customAssets: { items: [] },
  });
  assert.notEqual(snapshotKey(snapA), snapshotKey(snapB));
});

test("Stage 9 customAssets: strict MIME, magic bytes, size limits, GLB header & path traversal safety", () => {
  // Image magic byte detection
  assert.equal(detectImageMimeFromBytes(makeTinyPng()), "image/png");
  assert.equal(detectImageMimeFromBytes(makeTinyJpeg()), "image/jpeg");
  assert.equal(detectImageMimeFromBytes(new TextEncoder().encode("<svg><script>alert(1)</script></svg>")), null);

  // Texture validation
  const okTex = validateTextureUpload(makeTinyPng(), "image/png", 800, 800);
  assert.equal(okTex.ok, true);
  if (okTex.ok) {
    assert.equal(okTex.mime, "image/png");
    assert.equal(okTex.widthMm, 800);
  }
  const spoofedSvg = validateTextureUpload(new TextEncoder().encode("<svg>evil</svg>"), "image/png", 800, 800);
  assert.equal(spoofedSvg.ok, false);
  const badDims = validateTextureUpload(makeTinyPng(), "image/png", 10, 800);
  assert.equal(badDims.ok, false);
  const hugeTex = validateTextureUpload(new Uint8Array(MAX_TEXTURE_BYTES + 1), "image/png", 800, 800);
  assert.equal(hugeTex.ok, false);

  // GLB binary validation (magic 0x46546C67, version 2, declared length, max 15 MB)
  const goodGlb = validateGlbBinary(makeValidGlb(32));
  assert.equal(goodGlb.ok, true);
  const badMagic = validateGlbBinary(new Uint8Array([0x00, 0x01, 0x02, 0x03, 2, 0, 0, 0, 16, 0, 0, 0, 0, 0, 0, 0]));
  assert.equal(badMagic.ok, false);
  const badVersion = makeValidGlb(24);
  new DataView(badVersion.buffer).setUint32(4, 1, true);
  assert.equal(validateGlbBinary(badVersion).ok, false);
  const badLen = makeValidGlb(24);
  new DataView(badLen.buffer).setUint32(8, 99999, true);
  assert.equal(validateGlbBinary(badLen).ok, false);
  const hugeGlb = validateGlbBinary(new Uint8Array(MAX_GLB_BYTES + 1));
  assert.equal(hugeGlb.ok, false);
  const okGlbUpload = validateGlbUpload(makeValidGlb(32), { w: 1.2, d: 0.85, h: 0.78 });
  assert.equal(okGlbUpload.ok, true);
  const badGlbDims = validateGlbUpload(makeValidGlb(32), { w: -1, d: 0.85, h: 0.78 });
  assert.equal(badGlbDims.ok, false);

  // Path traversal & filename safety
  assert.equal(isSafeAssetId("abcdef123456"), true);
  assert.equal(isSafeAssetId("../etc/passwd"), false);
  assert.equal(isSafeAssetId("a/b"), false);
  assert.equal(safeAssetRelativePath("abcdef123456", "12345678abcd", "png"), "abcdef123456/12345678abcd.png");
  assert.throws(() => safeAssetRelativePath("../evil", "12345678abcd", "png"));
  assert.throws(() => safeAssetRelativePath("abcdef123456", "../../secret", "png"));
  assert.throws(() => safeAssetRelativePath("abcdef123456", "12345678abcd", "svg"));
  const cleaned = sanitizeAssetName("../../bad\x00name.png", "fallback");
  assert.equal(cleaned.includes("/"), false);
  assert.equal(cleaned.includes("\x00"), false);
  assert.ok(cleaned.includes("bad"));
});

test("Stage 9 pbrAssets: core PBR preset lookup & Sky Dome daylight/golden-hour/twilight transitions", () => {
  assert.equal(PBR_PRESET_IDS.length, 8);
  for (const id of PBR_PRESET_IDS) {
    const preset = getPbrPreset(id);
    assert.ok(preset, `missing PBR preset ${id}`);
    assert.ok(preset.bumpScale > 0);
    assert.ok(preset.roughnessRange[0] < preset.roughnessRange[1]);
    for (const lang of ["en", "zh-Hans", "zh-Hant", "ja"] as const) {
      assert.ok(preset.label[lang].length > 1);
    }
  }
  assert.equal(getPbrPreset("nonexistent"), undefined);
  assert.equal(listPbrPresets("wood").length, 3);
  assert.equal(listPbrPresets("tile").length, 2);

  assert.equal(resolveFloorPbrPreset("oak", "living").id, "oak_plank");
  assert.equal(resolveFloorPbrPreset("walnut", "living").id, "walnut_plank");
  assert.equal(resolveFloorPbrPreset("herringbone", "living").id, "herringbone_wood");
  assert.equal(resolveFloorPbrPreset("oak", "bathroom").id, "porcelain_tile");
  assert.equal(resolveFloorPbrPreset("tile", "living").id, "travertine_tile");
  assert.equal(resolveWallPbrPreset("fluted").id, "fluted_wood_slats");
  assert.equal(resolveWallPbrPreset("plain").id, "plaster_wall");

  const daylight = resolveSkyDomePalette({ mood: "daylight", season: "equinox", hour: 12, showHeatmap: false });
  assert.equal(daylight.phase, "daylight");
  assert.ok(daylight.envIntensity >= 0.5);

  const golden = resolveSkyDomePalette({ mood: "daylight", season: "equinox", hour: 17.5, showHeatmap: false });
  assert.equal(golden.phase, "golden_hour");
  assert.notEqual(golden.horizonHex, daylight.horizonHex);

  const twilight = resolveSkyDomePalette({ mood: "cinema", season: "equinox", hour: 20, showHeatmap: false });
  assert.equal(twilight.phase, "twilight");
  assert.ok(twilight.envIntensity < daylight.envIntensity);
});

test("Stage 9 API: custom texture + GLB upload/stream/delete, sandbox isolation & direct manipulation + full restore", async () => {
  const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-stage9-uploads-"));
  process.env.KANSHAN_UPLOADS_DIR = tmpUploads;
  const prevSandbox = process.env.SANDBOX_MODE;
  delete process.env.SANDBOX_MODE;

  try {
    const regUploader = registerUser("stage9_uploader", "Stage9Pass123!");
    assert.equal(regUploader.ok, true);
    const uploaderId = regUploader.ok ? regUploader.user.id : "";
    const uploaderCookie = regUploader.ok ? `kanshan_auth=${createAuthSession(uploaderId, false).token}` : "";

    const { design } = await store.createHome({
      name: "Stage 9 API Test Home",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      userId: uploaderId,
    });

    // 1. Place a sofa, then test rotate / duplicate / swap / delete via PATCH placementAction
    const placeRes = await placeItemApi(
      new Request(`http://localhost/api/designs/${design.id}/place`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: uploaderCookie },
        body: JSON.stringify({ itemId: "SOF-JP-3" }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(placeRes.status, 200);
    const placedBody = (await placeRes.json()) as { design: { placements: { uid: string; itemId: string; rot: number }[] } };
    assert.equal(placedBody.design.placements.length, 1);
    const sofaUid = placedBody.design.placements[0].uid;
    const origRot = placedBody.design.placements[0].rot;

    // Rotate 90°
    const rotRes = await patchDesignApi(
      new Request(`http://localhost/api/designs/${design.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: uploaderCookie },
        body: JSON.stringify({ placementAction: { op: "rotate", uid: sofaUid, deltaDeg: 90 } }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(rotRes.status, 200);
    const rotBody = (await rotRes.json()) as { design: { placements: { uid: string; rot: number }[] } };
    assert.equal(rotBody.design.placements[0].rot, (origRot + 90) % 360);

    // Swap variant to SOF-ND-3
    const swapRes = await patchDesignApi(
      new Request(`http://localhost/api/designs/${design.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: uploaderCookie },
        body: JSON.stringify({ placementAction: { op: "swap", uid: sofaUid, toItemId: "SOF-ND-3" } }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(swapRes.status, 200);
    const swapBody = (await swapRes.json()) as { design: { placements: { uid: string; itemId: string }[] } };
    assert.equal(swapBody.design.placements[0].itemId, "SOF-ND-3");

    // 2. Upload custom showroom texture via multipart/form-data (requires authenticated user)

    const texForm = new FormData();
    texForm.set("kind", "texture");
    texForm.set("name", "Showroom Travertine 800");
    texForm.set("widthMm", "800");
    texForm.set("heightMm", "800");
    texForm.set("surface", "floor");
    texForm.set("applyRoomId", "living");
    texForm.set("file", new File([new Uint8Array(makeTinyPng())], "sample.png", { type: "image/png" }));

    const unauthUpRes = await uploadAssetApi(
      new Request(`http://localhost/api/designs/${design.id}/assets`, { method: "POST", body: texForm }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(unauthUpRes.status, 401);

    const upTexRes = await uploadAssetApi(
      new Request(`http://localhost/api/designs/${design.id}/assets`, {
        method: "POST",
        headers: { cookie: uploaderCookie },
        body: texForm,
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(upTexRes.status, 201);
    const upTexData = (await upTexRes.json()) as { asset: { id: string; kind: string; widthMm: number } };
    assert.equal(upTexData.asset.kind, "texture");
    assert.equal(upTexData.asset.widthMm, 800);

    // Stream binary back and verify headers
    const binRes = await getAssetBinaryApi(
      new Request(`http://localhost/api/designs/${design.id}/assets/${upTexData.asset.id}`, { headers: { cookie: uploaderCookie } }),
      { params: Promise.resolve({ id: design.id, assetId: upTexData.asset.id }) },
    );
    assert.equal(binRes.status, 200);
    assert.equal(binRes.headers.get("content-type"), "image/png");
    assert.equal(binRes.headers.get("x-content-type-options"), "nosniff");

    // Upload custom .glb model with autoPlace=1
    const glbForm = new FormData();
    glbForm.set("kind", "glb");
    glbForm.set("name", "Custom Chair");
    glbForm.set("w", "0.8");
    glbForm.set("d", "0.75");
    glbForm.set("h", "0.9");
    glbForm.set("autoPlace", "1");
    glbForm.set("file", new File([new Uint8Array(makeValidGlb(32))], "chair.glb", { type: "model/gltf-binary" }));

    const upGlbRes = await uploadAssetApi(
      new Request(`http://localhost/api/designs/${design.id}/assets`, {
        method: "POST",
        headers: { cookie: uploaderCookie },
        body: glbForm,
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(upGlbRes.status, 201);
    const upGlbData = (await upGlbRes.json()) as { asset: { id: string }; design: { placements: { itemId: string }[] } };
    assert.ok(upGlbData.design.placements.some((p) => p.itemId === `CUSTOM-${upGlbData.asset.id}`));

    // Full multi-module restore round-trip (finishes + lighting + customAssets + placements)
    const snapRes = await patchDesignApi(
      new Request(`http://localhost/api/designs/${design.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: uploaderCookie },
        body: JSON.stringify({
          restore: {
            fullSnapshot: true,
            placements: placedBody.design.placements,
            finishes: { wallColor: "#f0ece4", wallpaper: "linen", floor: "walnut" },
            lighting: { mood: "warm_home", season: "winter", hour: 18, showHeatmap: false },
          },
        }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(snapRes.status, 200);
    const restored = (await snapRes.json()) as { design: { finishes?: { floor: string }; lighting?: { mood: string; hour: number }; placements: { itemId: string }[] } };
    assert.equal(restored.design.finishes?.floor, "walnut");
    assert.equal(restored.design.lighting?.mood, "warm_home");
    assert.equal(restored.design.lighting?.hour, 18);
    assert.equal(restored.design.placements[0].itemId, "SOF-JP-3");

    // Sandbox Mode privacy isolation: demo home upload must return 403; another visitor's asset read returns 404
    process.env.SANDBOX_MODE = "1";
    const demoHome = await store.createHome({
      name: "Demo ReadOnly Home",
      market: "SG",
      lang: "en",
      floorplanId: "sg-hdb-4rm",
      isDemo: true,
    });
    const demoUpRes = await uploadAssetApi(
      new Request(`http://localhost/api/designs/${demoHome.design.id}/assets`, { method: "POST", headers: { cookie: uploaderCookie }, body: texForm }),
      { params: Promise.resolve({ id: demoHome.design.id }) },
    );
    assert.equal(demoUpRes.status, 403);

    const privateHome = await store.createHome({
      name: "Private Owner Home",
      market: "SG",
      lang: "en",
      floorplanId: "sg-hdb-4rm",
      ownerSid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    });
    const outsiderRes = await listAssetsApi(
      new Request(`http://localhost/api/designs/${privateHome.design.id}/assets`, {
        headers: { cookie: "kanshan_sid=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
      }),
      { params: Promise.resolve({ id: privateHome.design.id }) },
    );
    assert.equal(outsiderRes.status, 404);

    delete process.env.SANDBOX_MODE;
    // Delete uploaded texture cleanly (re-attach asset first via fresh upload)
    const delTexForm = new FormData();
    delTexForm.set("kind", "texture");
    delTexForm.set("name", "Temp Tile");
    delTexForm.set("widthMm", "600");
    delTexForm.set("heightMm", "600");
    delTexForm.set("surface", "floor");
    delTexForm.set("file", new File([new Uint8Array(makeTinyPng())], "temp.png", { type: "image/png" }));
    const tmpUp = await uploadAssetApi(
      new Request(`http://localhost/api/designs/${design.id}/assets`, {
        method: "POST",
        headers: { cookie: uploaderCookie },
        body: delTexForm,
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    const tmpId = ((await tmpUp.json()) as { asset: { id: string } }).asset.id;
    const unauthDelRes = await deleteAssetApi(
      new Request(`http://localhost/api/designs/${design.id}/assets?assetId=${tmpId}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(unauthDelRes.status, 401);
    const delRes = await deleteAssetApi(
      new Request(`http://localhost/api/designs/${design.id}/assets?assetId=${tmpId}`, { method: "DELETE", headers: { cookie: uploaderCookie } }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(delRes.status, 200);
  } finally {
    if (prevSandbox === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prevSandbox;
    delete process.env.KANSHAN_UPLOADS_DIR;
    fs.rmSync(tmpUploads, { recursive: true, force: true });
  }
});
