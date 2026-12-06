// 工厂工作台的数据加载：按已认证工厂（factory_id / catalog_key）加载本厂询价单、拼单、排产履约订单、口碑与需求洞察。
// 严格执行跨境最小信息隔离：任何返回字段绝不含业主姓名、电话、邮箱、地址、designId、homeId 或 ownerSid。
import crypto from "node:crypto";
import { db } from "../db";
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
  type FactoryGroup,
  type InboxCacheWriteEntry,
  type InboxRfq,
  type InboxSource,
} from "./factoryInbox";
import {
  allGroups,
  findDesignGroupInfo,
  findIssuedRfqByNo,
  groupMembers,
  groupMembersBatch,
  issuedRfqs,
  loadDesign,
  loadDesignsWithStampByIds,
  loadFactoryGroupQuotes,
  loadFactoryTemplate,
  loadGroupById,
  loadGroupQuotes,
  saveRfqInboxCaches,
} from "./store";
import {
  listFactoryOrders,
  resolveFactoryCatalogKeys,
  type FactoryOrderPublic,
  type FactoryRecord,
  type FactorySession,
  type ListFactoryOrdersOptions,
} from "../factoryAuth";

function hasRfqEligibleContent(design: NonNullable<Awaited<ReturnType<typeof loadDesign>>>, hasSnapshot: boolean): boolean {
  if (design.placements.length || design.cabinets?.items?.length || hasSnapshot) return true;
  return Boolean(
    (design.surfaceFinishes &&
      (Object.keys(design.surfaceFinishes.walls ?? {}).length > 0 ||
        Object.keys(design.surfaceFinishes.floors ?? {}).length > 0)) ||
      (design.tiling &&
        (Object.keys(design.tiling.rooms ?? {}).length > 0 ||
          Object.keys(design.tiling.walls ?? {}).length > 0)) ||
      design.openings?.items?.length,
  );
}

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
  // 询价单：走 rfq_tokens.factory 索引只取本厂多 catalogKeys（+ 兼容旧版未填 factory 的行），并批量读取涉及的方案与物化缓存
  const tokens = issuedRfqs(keys.length ? keys : primaryFactory);
  const designsWithStamp = await loadDesignsWithStampByIds(tokens.map((t) => t.designId));
  const sources: InboxSource[] = [];
  for (const t of tokens) {
    const entry = designsWithStamp.get(t.designId);
    if (!entry) continue;
    const { design, stamp } = entry;
    if (!hasRfqEligibleContent(design, Boolean(t.snapshot))) continue;
    sources.push({
      design,
      rfqNo: t.rfqNo,
      token: t.token,
      issuedAt: t.issuedAt,
      estate: findEstate(design.estateId)?.name["zh-Hans"],
      group: inGroup.get(design.id),
      snapshot: t.snapshot,
      effectiveUpdatedAt: stamp,
      cachedDesignUpdatedAt: t.designUpdatedAt,
      cachedInboxJson: t.inboxCache,
    });
  }
  const cacheWrites: InboxCacheWriteEntry[] = [];
  const rfqs = factoryInbox(keys.length ? keys : primaryFactory, sources, today, {
    onCacheWrite: (e) => cacheWrites.push(e),
  });
  if (cacheWrites.length > 0) saveRfqInboxCaches(cacheWrites);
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
  orderOpts?: ListFactoryOrdersOptions,
): Promise<AuthenticatedFactoryDeskPayload> {
  const catalogKeys = resolveFactoryCatalogKeys(factoryProfile);
  const catalogKey = catalogKeys[0] || factoryProfile.name;
  const base = await loadFactoryDesk(catalogKeys, today);
  const orders = listFactoryOrders(factoryProfile.id, orderOpts);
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

/** 计算工厂工作台的轻量弱 ETag（仅做聚合水位查询，命中 If-None-Match 时跳过全量计算返回 304） */
export function computeFactoryDeskEtag(session: FactorySession, today = new Date().toISOString().slice(0, 10)): string {
  const conn = db();
  const fac = session.factory;
  const catalogKeys = resolveFactoryCatalogKeys(fac);
  const primaryFactory = catalogKeys[0] || fac.name;

  const ordWm = conn
    .prepare("SELECT COUNT(*) AS n, MAX(updated_at) AS mu FROM factory_orders WHERE factory_id = ?")
    .get(fac.id) as { n?: number; mu?: string | null } | undefined;

  const evWm = conn
    .prepare(
      `SELECT COUNT(*) AS n, MAX(e.created_at) AS mc
       FROM factory_order_events e
       JOIN factory_orders o ON o.id = e.order_id
       WHERE o.factory_id = ?`,
    )
    .get(fac.id) as { n?: number; mc?: string | null } | undefined;

  const rfqWm =
    catalogKeys.length > 0
      ? (conn
          .prepare(
            `SELECT COUNT(*) AS n, MAX(rt.created_at) AS mr, MAX(d.updated_at) AS md, MAX(h.updated_at) AS mh
             FROM rfq_tokens rt
             LEFT JOIN designs d ON d.id = rt.design_id
             LEFT JOIN homes h ON h.id = d.home_id
             WHERE rt.factory IN (${catalogKeys.map(() => "?").join(",")}) OR rt.factory IS NULL`,
          )
          .get(...catalogKeys) as { n?: number; mr?: number | null; md?: number | null; mh?: number | null } | undefined)
      : undefined;

  const grpWm = conn
    .prepare("SELECT COUNT(*) AS n, MAX(created_at) AS mc FROM group_orders")
    .get() as { n?: number; mc?: number | null } | undefined;

  const grpMemWm = conn
    .prepare(
      `SELECT COUNT(*) AS n, MAX(gm.joined_at) AS mj, MAX(d.updated_at) AS md
       FROM group_members gm
       LEFT JOIN designs d ON d.id = gm.design_id`,
    )
    .get() as { n?: number; mj?: number | null; md?: number | null } | undefined;

  const gqWm =
    catalogKeys.length > 0
      ? (conn
          .prepare(
            `SELECT COUNT(*) AS n, MAX(updated_at) AS mu
             FROM group_quotes
             WHERE factory IN (${catalogKeys.map(() => "?").join(",")})`,
          )
          .get(...catalogKeys) as { n?: number; mu?: number | null } | undefined)
      : undefined;

  const tplWm =
    catalogKeys.length > 0
      ? (conn
          .prepare(
            `SELECT MAX(updated_at) AS mu
             FROM factory_templates
             WHERE factory IN (${catalogKeys.map(() => "?").join(",")})`,
          )
          .get(...catalogKeys) as { mu?: number | null } | undefined)
      : undefined;

  const revWm = conn
    .prepare("SELECT COUNT(*) AS n, MAX(created_at) AS mc FROM factory_reviews WHERE factory = ?")
    .get(primaryFactory) as { n?: number; mc?: number | null } | undefined;

  const raw = JSON.stringify([
    today,
    session.user.id,
    session.user.displayName,
    session.member.role,
    session.member.title,
    fac.id,
    fac.name,
    fac.city,
    fac.leadDays,
    fac.moqCny,
    fac.catalogKeys,
    fac.certifications,
    fac.specialties,
    fac.supportedPorts,
    ordWm?.n ?? 0,
    ordWm?.mu ?? "",
    evWm?.n ?? 0,
    evWm?.mc ?? "",
    rfqWm?.n ?? 0,
    rfqWm?.mr ?? 0,
    rfqWm?.md ?? 0,
    rfqWm?.mh ?? 0,
    grpWm?.n ?? 0,
    grpWm?.mc ?? 0,
    grpMemWm?.n ?? 0,
    grpMemWm?.mj ?? 0,
    grpMemWm?.md ?? 0,
    gqWm?.n ?? 0,
    gqWm?.mu ?? 0,
    tplWm?.mu ?? 0,
    revWm?.n ?? 0,
    revWm?.mc ?? 0,
  ]);
  const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
  return `W/"desk-${hash}"`;
}

/** 定点单查某工厂名下的一张询价单（走 idx_rfq_tokens_rfq_no + 复用 inbox_cache，避免全量加载工作台） */
export async function loadSingleFactoryRfq(
  factoryProfile: FactoryRecord,
  rfqNo: string,
  today = new Date().toISOString().slice(0, 10),
): Promise<InboxRfq | null> {
  const catalogKeys = resolveFactoryCatalogKeys(factoryProfile);
  const tokenRow = findIssuedRfqByNo(rfqNo, catalogKeys);
  if (!tokenRow) return null;
  const entry = (await loadDesignsWithStampByIds([tokenRow.designId])).get(tokenRow.designId);
  if (!entry || !hasRfqEligibleContent(entry.design, Boolean(tokenRow.snapshot))) return null;
  const source: InboxSource = {
    design: entry.design,
    rfqNo: tokenRow.rfqNo,
    token: tokenRow.token,
    issuedAt: tokenRow.issuedAt,
    estate: findEstate(entry.design.estateId)?.name["zh-Hans"],
    group: findDesignGroupInfo(entry.design.id),
    snapshot: tokenRow.snapshot,
    effectiveUpdatedAt: entry.stamp,
    cachedDesignUpdatedAt: tokenRow.designUpdatedAt,
    cachedInboxJson: tokenRow.inboxCache,
  };
  const cacheWrites: InboxCacheWriteEntry[] = [];
  const list = factoryInbox(catalogKeys, [source], today, { onCacheWrite: (e) => cacheWrites.push(e) });
  if (cacheWrites.length > 0) saveRfqInboxCaches(cacheWrites);
  return list.find((r) => r.no === rfqNo) ?? null;
}

/** 定点单查某工厂名下的一个同楼盘拼单（单组读取，避免扫描全平台所有拼单） */
export async function loadSingleFactoryGroup(
  factoryProfile: FactoryRecord,
  groupId: string,
  today = new Date().toISOString().slice(0, 10),
): Promise<FactoryGroup | null> {
  const g = loadGroupById(groupId);
  if (!g) return null;
  const estate = findEstate(g.estateId);
  if (!estate) return null;
  const members = await groupMembers(g.id);
  if (members.length < 2) return null;
  const catalogKeys = resolveFactoryCatalogKeys(factoryProfile);
  const quotes = loadGroupQuotes(g.id);
  const fg = factoryGroups(
    catalogKeys,
    [{ g, members, market: estate.market, estate: estate.name["zh-Hans"] }],
    today,
    quotes,
  );
  return fg[0] ?? null;
}

/** 轻量加载本厂询价单收件箱（不含拼单/排产单/口碑，复用 inbox_cache，供 AI 批量合单套料等场景按需调用） */
export async function loadFactoryInboxRfqs(
  factoryProfile: FactoryRecord,
  today = new Date().toISOString().slice(0, 10),
): Promise<InboxRfq[]> {
  const catalogKeys = resolveFactoryCatalogKeys(factoryProfile);
  const tokens = issuedRfqs(catalogKeys);
  if (!tokens.length) return [];
  const designsWithStamp = await loadDesignsWithStampByIds(tokens.map((t) => t.designId));
  const sources: InboxSource[] = [];
  for (const t of tokens) {
    const entry = designsWithStamp.get(t.designId);
    if (!entry || !hasRfqEligibleContent(entry.design, Boolean(t.snapshot))) continue;
    sources.push({
      design: entry.design,
      rfqNo: t.rfqNo,
      token: t.token,
      issuedAt: t.issuedAt,
      estate: findEstate(entry.design.estateId)?.name["zh-Hans"],
      snapshot: t.snapshot,
      effectiveUpdatedAt: entry.stamp,
      cachedDesignUpdatedAt: t.designUpdatedAt,
      cachedInboxJson: t.inboxCache,
    });
  }
  const cacheWrites: InboxCacheWriteEntry[] = [];
  const res = factoryInbox(catalogKeys, sources, today, { onCacheWrite: (e) => cacheWrites.push(e) });
  if (cacheWrites.length > 0) saveRfqInboxCaches(cacheWrites);
  return res;
}

/** 轻量获取本厂最新 1 张可用询价单（无明确目标时的 AI 默认上下文，避免全量扫 100 张） */
export async function loadLatestFactoryRfq(
  factoryProfile: FactoryRecord,
  today = new Date().toISOString().slice(0, 10),
): Promise<InboxRfq | null> {
  const catalogKeys = resolveFactoryCatalogKeys(factoryProfile);
  const tokens = issuedRfqs(catalogKeys).slice(0, 8);
  for (const t of tokens) {
    const design = await loadDesign(t.designId);
    if (!design || !hasRfqEligibleContent(design, Boolean(t.snapshot))) continue;
    const list = factoryInbox(
      catalogKeys,
      [
        {
          design,
          rfqNo: t.rfqNo,
          token: t.token,
          issuedAt: t.issuedAt,
          estate: findEstate(design.estateId)?.name["zh-Hans"],
          group: findDesignGroupInfo(design.id),
          snapshot: t.snapshot,
        },
      ],
      today,
    );
    if (list.length > 0) return list[0];
  }
  return null;
}

/** 轻量获取本厂最新 1 个可用同楼盘拼单（无明确目标时的 AI 回退上下文） */
export async function loadLatestFactoryGroup(
  factoryProfile: FactoryRecord,
  today = new Date().toISOString().slice(0, 10),
): Promise<FactoryGroup | null> {
  const rawGroups = allGroups().slice(0, 10);
  for (const g of rawGroups) {
    const found = await loadSingleFactoryGroup(factoryProfile, g.id, today);
    if (found) return found;
  }
  return null;
}
