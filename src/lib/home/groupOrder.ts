// 同楼盘拼单（纯计算）：几户约好截单日，到期把各户方案合并成一份按工厂分组的询价单，一起生产、一起走一批货。
// 对工厂只给合计数量和匿名户号（A、B、C…）；对楼盘里的其他人只给户数和合计体积，不给任何一户的明细。
import { computeBudget } from "./budget";
import { buildCabinetBom } from "./cabinet";
import { BOARD_MATERIAL_LABEL, CABINET_KIND_LABEL } from "./cabinet/presets";
import { fclBreakEven } from "./community";
import { findItem } from "./catalog";
import { findMarket, CN_NAME, isDomesticMarket } from "./markets";
import { freightFor } from "./pool";
import { CABINET_FACTORY_NAME, targetPrice } from "./rfq";
import type { Design } from "./types";

export type GroupOrder = { id: string; estateId: string; cutoff: string; createdAt: number; creatorHome: string };
export type GroupMember = { homeId: string; design: Design };

export const groupStatus = (g: Pick<GroupOrder, "cutoff">, today: string) => (today > g.cutoff ? "closed" : "open");

export const householdCode = (i: number) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : "");

export type GroupSummary = {
  id: string;
  cutoff: string;
  status: "open" | "closed";
  households: number;
  cbm: number;
  mode: "LCL" | "FCL";
  fcl20: number;
  fcl40: number;
  groupCny: number;
  soloCny: number;
  savingPerHouseholdCny: number;
  fclFromCbm: number; // 整柜开始比拼箱便宜的体积
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function summarise(g: GroupOrder, members: GroupMember[], market: string, today: string): GroupSummary {
  const cbms = members.map((m) => computeBudget(m.design.placements, market, m.design.quotes).cbm).filter((c) => c > 0);
  const cbm = r2(cbms.reduce((s, c) => s + c, 0));
  const group = freightFor(cbm, market);
  const soloCny = r2(cbms.reduce((s, c) => s + freightFor(c, market).cny, 0));
  return {
    id: g.id, cutoff: g.cutoff, status: groupStatus(g, today), households: members.length, cbm,
    mode: group.mode, fcl20: group.fcl20, fcl40: group.fcl40, groupCny: r2(group.cny), soloCny,
    savingPerHouseholdCny: cbms.length ? r2((soloCny - group.cny) / cbms.length) : 0,
    fclFromCbm: fclBreakEven(market),
  };
}

export type GroupRfqLine = {
  itemId: string;
  nameCN: string;
  total: number;
  byHousehold: Record<string, number>;
  targetCny?: number;
  size?: string;
  material?: string;
  color?: string;
};
export type GroupRfq = { factory: string; city: string; text: string; lines: GroupRfqLine[] };

type CachedGroupCabItem = {
  key: string;
  nameCN: string;
  size: string;
  material: string;
  color: string;
  targetCny: number;
};

const CAB_GROUP_BOM_CACHE = new Map<string, CachedGroupCabItem[]>();
const CAB_GROUP_BOM_CACHE_MAX = 500;

function getGroupCabinetItems(design: Design, market: string): CachedGroupCabItem[] {
  if (!design.cabinets?.items?.length) return [];
  const cacheKey = `${design.id}:${design.updatedAt ?? 0}:${market}:${design.cabinets.items.length}`;
  if (design.updatedAt) {
    const hit = CAB_GROUP_BOM_CACHE.get(cacheKey);
    if (hit) return hit;
  }
  const bom = buildCabinetBom(design.cabinets, market);
  const totalExp = bom.decompositions.reduce((s, dec) => s + dec.expandedPanelAreaM2, 0) || 1;
  const items: CachedGroupCabItem[] = bom.decompositions.map((dec) => {
    const share = dec.expandedPanelAreaM2 / totalExp;
    const unitTarget = Math.max(200, Math.round((bom.cost.factoryDirectCny * share * 0.92) / 10) * 10);
    const kindCN = CABINET_KIND_LABEL[dec.spec.kind]["zh-Hans"];
    return {
      key: `CAB-GRP-${dec.spec.kind.toUpperCase()}`,
      nameCN: `定制${kindCN}`,
      size: `${Math.round(dec.spec.widthMm / 10)}×${Math.round(dec.spec.depthMm / 10)}×${Math.round(dec.spec.heightMm / 10)}`,
      material: BOARD_MATERIAL_LABEL[dec.spec.material]["zh-Hans"],
      color: dec.spec.doorColor,
      targetCny: unitTarget,
    };
  });
  if (design.updatedAt) {
    if (CAB_GROUP_BOM_CACHE.size >= CAB_GROUP_BOM_CACHE_MAX) {
      const oldest = CAB_GROUP_BOM_CACHE.keys().next().value;
      if (oldest !== undefined) CAB_GROUP_BOM_CACHE.delete(oldest);
    }
    CAB_GROUP_BOM_CACHE.set(cacheKey, items);
  }
  return items;
}

/** 合并询价单：按工厂分组（含成品家具 + 全屋定制柜），每款写合计数量和各户（匿名户号）数量，区分国内同小区团购与海外同楼盘拼柜 */
export function groupRfqs(
  g: GroupOrder,
  members: GroupMember[],
  market: string,
  estateName: string,
  targetFactories?: ReadonlySet<string>,
): GroupRfq[] {
  const m = findMarket(market)!;
  const domestic = isDomesticMarket(market);
  const matchesTarget = (rawFactory: string) => {
    if (!targetFactories) return true;
    const clean = rawFactory.replace(" (sample)", "").trim();
    return targetFactories.has(rawFactory) || targetFactories.has(clean);
  };
  const wantCabinet = !targetFactories || targetFactories.has(CABINET_FACTORY_NAME);
  type AccRow = {
    total: number;
    byHousehold: Record<string, number>;
    nameCN: string;
    size: string;
    material: string;
    color: string;
    targetCny: number;
    city: string;
    leadDays: number;
  };
  const byFactory = new Map<string, Map<string, AccRow>>();
  members.forEach((mem, i) => {
    const code = householdCode(i);
    for (const p of mem.design.placements) {
      const it = findItem(p.itemId);
      if (!it || !matchesTarget(it.factory)) continue;
      const items = byFactory.get(it.factory) ?? new Map<string, AccRow>();
      const row = items.get(it.id) ?? {
        total: 0,
        byHousehold: {},
        nameCN: it.name["zh-Hans"],
        size: `${Math.round(it.w * 100)}×${Math.round(it.d * 100)}×${Math.round(it.h * 100)}`,
        material: it.material,
        color: it.color,
        targetCny: targetPrice(it),
        city: it.city,
        leadDays: it.leadDays,
      };
      row.total++;
      row.byHousehold[code] = (row.byHousehold[code] ?? 0) + 1;
      items.set(it.id, row);
      byFactory.set(it.factory, items);
    }
    // P1-4: Include custom cabinets in same-estate / same-compound group orders (skip when targetFactories excludes cabinet factory)
    if (wantCabinet && mem.design.cabinets?.items?.length) {
      const cabRows = getGroupCabinetItems(mem.design, market);
      const cabItems = byFactory.get(CABINET_FACTORY_NAME) ?? new Map<string, AccRow>();
      for (const ci of cabRows) {
        const row = cabItems.get(ci.key) ?? {
          total: 0,
          byHousehold: {},
          nameCN: ci.nameCN,
          size: ci.size,
          material: ci.material,
          color: ci.color,
          targetCny: ci.targetCny,
          city: "佛山顺德",
          leadDays: 25,
        };
        row.total++;
        row.byHousehold[code] = (row.byHousehold[code] ?? 0) + 1;
        cabItems.set(ci.key, row);
      }
      byFactory.set(CABINET_FACTORY_NAME, cabItems);
    }
  });
  const dest = CN_NAME[market] ?? m.name["zh-Hans"];
  const codes = members.map((_, i) => householdCode(i)).join("、");
  return [...byFactory].map(([factory, items]) => {
    const entries = [...items.entries()];
    const lines: GroupRfqLine[] = entries.map(([itemId, r]) => ({
      itemId,
      nameCN: r.nameCN,
      total: r.total,
      byHousehold: r.byHousehold,
      targetCny: r.targetCny,
      size: r.size,
      material: r.material,
      color: r.color,
    }));
    const city = entries[0]?.[1].city ?? "佛山顺德";
    const lead = Math.max(...entries.map(([, r]) => r.leadDays));
    const text = [
      domestic
        ? `【同小区团购拼单】${estateName} · ${members.length} 户合并直采 · 佛山专线发往${dest}`
        : `【拼单询价】${estateName} · ${members.length} 户合并下单 · 送往${dest}`,
      `致：${factory}（${city}）`,
      "",
      "| 型号 | 品名 | 合计数量 | 各户数量 | 单件目标价（元） |",
      "|---|---|---|---|---|",
      ...lines.map((l) => {
        const per = Object.entries(l.byHousehold).map(([c, n]) => `${c}×${n}`).join(" ");
        return `| ${l.itemId} | ${l.nameCN}（${l.size}cm） | ${l.total} | ${per} | ${l.targetCny ?? 0} |`;
      }),
      "",
      "要求：",
      `1. 数量是 ${members.length} 户合计，请按数量报阶梯价（单户价 / 合并价），并注明起订量。`,
      domestic
        ? `2. 按户分开防撞打包：每箱贴户号与分房安装编码贴（${codes}），安排同小区专车集中配送并预约师傅上门复尺安装。`
        : `2. 按户分开包装：每箱外箱贴户号标签（${codes}），装箱单按户分开列，方便到港后分别派送。`,
      `3. 交期：截单日 ${g.cutoff} 后统一付定金，请确认 ${lead} 天内可${domestic ? "完成生产并发运" : "出货"}。`,
      domestic
        ? "4. 国内直发无需出口熏蒸；板材锁死 ENF 级环保标准，防撞护角打包、上门安装与质保条款同各户单独询价单。"
        : "4. 包装、熏蒸（ISPM-15）、实木含水率、电器插头和认证要求同各户单独询价单。",
      "",
      "备注：本单由看山家装汇总，户号为匿名编号；目录与目标价为示意数据，以工厂正式报价为准。",
    ].join("\n");
    return { factory, city, text, lines };
  });
}
