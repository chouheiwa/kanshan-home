// 存储：SQLite（见 src/lib/db.ts），房屋表 homes、方案表 designs。
//
// 户型、目的地、送货尺寸、水电点位、入住日、项目名（HOME_FIELDS）只存在房屋里。
// 读方案时把房屋字段合并进来，所以智能体、预算、渲染照旧直接读 Design；写方案时，改到的房屋字段写回房屋。
// 同一间屋的其他方案下次读取时自然看到新值，不需要再逐个同步。
// 房屋换了户型（floorplanRevision 变化），在旧户型上做的摆放读出来为空。
//
// 并发：乐观锁。每次修改先读版本号，算完再在一个事务里核对版本：
//   - 默认：版本变了就用最新数据重跑 change（change 应该是纯函数，比如接口里的校验和赋值）；
//   - merge 模式（智能体回合，几十秒到几分钟，不能重跑）：三方合并，只把这一轮改过的字段写到最新数据上。
// 不再有进程内的队列，所以长时间的智能体回合不会挡住其他写入，也可以多进程运行。
import crypto from "node:crypto";
import { db, planKey, transaction } from "../db";
import { DEFAULT_FLOORPLAN, designFloorplan } from "./floorplan";
import { detachCabinetRoomRefs } from "./cabinet/presets"; // Stage 3
import { detachCeilingWallRoomRefs } from "./ceilingWall/presets"; // Stage 5
import { buildInitialVillaDesign, mergeLevelsSettings } from "./levels"; // Villa Stage A
import type { LevelsSettings } from "./levels/types";
import { detachOpeningRoomRefs } from "./openings/presets"; // Stage 8
import { projectKey } from "./pool";
import { HOME_FIELDS, type Design, type FactoryTemplate, type Home, type ImportedFloorplan, type Lang, type Placement, type RfqSnapshot } from "./types";
import type { CabinetSettings } from "./cabinet/types";
import type { GroupMember, GroupOrder } from "./groupOrder";
import type { GroupFactoryQuote } from "./groupQuote";

const safe = (id: string) => /^[a-z0-9]{6,20}$/.test(id);
const newId = () => crypto.randomBytes(10).toString("hex");
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

type Row = Record<string, unknown>;
type Loaded = { design: Design; version: number; home: Home | null; homeVersion: number };

function parse<T>(text: unknown): T | null {
  if (typeof text !== "string") return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

// ---------- 房屋字段 ----------
function copyHomeFields(from: Design | Home, to: Design | Home) {
  const target = to as Record<string, unknown>;
  const source = from as Record<string, unknown>;
  for (const k of HOME_FIELDS) {
    if (source[k] === undefined) delete target[k];
    else target[k] = structuredClone(source[k]);
  }
}

function stripHomeFields(d: Design): Record<string, unknown> {
  const out = { ...d } as Record<string, unknown>;
  for (const k of HOME_FIELDS) delete out[k];
  return out;
}

/** 方案行 + 房屋 → 完整的 Design */
function assemble(row: Row): Loaded | null {
  const stored = parse<Design>(row.data);
  if (!stored) return null;
  const home = parse<Home>(row.home_data);
  const design = stored;
  if (home) {
    copyHomeFields(home, design);
    if (row.plan_key !== planKey(home)) {
      design.placements = [];
      delete design.tiling;
      if (design.cabinets) design.cabinets = detachCabinetRoomRefs(design.cabinets); // Stage 3
      if (design.ceilingWall) { // Stage 5
        const cleaned = detachCeilingWallRoomRefs(design.ceilingWall);
        if (cleaned) design.ceilingWall = cleaned;
        else delete design.ceilingWall;
      }
      if (design.openings) design.openings = detachOpeningRoomRefs(design.openings); // Stage 8
      delete design.levels; // Stage 8
      if (design.customAssets) { // Stage 9
        delete design.customAssets.roomFloors;
        delete design.customAssets.roomWalls;
      }
      delete design.renovation; // Stage 11
      delete design.surfaceFinishes; // Item #168
    }
  }
  return { design, version: Number(row.version ?? 0), home, homeVersion: Number(row.home_version ?? 0) };
}

const SELECT_DESIGN = `SELECT d.data, d.version, d.plan_key, h.data AS home_data, h.version AS home_version
  FROM designs d LEFT JOIN homes h ON h.id = d.home_id`;

function readDesign(id: string): Loaded | null {
  const row = db().prepare(`${SELECT_DESIGN} WHERE d.id = ?`).get(id);
  return row ? assemble(row) : null;
}

function readHome(id: string): { home: Home; version: number } | null {
  const row = db().prepare("SELECT data, version FROM homes WHERE id = ?").get(id);
  const home = row ? parse<Home>(row.data) : null;
  return home ? { home, version: Number(row!.version ?? 0) } : null;
}

function writeHomeRow(h: Home, version: number) {
  db().prepare("INSERT OR REPLACE INTO homes (id, market, project_key, estate_id, owner_sid, user_id, is_demo, created_at, updated_at, data, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(h.id, h.market, projectKey(h.project) || null, h.estateId ?? null, h.ownerSid ?? null, h.userId ?? null, h.isDemo ? 1 : 0, h.createdAt, h.updatedAt ?? null, JSON.stringify(h), version);
}

/** 写方案行。有房屋时去掉房屋字段，记下摆放所在的户型版本；没有房屋的旧方案原样保存。 */
function writeDesignRow(d: Design, version: number, home: Home | null) {
  const data = home ? stripHomeFields(d) : d;
  db().prepare("INSERT OR REPLACE INTO designs (id, home_id, created_at, updated_at, data, version, plan_key) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(d.id, d.homeId ?? null, d.createdAt, d.updatedAt ?? null, JSON.stringify(data), version, home ? planKey(home) : null);
}

/** 把方案里改动过的房屋字段写进房屋（只写 before → after 变了的字段） */
function homeWithChanges(home: Home, before: Design, after: Design): Home | null {
  const changed = HOME_FIELDS.filter((k) => !same(before[k], after[k]));
  if (!changed.length) return null;
  const next = structuredClone(home) as Record<string, unknown>;
  for (const k of changed) {
    if (after[k] === undefined) delete next[k];
    else next[k] = structuredClone(after[k]);
  }
  (next as Home).updatedAt = Date.now();
  return next as Home;
}

// ---------- 三方合并（智能体回合用） ----------
/**
 * base：这一轮开始时读到的；mine：这一轮算完的；theirs：现在库里最新的。
 * 只把 mine 相对 base 改过的字段写到 theirs 上。摆放按 uid 合并；对话、知乎经验按追加合并。
 * 其他人在这期间换了户型时，这一轮的摆放作废（保持 theirs 的空摆放）。
 */
export function mergeDesign(base: Design, mine: Design, theirs: Design): Design {
  const out = structuredClone(theirs) as Record<string, unknown>;
  const b = base as Record<string, unknown>;
  const m = mine as Record<string, unknown>;
  const planMovedUnderUs = planKey(base) !== planKey(theirs) && planKey(mine) === planKey(base);
  const planChangedByUs = planKey(mine) !== planKey(base);
  const keys = new Set([...Object.keys(b), ...Object.keys(m)]);
  for (const k of keys) {
    if (k === "updatedAt" || same(b[k], m[k])) continue;
    if (k === "placements") {
      if (planMovedUnderUs) continue;
      if (planChangedByUs) {
        out.placements = structuredClone(mine.placements); // 这一轮换了户型，摆放从新户型重新开始
        continue;
      }
      out.placements = mergeByKey(base.placements, mine.placements, theirs.placements, (p) => p.uid);
    } else if (k === "tiling" || k === "cabinets" || k === "ceilingWall" || k === "lighting" || k === "openings" || k === "levels" || k === "customAssets" || k === "renovation" || k === "surfaceFinishes") { // Stage 3 + Stage 5 + Stage 6 + Stage 8 + Stage 9 + Stage 11 + Item #168
      if (planMovedUnderUs) continue;
      if (m[k] === undefined) delete out[k];
      else out[k] = structuredClone(m[k]);
    } else if (k === "messages" || k === "notes") {
      const baseList = (b[k] as unknown[]) ?? [];
      const mineList = (m[k] as unknown[]) ?? [];
      const theirsList = (out[k] as unknown[]) ?? [];
      const appended = mineList.slice(baseList.length);
      const prefixKept = same(mineList.slice(0, baseList.length), baseList);
      out[k] = prefixKept ? [...theirsList, ...appended.filter((x) => !theirsList.some((y) => same(x, y)))] : mineList;
    } else if (m[k] === undefined) {
      delete out[k];
    } else {
      out[k] = structuredClone(m[k]);
    }
  }
  return out as Design;
}

function mergeByKey<T>(base: T[], mine: T[], theirs: T[], key: (x: T) => string): T[] {
  const baseMap = new Map(base.map((x) => [key(x), x]));
  const mineMap = new Map(mine.map((x) => [key(x), x]));
  const out = theirs.filter((x) => {
    const k = key(x);
    return !(baseMap.has(k) && !mineMap.has(k)); // 我删掉的
  }).map((x) => {
    const k = key(x);
    const mx = mineMap.get(k);
    return mx && !same(mx, baseMap.get(k)) ? mx : x; // 我改过的
  });
  for (const x of mine) if (!baseMap.has(key(x)) && !out.some((y) => key(y) === key(x))) out.push(x); // 我新加的
  return out;
}

// ---------- 方案 ----------
const SQL_BATCH = 400;

export async function loadDesign(id: string): Promise<Design | null> {
  if (!safe(id)) return null;
  return readDesign(id)?.design ?? null;
}

/** 批量按 id 读取方案及其有效更新时间戳（取 design.updatedAt 与 home.updatedAt 最大值，供 inbox_cache 精准失效） */
export async function loadDesignsWithStampByIds(ids: string[]): Promise<Map<string, { design: Design; stamp: number }>> {
  const unique = [...new Set(ids.filter(safe))];
  const out = new Map<string, { design: Design; stamp: number }>();
  if (!unique.length) return out;
  for (let i = 0; i < unique.length; i += SQL_BATCH) {
    const chunk = unique.slice(i, i + SQL_BATCH);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = db().prepare(`${SELECT_DESIGN} WHERE d.id IN (${placeholders})`).all(...chunk);
    for (const r of rows) {
      const loaded = assemble(r);
      if (loaded) {
        const stamp = Math.max(
          loaded.design.updatedAt ?? loaded.design.createdAt ?? 0,
          loaded.home?.updatedAt ?? loaded.home?.createdAt ?? 0,
        );
        out.set(loaded.design.id, { design: loaded.design, stamp });
      }
    }
  }
  return out;
}

/** 批量按 id 读取方案（单次 IN 查询，避免 N+1） */
export async function loadDesignsByIds(ids: string[]): Promise<Map<string, Design>> {
  const unique = [...new Set(ids.filter(safe))];
  const out = new Map<string, Design>();
  if (!unique.length) return out;
  for (let i = 0; i < unique.length; i += SQL_BATCH) {
    const chunk = unique.slice(i, i + SQL_BATCH);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = db().prepare(`${SELECT_DESIGN} WHERE d.id IN (${placeholders})`).all(...chunk);
    for (const r of rows) {
      const d = assemble(r)?.design;
      if (d) out.set(d.id, d);
    }
  }
  return out;
}

export async function listDesigns(): Promise<Design[]> {
  return db().prepare(SELECT_DESIGN).all().flatMap((r) => assemble(r)?.design ?? []);
}

export async function homeDesigns(homeId: string): Promise<Design[]> {
  return db().prepare(`${SELECT_DESIGN} WHERE d.home_id = ? ORDER BY d.created_at`).all(homeId).flatMap((r) => assemble(r)?.design ?? []);
}

/** 批量按 homeId 读取多套房屋的所有方案（按 created_at 升序），避免 N+1 与全库扫描 */
export async function homeDesignsBatch(homeIds: string[]): Promise<Map<string, Design[]>> {
  const unique = [...new Set(homeIds.filter(Boolean))];
  const out = new Map<string, Design[]>();
  if (!unique.length) return out;
  for (let i = 0; i < unique.length; i += SQL_BATCH) {
    const chunk = unique.slice(i, i + SQL_BATCH);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = db().prepare(`${SELECT_DESIGN} WHERE d.home_id IN (${placeholders}) ORDER BY d.created_at`).all(...chunk);
    for (const r of rows) {
      const d = assemble(r)?.design;
      if (!d?.homeId) continue;
      const list = out.get(d.homeId);
      if (list) list.push(d);
      else out.set(d.homeId, [d]);
    }
  }
  return out;
}

/** 直接保存（脚本用）：方案里的房屋字段原样写进房屋。 */
export async function saveDesign(d: Design) {
  d.updatedAt = Date.now();
  transaction(db(), () => {
    const current = readDesign(d.id);
    const home = d.homeId ? readHome(d.homeId) : null;
    let nextHome = home?.home ?? null;
    if (home && !HOME_FIELDS.every((k) => same(home.home[k], d[k]))) {
      nextHome = structuredClone(home.home);
      copyHomeFields(d, nextHome);
      nextHome.updatedAt = Date.now();
      writeHomeRow(nextHome, home.version + 1);
    }
    writeDesignRow(d, (current?.version ?? 0) + 1, nextHome);
  });
}

type CreateOptions = { homeId?: string; title?: string; name?: string; ownerSid?: string; userId?: string };

/** 新方案。没给 homeId 时同时建一间房屋（脚本和旧接口走这条路）。 */
export async function createDesign(market: string, lang: Lang, floorplanId: string | null = DEFAULT_FLOORPLAN, importedFloorplan?: ImportedFloorplan, opts: CreateOptions = {}): Promise<Design> {
  const d: Design = {
    id: newId(), createdAt: Date.now(), market, lang,
    floorplanId: importedFloorplan?.id ?? floorplanId ?? undefined,
    awaitingFloorplan: floorplanId === null && !importedFloorplan ? true : undefined,
    importedFloorplan, placements: [], messages: [], notes: [],
  };
  if (d.awaitingFloorplan === undefined) delete d.awaitingFloorplan;
  if (opts.title) d.title = opts.title;
  d.updatedAt = d.createdAt;
  let home: Home | null;
  if (opts.homeId) home = readHome(opts.homeId)?.home ?? null;
  else {
    home = homeFromDesign(d, opts.name);
    if (opts.ownerSid) home.ownerSid = opts.ownerSid;
    if (opts.userId) home.userId = opts.userId;
    home.updatedAt = d.createdAt;
  }
  if (!home) throw new Error("Home not found.");
  d.homeId = home.id;
  copyHomeFields(home, d);
  const h = home;
  transaction(db(), () => {
    if (!opts.homeId) writeHomeRow(h, 1);
    writeDesignRow(d, 1, h);
  });
  return d;
}

/** 在房屋里加一个方案，可以从已有方案复制摆放和物料。 */
export async function createDesignInHome(homeId: string, lang: Lang, opts: { title?: string; from?: string } = {}): Promise<Design | null> {
  const home = readHome(homeId)?.home;
  if (!home) return null;
  const source = opts.from ? await loadDesign(opts.from) : null;
  const d: Design = {
    id: newId(), homeId, createdAt: Date.now(), market: home.market, lang,
    placements: source?.homeId === homeId ? structuredClone(source.placements) : [],
    messages: [], notes: [],
  };
  if (source?.homeId === homeId && source.finishes) d.finishes = { ...source.finishes };
  if (source?.homeId === homeId && source.tiling) d.tiling = structuredClone(source.tiling);
  if (source?.homeId === homeId && source.cabinets) d.cabinets = structuredClone(source.cabinets); // Stage 3
  if (source?.homeId === homeId && source.ceilingWall) d.ceilingWall = structuredClone(source.ceilingWall); // Stage 5
  if (source?.homeId === homeId && source.lighting) d.lighting = structuredClone(source.lighting); // Stage 6
  if (source?.homeId === homeId && source.themeMeta) d.themeMeta = structuredClone(source.themeMeta); // Stage 7
  if (source?.homeId === homeId && source.openings) d.openings = structuredClone(source.openings); // Stage 8
  if (source?.homeId === homeId && source.levels) d.levels = structuredClone(source.levels); // Stage 8
  if (source?.homeId === homeId && source.customAssets) d.customAssets = structuredClone(source.customAssets); // Stage 9
  if (source?.homeId === homeId && source.renovation) d.renovation = structuredClone(source.renovation); // Stage 11
  if (opts.title) d.title = opts.title.slice(0, 60);
  d.updatedAt = d.createdAt;
  copyHomeFields(home, d);
  writeDesignRow(d, 1, home);
  return d;
}

export type UpdateOptions = { merge?: boolean };

/**
 * 修改方案；改到的房屋字段写回房屋（同一间屋的其他方案随之可见）。
 * change 抛错时不写入，错误原样抛给调用方。
 */
export async function updateDesign(id: string, change: (design: Design) => Design | Promise<Design>, opts: UpdateOptions = {}): Promise<Design | null> {
  if (!safe(id)) return null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const loaded = readDesign(id);
    if (!loaded) return null;
    const before = structuredClone(loaded.design);
    const after = await change(structuredClone(loaded.design));
    after.updatedAt = Date.now();
    const committed = transaction(db(), (): { gone: true } | { retry: true } | { design: Design } => {
      const now = readDesign(id);
      if (!now) return { gone: true };
      const conflict = now.version !== loaded.version || now.homeVersion !== loaded.homeVersion;
      if (conflict && !opts.merge) return { retry: true };
      const result = conflict ? mergeDesign(before, after, now.design) : after;
      result.updatedAt = after.updatedAt;
      let home = now.home;
      if (home) {
        const changedHome = homeWithChanges(home, conflict ? now.design : before, result);
        if (changedHome) {
          writeHomeRow(changedHome, now.homeVersion + 1);
          home = changedHome;
        }
      }
      // 这一轮换了户型：摆放在新户型上重新开始（applyConversationPlan 已清空），记在新户型版本下
      writeDesignRow(result, now.version + 1, home);
      return { design: readDesign(id)!.design };
    });
    if ("gone" in committed) return null;
    if ("design" in committed) return committed.design;
    await new Promise((r) => setTimeout(r, Math.random() * 10 * (attempt + 1)));
  }
  throw new Error("The design is being changed by someone else. Try again.");
}

export async function deleteDesign(id: string): Promise<boolean> {
  if (!safe(id)) return false;
  return transaction(db(), () => {
    db().prepare("DELETE FROM rfq_tokens WHERE design_id = ?").run(id);
    db().prepare("DELETE FROM share_tokens WHERE design_id = ?").run(id);
    db().prepare("DELETE FROM group_members WHERE design_id = ?").run(id);
    db().prepare("DELETE FROM group_orders WHERE id NOT IN (SELECT group_id FROM group_members)").run();
    db().prepare("DELETE FROM group_quotes WHERE group_id NOT IN (SELECT id FROM group_orders)").run();
    return Number(db().prepare("DELETE FROM designs WHERE id = ?").run(id).changes) > 0;
  });
}

// ---------- 房屋 ----------
export async function loadHome(id: string): Promise<Home | null> {
  if (!safe(id)) return null;
  return readHome(id)?.home ?? null;
}

/** 名字留空时，界面按当前语言显示户型名 */
function homeFromDesign(d: Design, name?: string): Home {
  const h: Home = { id: newId(), createdAt: d.createdAt, name: (name ?? "").trim().slice(0, 60), market: d.market };
  copyHomeFields(d, h);
  return h;
}

export async function createHome(input: {
  name: string;
  market: string;
  lang: Lang;
  floorplanId: string | null;
  importedFloorplan?: ImportedFloorplan;
  access?: Home["access"];
  title?: string;
  moveIn?: string;
  project?: string;
  estateId?: string;
  units?: Home["units"];
  household?: Home["household"];
  north?: number;
  renovationStatus?: Home["renovationStatus"];
  climateZone?: Home["climateZone"];
  ownerSid?: string;
  userId?: string;
  isDemo?: boolean;
  /** Villa Stage A: optional multi-story initial LevelsSettings (e.g., per-floor custom floorplan upload). */
  initialLevels?: LevelsSettings;
  /** Villa Stage A: optional built-in multi-story villa template ID; populates levels, placements & cabinets atomically. */
  villaTemplateId?: string;
  initialPlacements?: Placement[];
  initialCabinets?: CabinetSettings;
}) {
  const villaSeed = input.villaTemplateId ? buildInitialVillaDesign(input.villaTemplateId) : null;
  const effectiveFloorplanId = input.importedFloorplan
    ? null
    : (input.floorplanId ?? (villaSeed ? villaSeed.template.id : null));
  const d = await createDesign(input.market, input.lang, effectiveFloorplanId, input.importedFloorplan, { name: input.name, title: input.title });
  const baseFp = d.awaitingFloorplan ? undefined : designFloorplan(d);
  const resolvedLevels = input.initialLevels
    ? mergeLevelsSettings(undefined, input.initialLevels, baseFp)
    : villaSeed
      ? mergeLevelsSettings(undefined, villaSeed.levels, baseFp)
      : undefined;
  const resolvedPlacements = input.initialPlacements ?? villaSeed?.placements;
  const resolvedCabinets = input.initialCabinets ?? villaSeed?.cabinets;

  if (
    input.access ||
    input.moveIn ||
    input.project ||
    input.estateId ||
    input.units ||
    input.household ||
    input.north !== undefined ||
    input.renovationStatus ||
    input.climateZone ||
    resolvedLevels ||
    resolvedPlacements?.length ||
    resolvedCabinets
  ) {
    await updateDesign(d.id, (x) => ({
      ...x,
      ...(input.north !== undefined ? { north: input.north } : {}),
      ...(input.units ? { units: input.units } : {}),
      ...(input.household ? { household: input.household } : {}),
      ...(input.renovationStatus ? { renovationStatus: input.renovationStatus } : {}),
      ...(input.climateZone ? { climateZone: input.climateZone } : {}),
      ...(input.access ? { access: input.access } : {}),
      ...(input.moveIn ? { moveIn: input.moveIn } : {}),
      ...(input.project ? { project: input.project } : {}),
      ...(input.estateId ? { estateId: input.estateId } : {}),
      ...(resolvedLevels ? { levels: resolvedLevels } : {}),
      ...(resolvedPlacements?.length ? { placements: resolvedPlacements } : {}),
      ...(resolvedCabinets ? { cabinets: resolvedCabinets } : {}),
    }));
  }
  if (input.ownerSid || input.userId || input.isDemo) {
    await updateHome(d.homeId!, (h) => ({
      ...h,
      ...(input.ownerSid ? { ownerSid: input.ownerSid } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.isDemo ? { isDemo: true } : {}),
    }));
  }
  return { home: (await loadHome(d.homeId!))!, design: (await loadDesign(d.id))! };
}

/** 克隆一整套房屋及其全部方案到新访客/登录账号名下（用于复制官方示范屋，避免多评委互相覆盖）。 */
export async function cloneHome(sourceHomeId: string, ownerSid?: string, userId?: string): Promise<{ home: Home; design: Design } | null> {
  const srcHome = await loadHome(sourceHomeId);
  if (!srcHome) return null;
  const srcPlans = await homeDesigns(sourceHomeId);
  const now = Date.now();
  const nextHome: Home = {
    ...structuredClone(srcHome),
    id: newId(),
    createdAt: now,
    updatedAt: now,
    ownerSid,
    userId,
    isDemo: undefined,
  };
  delete nextHome.isDemo;
  if (!ownerSid) delete nextHome.ownerSid;
  if (!userId) delete nextHome.userId;
  const clonedPlans: Design[] = [];
  transaction(db(), () => {
    writeHomeRow(nextHome, 1);
    const list = srcPlans.length
      ? srcPlans
      : [{ id: newId(), homeId: nextHome.id, createdAt: now, updatedAt: now, market: nextHome.market, lang: "zh-Hans" as Lang, placements: [], messages: [], notes: [] }];
    for (const p of list) {
      const nextPlan: Design = {
        ...structuredClone(p),
        id: newId(),
        homeId: nextHome.id,
        createdAt: now,
        updatedAt: now,
      };
      delete nextPlan.gallery;
      copyHomeFields(nextHome, nextPlan);
      writeDesignRow(nextPlan, 1, nextHome);
      clonedPlans.push(nextPlan);
    }
  });
  return { home: nextHome, design: clonedPlans[0] };
}

/** 修改房屋（重试式乐观锁）；方案读取时自动看到新值。 */
export async function updateHome(id: string, change: (home: Home) => Home | Promise<Home>): Promise<Home | null> {
  if (!safe(id)) return null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const loaded = readHome(id);
    if (!loaded) return null;
    const next = await change(structuredClone(loaded.home));
    next.updatedAt = Date.now();
    const ok = transaction(db(), () => {
      const now = readHome(id);
      if (!now) return null;
      if (now.version !== loaded.version) return false;
      writeHomeRow(next, now.version + 1);
      return true;
    });
    if (ok === null) return null;
    if (ok) return next;
    await new Promise((r) => setTimeout(r, Math.random() * 10 * (attempt + 1)));
  }
  throw new Error("The home is being changed by someone else. Try again.");
}

export async function deleteHome(id: string): Promise<boolean> {
  if (!safe(id)) return false;
  return transaction(db(), () => {
    db().prepare("DELETE FROM rfq_tokens WHERE design_id IN (SELECT id FROM designs WHERE home_id = ?)").run(id);
    db().prepare("DELETE FROM share_tokens WHERE design_id IN (SELECT id FROM designs WHERE home_id = ?)").run(id);
    db().prepare("DELETE FROM group_members WHERE home_id = ?").run(id);
    db().prepare("DELETE FROM group_orders WHERE id NOT IN (SELECT group_id FROM group_members)").run();
    db().prepare("DELETE FROM group_quotes WHERE group_id NOT IN (SELECT id FROM group_orders)").run();
    db().prepare("DELETE FROM designs WHERE home_id = ?").run(id);
    return Number(db().prepare("DELETE FROM homes WHERE id = ?").run(id).changes) > 0;
  });
}

/** 同项目（拼柜）的房屋：同目的地、项目名归一化后相同 */
export async function homesInProject(market: string, project: string): Promise<Home[]> {
  const key = projectKey(project);
  if (!key) return [];
  return db().prepare("SELECT data FROM homes WHERE market = ? AND project_key = ?").all(market, key).flatMap((r) => parse<Home>(r.data) ?? []);
}

/** 同楼盘的房屋（楼盘注册表里的 estateId） */
export async function homesInEstate(estateId: string): Promise<Home[]> {
  return db().prepare("SELECT data FROM homes WHERE estate_id = ?").all(estateId).flatMap((r) => parse<Home>(r.data) ?? []);
}

/** 每个楼盘有多少户 */
export function estateCounts(): Map<string, number> {
  const rows = db().prepare("SELECT estate_id AS e, COUNT(*) AS n FROM homes WHERE estate_id IS NOT NULL GROUP BY estate_id").all();
  return new Map(rows.map((r) => [String(r.e), Number(r.n)]));
}

/**
 * 旧数据迁移：没有房屋（或房屋已不存在）的方案各自生成一间房屋。
 * 空方案（没对话、没摆放、没户型）不迁移，打开旧链接时再按需迁移。
 */
export async function migrateDesigns(opts: { includeEmpty?: boolean; only?: string } = {}): Promise<number> {
  let count = 0;
  const orphans = db().prepare(`${SELECT_DESIGN} WHERE h.id IS NULL`).all().flatMap((r) => assemble(r)?.design ?? []);
  for (const d of orphans) {
    if (opts.only && d.id !== opts.only) continue;
    const empty = !d.messages.length && !d.placements.length && !d.importedFloorplan;
    if (empty && !opts.includeEmpty && !opts.only) continue;
    const done = transaction(db(), () => {
      const now = readDesign(d.id);
      if (!now || now.home) return false;
      const current = now.design;
      // 迁移不算一次编辑：保留原来的时间
      const home = homeFromDesign(current);
      home.updatedAt = current.updatedAt ?? current.createdAt;
      current.homeId = home.id;
      current.updatedAt ??= current.createdAt;
      writeHomeRow(home, 1);
      writeDesignRow(current, now.version + 1, home);
      return true;
    });
    if (done) count++;
  }
  return count;
}

/** 将当前浏览器 kanshan_sid 下的匿名私有房屋（user_id IS NULL AND is_demo = 0）认领给已登录用户，同时清空 owner_sid 防止换号串户。 */
export function claimAnonymousHomesForUser(sid: string | null | undefined, userId: string): number {
  if (!sid || !userId) return 0;
  return transaction(db(), () => {
    const rows = db()
      .prepare("SELECT id, data, version FROM homes WHERE owner_sid = ? AND user_id IS NULL AND is_demo = 0")
      .all(sid);
    let claimed = 0;
    const now = Date.now();
    for (const r of rows) {
      const home = parse<Home>(r.data);
      if (!home) continue;
      home.userId = userId;
      delete home.ownerSid;
      home.updatedAt = now;
      writeHomeRow(home, Number(r.version ?? 0) + 1);
      claimed++;
    }
    return claimed;
  });
}

/** 将评委临时隔离体验账号（judge_*）名下的全部非示范屋迁移至新注册/登录的正式账号，避免升级正式账号后丢失已编辑方案。 */
export function migrateJudgeHomesToUser(judgeUserId: string | null | undefined, newUserId: string | null | undefined): number {
  if (!judgeUserId || !newUserId || judgeUserId === newUserId) return 0;
  return transaction(db(), () => {
    const rows = db()
      .prepare("SELECT id, data, version FROM homes WHERE user_id = ? AND is_demo = 0")
      .all(judgeUserId);
    let migrated = 0;
    const now = Date.now();
    for (const r of rows) {
      const home = parse<Home>(r.data);
      if (!home) continue;
      home.userId = newUserId;
      delete home.ownerSid;
      home.updatedAt = now;
      writeHomeRow(home, Number(r.version ?? 0) + 1);
      migrated++;
    }
    return migrated;
  });
}

export type JudgeCleanupResult = {
  deletedUsers: number;
  deletedHomes: number;
  deletedDesigns: number;
  deletedOrders: number;
};

/** 清理超过 maxAgeHours 小时（默认 24h）的过期 judge_* 临时评委账号及其克隆房屋、方案、排产单与会话（事务内原子执行）。 */
export function cleanupStaleJudgeAccounts(maxAgeHours = 24): JudgeCleanupResult {
  const safeHours = Number.isFinite(maxAgeHours) && maxAgeHours >= 0 ? maxAgeHours : 24;
  const cutoffMs = Date.now() - safeHours * 3600_000;
  const conn = db();
  return transaction(conn, () => {
    const candidates = conn
      .prepare("SELECT id, username FROM users WHERE username LIKE 'judge_%' AND created_at < ?")
      .all(cutoffMs) as { id?: string; username?: string }[];
    const staleUsers = candidates.filter(
      (u): u is { id: string; username: string } =>
        typeof u.id === "string" && typeof u.username === "string" && /^judge_[0-9a-f]{8}$/i.test(u.username),
    );
    if (!staleUsers.length) {
      return { deletedUsers: 0, deletedHomes: 0, deletedDesigns: 0, deletedOrders: 0 };
    }

    const userIds = staleUsers.map((u) => u.id);
    const judgeOrderIds = staleUsers.map((u) => `ord_judge_${u.username.slice(6).toLowerCase()}`);
    const uPh = userIds.map(() => "?").join(",");

    const homeIds = (
      conn
        .prepare(`SELECT id FROM homes WHERE user_id IN (${uPh}) AND is_demo = 0`)
        .all(...userIds) as { id?: string }[]
    )
      .map((r) => String(r.id ?? ""))
      .filter(Boolean);

    const designIds = homeIds.length
      ? (
          conn
            .prepare(`SELECT id FROM designs WHERE home_id IN (${homeIds.map(() => "?").join(",")})`)
            .all(...homeIds) as { id?: string }[]
        )
          .map((r) => String(r.id ?? ""))
          .filter(Boolean)
      : [];

    const orderIdSet = new Set<string>(judgeOrderIds);
    if (designIds.length) {
      const dPh = designIds.map(() => "?").join(",");
      const linkedOrders = conn
        .prepare(`SELECT id FROM factory_orders WHERE design_id IN (${dPh})`)
        .all(...designIds) as { id?: string }[];
      for (const r of linkedOrders) {
        if (r.id) orderIdSet.add(String(r.id));
      }
    }
    const allOrderIds = [...orderIdSet];

    let deletedOrders = 0;
    if (allOrderIds.length) {
      const oPh = allOrderIds.map(() => "?").join(",");
      conn.prepare(`DELETE FROM factory_order_events WHERE order_id IN (${oPh})`).run(...allOrderIds);
      deletedOrders = Number(
        conn.prepare(`DELETE FROM factory_orders WHERE id IN (${oPh})`).run(...allOrderIds).changes,
      );
    }

    let deletedDesigns = 0;
    if (designIds.length) {
      const dPh = designIds.map(() => "?").join(",");
      conn.prepare(`DELETE FROM rfq_tokens WHERE design_id IN (${dPh})`).run(...designIds);
      conn.prepare(`DELETE FROM share_tokens WHERE design_id IN (${dPh})`).run(...designIds);
      conn.prepare(`DELETE FROM factory_reviews WHERE design_id IN (${dPh})`).run(...designIds);
      conn.prepare(`DELETE FROM group_members WHERE design_id IN (${dPh})`).run(...designIds);
      deletedDesigns = Number(conn.prepare(`DELETE FROM designs WHERE id IN (${dPh})`).run(...designIds).changes);
    }

    let deletedHomes = 0;
    if (homeIds.length) {
      const hPh = homeIds.map(() => "?").join(",");
      conn.prepare(`DELETE FROM group_members WHERE home_id IN (${hPh})`).run(...homeIds);
      deletedHomes = Number(conn.prepare(`DELETE FROM homes WHERE id IN (${hPh})`).run(...homeIds).changes);
    }

    if (homeIds.length || designIds.length) {
      conn.prepare("DELETE FROM group_orders WHERE id NOT IN (SELECT group_id FROM group_members)").run();
      conn.prepare("DELETE FROM group_quotes WHERE group_id NOT IN (SELECT id FROM group_orders)").run();
    }

    conn.prepare(`DELETE FROM auth_sessions WHERE user_id IN (${uPh})`).run(...userIds);
    const deletedUsers = Number(conn.prepare(`DELETE FROM users WHERE id IN (${uPh})`).run(...userIds).changes);

    return { deletedUsers, deletedHomes, deletedDesigns, deletedOrders };
  });
}

let lastJudgeCleanupAt = 0;
let lastJudgeCleanupDb: unknown = null;

/** 节流触发 judge_* 过期清理（默认每小时最多执行一次），供 /api/auth/judge-session 安全顺带调用。 */
export function maybeCleanupStaleJudgeAccounts(
  maxAgeHours = 24,
  intervalMs = 60 * 60_000,
): JudgeCleanupResult | null {
  const conn = db();
  const now = Date.now();
  if (lastJudgeCleanupDb === conn && now - lastJudgeCleanupAt < intervalMs) {
    return null;
  }
  lastJudgeCleanupDb = conn;
  lastJudgeCleanupAt = now;
  return cleanupStaleJudgeAccounts(maxAgeHours);
}

/** 统计某个匿名浏览器会话下未认领、未删除的体验房屋数（用于匿名 1 套体验屋配额校验）。 */
export function countAnonymousHomes(sid: string | null | undefined): number {
  if (!sid) return 0;
  const row = db()
    .prepare("SELECT COUNT(*) AS n FROM homes WHERE owner_sid = ? AND user_id IS NULL AND is_demo = 0")
    .get(sid);
  return Number(row?.n ?? 0);
}

/** 统计指定登录账号名下已上传的自定义素材总数与总字节数（防止单账号打爆磁盘）。 */
export function countUserCustomAssets(userId: string): { count: number; totalBytes: number } {
  const rows = db()
    .prepare(
      `SELECT d.data
       FROM designs d
       JOIN homes h ON h.id = d.home_id
       WHERE h.user_id = ?`,
    )
    .all(userId);
  let count = 0;
  let totalBytes = 0;
  for (const r of rows) {
    const d = parse<Design>(r.data);
    for (const item of d?.customAssets?.items ?? []) {
      count++;
      totalBytes += typeof item.bytes === "number" && Number.isFinite(item.bytes) ? item.bytes : 0;
    }
  }
  return { count, totalBytes };
}

export async function listHomes(opts?: { ownerSid?: string; userId?: string; includeDemo?: boolean; includeUnowned?: boolean; demoOnly?: boolean }): Promise<Home[]> {
  if (db().prepare("SELECT 1 FROM designs d LEFT JOIN homes h ON h.id = d.home_id WHERE h.id IS NULL LIMIT 1").get()) {
    await migrateDesigns();
  }
  if (opts?.demoOnly) {
    return db()
      .prepare("SELECT data FROM homes WHERE is_demo = 1 ORDER BY COALESCE(updated_at, created_at) DESC")
      .all()
      .flatMap((r) => parse<Home>(r.data) ?? []);
  }
  if (opts?.userId || opts?.ownerSid) {
    const conds: string[] = [];
    const params: string[] = [];
    if (opts.userId) {
      // 已登录用户只看自己名下（user_id = ?）与官方示范屋，绝不再放行同浏览器残留的匿名 owner_sid 房屋
      conds.push("user_id = ?");
      params.push(opts.userId);
    } else if (opts.ownerSid) {
      conds.push("(owner_sid = ? AND user_id IS NULL)");
      params.push(opts.ownerSid);
    }
    if (opts.includeDemo !== false) {
      conds.push("is_demo = 1");
    }
    if (opts.includeUnowned) {
      conds.push("(user_id IS NULL AND owner_sid IS NULL)");
    }
    const sql = `SELECT data FROM homes WHERE ${conds.join(" OR ")} ORDER BY is_demo ASC, COALESCE(updated_at, created_at) DESC`;
    return db().prepare(sql).all(...params).flatMap((r) => parse<Home>(r.data) ?? []);
  }
  return db().prepare("SELECT data FROM homes ORDER BY COALESCE(updated_at, created_at) DESC").all().flatMap((r) => parse<Home>(r.data) ?? []);
}

// ---------- 工厂回价 token ----------
/** 仅查询某张询价单是否已显式签发过回价 token（纯只读，不产生写库副作用）。 */
export function findIssuedRfqToken(designId: string, rfqNo: string): { token: string; snapshot?: RfqSnapshot } | null {
  const row = db().prepare("SELECT token, snapshot FROM rfq_tokens WHERE design_id = ? AND rfq_no = ?").get(designId, rfqNo);
  if (!row) return null;
  const snapshot = parse<RfqSnapshot>(row.snapshot) ?? undefined;
  return { token: String(row.token), ...(snapshot ? { snapshot } : {}) };
}

/** 批量只读查询某个方案已签发的所有回价 token（按 rfq_no 索引）。 */
export function issuedRfqsForDesign(designId: string): Map<string, { token: string; snapshot?: RfqSnapshot }> {
  const rows = db().prepare("SELECT rfq_no, token, snapshot FROM rfq_tokens WHERE design_id = ?").all(designId);
  const out = new Map<string, { token: string; snapshot?: RfqSnapshot }>();
  for (const r of rows) {
    const snapshot = parse<RfqSnapshot>(r.snapshot) ?? undefined;
    out.set(String(r.rfq_no), { token: String(r.token), ...(snapshot ? { snapshot } : {}) });
  }
  return out;
}

/** 每张询价单一个 token：工厂凭它只能查看并回复这一张单，看不到方案的其他内容。签发时可同步保存规格快照与工厂名索引。 */
export function rfqToken(designId: string, rfqNo: string, snapshot?: RfqSnapshot, factory?: string): string {
  const fac = snapshot?.factory ?? factory ?? null;
  const row = db().prepare("SELECT token, snapshot, factory FROM rfq_tokens WHERE design_id = ? AND rfq_no = ?").get(designId, rfqNo);
  if (row) {
    if (snapshot && !row.snapshot) {
      db().prepare("UPDATE rfq_tokens SET snapshot = ?, factory = COALESCE(factory, ?) WHERE token = ?").run(JSON.stringify(snapshot), fac, String(row.token));
    } else if (fac && !row.factory) {
      db().prepare("UPDATE rfq_tokens SET factory = ? WHERE token = ?").run(fac, String(row.token));
    }
    return String(row.token);
  }
  const token = crypto.randomBytes(16).toString("base64url");
  db().prepare("INSERT OR IGNORE INTO rfq_tokens (token, design_id, rfq_no, created_at, snapshot, factory) VALUES (?, ?, ?, ?, ?, ?)")
    .run(token, designId, rfqNo, Date.now(), snapshot ? JSON.stringify(snapshot) : null, fac);
  return String(db().prepare("SELECT token FROM rfq_tokens WHERE design_id = ? AND rfq_no = ?").get(designId, rfqNo)!.token);
}

/** 更新某张询价单 token 对应的规格快照（例如工厂按最新需求重新报价时同步），并同步失效物化缓存 */
export function saveRfqSnapshot(token: string, snapshot: RfqSnapshot) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return;
  db()
    .prepare("UPDATE rfq_tokens SET snapshot = ?, factory = ?, design_updated_at = NULL, inbox_cache = NULL WHERE token = ?")
    .run(JSON.stringify(snapshot), snapshot.factory, token);
}

export function resolveRfqToken(token: string): { designId: string; rfqNo: string; snapshot?: RfqSnapshot } | null {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const row = db().prepare("SELECT design_id, rfq_no, snapshot FROM rfq_tokens WHERE token = ?").get(token);
  if (!row) return null;
  const snapshot = parse<RfqSnapshot>(row.snapshot) ?? undefined;
  return { designId: String(row.design_id), rfqNo: String(row.rfq_no), ...(snapshot ? { snapshot } : {}) };
}

/** 签发过回价链接的询价单（业主打开过询价单 = 已经发给工厂），最新在前；传入 factory（单键或多 catalogKeys 数组）时走索引只查本厂及旧版无索引记录 */
export function issuedRfqs(factory?: string | string[]): {
  token: string;
  designId: string;
  rfqNo: string;
  issuedAt: number;
  snapshot?: RfqSnapshot;
  designUpdatedAt?: number | null;
  inboxCache?: string | null;
}[] {
  const keys = Array.isArray(factory)
    ? [...new Set(factory.map((f) => f.trim()).filter(Boolean))]
    : factory && factory.trim()
      ? [factory.trim()]
      : [];
  const rows =
    keys.length === 1
      ? db().prepare("SELECT token, design_id, rfq_no, created_at, snapshot, design_updated_at, inbox_cache FROM rfq_tokens WHERE factory = ? OR factory IS NULL ORDER BY created_at DESC LIMIT 2000").all(keys[0])
      : keys.length > 1
        ? db()
            .prepare(
              `SELECT token, design_id, rfq_no, created_at, snapshot, design_updated_at, inbox_cache FROM rfq_tokens WHERE factory IN (${keys.map(() => "?").join(",")}) OR factory IS NULL ORDER BY created_at DESC LIMIT 2000`,
            )
            .all(...keys)
        : db().prepare("SELECT token, design_id, rfq_no, created_at, snapshot, design_updated_at, inbox_cache FROM rfq_tokens ORDER BY created_at DESC LIMIT 2000").all();
  return rows.map((r) => {
    const snapshot = parse<RfqSnapshot>(r.snapshot) ?? undefined;
    return {
      token: String(r.token),
      designId: String(r.design_id),
      rfqNo: String(r.rfq_no),
      issuedAt: Number(r.created_at),
      ...(snapshot ? { snapshot } : {}),
      designUpdatedAt: r.design_updated_at !== null && r.design_updated_at !== undefined ? Number(r.design_updated_at) : null,
      inboxCache: typeof r.inbox_cache === "string" ? r.inbox_cache : null,
    };
  });
}

/** 按 rfq_no 走 idx_rfq_tokens_rfq_no 索引精准单查（O(1)，避免扫 2000 行） */
export function findIssuedRfqByNo(
  rfqNo: string,
  factory?: string | string[],
): {
  token: string;
  designId: string;
  rfqNo: string;
  issuedAt: number;
  factory: string | null;
  snapshot?: RfqSnapshot;
  designUpdatedAt?: number | null;
  inboxCache?: string | null;
} | null {
  const cleanNo = rfqNo.trim();
  if (!cleanNo || cleanNo.length > 64) return null;
  const rows = db()
    .prepare(
      "SELECT token, design_id, rfq_no, created_at, factory, snapshot, design_updated_at, inbox_cache FROM rfq_tokens WHERE rfq_no = ? ORDER BY created_at DESC",
    )
    .all(cleanNo) as Record<string, unknown>[];
  if (!rows.length) return null;
  const keys = Array.isArray(factory)
    ? new Set(factory.map((f) => f.trim()).filter(Boolean))
    : factory && factory.trim()
      ? new Set([factory.trim()])
      : null;
  const matched =
    keys && keys.size > 0
      ? rows.find((r) => {
          const fac = typeof r.factory === "string" && r.factory.trim() ? r.factory.trim() : null;
          return fac === null || keys.has(fac);
        })
      : rows[0];
  if (!matched) return null;
  const snapshot = parse<RfqSnapshot>(matched.snapshot) ?? undefined;
  return {
    token: String(matched.token),
    designId: String(matched.design_id),
    rfqNo: String(matched.rfq_no),
    issuedAt: Number(matched.created_at),
    factory: typeof matched.factory === "string" ? matched.factory : null,
    ...(snapshot ? { snapshot } : {}),
    designUpdatedAt: matched.design_updated_at !== null && matched.design_updated_at !== undefined ? Number(matched.design_updated_at) : null,
    inboxCache: typeof matched.inbox_cache === "string" ? matched.inbox_cache : null,
  };
}

/** 批量回写 rfq_tokens 物化摘要缓存（供 factoryInbox 在缓存未命中时更新） */
export function saveRfqInboxCaches(entries: { token: string; designUpdatedAt: number; inboxCache: string }[]): void {
  if (!entries.length) return;
  const conn = db();
  const stmt = conn.prepare(
    "UPDATE rfq_tokens SET design_updated_at = ?, inbox_cache = ? WHERE token = ? AND (design_updated_at IS NOT ? OR inbox_cache IS NOT ?)",
  );
  transaction(conn, () => {
    for (const e of entries) {
      stmt.run(e.designUpdatedAt, e.inboxCache, e.token, e.designUpdatedAt, e.inboxCache);
    }
  });
}

// ---------- 工厂常用条款模板 ----------
export function loadFactoryTemplate(factory: string | string[]): FactoryTemplate | null {
  const keys = Array.isArray(factory)
    ? [...new Set(factory.map((f) => f.trim()).filter(Boolean))]
    : [factory.trim()].filter(Boolean);
  for (const k of keys) {
    const row = db().prepare("SELECT data FROM factory_templates WHERE factory = ?").get(k);
    if (row) return parse<FactoryTemplate>(row.data);
  }
  return null;
}

export function saveFactoryTemplate(factory: string, tpl: FactoryTemplate) {
  db().prepare("INSERT OR REPLACE INTO factory_templates (factory, data, updated_at) VALUES (?, ?, ?)")
    .run(factory, JSON.stringify(tpl), Date.now());
}

// ---------- 工厂工作台 token ----------
/** 每家工厂一个工作台 token：由平台发给入驻工厂，业主那边任何页面都不出现这个链接。 */
export function factoryToken(factory: string): string {
  const row = db().prepare("SELECT token FROM factory_tokens WHERE factory = ?").get(factory);
  if (row) return String(row.token);
  db().prepare("INSERT OR IGNORE INTO factory_tokens (token, factory, created_at) VALUES (?, ?, ?)").run(crypto.randomBytes(16).toString("base64url"), factory, Date.now());
  return String(db().prepare("SELECT token FROM factory_tokens WHERE factory = ?").get(factory)!.token);
}

export function resolveFactoryToken(token: string): string | null {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const row = db().prepare("SELECT factory FROM factory_tokens WHERE token = ?").get(token);
  return row ? String(row.factory) : null;
}

// ---------- 只读分享 token ----------
/** 仅查询方案是否已生成过只读分享 token（纯只读，不在渲染时隐式写库）。 */
export function findShareToken(designId: string): string | null {
  const row = db().prepare("SELECT token FROM share_tokens WHERE design_id = ?").get(designId);
  return row ? String(row.token) : null;
}

/** 方案的只读分享 token：拿到它只能看导出页（不含询价单和方案 id），不能改方案、不能调用智能体。 */
export function shareToken(designId: string): string {
  const row = db().prepare("SELECT token FROM share_tokens WHERE design_id = ?").get(designId);
  if (row) return String(row.token);
  db().prepare("INSERT OR IGNORE INTO share_tokens (token, design_id, created_at) VALUES (?, ?, ?)").run(crypto.randomBytes(16).toString("base64url"), designId, Date.now());
  return String(db().prepare("SELECT token FROM share_tokens WHERE design_id = ?").get(designId)!.token);
}

/** 重新生成分享 token，旧链接立即失效 */
export function rotateShareToken(designId: string): string {
  db().prepare("DELETE FROM share_tokens WHERE design_id = ?").run(designId);
  return shareToken(designId);
}

export function resolveShareToken(token: string): string | null {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const row = db().prepare("SELECT design_id FROM share_tokens WHERE token = ?").get(token);
  return row ? String(row.design_id) : null;
}

// ---------- 同楼盘拼单 ----------

const groupRow = (r: Record<string, unknown>): GroupOrder => ({ id: String(r.id), estateId: String(r.estate_id), cutoff: String(r.cutoff), createdAt: Number(r.created_at), creatorHome: String(r.creator_home) });

export function listGroups(estateId: string): GroupOrder[] {
  return db().prepare("SELECT * FROM group_orders WHERE estate_id = ? ORDER BY created_at DESC").all(estateId).map(groupRow);
}

export function allGroups(): GroupOrder[] {
  return db().prepare("SELECT * FROM group_orders ORDER BY created_at DESC LIMIT 500").all().map(groupRow);
}

export function loadGroup(id: string): GroupOrder | null {
  if (!/^[a-f0-9]{12}$/.test(id)) return null;
  const r = db().prepare("SELECT * FROM group_orders WHERE id = ?").get(id);
  return r ? groupRow(r) : null;
}

/** 按主键精准读取拼单（兼容演示拼单 ID 如 grp_tengah_a 与随机 hex ID） */
export function loadGroupById(id: string): GroupOrder | null {
  const clean = id.trim();
  if (!clean || clean.length > 64 || !/^[A-Za-z0-9_-]+$/.test(clean)) return null;
  const r = db().prepare("SELECT * FROM group_orders WHERE id = ?").get(clean);
  return r ? groupRow(r) : null;
}

/** 查询单个方案是否加入了多人拼单（命中 idx_group_members_design） */
export function findDesignGroupInfo(designId: string): { households: number; cutoff: string } | undefined {
  const row = db()
    .prepare(
      `SELECT g.cutoff, COUNT(gm2.home_id) AS n
       FROM group_members gm
       JOIN group_orders g ON g.id = gm.group_id
       JOIN group_members gm2 ON gm2.group_id = gm.group_id
       WHERE gm.design_id = ?
       GROUP BY g.id
       HAVING COUNT(gm2.home_id) > 1
       ORDER BY g.created_at DESC
       LIMIT 1`,
    )
    .get(designId) as { cutoff?: string; n?: number } | undefined;
  if (!row?.cutoff || !row.n || row.n <= 1) return undefined;
  return { households: Number(row.n), cutoff: String(row.cutoff) };
}

/** 成员和各自参与拼单的方案（单次 JOIN 查询，方案已删除的成员跳过） */
export async function groupMembers(groupId: string): Promise<GroupMember[]> {
  const rows = db().prepare(
    `SELECT gm.home_id AS gm_home_id, d.data, d.version, d.plan_key, h.data AS home_data, h.version AS home_version
     FROM group_members gm
     JOIN designs d ON d.id = gm.design_id
     LEFT JOIN homes h ON h.id = d.home_id
     WHERE gm.group_id = ?
     ORDER BY gm.joined_at`,
  ).all(groupId);
  const out: GroupMember[] = [];
  for (const r of rows) {
    const design = assemble(r)?.design;
    const homeId = String(r.gm_home_id);
    if (design && design.homeId === homeId) out.push({ homeId, design });
  }
  return out;
}

/** 批量读取多个拼单的成员与方案（单次 JOIN + IN 查询，消除 N+1） */
export async function groupMembersBatch(groupIds: string[]): Promise<Map<string, GroupMember[]>> {
  const unique = [...new Set(groupIds.filter(Boolean))];
  const out = new Map<string, GroupMember[]>();
  if (!unique.length) return out;
  for (let i = 0; i < unique.length; i += SQL_BATCH) {
    const chunk = unique.slice(i, i + SQL_BATCH);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = db().prepare(
      `SELECT gm.group_id AS gm_group_id, gm.home_id AS gm_home_id, d.data, d.version, d.plan_key, h.data AS home_data, h.version AS home_version
       FROM group_members gm
       JOIN designs d ON d.id = gm.design_id
       LEFT JOIN homes h ON h.id = d.home_id
       WHERE gm.group_id IN (${placeholders})
       ORDER BY gm.joined_at`,
    ).all(...chunk);
    for (const r of rows) {
      const design = assemble(r)?.design;
      const homeId = String(r.gm_home_id);
      const gid = String(r.gm_group_id);
      if (!design || design.homeId !== homeId) continue;
      const list = out.get(gid);
      if (list) list.push({ homeId, design });
      else out.set(gid, [{ homeId, design }]);
    }
  }
  return out;
}

export function memberOf(groupId: string, homeId: string): string | null {
  const r = db().prepare("SELECT design_id FROM group_members WHERE group_id = ? AND home_id = ?").get(groupId, homeId);
  return r ? String(r.design_id) : null;
}

/** 发起拼单（发起人自动加入）。同一楼盘同时只能有一个没截单的拼单。 */
export function createGroup(estateId: string, homeId: string, designId: string, cutoff: string, today: string): GroupOrder {
  return transaction(db(), () => {
    const open = db().prepare("SELECT id FROM group_orders WHERE estate_id = ? AND cutoff >= ?").get(estateId, today);
    if (open) throw new Error("There is already an open group order in this estate. Join it instead.");
    const g: GroupOrder = { id: crypto.randomBytes(6).toString("hex"), estateId, cutoff, createdAt: Date.now(), creatorHome: homeId };
    db().prepare("INSERT INTO group_orders (id, estate_id, cutoff, created_at, creator_home) VALUES (?, ?, ?, ?, ?)").run(g.id, estateId, cutoff, g.createdAt, homeId);
    db().prepare("INSERT INTO group_members (group_id, home_id, design_id, joined_at) VALUES (?, ?, ?, ?)").run(g.id, homeId, designId, g.createdAt);
    return g;
  });
}

/** 加入（或把参与的方案换成另一个）；每户一个名额 */
export function joinGroup(groupId: string, homeId: string, designId: string) {
  db().prepare("INSERT OR REPLACE INTO group_members (group_id, home_id, design_id, joined_at) VALUES (?, ?, ?, COALESCE((SELECT joined_at FROM group_members WHERE group_id = ? AND home_id = ?), ?))")
    .run(groupId, homeId, designId, groupId, homeId, Date.now());
}

/** 退出；最后一户退出时拼单一起删掉 */
export function leaveGroup(groupId: string, homeId: string) {
  transaction(db(), () => {
    db().prepare("DELETE FROM group_members WHERE group_id = ? AND home_id = ?").run(groupId, homeId);
    const left = Number(db().prepare("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ?").get(groupId)!.n);
    if (!left) {
      db().prepare("DELETE FROM group_orders WHERE id = ?").run(groupId);
      db().prepare("DELETE FROM group_quotes WHERE group_id = ?").run(groupId);
    }
  });
}

// ---------- 同楼盘拼单阶梯报价 ----------
export function saveGroupQuote(q: GroupFactoryQuote) {
  db().prepare("INSERT OR REPLACE INTO group_quotes (group_id, factory, data, updated_at) VALUES (?, ?, ?, ?)")
    .run(q.groupId, q.factory, JSON.stringify(q), q.updatedAt);
}

export function loadGroupQuotes(groupId: string): GroupFactoryQuote[] {
  return db().prepare("SELECT data FROM group_quotes WHERE group_id = ? ORDER BY updated_at DESC").all(groupId)
    .flatMap((r) => parse<GroupFactoryQuote>(r.data) ?? []);
}

export function loadFactoryGroupQuotes(factory: string | string[]): GroupFactoryQuote[] {
  const keys = Array.isArray(factory)
    ? [...new Set(factory.map((f) => f.trim()).filter(Boolean))]
    : [factory.trim()].filter(Boolean);
  if (!keys.length) return [];
  if (keys.length === 1) {
    return db().prepare("SELECT data FROM group_quotes WHERE factory = ? ORDER BY updated_at DESC").all(keys[0])
      .flatMap((r) => parse<GroupFactoryQuote>(r.data) ?? []);
  }
  return db()
    .prepare(`SELECT data FROM group_quotes WHERE factory IN (${keys.map(() => "?").join(",")}) ORDER BY updated_at DESC`)
    .all(...keys)
    .flatMap((r) => parse<GroupFactoryQuote>(r.data) ?? []);
}
