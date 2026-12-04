// P0 认证与权限闭环自动化回归测试：
// 1. 登录/注册/知乎 OAuth 回调自动认领匿名房屋（claimedHomesCount）+ 阻断同浏览器换号串户；
// 2. 工厂 Tab 误登普通业主号（requireFactory: true）403 且不签发 Cookie、不认领匿名房；
// 3. judge-session 保护正式非 judge 用户会话不覆写 Cookie；
// 4. 切断隐式发单（GET quotes / 只读查询不写 rfq_tokens）+ 显式 POST /api/designs/[id]/rfq/issue 强鉴权；
// 5. /api/rfq/[token] 普通首次回价免登放行，saveTemplate / 修订已采纳报价强制工厂登录 + 归属 + canQuote 校验；
// 6. assets 强鉴权与限流、match/match-set 升级 write 拦截示范屋、renders/[jobId](image) 鉴权与 /s/[token] + gallery 放行、/dev/models 生产拦截；
// 7. 私有页面访问分类（未登录 -> login_required，他人登录 -> missing，本人/示范屋 -> ok）。
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createAuthSession, registerUser } from "../src/lib/auth";
import { db } from "../src/lib/db";
import { DEMO_FACTORY_PASS, ensureDemoFactoryAccounts } from "../src/lib/factoryAuth";
import { saveRenderArtifact } from "../src/lib/home/aiRender/store";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";
import { classifyDesignPageAccess, classifyHomePageAccess } from "../src/lib/session";
import {
  encodeZhihuStateCookie,
  handleZhihuCallback,
  ZHIHU_STATE_COOKIE,
} from "../src/lib/zhihuOAuth";
import { isDevModelsAllowed } from "../src/app/dev/models/page";

import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { POST as registerPOST } from "../src/app/api/auth/register/route";
import { POST as judgeSessionPOST } from "../src/app/api/auth/judge-session/route";
import { GET as homesGET, POST as homesPOST } from "../src/app/api/homes/route";
import { GET as homeGET, DELETE as homeDELETE } from "../src/app/api/homes/[id]/route";
import { GET as quotesGET } from "../src/app/api/designs/[id]/quotes/route";
import { POST as rfqIssuePOST } from "../src/app/api/designs/[id]/rfq/issue/route";
import { POST as rfqReplyPOST } from "../src/app/api/rfq/[token]/route";
import { POST as assetsPOST } from "../src/app/api/designs/[id]/assets/route";
import { POST as matchPOST } from "../src/app/api/designs/[id]/match/route";
import { POST as matchSetPOST } from "../src/app/api/designs/[id]/match-set/route";
import { GET as renderJobGET } from "../src/app/api/renders/[jobId]/route";
import { GET as renderImageGET } from "../src/app/api/renders/[jobId]/image/route";

const mkPlacement = (uid: string, itemId: string, roomId = "living") => ({
  uid,
  itemId,
  roomId,
  x: 1,
  z: 1,
  rot: 0,
});

function makeTinyPng(): Buffer {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
}

async function loginAs(username: string, password: string, extraCookie = ""): Promise<string> {
  const res = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(extraCookie ? { cookie: extraCookie } : {}) },
      body: JSON.stringify({ username, password }),
    }),
  );
  assert.equal(res.status, 200, `login failed for ${username}`);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

test("P0-1: 2C password register/login blocked (403); judge-session (E2E flag) & Zhihu OAuth claim anonymous homes and block shared-browser cross-account leaks", async () => {
  const prevSandbox = process.env.SANDBOX_MODE;
  const prevE2eJudge = process.env.ALLOW_E2E_JUDGE_SESSION;
  process.env.SANDBOX_MODE = "1";
  process.env.ALLOW_E2E_JUDGE_SESSION = "1";
  try {
    // 1. Unauthenticated POST /api/homes is blocked with 401 AUTH_REQUIRED; 2C /api/auth/register is strictly disabled (403)
    const sidReg = "a1000000000000000000000000000001";
    const anonBlocked = await homesPOST(
      new Request("http://localhost/api/homes", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sidReg}` },
        body: JSON.stringify({ name: "Anon Reg Home", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
      }),
    );
    assert.equal(anonBlocked.status, 401);
    assert.equal(((await anonBlocked.json()) as { code?: string }).code, "AUTH_REQUIRED");
    const anon1Created = await store.createHome({
      name: "Legacy Anon Reg Home",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      ownerSid: sidReg,
    });
    const anon1Id = anon1Created.home.id;

    const regRes = await registerPOST(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sidReg}` },
        body: JSON.stringify({ username: "p0_claimer_reg", password: "Password123!" }),
      }),
    );
    assert.equal(regRes.status, 403);
    assert.equal(regRes.headers.get("set-cookie"), null);
    assert.equal(((await regRes.json()) as { code?: string }).code, "OWNER_PASSWORD_REGISTER_DISABLED");
    assert.equal((await store.loadHome(anon1Id))?.userId, undefined, "Disabled 2C register must NOT claim anonymous home");

    // 2. Judge 1-click sandbox claims anonymous home cleanly
    const judgeRes = await judgeSessionPOST(
      new Request("http://localhost/api/auth/judge-session", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sidReg}` },
        body: JSON.stringify({}),
      }),
    );
    assert.equal(judgeRes.status, 201);
    const judgeJson = (await judgeRes.json()) as { user: { id: string }; claimedHomesCount: number };
    assert.equal(judgeJson.claimedHomesCount, 1);
    const claimedRow = db().prepare("SELECT user_id, owner_sid FROM homes WHERE id = ?").get(anon1Id);
    assert.equal(String(claimedRow?.user_id), judgeJson.user.id);
    assert.equal(claimedRow?.owner_sid, null);

    // 3. Zhihu OAuth callback claims anonymous home AND migrates judge_* homes, appending ?claimed=N
    const sidZhihu = "a1000000000000000000000000000003";
    const anon3 = await store.createHome({
      name: "Anon Zhihu Home",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      ownerSid: sidZhihu,
    });
    const env = {
      ZHIHU_OAUTH_APP_ID: "test_app",
      ZHIHU_OAUTH_APP_SECRET: "test_secret",
      ZHIHU_OAUTH_REDIRECT_URI: "https://kanshan.local/api/auth/zhihu/callback",
      ZHIHU_OAUTH_STATE_SECRET: "unit-test-hmac-secret",
    };
    const state = "1234567890abcdef1234567890abcdef";
    const stateCookie = encodeZhihuStateCookie(state, "/homes/new", Date.now(), env);
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("token")) {
        return Response.json({ access_token: "tok_zhihu_p0" });
      }
      return Response.json({ id: "zh_uid_p0_01", name: "知乎认领测试" });
    };
    const cbRes = await handleZhihuCallback(
      new Request(`https://kanshan.local/api/auth/zhihu/callback?code=abc&state=${state}`, {
        headers: { cookie: `${ZHIHU_STATE_COOKIE}=${stateCookie}; kanshan_sid=${sidZhihu}` },
      }),
      mockFetch,
      env,
    );
    assert.equal(cbRes.status, 302);
    assert.equal(cbRes.headers.get("location"), "/homes/new?claimed=1");
    const reloaded3 = await store.loadHome(anon3.home.id);
    assert.ok(reloaded3?.userId, "Zhihu OAuth must claim anonymous home");
    assert.equal(reloaded3?.ownerSid, undefined);

    // 4. Shared browser: logged-in User B CANNOT read or delete User A's unclaimed anonymous home!
    const sharedSid = "a1000000000000000000000000000004";
    const guestHome = await store.createHome({
      name: "Guest A Unclaimed",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      ownerSid: sharedSid,
    });
    const regB = registerUser("p0_user_b", "Password123!");
    assert.equal(regB.ok, true);
    const cookieB = `kanshan_auth=${createAuthSession(regB.ok ? regB.user.id : "", false).token}`;

    const listB = await (
      await homesGET(new Request("http://localhost/api/homes", { headers: { cookie: `${cookieB}; kanshan_sid=${sharedSid}` } }))
    ).json() as { homes: { id: string }[] };
    assert.ok(!listB.homes.some((h) => h.id === guestHome.home.id), "Logged-in User B must NOT see unclaimed anonymous home");

    const readB = await homeGET(
      new Request(`http://localhost/api/homes/${guestHome.home.id}`, {
        headers: { cookie: `${cookieB}; kanshan_sid=${sharedSid}` },
      }),
      { params: Promise.resolve({ id: guestHome.home.id }) },
    );
    assert.equal(readB.status, 404);

    const delB = await homeDELETE(
      new Request(`http://localhost/api/homes/${guestHome.home.id}`, {
        method: "DELETE",
        headers: { cookie: `${cookieB}; kanshan_sid=${sharedSid}` },
      }),
      { params: Promise.resolve({ id: guestHome.home.id }) },
    );
    assert.equal(delB.status, 404);
  } finally {
    if (prevSandbox === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prevSandbox;
    if (prevE2eJudge === undefined) delete process.env.ALLOW_E2E_JUDGE_SESSION;
    else process.env.ALLOW_E2E_JUDGE_SESSION = prevE2eJudge;
  }
});

test("P0-2: /api/auth/login rejects ALL non-factory 2C users with 403 (no cookie, no claim) & judge-session preserves official account when ALLOW_E2E_JUDGE_SESSION=1", async () => {
  const prevE2eJudge = process.env.ALLOW_E2E_JUDGE_SESSION;
  process.env.ALLOW_E2E_JUDGE_SESSION = "1";
  try {
  const sid = "b2000000000000000000000000000001";
  const anonHome = await store.createHome({
    name: "Unclaimed On Failed 2C Password Login",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    ownerSid: sid,
  });
  const regOwner = registerUser("p0_plain_owner", "Password123!");
  assert.equal(regOwner.ok, true);

  // Plain 2C owner via /api/auth/login (with OR without requireFactory) -> 403, no Set-Cookie, anonymous home NOT claimed
  for (const requireFactory of [false, true]) {
    const facReject = await loginPOST(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
        body: JSON.stringify({ username: "p0_plain_owner", password: "Password123!", requireFactory }),
      }),
    );
    assert.equal(facReject.status, 403);
    assert.equal(((await facReject.json()) as { code?: string }).code, "OWNER_PASSWORD_LOGIN_DISABLED");
    assert.equal(facReject.headers.get("set-cookie"), null, "Rejected 2C password login must NOT issue auth cookie");
    assert.equal((await store.loadHome(anonHome.home.id))?.userId, undefined, "Rejected login must NOT claim anonymous home");
  }

  // Official 2C user (e.g. Zhihu OAuth session) invoking judge-session -> preserves official session, clones under own userId, NO Set-Cookie
  const ownerCookie = `kanshan_auth=${createAuthSession(regOwner.ok ? regOwner.user.id : "", false).token}`;
  const judgeKeep = await judgeSessionPOST(
    new Request("http://localhost/api/auth/judge-session", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: ownerCookie },
      body: JSON.stringify({}),
    }),
  );
  assert.equal(judgeKeep.status, 201);
  assert.equal(judgeKeep.headers.get("set-cookie"), null, "judge-session must NOT overwrite official user's auth cookie");
  const keepBody = (await judgeKeep.json()) as {
    ok: boolean;
    preservedSession: boolean;
    user: { id: string; username: string };
    homeId: string;
    designId: string;
    orderId: string;
  };
  assert.equal(keepBody.preservedSession, true);
  assert.equal(keepBody.user.username, "p0_plain_owner");
  const clonedHome = await store.loadHome(keepBody.homeId);
  assert.equal(clonedHome?.userId, keepBody.user.id);
  assert.match(keepBody.orderId, /^ord_judge_/);

  // Explicit forceNewJudge: true creates a new isolated judge_* session
  const judgeForced = await judgeSessionPOST(
    new Request("http://localhost/api/auth/judge-session", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: ownerCookie },
      body: JSON.stringify({ forceNewJudge: true }),
    }),
  );
  assert.equal(judgeForced.status, 201);
  assert.match(judgeForced.headers.get("set-cookie") ?? "", /kanshan_auth=/);
  const forcedBody = (await judgeForced.json()) as { preservedSession: boolean; user: { username: string } };
  assert.equal(forcedBody.preservedSession, false);
  assert.match(forcedBody.user.username, /^judge_[a-f0-9]{8}$/);
  } finally {
    if (prevE2eJudge === undefined) delete process.env.ALLOW_E2E_JUDGE_SESSION;
    else process.env.ALLOW_E2E_JUDGE_SESSION = prevE2eJudge;
  }
});

test("P0-3: no implicit RFQ issuance, explicit rfq/issue auth, /q/[token] template & accepted-revision protection", async () => {
  ensureDemoFactoryAccounts();
  const reg = registerUser("p0_rfq_owner", "Password123!");
  assert.equal(reg.ok, true);
  const ownerId = reg.ok ? reg.user.id : "";
  const ownerCookie = `kanshan_auth=${createAuthSession(ownerId, false).token}`;

  const { design } = await store.createHome({
    name: "RFQ Explicit Test",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: ownerId,
  });
  const d1 = (await store.updateDesign(design.id, (d) => ({ ...d, placements: [mkPlacement("p1", "TBL-COF-OAK")] })))!;
  const rfq = buildRfqs(d1)[0];

  // GET /api/designs/[id]/quotes must NOT implicitly insert into rfq_tokens
  const qRes = await quotesGET(
    new Request(`http://localhost/api/designs/${d1.id}/quotes`, { headers: { cookie: ownerCookie } }),
    { params: Promise.resolve({ id: d1.id }) },
  );
  assert.equal(qRes.status, 200);
  const qJson = (await qRes.json()) as { rfqs: { no: string; issued: boolean; replyPath: string | null }[] };
  assert.equal(qJson.rfqs[0].issued, false);
  assert.equal(qJson.rfqs[0].replyPath, null);
  assert.equal(store.issuedRfqsForDesign(d1.id).size, 0, "GET quotes must not write rfq_tokens");

  // Unauthenticated POST /api/designs/[id]/rfq/issue -> 401 AUTH_REQUIRED (on anon home)
  const anonDesignHome = await store.createHome({
    name: "Anon RFQ Home",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
  });
  await store.updateDesign(anonDesignHome.design.id, (d) => ({ ...d, placements: [mkPlacement("p2", "TBL-COF-OAK")] }));
  const unauthIssue = await rfqIssuePOST(
    new Request(`http://localhost/api/designs/${anonDesignHome.design.id}/rfq/issue`, { method: "POST" }),
    { params: Promise.resolve({ id: anonDesignHome.design.id }) },
  );
  assert.equal(unauthIssue.status, 401);
  assert.equal(((await unauthIssue.json()) as { code?: string }).code, "AUTH_REQUIRED");

  // Authenticated POST /api/designs/[id]/rfq/issue -> 200 & inserts rfq_tokens
  const okIssue = await rfqIssuePOST(
    new Request(`http://localhost/api/designs/${d1.id}/rfq/issue`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: ownerCookie },
      body: JSON.stringify({ rfqNo: rfq.no }),
    }),
    { params: Promise.resolve({ id: d1.id }) },
  );
  assert.equal(okIssue.status, 200);
  const issueBody = (await okIssue.json()) as { ok: boolean; issued: { no: string; token: string; replyPath: string }[] };
  assert.equal(issueBody.ok, true);
  const token = issueBody.issued[0].token;
  assert.ok(token.length >= 16);
  assert.equal(store.issuedRfqsForDesign(d1.id).size, 1);

  // Option A: /api/rfq/[token] requires factory login unconditionally (unauthenticated -> 401; owning factory boss -> 200)
  const firstQuoteNoAuth = await rfqReplyPOST(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 900 }] }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(firstQuoteNoAuth.status, 401);

  const bossCookie = await loginAs("foshan_boss", DEMO_FACTORY_PASS);
  const firstQuote = await rfqReplyPOST(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 900 }] }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(firstQuote.status, 200);

  // saveTemplate: true -> unauthenticated 401, wrong factory 403, production role 403, owning factory boss 200
  const tplNoAuth = await rfqReplyPOST(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 900 }], saveTemplate: true }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(tplNoAuth.status, 401);

  const wrongFacCookie = await loginAs("foshan_b_boss", DEMO_FACTORY_PASS);
  const tplWrongFac = await rfqReplyPOST(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: wrongFacCookie },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 900 }], saveTemplate: true }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(tplWrongFac.status, 403);

  const prodCookie = await loginAs("foshan_prod", DEMO_FACTORY_PASS);
  const tplProd = await rfqReplyPOST(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: prodCookie },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 900 }], saveTemplate: true }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(tplProd.status, 403);

  const tplBoss = await rfqReplyPOST(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 880 }], saveTemplate: true, deposit: 35 }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(tplBoss.status, 200);

  // Mark quote accepted -> unauthenticated revision returns 401, wrong factory 403, owning factory boss + allowRevision returns 200
  await store.updateDesign(d1.id, (d) => ({ ...d, quotes: d.quotes?.map((q) => ({ ...q, accepted: true })) }));

  const revNoAuth = await rfqReplyPOST(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 920 }], allowRevision: true }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(revNoAuth.status, 401);

  const revWrongFac = await rfqReplyPOST(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: wrongFacCookie },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 920 }], allowRevision: true }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(revWrongFac.status, 403);

  const revBoss = await rfqReplyPOST(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 920 }], allowRevision: true }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(revBoss.status, 200);
  assert.equal(((await revBoss.json()) as { needsReconfirm: boolean }).needsReconfirm, true);
});

test("P0-3 & P0-4: match write-guard, renders/[jobId] access + share/gallery, dev/models prod block, private page redirect classification", async () => {
  const tmpRenders = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-p0-renders-"));
  const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-p0-uploads-"));
  const prevRenders = process.env.KANSHAN_RENDERS;
  const prevUploads = process.env.KANSHAN_UPLOADS_DIR;
  process.env.KANSHAN_RENDERS = tmpRenders;
  process.env.KANSHAN_UPLOADS_DIR = tmpUploads;

  try {
    // /dev/models production block
    assert.equal(isDevModelsAllowed("production"), false);
    assert.equal(isDevModelsAllowed("development"), true);

    // Demo home: unauthenticated match & match-set return 401 AUTH_REQUIRED; authenticated return 403 (read-only)
    const demo = await store.createHome({
      name: "P0 Demo Match Guard",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      isDemo: true,
    });
    const mResUnauth = await matchPOST(
      new Request(`http://localhost/api/designs/${demo.design.id}/match`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "oak sofa" }),
      }),
      { params: Promise.resolve({ id: demo.design.id }) },
    );
    assert.equal(mResUnauth.status, 401);

    const msResUnauth = await matchSetPOST(
      new Request(`http://localhost/api/designs/${demo.design.id}/match-set`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "1x oak sofa $1000" }),
      }),
      { params: Promise.resolve({ id: demo.design.id }) },
    );
    assert.equal(msResUnauth.status, 401);

    // Private home render access & page classification
    const regA = registerUser("p0_render_owner", "Password123!");
    const regB = registerUser("p0_render_other", "Password123!");
    assert.equal(regA.ok && regB.ok, true);
    const userAId = regA.ok ? regA.user.id : "";
    const cookieA = `kanshan_auth=${createAuthSession(userAId, false).token}`;
    const cookieB = `kanshan_auth=${createAuthSession(regB.ok ? regB.user.id : "", false).token}`;

    const mResAuthed = await matchPOST(
      new Request(`http://localhost/api/designs/${demo.design.id}/match`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieA },
        body: JSON.stringify({ text: "oak sofa" }),
      }),
      { params: Promise.resolve({ id: demo.design.id }) },
    );
    assert.equal(mResAuthed.status, 403);

    const msResAuthed = await matchSetPOST(
      new Request(`http://localhost/api/designs/${demo.design.id}/match-set`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieA },
        body: JSON.stringify({ text: "1x oak sofa $1000" }),
      }),
      { params: Promise.resolve({ id: demo.design.id }) },
    );
    assert.equal(msResAuthed.status, 403);

    const priv = await store.createHome({
      name: "Private Render Home",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      userId: userAId,
    });
    const job = saveRenderArtifact({
      designId: priv.design.id,
      roomId: "living",
      quality: "preview",
      pngBuffer: makeTinyPng(),
    });

    // Outsider & unauthenticated get 404 on render metadata and image
    assert.equal(
      (await renderJobGET(new Request(`http://localhost/api/renders/${job.id}`), { params: Promise.resolve({ jobId: job.id }) })).status,
      404,
    );
    assert.equal(
      (await renderImageGET(new Request(`http://localhost/api/renders/${job.id}/image`, { headers: { cookie: cookieB } }), { params: Promise.resolve({ jobId: job.id }) })).status,
      404,
    );

    // Owner gets 200 with private cache header
    const ownerJobRes = await renderJobGET(
      new Request(`http://localhost/api/renders/${job.id}`, { headers: { cookie: cookieA } }),
      { params: Promise.resolve({ jobId: job.id }) },
    );
    assert.equal(ownerJobRes.status, 200);
    const ownerImgRes = await renderImageGET(
      new Request(`http://localhost/api/renders/${job.id}/image`, { headers: { cookie: cookieA } }),
      { params: Promise.resolve({ jobId: job.id }) },
    );
    assert.equal(ownerImgRes.status, 200);
    assert.match(ownerImgRes.headers.get("cache-control") ?? "", /private/);

    // Share token allows public render image access for /s/[token]
    const shareTok = store.shareToken(priv.design.id);
    const shareImgRes = await renderImageGET(
      new Request(`http://localhost/api/renders/${job.id}/image?share=${shareTok}`),
      { params: Promise.resolve({ jobId: job.id }) },
    );
    assert.equal(shareImgRes.status, 200);

    // Gallery flag allows public render image access for /e/[id]
    await store.updateDesign(priv.design.id, (d) => ({ ...d, gallery: { sharedAt: Date.now() } }));
    const galImgRes = await renderImageGET(
      new Request(`http://localhost/api/renders/${job.id}/image`),
      { params: Promise.resolve({ jobId: job.id }) },
    );
    assert.equal(galImgRes.status, 200);

    // Assets upload requires auth (401 unauthenticated; 403 authenticated on demo)
    const fd = new FormData();
    fd.set("kind", "texture");
    fd.set("file", new File([new Uint8Array(makeTinyPng())], "t.png", { type: "image/png" }));
    const unauthAsset = await assetsPOST(
      new Request(`http://localhost/api/designs/${demo.design.id}/assets`, { method: "POST", body: fd }),
      { params: Promise.resolve({ id: demo.design.id }) },
    );
    assert.equal(unauthAsset.status, 401);

    const authedDemoAsset = await assetsPOST(
      new Request(`http://localhost/api/designs/${demo.design.id}/assets`, { method: "POST", headers: { cookie: cookieA }, body: fd }),
      { params: Promise.resolve({ id: demo.design.id }) },
    );
    assert.equal(authedDemoAsset.status, 403); // demo read-only

    const anonH = await store.createHome({ name: "Anon Asset Home", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm" });
    const unauthAssetAnon = await assetsPOST(
      new Request(`http://localhost/api/designs/${anonH.design.id}/assets`, { method: "POST", body: fd }),
      { params: Promise.resolve({ id: anonH.design.id }) },
    );
    assert.equal(unauthAssetAnon.status, 401);
    assert.equal(((await unauthAssetAnon.json()) as { code?: string }).code, "AUTH_REQUIRED");

    // P0-4 & P1-9: Private page classification (unauthenticated non-demo IDs uniformly return login_required to prevent ID enumeration)
    assert.equal(await classifyHomePageAccess(new Request("http://localhost"), priv.home.id), "login_required");
    assert.equal(await classifyDesignPageAccess(new Request("http://localhost"), priv.design.id), "login_required");
    assert.equal(await classifyHomePageAccess(new Request("http://localhost", { headers: { cookie: cookieB } }), priv.home.id), "missing");
    assert.equal(await classifyDesignPageAccess(new Request("http://localhost", { headers: { cookie: cookieB } }), priv.design.id), "missing");
    assert.equal(await classifyHomePageAccess(new Request("http://localhost", { headers: { cookie: cookieA } }), priv.home.id), "ok");
    assert.equal(await classifyDesignPageAccess(new Request("http://localhost", { headers: { cookie: cookieA } }), priv.design.id), "ok");
    assert.equal(await classifyHomePageAccess(new Request("http://localhost"), demo.home.id), "ok");
    assert.equal(await classifyHomePageAccess(new Request("http://localhost"), "nonexistent01"), "login_required");
    assert.equal(await classifyHomePageAccess(new Request("http://localhost", { headers: { cookie: cookieA } }), "nonexistent01"), "missing");
  } finally {
    if (prevRenders === undefined) delete process.env.KANSHAN_RENDERS;
    else process.env.KANSHAN_RENDERS = prevRenders;
    if (prevUploads === undefined) delete process.env.KANSHAN_UPLOADS_DIR;
    else process.env.KANSHAN_UPLOADS_DIR = prevUploads;
    fs.rmSync(tmpRenders, { recursive: true, force: true });
    fs.rmSync(tmpUploads, { recursive: true, force: true });
  }
});
