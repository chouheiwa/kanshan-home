// 格局风水确定性引擎单元测试：合成户型 fixture + 内置 SG HDB / CN / Villa 真实模板。
// Run: KANSHAN_DB=:memory: npx tsx --test scripts/fengshui.test.ts
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import test from "node:test";

import { analyzeFengshui, applyFengshuiRemedy, FENGSHUI_DISCLAIMER, type FengshuiReport } from "../src/lib/home/fengshui";
import { PRESETS, boundsOf, splitTJunctions } from "../src/lib/home/presets";
import { findEstateFloorplan } from "../src/lib/home/estateLibrary";
import { autoPlace, pointInPolygon, validate } from "../src/lib/home/layout";
import { makeOrientedBox, obbInsidePolygon } from "../src/lib/home/spatial/usageField";
import { findItem } from "../src/lib/home/catalog";
import { buildInitialVillaDesign } from "../src/lib/home/levels/villaTemplates";
import { selectToolsForTurn, TOOL_DEFS } from "../src/lib/agent/tools";
import type { CabinetSpec } from "../src/lib/home/cabinet/types";
import type { Design, Floorplan, Placement, Pt, Room, RoomKind } from "../src/lib/home/types";

// ---------- fixture helpers ----------
const N = (s: string) => ({ en: s, "zh-Hans": s, "zh-Hant": s, ja: s });

function room(id: string, kind: RoomKind, rect: [number, number, number, number]): Room {
  const [x0, z0, x1, z1] = rect;
  return {
    id,
    kind,
    name: N(id),
    polygon: [
      { x: x0, z: z0 },
      { x: x1, z: z0 },
      { x: x1, z: z1 },
      { x: x0, z: z1 },
    ],
    area: (x1 - x0) * (z1 - z0),
  };
}

function fpOf(rooms: Room[], doors: [number, number][]): Floorplan {
  const rs = splitTJunctions(rooms);
  return {
    id: "fixture",
    name: N("fixture"),
    blurb: N("fixture"),
    source: "test",
    rooms: rs,
    doors: doors.map(([x, z], i) => ({ id: `d${i}`, x, z, rad: 0 })),
    bounds: boundsOf(rs),
  };
}

function designOf(fp: Floorplan, placements: Placement[] = [], extra: Partial<Design> = {}): Design {
  return {
    id: "test-design",
    createdAt: 0,
    market: "CN",
    lang: "zh-Hans",
    importedFloorplan: { ...fp, format: "png", wallClues: [] },
    placements,
    messages: [],
    notes: [],
    north: 0,
    ...extra,
  };
}

const put = (uid: string, itemId: string, roomId: string, x: number, z: number, rot: number): Placement => ({ uid, itemId, roomId, x, z, rot });

const byRule = (r: FengshuiReport, rule: string) => r.findings.filter((f) => f.ruleId === rule);
const actionable = (r: FengshuiReport) => r.findings.filter((f) => f.action && f.severity !== "good");

/** 断言化解后新增/改动的家具全部通过确定性零穿模校验 */
function assertZeroClipping(before: Design, after: Design, fp: Floorplan) {
  for (const p of after.placements) {
    const item = findItem(p.itemId);
    assert.ok(item, `unknown item ${p.itemId}`);
    const others = after.placements.filter((q) => q.uid !== p.uid);
    const res = validate(fp, others, p, after.cabinets ? { cabinets: after.cabinets } : undefined);
    assert.ok(res.ok, `placement ${p.uid} (${p.itemId}) clipping: ${res.ok ? "" : res.reason}`);
    const room = fp.rooms.find((r) => r.id === p.roomId);
    assert.ok(room, `room ${p.roomId} exists`);
    assert.ok(pointInPolygon({ x: p.x, z: p.z }, room.polygon), `${p.uid} center inside room`);
  }
  void before;
}

// ---------- 1. 入户穿堂煞 ----------
test("through_draft: 大门直对阳台宽推拉门 → warning + 一键屏风化解提升评分且零穿模", () => {
  const fp = fpOf(
    [room("living", "living", [0, 0, 6, 4]), room("balcony", "balcony", [0, -1.5, 6, 0])],
    [[2, 0], [2.8, 0], [3.6, 0], [2.8, 4]],
  );
  const d = designOf(fp);
  const r = analyzeFengshui(null, d, 0, fp);
  const warns = byRule(r, "through_draft").filter((f) => f.severity === "warning");
  assert.equal(warns.length, 1);
  assert.equal(warns[0].action?.type, "place_entry_screen");
  assert.equal(warns[0].overlay?.kind, "line");
  assert.ok(warns[0].traditional["zh-Hans"].includes("穿堂"));
  assert.ok(warns[0].scientific["zh-Hans"].includes("对流"));

  const res = applyFengshuiRemedy(null, d, warns[0].id, fp);
  assert.ok(res.ok, res.message["zh-Hans"]);
  assert.ok(res.afterScore > res.beforeScore, `${res.beforeScore} -> ${res.afterScore}`);
  assert.ok(res.addedItemIds.includes("SCR-ENTRY-OAK"));
  assertZeroClipping(d, res.design, fp);
  const r2 = analyzeFengshui(null, res.design, 0, fp);
  assert.equal(byRule(r2, "through_draft").filter((f) => f.severity === "warning").length, 0);
  assert.ok(byRule(r2, "through_draft").some((f) => f.severity === "good"));
  // 幂等：重复化解不重复加屏风
  const again = applyFengshuiRemedy(null, res.design, "through_draft", fp);
  assert.equal(again.ok, false);
});

test("through_draft: 入户视线先遇实墙 → 藏风聚气 good（SG HDB 真实模板）", () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const d = designOf(fp, [], { floorplanId: "sg-hdb-4rm", importedFloorplan: undefined });
  const r = analyzeFengshui(null, d);
  assert.ok(byRule(r, "through_draft").some((f) => f.severity === "good"));
  assert.equal(byRule(r, "through_draft").filter((f) => f.severity === "warning").length, 0);
  assert.equal(r.entry?.inferred, false);
});

// ---------- 2. 开门见卫 / 见厨 ----------
test("entry_faces_kitchen_bath: 大门直对卫生间门 → warning + 屏风化解", () => {
  const fp = fpOf(
    [room("living", "living", [0, 0, 6, 4]), room("bath", "bathroom", [6, 0, 8, 4])],
    [[6, 2], [0, 2]],
  );
  const d = designOf(fp);
  const r = analyzeFengshui(null, d, 0, fp);
  const warns = byRule(r, "entry_faces_kitchen_bath").filter((f) => f.severity === "warning");
  assert.equal(warns.length, 1);
  assert.ok(warns[0].title["zh-Hans"].includes("卫"));
  const res = applyFengshuiRemedy(null, d, warns[0].id, fp);
  assert.ok(res.ok);
  assert.ok(res.afterScore >= res.beforeScore);
  assertZeroClipping(d, res.design, fp);
});

test("entry_faces_kitchen_bath: JP 2LDK 玄关入户即厨房 → 开门见厨（真实模板）", () => {
  const fp = PRESETS.find((p) => p.id === "jp-2ldk")!;
  const d = designOf(fp, [], { floorplanId: "jp-2ldk", importedFloorplan: undefined });
  const r = analyzeFengshui(null, d);
  const warns = byRule(r, "entry_faces_kitchen_bath").filter((f) => f.severity === "warning");
  assert.equal(warns.length, 1);
  assert.ok(warns[0].title["zh-Hans"].includes("厨"));
});

test("entry_faces_kitchen_bath: SG condo 真实模板开门见卫可一键化解", () => {
  const fp = PRESETS.find((p) => p.id === "sg-condo-2br")!;
  const d = designOf(fp, [], { floorplanId: "sg-condo-2br", importedFloorplan: undefined });
  const r = analyzeFengshui(null, d);
  const w = byRule(r, "entry_faces_kitchen_bath").find((f) => f.severity === "warning");
  assert.ok(w);
  const res = applyFengshuiRemedy(null, d, w!.id);
  assert.ok(res.ok);
  assert.ok(res.afterScore > res.beforeScore);
  assertZeroClipping(d, res.design, fp);
});

// ---------- 3. 厨卫门对冲 ----------
test("kitchen_bath_door_clash: 厨卫门隔短走廊相对 → advisory + 实用化解建议", () => {
  const fp = fpOf(
    [room("kitchen", "kitchen", [0, 0, 3, 3]), room("hall", "other", [0, 3, 3, 5]), room("bath", "bathroom", [0, 5, 3, 8])],
    [[1.5, 3], [1.5, 5]],
  );
  const d = designOf(fp);
  const r = analyzeFengshui(null, d, 0, fp);
  const hits = byRule(r, "kitchen_bath_door_clash");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, "advisory");
  assert.ok(hits[0].advice?.["zh-Hans"].includes("隐形门"));
  assert.equal(hits[0].overlay?.kind, "line");
});

// ---------- 4. 厨房水火相冲 ----------
test("stove_sink_clash: 灶槽净距 < 0.65m → warning；拉开后消失", () => {
  const fp = fpOf([room("kitchen", "kitchen", [0, 0, 4, 3]), room("living", "living", [0, 3, 4, 7])], [[2, 3]]);
  const cab = (id: string, zones: CabinetSpec["zones"], x: number): CabinetSpec => ({
    id,
    roomId: "kitchen",
    kind: "kitchen_base",
    widthMm: 1200,
    heightMm: 800,
    depthMm: 600,
    toeKickMm: 100,
    carcassThicknessMm: 18,
    backThicknessMm: 9,
    doorThicknessMm: 18,
    material: "plywood_multi",
    doorStyle: "flat_matte",
    hardwareTier: "domestic_dtc",
    grainDirection: "vertical",
    carcassColor: "#fff",
    doorColor: "#eee",
    zones,
    worldPos: { x, z: 0.4, rot: 0 },
  });
  const close: CabinetSpec[] = [
    cab("c1", [
      { id: "z1", kind: "shelves", widthRatio: 1, applianceLabel: "sink" },
      { id: "z2", kind: "shelves", widthRatio: 1, applianceLabel: "hob" },
    ], 2),
  ];
  const d = designOf(fp, [], { cabinets: { items: close } });
  const r = analyzeFengshui(null, d, 0, fp);
  const warns = byRule(r, "stove_sink_clash").filter((f) => f.severity === "warning");
  assert.equal(warns.length, 1);
  assert.ok(warns[0].scientific["zh-Hans"].includes("600mm"));

  const far: CabinetSpec[] = [
    cab("c1", [{ id: "z1", kind: "shelves", widthRatio: 1, applianceLabel: "sink" }], 0.7),
    cab("c2", [{ id: "z1", kind: "shelves", widthRatio: 1, applianceLabel: "hob" }], 3.2),
  ];
  const r2 = analyzeFengshui(null, designOf(fp, [], { cabinets: { items: far } }), 0, fp);
  assert.equal(byRule(r2, "stove_sink_clash").length, 0);
});

// ---------- 5. 床头靠窗 / 无靠 ----------
test("bed_head_window_or_floating: 床头靠窗与悬空均 warning，一键靠实墙化解", () => {
  const fp = fpOf([room("master", "bedroom", [0, 0, 4, 4]), room("hall", "other", [0, 4, 4, 6])], [[2, 4]]);
  // 窗在 z=0 外墙（最长无门外墙）；rot 0 床头朝 z=0
  const nearWin = put("b1", "BED-Q-OAK", "master", 2, 1.12, 0);
  const r = analyzeFengshui(null, designOf(fp, [nearWin]), 0, fp);
  const w = byRule(r, "bed_head_window_or_floating").find((f) => f.severity === "warning");
  assert.ok(w, "headboard under window flagged");
  assert.ok(w!.title["zh-Hans"].includes("窗"));
  const res = applyFengshuiRemedy(null, designOf(fp, [nearWin]), w!.id, fp);
  assert.ok(res.ok, res.message["zh-Hans"]);
  assert.ok(res.afterScore >= res.beforeScore);
  assertZeroClipping(designOf(fp, [nearWin]), res.design, fp);
  const r2 = analyzeFengshui(null, res.design, 0, fp);
  assert.ok(byRule(r2, "bed_head_window_or_floating").some((f) => f.severity === "good"));

  const floating = put("b2", "BED-Q-OAK", "master", 2, 2.2, 0);
  const rf = analyzeFengshui(null, designOf(fp, [floating]), 0, fp);
  const wf = byRule(rf, "bed_head_window_or_floating").find((f) => f.severity === "warning");
  assert.ok(wf);
  assert.ok(wf!.title["zh-Hans"].includes("无靠"));
});

// ---------- 6. 卧门直冲床身 ----------
test("door_faces_bed: 门轴射线命中床体 → warning + 移床化解", () => {
  const fp = fpOf([room("master", "bedroom", [0, 0, 4, 4]), room("hall", "other", [0, 4, 4, 6])], [[2, 4]]);
  const bed = put("b1", "BED-Q-OAK", "master", 2, 1.6, 0);
  const d = designOf(fp, [bed]);
  const r = analyzeFengshui(null, d, 0, fp);
  const w = byRule(r, "door_faces_bed").find((f) => f.severity === "warning");
  assert.ok(w, "door aimed at bed flagged");
  assert.equal(w!.action?.type, "reposition_bed_solid_wall");
  const res = applyFengshuiRemedy(null, d, w!.id, fp);
  assert.ok(res.ok);
  assert.ok(res.afterScore >= res.beforeScore);
  assertZeroClipping(d, res.design, fp);
  const r2 = analyzeFengshui(null, res.design, 0, fp);
  assert.equal(byRule(r2, "door_faces_bed").filter((f) => f.severity === "warning").length, 0);
});

// ---------- 7. 镜/电视对床 ----------
test("mirror_or_tv_faces_bed: 穿衣镜正对床 → advisory（夜视惊扰科学解读）", () => {
  const fp = fpOf([room("master", "bedroom", [0, 0, 4, 4]), room("hall", "other", [0, 4, 4, 6])], [[0.8, 4]]);
  const bed = put("b1", "BED-Q-OAK", "master", 2.6, 1.12, 0);
  const mirror = put("m1", "MIR-FLR-OAK", "master", 2.6, 3.4, 180);
  const r = analyzeFengshui(null, designOf(fp, [bed, mirror]), 0, fp);
  const hits = byRule(r, "mirror_or_tv_faces_bed");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, "advisory");
  assert.ok(hits[0].scientific["zh-Hans"].includes("夜视"));
});

// ---------- 8. 沙发无靠山 ----------
test("sofa_no_backing: 沙发悬空 → warning + 一键靠实墙；贴墙则 good", () => {
  const fp = fpOf([room("living", "living", [0, 0, 7, 4.4]), room("hall", "other", [7, 0, 9, 4.4])], [[7, 2]]);
  const floating = put("s1", "SOF-JP-3", "living", 3.5, 2.2, 0);
  const d = designOf(fp, [floating]);
  const r = analyzeFengshui(null, d, 0, fp);
  const w = byRule(r, "sofa_no_backing").find((f) => f.severity === "warning");
  assert.ok(w);
  const res = applyFengshuiRemedy(null, d, w!.id, fp);
  assert.ok(res.ok, res.message["zh-Hans"]);
  assert.ok(res.afterScore >= res.beforeScore);
  assertZeroClipping(d, res.design, fp);
  const r2 = analyzeFengshui(null, res.design, 0, fp);
  assert.ok(byRule(r2, "sofa_no_backing").some((f) => f.severity === "good"));
});

// ---------- 9. 明财位 ----------
test("wealth_corner_spot: 入户斜对角实墙角定位 + 绿植暖光一键点缀", () => {
  const fp = fpOf(
    [room("living", "living", [0, 0, 7, 4.4]), room("hall", "other", [7, 0, 9, 4.4]), room("kitchen", "kitchen", [7, 4.4, 9, 7])],
    [[6.2, 0], [7, 2], [8, 4.4]],
  );
  const d = designOf(fp);
  const r = analyzeFengshui(null, d, 0, fp);
  assert.ok(r.wealthCorner, "wealth corner located");
  assert.equal(r.wealthCorner!.roomId, "living");
  assert.ok(pointInPolygon({ x: r.wealthCorner!.x, z: r.wealthCorner!.z }, fp.rooms[0].polygon));
  // 入户在 (6.2,0) 右上角 → 明财位应在左侧远端角落
  assert.ok(r.wealthCorner!.x < 2, `corner x=${r.wealthCorner!.x} should be far from entry`);
  const w = byRule(r, "wealth_corner_spot")[0];
  assert.equal(w.action?.type, "enhance_wealth_corner");
  const res = applyFengshuiRemedy(null, d, w.id, fp);
  assert.ok(res.ok, res.message["zh-Hans"]);
  assert.ok(res.addedItemIds.includes("PLT-MONSTERA"));
  assert.ok(res.afterScore >= res.beforeScore);
  assertZeroClipping(d, res.design, fp);
  const r2 = analyzeFengshui(null, res.design, 0, fp);
  assert.equal(r2.wealthCorner?.status, "adorned");
  assert.ok(byRule(r2, "wealth_corner_spot").some((f) => f.severity === "good"));
});

// ---------- 10. 楼梯直冲大门（多层） ----------
test("stair_faces_entry: 楼梯正对入户门 → warning + 屏风化解", () => {
  const fp = fpOf([room("living", "living", [0, 0, 6, 6])], [[3, 6]]);
  const d = designOf(fp, [], {
    levels: {
      enabled: true,
      activeLevelIndex: 0,
      levels: [
        {
          id: "l0",
          levelIndex: 0,
          label: N("1F"),
          elevationM: 0,
          ceilingHeightM: 2.8,
          stairSpec: { id: "st1", kind: "straight", origin: { x: 3, z: 4.4 }, rotationDeg: 180, widthM: 1.0, floorToFloorM: 3.0, hasHandrail: true },
        },
        { id: "l1", levelIndex: 1, label: N("2F"), elevationM: 3.0, ceilingHeightM: 2.6 },
      ],
    },
  });
  const r = analyzeFengshui(null, d, 0, fp);
  const w = byRule(r, "stair_faces_entry").find((f) => f.severity === "warning");
  assert.ok(w, "stair aimed at entry flagged");
  const res = applyFengshuiRemedy(null, d, w!.id, fp);
  assert.ok(res.ok, res.message["zh-Hans"]);
  assertZeroClipping(d, res.design, fp);
});

// ---------- 11. 罗盘坐向 ----------
test("compass_orientation: northDeg 推导坐向标签与采光通风结论", () => {
  const fp = fpOf([room("living", "living", [0, 0, 6, 4])], [[3, 4]]);
  // 主窗在 z=0 外墙 → 图上方；north=90（北在图右）→ 朝西坐东
  const d = designOf(fp, [], { north: 90 });
  const r = analyzeFengshui(null, d, 0, fp);
  assert.equal(r.compass.northDeg, 90);
  assert.equal(r.compass.hasBearing, true);
  assert.equal(r.compass.facingLabel["zh-Hans"], "西");
  assert.equal(r.compass.sittingLabel["zh-Hans"], "东");
  const c = byRule(r, "compass_orientation")[0];
  assert.ok(c);
  assert.ok(["good", "advisory"].includes(c.severity));
  // 未设置指北针 → 按上北
  const r0 = analyzeFengshui(null, designOf(fp, [], { north: undefined }), 0, fp);
  assert.equal(r0.compass.hasBearing, false);
  assert.equal(r0.compass.facingLabel["zh-Hans"], "北");
});

// ---------- 真实模板 + 别墅 ----------
test("CN 89㎡ 模板：入户门按餐厨侧确定性推断，报告完整", () => {
  const fp = PRESETS.find((p) => p.id === "cn-89-3br")!;
  const d = designOf(fp, [], { floorplanId: "cn-89-3br", importedFloorplan: undefined, market: "CN" });
  const r = analyzeFengshui(null, d);
  assert.equal(r.entry?.inferred, true);
  assert.ok(r.score >= 0 && r.score <= 100);
  assert.ok(r.findings.length >= 2);
  assert.equal(r.disclaimer["zh-Hans"], FENGSHUI_DISCLAIMER["zh-Hans"]);
  assert.ok(!JSON.stringify(r).match(/血光|破财之灾/));
});

test("CN 143㎡ 大横厅模板：分析稳定且可重复（确定性）", () => {
  const fp = PRESETS.find((p) => p.id === "cn-143-4br")!;
  const d = designOf(fp, [], { floorplanId: "cn-143-4br", importedFloorplan: undefined, market: "CN" });
  const a = analyzeFengshui(null, d);
  const b = analyzeFengshui(null, d);
  assert.deepEqual(a, b);
});

test("Villa 模板（JP 一户建 / CN 合院）：多层分析 + 初始家具零穿模 + 评分健康", () => {
  for (const id of ["villa-jp-ikkodate-3f", "villa-cn-courtyard-3f"]) {
    const built = buildInitialVillaDesign(id)!;
    assert.ok(built, id);
    const d = designOf(built.floorplan, built.placements, { levels: built.levels, cabinets: built.cabinets });
    const r = analyzeFengshui(null, d, 0, built.floorplan);
    assert.ok(r.score >= 0 && r.score <= 100, `${id} score ${r.score}`);
    assert.ok(r.findings.length >= 3, `${id} findings`);
    assert.equal(r.levelIndex, 0);
    // 二层分析不崩溃
    const r2 = analyzeFengshui(null, d, 1, built.floorplan);
    assert.ok(r2.findings.length >= 1);
  }
});

test("健康布置的 SG HDB 四房式（自动配家 + 一键化解后）评分落在 75–96 区间", () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  let d = designOf(fp, [], { floorplanId: "sg-hdb-4rm", importedFloorplan: undefined });
  for (const [uid, itemId, roomId] of [
    ["u1", "SOF-JP-3", "living"],
    ["u2", "BED-Q-OAK", "master"],
    ["u3", "BED-Q-PINE", "bed2"],
    ["u4", "BED-S-90", "bed3"],
  ] as const) {
    const p = autoPlace(fp, d.placements, uid, itemId, roomId);
    if (p) d.placements.push(p);
  }
  // 自动配家不感知风水；逐条应用一键化解后应达到健康佳局分数
  for (let i = 0; i < 8; i++) {
    const r = analyzeFengshui(null, d);
    const next = actionable(r)[0];
    if (!next) break;
    const res = applyFengshuiRemedy(null, d, next.id);
    if (!res.ok) break;
    assert.ok(res.afterScore >= res.beforeScore);
    d = res.design;
  }
  const r = analyzeFengshui(null, d);
  assert.ok(r.score >= 75 && r.score <= 96, `healthy furnished score ${r.score}`);
  assert.ok(r.counts.good >= 3);
  assertZeroClipping(d, d, fp);
});

// ---------- 工具选择 ----------
test("selectToolsForTurn: 风水语境挂载 check_fengshui / apply_fengshui_remedy，普通回合保持精简", () => {
  const names = (tools: ReturnType<typeof selectToolsForTurn>) => new Set(tools.map((t) => t.function.name));
  assert.ok(names(TOOL_DEFS).has("check_fengshui"));
  assert.ok(names(TOOL_DEFS).has("apply_fengshui_remedy"));
  for (const prompt of [
    "帮我看下这套房的风水格局",
    "大门是不是穿堂煞？明财位在哪？",
    "床头无靠怎么化解，想要屏风",
    "check the fengshui harmony and wealth corner",
    "罗盘坐向与堪舆分析",
  ]) {
    const s = names(selectToolsForTurn(prompt, { market: "CN", floorplanId: "cn-89-3br" }));
    assert.ok(s.has("check_fengshui"), prompt);
    assert.ok(s.has("apply_fengshui_remedy"), prompt);
  }
  const plain = names(selectToolsForTurn("帮我给客厅配一套原木沙发和茶几，算一下预算", { market: "SG", floorplanId: "sg-hdb-4rm" }));
  assert.ok(!plain.has("check_fengshui"));
  assert.ok(!plain.has("apply_fengshui_remedy"));
});

// ---------- 报告结构 ----------
test("报告结构：score/grade/compass/summary/disclaimer/counts 完整，双视角成对", () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-3rm")!;
  const r = analyzeFengshui(null, designOf(fp, [], { floorplanId: "sg-hdb-3rm", importedFloorplan: undefined }));
  assert.ok(typeof r.score === "number");
  assert.ok(r.gradeLabel["zh-Hans"]);
  assert.ok(r.summary["zh-Hans"].includes("/100"));
  for (const lang of ["en", "zh-Hans", "zh-Hant", "ja"] as const) {
    assert.ok(r.disclaimer[lang].length > 10);
    for (const f of r.findings) {
      assert.ok(f.traditional[lang].length > 5, `${f.id} traditional ${lang}`);
      assert.ok(f.scientific[lang].length > 5, `${f.id} scientific ${lang}`);
    }
  }
  const sum = r.counts.warning + r.counts.advisory + r.counts.good;
  assert.equal(sum, r.findings.length);
});

// ---------- P0/P1/P2 3D 几何同步与回归测试（Item #138） ----------
function distPtSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

test("P0 零穿墙：全量预设明财位内缩 ≥0.36m（外环 0.30m 零穿外墙）且床头/沙发色带 100% 落在室内", () => {
  for (const fp of PRESETS) {
    const d = designOf(fp, [], { floorplanId: fp.id, importedFloorplan: undefined });
    const r = analyzeFengshui(null, d, 0, fp);
    if (r.wealthCorner) {
      const living = fp.rooms.find((rm) => rm.id === r.wealthCorner!.roomId)!;
      assert.ok(pointInPolygon(r.wealthCorner, living.polygon), `${fp.id} wealthCorner inside living`);
      let minWallDist = Infinity;
      for (let i = 0; i < living.polygon.length; i++) {
        const a = living.polygon[i];
        const b = living.polygon[(i + 1) % living.polygon.length];
        minWallDist = Math.min(minWallDist, distPtSeg(r.wealthCorner, a, b));
      }
      assert.ok(minWallDist >= 0.35, `${fp.id} wealthCorner minWallDist=${minWallDist.toFixed(3)}m should be >= 0.35m so 0.30m ring never clips wall`);
    }
  }

  // 靠窗床头 & 靠窗沙发：色带 OBB 四角全部严格在房间内（绝不伸出外墙）
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const bedOnSouthWin = put("b-win", "BED-Q-OAK", "master", -3.8, 3.09, 180);
  const sofaOnWestWin = put("s-win", "SOF-JP-3", "living", -5.39, -2.0, 90);
  const r = analyzeFengshui(null, designOf(fp, [bedOnSouthWin, sofaOnWestWin]), 0, fp);
  const ribbons = r.findings.filter((f) => f.overlay?.kind === "ribbon");
  assert.ok(ribbons.length >= 2, "bed & sofa use wall-aligned ribbons");
  for (const f of ribbons) {
    const ov = f.overlay as { kind: "ribbon"; a: Pt; w: number; d: number; rot: number; h: number };
    const rm = fp.rooms.find((x) => x.id === f.roomId)!;
    const obb = makeOrientedBox(ov.a.x, ov.a.z, ov.w, ov.d, ov.rot);
    assert.ok(obbInsidePolygon(obb, rm.polygon, 0.005), `${f.id} ribbon strictly inside ${rm.id}`);
  }
});

test("P0 door_faces_bed 冲线垂直命中床边（无斜向偏移）", () => {
  const fp = fpOf([room("master", "bedroom", [0, 0, 4, 4]), room("hall", "other", [0, 4, 4, 6])], [[1.6, 4]]);
  const bed = put("b1", "BED-Q-OAK", "master", 2.0, 1.5, 0);
  const r = analyzeFengshui(null, designOf(fp, [bed]), 0, fp);
  const hit = byRule(r, "door_faces_bed")[0];
  assert.ok(hit && hit.overlay?.kind === "line");
  const ov = hit.overlay as { kind: "line"; a: Pt; b: Pt };
  assert.ok(Math.abs(ov.a.x - ov.b.x) < 1e-6, `clash line should stay perpendicular along door x=${ov.a.x}, got ${ov.b.x}`);
});

test("P1 customSize 生效：放大后的床按真实自定义尺码判定床头靠窗", () => {
  const fp = fpOf([room("master", "bedroom", [0, 0, 4, 4]), room("hall", "other", [0, 4, 4, 6])], [[2, 4]]);
  // 原床深 2.1m，放 z=1.47 时原床头在 0.42m（会被误判为悬空），自定义加长至 d=2.8m 后真实床头在 0.07m（贴窗墙）
  const resizedBed: Placement = { uid: "b-big", itemId: "BED-Q-OAK", roomId: "master", x: 2.0, z: 1.47, rot: 0, customSize: { w: 1.8, d: 2.8 } };
  const r = analyzeFengshui(null, designOf(fp, [resizedBed]), 0, fp);
  const f = byRule(r, "bed_head_window_or_floating")[0];
  assert.ok(f && f.severity === "warning");
  assert.ok(f.title["zh-Hans"].includes("靠窗"), `expected 床头靠窗, got ${f.title["zh-Hans"]}`);
});

test("P1 射线遮挡：落地灯不误挡穿堂煞；高定制柜可真实遮挡穿堂煞与门冲床", () => {
  const fp = fpOf(
    [room("living", "living", [0, 0, 6, 4]), room("balcony", "balcony", [0, -1.5, 6, 0])],
    [[2, 0], [2.8, 0], [3.6, 0], [2.8, 4]],
  );
  // 细杆落地灯不应解除穿堂煞
  const lamp = put("lmp1", "LMP-FLR-ARC", "living", 2.8, 2.2, 0);
  const rLamp = analyzeFengshui(null, designOf(fp, [lamp]), 0, fp);
  assert.equal(byRule(rLamp, "through_draft").filter((f) => f.severity === "warning").length, 1, "floor lamp must not block through_draft");

  // 2.2m 高定制玄关柜直接拦截入户视线 → 转为藏风聚气 good
  const tallCab: CabinetSpec = {
    id: "cab-entry",
    roomId: "living",
    kind: "entryway",
    widthMm: 1200,
    heightMm: 2200,
    depthMm: 380,
    toeKickMm: 100,
    carcassThicknessMm: 18,
    backThicknessMm: 9,
    doorThicknessMm: 18,
    material: "plywood_multi",
    doorStyle: "flat_matte",
    hardwareTier: "domestic_dtc",
    grainDirection: "vertical",
    carcassColor: "#fff",
    doorColor: "#eee",
    zones: [{ id: "z1", kind: "shelves", widthRatio: 1 }],
    worldPos: { x: 2.8, z: 2.4, rot: 0 },
  };
  const rCab = analyzeFengshui(null, designOf(fp, [], { cabinets: { items: [tallCab] } }), 0, fp);
  assert.equal(byRule(rCab, "through_draft").filter((f) => f.severity === "warning").length, 0, "tall cabinet buffers through_draft");
  assert.ok(byRule(rCab, "through_draft").some((f) => f.severity === "good"));
});

test("P1 展厅厨电 SKU（KIT-COOK-160 / APP-FRIDGE-2D）水火相冲检测 & 明财位绿植不被相邻电视柜误判 blocked", () => {
  const fpKit = fpOf([room("kitchen", "kitchen", [0, 0, 4, 3]), room("living", "living", [0, 3, 4, 7])], [[2, 3]]);
  // KIT-COOK-160 + 紧邻灶台侧的 APP-FRIDGE-2D → 触发水火相冲
  const cook = put("k1", "KIT-COOK-160", "kitchen", 1.2, 0.37, 0);
  const fridge = put("f1", "APP-FRIDGE-2D", "kitchen", 2.0, 0.4, 0);
  const rKit = analyzeFengshui(null, designOf(fpKit, [cook, fridge]), 0, fpKit);
  assert.equal(byRule(rKit, "stove_sink_clash").length, 1, "KIT-COOK-160 + adjacent fridge detected");

  // SG Tengah DEMO 2 场景：明财位已有 PLT-OLIVE-150，相邻 35cm 外电视柜不得误判为 blocked
  const tengah = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const olive = put("plt1", "PLT-OLIVE-150", "living", -5.62, -0.14, 0);
  const tvCab = put("tv1", "CAB-TV-WAL", "living", -4.25, -0.05, 180);
  const rWc = analyzeFengshui(null, designOf(tengah, [olive, tvCab]), 0, tengah);
  assert.equal(rWc.wealthCorner?.status, "adorned", "adorned olive tree must not be overridden to blocked by adjacent TV console");
  assert.ok(byRule(rWc, "wealth_corner_spot").some((f) => f.severity === "good"));
});

test("P1 findEntry 绝不误选卧室门 & 多层别墅楼层间罗盘坐向一致不翻转", () => {
  for (const id of ["est-sg-condo-3br", "est-hk-68-3br", "est-au-102-3br"]) {
    const fp = findEstateFloorplan(id);
    if (!fp) continue;
    const r = analyzeFengshui(null, designOf(fp, [], { floorplanId: id, importedFloorplan: undefined }), 0, fp);
    if (r.entry) {
      const nearBed = fp.rooms.filter((rm) => rm.kind === "bedroom").some((rm) => pointInPolygon({ x: r.entry!.x + r.entry!.dirX * 0.3, z: r.entry!.z + r.entry!.dirZ * 0.3 }, rm.polygon));
      assert.equal(nearBed, false, `${id} entry door must never belong to a bedroom`);
    }
  }

  for (const id of ["villa-jp-ikkodate-3f", "villa-cn-courtyard-3f"]) {
    const built = buildInitialVillaDesign(id)!;
    const d = designOf(built.floorplan, built.placements, { levels: built.levels, cabinets: built.cabinets, north: 0 });
    const r0 = analyzeFengshui(null, d, 0, built.floorplan);
    const r1 = analyzeFengshui(null, d, 1, built.floorplan);
    assert.equal(r1.compass.facingDeg, r0.compass.facingDeg, `${id} L1 compass must match L0 (${r0.compass.facingDeg} vs ${r1.compass.facingDeg})`);
  }
});

test("P2 一键化解：严禁 0cm 静默空转成功；移床联动跟随床头柜与床边地毯；楼梯直冲屏风后真正解除", () => {
  // 1) 移床联动跟随床头柜与床边地毯
  const fp = fpOf([room("master", "bedroom", [0, 0, 4.4, 4.2]), room("hall", "other", [0, 4.2, 4.4, 6])], [[3.5, 4.2]]);
  const bed = put("b1", "BED-Q-OAK", "master", 2.0, 1.12, 0);
  const nsL = put("ns1", "NS-OAK", "master", 0.85, 0.3, 0);
  const nsR = put("ns2", "NS-OAK", "master", 3.15, 0.3, 0);
  const rug = put("rg1", "RUG-BED-12x18", "master", 2.0, 1.4, 0);
  const d = designOf(fp, [bed, nsL, nsR, rug]);
  const r = analyzeFengshui(null, d, 0, fp);
  const w = byRule(r, "bed_head_window_or_floating").find((f) => f.severity === "warning");
  assert.ok(w);
  const res = applyFengshuiRemedy(null, d, w!.id, fp);
  assert.ok(res.ok, res.message["zh-Hans"]);
  assert.equal(res.resolvedFindingId, w!.id);
  const movedBed = res.design.placements.find((p) => p.uid === "b1")!;
  const movedNs = res.design.placements.filter((p) => p.uid === "ns1" || p.uid === "ns2");
  assert.ok(movedNs.some((ns) => ns.rot === movedBed.rot && Math.hypot(ns.x - movedBed.x, ns.z - movedBed.z) < 1.8), "paired nightstands co-moved with bed");

  // 2) 空间完全堵死无法移动床位时，必须诚实返回 ok:false 而非 0cm 空转 ok:true
  const tiny = fpOf([room("bed", "bedroom", [0, 0, 2.3, 2.6]), room("hall", "other", [0, 2.6, 2.3, 4])], [[1.15, 2.6]]);
  const trappedBed = put("b-trap", "BED-Q-OAK", "bed", 1.15, 1.15, 0);
  const dTrap = designOf(tiny, [trappedBed]);
  const rTrap = analyzeFengshui(null, dTrap, 0, tiny);
  const wTrap = byRule(rTrap, "door_faces_bed")[0];
  assert.ok(wTrap);
  const resTrap = applyFengshuiRemedy(null, dTrap, wTrap.id, tiny);
  assert.equal(resTrap.ok, false, "must reject no-op remedy when no clash-free solid-wall spot exists");

  // 3) 楼梯直冲大门：放屏风后 stair_faces_entry 真正消除
  const fpStair = fpOf([room("living", "living", [0, 0, 6, 6])], [[3, 6]]);
  const dStair = designOf(fpStair, [], {
    levels: {
      enabled: true,
      activeLevelIndex: 0,
      levels: [
        {
          id: "l0",
          levelIndex: 0,
          label: N("1F"),
          elevationM: 0,
          ceilingHeightM: 2.8,
          stairSpec: { id: "st1", kind: "straight", origin: { x: 3, z: 4.4 }, rotationDeg: 180, widthM: 1.0, floorToFloorM: 3.0, hasHandrail: true },
        },
        { id: "l1", levelIndex: 1, label: N("2F"), elevationM: 3.0, ceilingHeightM: 2.6 },
      ],
    },
  });
  const rStair = analyzeFengshui(null, dStair, 0, fpStair);
  const wStair = byRule(rStair, "stair_faces_entry")[0];
  assert.ok(wStair);
  const resStair = applyFengshuiRemedy(null, dStair, wStair.id, fpStair);
  assert.ok(resStair.ok);
  assert.equal(resStair.resolvedFindingId, wStair.id, "stair_faces_entry must be genuinely resolved after screen placement");
});