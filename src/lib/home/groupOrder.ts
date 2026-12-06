// 同楼盘拼单（纯计算）：几户约好截单日，到期把各户方案合并成一份按工厂分组的询价单，一起生产、一起走一批货。
// 对工厂只给合计数量和匿名户号（A、B、C…）；对楼盘里的其他人只给户数和合计体积，不给任何一户的明细。
import { computeBudget } from "./budget";
import { fclBreakEven } from "./community";
import { findItem } from "./catalog";
import { findMarket, CN_NAME } from "./markets";
import { freightFor } from "./pool";
import { targetPrice } from "./rfq";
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

/** 合并询价单：按工厂分组，每款写合计数量和各户（匿名户号）数量，要求按户分开包装贴标签、报阶梯价 */
export function groupRfqs(g: GroupOrder, members: GroupMember[], market: string, estateName: string): GroupRfq[] {
  const m = findMarket(market)!;
  const byFactory = new Map<string, Map<string, { total: number; byHousehold: Record<string, number> }>>();
  members.forEach((mem, i) => {
    const code = householdCode(i);
    for (const p of mem.design.placements) {
      const it = findItem(p.itemId);
      if (!it) continue;
      const items = byFactory.get(it.factory) ?? new Map();
      const row = items.get(it.id) ?? { total: 0, byHousehold: {} };
      row.total++;
      row.byHousehold[code] = (row.byHousehold[code] ?? 0) + 1;
      items.set(it.id, row);
      byFactory.set(it.factory, items);
    }
  });
  const dest = CN_NAME[market] ?? m.name["zh-Hans"];
  const codes = members.map((_, i) => householdCode(i)).join("、");
  return [...byFactory].map(([factory, items]) => {
    const lines = [...items].map(([itemId, r]) => {
      const it = findItem(itemId)!;
      return { itemId, nameCN: it.name["zh-Hans"], total: r.total, byHousehold: r.byHousehold };
    });
    const city = findItem(lines[0].itemId)!.city;
    const lead = Math.max(...lines.map((l) => findItem(l.itemId)!.leadDays));
    const text = [
      `【拼单询价】${estateName} · ${members.length} 户合并下单 · 送往${dest}`,
      `致：${factory}（${city}）`,
      "",
      "| 型号 | 品名 | 合计数量 | 各户数量 | 单件目标价（元） |",
      "|---|---|---|---|---|",
      ...lines.map((l) => {
        const it = findItem(l.itemId)!;
        const per = Object.entries(l.byHousehold).map(([c, n]) => `${c}×${n}`).join(" ");
        return `| ${l.itemId} | ${l.nameCN}（${Math.round(it.w * 100)}×${Math.round(it.d * 100)}×${Math.round(it.h * 100)}cm） | ${l.total} | ${per} | ${targetPrice(it)} |`;
      }),
      "",
      "要求：",
      `1. 数量是 ${members.length} 户合计，请按数量报阶梯价（单户价 / 合并价），并注明起订量。`,
      `2. 按户分开包装：每箱外箱贴户号标签（${codes}），装箱单按户分开列，方便到港后分别派送。`,
      `3. 交期：截单日 ${g.cutoff} 后统一付定金，请确认 ${lead} 天内可出货。`,
      "4. 包装、熏蒸（ISPM-15）、实木含水率、电器插头和认证要求同各户单独询价单。",
      "",
      "备注：本单由看山家装汇总，户号为匿名编号；目录与目标价为示意数据，以工厂正式报价为准。",
    ].join("\n");
    return { factory, city, text, lines };
  });
}
