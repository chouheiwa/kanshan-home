// 存储：SQLite（见 src/lib/db.ts），房屋表 homes、方案表 designs。
// 户型、目的地、送货尺寸、水电点位属于房屋；方案保留一份副本（智能体、预算、渲染都直接读方案），
// 任何一边改了这些字段，都会同步到房屋和同一间屋的其他方案。
import crypto from "node:crypto";
import { openDb, transaction } from "../db";
import { DEFAULT_FLOORPLAN } from "./floorplan";
import { projectKey } from "./pool";
import { HOME_FIELDS, type Design, type Home, type ImportedFloorplan, type Lang } from "./types";

const safe = (id: string) => /^[a-z0-9]{6,20}$/.test(id);
const newId = () => crypto.randomBytes(10).toString("hex");

// ---------- 行 ↔ 对象 ----------
const homeRow = (h: Home) => [h.id, h.market, projectKey(h.project) || null, h.createdAt, h.updatedAt ?? null, JSON.stringify(h)];
const designRow = (d: Design) => [d.id, d.homeId ?? null, d.createdAt, d.updatedAt ?? null, JSON.stringify(d)];

const db = () =>
  openDb({
    home: (v) => homeRow(v as Home),
    design: (v) => designRow(v as Design),
  });

function parse<T>(row: { data?: unknown } | undefined): T | null {
  if (!row || typeof row.data !== "string") return null;
  try {
    return JSON.parse(row.data) as T;
  } catch {
    return null;
  }
}

const parseAll = <T>(rows: { data?: unknown }[]) => rows.map((r) => parse<T>(r)).filter((x): x is NonNullable<typeof x> => x !== null) as T[];

function writeHome(h: Home) {
  db().prepare("INSERT OR REPLACE INTO homes (id, market, project_key, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)").run(...(homeRow(h) as [string, string, string | null, number, number | null, string]));
}

function writeDesign(d: Design) {
  db().prepare("INSERT OR REPLACE INTO designs (id, home_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)").run(...(designRow(d) as [string, string | null, number, number | null, string]));
}

// ---------- 串行写入：同一个 id 的修改排队执行（包括流式的智能体回合） ----------
const processState = globalThis as typeof globalThis & { kanshanWrites?: Map<string, Promise<unknown>> };
const writes = (processState.kanshanWrites ??= new Map());

async function serialized<T>(key: string, run: () => Promise<T>): Promise<T> {
  const previous = writes.get(key);
  const next = (async () => {
    await previous?.catch(() => {});
    return run();
  })();
  writes.set(key, next);
  try {
    return await next;
  } finally {
    if (writes.get(key) === next) writes.delete(key);
  }
}

// ---------- 方案 ----------
export async function saveDesign(d: Design) {
  d.updatedAt = Date.now();
  writeDesign(d);
}

export async function loadDesign(id: string): Promise<Design | null> {
  if (!safe(id)) return null;
  return parse<Design>(db().prepare("SELECT data FROM designs WHERE id = ?").get(id));
}

export async function listDesigns(): Promise<Design[]> {
  return parseAll<Design>(db().prepare("SELECT data FROM designs").all());
}

export async function homeDesigns(homeId: string): Promise<Design[]> {
  return parseAll<Design>(db().prepare("SELECT data FROM designs WHERE home_id = ? ORDER BY created_at").all(homeId));
}

type CreateOptions = { homeId?: string; title?: string; name?: string };

/** 新方案。没给 homeId 时同时建一间房屋（脚本和旧接口走这条路）。 */
export async function createDesign(market: string, lang: Lang, floorplanId: string | null = DEFAULT_FLOORPLAN, importedFloorplan?: ImportedFloorplan, opts: CreateOptions = {}): Promise<Design> {
  const d: Design = {
    id: newId(), createdAt: Date.now(), market, lang,
    floorplanId: importedFloorplan?.id ?? floorplanId ?? undefined,
    awaitingFloorplan: floorplanId === null && !importedFloorplan ? true : undefined,
    importedFloorplan, placements: [], messages: [], notes: [],
  };
  if (opts.title) d.title = opts.title;
  const home = opts.homeId ? await loadHome(opts.homeId) : await saveNewHome(homeFromDesign(d, opts.name));
  if (!home) throw new Error("Home not found.");
  d.homeId = home.id;
  copyHomeFields(home, d);
  await saveDesign(d);
  return d;
}

/** 在房屋里加一个方案，可以从已有方案复制摆放和物料。 */
export async function createDesignInHome(homeId: string, lang: Lang, opts: { title?: string; from?: string } = {}): Promise<Design | null> {
  const home = await loadHome(homeId);
  if (!home) return null;
  const source = opts.from ? await loadDesign(opts.from) : null;
  const d: Design = {
    id: newId(), homeId, createdAt: Date.now(), market: home.market, lang,
    placements: source?.homeId === homeId ? structuredClone(source.placements) : [],
    finishes: source?.homeId === homeId && source.finishes ? { ...source.finishes } : undefined,
    messages: [], notes: [],
  };
  if (opts.title) d.title = opts.title.slice(0, 60);
  copyHomeFields(home, d);
  await saveDesign(d);
  return d;
}

function pickHomeFields(d: Design | Home): string {
  return JSON.stringify(HOME_FIELDS.map((k) => d[k] ?? null));
}

function copyHomeFields(from: Design | Home, to: Design | Home) {
  const target = to as Record<string, unknown>;
  const source = from as Record<string, unknown>;
  for (const k of HOME_FIELDS) {
    if (source[k] === undefined) delete target[k];
    else target[k] = structuredClone(source[k]);
  }
}

/** 房屋 → 方案。户型换了的话，旧户型上的摆放作废。 */
function applyHomeToDesign(home: Home, d: Design): Design {
  const planChanged = (d.floorplanRevision ?? 0) !== (home.floorplanRevision ?? 0) || (d.floorplanId ?? null) !== (home.floorplanId ?? null);
  copyHomeFields(home, d);
  if (planChanged) d.placements = [];
  return d;
}

async function updateDesignRaw(id: string, change: (design: Design) => Design | Promise<Design>): Promise<{ before: Design; after: Design } | null> {
  return serialized(`design:${id}`, async () => {
    const current = await loadDesign(id);
    if (!current) return null;
    const before = structuredClone(current);
    const after = await change(current);
    await saveDesign(after);
    return { before, after };
  });
}

/** 修改方案；如果改到了房屋字段，同步到房屋和兄弟方案。 */
export async function updateDesign(id: string, change: (design: Design) => Design | Promise<Design>): Promise<Design | null> {
  const result = await updateDesignRaw(id, change);
  if (!result) return null;
  const { before, after } = result;
  if (after.homeId && pickHomeFields(before) !== pickHomeFields(after)) {
    const home = await updateHomeRaw(after.homeId, (h) => {
      copyHomeFields(after, h);
      return h;
    });
    if (home) await propagate(home, after.id);
  }
  return after;
}

export async function deleteDesign(id: string): Promise<boolean> {
  if (!safe(id)) return false;
  return serialized(`design:${id}`, async () => Number(db().prepare("DELETE FROM designs WHERE id = ?").run(id).changes) > 0);
}

// ---------- 房屋 ----------
export async function loadHome(id: string): Promise<Home | null> {
  if (!safe(id)) return null;
  return parse<Home>(db().prepare("SELECT data FROM homes WHERE id = ?").get(id));
}

async function saveHome(h: Home) {
  h.updatedAt = Date.now();
  writeHome(h);
}

/** 同项目（拼柜）的房屋：同目的地、项目名归一化后相同 */
export async function homesInProject(market: string, project: string): Promise<Home[]> {
  const key = projectKey(project);
  if (!key) return [];
  return parseAll<Home>(db().prepare("SELECT data FROM homes WHERE market = ? AND project_key = ?").all(market, key));
}

async function saveNewHome(h: Home) {
  await saveHome(h);
  return h;
}

/** 名字留空时，界面按当前语言显示户型名 */
function homeFromDesign(d: Design, name?: string): Home {
  const h: Home = { id: newId(), createdAt: d.createdAt, name: (name ?? "").trim().slice(0, 60), market: d.market };
  copyHomeFields(d, h);
  return h;
}

export async function createHome(input: { name: string; market: string; lang: Lang; floorplanId: string | null; importedFloorplan?: ImportedFloorplan; access?: Home["access"]; title?: string; moveIn?: string; project?: string }) {
  const d = await createDesign(input.market, input.lang, input.floorplanId, input.importedFloorplan, { name: input.name, title: input.title });
  if (input.access || input.moveIn || input.project)
    await updateDesign(d.id, (x) => ({ ...x, ...(input.access ? { access: input.access } : {}), ...(input.moveIn ? { moveIn: input.moveIn } : {}), ...(input.project ? { project: input.project } : {}) }));
  return { home: (await loadHome(d.homeId!))!, design: (await loadDesign(d.id))! };
}

async function updateHomeRaw(id: string, change: (home: Home) => Home | Promise<Home>): Promise<Home | null> {
  return serialized(`home:${id}`, async () => {
    const current = await loadHome(id);
    if (!current) return null;
    const next = await change(current);
    await saveHome(next);
    return next;
  });
}

/** 修改房屋，并把房屋字段推到它的所有方案。 */
export async function updateHome(id: string, change: (home: Home) => Home | Promise<Home>): Promise<Home | null> {
  const home = await updateHomeRaw(id, change);
  if (home) await propagate(home);
  return home;
}

async function propagate(home: Home, exceptId?: string) {
  for (const d of await homeDesigns(home.id)) {
    if (d.id === exceptId || pickHomeFields(d) === pickHomeFields(home)) continue;
    await updateDesignRaw(d.id, (x) => applyHomeToDesign(home, x));
  }
}

export async function deleteHome(id: string): Promise<boolean> {
  if (!safe(id)) return false;
  for (const d of await homeDesigns(id)) await deleteDesign(d.id);
  return serialized(`home:${id}`, async () => Number(db().prepare("DELETE FROM homes WHERE id = ?").run(id).changes) > 0);
}

/**
 * 旧数据迁移：没有 homeId 的方案各自生成一间房屋。
 * 空方案（没对话、没摆放、没户型）不迁移，打开旧链接时再按需迁移。
 */
export async function migrateDesigns(opts: { includeEmpty?: boolean; only?: string } = {}): Promise<number> {
  let count = 0;
  // 没有房屋、或房屋已经不存在的方案
  const orphans = parseAll<Design>(db().prepare("SELECT d.data FROM designs d LEFT JOIN homes h ON h.id = d.home_id WHERE h.id IS NULL").all());
  for (const d of orphans) {
    if (opts.only && d.id !== opts.only) continue;
    const empty = !d.messages.length && !d.placements.length && !d.importedFloorplan;
    if (empty && !opts.includeEmpty && !opts.only) continue;
    await serialized(`design:${d.id}`, async () => {
      const current = await loadDesign(d.id);
      if (!current || (current.homeId && (await loadHome(current.homeId)))) return;
      // 迁移不算一次编辑：保留原来的时间
      const home = homeFromDesign(current);
      home.updatedAt = current.updatedAt ?? current.createdAt;
      current.homeId = home.id;
      current.updatedAt ??= current.createdAt;
      transaction(db(), () => {
        writeHome(home);
        writeDesign(current);
      });
      count++;
    });
  }
  return count;
}

export async function listHomes(): Promise<Home[]> {
  await migrateDesigns();
  return parseAll<Home>(db().prepare("SELECT data FROM homes ORDER BY COALESCE(updated_at, created_at) DESC").all());
}
