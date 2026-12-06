// SQLite 数据库（Node 自带的 node:sqlite，不需要额外依赖）。默认文件 data/kanshan.db，可用 KANSHAN_DB 改路径（测试用 ":memory:"）。
//
// 表：
//   homes       房屋。户型、目的地、送货尺寸、水电、入住日、项目名只存在这里。
//   designs     方案。只存方案自己的字段；读取时由 store.ts 合并房屋字段。
//               plan_key 记录摆放是在哪一版户型上做的，房屋换了户型，旧摆放读出来就是空的。
//   rfq_tokens  工厂回价链接的 token：一个 token 只能看、只能回一张询价单。
//   kv_cache    外部接口（知乎）的结果缓存，省额度。
//   share_tokens 只读分享链接的 token：拿到它只能看导出页，不能改方案、不能调用智能体。
//   rate_limits 接口限流计数（固定窗口）。
//   estates     楼盘（真实项目）；没有时用代码里的示例楼盘。
//   group_orders / group_members 同楼盘拼单：每户一个成员，记下参与拼单的是哪个方案。
//   factories / factory_members / factory_orders / factory_order_events 佛山合作工厂认证、三角色权限与多单排产履约表。
// 每张业务表都有 version 列，用于乐观并发：写入时版本对不上就重试或合并。
//
// 第一次建库时把旧版 data/homes、data/designs 下的 JSON 文件导入进来；旧文件保留不删。
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { projectKey } from "./home/pool";
import { HOME_FIELDS } from "./home/types";
import { designTag } from "./home/rfq";

/** 摆放属于哪一版户型。换户型（含重新上传）时 floorplanRevision 一定加 1，所以这个值不会回到旧值。 */
export const planKey = (x: { floorplanId?: string; floorplanRevision?: number }) => `${x.floorplanId ?? ""}|${x.floorplanRevision ?? 0}`;

type Json = Record<string, unknown>;

const MIGRATIONS: ((db: DatabaseSync) => void)[] = [
  // 1：房屋、方案两张表，数据整体存 JSON
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS homes (
        id TEXT PRIMARY KEY, market TEXT NOT NULL, project_key TEXT,
        created_at INTEGER NOT NULL, updated_at INTEGER, data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS homes_project ON homes (market, project_key);
      CREATE TABLE IF NOT EXISTS designs (
        id TEXT PRIMARY KEY, home_id TEXT,
        created_at INTEGER NOT NULL, updated_at INTEGER, data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS designs_home ON designs (home_id, created_at);
    `);
    importJsonFiles(db);
  },
  // 2：方案不再保存房屋字段的副本；加版本号；回价 token；外部接口缓存
  (db) => {
    db.exec(`
      ALTER TABLE homes ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE designs ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE designs ADD COLUMN plan_key TEXT;
      CREATE TABLE IF NOT EXISTS rfq_tokens (
        token TEXT PRIMARY KEY, design_id TEXT NOT NULL, rfq_no TEXT NOT NULL, created_at INTEGER NOT NULL,
        UNIQUE (design_id, rfq_no)
      );
      CREATE TABLE IF NOT EXISTS kv_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL);
    `);
    const homes = new Set(db.prepare("SELECT id FROM homes").all().map((r) => String(r.id)));
    const update = db.prepare("UPDATE designs SET data = ?, plan_key = ? WHERE id = ?");
    for (const row of db.prepare("SELECT id, home_id, data FROM designs").all()) {
      if (typeof row.home_id !== "string" || !homes.has(row.home_id)) continue; // 没有房屋的旧方案保持完整，迁移时再拆
      const d = JSON.parse(String(row.data)) as Json;
      const key = planKey(d as { floorplanId?: string; floorplanRevision?: number });
      for (const k of HOME_FIELDS) delete d[k];
      update.run(JSON.stringify(d), key, String(row.id));
    }
  },
  // 3：询价单号不再包含方案 id（RFQ-<方案id>-01 → RFQ-<摘要>-01），已有回价和验货记录跟着改
  (db) => {
    const update = db.prepare("UPDATE designs SET data = ? WHERE id = ?");
    for (const row of db.prepare("SELECT id, data FROM designs").all()) {
      const id = String(row.id);
      const old = `RFQ-${id.toUpperCase()}-`;
      const text = String(row.data);
      if (text.includes(old)) update.run(text.split(old).join(`RFQ-${designTag(id)}-`), id);
    }
  },
  // 4：只读分享链接（每个方案一个 token，可以重新生成让旧链接失效）；接口限流计数
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS share_tokens (token TEXT PRIMARY KEY, design_id TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL);
    `);
  },
  // 5：同楼盘拼单（发起、加入、截单后合并询价）
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS group_orders (
        id TEXT PRIMARY KEY, estate_id TEXT NOT NULL, cutoff TEXT NOT NULL, created_at INTEGER NOT NULL, creator_home TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS group_orders_estate ON group_orders (estate_id, cutoff);
      CREATE TABLE IF NOT EXISTS group_members (
        group_id TEXT NOT NULL, home_id TEXT NOT NULL, design_id TEXT NOT NULL, joined_at INTEGER NOT NULL,
        PRIMARY KEY (group_id, home_id)
      );
    `);
  },
  // 6：楼盘（真实项目，用 scripts/import-estate.ts 录入；同 id 覆盖内置示例）
  (db) => {
    db.exec(`CREATE TABLE IF NOT EXISTS estates (id TEXT PRIMARY KEY, market TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL);`);
  },
  // 7：工厂匿名评价（采用过报价的方案才能评，每方案每厂一条；社群页聚合显示）
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS factory_reviews (
        id TEXT PRIMARY KEY, factory TEXT NOT NULL, design_id TEXT NOT NULL,
        rating INTEGER NOT NULL, tags TEXT NOT NULL, comment TEXT NOT NULL, created_at INTEGER NOT NULL,
        UNIQUE (factory, design_id)
      );
      CREATE INDEX IF NOT EXISTS factory_reviews_factory ON factory_reviews (factory);
    `);
  },
  // 8：房屋表增加 estate_id 索引列，避免同楼盘查询全表扫描 json_extract
  (db) => {
    db.exec(`
      ALTER TABLE homes ADD COLUMN estate_id TEXT;
      UPDATE homes SET estate_id = json_extract(data, '$.estateId') WHERE estate_id IS NULL;
      CREATE INDEX IF NOT EXISTS homes_estate ON homes (estate_id);
    `);
  },
  // 9：工厂工作台（每家工厂一个 token）；询价 token 按签发时间列出
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS factory_tokens (token TEXT PRIMARY KEY, factory TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS rfq_tokens_created ON rfq_tokens (created_at);
    `);
  },
  // 10：公网沙盒模式（owner_sid 访客隔离 + is_demo 官方只读示范屋）
  (db) => {
    const cols = new Set(db.prepare("PRAGMA table_info(homes)").all().map((r) => String(r.name)));
    if (!cols.has("owner_sid")) db.exec("ALTER TABLE homes ADD COLUMN owner_sid TEXT;");
    if (!cols.has("is_demo")) db.exec("ALTER TABLE homes ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;");
    db.exec("CREATE INDEX IF NOT EXISTS homes_owner ON homes (owner_sid, is_demo);");
  },
  // 11：佛山工厂端升级 — 询价单快照（rfq_tokens.snapshot）、工厂常用条款模板（factory_templates）、同楼盘拼单阶梯报价（group_quotes）
  (db) => {
    const rfqCols = new Set(db.prepare("PRAGMA table_info(rfq_tokens)").all().map((r) => String(r.name)));
    if (!rfqCols.has("snapshot")) db.exec("ALTER TABLE rfq_tokens ADD COLUMN snapshot TEXT;");
    db.exec(`
      CREATE TABLE IF NOT EXISTS factory_templates (
        factory TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS group_quotes (
        group_id TEXT NOT NULL,
        factory TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (group_id, factory)
      );
      CREATE INDEX IF NOT EXISTS group_quotes_group ON group_quotes (group_id);
      CREATE INDEX IF NOT EXISTS group_quotes_factory ON group_quotes (factory);
    `);
  },
  // 12：性能优化 — rfq_tokens 增加 factory 索引列（避免工厂工作台全表扫描），拼单成员按入组时间建索引
  (db) => {
    const rfqCols = new Set(db.prepare("PRAGMA table_info(rfq_tokens)").all().map((r) => String(r.name)));
    if (!rfqCols.has("factory")) db.exec("ALTER TABLE rfq_tokens ADD COLUMN factory TEXT;");
    db.exec(`
      UPDATE rfq_tokens SET factory = json_extract(snapshot, '$.factory') WHERE factory IS NULL AND snapshot IS NOT NULL;
      CREATE INDEX IF NOT EXISTS rfq_tokens_factory ON rfq_tokens (factory, created_at DESC);
      CREATE INDEX IF NOT EXISTS group_members_group_joined ON group_members (group_id, joined_at);
    `);
  },
  // 13：账号与登录会话表（支持账号密码登录、注册与记住登录状态）
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'owner',
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions (user_id);
      CREATE INDEX IF NOT EXISTS auth_sessions_expires ON auth_sessions (expires_at);
    `);
  },
  // 14：佛山 B2B 认证工厂端（factories / factory_members / factory_orders / factory_order_events）+ users 知乎绑定字段
  (db) => {
    const userCols = new Set(db.prepare("PRAGMA table_info(users)").all().map((r) => String(r.name)));
    if (!userCols.has("zhihu_uid")) db.exec("ALTER TABLE users ADD COLUMN zhihu_uid TEXT;");
    if (!userCols.has("auth_provider")) db.exec("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'local';");
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS users_zhihu_uid ON users (zhihu_uid) WHERE zhihu_uid IS NOT NULL;
      CREATE TABLE IF NOT EXISTS factories (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        catalog_key TEXT,
        city TEXT,
        specialties TEXT,
        supported_ports TEXT,
        lead_days INTEGER NOT NULL DEFAULT 18,
        moq_cny INTEGER NOT NULL DEFAULT 15000,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS factories_catalog_key ON factories (catalog_key);
      CREATE TABLE IF NOT EXISTS factory_members (
        id TEXT PRIMARY KEY,
        factory_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL,
        title TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        UNIQUE (factory_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS factory_members_user ON factory_members (user_id);
      CREATE INDEX IF NOT EXISTS factory_members_factory ON factory_members (factory_id);
      CREATE TABLE IF NOT EXISTS factory_orders (
        id TEXT PRIMARY KEY,
        factory_id TEXT NOT NULL,
        design_id TEXT,
        rfq_no TEXT,
        group_id TEXT,
        title TEXT NOT NULL,
        destination_country TEXT NOT NULL,
        item_count INTEGER NOT NULL,
        amount_cny INTEGER,
        stage TEXT NOT NULL DEFAULT 'confirmed',
        eta_days INTEGER,
        cutlist_summary TEXT,
        updated_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS factory_orders_factory ON factory_orders (factory_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS factory_order_events (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        actor_user_id TEXT,
        actor_name TEXT,
        actor_role TEXT,
        from_stage TEXT,
        to_stage TEXT,
        note TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS factory_order_events_order ON factory_order_events (order_id, created_at DESC);
    `);
  },
  // 15：房屋表增加 user_id 归属列与索引，支持登录用户与匿名访客双通道多评委并发隔离
  (db) => {
    const cols = new Set(db.prepare("PRAGMA table_info(homes)").all().map((r) => String(r.name)));
    if (!cols.has("user_id")) db.exec("ALTER TABLE homes ADD COLUMN user_id TEXT;");
    db.exec("CREATE INDEX IF NOT EXISTS idx_homes_user_id ON homes (user_id);");
  },
  // 16：匿名访客免费体验额度持久化计数表（按 kanshan_sid 追踪，服务重启不丢失）
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS anon_quotas (
        sid TEXT NOT NULL,
        quota_key TEXT NOT NULL,
        used INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (sid, quota_key)
      );
      CREATE INDEX IF NOT EXISTS anon_quotas_updated ON anon_quotas (updated_at);
    `);
  },
  // 17：知乎 S3 官方 OAuth 用户画像字段（hash_id、avatar_url、headline）
  (db) => {
    const userCols = new Set(db.prepare("PRAGMA table_info(users)").all().map((r) => String(r.name)));
    if (!userCols.has("zhihu_hash_id")) db.exec("ALTER TABLE users ADD COLUMN zhihu_hash_id TEXT;");
    if (!userCols.has("avatar_url")) db.exec("ALTER TABLE users ADD COLUMN avatar_url TEXT;");
    if (!userCols.has("headline")) db.exec("ALTER TABLE users ADD COLUMN headline TEXT;");
    db.exec("CREATE INDEX IF NOT EXISTS users_zhihu_hash_id ON users (zhihu_hash_id) WHERE zhihu_hash_id IS NOT NULL;");
  },
  // 18：知乎开放平台双层持久化缓存表（L2 SQLite，按配额分级 fresh TTL + stale_until 容灾，服务重启不丢失）
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS zhihu_api_cache (
        cache_key TEXT PRIMARY KEY,
        capability TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        stale_until INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS zhihu_api_cache_capability ON zhihu_api_cache (capability, expires_at);
      CREATE INDEX IF NOT EXISTS zhihu_api_cache_stale ON zhihu_api_cache (stale_until);
    `);
  },
  // 19：合作工厂多 catalog_keys 路由映射（JSON 数组，兼容旧 catalog_key 单列，打通定制柜/儿童房/宠物房/建材厂收件箱路由）
  (db) => {
    const facCols = new Set(db.prepare("PRAGMA table_info(factories)").all().map((r) => String(r.name)));
    if (!facCols.has("catalog_keys")) db.exec("ALTER TABLE factories ADD COLUMN catalog_keys TEXT;");
    db.exec(`
      UPDATE factories
      SET catalog_keys = json_array(catalog_key)
      WHERE catalog_keys IS NULL AND catalog_key IS NOT NULL AND trim(catalog_key) != '';
    `);
  },
  // 20：P1-1 车间质检/包装实拍照片列（factory_order_events.photo_url）+ P1-3 工厂环保与安全工艺资质（factories.certifications）
  (db) => {
    const evCols = new Set(db.prepare("PRAGMA table_info(factory_order_events)").all().map((r) => String(r.name)));
    if (!evCols.has("photo_url")) db.exec("ALTER TABLE factory_order_events ADD COLUMN photo_url TEXT;");
    const facCols = new Set(db.prepare("PRAGMA table_info(factories)").all().map((r) => String(r.name)));
    if (!facCols.has("certifications")) db.exec("ALTER TABLE factories ADD COLUMN certifications TEXT;");
  },
  // 21：商家端性能优化 — 补齐 5 个 P0 核心索引 + 6 个 P2 复合索引 + rfq_tokens 物化摘要缓存列
  (db) => {
    const rfqCols = new Set(db.prepare("PRAGMA table_info(rfq_tokens)").all().map((r) => String(r.name)));
    if (!rfqCols.has("design_updated_at")) db.exec("ALTER TABLE rfq_tokens ADD COLUMN design_updated_at INTEGER;");
    if (!rfqCols.has("inbox_cache")) db.exec("ALTER TABLE rfq_tokens ADD COLUMN inbox_cache TEXT;");
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_factory_orders_design ON factory_orders (design_id, updated_at DESC) WHERE design_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_factory_orders_group ON factory_orders (group_id, updated_at DESC) WHERE group_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_group_members_design ON group_members (design_id);
      CREATE INDEX IF NOT EXISTS idx_group_members_home ON group_members (home_id);
      CREATE INDEX IF NOT EXISTS idx_rfq_tokens_rfq_no ON rfq_tokens (rfq_no);
      CREATE INDEX IF NOT EXISTS idx_group_orders_created ON group_orders (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_group_quotes_factory_updated ON group_quotes (factory, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_group_quotes_group_updated ON group_quotes (group_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_factory_reviews_factory_created ON factory_reviews (factory, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_factory_members_user_status ON factory_members (user_id, status, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_factory_orders_factory_rfq ON factory_orders (factory_id, rfq_no);
      CREATE INDEX IF NOT EXISTS idx_factory_orders_factory_group ON factory_orders (factory_id, group_id);
    `);
  },
];

/** 当前数据库版本（迁移的个数） */
export const SCHEMA_VERSION = MIGRATIONS.length;

/** 旧版文件存储 → 数据库（只在第 1 版建表时执行）。 */
function importJsonFiles(db: DatabaseSync) {
  if (process.env.KANSHAN_DB === ":memory:") return;
  const root = path.join(process.cwd(), "data");
  const read = (dir: string) => {
    try {
      return fs.readdirSync(dir).filter((f) => f.endsWith(".json") && !f.startsWith(".")).flatMap((f) => {
        try {
          const v = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
          return v && typeof v.id === "string" && f === `${v.id}.json` ? [v as Json] : [];
        } catch {
          return [];
        }
      });
    } catch {
      return [];
    }
  };
  const homes = read(path.join(root, "homes"));
  const designs = read(path.join(root, "designs"));
  if (!homes.length && !designs.length) return;
  const insertHome = db.prepare("INSERT OR IGNORE INTO homes (id, market, project_key, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)");
  const insertDesign = db.prepare("INSERT OR IGNORE INTO designs (id, home_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)");
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  for (const h of homes) insertHome.run(String(h.id), String(h.market ?? "SG"), projectKey(h.project as string) || null, num(h.createdAt) ?? 0, num(h.updatedAt), JSON.stringify(h));
  for (const d of designs) insertDesign.run(String(d.id), typeof d.homeId === "string" ? d.homeId : null, num(d.createdAt) ?? 0, num(d.updatedAt), JSON.stringify(d));
  console.log(`[db] imported ${homes.length} homes and ${designs.length} designs from JSON files`);
}

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = run();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

function migrate(db: DatabaseSync) {
  const version = Number(db.prepare("PRAGMA user_version").get()?.user_version ?? 0);
  for (let v = version; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      MIGRATIONS[v](db);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

// 开发模式热更新会重新执行模块，连接挂在 globalThis 上复用；
// 热更新后代码里的迁移可能变多了，所以同时记下这个连接已经迁移到第几版，不够就补跑。
const state = globalThis as typeof globalThis & { kanshanDb?: { file: string; db: DatabaseSync; version: number } };

export function db(): DatabaseSync {
  const file = process.env.KANSHAN_DB || path.join(process.cwd(), "data/kanshan.db");
  const cached = state.kanshanDb;
  if (cached?.file === file) {
    if ((cached.version ?? 0) < MIGRATIONS.length) {
      migrate(cached.db);
      cached.version = MIGRATIONS.length;
    }
    return cached.db;
  }
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const conn = new DatabaseSync(file, { timeout: 5000 }); // 别的进程（脚本）在写时最多等 5 秒
  if (file !== ":memory:") conn.exec("PRAGMA journal_mode = WAL");
  conn.exec("PRAGMA busy_timeout = 5000");
  conn.exec("PRAGMA foreign_keys = ON");
  conn.exec("PRAGMA synchronous = NORMAL");
  conn.exec("PRAGMA temp_store = MEMORY");
  conn.exec("PRAGMA cache_size = -16000");
  migrate(conn);
  state.kanshanDb = { file, db: conn, version: MIGRATIONS.length };
  return conn;
}

/** 简单的键值缓存（带过期时间） */
export function cacheGet<T>(key: string): T | undefined {
  const row = db().prepare("SELECT value, expires_at FROM kv_cache WHERE key = ?").get(key);
  if (!row || Number(row.expires_at) < Date.now()) return undefined;
  return JSON.parse(String(row.value)) as T;
}

let cacheWrites = 0;

export function cacheSet(key: string, value: unknown, ttlMs: number) {
  const now = Date.now();
  const conn = db();
  conn.prepare("INSERT OR REPLACE INTO kv_cache (key, value, expires_at) VALUES (?, ?, ?)").run(key, JSON.stringify(value), now + ttlMs);
  if (++cacheWrites % 50 === 0) conn.prepare("DELETE FROM kv_cache WHERE expires_at < ?").run(now);
}
