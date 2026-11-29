// 工厂匿名评价测试：采用报价才能评、每方案每厂一条、聚合统计、匿名性。
// 运行：npx tsx --test scripts/reviews.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import * as store from "../src/lib/home/store";
import { runTool } from "../src/lib/agent/tools";
import { factoryStats, memberFactories, ReviewError, submitReview } from "../src/lib/home/factoryReviews";
import { POST } from "../src/app/api/designs/[id]/factory-review/route";
import { AUTH_COOKIE, createAuthSession, registerUser } from "../src/lib/auth";
import type { FactoryQuote } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

const FACTORY = "Shunde Mulin Furniture (sample)";
const FACTORY2 = "Lecong Home Studio (sample)";

async function setup(accepted = true, factory = FACTORY) {
  const { design } = await store.createHome({ name: "评价屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" });
  const c = { design, zhihuCalls: 2 };
  await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c);
  const q: FactoryQuote = { rfqNo: "01", factory, createdAt: Date.now(), source: "form", lines: [{ itemId: "SOF-JP-3", unitCny: 3200 }], accepted };
  design.quotes = [q];
  await store.saveDesign(design);
  return design;
}

test("采用报价后才能评价；评分、标签、留言入库并聚合", async () => {
  const d = await setup();
  await submitReview(d.id, FACTORY, 5, ["onTime", "goodPack", "onTime", "bogus"], "货期很准，包装扎实");
  const s = factoryStats(FACTORY)!;
  assert.equal(s.count, 1);
  assert.equal(s.avg, 5);
  assert.deepEqual(s.tags.map((x) => x.tag), ["onTime", "goodPack"]);
  assert.equal(s.comments[0].text, "货期很准，包装扎实");
  assert.ok(!JSON.stringify(s).includes(d.id));
});

test("未采用报价 403；重复评价 409；非法评分 400", async () => {
  const d = await setup(false);
  await assert.rejects(() => submitReview(d.id, FACTORY, 5, [], ""), (e: unknown) => e instanceof ReviewError && e.status === 403);
  const d2 = await setup();
  await submitReview(d2.id, FACTORY, 4, [], "不错");
  await assert.rejects(() => submitReview(d2.id, FACTORY, 1, [], "改主意了"), (e: unknown) => e instanceof ReviewError && e.status === 409);
  await assert.rejects(() => submitReview(d2.id, FACTORY, 6, [], ""), (e: unknown) => e instanceof ReviewError && e.status === 400);
});

test("多方案评价取平均；留言截断 200 字", async () => {
  const a = await setup(true, FACTORY2);
  const b = await setup(true, FACTORY2);
  await submitReview(a.id, FACTORY2, 5, ["fairPrice"], "好".repeat(300));
  await submitReview(b.id, FACTORY2, 3, ["onTime"], "");
  const s = factoryStats(FACTORY2)!;
  assert.equal(s.count, 2);
  assert.equal(s.avg, 4);
  assert.equal(s.comments.length, 1);
  assert.equal(s.comments[0].text.length, 200);
});

test("memberFactories：采用报价的厂 + 方案里家具的产地厂", async () => {
  const d = await setup();
  const factories = memberFactories([d, null]);
  assert.ok(factories.includes(FACTORY));
});

test("接口：未登录 401 AUTH_REQUIRED，登录后坏方案 404，正常提交 200", async () => {
  const reg = registerUser("review_owner", "pass1234", "Review Owner");
  assert.ok(reg.ok);
  const user = reg.user;
  const session = createAuthSession(user.id);
  const { design } = await store.createHome({ name: "评价屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", userId: user.id });
  const c = { design, zhihuCalls: 2 };
  await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c);
  design.quotes = [{ rfqNo: "01", factory: FACTORY, createdAt: Date.now(), source: "form", lines: [{ itemId: "SOF-JP-3", unitCny: 3200 }], accepted: true }];
  await store.saveDesign(design);

  const unauthRes = await POST(
    new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ factory: FACTORY, rating: 5 }) }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(unauthRes.status, 401);

  const call = (id: string, body: unknown) =>
    POST(
      new Request("http://localhost/x", {
        method: "POST",
        headers: { cookie: `${AUTH_COOKIE}=${session.token}` },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
    );
  assert.equal((await call("nonexistent0", { factory: FACTORY, rating: 5 })).status, 404);
  assert.equal((await call(design.id, { factory: FACTORY, rating: 5, tags: ["onTime"], comment: "准时" })).status, 200);
});