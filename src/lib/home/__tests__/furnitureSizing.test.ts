// 家具卖场尺码模拟器单元测试：尺码预设 + 房间匹配度 / 四向净距 / 推荐尺码 / 旋转。
// Run: npx tsx --test src/lib/home/__tests__/furnitureSizing.test.ts
import assert from "node:assert/strict";
import test from "node:test";

import { CATALOG, findItem } from "../catalog";
import {
  evaluateFurnitureFit,
  getEffectivePlacementSize,
  getFurnitureSizePresets,
  isPresetActive,
  sanitizeCustomSize,
  SIZE_LIMITS,
  withoutCustomSize,
} from "../furnitureSizing";
import type { CatalogItem, Door, Placement, Room, RoomKind } from "../types";

// ---------- fixtures ----------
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
    area: Math.abs((x1 - x0) * (z1 - z0)),
  };
}

const catalog = new Map<string, CatalogItem>(CATALOG.map((x) => [x.id, x]));
const must = (id: string) => {
  const it = findItem(id);
  assert.ok(it, `catalog item ${id} missing`);
  return it;
};

const placement = (o: Partial<Placement> & { uid: string; itemId: string; roomId: string }): Placement => ({
  x: 0,
  z: 0,
  rot: 0,
  ...o,
});

// 4m × 3.4m 餐厅，居中摆一张四人餐桌
const dining = room("dining", "dining", [0, 0, 4, 3.4]);
const table = placement({ uid: "t1", itemId: "TBL-DIN-4", roomId: "dining", x: 2, z: 1.7 });

test("预设：餐桌 / 沙发 / 床 / 冰箱 / 浴室柜都有市面标准尺码，未知 SKU 走智能兜底", () => {
  const diningPresets = getFurnitureSizePresets("TBL-DIN-4", must("TBL-DIN-4"));
  assert.deepEqual(
    diningPresets.map((p) => p.label),
    ["120×80×75cm", "140×80×75cm", "160×85×75cm", "180×90×75cm", "200×100×75cm", "120×120×75cm"],
  );
  assert.equal(diningPresets[1].tag, "4–6人主流");
  assert.equal(diningPresets[1].w, 1.4);

  const sofa = getFurnitureSizePresets("sofa", must("SOF-JP-3"));
  assert.equal(sofa.length, 5);
  assert.equal(sofa[1].label, "210×92×82cm");
  assert.equal(sofa[4].tag, "旗舰大宅");

  const bed = getFurnitureSizePresets("bed", must("BED-Q-OAK"));
  assert.deepEqual(bed.map((p) => p.w), [1.2, 1.5, 1.8, 2.0]);
  assert.equal(bed[3].tag, "2.0m 特大 King");

  const fridge = getFurnitureSizePresets("APP-FRIDGE-2D", must("APP-FRIDGE-2D"));
  assert.equal(fridge.length, 3);
  assert.equal(fridge[1].label, "83×68×182cm");

  const vanity = getFurnitureSizePresets("BTH-VAN-80", must("BTH-VAN-80"));
  assert.deepEqual(vanity.map((p) => p.label), ["60×46×82cm", "80×48×82cm", "100×48×82cm", "120×50×82cm"]);

  // 未知 SKU：4 档缩放兜底，取整到 5cm
  const odd: CatalogItem = { ...must("TBL-DIN-4"), id: "MYSTERY-1", category: "mystery" };
  const fallback = getFurnitureSizePresets("MYSTERY-1", odd);
  assert.equal(fallback.length, 4);
  assert.deepEqual(fallback.map((p) => p.tag), ["紧凑 85%", "标准原尺 100%", "宽适 115%", "加宽 130%"]);
  assert.deepEqual(fallback.map((p) => p.w), [1.2, 1.4, 1.6, 1.8]);
  for (const p of fallback) {
    assert.ok(Math.abs(p.w * 100 - Math.round(p.w * 100)) < 1e-9);
    assert.ok(p.w >= SIZE_LIMITS.minW && p.w <= SIZE_LIMITS.maxW);
  }
  // 每一件可点选的家具都要有预设
  for (const it of CATALOG) assert.ok(getFurnitureSizePresets(it.id, it).length >= 3, `${it.id} has no presets`);
});

test("有效尺码：缺省 = 目录原尺；自定义尺码夹紧在物理边界内并给出缩放系数", () => {
  const it = must("TBL-DIN-4");
  assert.deepEqual(getEffectivePlacementSize(table, it), { w: 1.4, d: 0.8, h: 0.75, sx: 1, sy: 1, sz: 1 });

  const custom = getEffectivePlacementSize({ customSize: { w: 2.0, d: 0.9, h: 0.75 } }, it);
  assert.equal(custom.w, 2.0);
  assert.equal(custom.sx, 2.0 / 1.4);
  assert.equal(custom.sy, 1);
  assert.equal(custom.sz, 0.9 / 0.8);

  const wild = getEffectivePlacementSize({ customSize: { w: 99, d: 0.01, h: 9 } }, it);
  assert.equal(wild.w, SIZE_LIMITS.maxW);
  assert.equal(wild.d, SIZE_LIMITS.minD);
  assert.equal(wild.h, SIZE_LIMITS.maxH);

  assert.equal(sanitizeCustomSize({ w: Number.NaN, d: 1 }), undefined);
  assert.equal(sanitizeCustomSize(null), undefined);
  // h 缺省 = 保持目录高度
  assert.equal(getEffectivePlacementSize({ customSize: { w: 1.55, d: 0.88 } }, it).h, 0.75);

  const sized = { ...table, customSize: { w: 1.6, d: 0.85 } };
  assert.equal(withoutCustomSize(sized).customSize, undefined);
  assert.equal(withoutCustomSize(table), table);
  assert.ok(isPresetActive({ w: 1.4, d: 0.8, h: 0.75 }, { w: 1.4, d: 0.8, h: 0.75 }));
  assert.ok(!isPresetActive({ w: 1.4, d: 0.8, h: 0.75 }, { w: 1.6, d: 0.8, h: 0.75 }));
});

test("匹配度：合适尺码的餐桌 = 完美匹配，四向净距与房间占比正确", () => {
  const rep = evaluateFurnitureFit(table, catalog, [dining], [], [table]);
  assert.equal(rep.roomName, "dining");
  assert.equal(rep.status, "fit");
  assert.ok(rep.score >= 80, `score ${rep.score}`);
  assert.ok(["黄金尺码", "宽裕舒适"].includes(rep.verdict));
  assert.deepEqual(rep.clearances.map((c) => c.side), ["front", "back", "left", "right"]);
  // 房间 4m × 3.4m；桌 1.4 × 0.8 居中 → 左右各 1.3m，前后各 1.3m
  const by = Object.fromEntries(rep.clearances.map((c) => [c.side, c]));
  assert.ok(Math.abs(by.left.clearanceM - 1.3) < 0.01, `left ${by.left.clearanceM}`);
  assert.ok(Math.abs(by.right.clearanceM - 1.3) < 0.01, `right ${by.right.clearanceM}`);
  assert.ok(Math.abs(by.front.clearanceM - 1.3) < 0.01, `front ${by.front.clearanceM}`);
  assert.ok(Math.abs(by.back.clearanceM - 1.3) < 0.01, `back ${by.back.clearanceM}`);
  assert.equal(by.left.blockedBy, "墙体");
  assert.equal(by.left.recommendedM, 0.75);
  assert.ok(Math.abs(rep.roomAreaRatio - ((1.4 * 0.8) / (4 * 3.4)) * 100) < 0.1);
  // 激光尺端点：起点在家具边上，终点在墙上
  assert.ok(Math.abs(by.front.lineStart[1] - (1.7 + 0.4)) < 0.01);
  assert.ok(Math.abs(by.front.lineEnd[1] - 3.4) < 0.01);
});

test("匹配度：净距落在局促区间 = 略显局促；超尺穿墙 / 与其它家具重叠 = 超尺冲突", () => {
  // 右侧塞一个餐边柜，净距 0.6m（< 0.75 建议、≥ 0.45 下限）→ 局促
  const sideboard = placement({ uid: "sb", itemId: "CAB-TV-OAK", roomId: "dining", x: 3.45, z: 1.7, rot: 90 });
  const tight = evaluateFurnitureFit(table, catalog, [dining], [], [table, sideboard]);
  assert.equal(tight.status, "tight");
  assert.ok(tight.score >= 40 && tight.score <= 79, `score ${tight.score}`);
  assert.equal(tight.verdict, "略显局促");
  const right = tight.clearances.find((c) => c.side === "right")!;
  assert.equal(right.status, "tight");
  assert.equal(right.blockedBy, "胡桃木格栅电视柜");
  assert.ok(right.clearanceM > 0.45 && right.clearanceM < 0.75, `right ${right.clearanceM}`);
  assert.ok(tight.issues.some((s) => s.includes("右侧") && s.includes("拉出餐椅后通行略挤")), tight.issues.join("|"));

  // 餐桌往门口挪 60cm：前侧只剩 0.7m（< 0.75 建议）→ 局促
  const shifted = { ...table, z: 2.3 };
  const shiftRep = evaluateFurnitureFit(shifted, catalog, [dining], [], [shifted]);
  assert.equal(shiftRep.status, "tight");
  assert.equal(shiftRep.clearances.find((c) => c.side === "front")!.status, "tight");

  // 4.4m 的桌子放进 4m 宽的房间：左右两侧直接穿墙 → 冲突（负净距）
  const huge = { ...table, customSize: { w: 4.4, d: 1.0 } };
  const conflict = evaluateFurnitureFit(huge, catalog, [dining], [], [huge]);
  assert.equal(conflict.status, "conflict");
  assert.ok(conflict.score <= 39);
  assert.equal(conflict.verdict, "超尺冲突");
  const left = conflict.clearances.find((c) => c.side === "left")!;
  assert.ok(left.clearanceM < 0, `left ${left.clearanceM}`);
  assert.ok(conflict.issues.some((s) => s.includes("超出")), conflict.issues.join("|"));

  // 与另一件家具重叠 → 冲突
  const sofa = placement({ uid: "sf", itemId: "SOF-JP-3", roomId: "dining", x: 2.6, z: 1.7 });
  const overlap = evaluateFurnitureFit(table, catalog, [dining], [], [table, sofa]);
  assert.equal(overlap.status, "conflict");
  assert.ok(overlap.issues.some((s) => s.includes("重叠")), overlap.issues.join("|"));

  // 门扇开启区也算障碍
  const door: Door = { id: "d1", x: 2, z: 3.4, rad: 0 };
  const withDoor = evaluateFurnitureFit({ ...table, z: 2.5 }, catalog, [dining], [door], [table]);
  const front = withDoor.clearances.find((c) => c.side === "front")!;
  assert.equal(front.blockedBy, "门扇开启区");
  assert.ok(front.clearanceM < 0.5);
});

test("推荐尺码：超尺时给出能放下的更小预设，采用后变回完美匹配", () => {
  const huge = { ...table, customSize: { w: 3.4, d: 1.2 } };
  const rep = evaluateFurnitureFit(huge, catalog, [dining], [], [huge]);
  assert.equal(rep.status, "conflict");
  assert.ok(rep.recommendedPreset, "expected a recommended preset");
  assert.ok(rep.recommendedPreset!.w * rep.recommendedPreset!.d < 3.4 * 1.2);
  assert.ok(rep.recommendedScore !== null && rep.recommendedScore >= 80, `recommended score ${rep.recommendedScore}`);

  const adopted = { ...huge, customSize: { w: rep.recommendedPreset!.w, d: rep.recommendedPreset!.d, h: rep.recommendedPreset!.h } };
  const after = evaluateFurnitureFit(adopted, catalog, [dining], [], [adopted]);
  assert.equal(after.status, "fit");
  assert.ok(isPresetActive(rep.recommendedPreset!, after.size));

  // 已经是黄金尺码时，推荐预设不小于当前尺码
  const good = evaluateFurnitureFit(table, catalog, [dining], [], [table]);
  assert.ok(good.recommendedPreset!.w * good.recommendedPreset!.d >= 1.4 * 0.8 - 1e-6);
});

test("旋转 90°：占地长宽互换，四向净距与碰撞判定跟着转", () => {
  const it = must("TBL-DIN-4");
  const rotated = { ...table, rot: 90 };
  const rep = evaluateFurnitureFit(rotated, catalog, [dining], [], [rotated]);
  const by = Object.fromEntries(rep.clearances.map((c) => [c.side, c]));
  // 局部 +X（宽 1.4m）转向世界 -Z，局部 +Z（深 0.8m）转向世界 +X
  assert.ok(Math.abs(by.right.clearanceM - (1.7 - 0.7)) < 0.01, `right ${by.right.clearanceM}`);
  assert.ok(Math.abs(by.left.clearanceM - (1.7 - 0.7)) < 0.01, `left ${by.left.clearanceM}`);
  assert.ok(Math.abs(by.front.clearanceM - (4 - 2 - 0.4)) < 0.01, `front ${by.front.clearanceM}`);
  assert.ok(Math.abs(by.back.clearanceM - (2 - 0.4)) < 0.01, `back ${by.back.clearanceM}`);

  // 同一件家具换个朝向就会撞上侧边的柜子
  const sideboard = placement({ uid: "sb", itemId: "CAB-TV-OAK", roomId: "dining", x: 3.45, z: 1.7, rot: 90 });
  const upright = evaluateFurnitureFit(table, catalog, [dining], [], [table, sideboard]);
  const turned = evaluateFurnitureFit(rotated, catalog, [dining], [], [rotated, sideboard]);
  assert.equal(upright.status, "tight");
  assert.equal(turned.status, "fit");
  assert.equal(getEffectivePlacementSize(rotated, it).w, 1.4);
});

test("可挪动的小件软装（地毯 / 灯具 / 绿植 / 抱枕）不当作净距障碍", () => {
  const lamp = placement({ uid: "lp", itemId: "LMP-FLR-PAPER", roomId: "dining", x: 2.9, z: 1.7 });
  const withLamp = evaluateFurnitureFit(table, catalog, [dining], [], [table, lamp]);
  assert.equal(withLamp.status, "fit");
  assert.equal(withLamp.clearances.find((c) => c.side === "right")!.blockedBy, "墙体");

  const sofa = placement({ uid: "sf", itemId: "SOF-JP-3", roomId: "dining", x: 2.6, z: 1.7 });
  const withSofa = evaluateFurnitureFit(table, catalog, [dining], [], [table, sofa]);
  assert.equal(withSofa.status, "conflict");
});

test("床 / 沙发 / 冰箱：靠墙背侧不误报，背离墙面才判局促", () => {
  const bedroom = room("bedroom", "bedroom", [0, 0, 3.6, 4]);
  // 床背贴墙（局部 -Z 朝墙），床尾朝房间内
  const bed = placement({ uid: "b1", itemId: "BED-Q-OAK", roomId: "bedroom", x: 1.8, z: 1.15, rot: 0 });
  const rep = evaluateFurnitureFit(bed, catalog, [bedroom], [], [bed]);
  const back = rep.clearances.find((c) => c.side === "back")!;
  assert.equal(back.status, "fit");
  assert.equal(back.recommendedM, 0);
  assert.ok(back.clearanceM >= 0 && back.clearanceM < 0.2, `back ${back.clearanceM}`);
  assert.equal(rep.status, "fit");

  const fridgeRoom = room("kitchen", "kitchen", [0, 0, 3, 2.6]);
  const fridge = placement({ uid: "f1", itemId: "APP-FRIDGE-2D", roomId: "kitchen", x: 0.6, z: 0.45 });
  const frep = evaluateFurnitureFit(fridge, catalog, [fridgeRoom], [], [fridge]);
  assert.equal(frep.status, "fit");
  assert.ok(frep.recommendedPreset);
});

test("成套配椅：餐桌旁 5cm 塞入的 4 把餐椅 / 书桌配椅不误报超尺冲突，超尺扩大仍正常报冲突", () => {
  // 4 把餐椅紧贴 140×80cm 餐桌前后各 5cm 摆放（典型样板间配椅布局）
  const chairs: Placement[] = [
    placement({ uid: "c1", itemId: "CHR-DIN-MD", roomId: "dining", x: 1.65, z: 1.7 + 0.4 + 0.05 + 0.29, rot: 180 }),
    placement({ uid: "c2", itemId: "CHR-DIN-MD", roomId: "dining", x: 2.35, z: 1.7 + 0.4 + 0.05 + 0.29, rot: 180 }),
    placement({ uid: "c3", itemId: "CHR-DIN-MD", roomId: "dining", x: 1.65, z: 1.7 - 0.4 - 0.05 - 0.29, rot: 0 }),
    placement({ uid: "c4", itemId: "CHR-DIN-MD", roomId: "dining", x: 2.35, z: 1.7 - 0.4 - 0.05 - 0.29, rot: 0 }),
  ];
  const all = [table, ...chairs];
  const rep = evaluateFurnitureFit(table, catalog, [dining], [], all);
  assert.equal(rep.status, "fit", `expected fit with paired chairs, got ${rep.status} (${rep.issues.join("; ")})`);
  assert.ok(rep.score >= 80, `score ${rep.score}`);
  assert.equal(rep.clearances.find((c) => c.side === "front")!.blockedBy, "墙体");
  assert.equal(rep.clearances.find((c) => c.side === "back")!.blockedBy, "墙体");

  // 餐桌超尺放大到 360×120cm：依然触发超尺冲突（撞墙）并给出合理推荐尺码
  const oversized = { ...table, customSize: { w: 3.6, d: 1.2 } };
  const overRep = evaluateFurnitureFit(oversized, catalog, [dining], [], [oversized, ...chairs]);
  assert.equal(overRep.status, "conflict");
  assert.ok(overRep.recommendedPreset && overRep.recommendedPreset.w < 3.6);

  // 书桌与贴近的书桌椅互不误报；但无关沙发紧贴仍报冲突
  const study = room("study", "study", [0, 0, 3.2, 3.2]);
  const desk = placement({ uid: "dk", itemId: "DSK-OAK-12", roomId: "study", x: 1.6, z: 0.35, rot: 0 });
  const deskChair = placement({ uid: "dc", itemId: "CHR-DIN-WD", roomId: "study", x: 1.6, z: 0.35 + 0.3 + 0.05 + 0.26, rot: 180 });
  const deskRep = evaluateFurnitureFit(desk, catalog, [study], [], [desk, deskChair]);
  assert.equal(deskRep.status, "fit", `desk with paired chair should fit: ${deskRep.issues.join("; ")}`);
  const chairRep = evaluateFurnitureFit(deskChair, catalog, [study], [], [desk, deskChair]);
  assert.equal(chairRep.status, "fit", `paired chair tucked at desk should fit: ${chairRep.issues.join("; ")}`);
});
