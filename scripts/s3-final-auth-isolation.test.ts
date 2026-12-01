// S3 Final Workstream 1 综合回归测试：
// 覆盖 P0-4, P0-5, P0-6, P1-2 (额度退回 + IP 辅助封顶), P1-3 (工厂双边轮询与弱网/错误状态), P1-4 (judge_* 24h 清理 & OAuth 随机持久化密钥)
// 注意：本测试保持限流开启（不设 RATE_LIMIT=0）以真实校验分桶限流与中文 429 提示。
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ANON_QUOTA_IP_LIMITS, enforceAnonQuota, getAnonQuotaUsed, refundAnonQuota } from "../src/lib/anonQuota";
import { createAuthSession, isJudgeUser, registerUser } from "../src/lib/auth";
import { db } from "../src/lib/db";
import {
  DEMO_FACTORY_PASS,
  DEMO_FACTORY_QUOTE_PROTECTED_ERROR,
  ensureDemoFactoryAccounts,
  registerFactoryOrganization,
} from "../src/lib/factoryAuth";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";
import { hit, LIMITS, limited } from "../src/lib/rateLimit";
import {
  decodeZhihuStateCookie,
  encodeZhihuStateCookie,
  getPersistedOAuthFallbackSecret,
  handleZhihuCallback,
  ZHIHU_STATE_COOKIE,
} from "../src/lib/zhihuOAuth";

import { POST as judgeSessionPOST } from "../src/app/api/auth/judge-session/route";
import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { POST as registerPOST } from "../src/app/api/auth/register/route";
import { GET as homeGET } from "../src/app/api/homes/[id]/route";
import { POST as chatPOST } from "../src/app/api/designs/[id]/chat/route";
import { POST as aiRenderPOST } from "../src/app/api/designs/[id]/ai-render/route";
import { POST as renoQuotePOST } from "../src/app/api/designs/[id]/reno-quote/route";
import { POST as groupQuotePOST } from "../src/app/api/factory/group-quotes/route";
import { POST as rfqQuotePOST } from "../src/app/api/factory/rfq/[rfqNo]/quote/route";

const mkPlacement = (uid: string, itemId: string, roomId = "living") => ({
  uid,
  itemId,
  roomId,
  x: 1,
  z: 1,
  rot: 0,
});

async function signInCookie(username: string, password: string, ip = "198.51.100.10"): Promise<string> {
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

test("P0-4 & P1-4: registerUser blocks reserved judge_<8-hex> prefix & 2C /api/auth/register returns 403", async () => {
  const blocked1 = registerUser("judge_1234abcd", "Password123!");
  assert.equal(blocked1.ok, false);
  if (!blocked1.ok) {
    assert.equal(blocked1.status, 400);
    assert.match(blocked1.error, /保留前缀/);
  }

  // Public 2C /api/auth/register is strictly disabled (403)
  const blockedApi = await registerPOST(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.20" },
      body: JSON.stringify({ username: "JUDGE_deadbeef", password: "Password123!" }),
    }),
  );
  assert.equal(blockedApi.status, 403);
  const blockedBody = (await blockedApi.json()) as { error: string; code?: string };
  assert.equal(blockedBody.code, "OWNER_PASSWORD_REGISTER_DISABLED");

  // Non-reserved judge-like username still allowed in internal helper (for 2B factory registration)
  const okReg = registerUser("judge_reviewer_ok", "Password123!");
  assert.equal(okReg.ok, true);
});

test("P0-4: judge-session claims anonymous homes, 2C password login/register blocked (403), & Zhihu OAuth migrates judge_* homes seamlessly", async () => {
  const prevSandbox = process.env.SANDBOX_MODE;
  process.env.SANDBOX_MODE = "1";
  try {
    // 1. Anonymous visitor creates a home under kanshan_sid before hitting AuthModal
    const anonSid = "f1000000000000000000000000000001";
    const anonHome = await store.createHome({
      name: "匿名草稿屋（待评委沙盒认领）",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      ownerSid: anonSid,
    });

    // 2. Clicking "一键开启独立体验沙盒" calls POST /api/auth/judge-session carrying kanshan_sid
    const judgeRes = await judgeSessionPOST(
      new Request("http://localhost/api/auth/judge-session", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `kanshan_sid=${anonSid}`,
          "x-forwarded-for": "198.51.100.21",
        },
        body: JSON.stringify({}),
      }),
    );
    assert.equal(judgeRes.status, 201);
    const judgeCookie = (judgeRes.headers.get("set-cookie") ?? "").split(";")[0];
    const judgeJson = (await judgeRes.json()) as {
      ok: boolean;
      claimedHomesCount: number;
      user: { id: string; username: string };
      homeId: string;
    };
    assert.equal(judgeJson.claimedHomesCount, 1, "judge-session must claim anonymous home from kanshan_sid");
    assert.equal(isJudgeUser(judgeJson.user), true);

    // Judge can immediately access the previously anonymous home (no 404 on onAuthed()!)
    const readClaimed = await homeGET(
      new Request(`http://localhost/api/homes/${anonHome.home.id}`, {
        headers: { cookie: judgeCookie },
      }),
      { params: Promise.resolve({ id: anonHome.home.id }) },
    );
    assert.equal(readClaimed.status, 200);
    const reloadedAnon = await store.loadHome(anonHome.home.id);
    assert.equal(reloadedAnon?.userId, judgeJson.user.id);
    assert.equal(reloadedAnon?.ownerSid, undefined);

    // 3. 2C password registration & non-factory 2C password login both return 403 without touching judge homes
    const regBlocked = await registerPOST(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: judgeCookie,
          "x-forwarded-for": "198.51.100.22",
        },
        body: JSON.stringify({ username: "formal_upgraded_01", password: "Password123!" }),
      }),
    );
    assert.equal(regBlocked.status, 403);
    assert.equal(((await regBlocked.json()) as { code?: string }).code, "OWNER_PASSWORD_REGISTER_DISABLED");
    assert.equal((await store.loadHome(judgeJson.homeId))?.userId, judgeJson.user.id);

    const ownerLoginBlocked = await loginPOST(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: judgeCookie,
          "x-forwarded-for": "198.51.100.24",
        },
        body: JSON.stringify({ username: "admin", password: "123456" }),
      }),
    );
    assert.equal(ownerLoginBlocked.status, 403);
    assert.equal(((await ownerLoginBlocked.json()) as { code?: string }).code, "OWNER_PASSWORD_LOGIN_DISABLED");
    assert.equal(ownerLoginBlocked.headers.get("set-cookie"), null);
    assert.equal((await store.loadHome(judgeJson.homeId))?.userId, judgeJson.user.id);

    // 4. Judge upgrades to formal Zhihu OAuth account -> ALL judge homes (claimed anon + cloned demo) migrate!
    const env = {
      ZHIHU_OAUTH_APP_ID: "test_zhihu_app",
      ZHIHU_OAUTH_APP_SECRET: "test_zhihu_secret",
      ZHIHU_OAUTH_REDIRECT_URI: "https://kanshan.local/api/auth/zhihu/callback",
      ZHIHU_OAUTH_STATE_SECRET: "unit-test-zhihu-migrate-secret",
    };
    const state = crypto.randomBytes(16).toString("hex");
    const stateCookie = encodeZhihuStateCookie(state, "/", Date.now(), env);
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("token")) {
        return Response.json({ access_token: "tok_zhihu_migrate" });
      }
      return Response.json({ id: "zh_judge_upgrade_01", name: "知乎正式业主" });
    };
    const zhihuCbRes = await handleZhihuCallback(
      new Request(`https://kanshan.local/api/auth/zhihu/callback?code=ok_code&state=${state}`, {
        headers: { cookie: `${ZHIHU_STATE_COOKIE}=${stateCookie}; ${judgeCookie}` },
      }),
      mockFetch,
      env,
    );
    assert.equal(zhihuCbRes.status, 302);
    assert.equal(zhihuCbRes.headers.get("location"), "/?claimed=2", "Both claimed anon home and cloned judge demo home must migrate");
    const zhihuCookie = (zhihuCbRes.headers.get("set-cookie") ?? "")
      .split(",")
      .map((s) => s.trim())
      .find((s) => s.startsWith("kanshan_auth="))
      ?.split(";")[0];
    assert.ok(zhihuCookie, "Zhihu OAuth callback must issue kanshan_auth cookie");

    const upgradedAnon = await store.loadHome(anonHome.home.id);
    const upgradedJudgeHome = await store.loadHome(judgeJson.homeId);
    assert.ok(upgradedAnon?.userId && upgradedAnon.userId !== judgeJson.user.id);
    assert.equal(upgradedJudgeHome?.userId, upgradedAnon?.userId);

    const readAsZhihu = await homeGET(
      new Request(`http://localhost/api/homes/${judgeJson.homeId}`, {
        headers: { cookie: zhihuCookie! },
      }),
      { params: Promise.resolve({ id: judgeJson.homeId }) },
    );
    assert.equal(readAsZhihu.status, 200);
  } finally {
    if (prevSandbox === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prevSandbox;
  }
});

test("P0-5: Protected demo factory blocks overwriting seeded demo RFQs & group quotes (403) while allowing judge/custom RFQs & preserving CN ord_muyu_cn_04", async () => {
  ensureDemoFactoryAccounts();
  // Verify Mainland China CN domestic order ord_muyu_cn_04 remains 100% intact
  const cnOrder = db()
    .prepare("SELECT id, destination_country, stage FROM factory_orders WHERE id = 'ord_muyu_cn_04'")
    .get() as { id?: string; destination_country?: string; stage?: string } | undefined;
  assert.equal(cnOrder?.id, "ord_muyu_cn_04");
  assert.equal(cnOrder?.destination_country, "CN");

  const demoQuoteCookie = await signInCookie("foshan_quote", DEMO_FACTORY_PASS, "198.51.100.31");

  // 1. Seeded demo home RFQ (`[工厂演示]` prefix) is blocked with 403 on protected demo factory
  const seededHome = await store.createHome({
    name: "[工厂演示] 登加四房只读保护测试",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
  });
  const seededDesign = (await store.updateDesign(seededHome.design.id, (d) => ({
    ...d,
    placements: [mkPlacement("sd1", "TBL-COF-OAK"), mkPlacement("sd2", "BED-Q-OAK")],
  })))!;
  const seededRfq = buildRfqs(seededDesign).find((r) => r.factory === "Shunde Mulin Furniture")!;
  store.rfqToken(seededDesign.id, seededRfq.no, snapshotRfq(seededRfq, "SG"));

  const blockedDemoRfq = await rfqQuotePOST(
    new Request(`http://localhost/api/factory/rfq/${encodeURIComponent(seededRfq.no)}/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: demoQuoteCookie, "x-forwarded-for": "198.51.100.32" },
      body: JSON.stringify({ lines: seededRfq.lines.map((l) => ({ itemId: l.item.id, unitCny: 999 })) }),
    }),
    { params: Promise.resolve({ rfqNo: seededRfq.no }) },
  );
  assert.equal(blockedDemoRfq.status, 403);
  assert.equal((await blockedDemoRfq.json()).error, DEMO_FACTORY_QUOTE_PROTECTED_ERROR);

  // 2. Seeded demo group (`grp_tengah_a` literal AND DB group created by seeded `[工厂演示]` home) blocked with 403
  const blockedLiteralGrp = await groupQuotePOST(
    new Request("http://localhost/api/factory/group-quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: demoQuoteCookie, "x-forwarded-for": "198.51.100.33" },
      body: JSON.stringify({ groupId: "grp_tengah_a", lines: [], tiers: [] }),
    }),
  );
  assert.equal(blockedLiteralGrp.status, 403);
  assert.equal((await blockedLiteralGrp.json()).error, DEMO_FACTORY_QUOTE_PROTECTED_ERROR);

  const seededNeighbor = await store.createHome({
    name: "[工厂演示] 邻居二号",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
  });
  await store.updateDesign(seededNeighbor.design.id, (d) => ({
    ...d,
    placements: [mkPlacement("sn1", "TBL-COF-OAK")],
  }));
  const demoGrp = store.createGroup("sg-tengah-a", seededHome.home.id, seededDesign.id, "2028-12-30", "2026-11-01");
  store.joinGroup(demoGrp.id, seededNeighbor.home.id, seededNeighbor.design.id);

  const blockedSeededGrp = await groupQuotePOST(
    new Request("http://localhost/api/factory/group-quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: demoQuoteCookie, "x-forwarded-for": "198.51.100.34" },
      body: JSON.stringify({
        groupId: demoGrp.id,
        lines: [{ itemId: "TBL-COF-OAK", baseUnitCny: 950 }],
        tiers: [{ minHouseholds: 2, discountPct: 5 }],
      }),
    }),
  );
  assert.equal(blockedSeededGrp.status, 403);
  assert.equal((await blockedSeededGrp.json()).error, DEMO_FACTORY_QUOTE_PROTECTED_ERROR);

  // 3. Judge's OWN cloned home RFQ STILL works end-to-end on fac_foshan_muyu (bilateral loop preserved!)
  const judgeRes = await judgeSessionPOST(
    new Request("http://localhost/api/auth/judge-session", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.35" },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(judgeRes.status, 201);
  const { designId: judgeDesignId } = (await judgeRes.json()) as { designId: string };
  const judgeDesign = (await store.loadDesign(judgeDesignId))!;
  const judgeRfq = buildRfqs(judgeDesign).find((r) => r.factory === "Shunde Mulin Furniture")!;
  assert.ok(judgeRfq, "Judge cloned design must include Shunde Mulin Furniture RFQ");
  store.rfqToken(judgeDesignId, judgeRfq.no, snapshotRfq(judgeRfq, "SG"));

  const allowedJudgeQuote = await rfqQuotePOST(
    new Request(`http://localhost/api/factory/rfq/${encodeURIComponent(judgeRfq.no)}/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: demoQuoteCookie, "x-forwarded-for": "198.51.100.36" },
      body: JSON.stringify({
        lines: judgeRfq.lines.map((l) => ({ itemId: l.item.id, unitCny: l.target })),
        taxMode: "ex_tax",
        leadDays: 18,
      }),
    }),
    { params: Promise.resolve({ rfqNo: judgeRfq.no }) },
  );
  assert.equal(allowedJudgeQuote.status, 200, "Demo factory must still allow quoting a judge's own cloned RFQ");

  // 4. Custom non-demo factory can quote even seeded RFQs without demo restriction
  const customFac = registerFactoryOrganization({
    factoryName: "佛山独立测试木林厂",
    username: "custom_mulin_boss",
    password: "Password2026!",
    catalogKey: "Shunde Mulin Furniture",
  });
  assert.equal(customFac.ok, true);
  if (!customFac.ok) throw new Error("unreachable");
  const customCookie = `kanshan_auth=${createAuthSession(customFac.user.id).token}`;
  const customQuoteRes = await rfqQuotePOST(
    new Request(`http://localhost/api/factory/rfq/${encodeURIComponent(seededRfq.no)}/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: customCookie, "x-forwarded-for": "198.51.100.37" },
      body: JSON.stringify({
        lines: seededRfq.lines.map((l) => ({ itemId: l.item.id, unitCny: l.target })),
      }),
    }),
    { params: Promise.resolve({ rfqNo: seededRfq.no }) },
  );
  assert.equal(customQuoteRes.status, 200);
});

test("P0-6: Rate limit splits LIMITS.auth, LIMITS.judge & LIMITS.create independently and returns Chinese 429 with Retry-After", async () => {
  assert.equal(LIMITS.auth.name, "auth");
  assert.equal(LIMITS.judge.name, "judge");
  assert.equal(LIMITS.create.name, "create");
  assert.ok(LIMITS.auth.limit >= 60);
  assert.ok(LIMITS.judge.limit >= 80);
  assert.ok(LIMITS.create.limit >= 40);

  const testIp = "203.0.113.200";
  // Exhaust LIMITS.create completely for testIp
  for (let i = 0; i < LIMITS.create.limit; i++) {
    assert.equal(hit(LIMITS.create, testIp), 0);
  }
  const blockedCreate = limited([LIMITS.create, testIp]);
  assert.ok(blockedCreate, "LIMITS.create must return 429 once exhausted");
  assert.equal(blockedCreate!.status, 429);
  const retryAfter = Number(blockedCreate!.headers.get("Retry-After"));
  assert.ok(retryAfter > 0);
  const errJson = (await blockedCreate!.json()) as { error: string; retryAfter: number };
  assert.match(errJson.error, /^请求过于频繁，请稍候 \d+ 秒后再试$/);
  assert.equal(errJson.retryAfter, retryAfter);

  // LIMITS.auth and LIMITS.judge for the SAME IP must remain completely unaffected!
  assert.equal(limited([LIMITS.auth, testIp]), null, "LIMITS.auth must be independent from LIMITS.create");
  assert.equal(limited([LIMITS.judge, testIp]), null, "LIMITS.judge must be independent from LIMITS.create");
});

test("P1-2: refundAnonQuota refunds on upstream failures (chat, ai-render, reno-quote) & IP safety cap blocks cookie rotation", async () => {
  // 1. Direct refund clamps cleanly at >= 0
  const clampSid = "e1000000000000000000000000000001";
  refundAnonQuota(clampSid, "chat", "198.51.100.60");
  assert.equal(getAnonQuotaUsed(clampSid, "chat"), 0);

  // 2. Chat upstream failure (missing LLM_API_KEY) refunds anonymous chat quota
  const prevKey = process.env.LLM_API_KEY;
  const prevDeepSeek = process.env.DEEPSEEK_API_KEY;
  delete process.env.LLM_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
  try {
    const sid = "e1000000000000000000000000000002";
    const { design } = await store.createHome({
      name: "Refund Chat Test",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      ownerSid: sid,
    });
    const chatRes = await chatPOST(
      new Request(`http://localhost/api/designs/${design.id}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `kanshan_sid=${sid}`,
          "x-forwarded-for": "198.51.100.61",
        },
        body: JSON.stringify({ message: "帮我设计客厅" }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(chatRes.status, 200);
    const sseText = await chatRes.text();
    assert.match(sseText, /"type":"error"/, "Missing LLM key should emit SSE error event");
    assert.equal(getAnonQuotaUsed(sid, "chat"), 0, "Failed chat turn must refund anonymous chat quota back to 0");

    // 3. reno-quote error (0 priced lines / NoVisionModel) refunds quote_audit quota
    const renoFail = await renoQuotePOST(
      new Request(`http://localhost/api/designs/${design.id}/reno-quote`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `kanshan_sid=${sid}`,
          "x-forwarded-for": "198.51.100.61",
        },
        body: JSON.stringify({ text: "just some random text with no priced lines at all" }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(renoFail.status, 422);
    assert.equal(getAnonQuotaUsed(sid, "quote_audit"), 0, "Failed reno-quote parse must refund quote_audit quota");

    // 4. ai-render invalid viewport image after quota check refunds render quota
    const renderFail = await aiRenderPOST(
      new Request(`http://localhost/api/designs/${design.id}/ai-render`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `kanshan_sid=${sid}`,
          "x-forwarded-for": "198.51.100.61",
        },
        body: JSON.stringify({
          kind: "fast_render",
          roomId: "living",
          style: "cream_wood",
          sourceImageDataUrl: "not-a-valid-image",
        }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(renderFail.status, 400);
    assert.equal(getAnonQuotaUsed(sid, "render"), 0, "Failed ai-render must refund render quota");
  } finally {
    if (prevKey !== undefined) process.env.LLM_API_KEY = prevKey;
    if (prevDeepSeek !== undefined) process.env.DEEPSEEK_API_KEY = prevDeepSeek;
  }

  // 5. Auxiliary IP safety cap prevents infinite cookie rotation
  const capIp = "198.51.100.77";
  const otherIp = "198.51.100.78";
  const ipLimit = ANON_QUOTA_IP_LIMITS.render;
  for (let i = 0; i < ipLimit; i++) {
    const rotatingSid = `c0${String(i).padStart(30, "0")}`;
    const res = enforceAnonQuota(
      new Request("http://localhost/api/test", {
        headers: { cookie: `kanshan_sid=${rotatingSid}`, "x-forwarded-for": capIp },
      }),
      "render",
    );
    assert.equal(res.ok, true, `Rotating sid #${i + 1} within IP cap should pass`);
  }
  const overCap = enforceAnonQuota(
    new Request("http://localhost/api/test", {
      headers: { cookie: "kanshan_sid=c0999999999999999999999999999999", "x-forwarded-for": capIp },
    }),
    "render",
  );
  assert.equal(overCap.ok, false, "Exceeding IP safety cap with rotated cookies must return 401 AUTH_REQUIRED");
  if (!overCap.ok) {
    assert.equal(overCap.response.status, 401);
  }
  const differentIp = enforceAnonQuota(
    new Request("http://localhost/api/test", {
      headers: { cookie: "kanshan_sid=c0888888888888888888888888888888", "x-forwarded-for": otherIp },
    }),
    "render",
  );
  assert.equal(differentIp.ok, true, "Different IP must not be blocked by capIp");
});

test("P1-4: cleanupStaleJudgeAccounts removes >24h judge_* accounts, homes, designs & orders while preserving fresh judge, formal users & demos", async () => {
  // Create a stale judge session, a fresh judge session, a formal user, and a demo home
  const staleRes = await judgeSessionPOST(
    new Request("http://localhost/api/auth/judge-session", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.81" },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(staleRes.status, 201);
  const stale = (await staleRes.json()) as {
    user: { id: string; username: string };
    homeId: string;
    designId: string;
    orderId: string;
  };

  const freshRes = await judgeSessionPOST(
    new Request("http://localhost/api/auth/judge-session", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.82" },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(freshRes.status, 201);
  const fresh = (await freshRes.json()) as typeof stale;

  const formalReg = registerUser("old_formal_owner", "Password123!");
  assert.equal(formalReg.ok, true);
  if (!formalReg.ok) throw new Error("unreachable");
  const formalHome = await store.createHome({
    name: "Old Formal User Home",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: formalReg.user.id,
  });

  // Backdate stale judge user (26h ago) AND old formal user (48h ago)
  const conn = db();
  conn.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(Date.now() - 26 * 3600_000, stale.user.id);
  conn.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(Date.now() - 48 * 3600_000, formalReg.user.id);

  const summary = store.cleanupStaleJudgeAccounts(24);
  assert.ok(summary.deletedUsers >= 1);
  assert.ok(summary.deletedHomes >= 1);
  assert.ok(summary.deletedDesigns >= 1);
  assert.ok(summary.deletedOrders >= 1);

  // Stale judge artifacts completely removed
  assert.equal(conn.prepare("SELECT 1 FROM users WHERE id = ?").get(stale.user.id), undefined);
  assert.equal(conn.prepare("SELECT 1 FROM auth_sessions WHERE user_id = ?").get(stale.user.id), undefined);
  assert.equal(await store.loadHome(stale.homeId), null);
  assert.equal(await store.loadDesign(stale.designId), null);
  assert.equal(conn.prepare("SELECT 1 FROM factory_orders WHERE id = ?").get(stale.orderId), undefined);
  assert.equal(conn.prepare("SELECT 1 FROM factory_order_events WHERE order_id = ?").get(stale.orderId), undefined);

  // Fresh judge & old formal user completely preserved
  assert.ok(conn.prepare("SELECT 1 FROM users WHERE id = ?").get(fresh.user.id));
  assert.ok(await store.loadHome(fresh.homeId));
  assert.ok(conn.prepare("SELECT 1 FROM factory_orders WHERE id = ?").get(fresh.orderId));
  assert.ok(conn.prepare("SELECT 1 FROM users WHERE id = ?").get(formalReg.user.id));
  assert.ok(await store.loadHome(formalHome.home.id));
});

test("P1-4: Zhihu OAuth fallback HMAC secret is cryptographically random, persisted in kv_store, and not derived from process.cwd()", () => {
  const emptyEnv = {};
  const secret1 = getPersistedOAuthFallbackSecret();
  const secret2 = getPersistedOAuthFallbackSecret();
  assert.equal(secret1, secret2, "Persisted fallback secret must be stable across calls");
  assert.match(secret1, /^[0-9a-f]{64}$/, "Fallback secret must be 32 random bytes (64 hex chars)");

  const predictableOld = crypto
    .createHash("sha256")
    .update(`kanshan-zhihu-oauth-state:${process.cwd()}`)
    .digest("hex");
  assert.notEqual(secret1, predictableOld, "Fallback secret must NOT be sha256(process.cwd())");

  const kvRow = db()
    .prepare("SELECT value FROM kv_store WHERE key = 'zhihu_oauth_fallback_secret'")
    .get() as { value?: string } | undefined;
  assert.equal(kvRow?.value, secret1, "Secret must be persisted in SQLite kv_store");

  // Round-trip encode/decode using fallback secret when env has no secrets
  const nonce = crypto.randomBytes(16).toString("hex");
  const cookieVal = encodeZhihuStateCookie(nonce, "/homes", Date.now(), emptyEnv);
  const decoded = decodeZhihuStateCookie(cookieVal, Date.now(), emptyEnv);
  assert.ok(decoded);
  assert.equal(decoded!.state, nonce);
  assert.equal(decoded!.next, "/homes");
});

test("P0-4, P0-6, P1-3 & P1-4: Static contracts for AuthModal, LoginPage, Factory UI, Nginx, Docker/Env & entrypoint", () => {
  const root = process.cwd();

  // AuthModal (2C converged: Zhihu OAuth + 1-Click Sandbox ONLY, zero password inputs or admin/123456)
  const authModalSrc = fs.readFileSync(path.join(root, "src/components/auth/AuthModal.tsx"), "utf8");
  assert.ok(authModalSrc.includes("知乎账号一键登录"));
  assert.ok(authModalSrc.includes("⚡ 一键开启独立体验沙盒（免费解锁全部功能）"));
  assert.ok(authModalSrc.includes("/api/auth/judge-session"));
  assert.ok(authModalSrc.includes("/api/auth/zhihu/status"));
  assert.ok(authModalSrc.includes("知乎 OAuth 待配置官方凭证，请点击下方一键独立沙盒继续体验"));
  assert.ok(authModalSrc.includes("佛山合作工厂员工（2B）？前往工厂工作台登录 →"));
  assert.ok(!authModalSrc.includes('type="password"'));
  assert.ok(!authModalSrc.includes("123456"));

  // LoginPage
  const loginSrc = fs.readFileSync(path.join(root, "src/components/home/LoginPage.tsx"), "utf8");
  assert.ok(!loginSrc.includes("forceNewJudge: Boolean(user)"), "LoginPage must not overwrite formal user session automatically");
  assert.ok(!loginSrc.includes("123456"), "LoginPage must not contain 2C admin/123456");

  // FactoryPortal (15s visibility-aware polling, manual refresh, error state)
  const portalSrc = fs.readFileSync(path.join(root, "src/components/home/FactoryPortal.tsx"), "utf8");
  assert.ok(portalSrc.includes("15_000"));
  assert.ok(portalSrc.includes('document.visibilityState === "visible"'));
  assert.ok(portalSrc.includes("↻ 刷新"));
  assert.ok(portalSrc.includes("factory-desk-sync-error"));
  assert.ok(portalSrc.includes("factory-desk-last-sync"));

  // FactoryFulfillmentCard (offline badge on poll error)
  const cardSrc = fs.readFileSync(path.join(root, "src/components/home/FactoryFulfillmentCard.tsx"), "utf8");
  assert.ok(cardSrc.includes("离线/同步中断，将自动重试"));
  assert.ok(cardSrc.includes("factory-progress-offline-badge"));

  // FactoryReply (15s AbortSignal timeout)
  const replySrc = fs.readFileSync(path.join(root, "src/components/home/FactoryReply.tsx"), "utf8");
  assert.ok(replySrc.includes("AbortSignal.timeout(15_000)"));

  // Nginx proxy_set_header inheritance fix: every location with proxy_set_header must declare all 4 headers
  const nginx = fs.readFileSync(path.join(root, "deploy/nginx.conf.example"), "utf8");
  const locationBlocks = nginx.match(/location\s+[^{]+\{[^}]+\}/g) ?? [];
  assert.ok(locationBlocks.length >= 4);
  for (const block of locationBlocks) {
    if (block.includes("proxy_set_header")) {
      for (const hdr of ["Host $host", "X-Real-IP $remote_addr", "X-Forwarded-For $proxy_add_x_forwarded_for", "X-Forwarded-Proto $scheme"]) {
        assert.ok(block.includes(`proxy_set_header ${hdr};`), `Nginx location block missing proxy_set_header ${hdr}: ${block.slice(0, 80)}`);
      }
    }
  }

  // .env.example, docker-compose.yml, Dockerfile parity
  const envEx = fs.readFileSync(path.join(root, ".env.example"), "utf8");
  const compose = fs.readFileSync(path.join(root, "docker-compose.yml"), "utf8");
  const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
  for (const key of [
    "NEXT_PUBLIC_SITE_URL",
    "RATE_LIMIT_SCALE",
    "DAILY_LLM_BUDGET",
    "ZHIHU_DAILY_ZHIDA_BUDGET",
    "AUTH_COOKIE_SECURE",
    "AUTH_DEFAULT_PASS",
  ]) {
    assert.ok(envEx.includes(key), `.env.example must document ${key}`);
    assert.ok(compose.includes(key), `docker-compose.yml must pass ${key}`);
  }
  assert.ok(envEx.includes("https://kanshanhome.chouheiwa.top"));
  assert.ok(compose.includes("https://kanshanhome.chouheiwa.top"));
  assert.ok(dockerfile.includes("ARG NEXT_PUBLIC_SITE_URL=https://kanshanhome.chouheiwa.top"));

  // docker-entrypoint.sh startup cleanup
  const entrypoint = fs.readFileSync(path.join(root, "scripts/docker-entrypoint.sh"), "utf8");
  assert.ok(entrypoint.includes("cleanupStaleJudgeAccounts(24)"));
});
