// 家具卖场尺码模拟器（Sims 式）：纯函数尺码预设 + 房间匹配度与四向净距引擎。
// 零依赖、确定性：只依赖 ./types，不读数据库、不碰 three.js，前后端与单测共用。
// 约定：家具局部 +X 为宽（w）、局部 +Z 为正面（d）；rot 绕 y 轴（度），与 layout.ts / Scene3D 一致。
import type { CabinetSettings, CabinetSpec } from "./cabinet/types";
import {
  cabinetBodyObb,
  cabinetDoorClearanceDepthM,
  cabinetDoorClearanceObb,
  furnitureBlocksCabinetDoor,
} from "./cabinet/clearance";
import type { CatalogItem, Door, Placement, Pt, Room } from "./types";

// ---------- 尺码边界与有效尺码 ----------

/** 自定义尺码的物理边界（米）：宽/深 0.25–5.0m，高 0.2–3.0m */
export const SIZE_LIMITS = {
  minW: 0.25,
  maxW: 5.0,
  minD: 0.25,
  maxD: 5.0,
  minH: 0.2,
  maxH: 3.0,
} as const;

export type CustomSize = { w: number; d: number; h?: number };
export type EffectiveSize = { w: number; d: number; h: number; sx: number; sy: number; sz: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** 清洗并夹紧外部传入的自定义尺码；不合法返回 undefined（= 按目录原尺）。 */
export function sanitizeCustomSize(raw?: CustomSize | null): CustomSize | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const w = Number(raw.w);
  const d = Number(raw.d);
  if (!Number.isFinite(w) || !Number.isFinite(d) || w <= 0 || d <= 0) return undefined;
  const out: CustomSize = { w: r3(clamp(w, SIZE_LIMITS.minW, SIZE_LIMITS.maxW)), d: r3(clamp(d, SIZE_LIMITS.minD, SIZE_LIMITS.maxD)) };
  if (raw.h !== undefined && raw.h !== null) {
    const h = Number(raw.h);
    if (Number.isFinite(h) && h > 0) out.h = r3(clamp(h, SIZE_LIMITS.minH, SIZE_LIMITS.maxH));
  }
  return out;
}

/** 去掉一件摆放上的自定义尺码（换款 / 恢复原尺时用）。 */
export function withoutCustomSize<T extends Placement>(p: T): T {
  if (!p.customSize) return p;
  const { customSize: _drop, ...rest } = p;
  void _drop;
  return rest as T;
}

/**
 * 这件摆放在 3D / 2D 里真正占的尺码：目录原尺 ×（可选）用户自定义尺码。
 * 返回的 sx/sy/sz 是相对目录原尺的缩放系数（直接喂给 three.js 的 group scale）。
 */
export function getEffectivePlacementSize(
  placement: Pick<Placement, "customSize"> | null | undefined,
  item: Pick<CatalogItem, "w" | "d" | "h">,
): EffectiveSize {
  const cs = sanitizeCustomSize(placement?.customSize);
  const w = cs?.w ?? item.w;
  const d = cs?.d ?? item.d;
  const h = cs?.h ?? item.h;
  return {
    w,
    d,
    h,
    sx: item.w > 1e-6 ? w / item.w : 1,
    sy: item.h > 1e-6 ? h / item.h : 1,
    sz: item.d > 1e-6 ? d / item.d : 1,
  };
}

// ---------- 市面常见尺码预设 ----------

export type FurnitureSizePreset = {
  /** 稳定 id（data-testid / React key 用） */
  id: string;
  /** 尺寸标签，如 140×80×75cm */
  label: string;
  /** 容量 / 适用标签，如 4–6人主流 */
  tag: string;
  /** 米 */
  w: number;
  d: number;
  h: number;
};

type PresetGroupId = "dining_table" | "sofa" | "bed" | "coffee_table" | "tv_console" | "desk" | "sideboard" | "fridge" | "vanity";

/** [长, 宽, 高, 标签]，单位厘米 */
const PRESET_TABLE: Record<PresetGroupId, [number, number, number, string][]> = {
  dining_table: [
    [120, 80, 75, "4人小户"],
    [140, 80, 75, "4–6人主流"],
    [160, 85, 75, "6人宽适"],
    [180, 90, 75, "6–8人大宅"],
    [200, 100, 75, "8人宴客"],
    [120, 120, 75, "方圆聚餐桌"],
  ],
  sofa: [
    [180, 88, 82, "双人紧凑"],
    [210, 92, 82, "标准三人"],
    [240, 95, 84, "宽适三人"],
    [280, 98, 84, "大四人直排"],
    [320, 100, 85, "旗舰大宅"],
  ],
  bed: [
    [120, 200, 95, "1.2m 单人/儿童"],
    [150, 200, 100, "1.5m 标准双人"],
    [180, 200, 105, "1.8m 豪华大床"],
    [200, 220, 108, "2.0m 特大 King"],
  ],
  coffee_table: [
    [100, 55, 42, "小户型标配"],
    [120, 60, 42, "主流黄金"],
    [130, 70, 42, "宽适"],
    [140, 75, 42, "大客厅"],
  ],
  tv_console: [
    [160, 40, 48, "55–65寸电视"],
    [180, 42, 48, "65–75寸电视"],
    [200, 42, 48, "75–85寸电视"],
    [240, 45, 48, "85寸以上"],
  ],
  desk: [
    [100, 55, 75, "紧凑书房"],
    [120, 60, 75, "标准办公"],
    [140, 70, 75, "双屏宽桌"],
    [160, 75, 75, "大工作台"],
  ],
  sideboard: [
    [120, 40, 85, "小户型收纳"],
    [140, 42, 85, "主流"],
    [160, 42, 85, "宽适"],
    [180, 45, 85, "大宅"],
  ],
  fridge: [
    [60, 65, 180, "单/三门紧凑"],
    [83, 68, 182, "十字四门主流"],
    [91, 70, 178, "对开门旗舰"],
  ],
  vanity: [
    [60, 46, 82, "小卫紧凑"],
    [80, 48, 82, "主流单盆"],
    [100, 48, 82, "宽台面"],
    [120, 50, 82, "双盆豪华"],
  ],
};

const cmLabel = (w: number, d: number, h: number) => `${Math.round(w * 100)}×${Math.round(d * 100)}×${Math.round(h * 100)}cm`;
const near5cm = (m: number) => Math.round((m * 100) / 5) * 5 / 100;

/** 按 SKU / 目录分类识别这是哪一类家具；认不出来返回 null（走智能兜底）。 */
function resolvePresetGroup(sku: string | null | undefined, item: Pick<CatalogItem, "id" | "category"> | null | undefined): PresetGroupId | null {
  const hay = `${sku ?? ""} ${item?.id ?? ""} ${item?.category ?? ""}`.toLowerCase();
  if (!hay.trim()) return null;
  if (/coffee|茶几/.test(hay)) return "coffee_table";
  if (/dining|tbl-din|餐桌|餐台/.test(hay)) return "dining_table";
  // SKU / 分类就叫「table」的按餐桌处理（茶几、矮桌已在前面的分支里分流）
  if (/(^|[^a-z_])table([^a-z_]|$)/.test(`${sku ?? ""} ${item?.category ?? ""}`.toLowerCase())) return "dining_table";
  if (/tv|电视|media/.test(hay) && /cabinet|console|stand|柜/.test(hay)) return "tv_console";
  if (/sofa|沙发|梳化|couch/.test(hay)) return "sofa";
  if (/bed|床|crib|bunk/.test(hay)) return "bed";
  if (/fridge|refrigerator|冰箱/.test(hay)) return "fridge";
  if (/vanity|浴室柜|洗手台|洗脸/.test(hay)) return "vanity";
  if (/desk|书桌|办公桌|工作台/.test(hay)) return "desk";
  if (/sideboard|buffet|cabinet|餐边柜|鞋柜|收纳柜/.test(hay)) return "sideboard";
  return null;
}

/**
 * 市面常见尺码速选：返回真实卖场标准尺码（米）+ 干净的中文标签 + 容量标签。
 * 认不出分类的 SKU 一律给 4 档智能兜底（紧凑 85% / 标准原尺 100% / 宽适 115% / 加宽 130%，取整到 5cm），
 * 保证任何可点选的家具都有可用预设。
 */
export function getFurnitureSizePresets(
  sku: string | null | undefined,
  item: Pick<CatalogItem, "id" | "category" | "w" | "d" | "h">,
): FurnitureSizePreset[] {
  const group = resolvePresetGroup(sku, item);
  if (group) {
    return PRESET_TABLE[group].map(([w, d, h, tag], i) => ({
      id: `${group}-${i}`,
      label: cmLabel(w / 100, d / 100, h / 100),
      tag,
      w: r3(w / 100),
      d: r3(d / 100),
      h: r3(h / 100),
    }));
  }
  const scales: [number, string][] = [
    [0.85, "紧凑"],
    [1, "标准原尺"],
    [1.15, "宽适"],
    [1.3, "加宽"],
  ];
  return scales.map(([k, tag]) => {
    const w = clamp(near5cm(item.w * k), SIZE_LIMITS.minW, SIZE_LIMITS.maxW);
    const d = clamp(near5cm(item.d * k), SIZE_LIMITS.minD, SIZE_LIMITS.maxD);
    const h = clamp(near5cm(item.h * k), SIZE_LIMITS.minH, SIZE_LIMITS.maxH);
    return { id: `scale-${Math.round(k * 100)}`, label: cmLabel(w, d, h), tag: `${tag} ${Math.round(k * 100)}%`, w: r3(w), d: r3(d), h: r3(h) };
  });
}

/** 预设是否就是当前尺码（1cm 容差） */
export function isPresetActive(preset: Pick<FurnitureSizePreset, "w" | "d" | "h">, size: { w: number; d: number; h: number }): boolean {
  return (
    Math.abs(preset.w - size.w) < 0.006 && Math.abs(preset.d - size.d) < 0.006 && Math.abs(preset.h - size.h) < 0.006
  );
}

// ---------- 2D 几何（自包含，避免与 layout.ts 循环依赖） ----------

type Box = { cx: number; cz: number; halfW: number; halfD: number; ux: number; uz: number; fx: number; fz: number };

function makeBox(cx: number, cz: number, width: number, depth: number, rotDeg: number): Box {
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { cx, cz, halfW: width / 2, halfD: depth / 2, ux: c, uz: -s, fx: s, fz: c };
}

function boxCorners(b: Box): Pt[] {
  const wx = b.ux * b.halfW;
  const wz = b.uz * b.halfW;
  const dx = b.fx * b.halfD;
  const dz = b.fz * b.halfD;
  return [
    { x: b.cx - wx - dx, z: b.cz - wz - dz },
    { x: b.cx + wx - dx, z: b.cz + wz - dz },
    { x: b.cx + wx + dx, z: b.cz + wz + dz },
    { x: b.cx - wx + dx, z: b.cz - wz + dz },
  ];
}

function inPoly(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function segPointDist(p: Pt, a: Pt, b: Pt): { dist: number; at: Pt } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq < 1e-12 ? 0 : clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq, 0, 1);
  const at = { x: a.x + dx * t, z: a.z + dz * t };
  return { dist: Math.hypot(p.x - at.x, p.z - at.z), at };
}

function nearestOnPoly(p: Pt, poly: Pt[]): { dist: number; at: Pt } {
  let best = { dist: Infinity, at: p };
  for (let i = 0; i < poly.length; i++) {
    const r = segPointDist(p, poly[i], poly[(i + 1) % poly.length]);
    if (r.dist < best.dist) best = r;
  }
  return best;
}

/** 射线（origin + dir·t, t ≥ 0）与线段求交，返回最小 t（无交点返回 null） */
function raySeg(o: Pt, dir: Pt, a: Pt, b: Pt): number | null {
  const ex = b.x - a.x;
  const ez = b.z - a.z;
  const den = dir.x * ez - dir.z * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a.x - o.x) * ez - (a.z - o.z) * ex) / den;
  const u = ((a.x - o.x) * dir.z - (a.z - o.z) * dir.x) / den;
  if (t < 0 || u < -1e-9 || u > 1 + 1e-9) return null;
  return t;
}

function polyArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a.x * b.z - b.x * a.z;
  }
  return Math.abs(s) / 2;
}

/** 分离轴定理：两个有向包围盒是否重叠 */
function boxesOverlap(a: Box, b: Box, eps = 0.005): boolean {
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  const axes: [number, number][] = [
    [a.ux, a.uz],
    [a.fx, a.fz],
    [b.ux, b.uz],
    [b.fx, b.fz],
  ];
  for (const [ax, az] of axes) {
    const dist = Math.abs(dx * ax + dz * az);
    const ra = Math.abs(a.ux * ax + a.uz * az) * a.halfW + Math.abs(a.fx * ax + a.fz * az) * a.halfD;
    const rb = Math.abs(b.ux * ax + b.uz * az) * b.halfW + Math.abs(b.fx * ax + b.fz * az) * b.halfD;
    if (dist >= ra + rb - eps) return false;
  }
  return true;
}

function boxInsidePoly(b: Box, poly: Pt[]): boolean {
  if (poly.length < 3) return false;
  if (boxCorners(b).some((c) => !inPoly(c, poly))) return false;
  const corners = boxCorners(b);
  for (let i = 0; i < 4; i++) {
    const ca = corners[i];
    const cb = corners[(i + 1) % 4];
    for (let j = 0; j < poly.length; j++) {
      const pa = poly[j];
      const pb = poly[(j + 1) % poly.length];
      if (raySeg(ca, { x: cb.x - ca.x, z: cb.z - ca.z }, pa, pb) !== null) {
        const t = raySeg(ca, { x: cb.x - ca.x, z: cb.z - ca.z }, pa, pb)!;
        if (t > 1e-6 && t < 1 - 1e-6) return false;
      }
    }
  }
  return true;
}

// ---------- 人机工程净距标准 ----------

export type ClearanceSide = "front" | "back" | "left" | "right";
export const CLEARANCE_SIDES: ClearanceSide[] = ["front", "back", "left", "right"];
const SIDE_LABEL: Record<ClearanceSide, string> = { front: "前侧", back: "后侧", left: "左侧", right: "右侧" };

type SideRule = { recommended: number; minimum: number };

/** 靠墙背侧：贴墙即合格（recommended = 0），只有穿墙才算冲突 */
const WALL_BACK: SideRule = { recommended: 0, minimum: 0 };
const RULES: Record<string, Record<ClearanceSide, SideRule>> = {
  dining_table: {
    front: { recommended: 0.75, minimum: 0.45 },
    back: { recommended: 0.75, minimum: 0.45 },
    left: { recommended: 0.75, minimum: 0.45 },
    right: { recommended: 0.75, minimum: 0.45 },
  },
  sofa: {
    front: { recommended: 0.8, minimum: 0.45 },
    back: WALL_BACK,
    left: { recommended: 0.6, minimum: 0.3 },
    right: { recommended: 0.6, minimum: 0.3 },
  },
  bed: {
    front: { recommended: 0.6, minimum: 0.35 },
    back: WALL_BACK,
    left: { recommended: 0.55, minimum: 0.3 },
    right: { recommended: 0.55, minimum: 0.3 },
  },
  coffee_table: {
    front: { recommended: 0.4, minimum: 0.2 },
    back: { recommended: 0.4, minimum: 0.2 },
    left: { recommended: 0.6, minimum: 0.3 },
    right: { recommended: 0.6, minimum: 0.3 },
  },
  desk: {
    front: { recommended: 0.8, minimum: 0.5 },
    back: WALL_BACK,
    left: { recommended: 0.6, minimum: 0.3 },
    right: { recommended: 0.6, minimum: 0.3 },
  },
  storage: {
    front: { recommended: 0.6, minimum: 0.3 },
    back: WALL_BACK,
    left: { recommended: 0.15, minimum: 0 },
    right: { recommended: 0.15, minimum: 0 },
  },
  general: {
    front: { recommended: 0.6, minimum: 0.3 },
    back: { recommended: 0.6, minimum: 0.3 },
    left: { recommended: 0.6, minimum: 0.3 },
    right: { recommended: 0.6, minimum: 0.3 },
  },
};

function ruleSetFor(item: Pick<CatalogItem, "category" | "shape" | "wallAligned">): { key: string; rules: Record<ClearanceSide, SideRule> } {
  const c = `${item.category ?? ""} ${item.shape ?? ""}`.toLowerCase();
  if (/dining_table|floor_table|outdoor_table/.test(c) || (item.shape === "table" && /dining/.test(c))) return { key: "dining_table", rules: RULES.dining_table };
  if (/sofa/.test(c)) return { key: "sofa", rules: RULES.sofa };
  if (/bed|crib|bunk/.test(c)) return { key: "bed", rules: RULES.bed };
  if (/coffee/.test(c)) return { key: "coffee_table", rules: RULES.coffee_table };
  if (/desk/.test(c)) return { key: "desk", rules: RULES.desk };
  if (/cabinet|wardrobe|shelf|fridge|counter|vanity|nightstand|altar|sideboard/.test(c)) return { key: "storage", rules: RULES.storage };
  if (item.wallAligned) {
    return {
      key: "general_wall",
      rules: { front: RULES.general.front, back: WALL_BACK, left: RULES.general.left, right: RULES.general.right },
    };
  }
  return { key: "general", rules: RULES.general };
}

/** 冲突 / 局促时给屋主的一句话建议（按品类） */
function tightTip(ruleKey: string, side: ClearanceSide): string {
  if (ruleKey === "dining_table") return "拉出餐椅后通行略挤";
  if (ruleKey === "bed") return side === "front" ? "床尾上下床略挤" : "床边上下床略挤";
  if (ruleKey === "sofa") return side === "front" ? "沙发前走道略窄" : "沙发侧边通行略挤";
  if (ruleKey === "desk") return "抽椅子略挤";
  if (ruleKey === "storage") return "柜门开启略受限";
  return "通行略挤";
}

// ---------- 报告类型 ----------

export type FitStatus = "fit" | "tight" | "conflict";

export type ClearanceEntry = {
  side: ClearanceSide;
  /** 前侧 / 后侧 / 左侧 / 右侧 */
  label: string;
  /** 到墙体 / 最近家具 / 门扇开启区的净距（米）；重叠或穿墙时为负 */
  clearanceM: number;
  /** 人机工程建议净距（米） */
  recommendedM: number;
  /** 低于此值即判为冲突（米） */
  minimumM: number;
  status: FitStatus;
  /** 挡在前面的是什么：墙体 / 餐边柜 / 门扇开启区 … */
  blockedBy: string;
  /** 3D 激光尺：家具边缘上的起点 [x, z] */
  lineStart: [number, number];
  /** 3D 激光尺：障碍物 / 墙面上的终点 [x, z] */
  lineEnd: [number, number];
};

export type FurnitureFitReport = {
  roomId: string | null;
  roomName: string;
  status: FitStatus;
  /** 0–100 整数匹配分 */
  score: number;
  /** 黄金尺码 / 宽裕舒适 / 略显局促 / 超尺冲突 */
  verdict: string;
  /** 占所在房间面积百分比（0–100） */
  roomAreaRatio: number;
  /** 评估所用的有效尺码（米） */
  size: { w: number; d: number; h: number };
  /** 前 / 后 / 左 / 右 四向净距 */
  clearances: ClearanceEntry[];
  /** 屋主能直接照做的中文提示 */
  issues: string[];
  /** 本房间最佳尺码：一键采用 */
  recommendedPreset: FurnitureSizePreset | null;
  /** 采用推荐尺码后的匹配分 */
  recommendedScore: number | null;
};

export type CatalogLookup = { get(id: string): CatalogItem | undefined };

/** 可随手挪开的小件软装（地毯 / 抱枕 / 灯具 / 绿植）不当作净距障碍，也不判碰撞 */
const isDecor = (it: Pick<CatalogItem, "shape" | "category">) =>
  it.shape === "rug" || it.shape === "cushion" || it.shape === "lamp" || /plant|planter/.test(it.category ?? "");

const isDiningTableItem = (it: Pick<CatalogItem, "category" | "shape">) =>
  /dining_table|floor_table|outdoor_table/.test(it.category ?? "") ||
  (it.shape === "table" && /dining/.test(it.category ?? ""));

const isDeskItem = (it: Pick<CatalogItem, "category" | "shape">) =>
  it.category === "desk" || it.shape === "desk";

const isCompanionChair = (it: Pick<CatalogItem, "category" | "shape">) => {
  const cat = (it.category ?? "").toLowerCase();
  if (cat === "armchair" || cat === "shoe_cabinet") return false;
  return it.shape === "chair" || /dining_chair|desk_chair|office_chair|outdoor_chair|bar_stool|stool/.test(cat);
};

/** 两个朝向包围盒在主体局部坐标系下的最小边缘间距（米，重叠为负） */
function boxEdgeGap(base: Box, other: Box): number {
  const dx = other.cx - base.cx;
  const dz = other.cz - base.cz;
  const locX = dx * base.ux + dz * base.uz;
  const locZ = dx * base.fx + dz * base.fz;
  const oHalfX =
    Math.abs(other.ux * base.ux + other.uz * base.uz) * other.halfW +
    Math.abs(other.fx * base.ux + other.fz * base.uz) * other.halfD;
  const oHalfZ =
    Math.abs(other.ux * base.fx + other.uz * base.fz) * other.halfW +
    Math.abs(other.fx * base.fx + other.fz * base.fz) * other.halfD;
  return Math.max(Math.abs(locX) - (base.halfW + oHalfX), Math.abs(locZ) - (base.halfD + oHalfZ));
}

/** 餐桌/书桌与其成套配椅互相不判冲突：餐桌 0.75m 与书桌 0.80m 抽椅净距已把椅子算在内 */
function isPairedCompanion(
  selfBaseBox: Box,
  selfCurrBox: Box,
  selfItem: CatalogItem,
  otherBox: Box,
  otherItem: CatalogItem,
): boolean {
  const gap = Math.min(boxEdgeGap(selfBaseBox, otherBox), boxEdgeGap(selfCurrBox, otherBox));
  if ((isDiningTableItem(selfItem) || isDeskItem(selfItem)) && isCompanionChair(otherItem)) {
    return gap <= 0.65;
  }
  if (isCompanionChair(selfItem) && (isDiningTableItem(otherItem) || isDeskItem(otherItem))) {
    return gap <= 0.4;
  }
  return false;
}

const EPS = 0.005;
const DOOR_ZONE_R = 0.45; // 门扇开启区半径（门洞 0.9m 的一半）
const SAMPLES = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];

const cm = (m: number) => Math.round(Math.abs(m) * 100);
const itemLabel = (it: Pick<CatalogItem, "name"> | undefined, fallback: string) => {
  const zh = it?.name?.["zh-Hans"];
  return zh && zh.trim() ? zh : fallback;
};

type Core = Omit<FurnitureFitReport, "recommendedPreset" | "recommendedScore"> & { outsideWallM: number; overlaps: string[] };

function evaluateCore(
  placement: Placement,
  item: CatalogItem,
  size: { w: number; d: number; h: number },
  rooms: Room[],
  doors: Door[],
  others: { p: Placement; it: CatalogItem; size: EffectiveSize }[],
  nonSeatingEnds?: { left: boolean; right: boolean },
  roomCabinets: CabinetSpec[] = [],
): Core {
  const box = makeBox(placement.x, placement.z, size.w, size.d, placement.rot);
  const level = placement.levelIndex ?? 0;

  // 所在房间：优先按 roomId，其次取最近的房间
  let room = rooms.find((r) => r.id === placement.roomId) ?? null;
  if (!room && rooms.length) {
    const here = { x: placement.x, z: placement.z };
    let bestD = Infinity;
    for (const r of rooms) {
      const d = inPoly(here, r.polygon) ? 0 : nearestOnPoly(here, r.polygon).dist;
      if (d < bestD) {
        bestD = d;
        room = r;
      }
    }
  }
  const roomName = room?.name?.["zh-Hans"] ?? room?.name?.en ?? "未分配房间";
  const poly = room?.polygon ?? [];
  const { key: ruleKey, rules: baseRules } = ruleSetFor(item);
  // 若餐桌已配椅且餐椅仅摆在前后长边、左右短边无座，短边按通行边（建议 45cm / 最低 30cm）判定
  const rules: Record<ClearanceSide, SideRule> =
    ruleKey === "dining_table" && nonSeatingEnds && (nonSeatingEnds.left || nonSeatingEnds.right)
      ? {
          ...baseRules,
          ...(nonSeatingEnds.left ? { left: { recommended: 0.45, minimum: 0.3 } } : {}),
          ...(nonSeatingEnds.right ? { right: { recommended: 0.45, minimum: 0.3 } } : {}),
        }
      : baseRules;

  const doorZones = doors.filter((d) => !room || nearestOnPoly({ x: d.x, z: d.z }, poly).dist < 0.3);
  void level;

  const clearances: ClearanceEntry[] = [];
  const issues: string[] = [];
  let worstOutside = 0;
  const overlaps: string[] = [];

  const sideDefs: { side: ClearanceSide; nx: number; nz: number; half: number; tx: number; tz: number; latHalf: number }[] = [
    { side: "front", nx: box.fx, nz: box.fz, half: box.halfD, tx: box.ux, tz: box.uz, latHalf: box.halfW },
    { side: "back", nx: -box.fx, nz: -box.fz, half: box.halfD, tx: box.ux, tz: box.uz, latHalf: box.halfW },
    { side: "left", nx: -box.ux, nz: -box.uz, half: box.halfW, tx: box.fx, tz: box.fz, latHalf: box.halfD },
    { side: "right", nx: box.ux, nz: box.uz, half: box.halfW, tx: box.fx, tz: box.fz, latHalf: box.halfD },
  ];

  for (const sd of sideDefs) {
    const edgeProj = box.cx * sd.nx + box.cz * sd.nz + sd.half;
    let best = { dist: Infinity, by: "墙体", start: [0, 0] as [number, number], end: [0, 0] as [number, number] };

    // 1) 墙体：沿这条边取 9 个采样点向外打射线
    if (poly.length >= 3) {
      for (const k of SAMPLES) {
        const o: Pt = {
          x: box.cx + sd.nx * sd.half + sd.tx * sd.latHalf * k,
          z: box.cz + sd.nz * sd.half + sd.tz * sd.latHalf * k,
        };
        if (!inPoly(o, poly)) {
          const near = nearestOnPoly(o, poly);
          const dist = -near.dist;
          if (dist < best.dist) best = { dist, by: "墙体", start: [o.x, o.z], end: [near.at.x, near.at.z] };
          continue;
        }
        for (let i = 0; i < poly.length; i++) {
          const t = raySeg(o, { x: sd.nx, z: sd.nz }, poly[i], poly[(i + 1) % poly.length]);
          if (t === null || t < 1e-6) continue;
          if (t < best.dist) {
            best = { dist: t, by: "墙体", start: [o.x, o.z], end: [o.x + sd.nx * t, o.z + sd.nz * t] };
          }
        }
      }
    }

    // 2) 其它家具：投影区间法（精确，不漏细长家具）
    for (const o of others) {
      if (isDecor(o.it) || isDecor(item)) continue;
      const ob = makeBox(o.p.x, o.p.z, o.size.w, o.size.d, o.p.rot);
      const cN = ob.cx * sd.nx + ob.cz * sd.nz;
      const halfN = Math.abs(ob.ux * sd.nx + ob.uz * sd.nz) * ob.halfW + Math.abs(ob.fx * sd.nx + ob.fz * sd.nz) * ob.halfD;
      const cT = ob.cx * sd.tx + ob.cz * sd.tz;
      const halfT = Math.abs(ob.ux * sd.tx + ob.uz * sd.tz) * ob.halfW + Math.abs(ob.fx * sd.tx + ob.fz * sd.tz) * ob.halfD;
      const myC = box.cx * sd.tx + box.cz * sd.tz;
      if (cT + halfT <= myC - sd.latHalf + EPS || cT - halfT >= myC + sd.latHalf - EPS) continue;
      if (cN + halfN <= edgeProj - EPS) continue; // 完全在身后，不算这一侧的障碍
      const gap = cN - halfN - edgeProj;
      if (gap < best.dist) {
        const lat = clamp(cT, myC - sd.latHalf, myC + sd.latHalf);
        const sx = box.cx + sd.nx * sd.half + sd.tx * lat;
        const sz = box.cz + sd.nz * sd.half + sd.tz * lat;
        best = { dist: gap, by: itemLabel(o.it, "其它家具"), start: [sx, sz], end: [sx + sd.nx * gap, sz + sd.nz * gap] };
      }
    }

    // 2b) 全屋定制柜本体（避免与落地定制柜重叠或无净距）
    for (const cab of roomCabinets) {
      if (isDecor(item)) continue;
      const cob = cabinetBodyObb(cab);
      if (!cob) continue;
      const cN = cob.cx * sd.nx + cob.cz * sd.nz;
      const halfN = Math.abs(cob.ux * sd.nx + cob.uz * sd.nz) * cob.halfW + Math.abs(cob.fx * sd.nx + cob.fz * sd.nz) * cob.halfD;
      const cT = cob.cx * sd.tx + cob.cz * sd.tz;
      const halfT = Math.abs(cob.ux * sd.tx + cob.uz * sd.tz) * cob.halfW + Math.abs(cob.fx * sd.tx + cob.fz * sd.tz) * cob.halfD;
      const myC = box.cx * sd.tx + box.cz * sd.tz;
      if (cT + halfT <= myC - sd.latHalf + EPS || cT - halfT >= myC + sd.latHalf - EPS) continue;
      if (cN + halfN <= edgeProj - EPS) continue;
      const gap = cN - halfN - edgeProj;
      if (gap < best.dist) {
        const lat = clamp(cT, myC - sd.latHalf, myC + sd.latHalf);
        const sx = box.cx + sd.nx * sd.half + sd.tx * lat;
        const sz = box.cz + sd.nz * sd.half + sd.tz * lat;
        const cabTitle = cab.name?.trim() ? `定制柜（${cab.name.trim()}）` : "定制柜";
        best = { dist: gap, by: cabTitle, start: [sx, sz], end: [sx + sd.nx * gap, sz + sd.nz * gap] };
      }
    }

    // 3) 门扇开启区：以门洞中心为圆心的圆形区域
    for (const d of doorZones) {
      if (isDecor(item)) continue;
      const cN = d.x * sd.nx + d.z * sd.nz;
      const cT = d.x * sd.tx + d.z * sd.tz;
      const myC = box.cx * sd.tx + box.cz * sd.tz;
      if (cT + DOOR_ZONE_R <= myC - sd.latHalf + EPS || cT - DOOR_ZONE_R >= myC + sd.latHalf - EPS) continue;
      if (cN + DOOR_ZONE_R <= edgeProj - EPS) continue; // 门在身后，不算这一侧的障碍
      const gap = cN - DOOR_ZONE_R - edgeProj;
      if (gap < best.dist) {
        const lat = clamp(cT, myC - sd.latHalf, myC + sd.latHalf);
        const sx = box.cx + sd.nx * sd.half + sd.tx * lat;
        const sz = box.cz + sd.nz * sd.half + sd.tz * lat;
        best = { dist: gap, by: "门扇开启区", start: [sx, sz], end: [sx + sd.nx * gap, sz + sd.nz * gap] };
      }
    }

    if (!Number.isFinite(best.dist)) {
      const sx = box.cx + sd.nx * sd.half;
      const sz = box.cz + sd.nz * sd.half;
      best = { dist: 9.9, by: "无遮挡", start: [sx, sz], end: [sx + sd.nx * 0.6, sz + sd.nz * 0.6] };
    }

    const rule = rules[sd.side];
    const dist = r3(best.dist);
    const status: FitStatus = dist < rule.minimum - EPS ? "conflict" : dist < rule.recommended - EPS ? "tight" : "fit";
    if (best.by === "墙体" && dist < 0) worstOutside = Math.max(worstOutside, -dist);
    clearances.push({
      side: sd.side,
      label: SIDE_LABEL[sd.side],
      clearanceM: dist,
      recommendedM: rule.recommended,
      minimumM: rule.minimum,
      status,
      blockedBy: best.by,
      lineStart: [r3(best.start[0]), r3(best.start[1])],
      lineEnd: [r3(best.end[0]), r3(best.end[1])],
    });
  }

  // 整体穿墙 / 与其它家具或定制柜重叠 / 阻挡定制柜门开启净距
  const outsideWall = poly.length >= 3 && !boxInsidePoly(box, poly);
  for (const o of others) {
    if (isDecor(o.it) || isDecor(item)) continue;
    const ob = makeBox(o.p.x, o.p.z, o.size.w, o.size.d, o.p.rot);
    if (boxesOverlap(box, ob)) overlaps.push(itemLabel(o.it, "其它家具"));
  }
  const cabDoorBlocks: string[] = [];
  if (!isDecor(item) && roomCabinets.length) {
    const checksDoor = furnitureBlocksCabinetDoor(item);
    for (const cab of roomCabinets) {
      const cabTitle = cab.name?.trim() ? `定制柜（${cab.name.trim()}）` : "定制柜";
      const cob = cabinetBodyObb(cab);
      if (cob && boxesOverlap(box, cob)) {
        overlaps.push(cabTitle);
        continue;
      }
      if (checksDoor) {
        const clearM = cabinetDoorClearanceDepthM(cab);
        const doorObb = cabinetDoorClearanceObb(cab, { depthOverrideM: clearM });
        if (doorObb && boxesOverlap(box, doorObb)) {
          cabDoorBlocks.push(`${cabTitle}柜门开启区（需 ≥${Math.round(clearM * 100)}cm）`);
        }
      }
    }
  }
  if (outsideWall && worstOutside <= 0) {
    // 四向采样都没抓到（完全在墙外）：取中心到墙的距离
    const here = { x: box.cx, z: box.cz };
    worstOutside = inPoly(here, poly) ? 0.01 : Math.max(0.01, nearestOnPoly(here, poly).dist);
  }

  // ---------- 评分 ----------
  const weights: Record<ClearanceSide, number> = { front: 1, back: 0.35, left: 0.8, right: 0.8 };
  let sum = 0;
  let wsum = 0;
  for (const c of clearances) {
    const w = weights[c.side];
    let s: number;
    if (c.clearanceM >= c.recommendedM - EPS) s = 1;
    else if (c.clearanceM >= c.minimumM - EPS) {
      const span = c.recommendedM - c.minimumM;
      s = span > 1e-6 ? 0.55 + (0.35 * (c.clearanceM - c.minimumM)) / span : 0.55;
    } else s = 0.25 * clamp(1 - (c.minimumM - c.clearanceM) / 0.3, 0, 1);
    sum += s * w;
    wsum += w;
  }
  const area = room ? (room.area > 0 ? room.area : polyArea(poly)) : 0;
  const roomAreaRatio = area > 0 ? r3(((size.w * size.d) / area) * 100) : 0;
  let score = wsum > 0 ? (100 * sum) / wsum : 100;
  score -= clamp((roomAreaRatio - 40) * 0.8, 0, 25);

  const anyConflict = outsideWall || overlaps.length > 0 || cabDoorBlocks.length > 0 || clearances.some((c) => c.status === "conflict");
  const anyTight = clearances.some((c) => c.status === "tight") || roomAreaRatio > 55;
  const status: FitStatus = anyConflict ? "conflict" : anyTight ? "tight" : "fit";
  score = Math.round(clamp(score, 0, 100));
  if (status === "conflict") score = Math.min(score, 39);
  else if (status === "tight") score = clamp(score, 40, 79);
  else score = Math.max(score, 80);
  const verdict = status === "conflict" ? "超尺冲突" : status === "tight" ? "略显局促" : score >= 90 ? "黄金尺码" : "宽裕舒适";

  // ---------- 屋主提示 ----------
  if (outsideWall) {
    issues.push(`超出${roomName}墙体 ${cm(worstOutside)}cm，请缩小尺码或挪回室内`);
  }
  for (const name of [...new Set(overlaps)]) {
    issues.push(`与${name}重叠，请缩小尺码或挪开 10cm 以上`);
  }
  for (const desc of [...new Set(cabDoorBlocks)]) {
    issues.push(`阻挡${desc}，柜门将无法正常打开，请挪开或调整尺寸`);
  }
  for (const c of clearances) {
    if (c.status === "fit") continue;
    if (c.clearanceM < 0) {
      if (c.blockedBy === "墙体" && outsideWall) continue; // 已在穿墙提示里说过
      issues.push(`${c.label}已侵入${c.blockedBy} ${cm(c.clearanceM)}cm，建议换小一号或移位`);
    } else if (c.status === "conflict") {
      issues.push(`${c.label}距${c.blockedBy}仅 ${cm(c.clearanceM)}cm，低于 ${cm(c.minimumM)}cm 的最低通行标准`);
    } else {
      issues.push(`${c.label}距${c.blockedBy}仅 ${cm(c.clearanceM)}cm，${tightTip(ruleKey, c.side)}`);
    }
  }
  if (!anyConflict && roomAreaRatio > 40) {
    issues.push(`${roomName}约 ${area.toFixed(1)}㎡，此件占比 ${Math.round(roomAreaRatio)}%，空间被压得偏满`);
  }
  if (status === "fit") {
    const narrowest = clearances.reduce((m, c) => (c.recommendedM > 0 && c.clearanceM < m.clearanceM ? c : m), clearances[0]);
    issues.push(
      narrowest && narrowest.recommendedM > 0
        ? `四向净距均达标（最窄${narrowest.label} ${cm(narrowest.clearanceM)}cm），可放心下单`
        : "四向净距均达标，可放心下单",
    );
  }

  return {
    roomId: room?.id ?? null,
    roomName,
    status,
    score,
    verdict,
    roomAreaRatio,
    size: { w: r3(size.w), d: r3(size.d), h: r3(size.h) },
    clearances,
    issues: issues.slice(0, 6),
    outsideWallM: r3(worstOutside),
    overlaps,
  };
}

/**
 * 评估一件家具在房间里的尺码匹配度：四向净距、穿墙 / 碰撞、占房间面积比、匹配分与屋主提示，
 * 并给出「一键采用本房间最佳尺码」的推荐预设。纯函数、可重复调用。
 */
export function evaluateFurnitureFit(
  placement: Placement,
  catalog: CatalogLookup,
  rooms: Room[],
  doors: Door[],
  allPlacements: Placement[],
  cabinets?: CabinetSettings,
): FurnitureFitReport {
  const item = catalog.get(placement.itemId);
  if (!item) {
    return {
      roomId: null,
      roomName: "未分配房间",
      status: "conflict",
      score: 0,
      verdict: "超尺冲突",
      roomAreaRatio: 0,
      size: { w: 0, d: 0, h: 0 },
      clearances: [],
      issues: ["找不到这件家具的目录尺码"],
      recommendedPreset: null,
      recommendedScore: null,
    };
  }
  const level = placement.levelIndex ?? 0;
  const eff = getEffectivePlacementSize(placement, item);
  const baseBox = makeBox(placement.x, placement.z, item.w, item.d, placement.rot);
  const currBox = makeBox(placement.x, placement.z, eff.w, eff.d, placement.rot);
  const allOnLevel = allPlacements
    .filter((p) => p.uid !== placement.uid && (p.levelIndex ?? 0) === level)
    .map((p) => {
      const it = catalog.get(p.itemId);
      return it ? { p, it, size: getEffectivePlacementSize(p, it) } : null;
    })
    .filter((x): x is { p: Placement; it: CatalogItem; size: EffectiveSize } => !!x);

  const pairedChairs: { p: Placement; it: CatalogItem; size: EffectiveSize; box: Box }[] = [];
  const others: { p: Placement; it: CatalogItem; size: EffectiveSize }[] = [];
  for (const o of allOnLevel) {
    const ob = makeBox(o.p.x, o.p.z, o.size.w, o.size.d, o.p.rot);
    if (isPairedCompanion(baseBox, currBox, item, ob, o.it)) {
      if (isDiningTableItem(item) && isCompanionChair(o.it)) pairedChairs.push({ ...o, box: ob });
    } else {
      others.push(o);
    }
  }

  let nonSeatingEnds: { left: boolean; right: boolean } | undefined;
  if (isDiningTableItem(item) && pairedChairs.length > 0) {
    let hasLeftChair = false;
    let hasRightChair = false;
    for (const ch of pairedChairs) {
      const dx = ch.box.cx - baseBox.cx;
      const dz = ch.box.cz - baseBox.cz;
      const locX = dx * baseBox.ux + dz * baseBox.uz;
      const locZ = dx * baseBox.fx + dz * baseBox.fz;
      // 椅子中心位于餐桌左右短边外侧（而非前后长边外侧）才算端头座位
      if (Math.abs(locZ) <= baseBox.halfD + 0.05) {
        if (locX < -baseBox.halfW) hasLeftChair = true;
        if (locX > baseBox.halfW) hasRightChair = true;
      }
    }
    if (!hasLeftChair || !hasRightChair) {
      nonSeatingEnds = { left: !hasLeftChair, right: !hasRightChair };
    }
  }

  const roomCabinets = (cabinets?.items ?? []).filter(
    (c) => (c.levelIndex ?? 0) === level && (!c.roomId || !placement.roomId || c.roomId === placement.roomId),
  );
  const core = evaluateCore(placement, item, eff, rooms, doors, others, nonSeatingEnds, roomCabinets);

  // 最佳尺码：能拿到「完美匹配」的最大预设；都不行就取分数最高的
  let best: { preset: FurnitureSizePreset; score: number; status: FitStatus } | null = null;
  for (const preset of getFurnitureSizePresets(placement.itemId, item)) {
    const c = evaluateCore(placement, item, { w: preset.w, d: preset.d, h: preset.h }, rooms, doors, others, nonSeatingEnds, roomCabinets);
    const better =
      !best ||
      (c.status === "fit" && best.status !== "fit") ||
      (c.status === best.status && (c.score > best.score || (c.score === best.score && preset.w * preset.d > best.preset.w * best.preset.d)));
    if (better) best = { preset, score: c.score, status: c.status };
  }

  const { outsideWallM: _o, overlaps: _ov, ...rest } = core;
  void _o;
  void _ov;
  return { ...rest, recommendedPreset: best?.preset ?? null, recommendedScore: best?.score ?? null };
}
