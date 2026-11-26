// 电路设计（docs/electrical.md 第 1 阶段）的单元测试：点位规则、分回路、走线、检查、需求单校验、智能体工具。
// 运行：npx tsx --test scripts/electrical.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { runTool } from "../src/lib/agent/tools";
import { CATALOG, findItem } from "../src/lib/home/catalog";
import { applyConversationPlan } from "../src/lib/home/conversation";
import { DEDICATED } from "../src/lib/home/electric/labels";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { DROP_LIMIT, mergeElectric } from "../src/lib/home/electric/settings";
import { doorsOf, wallIndex } from "../src/lib/home/electric/walls";
import { autoPlace, pointInPolygon } from "../src/lib/home/layout";
import { PRESETS } from "../src/lib/home/presets";
import type { Design, ElectricSettings, ImportedFloorplan, Placement, Pt } from "../src/lib/home/types";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
const panelNearEntrance = [{ kind: "panel" as const, x: hdb.doors[0].x + 0.8, z: hdb.doors[0].z + 0.3 }];

function furnish(): Placement[] {
  const out: Placement[] = [];
  const put = (uid: string, itemId: string, roomId: string, near?: string, facing?: string) => {
    const p = autoPlace(hdb, out, uid, itemId, roomId, near, facing);
    assert.ok(p, `${itemId} fits in ${roomId}`);
    out.push(p);
  };
  put("sofa", "SOF-JP-3", "living");
  put("tv", "CAB-TV-OAK", "living", undefined, "sofa");
  put("lamp", "LMP-FLR-PAPER", "living", "sofa");
  put("bed", "BED-Q-OAK", "master");
  put("ns", "NS-OAK", "master", "bed");
  put("wd", "WDR-2D-OAK", "master");
  put("desk", "DSK-LIFT", "bed2");
  return out;
}

const full: ElectricSettings = { smartLevel: "ready", waterHeater: "storage", kitchen: ["hob", "oven", "dishwasher"], laundry: ["washer", "dryer", "rack"], install: "concealed" };
const run = (settings: ElectricSettings = full, placements = furnish(), utilityPoints = panelNearEntrance) =>
  electricalPlan({ fp: hdb, placements, utilityPoints, settings, market: "SG", lookup: findItem });

test("every point gets a circuit and a route, and routes follow the walls", () => {
  const plan = run();
  assert.ok(plan.panel);
  for (const p of plan.points) {
    if (p.cls === "data") assert.equal(p.circuitId, undefined);
    else assert.ok(p.circuitId, `${p.device} in ${p.roomId} has a circuit`);
  }
  for (const c of plan.circuits) {
    assert.deepEqual(c.unreached, [], `${c.id} reaches every point`);
    assert.ok(c.lengthM > 0);
    // 示意户型的墙都是横平竖直的：走线在平面上不能有斜线
    for (const s of c.segments) assert.ok(Math.abs(s.a.x - s.b.x) < 0.01 || Math.abs(s.a.z - s.b.z) < 0.01, `${c.id} segment is axis-aligned`);
    assert.ok(c.dropPct <= DROP_LIMIT * 100, `${c.id} voltage drop within the limit`);
  }
});

test("dedicated appliances get one circuit each; shared circuits respect their limits", () => {
  const plan = run();
  for (const c of plan.circuits.filter((x) => DEDICATED.includes(x.cls))) assert.equal(c.points.length, 1, `${c.id} ${c.cls}`);
  // 默认：每间卧室和客厅一台空调
  const acRooms = hdb.rooms.filter((r) => r.kind === "bedroom" || r.kind === "living").length;
  assert.equal(plan.circuits.filter((c) => c.cls === "ac").length, acRooms);
  assert.equal(plan.circuits.filter((c) => c.cls === "water_heater").length, hdb.rooms.filter((r) => r.kind === "bathroom").length);
  assert.equal(plan.circuits.filter((c) => c.cls === "hob").length, 1);
  const hob = plan.circuits.find((c) => c.cls === "hob")!;
  assert.ok(hob.breakerA >= 32 && hob.cableMm2 >= 6, "hob gets a heavy circuit");
  for (const c of plan.circuits.filter((x) => x.cls === "general")) assert.ok(c.points.filter((id) => plan.points.find((p) => p.id === id)!.loadW > 0).length <= 8);
});

test("every room gets a light and a switch; bathroom switches sit outside", () => {
  const plan = run();
  for (const r of hdb.rooms) {
    assert.ok(plan.points.some((p) => p.device === "light" && p.roomId === r.id), `light in ${r.id}`);
    const sw = plan.points.find((p) => p.device === "switch" && p.serves === r.id);
    assert.ok(sw, `switch for ${r.id}`);
    assert.equal(sw.circuitId, plan.points.find((p) => p.device === "light" && p.roomId === r.id)!.circuitId, `${r.id} switch and light share a circuit`);
    if (r.kind === "bathroom") assert.notEqual(sw.roomId, r.id);
  }
});

test("points avoid doorways, the wardrobe and the assumed shower end", () => {
  const placements = furnish();
  const plan = run(full, placements);
  for (const p of plan.points.filter((x) => x.mount === "wall")) {
    for (const d of hdb.doors) assert.ok(Math.hypot(p.at.x - d.x, p.at.z - d.z) > 0.5 || p.h > 2.35, `${p.device} clear of door ${d.id}`);
  }
  const wd = placements.find((p) => p.uid === "wd")!;
  const it = findItem(wd.itemId)!;
  const half = it.w / 2;
  for (const p of plan.points.filter((x) => x.roomId === "master" && x.mount === "wall" && x.h < it.h)) {
    const behind = Math.abs(p.at.x - wd.x) < half && Math.abs(p.at.z - wd.z) < it.d;
    assert.ok(!behind, `${p.device} is not behind the wardrobe`);
  }
  const idx = wallIndex(hdb);
  for (const r of hdb.rooms.filter((x) => x.kind === "bathroom")) {
    const door = doorsOf(hdb, idx, r.id)[0].at;
    const reach = Math.max(...r.polygon.map((q) => Math.hypot(q.x - door.x, q.z - door.z)));
    for (const p of plan.points.filter((x) => x.roomId === r.id && x.mount === "wall" && x.h < 1.8))
      assert.ok(Math.hypot(p.at.x - door.x, p.at.z - door.z) <= 0.6 * reach, `${p.device} is outside the shower end of ${r.id}`);
  }
});

test("smart-home ready adds neutral wires, curtain power and network points; traditional does not", () => {
  const ready = run();
  assert.ok(ready.points.filter((p) => p.device === "switch").every((p) => p.neutral));
  assert.ok(ready.points.some((p) => p.device === "curtain"));
  assert.ok(ready.points.some((p) => p.device === "data"));
  assert.ok(ready.issues.some((i) => i.code === "neutral"));
  const none = run({ ...full, smartLevel: "none" });
  assert.ok(none.points.every((p) => !p.neutral && p.device !== "curtain" && p.device !== "data" && p.device !== "doorbell"));
});

test("the household shelter gets no points and no routes", () => {
  const shelter = hdb.rooms.find((r) => r.id === "bed3")!;
  const plan = run({ ...full, shelterRoomId: shelter.id });
  assert.ok(plan.points.every((p) => p.roomId !== shelter.id));
  assert.ok(plan.circuits.every((c) => c.cls !== "ac" || !c.rooms.includes(shelter.id)));
  const inside = (p: Pt) => pointInPolygon(p, shelter.polygon) && shelter.polygon.every((a, i) => {
    const b = shelter.polygon[(i + 1) % shelter.polygon.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    return Math.abs((p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x)) / len > 0.02;
  });
  for (const c of plan.circuits) for (const s of c.segments) assert.ok(!inside({ x: (s.a.x + s.b.x) / 2, z: (s.a.z + s.b.z) / 2 }), `${c.id} stays out of the shelter`);
  assert.ok(plan.issues.some((i) => i.code === "shelter"));
});

test("without a marked panel auto-inferred origins route by default, while autoInferOrigins:false stays a draft", () => {
  const inferred = run(full, furnish(), []);
  assert.ok(inferred.panel && inferred.originsInferred);
  assert.ok(inferred.circuits.length > 0 && inferred.circuits.every((c) => c.segments.length > 0));

  const draft = electricalPlan({ fp: hdb, placements: furnish(), utilityPoints: [], settings: full, market: "SG", lookup: findItem, autoInferOrigins: false });
  assert.equal(draft.panel, undefined);
  assert.ok(draft.issues.some((i) => i.code === "no_panel"));
  assert.ok(draft.circuits.length > 0 && draft.circuits.every((c) => c.segments.length === 0));
});

test("panel ways and the main switch are checked when given", () => {
  const plan = run({ ...full, panelWays: 6, mainA: 30 });
  assert.ok(plan.circuits.length > 6);
  assert.ok(plan.issues.some((i) => i.code === "ways" && i.level === "warn"));
  assert.ok(plan.issues.some((i) => i.code === "main" && i.level === "warn"));
  const roomy = run({ ...full, panelWays: 40, mainA: 200 });
  assert.ok(!roomy.issues.some((i) => i.code === "ways"));
  assert.ok(roomy.issues.some((i) => i.code === "main" && i.level === "info"));
});

test("a structural clue on the only shared wall blocks the route into the next room", () => {
  const sq = (x: number) => [{ x, z: 0 }, { x: x + 4, z: 0 }, { x: x + 4, z: 4 }, { x, z: 4 }];
  const plan: ImportedFloorplan = {
    id: "two-rooms", name: { en: "Two", "zh-Hans": "两间", "zh-Hant": "兩間", ja: "2部屋" }, blurb: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" }, source: "test", format: "dxf",
    rooms: [
      { id: "a", kind: "living", name: { en: "A", "zh-Hans": "A", "zh-Hant": "A", ja: "A" }, polygon: sq(0), area: 16 },
      { id: "b", kind: "bedroom", name: { en: "B", "zh-Hans": "B", "zh-Hant": "B", ja: "B" }, polygon: sq(4), area: 16 },
    ],
    doors: [{ id: "d", x: 4, z: 2, rad: 0 }], wallClues: [], bounds: { minX: 0, maxX: 8, minZ: 0, maxZ: 4 },
  };
  const go = (fp: ImportedFloorplan) => electricalPlan({ fp, placements: [], utilityPoints: [{ kind: "panel", x: 1, z: 1 }], market: "SG", lookup: findItem });
  const open = go(plan);
  assert.ok(open.circuits.every((c) => c.unreached.length === 0));
  const blocked = go({ ...plan, wallClues: [{ a: { x: 4, z: 0 }, b: { x: 4, z: 4 }, reason: "label" }] });
  const inB = new Set(blocked.points.filter((p) => p.roomId === "b" && p.cls !== "data").map((p) => p.id));
  assert.ok(inB.size > 0);
  assert.ok([...inB].every((id) => blocked.circuits.some((c) => c.unreached.includes(id))));
  assert.ok(blocked.issues.some((i) => i.code === "unreached"));
});

test("the brief is validated and merged; a new floor plan clears room-specific fields", () => {
  const merged = mergeElectric(undefined, { smartLevel: "none", acRooms: ["master"], panelWays: 10 }, hdb, "SG");
  assert.equal(merged.install, "trunking", "Singapore defaults to surface trunking");
  assert.deepEqual(merged.acRooms, ["master"]);
  assert.equal(mergeElectric(merged, { panelWays: null }, hdb, "SG").panelWays, undefined);
  assert.throws(() => mergeElectric(merged, { smartLevel: "full" }, hdb, "SG"), /smartLevel/);
  assert.throws(() => mergeElectric(merged, { acRooms: ["nowhere"] }, hdb, "SG"), /acRooms/);
  assert.throws(() => mergeElectric(merged, { panelWays: 2.5 }, hdb, "SG"), /panelWays/);
  assert.throws(() => mergeElectric(merged, { shelterRoomId: "nowhere" }, hdb, "SG"), /shelterRoomId/);
  const d: Design = { id: "eltest", createdAt: 0, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [], electric: { ...merged, shelterRoomId: "bed3" } };
  applyConversationPlan(d, PRESETS.find((p) => p.id === "sg-condo-2br")!, false);
  assert.equal(d.electric?.acRooms, undefined);
  assert.equal(d.electric?.shelterRoomId, undefined);
  assert.equal(d.electric?.smartLevel, "none");
});

test("the agent saves the brief and drafts the design through tools", async () => {
  const d: Design = { id: "eltool", createdAt: 0, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [] };
  const ctx = { design: d, zhihuCalls: 2 };
  const brief = await runTool("set_electric_brief", { smart_level: "ready", kitchen: ["oven"], water_heater: "instant", main_breaker_a: 40 }, ctx);
  assert.ok(brief.ok);
  assert.deepEqual(d.electric?.kitchen, ["oven"]);
  assert.equal(d.electric?.mainA, 40);
  const draft = await runTool("auto_electrical", {}, ctx);
  assert.equal((draft.data as { status: string }).status, "drafted");
  assert.equal(draft.artifact?.kind, "electrical");
  d.utilityPoints = panelNearEntrance;
  const routed = await runTool("auto_electrical", {}, ctx);
  const data = routed.data as { status: string; circuits: { purpose: string; unrouted: number }[] };
  assert.equal(data.status, "drafted");
  assert.ok(data.circuits.some((c) => c.purpose === "Oven"));
  assert.ok(!data.circuits.some((c) => c.purpose === "Induction hob"), "hob removed from the brief");
  assert.ok(data.circuits.every((c) => c.unrouted === 0));
  await assert.rejects(runTool("set_electric_brief", { install: "underfloor" }, ctx));
});

test("every sample floor plan drafts without errors", () => {
  for (const fp of PRESETS) {
    const plan = electricalPlan({ fp, placements: [], utilityPoints: [{ kind: "panel", ...centre(fp.rooms[0].polygon) }], market: fp.market ?? "SG", lookup: (id) => CATALOG.find((x) => x.id === id) });
    assert.ok(plan.circuits.length >= 5, fp.id);
    assert.ok(plan.circuits.every((c) => c.unreached.length === 0), `${fp.id} routes every point`);
  }
});

function centre(poly: Pt[]): Pt {
  return { x: poly.reduce((s, p) => s + p.x, 0) / poly.length, z: poly.reduce((s, p) => s + p.z, 0) / poly.length };
}
