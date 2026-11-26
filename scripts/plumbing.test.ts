import assert from "node:assert/strict";
import test from "node:test";
import { PRESETS } from "../src/lib/home/presets";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { validateUtilityPoints } from "../src/lib/home/utilities";
import { runTool } from "../src/lib/agent/tools";
import type { Design, Pt, UtilityPoint } from "../src/lib/home/types";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
const centre = (poly: Pt[]): Pt => ({
  x: poly.reduce((s, p) => s + p.x, 0) / poly.length,
  z: poly.reduce((s, p) => s + p.z, 0) / poly.length,
});

const kitchen = hdb.rooms.find((r) => r.kind === "kitchen")!;
const baths = hdb.rooms.filter((r) => r.kind === "bathroom");

test("plumbing auto-infers origins by default and drafts without routes when autoInferOrigins is false", () => {
  const auto = plumbingPlan({ fp: hdb, utilityPoints: [], market: "SG" });
  assert.ok(auto.supply && auto.stacks.length >= 1 && auto.originsInferred);
  assert.ok(auto.runs.length >= 2);

  const plan = plumbingPlan({ fp: hdb, utilityPoints: [], market: "SG", autoInferOrigins: false });
  assert.ok(plan.fixtures.some((f) => f.kind === "sink"), "kitchen sink derived");
  assert.ok(plan.fixtures.some((f) => f.kind === "toilet"), "bathroom toilet derived");
  assert.ok(plan.fixtures.some((f) => f.kind === "shower"), "bathroom shower derived");
  assert.ok(plan.fixtures.some((f) => f.kind === "water_heater"), "water heater derived");
  assert.equal(plan.runs.length, 0);
  assert.ok(plan.issues.some((i) => i.code === "no_supply"));
  assert.ok(plan.issues.some((i) => i.code === "no_stack"));
});

test("multi-stack plumbing routes cold, hot and gravity drains orthogonally to nearest stack", () => {
  const pts: UtilityPoint[] = [
    { kind: "supply", ...centre(kitchen.polygon) },
    { kind: "stack", ...centre(kitchen.polygon) },
    ...baths.map((b) => ({ kind: "stack" as const, ...centre(b.polygon) })),
  ];
  const validated = validateUtilityPoints(pts, hdb);
  assert.equal(validated.filter((p) => p.kind === "stack").length, 1 + baths.length);

  const plan = plumbingPlan({ fp: hdb, utilityPoints: validated, market: "SG" });
  assert.ok(plan.supply, "supply snapped");
  assert.equal(plan.stacks.length, 1 + baths.length, "all marked stacks preserved");

  const cold = plan.runs.find((r) => r.system === "cold");
  const hot = plan.runs.filter((r) => r.system === "hot");
  const drains = plan.runs.filter((r) => r.system === "drain");
  assert.ok(cold && cold.lengthM > 0 && cold.unreached.length === 0, "cold water reaches every cold fixture");
  assert.ok(hot.length >= 1 && hot.every((r) => r.lengthM > 0 && r.unreached.length === 0), "hot water reaches every hot fixture");
  assert.ok(drains.length >= 2, "multiple drain stacks split drainage into multiple gravity trees");
  assert.ok(drains.every((r) => r.unreached.length === 0 && typeof r.fallMm === "number"), "every drain fixture reaches its nearest stack");
  assert.ok(plan.totals.coldPipeM > 0 && plan.totals.hotPipeM > 0);
  assert.ok(plan.totals.drain50M > 0, "DN50 branch pipe length must be non-zero even when a toilet shares the tree");
  assert.ok(plan.totals.drain110M > 0, "DN110 toilet trunk length must be non-zero");
  assert.ok(plan.totals.angleValves >= 6 && plan.totals.angleValves <= 14, "angle valves exclude shower mixer and water heater");
});

test("single distant stack triggers slope/dry-zone engineering checks and shelter forbids pipes", () => {
  const onlyKitchenStack: UtilityPoint[] = [
    { kind: "supply", ...centre(kitchen.polygon) },
    { kind: "stack", ...centre(kitchen.polygon) },
  ];
  const plan = plumbingPlan({
    fp: hdb,
    utilityPoints: onlyKitchenStack,
    settings: { smartLevel: "ready", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "trunking", floorRaiseMm: 40 },
    market: "SG",
  });
  const drainRun = plan.runs.find((r) => r.system === "drain");
  assert.ok(drainRun, "single stack still routes drains");
  assert.ok(plan.issues.some((i) => i.code === "drain_slope" || i.code === "drain_dry_room" || i.code === "toilet_shift"), "flags engineering risk on long single-stack drain");

  const bed3 = hdb.rooms.find((r) => r.kind === "bedroom")!;
  const shelterPlan = plumbingPlan({
    fp: hdb,
    utilityPoints: [{ kind: "supply", ...centre(bed3.polygon) }],
    settings: { smartLevel: "ready", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "trunking", shelterRoomId: bed3.id },
    market: "SG",
  });
  assert.ok(shelterPlan.issues.some((i) => i.code === "supply_in_shelter" && i.level === "risk"));
});

test("auto_plumbing agent tool returns deterministic runs and materials", async () => {
  const d: Design = {
    id: "plumbtool", createdAt: 0, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [],
    utilityPoints: [
      { kind: "supply", ...centre(kitchen.polygon) },
      { kind: "stack", ...centre(kitchen.polygon) },
      ...baths.map((b) => ({ kind: "stack" as const, ...centre(b.polygon) })),
    ],
  };
  const res = await runTool("auto_plumbing", {}, { design: d, zhihuCalls: 0 });
  assert.equal(res.ok, true);
  assert.equal(res.artifact?.kind, "plumbing");
  const data = res.data as { status: string; stacks_marked: number; runs: { system: string; length_m: number }[] };
  assert.equal(data.status, "drafted");
  assert.equal(data.stacks_marked, 1 + baths.length);
  assert.ok(data.runs.some((r) => r.system === "Cold water" && r.length_m > 0));
  assert.ok(data.runs.some((r) => r.system === "Drainage" && r.length_m > 0));
});

test("kitchen-only floor plan without bathroom emits no_heater warning", () => {
  const noBathFp = { ...hdb, rooms: hdb.rooms.filter((r) => r.kind !== "bathroom") };
  const plan = plumbingPlan({
    fp: noBathFp,
    utilityPoints: [
      { kind: "supply", ...centre(kitchen.polygon) },
      { kind: "stack", ...centre(kitchen.polygon) },
    ],
    market: "SG",
  });
  assert.ok(plan.issues.some((i) => i.code === "no_heater" && i.level === "warn"));
});
