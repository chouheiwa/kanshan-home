// SQLite 数据库（Node 自带的 node:sqlite，不需要额外依赖）。默认文件 data/kanshan.db，可用 KANSHAN_DB 改路径（测试用 ":memory:"）。
// 房屋、方案各一张表：要查询的字段单独成列，其余整体存 JSON（data 列）。
// 第一次建库时把旧版 data/homes、data/designs 下的 JSON 文件导入进来；旧文件保留不删。
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA_VERSION = 1;

function migrate(db: DatabaseSync) {
  const version = Number(db.prepare("PRAGMA user_version").get()?.user_version ?? 0);
  if (version >= SCHEMA_VERSION) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS homes (
      id          TEXT PRIMARY KEY,
      market      TEXT NOT NULL,
      project_key TEXT,
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER,
      data        TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS homes_project ON homes (market, project_key);
    CREATE TABLE IF NOT EXISTS designs (
      id         TEXT PRIMARY KEY,
      home_id    TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER,
      data       TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS designs_home ON designs (home_id, created_at);
  `);
}

/** 旧版文件存储 → 数据库。只在两张表都为空时执行一次。 */
function importJsonFiles(db: DatabaseSync, root: string, rows: { home: (v: Record<string, unknown>) => unknown[]; design: (v: Record<string, unknown>) => unknown[] }) {
  const count = (t: string) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()?.n ?? 0);
  if (count("homes") || count("designs")) return;
  const read = (dir: string) => {
    try {
      return fs.readdirSync(dir).filter((f) => f.endsWith(".json") && !f.startsWith(".")).flatMap((f) => {
        try {
          const v = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
          return v && typeof v.id === "string" && f === `${v.id}.json` ? [v as Record<string, unknown>] : [];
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
  transaction(db, () => {
    for (const h of homes) insertHome.run(...(rows.home(h) as Parameters<typeof insertHome.run>));
    for (const d of designs) insertDesign.run(...(rows.design(d) as Parameters<typeof insertDesign.run>));
  });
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

// 开发模式热更新会重新执行模块，连接挂在 globalThis 上复用
const state = globalThis as typeof globalThis & { kanshanDb?: { file: string; db: DatabaseSync } };

export function openDb(rows: Parameters<typeof importJsonFiles>[2]): DatabaseSync {
  const file = process.env.KANSHAN_DB || path.join(process.cwd(), "data/kanshan.db");
  if (state.kanshanDb?.file === file) return state.kanshanDb.db;
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 5000 }); // 别的进程（脚本）在写时最多等 5 秒
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  migrate(db);
  if (file !== ":memory:") importJsonFiles(db, path.join(process.cwd(), "data"), rows);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  state.kanshanDb = { file, db };
  return db;
}
