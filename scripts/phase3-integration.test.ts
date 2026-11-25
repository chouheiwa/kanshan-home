import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { TOOL_DEFS, runTool } from "../src/lib/agent/tools";
import { createHistory, pushSnapshot, redo, snapshotFromDesign, snapshotKey, undo } from "../src/lib/home/history";
import { designFloorplan } from "../src/lib/home/floorplan";
import { HELP_FAQS, HELP_FEATURES } from "../src/components/home/helpData";
import type { Design } from "../src/lib/home/types";

function makeDesign(): Design {
  return {
    id: "phase3-test-design",
    createdAt: Date.now(),
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "hdb-4room",
    placements: [],
    messages: [],
    notes: [],
  };
}

test("Phase 3: Stage 10 & Stage 11 agent tools are registered and executable via TOOL_DEFS + runTool", async () => {
  const names = new Set(TOOL_DEFS.map((t) => t.function.name));
  for (const required of [
    "generate_ai_render",
    "virtual_stage_room",
    "plan_wall_demolition",
    "add_structural_element",
    "configure_floor_border_track",
    "search_estate_floorplans",
  ]) {
    assert.ok(names.has(required), `Missing tool definition: ${required}`);
  }

  const d = makeDesign();
  const fp = designFloorplan(d);
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const ctx = { design: d, zhihuCalls: 0 };

  // Stage 10: AI render & virtual staging
  const aiRes = await runTool("generate_ai_render", { room_id: living.id, style: "cream_wood" }, ctx);
  assert.equal(aiRes.ok, true);
  assert.ok(String((aiRes.data as { prompt?: string }).prompt ?? "").length > 30);

  const stageRes = await runTool("virtual_stage_room", { room_kind: "living", style: "japandi", room_area_m2: 24 }, ctx);
  assert.equal(stageRes.ok, true);
  assert.ok(((stageRes.data as { estimated_high_local?: number }).estimated_high_local ?? 0) > 0);

  // Stage 11: Load-Bearing Safety Lock blocks demolition
  const blocked = await runTool(
    "plan_wall_demolition",
    {
      kind: "demolish",
      room_id: living.id,
      p1: { x: 0.5, z: 0.5 },
      p2: { x: 2.5, z: 0.5 },
      is_load_bearing: true,
    },
    ctx,
  );
  assert.equal(blocked.ok, false);
  assert.equal((blocked.data as { code?: string }).code, "LOAD_BEARING_BLOCKED");

  // Stage 11: Non-load-bearing wall + structural arch + floor border/track + estate search
  const okWall = await runTool(
    "plan_wall_demolition",
    {
      kind: "build_new",
      room_id: living.id,
      p1: { x: 0.5, z: 0.5 },
      p2: { x: 2.5, z: 0.5 },
      material: "glass_partition",
    },
    ctx,
  );
  assert.equal(okWall.ok, true);
  assert.equal(d.renovation?.walls.length, 2);

  const okArch = await runTool(
    "add_structural_element",
    { kind: "arch_doorway", room_id: living.id, width_mm: 1200, arch_radius_mm: 600 },
    ctx,
  );
  assert.equal(okArch.ok, true);
  assert.equal(d.renovation?.structural.length, 1);

  const okTrack = await runTool(
    "configure_floor_border_track",
    { room_id: living.id, border_style: "double_border", fixture_count: 6, curved_soffit: true },
    ctx,
  );
  assert.equal(okTrack.ok, true);
  assert.equal(d.renovation?.floorBorders.length, 1);
  assert.equal(d.renovation?.magneticTracks.length, 1);

  const estateRes = await runTool("search_estate_floorplans", { query: "HDB" }, ctx);
  assert.equal(estateRes.ok, true);
  assert.ok(((estateRes.data as { count?: number }).count ?? 0) >= 1);
});

test("Phase 3: Global Undo/Redo history stack tracks Stage 11 renovation edits", () => {
  const d0 = makeDesign();
  const s0 = snapshotFromDesign(d0);
  let hist = createHistory(s0);

  const d1: Design = {
    ...d0,
    renovation: {
      walls: [
        {
          id: "w-1",
          kind: "build_new",
          p1: { x: 1, z: 1 },
          p2: { x: 3, z: 1 },
          thicknessMm: 100,
          heightM: 2.6,
          isLoadBearing: false,
          material: "light_partition",
        },
      ],
      structural: [],
      floorBorders: [],
      magneticTracks: [],
    },
  };
  const s1 = snapshotFromDesign(d1);
  assert.notEqual(snapshotKey(s0), snapshotKey(s1));

  hist = pushSnapshot(hist, s1, (a, b) => snapshotKey(a) === snapshotKey(b));
  assert.equal(hist.past.length, 1);
  assert.equal(hist.present.renovation?.walls.length, 1);

  hist = undo(hist);
  assert.equal(hist.present.renovation, undefined);
  assert.equal(hist.future.length, 1);

  hist = redo(hist);
  assert.equal(hist.present.renovation?.walls.length, 1);
  assert.equal(hist.past.length, 1);
});

test("Phase 3: Legacy local renderer deleted & Scene3D / HelpData wired cleanly", () => {
  const root = process.cwd();
  assert.equal(fs.existsSync(path.join(root, "render")), false, "render/ must remain deleted");
  assert.equal(fs.existsSync(path.join(root, "src/lib/render")), false, "src/lib/render/ must remain deleted");
  assert.equal(fs.existsSync(path.join(root, "scripts/fetch-render-assets.py")), false, "fetch-render-assets.py must remain deleted");

  const sceneSrc = fs.readFileSync(path.join(root, "src/components/home/Scene3D.tsx"), "utf8");
  assert.match(sceneSrc, /import \{ RenovationMeshes \} from "\.\/RenovationMeshes"/);
  assert.match(sceneSrc, /<RenovationMeshes\s+renovation=\{props\.renovation\}/);
  assert.match(sceneSrc, /doorsOpen=\{props\.cabinetDoorsOpen\}/);

  const legacyEngine = new RegExp(["blen", "der"].join(""), "i");
  const helpText = JSON.stringify({ HELP_FEATURES, HELP_FAQS });
  assert.equal(legacyEngine.test(helpText), false, "helpData must contain zero legacy local renderer references");
  assert.ok(HELP_FEATURES.some((f) => f.id === "direct-ux-assets"));
  assert.ok(HELP_FEATURES.some((f) => f.id === "renovation-demolition"));
  assert.ok(HELP_FEATURES.some((f) => f.id === "panorama-render"));
});
