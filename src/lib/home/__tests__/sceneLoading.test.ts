import test from "node:test";
import assert from "node:assert/strict";
import {
  SCENE_LOADING_COPY,
  SLOW_NETWORK_HINT_MS,
  STALL_RECOVERY_MS,
  activeMilestoneIndex,
  buildBlueprintSvgModel,
  computeSceneLoadingProgress,
  createInitialSceneLoadingState,
  stageLabelFor,
  transitionSceneLoading,
} from "../sceneLoading";
import type { CatalogItem, Floorplan, Lang, Placement } from "../types";

const SAMPLE_FP: Floorplan = {
  id: "test-3br",
  name: { "zh-Hans": "测试三房", "zh-Hant": "測試三房", en: "Test 3BR", ja: "テスト3LDK" },
  blurb: { "zh-Hans": "", "zh-Hant": "", en: "", ja: "" },
  source: "unit-test",
  bounds: { minX: 0, maxX: 10, minZ: 0, maxZ: 8 },
  rooms: [
    {
      id: "living",
      kind: "living",
      name: { "zh-Hans": "客厅", "zh-Hant": "客廳", en: "Living Room", ja: "リビング" },
      polygon: [
        { x: 0, z: 0 },
        { x: 6, z: 0 },
        { x: 6, z: 5 },
        { x: 0, z: 5 },
      ],
      area: 30,
    },
    {
      id: "bed1",
      kind: "bedroom",
      name: { "zh-Hans": "主卧", "zh-Hant": "主臥", en: "Master Bedroom", ja: "主寝室" },
      polygon: [
        { x: 6, z: 0 },
        { x: 10, z: 0 },
        { x: 10, z: 5 },
        { x: 6, z: 5 },
      ],
      area: 20,
    },
  ],
  doors: [{ id: "d1", x: 6, z: 2.5, rad: Math.PI / 2 }],
};

test("scene loading state machine progresses monotonically across downloading -> initializing -> rendering -> ready", () => {
  let st = createInitialSceneLoadingState(0, false);
  assert.equal(st.stage, "downloading");
  assert.equal(activeMilestoneIndex(st.stage), 1);
  assert.ok(st.progressPct >= 8 && st.progressPct <= 54);
  assert.equal(st.isSlowNetwork, false);

  // Tick at 2s while still downloading
  st = transitionSceneLoading(st, { type: "tick", elapsedMs: 2000 });
  assert.equal(st.stage, "downloading");
  assert.equal(st.isSlowNetwork, false);
  const pDownloading = st.progressPct;
  assert.ok(pDownloading > 15 && pDownloading <= 54);

  // Chunk resolves -> initializing
  st = transitionSceneLoading(st, { type: "chunk_loaded" });
  assert.equal(st.stage, "initializing");
  assert.equal(activeMilestoneIndex(st.stage), 2);
  assert.ok(st.progressPct >= pDownloading && st.progressPct >= 58);

  // Canvas created -> rendering
  st = transitionSceneLoading(st, { type: "canvas_created" });
  assert.equal(st.stage, "rendering");
  assert.equal(activeMilestoneIndex(st.stage), 3);
  assert.ok(st.progressPct >= 85 && st.progressPct <= 96);

  // Real first WebGL frame painted -> ready (100%)
  st = transitionSceneLoading(st, { type: "first_frame_ready" });
  assert.equal(st.stage, "ready");
  assert.equal(activeMilestoneIndex(st.stage), 4);
  assert.equal(st.progressPct, 100);
  assert.equal(st.isSlowNetwork, false);

  // Subsequent ticks after ready do not regress state
  const afterTick = transitionSceneLoading(st, { type: "tick", elapsedMs: 99999 });
  assert.equal(afterTick.stage, "ready");
  assert.equal(afterTick.progressPct, 100);
});

test("slow-network hint triggers at 4s and stall recovery triggers at 25s with clean retry", () => {
  let st = createInitialSceneLoadingState(0, false);

  st = transitionSceneLoading(st, { type: "tick", elapsedMs: SLOW_NETWORK_HINT_MS - 1 });
  assert.equal(st.isSlowNetwork, false);
  assert.equal(st.stage, "downloading");

  st = transitionSceneLoading(st, { type: "tick", elapsedMs: SLOW_NETWORK_HINT_MS });
  assert.equal(st.isSlowNetwork, true);
  assert.equal(st.stage, "downloading");

  st = transitionSceneLoading(st, { type: "tick", elapsedMs: STALL_RECOVERY_MS });
  assert.equal(st.stage, "stalled");
  assert.equal(st.isSlowNetwork, true);
  assert.equal(st.progressPct, 92);

  // Retry when chunk is already cached skips straight to initializing
  st = transitionSceneLoading(st, { type: "retry", chunkAlreadyLoaded: true });
  assert.equal(st.stage, "initializing");
  assert.equal(st.attempt, 1);
  assert.equal(st.elapsedMs, 0);
  assert.equal(st.isSlowNetwork, false);
  assert.equal(st.errorReason, null);

  // Error transition and retry when chunk is not loaded
  st = transitionSceneLoading(st, { type: "error", reason: "webgl_context_lost" });
  assert.equal(st.stage, "error");
  assert.equal(st.errorReason, "webgl_context_lost");
  assert.equal(st.progressPct, 0);

  st = transitionSceneLoading(st, { type: "retry", chunkAlreadyLoaded: false });
  assert.equal(st.stage, "downloading");
  assert.equal(st.attempt, 2);
  assert.equal(st.errorReason, null);
});

test("computeSceneLoadingProgress stays bounded for extreme inputs", () => {
  assert.equal(computeSceneLoadingProgress("downloading", -500), 10);
  assert.ok(computeSceneLoadingProgress("downloading", 100000) <= 54);
  assert.ok(computeSceneLoadingProgress("initializing", 100000) <= 82);
  assert.ok(computeSceneLoadingProgress("rendering", 100000) <= 96);
  assert.equal(computeSceneLoadingProgress("ready", 0), 100);
  assert.equal(computeSceneLoadingProgress("error", 5000), 0);
});

test("buildBlueprintSvgModel builds complete 0ms SVG blueprint from floorplan and placements", () => {
  const catalog = new Map<string, CatalogItem>([
    [
      "sofa-1",
      {
        id: "sofa-1",
        name: { "zh-Hans": "沙发", "zh-Hant": "梳化", en: "Sofa", ja: "ソファ" },
        category: "sofa",
        shape: "sofa",
        w: 2.2,
        d: 0.95,
        h: 0.85,
        color: "#d4c8b8",
        material: "linen",
        factory: "Foshan Studio",
        priceCny: 3600,
        city: "佛山",
        styles: ["minimal"],
        leadDays: 14,
        cbm: 1.8,
        wallAligned: true,
      },
    ],
    [
      "rug-1",
      {
        id: "rug-1",
        name: { "zh-Hans": "地毯", "zh-Hant": "地氈", en: "Rug", ja: "ラグ" },
        category: "rug",
        shape: "rug",
        w: 2.4,
        d: 1.6,
        h: 0.02,
        color: "#e2ded5",
        material: "wool",
        factory: "Foshan Studio",
        priceCny: 680,
        city: "佛山",
        styles: ["minimal"],
        leadDays: 7,
        cbm: 0.15,
        wallAligned: false,
      },
    ],
  ]);

  const placements: Placement[] = [
    { uid: "p1", itemId: "sofa-1", roomId: "living", x: 3, z: 2.5, rot: 90 },
    { uid: "p2", itemId: "rug-1", roomId: "living", x: 3, z: 2.5, rot: 0 },
  ];

  const model = buildBlueprintSvgModel(SAMPLE_FP, "zh-Hans", placements, catalog);
  assert.equal(model.hasFloorplan, true);
  assert.equal(model.roomCount, 2);
  assert.equal(model.totalAreaM2, 50);
  assert.equal(model.rooms[0].name, "客厅");
  assert.equal(model.rooms[1].name, "主卧");
  assert.equal(model.doors.length, 1);
  // Rugs are excluded from blueprint footprint boxes so rooms stay uncluttered
  assert.equal(model.furniture.length, 1);
  assert.equal(model.furniture[0].uid, "p1");
  assert.equal(model.furniture[0].rot, 90);
  assert.ok(model.viewBox.split(" ").length === 4);
});

test("buildBlueprintSvgModel returns clean architectural wireframe skeleton when floorplan is null", () => {
  const skel = buildBlueprintSvgModel(null, "en");
  assert.equal(skel.hasFloorplan, false);
  assert.ok(skel.rooms.length >= 4, "skeleton should render multi-room wireframe instead of blank space");
  assert.equal(skel.roomCount, 0);
  assert.equal(skel.viewBox, "0 0 12 9");
});

test("SCENE_LOADING_COPY covers all 4 languages cleanly", () => {
  const langs: Lang[] = ["zh-Hans", "zh-Hant", "en", "ja"];
  for (const lang of langs) {
    const c = SCENE_LOADING_COPY[lang];
    assert.ok(c.stageDownloading.length > 0);
    assert.ok(c.stageInitializing.length > 0);
    assert.ok(c.stageRendering.length > 0);
    assert.ok(c.slowHint.length > 0);
    assert.ok(c.switchTo2d.length > 0);
    assert.ok(c.retry3d.length > 0);
    assert.equal(c.milestones.length, 3);
    assert.equal(stageLabelFor("downloading", lang), c.stageDownloading);
    assert.equal(stageLabelFor("initializing", lang), c.stageInitializing);
    assert.equal(stageLabelFor("rendering", lang), c.stageRendering);
    assert.equal(stageLabelFor("stalled", lang), c.stageStalled);
    assert.equal(stageLabelFor("error", lang), c.stageError);
    assert.equal(stageLabelFor("ready", lang), c.bgReady3d);
  }
});
