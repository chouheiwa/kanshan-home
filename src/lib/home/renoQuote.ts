// 本地装修公司（新加坡 ID）报价核对：
//   电工项目：用电路设计按家具算出的点位数逐类核对；
//   定制柜（按英尺计价）：用户型算出的可用墙长核对（衣柜不超过各卧室最长可用墙之和，厨房柜不超过厨房可用墙长）。
// 纯计算，前后端共用。解析：规则（这里）+ 大模型抄写（renoQuoteParse.ts，服务端）。
// 参考单价是示意值；结论只是「要问清楚」的提示，不代表报价一定有问题。
import { tr, type DeviceKind } from "./electric/labels";
import type { ElectricalPlan } from "./electric/plan";
import type { MepBom } from "./mepBom";
import { extractFloorplanMetrics } from "./calculators/metrics";
import type { CeilingWallPlan } from "./ceilingWall/types"; // Stage 5
import type { TilingPlan } from "./tiling/types";
import type { Floorplan, I18n } from "./types";
import { FT2_PER_M2 } from "./units";

export const RENO_CATS = [
  "power_point", "lighting_point", "switch", "data_point", "dedicated", "db", "wiring",
  "wardrobe", "kitchen_base", "kitchen_wall", "shoe_cabinet", "tv_console", "carpentry",
  "floor_tiling", "wall_tiling", "skirting", "grout",
  "waterproofing", "painting", "ceiling", "demolition", "plumbing", "heating", "management", "addon",
  "other",
] as const;
export type RenoCat = (typeof RENO_CATS)[number];
/** 按长度（英尺）计价的定制柜类别 */
export const CARPENTRY: RenoCat[] = ["wardrobe", "kitchen_base", "kitchen_wall", "shoe_cabinet", "tv_console", "carpentry"];
/** 铺贴与美缝类别 */
export const TILING_CATS: RenoCat[] = ["floor_tiling", "wall_tiling", "skirting", "grout"];
export const TILING_AREA_CATS: RenoCat[] = ["floor_tiling", "wall_tiling"];
/** Stage 2: 按面积核对的硬装类别（防水、油漆、吊顶） */
export const FINISH_AREA_CATS: RenoCat[] = ["waterproofing", "painting", "ceiling"];
/** Stage 2: 非电工主点位类别（不触发电工 LEW / no_plan 提示） */
const NON_ELEC_CATS = new Set<RenoCat>([
  ...CARPENTRY,
  ...TILING_CATS,
  "waterproofing",
  "painting",
  "ceiling",
  "demolition",
  "plumbing",
  "heating",
  "management",
  "addon",
  "other",
]);
export const FT_PER_M = 3.2808;

export type RenoLine = { text: string; cat: RenoCat; qty?: number; unit?: number; amount?: number; qtyUnit?: "ft" | "sqft" };
export type RenoQuote = {
  id: string;
  createdAt: number;
  parser: "llm" | "rules";
  company?: string;
  lines: RenoLine[];
  statedTotal?: number;
  text: string; // 原文（截断），方便回看
};

export const CAT_LABEL: Record<RenoCat, I18n> = {
  power_point: tr("Power points (sockets)", "插座", "插座位", "コンセント"),
  lighting_point: tr("Lighting points", "灯位", "燈位", "照明ポイント"),
  switch: tr("Switches", "开关", "開關掣", "スイッチ"),
  data_point: tr("Data points", "网口", "網絡位", "LAN"),
  dedicated: tr("Dedicated points (air-con, heater, hob, oven)", "专线点位（空调、热水器、电磁炉、烤箱）", "專線位（冷氣、熱水爐、電磁爐、焗爐）", "専用回路（エアコン・給湯器・IH・オーブン）"),
  db: tr("Distribution board", "配电箱", "配電箱", "分電盤"),
  wiring: tr("Wiring / trunking", "布线 / 线槽", "佈線 / 線槽", "配線・モール"),
  wardrobe: tr("Wardrobes", "衣柜", "衣櫃", "ワードローブ"),
  kitchen_base: tr("Kitchen base cabinets", "厨房下柜", "廚房地櫃", "キッチン下台"),
  kitchen_wall: tr("Kitchen wall cabinets", "厨房吊柜", "廚房吊櫃", "キッチン吊戸棚"),
  shoe_cabinet: tr("Shoe cabinet", "鞋柜", "鞋櫃", "下駄箱"),
  tv_console: tr("TV console / feature wall", "电视柜 / 电视墙", "電視櫃 / 電視牆", "テレビボード・壁面"),
  carpentry: tr("Other carpentry", "其他柜体", "其他櫃", "その他造作"),
  floor_tiling: tr("Floor tiling / flooring", "地面铺砖 / 地板", "地面鋪磚 / 地板", "床タイル・フローリング"),
  wall_tiling: tr("Wall tiling", "墙面贴砖", "牆面貼磚", "壁タイル"),
  skirting: tr("Skirting", "踢脚线", "腳線", "巾木"),
  grout: tr("Epoxy grout / jointing", "美缝 / 勾缝", "美縫 / 掃口", "目地材・シーリング"),
  waterproofing: tr("Waterproofing", "厨卫防水", "廚衛防水", "防水工事"),
  painting: tr("Painting & plastering", "油漆 / 腻子找平", "油漆 / 批灰", "塗装・パテ下地"),
  ceiling: tr("Drywall & false ceiling", "石膏板 / 吊顶", "石膏板 / 假天花", "石膏ボード・吊り天井"),
  demolition: tr("Demolition & debris haulage", "拆改 / 打拆与垃圾清运", "清拆與泥頭清運", "解体・廃材搬出"),
  plumbing: tr("Plumbing & sanitary rough-in", "水路改造 / 排水管", "水路改造 / 排水喉", "給排水配管"),
  heating: tr("Underfloor heating", "地暖系统", "地暖系統", "床暖房設備"),
  management: tr("Management / supervision fee", "工程管理费 / 统筹费", "工程管理費 / 統籌費", "現場管理・諸経費"),
  addon: tr("Ancillary / hidden add-on items", "易漏辅项（倒角/包立管/过门石/墙固）", "易漏輔項（倒角/包管/門檻石）", "付帯工事（見切り・配管囲い等）"),
  other: tr("Other", "其他", "其他", "その他"),
};

/** 电路设计的设备 → 报价类别（只统计能和报价对上的点位） */
const DEVICE_CAT: Partial<Record<DeviceKind, RenoCat>> = {
  socket: "power_point", tv: "power_point", desk: "power_point", counter: "power_point", fridge: "power_point",
  dishwasher: "power_point", purifier: "power_point", disposer: "power_point", washer: "power_point", dryer: "power_point",
  mirror: "power_point", curtain: "power_point", doorbell: "power_point", hood: "power_point", rack: "power_point",
  light: "lighting_point", fan: "lighting_point",
  switch: "switch",
  data: "data_point",
  ac: "dedicated", water_heater: "dedicated", hob: "dedicated", oven: "dedicated",
};

/** 新加坡常见单价区间（SGD，示意，含料含工） */
export const SG_UNIT_RANGE: Partial<Record<RenoCat, [number, number]>> = {
  power_point: [60, 110],
  lighting_point: [40, 80],
  switch: [20, 50],
  data_point: [80, 150],
  dedicated: [120, 250],
  db: [400, 900],
  // 定制柜：每英尺（示意）
  wardrobe: [180, 300],
  kitchen_base: [130, 200],
  kitchen_wall: [100, 180],
  shoe_cabinet: [120, 220],
  tv_console: [120, 250],
  carpentry: [100, 250],
  // 铺贴：每平方英尺 / 踢脚线每英尺 / 美缝每支（示意）
  floor_tiling: [8, 18],
  wall_tiling: [9, 20],
  skirting: [6, 15],
  grout: [18, 45],
  // Stage 2: 防水 / 油漆 / 吊顶（每平方英尺，示意）
  waterproofing: [5, 14],
  painting: [2.5, 6.5],
  ceiling: [6, 15],
};

// ---------- 规则解析 ----------
const RX = {
  total: /\b(grand\s*total|total|sub-?total)\b|合计|总计|总价/i,
  db: /\b(db|distribution\s*board|consumer\s*unit|mcb\s*box)\b|配电箱|电箱/i,
  dedicated: /air-?con|aircon|isolator|water\s*heater|heater\s*point|\bhob\b|oven|cooker|\b(20|32|45)\s*a\b|空调|热水器|电磁炉|烤箱|专线/i,
  data: /\bdata\b|\blan\b|cat\s*-?\s*6|cat\s*-?\s*5|network|网口|网络|网线/i,
  power: /socket|power\s*point|\b13\s*a\b|outlet|\bs\/?o\b|插座/i,
  lighting: /light(ing)?\s*point|lighting|downlight|ceiling\s*light|灯位|灯具|筒灯|吸顶灯/i,
  switch: /switch|开关/i,
  wiring: /trunking|conduit|wiring|rewir|cabling|线管|线槽|布线|换线/i,
  wardrobe: /wardrobe|closet|衣柜/i,
  kitchenBase: /(bottom|base|lower)\s*(kitchen\s*)?(cabinet|cab)|kitchen\s*(bottom|base|lower)|下柜|地柜/i,
  kitchenWall: /(top|upper|wall|hanging)\s*(kitchen\s*)?(cabinet|cab)|kitchen\s*(top|upper|wall)|吊柜/i,
  shoe: /shoe|鞋柜/i,
  tv: /tv\s*(console|cabinet|feature)|feature\s*wall|电视柜|电视墙/i,
  carpentry: /carpentry|cabinet|bookshelf|book\s*shelf|vanity|storage|柜|书架/i,
  skirting: /skirting|baseboard|踢脚线|腳線|地脚线/i,
  grout: /grout|epoxy\s*joint|美缝|美縫|勾缝|扫口/i,
  wallTile: /wall\s*til(e|ing)|kitchen\s*wall\s*tile|bath(room)?\s*wall\s*tile|墙砖|牆磚|贴墙砖|墙面贴砖|墙面铺砖/i,
  floorTile: /floor\s*til(e|ing)|flooring|homogeneous\s*tile|porcelain\s*tile|ceramic\s*tile|vinyl\s*floor|parquet|wood\s*floor|地砖|地磚|铺砖|鋪磚|木地板|通铺|地面铺贴/i,
  // Stage 2: full-trade categories
  waterproofing: /waterproof(?:ing)?|membrane|flood\s*test|防水|闭水|試水/i,
  painting: /\bpaint(?:ing)?\b|emulsion|nippon|dulux|plaster(?:ing)?|skim\s*coat|putty|乳胶漆|刷漆|油漆|批腻子|腻子|批灰|墙漆/i,
  ceiling: /false\s*ceiling|gypsum|drywall|partition\s*wall|l-?box|cornice|cove\s*ceiling|吊顶|假天花|石膏板|轻钢龙骨/i,
  demolition: /demolit|dismantl|haulage|debris|clearing|disposal|hack(?:ing)?\s*(?:of\s*)?(?:floor|tiles?|kitchen|bath|cabinet|partition)|拆改|拆除|打拆|砸墙|垃圾清运|泥头清运|清运/i,
  plumbing: /plumb(?:ing)?|ppr\s*pipe|water\s*pipe|drain(?:age)?\s*pipe|repip(?:e|ing)|sanitary\s*pip|水路|水管|改水|排水管|排污管|水喉/i,
  heating: /underfloor\s*heat|floor\s*heat|radiant\s*heat|manifold|pex-?a|地暖|采暖盘管|分集水器/i,
  management: /management\s*fee|project\s*management|supervision\s*fee|coordination\s*fee|preliminar(?:y|ies)|管理费|项目管理|统筹费|监理费|工程管理/i,
  addon: /mitre|bevel|pipe\s*box|boxing\s*up|threshold|kerb|wall\s*binder|floor\s*binder|level(?:l)?ing\s*screed|倒角|海棠角|包立管|过门石|门槛石|墙固|地固|基层找平|界面剂/i,
};

/** 铺贴与美缝类别 */
function tilingCat(text: string): RenoCat | null {
  if (RX.power.test(text) || RX.lighting.test(text) || RX.data.test(text) || RX.switch.test(text)) return null;
  if (RX.skirting.test(text)) return "skirting";
  if (RX.grout.test(text)) return "grout";
  if (RX.wallTile.test(text)) return "wall_tiling";
  if (RX.floorTile.test(text)) return "floor_tiling";
  return null;
}

/** 定制柜类别；同一行里提到插座、灯这类电工项时不算柜体 */
function carpentryCat(text: string): RenoCat | null {
  if (RX.power.test(text) || RX.lighting.test(text) || RX.data.test(text) || RX.switch.test(text)) return null;
  if (RX.wardrobe.test(text)) return "wardrobe";
  if (RX.kitchenBase.test(text)) return "kitchen_base";
  if (RX.kitchenWall.test(text)) return "kitchen_wall";
  if (RX.shoe.test(text)) return "shoe_cabinet";
  if (RX.tv.test(text)) return "tv_console";
  if (RX.carpentry.test(text)) return "carpentry";
  return null;
}

/** 行里的长度，换算成英尺：18 ft / 18fr / 18' / 5.5 m / 5.5米 */
export function lengthFt(text: string): number | undefined {
  const ft = text.match(/(\d+(?:\.\d+)?)\s*(?:ft|feet|foot|fr|')(?![a-z²2])/i);
  if (ft) return Number(ft[1]);
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:m|米)(?![a-z²2])/i);
  return m ? Math.round(Number(m[1]) * FT_PER_M * 10) / 10 : undefined;
}

/** 行里的面积，换算成平方英尺：650 sqft / 650 sq ft / 650 sf / 60 m² / 60 sqm / 60平米 */
export function areaSqFt(text: string): { qty: number; wasMetric: boolean } | undefined {
  const sf = text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:sq\.?\s*ft|sqft|sf|ft²|ft2|平方英尺|平方呎|呎²)(?![a-z])/i);
  if (sf) return { qty: Math.round(Number(sf[1].replace(/,/g, "")) * 10) / 10, wasMetric: false };
  const sm = text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:m²|m2|sqm|sq\.?\s*m|平米|平方米|㎡|平)(?![a-z])/i);
  if (sm) return { qty: Math.round(Number(sm[1].replace(/,/g, "")) * FT2_PER_M2 * 10) / 10, wasMetric: true };
  return undefined;
}

export function classify(text: string): RenoCat {
  // Preserve electrical wall-chasing / socket hacking as "other" (backward compatible with reno.test.ts)
  if (/(?:hack(?:ing)?\s+(?:of\s+)?wall\b.*?(?:socket|point|wire|switch|cable)|chas(e|ing)|开槽)/i.test(text)) return "other";
  if (RX.management.test(text)) return "management";
  if (RX.demolition.test(text)) return "demolition";
  if (/\bhack|凿/i.test(text)) return "other";
  if (RX.waterproofing.test(text)) return "waterproofing";
  if (RX.heating.test(text)) return "heating";
  if (RX.plumbing.test(text)) return "plumbing";
  if (RX.addon.test(text)) return "addon";
  if (RX.ceiling.test(text) && !RX.lighting.test(text)) return "ceiling";
  if (RX.painting.test(text)) return "painting";
  const tile = tilingCat(text);
  if (tile) return tile;
  const carp = carpentryCat(text);
  if (carp) return carp;
  if (RX.db.test(text)) return "db";
  if (RX.dedicated.test(text)) return "dedicated";
  if (RX.data.test(text)) return "data_point";
  if (RX.power.test(text)) return "power_point";
  if (RX.lighting.test(text)) return "lighting_point";
  if (RX.switch.test(text)) return "switch";
  if (RX.wiring.test(text)) return "wiring";
  return "other";
}

const num = (s?: string) => (s === undefined ? undefined : Number(s.replace(/,/g, "")));

export function parseRenoText(text: string): { lines: RenoLine[]; statedTotal?: number } {
  const lines: RenoLine[] = [];
  let statedTotal: number | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || !/\d/.test(line)) continue;
    const money = [...line.matchAll(/(?:S?\$|SGD)\s*([\d,]+(?:\.\d+)?)/gi)].map((m) => num(m[1])!);
    if (RX.total.test(line) && !RX.power.test(line)) {
      if (money.length) statedTotal = money[money.length - 1];
      continue;
    }
    const cat = classify(line);
    const qtyM = line.match(/(\d+)\s*(?:nos?\.?|pcs?|pts?|points?|units?|sets?|tubes?|bottles?|个|只|位|套|处|支|组)(?![a-z])/i) ?? line.match(/[x×]\s*(\d+)\b/i) ?? line.match(/\b(\d+)\s*[x×]/i);
    const lot = /\b(1\s*)?lot\b|一项|1\s*项/i.test(line);
    const unitM = line.match(/@\s*(?:S?\$|SGD)?\s*([\d,]+(?:\.\d+)?)/i) ?? line.match(/(?:unit|单价)\s*:?\s*(?:S?\$|SGD)?\s*([\d,]+(?:\.\d+)?)/i);
    const area = TILING_AREA_CATS.includes(cat) || FINISH_AREA_CATS.includes(cat) ? areaSqFt(line) : undefined;
    const ft = CARPENTRY.includes(cat) || cat === "skirting" ? lengthFt(line) : undefined;
    const qty = area?.qty ?? ft ?? (qtyM ? Number(qtyM[1]) : lot ? 1 : undefined);
    let unit = num(unitM?.[1]);
    if (area?.wasMetric && unit !== undefined) {
      unit = Math.round((unit / FT2_PER_M2) * 100) / 100;
    }
    // 金额：「=」后面的数，否则最后一个带货币符号、且不是单价的数
    const eqM = line.match(/=\s*(?:S?\$|SGD)?\s*([\d,]+(?:\.\d+)?)/i);
    let amount = num(eqM?.[1]);
    if (amount === undefined) {
      const rest = money.filter((v) => v !== num(unitM?.[1]));
      if (rest.length) amount = rest[rest.length - 1];
    }
    if (qty === undefined && unit === undefined && amount === undefined) continue;
    lines.push({
      text: line.slice(0, 200),
      cat,
      qty,
      unit,
      amount,
      ...(area !== undefined ? { qtyUnit: "sqft" as const } : ft !== undefined ? { qtyUnit: "ft" as const } : {}),
    });
  }
  return { lines, statedTotal };
}

/** 校验大模型 / 外部给的结构，转成 RenoLine */
export function normaliseLines(raw: unknown): RenoLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 120).flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const o = x as Record<string, unknown>;
    const text = typeof o.text === "string" ? o.text.slice(0, 200) : "";
    if (!text) return [];
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e7 ? v : typeof v === "string" && /^[\d,.]+$/.test(v) ? Number(v.replace(/,/g, "")) : undefined);
    const cat = RENO_CATS.includes(o.category as RenoCat) ? (o.category as RenoCat) : classify(text);
    let qty = n(o.qty);
    let unit = n(o.unit_price ?? o.unit);
    const qu = typeof o.qty_unit === "string" ? o.qty_unit.toLowerCase().trim() : "";
    // 定制柜与踢脚线的长度统一成英尺；按米报的，单价也换成每英尺
    if ((CARPENTRY.includes(cat) || cat === "skirting") && /^(m|metre|meter|米)$/.test(qu) && qty !== undefined) {
      qty = Math.round(qty * FT_PER_M * 10) / 10;
      if (unit !== undefined) unit = Math.round((unit / FT_PER_M) * 100) / 100;
    }
    // 铺贴与油漆/防水/吊顶面积统一成平方英尺；按平米报的，单价也换成每平方英尺
    if ((TILING_AREA_CATS.includes(cat) || FINISH_AREA_CATS.includes(cat)) && /^(m2|m²|sqm|sq\.?\s*m|平米|平方米|㎡)$/.test(qu) && qty !== undefined) {
      qty = Math.round(qty * FT2_PER_M2 * 10) / 10;
      if (unit !== undefined) unit = Math.round((unit / FT2_PER_M2) * 100) / 100;
    }
    const line: RenoLine = { text, cat, qty, unit, amount: n(o.amount) };
    if ((CARPENTRY.includes(cat) || cat === "skirting") && qty !== undefined && (/^(ft|feet|foot|fr|m|metre|meter|米)$/.test(qu) || lengthFt(text) !== undefined)) line.qtyUnit = "ft";
    if ((TILING_AREA_CATS.includes(cat) || FINISH_AREA_CATS.includes(cat)) && qty !== undefined && (/^(sqft|sq\.?\s*ft|sf|ft2|ft²|m2|m²|sqm|sq\.?\s*m|平米|平方米|㎡)$/.test(qu) || areaSqFt(text) !== undefined)) line.qtyUnit = "sqft";
    return [line];
  });
}

// ---------- 核对 ----------
export type RenoIssue = { level: "risk" | "warn" | "info"; code: string; message: I18n; cat?: RenoCat };
export type RenoRow = { cat: RenoCat; quoted: number; planned?: number; diff?: number; amount: number; avgUnit?: number; unit?: "ft" | "sqft"; capacity?: boolean };
export type RenoReview = { rows: RenoRow[]; issues: RenoIssue[]; sum: number; statedTotal?: number; plannedBasis: boolean; currency: string };

export function plannedCounts(plan: ElectricalPlan): Partial<Record<RenoCat, number>> {
  const out: Partial<Record<RenoCat, number>> = {};
  for (const p of plan.points) {
    const cat = DEVICE_CAT[p.device];
    if (cat) out[cat] = (out[cat] ?? 0) + 1;
  }
  if (plan.circuits.length) out.db = 1;
  return out;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const money = (c: string, v: number) => `${c} ${Math.round(v).toLocaleString("en")}`;

const DOOR_W = 0.9;

/** 一个房间每面墙的可用长度（米）：墙长减去这面墙上的门洞 */
function usableWalls(fp: Pick<Floorplan, "doors">, polygon: { x: number; z: number }[]): number[] {
  return polygon.map((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-6) return 0;
    const doors = fp.doors.filter((d) => {
      const t = ((d.x - a.x) * (b.x - a.x) + (d.z - a.z) * (b.z - a.z)) / (len * len);
      const off = Math.abs((d.x - a.x) * (b.z - a.z) - (d.z - a.z) * (b.x - a.x)) / len;
      return t >= -0.01 && t <= 1.01 && off < 0.05;
    }).length;
    return Math.max(0, len - doors * DOOR_W);
  });
}

/**
 * 户型能放下多长的定制柜（英尺）：
 *   衣柜：每间卧室最长的一面可用墙，加起来；
 *   厨房柜：厨房所有墙的可用长度（扣掉门洞）。
 */
export function cabinetCapacityFt(fp: Pick<Floorplan, "rooms" | "doors">): { wardrobe: number; kitchen: number; bedrooms: number } {
  const ft = (m: number) => Math.round(m * FT_PER_M);
  const beds = fp.rooms.filter((r) => r.kind === "bedroom");
  const wardrobe = beds.reduce((s, r) => s + Math.max(0, ...usableWalls(fp, r.polygon)), 0);
  const kitchen = fp.rooms.filter((r) => r.kind === "kitchen").reduce((s, r) => s + usableWalls(fp, r.polygon).reduce((a, b) => a + b, 0), 0);
  return { wardrobe: ft(wardrobe), kitchen: ft(kitchen), bedrooms: beds.length };
}

export function reviewRenoQuote(
  q: Pick<RenoQuote, "lines" | "statedTotal" | "text">,
  plan: ElectricalPlan | null,
  market: string,
  currency: string,
  fp?: Pick<Floorplan, "rooms" | "doors"> | null,
  tiling?: TilingPlan | null,
  mepBom?: MepBom | null,
  ceilingWall?: CeilingWallPlan | null, // Stage 5
): RenoReview {
  const issues: RenoIssue[] = [];
  const planned = plan && plan.points.length ? plannedCounts(plan) : null;
  const cap = fp ? cabinetCapacityFt(fp) : null;
  const fpMetrics = fp && "bounds" in fp ? extractFloorplanMetrics(fp as Floorplan, { ceilingH: plan?.settings.ceilingH }) : null;

  // 逐行算术
  for (const l of q.lines) {
    if (l.qty !== undefined && l.unit !== undefined && l.amount !== undefined && Math.abs(l.qty * l.unit - l.amount) > 1) {
      const calc = r2(l.qty * l.unit);
      issues.push({
        level: "risk", code: "line_math", cat: l.cat,
        message: tr(
          `"${l.text.slice(0, 60)}": ${l.qty} × ${l.unit} = ${calc}, but the line says ${l.amount}.`,
          `「${l.text.slice(0, 60)}」：${l.qty} × ${l.unit} = ${calc}，报价写的是 ${l.amount}。`,
          `「${l.text.slice(0, 60)}」：${l.qty} × ${l.unit} = ${calc}，報價寫嘅係 ${l.amount}。`,
          `「${l.text.slice(0, 60)}」：${l.qty} × ${l.unit} = ${calc} ですが、記載は ${l.amount} です。`,
        ),
      });
    }
  }
  const lineAmount = (l: RenoLine) => l.amount ?? (l.qty !== undefined && l.unit !== undefined ? l.qty * l.unit : 0);
  const sum = r2(q.lines.reduce((s, l) => s + lineAmount(l), 0));
  if (q.statedTotal !== undefined && q.lines.length && Math.abs(q.statedTotal - sum) > 1) {
    issues.push({
      level: "risk", code: "total",
      message: tr(
        `Stated total ${money(currency, q.statedTotal)}, but the lines add up to ${money(currency, sum)} (difference ${money(currency, q.statedTotal - sum)}).`,
        `报价合计 ${money(currency, q.statedTotal)}，逐行相加是 ${money(currency, sum)}，差 ${money(currency, q.statedTotal - sum)}。`,
        `報價合共 ${money(currency, q.statedTotal)}，逐行加埋係 ${money(currency, sum)}，差 ${money(currency, q.statedTotal - sum)}。`,
        `合計 ${money(currency, q.statedTotal)} に対し、明細の合計は ${money(currency, sum)}（差額 ${money(currency, q.statedTotal - sum)}）。`,
      ),
    });
  }

  // 按类别：数量和方案比、单价和参考价比
  const rows: RenoRow[] = [];
  for (const cat of RENO_CATS) {
    const ls = q.lines.filter((l) => l.cat === cat);
    const p = planned?.[cat];
    if (!ls.length && !p) continue;
    const quoted = ls.reduce((s, l) => s + (l.qty ?? (cat === "db" || cat === "wiring" || cat === "other" || cat === "demolition" || cat === "plumbing" || cat === "heating" || cat === "management" || cat === "addon" ? 1 : 0)), 0);
    const amount = r2(ls.reduce((s, l) => s + lineAmount(l), 0));
    const counted = ls.filter((l) => l.qty);
    const avgUnit = counted.length ? r2(counted.reduce((s, l) => s + lineAmount(l), 0) / counted.reduce((s, l) => s + (l.qty ?? 0), 0)) : undefined;
    const row: RenoRow = { cat, quoted, amount, avgUnit };
    if (CARPENTRY.includes(cat)) {
      row.unit = "ft";
      const limit = cat === "wardrobe" ? cap?.wardrobe : cat === "kitchen_base" || cat === "kitchen_wall" ? cap?.kitchen : undefined;
      if (limit !== undefined) {
        row.planned = limit;
        row.capacity = true;
        row.diff = r2(quoted - limit);
        const name = CAT_LABEL[cat];
        const where = cat === "wardrobe"
          ? tr(`the longest free wall of each of your ${cap!.bedrooms} bedrooms adds up to about ${limit} ft`, `你家 ${cap!.bedrooms} 间卧室各取最长的一面可用墙，加起来约 ${limit} 英尺`, `你屋企 ${cap!.bedrooms} 間睡房各揀最長嗰幅可用牆，加埋約 ${limit} 呎`, `${cap!.bedrooms} 寝室それぞれの最も長い壁の合計は約 ${limit} ft`)
          : tr(`the kitchen's free walls (doorways excluded) total about ${limit} ft`, `厨房扣掉门洞后的可用墙长约 ${limit} 英尺`, `廚房扣咗門口之後可用牆長約 ${limit} 呎`, `キッチンの使える壁（出入口を除く）は約 ${limit} ft`);
        if (quoted > limit + 1) {
          const extra = avgUnit ? (quoted - limit) * avgUnit : undefined;
          issues.push({
            level: "warn", code: "over_wall", cat,
            message: tr(
              `${name.en}: quoted ${quoted} ft, but ${where.en}. Ask for a drawing showing where each run goes${extra ? ` (the excess is about ${money(currency, extra)})` : ""}.`,
              `${name["zh-Hans"]}：报了 ${quoted} 英尺，但${where["zh-Hans"]}。请装修公司给出每段柜子的位置图${extra ? `（超出部分约 ${money(currency, extra)}）` : ""}。`,
              `${name["zh-Hant"]}：報咗 ${quoted} 呎，但${where["zh-Hant"]}。叫裝修公司畫出每段櫃喺邊${extra ? `（超出部分約 ${money(currency, extra)}）` : ""}。`,
              `${name.ja}：見積 ${quoted} ft ですが、${where.ja}。各区間の位置がわかる図面を依頼してください${extra ? `（超過分は約 ${money(currency, extra)}）` : ""}。`,
            ),
          });
        }
      }
    } else if (TILING_CATS.includes(cat)) {
      const name = CAT_LABEL[cat];
      if (TILING_AREA_CATS.includes(cat)) {
        row.unit = "sqft";
        const netM2 = cat === "floor_tiling" ? tiling?.bom.totalFloorAreaM2 : tiling?.bom.totalWallAreaM2;
        const buyM2 = cat === "floor_tiling" ? tiling?.bom.totalFloorBuyAreaM2 : tiling?.bom.totalWallBuyAreaM2;
        if (tiling && netM2 !== undefined && buyM2 !== undefined && netM2 > 0) {
          const netSqFt = Math.round(netM2 * FT2_PER_M2);
          const buySqFt = Math.round(buyM2 * FT2_PER_M2);
          row.planned = buySqFt;
          row.diff = r2(quoted - buySqFt);
          if (quoted > buySqFt * 1.15 + 15) {
            const extra = avgUnit ? (quoted - buySqFt) * avgUnit : undefined;
            issues.push({
              level: "warn", code: "over_area", cat,
              message: tr(
                `${name.en}: quoted ${quoted} sq ft, while the plan calculates ~${netSqFt} sq ft net (~${buySqFt} sq ft incl. wastage). Ask for the room-by-room area breakdown${extra ? ` (difference about ${money(currency, extra)})` : ""}.`,
                `${name["zh-Hans"]}：报了 ${quoted} 平方英尺，按户型铺贴算净面积约 ${netSqFt} 平方英尺（含损耗约 ${buySqFt} 平方英尺）。请核对各房间实测面积明细${extra ? `（差额约 ${money(currency, extra)}）` : ""}。`,
                `${name["zh-Hant"]}：報咗 ${quoted} 平方呎，按戶型鋪貼計淨面積約 ${netSqFt} 平方呎（含損耗約 ${buySqFt} 平方呎）。請核對各房間面積明細${extra ? `（差額約 ${money(currency, extra)}）` : ""}。`,
                `${name.ja}：見積 ${quoted} sq ft に対し、間取り計算は正味約 ${netSqFt} sq ft（ロス込み約 ${buySqFt} sq ft）。部屋別の面積内訳を確認してください${extra ? `（差額約 ${money(currency, extra)}）` : ""}。`,
              ),
            });
          } else if (quoted > 0 && quoted < netSqFt * 0.92) {
            issues.push({
              level: "info", code: "under_area", cat,
              message: tr(
                `${name.en}: quoted ${quoted} sq ft, below the net tiled area (~${netSqFt} sq ft). Confirm whether wastage allowance or some rooms are excluded.`,
                `${name["zh-Hans"]}：报了 ${quoted} 平方英尺，低于按户型算出的净铺贴面积（约 ${netSqFt} 平方英尺）。确认是否未含损耗或漏算部分房间，避免施工增项。`,
                `${name["zh-Hant"]}：報咗 ${quoted} 平方呎，低於戶型淨鋪貼面積（約 ${netSqFt} 平方呎）。確認係咪未計損耗或者漏計部分房間。`,
                `${name.ja}：見積 ${quoted} sq ft は正味面積（約 ${netSqFt} sq ft）を下回っています。ロス分や対象部屋の漏れがないか確認してください。`,
              ),
            });
          }
        }
      } else if (cat === "skirting") {
        row.unit = "ft";
        if (tiling && tiling.bom.skirtingLengthM > 0) {
          const plannedFt = Math.round(tiling.bom.skirtingLengthM * FT_PER_M);
          row.planned = plannedFt;
          row.diff = r2(quoted - plannedFt);
          if (quoted > plannedFt * 1.2 + 5) {
            const extra = avgUnit ? (quoted - plannedFt) * avgUnit : undefined;
            issues.push({
              level: "warn", code: "over_skirting", cat,
              message: tr(
                `${name.en}: quoted ${quoted} ft, while the perimeter excluding doorways is about ${plannedFt} ft. Ask which walls are included${extra ? ` (excess ~${money(currency, extra)})` : ""}.`,
                `${name["zh-Hans"]}：报了 ${quoted} 英尺，按户型扣掉门洞后的踢脚线总长约 ${plannedFt} 英尺。请核对计入哪些墙面${extra ? `（超出约 ${money(currency, extra)}）` : ""}。`,
                `${name["zh-Hant"]}：報咗 ${quoted} 呎，按戶型扣門洞後腳線總長約 ${plannedFt} 呎。請核對計咗邊啲牆${extra ? `（超出約 ${money(currency, extra)}）` : ""}。`,
                `${name.ja}：見積 ${quoted} ft に対し、出入口を除いた巾木延長は約 ${plannedFt} ft です。対象壁面を確認してください${extra ? `（超過約 ${money(currency, extra)}）` : ""}。`,
              ),
            });
          }
        }
      } else if (cat === "grout" && tiling && tiling.bom.totalGroutTubes > 0) {
        row.planned = tiling.bom.totalGroutTubes;
        row.diff = r2(quoted - tiling.bom.totalGroutTubes);
        if (quoted > tiling.bom.totalGroutTubes * 1.4 + 3) {
          issues.push({
            level: "warn", code: "over_grout", cat,
            message: tr(
              `${name.en}: quoted ${quoted} tubes, while calculated joint length (${tiling.bom.totalGroutLengthM} m) needs about ${tiling.bom.totalGroutTubes} tubes.`,
              `${name["zh-Hans"]}：报了 ${quoted} 支，按砖缝总长（${tiling.bom.totalGroutLengthM} m）估算约需 ${tiling.bom.totalGroutTubes} 支。`,
              `${name["zh-Hant"]}：報咗 ${quoted} 支，按磚縫總長（${tiling.bom.totalGroutLengthM} m）估算約需 ${tiling.bom.totalGroutTubes} 支。`,
              `${name.ja}：見積 ${quoted} 本に対し、目地総延長（${tiling.bom.totalGroutLengthM} m）からの目安は約 ${tiling.bom.totalGroutTubes} 本です。`,
            ),
          });
        }
      }
    } else if (FINISH_AREA_CATS.includes(cat)) {
      const hasArea = ls.some((l) => l.qtyUnit === "sqft");
      if (hasArea) {
        row.unit = "sqft";
        const name = CAT_LABEL[cat];
        let refM2: number | undefined;
        if (cat === "ceiling" && ceilingWall && ceilingWall.bom.gypsumAreaM2 > 0) { // Stage 5
          refM2 = ceilingWall.bom.gypsumAreaM2;
        } else if (fpMetrics) {
          if (cat === "waterproofing") refM2 = fpMetrics.totalWaterproofAreaM2;
          else if (cat === "painting") {
            const dry = fpMetrics.rooms.filter((rm) => rm.kind !== "bathroom" && rm.kind !== "balcony");
            refM2 = dry.reduce((s, rm) => s + rm.netWallAreaM2 + rm.ceilingAreaM2, 0);
          } else if (cat === "ceiling") refM2 = fpMetrics.totalCeilingAreaM2;
        }
        if (refM2 !== undefined && refM2 > 0) {
          const refSqFt = Math.round(refM2 * FT2_PER_M2);
          row.planned = refSqFt;
          row.diff = r2(quoted - refSqFt);
          if (quoted > refSqFt * 1.2 + 20) {
            const extra = avgUnit ? (quoted - refSqFt) * avgUnit : undefined;
            issues.push({
              level: "warn", code: "over_finish_area", cat,
              message: tr(
                `${name.en}: quoted ${quoted} sq ft, while the floor plan estimates about ${refSqFt} sq ft (openings deducted). Ask for room-by-room dimensions${extra ? ` (excess ~${money(currency, extra)})` : ""}.`,
                `${name["zh-Hans"]}：报了 ${quoted} 平方英尺，按户型扣门窗估算约 ${refSqFt} 平方英尺。请核对各房间实测面积${extra ? `（超出约 ${money(currency, extra)}）` : ""}。`,
                `${name["zh-Hant"]}：報咗 ${quoted} 平方呎，按戶型扣門窗估算約 ${refSqFt} 平方呎。請核對房間面積明細${extra ? `（超出約 ${money(currency, extra)}）` : ""}。`,
                `${name.ja}：見積 ${quoted} sq ft に対し、間取り計算（開口控除後）は約 ${refSqFt} sq ft です。部屋別内訳を確認してください${extra ? `（超過約 ${money(currency, extra)}）` : ""}。`,
              ),
            });
          }
        }
      }
    } else if (planned && !NON_ELEC_CATS.has(cat) && cat !== "wiring") {
      row.planned = p ?? 0;
      row.diff = quoted - row.planned;
      const tol = Math.max(2, Math.ceil(row.planned * 0.25));
      const name = CAT_LABEL[cat];
      if (cat !== "db" && row.diff > tol) {
        const extra = avgUnit ? row.diff * avgUnit : undefined;
        issues.push({
          level: "warn", code: "over", cat,
          message: tr(
            `${name.en}: quoted ${quoted}, your furniture layout needs about ${row.planned}. Ask what the extra ${row.diff} are for${extra ? ` (about ${money(currency, extra)})` : ""}.`,
            `${name["zh-Hans"]}：报了 ${quoted} 个，按你的家具布局约需 ${row.planned} 个。问清楚多出的 ${row.diff} 个装在哪里${extra ? `（约 ${money(currency, extra)}）` : ""}。`,
            `${name["zh-Hant"]}：報咗 ${quoted} 個，按你嘅傢俬佈局約需 ${row.planned} 個。問清楚多出嘅 ${row.diff} 個裝喺邊${extra ? `（約 ${money(currency, extra)}）` : ""}。`,
            `${name.ja}：見積 ${quoted}、家具配置からの目安は約 ${row.planned}。追加の ${row.diff} の設置場所を確認してください${extra ? `（約 ${money(currency, extra)}）` : ""}。`,
          ),
        });
      } else if (cat !== "db" && row.diff < -tol) {
        issues.push({
          level: "info", code: "under", cat,
          message: tr(
            `${name.en}: quoted ${quoted}, the layout suggests about ${row.planned}. Check whether some are missing or charged elsewhere.`,
            `${name["zh-Hans"]}：报了 ${quoted} 个，按布局约需 ${row.planned} 个。确认是不是漏项，或者算在别的项目里，避免施工时加价。`,
            `${name["zh-Hant"]}：報咗 ${quoted} 個，按佈局約需 ${row.planned} 個。確認係咪漏咗，定係計咗喺第二項，避免開工先加價。`,
            `${name.ja}：見積 ${quoted}、配置からの目安は約 ${row.planned}。漏れや別項目での計上がないか確認してください。`,
          ),
        });
      }
    }
    const range = market === "SG" ? SG_UNIT_RANGE[cat] : undefined;
    if (range && avgUnit !== undefined && avgUnit > range[1] * 1.15) {
      const name = CAT_LABEL[cat];
      issues.push({
        level: "warn", code: "unit_high", cat,
        message: TILING_AREA_CATS.includes(cat) || FINISH_AREA_CATS.includes(cat)
          ? tr(
              `${name.en}: about ${money(currency, avgUnit)} per sq ft, above the usual ${range[0]}–${range[1]} (sample range). Ask whether main materials, prep/levelling and labour are all included.`,
              `${name["zh-Hans"]}：每平方英尺约 ${money(currency, avgUnit)}，高于常见的 ${range[0]}–${range[1]}（示意区间）。问清楚是否含主材、基层处理、找平及人工。`,
              `${name["zh-Hant"]}：每平方呎約 ${money(currency, avgUnit)}，高過常見嘅 ${range[0]}–${range[1]}（示意區間）。問清楚包唔包主材、基層處理同人工。`,
              `${name.ja}：1 sq ft あたり約 ${money(currency, avgUnit)}。一般的な ${range[0]}〜${range[1]}（目安）より高めです。材料・下地処理・施工費が含まれるか確認してください。`,
            )
          : CARPENTRY.includes(cat) || cat === "skirting"
          ? tr(
              `${name.en}: about ${money(currency, avgUnit)} per foot, above the usual ${range[0]}–${range[1]} (sample range). Ask about board, laminate, hinges and whether the interior fittings are included.`,
              `${name["zh-Hans"]}：每英尺约 ${money(currency, avgUnit)}，高于常见的 ${range[0]}–${range[1]}（示意区间）。问清楚板材、饰面、五金和内部配件是否包含。`,
              `${name["zh-Hant"]}：每呎約 ${money(currency, avgUnit)}，高過常見嘅 ${range[0]}–${range[1]}（示意區間）。問清楚板材、飾面、五金同內部配件包唔包。`,
              `${name.ja}：1 ft あたり約 ${money(currency, avgUnit)}。一般的な ${range[0]}〜${range[1]}（目安）より高めです。板材・化粧材・金物・内部パーツが含まれるか確認してください。`,
            )
          : tr(
              `${name.en}: about ${money(currency, avgUnit)} each, above the usual ${range[0]}–${range[1]} (sample range). Ask what is included (brand, cable size, chasing).`,
              `${name["zh-Hans"]}：每个约 ${money(currency, avgUnit)}，高于常见的 ${range[0]}–${range[1]}（示意区间）。问清楚包含什么（品牌、线径、开槽）。`,
              `${name["zh-Hant"]}：每個約 ${money(currency, avgUnit)}，高過常見嘅 ${range[0]}–${range[1]}（示意區間）。問清楚包咩（牌子、線徑、開坑）。`,
              `${name.ja}：1 か所あたり約 ${money(currency, avgUnit)}。一般的な ${range[0]}〜${range[1]}（目安）より高めです。内容（メーカー・電線サイズ・はつり）を確認してください。`,
            ),
      });
    }
    rows.push(row);
  }

  const base = rows.find((r) => r.cat === "kitchen_base")?.quoted ?? 0;
  const wall = rows.find((r) => r.cat === "kitchen_wall")?.quoted ?? 0;
  if (base > 0 && wall > base + 1)
    issues.push({
      level: "info", code: "wall_over_base", cat: "kitchen_wall",
      message: tr(
        `Wall cabinets (${wall} ft) are longer than base cabinets (${base} ft). Usually they are the same or shorter (no wall cabinets over the hob hood or window) — check the measurement.`,
        `吊柜（${wall} 英尺）比下柜（${base} 英尺）还长。一般吊柜和下柜一样长或更短（油烟机、窗户上方不装），核对一下尺寸。`,
        `吊櫃（${wall} 呎）比地櫃（${base} 呎）仲長。一般吊櫃同地櫃一樣長或者更短（抽油煙機、窗上面唔裝），核對下尺寸。`,
        `吊戸棚（${wall} ft）が下台（${base} ft）より長くなっています。通常は同じか短め（レンジフードや窓の上には付けない）です。寸法を確認してください。`,
      ),
    });

  // 当地规则（新加坡）
  const text = `${q.text}\n${q.lines.map((l) => l.text).join("\n")}`;
  if (market === "SG") {
    if (/shelter|防空/i.test(text) && /hack|drill|chas|hole|凿|开槽|打孔|钻/i.test(text))
      issues.push({
        level: "risk", code: "shelter",
        message: tr(
          "The quote mentions drilling or hacking in the household shelter. Shelter walls, floor and ceiling must not be hacked or drilled — remove this item.",
          "报价提到在防空房钻孔或开槽。防空房的墙、地板和天花板不能凿、不能钻，这项要删掉。",
          "報價提到喺防空房鑽窿或者開坑。防空房嘅牆、地台同天花唔可以鑿、唔可以鑽，呢項要刪走。",
          "見積にシェルター内の穴あけ・はつりがあります。シェルターの壁・床・天井は加工できません。この項目は削除してください。",
        ),
      });
    else if (/hack|hacking|chas(e|ing)|凿墙|开槽/i.test(text))
      issues.push({
        level: "info", code: "hacking",
        message: tr(
          "Hacking or chasing walls in an HDB flat needs a permit; ask the contractor to apply and to show which walls.",
          "组屋凿墙、开槽需要申请许可，请装修公司代办，并说明是哪几面墙。",
          "組屋鑿牆、開坑要申請許可，叫裝修公司代辦，同埋講清楚係邊幾幅牆。",
          "HDB で壁のはつりには許可が必要です。業者に申請と対象の壁の説明を依頼してください。",
        ),
      });
    if (q.lines.some((l) => !NON_ELEC_CATS.has(l.cat)) && !/\bLEW\b|licen[sc]ed\s+electric|持牌电工/i.test(text))
      issues.push({
        level: "info", code: "lew",
        message: tr(
          "Electrical work must be done by a Licensed Electrical Worker (LEW). Ask for the LEW's name and the certificate after the job.",
          "电工活必须由持牌电工（LEW）施工。问清楚电工是谁，完工后要拿到证书。",
          "電工嘢一定要由持牌電工（LEW）做。問清楚邊個做，完工之後要攞到證書。",
          "電気工事は有資格の電気工事士（LEW）が行う必要があります。担当者名と完了後の証明書を確認してください。",
        ),
      });
  }
  if (!planned && q.lines.some((l) => !NON_ELEC_CATS.has(l.cat)))
    issues.push({
      level: "info", code: "no_plan",
      message: tr(
        "Place furniture first: point counts are compared with the electrical plan worked out from your layout.",
        "先摆好家具：点位数量要和按家具布局算出的电路方案比。",
        "先擺好傢俬：點位數量要同按傢俬佈局計出嚟嘅電路方案比。",
        "先に家具を配置してください。器具数は配置から求めた電気プランと比較します。",
      ),
    });

  // ---------- Stage 2: Full-trade audit flags (management fee cap, vague/provisional traps, hidden add-ons & missing items, MEP BOM cross-check) ----------
  const mgmtRow = rows.find((r) => r.cat === "management");
  const baseSum = Math.max(0, sum - (mgmtRow?.amount ?? 0));
  if (mgmtRow && baseSum > 0) {
    const pct = Math.round((mgmtRow.amount / baseSum) * 1000) / 10;
    if (pct > 15) {
      issues.push({
        level: "risk", code: "mgmt_fee_high", cat: "management",
        message: tr(
          `Management / supervision fee is ${pct}% of direct works (${money(currency, mgmtRow.amount)}). Typical range is 5–10% — ask what site supervision and permits are covered.`,
          `管理费/统筹费占直接工程款 ${pct}%（${money(currency, mgmtRow.amount)}），明显偏高（常见 5–10%）。请核实包含哪些巡检与报建服务。`,
          `管理費佔直接工程款 ${pct}%（${money(currency, mgmtRow.amount)}），明顯偏高（常見 5–10%）。請核實服務內容。`,
          `管理・諸経費が直接工事費の ${pct}%（${money(currency, mgmtRow.amount)}）と高めです（一般的な目安 5〜10%）。内訳を確認してください。`,
        ),
      });
    } else if (pct > 10) {
      issues.push({
        level: "warn", code: "mgmt_fee_warn", cat: "management",
        message: tr(
          `Management fee is ${pct}% of direct works (above the usual 5–10% range). Confirm whether haulage, site protection and permits are already included.`,
          `管理费占直接工程款 ${pct}%（高于常见 5–10% 区间），确认是否已含成品保护、报建和现场统筹，避免重复收费。`,
          `管理費佔直接工程款 ${pct}%（高於常見 5–10%），確認係咪已包成品保護同報建。`,
          `管理費が ${pct}%（一般的な目安 5〜10% 超）です。養生や申請費が含まれるか確認してください。`,
        ),
      });
    }
  }

  // Vague "actual site measurement / provisional / unit-only" add-on trap
  const vagueLines = q.lines.filter((l) => /actual\s*(?:site\s*)?measur|as\s*per\s*site|provisional|\btbc\b|按实结算|按实际|待定|另计/i.test(l.text));
  if (vagueLines.length) {
    issues.push({
      level: "warn", code: "vague_provisional",
      message: tr(
        `${vagueLines.length} line(s) are marked provisional / "actual site measurement" (e.g. "${vagueLines[0].text.slice(0, 50)}"). Ask for a capped quantity or fixed lump sum before signing to avoid variation shocks.`,
        `有 ${vagueLines.length} 项写着「按实结算 / 待定 / 另计」（如「${vagueLines[0].text.slice(0, 50)}」）。签约前请给出估算工程量及封顶上限，防止后期巨额增项。`,
        `有 ${vagueLines.length} 項寫「按實結算／待定」（如「${vagueLines[0].text.slice(0, 50)}」）。簽約前請要求封頂上限，避免後期大額增項。`,
        `${vagueLines.length} 項目が「実数精算・別途・仮金額」となっています（例：「${vagueLines[0].text.slice(0, 50)}」）。契約前に概算数量と上限を確認してください。`,
      ),
    });
  }

  // Missing-item checks for multi-trade quotes
  const hasTiling = q.lines.some((l) => l.cat === "floor_tiling" || l.cat === "wall_tiling");
  const hasWaterproof = q.lines.some((l) => l.cat === "waterproofing") || /waterproof|防水/i.test(text);
  const hasDemo = q.lines.some((l) => l.cat === "demolition");
  if (hasTiling && !hasWaterproof && /bath|toilet|kitchen|wet|厨|卫|浴/i.test(text)) {
    issues.push({
      level: "warn", code: "missing_waterproofing", cat: "waterproofing",
      message: tr(
        "Wet-zone tiling is quoted, but waterproofing (1.8 m shower wall + 24–48h flood test) is not explicitly itemised. Confirm it is included in writing.",
        "报价包含厨卫贴砖，但未单列「防水涂刷（淋浴墙 1.8m）与 24–48h 闭水试验」。请书面确认是否包含，防止漏项或漏水返工。",
        "報價有廚衛貼磚，但未列明「防水（淋浴牆 1.8m）與試水」。請書面確認避免漏項。",
        "水回りタイルが含まれていますが、防水工事（浴室1.8m立上げ・湛水試験）の記載がありません。含まれるか書面で確認してください。",
      ),
    });
  }
  if (hasTiling && !/mitre|bevel|threshold|kerb|pipe\s*box|倒角|海棠角|过门石|包立管|找平/i.test(text)) {
    issues.push({
      level: "info", code: "tiling_addons_check", cat: "addon",
      message: tr(
        "Check whether tiling ancillaries — 45° mitred corners, stone thresholds, pipe boxing, and base screed levelling — are included or billed as extras.",
        "核对贴砖高频增项：阳角 45° 倒角/海棠角、过门石、包立管、薄贴瓷砖胶与地面找平是否含在单价内，避免开工后逐项加钱。",
        "核對貼磚常見增項：海棠角／倒角、門檻石、包喉管、瓷磚膠同地面找平包唔包。",
        "タイル関連の付帯項目（留め加工・見切り材・配管囲い・下地調整）が含まれるか別途か確認してください。",
      ),
    });
  }
  if (hasDemo && !/haulage|debris|disposal|clear(?:ing)?|清运|垃圾|泥头/i.test(text)) {
    issues.push({
      level: "warn", code: "missing_haulage", cat: "demolition",
      message: tr(
        "Demolition is listed without mentioning debris haulage / disposal. Confirm rubble bagging, lift protection, and skip disposal are included.",
        "报价含拆改/打拆，但未写明「建筑垃圾装袋清运与电梯成品保护」。问清楚是否另收清运费和上楼搬运费。",
        "報價有清拆但未寫明「泥頭清運同保護」。問清楚會唔會另收清運費。",
        "解体工事の記載がありますが、廃材搬出・処分費・養生費の記載がありません。別途請求にならないか確認してください。",
      ),
    });
  }
  if (/墙固|地固|wall\s*binder|floor\s*binder/i.test(text)) {
    issues.push({
      level: "info", code: "binder_check", cat: "addon",
      message: tr(
        "Wall/floor binder (interface primer) is listed separately — check its unit rate and confirm it is only applied on dusty/chalky substrates, not as a bundled upsell.",
        "报价单列了「墙固/地固」：正常仅用于基层起砂封固，核对单价是否虚高或与乳胶漆底漆重复计费。",
        "報價單列咗牆固／地固：核對單價有冇偏高或同底漆重複收費。",
        "シーラー／バインダーが別計上されています。下地状態に必要か、塗装下塗りと重複していないか確認してください。",
      ),
    });
  }

  // Optional MEP BOM cross-check for plumbing & heating
  if (mepBom) {
    const plumbRow = rows.find((r) => r.cat === "plumbing");
    const [plLow, plHigh] = mepBom.subtotals.plumbing;
    if (plumbRow && plHigh > 0 && plumbRow.amount > plHigh * 1.35) {
      issues.push({
        level: "warn", code: "mep_plumbing_high", cat: "plumbing",
        message: tr(
          `Plumbing quoted at ${money(currency, plumbRow.amount)}, above the calculated MEP BOM sample range (${money(currency, plLow)}–${money(currency, plHigh)}). Ask for pipe lengths, PPR brand, and sanitary fixture breakdown.`,
          `水路报价 ${money(currency, plumbRow.amount)}，高于按户型算出的 MEP 清单示意区间（${money(currency, plLow)}–${money(currency, plHigh)}）。请核对冷热管米数、PPR 品牌及是否含洁具安装。`,
          `水路報價 ${money(currency, plumbRow.amount)}，高過按戶型計出嘅 MEP 清單區間（${money(currency, plLow)}–${money(currency, plHigh)}）。請核對喉管米數同品牌。`,
          `給排水見積 ${money(currency, plumbRow.amount)} は設備BOM目安（${money(currency, plLow)}〜${money(currency, plHigh)}）より高めです。配管延長と器具内訳を確認してください。`,
        ),
      });
    }
    const heatRow = rows.find((r) => r.cat === "heating");
    const [htLow, htHigh] = mepBom.subtotals.heating;
    if (heatRow && htHigh > 0 && heatRow.amount > htHigh * 1.35) {
      issues.push({
        level: "warn", code: "mep_heating_high", cat: "heating",
        message: tr(
          `Underfloor heating quoted at ${money(currency, heatRow.amount)}, above the calculated heating BOM range (${money(currency, htLow)}–${money(currency, htHigh)}). Check whether boiler/heat pump is bundled.`,
          `地暖报价 ${money(currency, heatRow.amount)}，高于按户型盘管算出的示意区间（${money(currency, htLow)}–${money(currency, htHigh)}）。确认是否打包了壁挂炉/热泵主机或分室温控。`,
          `地暖報價 ${money(currency, heatRow.amount)}，高過盤管清單區間（${money(currency, htLow)}–${money(currency, htHigh)}）。確認係咪包埋主機。`,
          `床暖房見積 ${money(currency, heatRow.amount)} は積算目安（${money(currency, htLow)}〜${money(currency, htHigh)}）より高めです。熱源機込みか確認してください。`,
        ),
      });
    }
  }

  // Stage 5: Optional Ceiling & Feature Wall carpentry BOM cross-check
  if (ceilingWall) {
    const ceilRow = rows.find((r) => r.cat === "ceiling");
    const [cwCeilLow, cwCeilHigh] = ceilingWall.bom.ceilingLocalRange;
    if (ceilRow && cwCeilHigh > 0 && ceilRow.amount > cwCeilHigh * 1.35) {
      issues.push({
        level: "warn", code: "cw_ceiling_high", cat: "ceiling",
        message: tr(
          `Drywall & false ceiling quoted at ${money(currency, ceilRow.amount)}, above the designed ceiling BOM range (${money(currency, cwCeilLow)}–${money(currency, cwCeilHigh)} for ${ceilingWall.bom.gypsumBoards} sheets & ${ceilingWall.bom.lightSteelKeelM} m keel). Ask for room-by-room drop & LED breakdown.`,
          `吊顶/石膏板报价 ${money(currency, ceilRow.amount)}，高于按当前吊顶方案算出的木工清单区间（${money(currency, cwCeilLow)}–${money(currency, cwCeilHigh)}，含石膏板 ${ceilingWall.bom.gypsumBoards} 张、轻钢龙骨 ${ceilingWall.bom.lightSteelKeelM} 米）。请核对各房吊顶展开面积与灯带明细。`,
          `假天花／石膏板報價 ${money(currency, ceilRow.amount)}，高過按吊頂方案計出嘅清單區間（${money(currency, cwCeilLow)}–${money(currency, cwCeilHigh)}）。請核對展開面積與燈帶明細。`,
          `吊り天井見積 ${money(currency, ceilRow.amount)} は天井BOM目安（${money(currency, cwCeilLow)}〜${money(currency, cwCeilHigh)}、石膏ボード ${ceilingWall.bom.gypsumBoards} 枚）より高めです。部屋別内訳を確認してください。`,
        ),
      });
    }
    if (ceilRow && ceilingWall.bom.ledStripM > 0 && !/led|cove|strip|driver|transformer|灯带|燈帶|变压器/i.test(text)) {
      issues.push({
        level: "info", code: "cw_cove_led_check", cat: "ceiling",
        message: tr(
          `Your ceiling plan includes ${ceilingWall.bom.ledStripM} m of recessed LED cove (${ceilingWall.bom.ledDrivers} driver(s)), which is not explicitly listed in the quote — confirm whether aluminium channels, COB strips, and drivers are included.`,
          `当前吊顶方案含 ${ceilingWall.bom.ledStripM} 米暗藏灯带（配 ${ceilingWall.bom.ledDrivers} 台变压器），报价未写明，请确认铝槽、灯带与变压器是否另计。`,
          `目前吊頂方案含 ${ceilingWall.bom.ledStripM} 米暗藏燈帶（配 ${ceilingWall.bom.ledDrivers} 部火牛），報價未寫明，請確認是否另計。`,
          `天井プランに間接照明LED（${ceilingWall.bom.ledStripM} m・ドライバ ${ceilingWall.bom.ledDrivers} 台）がありますが、見積に明記がありません。別途費用にならないか確認してください。`,
        ),
      });
    }
    const tvRow = rows.find((r) => r.cat === "tv_console");
    const [cwFwLow, cwFwHigh] = ceilingWall.bom.featureWallLocalRange;
    if (tvRow && ceilingWall.featureWalls.length > 0) {
      const plannedFwFt = Math.round(ceilingWall.featureWalls.reduce((s, fw) => s + fw.lenM, 0) * FT_PER_M);
      if (tvRow.planned === undefined && plannedFwFt > 0) {
        tvRow.planned = plannedFwFt;
        tvRow.diff = r2(tvRow.quoted - plannedFwFt);
      }
      if (cwFwHigh > 0 && tvRow.amount > cwFwHigh * 1.35) {
        issues.push({
          level: "warn", code: "cw_feature_wall_high", cat: "tv_console",
          message: tr(
            `Feature wall / TV console quoted at ${money(currency, tvRow.amount)}, above the designed feature-wall BOM range (${money(currency, cwFwLow)}–${money(currency, cwFwHigh)}). Confirm sintered stone thickness, wood slat material, and steel bracket specs.`,
            `背景墙/电视柜报价 ${money(currency, tvRow.amount)}，高于当前背景墙造型清单区间（${money(currency, cwFwLow)}–${money(currency, cwFwHigh)}）。请核对岩板厚度、格栅材质及悬浮钢架规格。`,
            `背景牆／電視櫃報價 ${money(currency, tvRow.amount)}，高過背景牆清單區間（${money(currency, cwFwLow)}–${money(currency, cwFwHigh)}）。請核對岩板與木格柵規格。`,
            `アクセントウォール・TVボード見積 ${money(currency, tvRow.amount)} は設計BOM目安（${money(currency, cwFwLow)}〜${money(currency, cwFwHigh)}）より高めです。石材・ルーバー仕様を確認してください。`,
          ),
        });
      }
    }
  }

  const order = { risk: 0, warn: 1, info: 2 } as const;
  issues.sort((a, b) => order[a.level] - order[b.level]);
  return { rows, issues, sum, statedTotal: q.statedTotal, plannedBasis: !!planned, currency };
}

/** Stage 2: 全工种扩展示例报价（含防水、油漆、吊顶、拆改、管理费与按实结算陷阱） */
export const SAMPLE_FULL_TRADE_QUOTE = `Full-Trade Renovation Quotation — Q-2027-205
1. Demolition of kitchen & bathroom partition walls 1 lot = $1,800
2. Floor tiling living & kitchen 680 sqft @ $15 = $10,200
3. Bathroom wall tiling 260 sqft @ $16 = $4,160
4. Whole-house interior painting & skim coat 3,600 sqft @ $4 = $14,400
5. False ceiling & gypsum L-box 1,100 sqft @ $12 = $13,200
6. Plumbing cold & hot PPR repiping (actual site measurement) 1 lot = $4,800
7. Wall binder & floor binder application 1 lot = $1,200
8. Project management & supervision fee 1 lot = $8,500
Total: $58,260`;

/** 定制柜部分的示例（和电工示例合起来用） */
export const SAMPLE_CARPENTRY_QUOTE = `Carpentry works
10. Full height wardrobe (master, bedroom 2, bedroom 3)  48 ft @ $230 = $11,040
11. Kitchen bottom cabinet with quartz top  16 ft @ $160 = $2,560
12. Kitchen top cabinet  18 ft @ $140 = $2,520
13. Shoe cabinet  5 ft @ $200 = $1,000
14. TV console with feature wall  8 ft @ $380 = $3,040`;

export const SAMPLE_RENO_QUOTE = `ABC Renovation Pte Ltd — Quotation Q-2027-118
Electrical works (by LEW)
1. Supply & install 13A twin switched socket outlet  32 nos @ $85 = $2,720
2. Lighting point incl. wiring  14 nos @ $55 = $770
3. 1-gang / 2-gang switch  12 nos @ $30 = $360
4. Data point Cat6  6 nos @ $120 = $720
5. Aircon isolator 20A power point  3 nos @ $180 = $540
6. Water heater point  1 no @ $160 = $160
7. DB box replacement with RCCB  1 lot = $780
8. Surface trunking  1 lot = $450
9. Hacking of wall in household shelter for new socket  1 lot = $300
Total: $7,100`;

