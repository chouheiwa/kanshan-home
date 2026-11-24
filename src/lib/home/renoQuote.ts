// 本地装修公司（新加坡 ID）报价核对：
//   电工项目：用电路设计按家具算出的点位数逐类核对；
//   定制柜（按英尺计价）：用户型算出的可用墙长核对（衣柜不超过各卧室最长可用墙之和，厨房柜不超过厨房可用墙长）。
// 纯计算，前后端共用。解析：规则（这里）+ 大模型抄写（renoQuoteParse.ts，服务端）。
// 参考单价是示意值；结论只是「要问清楚」的提示，不代表报价一定有问题。
import { tr, type DeviceKind } from "./electric/labels";
import type { ElectricalPlan } from "./electric/plan";
import type { TilingPlan } from "./tiling/types";
import type { Floorplan, I18n } from "./types";
import { FT2_PER_M2 } from "./units";

export const RENO_CATS = [
  "power_point", "lighting_point", "switch", "data_point", "dedicated", "db", "wiring",
  "wardrobe", "kitchen_base", "kitchen_wall", "shoe_cabinet", "tv_console", "carpentry",
  "floor_tiling", "wall_tiling", "skirting", "grout",
  "other",
] as const;
export type RenoCat = (typeof RENO_CATS)[number];
/** 按长度（英尺）计价的定制柜类别 */
export const CARPENTRY: RenoCat[] = ["wardrobe", "kitchen_base", "kitchen_wall", "shoe_cabinet", "tv_console", "carpentry"];
/** 铺贴与美缝类别 */
export const TILING_CATS: RenoCat[] = ["floor_tiling", "wall_tiling", "skirting", "grout"];
export const TILING_AREA_CATS: RenoCat[] = ["floor_tiling", "wall_tiling"];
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
  if (/\bhack|chas(e|ing)|凿|开槽/i.test(text)) return "other"; // 凿墙、开槽是土建项，不算点位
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
    const area = TILING_AREA_CATS.includes(cat) ? areaSqFt(line) : undefined;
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
    // 铺贴面积统一成平方英尺；按平米报的，单价也换成每平方英尺
    if (TILING_AREA_CATS.includes(cat) && /^(m2|m²|sqm|sq\.?\s*m|平米|平方米|㎡)$/.test(qu) && qty !== undefined) {
      qty = Math.round(qty * FT2_PER_M2 * 10) / 10;
      if (unit !== undefined) unit = Math.round((unit / FT2_PER_M2) * 100) / 100;
    }
    const line: RenoLine = { text, cat, qty, unit, amount: n(o.amount) };
    if ((CARPENTRY.includes(cat) || cat === "skirting") && qty !== undefined && (/^(ft|feet|foot|fr|m|metre|meter|米)$/.test(qu) || lengthFt(text) !== undefined)) line.qtyUnit = "ft";
    if (TILING_AREA_CATS.includes(cat) && qty !== undefined && (/^(sqft|sq\.?\s*ft|sf|ft2|ft²|m2|m²|sqm|sq\.?\s*m|平米|平方米|㎡)$/.test(qu) || areaSqFt(text) !== undefined)) line.qtyUnit = "sqft";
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
): RenoReview {
  const issues: RenoIssue[] = [];
  const planned = plan && plan.points.length ? plannedCounts(plan) : null;
  const cap = fp ? cabinetCapacityFt(fp) : null;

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
    const quoted = ls.reduce((s, l) => s + (l.qty ?? (cat === "db" || cat === "wiring" || cat === "other" ? 1 : 0)), 0);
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
    } else if (planned && cat !== "wiring" && cat !== "other") {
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
        message: TILING_AREA_CATS.includes(cat)
          ? tr(
              `${name.en}: about ${money(currency, avgUnit)} per sq ft, above the usual ${range[0]}–${range[1]} (sample range). Ask whether tile supply, adhesive, levelling and waterproofing are included.`,
              `${name["zh-Hans"]}：每平方英尺约 ${money(currency, avgUnit)}，高于常见的 ${range[0]}–${range[1]}（示意区间）。问清楚是否含主砖、瓷砖胶、找平和防水。`,
              `${name["zh-Hant"]}：每平方呎約 ${money(currency, avgUnit)}，高過常見嘅 ${range[0]}–${range[1]}（示意區間）。問清楚包唔包主磚、膠泥、找平同防水。`,
              `${name.ja}：1 sq ft あたり約 ${money(currency, avgUnit)}。一般的な ${range[0]}〜${range[1]}（目安）より高めです。タイル本体・接着剤・下地調整・防水が含まれるか確認してください。`,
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
    if (q.lines.some((l) => l.cat !== "other" && !CARPENTRY.includes(l.cat) && !TILING_CATS.includes(l.cat)) && !/\bLEW\b|licen[sc]ed\s+electric|持牌电工/i.test(text))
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
  if (!planned && q.lines.some((l) => !CARPENTRY.includes(l.cat) && !TILING_CATS.includes(l.cat) && l.cat !== "other"))
    issues.push({
      level: "info", code: "no_plan",
      message: tr(
        "Place furniture first: point counts are compared with the electrical plan worked out from your layout.",
        "先摆好家具：点位数量要和按家具布局算出的电路方案比。",
        "先擺好傢俬：點位數量要同按傢俬佈局計出嚟嘅電路方案比。",
        "先に家具を配置してください。器具数は配置から求めた電気プランと比較します。",
      ),
    });

  const order = { risk: 0, warn: 1, info: 2 } as const;
  issues.sort((a, b) => order[a.level] - order[b.level]);
  return { rows, issues, sum, statedTotal: q.statedTotal, plannedBasis: !!planned, currency };
}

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

