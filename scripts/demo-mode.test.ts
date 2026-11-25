// Unit tests for Interactive Full-Flow Guided Demo Mode: npx tsx --test scripts/demo-mode.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEMO_STEPS,
  appendDemoQuery,
  buildDemoPreviewOverlays,
  createInitialDemoState,
  enrichDesignForDemo,
  getDemoStep,
  jumpToDemoStep,
  nextDemoStep,
  prevDemoStep,
  shouldAutoStartDemo,
  stripDemoQuery,
  toggleDemoPlay,
} from "../src/lib/home/demoScript";
import { PRESETS } from "../src/lib/home/presets";
import { LANGS, type Design } from "../src/lib/home/types";

const VALID_VIEWPORTS = new Set(["design", "plan", "panorama", "photo"]);
const VALID_RAILS = new Set(["home", "style", "decor", "cabinets", "lighting", "budget", null]);

test("DEMO_STEPS defines all 8 steps with complete 4-language copy and valid Studio targets", () => {
  assert.equal(DEMO_STEPS.length, 8);

  const ids = new Set<string>();
  for (let i = 0; i < DEMO_STEPS.length; i++) {
    const s = DEMO_STEPS[i];
    assert.equal(s.stepNumber, i + 1, `step ${i} has sequential stepNumber`);
    assert.ok(!ids.has(s.id), `duplicate step id: ${s.id}`);
    ids.add(s.id);
    assert.ok(s.durationMs >= 4000 && s.durationMs <= 12000, `step ${s.id} has reasonable durationMs`);
    assert.ok(VALID_VIEWPORTS.has(s.action.viewport), `valid viewport for ${s.id}`);
    assert.ok(VALID_RAILS.has(s.action.activeTool), `valid rail tool for ${s.id}`);

    for (const lang of LANGS) {
      for (const field of [s.badge, s.title, s.narration, s.spotlightHint]) {
        const txt = field[lang];
        assert.ok(typeof txt === "string" && txt.trim().length > 0, `missing ${lang} copy in ${s.id}`);
        assert.ok(!txt.includes("@auto"), `unexpected @auto placeholder in ${s.id}`);
      }
      if (s.action.copilotSamplePrompt) {
        const promptTxt = s.action.copilotSamplePrompt[lang];
        assert.ok(typeof promptTxt === "string" && promptTxt.trim().length > 10, `missing ${lang} sample prompt in ${s.id}`);
        assert.ok(!promptTxt.includes("@auto"), `unexpected @auto in sample prompt ${s.id}`);
      }
    }
  }

  // Verify exact 8-step full-flow mapping
  assert.equal(DEMO_STEPS[0].action.viewport, "plan");
  assert.equal(DEMO_STEPS[0].action.activeTool, "home");
  assert.equal(DEMO_STEPS[0].action.homeSub, "walls");

  assert.equal(DEMO_STEPS[1].action.viewport, "design");
  assert.equal(DEMO_STEPS[1].action.activeTool, "style");
  assert.equal(DEMO_STEPS[1].action.styleSub, "themes");

  assert.equal(DEMO_STEPS[2].action.activeTool, "decor");
  assert.equal(DEMO_STEPS[2].action.decorSub, "tiling");

  assert.equal(DEMO_STEPS[3].action.activeTool, "decor");
  assert.equal(DEMO_STEPS[3].action.decorSub, "ceiling_wall");

  assert.equal(DEMO_STEPS[4].action.activeTool, "cabinets");

  assert.equal(DEMO_STEPS[5].action.activeTool, "lighting");
  assert.equal(DEMO_STEPS[5].action.cutaway, true);
  assert.equal(DEMO_STEPS[5].action.xray, true);
  assert.equal(DEMO_STEPS[5].action.lightingMood, "warm_home");

  assert.equal(DEMO_STEPS[6].action.viewport, "panorama");
  assert.equal(DEMO_STEPS[6].action.copilotOpen, true);
  assert.ok(DEMO_STEPS[6].action.copilotSamplePrompt);

  assert.equal(DEMO_STEPS[7].action.viewport, "design");
  assert.equal(DEMO_STEPS[7].action.activeTool, "budget");
  assert.equal(DEMO_STEPS[7].action.budgetTab, "check");
  assert.equal(DEMO_STEPS[7].action.highlightTarget, "topbar-export");
});

test("deterministic demo playback state transitions and URL query helpers", () => {
  let state = createInitialDemoState(true);
  assert.deepEqual(state, { active: true, stepIndex: 0, playing: false });

  // Prev clamps at 0
  assert.equal(prevDemoStep(state).stepIndex, 0);

  // Next advances 0 -> 7 and pauses cleanly at the end
  state = toggleDemoPlay(state);
  assert.equal(state.playing, true);
  for (let i = 1; i < DEMO_STEPS.length; i++) {
    state = nextDemoStep(state);
    assert.equal(state.stepIndex, i);
  }
  assert.equal(state.stepIndex, 7);
  state = nextDemoStep(state);
  assert.equal(state.stepIndex, 7);
  assert.equal(state.playing, false);

  // Pressing Play on the final step restarts from step 0
  state = toggleDemoPlay(state);
  assert.equal(state.stepIndex, 0);
  assert.equal(state.playing, true);

  // Jump clamps safely
  assert.equal(jumpToDemoStep(state, 99).stepIndex, 7);
  assert.equal(jumpToDemoStep(state, -5).stepIndex, 0);
  assert.equal(getDemoStep(999).stepNumber, 8);
  assert.equal(getDemoStep(-10).stepNumber, 1);

  // URL helpers
  assert.equal(shouldAutoStartDemo("?demo=1"), true);
  assert.equal(shouldAutoStartDemo("?plan=abc&demo=true"), true);
  assert.equal(shouldAutoStartDemo("?plan=abc"), false);
  assert.equal(appendDemoQuery("/h/h1?plan=d1"), "/h/h1?plan=d1&demo=1");
  assert.equal(appendDemoQuery("/h/h1"), "/h/h1?demo=1");
  assert.equal(stripDemoQuery("/h/h1?plan=d1&demo=1"), "/h/h1?plan=d1");
  assert.equal(stripDemoQuery("/h/h1?demo=1"), "/h/h1");
});

test("buildDemoPreviewOverlays & enrichDesignForDemo enrich minimal designs non-destructively", () => {
  const fp = PRESETS[0];
  const bareDesign: Design = {
    id: "d-demo-test",
    homeId: "h-demo-test",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: fp.id,
    placements: [],
    messages: [],
    notes: [],
    createdAt: 1,
    updatedAt: 1,
  };

  const step6 = DEMO_STEPS[5];
  const overlays = buildDemoPreviewOverlays(fp, bareDesign, step6);
  assert.ok(Object.keys(overlays.tiling.rooms ?? {}).length >= fp.rooms.length);
  assert.ok(overlays.cabinets.items.length > 0);
  assert.ok(Object.keys(overlays.ceilingWall.rooms).length >= fp.rooms.length);
  assert.ok(overlays.ceilingWall.featureWalls.length > 0);
  assert.equal(overlays.lighting.mood, "warm_home");
  assert.equal(overlays.lighting.showHeatmap, true);

  const enriched = enrichDesignForDemo(fp, bareDesign, step6);
  assert.ok(enriched.tiling);
  assert.ok(enriched.cabinets?.items.length);
  assert.ok(enriched.ceilingWall?.featureWalls.length);
  assert.equal(enriched.lighting?.mood, "warm_home");
  // Original design object must remain unmutated
  assert.equal(bareDesign.tiling, undefined);
  assert.equal(bareDesign.cabinets, undefined);
  assert.equal(bareDesign.ceilingWall, undefined);
  assert.equal(bareDesign.lighting, undefined);
});
