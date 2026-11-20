// 产品增强功能的单元测试：钥匙延期推演、下一步提醒、本地更值建议、发货前照片确认模板、品类建议。
// 运行：npx tsx --test scripts/product.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { runTool } from "../src/lib/agent/tools";
import { computeBudget } from "../src/lib/home/budget";
import { delayScenario, orderReminder, STAGE_LABEL, STORAGE } from "../src/lib/home/timeline";
import { localVsImport } from "../src/lib/home/variants";
import { photoRequest } from "../src/lib/home/checklists";
import { ADVISORIES } from "../src/lib/home/advisory";
import { ORDER_STAGES, type Design, type Lang } from "../src/lib/home/types";

const LANGS: Lang[] = ["en", "zh-Hans", "zh-Hant", "ja"];

async function sampleDesign(market = "SG"): Promise<Design> {
  const d: Design = { id: "producttest1", createdAt: 0, market, lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [] };
  const c = { design: d, zhihuCalls: 2 };
  const sofa = (await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c)).data as { uid: string };
  await runTool("place_item", { item_id: "CAB-TV-OAK", room_id: "living", facing_uid: sofa.uid }, c);
  await runTool("place_item", { item_id: "LMP-FLR-PAPER", room_id: "living", near_uid: sofa.uid }, c);
  const bed = (await runTool("place_item", { item_id: "BED-Q-OAK", room_id: "master" }, c)).data as { uid: string };
  await runTool("place_item", { item_id: "NS-OAK", room_id: "master", near_uid: bed.uid }, c);
  return d;
}

test("延期推演：没下单时整单推迟，入住日按月加、节点重排、零仓储建议", async () => {
  const d = await sampleDesign();
  const b = computeBudget(d.placements, d.market);
  const s = delayScenario(b, "2027-03-01", 3, { today: "2026-11-20" })!;
  assert.equal(s.newMoveIn, "2027-06-01");
  assert.equal(s.canShift, true);
  assert.ok(s.storageDays > 60, `storageDays ${s.storageDays}`);
  assert.ok(s.timeline.latestRfq > "2027-01-01");
  for (const l of LANGS) assert.ok(s.advice[l].includes(s.timeline.latestRfq) || s.advice[l].length > 20);
  assert.ok(s.advice["zh-Hans"].includes("整单推迟"));
});

test("延期推演：已下单时比工厂仓和货代仓的仓储费", async () => {
  const d = await sampleDesign();
  const b = computeBudget(d.placements, d.market);
  const s = delayScenario(b, "2027-03-01", 3, { orderStarted: true, today: "2026-11-20" })!;
  assert.equal(s.canShift, false);
  assert.equal(s.factoryCny, Math.round(Math.max(0, s.storageDays - STORAGE.factoryFreeDays) * b.cbm * STORAGE.factoryPerCbmDay));
  assert.equal(s.forwarderCny, Math.round(s.storageDays * b.cbm * STORAGE.forwarderPerCbmDay));
  assert.ok(s.factoryCny < s.forwarderCny);
  assert.ok(s.advice["zh-Hans"].includes("已经下单"));
});

test("延期推演：月末日钳制、非法输入返回 null", async () => {
  const d = await sampleDesign();
  const b = computeBudget(d.placements, d.market);
  assert.equal(delayScenario(b, "2027-01-31", 1, { today: "2026-11-20" })!.newMoveIn, "2027-02-28");
  assert.equal(delayScenario(b, "not-a-date", 3), null);
  assert.equal(delayScenario(b, "2027-03-01", 0), null);
  assert.equal(delayScenario({ ...b, cbm: 0 }, "2027-03-01", 3), null);
});

test("下一步提醒：第一个没打勾的节点 + 计划日期 + 可粘贴文案；全勾完返回 null", async () => {
  const d = await sampleDesign();
  const b = computeBudget(d.placements, d.market);
  const { buildTimeline } = await import("../src/lib/home/timeline");
  const tl = buildTimeline(b, "2027-03-01", "2026-11-20");
  const r = orderReminder({}, tl, "zh-Hans", "我的方案")!;
  assert.equal(r.stage, "rfq_sent");
  assert.ok(r.text.includes("我的方案"));
  assert.ok(r.text.includes(r.date));
  const r2 = orderReminder({ rfq_sent: "2026-11-01", quoted: "2026-11-10" }, tl, "en")!;
  assert.equal(r2.stage, "deposit");
  const all = Object.fromEntries(ORDER_STAGES.map((s) => [s, "2026-11-01"]));
  assert.equal(orderReminder(all, tl, "en"), null);
  for (const l of LANGS) assert.ok(orderReminder({}, tl, l)!.text.length > 20);
});

test("本地更值：逐件比到岸增量和本地零售中位价，四语理由", async () => {
  const d = await sampleDesign();
  const advice = localVsImport(d);
  const ids = new Set(d.placements.map((p) => p.itemId));
  assert.equal(advice.length, ids.size);
  for (const a of advice) {
    assert.ok(a.verdict === "local" || a.verdict === "import");
    for (const l of LANGS) assert.ok(a.reason[l].length > 10);
    assert.ok(a.name.en);
  }
  // 新加坡零售加价高，沙发应该进口更值
  const sofa = advice.find((a) => a.itemId === "SOF-JP-3")!;
  assert.equal(sofa.verdict, "import");
  assert.ok(sofa.landed < sofa.localMid);
});

test("本地更值：低价重货在低加价市场会判本地（马来西亚铁架床）", async () => {
  const d: Design = { id: "producttest2", createdAt: 0, market: "MY", lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [] };
  const c = { design: d, zhihuCalls: 2 };
  await runTool("place_item", { item_id: "BED-D-MT", room_id: "master" }, c);
  const advice = localVsImport(d);
  assert.equal(advice.length, 1);
  assert.equal(advice[0].verdict, "local");
});

test("照片确认模板：带电 + 实木时序号连续、含铭牌和含水率；纯布艺时不含", async () => {
  const d = await sampleDesign();
  const reqs = photoRequest(d);
  assert.ok(reqs.length >= 1);
  const all = reqs.map((r) => r.text).join("\n");
  assert.ok(all.includes("铭牌"));
  assert.ok(all.includes("含水率"));
  assert.ok(all.includes("我确认后再付尾款"));
  assert.ok(all.includes("3. ") && all.includes("4. ") && all.includes("5. ") && all.includes("6. "));
  assert.ok(!all.includes("7. "));
  const d2: Design = { id: "producttest3", createdAt: 0, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [] };
  const c2 = { design: d2, zhihuCalls: 2 };
  await runTool("place_item", { item_id: "SOF-ND-3", room_id: "living" }, c2);
  const t2 = photoRequest(d2)[0].text;
  assert.ok(!t2.includes("铭牌"));
  assert.ok(!t2.includes("含水率"));
  assert.ok(t2.includes("3. ") && t2.includes("4. "));
  assert.ok(!t2.includes("5. "));
});

test("品类建议：七个品类、四语齐全、判断合法", () => {
  assert.equal(ADVISORIES.length, 7);
  assert.equal(new Set(ADVISORIES.map((a) => a.id)).size, 7);
  for (const a of ADVISORIES) {
    assert.ok(["local", "import", "either"].includes(a.verdict));
    for (const l of LANGS) {
      assert.ok(a.name[l].length > 0);
      assert.ok(a.why[l].length > 20);
      assert.ok(a.tip[l].length > 10);
    }
  }
  assert.equal(ADVISORIES.find((a) => a.id === "carpentry")!.verdict, "local");
  assert.equal(ADVISORIES.find((a) => a.id === "loose")!.verdict, "import");
});

test("订单节点标签四语齐全", () => {
  for (const s of ORDER_STAGES) for (const l of LANGS) assert.ok(STAGE_LABEL[s][l].length > 0);
});

test("整套对标（规则路径）：逐行匹配、数量解析、整套到岸增量和省钱比例", async () => {
  const { matchSet } = await import("../src/lib/home/match");
  const d = await sampleDesign();
  const cart = [
    "Mori 3-seater sofa oak legs linen 210cm S$1,899",
    "Round oak coffee table 90cm S$459",
    "Wishbone dining chair ×4 S$1,196",
  ].join("\n");
  const r = await matchSet(d, cart);
  assert.equal(r.via, "rules");
  assert.equal(r.lines.length, 3);
  assert.equal(r.matched, 3);
  const chairs = r.lines[2];
  assert.equal(chairs.qty, 4);
  assert.equal(chairs.priceLocal, 1196);
  assert.equal(chairs.match!.item.category, "dining_chair");
  assert.equal(r.localTotal, 1899 + 459 + 1196);
  assert.ok(r.landedTotal > 0 && r.landedTotal < r.localTotal, `landed ${r.landedTotal} vs local ${r.localTotal}`);
  assert.ok(r.savingPct > 0);
  // 整套增量 ≥ 单件增量之和的近似（共享运费后更便宜）：至少沙发增量合理
  assert.ok(r.lines[0].match!.addedLocal > 0);
});

test("整套对标：空文本和无法识别的行", async () => {
  const { matchSet } = await import("../src/lib/home/match");
  const d = await sampleDesign();
  const r = await matchSet(d, "delivery fee S$50\nsome random note without products");
  assert.equal(r.matched, 0);
  assert.equal(r.savingPct, 0);
});