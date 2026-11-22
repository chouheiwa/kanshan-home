// 工厂工作台的数据加载：从签发过的询价单 token、方案、拼单、口碑里取数，交给 factoryInbox 的纯函数整理。
import { CATALOG } from "./catalog";
import { findEstate } from "./estateStore";
import { factoryStats } from "./factoryReviews";
import { catalogFactories, deskBrief, factoryGroups, factoryInbox, inboxInsights, inboxStats, type InboxSource } from "./factoryInbox";
import { allGroups, groupMembers, issuedRfqs, loadDesign, loadFactoryGroupQuotes } from "./store";
import type { Design } from "./types";

export async function loadFactoryDesk(factory: string, today = new Date().toISOString().slice(0, 10)) {
  const info = catalogFactories(CATALOG).find((f) => f.factory === factory);
  // 拼单：每个方案属于哪个拼单（户数、截单日），以及有这家工厂款式的合并数量
  const groups = [];
  const inGroup = new Map<string, { households: number; cutoff: string }>();
  for (const g of allGroups()) {
    const members = await groupMembers(g.id);
    const estate = findEstate(g.estateId);
    if (!estate || !members.length) continue;
    for (const m of members) if (members.length > 1) inGroup.set(m.design.id, { households: members.length, cutoff: g.cutoff });
    groups.push({ g, members, market: estate.market, estate: estate.name["zh-Hans"] });
  }
  const cache = new Map<string, Design | null>();
  const sources: InboxSource[] = [];
  for (const t of issuedRfqs()) {
    if (!cache.has(t.designId)) cache.set(t.designId, await loadDesign(t.designId));
    const design = cache.get(t.designId);
    if (!design) continue;
    if (!design.placements.length && !t.snapshot) continue;
    sources.push({
      design,
      rfqNo: t.rfqNo,
      token: t.token,
      issuedAt: t.issuedAt,
      estate: findEstate(design.estateId)?.name["zh-Hans"],
      group: inGroup.get(design.id),
      snapshot: t.snapshot,
    });
  }
  const rfqs = factoryInbox(factory, sources, today);
  const fg = factoryGroups(factory, groups, today, loadFactoryGroupQuotes(factory));
  return { factory, city: info?.city, catalogItems: info?.items ?? 0, rfqs, stats: inboxStats(rfqs), insights: inboxInsights(rfqs), groups: fg, brief: deskBrief(rfqs, fg), reviews: factoryStats(factory) };
}
