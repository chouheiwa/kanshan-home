// 工厂工作台的数据加载：按已认证工厂（factory_id / catalog_key）加载本厂询价单、拼单、排产履约订单、口碑与需求洞察。
// 严格执行跨境最小信息隔离：任何返回字段绝不含业主姓名、电话、邮箱、地址、designId、homeId 或 ownerSid。
import { CATALOG } from "./catalog";
import { findEstate } from "./estateStore";
import { factoryStats } from "./factoryReviews";
import {
  catalogFactories,
  deskBrief,
  factoryGroups,
  factoryInbox,
  inboxInsights,
  inboxStats,
  type InboxSource,
} from "./factoryInbox";
import {
  allGroups,
  groupMembersBatch,
  issuedRfqs,
  loadDesignsByIds,
  loadFactoryGroupQuotes,
  loadFactoryTemplate,
} from "./store";
import {
  listFactoryOrders,
  resolveFactoryCatalogKeys,
  type FactoryOrderPublic,
  type FactoryRecord,
} from "../factoryAuth";

export async function loadFactoryDesk(factory: string | string[], today = new Date().toISOString().slice(0, 10)) {
  const keys = Array.isArray(factory)
    ? [...new Set(factory.map((f) => f.trim()).filter(Boolean))]
    : [factory.trim()].filter(Boolean);
  const primaryFactory = keys[0] ?? (typeof factory === "string" ? factory : "");
  const allCatalogFactories = catalogFactories(CATALOG);
  const matchedInfos = allCatalogFactories.filter((f) => keys.includes(f.factory));
  const info = matchedInfos[0];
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
  // 询价单：走 rfq_tokens.factory 索引只取本厂多 catalogKeys（+ 兼容旧版未填 factory 的行），并批量读取涉及的方案
  const tokens = issuedRfqs(keys.length ? keys : primaryFactory);
  const designs = await loadDesignsByIds(tokens.map((t) => t.designId));
  const sources: InboxSource[] = [];
  for (const t of tokens) {
    const design = designs.get(t.designId);
    if (!design) continue;
    const hasMaterialConfig = Boolean(
      (design.surfaceFinishes &&
        (Object.keys(design.surfaceFinishes.walls ?? {}).length > 0 ||
          Object.keys(design.surfaceFinishes.floors ?? {}).length > 0)) ||
        (design.tiling &&
          (Object.keys(design.tiling.rooms ?? {}).length > 0 ||
            Object.keys(design.tiling.walls ?? {}).length > 0)) ||
        design.openings?.items?.length,
    );
    if (!design.placements.length && !design.cabinets?.items?.length && !hasMaterialConfig && !t.snapshot) continue;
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
  const rfqs = factoryInbox(keys.length ? keys : primaryFactory, sources, today);
  const fg = factoryGroups(keys.length ? keys : primaryFactory, groups, today, loadFactoryGroupQuotes(keys.length ? keys : primaryFactory));
  return {
    factory: primaryFactory,
    city: info?.city,
    catalogItems: matchedInfos.reduce((s, f) => s + f.items, 0),
    rfqs,
    stats: inboxStats(rfqs),
    insights: inboxInsights(rfqs),
    groups: fg,
    brief: deskBrief(rfqs, fg),
    reviews: factoryStats(primaryFactory),
  };
}

export type AuthenticatedFactoryDeskPayload = Awaited<ReturnType<typeof loadFactoryDesk>> & {
  factoryProfile: FactoryRecord;
  catalogKey: string;
  catalogKeys: string[];
  orders: FactoryOrderPublic[];
  template: ReturnType<typeof loadFactoryTemplate>;
  privacyShield: {
    mode: "strict_minimal_b2b";
    label: string;
    hiddenFields: string[];
    visibleScope: string[];
  };
};

/** 认证版工厂工作台加载：严格按登录工厂的 factory_id 与多 catalog_keys 隔离，汇总询价、拼单、排产订单与脱敏保护声明 */
export async function loadAuthenticatedFactoryDesk(
  factoryProfile: FactoryRecord,
  today = new Date().toISOString().slice(0, 10),
): Promise<AuthenticatedFactoryDeskPayload> {
  const catalogKeys = resolveFactoryCatalogKeys(factoryProfile);
  const catalogKey = catalogKeys[0] || factoryProfile.name;
  const base = await loadFactoryDesk(catalogKeys, today);
  const orders = listFactoryOrders(factoryProfile.id);
  const template = loadFactoryTemplate(catalogKeys);
  return {
    ...base,
    factory: factoryProfile.name,
    city: factoryProfile.city || base.city,
    factoryProfile,
    catalogKey,
    catalogKeys,
    orders,
    template,
    privacyShield: {
      mode: "strict_minimal_b2b",
      label: "跨境最小信息隔离 · 业主隐私已脱敏",
      hiddenFields: ["业主姓名与联系方式", "手机号 / 邮箱", "门牌号与街道地址", "方案 ID / 房屋 ID", "访客会话 SID"],
      visibleScope: ["目的地与合规规范（海外电压插头或国内直发入户）", "楼盘/小区名（用于同盘拼单）", "家具/柜体尺寸、板材色号与工艺", "开料板数、五金与交期"],
    },
  };
}
