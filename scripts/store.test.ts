// 存储层（SQLite）测试：用内存数据库，不碰 data/kanshan.db。运行：npx tsx --test scripts/store.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as store from "../src/lib/home/store";
import { db, SCHEMA_VERSION } from "../src/lib/db";
import { rfqNo } from "../src/lib/home/rfq";
import type { Design, Placement } from "../src/lib/home/types";

// 数据库在第一次读写时才打开，所以在这里设路径来得及
process.env.KANSHAN_DB = ":memory:";

test("建房屋同时建第一个方案，方案带房屋字段", async () => {
  const { home, design } = await store.createHome({ name: "测试屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", project: "Tengah  Garden", moveIn: "2027-03-01" });
  assert.equal(design.homeId, home.id);
  assert.equal(home.project, "Tengah  Garden");
  assert.equal(design.moveIn, "2027-03-01");
  assert.deepEqual((await store.homeDesigns(home.id)).map((d) => d.id), [design.id]);
});

test("改方案上的房屋字段，同步到房屋和兄弟方案", async () => {
  const { home, design } = await store.createHome({ name: "同步", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm" });
  const sibling = await store.createDesignInHome(home.id, "en", { title: "B" });
  assert.ok(sibling);
  await store.updateDesign(design.id, (d) => ({ ...d, moveIn: "2027-05-01" }));
  assert.equal((await store.loadHome(home.id))?.moveIn, "2027-05-01");
  assert.equal((await store.loadDesign(sibling.id))?.moveIn, "2027-05-01");
});

test("换户型后兄弟方案的摆放作废", async () => {
  const { home, design } = await store.createHome({ name: "换户型", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm" });
  const sibling = (await store.createDesignInHome(home.id, "en"))!;
  await store.updateDesign(sibling.id, (d) => ({ ...d, placements: [{ uid: "p1", itemId: "SOFA", roomId: "living", x: 0, z: 0, rot: 0 }] as typeof d.placements }));
  await store.updateHome(home.id, (h) => ({ ...h, floorplanId: "sg-condo-2br", floorplanRevision: (h.floorplanRevision ?? 0) + 1 }));
  assert.equal((await store.loadDesign(sibling.id))?.placements.length, 0);
  assert.equal((await store.loadDesign(design.id))?.floorplanId, "sg-condo-2br");
});

test("按项目找邻居：忽略大小写和多余空格，只限同目的地", async () => {
  await store.createHome({ name: "邻居1", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", project: "tengah garden" });
  await store.createHome({ name: "别国", market: "MY", lang: "en", floorplanId: "sg-hdb-4rm", project: "Tengah Garden" });
  const names = (await store.homesInProject("SG", " TENGAH   garden ")).map((h) => h.name).sort();
  assert.deepEqual(names, ["测试屋", "邻居1"]);
});

test("同一方案的 20 个并发修改（冲突时重跑），不丢更新", async () => {
  const { design } = await store.createHome({ name: "并发", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm" });
  await Promise.all(Array.from({ length: 20 }, (_, i) => store.updateDesign(design.id, async (d) => {
    await new Promise((r) => setTimeout(r, Math.random() * 5));
    return { ...d, notes: [...d.notes, { query: String(i) } as (typeof d.notes)[number]] };
  })));
  assert.equal((await store.loadDesign(design.id))?.notes.length, 20);
});

test("删除房屋连同方案一起删", async () => {
  const { home, design } = await store.createHome({ name: "删除", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm" });
  assert.equal(await store.deleteHome(home.id), true);
  assert.equal(await store.loadHome(home.id), null);
  assert.equal(await store.loadDesign(design.id), null);
  assert.equal(await store.deleteHome(home.id), false);
});

test("没有房屋的旧方案会补建房屋；空方案默认不迁移", async () => {
  const old = { id: "abcdef123456", createdAt: 1, market: "SG", lang: "en" as const, floorplanId: "sg-hdb-4rm", placements: [], messages: [{ role: "user" as const, content: "hi" }], notes: [] };
  const empty = { ...old, id: "abcdef654321", messages: [] };
  await store.saveDesign(old);
  await store.saveDesign(empty);
  assert.equal(await store.migrateDesigns(), 1);
  const migrated = await store.loadDesign(old.id);
  assert.ok(migrated?.homeId && (await store.loadHome(migrated.homeId)));
  assert.equal((await store.loadDesign(empty.id))?.homeId, undefined);
  assert.equal(await store.migrateDesigns({ includeEmpty: true }), 1);
});

test("非法 id 直接返回空", async () => {
  assert.equal(await store.loadDesign("../etc/passwd"), null);
  assert.equal(await store.loadHome("X"), null);
});

const sofa = (uid: string, x = 0): Placement => ({ uid, itemId: "SOFA", roomId: "living", x, z: 0, rot: 0 });

test("方案行里不存房屋字段，读取时从房屋合并", async () => {
  const { design } = await store.createHome({ name: "拆分", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", moveIn: "2027-01-01" });
  const raw = JSON.parse(String(db().prepare("SELECT data FROM designs WHERE id = ?").get(design.id)!.data));
  assert.equal(raw.moveIn, undefined);
  assert.equal(raw.floorplanId, undefined);
  assert.equal((await store.loadDesign(design.id))?.moveIn, "2027-01-01");
});

test("智能体回合（合并模式）期间的其他写入不会被覆盖", async () => {
  const { design } = await store.createHome({ name: "合并", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm" });
  await store.updateDesign(design.id, (d) => ({ ...d, placements: [sofa("a"), sofa("b")] }));
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  // 模拟智能体：读到初始状态后等一会，加一件、删一件、说一句话
  const agent = store.updateDesign(design.id, async (d) => {
    await gate;
    return { ...d, placements: [...d.placements.filter((p) => p.uid !== "b"), sofa("c")], messages: [...d.messages, { role: "assistant", content: "done" }] };
  }, { merge: true });
  await new Promise((r) => setTimeout(r, 5));
  // 期间：用户拖动 a、工厂回价、改入住日（房屋字段）
  await store.updateDesign(design.id, (d) => ({ ...d, placements: d.placements.map((p) => (p.uid === "a" ? { ...p, x: 9 } : p)) }));
  await store.updateDesign(design.id, (d) => ({ ...d, quotes: [{ rfqNo: "R-01", factory: "F", createdAt: 1, source: "form", lines: [] }] }));
  await store.updateDesign(design.id, (d) => ({ ...d, moveIn: "2027-08-01" }));
  release();
  const done = (await agent)!;
  assert.deepEqual(done.placements.map((p) => [p.uid, p.x]).sort(), [["a", 9], ["c", 0]]);
  assert.equal(done.quotes?.length, 1);
  assert.equal(done.moveIn, "2027-08-01");
  assert.equal(done.messages.at(-1)?.content, "done");
});

test("默认模式冲突时用最新数据重跑", async () => {
  const { design } = await store.createHome({ name: "重跑", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm" });
  let runs = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const slow = store.updateDesign(design.id, async (d) => {
    runs++;
    if (runs === 1) await gate;
    return { ...d, title: `${d.title ?? ""}+slow` };
  });
  await new Promise((r) => setTimeout(r, 5));
  await store.updateDesign(design.id, (d) => ({ ...d, title: "fast" }));
  release();
  assert.equal((await slow)?.title, "fast+slow");
  assert.equal(runs, 2);
});

test("合并：这一轮期间别人换了户型，这一轮的摆放作废", () => {
  const base = { id: "x", createdAt: 0, market: "SG", lang: "en", floorplanId: "a", floorplanRevision: 1, placements: [sofa("a")], messages: [], notes: [] } as Design;
  const mine = { ...base, placements: [sofa("a"), sofa("b")] };
  const theirs = { ...base, floorplanId: "b", floorplanRevision: 2, placements: [] };
  assert.deepEqual(store.mergeDesign(base, mine, theirs).placements, []);
  const mineNewPlan = { ...base, floorplanId: "c", floorplanRevision: 2, placements: [sofa("z")] };
  const theirsDragged = { ...base, placements: [sofa("a", 5), sofa("y")] };
  assert.deepEqual(store.mergeDesign(base, mineNewPlan, theirsDragged).placements.map((p) => p.uid), ["z"]);
});

test("回价 token：每张询价单一个、可解析、随方案删除", async () => {
  const { design } = await store.createHome({ name: "token", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm" });
  const t1 = store.rfqToken(design.id, "KS-1-01");
  assert.equal(store.rfqToken(design.id, "KS-1-01"), t1);
  assert.notEqual(store.rfqToken(design.id, "KS-1-02"), t1);
  assert.ok(!t1.includes(design.id));
  assert.deepEqual(store.resolveRfqToken(t1), { designId: design.id, rfqNo: "KS-1-01" });
  assert.equal(store.resolveRfqToken("nope"), null);
  await store.deleteDesign(design.id);
  assert.equal(store.resolveRfqToken(t1), null);
});

test("只读分享 token：稳定、可重新生成、随方案删除", async () => {
  const { design } = await store.createHome({ name: "share", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm" });
  const t1 = store.shareToken(design.id);
  assert.equal(store.shareToken(design.id), t1);
  assert.ok(!t1.includes(design.id));
  assert.equal(store.resolveShareToken(t1), design.id);
  const t2 = store.rotateShareToken(design.id);
  assert.notEqual(t2, t1);
  assert.equal(store.resolveShareToken(t1), null);
  assert.equal(store.resolveShareToken(t2), design.id);
  await store.deleteDesign(design.id);
  assert.equal(store.resolveShareToken(t2), null);
});

test("删除方案时清理同楼盘拼单成员和空拼单，estate_id 索引查询准确", async () => {
  const { home, design } = await store.createHome({ name: "拼单清理", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", estateId: "tengah-a" });
  const g = store.createGroup("tengah-a", home.id, design.id, "2099-01-01", "2026-01-01");
  assert.equal(store.estateCounts().get("tengah-a"), 1);
  assert.equal((await store.homesInEstate("tengah-a")).length, 1);
  await store.deleteDesign(design.id);
  assert.equal(store.loadGroup(g.id), null);
});

// 放最后：切换到临时文件数据库
test("旧库（第 1 版）升级：方案去掉房屋字段，摆放保留，询价单号换新", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-db-"));
  const file = path.join(dir, "old.db");
  const old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE homes (id TEXT PRIMARY KEY, market TEXT NOT NULL, project_key TEXT, created_at INTEGER NOT NULL, updated_at INTEGER, data TEXT NOT NULL);
    CREATE TABLE designs (id TEXT PRIMARY KEY, home_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER, data TEXT NOT NULL);
    PRAGMA user_version = 1;
  `);
  const home = { id: "home000001", createdAt: 1, name: "", market: "SG", floorplanId: "sg-hdb-4rm", floorplanRevision: 2, moveIn: "2027-02-02", estateId: "tengah-a" };
  const d = { id: "design0001", homeId: home.id, createdAt: 1, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", floorplanRevision: 2, moveIn: "2027-02-02", placements: [sofa("a")], messages: [], notes: [],
    quotes: [{ rfqNo: "RFQ-DESIGN0001-01", factory: "F", createdAt: 1, source: "form", lines: [] }] };
  old.prepare("INSERT INTO homes VALUES (?, ?, ?, ?, ?, ?)").run(home.id, "SG", null, 1, 1, JSON.stringify(home));
  old.prepare("INSERT INTO designs VALUES (?, ?, ?, ?, ?)").run(d.id, home.id, 1, 1, JSON.stringify(d));
  old.close();
  process.env.KANSHAN_DB = file;
  const loaded = await store.loadDesign(d.id);
  assert.equal(loaded?.placements.length, 1);
  assert.equal(loaded?.moveIn, "2027-02-02");
  const raw = JSON.parse(String(db().prepare("SELECT data FROM designs WHERE id = ?").get(d.id)!.data));
  assert.equal(raw.moveIn, undefined);
  assert.equal(Number(db().prepare("PRAGMA user_version").get()!.user_version), SCHEMA_VERSION);
  assert.equal(store.estateCounts().get("tengah-a"), 1);
  assert.equal((await store.homesInEstate("tengah-a")).length, 1);
  assert.equal(loaded?.quotes?.[0].rfqNo, rfqNo(d.id, 1)); // 旧单号改成不含方案 id 的新单号
  assert.ok(!rfqNo(d.id, 1).toLowerCase().includes(d.id));
});
