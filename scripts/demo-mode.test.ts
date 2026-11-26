// Unit tests for Animated Interactive Guided Product Tour (?demo=1): npx tsx --test scripts/demo-mode.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEMO_AGENT_SCENARIOS,
  DEMO_BILATERAL_LINKS,
  DEMO_INTERACTIVE_AGENT_COMMANDS,
  DEMO_STEPS,
  DEMO_STYLE_CYCLE_IDS,
  DEMO_SUN_SWEEP_KEYFRAMES,
  DEMO_TRUSTED_AI_STAGES,
  appendDemoQuery,
  buildDemoPreviewOverlays,
  createInitialDemoState,
  describeDemoSunHour,
  enrichDesignForDemo,
  formatDemoClock,
  getDemoAgentScenario,
  getDemoStep,
  interpolateDemoTemplate,
  jumpToDemoStep,
  nextDemoStep,
  prevDemoStep,
  resolveDemoCameraWorld,
  shouldAutoStartDemo,
  stripDemoQuery,
  toggleDemoPlay,
} from "../src/lib/home/demoScript";
import { PRESETS } from "../src/lib/home/presets";
import { LANGS, type Design } from "../src/lib/home/types";

const VALID_VIEWPORTS = new Set(["design", "plan", "panorama", "photo"]);
const VALID_RAILS = new Set(["home", "style", "decor", "cabinets", "lighting", "budget", null]);

test("DEMO_STEPS defines all 8 animated guided-tour steps with complete 4-language copy, DOM targets & camera choreography", () => {
  assert.equal(DEMO_STEPS.length, 8);
  assert.equal(DEMO_BILATERAL_LINKS.createHome, "/homes/new");
  assert.equal(DEMO_BILATERAL_LINKS.factoryPortal, "/factory");

  const ids = new Set<string>();
  const domTargets = new Set<string>();
  const animations = new Set<string>();

  for (let i = 0; i < DEMO_STEPS.length; i++) {
    const s = DEMO_STEPS[i];
    assert.equal(s.stepNumber, i + 1, `step ${i} has sequential stepNumber`);
    assert.ok(!ids.has(s.id), `duplicate step id: ${s.id}`);
    ids.add(s.id);
    assert.ok(!domTargets.has(s.action.domTarget), `duplicate domTarget: ${s.action.domTarget}`);
    domTargets.add(s.action.domTarget);
    assert.ok(!animations.has(s.action.animation), `duplicate animation: ${s.action.animation}`);
    animations.add(s.action.animation);

    assert.ok(s.durationMs >= 4000 && s.durationMs <= 12000, `step ${s.id} has reasonable durationMs`);
    assert.ok(VALID_VIEWPORTS.has(s.action.viewport), `valid viewport for ${s.id}`);
    assert.ok(VALID_RAILS.has(s.action.activeTool), `valid rail tool for ${s.id}`);
    assert.equal(s.cameraTarget.pos.length, 3);
    assert.equal(s.cameraTarget.lookAt.length, 3);

    for (const lang of LANGS) {
      for (const field of [s.badge, s.title, s.narration, s.liveActionPill, s.spotlightCallout, s.spotlightHint]) {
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

  // Exact 8-step guided feature walkthrough mapping
  assert.equal(DEMO_STEPS[0].action.activeTool, "home");
  assert.equal(DEMO_STEPS[0].action.homeSub, "walls");
  assert.equal(DEMO_STEPS[0].action.domTarget, "floorplan-panel");
  assert.equal(DEMO_STEPS[0].action.animation, "wall_rise");
  assert.ok(DEMO_STEPS[0].cameraTarget.introPos, "Step 1 starts with top-down intro reveal");

  assert.equal(DEMO_STEPS[1].action.activeTool, "style");
  assert.equal(DEMO_STEPS[1].action.styleSub, "themes");
  assert.equal(DEMO_STEPS[1].action.domTarget, "theme-panel");
  assert.equal(DEMO_STEPS[1].action.animation, "style_cycle");

  assert.equal(DEMO_STEPS[2].action.activeTool, "cabinets");
  assert.equal(DEMO_STEPS[2].action.domTarget, "cabinet-panel");
  assert.equal(DEMO_STEPS[2].action.animation, "cabinet_doors");

  assert.equal(DEMO_STEPS[3].action.activeTool, "decor");
  assert.equal(DEMO_STEPS[3].action.decorSub, "ceiling_wall");
  assert.equal(DEMO_STEPS[3].action.domTarget, "hardfinish-panel");
  assert.equal(DEMO_STEPS[3].action.animation, "hardfinish_pulse");

  assert.equal(DEMO_STEPS[4].action.activeTool, "lighting");
  assert.equal(DEMO_STEPS[4].action.lightingMood, "warm_home");
  assert.equal(DEMO_STEPS[4].action.domTarget, "lighting-panel");
  assert.equal(DEMO_STEPS[4].action.animation, "sun_sweep");

  assert.equal(DEMO_STEPS[5].action.activeTool, "home");
  assert.equal(DEMO_STEPS[5].action.homeSub, "electrical");
  assert.equal(DEMO_STEPS[5].action.xray, true);
  assert.equal(DEMO_STEPS[5].action.domTarget, "mep-panel");
  assert.equal(DEMO_STEPS[5].action.animation, "mep_circuits");

  assert.equal(DEMO_STEPS[6].action.activeTool, "budget");
  assert.equal(DEMO_STEPS[6].action.budgetTab, "check");
  assert.equal(DEMO_STEPS[6].action.copilotOpen, true);
  assert.equal(DEMO_STEPS[6].action.domTarget, "trust-ai-panel");
  assert.equal(DEMO_STEPS[6].action.animation, "trusted_ai_walkthrough");
  assert.ok(DEMO_STEPS[6].action.copilotSamplePrompt);

  assert.equal(DEMO_STEPS[7].action.activeTool, "budget");
  assert.equal(DEMO_STEPS[7].action.budgetTab, "order");
  assert.equal(DEMO_STEPS[7].action.highlightTarget, "topbar-export");
  assert.equal(DEMO_STEPS[7].action.domTarget, "factory-sync-panel");
  assert.equal(DEMO_STEPS[7].action.animation, "hero_orbit");
});

test("resolveDemoCameraWorld scales cleanly for apartments & villas, intro reveal & cabinet focus", () => {
  const aptBounds = { cx: 4, cy: 0.4, cz: 3, span: 9 };
  const villaBounds = { cx: 10, cy: 2.5, cz: 8, span: 22 };

  // Step 1 top-down intro is much higher than isometric destination
  const step1Intro = resolveDemoCameraWorld(DEMO_STEPS[0].cameraTarget, aptBounds, { useIntro: true });
  const step1Dest = resolveDemoCameraWorld(DEMO_STEPS[0].cameraTarget, aptBounds);
  assert.ok(step1Intro.pos[1] > step1Dest.pos[1] + 4, "intro camera should start high top-down");

  // Villa scales proportionally farther away than apartment
  const aptHero = resolveDemoCameraWorld(DEMO_STEPS[7].cameraTarget, aptBounds);
  const villaHero = resolveDemoCameraWorld(DEMO_STEPS[7].cameraTarget, villaBounds);
  assert.ok(villaHero.pos[1] > aptHero.pos[1] * 1.8, "villa camera scales with larger span");

  // Step 3 smart cabinet focus frames the cabinet directly
  const cabCam = resolveDemoCameraWorld(DEMO_STEPS[2].cameraTarget, aptBounds, {
    cabinetFocus: { x: 2.5, y: 0, z: 1.5, rotY: 0 },
  });
  assert.equal(cabCam.lookAt[0], 2.5);
  assert.equal(cabCam.lookAt[2], 1.5);
  assert.ok(cabCam.pos[1] >= 2.0, "cabinet focus stays above floor");
});

test("live sub-animation presets (style cycle, sun sweep clock, Trusted AI 3-step stages) have full 4-language copy", () => {
  assert.deepEqual([...DEMO_STYLE_CYCLE_IDS], ["cream_wood", "modern_minimal", "japandi_wabi"]);
  assert.equal(DEMO_SUN_SWEEP_KEYFRAMES.length, 4);
  assert.equal(DEMO_TRUSTED_AI_STAGES.length, 3);
  assert.equal(formatDemoClock(9.0), "09:00");
  assert.equal(formatDemoClock(17.5), "17:30");
  assert.equal(formatDemoClock(20.0), "20:00");

  for (const lang of LANGS) {
    assert.ok(describeDemoSunHour(9.0, lang).includes("09:00"));
    assert.ok(describeDemoSunHour(17.5, lang).includes("17:30"));
    assert.ok(describeDemoSunHour(20.0, lang).includes("20:00"));
    for (const st of DEMO_TRUSTED_AI_STAGES) {
      assert.ok(st.badge[lang].trim().length > 0);
      assert.ok(st.title[lang].trim().length > 0);
      assert.ok(st.detail[lang].trim().length > 0);
      assert.ok(st.metric[lang].trim().length > 0);
    }
  }
});

test("DEMO_AGENT_SCENARIOS & 3 clickable interactive AI design commands have complete 4-language copy & deterministic templates", () => {
  assert.equal(DEMO_AGENT_SCENARIOS.length, 4);
  assert.equal(DEMO_INTERACTIVE_AGENT_COMMANDS.length, 3);
  assert.deepEqual(
    DEMO_INTERACTIVE_AGENT_COMMANDS.map((c) => c.id),
    ["style_wabi", "open_cabinets", "mep_xray"],
  );

  const sampleVars = {
    total: "SGD 16,420",
    delta: "+SGD 820",
    boards: 14,
    yieldPct: 87,
    cabCount: 3,
    circuits: 6,
    bridges: 4,
  };

  for (const sc of DEMO_AGENT_SCENARIOS) {
    assert.equal(getDemoAgentScenario(sc.id).id, sc.id);
    assert.ok(sc.tools.length >= 2, `scenario ${sc.id} has multiple choreographed tool steps`);
    for (const lang of LANGS) {
      assert.ok(sc.userPrompt[lang].trim().length > 8);
      if (sc.id !== "intro_full") {
        assert.ok(sc.buttonLabel && sc.buttonLabel[lang].trim().length > 6);
      }
      const rendered = interpolateDemoTemplate(sc.assistantReply[lang], sampleVars);
      assert.ok(!rendered.includes("{"), `all placeholders interpolated in ${sc.id} (${lang}): ${rendered}`);
      assert.ok(!rendered.includes("@auto"));
      for (const tool of sc.tools) {
        assert.ok(tool.label[lang].trim().length > 3);
        assert.ok(tool.doneMs > tool.startMs);
      }
    }
  }
});

test("deterministic demo playback state transitions and URL query helpers", () => {
  let state = createInitialDemoState(true);
  assert.deepEqual(state, { active: true, stepIndex: 0, playing: false });

  assert.equal(prevDemoStep(state).stepIndex, 0);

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

  state = toggleDemoPlay(state);
  assert.equal(state.stepIndex, 0);
  assert.equal(state.playing, true);

  assert.equal(jumpToDemoStep(state, 99).stepIndex, 7);
  assert.equal(jumpToDemoStep(state, -5).stepIndex, 0);
  assert.equal(getDemoStep(999).stepNumber, 8);
  assert.equal(getDemoStep(-10).stepNumber, 1);

  assert.equal(shouldAutoStartDemo("?demo=1"), true);
  assert.equal(shouldAutoStartDemo("?plan=abc&demo=true"), true);
  assert.equal(shouldAutoStartDemo("?plan=abc"), false);
  assert.equal(appendDemoQuery("/h/h1?plan=d1"), "/h/h1?plan=d1&demo=1");
  assert.equal(appendDemoQuery("/h/h1"), "/h/h1?demo=1");
  assert.equal(stripDemoQuery("/h/h1?plan=d1&demo=1"), "/h/h1?plan=d1");
  assert.equal(stripDemoQuery("/h/h1?demo=1"), "/h/h1");
});

test("buildDemoPreviewOverlays & enrichDesignForDemo enrich minimal designs non-destructively with live theme & sun overrides", () => {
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

  // Step 5 sun sweep override
  const step5 = DEMO_STEPS[4];
  const overlays = buildDemoPreviewOverlays(fp, bareDesign, step5, { lightingHour: 19.5 });
  assert.ok(Object.keys(overlays.tiling.rooms ?? {}).length >= fp.rooms.length);
  assert.ok(overlays.cabinets.items.length > 0);
  assert.ok(Object.keys(overlays.ceilingWall.rooms).length >= fp.rooms.length);
  assert.ok(overlays.ceilingWall.featureWalls.length > 0);
  assert.equal(overlays.lighting.mood, "warm_home");
  assert.equal(overlays.lighting.hour, 19.5);

  // Step 2 live theme cycling override
  const step2 = DEMO_STEPS[1];
  const styled = enrichDesignForDemo(fp, bareDesign, step2, { themeId: "japandi_wabi" });
  assert.equal(styled.themeMeta?.themeId, "japandi_wabi");
  assert.equal(styled.finishes?.wallpaper, "linen");

  // Original design object must remain completely unmutated
  assert.equal(bareDesign.tiling, undefined);
  assert.equal(bareDesign.cabinets, undefined);
  assert.equal(bareDesign.ceilingWall, undefined);
  assert.equal(bareDesign.lighting, undefined);
  assert.equal(bareDesign.themeMeta, undefined);
});
