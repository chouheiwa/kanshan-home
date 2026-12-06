// 佛山合作工厂端 B2B 认证、三角色 RBAC、跨厂租户隔离、排产履约与脱敏开料单模块。
// 所有返回给前端的工厂数据结构严禁包含业主手机号、邮箱、门牌地址、owner_sid、design_id 或私人备注。
import crypto from "node:crypto";
import { hashPassword, resolveAuthSession, type AuthUser } from "./auth";
import { db, transaction } from "./db";
import {
  CATALOG_KEY_OPTIONS,
  FACTORY_ECO_CERT_OPTIONS,
  MATERIAL_FACTORY_NAME,
  factoryMatchesCatalog,
  normalizeFactoryCatalogKey,
  resolveFactoryCatalogKeys,
  type FactoryCraftContext,
} from "./home/factoryCatalog";
import { updateDesign } from "./home/store";
import type { OrderStage } from "./home/types";

export { CATALOG_KEY_OPTIONS, FACTORY_ECO_CERT_OPTIONS, factoryMatchesCatalog, resolveFactoryCatalogKeys, type FactoryCraftContext };

export const FACTORY_ROLES = ["owner", "estimator", "production"] as const;
export type FactoryRole = (typeof FACTORY_ROLES)[number];

export const FACTORY_ROLE_LABELS: Record<FactoryRole, string> = {
  owner: "厂长 / 管理员",
  estimator: "报价 / 接单员",
  production: "生产 / 拆单员",
};

export const FACTORY_ORDER_STAGES = [
  "confirmed",
  "cutting",
  "edge_banding",
  "qc_passed",
  "packed",
  "shipped",
] as const;
export type FactoryOrderStage = (typeof FACTORY_ORDER_STAGES)[number];

export const FACTORY_ORDER_STAGE_LABELS: Record<FactoryOrderStage, string> = {
  confirmed: "已确认",
  cutting: "开料下料",
  edge_banding: "封边打孔",
  qc_passed: "质检通过",
  packed: "打包入柜",
  shipped: "已装船出海",
};

export const FACTORY_ORDER_STAGE_LABELS_CN: Record<FactoryOrderStage, string> = {
  confirmed: "已确认",
  cutting: "开料下料",
  edge_banding: "封边打孔",
  qc_passed: "质检通过",
  packed: "专线发运",
  shipped: "安装验收",
};

export function isDomesticDestination(dest?: string | null): boolean {
  const s = (dest ?? "").trim().toUpperCase();
  if (s === "CN") return true;
  if (/香港|澳门|HK|MO/i.test(dest ?? "")) return false;
  return /中国大陆|大陆|国内|深圳|广州|北京|上海|杭州|成都/.test(dest ?? "");
}

export function stageLabelForOrder(stage: FactoryOrderStage, destinationCountry?: string | null): string {
  return isDomesticDestination(destinationCountry)
    ? FACTORY_ORDER_STAGE_LABELS_CN[stage]
    : FACTORY_ORDER_STAGE_LABELS[stage];
}

export type FactoryPermissions = {
  canManageMembers: boolean;
  canEditProfile: boolean;
  canQuote: boolean;
  canManageProduction: boolean;
  canDownloadCutlist: boolean;
};

export type FactoryRecord = {
  id: string;
  slug: string;
  name: string;
  catalogKey: string | null;
  catalogKeys: string[];
  city: string;
  specialties: string[];
  certifications: string[];
  supportedPorts: string[];
  leadDays: number;
  moqCny: number;
  status: "active" | "suspended";
  createdAt: string;
};

export type FactoryMemberRecord = {
  id: string;
  factoryId: string;
  userId: string;
  username: string;
  displayName: string;
  role: FactoryRole;
  title: string;
  status: "active" | "disabled";
  createdAt: string;
};

export type FactorySession = {
  user: AuthUser;
  factory: FactoryRecord;
  member: {
    id: string;
    role: FactoryRole;
    title: string;
    status: "active";
  };
  permissions: FactoryPermissions;
};

export type CutlistMepCutout = {
  label: string;
  offsetLeftMm: number;
  elevationBottomMm: number;
  widthMm?: number;
  heightMm?: number;
  trade?: string;
};

export type CutlistPanelSpec = {
  partCode: string;
  partName: string;
  material: string;
  thicknessMm: number;
  widthMm: number;
  lengthMm: number;
  qty: number;
  edgeBanding: string;
  grainLock: boolean;
  levelIndex?: number;
  floorCode?: string;
  packingMark?: string;
  mepCutouts?: CutlistMepCutout[];
};

export type CutlistSummary = {
  boardCount: number;
  utilizationPct: number;
  boardSpec: string;
  hardwareSummary: string;
  packagingNote: string;
  panels?: CutlistPanelSpec[];
  panelCount?: number;
  hasMepCutouts?: boolean;
  panelsOmitted?: boolean;
};

export type FactoryOrderEventRecord = {
  id: string;
  orderId: string;
  actorUserId: string | null;
  actorName: string;
  actorRole: string;
  fromStage: string | null;
  toStage: FactoryOrderStage;
  note: string;
  photoUrl?: string | null;
  createdAt: string;
};

/** 对外暴露的工厂订单结构（绝不包含 design_id 或任何业主 PII） */
export type FactoryOrderPublic = {
  id: string;
  factoryId: string;
  rfqNo: string | null;
  groupId: string | null;
  title: string;
  destinationCountry: string;
  itemCount: number;
  amountCny: number | null;
  stage: FactoryOrderStage;
  etaDays: number | null;
  cutlistSummary: CutlistSummary;
  craftContext?: FactoryCraftContext;
  updatedAt: string;
  createdAt: string;
  events: FactoryOrderEventRecord[];
  totalEventsCount?: number;
};

const USERNAME_RE = /^[a-zA-Z0-9_\u4e00-\u9fff.-]{3,32}$/;
const ALLOWED_PORTS = new Set(["CN", "SG", "MY", "AU", "US", "HK", "MO", "JP", "AE", "GB", "CA"]);

export function permissionsForRole(role: FactoryRole): FactoryPermissions {
  if (role === "owner") {
    return {
      canManageMembers: true,
      canEditProfile: true,
      canQuote: true,
      canManageProduction: true,
      canDownloadCutlist: true,
    };
  }
  if (role === "estimator") {
    return {
      canManageMembers: false,
      canEditProfile: false,
      canQuote: true,
      canManageProduction: false,
      canDownloadCutlist: true,
    };
  }
  return {
    canManageMembers: false,
    canEditProfile: false,
    canQuote: false,
    canManageProduction: true,
    canDownloadCutlist: true,
  };
}

export function isFactoryRole(v: unknown): v is FactoryRole {
  return typeof v === "string" && (FACTORY_ROLES as readonly string[]).includes(v);
}

export function isFactoryOrderStage(v: unknown): v is FactoryOrderStage {
  return typeof v === "string" && (FACTORY_ORDER_STAGES as readonly string[]).includes(v);
}

function parseJsonArray(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function parseCutlistSummary(raw: unknown): CutlistSummary {
  const fallback: CutlistSummary = {
    boardCount: 16,
    utilizationPct: 86.5,
    boardSpec: "ENF 级 18mm 实木多层板（白橡木饰面）",
    hardwareSummary: "百隆缓冲铰链 × 24 · 三节静音导轨 × 8 · 防倾倒五金 × 4",
    packagingNote: "出口五层瓦楞纸箱 + 珍珠棉护角 + ISPM-15 免熏蒸夹板木架",
  };
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    const v = JSON.parse(raw) as Partial<CutlistSummary>;
    return {
      boardCount: typeof v.boardCount === "number" && v.boardCount > 0 ? v.boardCount : fallback.boardCount,
      utilizationPct: typeof v.utilizationPct === "number" && v.utilizationPct > 0 ? v.utilizationPct : fallback.utilizationPct,
      boardSpec: typeof v.boardSpec === "string" && v.boardSpec ? v.boardSpec : fallback.boardSpec,
      hardwareSummary: typeof v.hardwareSummary === "string" && v.hardwareSummary ? v.hardwareSummary : fallback.hardwareSummary,
      packagingNote: typeof v.packagingNote === "string" && v.packagingNote ? v.packagingNote : fallback.packagingNote,
      ...(Array.isArray(v.panels) ? { panels: v.panels } : {}),
    };
  } catch {
    return fallback;
  }
}

function mapFactoryRow(row: Record<string, unknown>): FactoryRecord {
  const rawKey = row.catalog_key ? String(row.catalog_key) : null;
  const parsedKeys = parseJsonArray(row.catalog_keys);
  const catalogKeys = [...new Set([...parsedKeys, ...(rawKey ? [rawKey] : [])].map((k) => normalizeFactoryCatalogKey(k)).filter(Boolean))];
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    catalogKey: rawKey ?? catalogKeys[0] ?? null,
    catalogKeys,
    city: row.city ? String(row.city) : "佛山",
    specialties: parseJsonArray(row.specialties),
    certifications: parseJsonArray(row.certifications),
    supportedPorts: parseJsonArray(row.supported_ports),
    leadDays: Number(row.lead_days ?? 18),
    moqCny: Number(row.moq_cny ?? 15000),
    status: row.status === "suspended" ? "suspended" : "active",
    createdAt: String(row.created_at),
  };
}

function makeSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  return `${base || "factory"}-${crypto.randomBytes(3).toString("hex")}`;
}

export const DEMO_FACTORIES = {
  muyu: {
    id: "fac_foshan_muyu",
    slug: "foshan-muyu",
    name: "佛山南海·木语整屋定制厂",
    catalogKey: "Shunde Mulin Furniture",
    catalogKeys: [
      "Shunde Mulin Furniture",
      "佛山顺德全屋定制板式厂",
      "Shunde Mulin Kids Factory",
      "Foshan PetHome Craft",
      "Shenzhen PetTech Smart Works",
      MATERIAL_FACTORY_NAME,
    ],
    city: "佛山南海",
    specialties: ["全屋原木/实木多层定制", "国内直发 ENF 全屋定制", "新加坡 HDB/BTO 出口包装", "北美 STURDY 防倾倒", "母婴防抓耐磨面料"],
    certifications: ["ENF", "F☆☆☆☆", "CARB-P2", "PUR/激光封边", "R15 儿童圆角", "防猫抓面料"],
    supportedPorts: ["CN", "SG", "MY", "AU", "US", "HK", "JP"],
    leadDays: 18,
    moqCny: 15000,
    accounts: [
      { username: "foshan_boss", displayName: "厂长·陈志明", role: "owner" as FactoryRole, title: "厂长 / 创始人" },
      { username: "foshan_quote", displayName: "报价员·林晓燕", role: "estimator" as FactoryRole, title: "报价与接单专员" },
      { username: "foshan_prod", displayName: "拆单排产·黄师傅", role: "production" as FactoryRole, title: "CNC 拆单与排产主管" },
    ],
  },
  jiangxin: {
    id: "fac_shunde_jiangxin",
    slug: "shunde-jiangxin",
    name: "顺德乐从·匠心板式工厂",
    catalogKey: "Lecong Home Studio",
    catalogKeys: [
      "Lecong Home Studio",
      "Lecong Storage Works",
      "佛山顺德全屋定制板式厂",
      MATERIAL_FACTORY_NAME,
    ],
    city: "佛山顺德乐从",
    specialties: ["极简烤漆衣柜系统", "悬浮电视柜", "澳洲/新加坡整柜拼箱", "ISPM-15 出口打木架"],
    certifications: ["ENF", "PUR/激光封边"],
    supportedPorts: ["CN", "SG", "AU", "HK", "AE"],
    leadDays: 20,
    moqCny: 18000,
    accounts: [
      { username: "foshan_b_boss", displayName: "厂长·梁国强", role: "owner" as FactoryRole, title: "厂长 / 负责人" },
    ],
  },
} as const;

export const DEMO_FACTORY_PASS = "Foshan2026!";

export const DEMO_FACTORY_PROTECTED_ERROR =
  "演示工厂为只读保护模式，成员与基础资料不可修改（如需体验完整管理权限请新建独立工厂账号）";

export const DEMO_FACTORY_QUOTE_PROTECTED_ERROR =
  "演示工厂内置报价为只读保护模式（请新建独立工厂账号或对自己评委沙盒发起的新询价单体验完整报价）";

export const PROTECTED_DEMO_FACTORY_IDS = new Set<string>([
  DEMO_FACTORIES.muyu.id,
  DEMO_FACTORIES.jiangxin.id,
  "fac_foshan_yajie",
]);

export const DEMO_RESETTABLE_ORDER_IDS = new Set<string>([
  "ord_muyu_sg_01",
  "ord_muyu_grp_02",
  "ord_muyu_us_03",
  "ord_muyu_cn_04",
  "ord_jiangxin_au_01",
]);

/** 判断是否为受只读保护的预置演示工厂（防止评委误改成员或篡改工厂档案）。 */
export function isProtectedDemoFactory(factoryId: string | null | undefined): boolean {
  if (!factoryId) return false;
  return PROTECTED_DEMO_FACTORY_IDS.has(factoryId) || factoryId.startsWith("fac_demo_");
}

/** 判断房屋是否属于预置公共演示数据（官方示范屋或 seed-factory-demo 预置演示屋）。 */
export function isSeededDemoHome(home: { name?: string | null; isDemo?: boolean } | null | undefined): boolean {
  if (!home) return false;
  if (home.isDemo === true) return true;
  const name = (home.name ?? "").trim();
  return name.startsWith("[工厂演示]") || name.startsWith("示范 ·");
}

/**
 * 判断某次 RFQ 报价写入是否命中受保护的演示工厂预置询价单：
 * - 仅拦受保护演示工厂对预置演示屋（is_demo=1 / [工厂演示] / 示范 ·）的报价篡改；
 * - 放行评委自己沙盒克隆屋或普通业主新建房屋发起的询价单，确保双边完整闭环可实测！
 */
export function isProtectedDemoRfqTarget(factoryId: string | null | undefined, designId: string): boolean {
  if (!isProtectedDemoFactory(factoryId) || !designId) return false;
  const row = db()
    .prepare(
      `SELECT h.is_demo, h.data
       FROM designs d
       LEFT JOIN homes h ON h.id = d.home_id
       WHERE d.id = ?`,
    )
    .get(designId) as { is_demo?: number; data?: string } | undefined;
  if (!row) return false;
  if (Number(row.is_demo) === 1) return true;
  if (typeof row.data === "string") {
    try {
      const parsed = JSON.parse(row.data) as { name?: string; isDemo?: boolean };
      if (isSeededDemoHome(parsed)) return true;
    } catch {
      // ignore malformed JSON
    }
  }
  return false;
}

/**
 * 判断某次拼单阶梯报价写入是否命中受保护演示工厂的预置拼单（如 grp_tengah_a 或预置演示屋发起的拼单）：
 * - 保护预置演示拼单不被跨评委永久篡改；
 * - 放行新建独立工厂或非演示房屋新建的拼单。
 */
export function isProtectedDemoGroupTarget(factoryId: string | null | undefined, groupId: string): boolean {
  if (!isProtectedDemoFactory(factoryId) || !groupId) return false;
  if (groupId === "grp_tengah_a" || groupId.startsWith("grp_demo_")) return true;
  const row = db()
    .prepare(
      `SELECT h.is_demo, h.data
       FROM group_orders g
       LEFT JOIN homes h ON h.id = g.creator_home
       WHERE g.id = ?`,
    )
    .get(groupId) as { is_demo?: number; data?: string } | undefined;
  if (!row) return false;
  if (Number(row.is_demo) === 1) return true;
  if (typeof row.data === "string") {
    try {
      const parsed = JSON.parse(row.data) as { name?: string; isDemo?: boolean };
      if (isSeededDemoHome(parsed)) return true;
    } catch {
      // ignore malformed JSON
    }
  }
  return false;
}

/** 判断订单是否允许评委一键重置演示阶段（覆盖预置演示单与评委隔离演示单）。 */
export function isResettableDemoOrder(orderId: string | null | undefined): boolean {
  if (!orderId) return false;
  return DEMO_RESETTABLE_ORDER_IDS.has(orderId) || orderId.startsWith("ord_judge_");
}

const DEMO_SG_ORDER_CUTLIST: CutlistSummary = {
  boardCount: 24,
  utilizationPct: 88.6,
  boardSpec: "ENF 级 18mm 实木多层板（北欧白橡直纹）+ 9mm 背板",
  hardwareSummary: "百隆快装缓冲铰链 × 32 · 悍高三节静音轨 × 10 · 实木拉手 × 14",
  packagingNote: "按户贴 SG-TENGAH-A 唛头，床架/衣柜侧板加 ISPM-15 免熏蒸木架",
  panels: [
    { partCode: "WDR-SIDE-L", partName: "主卧衣柜左侧板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 580, lengthMm: 2280, qty: 2, edgeBanding: "四边 1.0mm PUR", grainLock: true },
    { partCode: "WDR-DOOR-01", partName: "主卧衣柜平板门", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 448, lengthMm: 2240, qty: 4, edgeBanding: "四边 1.5mm PUR", grainLock: true },
    { partCode: "WDR-SHELF", partName: "衣柜活动层板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 540, lengthMm: 864, qty: 6, edgeBanding: "前边 1.0mm PUR", grainLock: false },
    { partCode: "BED-HEAD", partName: "适老高箱床靠背板", material: "北美白橡直拼板 25mm", thicknessMm: 25, widthMm: 1580, lengthMm: 1020, qty: 1, edgeBanding: "圆角 R8 实木封边", grainLock: true },
    { partCode: "NS-BODY", partName: "床头柜箱体侧板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 400, lengthMm: 480, qty: 4, edgeBanding: "四边 1.0mm PUR", grainLock: true },
  ],
};

/** 为独立评委会话生成专属的佛山木语厂演示排产单（ord_judge_<8-hex>），确保多评委推进阶段互不干扰。 */
export function createJudgeDemoFactoryOrder(
  designId: string,
  judgeSuffix: string,
): { orderId: string; rfqNo: string } {
  ensureDemoFactoryAccounts();
  const cleanSuffix = judgeSuffix.toLowerCase().replace(/[^a-f0-9]/g, "").slice(0, 8) || crypto.randomBytes(4).toString("hex");
  const orderId = `ord_judge_${cleanSuffix}`;
  const rfqNo = `RFQ-JUDGE-${cleanSuffix.toUpperCase()}`;
  const conn = db();
  const t0 = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const t1 = new Date().toISOString();

  transaction(conn, () => {
    conn
      .prepare(
        `INSERT OR REPLACE INTO factory_orders
         (id, factory_id, design_id, rfq_no, group_id, title, destination_country, item_count, amount_cny, stage, eta_days, cutlist_summary, updated_at, created_at)
         VALUES (?, ?, ?, ?, NULL, ?, 'SG', 11, 26800, 'cutting', 14, ?, ?, ?)`,
      )
      .run(
        orderId,
        DEMO_FACTORIES.muyu.id,
        designId,
        rfqNo,
        `SG · 登加 BTO 4-Room 评委专属演示批次 (${cleanSuffix.toUpperCase()})`,
        JSON.stringify(DEMO_SG_ORDER_CUTLIST),
        t1,
        t0,
      );
    conn
      .prepare(
        `INSERT OR IGNORE INTO factory_order_events
         (id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, created_at)
         VALUES (?, ?, 'u_foshan_boss', '厂长·陈志明', 'owner', NULL, 'confirmed', ?, ?)`,
      )
      .run(`ev_${orderId}_a`, orderId, "评委专属演示单已确认接单，已核对新加坡含水率 10–12% 与适老坐高 ≥45cm 工艺单。", t0);
    conn
      .prepare(
        `INSERT OR IGNORE INTO factory_order_events
         (id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, created_at)
         VALUES (?, ?, 'u_foshan_prod', '拆单排产·黄师傅', 'production', 'confirmed', 'cutting', ?, ?)`,
      )
      .run(`ev_${orderId}_b`, orderId, "CNC 电子开料锯已排机，24 张 ENF 实木多层板套料利用率 88.6%，等待推进封边打孔。", t1);
  });

  return { orderId, rfqNo };
}

const demoSeedState = globalThis as typeof globalThis & { kanshanDemoFactoryDbs?: WeakSet<object> };
const initializedDemoFactoryDbs = (demoSeedState.kanshanDemoFactoryDbs ??= new WeakSet<object>());

/** 读热路径专用：进程级每个 SQLite 连接仅执行一次初始化，暖态零 SQL、零隐式写锁。 */
export function ensureDemoFactoryAccountsOnce(): void {
  const conn = db();
  if (initializedDemoFactoryDbs.has(conn)) return;
  ensureDemoFactoryAccounts();
}

/** 幂等初始化 2 家佛山演示工厂、4 个演示账号与逼真的初始排产履约订单（新库/评委体验零配置开箱即用） */
export function ensureDemoFactoryAccounts(): void {
  const conn = db();
  if (initializedDemoFactoryDbs.has(conn)) {
    // 暖态显式调用仅做纯只读自愈检查（零写锁）；仅当检测到预置演示账号被停用时才触发单条修复
    const disabled = conn
      .prepare(
        `SELECT 1 FROM factory_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.status != 'active'
           AND u.username IN ('foshan_boss', 'foshan_quote', 'foshan_prod', 'foshan_b_boss', 'yajie_boss')
         LIMIT 1`,
      )
      .get();
    if (disabled) {
      conn
        .prepare(
          `UPDATE factory_members
           SET status = 'active'
           WHERE status != 'active'
             AND user_id IN (
               SELECT id FROM users WHERE username IN ('foshan_boss', 'foshan_quote', 'foshan_prod', 'foshan_b_boss', 'yajie_boss')
             )`,
        )
        .run();
    }
    return;
  }

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  transaction(conn, () => {
    const upsertFactory = conn.prepare(
      `INSERT OR IGNORE INTO factories (id, slug, name, catalog_key, catalog_keys, city, specialties, certifications, supported_ports, lead_days, moq_cny, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    );
    const syncDemoCatalogKeys = conn.prepare(
      "UPDATE factories SET catalog_keys = ?, certifications = COALESCE(certifications, ?) WHERE id = ? AND (catalog_keys IS NOT ? OR certifications IS NULL)",
    );
    const reactivateFactory = conn.prepare(
      "UPDATE factories SET status = 'active' WHERE id = ? AND status != 'active'",
    );
    const findUser = conn.prepare("SELECT id FROM users WHERE username = ?");
    const insertUser = conn.prepare(
      `INSERT OR IGNORE INTO users (id, username, password_hash, display_name, role, auth_provider, created_at)
       VALUES (?, ?, ?, ?, 'owner', 'factory', ?)`,
    );
    const insertMember = conn.prepare(
      `INSERT OR IGNORE INTO factory_members (id, factory_id, user_id, role, title, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?)`,
    );
    const reactivateMember = conn.prepare(
      "UPDATE factory_members SET status = 'active' WHERE factory_id = ? AND user_id = ? AND status != 'active'",
    );

    for (const fac of [DEMO_FACTORIES.muyu, DEMO_FACTORIES.jiangxin]) {
      const catalogKeysJson = JSON.stringify(fac.catalogKeys);
      const certsJson = JSON.stringify(fac.certifications);
      upsertFactory.run(
        fac.id,
        fac.slug,
        fac.name,
        fac.catalogKey,
        catalogKeysJson,
        fac.city,
        JSON.stringify(fac.specialties),
        certsJson,
        JSON.stringify(fac.supportedPorts),
        fac.leadDays,
        fac.moqCny,
        nowIso,
      );
      syncDemoCatalogKeys.run(catalogKeysJson, certsJson, fac.id, catalogKeysJson);
      reactivateFactory.run(fac.id);

      for (const acc of fac.accounts) {
        let row = findUser.get(acc.username) as { id?: string } | undefined;
        if (!row?.id) {
          const uid = `u_${acc.username}`;
          insertUser.run(uid, acc.username, hashPassword(DEMO_FACTORY_PASS), acc.displayName, nowMs);
          row = findUser.get(acc.username) as { id?: string } | undefined;
        }
        if (row?.id) {
          insertMember.run(`fm_${fac.id}_${acc.username}`, fac.id, String(row.id), acc.role, acc.title, nowIso);
          reactivateMember.run(fac.id, String(row.id));
        }
      }
    }

    // 防御性自愈：确保所有预置演示账号（含 foshan_boss / foshan_quote / foshan_prod / foshan_b_boss / yajie_boss）均处于 active 状态
    conn
      .prepare(
        `UPDATE factory_members
         SET status = 'active'
         WHERE status != 'active'
           AND user_id IN (
             SELECT id FROM users WHERE username IN ('foshan_boss', 'foshan_quote', 'foshan_prod', 'foshan_b_boss', 'yajie_boss')
           )`,
      )
      .run();

    // 幂等补齐演示排产订单（仅当该工厂还没有任何 factory_orders 记录时写入）
    const orderCount = conn.prepare("SELECT COUNT(*) AS n FROM factory_orders WHERE factory_id = ?");
    const insertOrder = conn.prepare(
      `INSERT OR IGNORE INTO factory_orders (id, factory_id, design_id, rfq_no, group_id, title, destination_country, item_count, amount_cny, stage, eta_days, cutlist_summary, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertEvent = conn.prepare(
      `INSERT OR IGNORE INTO factory_order_events (id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const muyuCount = Number((orderCount.get(DEMO_FACTORIES.muyu.id) as { n?: number } | undefined)?.n ?? 0);
    if (muyuCount === 0) {
      const t0 = new Date(Date.now() - 4 * 86_400_000).toISOString();
      const t1 = new Date(Date.now() - 2 * 86_400_000).toISOString();
      const t2 = new Date(Date.now() - 12 * 3_600_000).toISOString();

      const ord1Cutlist: CutlistSummary = {
        boardCount: 24,
        utilizationPct: 88.6,
        boardSpec: "ENF 级 18mm 实木多层板（北欧白橡直纹）+ 9mm 背板",
        hardwareSummary: "百隆快装缓冲铰链 × 32 · 悍高三节静音轨 × 10 · 实木拉手 × 14",
        packagingNote: "按户贴 SG-TENGAH-A 唛头，床架/衣柜侧板加 ISPM-15 免熏蒸木架",
        panels: [
          { partCode: "WDR-SIDE-L", partName: "主卧衣柜左侧板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 580, lengthMm: 2280, qty: 2, edgeBanding: "四边 1.0mm PUR", grainLock: true },
          { partCode: "WDR-DOOR-01", partName: "主卧衣柜平板门", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 448, lengthMm: 2240, qty: 4, edgeBanding: "四边 1.5mm PUR", grainLock: true },
          { partCode: "WDR-SHELF", partName: "衣柜活动层板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 540, lengthMm: 864, qty: 6, edgeBanding: "前边 1.0mm PUR", grainLock: false },
          { partCode: "BED-HEAD", partName: "适老高箱床靠背板", material: "北美白橡直拼板 25mm", thicknessMm: 25, widthMm: 1580, lengthMm: 1020, qty: 1, edgeBanding: "圆角 R8 实木封边", grainLock: true },
          { partCode: "NS-BODY", partName: "床头柜箱体侧板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 400, lengthMm: 480, qty: 4, edgeBanding: "四边 1.0mm PUR", grainLock: true },
        ],
      };

      const ord2Cutlist: CutlistSummary = {
        boardCount: 38,
        utilizationPct: 91.2,
        boardSpec: "ENF 级 18mm 实木多层板（白橡/胡桃双色批次）",
        hardwareSummary: "百隆阻尼铰链 × 48 · 防倾倒 L 型拉码 × 9 · 橡胶防滑垫 × 36",
        packagingNote: "同楼盘 3 户拼单：A/B/C 户分箱独立贴标，广州黄埔集货仓统一拼柜",
        panels: [
          { partCode: "GRP-COF-TOP", partName: "原木茶几桌面", material: "北美白橡实木指接板 24mm", thicknessMm: 24, widthMm: 600, lengthMm: 1200, qty: 3, edgeBanding: "倒圆 R6 清漆", grainLock: true },
          { partCode: "GRP-TV-TOP", partName: "电视柜台面板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 420, lengthMm: 1800, qty: 3, edgeBanding: "四边 1.0mm PUR", grainLock: true },
          { partCode: "GRP-WDR-PT", partName: "双门衣柜立板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 580, lengthMm: 2100, qty: 6, edgeBanding: "前边 1.0mm PUR", grainLock: true },
        ],
      };

      const ord3Cutlist: CutlistSummary = {
        boardCount: 14,
        utilizationPct: 84.5,
        boardSpec: "CARB-P2 环保实木多层板（北美出口认证）",
        hardwareSummary: "ASTM F2057 STURDY 防倾倒锚固套件 × 4 · CPC 儿童安全圆角护边 × 8",
        packagingNote: "附美国 CPC / STURDY 测试声明与干燥剂，双层加固出口纸箱",
        panels: [
          { partCode: "US-WDR-SIDE", partName: "儿童房衣柜主立板", material: "CARB-P2 多层板 18mm", thicknessMm: 18, widthMm: 560, lengthMm: 2050, qty: 2, edgeBanding: "四边 R3 柔边封边", grainLock: true },
          { partCode: "US-CRIB-RAIL", partName: "实木婴儿床护栏条", material: "欧洲榉木实木 22mm", thicknessMm: 22, widthMm: 680, lengthMm: 1280, qty: 2, edgeBanding: "水性无毒清漆", grainLock: true },
        ],
      };

      insertOrder.run(
        "ord_muyu_sg_01",
        DEMO_FACTORIES.muyu.id,
        null,
        "RFQ-TENGAH-01",
        null,
        "SG · 登加 BTO 4-Room 适老实木整屋批次",
        "SG",
        11,
        26800,
        "cutting",
        14,
        JSON.stringify(ord1Cutlist),
        t2,
        t0,
      );
      insertEvent.run("ev_muyu_01a", "ord_muyu_sg_01", "u_foshan_boss", "厂长·陈志明", "owner", null, "confirmed", "定金到账，核对新加坡含水率 10–12% 与适老坐高 ≥45cm 工艺单。", t0);
      insertEvent.run("ev_muyu_01b", "ord_muyu_sg_01", "u_foshan_prod", "拆单排产·黄师傅", "production", "confirmed", "cutting", "CNC 电子开料锯已排机，24 张 ENF 实木多层板套料利用率 88.6%。", t2);

      insertOrder.run(
        "ord_muyu_grp_02",
        DEMO_FACTORIES.muyu.id,
        null,
        "GRP-TENGAH-3H",
        null,
        "SG · 登加同楼盘 3 户拼单阶梯批次",
        "SG",
        19,
        43200,
        "confirmed",
        18,
        JSON.stringify(ord2Cutlist),
        t1,
        t1,
      );
      insertEvent.run("ev_muyu_02a", "ord_muyu_grp_02", "u_foshan_quote", "报价员·林晓燕", "estimator", null, "confirmed", "3 户成团锁定 9.5 折阶梯价，已分户编排 A/B/C 唛头准备拆单。", t1);

      insertOrder.run(
        "ord_muyu_us_03",
        DEMO_FACTORIES.muyu.id,
        null,
        "RFQ-US-KIDS-03",
        null,
        "US · 北美母婴安全实木柜体批次",
        "US",
        6,
        19600,
        "qc_passed",
        6,
        JSON.stringify(ord3Cutlist),
        t2,
        t0,
      );
      insertEvent.run("ev_muyu_03a", "ord_muyu_us_03", "u_foshan_prod", "拆单排产·黄师傅", "production", "edge_banding", "qc_passed", "已完成 STURDY 防倾倒拉码承重试装与圆角毛刺全检，待打免熏蒸木架。", t2);
    }

    // 幂等补齐佛山木语厂「国内直发 CN」演示订单（兼容新建库与已有演示库平滑升级，实现海外出口与国内直发并列展示）
    const hasCnOrder = conn
      .prepare("SELECT 1 FROM factory_orders WHERE id = ?")
      .get("ord_muyu_cn_04");
    if (!hasCnOrder) {
      const tCn0 = new Date(Date.now() - 3 * 86_400_000).toISOString();
      const tCn1 = new Date(Date.now() - 36 * 3_600_000).toISOString();
      const tCn2 = new Date(Date.now() - 18 * 3_600_000).toISOString();

      const ord4Cutlist: CutlistSummary = {
        boardCount: 18,
        utilizationPct: 89.4,
        boardSpec: "国标 GB/T 39600 ENF 级 18mm 实木多层板（暖白橡直纹同批次）+ 9mm 背板",
        hardwareSummary: "百隆快装阻尼铰链 × 36 · 悍高三节静音轨 × 12 · 通顶柜门拉直器 × 4",
        packagingNote: "CN 国内直发 · 按「空间-柜号」贴分房安装编码贴，五层防撞纸箱 + 珍珠棉护角，4.2m 专线入户并预约师傅上门安装",
        panels: [
          { partCode: "CN-WDR-SIDE", partName: "主卧通顶衣柜主立板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 580, lengthMm: 2360, qty: 2, edgeBanding: "四边 1.0mm PUR", grainLock: true },
          { partCode: "CN-WDR-DOOR", partName: "主卧通顶衣柜门板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 460, lengthMm: 2320, qty: 4, edgeBanding: "四边 1.0mm PUR", grainLock: true },
          { partCode: "CN-DIN-CAB", partName: "客厅餐边柜箱体侧板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 380, lengthMm: 2150, qty: 2, edgeBanding: "四边 1.0mm PUR", grainLock: true },
          { partCode: "CN-TV-TOP", partName: "悬浮电视柜台面板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 400, lengthMm: 2000, qty: 2, edgeBanding: "四边 1.0mm PUR", grainLock: true },
          { partCode: "CN-SHELF-01", partName: "玄关及衣柜活动层板", material: "ENF 实木多层板 18mm", thicknessMm: 18, widthMm: 520, lengthMm: 860, qty: 6, edgeBanding: "前边 1.0mm PUR", grainLock: false },
        ],
      };

      insertOrder.run(
        "ord_muyu_cn_04",
        DEMO_FACTORIES.muyu.id,
        null,
        "RFQ-CN-SZ-04",
        null,
        "CN · 深圳南山 118㎡ 精装微改 ENF 全屋定制批次",
        "CN",
        12,
        31800,
        "edge_banding",
        10,
        JSON.stringify(ord4Cutlist),
        tCn2,
        tCn0,
      );
      insertEvent.run(
        "ev_muyu_04a",
        "ord_muyu_cn_04",
        "u_foshan_boss",
        "厂长·陈志明",
        "owner",
        null,
        "confirmed",
        "已确认深圳南山现场终版复尺与小区货梯净高 2200mm，锁定 GB/T 39600 ENF 级暖白橡同批次板材排产。",
        tCn0,
      );
      insertEvent.run(
        "ev_muyu_04b",
        "ord_muyu_cn_04",
        "u_foshan_prod",
        "拆单排产·黄师傅",
        "production",
        "confirmed",
        "cutting",
        "CNC 电子开料锯下料完成，18 张 ENF 大板套料利用率 89.4%，通顶门板已预留拉直器槽位。",
        tCn1,
      );
      insertEvent.run(
        "ev_muyu_04c",
        "ord_muyu_cn_04",
        "u_foshan_prod",
        "拆单排产·黄师傅",
        "production",
        "cutting",
        "edge_banding",
        "全线切换 1.0mm PUR 防潮封边应对华南梅雨季，封边完成后安排质检并预约 4.2m 专线入户与师傅上门安装。",
        tCn2,
      );
    }

    const jiangxinCount = Number((orderCount.get(DEMO_FACTORIES.jiangxin.id) as { n?: number } | undefined)?.n ?? 0);
    if (jiangxinCount === 0) {
      const t0 = new Date(Date.now() - 3 * 86_400_000).toISOString();
      const jxCutlist: CutlistSummary = {
        boardCount: 18,
        utilizationPct: 87.1,
        boardSpec: "ENF 级 18mm 高光PET肤感板（暖白）",
        hardwareSummary: "海蒂诗静音阻尼铰链 × 28 · 铝合金隐形拉手 × 12",
        packagingNote: "澳洲海运防潮真空膜 + 护角 + 免熏蒸打木架",
        panels: [
          { partCode: "JX-SL-DOOR", partName: "推拉门主门扇", material: "PET 肤感多层板 18mm", thicknessMm: 18, widthMm: 920, lengthMm: 2320, qty: 2, edgeBanding: "四边激光封边", grainLock: false },
        ],
      };
      insertOrder.run(
        "ord_jiangxin_au_01",
        DEMO_FACTORIES.jiangxin.id,
        null,
        "RFQ-AU-LECONG-01",
        null,
        "AU · 墨尔本现代轻奢衣帽间定制批次",
        "AU",
        8,
        24500,
        "edge_banding",
        12,
        JSON.stringify(jxCutlist),
        t0,
        t0,
      );
      insertEvent.run("ev_jx_01a", "ord_jiangxin_au_01", "u_foshan_b_boss", "厂长·梁国强", "owner", "cutting", "edge_banding", "激光封边线已上线，预计明晚转质检。", t0);
    }
  });

  initializedDemoFactoryDbs.add(conn);
}

export function getFactoryById(factoryId: string): FactoryRecord | null {
  const row = db().prepare("SELECT * FROM factories WHERE id = ?").get(factoryId) as Record<string, unknown> | undefined;
  return row ? mapFactoryRow(row) : null;
}

export function resolveFactorySessionFromUser(user: AuthUser | null): FactorySession | null {
  if (!user) return null;
  ensureDemoFactoryAccountsOnce();
  const row = db()
    .prepare(
      `SELECT m.id AS member_id, m.role AS member_role, m.title AS member_title, m.status AS member_status,
              f.*
       FROM factory_members m
       JOIN factories f ON f.id = m.factory_id
       WHERE m.user_id = ? AND m.status = 'active' AND f.status = 'active'
       ORDER BY m.created_at ASC
       LIMIT 1`,
    )
    .get(user.id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const role: FactoryRole = isFactoryRole(row.member_role) ? row.member_role : "production";
  const factory = mapFactoryRow(row);
  return {
    user,
    factory,
    member: {
      id: String(row.member_id),
      role,
      title: row.member_title ? String(row.member_title) : FACTORY_ROLE_LABELS[role],
      status: "active",
    },
    permissions: permissionsForRole(role),
  };
}

export function requireFactorySession(
  req: Request,
  requiredPerm?: keyof FactoryPermissions,
): { ok: true; session: FactorySession } | { ok: false; response: Response } {
  const user = resolveAuthSession(req);
  if (!user) {
    return {
      ok: false,
      response: Response.json({ error: "请先登录佛山合作工厂账号。" }, { status: 401 }),
    };
  }
  const session = resolveFactorySessionFromUser(user);
  if (!session) {
    return {
      ok: false,
      response: Response.json({ error: "当前账号未绑定任何有效合作工厂或已被停用。" }, { status: 403 }),
    };
  }
  if (requiredPerm && !session.permissions[requiredPerm]) {
    return {
      ok: false,
      response: Response.json(
        { error: `权限不足：当前角色「${FACTORY_ROLE_LABELS[session.member.role]}」无权执行此操作。` },
        { status: 403 },
      ),
    };
  }
  return { ok: true, session };
}

export function registerFactoryOrganization(input: {
  factoryName: string;
  city?: string;
  specialties?: string[];
  certifications?: string[];
  supportedPorts?: string[];
  leadDays?: number;
  moqCny?: number;
  username: string;
  password: string;
  displayName?: string;
  catalogKey?: string;
  catalogKeys?: string[];
}):
  | { ok: true; user: AuthUser; factory: FactoryRecord; memberId: string }
  | { ok: false; status: 400 | 409; code: string; error: string } {
  ensureDemoFactoryAccounts();
  const factoryName = input.factoryName.trim();
  if (factoryName.length < 2 || factoryName.length > 60) {
    return { ok: false, status: 400, code: "FACTORY_NAME_INVALID", error: "工厂名称需为 2–60 个字符。" };
  }
  const rawUser = input.username.trim();
  const username = rawUser.toLowerCase();
  if (!USERNAME_RE.test(rawUser)) {
    return { ok: false, status: 400, code: "USERNAME_INVALID", error: "管理员账号需为 3–32 位字母、数字、下划线、横线或中文。" };
  }
  if (typeof input.password !== "string" || input.password.length < 6 || input.password.length > 128) {
    return { ok: false, status: 400, code: "PASSWORD_INVALID", error: "密码长度需为 6–128 位。" };
  }
  const conn = db();
  if (conn.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) {
    return { ok: false, status: 409, code: "USERNAME_TAKEN", error: "该管理员账号已被注册，请更换用户名。" };
  }

  const city = (input.city ?? "佛山顺德").trim().slice(0, 32) || "佛山顺德";
  const specialties = (input.specialties ?? ["全屋板式定制", "国内直发与出口打包"]).map((s) => s.trim()).filter(Boolean).slice(0, 12);
  const certifications = (input.certifications ?? ["ENF", "PUR/激光封边"]).map((s) => s.trim()).filter(Boolean).slice(0, 12);
  const supportedPorts = (input.supportedPorts ?? ["CN", "SG", "MY", "AU"])
    .map((p) => p.trim().toUpperCase())
    .filter((p) => ALLOWED_PORTS.has(p));
  const leadDays = Number.isFinite(input.leadDays) ? Math.max(5, Math.min(90, Math.round(input.leadDays!))) : 18;
  const moqCny = Number.isFinite(input.moqCny) ? Math.max(1000, Math.min(1_000_000, Math.round(input.moqCny!))) : 15000;
  const displayName = (input.displayName ?? rawUser).trim().slice(0, 40) || rawUser;
  const normalizedCatalogKeys = [
    ...new Set(
      [...(input.catalogKeys ?? []), ...(input.catalogKey ? [input.catalogKey] : [])]
        .map((k) => normalizeFactoryCatalogKey(String(k)))
        .filter(Boolean)
        .slice(0, 12),
    ),
  ];
  const primaryCatalogKey = normalizedCatalogKeys[0] ?? null;

  const userId = `u_${crypto.randomBytes(8).toString("hex")}`;
  const factoryId = `fac_${crypto.randomBytes(8).toString("hex")}`;
  const memberId = `fm_${crypto.randomBytes(8).toString("hex")}`;
  const slug = makeSlug(factoryName);
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  transaction(conn, () => {
    conn
      .prepare("INSERT INTO users (id, username, password_hash, display_name, role, auth_provider, created_at) VALUES (?, ?, ?, ?, 'owner', 'factory', ?)")
      .run(userId, username, hashPassword(input.password), displayName, nowMs);
    conn
      .prepare(
        `INSERT INTO factories (id, slug, name, catalog_key, catalog_keys, city, specialties, certifications, supported_ports, lead_days, moq_cny, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      )
      .run(
        factoryId,
        slug,
        factoryName,
        primaryCatalogKey,
        normalizedCatalogKeys.length ? JSON.stringify(normalizedCatalogKeys) : null,
        city,
        JSON.stringify(specialties),
        JSON.stringify(certifications),
        JSON.stringify(supportedPorts.length ? supportedPorts : ["SG"]),
        leadDays,
        moqCny,
        nowIso,
      );
    conn
      .prepare("INSERT INTO factory_members (id, factory_id, user_id, role, title, status, created_at) VALUES (?, ?, ?, 'owner', ?, 'active', ?)")
      .run(memberId, factoryId, userId, "厂长 / 创始人", nowIso);
  });

  return {
    ok: true,
    user: { id: userId, username, displayName, role: "owner", authProvider: "factory" },
    factory: getFactoryById(factoryId)!,
    memberId,
  };
}

export function listFactoryMembers(factoryId: string): FactoryMemberRecord[] {
  const rows = db()
    .prepare(
      `SELECT m.id, m.factory_id, m.user_id, m.role, m.title, m.status, m.created_at,
              u.username, u.display_name
       FROM factory_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.factory_id = ?
       ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'estimator' THEN 1 ELSE 2 END, m.created_at ASC`,
    )
    .all(factoryId) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    factoryId: String(r.factory_id),
    userId: String(r.user_id),
    username: String(r.username),
    displayName: String(r.display_name),
    role: isFactoryRole(r.role) ? r.role : "production",
    title: r.title ? String(r.title) : FACTORY_ROLE_LABELS[isFactoryRole(r.role) ? r.role : "production"],
    status: r.status === "disabled" ? "disabled" : "active",
    createdAt: String(r.created_at),
  }));
}

export function createFactoryMember(
  factoryId: string,
  input: { username: string; password?: string; displayName?: string; role: FactoryRole; title?: string },
): { ok: true; member: FactoryMemberRecord; initialCredentials: { username: string; password: string } } | { ok: false; status: 400 | 403 | 409; error: string } {
  if (isProtectedDemoFactory(factoryId)) {
    return { ok: false, status: 403, error: DEMO_FACTORY_PROTECTED_ERROR };
  }
  const rawUser = input.username.trim();
  const username = rawUser.toLowerCase();
  if (!USERNAME_RE.test(rawUser)) {
    return { ok: false, status: 400, error: "成员用户名需为 3–32 位字母、数字、下划线、横线或中文。" };
  }
  if (!isFactoryRole(input.role)) {
    return { ok: false, status: 400, error: "无效的角色类型，仅支持 owner / estimator / production。" };
  }
  const initialPassword = (input.password ?? "").trim() || `Fs${crypto.randomBytes(4).toString("hex")}!`;
  if (initialPassword.length < 6 || initialPassword.length > 128) {
    return { ok: false, status: 400, error: "初始密码需为 6–128 位。" };
  }
  const conn = db();
  if (conn.prepare("SELECT 1 FROM users WHERE username = ?").get(username)) {
    return { ok: false, status: 409, error: "该用户名已被占用，请使用其他登录名。" };
  }

  const userId = `u_${crypto.randomBytes(8).toString("hex")}`;
  const memberId = `fm_${crypto.randomBytes(8).toString("hex")}`;
  const displayName = (input.displayName ?? rawUser).trim().slice(0, 40) || rawUser;
  const title = (input.title ?? FACTORY_ROLE_LABELS[input.role]).trim().slice(0, 40) || FACTORY_ROLE_LABELS[input.role];
  const nowIso = new Date().toISOString();

  transaction(conn, () => {
    conn
      .prepare("INSERT INTO users (id, username, password_hash, display_name, role, auth_provider, created_at) VALUES (?, ?, ?, ?, 'owner', 'factory', ?)")
      .run(userId, username, hashPassword(initialPassword), displayName, Date.now());
    conn
      .prepare("INSERT INTO factory_members (id, factory_id, user_id, role, title, status, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?)")
      .run(memberId, factoryId, userId, input.role, title, nowIso);
  });

  return {
    ok: true,
    member: {
      id: memberId,
      factoryId,
      userId,
      username,
      displayName,
      role: input.role,
      title,
      status: "active",
      createdAt: nowIso,
    },
    initialCredentials: { username, password: initialPassword },
  };
}

function countActiveOwners(factoryId: string): number {
  const row = db()
    .prepare("SELECT COUNT(*) AS n FROM factory_members WHERE factory_id = ? AND role = 'owner' AND status = 'active'")
    .get(factoryId) as { n?: number } | undefined;
  return Number(row?.n ?? 0);
}

export function updateFactoryMember(
  factoryId: string,
  memberId: string,
  patch: { role?: FactoryRole; status?: "active" | "disabled"; title?: string },
): { ok: true; member: FactoryMemberRecord } | { ok: false; status: 400 | 403 | 404 | 409; error: string } {
  const conn = db();
  const row = conn
    .prepare(
      `SELECT m.id, m.factory_id, m.user_id, m.role, m.title, m.status, m.created_at, u.username, u.display_name
       FROM factory_members m
       JOIN users u ON u.id = m.user_id
       WHERE m.id = ? AND m.factory_id = ?`,
    )
    .get(memberId, factoryId) as Record<string, unknown> | undefined;
  if (!row) {
    return { ok: false, status: 404, error: "成员不存在或不属于本工厂。" };
  }
  if (isProtectedDemoFactory(factoryId)) {
    return { ok: false, status: 403, error: DEMO_FACTORY_PROTECTED_ERROR };
  }

  const curRole: FactoryRole = isFactoryRole(row.role) ? row.role : "production";
  const curStatus: "active" | "disabled" = row.status === "disabled" ? "disabled" : "active";
  const nextRole = patch.role !== undefined ? patch.role : curRole;
  const nextStatus = patch.status !== undefined ? patch.status : curStatus;
  if (!isFactoryRole(nextRole)) {
    return { ok: false, status: 400, error: "无效的角色类型。" };
  }
  if (nextStatus !== "active" && nextStatus !== "disabled") {
    return { ok: false, status: 400, error: "无效的成员状态。" };
  }
  const nextTitle = patch.title !== undefined ? patch.title.trim().slice(0, 40) || FACTORY_ROLE_LABELS[nextRole] : String(row.title ?? "");

  const wasActiveOwner = curRole === "owner" && curStatus === "active";
  const stillActiveOwner = nextRole === "owner" && nextStatus === "active";
  if (wasActiveOwner && !stillActiveOwner && countActiveOwners(factoryId) <= 1) {
    return { ok: false, status: 409, error: "必须保留至少一位在职厂长 / 管理员（owner），无法降权或停用最后一位管理员。" };
  }

  conn
    .prepare("UPDATE factory_members SET role = ?, status = ?, title = ? WHERE id = ? AND factory_id = ?")
    .run(nextRole, nextStatus, nextTitle, memberId, factoryId);

  return {
    ok: true,
    member: {
      id: String(row.id),
      factoryId,
      userId: String(row.user_id),
      username: String(row.username),
      displayName: String(row.display_name),
      role: nextRole,
      title: nextTitle,
      status: nextStatus,
      createdAt: String(row.created_at),
    },
  };
}

export function deleteFactoryMember(
  factoryId: string,
  memberId: string,
): { ok: true } | { ok: false; status: 403 | 404 | 409; error: string } {
  const conn = db();
  const row = conn
    .prepare("SELECT id, role, status FROM factory_members WHERE id = ? AND factory_id = ?")
    .get(memberId, factoryId) as { id?: string; role?: string; status?: string } | undefined;
  if (!row?.id) {
    return { ok: false, status: 404, error: "成员不存在或不属于本工厂。" };
  }
  if (isProtectedDemoFactory(factoryId)) {
    return { ok: false, status: 403, error: DEMO_FACTORY_PROTECTED_ERROR };
  }
  if (row.role === "owner" && row.status === "active" && countActiveOwners(factoryId) <= 1) {
    return { ok: false, status: 409, error: "无法移除最后一位在职厂长 / 管理员（owner）。" };
  }
  conn.prepare("DELETE FROM factory_members WHERE id = ? AND factory_id = ?").run(memberId, factoryId);
  return { ok: true };
}

export function updateFactoryProfile(
  factoryId: string,
  patch: {
    name?: string;
    city?: string;
    leadDays?: number;
    moqCny?: number;
    specialties?: string[];
    certifications?: string[];
    supportedPorts?: string[];
    catalogKeys?: string[];
  },
): { ok: true; factory: FactoryRecord } | { ok: false; status: 400 | 403 | 404; error: string } {
  if (isProtectedDemoFactory(factoryId)) {
    return { ok: false, status: 403, error: DEMO_FACTORY_PROTECTED_ERROR };
  }
  const current = getFactoryById(factoryId);
  if (!current) return { ok: false, status: 404, error: "工厂不存在。" };

  const name = patch.name !== undefined ? patch.name.trim() : current.name;
  if (name.length < 2 || name.length > 60) {
    return { ok: false, status: 400, error: "工厂名称需为 2–60 个字符。" };
  }
  const city = patch.city !== undefined ? patch.city.trim().slice(0, 32) || current.city : current.city;
  const leadDays =
    patch.leadDays !== undefined
      ? Math.round(Number(patch.leadDays))
      : current.leadDays;
  if (!Number.isFinite(leadDays) || leadDays < 3 || leadDays > 120) {
    return { ok: false, status: 400, error: "标准交期需在 3–120 天之间。" };
  }
  const moqCny =
    patch.moqCny !== undefined
      ? Math.round(Number(patch.moqCny))
      : current.moqCny;
  if (!Number.isFinite(moqCny) || moqCny < 500 || moqCny > 2_000_000) {
    return { ok: false, status: 400, error: "起订金额需在 ¥500–¥2,000,000 之间。" };
  }
  const specialties =
    patch.specialties !== undefined
      ? patch.specialties.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
      : current.specialties;
  const certifications =
    patch.certifications !== undefined
      ? [...new Set(patch.certifications.map((s) => String(s).trim()).filter(Boolean))].slice(0, 12)
      : current.certifications;
  const supportedPorts =
    patch.supportedPorts !== undefined
      ? patch.supportedPorts
          .map((p) => String(p).trim().toUpperCase())
          .filter((p) => ALLOWED_PORTS.has(p))
      : current.supportedPorts;
  const catalogKeys =
    patch.catalogKeys !== undefined
      ? [...new Set(patch.catalogKeys.map((k) => normalizeFactoryCatalogKey(String(k))).filter(Boolean))].slice(0, 12)
      : current.catalogKeys;
  const primaryCatalogKey = catalogKeys[0] ?? current.catalogKey;

  db()
    .prepare(
      `UPDATE factories
       SET name = ?, city = ?, lead_days = ?, moq_cny = ?, specialties = ?, certifications = ?, supported_ports = ?, catalog_key = ?, catalog_keys = ?
       WHERE id = ?`,
    )
    .run(
      name,
      city,
      leadDays,
      moqCny,
      JSON.stringify(specialties),
      JSON.stringify(certifications),
      JSON.stringify(supportedPorts),
      primaryCatalogKey,
      catalogKeys.length ? JSON.stringify(catalogKeys) : null,
      factoryId,
    );

  return { ok: true, factory: getFactoryById(factoryId)! };
}

function deriveOrderCraftContext(cutlist: CutlistSummary, destinationCountry: string): FactoryCraftContext {
  const panels = cutlist.panels ?? [];
  const allCutouts = panels.flatMap((p) => p.mepCutouts ?? []);
  const mepCutoutCount = allCutouts.length;
  const hasGasCutout = allCutouts.some((c) => c.trade === "gas" || /燃气/.test(c.label));
  const hasEmbeddedCatLitter = allCutouts.some((c) => /猫洞|猫砂/.test(c.label));
  const floorSet = new Set<string>();
  for (const p of panels) {
    if (p.floorCode) floorSet.add(p.floorCode);
    else if (p.packingMark) {
      const m = p.packingMark.match(/^(B\d+|\d+F)-/i);
      if (m) floorSet.add(m[1].toUpperCase());
    }
  }
  const ecoGradeTarget = /CARB-P2/i.test(cutlist.boardSpec)
    ? "CARB_P2"
    : /F☆☆☆☆|F4/i.test(cutlist.boardSpec)
      ? "F4_STAR"
      : /ENF/i.test(cutlist.boardSpec) || isDomesticDestination(destinationCountry)
        ? "ENF"
        : undefined;
  return {
    ...(mepCutoutCount > 0 ? { mepCutoutCount } : {}),
    ...(hasGasCutout ? { hasGasCutout: true } : {}),
    ...(hasEmbeddedCatLitter ? { hasEmbeddedCatLitter: true, hasPetSafeReq: true } : {}),
    ...(ecoGradeTarget ? { ecoGradeTarget } : {}),
    ...(floorSet.size > 0 ? { floorSummary: [...floorSet] } : {}),
    exactSheetCount: cutlist.boardCount,
  };
}

function mapEventRow(e: Record<string, unknown>): FactoryOrderEventRecord {
  return {
    id: String(e.id),
    orderId: String(e.order_id),
    actorUserId: e.actor_user_id ? String(e.actor_user_id) : null,
    actorName: e.actor_name ? String(e.actor_name) : "系统",
    actorRole: e.actor_role ? String(e.actor_role) : "production",
    fromStage: e.from_stage ? String(e.from_stage) : null,
    toStage: isFactoryOrderStage(e.to_stage) ? e.to_stage : "confirmed",
    note: e.note ? String(e.note) : "",
    ...(typeof e.photo_url === "string" && e.photo_url ? { photoUrl: e.photo_url } : {}),
    createdAt: String(e.created_at),
  };
}

function mapFactoryOrderRow(
  r: Record<string, unknown>,
  events: FactoryOrderEventRecord[],
  opts?: { includePanels?: boolean; totalEventsCount?: number },
): FactoryOrderPublic {
  const fullCutlist = parseCutlistSummary(r.cutlist_summary);
  const destinationCountry = String(r.destination_country);
  const craftContext = deriveOrderCraftContext(fullCutlist, destinationCountry);
  const includePanels = opts?.includePanels !== false;
  const panelCount = fullCutlist.panels?.length ?? 0;
  const hasMepCutouts = (craftContext.mepCutoutCount ?? 0) > 0;
  const cutlistSummary: CutlistSummary = includePanels
    ? {
        ...fullCutlist,
        panelCount,
        hasMepCutouts,
      }
    : {
        boardCount: fullCutlist.boardCount,
        utilizationPct: fullCutlist.utilizationPct,
        boardSpec: fullCutlist.boardSpec,
        hardwareSummary: fullCutlist.hardwareSummary,
        packagingNote: fullCutlist.packagingNote,
        panelCount,
        hasMepCutouts,
        panelsOmitted: true,
      };
  return {
    id: String(r.id),
    factoryId: String(r.factory_id),
    rfqNo: r.rfq_no ? String(r.rfq_no) : null,
    groupId: r.group_id ? String(r.group_id) : null,
    title: String(r.title),
    destinationCountry,
    itemCount: Number(r.item_count),
    amountCny: r.amount_cny !== null && r.amount_cny !== undefined ? Number(r.amount_cny) : null,
    stage: isFactoryOrderStage(r.stage) ? r.stage : "confirmed",
    etaDays: r.eta_days !== null && r.eta_days !== undefined ? Number(r.eta_days) : null,
    cutlistSummary,
    craftContext,
    updatedAt: String(r.updated_at),
    createdAt: String(r.created_at),
    events,
    ...(opts?.totalEventsCount !== undefined ? { totalEventsCount: opts.totalEventsCount } : {}),
  };
}

export type ListFactoryOrdersOptions = {
  includePanels?: boolean;
  eventLimit?: number;
  limit?: number;
};

export function listFactoryOrders(factoryId: string, opts?: ListFactoryOrdersOptions): FactoryOrderPublic[] {
  const conn = db();
  const includePanels = opts?.includePanels !== false;
  const eventLimit = typeof opts?.eventLimit === "number" && opts.eventLimit > 0 ? Math.floor(opts.eventLimit) : undefined;
  const limitClause = typeof opts?.limit === "number" && opts.limit > 0 ? ` LIMIT ${Math.floor(opts.limit)}` : "";

  const rows = conn
    .prepare(
      `SELECT id, factory_id, rfq_no, group_id, title, destination_country, item_count, amount_cny, stage, eta_days, cutlist_summary, updated_at, created_at
       FROM factory_orders
       WHERE factory_id = ?
       ORDER BY updated_at DESC${limitClause}`,
    )
    .all(factoryId) as Record<string, unknown>[];

  const orderIds = rows.map((r) => String(r.id));
  const eventsByOrder = new Map<string, FactoryOrderEventRecord[]>();
  const totalEventsByOrder = new Map<string, number>();
  if (orderIds.length) {
    const placeholders = orderIds.map(() => "?").join(",");
    if (eventLimit !== undefined) {
      const evRows = conn
        .prepare(
          `SELECT id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, photo_url, created_at, total_cnt
           FROM (
             SELECT id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, photo_url, created_at,
                    ROW_NUMBER() OVER (PARTITION BY order_id ORDER BY created_at DESC) AS rn,
                    COUNT(*) OVER (PARTITION BY order_id) AS total_cnt
             FROM factory_order_events
             WHERE order_id IN (${placeholders})
           )
           WHERE rn <= ?
           ORDER BY created_at DESC`,
        )
        .all(...orderIds, eventLimit) as Record<string, unknown>[];
      for (const e of evRows) {
        const oid = String(e.order_id);
        const list = eventsByOrder.get(oid) ?? [];
        list.push(mapEventRow(e));
        eventsByOrder.set(oid, list);
        if (!totalEventsByOrder.has(oid)) totalEventsByOrder.set(oid, Number(e.total_cnt ?? list.length));
      }
    } else {
      const evRows = conn
        .prepare(
          `SELECT id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, photo_url, created_at
           FROM factory_order_events
           WHERE order_id IN (${placeholders})
           ORDER BY created_at DESC`,
        )
        .all(...orderIds) as Record<string, unknown>[];
      for (const e of evRows) {
        const oid = String(e.order_id);
        const list = eventsByOrder.get(oid) ?? [];
        list.push(mapEventRow(e));
        eventsByOrder.set(oid, list);
      }
    }
  }

  return rows.map((r) => {
    const oid = String(r.id);
    const evs = eventsByOrder.get(oid) ?? [];
    const totalEventsCount = eventLimit !== undefined ? (totalEventsByOrder.get(oid) ?? 0) : evs.length;
    return mapFactoryOrderRow(r, evs, { includePanels, totalEventsCount });
  });
}

/** 单行精准查询某工厂名下的单笔排产订单（含完整 panels 与完整事件流水，零 PII / 零 design_id） */
export function getFactoryOrderForTenant(factoryId: string, orderId: string): FactoryOrderPublic | null {
  const conn = db();
  const row = conn
    .prepare(
      `SELECT id, factory_id, rfq_no, group_id, title, destination_country, item_count, amount_cny, stage, eta_days, cutlist_summary, updated_at, created_at
       FROM factory_orders
       WHERE id = ? AND factory_id = ?`,
    )
    .get(orderId, factoryId) as Record<string, unknown> | undefined;
  if (!row) return null;
  const evRows = conn
    .prepare(
      `SELECT id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, photo_url, created_at
       FROM factory_order_events
       WHERE order_id = ?
       ORDER BY created_at DESC`,
    )
    .all(orderId) as Record<string, unknown>[];
  const events = evRows.map(mapEventRow);
  return mapFactoryOrderRow(row, events, { includePanels: true, totalEventsCount: events.length });
}

/** 超轻量订单归属校验（仅 SELECT 1，供图片上传等不需解析板件 JSON 的接口使用） */
export function assertFactoryOrderOwnership(factoryId: string, orderId: string): boolean {
  const row = db()
    .prepare("SELECT 1 FROM factory_orders WHERE id = ? AND factory_id = ? LIMIT 1")
    .get(orderId, factoryId);
  return Boolean(row);
}

const STAGE_TO_DESIGN_MILESTONE: Record<FactoryOrderStage, OrderStage> = {
  confirmed: "deposit",
  cutting: "production",
  edge_banding: "production",
  qc_passed: "qc",
  packed: "warehouse",
  shipped: "shipped",
};

const STAGE_TO_CONSTRUCTION_PROCUREMENT: Record<FactoryOrderStage, "deposit_paid" | "awaiting_delivery" | "installed"> = {
  confirmed: "deposit_paid",
  cutting: "deposit_paid",
  edge_banding: "deposit_paid",
  qc_passed: "deposit_paid",
  packed: "awaiting_delivery",
  shipped: "awaiting_delivery",
};

const SAFE_WORKSHOP_PHOTO_URL_RE = /^\/api\/factory\/orders\/[A-Za-z0-9_-]{3,64}\/photo\/[A-Za-z0-9_.-]{3,64}$/;

export function sanitizeWorkshopPhotoUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim();
  if (!clean || clean.length > 256) return null;
  return SAFE_WORKSHOP_PHOTO_URL_RE.test(clean) ? clean : null;
}

export async function advanceFactoryOrderStage(
  factoryId: string,
  orderId: string,
  input: { toStage: FactoryOrderStage; note?: string; photoUrl?: string },
  actor: { userId: string; displayName: string; role: FactoryRole },
): Promise<{ ok: true; order: FactoryOrderPublic; event: FactoryOrderEventRecord } | { ok: false; status: 400 | 404; error: string }> {
  if (!isFactoryOrderStage(input.toStage)) {
    return { ok: false, status: 400, error: "无效的生产阶段。" };
  }
  const conn = db();
  const row = conn
    .prepare("SELECT id, factory_id, design_id, stage, destination_country FROM factory_orders WHERE id = ? AND factory_id = ?")
    .get(orderId, factoryId) as { id?: string; factory_id?: string; design_id?: string | null; stage?: string; destination_country?: string } | undefined;
  if (!row?.id) {
    return { ok: false, status: 404, error: "生产订单不存在或不属于本工厂。" };
  }

  const fromStage = row.stage ? String(row.stage) : "confirmed";
  const stageLbl = stageLabelForOrder(input.toStage, row.destination_country);
  const note = (input.note ?? "").trim().slice(0, 300) || `推进至「${stageLbl}」`;
  const photoUrl = sanitizeWorkshopPhotoUrl(input.photoUrl);
  const nowIso = new Date().toISOString();
  const eventId = `ev_${crypto.randomBytes(6).toString("hex")}`;

  transaction(conn, () => {
    conn
      .prepare("UPDATE factory_orders SET stage = ?, updated_at = ? WHERE id = ? AND factory_id = ?")
      .run(input.toStage, nowIso, orderId, factoryId);
    conn
      .prepare(
        `INSERT INTO factory_order_events (id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, photo_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(eventId, orderId, actor.userId, actor.displayName, actor.role, fromStage, input.toStage, note, photoUrl, nowIso);
  });

  // 如关联了业主方案，安全镜像同步里程碑日期到 order tracker 与施工指挥中心 materials 采购状态（绝不反向暴露业主隐私给工厂）
  if (row.design_id) {
    const milestone = STAGE_TO_DESIGN_MILESTONE[input.toStage];
    const today = nowIso.slice(0, 10);
    const isCn = isDomesticDestination(row.destination_country);
    const nextProcStatus =
      isCn && input.toStage === "shipped"
        ? "installed"
        : STAGE_TO_CONSTRUCTION_PROCUREMENT[input.toStage];
    await updateDesign(String(row.design_id), (d) => {
      const existingMats = d.construction?.materials?.items ?? [];
      const hasCabMat = existingMats.some((it) => it.category === "cabinets");
      const syncedMaterials = existingMats.length
        ? existingMats.map((it) =>
            it.category === "cabinets" || (!hasCabMat && it.category === "other")
              ? {
                  ...it,
                  status: nextProcStatus,
                  note: `[MES ${today}] 佛山车间进度：${stageLbl}${note ? ` · ${note.slice(0, 80)}` : ""}`,
                }
              : it,
          )
        : [
            {
              id: `mat_mes_${orderId.slice(-8)}`,
              category: "cabinets" as const,
              name: "全屋定制柜 / 工厂直采家具",
              linkedStageId: "install_grout" as const,
              leadDaysBeforeStage: 25,
              status: nextProcStatus,
              vendors: [],
              note: `[MES ${today}] 佛山车间进度：${stageLbl}${note ? ` · ${note.slice(0, 80)}` : ""}`,
            },
          ];
      return {
        ...d,
        order: { ...(d.order ?? {}), [milestone]: today },
        construction: {
          ...(d.construction ?? {}),
          materials: { items: syncedMaterials },
        },
      };
    }).catch(() => {});
  }

  const updated = getFactoryOrderForTenant(factoryId, orderId)!;
  const event = updated.events.find((e) => e.id === eventId) ?? updated.events[0];
  return { ok: true, order: updated, event };
}

/** 重置演示/评委隔离订单回到「开料下料（cutting）」阶段，确保多评委可反复演示「开料下料 → 封边打孔」流程。 */
export async function resetDemoFactoryOrder(
  factoryId: string,
  orderId: string,
  actor: { userId: string; displayName: string; role: FactoryRole },
): Promise<{ ok: true; order: FactoryOrderPublic; event: FactoryOrderEventRecord } | { ok: false; status: 403 | 404; error: string }> {
  const conn = db();
  const row = conn
    .prepare("SELECT id, factory_id, design_id, stage, destination_country FROM factory_orders WHERE id = ? AND factory_id = ?")
    .get(orderId, factoryId) as { id?: string; factory_id?: string; design_id?: string | null; stage?: string; destination_country?: string } | undefined;
  if (!row?.id) {
    return { ok: false, status: 404, error: "生产订单不存在或不属于本工厂。" };
  }
  if (!isResettableDemoOrder(orderId)) {
    return { ok: false, status: 403, error: "仅预置演示单或评委隔离演示单支持一键重置演示阶段。" };
  }

  const fromStage = row.stage ? String(row.stage) : "cutting";
  const targetStage: FactoryOrderStage = "cutting";
  const nowIso = new Date().toISOString();
  const eventId = `ev_${crypto.randomBytes(6).toString("hex")}`;
  const note = `演示阶段已由 ${actor.displayName} 重置回「${stageLabelForOrder(targetStage, row.destination_country)}」，可供继续演示工序推进。`;

  transaction(conn, () => {
    conn
      .prepare("UPDATE factory_orders SET stage = ?, updated_at = ? WHERE id = ? AND factory_id = ?")
      .run(targetStage, nowIso, orderId, factoryId);
    conn
      .prepare(
        `INSERT INTO factory_order_events (id, order_id, actor_user_id, actor_name, actor_role, from_stage, to_stage, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(eventId, orderId, actor.userId, actor.displayName, actor.role, fromStage, targetStage, note, nowIso);
  });

  if (row.design_id) {
    const today = nowIso.slice(0, 10);
    await updateDesign(String(row.design_id), (d) => ({
      ...d,
      order: {
        ...(d.order?.deposit ? { deposit: d.order.deposit } : { deposit: today }),
        production: today,
      },
    })).catch(() => {});
  }

  const updated = getFactoryOrderForTenant(factoryId, orderId)!;
  const event = updated.events.find((e) => e.id === eventId) ?? updated.events[0];
  return { ok: true, order: updated, event };
}

const csvCell = (v: string | number | boolean | undefined | null) => {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function floorCodeToOrder(code?: string): number {
  if (!code) return 0;
  const mB = code.match(/^B(\d+)$/i);
  if (mB) return -Number(mB[1]);
  const mF = code.match(/^(\d+)F$/i);
  if (mF) return Number(mF[1]) - 1;
  return 0;
}

/** 确定性推导零业主 PII 的楼层排序键与分箱贴标（如 B1-影音室-CAB01 / 1F-客厅-CAB01 / 2F-主卧-CAB02） */
function deriveCutlistFloorMark(panel: CutlistPanelSpec, rowIdx: number): { levelOrder: number; floorMark: string } {
  if (panel.packingMark) {
    const levelOrder =
      panel.levelIndex !== undefined
        ? panel.levelIndex
        : floorCodeToOrder(panel.floorCode ?? panel.packingMark.split("-")[0]);
    return { levelOrder, floorMark: panel.packingMark };
  }
  const combined = `${panel.partCode} ${panel.partName}`;
  let levelOrder = panel.levelIndex ?? 0;
  let floorCode = panel.floorCode ?? (levelOrder < 0 ? `B${Math.abs(levelOrder)}` : `${levelOrder + 1}F`);
  if (!panel.floorCode && panel.levelIndex === undefined) {
    if (/\bB2\b|地下二层|地下2/i.test(combined)) {
      levelOrder = -2;
      floorCode = "B2";
    } else if (/\bB1\b|地下室|地下一层|地下/i.test(combined)) {
      levelOrder = -1;
      floorCode = "B1";
    } else if (/\b3F\b|三层|3层|阁楼/i.test(combined)) {
      levelOrder = 2;
      floorCode = "3F";
    } else if (/\b2F\b|二层|2层/i.test(combined)) {
      levelOrder = 1;
      floorCode = "2F";
    } else if (/\b4F\b|四层|4层/i.test(combined)) {
      levelOrder = 3;
      floorCode = "4F";
    }
  }
  const roomMatch = panel.partName.match(/(影音室|客餐厅|客厅|餐厅|主卧|次卧|儿童房|书房|衣帽间|厨房|玄关|和室|阁楼|阳台|卫浴)/);
  const roomTag = roomMatch ? roomMatch[1] : levelOrder < 0 ? "地下室" : levelOrder === 2 ? "阁楼" : "标准区";
  const seq = `CAB${String(rowIdx + 1).padStart(2, "0")}`;
  return { levelOrder, floorMark: `${floorCode}-${roomTag}-${seq}` };
}

/** 一次成型生成脱敏的佛山车间 CNC 开料清单 CSV（含楼层分箱贴标并按 B1→1F→2F→3F 预排序，带 UTF-8 BOM，零二次反解析、零业主 PII） */
export function buildOrderCutlistCsv(factory: FactoryRecord, order: FactoryOrderPublic): string {
  const isCn = isDomesticDestination(order.destinationCountry);
  const stageLbl = stageLabelForOrder(order.stage, order.destinationCountry);
  const destLabel = isCn ? "CN 国内直发" : order.destinationCountry;
  const header = [
    "订单编号",
    "生产工厂",
    isCn ? "配送区域" : "出口目的地",
    "当前工序",
    "部件编码",
    "部件名称",
    "板材规格",
    "厚度(mm)",
    "宽度(mm)",
    "长度(mm)",
    "数量",
    "封边工艺",
    "纹理锁定",
    "背板水电/机电开孔坐标(MEP_Cutout)",
    "套料板数",
    "板材利用率(%)",
    "五金配单",
    isCn ? "国内直发包装与安装说明" : "出口包装要求",
    "楼层分箱贴标 (Floor Mark)",
  ];
  const panels: CutlistPanelSpec[] = order.cutlistSummary.panels?.length
    ? order.cutlistSummary.panels
    : [
        {
          partCode: "STD-PANEL-01",
          partName: "柜体主立板",
          material: order.cutlistSummary.boardSpec,
          thicknessMm: 18,
          widthMm: 580,
          lengthMm: 2200,
          qty: Math.max(2, order.itemCount),
          edgeBanding: "四边 1.0mm PUR",
          grainLock: true,
        },
      ];
  const formatMepCutouts = (cutouts?: CutlistMepCutout[]) => {
    if (!cutouts?.length) return "";
    return cutouts
      .map(
        (c) =>
          `${c.label} (距左${c.offsetLeftMm}mm, 距底${c.elevationBottomMm}mm${c.widthMm && c.heightMm ? `, ${c.widthMm}×${c.heightMm}mm` : ""})`,
      )
      .join(" ; ");
  };
  const enriched = panels.map((p, idx) => {
    const { levelOrder, floorMark } = deriveCutlistFloorMark(p, idx);
    return {
      levelOrder,
      idx,
      cells: [
        order.id,
        factory.name,
        destLabel,
        stageLbl,
        p.partCode,
        p.partName,
        p.material,
        p.thicknessMm,
        p.widthMm,
        p.lengthMm,
        p.qty,
        p.edgeBanding,
        p.grainLock ? "锁定直纹" : "可旋转套料",
        formatMepCutouts(p.mepCutouts),
        order.cutlistSummary.boardCount,
        order.cutlistSummary.utilizationPct,
        order.cutlistSummary.hardwareSummary,
        order.cutlistSummary.packagingNote,
        floorMark,
      ],
    };
  });
  enriched.sort((a, b) => a.levelOrder - b.levelOrder || a.idx - b.idx);
  return "\uFEFF" + [header, ...enriched.map((r) => r.cells)].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
