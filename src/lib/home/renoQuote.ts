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

const isCn = (code?: string | null) => String(code ?? "").trim().toUpperCase() === "CN";
const isMetricMarket = (code?: string | null) => {
  const c = String(code ?? "").trim().toUpperCase();
  return c === "CN" || c === "JP";
};

export const RENO_CATS = [
  "power_point", "lighting_point", "switch", "data_point", "dedicated", "db", "wiring",
  "wardrobe", "kitchen_base", "kitchen_wall", "shoe_cabinet", "tv_console", "carpentry",
  "floor_tiling", "wall_tiling", "skirting", "grout",
  "waterproofing", "painting", "ceiling", "demolition", "plumbing", "heating", "window", "management", "addon",
  "other",
] as const;
export type RenoCat = (typeof RENO_CATS)[number];
/** 按长度（英尺 / 延米）或投影面积（㎡）计价的定制柜类别 */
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
  "window",
  "management",
  "addon",
  "other",
]);
export const FT_PER_M = 3.2808;

export type RenoQtyUnit = "ft" | "sqft" | "m" | "m2";
export type RenoLine = { text: string; cat: RenoCat; qty?: number; unit?: number; amount?: number; qtyUnit?: RenoQtyUnit };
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
  window: tr("Windows & balcony enclosure", "封窗 / 断桥铝门窗", "封窗 / 斷橋鋁門窗", "サッシ・バルコニー囲い"),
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

/** 中国大陆常见单价区间（CNY 人民币，示意，半包 / 全包常规基准，按 ㎡ / 延米 / 个） */
export const CN_UNIT_RANGE: Partial<Record<RenoCat, [number, number]>> = {
  // 拆改清运（元/㎡）
  demolition: [35, 90],
  // 水电改造（按米 45–85 元/米；按套内 ㎡ 60–110 元/㎡）
  wiring: [45, 110],
  plumbing: [55, 110],
  power_point: [35, 80],
  lighting_point: [30, 70],
  switch: [25, 65],
  data_point: [45, 95],
  dedicated: [90, 180],
  db: [450, 1200],
  // 防水找平（元/㎡）
  waterproofing: [45, 95],
  // 瓷砖铺贴（半包工辅 55–150 元/㎡；全包常规砖在核对时放宽上限）
  floor_tiling: [55, 150],
  wall_tiling: [60, 165],
  skirting: [18, 45], // 元/延米
  grout: [18, 45], // 元/㎡ 或 元/支
  // 吊顶木工（轻钢龙骨石膏板，元/㎡）
  ceiling: [120, 240],
  // 乳胶漆批腻子（含批腻子一底两面，元/㎡）
  painting: [35, 85],
  // 全屋定制 ENF 投影价（750–1,450 元/㎡；展开价 280–480 元/㎡）
  wardrobe: [750, 1450],
  shoe_cabinet: [700, 1400],
  tv_console: [650, 1400],
  carpentry: [650, 1450],
  // 橱柜地柜/吊柜（元/延米）
  kitchen_base: [1200, 2400],
  kitchen_wall: [700, 1500],
  // 封窗断桥铝（元/㎡，含常规 Low-E 中空玻璃）
  window: [650, 1350],
  // 水地暖（元/㎡）
  heating: [110, 220],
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
  wiring: /trunking|conduit|wiring|rewir|cabling|线管|线槽|布线|换线|水电改造|水电工程|水电预估|强弱电|电路改造|水电/i,
  wardrobe: /wardrobe|closet|衣柜/i,
  kitchenBase: /(bottom|base|lower)\s*(kitchen\s*)?(cabinet|cab)|kitchen\s*(bottom|base|lower)|下柜|地柜/i,
  kitchenWall: /(top|upper|wall|hanging)\s*(kitchen\s*)?(cabinet|cab)|kitchen\s*(top|upper|wall)|吊柜/i,
  shoe: /shoe|鞋柜/i,
  tv: /tv\s*(console|cabinet|feature)|feature\s*wall|电视柜|电视墙/i,
  carpentry: /carpentry|cabinet|bookshelf|book\s*shelf|vanity|storage|柜|书架/i,
  skirting: /skirting|baseboard|踢脚线|腳線|地脚线/i,
  grout: /grout|epoxy\s*joint|美缝|美縫|勾缝|扫口/i,
  wallTile: /wall\s*til(e|ing)|kitchen\s*wall\s*tile|bath(room)?\s*wall\s*tile|墙砖|牆磚|贴墙砖|墙面贴砖|墙面铺砖/i,
  floorTile: /floor\s*til(e|ing)|flooring|homogeneous\s*tile|porcelain\s*tile|ceramic\s*tile|vinyl\s*floor|parquet|wood\s*floor|地砖|地磚|铺砖|鋪磚|木地板|通铺|地面铺贴|瓷砖铺贴|贴地砖|地砖铺贴/i,
  // Stage 2: full-trade categories
  waterproofing: /waterproof(?:ing)?|membrane|flood\s*test|防水|闭水|試水/i,
  painting: /\bpaint(?:ing)?\b|emulsion|nippon|dulux|plaster(?:ing)?|skim\s*coat|putty|乳胶漆|刷漆|油漆|批腻子|腻子|批灰|墙漆/i,
  ceiling: /false\s*ceiling|gypsum|drywall|partition\s*wall|l-?box|cornice|cove\s*ceiling|吊顶|假天花|石膏板|轻钢龙骨/i,
  demolition: /demolit|dismantl|haulage|debris|clearing|disposal|hack(?:ing)?\s*(?:of\s*)?(?:floor|tiles?|kitchen|bath|cabinet|partition)|拆改|拆除|打拆|拆旧|砸墙|垃圾清运|泥头清运|清运/i,
  plumbing: /plumb(?:ing)?|ppr\s*pipe|water\s*pipe|drain(?:age)?\s*pipe|repip(?:e|ing)|sanitary\s*pip|水路|水管|改水|排水管|排污管|水喉/i,
  heating: /underfloor\s*heat|floor\s*heat|radiant\s*heat|manifold|pex-?a|地暖|采暖盘管|分集水器/i,
  window: /balcony\s*enclos|thermal\s*break\s*window|casement\s*window|封窗|封阳台|断桥铝|系统窗|铝包木/i,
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

/** 行里的长度（公制米，用于中国大陆等公制市场）：4.5延米 / 5.5米 / 5.5 m */
export function lengthM(text: string): number | undefined {
  const ym = text.match(/(\d+(?:\.\d+)?)\s*延米/i);
  if (ym) return Math.round(Number(ym[1]) * 10) / 10;
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:m|(?<!平方)米)(?![a-z²2])/i);
  return m ? Math.round(Number(m[1]) * 10) / 10 : undefined;
}

/** 行里的面积（公制 ㎡，用于中国大陆等公制市场）：95㎡ / 95 m² / 95平米 */
export function areaM2(text: string): number | undefined {
  const sm = text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:㎡|m²|m2|sqm|sq\.?\s*m|平方米|平米|平)(?![a-z])/i);
  return sm ? Math.round(Number(sm[1].replace(/,/g, "")) * 10) / 10 : undefined;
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
  if (RX.window.test(text)) return "window";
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
const moneyVal = (raw?: string, wan?: string) => {
  const v = num(raw);
  if (v === undefined || !Number.isFinite(v)) return undefined;
  return wan ? Math.round(v * 10000 * 100) / 100 : v;
};

const CUR_PRE = "(?:S?\\$|SGD|¥|￥|RMB|CNY|人民币)";
const UNIT_DENOM = "(?:㎡|m²|m2|sqm|平方米|平米|平|延米|米|m|sq\\.?\\s*ft|sqft|sf|ft|个|只|位|套|处|支|组|项)";

function extractMoneyTokens(s: string): number[] {
  const out: number[] = [];
  // Track matched spans so "¥18,500元" isn't double-counted
  const used: [number, number][] = [];
  const overlaps = (start: number, end: number) => used.some(([a, b]) => start < b && end > a);
  const preRx = new RegExp(`${CUR_PRE}\\s*([\\d,]+(?:\\.\\d+)?)\\s*(万)?(?:元|块)?(?!\\s*\\/)`, "gi");
  for (const m of s.matchAll(preRx)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const v = moneyVal(m[1], m[2]);
    if (v !== undefined) {
      used.push([start, end]);
      out.push(v);
    }
  }
  const sufRx = /([\d,]+(?:\.\d+)?)\s*(万)?\s*(?:元|块|RMB|CNY)(?!\s*\/)|([\d,]+(?:\.\d+)?)\s*(万)(?!\s*(?:㎡|m²|m2|平米|平|米|ft|sqft))/gi;
  for (const m of s.matchAll(sufRx)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (overlaps(start, end)) continue;
    const v = m[1] !== undefined ? moneyVal(m[1], m[2]) : moneyVal(m[3], m[4]);
    if (v !== undefined) {
      used.push([start, end]);
      out.push(v);
    }
  }
  return out;
}

function detectMetricText(text: string): boolean {
  const hasCnCue = /[¥￥]|\b(?:RMB|CNY)\b|元|块|延米|万(?:\s|$|[元块])|半包|全包|人民币/i.test(text);
  const hasOverseasCue = /\b(?:SGD|USD|AUD|HKD|MYR)\b|S\$|\b(?:sq\.?\s*ft|sqft|ft)\b/i.test(text);
  return hasCnCue && !hasOverseasCue;
}

export function parseRenoText(text: string, opts?: { market?: string }): { lines: RenoLine[]; statedTotal?: number } {
  const lines: RenoLine[] = [];
  let statedTotal: number | undefined;
  const keepMetric = opts?.market ? isMetricMarket(opts.market) : detectMetricText(text);
  const unitPerRx = new RegExp(`(?:${CUR_PRE}\\s*)?([\\d,]+(?:\\.\\d+)?)\\s*(?:元|块)?\\s*\\/\\s*${UNIT_DENOM}`, "i");
  const atUnitRx = new RegExp(`@\\s*${CUR_PRE}?\\s*([\\d,]+(?:\\.\\d+)?)`, "i");
  const labelUnitRx = new RegExp(`(?:unit|单价)\\s*[:：]?\\s*${CUR_PRE}?\\s*([\\d,]+(?:\\.\\d+)?)`, "i");
  const mulCurUnitRx = new RegExp(`[x×*]\\s*${CUR_PRE}\\s*([\\d,]+(?:\\.\\d+)?)`, "i");
  const mulYuanUnitRx = /[x×*]\s*([\d,]+(?:\.\d+)?)\s*(?:元|块)/i;
  const eqRx = new RegExp(`=\\s*${CUR_PRE}?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(万)?(?:元|块|RMB|CNY)?`, "i");

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || !/\d/.test(line)) continue;
    if (RX.total.test(line) && !RX.power.test(line)) {
      const totalMoney = extractMoneyTokens(line);
      if (totalMoney.length) statedTotal = totalMoney[totalMoney.length - 1];
      continue;
    }
    // Skip pure payment-term / warranty clause lines (still preserved in quote.text for redline checks)
    if (/(?:付款(?:方式|比例|节点)|首付|质保|保修)/i.test(line) && !eqRx.test(line) && !extractMoneyTokens(line).length) {
      continue;
    }
    const cat = classify(line);
    const qtyM = line.match(/(\d+)\s*(?:nos?\.?|pcs?|pts?|points?|units?|sets?|tubes?|bottles?|个|只|位|套|处|支|组)(?![a-z])/i) ?? line.match(/[x×]\s*(\d+)\b/i) ?? line.match(/\b(\d+)\s*[x×]/i);
    const lot = /\b(1\s*)?lot\b|一项|1\s*项/i.test(line);
    const unitMatch =
      line.match(atUnitRx) ??
      line.match(labelUnitRx) ??
      line.match(unitPerRx) ??
      line.match(mulCurUnitRx) ??
      line.match(mulYuanUnitRx);

    let qty: number | undefined;
    let qtyUnit: RenoQtyUnit | undefined;
    let unit = num(unitMatch?.[1]);

    if (keepMetric) {
      const m2 =
        TILING_AREA_CATS.includes(cat) || FINISH_AREA_CATS.includes(cat) || CARPENTRY.includes(cat) || cat === "window" || cat === "heating" || cat === "demolition" || cat === "wiring"
          ? areaM2(line)
          : undefined;
      const mLen =
        m2 === undefined && (CARPENTRY.includes(cat) || cat === "skirting" || cat === "wiring" || cat === "plumbing")
          ? lengthM(line)
          : undefined;
      if (m2 !== undefined) {
        qty = m2;
        qtyUnit = "m2";
      } else if (mLen !== undefined) {
        qty = mLen;
        qtyUnit = "m";
      } else {
        qty = qtyM ? Number(qtyM[1]) : lot ? 1 : undefined;
      }
    } else {
      const area = TILING_AREA_CATS.includes(cat) || FINISH_AREA_CATS.includes(cat) ? areaSqFt(line) : undefined;
      const ft = CARPENTRY.includes(cat) || cat === "skirting" ? lengthFt(line) : undefined;
      qty = area?.qty ?? ft ?? (qtyM ? Number(qtyM[1]) : lot ? 1 : undefined);
      if (area !== undefined) qtyUnit = "sqft";
      else if (ft !== undefined) qtyUnit = "ft";
      if (area?.wasMetric && unit !== undefined) {
        unit = Math.round((unit / FT2_PER_M2) * 100) / 100;
      }
    }

    // 金额：「=」后面的数，否则从去掉单价片段后的文本里取最后一个金额
    const eqM = line.match(eqRx);
    let amount = moneyVal(eqM?.[1], eqM?.[2]);
    if (amount === undefined) {
      const lineWithoutUnit = unitMatch ? line.replace(unitMatch[0], " ") : line;
      const rest = extractMoneyTokens(lineWithoutUnit);
      if (rest.length) amount = rest[rest.length - 1];
    }
    if (qty === undefined && unit === undefined && amount === undefined) continue;
    lines.push({
      text: line.slice(0, 200),
      cat,
      qty,
      unit,
      amount,
      ...(qtyUnit ? { qtyUnit } : {}),
    });
  }
  return { lines, statedTotal };
}

/** 校验大模型 / 外部给的结构，转成 RenoLine */
export function normaliseLines(raw: unknown, opts?: { market?: string }): RenoLine[] {
  if (!Array.isArray(raw)) return [];
  const keepMetric = opts?.market ? isMetricMarket(opts.market) : false;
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
    const isMetricLenUnit = /^(m|metre|meter|米|延米)$/.test(qu);
    const isMetricAreaUnit = /^(m2|m²|sqm|sq\.?\s*m|平米|平方米|㎡|平)$/.test(qu);
    if (!keepMetric) {
      // 定制柜与踢脚线的长度统一成英尺；按米报的，单价也换成每英尺
      if ((CARPENTRY.includes(cat) || cat === "skirting") && isMetricLenUnit && qty !== undefined) {
        qty = Math.round(qty * FT_PER_M * 10) / 10;
        if (unit !== undefined) unit = Math.round((unit / FT_PER_M) * 100) / 100;
      }
      // 铺贴与油漆/防水/吊顶面积统一成平方英尺；按平米报的，单价也换成每平方英尺
      if ((TILING_AREA_CATS.includes(cat) || FINISH_AREA_CATS.includes(cat)) && isMetricAreaUnit && qty !== undefined) {
        qty = Math.round(qty * FT2_PER_M2 * 10) / 10;
        if (unit !== undefined) unit = Math.round((unit / FT2_PER_M2) * 100) / 100;
      }
    }
    const line: RenoLine = { text, cat, qty, unit, amount: n(o.amount) };
    if (keepMetric) {
      if (qty !== undefined && (isMetricAreaUnit || areaM2(text) !== undefined)) line.qtyUnit = "m2";
      else if (qty !== undefined && (isMetricLenUnit || lengthM(text) !== undefined)) line.qtyUnit = "m";
    } else {
      if ((CARPENTRY.includes(cat) || cat === "skirting") && qty !== undefined && (/^(ft|feet|foot|fr|m|metre|meter|米|延米)$/.test(qu) || lengthFt(text) !== undefined)) line.qtyUnit = "ft";
      if ((TILING_AREA_CATS.includes(cat) || FINISH_AREA_CATS.includes(cat)) && qty !== undefined && (/^(sqft|sq\.?\s*ft|sf|ft2|ft²|m2|m²|sqm|sq\.?\s*m|平米|平方米|㎡)$/.test(qu) || areaSqFt(text) !== undefined)) line.qtyUnit = "sqft";
    }
    return [line];
  });
}

// ---------- 核对 ----------
export type RenoIssue = { level: "risk" | "warn" | "info"; code: string; message: I18n; cat?: RenoCat };
export type RenoRow = { cat: RenoCat; quoted: number; planned?: number; diff?: number; amount: number; avgUnit?: number; unit?: RenoQtyUnit; capacity?: boolean };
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
const money = (c: string, v: number) => (c === "CNY" ? `¥${Math.round(v).toLocaleString("en")}` : `${c} ${Math.round(v).toLocaleString("en")}`);

/** 中国大陆单价参考区间（按计价单位与工艺动态选择：投影 vs 展开、延米 vs ㎡、半包 vs 全包） */
function cnUnitRangeFor(cat: RenoCat, unit: RenoQtyUnit | undefined, lineText: string): [number, number] | undefined {
  if (cat === "wiring") return unit === "m" ? [45, 85] : [60, 110];
  if (cat === "wardrobe" || cat === "shoe_cabinet" || cat === "tv_console" || cat === "carpentry") {
    if (/展开/i.test(lineText)) return [280, 480];
    if (unit === "m") return [1800, 3600];
    return CN_UNIT_RANGE[cat];
  }
  if ((cat === "floor_tiling" || cat === "wall_tiling") && /全包|包工包料|含砖/i.test(lineText)) {
    return [130, 260];
  }
  return CN_UNIT_RANGE[cat];
}

/** 户型能放下多长的定制柜（公制米） */
export function cabinetCapacityM(fp: Pick<Floorplan, "rooms" | "doors">): { wardrobe: number; kitchen: number; bedrooms: number } {
  const r1 = (m: number) => Math.round(m * 10) / 10;
  const beds = fp.rooms.filter((r) => r.kind === "bedroom");
  const wardrobe = beds.reduce((s, r) => s + Math.max(0, ...usableWalls(fp, r.polygon)), 0);
  const kitchen = fp.rooms.filter((r) => r.kind === "kitchen").reduce((s, r) => s + usableWalls(fp, r.polygon).reduce((a, b) => a + b, 0), 0);
  return { wardrobe: r1(wardrobe), kitchen: r1(kitchen), bedrooms: beds.length };
}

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
  const cn = isCn(market);
  const metric = isMetricMarket(market);
  // 若中国大陆报价经无 market 参数的通用解析被换算成了 sqft/ft，自动还原为公制 m² / m
  const normLines: RenoLine[] = metric
    ? q.lines.map((l) => {
        const hasMetricCue = /㎡|m²|m2|平米|平方米|延米|(?<!平方)米/i.test(l.text) && !/\b(?:sqft|sq\.?\s*ft|ft)\b/i.test(l.text);
        if (l.qtyUnit === "sqft" && hasMetricCue && l.qty !== undefined) {
          return {
            ...l,
            qty: Math.round((l.qty / FT2_PER_M2) * 10) / 10,
            unit: l.unit !== undefined ? Math.round(l.unit * FT2_PER_M2 * 100) / 100 : undefined,
            qtyUnit: "m2" as const,
          };
        }
        if (l.qtyUnit === "ft" && hasMetricCue && l.qty !== undefined) {
          return {
            ...l,
            qty: Math.round((l.qty / FT_PER_M) * 10) / 10,
            unit: l.unit !== undefined ? Math.round(l.unit * FT_PER_M * 100) / 100 : undefined,
            qtyUnit: "m" as const,
          };
        }
        return l;
      })
    : q.lines;

  const issues: RenoIssue[] = [];
  const planned = plan && plan.points.length ? plannedCounts(plan) : null;
  const cap = fp ? cabinetCapacityFt(fp) : null;
  const capM = fp ? cabinetCapacityM(fp) : null;
  const fpMetrics = fp && "bounds" in fp ? extractFloorplanMetrics(fp as Floorplan, { ceilingH: plan?.settings.ceilingH }) : null;

  // 逐行算术
  for (const l of normLines) {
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
  const sum = r2(normLines.reduce((s, l) => s + lineAmount(l), 0));
  if (q.statedTotal !== undefined && normLines.length && Math.abs(q.statedTotal - sum) > 1) {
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
    const ls = normLines.filter((l) => l.cat === cat);
    const p = planned?.[cat];
    if (!ls.length && !p) continue;
    const quoted = r2(ls.reduce((s, l) => s + (l.qty ?? (cat === "db" || cat === "wiring" || cat === "other" || cat === "demolition" || cat === "plumbing" || cat === "heating" || cat === "window" || cat === "management" || cat === "addon" ? 1 : 0)), 0));
    const amount = r2(ls.reduce((s, l) => s + lineAmount(l), 0));
    const counted = ls.filter((l) => l.qty);
    const avgUnit = counted.length ? r2(counted.reduce((s, l) => s + lineAmount(l), 0) / counted.reduce((s, l) => s + (l.qty ?? 0), 0)) : undefined;
    const row: RenoRow = { cat, quoted, amount, avgUnit };
    if (CARPENTRY.includes(cat)) {
      if (metric) {
        const isAreaCarp = ls.some((l) => l.qtyUnit === "m2");
        row.unit = isAreaCarp ? "m2" : "m";
        const ceilH = plan?.settings.ceilingH ?? 2.6;
        const limit =
          cat === "wardrobe"
            ? capM ? (isAreaCarp ? r2(capM.wardrobe * ceilH) : capM.wardrobe) : undefined
            : (cat === "kitchen_base" || cat === "kitchen_wall") && !isAreaCarp
              ? capM?.kitchen
              : undefined;
        if (limit !== undefined) {
          row.planned = limit;
          row.capacity = true;
          row.diff = r2(quoted - limit);
          const name = CAT_LABEL[cat];
          const unitZh = isAreaCarp ? "㎡" : "延米";
          const unitEn = isAreaCarp ? "m²" : "m";
          const where = cat === "wardrobe"
            ? tr(
                `your ${capM!.bedrooms} bedrooms' longest free walls allow up to about ${limit} ${unitEn}`,
                `你家 ${capM!.bedrooms} 间卧室最长可用墙加起来约 ${limit} ${unitZh}`,
                `你屋企 ${capM!.bedrooms} 間睡房最長可用牆加埋約 ${limit} ${unitZh}`,
                `${capM!.bedrooms} 寝室の壁長からの上限は約 ${limit} ${unitEn}`,
              )
            : tr(
                `the kitchen's free walls (doorways excluded) total about ${limit} ${unitEn}`,
                `厨房扣掉门洞后的可用墙长约 ${limit} ${unitZh}`,
                `廚房扣門洞後可用牆長約 ${limit} ${unitZh}`,
                `キッチンの使える壁は約 ${limit} ${unitEn}`,
              );
          if (quoted > limit + (isAreaCarp ? 2 : 0.4)) {
            const extra = avgUnit ? (quoted - limit) * avgUnit : undefined;
            issues.push({
              level: "warn", code: "over_wall", cat,
              message: tr(
                `${name.en}: quoted ${quoted} ${unitEn}, but ${where.en}. Ask for a cabinet elevation drawing showing each section${extra ? ` (excess about ${money(currency, extra)})` : ""}.`,
                `${name["zh-Hans"]}：报了 ${quoted} ${unitZh}，但${where["zh-Hans"]}。请商家提供各房柜体立面复尺图${extra ? `（超出部分约 ${money(currency, extra)}）` : ""}。`,
                `${name["zh-Hant"]}：報咗 ${quoted} ${unitZh}，但${where["zh-Hant"]}。請提供各房櫃體立面覆尺圖${extra ? `（超出部分約 ${money(currency, extra)}）` : ""}。`,
                `${name.ja}：見積 ${quoted} ${unitEn} ですが、${where.ja}。各収納の立面図を確認してください${extra ? `（超過約 ${money(currency, extra)}）` : ""}。`,
              ),
            });
          }
        }
      } else {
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
      }
    } else if (TILING_CATS.includes(cat)) {
      const name = CAT_LABEL[cat];
      if (TILING_AREA_CATS.includes(cat)) {
        const netM2 = cat === "floor_tiling" ? tiling?.bom.totalFloorAreaM2 : tiling?.bom.totalWallAreaM2;
        const buyM2 = cat === "floor_tiling" ? tiling?.bom.totalFloorBuyAreaM2 : tiling?.bom.totalWallBuyAreaM2;
        if (metric) {
          row.unit = "m2";
          if (tiling && netM2 !== undefined && buyM2 !== undefined && netM2 > 0) {
            const netR = Math.round(netM2 * 10) / 10;
            const buyR = Math.round(buyM2 * 10) / 10;
            row.planned = buyR;
            row.diff = r2(quoted - buyR);
            if (quoted > buyR * 1.15 + 2) {
              const extra = avgUnit ? (quoted - buyR) * avgUnit : undefined;
              issues.push({
                level: "warn", code: "over_area", cat,
                message: tr(
                  `${name.en}: quoted ${quoted} m², while the plan calculates ~${netR} m² net (~${buyR} m² incl. wastage). Ask for the room-by-room area breakdown${extra ? ` (difference about ${money(currency, extra)})` : ""}.`,
                  `${name["zh-Hans"]}：报了 ${quoted} ㎡，按户型铺贴算净面积约 ${netR} ㎡（含损耗约 ${buyR} ㎡）。请核对各房间实测面积明细${extra ? `（差额约 ${money(currency, extra)}）` : ""}。`,
                  `${name["zh-Hant"]}：報咗 ${quoted} ㎡，按戶型鋪貼計淨面積約 ${netR} ㎡（含損耗約 ${buyR} ㎡）。請核對各房間面積明細${extra ? `（差額約 ${money(currency, extra)}）` : ""}。`,
                  `${name.ja}：見積 ${quoted} m² に対し、間取り計算は正味約 ${netR} m²（ロス込み約 ${buyR} m²）。部屋別内訳を確認してください${extra ? `（差額約 ${money(currency, extra)}）` : ""}。`,
                ),
              });
            } else if (quoted > 0 && quoted < netR * 0.92) {
              issues.push({
                level: "info", code: "under_area", cat,
                message: tr(
                  `${name.en}: quoted ${quoted} m², below the net tiled area (~${netR} m²). Confirm whether wastage or some rooms are excluded.`,
                  `${name["zh-Hans"]}：报了 ${quoted} ㎡，低于按户型算出的净铺贴面积（约 ${netR} ㎡）。确认是否未含损耗或漏算部分房间，避免开工后增项。`,
                  `${name["zh-Hant"]}：報咗 ${quoted} ㎡，低於戶型淨鋪貼面積（約 ${netR} ㎡）。確認係咪未計損耗或漏計房間。`,
                  `${name.ja}：見積 ${quoted} m² は正味面積（約 ${netR} m²）を下回っています。対象範囲を確認してください。`,
                ),
              });
            }
          }
        } else {
          row.unit = "sqft";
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
        }
      } else if (cat === "skirting") {
        if (metric) {
          row.unit = "m";
          if (tiling && tiling.bom.skirtingLengthM > 0) {
            const plannedM = Math.round(tiling.bom.skirtingLengthM * 10) / 10;
            row.planned = plannedM;
            row.diff = r2(quoted - plannedM);
            if (quoted > plannedM * 1.2 + 2) {
              const extra = avgUnit ? (quoted - plannedM) * avgUnit : undefined;
              issues.push({
                level: "warn", code: "over_skirting", cat,
                message: tr(
                  `${name.en}: quoted ${quoted} m, while the perimeter excluding doorways is about ${plannedM} m. Ask which walls are included${extra ? ` (excess ~${money(currency, extra)})` : ""}.`,
                  `${name["zh-Hans"]}：报了 ${quoted} 延米，按户型扣掉门洞后的踢脚线总长约 ${plannedM} 延米。请核对计入哪些墙面${extra ? `（超出约 ${money(currency, extra)}）` : ""}。`,
                  `${name["zh-Hant"]}：報咗 ${quoted} 米，按戶型扣門洞後腳線總長約 ${plannedM} 米。請核對計咗邊啲牆${extra ? `（超出約 ${money(currency, extra)}）` : ""}。`,
                  `${name.ja}：見積 ${quoted} m に対し、出入口を除いた巾木延長は約 ${plannedM} m です。対象壁面を確認してください${extra ? `（超過約 ${money(currency, extra)}）` : ""}。`,
                ),
              });
            }
          }
        } else {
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
      const hasArea = ls.some((l) => (metric ? l.qtyUnit === "m2" : l.qtyUnit === "sqft"));
      if (hasArea) {
        row.unit = metric ? "m2" : "sqft";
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
          if (metric) {
            const refR = Math.round(refM2 * 10) / 10;
            row.planned = refR;
            row.diff = r2(quoted - refR);
            if (quoted > refR * 1.2 + 2) {
              const extra = avgUnit ? (quoted - refR) * avgUnit : undefined;
              issues.push({
                level: "warn", code: "over_finish_area", cat,
                message: tr(
                  `${name.en}: quoted ${quoted} m², while the floor plan estimates about ${refR} m² (openings deducted). Ask for room-by-room dimensions${extra ? ` (excess ~${money(currency, extra)})` : ""}.`,
                  `${name["zh-Hans"]}：报了 ${quoted} ㎡，按户型扣门窗估算约 ${refR} ㎡。请核对各房间实测面积${extra ? `（超出约 ${money(currency, extra)}）` : ""}。`,
                  `${name["zh-Hant"]}：報咗 ${quoted} ㎡，按戶型扣門窗估算約 ${refR} ㎡。請核對房間面積明細${extra ? `（超出約 ${money(currency, extra)}）` : ""}。`,
                  `${name.ja}：見積 ${quoted} m² に対し、間取り計算（開口控除後）は約 ${refR} m² です。部屋別内訳を確認してください${extra ? `（超過約 ${money(currency, extra)}）` : ""}。`,
                ),
              });
            }
          } else {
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
      }
    } else if (metric && (cat === "window" || cat === "wiring" || cat === "plumbing" || cat === "heating" || cat === "demolition")) {
      const u = ls.find((l) => l.qtyUnit === "m2" || l.qtyUnit === "m")?.qtyUnit;
      if (u) row.unit = u;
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
    const range = market === "SG" ? SG_UNIT_RANGE[cat] : cn ? cnUnitRangeFor(cat, row.unit, ls.map((l) => l.text).join(" ")) : undefined;
    if (range && avgUnit !== undefined && avgUnit > range[1] * 1.15) {
      const name = CAT_LABEL[cat];
      if (cn || metric) {
        const uZh = row.unit === "m2" ? "㎡" : row.unit === "m" ? "延米" : "个/项";
        const uEn = row.unit === "m2" ? "m²" : row.unit === "m" ? "m" : "unit";
        issues.push({
          level: "warn", code: "unit_high", cat,
          message: tr(
            `${name.en}: about ${money(currency, avgUnit)} per ${uEn}, above the usual Mainland China range ${range[0]}–${range[1]} CNY/${uEn}. Confirm brand, material spec, and whether main materials + labour are included.`,
            `${name["zh-Hans"]}：单价约 ${money(currency, avgUnit)}/${uZh}，高于国内常见参考区间 ¥${range[0]}–¥${range[1]}/${uZh}（示意）。请核对品牌规格、工艺及是否含主材与人工。`,
            `${name["zh-Hant"]}：單價約 ${money(currency, avgUnit)}/${uZh}，高過常見參考區間 ¥${range[0]}–¥${range[1]}/${uZh}。請核對品牌規格及是否包主材與人工。`,
            `${name.ja}：1 ${uEn} あたり約 ${money(currency, avgUnit)}。一般的な目安（${range[0]}〜${range[1]} 元/${uEn}）より高めです。仕様と材料込みか確認してください。`,
          ),
        });
      } else {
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
    }
    rows.push(row);
  }

  const baseRow = rows.find((r) => r.cat === "kitchen_base");
  const wallRow = rows.find((r) => r.cat === "kitchen_wall");
  const base = baseRow?.quoted ?? 0;
  const wall = wallRow?.quoted ?? 0;
  if (base > 0 && wall > base + (metric ? 0.3 : 1)) {
    const uEn = metric ? "m" : "ft";
    const uZh = metric ? "延米" : "英尺";
    const uHant = metric ? "米" : "呎";
    issues.push({
      level: "info", code: "wall_over_base", cat: "kitchen_wall",
      message: tr(
        `Wall cabinets (${wall} ${uEn}) are longer than base cabinets (${base} ${uEn}). Usually they are the same or shorter (no wall cabinets over the hob hood or window) — check the measurement.`,
        `吊柜（${wall} ${uZh}）比下柜（${base} ${uZh}）还长。一般吊柜和下柜一样长或更短（油烟机、窗户上方不装），核对一下尺寸。`,
        `吊櫃（${wall} ${uHant}）比地櫃（${base} ${uHant}）仲長。一般吊櫃同地櫃一樣長或者更短（抽油煙機、窗上面唔裝），核對下尺寸。`,
        `吊戸棚（${wall} ${uEn}）が下台（${base} ${uEn}）より長くなっています。通常は同じか短め（レンジフードや窓の上には付けない）です。寸法を確認してください。`,
      ),
    });
  }

  // 当地规则（新加坡 / 中国大陆）
  const text = `${q.text}\n${normLines.map((l) => l.text).join("\n")}`;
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
    if (normLines.some((l) => !NON_ELEC_CATS.has(l.cat)) && !/\bLEW\b|licen[sc]ed\s+electric|持牌电工/i.test(text))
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
  if (!planned && normLines.some((l) => !NON_ELEC_CATS.has(l.cat) && l.cat !== "wiring"))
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
    if (cn) {
      if (pct > 8) {
        issues.push({
          level: pct > 12 ? "risk" : "warn", code: "cn_mgmt_fee_high", cat: "management",
          message: tr(
            `Management fee is ${pct}% of direct works (${money(currency, mgmtRow.amount)}), above the Mainland China benchmark (≤ 8%). Confirm whether site supervision, lift protection, and haulage are bundled.`,
            `工程管理费占直接工程款 ${pct}%（${money(currency, mgmtRow.amount)}），超过国内常见红线（≤ 8%）。请核实是否含项目经理巡检、成品保护与物业报建，避免重复收费。`,
            `工程管理費佔直接工程款 ${pct}%（${money(currency, mgmtRow.amount)}），超過常見上限（≤ 8%）。請核實服務內容避免重複收費。`,
            `現場管理費が直接工事費の ${pct}%（${money(currency, mgmtRow.amount)}）で基準（8%以下）を超えています。内訳を確認してください。`,
          ),
        });
      }
    } else if (pct > 15) {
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

  // ---------- 中国大陆装修报价专项避坑核查（含承重墙/配重墙红牌禁拆 + 5 大高频陷阱） ----------
  if (cn) {
    // 0. 承重墙 / 剪力墙 / 阳台配重墙 / 承重门洞 违规拆改红牌拦截
    const loadBearingHackRe =
      /(?:砸|拆(?:除|改)?|打掉|削薄|扩(?:大|宽)|开洞|开门)\s*[^\n]{0,8}(?:承重墙|剪力墙|主力墙|配重墙|承重门洞|阳台配重)|(?:承重墙|剪力墙|阳台配重墙|配重墙)\s*[^\n]{0,8}(?:拆除|拆改|打拆|砸除|开洞|开门|扩洞|改造|拆除清运)/i;
    if (loadBearingHackRe.test(text)) {
      issues.push({
        level: "risk",
        code: "cn_load_bearing_demolition",
        cat: "demolition",
        message: tr(
          "CRITICAL LEGAL RED FLAG: The quote includes demolishing/cutting a load-bearing shear wall, balcony counterweight wall, or structural doorway! Under Mainland China's Residential Interior Decoration Regulations (Order No. 110), altering structural/load-bearing walls is strictly illegal — remove this item immediately and verify building structural drawings with property management.",
          "【严重红牌违法预警】报价单包含「砸承重墙 / 拆剪力墙 / 拆阳台配重墙 / 扩承重门洞」等危险拆改项！依据住建部《住宅室内装饰装修管理办法》第五条，严禁变动建筑主体与承重结构及阳台配重墙，违者将面临责令复原、高额罚款及严重安全法律责任，请立即删除该项并核对物业原始结构图！",
          "【嚴重紅牌違法預警】報價單包含「砸承重牆 / 拆剪力牆 / 拆露台配重牆 / 擴承重門洞」等危險拆改項！依據法規嚴禁變動建築主體與承重結構，請立即刪除該項並核對物業原始結構圖！",
          "【重大法令違反警告】見積に耐力壁・剪力壁・バルコニー配重壁の解体または開口拡大が含まれています。建築安全法規で厳禁されているため、直ちに削除してください。",
        ),
      });
    }

    // 1. 水电预估低开高走 / 按米虚报：水电仅写“预估按实结算”未封顶或无点位/米数单价
    const mepLines = normLines.filter((l) => l.cat === "wiring" || l.cat === "plumbing" || /水电/i.test(l.text));
    const hasMepText = mepLines.length > 0 || /水电改造|水电工程|水电预估/i.test(text);
    const mepVague = mepLines.some((l) => /预估|暂估|按实|按实际|实测|据实/i.test(l.text)) || /水电[^\n]{0,20}(?:预估|暂估|按实|实测)/i.test(text);
    const mepCapped = /封顶|上限|包干|一口价|不超|±\s*5%|5%\s*以内|10%\s*以内/i.test(text);
    const mepNoUnitPrice = mepLines.length > 0 && mepLines.every((l) => l.unit === undefined);
    if (hasMepText && ((mepVague && !mepCapped) || mepNoUnitPrice)) {
      issues.push({
        level: "risk", code: "cn_mep_uncapped", cat: "wiring",
        message: tr(
          "MEP / plumbing & electrical is listed as an uncapped 'provisional / actual measurement' estimate or lacks per-meter / per-point unit rates. Ask for a detailed unit price schedule and write a settlement cap (e.g. ≤ +10% or lump-sum per point) into the contract.",
          "水电改造仅写「预估 / 按实结算」未设封顶上限，或未列明按米/点位单价，是国内半包最常见的低开高走增项口。请要求补充水电点位与米数单价表，并书面约定「水电决算不超过预估 10% 封顶」或改为点位包干。",
          "水電改造只寫「預估／按實結算」未設封頂上限，或者未列明單價，容易低開高走。請要求補齊單價表並約定封頂上限。",
          "電気・給排水工事が上限なしの「実数精算・概算」または単価未記載です。単価表と精算上限（+10%以内など）を契約書に明記してください。",
        ),
      });
    }

    // 2. 墙面乳胶漆面积虚增：乳胶漆涂刷面积 > 套内面积 × 3.2 倍疑似重复算门窗洞口
    const paintRow = rows.find((r) => r.cat === "painting");
    if (paintRow && paintRow.unit === "m2" && paintRow.quoted > 0) {
      let innerAreaM2 = fpMetrics?.totalFloorAreaM2 ?? (fp ? fp.rooms.reduce((s, r) => s + r.area, 0) : 0);
      if (innerAreaM2 <= 0) {
        const innerM = text.match(/(?:套内|实用|室内)(?:面积)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平米|平方米|平)/i);
        if (innerM) innerAreaM2 = Number(innerM[1]);
        else {
          const grossM = text.match(/建筑面积\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平米|平方米|平)/i);
          if (grossM) innerAreaM2 = Math.round(Number(grossM[1]) * 0.8 * 10) / 10;
        }
      }
      if (innerAreaM2 > 0 && paintRow.quoted > innerAreaM2 * 3.2) {
        const ratio = Math.round((paintRow.quoted / innerAreaM2) * 10) / 10;
        issues.push({
          level: "warn", code: "cn_paint_area_inflated", cat: "painting",
          message: tr(
            `Interior painting is quoted at ${paintRow.quoted} m² (${ratio}× the ~${Math.round(innerAreaM2)} m² internal floor area, above the 3.2× red flag). Suspect double-counted doors/windows or tiled wet walls — ask for openings to be deducted.`,
            `乳胶漆涂刷面积报了 ${paintRow.quoted} ㎡，约为套内面积（${Math.round(innerAreaM2)} ㎡）的 ${ratio} 倍（超过 3.2 倍红线，常规合理值约 2.5–3.0 倍），疑似未扣减门窗洞口、定制柜背面或厨卫贴砖墙面，请复核实测涂刷面积。`,
            `乳膠漆面積報咗 ${paintRow.quoted} ㎡，係套內面積（${Math.round(innerAreaM2)} ㎡）嘅 ${ratio} 倍（超過 3.2 倍），疑似重複計咗門窗洞口或貼磚牆面，請核對實測面積。`,
            `塗装面積が ${paintRow.quoted} m²（専有面積約 ${Math.round(innerAreaM2)} m² の ${ratio} 倍、3.2倍基準超）となっています。開口部やタイル壁の重複計上がないか確認してください。`,
          ),
        });
      }
    }

    // 3. 定制柜未写清板材环保等级与计价方式（ENF/E0、品牌、背板 9mm vs 5mm、投影/展开、五金是否含）
    const hasCarpentry = normLines.some((l) => CARPENTRY.includes(l.cat)) || /全屋定制|定制衣柜|定制柜|橱柜|衣柜/i.test(text);
    if (hasCarpentry) {
      const missingSpecs: { en: string; zh: string; hant: string; ja: string }[] = [];
      if (!/\b(?:ENF|E0)\b|F4星|F★★★★/i.test(text)) {
        missingSpecs.push({ en: "eco grade (ENF/E0) & board brand", zh: "板材环保等级（ENF/E0）与品牌", hant: "板材環保等級（ENF/E0）與品牌", ja: "環境等級（ENF/E0）・板材ブランド" });
      }
      if (!/投影|展开/i.test(text)) {
        missingSpecs.push({ en: "pricing basis (projection vs expanded m²)", zh: "计价方式（投影面积 vs 展开面积）", hant: "計價方式（投影面積 vs 展開面積）", ja: "積算方式（投影面積/展開面積）" });
      }
      if (!/(?:9\s*mm|18\s*mm|9厘|18厘).*?背板|背板.*?(?:9\s*mm|18\s*mm|9厘|18厘)/i.test(text)) {
        missingSpecs.push({ en: "back-panel thickness (9mm vs 5mm)", zh: "背板厚度（9mm 还是 5mm）", hant: "背板厚度（9mm 定 5mm）", ja: "背板厚み（9mm か 5mm）" });
      }
      if (!/五金|铰链|滑轨|百隆|海蒂诗|悍高|东泰|\bDTC\b/i.test(text)) {
        missingSpecs.push({ en: "hardware / hinges / slides inclusion", zh: "基础五金（铰链/滑轨）是否含在单价内", hant: "基礎五金（鉸鏈/路軌）是否包喺單價內", ja: "金物（丁番・スライドレール）の含有" });
      }
      if (missingSpecs.length > 0) {
        issues.push({
          level: "warn", code: "cn_cabinet_spec_missing", cat: "wardrobe",
          message: tr(
            `Custom cabinetry does not specify: ${missingSpecs.map((s) => s.en).join("; ")}. Get all specs and included accessories (drawers, straighteners, exposed panels) in writing before paying a deposit.`,
            `定制柜报价未写明：${missingSpecs.map((s) => s.zh).join("、")}。签约前务必写清板材品牌/环保等级、背板厚度、基础五金及抽屉/拉直器/见光板是否另计。`,
            `訂造櫃報價未寫明：${missingSpecs.map((s) => s.hant).join("、")}。簽約前務必書面列明，避免後期五金同見光板大幅加價。`,
            `造作収納の見積に未記載の項目があります：${missingSpecs.map((s) => s.ja).join("・")}。契約前に書面で明記してください。`,
          ),
        });
      }
    }

    // 4. 隐性增项项：远程费/上楼搬运费/垃圾清运费模糊写“另计”、拆旧未写含清运到物业指定点
    const hasVagueFee = /(?:远程费|上楼费|上楼搬运费|搬运费|材料搬运|垃圾清运|建渣清运|建渣外运)[^\n]{0,16}(?:另计|另算|待定|按实|不含)|(?:另计|另算)[^\n]{0,16}(?:远程费|上楼费|搬运费|清运费)/i.test(text);
    const hasDemoLine = normLines.some((l) => l.cat === "demolition");
    const demoMissingPropertyPoint = hasDemoLine && !/物业指定|指定垃圾点|清运至物业|清运到物业/i.test(text);
    if (hasVagueFee || demoMissingPropertyPoint) {
      const reasonsZh: string[] = [];
      const reasonsEn: string[] = [];
      if (hasVagueFee) {
        reasonsZh.push("远程费 / 上楼搬运费 / 垃圾清运费模糊写「另计」");
        reasonsEn.push("remote-site / carry-up / debris haulage fees marked 'extra / TBD'");
      }
      if (demoMissingPropertyPoint) {
        reasonsZh.push("拆旧未明确写清「含建筑垃圾装袋清运至物业指定堆放点」");
        reasonsEn.push("demolition does not specify bagging and hauling debris to the property-designated disposal point");
      }
      issues.push({
        level: "warn", code: "cn_hidden_addons", cat: hasDemoLine ? "demolition" : "addon",
        message: tr(
          `Hidden add-on risk: ${reasonsEn.join("; ")}. Lock these logistics & disposal fees as a fixed line item before signing.`,
          `存在隐性增项风险：${reasonsZh.join("；")}。请在签约前改为明确一口价写入合同，避免进场后临时加收搬运与清运费。`,
          `存在隱性增項風險：${reasonsZh.join("；")}。請簽約前改為一口價寫入合約。`,
          `隠れ追加工事リスク：${reasonsEn.join("；")}。契約前に固定金額で明記してください。`,
        ),
      });
    }

    // 5. 付款与质保红线：首付 > 35%、未保留 ≥5–10% 验收后尾款、水电防水质保不足 5 年
    const redlinesZh: string[] = [];
    const redlinesEn: string[] = [];
    const upfrontM =
      text.match(/(?:首付|开工款|一期款|预付款|签约定金)[^\d\n]{0,10}(\d{1,3})\s*%/i) ??
      text.match(/付款(?:方式|比例)[^\d\n]{0,12}(\d{1,2})\s*[-–/:]\s*\d{1,2}/i);
    if (upfrontM && Number(upfrontM[1]) > 35) {
      redlinesZh.push(`首付款高达 ${upfrontM[1]}%（红线 ≤ 35%，建议 30%–35% 起步）`);
      redlinesEn.push(`upfront payment is ${upfrontM[1]}% (redline ≤ 35%)`);
    }
    const retM = text.match(/(?:尾款|竣工款|验收款|质保金)[^\d\n]{0,10}(\d{1,2})\s*%/i);
    const paidBeforeAccept = /验收前付清|完工前付清|尾款\s*0\s*%/i.test(text);
    if (paidBeforeAccept || (retM && Number(retM[1]) < 5)) {
      redlinesZh.push("未保留 ≥ 5%–10% 尾款在竣工验收合格后支付");
      redlinesEn.push("does not retain ≥ 5–10% final payment after handover acceptance");
    }
    const wpWarrM = text.match(/(?:水电|防水|隐蔽工程)[^\d\n]{0,12}(?:质保|保修)[^\d\n]{0,6}(\d+)\s*年/i);
    if (wpWarrM && Number(wpWarrM[1]) < 5) {
      redlinesZh.push(`水电/防水质保仅 ${wpWarrM[1]} 年（国家《住宅室内装饰装修管理办法》规定防渗漏最低 5 年）`);
      redlinesEn.push(`MEP/waterproofing warranty is only ${wpWarrM[1]} year(s) (statutory Mainland China minimum is 5 years)`);
    }
    if (redlinesZh.length > 0) {
      issues.push({
        level: "risk", code: "cn_payment_warranty_redline",
        message: tr(
          `Payment & warranty redlines triggered: ${redlinesEn.join("; ")}. Amend the contract before signing.`,
          `触发付款与质保红线：${redlinesZh.join("；")}。签约前请书面修改为「首付 ≤ 35%、留 ≥ 5%–10% 验收尾款、水电防水质保 ≥ 5 年」。`,
          `觸發付款與質保紅線：${redlinesZh.join("；")}。簽約前請書面修改條款。`,
          `支払・保証の注意項目：${redlinesEn.join("；")}。契約前に条件を修正してください。`,
        ),
      });
    }
  }

  // Vague "actual site measurement / provisional / unit-only" add-on trap
  const vagueLines = normLines.filter((l) => /actual\s*(?:site\s*)?measur|as\s*per\s*site|provisional|\btbc\b|按实结算|按实际|待定|另计/i.test(l.text));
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
  const hasTiling = normLines.some((l) => l.cat === "floor_tiling" || l.cat === "wall_tiling");
  const hasWaterproof = normLines.some((l) => l.cat === "waterproofing") || /waterproof|防水/i.test(text);
  const hasDemo = normLines.some((l) => l.cat === "demolition");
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
  if (!cn && hasDemo && !/haulage|debris|disposal|clear(?:ing)?|清运|垃圾|泥头/i.test(text)) {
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
      const plannedFw = metric
        ? Math.round(ceilingWall.featureWalls.reduce((s, fw) => s + fw.lenM, 0) * 10) / 10
        : Math.round(ceilingWall.featureWalls.reduce((s, fw) => s + fw.lenM, 0) * FT_PER_M);
      if (tvRow.planned === undefined && plannedFw > 0) {
        tvRow.planned = plannedFw;
        tvRow.diff = r2(tvRow.quoted - plannedFw);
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

/** Alias exported for CN & full-trade quotation audit callers */
export const auditRenoQuote = reviewRenoQuote;

/** 中国大陆半包 + 定制示例报价单（人民币 ¥ / ㎡ / 延米，含水电按实不封顶、乳胶漆面积虚增、定制柜缺 ENF/背板说明、管理费超 8% 与首付/质保红线） */
export const SAMPLE_CN_RENO_QUOTE = `华筑精工装饰（国内半包+定制示例报价单 · 套内面积 90㎡）
1. 拆改打拆（未写含清运） 1项 = ¥3,800
2. 水电改造（预估按实结算，未封顶） 18,500元
3. 厨卫防水涂刷（淋浴墙 1.8m） 28㎡ × ¥65/㎡ = ¥1,820
4. 客餐厅及厨卫瓷砖铺贴（半包工辅） 95㎡ × ¥120/㎡ = ¥11,400
5. 轻钢龙骨石膏板吊顶 36㎡ × ¥180/㎡ = ¥6,480
6. 墙顶面乳胶漆及批腻子 340㎡ × ¥52/㎡ = ¥17,680
7. 全屋定制衣柜 22㎡ ¥1,280/㎡
8. 橱柜地柜（含石英石台面） 4.5延米 × 1,800元/延米 = 8,100元
9. 封阳台断桥铝窗 12㎡ × ¥980/㎡ = ¥11,760
10. 工程管理费（远程费及上楼搬运费另计） 1项 = ¥11,500
付款方式：首付 45%，水电完工付 45%，木瓦完工付 10%（验收前付清），水电防水质保 2 年
总计 12.0万`;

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

