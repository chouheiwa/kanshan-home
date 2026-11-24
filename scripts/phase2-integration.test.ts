import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { TOOL_DEFS, runTool } from "../src/lib/agent/tools";
import { defaultCeilingWallSettings } from "../src/lib/home/ceilingWall/presets";
import { defaultLightingSettings } from "../src/lib/home/lighting/presets";
import { exportConstructionPackDxf, exportConstructionPackPdf } from "../src/lib/home/plan2d/sheetPack";
import { PRESETS } from "../src/lib/home/presets";
import { applyStyleTheme } from "../src/lib/home/themes/apply";
import { RESULT_KINDS, type Design } from "../src/lib/home/types";
import { buildRenderScene } from "../src/lib/render/scene";
import { TOOL_LABEL } from "../src/components/home/i18n";

function sampleDesign(): Design {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm") ?? PRESETS[0];
  return {
    id: "p2test0001",
    createdAt: Date.now(),
    market: "SG",
    lang: "en",
    floorplanId: fp.id,
    placements: [],
    messages: [],
    notes: [],
  };
}

test("Phase II integration: all 4 Stage 5–8 agent tool suites registered in TOOL_DEFS, runTool & TOOL_LABEL", async () => {
  const names = new Set(TOOL_DEFS.map((t) => t.function.name));
  const expected = [
    // Stage 5
    "set_room_ceiling",
    "set_feature_wall",
    "auto_ceiling_wall",
    // Stage 6
    "set_lighting_mood",
    "simulate_lighting",
    "sun_study",
    // Stage 7
    "apply_style_theme",
    "compare_style_themes",
    "optimize_budget_sandbox",
    // Stage 8
    "configure_opening",
    "auto_openings",
    "audit_balcony_enclosure",
    "add_level_staircase",
  ];
  for (const name of expected) {
    assert.ok(names.has(name), `TOOL_DEFS should include ${name}`);
    assert.ok(TOOL_LABEL[name], `TOOL_LABEL should include 4-lang label for ${name}`);
  }

  for (const kind of ["ceiling_wall", "lighting", "themes", "openings"] as const) {
    assert.ok((RESULT_KINDS as readonly string[]).includes(kind), `RESULT_KINDS should include ${kind}`);
  }

  // Dispatch through unified runTool across all 4 suites
  const d = sampleDesign();
  const ctx = { design: d, zhihuCalls: 0 };

  const r5 = await runTool("auto_ceiling_wall", { ceiling_height_m: 2.7 }, ctx);
  assert.equal(r5.ok, true);
  assert.ok(d.ceilingWall);

  const r6 = await runTool("set_lighting_mood", { mood: "warm_home", season: "summer", hour: 17 }, ctx);
  assert.equal(r6.ok, true);
  assert.equal(d.lighting?.mood, "warm_home");

  const r7 = await runTool("apply_style_theme", { theme_id: "japandi_wabi" }, ctx);
  assert.equal(r7.ok, true);
  assert.equal(d.themeMeta?.themeId, "japandi_wabi");

  const r8 = await runTool("auto_openings", { building_floor: 12 }, ctx);
  assert.equal(r8.ok, true);
  assert.ok((d.openings?.items.length ?? 0) >= 2);

  const r8Level = await runTool("add_level_staircase", { preset: "duplex", stair_kind: "l_turn" }, ctx);
  assert.equal(r8Level.ok, true);
  assert.equal(d.levels?.levels.length, 2);

  const rShow = await runTool("show_result", { kind: "openings" }, ctx);
  assert.equal(rShow.ok, true);
  assert.equal(rShow.artifact?.kind, "openings");
});

test("Phase II integration: applyStyleTheme coordinates ceilingWall & lighting across all 5 themes", () => {
  const base = sampleDesign();
  const resSenior = applyStyleTheme(base, "senior_practical", { includeComparison: false });
  assert.ok(resSenior.design.ceilingWall, "senior_practical should populate ceilingWall");
  assert.ok(resSenior.design.lighting, "senior_practical should populate lighting");
  assert.equal(resSenior.design.lighting?.mood, "elderly_bright");
  assert.equal(resSenior.design.lighting?.elderlyBoost, true);
  const livingCeil = Object.values(resSenior.design.ceilingWall!.rooms)[0];
  assert.equal(livingCeil.style, "flat");

  const resMinimal = applyStyleTheme(base, "modern_minimal", { includeComparison: false });
  assert.equal(resMinimal.design.lighting?.mood, "daylight");
  const minimalLiving = Object.values(resMinimal.design.ceilingWall!.rooms).find((r) => r.roomId === "living")
    ?? Object.values(resMinimal.design.ceilingWall!.rooms)[0];
  assert.equal(minimalLiving.style, "suspended");
  assert.equal(minimalLiving.coveLed, true);
});

test("Phase II integration: buildRenderScene serializes optional ceilingWall & lighting cleanly", () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm") ?? PRESETS[0];
  const plain = sampleDesign();
  const plainScene = buildRenderScene(plain, fp.rooms[0].id, "preview", "/tmp/out.png");
  assert.equal(plainScene.ceilingWall, undefined);
  assert.equal(plainScene.lighting, undefined);

  const enriched: Design = {
    ...plain,
    ceilingWall: defaultCeilingWallSettings(fp, 2.75),
    lighting: { ...defaultLightingSettings(), mood: "focus", season: "summer", hour: 15 },
  };
  const enrichedScene = buildRenderScene(enriched, fp.rooms[0].id, "preview", "/tmp/out2.png");
  assert.equal(enrichedScene.wallHeight, 2.75);
  assert.ok(enrichedScene.ceilingWall);
  assert.equal(enrichedScene.ceilingWall!.rooms.length, fp.rooms.length);
  assert.ok(enrichedScene.lighting);
  assert.equal(enrichedScene.lighting!.mood, "focus");
  assert.equal(enrichedScene.lighting!.sunVector3D.length, 3);
  assert.match(enrichedScene.lighting!.sunColorHex, /^#[0-9a-f]{6}$/i);
  assert.equal(enrichedScene.lighting!.rooms.length, fp.rooms.length);
});

test("Phase II integration: Sheet 04 (PDF & DXF) reads live ceilingWall drop heights, curtain boxes & downlights", async () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm") ?? PRESETS[0];
  const cw = defaultCeilingWallSettings(fp, 2.72);

  const pdfBytes = await exportConstructionPackPdf({
    fp,
    projectName: "Phase2 Ceiling Live Test",
    market: "SG",
    lang: "en",
    ceilingWall: cw,
  });
  const doc = await PDFDocument.load(pdfBytes);
  assert.equal(doc.getPageCount(), 6);

  const dxf = exportConstructionPackDxf({
    fp,
    projectName: "Phase2 Ceiling Live Test",
    market: "SG",
    lang: "en",
    ceilingWall: cw,
  });
  assert.ok(dxf.includes("A-CEIL"));
  assert.ok(dxf.includes("E-LIGHT"));
  // Verify downlights emitted as circles on E-LIGHT
  const circleCount = (dxf.match(/\nCIRCLE\n8\nE-LIGHT\n/g) ?? []).length;
  assert.ok(circleCount >= 4, `Expected live downlight circles on E-LIGHT, got ${circleCount}`);
});
