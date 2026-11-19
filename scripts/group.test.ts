// 同楼盘拼单：npx tsx --test scripts/group.test.ts（内存数据库）
import assert from "node:assert/strict";
import test from "node:test";
import * as store from "../src/lib/home/store";
import { groupRfqs, groupStatus, householdCode, summarise } from "../src/lib/home/groupOrder";
import type { Placement } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";
const at = (itemId: string, i: number): Placement => ({ uid: `u${i}`, itemId, roomId: "living", x: 0, z: 0, rot: 0 });
const estate = "sg-tengah-a";

async function household(name: string, items: string[]) {
  const { home, design } = await store.createHome({ name, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", estateId: estate, project: "Tengah Sample BTO A" });
  await store.updateDesign(design.id, (d) => ({ ...d, placements: items.map(at) }));
  return { home, design: (await store.loadDesign(design.id))! };
}

test("户号和截单状态", () => {
  assert.deepEqual([0, 1, 25, 26].map(householdCode), ["A", "B", "Z", "A1"]);
  assert.equal(groupStatus({ cutoff: "2027-01-10" }, "2027-01-10"), "open");
  assert.equal(groupStatus({ cutoff: "2027-01-10" }, "2027-01-11"), "closed");
});

test("发起、加入、同楼盘只能有一个进行中的拼单、换方案、退出", async () => {
  const a = await household("A", ["SOF-JP-3", "BED-Q-OAK"]);
  const b = await household("B", ["SOF-JP-3"]);
  const g = store.createGroup(estate, a.home.id, a.design.id, "2027-01-15", "2026-12-01");
  assert.throws(() => store.createGroup(estate, b.home.id, b.design.id, "2027-01-20", "2026-12-01"), /already an open group/);
  store.joinGroup(g.id, b.home.id, b.design.id);
  assert.equal((await store.groupMembers(g.id)).length, 2);
  // B 换成另一个方案：仍然只算一户
  const b2 = (await store.createDesignInHome(b.home.id, "en", { from: b.design.id }))!;
  store.joinGroup(g.id, b.home.id, b2.id);
  const members = await store.groupMembers(g.id);
  assert.equal(members.length, 2);
  assert.equal(store.memberOf(g.id, b.home.id), b2.id);
  // 截单后可以发起新的
  const g2 = store.createGroup(estate, b.home.id, b.design.id, "2027-03-01", "2027-02-01");
  assert.ok(g2.id);
  store.leaveGroup(g2.id, b.home.id);
  assert.equal(store.loadGroup(g2.id), null, "最后一户退出，拼单删掉");
});

test("合并询价单：按工厂汇总合计和各户数量，只用匿名户号；汇总运费不高于各自走", async () => {
  const a = await household("甲", ["SOF-JP-3", "SOF-JP-3", "BED-Q-OAK"]);
  const b = await household("乙", ["SOF-JP-3"]);
  const g = store.createGroup("sg-punggol-b", a.home.id, a.design.id, "2027-05-01", "2026-12-01");
  // 换楼盘不影响函数本身：直接用成员算
  const members = [{ homeId: a.home.id, design: a.design }, { homeId: b.home.id, design: b.design }];
  const rfqs = groupRfqs(g, members, "SG", "登加 示例 BTO 项目 A");
  const sofa = rfqs.flatMap((r) => r.lines).find((l) => l.itemId === "SOF-JP-3")!;
  assert.equal(sofa.total, 3);
  assert.deepEqual(sofa.byHousehold, { A: 2, B: 1 });
  const text = rfqs.map((r) => r.text).join("\n");
  assert.match(text, /2 户合并下单/);
  assert.match(text, /按户分开包装/);
  assert.ok(!text.includes("甲") && !text.includes("乙") && !text.includes(a.design.id), "不出现户名和方案 id");
  const s = summarise(g, members, "SG", "2026-12-01");
  assert.equal(s.households, 2);
  assert.ok(s.groupCny <= s.soloCny);
});

test("删除房屋时退出拼单", async () => {
  const a = await household("C", ["SOF-JP-3"]);
  const g = store.createGroup("sg-bayshore-c", a.home.id, a.design.id, "2027-06-01", "2026-12-01");
  await store.deleteHome(a.home.id);
  assert.equal(store.loadGroup(g.id), null);
});
