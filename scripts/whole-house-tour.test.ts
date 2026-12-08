// Item #206: Unit & integration tests for Whole-House Multi-Room AI Walkthrough Video:
// 1. wholeHouseTourPlanner: default room selection & architectural ordering, multi-floor elevation handling,
//    narrow room safe inset (camera NEVER outside room polygon/bounds), distinct start/end glide poses,
//    and tailored per-room English prompts.
// 2. Showcase manifest & 4-language chapter helpers (including brand compliance redline).
// 3. API routes: POST /api/render/video whole-house validation (1..6 rooms), strict 401 auth enforcement,
//    Colab /v1/videos/tour forwarding, showcase instant response with chapters[], GET /api/render/video/[taskId]
//    per-room progress & chapter propagation, disk cache hit with chapters preservation.
// Run: npx tsx --test scripts/whole-house-tour.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { POST as videoPost } from "../src/app/api/render/video/route";
import { GET as videoTaskGet } from "../src/app/api/render/video/[taskId]/route";
import { T } from "../src/components/home/i18n";
import {
  clearVideoTasksForTests,
  computeWholeHouseCacheKey,
  findActiveChapterIndex,
  formatChapterBadgeText,
  getLocalizedChapterName,
  isValidVideoCacheKey,
  resolveWholeHouseShowcaseManifest,
  SHOWCASE_DEMO_VIDEO_URL,
  WHOLE_HOUSE_PROGRESS_STEPS,
  WHOLE_HOUSE_SHOWCASE_VIDEO_URL,
  type VideoRoomChapter,
} from "../src/lib/home/aiVideoRender";
import { CATALOG } from "../src/lib/home/catalog";
import { pointInPolygon } from "../src/lib/home/layout";
import type { LevelsSettings } from "../src/lib/home/levels/types";
import { PRESETS } from "../src/lib/home/presets";
import { LANGS, type Floorplan, type Placement, type Room } from "../src/lib/home/types";
import {
  areRoomsDoorConnected,
  areRoomsWallAdjacent,
  computeRoomWalkthroughPoses,
  estimateWholeHouseDurationSec,
  minDistanceToPolygonEdges,
  planWholeHouseTour,
  segmentInsidePolygon,
} from "../src/lib/home/wholeHouseTourPlanner";

const FORBIDDEN_BRAND_RE = /酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|シムズ/i;

async function makeTestJpegDataUrl(rgb: [number, number, number] = [180, 165, 142]): Promise<string> {
  const buf = Buffer.alloc(64 * 36 * 4);
  for (let i = 0; i < 64 * 36; i++) {
    buf[i * 4] = rgb[0];
    buf[i * 4 + 1] = rgb[1];
    buf[i * 4 + 2] = rgb[2];
    buf[i * 4 + 3] = 255;
  }
  const jpg = await sharp(buf, { raw: { width: 64, height: 36, channels: 4 } }).jpeg({ quality: 88 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

test("wholeHouseTourPlanner: orders rooms naturally, filters slivers/voids, selects up to 5 core rooms", () => {
  const fp = PRESETS[0]; // sg-hdb-4rm
  const catMap = new Map(CATALOG.map((c) => [c.id, c]));
  const plans = planWholeHouseTour({
    floorplan: fp,
    catalog: catMap,
    stylePrompt: "Warm modern cream wood minimalism",
  });

  assert.ok(plans.length >= 3, `expected >= 3 tourable rooms, got ${plans.length}`);
  const selected = plans.filter((p) => p.defaultSelected);
  assert.ok(selected.length >= 1 && selected.length <= 5, `default selected must be 1..5, got ${selected.length}`);

  // Living room must appear before bedrooms and bathrooms in default tour order
  const livingIdx = plans.findIndex((p) => p.kind === "living");
  assert.equal(livingIdx, 0, "living/entry room should start the walking route");

  // Every planned room has valid interior Start & End poses strictly inside its polygon
  for (const plan of plans) {
    const room = fp.rooms.find((r) => r.id === plan.roomId)!;
    assert.ok(room, `room ${plan.roomId} must exist`);
    const start2D = { x: plan.startPose.pos[0], z: plan.startPose.pos[2] };
    const end2D = { x: plan.endPose.pos[0], z: plan.endPose.pos[2] };
    assert.equal(pointInPolygon(start2D, room.polygon), true, `startPose outside ${room.id}`);
    assert.equal(pointInPolygon(end2D, room.polygon), true, `endPose outside ${room.id}`);
    assert.equal(segmentInsidePolygon(start2D, end2D, room.polygon), true, `glide path leaves ${room.id}`);
    assert.ok(plan.startPose.pos[1] >= 1.35 && plan.startPose.pos[1] <= 1.6, `eye height human-level: ${plan.startPose.pos[1]}`);
    const glideDist = Math.hypot(end2D.x - start2D.x, end2D.z - start2D.z);
    assert.ok(glideDist >= 0.08, `start & end poses should move smoothly in ${room.id} (got ${glideDist.toFixed(3)}m)`);
    assert.ok(plan.promptEn.includes("Warm modern cream wood minimalism"));
    assert.equal(FORBIDDEN_BRAND_RE.test(plan.promptEn), false);
  }
});

test("wholeHouseTourPlanner: spatial walking-route ordering follows doorway & wall connectivity without hopping", () => {
  // Linear spatial corridor layout:
  // [Entry 0..2] --door--> [Living 2..6] --door--> [Master Bed 6..10] --door--> [Bath 10..12] --door--> [Study 12..16]
  // Notice Master Bed is doorway-connected to Living & Bath, and Study is far right past Bath.
  // Spatial walking route MUST visit in real walking order: entry -> living -> master -> bath -> study!
  const rooms: Room[] = [
    {
      id: "study_far",
      name: { en: "Far Study", "zh-Hans": "远端书房", "zh-Hant": "遠端書房", ja: "書斎" },
      kind: "study",
      area: 12,
      polygon: [
        { x: 12, z: 0 },
        { x: 16, z: 0 },
        { x: 16, z: 3 },
        { x: 12, z: 3 },
      ],
    },
    {
      id: "bath_mid",
      name: { en: "Middle Bath", "zh-Hans": "中段卫生间", "zh-Hant": "中段浴室", ja: "浴室" },
      kind: "bathroom",
      area: 6,
      polygon: [
        { x: 10, z: 0 },
        { x: 12, z: 0 },
        { x: 12, z: 3 },
        { x: 10, z: 3 },
      ],
    },
    {
      id: "master_mid",
      name: { en: "Master Bedroom", "zh-Hans": "主卧", "zh-Hant": "主臥", ja: "主寝室" },
      kind: "bedroom",
      area: 12,
      polygon: [
        { x: 6, z: 0 },
        { x: 10, z: 0 },
        { x: 10, z: 3 },
        { x: 6, z: 3 },
      ],
    },
    {
      id: "living",
      name: { en: "Living Room", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
      kind: "living",
      area: 12,
      polygon: [
        { x: 2, z: 0 },
        { x: 6, z: 0 },
        { x: 6, z: 3 },
        { x: 2, z: 3 },
      ],
    },
    {
      id: "entry",
      name: { en: "Entry Foyer", "zh-Hans": "玄关", "zh-Hant": "玄關", ja: "玄関" },
      kind: "genkan",
      area: 6,
      polygon: [
        { x: 0, z: 0 },
        { x: 2, z: 0 },
        { x: 2, z: 3 },
        { x: 0, z: 3 },
      ],
    },
  ];
  const doors = [
    { id: "d1", x: 2, z: 1.5, rad: 0 },
    { id: "d2", x: 6, z: 1.5, rad: 0 },
    { id: "d3", x: 10, z: 1.5, rad: 0 },
    { id: "d4", x: 12, z: 1.5, rad: 0 },
  ];
  const fp: Floorplan = {
    id: "walk-route-test",
    name: { en: "Walk Route", "zh-Hans": "动线测试", "zh-Hant": "動線測試", ja: "動線テスト" },
    blurb: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" },
    source: "test",
    rooms,
    doors,
    bounds: { minX: 0, maxX: 16, minZ: 0, maxZ: 3 },
  };

  assert.equal(areRoomsDoorConnected(rooms[4], rooms[3], doors), true);
  assert.equal(areRoomsWallAdjacent(rooms[3], rooms[2]), true);
  assert.equal(areRoomsDoorConnected(rooms[4], rooms[0], doors), false);

  const planned = planWholeHouseTour({ floorplan: fp });
  assert.deepEqual(
    planned.map((p) => p.roomId),
    ["entry", "living", "master_mid", "bath_mid", "study_far"],
    "rooms must follow the continuous real-world doorway walking sequence",
  );
  assert.equal(planned[0].connectedToPrev, false);
  for (let i = 1; i < planned.length; i++) {
    assert.equal(planned[i].connectedToPrev, true, `step ${i} (${planned[i].roomId}) should be spatially connected to prev`);
  }
});

test("wholeHouseTourPlanner: narrow bathroom/kitchen safe inset NEVER clips outside walls", () => {
  const narrowBath: Room = {
    id: "narrow_bath",
    name: { en: "Compact Bath", "zh-Hans": "紧凑卫浴", "zh-Hant": "緊湊衛浴", ja: "コンパクト浴室" },
    kind: "bathroom",
    area: 2.4, // 1.2m × 2.0m narrow room
    polygon: [
      { x: 0, z: 0 },
      { x: 1.2, z: 0 },
      { x: 1.2, z: 2.0 },
      { x: 0, z: 2.0 },
    ],
  };
  const sliverVoid: Room = {
    id: "tiny_sliver",
    name: { en: "Sliver", "zh-Hans": "边角", "zh-Hant": "邊角", ja: "隙間" },
    kind: "other",
    area: 0.8,
    polygon: [
      { x: 2, z: 0 },
      { x: 2.8, z: 0 },
      { x: 2.8, z: 1.0 },
      { x: 2, z: 1.0 },
    ],
  };
  const fp: Floorplan = {
    id: "narrow-test",
    name: { en: "Narrow Test", "zh-Hans": "窄房间测试", "zh-Hant": "窄房間測試", ja: "狭小テスト" },
    blurb: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" },
    source: "test",
    rooms: [narrowBath, sliverVoid],
    doors: [{ id: "d1", x: 0.6, z: 0, rad: 0 }],
    bounds: { minX: 0, maxX: 2.8, minZ: 0, maxZ: 2.0 },
  };

  const plans = planWholeHouseTour({ floorplan: fp });
  assert.equal(plans.length, 1, "tiny <1.5m² sliver must be filtered out");
  assert.equal(plans[0].roomId, "narrow_bath");

  const { startPose, endPose } = computeRoomWalkthroughPoses({ room: narrowBath, floorplan: fp });
  const start2D = { x: startPose.pos[0], z: startPose.pos[2] };
  const end2D = { x: endPose.pos[0], z: endPose.pos[2] };

  assert.equal(pointInPolygon(start2D, narrowBath.polygon), true, "narrow start pose must stay strictly inside");
  assert.equal(pointInPolygon(end2D, narrowBath.polygon), true, "narrow end pose must stay strictly inside");
  assert.ok(minDistanceToPolygonEdges(start2D, narrowBath.polygon) >= 0.15, "start pose must keep safe wall clearance");
  assert.ok(minDistanceToPolygonEdges(end2D, narrowBath.polygon) >= 0.15, "end pose must keep safe wall clearance");
  assert.ok(Math.hypot(end2D.x - start2D.x, end2D.z - start2D.z) >= 0.08, "even narrow room glides distinctly");
});

test("wholeHouseTourPlanner: multi-floor duplex adjusts eye & target Y by floor elevation", () => {
  const baseFp: Floorplan = {
    id: "duplex-test",
    name: { en: "Duplex", "zh-Hans": "复式", "zh-Hant": "複式", ja: "メゾネット" },
    blurb: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" },
    source: "test",
    rooms: [
      {
        id: "living",
        name: { en: "Living Room", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
        kind: "living",
        area: 24,
        polygon: [
          { x: 0, z: 0 },
          { x: 6, z: 0 },
          { x: 6, z: 4 },
          { x: 0, z: 4 },
        ],
      },
    ],
    doors: [],
    bounds: { minX: 0, maxX: 6, minZ: 0, maxZ: 4 },
  };

  const upperMaster: Room = {
    id: "master",
    name: { en: "Master Bedroom", "zh-Hans": "主卧", "zh-Hant": "主臥", ja: "主寝室" },
    kind: "bedroom",
    area: 18,
    polygon: [
      { x: 0, z: 0 },
      { x: 4.5, z: 0 },
      { x: 4.5, z: 4 },
      { x: 0, z: 4 },
    ],
  };

  const levels: LevelsSettings = {
    enabled: true,
    activeLevelIndex: 0,
    viewMode: "stacked",
    levels: [
      {
        id: "lvl-0",
        levelIndex: 0,
        label: { en: "1F", "zh-Hans": "1F", "zh-Hant": "1F", ja: "1F" },
        elevationM: 0,
        ceilingHeightM: 2.8,
        slabThicknessM: 0.18,
      },
      {
        id: "lvl-1",
        levelIndex: 1,
        label: { en: "2F", "zh-Hans": "2F", "zh-Hant": "2F", ja: "2F" },
        elevationM: 3.0,
        ceilingHeightM: 2.7,
        slabThicknessM: 0.18,
        rooms: [upperMaster],
      },
    ],
  };

  const placements: Placement[] = [
    { uid: "p1", itemId: CATALOG[0].id, roomId: "living", x: 3, z: 2, rot: 0, levelIndex: 0 },
    { uid: "p2", itemId: CATALOG[0].id, roomId: "master", x: 2.2, z: 2, rot: 0, levelIndex: 1 },
  ];

  const plans = planWholeHouseTour({ floorplan: baseFp, placements, levels, catalog: new Map(CATALOG.map((c) => [c.id, c])) });
  assert.equal(plans.length, 2);
  const f1 = plans.find((p) => p.levelIndex === 0)!;
  const f2 = plans.find((p) => p.levelIndex === 1)!;
  assert.ok(f1.startPose.pos[1] >= 1.35 && f1.startPose.pos[1] <= 1.6, `1F eye height ~1.5m, got ${f1.startPose.pos[1]}`);
  assert.ok(f2.startPose.pos[1] >= 4.2 && f2.startPose.pos[1] <= 4.7, `2F eye height should include ~3m floor elevation, got ${f2.startPose.pos[1]}`);
  assert.ok(f2.levelLabel, "multi-floor room carries levelLabel");
});

test("whole-house chapters, 4-language i18n, duration estimate, and showcase manifest fallback", () => {
  const chapters: VideoRoomChapter[] = [
    { id: "living", name: "客厅", nameEn: "Living Room", startSec: 0, endSec: 4.0 },
    { id: "dining_kitchen", name: "餐厨", nameEn: "Dining & Kitchen", startSec: 3.55, endSec: 7.55 },
    { id: "master_bedroom", name: "主卧", nameEn: "Master Bedroom", startSec: 7.1, endSec: 11.1 },
    { id: "bathroom", name: "卫生间", nameEn: "Bathroom", startSec: 10.65, endSec: 14.65 },
  ];

  assert.equal(findActiveChapterIndex(chapters, 0.2), 0);
  assert.equal(findActiveChapterIndex(chapters, 4.5), 1);
  assert.equal(findActiveChapterIndex(chapters, 8.2), 2);
  assert.equal(findActiveChapterIndex(chapters, 13.0), 3);
  assert.equal(estimateWholeHouseDurationSec(4, 4.0, 0.45, "fl2v_chain"), 16);
  assert.equal(estimateWholeHouseDurationSec(4, 4.0, 0.45, "xfade"), 14.7);

  for (const lang of LANGS) {
    for (let i = 0; i < chapters.length; i++) {
      const local = getLocalizedChapterName(chapters[i], lang);
      const badge = formatChapterBadgeText(chapters[i], i, chapters.length, lang);
      assert.ok(local.length > 0);
      assert.ok(badge.includes(`${i + 1}/4`));
      assert.equal(FORBIDDEN_BRAND_RE.test(badge), false);
    }
    for (const step of WHOLE_HOUSE_PROGRESS_STEPS) {
      assert.ok(step.label[lang].trim().length > 0);
      assert.equal(FORBIDDEN_BRAND_RE.test(step.label[lang]), false);
    }
  }

  // Verify new i18n keys exist in all 4 languages with zero brand leaks
  const newKeys: Array<keyof typeof T> = [
    "aiVideoModeWholeHouse",
    "aiVideoModeSingleRoom",
    "aiVideoFl2vaChainBadge",
    "aiVideoTourRoomsTitle",
    "aiVideoSelectCorePreset",
    "aiVideoQualityFast",
    "aiVideoQualityCinema",
    "aiVideoGenerateWholeHouseBtn",
    "aiVideoShowcaseWholeHouseBtn",
    "aiVideoCapturing3dTitle",
    "aiVideoWholeHouseEtaHint",
  ];
  for (const k of newKeys) {
    for (const lang of LANGS) {
      const val = T[k][lang];
      assert.ok(val && val.trim().length > 0, `missing T.${k}[${lang}]`);
      assert.equal(FORBIDDEN_BRAND_RE.test(val), false, `brand leak in T.${k}[${lang}]: ${val}`);
    }
  }

  // Manifest auto-detection test in isolated temp publicDir (fallback vs bundled whole-house MP4)
  const tmpPub = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-wh-pub-"));
  try {
    const fallbackManifest = resolveWholeHouseShowcaseManifest({ publicDir: tmpPub, requestedMode: "whole_house" });
    assert.equal(fallbackManifest.hasWholeHouseAsset, false);
    assert.equal(fallbackManifest.videoUrl, SHOWCASE_DEMO_VIDEO_URL);
    assert.ok(fallbackManifest.chapters.length >= 1);

    // Drop in a simulated whole-house MP4 + chapters JSON
    fs.mkdirSync(path.join(tmpPub, "demos"), { recursive: true });
    fs.writeFileSync(path.join(tmpPub, "demos", "minimax-h3-whole-house-showcase.mp4"), Buffer.alloc(4096, 0x22));
    fs.writeFileSync(
      path.join(tmpPub, "demos", "minimax-h3-whole-house-chapters.json"),
      JSON.stringify({
        duration_s: 17.8,
        chapters: [
          { id: "living", name: "客厅", name_en: "Living Room", start_s: 0.0, end_s: 4.1 },
          { id: "master", name: "主卧", name_en: "Master Bedroom", start_s: 3.65, end_s: 7.75 },
        ],
      }),
    );
    const bundledManifest = resolveWholeHouseShowcaseManifest({ publicDir: tmpPub, requestedMode: "whole_house" });
    assert.equal(bundledManifest.hasWholeHouseAsset, true);
    assert.equal(bundledManifest.videoUrl, WHOLE_HOUSE_SHOWCASE_VIDEO_URL);
    assert.equal(bundledManifest.durationSec, 17.8);
    assert.equal(bundledManifest.chapters.length, 2);
    assert.equal(bundledManifest.chapters[1].startSec, 3.65);
  } finally {
    fs.rmSync(tmpPub, { recursive: true, force: true });
  }
});

test("POST /api/render/video (whole_house) & GET /api/render/video/[taskId]: auth 401, validation 1..6, /v1/videos/tour forwarding, chapters & cache hit", async () => {
  const prevCache = process.env.KANSHAN_VIDEO_CACHE;
  const prevRate = process.env.RATE_LIMIT;
  const prevKey = process.env.AI_RENDER_API_KEY;
  const prevBase = process.env.AI_RENDER_BASE_URL;

  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-wh-video-cache-"));
  const fakeMp4 = Buffer.concat([Buffer.from("00000018667479706d703432", "hex"), Buffer.alloc(6144, 0x55)]);

  let tourCalls = 0;
  let lastTourBody: Record<string, unknown> | null = null;
  let pollCount = 0;

  const server = http.createServer((req, res) => {
    const url = req.url ?? "";
    if (req.headers.authorization !== "Bearer test-wh-key") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: "Unauthorized" }));
      return;
    }

    if (req.method === "POST" && url === "/v1/videos/tour") {
      tourCalls += 1;
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        lastTourBody = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
        const rooms = Array.isArray(lastTourBody.rooms) ? lastTourBody.rooms : [];
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            task_id: "vid_tour_h3_001",
            status: "queued",
            mode: "whole_house",
            chain_mode: lastTourBody.chain_mode ?? "fl2v_chain",
            total_rooms: rooms.length,
            width: 960,
            height: 544,
            fps: 24,
            duration_s: 12.0,
            status_url: "/v1/videos/tasks/vid_tour_h3_001",
            video_url: "/v1/videos/tasks/vid_tour_h3_001/file",
          }),
        );
      });
      return;
    }

    if (req.method === "GET" && url === "/v1/videos/tasks/vid_tour_h3_001") {
      pollCount += 1;
      res.writeHead(200, { "Content-Type": "application/json" });
      if (pollCount === 1) {
        res.end(
          JSON.stringify({
            task_id: "vid_tour_h3_001",
            status: "running",
            stage: "rendering_room",
            mode: "whole_house",
            chain_mode: "fl2v_chain",
            progress: 48,
            elapsed_s: 61.2,
            current_room_index: 1,
            total_rooms: 3,
            current_room_name: "主卧",
            width: 960,
            height: 544,
            fps: 24,
            duration_s: 12.0,
            chapters: [
              { id: "living", name: "客厅", name_en: "Living Room", start_s: 0.0, end_s: 4.0 },
            ],
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          task_id: "vid_tour_h3_001",
          status: "succeeded",
          stage: "done",
          mode: "whole_house",
          chain_mode: "fl2v_chain",
          progress: 100,
          elapsed_s: 148.5,
          current_room_index: 2,
          total_rooms: 3,
          current_room_name: "卫生间",
          width: 960,
          height: 544,
          fps: 24,
          duration_s: 12.0,
          chapters: [
            { id: "living", name: "客厅", name_en: "Living Room", start_s: 0.0, end_s: 4.0 },
            { id: "master", name: "主卧", name_en: "Master Bedroom", start_s: 4.0, end_s: 8.0 },
            { id: "bath", name: "卫生间", name_en: "Bathroom", start_s: 8.0, end_s: 12.0 },
          ],
          video_url: "/v1/videos/tasks/vid_tour_h3_001/file",
        }),
      );
      return;
    }

    if (req.method === "GET" && url === "/v1/videos/tasks/vid_tour_h3_001/file") {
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

  try {
    process.env.KANSHAN_VIDEO_CACHE = tmpCache;
    process.env.RATE_LIMIT = "off";
    process.env.AI_RENDER_API_KEY = "test-wh-key";
    process.env.AI_RENDER_BASE_URL = `http://127.0.0.1:${port}`;
    clearVideoTasksForTests();

    const frameA = await makeTestJpegDataUrl([200, 185, 160]);
    const frameB = await makeTestJpegDataUrl([170, 180, 195]);
    const sampleRooms = [
      { id: "living", name: "客厅", nameEn: "Living Room", prompt: "Living walkthrough", firstFrameDataUrl: frameA },
      { id: "master", name: "主卧", nameEn: "Master Bedroom", prompt: "Master walkthrough", firstFrameDataUrl: frameA },
      { id: "bath", name: "卫生间", nameEn: "Bathroom", prompt: "Bath walkthrough", firstFrameDataUrl: frameB, lastFrameDataUrl: frameA },
    ];

    // 1. Showcase request (`showcase: true`) requires NO login & returns real bundled 20.54s 4-room FL2VA chapters[]
    const showcaseRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showcase: true, mode: "whole_house" }),
      }),
    );
    assert.equal(showcaseRes.status, 200);
    const showcaseJson = (await showcaseRes.json()) as {
      mode: string;
      chainMode: string;
      showcase: boolean;
      isFallbackShowcase?: boolean;
      videoUrl: string;
      posterUrl: string;
      input3dUrl: string;
      durationSec: number;
      width: number;
      height: number;
      fps: number;
      chapters: VideoRoomChapter[];
    };
    assert.equal(showcaseJson.mode, "whole_house");
    assert.equal(showcaseJson.chainMode, "fl2v_chain");
    assert.equal(showcaseJson.showcase, true);
    assert.equal(showcaseJson.isFallbackShowcase, false);
    assert.equal(showcaseJson.videoUrl, WHOLE_HOUSE_SHOWCASE_VIDEO_URL);
    assert.equal(showcaseJson.posterUrl, "/demos/minimax-h3-whole-house-poster.jpg");
    assert.equal(showcaseJson.input3dUrl, "/demos/minimax-h3-whole-house-3d-input.jpg");
    assert.equal(showcaseJson.durationSec, 20.54);
    assert.equal(showcaseJson.width, 960);
    assert.equal(showcaseJson.height, 544);
    assert.equal(showcaseJson.fps, 24);
    assert.equal(showcaseJson.chapters.length, 4);
    assert.deepEqual(
      showcaseJson.chapters.map((c) => [c.id, c.startSec, c.endSec]),
      [
        ["living", 0, 5.17],
        ["dining", 5.17, 10.29],
        ["kitchen", 10.29, 15.42],
        ["master", 15.42, 20.54],
      ],
    );
    assert.equal(getLocalizedChapterName(showcaseJson.chapters[1], "ja"), "ダイニング");
    assert.equal(getLocalizedChapterName(showcaseJson.chapters[3], "zh-Hant"), "主臥");
    assert.equal(tourCalls, 0);

    // 2. Unauthenticated whole-house generation MUST return 401 AUTH_REQUIRED
    const unauthRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "whole_house",
          designId: "custom_wh_01",
          rooms: sampleRooms,
        }),
      }),
    );
    assert.equal(unauthRes.status, 401);
    const unauthJson = (await unauthRes.json()) as { code?: string };
    assert.equal(unauthJson.code, "AUTH_REQUIRED");
    assert.equal(tourCalls, 0);

    // Authenticate owner
    const { AUTH_COOKIE, authenticateUser, createAuthSession, ensureDefaultAdmin } = await import("../src/lib/auth");
    ensureDefaultAdmin();
    const owner = authenticateUser("admin", "123456");
    assert.ok(owner);
    const ownerCookie = `${AUTH_COOKIE}=${createAuthSession(owner.id).token}`;

    // 3. Validation: 0 rooms or >6 rooms rejected with 400
    const emptyRoomsRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({ mode: "whole_house", rooms: [] }),
      }),
    );
    assert.equal(emptyRoomsRes.status, 400);

    const tooManyRoomsRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({
          mode: "whole_house",
          rooms: Array.from({ length: 7 }, (_, i) => ({
            id: `r${i}`,
            name: `Room ${i}`,
            firstFrameDataUrl: frameA,
          })),
        }),
      }),
    );
    assert.equal(tooManyRoomsRes.status, 400);
    assert.equal(tourCalls, 0);

    // 4. Authenticated valid whole-house submission -> forwards JSON to /v1/videos/tour & returns 202
    const submitRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({
          mode: "whole_house",
          designId: "custom_wh_01",
          stylePrompt: "Warm minimalist wood",
          clipDuration: 4.0,
          transitionSeconds: 0.45,
          enhanceKeyframes: true,
          rooms: sampleRooms,
        }),
      }),
    );
    assert.equal(submitRes.status, 202);
    const submitJson = (await submitRes.json()) as {
      taskId: string;
      cacheKey: string;
      mode: string;
      chainMode: string;
      totalRooms: number;
      status: string;
    };
    assert.equal(submitJson.taskId, "vid_tour_h3_001");
    assert.equal(submitJson.mode, "whole_house");
    assert.equal(submitJson.chainMode, "fl2v_chain");
    assert.equal(submitJson.totalRooms, 3);
    assert.equal(isValidVideoCacheKey(submitJson.cacheKey), true);
    assert.equal(tourCalls, 1);

    // Verify exact Colab /v1/videos/tour JSON contract forwarded with chain_mode: "fl2v_chain" default
    assert.ok(lastTourBody);
    const forwarded = lastTourBody as Record<string, unknown>;
    assert.equal(forwarded.chain_mode, "fl2v_chain");
    assert.equal(forwarded.style_prompt, "Warm minimalist wood");
    assert.equal(forwarded.clip_duration, 4.0);
    assert.equal(forwarded.transition_s, 0.45);
    assert.equal(forwarded.enhance_keyframes, true);
    const forwardedRooms = forwarded.rooms as Array<Record<string, unknown>>;
    assert.equal(forwardedRooms.length, 3);
    assert.equal(typeof forwardedRooms[0].first_frame_b64, "string");
    assert.equal(forwardedRooms[0].last_frame_b64, undefined);
    assert.equal(typeof forwardedRooms[2].first_frame_b64, "string");
    assert.equal(typeof forwardedRooms[2].last_frame_b64, "string");
    assert.equal(forwardedRooms[0].name_en, "Living Room");

    // 5. Poll 1: propagates per-room progress, chainMode & currentRoomName
    const poll1 = await videoTaskGet(
      new Request(`http://localhost/api/render/video/${submitJson.taskId}`, {
        headers: { cookie: ownerCookie },
      }),
      { params: Promise.resolve({ taskId: submitJson.taskId }) },
    );
    assert.equal(poll1.status, 200);
    const poll1Json = (await poll1.json()) as {
      status: string;
      stage: string;
      mode: string;
      chainMode: string;
      progress: number;
      currentRoomIndex: number;
      totalRooms: number;
      currentRoomName: string;
      chapters: VideoRoomChapter[];
    };
    assert.equal(poll1Json.status, "running");
    assert.equal(poll1Json.stage, "rendering_room");
    assert.equal(poll1Json.mode, "whole_house");
    assert.equal(poll1Json.chainMode, "fl2v_chain");
    assert.equal(poll1Json.progress, 48);
    assert.equal(poll1Json.currentRoomIndex, 1);
    assert.equal(poll1Json.totalRooms, 3);
    assert.equal(poll1Json.currentRoomName, "主卧");
    assert.equal(poll1Json.chapters.length, 1);

    // 6. Poll 2: succeeded -> downloads MP4, persists atomically with chapters[] & chainMode
    const poll2 = await videoTaskGet(
      new Request(`http://localhost/api/render/video/${submitJson.taskId}`, {
        headers: { cookie: ownerCookie },
      }),
      { params: Promise.resolve({ taskId: submitJson.taskId }) },
    );
    assert.equal(poll2.status, 200);
    const poll2Json = (await poll2.json()) as {
      status: string;
      stage: string;
      mode: string;
      chainMode: string;
      videoUrl: string;
      durationSec: number;
      chapters: VideoRoomChapter[];
    };
    assert.equal(poll2Json.status, "succeeded");
    assert.equal(poll2Json.stage, "done");
    assert.equal(poll2Json.mode, "whole_house");
    assert.equal(poll2Json.chainMode, "fl2v_chain");
    assert.equal(poll2Json.durationSec, 12.0);
    assert.equal(poll2Json.chapters.length, 3);
    assert.equal(poll2Json.chapters[1].startSec, 4.0);
    assert.equal(poll2Json.chapters[2].nameEn, "Bathroom");
    assert.equal(poll2Json.videoUrl, `/api/render/video/file/${submitJson.cacheKey}`);

    // 7. Repeat POST hits persistent disk cache (200 OK, 0 new upstream calls, preserves chapters[] & chainMode)
    const cacheHitRes = await videoPost(
      new Request("http://localhost/api/render/video", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerCookie },
        body: JSON.stringify({
          mode: "whole_house",
          designId: "custom_wh_01",
          stylePrompt: "Warm minimalist wood",
          clipDuration: 4.0,
          transitionSeconds: 0.45,
          enhanceKeyframes: true,
          rooms: sampleRooms,
        }),
      }),
    );
    assert.equal(cacheHitRes.status, 200);
    const cacheHitJson = (await cacheHitRes.json()) as {
      cached: boolean;
      mode: string;
      chainMode: string;
      chapters: VideoRoomChapter[];
      videoUrl: string;
    };
    assert.equal(cacheHitJson.cached, true);
    assert.equal(cacheHitJson.mode, "whole_house");
    assert.equal(cacheHitJson.chainMode, "fl2v_chain");
    assert.equal(cacheHitJson.chapters.length, 3);
    assert.equal(cacheHitJson.videoUrl, `/api/render/video/file/${submitJson.cacheKey}`);
    assert.equal(tourCalls, 1);

    // Deterministic whole-house cache key check (room ordering & chainMode both affect key)
    const whKey1 = computeWholeHouseCacheKey({
      designId: "d1",
      chainMode: "fl2v_chain",
      clipDuration: 4.0,
      transitionSeconds: 0.45,
      enhanceKeyframes: false,
      rooms: [{ id: "living", firstFrameHash: "aaa" }, { id: "bed", firstFrameHash: "bbb" }],
    });
    const whKey2 = computeWholeHouseCacheKey({
      designId: "d1",
      chainMode: "fl2v_chain",
      clipDuration: 4.0,
      transitionSeconds: 0.45,
      enhanceKeyframes: false,
      rooms: [{ id: "bed", firstFrameHash: "bbb" }, { id: "living", firstFrameHash: "aaa" }],
    });
    const whKeyXfade = computeWholeHouseCacheKey({
      designId: "d1",
      chainMode: "xfade",
      clipDuration: 4.0,
      transitionSeconds: 0.45,
      enhanceKeyframes: false,
      rooms: [{ id: "living", firstFrameHash: "aaa" }, { id: "bed", firstFrameHash: "bbb" }],
    });
    assert.notEqual(whKey1, whKey2, "reordering rooms must produce a distinct whole-house cache key");
    assert.notEqual(whKey1, whKeyXfade, "changing chainMode fl2v_chain vs xfade must produce a distinct cache key");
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
