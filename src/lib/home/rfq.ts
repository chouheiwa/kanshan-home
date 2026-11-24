// 给工厂的询价单（简体中文）：按工厂分组，写清规格、数量、目标价、交期、包装和带电要求。
// 商品名在目录里是繁体 / 粤语用词，这里换成内地工厂习惯的简体叫法。
import { findItem } from "./catalog";
import { buildCabinetBom } from "./cabinet"; // Stage 3
import { BOARD_MATERIAL_LABEL, CABINET_KIND_LABEL, DOOR_STYLE_LABEL, HARDWARE_TIER_LABEL } from "./cabinet/presets"; // Stage 3
import { CN_NAME, findMarket } from "./markets";
import { factoryRequirements } from "./rules";
import type { CatalogItem, Design, Household, Market, RfqSnapshot, RfqSnapshotLine } from "./types";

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
  [/solid ash/g, "白蜡木实木"],
  [/solid beech/g, "榉木实木"],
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
  const out: Rfq[] = [...byFactory].map(([factory, lines]) => {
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
  // Stage 3: Append custom cabinet factory RFQ when design has configured cabinets
  const cabRfq = buildCabinetRfq(d, i + 1, opts);
  if (cabRfq) out.push(cabRfq);
  return out;
}

// Stage 3: Custom cabinet factory RFQ builder (cleanly appended when design.cabinets has items)
export const CABINET_FACTORY_NAME = "佛山顺德全屋定制板式厂";

function cabinetMaterialTag(m: string): string {
  switch (m) {
    case "plywood_multi":
      return "ENF 多层实木板";
    case "osb_enf":
      return "ENF 级欧松板 (OSB)";
    case "mdf_lacquer":
      return "MDF lacquer";
    case "solid_oak":
      return "solid oak";
    default:
      return "ENF particle board";
  }
}

export function buildCabinetRfq(d: Design, index: number, opts: { replyUrl?: (no: string) => string } = {}): Rfq | null {
  if (!d.cabinets?.items?.length) return null;
  const m = findMarket(d.market)!;
  const bom = buildCabinetBom(d.cabinets, d.market);
  const no = rfqNo(d.id, index);
  const city = "佛山顺德";
  const lead = 25;
  const totalExp = bom.decompositions.reduce((s, dec) => s + dec.expandedPanelAreaM2, 0) || 1;

  const lines: RfqLine[] = bom.decompositions.map((dec) => {
    const share = dec.expandedPanelAreaM2 / totalExp;
    const priceCny = Math.max(200, Math.round((bom.cost.factoryDirectCny * share) / 10) * 10);
    const cbm = Math.max(0.05, Math.round(bom.flatPackCbm * share * 100) / 100);
    const kindCN = CABINET_KIND_LABEL[dec.spec.kind]["zh-Hans"];
    const nameCN = dec.spec.name ? `${kindCN}（${dec.spec.name}）` : `${kindCN} ${Math.round(dec.spec.widthMm / 10)}cm`;
    const id = `CAB-CUSTOM-${dec.spec.id.toUpperCase()}`;
    const item: CatalogItem = {
      id,
      category: dec.spec.kind === "wardrobe" ? "wardrobe" : "cabinet",
      shape: dec.spec.kind === "wardrobe" ? "wardrobe" : "cabinet",
      name: {
        en: dec.spec.name || CABINET_KIND_LABEL[dec.spec.kind].en,
        "zh-Hans": nameCN,
        "zh-Hant": dec.spec.name || CABINET_KIND_LABEL[dec.spec.kind]["zh-Hant"],
        ja: dec.spec.name || CABINET_KIND_LABEL[dec.spec.kind].ja,
      },
      styles: ["modern"],
      w: dec.spec.widthMm / 1000,
      d: dec.spec.depthMm / 1000,
      h: dec.spec.heightMm / 1000,
      color: dec.spec.doorColor,
      material: cabinetMaterialTag(dec.spec.material),
      priceCny,
      factory: CABINET_FACTORY_NAME,
      city,
      leadDays: lead,
      cbm,
      wallAligned: true,
    };
    return { item, nameCN, qty: 1, target: targetPrice(item) };
  });

  const boardFmt = bom.layout.boardFormat;
  const hwText = bom.hardwareSummary
    .map((h) => `${h.label["zh-Hans"]}×${h.qty}${h.unit["zh-Hans"]}`)
    .join("，");
  const specSummary = bom.settings.items
    .map(
      (c, idx) =>
        `#${idx + 1} ${CABINET_KIND_LABEL[c.kind]["zh-Hans"]}（${BOARD_MATERIAL_LABEL[c.material]["zh-Hans"]} / ${DOOR_STYLE_LABEL[c.doorStyle]["zh-Hans"]} / ${HARDWARE_TIER_LABEL[c.hardwareTier]["zh-Hans"]} / 背板 ${c.backThicknessMm}mm）`,
    )
    .join("；");

  const req = [
    `板材开料：按 ${boardFmt.widthMm}×${boardFmt.lengthMm}mm 原板排料共需 ${bom.totalSheets} 张（柜体 ${bom.layout.byGroup.carcass.sheets} 张 / 门板 ${bom.layout.byGroup.door.sheets} 张 / 背板 ${bom.layout.byGroup.back.sheets} 张，利用率 ${bom.layout.overallUtilizationPct}%），随单附 DXF 排料图与 CSV 板件清单。`,
    `封边工艺：PUR 封边共 ${bom.totalEdgeBandingM} 米（柜体 1mm / 门板四边 2mm 同色激光/PUR 封边），背板采用插槽工艺。`,
    `五金明细：${hwText || "按标准缓冲五金配套"}。`,
    `工艺配置：${specSummary}。`,
    `平板出口包装：预估平放打包装箱体积约 ${bom.flatPackCbm} m³、毛重约 ${bom.flatPackWeightKg} kg；每块板件贴编号标签，出口五层纸箱 + 珍珠棉 + 护角，外加免熏蒸木架（ISPM-15 / IPPC 标识）。`,
    `交期与验货：请确认 ${lead} 天内完成开料封边并试装拍照验货，送至广州/佛山拼箱集货仓。`,
    ...(opts.replyUrl ? [`在线回价：请打开 ${opts.replyUrl(no)} 逐项填写单价和条件（也可以直接回复微信）。`] : []),
  ];

  const text = [
    `【定制柜体询价单】${no}`,
    `致：${CABINET_FACTORY_NAME}（${city}）`,
    `项目：海外业主全屋定制柜体（平板拆装），目的地 ${CN_NAME[m.code] ?? m.code}，共 ${lines.length} 组柜体 / ${bom.totalPanels} 块板件 / ${bom.totalSheets} 张原板`,
    "",
    "序号 | 型号 | 品名 | 规格（宽×深×高 cm） | 材质 | 数量 | 目标出厂价（元/组）",
    ...lines.map(
      (l, k) =>
        `${k + 1} | ${l.item.id} | ${l.nameCN} | ${Math.round(l.item.w * 100)}×${Math.round(l.item.d * 100)}×${Math.round(l.item.h * 100)} | ${materialCN(l.item.material)} | ${l.qty} | ${l.target}`,
    ),
    "",
    "定制生产与出口包装要求：",
    ...req.map((r, k) => `${k + 1}. ${r}`),
    "",
    "（本询价单由看山家装定制柜工坊生成；原板张数与价格为拆单估算，请以工厂复尺及正式报价为准。）",
  ].join("\n");

  return { no, factory: CABINET_FACTORY_NAME, city, lines, requirements: req, leadDays: lead, text };
}

const WOOD_RE = /oak|walnut|pine|beech|ash|wood/i;
const CAT_RISK_RE = /boucl[eé]|linen|velvet|rattan|paper cord|jute/i;
const FRAGILE_RE = /marble|sintered stone|glass/i;

/** 单件商品的车间工艺与合规标签（简体中文），让工厂逐行一眼看清该件具体要注意什么 */
export function itemSpecsCN(item: CatalogItem, market: Market, household?: Household): string[] {
  const out: string[] = [];
  if (item.electric) {
    out.push(`带电 ${market.voltage} · ${market.plug} · ${market.electricCert}`);
  }
  if (item.mattress) {
    const [mw, ml] = item.mattress;
    const match = market.beds.some((b) => Math.abs(b.w - mw) <= 3 && Math.abs(b.l - ml) <= 3);
    if (match) {
      out.push(`床垫内框 ${mw}×${ml}cm`);
    } else {
      const closest = [...market.beds].sort((a, b) => Math.abs(a.w - mw) + Math.abs(a.l - ml) - (Math.abs(b.w - mw) + Math.abs(b.l - ml)))[0];
      out.push(closest ? `标准内框 ${mw}×${ml}cm → 建议改 ${closest.name} ${closest.w}×${closest.l}cm` : `床垫内框 ${mw}×${ml}cm`);
    }
  }
  if (item.seatH) {
    const cm = Math.round(item.seatH * 100);
    out.push(`${item.shape === "bed" ? "睡面高" : "坐高"} ${cm}cm${item.arms ? " · 带扶手" : ""}`);
  } else if (item.arms) {
    out.push("带扶手");
  }
  if (WOOD_RE.test(item.material)) {
    out.push(`含水率 10–12%${market.humid ? "（湿热地区防潮）" : ""}`);
  }
  if (FRAGILE_RE.test(item.material)) {
    out.push("易碎：需打免熏蒸木架");
  }
  const members = household?.members ?? [];
  if (members.some((x) => x.age === "senior") && ["sofa", "armchair", "bed", "dining_chair"].includes(item.category)) {
    out.push("长者适用");
  }
  if (members.some((x) => x.age === "infant" || x.age === "child")) {
    if (["wardrobe", "shelf", "cabinet", "shoe_cabinet"].includes(item.category) && item.h >= 0.69) {
      out.push(market.code === "US" ? "需配防倾倒件（STURDY）" : "需配防倾倒件");
    }
    if (["coffee_table", "dining_table", "desk"].includes(item.category)) {
      out.push("建议圆角 R≥10mm");
    }
    if (item.infant || item.category === "bunk_bed") {
      out.push(market.code === "US" ? "水性漆 · 需 CPC 证书" : "儿童睡具：水性环保漆");
    }
  }
  if ((household?.cats ?? 0) > 0 && CAT_RISK_RE.test(item.material)) {
    out.push("养猫：建议换防猫抓面料");
  }
  if ((household?.dogs ?? 0) > 0 && ["sofa", "armchair"].includes(item.category)) {
    out.push("养狗：建议可拆洗套");
  }
  return out;
}

/** 捕获询价单快照（签发 / 报价时落库，防止后续方案变动导致工厂单据悄悄漂移） */
export function snapshotRfq(rfq: Rfq, marketCode: string, household?: Household): RfqSnapshot {
  const m = findMarket(marketCode)!;
  const lines: RfqSnapshotLine[] = rfq.lines.map((l) => ({
    id: l.item.id,
    nameCN: l.nameCN,
    qty: l.qty,
    target: l.target,
    size: `${Math.round(l.item.w * 100)}×${Math.round(l.item.d * 100)}×${Math.round(l.item.h * 100)}`,
    material: materialCN(l.item.material),
    color: l.item.color,
    specs: itemSpecsCN(l.item, m, household),
  }));
  return {
    no: rfq.no,
    factory: rfq.factory,
    city: rfq.city,
    market: m.code,
    leadDays: rfq.leadDays,
    lines,
    requirements: rfq.requirements.filter((r) => !r.startsWith("在线回价")),
    capturedAt: Date.now(),
  };
}

/** 从快照还原 Rfq（当业主删除了该厂所有款式时，仍能稳定查看历史单据并校验） */
export function rfqFromSnapshot(snap: RfqSnapshot): Rfq {
  const lines: RfqLine[] = snap.lines.flatMap((l) => {
    const it = findItem(l.id);
    if (it) return [{ item: it, nameCN: l.nameCN, qty: l.qty, target: l.target }];
    // Stage 3: restore custom cabinet RFQ lines cleanly from snapshot
    if (l.id.startsWith("CAB-CUSTOM-")) {
      const dims = l.size.split("×").map((n) => Number(n) / 100);
      const synth: CatalogItem = {
        id: l.id,
        category: "cabinet",
        shape: "cabinet",
        name: { en: l.nameCN, "zh-Hans": l.nameCN, "zh-Hant": l.nameCN, ja: l.nameCN },
        styles: ["modern"],
        w: dims[0] || 1.2,
        d: dims[1] || 0.6,
        h: dims[2] || 2.4,
        color: l.color || "#f0ece4",
        material: l.material,
        priceCny: Math.round(l.target / 0.92),
        factory: snap.factory,
        city: snap.city,
        leadDays: snap.leadDays,
        cbm: 0.4,
        wallAligned: true,
      };
      return [{ item: synth, nameCN: l.nameCN, qty: l.qty, target: l.target }];
    }
    return [];
  });
  return {
    no: snap.no,
    factory: snap.factory,
    city: snap.city,
    lines,
    requirements: snap.requirements,
    leadDays: snap.leadDays,
    text: "",
  };
}

export type RfqDiffChange = { itemId: string; nameCN: string; kind: "added" | "removed" | "qty"; oldQty?: number; newQty?: number };
export type RfqDiff = { removedOrder: boolean; changes: RfqDiffChange[] };

/** 对比签发/报价时的快照与方案最新询价单的差异；无差异返回 null */
export function diffRfqSnapshot(snap: RfqSnapshot, current: Rfq | undefined): RfqDiff | null {
  if (!current || current.factory !== snap.factory) {
    return {
      removedOrder: true,
      changes: snap.lines.map((l) => ({ itemId: l.id, nameCN: l.nameCN, kind: "removed", oldQty: l.qty })),
    };
  }
  const oldMap = new Map(snap.lines.map((l) => [l.id, l]));
  const curMap = new Map(current.lines.map((l) => [l.item.id, l]));
  const changes: RfqDiffChange[] = [];
  for (const [id, old] of oldMap) {
    const cur = curMap.get(id);
    if (!cur) changes.push({ itemId: id, nameCN: old.nameCN, kind: "removed", oldQty: old.qty });
    else if (cur.qty !== old.qty) changes.push({ itemId: id, nameCN: old.nameCN, kind: "qty", oldQty: old.qty, newQty: cur.qty });
  }
  for (const [id, cur] of curMap) {
    if (!oldMap.has(id)) changes.push({ itemId: id, nameCN: cur.nameCN, kind: "added", newQty: cur.qty });
  }
  return changes.length ? { removedOrder: false, changes } : null;
}
