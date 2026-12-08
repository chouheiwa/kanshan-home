// Unit tests for 6-Turn Conversational Build-from-Bare-Shell + MiniMax-H3 Showcase Demo (?demo=1): npx tsx --test scripts/demo-mode.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  DEMO_AGENT_SCENARIOS,
  DEMO_BARE_SHELL_META,
  DEMO_BILATERAL_LINKS,
  DEMO_H3_SHOWCASE_ASSETS,
  DEMO_HANDOVER_SUGGESTIONS,
  DEMO_INTERACTIVE_AGENT_COMMANDS,
  DEMO_STEPS,
  DEMO_STYLE_CYCLE_IDS,
  DEMO_SUN_SWEEP_KEYFRAMES,
  DEMO_TRUSTED_AI_STAGES,
  advanceDemoTypingTick,
  appendDemoQuery,
  type DemoTypingTickState,
  buildBareShellDesign,
  buildConversationalDemoBundle,
  buildConversationalDemoState,
  buildDemoPreviewOverlays,
  computeTypingDurationMs,
  createInitialDemoState,
  demoSpeedMultiplier,
  demoTurnFromStepIndex,
  describeDemoSunHour,
  enrichDesignForDemo,
  formatDemoClock,
  getDemoAgentScenario,
  getDemoStep,
  interpolateDemoTemplate,
  jumpToDemoStep,
  nextDemoStep,
  parseDemoStepParam,
  prevDemoStep,
  resetDemoToBareShell,
  resolveDemoCameraWorld,
  resolveDemoVisualStage,
  selectConversationalDemoState,
  shouldAutoStartDemo,
  stripDemoQuery,
  toggleDemoPlay,
} from "../src/lib/home/demoScript";
import { analyzeFloorplanUsage } from "../src/lib/home/spatial";
import { PRESETS } from "../src/lib/home/presets";
import { LANGS, type Design } from "../src/lib/home/types";

const VALID_VIEWPORTS = new Set(["design", "plan", "panorama", "photo"]);
const VALID_RAILS = new Set(["home", "style", "decor", "cabinets", "lighting", "fengshui", "budget", null]);

test("DEMO_STEPS defines 6 authentic conversational build-from-empty-room turns (incl. MiniMax-H3 finale) with complete 4-language copy, tool calls & camera choreography", () => {
  assert.equal(DEMO_STEPS.length, 6);
  assert.equal(DEMO_BILATERAL_LINKS.createHome, "/homes/new");
  assert.equal(DEMO_BILATERAL_LINKS.factoryPortal, "/factory");
  assert.equal(DEMO_HANDOVER_SUGGESTIONS.length, 3);
  const FORBIDDEN_BRANDS = [/酷家乐/i, /coohom/i, /模拟人生/i, /the sims/i, /三维家/i, /homestyler/i];

  const ids = new Set<string>();
  for (let i = 0; i < DEMO_STEPS.length; i++) {
    const s = DEMO_STEPS[i];
    assert.equal(s.stepNumber, i + 1, `turn ${i + 1} has sequential stepNumber`);
    assert.ok(!ids.has(s.id), `duplicate turn id: ${s.id}`);
    ids.add(s.id);

    assert.ok(s.durationMs >= 4000 && s.durationMs <= 12000, `turn ${s.id} has reasonable durationMs`);
    assert.ok(VALID_VIEWPORTS.has(s.action.viewport), `valid viewport for ${s.id}`);
    assert.ok(VALID_RAILS.has(s.action.activeTool), `valid rail tool for ${s.id}`);
    assert.equal(s.cameraTarget.pos.length, 3);
    assert.equal(s.cameraTarget.lookAt.length, 3);
    assert.ok(s.toolCalls.length >= 2, `turn ${s.id} shows >= 2 deterministic tool calls`);
    assert.ok(s.thinkingSteps.length >= 3, `turn ${s.id} has >= 3 concrete engineering thinking steps`);
    assert.ok(
      s.thinkingDurationMs >= 1500 && s.thinkingDurationMs <= 2200,
      `turn ${s.id} has realistic 1x thinking duration (${s.thinkingDurationMs}ms)`,
    );

    for (const lang of LANGS) {
      for (const field of [
        s.turnLabel,
        s.stageTransition,
        s.badge,
        s.title,
        s.narration,
        s.liveActionPill,
        s.spotlightCallout,
        s.spotlightHint,
        s.userPrompt,
        s.aiReplyTemplate,
        s.auditNote,
      ]) {
        const txt = field[lang];
        assert.ok(typeof txt === "string" && txt.trim().length > 0, `missing ${lang} copy in ${s.id}`);
        assert.ok(!txt.includes("@auto"), `unexpected @auto placeholder in ${s.id}`);
        for (const rx of FORBIDDEN_BRANDS) {
          assert.ok(!rx.test(txt), `forbidden third-party brand matched ${rx} in ${s.id} (${lang})`);
        }
      }
      for (const stepLine of s.thinkingSteps) {
        const lineTxt = stepLine[lang];
        assert.ok(typeof lineTxt === "string" && lineTxt.trim().length > 10, `missing ${lang} thinkingStep in ${s.id}`);
        assert.ok(!lineTxt.includes("@auto"), `unexpected @auto in thinkingSteps of ${s.id}`);
        for (const rx of FORBIDDEN_BRANDS) {
          assert.ok(!rx.test(lineTxt), `forbidden third-party brand matched ${rx} in thinkingSteps of ${s.id} (${lang})`);
        }
      }
      for (const tc of s.toolCalls) {
        assert.ok(tc.code.trim().length > 3);
        assert.ok(tc.label[lang].trim().length > 3);
        assert.ok(tc.runningHint[lang].trim().length > 8, `missing ${lang} runningHint for ${tc.id}`);
        assert.ok(tc.durationMs >= 750 && tc.durationMs <= 1200, `realistic 1x tool duration for ${tc.id}`);
      }
    }
  }

  // Exact 5-turn conversational tool & state mapping
  assert.deepEqual(
    DEMO_STEPS[0].toolCalls.map((t) => t.code),
    ['set_style("cream_wood")', 'set_ceiling("floating")', "recalc_budget()"],
  );
  assert.deepEqual(
    DEMO_STEPS[1].toolCalls.map((t) => t.code),
    ["auto_furnish(full_showroom)", "equip_wet_zones(bath×2, kitchen)"],
  );
  assert.deepEqual(
    DEMO_STEPS[2].toolCalls.map((t) => t.code),
    ["generate_cabinets(4 zones)", "cost_estimate(local_vs_foshan_40HQ)"],
  );
  assert.equal(DEMO_STEPS[2].action.cabinetDoorsOpen, true);

  assert.deepEqual(
    DEMO_STEPS[3].toolCalls.map((t) => t.code),
    ["generate_mep_plan()", "check_fengshui()", "apply_fengshui_remedy()"],
  );
  assert.equal(DEMO_STEPS[3].action.xray, true);
  assert.equal(DEMO_STEPS[3].action.fengshuiOverlay, true);

  assert.deepEqual(
    DEMO_STEPS[4].toolCalls.map((t) => t.code),
    ["zhihu_pitfall_audit()", "prepare_factory_rfq()"],
  );
  assert.equal(DEMO_STEPS[4].action.xray, false);
  assert.equal(DEMO_STEPS[4].action.fengshuiOverlay, false);
  assert.equal(DEMO_STEPS[4].action.lightingMood, "warm_home");

  // Turn 6 Finale: Open-Source MiniMax-H3-Image + MiniMax-H3 5.17s Walkthrough Video
  const turn6 = DEMO_STEPS[5];
  assert.equal(turn6.id, "turn-6-minimax-h3");
  assert.equal(turn6.stepNumber, 6);
  assert.equal(turn6.action.animation, "minimax_h3_showcase");
  assert.equal(turn6.action.domTarget, "h3-showcase-stage");
  assert.equal(turn6.action.xray, false);
  assert.equal(turn6.action.fengshuiOverlay, false);
  assert.deepEqual(
    turn6.toolCalls.map((t) => t.code),
    [
      'plan_3d_tour_cameras("whole_house")',
      'minimax_h3_image("1536×896", steps=6)',
      'minimax_h3_tour("FL2VA-Turbo8", "whole_house")',
    ],
  );
  for (const lang of LANGS) {
    assert.ok(turn6.userPrompt[lang].includes("MiniMax-H3-Image"), `Turn 6 userPrompt (${lang}) mentions MiniMax-H3-Image`);
    assert.ok(turn6.userPrompt[lang].includes("MiniMax-H3"), `Turn 6 userPrompt (${lang}) mentions MiniMax-H3`);
    assert.ok(turn6.aiReplyTemplate[lang].includes("MiniMax-H3-Image"), `Turn 6 reply (${lang}) mentions MiniMax-H3-Image`);
    assert.ok(turn6.aiReplyTemplate[lang].includes("MiniMax-H3"), `Turn 6 reply (${lang}) mentions MiniMax-H3`);
    assert.ok(turn6.auditNote[lang].includes("MiniMax-H3-Image"), `Turn 6 auditNote (${lang}) mentions MiniMax-H3-Image`);
  }

  // Bundled Turn 6 showcase media assets exist in public/demos/
  for (const url of [
    DEMO_H3_SHOWCASE_ASSETS.input3dUrl,
    DEMO_H3_SHOWCASE_ASSETS.h3ImageUrl,
    DEMO_H3_SHOWCASE_ASSETS.h3VideoUrl,
  ]) {
    const filePath = path.join(process.cwd(), "public", url.replace(/^\//, ""));
    assert.ok(fs.existsSync(filePath), `Bundled MiniMax-H3 demo asset must exist: ${filePath}`);
    assert.ok(fs.statSync(filePath).size > 10_000, `Bundled MiniMax-H3 demo asset must be non-empty: ${filePath}`);
  }
});

test("buildConversationalDemoState deterministically transforms Bare Shell (Stage 0) through Turns 1..5 with 0 clipping and real engine metrics", () => {
  const fp = PRESETS[0]; // sg-hdb-4rm
  const baseDesign: Design = {
    id: "d-conv-test",
    homeId: "h-conv-test",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: fp.id,
    placements: [],
    messages: [],
    notes: [],
    createdAt: 1,
    updatedAt: 1,
  };

  // Stage 0: Bare Shell Empty Apartment
  const s0 = buildConversationalDemoState(fp, baseDesign, 0);
  assert.equal(s0.turn, 0);
  assert.equal(s0.design.placements.length, 0, "Bare shell must have 0 furniture");
  assert.equal(s0.design.cabinets?.items.length, 0, "Bare shell must have 0 custom cabinets");
  assert.equal(Object.keys(s0.design.ceilingWall?.rooms ?? {}).length, 0, "Bare shell must have NO ceiling drop");
  assert.equal(s0.design.finishes?.wallColor, "#dcdcd8", "Bare shell has raw unpainted plaster walls");
  assert.equal(s0.design.tiling?.rooms?.[fp.rooms[0].id]?.presetId, "bare-concrete");

  // Turn 1: Hard finishes + floating ceiling (still 0 furniture, 0 cabinets)
  const s1 = buildConversationalDemoState(fp, baseDesign, 1);
  assert.equal(s1.design.placements.length, 0, "Turn 1 still has 0 furniture");
  assert.equal(s1.design.cabinets?.items.length, 0, "Turn 1 still has 0 custom cabinets");
  assert.equal(s1.design.themeMeta?.themeId, "cream_wood");
  const living = fp.rooms.find((r) => r.kind === "living")!;
  assert.equal(s1.design.ceilingWall?.rooms[living.id]?.style, "suspended", "Turn 1 sets floating ceiling in living room");
  assert.ok(s1.metrics.tilingAreaM2 > 30);
  assert.ok(s1.metrics.downlightCount >= 6);

  // Turn 2: Full magazine showroom soft furnishings + dual bath & kitchen wet zones (0 cabinets yet)
  const s2 = buildConversationalDemoState(fp, baseDesign, 2);
  assert.ok(s2.design.placements.length >= 15, `Turn 2 should populate full showroom (got ${s2.design.placements.length})`);
  assert.equal(s2.design.cabinets?.items.length, 0, "Turn 2 has 0 custom cabinets before Turn 3");
  assert.ok(s2.metrics.wetZoneCount >= 6, `Turn 2 equips kitchen + both bathrooms (got ${s2.metrics.wetZoneCount})`);
  assert.equal(s2.metrics.furnishedRooms, s2.metrics.totalRooms, "Turn 2 leaves ZERO empty furnishable rooms");
  const usage2 = analyzeFloorplanUsage(fp, s2.design.placements);
  assert.equal(usage2.obstacleOverlaps.length, 0, "Turn 2 showroom placements must have 0 clipping");

  // Turn 3: Parametric custom cabinets + Foshan direct savings
  const s3 = buildConversationalDemoState(fp, baseDesign, 3);
  assert.ok((s3.design.cabinets?.items.length ?? 0) >= 2, "Turn 3 generates custom cabinets");
  assert.equal(s3.design.cabinets?.boardFormatId, "std_1220x2440");
  assert.ok(typeof s3.metrics.boards === "number" && s3.metrics.boards > 0);
  assert.ok(typeof s3.metrics.yieldPct === "number" && s3.metrics.yieldPct > 0);
  assert.ok(s3.metrics.foshanTotalLocal > 0);
  assert.ok(s3.metrics.localMidLocal > s3.metrics.foshanTotalLocal, "Foshan direct must be cheaper than local retail benchmark");
  assert.ok(s3.metrics.savingPct > 0);

  // Turn 4: MEP X-Ray + Fengshui audit & remedy
  const s4 = buildConversationalDemoState(fp, baseDesign, 4);
  assert.ok(s4.metrics.circuits >= 3, "Turn 4 computes real MEP circuits");
  assert.ok(s4.metrics.plumbingRuns >= 1, "Turn 4 computes real plumbing runs");
  assert.ok(s4.fengshuiBefore && s4.fengshuiAfter);
  assert.ok(s4.metrics.fengshuiAfterScore >= s4.metrics.fengshuiBeforeScore, "Remedy never lowers Fengshui score");

  // Turn 5: Final clean showroom + full template interpolation
  const s5 = buildConversationalDemoState(fp, baseDesign, 5);
  assert.equal(s5.design.lighting?.mood, "warm_home");
  assert.ok(s5.design.placements.length >= s2.design.placements.length);
  assert.equal(s5.design.cabinets?.items.length, s3.design.cabinets?.items.length);

  // Turn 6: MiniMax-H3 Cinema Showcase preserves full finished showroom underneath cleanly
  const s6 = buildConversationalDemoState(fp, baseDesign, 6);
  assert.equal(s6.turn, 6);
  assert.equal(s6.design.lighting?.mood, "warm_home");
  assert.equal(s6.design.placements.length, s5.design.placements.length);
  assert.equal(s6.design.cabinets?.items.length, s5.design.cabinets?.items.length);

  // Jumping directly to Turn 3 produces exact same deterministic result
  const s3Jump = buildConversationalDemoState(fp, baseDesign, 3);
  assert.equal(s3Jump.design.placements.length, s3.design.placements.length);
  assert.equal(s3Jump.design.cabinets?.items.length, s3.design.cabinets?.items.length);
  assert.equal(s3Jump.metrics.foshanTotal, s3.metrics.foshanTotal);

  // Original baseDesign must remain completely untouched
  assert.equal(baseDesign.placements.length, 0);
  assert.equal(baseDesign.cabinets, undefined);
  assert.equal(baseDesign.tiling, undefined);
  assert.equal(baseDesign.ceilingWall, undefined);

  // Bare shell standalone helper
  const bare = buildBareShellDesign(fp, baseDesign);
  assert.equal(bare.placements.length, 0);
  assert.equal(bare.cabinets?.items.length, 0);
});

test("resolveDemoCameraWorld scales cleanly for apartments & villas, Bare Shell intro reveal & Turn 3 cabinet focus", () => {
  const aptBounds = { cx: 4, cy: 0.4, cz: 3, span: 9 };
  const villaBounds = { cx: 10, cy: 2.5, cz: 8, span: 22 };

  const bareIntro = resolveDemoCameraWorld(DEMO_BARE_SHELL_META.cameraTarget, aptBounds, { useIntro: true });
  const bareDest = resolveDemoCameraWorld(DEMO_BARE_SHELL_META.cameraTarget, aptBounds);
  assert.ok(bareIntro.pos[1] > bareDest.pos[1] + 4, "Bare Shell intro camera starts high top-down");

  const aptHero = resolveDemoCameraWorld(DEMO_STEPS[4].cameraTarget, aptBounds);
  const villaHero = resolveDemoCameraWorld(DEMO_STEPS[4].cameraTarget, villaBounds);
  assert.ok(villaHero.pos[1] > aptHero.pos[1] * 1.8, "villa camera scales with larger span");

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
    assert.ok(sc.tools.length >= 2);
    for (const lang of LANGS) {
      assert.ok(sc.userPrompt[lang].trim().length > 8);
      if (sc.id !== "intro_full") {
        assert.ok(sc.buttonLabel && sc.buttonLabel[lang].trim().length > 6);
      }
      const rendered = interpolateDemoTemplate(sc.assistantReply[lang], sampleVars);
      assert.ok(!rendered.includes("{"), `all placeholders interpolated in ${sc.id} (${lang}): ${rendered}`);
      assert.ok(!rendered.includes("@auto"));
    }
  }
});

test("deterministic demo playback state transitions (Bare Shell -1 -> Turn 1..5) and URL query helpers (?demo=1&step=N)", () => {
  let state = createInitialDemoState(true);
  assert.deepEqual(state, { active: true, stepIndex: -1, playing: false });
  assert.equal(demoTurnFromStepIndex(state.stepIndex), 0);

  assert.equal(prevDemoStep(state).stepIndex, -1);

  state = toggleDemoPlay(state);
  assert.equal(state.playing, true);
  // Advance from Bare Shell (-1) through Turn 1 (0) .. Turn 6 (5)
  for (let expected = 0; expected < DEMO_STEPS.length; expected++) {
    state = nextDemoStep(state);
    assert.equal(state.stepIndex, expected);
    assert.equal(demoTurnFromStepIndex(state.stepIndex), expected + 1);
  }
  assert.equal(state.stepIndex, 5);
  state = nextDemoStep(state);
  assert.equal(state.stepIndex, 5);
  assert.equal(state.playing, false);

  // Stepping back from Turn 6 cleanly returns to Turn 5
  assert.equal(prevDemoStep(state).stepIndex, 4);

  // Pressing play at final Turn 6 restarts smoothly from Bare Shell (-1)
  state = toggleDemoPlay(state);
  assert.equal(state.stepIndex, -1);
  assert.equal(state.playing, true);

  // Reset to bare shell
  state = jumpToDemoStep(state, 3);
  assert.equal(state.stepIndex, 3);
  state = resetDemoToBareShell(state);
  assert.deepEqual(state, { active: true, stepIndex: -1, playing: false });

  assert.equal(jumpToDemoStep(state, 99).stepIndex, 5);
  assert.equal(jumpToDemoStep(state, -5).stepIndex, -1);
  assert.equal(getDemoStep(999).stepNumber, 6);
  assert.equal(getDemoStep(-10).stepNumber, 1);

  assert.equal(shouldAutoStartDemo("?demo=1"), true);
  assert.equal(shouldAutoStartDemo("?plan=abc&demo=true"), true);
  assert.equal(shouldAutoStartDemo("?plan=abc"), false);

  assert.equal(parseDemoStepParam("?demo=1"), -1);
  assert.equal(parseDemoStepParam("?demo=1&step=0"), -1);
  assert.equal(parseDemoStepParam("?demo=1&step=1"), 0);
  assert.equal(parseDemoStepParam("?demo=1&step=3"), 2);
  assert.equal(parseDemoStepParam("?demo=1&step=5"), 4);
  assert.equal(parseDemoStepParam("?demo=1&step=6"), 5);
  assert.equal(parseDemoStepParam("?demo=1&step=99"), 5);

  assert.equal(appendDemoQuery("/h/h1?plan=d1"), "/h/h1?plan=d1&demo=1");
  assert.equal(appendDemoQuery("/h/h1", 3), "/h/h1?demo=1&step=3");
  assert.equal(stripDemoQuery("/h/h1?plan=d1&demo=1&step=3"), "/h/h1?plan=d1");
  assert.equal(stripDemoQuery("/h/h1?demo=1"), "/h/h1");
});

test("buildDemoPreviewOverlays & enrichDesignForDemo enrich minimal designs non-destructively with conversationalTurn & theme overrides", () => {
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

  const overlays = buildDemoPreviewOverlays(fp, bareDesign, DEMO_STEPS[4], { lightingHour: 19.5 });
  assert.ok(Object.keys(overlays.tiling.rooms ?? {}).length >= fp.rooms.length);
  assert.ok(overlays.cabinets.items.length > 0);
  assert.ok(Object.keys(overlays.ceilingWall.rooms).length >= fp.rooms.length);
  assert.equal(overlays.lighting.mood, "warm_home");
  assert.equal(overlays.lighting.hour, 19.5);

  const styled = enrichDesignForDemo(fp, bareDesign, DEMO_STEPS[0], { themeId: "japandi_wabi" });
  assert.equal(styled.themeMeta?.themeId, "japandi_wabi");
  assert.equal(styled.finishes?.wallpaper, "linen");

  const bareViaEnrich = enrichDesignForDemo(fp, bareDesign, undefined, { conversationalTurn: 0 });
  assert.equal(bareViaEnrich.placements.length, 0);
  assert.equal(bareViaEnrich.cabinets?.items.length, 0);

  // Original design object must remain completely unmutated
  assert.equal(bareDesign.tiling, undefined);
  assert.equal(bareDesign.cabinets, undefined);
  assert.equal(bareDesign.ceilingWall, undefined);
  assert.equal(bareDesign.lighting, undefined);
  assert.equal(bareDesign.themeMeta, undefined);
});

test("realistic 4-phase pacing helpers & progressive per-tool 3D sub-stage mutations advance in lockstep", () => {
  const fp = PRESETS[0];
  const baseDesign: Design = {
    id: "d-pacing-test",
    homeId: "h-pacing-test",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: fp.id,
    placements: [],
    messages: [],
    notes: [],
    createdAt: 1,
    updatedAt: 1,
  };

  // Speed multipliers & typing duration scaling
  assert.equal(demoSpeedMultiplier("1x"), 1);
  assert.equal(demoSpeedMultiplier("2x"), 0.5);
  assert.equal(demoSpeedMultiplier("instant"), 0);
  const t1x = computeTypingDurationMs(DEMO_STEPS[0].userPrompt["zh-Hans"], "1x");
  const t2x = computeTypingDurationMs(DEMO_STEPS[0].userPrompt["zh-Hans"], "2x");
  const tInstant = computeTypingDurationMs(DEMO_STEPS[0].userPrompt["zh-Hans"], "instant");
  assert.ok(t1x >= 1200 && t1x <= 1600, `1x typing duration should be 1.2s-1.6s (got ${t1x}ms)`);
  assert.ok(t2x >= 550 && t2x <= 850 && t2x < t1x, `2x typing duration should be ~half of 1x (got ${t2x}ms)`);
  assert.equal(tInstant, 0);

  // Progressive 3D mutations inside each turn via O(1) bundle selector
  const bundle = buildConversationalDemoBundle(fp, baseDesign);

  // Turn 1: Tool 0 (still bare) -> Tool 1 (Cream Wood walls/floor, NO ceiling) -> Tool 2 (floating ceiling added!)
  const t1Before = selectConversationalDemoState(bundle, 1, 0);
  const t1AfterStyle = selectConversationalDemoState(bundle, 1, 1);
  const t1AfterCeiling = selectConversationalDemoState(bundle, 1, 2);
  assert.equal(t1Before.design.finishes?.wallColor, "#dcdcd8", "before Tool 1 completes, still bare plaster");
  assert.equal(t1AfterStyle.design.themeMeta?.themeId, "cream_wood", "after Tool 1, Cream Wood finishes applied");
  assert.equal(Object.keys(t1AfterStyle.design.ceilingWall?.rooms ?? {}).length, 0, "after Tool 1 only, ceiling still unbuilt");
  assert.ok(Object.keys(t1AfterCeiling.design.ceilingWall?.rooms ?? {}).length > 0, "after Tool 2, floating ceiling built");

  // Turn 2: Tool 0 (0 furniture) -> Tool 1 (dry rooms furnished) -> Tool 2 (wet zones added)
  const t2Before = selectConversationalDemoState(bundle, 2, 0);
  const t2AfterDry = selectConversationalDemoState(bundle, 2, 1);
  const t2AfterWet = selectConversationalDemoState(bundle, 2, 2);
  assert.equal(t2Before.design.placements.length, 0);
  assert.ok(t2AfterDry.design.placements.length >= 8, "after Tool 1, dry showroom furniture placed");
  assert.ok(t2AfterWet.design.placements.length > t2AfterDry.design.placements.length, "after Tool 2, dual bath & kitchen fixtures added");

  // Turn 3/4/5 visual overlay progression via resolveDemoVisualStage
  assert.equal(resolveDemoVisualStage(3, "thinking", 0).cabinetDoorsOpen, false);
  assert.equal(resolveDemoVisualStage(3, "tools", 1).cabinetDoorsOpen, true);

  assert.equal(resolveDemoVisualStage(4, "tools", 0).xray, false);
  assert.equal(resolveDemoVisualStage(4, "tools", 1).xray, true);
  assert.equal(resolveDemoVisualStage(4, "tools", 1).fengshuiOverlay, false);
  assert.equal(resolveDemoVisualStage(4, "tools", 2).fengshuiOverlay, true);

  assert.equal(resolveDemoVisualStage(5, "tools", 0).xray, true);
  assert.equal(resolveDemoVisualStage(5, "tools", 1).xray, false);
  assert.equal(resolveDemoVisualStage(5, "done", 2).fengshuiOverlay, false);
  assert.equal(resolveDemoVisualStage(5, "done", 2).h3ShowcaseStage, "none");

  // Turn 6 MiniMax-H3 Showcase progression & clean exit reset
  assert.equal(resolveDemoVisualStage(6, "typing", 0).h3ShowcaseStage, "none");
  assert.equal(resolveDemoVisualStage(6, "thinking", 0).h3ShowcaseStage, "none");
  assert.equal(resolveDemoVisualStage(6, "tools", 0).h3ShowcaseStage, "none");
  assert.equal(resolveDemoVisualStage(6, "tools", 1).h3ShowcaseStage, "h3_image");
  assert.equal(resolveDemoVisualStage(6, "tools", 2).h3ShowcaseStage, "h3_image");
  assert.equal(resolveDemoVisualStage(6, "tools", 3).h3ShowcaseStage, "h3_video");
  assert.equal(resolveDemoVisualStage(6, "replying", 3).h3ShowcaseStage, "h3_video");
  assert.equal(resolveDemoVisualStage(6, "done", 3).h3ShowcaseStage, "h3_video");
  assert.equal(resolveDemoVisualStage(0, "done", 0).h3ShowcaseStage, "none");
});

test("advanceDemoTypingTick is strictly monotonic, prefix-consistent, and immune to mid-turn 1x <-> 2x speed toggles", () => {
  const prompt = DEMO_STEPS[1].userPrompt["zh-Hans"];
  const baseTypingMs = computeTypingDurationMs(prompt, "1x");
  assert.ok(prompt.length >= 30, "Turn 2 Chinese prompt should be multi-line");
  assert.ok(baseTypingMs >= 1200 && baseTypingMs <= 1600);

  // 1. Pure 1x typing: strictly monotonic non-decreasing, hits sending flash at full length, then finishes
  let state: DemoTypingTickState = {
    virtualElapsedMs: 0,
    typedChars: 0,
    isSendingFlash: false,
    finished: false,
  };
  let prevLen = 0;
  let prevText = "";
  let sawSendingFlash = false;
  let ticks1x = 0;

  while (!state.finished && ticks1x < 200) {
    state = advanceDemoTypingTick({
      prev: state,
      deltaMs: 28,
      promptLength: prompt.length,
      baseTypingMs,
      baseSendFlashMs: 190,
      speed: "1x",
    });
    ticks1x += 1;
    const text = prompt.slice(0, state.typedChars);
    assert.ok(state.typedChars >= prevLen, `typedChars must never decrease (${prevLen} -> ${state.typedChars})`);
    assert.ok(text.startsWith(prevText), "typed text must always preserve previous prefix");
    if (state.isSendingFlash) {
      sawSendingFlash = true;
      assert.equal(state.typedChars, prompt.length, "sending flash shows full prompt");
    }
    prevLen = state.typedChars;
    prevText = text;
  }
  assert.equal(state.finished, true);
  assert.equal(state.typedChars, prompt.length);
  assert.equal(sawSendingFlash, true, "should enter sending flash before commit");

  // 2. Mid-turn speed switch (1x -> 2x -> 1x): never resets or truncates already-typed characters and finishes faster
  let mixed: DemoTypingTickState = {
    virtualElapsedMs: 0,
    typedChars: 0,
    isSendingFlash: false,
    finished: false,
  };
  let mixedPrevLen = 0;
  let ticksMixed = 0;
  while (!mixed.finished && ticksMixed < 200) {
    const liveSpeed = ticksMixed < 15 ? "1x" : ticksMixed < 35 ? "2x" : "1x";
    mixed = advanceDemoTypingTick({
      prev: mixed,
      deltaMs: 28,
      promptLength: prompt.length,
      baseTypingMs,
      baseSendFlashMs: 190,
      speed: liveSpeed,
    });
    ticksMixed += 1;
    assert.ok(
      mixed.typedChars >= mixedPrevLen,
      `mid-turn speed switch must never rewind typedChars (${mixedPrevLen} -> ${mixed.typedChars})`,
    );
    mixedPrevLen = mixed.typedChars;
  }
  assert.equal(mixed.finished, true);
  assert.ok(ticksMixed < ticks1x, `switching to 2x mid-turn finishes faster (${ticksMixed} < ${ticks1x} ticks)`);

  // 3. Instant switch mid-typing completes immediately at full length
  const instantDone = advanceDemoTypingTick({
    prev: { virtualElapsedMs: 500, typedChars: 18, isSendingFlash: false, finished: false },
    deltaMs: 28,
    promptLength: prompt.length,
    baseTypingMs,
    speed: "instant",
  });
  assert.equal(instantDone.finished, true);
  assert.equal(instantDone.typedChars, prompt.length);
  assert.equal(instantDone.isSendingFlash, false);
});
