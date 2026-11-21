// 工厂工作台：收件箱只列这家工厂的单、状态和排序、需求要点、隐私、拼单、洞察、工作台 token。
// 运行：npx tsx --test scripts/factory-inbox.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { buildRfqs } from "../src/lib/home/rfq";
import { catalogFactories, deskBrief, factoryGroups, factoryInbox, inboxInsights, inboxStats, type InboxSource } from "../src/lib/home/factoryInbox";
import { CATALOG } from "../src/lib/home/catalog";
import * as store from "../src/lib/home/store";
import type { Design, Placement } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";

const MULIN = "Shunde Mulin Furniture";
const GUZHEN = "Guzhen Lumen Lighting";
const TODAY = "2026-11-21";
const put = (itemId: string, i: number): Placement => ({ uid: `${itemId}-${i}`, itemId, roomId: "living", x: i, z: 0, rot: 0 });
const design = (id: string, market: string, items: string[], extra: Partial<Design> = {}): Design => ({
  id, createdAt: 0, market, lang: "en", floorplanId: "sg-hdb-4rm", placements: items.map(put), messages: [], notes: [], ...extra,
});

// 新加坡三代同堂 + 养猫，入住日很近；沙发、床、衣柜是木林的，落地灯是古镇灯饰的
const sg = design("privacysg0001", "SG", ["SOF-JP-3", "LMP-FLR-PAPER", "BED-Q-OAK", "WDR-2D-OAK"], {
  moveIn: "2026-12-20",
  household: { members: [{ id: "a", age: "senior" }, { id: "b", age: "adult" }, { id: "c", age: "child" }], cats: 1 },
});
// 美国有娃家庭：衣柜（STURDY）和婴儿床（CPC），已经回过价；入住日很远
const us = design("privacyus0002", "US", ["WDR-2D-OAK", "CRIB-WD"], { moveIn: "2027-10-01", household: { members: [{ id: "a", age: "adult" }, { id: "b", age: "infant" }] } });
const [usRfq] = buildRfqs(us);
us.quotes = [{ rfqNo: usRfq.no, factory: usRfq.factory, createdAt: Date.UTC(2026, 10, 20), source: "form", lines: usRfq.lines.map((l) => ({ itemId: l.item.id, unitCny: l.target })), leadDays: 35 }];
// 另一户，已采用报价，没填入住日
const ac = design("privacyac0003", "SG", ["TBL-COF-OAK"]);
const [acRfq] = buildRfqs(ac);
ac.quotes = [{ rfqNo: acRfq.no, factory: acRfq.factory, createdAt: 1, source: "text", lines: [{ itemId: "TBL-COF-OAK", unitCny: 800 }], accepted: true }];
// 只有乐从工厂的款，不该出现在木林的收件箱
const other = design("privacyot0004", "SG", ["SOF-ND-3"]);

const [sgMulin, sgGuzhen] = buildRfqs(sg);
const sources: InboxSource[] = [
  { design: ac, rfqNo: acRfq.no, token: "tok-ac", issuedAt: 3 },
  { design: us, rfqNo: usRfq.no, token: "tok-us", issuedAt: 2 },
  { design: sg, rfqNo: sgMulin.no, token: "tok-sg1", issuedAt: 1, estate: "登加 示例 BTO 项目 A", group: { households: 3, cutoff: "2026-12-01" } },
  { design: sg, rfqNo: sgGuzhen.no, token: "tok-sg2", issuedAt: 1 },
  { design: other, rfqNo: buildRfqs(other)[0].no, token: "tok-ot", issuedAt: 4 },
  { design: sg, rfqNo: sgMulin.no, token: "tok-sg1", issuedAt: 1 }, // 重复的 token 只算一次
  { design: sg, rfqNo: "RFQ-00000000-09", token: "tok-gone", issuedAt: 5 }, // 方案改过，单号已经不存在
];

test("factory inbox: only this factory's RFQs, new and urgent first", () => {
  assert.equal(sgMulin.factory, MULIN);
  assert.equal(sgGuzhen.factory, GUZHEN);
  const inbox = factoryInbox(MULIN, sources, TODAY);
  assert.deepEqual(inbox.map((r) => r.token), ["tok-sg1", "tok-us", "tok-ac"]);
  assert.deepEqual(inbox.map((r) => r.status), ["new", "quoted", "accepted"]);
  const [first, second] = inbox;
  assert.equal(first.dest, "新加坡");
  assert.equal(first.estate, "登加 示例 BTO 项目 A");
  assert.equal(first.qty, 3);
  assert.equal(first.targetCny, sgMulin.lines.reduce((s, l) => s + l.qty * l.target, 0));
  assert.equal(first.urgency, "late");
  assert.ok(first.latestDeposit && first.latestDeposit < TODAY);
  assert.ok(first.latestWarehouse && first.latestWarehouse > first.latestDeposit!);
  assert.equal(second.urgency, "ok");
  assert.equal(second.quote?.totalCny, usRfq.lines.reduce((s, l) => s + l.qty * l.target, 0));
  assert.equal(second.quote?.leadDays, 35);
  assert.equal(inbox[2].latestWarehouse, undefined, "no move-in date");
  assert.equal(inbox[2].urgency, "open");
});

test("factory inbox: requirement tags are worked out from the plan", () => {
  const [sgRow, usRow] = factoryInbox(MULIN, sources, TODAY);
  assert.equal(sgRow.tags[0], "交期已紧：需加急");
  for (const t of ["同楼盘拼单 3 户", "实木：含水率 10–12%", "家有长者：坐高 ≥45cm、带扶手", "有小孩：防倾倒、圆角", "养猫：防抓面料"]) assert.ok(sgRow.tags.includes(t), t);
  assert.ok(!sgRow.tags.some((t) => t.startsWith("带电")), "the lamp went to another factory");
  for (const t of ["美国 STURDY 防倾倒", "儿童产品证书 CPC", "有小孩：防倾倒、圆角"]) assert.ok(usRow.tags.includes(t), t);
  const [lamp] = factoryInbox(GUZHEN, sources, TODAY);
  assert.equal(lamp.token, "tok-sg2");
  assert.ok(lamp.tags.some((t) => /^带电：Safety Mark.* 认证 · 230V · Type G/.test(t)), lamp.tags.join(" | "));
  assert.ok(!lamp.tags.some((t) => t.startsWith("家有长者")), "no seats or beds in this RFQ");
});

test("factory inbox: nothing that identifies the owner or the plan", () => {
  const json = JSON.stringify(factoryInbox(MULIN, sources, TODAY));
  for (const id of ["privacysg0001", "privacyus0002", "privacyac0003", "sg-hdb-4rm", "living"]) assert.ok(!json.includes(id), id);
});

test("factory inbox: stats, insights and Kanshan's brief", () => {
  const inbox = factoryInbox(MULIN, sources, TODAY);
  const s = inboxStats(inbox);
  assert.deepEqual([s.total, s.new, s.quoted, s.accepted, s.items], [3, 1, 1, 1, 6]);
  assert.equal(s.openTargetCny, inbox[0].targetCny);
  assert.deepEqual(s.dests, [{ dest: "新加坡", n: 2 }, { dest: "美国", n: 1 }]);
  const ins = inboxInsights(inbox);
  assert.equal(ins.topItems[0].id, "WDR-2D-OAK");
  assert.deepEqual([ins.topItems[0].qty, ins.topItems[0].rfqs], [2, 2]);
  assert.equal(ins.styles.reduce((n, x) => n + x.share, 0) <= 101, true);
  assert.ok(ins.styles.some((x) => x.style === "日式原木"));
  assert.deepEqual(ins.families.find((f) => f.label === "有小孩"), { label: "有小孩", n: 2 });
  const brief = deskBrief(inbox, []).join("");
  assert.match(brief, /有 1 张询价单等你回价/);
  assert.ok(brief.includes(`最急的是 ${sgMulin.no}`));
  assert.match(deskBrief([], [])[0], /还没有收到询价/);
  const us = factoryInbox(MULIN, sources, TODAY).filter((r) => r.market === "US");
  assert.equal(deskBrief(us, []).at(-1), "注意：请在报价里写明美国 STURDY 防倾倒、儿童产品证书 CPC 的认证或测试要求。");
  assert.match(deskBrief(factoryInbox(GUZHEN, sources, TODAY), []).at(-1)!, /^注意：请在报价里写明带电产品的认证或测试要求。$/);
});

test("factory groups: merged quantities, single-household groups skipped", () => {
  const g = { id: "g1", estateId: "sg-tengah-a", cutoff: "2026-12-01", createdAt: 0, creatorHome: "h1" };
  const two = [{ homeId: "h1", design: sg }, { homeId: "h2", design: ac }];
  const out = factoryGroups(MULIN, [{ g, members: two, market: "SG", estate: "登加 示例 BTO 项目 A" }, { g: { ...g, id: "g2" }, members: [two[0]], market: "SG", estate: "X" }], TODAY);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].households, out[0].qty, out[0].status], [2, 4, "open"]);
  assert.ok(out[0].lines.every((l) => l.households === 1));
  assert.match(deskBrief([], out).join(""), /登加 示例 BTO 项目 A 有 2 户在拼单，你家的款合计 4 件/);
  assert.equal(factoryGroups(GUZHEN, [{ g, members: [{ homeId: "h2", design: ac }, { homeId: "h3", design: other }], market: "SG", estate: "Y" }], TODAY).length, 0);
});

test("factory desk token: one stable token per factory, unknown tokens rejected", () => {
  const t = store.factoryToken(MULIN);
  assert.match(t, /^[A-Za-z0-9_-]{20,}$/);
  assert.equal(store.factoryToken(MULIN), t);
  assert.notEqual(store.factoryToken(GUZHEN), t);
  assert.equal(store.resolveFactoryToken(t), MULIN);
  assert.equal(store.resolveFactoryToken("not-a-real-token-123456"), null);
  assert.equal(store.resolveFactoryToken("../etc"), null);
  const names = catalogFactories(CATALOG).map((f) => f.factory);
  assert.ok(names.includes(MULIN) && names.includes(GUZHEN));
  assert.ok(!names.some((n) => n.includes("(sample)")));
});
