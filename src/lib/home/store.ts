// 存储：房屋 data/homes/<id>.json，方案 data/designs/<id>.json。
// 户型、目的地、送货尺寸、水电点位属于房屋；方案保留一份副本（智能体、预算、渲染都直接读方案），
// 任何一边改了这些字段，都会同步到房屋和同一间屋的其他方案。
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { DEFAULT_FLOORPLAN } from "./floorplan";
import { HOME_FIELDS, type Design, type Home, type ImportedFloorplan, type Lang } from "./types";

const DESIGNS = path.join(process.cwd(), "data/designs");
const HOMES = path.join(process.cwd(), "data/homes");
const safe = (id: string) => /^[a-z0-9]{6,20}$/.test(id);
const newId = () => crypto.randomBytes(10).toString("hex");

async function writeJson(dir: string, id: string, value: unknown) {
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${id}.json`);
  const temporary = path.join(dir, `.${id}-${crypto.randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }
}

async function readJson<T>(dir: string, id: string): Promise<T | null> {
  if (!safe(id)) return null;
  try {
    return JSON.parse(await fs.readFile(path.join(dir, `${id}.json`), "utf8"));
  } catch {
    return null;
  }
}

async function listIds(dir: string): Promise<string[]> {
  try {
    return (await fs.readdir(dir)).filter((f) => f.endsWith(".json") && !f.startsWith(".")).map((f) => f.slice(0, -5)).filter(safe);
  } catch {
    return [];
  }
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
  await writeJson(DESIGNS, d.id, d);
}

export const loadDesign = (id: string) => readJson<Design>(DESIGNS, id);

export async function listDesigns(): Promise<Design[]> {
  const all = await Promise.all((await listIds(DESIGNS)).map(loadDesign));
  return all.filter((d): d is Design => !!d);
}

export async function homeDesigns(homeId: string): Promise<Design[]> {
  return (await listDesigns()).filter((d) => d.homeId === homeId).sort((a, b) => a.createdAt - b.createdAt);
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
  return serialized(`design:${id}`, async () => {
    try {
      await fs.unlink(path.join(DESIGNS, `${id}.json`));
      return true;
    } catch {
      return false;
    }
  });
}

// ---------- 房屋 ----------
export const loadHome = (id: string) => readJson<Home>(HOMES, id);

async function saveHome(h: Home) {
  h.updatedAt = Date.now();
  await writeJson(HOMES, h.id, h);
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
  return serialized(`home:${id}`, async () => {
    try {
      await fs.unlink(path.join(HOMES, `${id}.json`));
      return true;
    } catch {
      return false;
    }
  });
}

/**
 * 旧数据迁移：没有 homeId 的方案各自生成一间房屋。
 * 空方案（没对话、没摆放、没户型）不迁移，打开旧链接时再按需迁移。
 */
export async function migrateDesigns(opts: { includeEmpty?: boolean; only?: string } = {}): Promise<number> {
  let count = 0;
  for (const d of await listDesigns()) {
    if (d.homeId && (await loadHome(d.homeId))) continue;
    if (opts.only && d.id !== opts.only) continue;
    const empty = !d.messages.length && !d.placements.length && !d.importedFloorplan;
    if (empty && !opts.includeEmpty && !opts.only) continue;
    await serialized(`design:${d.id}`, async () => {
      const current = await loadDesign(d.id);
      if (!current || current.homeId) return;
      // 迁移不算一次编辑：保留原来的时间
      const home = homeFromDesign(current);
      home.updatedAt = current.updatedAt ?? current.createdAt;
      await writeJson(HOMES, home.id, home);
      current.homeId = home.id;
      current.updatedAt ??= current.createdAt;
      await writeJson(DESIGNS, current.id, current);
      count++;
    });
  }
  return count;
}

export async function listHomes(): Promise<Home[]> {
  await migrateDesigns();
  const all = await Promise.all((await listIds(HOMES)).map(loadHome));
  return all.filter((h): h is Home => !!h).sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt));
}
