// 冷启动起步方案测试：三问 → 无 LLM 摆放、风格物料、居住结构差异、预算压入。
// 运行：npx tsx --test scripts/starter.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import * as store from "../src/lib/home/store";
import { POST } from "../src/app/api/homes/[id]/starter/route";
import { STARTER_STYLES, findStarterStyle, starterOps } from "../src/lib/home/starter";
import { computeBudget } from "../src/lib/home/budget";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

let testUserId = "";
let testCookie = "";
function ensureAuth() {
  if (!testCookie) {
    const { user } = createIsolatedJudgeUser();
    testUserId = user.id;
    testCookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  }
}

const call = (homeId: string, body: unknown) => {
  ensureAuth();
  return POST(new Request("http://localhost/x", { method: "POST", headers: { cookie: testCookie }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: homeId }) });
};

async function newHome() {
  ensureAuth();
  const { home } = await store.createHome({ name: "起步屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", userId: testUserId });
  return home.id;
}

test("五种风格定义齐全：四语、色板、物料、摆放程序", () => {
  assert.equal(STARTER_STYLES.length, 5);
  for (const s of STARTER_STYLES) {
    assert.equal(s.palette.length, 3);
    for (const l of ["en", "zh-Hans", "zh-Hant", "ja"] as const) {
      assert.ok(s.name[l] && s.blurb[l]);
    }
    assert.ok(s.living.length >= 5 && s.master.length >= 3);
  }
  assert.ok(findStarterStyle("japandi"));
  assert.equal(findStarterStyle("nope"), undefined);
});

test("居住结构：独居不摆餐桌，有孩子加儿童房", () => {
  const s = findStarterStyle("japandi")!;
  const solo = starterOps(s, "solo");
  assert.ok(!solo.some((op) => op.item.startsWith("TBL-DIN-") || op.item.startsWith("CHR-DIN-")));
  const family = starterOps(s, "family");
  assert.ok(family.some((op) => op.room === "bed2"));
  const couple = starterOps(s, "couple");
  assert.ok(!couple.some((op) => op.room === "bed2"));
  assert.ok(couple.some((op) => op.item.startsWith("TBL-DIN-")));
});

test("接口：生成起步方案，摆放大于 10 件、带风格物料", async () => {
  const homeId = await newHome();
  const r = await call(homeId, { style: "japandi", occupants: "couple", lang: "zh-Hans" });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.ok(j.placed >= 10, `placed ${j.placed}`);
  assert.equal(j.design.finishes.floor, "oak");
  assert.equal(j.design.title, "日系原木");
  assert.ok(j.budget.totalLocal > 0);
  const plans = await store.homeDesigns(homeId);
  assert.equal(plans.length, 2); // 建房时的空方案 + 起步方案
});

test("接口：预算压入（fitBudget）生效", async () => {
  const homeId = await newHome();
  const base = await (await call(homeId, { style: "modern", occupants: "couple", lang: "en" })).json();
  const target = Math.round(base.budget.totalLocal * 0.8);
  const homeId2 = await newHome();
  const r = await call(homeId2, { style: "modern", occupants: "couple", lang: "en", budget: target });
  const j = await r.json();
  assert.equal(j.fitted, true);
  assert.ok(j.budget.totalLocal <= target, `${j.budget.totalLocal} <= ${target}`);
});

test("接口：坏风格 400、没户型 400、坏房屋 404", async () => {
  const homeId = await newHome();
  assert.equal((await call(homeId, { style: "nope" })).status, 400);
  assert.equal((await call("nonexistent0", { style: "japandi" })).status, 404);
  const { home } = await store.createHome({ name: "空户型", market: "SG", lang: "en", floorplanId: null, userId: testUserId });
  assert.equal((await call(home.id, { style: "japandi" })).status, 400);
});

test("起步方案摆放全部通过摆放引擎校验（不穿墙不挡门）", async () => {
  const { validate } = await import("../src/lib/home/layout");
  const { designFloorplan } = await import("../src/lib/home/floorplan");
  const homeId = await newHome();
  const j = await (await call(homeId, { style: "classic", occupants: "family", lang: "en" })).json();
  const fp = designFloorplan(j.design);
  for (const p of j.design.placements) {
    const others = j.design.placements.filter((q: { uid: string }) => q.uid !== p.uid);
    const r = validate(fp, others, p);
    assert.ok(r.ok, p.itemId);
  }
});