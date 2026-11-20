// 给工厂的询价单（简体中文）：按工厂分组，写清规格、数量、目标价、交期、包装和带电要求。
// 商品名在目录里是繁体 / 粤语用词，这里换成内地工厂习惯的简体叫法。
import { findItem } from "./catalog";
import { CN_NAME, findMarket } from "./markets";
import { factoryRequirements } from "./rules";
import type { CatalogItem, Design } from "./types";

const TERMS: [string, string][] = [
  ["梳化", "沙发"],
  ["餐枱", "餐桌"],
  ["書枱", "书桌"],
  ["枱燈", "台灯"],
  ["地氈", "地毯"],
  ["趟門", "推拉门"],
  ["細碼", "小号"],
  ["仿雲石", "仿大理石"],
  ["雲石", "大理石"],
  ["啞白", "哑光白"],
  ["真皮", "真皮"],
];
const CHARS: Record<string, string> = Object.fromEntries(
  "兩两 動动 啞哑 圓圆 學学 實实 屜屉 層层 懸悬 書书 枱台 柵栅 櫃柜 歐欧 氈毡 燈灯 籠笼 紙纸 細细 組组 絨绒 絲丝 綠绿 網网 編编 腳脚 藝艺 視视 認认 證证 軟软 邊边 銅铜 鐵铁 門门 開开 閒闲 雙双 雲云 電电 頭头 體体 麥麦 黃黄 碼码"
    .split(" ")
    .map((p) => [p[0], p[1]]),
);

export function zhCN(trad: string): string {
  let s = trad;
  for (const [a, b] of TERMS) s = s.split(a).join(b);
  return [...s].map((c) => CHARS[c] ?? c).join("");
}

const MATERIAL: [RegExp, string][] = [
  [/solid oak/g, "橡木实木"],
  [/solid walnut/g, "北美黑胡桃实木"],
  [/solid pine/g, "松木实木"],
  [/walnut veneer/g, "胡桃木皮"],
  [/oak veneer/g, "橡木木皮"],
  [/ENF (particle )?board/g, "ENF 级刨花板"],
  [/MDF lacquer/g, "中纤板烤漆"],
  [/oak/g, "橡木"],
  [/walnut/g, "胡桃木"],
  [/pine/g, "松木"],
  [/beech/g, "榉木"],
  [/ash/g, "白蜡木"],
  [/linen/g, "亚麻"],
  [/cotton/g, "棉"],
  [/tech fabric/g, "科技布"],
  [/wool bouclé/g, "羊毛圈绒"],
  [/boucle/g, "圈绒"],
  [/top-grain leather|aniline leather|leather/g, "真皮"],
  [/paper cord/g, "纸绳编织"],
  [/marble/g, "大理石"],
  [/sintered stone/g, "岩板"],
  [/powder-coated steel/g, "喷粉钢"],
  [/steel legs|steel/g, "钢"],
  [/bamboo top/g, "竹面"],
  [/mesh/g, "网布"],
  [/aluminium/g, "铝"],
  [/rice paper|washi paper|paper/g, "纸"],
  [/brass/g, "黄铜"],
  [/glass/g, "玻璃"],
  [/rattan/g, "藤编"],
  [/fabric/g, "布艺"],
  [/wool/g, "羊毛"],
  [/silk/g, "真丝"],
  [/jute/g, "黄麻"],
  [/polyester/g, "涤纶"],
  [/lacquered/g, "烤漆"],
  [/ \+ /g, " + "],
  [/, /g, "，"],
];
export const materialCN = (m: string) => MATERIAL.reduce((s, [re, to]) => s.replace(re, to), m);

export type RfqLine = { item: CatalogItem; nameCN: string; qty: number; target: number };
export type Rfq = { no: string; factory: string; city: string; lines: RfqLine[]; requirements: string[]; leadDays: number; text: string };

/** 目标价：示意出厂价打九二折，取整到 10 元，给业主留出议价空间 */
export const targetPrice = (it: CatalogItem) => Math.round((it.priceCny * 0.92) / 10) * 10;

/** 方案 id 的 8 位摘要（FNV-1a）。询价单发给工厂，单号里不能出现方案 id，否则凭单号就能打开整个方案。 */
export function designTag(designId: string): string {
  let h = 0x811c9dc5;
  for (const ch of `kanshan-rfq:${designId}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).toUpperCase().padStart(8, "0");
}

/** 询价单号：方案摘要 + 工厂序号（按工厂第一次出现的顺序） */
export const rfqNo = (designId: string, i: number) => `RFQ-${designTag(designId)}-${String(i).padStart(2, "0")}`;

export function buildRfqs(d: Design, opts: { replyUrl?: (no: string) => string } = {}): Rfq[] {
  const m = findMarket(d.market)!;
  const qty = new Map<string, number>();
  for (const p of d.placements) qty.set(p.itemId, (qty.get(p.itemId) ?? 0) + 1);
  const byFactory = new Map<string, RfqLine[]>();
  for (const [id, n] of qty) {
    const it = findItem(id);
    if (!it) continue;
    const list = byFactory.get(it.factory) ?? [];
    list.push({ item: it, nameCN: it.name["zh-Hans"] ?? zhCN(it.name["zh-Hant"]), qty: n, target: targetPrice(it) });
    byFactory.set(it.factory, list);
  }
  let i = 0;
  return [...byFactory].map(([factory, lines]) => {
    i++;
    const no = rfqNo(d.id, i);
    const city = lines[0].item.city;
    const lead = Math.max(...lines.map((l) => l.item.leadDays));
    const wood = lines.some((l) => /oak|walnut|pine|beech|ash|wood/i.test(l.item.material));
    const electric = lines.filter((l) => l.item.electric);
    const humid = m.humid;
    const req = [
      `交期：请确认 ${lead} 天内可出货（以收到定金起算），并注明大货生产周期。`,
      "包装：出口五层瓦楞纸箱 + 护角 + 珍珠棉；单件毛重超过 30kg 或易碎件加打木架。请提供每箱尺寸、毛重和体积（装箱单）。",
      "木质包装（托盘、木架）须符合 ISPM-15，经热处理或熏蒸并带 IPPC 标识，否则目的港可能拒收。",
      ...(wood ? [`实木件：目的地${humid ? "湿热" : "气候与国内不同"}，请控制含水率在 10%–12%，并说明防开裂处理和油漆类型（是否为 E0/E1 环保级）。`] : []),
      ...electric.map(
        (l) =>
          `带电产品「${l.nameCN}」：目的地${CN_NAME[m.code] ?? m.code}电压 ${m.voltage}，插头请改为 ${m.plug}；请提供 ${m.electricCert} 认证证书，没有的话请说明可否办理及费用。`,
      ),
      ...factoryRequirements(lines.map((l) => l.item), m, d.household),
      "验货：出货前请提供大货实拍和开箱视频（尺寸、颜色、五金、包装），买方可能安排第三方或视频验货，合格后付尾款。",
      "送货：送至广州/佛山的拼箱集货仓（地址另行提供），外箱唛头写明订单号和箱号。",
      "报价请包含：含税出厂单价、起订量（MOQ）、包装尺寸与体积、付款方式（建议 30% 定金，70% 验货合格后付清）、报价有效期，以及面料/木色小样。",
      ...(opts.replyUrl ? [`在线回价：请打开 ${opts.replyUrl(no)} 逐项填写单价和条件（也可以直接回复微信）。`] : []),
    ];
    const text = [
      `【询价单】${no}`,
      `致：${factory.replace(" (sample)", "")}（${city}）`,
      `项目：海外业主整屋家具配套，目的地 ${CN_NAME[m.code] ?? m.code}，总数量 ${lines.reduce((s, l) => s + l.qty, 0)} 件`,
      "",
      "序号 | 型号 | 品名 | 规格（宽×深×高 cm） | 材质 | 数量 | 目标出厂价（元/件）",
      ...lines.map(
        (l, k) =>
          `${k + 1} | ${l.item.id} | ${l.nameCN} | ${Math.round(l.item.w * 100)}×${Math.round(l.item.d * 100)}×${Math.round(l.item.h * 100)} | ${materialCN(l.item.material)} | ${l.qty} | ${l.target}`,
      ),
      "",
      "要求：",
      ...req.map((r, k) => `${k + 1}. ${r}`),
      "",
      "（本询价单由看山家装生成；目录与价格为示意数据，请以工厂正式报价为准。）",
    ].join("\n");
    return { no, factory: factory.replace(" (sample)", ""), city, lines, requirements: req, leadDays: lead, text };
  });
}
