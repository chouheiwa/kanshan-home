// S3 Workstream B 综合回归测试（P0-2, P0-5, P0-7, P1-5, P1-8）：
// 1. POST /api/auth/judge-session：一键生成隔离评委账号、独立克隆示范屋与专属工厂排产单（ord_judge_*），多评委零碰撞；
// 2. 演示工厂防篡改保护（403）+ ensureDemoFactoryAccounts 自动自愈停用账号 + POST /api/factory/orders/[orderId]/reset-demo；
// 3. /api/factory/ai 独立用户+IP 限流（LIMITS.factoryAi 30/10m），用户 A 触限绝不锁死用户 B；
// 4. 真实 RFQ / 拼单转排产单持久化 design_id、factory-progress 零虚假 16/86.5% 回退且严禁向非成员泄露同楼盘拼单；
// 5. 知乎 OAuth HMAC-SHA256 防篡改 state 签名 + 全部异常路径 302 优雅跳转 /login?zhihu_oauth=error&reason=...；
// 6. 沙盒模式双桶限流（sid + IP，轮换 Cookie 无法绕过）+ 最右端 XFF 提取 + next.config.ts 安全响应头。
process.env.KANSHAN_DB = ":memory:";
delete process.env.LLM_API_KEY;
delete process.env.DEEPSEEK_API_KEY;

import assert from "node:assert/strict";
import test from "node:test";
import nextConfig from "../next.config";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { db } from "../src/lib/db";
import {
  DEMO_FACTORY_PASS,
  DEMO_FACTORY_PROTECTED_ERROR,
  ensureDemoFactoryAccounts,
  isProtectedDemoFactory,
} from "../src/lib/factoryAuth";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";
import { clientIp, clientKey, hit, LIMITS, limited } from "../src/lib/rateLimit";
import {
  decodeZhihuStateCookie,
  encodeZhihuStateCookie,
  handleZhihuCallback,
  handleZhihuStart,
  ZHIHU_STATE_COOKIE,
} from "../src/lib/zhihuOAuth";

import { POST as judgeSessionPOST } from "../src/app/api/auth/judge-session/route";
import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { GET as homeGET, PATCH as homePATCH } from "../src/app/api/homes/[id]/route";
import { GET as factoryProgressGET } from "../src/app/api/designs/[id]/factory-progress/route";
import { POST as factoryAiPOST } from "../src/app/api/factory/ai/route";
import { GET as membersGET, POST as membersPOST } from "../src/app/api/factory/members/route";
import { PATCH as memberPATCH, DELETE as memberDELETE } from "../src/app/api/factory/members/[memberId]/route";
import { PATCH as profilePATCH } from "../src/app/api/factory/profile/route";
import { POST as factoryOrdersPOST } from "../src/app/api/factory/orders/route";
import { POST as orderStagePOST } from "../src/app/api/factory/orders/[orderId]/stage/route";
import { POST as orderResetDemoPOST } from "../src/app/api/factory/orders/[orderId]/reset-demo/route";
import { POST as factoryRegisterPOST } from "../src/app/api/factory/auth/register/route";

const mkPlacement = (uid: string, itemId: string, roomId = "living") => ({
  uid,
  itemId,
  roomId,
  x: 0,
  z: 0,
  rot: 0,
});

async function signInCookie(username: string, password = DEMO_FACTORY_PASS, ip = "198.51.100.1"): Promise<string> {
  const res = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ username, password }),
    }),
  );
  assert.equal(res.status, 200, `login failed for ${username}`);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

test("P0-2: POST /api/auth/judge-session (E2E flag) creates isolated users with distinct cloned SG Tengah homes & per-judge factory orders", async () => {
  const prevSandbox = process.env.SANDBOX_MODE;
  const prevE2eJudge = process.env.ALLOW_E2E_JUDGE_SESSION;
  process.env.SANDBOX_MODE = "1";
  process.env.ALLOW_E2E_JUDGE_SESSION = "1";
  try {
    // Seed an official SG Tengah demo home to verify cloning behavior
    const seededDemo = await store.createHome({
      name: "示范 · 登加 BTO 四房式（日系原木）",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId: "sg-tengah-a",
      isDemo: true,
      initialPlacements: [mkPlacement("demo_p1", "SOF-JP-3"), mkPlacement("demo_p2", "BED-Q-OAK")],
    });

    const resA = await judgeSessionPOST(
      new Request("http://localhost/api/auth/judge-session", {
        method: "POST",
        headers: { "x-forwarded-for": "203.0.113.11" },
      }),
    );
    assert.equal(resA.status, 201);
    const cookieA = (resA.headers.get("set-cookie") ?? "").split(";")[0];
    assert.ok(cookieA.startsWith("kanshan_auth="), "judge-session must issue HttpOnly kanshan_auth cookie");
    assert.match(resA.headers.get("set-cookie") ?? "", /HttpOnly/i);
    const judgeA = (await resA.json()) as {
      ok: boolean;
      user: { id: string; username: string };
      homeId: string;
      designId: string;
      orderId: string;
    };

    const resB = await judgeSessionPOST(
      new Request("http://localhost/api/auth/judge-session", {
        method: "POST",
        headers: { "x-forwarded-for": "203.0.113.12" },
      }),
    );
    assert.equal(resB.status, 201);
    const cookieB = (resB.headers.get("set-cookie") ?? "").split(";")[0];
    const judgeB = (await resB.json()) as typeof judgeA;

    assert.equal(judgeA.ok, true);
    assert.equal(judgeB.ok, true);
    assert.match(judgeA.user.username, /^judge_[a-f0-9]{8}$/);
    assert.match(judgeB.user.username, /^judge_[a-f0-9]{8}$/);
    assert.notEqual(judgeA.user.id, judgeB.user.id);
    assert.notEqual(judgeA.homeId, judgeB.homeId);
    assert.notEqual(judgeA.designId, judgeB.designId);
    assert.notEqual(judgeA.orderId, judgeB.orderId);
    assert.notEqual(judgeA.homeId, seededDemo.home.id);
    assert.match(judgeA.orderId, /^ord_judge_[a-f0-9]{8}$/);
    assert.match(judgeB.orderId, /^ord_judge_[a-f0-9]{8}$/);

    // Judge A can read & edit own home; Judge B receives 404 when accessing Judge A's home
    const aReadOwn = await homeGET(
      new Request(`http://localhost/api/homes/${judgeA.homeId}`, { headers: { cookie: cookieA } }),
      { params: Promise.resolve({ id: judgeA.homeId }) },
    );
    assert.equal(aReadOwn.status, 200);

    const bReadA = await homeGET(
      new Request(`http://localhost/api/homes/${judgeA.homeId}`, { headers: { cookie: cookieB } }),
      { params: Promise.resolve({ id: judgeA.homeId }) },
    );
    assert.equal(bReadA.status, 404, "Judge B must be isolated from Judge A's home");

    const bPatchA = await homePATCH(
      new Request(`http://localhost/api/homes/${judgeA.homeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: cookieB },
        body: JSON.stringify({ name: "Cross-judge tamper" }),
      }),
      { params: Promise.resolve({ id: judgeA.homeId }) },
    );
    assert.equal(bPatchA.status, 404);

    // Advancing Judge A's dedicated factory order updates ONLY Judge A's factory-progress, leaving Judge B at cutting
    const prodCookie = await signInCookie("foshan_prod", DEMO_FACTORY_PASS, "203.0.113.13");
    const advRes = await orderStagePOST(
      new Request(`http://localhost/api/factory/orders/${judgeA.orderId}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: prodCookie },
        body: JSON.stringify({ stage: "edge_banding", note: "Judge A 专属推进" }),
      }),
      { params: Promise.resolve({ orderId: judgeA.orderId }) },
    );
    assert.equal(advRes.status, 200);

    const progA = await (
      await factoryProgressGET(
        new Request(`http://localhost/api/designs/${judgeA.designId}/factory-progress`, { headers: { cookie: cookieA } }),
        { params: Promise.resolve({ id: judgeA.designId }) },
      )
    ).json();
    const progB = await (
      await factoryProgressGET(
        new Request(`http://localhost/api/designs/${judgeB.designId}/factory-progress`, { headers: { cookie: cookieB } }),
        { params: Promise.resolve({ id: judgeB.designId }) },
      )
    ).json();

    assert.equal(progA.orders[0].orderId, judgeA.orderId);
    assert.equal(progA.orders[0].stage, "edge_banding");
    assert.equal(progB.orders[0].orderId, judgeB.orderId);
    assert.equal(progB.orders[0].stage, "cutting");
  } finally {
    if (prevSandbox === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prevSandbox;
    if (prevE2eJudge === undefined) delete process.env.ALLOW_E2E_JUDGE_SESSION;
    else process.env.ALLOW_E2E_JUDGE_SESSION = prevE2eJudge;
  }
});

test("P0-2: Protected demo factories reject member/profile mutations with 403, self-heal disabled accounts, and reset-demo resets to cutting", async () => {
  ensureDemoFactoryAccounts();
  assert.equal(isProtectedDemoFactory("fac_foshan_muyu"), true);
  assert.equal(isProtectedDemoFactory("fac_shunde_jiangxin"), true);
  assert.equal(isProtectedDemoFactory("fac_foshan_yajie"), true);
  assert.equal(isProtectedDemoFactory("fac_custom_9999"), false);

  // Verify ensureDemoFactoryAccounts self-heals a disabled seeded account
  db().prepare("UPDATE factory_members SET status = 'disabled' WHERE id = 'fm_fac_foshan_muyu_foshan_prod'").run();
  ensureDemoFactoryAccounts();
  const healedRow = db()
    .prepare("SELECT status FROM factory_members WHERE id = 'fm_fac_foshan_muyu_foshan_prod'")
    .get() as { status?: string };
  assert.equal(healedRow?.status, "active", "ensureDemoFactoryAccounts must restore active status on seeded accounts");

  const bossCookie = await signInCookie("foshan_boss", DEMO_FACTORY_PASS, "203.0.113.21");
  const listJson = await (
    await membersGET(new Request("http://localhost/api/factory/members", { headers: { cookie: bossCookie } }))
  ).json();
  const prodMember = listJson.members.find((m: { username: string }) => m.username === "foshan_prod");
  assert.ok(prodMember);

  // Add / disable / role-change / delete / profile rename all blocked with 403 + exact Chinese message
  const addRes = await membersPOST(
    new Request("http://localhost/api/factory/members", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ username: "rogue_member_01", role: "estimator", password: "Password2026!" }),
    }),
  );
  assert.equal(addRes.status, 403);
  assert.equal((await addRes.json()).error, DEMO_FACTORY_PROTECTED_ERROR);

  const disableRes = await memberPATCH(
    new Request(`http://localhost/api/factory/members/${prodMember.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ status: "disabled" }),
    }),
    { params: Promise.resolve({ memberId: prodMember.id }) },
  );
  assert.equal(disableRes.status, 403);
  assert.equal((await disableRes.json()).error, DEMO_FACTORY_PROTECTED_ERROR);

  const roleRes = await memberPATCH(
    new Request(`http://localhost/api/factory/members/${prodMember.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ role: "owner" }),
    }),
    { params: Promise.resolve({ memberId: prodMember.id }) },
  );
  assert.equal(roleRes.status, 403);

  const delRes = await memberDELETE(
    new Request(`http://localhost/api/factory/members/${prodMember.id}`, {
      method: "DELETE",
      headers: { cookie: bossCookie },
    }),
    { params: Promise.resolve({ memberId: prodMember.id }) },
  );
  assert.equal(delRes.status, 403);

  const renameRes = await profilePATCH(
    new Request("http://localhost/api/factory/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ name: "被恶意改名工厂" }),
    }),
  );
  assert.equal(renameRes.status, 403);
  assert.equal((await renameRes.json()).error, DEMO_FACTORY_PROTECTED_ERROR);

  // Advance ord_muyu_sg_01 & ord_muyu_cn_04 to shipped, then reset-demo brings them cleanly back to cutting
  for (const oid of ["ord_muyu_sg_01", "ord_muyu_cn_04"]) {
    const toShipped = await orderStagePOST(
      new Request(`http://localhost/api/factory/orders/${oid}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: bossCookie },
        body: JSON.stringify({ stage: "shipped", note: "推进至终态测试重置" }),
      }),
      { params: Promise.resolve({ orderId: oid }) },
    );
    assert.equal(toShipped.status, 200);
    assert.equal((await toShipped.json()).order.stage, "shipped");

    const resetRes = await orderResetDemoPOST(
      new Request(`http://localhost/api/factory/orders/${oid}/reset-demo`, {
        method: "POST",
        headers: { cookie: bossCookie },
      }),
      { params: Promise.resolve({ orderId: oid }) },
    );
    assert.equal(resetRes.status, 200);
    const resetJson = await resetRes.json();
    assert.equal(resetJson.ok, true);
    assert.equal(resetJson.order.stage, "cutting");
  }

  // Cross-tenant reset returns 404
  const crossReset = await orderResetDemoPOST(
    new Request("http://localhost/api/factory/orders/ord_jiangxin_au_01/reset-demo", {
      method: "POST",
      headers: { cookie: bossCookie },
    }),
    { params: Promise.resolve({ orderId: "ord_jiangxin_au_01" }) },
  );
  assert.equal(crossReset.status, 404);
});

test("P0-2: /api/factory/ai rate limit keys on user.id + client IP (LIMITS.factoryAi 30/10m) so User A never blocks User B", async () => {
  assert.equal(LIMITS.factoryAi.limit, 30);
  assert.equal(LIMITS.factoryAi.windowMs, 10 * 60_000);

  ensureDemoFactoryAccounts();
  const prevRateLimit = process.env.RATE_LIMIT;
  delete process.env.RATE_LIMIT;
  try {
    const userACookie = await signInCookie("foshan_boss", DEMO_FACTORY_PASS, "203.0.113.50");
    const userBCookie = await signInCookie("foshan_quote", DEMO_FACTORY_PASS, "203.0.113.51");
    const sharedVenueIp = "198.51.100.77";

    // User A makes 30 calls -> all 200, 31st call -> 429
    for (let i = 0; i < 30; i++) {
      const r = await factoryAiPOST(
        new Request("http://localhost/api/factory/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: userACookie, "x-forwarded-for": sharedVenueIp },
          body: JSON.stringify({ tool: "audit_overseas_order", orderId: "ord_muyu_sg_01" }),
        }),
      );
      assert.equal(r.status, 200, `User A call #${i + 1} should succeed`);
    }

    const userABlocked = await factoryAiPOST(
      new Request("http://localhost/api/factory/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: userACookie, "x-forwarded-for": sharedVenueIp },
        body: JSON.stringify({ tool: "audit_overseas_order", orderId: "ord_muyu_sg_01" }),
      }),
    );
    assert.equal(userABlocked.status, 429, "User A must hit 429 on 31st call");

    // User B on the SAME factory and SAME venue IP must NOT be blocked!
    const userBAllowed = await factoryAiPOST(
      new Request("http://localhost/api/factory/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: userBCookie, "x-forwarded-for": sharedVenueIp },
        body: JSON.stringify({ tool: "audit_overseas_order", orderId: "ord_muyu_sg_01" }),
      }),
    );
    assert.equal(userBAllowed.status, 200, "User B must NOT be blocked when User A hits factoryAi limit");
  } finally {
    if (prevRateLimit !== undefined) process.env.RATE_LIMIT = prevRateLimit;
  }
});

test("P0-7: Real RFQ -> order persists real design_id; factory-progress removes fake 16/86.5% cutlist and blocks estate non-member leak", async () => {
  ensureDemoFactoryAccounts();
  const prevRateLimit = process.env.RATE_LIMIT;
  process.env.RATE_LIMIT = "0";
  try {
    const bossCookie = await signInCookie("foshan_boss");

    // 1. Create a brand-new home + real RFQ -> convert via POST /api/factory/orders -> check DB design_id & bilateral progress
    const { user: ownerU } = createIsolatedJudgeUser();
    const ownerCookie = `${AUTH_COOKIE}=${createAuthSession(ownerU.id).token}`;
    const ownerHome = await store.createHome({
      name: "真实闭环测试屋",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId: "sg-tengah-a",
      userId: ownerU.id,
    });
    const dOwner = (await store.updateDesign(ownerHome.design.id, (d) => ({
      ...d,
      placements: [mkPlacement("p_real_1", "TBL-COF-OAK"), mkPlacement("p_real_2", "BED-Q-OAK")],
    })))!;
    const rfq = buildRfqs(dOwner).find((r) => r.factory === "Shunde Mulin Furniture")!;
    store.rfqToken(dOwner.id, rfq.no, snapshotRfq(rfq, "SG"));

    const convertRes = await factoryOrdersPOST(
      new Request("http://localhost/api/factory/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: bossCookie },
        body: JSON.stringify({ sourceType: "rfq", rfqNo: rfq.no }),
      }),
    );
    assert.equal(convertRes.status, 201);
    const convertJson = await convertRes.json();
    assert.equal("designId" in convertJson.order, false, "factory API response must never expose designId");

    const dbRow = db()
      .prepare("SELECT design_id FROM factory_orders WHERE id = ?")
      .get(convertJson.order.id) as { design_id?: string | null };
    assert.equal(dbRow?.design_id, dOwner.id, "POST /api/factory/orders must persist real design_id from rfq_tokens");

    // Advance stage and verify owner factory-progress sees it live!
    const advRes = await orderStagePOST(
      new Request(`http://localhost/api/factory/orders/${convertJson.order.id}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: bossCookie },
        body: JSON.stringify({ stage: "cutting", note: "真实闭环开料中" }),
      }),
      { params: Promise.resolve({ orderId: convertJson.order.id }) },
    );
    assert.equal(advRes.status, 200);

    const liveProg = await (
      await factoryProgressGET(
        new Request(`http://localhost/api/designs/${dOwner.id}/factory-progress`, { headers: { cookie: ownerCookie } }),
        { params: Promise.resolve({ id: dOwner.id }) },
      )
    ).json();
    assert.equal(liveProg.orders.length, 1);
    assert.equal(liveProg.orders[0].orderId, convertJson.order.id);
    assert.equal(liveProg.orders[0].stage, "cutting");

    // 2. When cutlist_summary is NULL or missing real numbers, factory-progress returns null (NEVER fake 16 / 86.5%)
    db().prepare("UPDATE factory_orders SET cutlist_summary = NULL WHERE id = ?").run(convertJson.order.id);
    const nullCutlistProg = await (
      await factoryProgressGET(
        new Request(`http://localhost/api/designs/${dOwner.id}/factory-progress`, { headers: { cookie: ownerCookie } }),
        { params: Promise.resolve({ id: dOwner.id }) },
      )
    ).json();
    assert.equal(nullCutlistProg.orders[0].cutlistSummary, null, "missing cutlist must return null, never fabricated 16/86.5%");

    // 3. Privacy fix: Non-member home in the SAME estateId must NOT receive another group's factory order!
    const { user: memU1 } = createIsolatedJudgeUser();
    const memCookie1 = `${AUTH_COOKIE}=${createAuthSession(memU1.id).token}`;
    const { user: memU2 } = createIsolatedJudgeUser();
    const { user: nonMemU } = createIsolatedJudgeUser();
    const nonMemCookie = `${AUTH_COOKIE}=${createAuthSession(nonMemU.id).token}`;
    const memberHome = await store.createHome({
      name: "同盘参团业主A",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId: "sg-punggol-b",
      userId: memU1.id,
    });
    const memberHome2 = await store.createHome({
      name: "同盘参团业主B",
      market: "SG",
      lang: "en",
      floorplanId: "sg-hdb-4rm",
      estateId: "sg-punggol-b",
      userId: memU2.id,
    });
    const nonMemberHome = await store.createHome({
      name: "同盘未参团邻居",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId: "sg-punggol-b",
      userId: nonMemU.id,
    });
    const dMember = (await store.updateDesign(memberHome.design.id, (d) => ({
      ...d,
      placements: [mkPlacement("pm1", "TBL-COF-OAK")],
    })))!;
    await store.updateDesign(memberHome2.design.id, (d) => ({
      ...d,
      placements: [mkPlacement("pm2", "TBL-COF-OAK")],
    }));
    const grp = store.createGroup("sg-punggol-b", memberHome.home.id, dMember.id, "2027-08-01", "2026-11-27");
    store.joinGroup(grp.id, memberHome2.home.id, memberHome2.design.id);

    const grpConvert = await factoryOrdersPOST(
      new Request("http://localhost/api/factory/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: bossCookie },
        body: JSON.stringify({ sourceType: "group", groupId: grp.id }),
      }),
    );
    assert.equal(grpConvert.status, 201);
    const grpOrder = (await grpConvert.json()).order;
    const grpDbRow = db()
      .prepare("SELECT design_id FROM factory_orders WHERE id = ?")
      .get(grpOrder.id) as { design_id?: string | null };
    assert.equal(grpDbRow?.design_id, dMember.id, "group order conversion must also persist creator design_id");

    // Member sees the group order
    const memberProg = await (
      await factoryProgressGET(
        new Request(`http://localhost/api/designs/${dMember.id}/factory-progress`, { headers: { cookie: memCookie1 } }),
        { params: Promise.resolve({ id: dMember.id }) },
      )
    ).json();
    assert.equal(memberProg.orders.length, 1);

    // Non-member in the SAME estateId MUST see empty orders[] (zero privacy leak!)
    const nonMemberProg = await (
      await factoryProgressGET(
        new Request(`http://localhost/api/designs/${nonMemberHome.design.id}/factory-progress`, { headers: { cookie: nonMemCookie } }),
        { params: Promise.resolve({ id: nonMemberHome.design.id }) },
      )
    ).json();
    assert.deepEqual(nonMemberProg.orders, [], "non-member in same estate must NOT see estate group orders");
  } finally {
    if (prevRateLimit === undefined) delete process.env.RATE_LIMIT;
    else process.env.RATE_LIMIT = prevRateLimit;
  }
});

test("P0-5: Zhihu OAuth state uses real HMAC-SHA256, rejects tampered payloads, and redirects all callback failures cleanly", async () => {
  const env = {
    ZHIHU_OAUTH_APP_ID: "zhihu_app_hmac_test",
    ZHIHU_OAUTH_APP_SECRET: "hmac_secret_key_alpha_2026",
    ZHIHU_OAUTH_REDIRECT_URI: "https://kanshan.example.com/api/auth/zhihu/callback",
    ZHIHU_OAUTH_AUTHORIZE_URL: "https://www.zhihu.com/oauth/authorize",
    ZHIHU_OAUTH_TOKEN_URL: "https://www.zhihu.com/oauth/token",
    ZHIHU_OAUTH_USERINFO_URL: "https://www.zhihu.com/api/v4/me",
  };

  // 1. Default env-omitted encode/decode works cleanly with HMAC-SHA256 format (payload.signature)
  const stateDefault = "1234567890abcdef1234567890abcdef";
  const defaultSigned = encodeZhihuStateCookie(stateDefault, "/h/test");
  assert.equal(defaultSigned.split(".").length, 2, "state cookie must be payload.hmacSignature");
  const decodedDefault = decodeZhihuStateCookie(defaultSigned);
  assert.equal(decodedDefault?.state, stateDefault);
  assert.equal(decodedDefault?.next, "/h/test");

  // 2. Rejects unsigned raw base64, tampered payload, tampered signature, and wrong secret
  const unsigned = Buffer.from(JSON.stringify({ state: stateDefault, next: "/", exp: Date.now() + 60_000 })).toString("base64url");
  assert.equal(decodeZhihuStateCookie(unsigned), null, "unsigned state payload must be rejected");

  const signedWithEnv = encodeZhihuStateCookie(stateDefault, "/h/home-1", Date.now(), env);
  const [pB64, sB64] = signedWithEnv.split(".");
  const tamperedPayload = Buffer.from(
    JSON.stringify({ state: stateDefault, next: "/evil", exp: Date.now() + 60_000 }),
  ).toString("base64url");
  assert.equal(decodeZhihuStateCookie(`${tamperedPayload}.${sB64}`, Date.now(), env), null, "tampered payload must fail HMAC");
  assert.equal(decodeZhihuStateCookie(`${pB64}.${sB64.slice(0, -2)}AA`, Date.now(), env), null, "tampered signature must fail HMAC");
  assert.equal(
    decodeZhihuStateCookie(signedWithEnv, Date.now(), { ...env, ZHIHU_OAUTH_APP_SECRET: "different_secret" }),
    null,
    "different secret must fail HMAC",
  );

  // 3. Callback errors redirect 302 to /login?zhihu_oauth=error&reason=<safe_code> and clear state cookie
  const startRes = handleZhihuStart(
    new Request("https://kanshan.example.com/api/auth/zhihu/start?next=%2Fh%2Fdemo"),
    env,
  );
  const stateParam = new URL(startRes.headers.get("location")!).searchParams.get("state")!;
  const stateCookiePair = (startRes.headers.get("set-cookie") ?? "").split(";")[0];

  // 3a. Invalid/tampered state cookie
  const badStateRes = await handleZhihuCallback(
    new Request(`https://kanshan.example.com/api/auth/zhihu/callback?code=abc&state=${stateParam}`, {
      headers: { cookie: `${ZHIHU_STATE_COOKIE}=${tamperedPayload}.${sB64}` },
    }),
    fetch,
    env,
  );
  assert.equal(badStateRes.status, 302);
  assert.equal(badStateRes.headers.get("location"), "/login?zhihu_oauth=error&reason=invalid_state");
  assert.match(badStateRes.headers.get("set-cookie") ?? "", /Max-Age=0/);

  // 3b. Missing code
  const noCodeRes = await handleZhihuCallback(
    new Request(`https://kanshan.example.com/api/auth/zhihu/callback?state=${stateParam}`, {
      headers: { cookie: stateCookiePair },
    }),
    fetch,
    env,
  );
  assert.equal(noCodeRes.status, 302);
  assert.equal(noCodeRes.headers.get("location"), "/login?zhihu_oauth=error&reason=missing_code");

  // 3c. Unverified / non-real-name Zhihu account -> reason=account_unverified
  const unverifiedRes = await handleZhihuCallback(
    new Request(`https://kanshan.example.com/api/auth/zhihu/callback?code=c1&state=${stateParam}`, {
      headers: { cookie: stateCookiePair },
    }),
    async (input) => {
      const url = String(input);
      if (url === env.ZHIHU_OAUTH_TOKEN_URL) {
        return new Response(JSON.stringify({ access_token: "tok_unverified" }), { status: 200 });
      }
      return new Response(JSON.stringify({ id: "u_unver", name: "未实名号", is_realname: false }), { status: 200 });
    },
    env,
  );
  assert.equal(unverifiedRes.status, 302);
  assert.equal(unverifiedRes.headers.get("location"), "/login?zhihu_oauth=error&reason=account_unverified");

  // 3d. Upstream 502 error -> redirects cleanly instead of raw 502 JSON
  const upstreamErrRes = await handleZhihuCallback(
    new Request(`https://kanshan.example.com/api/auth/zhihu/callback?code=c2&state=${stateParam}`, {
      headers: { cookie: stateCookiePair },
    }),
    async () => new Response("bad gateway", { status: 502 }),
    env,
  );
  assert.equal(upstreamErrRes.status, 302);
  assert.equal(upstreamErrRes.headers.get("location"), "/login?zhihu_oauth=error&reason=token_exchange_failed");
});

test("P1-5 & P1-8: Rightmost XFF extraction, sandbox dual sid+IP rate limit resists cookie rotation, and next.config.ts security headers", async () => {
  // 1. Rightmost non-empty XFF IP extraction
  assert.equal(
    clientIp(new Request("http://x", { headers: { "x-forwarded-for": "9.9.9.9, 1.2.3.4, 198.51.100.22, " } })),
    "198.51.100.22",
  );
  assert.equal(
    clientIp(new Request("http://x", { headers: { "x-real-ip": "203.0.113.9", "x-forwarded-for": "9.9.9.9, 1.2.3.4" } })),
    "203.0.113.9",
  );

  // 2. Sandbox mode enforces BOTH sid bucket AND IP bucket (rotating kanshan_sid cannot bypass!)
  const prevSandbox = process.env.SANDBOX_MODE;
  const prevRateLimit = process.env.RATE_LIMIT;
  process.env.SANDBOX_MODE = "1";
  delete process.env.RATE_LIMIT;
  try {
    const customLimit = { name: "sandbox-rot-test", limit: 2, windowMs: 60_000 };
    const attackerIp = "198.51.100.200";
    const sids = [
      "11111111111111111111111111111111",
      "22222222222222222222222222222222",
      "33333333333333333333333333333333",
      "44444444444444444444444444444444",
      "55555555555555555555555555555555",
    ];
    let blockedAt = -1;
    for (let i = 0; i < sids.length; i++) {
      const req = new Request("http://localhost/api/homes", {
        headers: { cookie: `kanshan_sid=${sids[i]}`, "x-forwarded-for": attackerIp },
      });
      const key = clientKey(req);
      assert.ok(key.startsWith(`sid:${sids[i]}|ip:${attackerIp}`));
      const res = limited([customLimit, key]);
      if (res) {
        assert.equal(res.status, 429);
        blockedAt = i;
        break;
      }
    }
    assert.ok(blockedAt > 0, "rotating kanshan_sid from the same IP must trip the IP bucket and return 429");

    // Same sid across different IPs still trips the sid bucket!
    const sidLimit = { name: "sandbox-sid-test", limit: 2, windowMs: 60_000 };
    const fixedSid = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    assert.equal(hit(sidLimit, `sid:${fixedSid}|ip:198.51.100.201`), 0);
    assert.equal(hit(sidLimit, `sid:${fixedSid}|ip:198.51.100.202`), 0);
    assert.ok(hit(sidLimit, `sid:${fixedSid}|ip:198.51.100.203`) > 0, "same sid across IPs must trip sid bucket");
  } finally {
    if (prevSandbox === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prevSandbox;
    if (prevRateLimit !== undefined) process.env.RATE_LIMIT = prevRateLimit;
  }

  // 3. next.config.ts security headers
  assert.ok(typeof nextConfig.headers === "function");
  const headerRules = await nextConfig.headers!();
  const rootRule = headerRules.find((r) => r.source === "/:path*");
  assert.ok(rootRule, "next.config.ts must define security headers for /:path*");
  const map = new Map(rootRule.headers.map((h) => [h.key, h.value]));
  assert.equal(map.get("X-Content-Type-Options"), "nosniff");
  assert.equal(map.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(map.get("X-Frame-Options"), "SAMEORIGIN");
  assert.equal(map.get("Permissions-Policy"), "camera=(), microphone=(), geolocation=()");
});

// Sanity check that custom factory registration still works cleanly when rate limit is enabled
test("Sanity: custom non-demo factory still supports full member/profile management", async () => {
  const prevRateLimit = process.env.RATE_LIMIT;
  process.env.RATE_LIMIT = "0";
  try {
    const reg = await factoryRegisterPOST(
      new Request("http://localhost/api/factory/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          factoryName: "佛山顺德·独立测试厂",
          city: "佛山顺德",
          username: "s3_custom_owner",
          password: "Password2026!",
        }),
      }),
    );
    assert.equal(reg.status, 201);
    const cookie = (reg.headers.get("set-cookie") ?? "").split(";")[0];
    const p = await profilePATCH(
      new Request("http://localhost/api/factory/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ name: "佛山顺德·改名成功厂" }),
      }),
    );
    assert.equal(p.status, 200);
    assert.equal((await p.json()).factory.name, "佛山顺德·改名成功厂");
  } finally {
    if (prevRateLimit === undefined) delete process.env.RATE_LIMIT;
    else process.env.RATE_LIMIT = prevRateLimit;
  }
});
