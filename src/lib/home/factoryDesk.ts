// 工厂工作台的数据加载：从签发过的询价单 token、方案、拼单、口碑里取数，交给 factoryInbox 的纯函数整理。
import { CATALOG } from "./catalog";
import { findEstate } from "./estateStore";
import { factoryStats } from "./factoryReviews";
import { catalogFactories, deskBrief, factoryGroups, factoryInbox, inboxInsights, inboxStats, type InboxSource } from "./factoryInbox";
import { allGroups, groupMembersBatch, issuedRfqs, loadDesignsByIds, loadFactoryGroupQuotes } from "./store";

export async function loadFactoryDesk(factory: string, today = new Date().toISOString().slice(0, 10)) {
  const info = catalogFactories(CATALOG).find((f) => f.factory === factory);
  // 拼单：批量单次 JOIN 查出所有拼单成员（消除 G×M 次 N+1 查询）
  const rawGroups = allGroups();
  const membersByGroup = await groupMembersBatch(rawGroups.map((g) => g.id));
  const groups = [];
  const inGroup = new Map<string, { households: number; cutoff: string }>();
  for (const g of rawGroups) {
    const members = membersByGroup.get(g.id) ?? [];
    const estate = findEstate(g.estateId);
    if (!estate || !members.length) continue;
    for (const m of members) if (members.length > 1) inGroup.set(m.design.id, { households: members.length, cutoff: g.cutoff });
    groups.push({ g, members, market: estate.market, estate: estate.name["zh-Hans"] });
  }
  // 询价单：走 rfq_tokens.factory 索引只取本厂（+ 兼容旧版未填 factory 的行），并批量读取涉及的方案
  const tokens = issuedRfqs(factory);
  const designs = await loadDesignsByIds(tokens.map((t) => t.designId));
  const sources: InboxSource[] = [];
  for (const t of tokens) {
    const design = designs.get(t.designId);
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
