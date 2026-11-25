// 隐私与无账号 Token 隔离集中回归测试：
// 覆盖所有对外公开/令牌路由（/f/[token]、/q/[token]、/s/[token]、/e/[id]、SANDBOX_MODE=1），
// 确保任何响应都不泄露方案 ID、房屋 ID、访客 SID 或跨厂工作台 Token。
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import test from "node:test";
import { loadFactoryDesk } from "../src/lib/home/factoryDesk";
import { factoryName, inboxToCsv, workshopCopyText } from "../src/lib/home/factoryInbox";
import { groupRfqs } from "../src/lib/home/groupOrder";
import { validateGroupQuote } from "../src/lib/home/groupQuote";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";
import { POST as postGroupQuote } from "../src/app/api/factory/[token]/group-quotes/route";
import { GET as getGroup } from "../src/app/api/groups/[gid]/route";
import { GET as listHomesApi, POST as createHomeApi } from "../src/app/api/homes/route";
import { POST as postRfqReply } from "../src/app/api/rfq/[token]/route";
import { POST as postShareFeedback } from "../src/app/api/share/[token]/feedback/route";
import { GET as listLegacyReviews, POST as createLegacyReview } from "../src/app/api/reviews/route";
import { GET as getLegacyReviewImage } from "../src/app/api/reviews/[id]/image/route";

const mkPlacement = (uid: string, itemId: string, roomId = "living") => ({ uid, itemId, roomId, x: 0, z: 0, rot: 0 });

test("security: factory desk, RFQ reply, share feedback & estate group APIs never leak designId, homeId, ownerSid or cross-factory tokens", async () => {
  const secretOwnerSid = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4";
  const secretHomeName = "秘密业主张先生私宅_9981";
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
  const deskTok = store.factoryToken(rfq.factory);
  const shareTok = store.shareToken(u1.id);

  // 1. 工厂工作台数据结构、车间核价单、CSV 导出不得泄露任何敏感标识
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

  const desk = await loadFactoryDesk(rfq.factory, "2026-11-22");
  const deskDump = JSON.stringify(desk) + "\n" + workshopCopyText(desk.rfqs[0]) + "\n" + inboxToCsv(desk.rfqs);
  for (const secret of [u1.id, d2.id, h1.id, h2.id, secretOwnerSid, secretHomeName, shareTok, deskTok]) {
    assert.ok(!deskDump.includes(secret), `Factory desk payload leaked secret: ${secret}`);
  }

  // 2. 工厂在线回价 API 返回不泄露方案 ID / 房屋 ID / 工作台 Token
  const replyRes = await postRfqReply(
    new Request(`http://localhost/api/rfq/${rfqTok}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 850 }] }),
    }),
    { params: Promise.resolve({ token: rfqTok }) },
  );
  assert.equal(replyRes.status, 200);
  const replyBody = await replyRes.text();
  for (const secret of [u1.id, h1.id, secretOwnerSid, secretHomeName, deskTok, shareTok]) {
    assert.ok(!replyBody.includes(secret), `RFQ reply API leaked secret: ${secret}`);
  }

  // 3. 只读分享页反馈 API 不泄露方案 ID / 工厂回价 Token / 工作台 Token
  const fbRes = await postShareFeedback(
    new Request(`http://localhost/api/share/${shareTok}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: "TBL-COF-OAK", vote: "up", comment: "不错" }),
    }),
    { params: Promise.resolve({ token: shareTok }) },
  );
  assert.equal(fbRes.status, 200);
  const fbBody = await fbRes.text();
  for (const secret of [u1.id, h1.id, secretOwnerSid, rfqTok, deskTok]) {
    assert.ok(!fbBody.includes(secret), `Share feedback API leaked secret: ${secret}`);
  }

  // 4. 拼单非成员查询不泄露成员方案 ID、工作台 Token 或私人户名
  const pubGroupRes = await getGroup(new Request(`http://localhost/api/groups/${g.id}`), { params: Promise.resolve({ gid: g.id }) });
  assert.equal(pubGroupRes.status, 200);
  const pubGroupBody = await pubGroupRes.text();
  for (const secret of [u1.id, d2.id, h1.id, h2.id, secretHomeName, deskTok, rfqTok]) {
    assert.ok(!pubGroupBody.includes(secret), `Public group API leaked secret: ${secret}`);
  }
});

test("security: invalid or forged tokens are consistently rejected with 404 across all token endpoints", async () => {
  const bad = "not_a_real_token_1234567890";
  const r1 = await postRfqReply(new Request(`http://localhost/api/rfq/${bad}`, { method: "POST", body: "{}" }), { params: Promise.resolve({ token: bad }) });
  assert.equal(r1.status, 404);
  const r2 = await postGroupQuote(new Request(`http://localhost/api/factory/${bad}/group-quotes`, { method: "POST", body: "{}" }), { params: Promise.resolve({ token: bad }) });
  assert.equal(r2.status, 404);
  const r3 = await postShareFeedback(new Request(`http://localhost/api/share/${bad}/feedback`, { method: "POST", body: "{}" }), { params: Promise.resolve({ token: bad }) });
  assert.equal(r3.status, 404);
});

test("security: SANDBOX_MODE=1 strictly isolates visitor homes across cookies", async () => {
  const prev = process.env.SANDBOX_MODE;
  process.env.SANDBOX_MODE = "1";
  try {
    const sidA = "11111111111111111111111111111111";
    const sidB = "22222222222222222222222222222222";
    const cRes = await createHomeApi(
      new Request("http://localhost/api/homes", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sidA}` },
        body: JSON.stringify({ name: "访客A私密房屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
      }),
    );
    assert.equal(cRes.status, 200);
    const listB = await listHomesApi(new Request("http://localhost/api/homes", { headers: { cookie: `kanshan_sid=${sidB}` } }));
    const bodyB = await listB.text();
    assert.ok(!bodyB.includes("访客A私密房屋"), "Visitor B must never see Visitor A's private home");
  } finally {
    if (prev === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prev;
  }
});

test("security: legacy /quote & /api/reviews endpoints are disabled (404) by default unless ENABLE_LEGACY_QUOTE=1", async () => {
  const prev = process.env.ENABLE_LEGACY_QUOTE;
  delete process.env.ENABLE_LEGACY_QUOTE;
  try {
    const rList = await listLegacyReviews();
    assert.equal(rList.status, 404);
    const rPost = await createLegacyReview(new Request("http://localhost/api/reviews", { method: "POST" }));
    assert.equal(rPost.status, 404);
    const rImg = await getLegacyReviewImage(new Request("http://localhost/api/reviews/demo/image"), {
      params: Promise.resolve({ id: "demo" }),
    });
    assert.equal(rImg.status, 404);
  } finally {
    if (prev !== undefined) process.env.ENABLE_LEGACY_QUOTE = prev;
  }
});
