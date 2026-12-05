// 隐私与租户隔离集中回归测试：
// 覆盖认证工厂端（/api/factory/*）、回价令牌（/q/[token]）、分享页（/s/[token]）、拼单（/e/[id]）、SANDBOX_MODE=1，
// 确保任何响应都不泄露方案 ID、房屋 ID、访客 SID、业主隐私或跨厂数据，且旧版无认证 /f/[token] 路由已彻底移除。
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createAuthSession, authenticateUser, createIsolatedJudgeUser } from "../src/lib/auth";
import { DEMO_FACTORY_PASS, ensureDemoFactoryAccounts } from "../src/lib/factoryAuth";
import { loadFactoryDesk } from "../src/lib/home/factoryDesk";
import { factoryName, inboxToCsv, workshopCopyText } from "../src/lib/home/factoryInbox";
import { groupRfqs } from "../src/lib/home/groupOrder";
import { validateGroupQuote } from "../src/lib/home/groupQuote";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";
import { GET as getFactoryDesk } from "../src/app/api/factory/desk/route";
import { POST as postGroupQuote } from "../src/app/api/factory/group-quotes/route";
import { GET as getCutlist } from "../src/app/api/factory/orders/[orderId]/cutlist/route";
import { GET as getGroup } from "../src/app/api/groups/[gid]/route";
import { GET as listHomesApi, POST as createHomeApi } from "../src/app/api/homes/route";
import { POST as postRfqReply } from "../src/app/api/rfq/[token]/route";
import { POST as postShareFeedback } from "../src/app/api/share/[token]/feedback/route";

const mkPlacement = (uid: string, itemId: string, roomId = "living") => ({ uid, itemId, roomId, x: 0, z: 0, rot: 0 });

function cookieFor(username: string): string {
  ensureDemoFactoryAccounts();
  const u = authenticateUser(username, DEMO_FACTORY_PASS);
  assert.ok(u, `demo account ${username} must authenticate`);
  const { token } = createAuthSession(u.id, false);
  return `kanshan_auth=${token}`;
}

test("security: legacy unauthenticated /f/[token], /api/factory/[token] & /dev/factories routes are completely removed", () => {
  const root = process.cwd();
  assert.equal(fs.existsSync(path.join(root, "src/app/f")), false, "/f/[token] route must be deleted");
  assert.equal(fs.existsSync(path.join(root, "src/app/api/factory/[token]")), false, "/api/factory/[token] must be deleted");
  assert.equal(fs.existsSync(path.join(root, "src/app/dev/factories")), false, "/dev/factories must be deleted");
});

test("security: authenticated factory portal, RFQ reply, share feedback & estate group APIs never leak designId, homeId, ownerSid or homeowner PII", async () => {
  const secretOwnerSid = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4";
  const secretHomeName = "秘密业主张先生私宅_9981_13800138000";
  const { home: h1, design: d1 } = await store.createHome({
    name: secretHomeName,
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
    ownerSid: secretOwnerSid,
  });
  const { home: h2, design: d2 } = await store.createHome({
    name: "邻居私宅_9982",
    market: "SG",
    lang: "en",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
  });
  const u1 = (await store.updateDesign(d1.id, (d) => ({
    ...d,
    placements: [mkPlacement("p1", "TBL-COF-OAK"), mkPlacement("p2", "BED-Q-OAK")],
  })))!;
  await store.updateDesign(d2.id, (d) => ({
    ...d,
    placements: [mkPlacement("p3", "TBL-COF-OAK")],
  }));

  const rfq = buildRfqs(u1)[0];
  const rfqTok = store.rfqToken(u1.id, rfq.no, snapshotRfq(rfq, "SG"));
  const shareTok = store.shareToken(u1.id);

  const g = store.createGroup("sg-tengah-a", h1.id, u1.id, "2026-12-20", "2026-11-22");
  store.joinGroup(g.id, h2.id, d2.id);
  const members = await store.groupMembers(g.id);
  const grpRfq = groupRfqs(g, members, "SG", "登加 示例 BTO 项目 A").find((r) => factoryName(r.factory) === rfq.factory)!;
  store.saveGroupQuote(
    validateGroupQuote(
      { lines: [{ itemId: "TBL-COF-OAK", baseUnitCny: 900 }], tiers: [{ minHouseholds: 2, discountPct: 5 }] },
      grpRfq,
      g.id,
      rfq.factory,
    ),
  );

  // 1. 认证工厂工作台 API + 车间核价单 + CSV 导出不得泄露任何敏感标识或业主隐私
  const bossCookie = cookieFor("foshan_boss");
  const deskApiRes = await getFactoryDesk(new Request("http://localhost/api/factory/desk", { headers: { cookie: bossCookie } }));
  assert.equal(deskApiRes.status, 200);
  const deskApiBody = await deskApiRes.text();

  const desk = await loadFactoryDesk(rfq.factory, "2026-11-22");
  const cutlistRes = await getCutlist(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/cutlist", { headers: { cookie: bossCookie } }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(cutlistRes.status, 200);
  const cutlistBody = await cutlistRes.text();

  const deskDump =
    deskApiBody +
    "\n" +
    JSON.stringify(desk) +
    "\n" +
    workshopCopyText(desk.rfqs[0]) +
    "\n" +
    inboxToCsv(desk.rfqs) +
    "\n" +
    cutlistBody;
  for (const secret of [u1.id, d2.id, h1.id, h2.id, secretOwnerSid, secretHomeName, shareTok, "13800138000"]) {
    assert.ok(!deskDump.includes(secret), `Factory desk payload leaked secret: ${secret}`);
  }

  // 2. 工厂在线回价 API 返回不泄露方案 ID / 房屋 ID / 业主隐私（需登录工厂账号）
  const replyRes = await postRfqReply(
    new Request(`http://localhost/api/rfq/${rfqTok}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 850 }] }),
    }),
    { params: Promise.resolve({ token: rfqTok }) },
  );
  assert.equal(replyRes.status, 200);
  const replyBody = await replyRes.text();
  for (const secret of [u1.id, h1.id, secretOwnerSid, secretHomeName, shareTok]) {
    assert.ok(!replyBody.includes(secret), `RFQ reply API leaked secret: ${secret}`);
  }

  // 3. 只读分享页反馈 API 不泄露方案 ID / 工厂回价 Token（需登录账号）
  const { user: fbUser } = createIsolatedJudgeUser();
  const fbCookie = `kanshan_auth=${createAuthSession(fbUser.id).token}`;
  const fbRes = await postShareFeedback(
    new Request(`http://localhost/api/share/${shareTok}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: fbCookie },
      body: JSON.stringify({ itemId: "TBL-COF-OAK", vote: "up", comment: "不错" }),
    }),
    { params: Promise.resolve({ token: shareTok }) },
  );
  assert.equal(fbRes.status, 200);
  const fbBody = await fbRes.text();
  for (const secret of [u1.id, h1.id, secretOwnerSid, rfqTok]) {
    assert.ok(!fbBody.includes(secret), `Share feedback API leaked secret: ${secret}`);
  }

  // 4. 拼单非成员查询不泄露成员方案 ID 或私人户名
  const pubGroupRes = await getGroup(new Request(`http://localhost/api/groups/${g.id}`), { params: Promise.resolve({ gid: g.id }) });
  assert.equal(pubGroupRes.status, 200);
  const pubGroupBody = await pubGroupRes.text();
  for (const secret of [u1.id, d2.id, h1.id, h2.id, secretHomeName, rfqTok]) {
    assert.ok(!pubGroupBody.includes(secret), `Public group API leaked secret: ${secret}`);
  }
});

test("security: unauthenticated factory & feedback API calls are rejected with 401 and forged tokens with auth are rejected with 404", async () => {
  const bad = "not_a_real_token_1234567890";
  const r1 = await postRfqReply(new Request(`http://localhost/api/rfq/${bad}`, { method: "POST", body: "{}" }), { params: Promise.resolve({ token: bad }) });
  assert.equal(r1.status, 401);
  const bossCookie = cookieFor("foshan_boss");
  const r1Authed = await postRfqReply(new Request(`http://localhost/api/rfq/${bad}`, { method: "POST", headers: { cookie: bossCookie }, body: "{}" }), { params: Promise.resolve({ token: bad }) });
  assert.equal(r1Authed.status, 404);
  const r2 = await postGroupQuote(new Request("http://localhost/api/factory/group-quotes", { method: "POST", body: "{}" }));
  assert.equal(r2.status, 401);
  const r3 = await postShareFeedback(new Request(`http://localhost/api/share/${bad}/feedback`, { method: "POST", body: "{}" }), { params: Promise.resolve({ token: bad }) });
  assert.equal(r3.status, 401);
  const { user: u } = createIsolatedJudgeUser();
  const uCookie = `kanshan_auth=${createAuthSession(u.id).token}`;
  const r3Authed = await postShareFeedback(new Request(`http://localhost/api/share/${bad}/feedback`, { method: "POST", headers: { cookie: uCookie }, body: "{}" }), { params: Promise.resolve({ token: bad }) });
  assert.equal(r3Authed.status, 404);
  const r4 = await getFactoryDesk(new Request("http://localhost/api/factory/desk"));
  assert.equal(r4.status, 401);
});

test("security: SANDBOX_MODE=1 strictly isolates user homes across accounts", async () => {
  const prev = process.env.SANDBOX_MODE;
  process.env.SANDBOX_MODE = "1";
  try {
    const cookieA = `kanshan_auth=${createAuthSession(createIsolatedJudgeUser().user.id).token}`;
    const cookieB = `kanshan_auth=${createAuthSession(createIsolatedJudgeUser().user.id).token}`;
    const cRes = await createHomeApi(
      new Request("http://localhost/api/homes", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieA },
        body: JSON.stringify({ name: "访客A私密房屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
      }),
    );
    assert.equal(cRes.status, 200);
    const listB = await listHomesApi(new Request("http://localhost/api/homes", { headers: { cookie: cookieB } }));
    const bodyB = await listB.text();
    assert.ok(!bodyB.includes("访客A私密房屋"), "User B must never see User A's private home");
  } finally {
    if (prev === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prev;
  }
});

test("security: legacy /quote, /r/[id], /api/reviews routes and retired assets are completely removed (unconditional 404)", () => {
  const root = process.cwd();
  for (const rel of [
    "src/app/quote",
    "src/app/r",
    "src/app/api/reviews",
    "src/lib/review.ts",
    "src/lib/store.ts",
    "src/components/LegacyQuoteClient.tsx",
    "src/components/ReviewView.tsx",
    "data/demo/sz-89",
    "public/samples/quote-sz-89.png",
    "scripts/kanshan-assets.ts",
  ]) {
    assert.equal(fs.existsSync(path.join(root, rel)), false, `${rel} must be deleted so legacy routes cleanly return 404`);
  }
  assert.deepEqual(
    fs.readdirSync(path.join(root, "public/kanshan")).sort(),
    [
      "ball.webp",
      "brand-icon-128.png",
      "brand-icon.png",
      "greet.webp",
      "idle.webp",
      "laptop.webp",
      "sleep.webp",
      "static.png",
      "sway.webp",
    ],
    "public/kanshan must only contain the 9 official Liu Kanshan & brand icon assets",
  );
});
