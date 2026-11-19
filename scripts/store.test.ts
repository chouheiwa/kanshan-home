// 存储层（SQLite）测试：用内存数据库，不碰 data/kanshan.db。运行：npx tsx --test scripts/store.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import * as store from "../src/lib/home/store";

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

test("同一方案的并发修改按顺序执行，不丢更新", async () => {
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
