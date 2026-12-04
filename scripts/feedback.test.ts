// 家人反馈接口测试：分享 token 鉴权、投票计数、留言、非法输入、token 轮换失效。
// 运行：npx tsx --test scripts/feedback.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import * as store from "../src/lib/home/store";
import { runTool } from "../src/lib/agent/tools";
import { POST } from "../src/app/api/share/[token]/feedback/route";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

let testCookie = "";
function ensureAuth() {
  if (!testCookie) {
    const { user } = createIsolatedJudgeUser();
    testCookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  }
}

async function setup() {
  ensureAuth();
  const { design } = await store.createHome({ name: "反馈屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" });
  const c = { design, zhihuCalls: 2 };
  await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c);
  await store.saveDesign(design);
  const token = store.shareToken(design.id);
  return { design, token };
}

const call = (token: string, body: unknown) => {
  ensureAuth();
  return POST(new Request("http://localhost/api/share/x/feedback", { method: "POST", headers: { cookie: testCookie }, body: JSON.stringify(body) }), { params: Promise.resolve({ token }) });
};

test("分享 token 投票和留言：计数累加、留言截断、返回不含方案 id", async () => {
  const { design, token } = await setup();
  const r1 = await call(token, { itemId: "SOF-JP-3", vote: "up" });
  assert.equal(r1.status, 200);
  const j1 = await r1.json();
  assert.equal(j1.feedback.up, 1);
  assert.ok(!JSON.stringify(j1).includes(design.id));
  await call(token, { itemId: "SOF-JP-3", vote: "down" });
  const r2 = await call(token, { itemId: "SOF-JP-3", comment: "沙发颜色太深了".repeat(30) });
  const j2 = await r2.json();
  assert.equal(j2.feedback.up, 1);
  assert.equal(j2.feedback.down, 1);
  assert.equal(j2.feedback.comments.length, 1);
  assert.equal(j2.feedback.comments[0].text.length, 200);
  const d = (await store.loadDesign(design.id))!;
  assert.equal(d.feedback!["SOF-JP-3"].up, 1);
});

test("非法输入：坏 token 404、未知商品 400、不在方案里的商品 410", async () => {
  const { token } = await setup();
  assert.equal((await call("bad-token", { itemId: "SOF-JP-3", vote: "up" })).status, 404);
  assert.equal((await call(token, { itemId: "NOPE", vote: "up" })).status, 400);
  assert.equal((await call(token, { itemId: "SOF-JP-3" })).status, 400);
  assert.equal((await call(token, { itemId: "BED-Q-OAK", vote: "up" })).status, 410);
});

test("重新生成分享 token 后旧链接失效", async () => {
  const { design, token } = await setup();
  store.rotateShareToken(design.id);
  assert.equal((await call(token, { itemId: "SOF-JP-3", vote: "up" })).status, 404);
});