// 同楼盘社群：把同一楼盘的房屋放在一起看。全部是匿名聚合，不显示任何一户的名字、方案或价格明细。
// 少于 MIN_SHOWN 户的统计（选款、预算中位数）不显示，避免倒推出某一户的选择。
import { computeBudget } from "./budget";
import { findItem } from "./catalog";
import { findMarket } from "./markets";
import { freightFor } from "./pool";
import { buildTimeline } from "./timeline";
import { suggestedMoveIn, type Estate } from "./estates";
import type { Design, Home } from "./types";

export const MIN_SHOWN = 2;

export type EstateMember = { home: Home; plan?: Design }; // plan：这户最近改过、有家具的方案
export type Pick = { category: string; itemId: string; count: number; of: number };
export type LayoutInsight = {
  floorplanId: string;
  households: number;
  withPlan: number;
  picks: Pick[]; // 同户型里至少 MIN_SHOWN 户选了同一款
  medianLocal?: number; // 同户型到岸价中位数（至少 MIN_SHOWN 户才给）
};
export type EstateInsights = {
  estateId: string;
  market: string;
  currency: string;
  households: number;
  withPlan: number;
  layouts: LayoutInsight[];
  pool: { households: number; cbm: number; mode: "LCL" | "FCL"; fcl20: number; fcl40: number; fill: number; groupCny: number; soloCny: number; savingPerHouseholdCny: number; fclFromCbm: number } | null;
  /** 一起走一批货：按建议入住日和全楼盘最慢的交期倒推的最晚询价日 */
  groupDeadline: { moveIn: string; latestRfq: string; latestOrder: string; leadDays: number } | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** 整柜开始比拼箱便宜的体积（立方米）：拼箱按体积线性计价，凑不到这个量，几户一起走也省不了运费 */
export function fclBreakEven(market: string): number {
  for (let c = 1; c <= 120; c += 0.5) if (freightFor(c, market).mode === "FCL") return c;
  return 120;
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** 每间屋取最近改过、有家具的方案 */
export function latestPlan(designs: Design[]): Design | undefined {
  return designs.filter((d) => d.placements.length).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
}

export function estateInsights(estate: Estate, members: EstateMember[], today?: string): EstateInsights {
  const m = findMarket(estate.market)!;
  const planned = members.filter((x) => x.plan);
  const budgets = new Map(planned.map((x) => [x.home.id, computeBudget(x.plan!.placements, estate.market, x.plan!.quotes)]));

  const layouts: LayoutInsight[] = estate.layouts.map((l) => {
    const inLayout = members.filter((x) => x.home.floorplanId === l.floorplanId);
    const withPlan = inLayout.filter((x) => x.plan);
    // 每户每款只算一次；分母 = 同户型里这个品类有家具的户数
    const byItem = new Map<string, number>();
    const byCategory = new Map<string, number>();
    for (const x of withPlan) {
      const items = new Set(x.plan!.placements.map((p) => p.itemId));
      const cats = new Set<string>();
      for (const id of items) {
        const it = findItem(id);
        if (!it) continue;
        byItem.set(id, (byItem.get(id) ?? 0) + 1);
        cats.add(it.category);
      }
      for (const c of cats) byCategory.set(c, (byCategory.get(c) ?? 0) + 1);
    }
    const best = new Map<string, Pick>();
    for (const [itemId, count] of byItem) {
      const it = findItem(itemId)!;
      if (count < MIN_SHOWN) continue;
      const prev = best.get(it.category);
      if (!prev || count > prev.count) best.set(it.category, { category: it.category, itemId, count, of: byCategory.get(it.category) ?? count });
    }
    const totals = withPlan.map((x) => budgets.get(x.home.id)!.totalLocal);
    return {
      floorplanId: l.floorplanId,
      households: inLayout.length,
      withPlan: withPlan.length,
      picks: [...best.values()].sort((a, b) => b.count / b.of - a.count / a.of || b.count - a.count),
      medianLocal: totals.length >= MIN_SHOWN ? Math.round(median(totals)) : undefined,
    };
  });

  let pool: EstateInsights["pool"] = null;
  const cbms = planned.map((x) => budgets.get(x.home.id)!.cbm).filter((c) => c > 0);
  if (cbms.length >= MIN_SHOWN) {
    const cbm = r2(cbms.reduce((s, c) => s + c, 0));
    const group = freightFor(cbm, estate.market);
    const soloCny = r2(cbms.reduce((s, c) => s + freightFor(c, estate.market).cny, 0));
    pool = { households: cbms.length, cbm, mode: group.mode, fcl20: group.fcl20, fcl40: group.fcl40, fill: r2(group.fill), groupCny: r2(group.cny), soloCny, savingPerHouseholdCny: r2((soloCny - group.cny) / cbms.length), fclFromCbm: fclBreakEven(estate.market) };
  }

  let groupDeadline: EstateInsights["groupDeadline"] = null;
  if (planned.length) {
    const leadDays = Math.max(...[...budgets.values()].map((b) => b.leadDays));
    const moveIn = suggestedMoveIn(estate);
    const t = buildTimeline({ leadDays, market: estate.market }, moveIn, today);
    groupDeadline = { moveIn, latestRfq: t.latestRfq, latestOrder: t.latestOrder, leadDays };
  }

  return { estateId: estate.id, market: estate.market, currency: m.currency, households: members.length, withPlan: planned.length, layouts, pool, groupDeadline };
}
