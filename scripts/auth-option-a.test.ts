// Item #124 — Option A Enforcement ("没有登录的用户是不允许操作的") Backend Security Regression Test
// Verifies ALL 25 hardened mutation/compute/LLM/upload/render/quote/clone handlers return 401 AUTH_REQUIRED without login,
// fail-open session.ts bypasses are closed, GET /api/homes returns demo-only for guests, and GET /zhihu forces offline mode.
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import * as store from "../src/lib/home/store";
import { assertHomeAccess, classifyHomePageAccess } from "../src/lib/session";
import { getZhihuOAuthStatus } from "../src/lib/zhihuOAuth";

import { GET as homesGET, POST as homesPOST } from "../src/app/api/homes/route";
import { GET as homeGET, PATCH as homePATCH, DELETE as homeDELETE } from "../src/app/api/homes/[id]/route";
import { POST as homeClonePOST } from "../src/app/api/homes/[id]/clone/route";
import { POST as homeStarterPOST } from "../src/app/api/homes/[id]/starter/route";
import { POST as designsPOST } from "../src/app/api/designs/route";
import { PATCH as designPATCH, DELETE as designDELETE } from "../src/app/api/designs/[id]/route";
import { POST as chatPOST } from "../src/app/api/designs/[id]/chat/route";
import { POST as aiRenderPOST } from "../src/app/api/designs/[id]/ai-render/route";
import { POST as rendersPOST } from "../src/app/api/designs/[id]/renders/route";
import { POST as floorplanImportPOST } from "../src/app/api/floorplan/import/route";
import { POST as freightQuotePOST, DELETE as freightQuoteDELETE } from "../src/app/api/designs/[id]/freight-quote/route";
import { POST as renoQuotePOST, DELETE as renoQuoteDELETE } from "../src/app/api/designs/[id]/reno-quote/route";
import { POST as matchPOST } from "../src/app/api/designs/[id]/match/route";
import { POST as matchSetPOST } from "../src/app/api/designs/[id]/match-set/route";
import { DELETE as assetsDELETE } from "../src/app/api/designs/[id]/assets/route";
import { POST as placePOST } from "../src/app/api/designs/[id]/place/route";
import { POST as quotesPOST } from "../src/app/api/designs/[id]/quotes/route";
import { GET as variantsGET, POST as variantsPOST } from "../src/app/api/designs/[id]/variants/route";
import { POST as glossPOST } from "../src/app/api/gloss/route";
import { POST as shareFeedbackPOST } from "../src/app/api/share/[token]/feedback/route";
import { POST as rfqReplyPOST } from "../src/app/api/rfq/[token]/route";
import { GET as zhihuGET } from "../src/app/api/designs/[id]/zhihu/route";
import { GET as authMeGET } from "../src/app/api/auth/me/route";
import { POST as judgeSessionPOST } from "../src/app/api/auth/judge-session/route";

test("Option A: ALL 25 mutation/compute/LLM/upload/render/quote/clone handlers return 401 without login", async () => {
  const demo = await store.createHome({
    name: "Option A Official Demo",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    isDemo: true,
  });
  const shareTok = store.shareToken(demo.design.id);

  const checks: Array<[string, Promise<Response>]> = [
    ["POST /api/homes", homesPOST(new Request("http://localhost/api/homes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "X", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }) }))],
    ["POST /api/homes/[id]/clone", homeClonePOST(new Request(`http://localhost/api/homes/${demo.home.id}/clone`, { method: "POST" }), { params: Promise.resolve({ id: demo.home.id }) })],
    ["PATCH /api/homes/[id]", homePATCH(new Request(`http://localhost/api/homes/${demo.home.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Hack" }) }), { params: Promise.resolve({ id: demo.home.id }) })],
    ["DELETE /api/homes/[id]", homeDELETE(new Request(`http://localhost/api/homes/${demo.home.id}`, { method: "DELETE" }), { params: Promise.resolve({ id: demo.home.id }) })],
    ["POST /api/homes/[id]/starter", homeStarterPOST(new Request(`http://localhost/api/homes/${demo.home.id}/starter`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ style: "japandi" }) }), { params: Promise.resolve({ id: demo.home.id }) })],
    ["POST /api/designs", designsPOST(new Request("http://localhost/api/designs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }) }))],
    ["PATCH /api/designs/[id]", designPATCH(new Request(`http://localhost/api/designs/${demo.design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Hack" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["DELETE /api/designs/[id]", designDELETE(new Request(`http://localhost/api/designs/${demo.design.id}`, { method: "DELETE" }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/designs/[id]/chat", chatPOST(new Request(`http://localhost/api/designs/${demo.design.id}/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "hi" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/designs/[id]/ai-render", aiRenderPOST(new Request(`http://localhost/api/designs/${demo.design.id}/ai-render`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "fast_render", style: "cream_wood" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/designs/[id]/renders", rendersPOST(new Request(`http://localhost/api/designs/${demo.design.id}/renders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId: "living" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/floorplan/import", floorplanImportPOST(new Request("http://localhost/api/floorplan/import?format=dxf", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: "0\nEOF\n" }))],
    ["POST /api/designs/[id]/freight-quote", freightQuotePOST(new Request(`http://localhost/api/designs/${demo.design.id}/freight-quote`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "test" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["DELETE /api/designs/[id]/freight-quote", freightQuoteDELETE(new Request(`http://localhost/api/designs/${demo.design.id}/freight-quote?qid=1`, { method: "DELETE" }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/designs/[id]/reno-quote", renoQuotePOST(new Request(`http://localhost/api/designs/${demo.design.id}/reno-quote`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "test" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["DELETE /api/designs/[id]/reno-quote", renoQuoteDELETE(new Request(`http://localhost/api/designs/${demo.design.id}/reno-quote?quote=1`, { method: "DELETE" }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/designs/[id]/match", matchPOST(new Request(`http://localhost/api/designs/${demo.design.id}/match`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "sofa" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/designs/[id]/match-set", matchSetPOST(new Request(`http://localhost/api/designs/${demo.design.id}/match-set`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "sofa $1000" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["DELETE /api/designs/[id]/assets", assetsDELETE(new Request(`http://localhost/api/designs/${demo.design.id}/assets?assetId=abc12345`, { method: "DELETE" }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/designs/[id]/place", placePOST(new Request(`http://localhost/api/designs/${demo.design.id}/place`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: "SOF-JP-3" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/designs/[id]/quotes", quotesPOST(new Request(`http://localhost/api/designs/${demo.design.id}/quotes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rfqNo: "01", mode: "text", text: "test" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/designs/[id]/variants", variantsPOST(new Request(`http://localhost/api/designs/${demo.design.id}/variants`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "save" }) }), { params: Promise.resolve({ id: demo.design.id }) })],
    ["GET /api/designs/[id]/variants?target=10000", variantsGET(new Request(`http://localhost/api/designs/${demo.design.id}/variants?target=10000`), { params: Promise.resolve({ id: demo.design.id }) })],
    ["POST /api/gloss", glossPOST(new Request("http://localhost/api/gloss", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "测试", lang: "en" }) }))],
    ["POST /api/share/[token]/feedback", shareFeedbackPOST(new Request(`http://localhost/api/share/${shareTok}/feedback`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: "SOF-JP-3", vote: "up" }) }), { params: Promise.resolve({ token: shareTok }) })],
    ["POST /api/rfq/[token]", rfqReplyPOST(new Request("http://localhost/api/rfq/some-token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines: [] }) }), { params: Promise.resolve({ token: "some-token" }) })],
  ];

  for (const [label, promise] of checks) {
    const res = await promise;
    assert.equal(res.status, 401, `${label} must return 401 without login (got ${res.status})`);
  }
});

test("Option A: session.ts closes fail-open bypass; GET /api/homes returns demo-only for guests; /api/auth/me quotas=null; /zhihu forces offline for guests", async () => {
  const prevSandbox = process.env.SANDBOX_MODE;
  delete process.env.SANDBOX_MODE; // Explicitly verify fail-open is closed EVEN when SANDBOX_MODE is unset!
  try {
    const demo = await store.createHome({
      name: "Demo Public",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      isDemo: true,
    });
    const unowned = await store.createHome({
      name: "Unowned Private Legacy",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
    });
    const anonSidHome = await store.createHome({
      name: "Anon SID Legacy",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      ownerSid: "deadbeefdeadbeefdeadbeefdeadbeef",
    });

    // Fail-open closed: no-cookie caller CANNOT read unowned or anon-sid homes!
    assert.equal((await assertHomeAccess(new Request("http://localhost"), unowned.home.id, "read"))?.status, 404);
    assert.equal((await assertHomeAccess(new Request("http://localhost"), anonSidHome.home.id, "read"))?.status, 404);
    assert.equal(
      (await assertHomeAccess(new Request("http://localhost", { headers: { cookie: "kanshan_sid=deadbeefdeadbeefdeadbeefdeadbeef" } }), anonSidHome.home.id, "read"))?.status,
      404,
    );
    assert.equal(await classifyHomePageAccess(new Request("http://localhost"), unowned.home.id), "login_required");
    assert.equal(await classifyHomePageAccess(new Request("http://localhost"), anonSidHome.home.id), "login_required");

    // Official demo remains readable for guests (passive read-only browse)
    assert.equal(await assertHomeAccess(new Request("http://localhost"), demo.home.id, "read"), null);
    assert.equal(await classifyHomePageAccess(new Request("http://localhost"), demo.home.id), "ok");

    // GET /api/homes without auth returns ONLY isDemo=true homes
    const guestHomesRes = await homesGET(new Request("http://localhost/api/homes"));
    assert.equal(guestHomesRes.status, 200);
    const guestHomes = ((await guestHomesRes.json()) as { homes: { id: string; isDemo?: boolean }[] }).homes;
    assert.ok(guestHomes.length >= 1);
    assert.ok(guestHomes.every((h) => h.isDemo === true), "Guest GET /api/homes must return ONLY isDemo=true homes");
    assert.ok(!guestHomes.some((h) => h.id === unowned.home.id || h.id === anonSidHome.home.id));

    // GET /api/auth/me returns quotas: null
    const meJson = (await (await authMeGET(new Request("http://localhost/api/auth/me"))).json()) as { user: unknown; quotas: unknown };
    assert.equal(meJson.user, null);
    assert.equal(meJson.quotas, null);

    // GET /api/designs/[id]/zhihu forces offline mode when unauthenticated (never burns live Zhihu API quota)
    const zhRes = await zhihuGET(
      new Request(`http://localhost/api/designs/${demo.design.id}/zhihu?signals=1&questions=1`),
      { params: Promise.resolve({ id: demo.design.id }) },
    );
    assert.equal(zhRes.status, 200);
    const zhJson = (await zhRes.json()) as { available: boolean; auditSource?: string };
    assert.equal(zhJson.available, false);
    assert.equal(zhJson.auditSource, "gate_self_check");

    // Authenticated owner still reads own private home seamlessly
    const { user } = createIsolatedJudgeUser();
    const cookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
    const owned = await store.createHome({
      name: "Owned Private Home",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      userId: user.id,
    });
    const readOwn = await homeGET(
      new Request(`http://localhost/api/homes/${owned.home.id}`, { headers: { cookie } }),
      { params: Promise.resolve({ id: owned.home.id }) },
    );
    assert.equal(readOwn.status, 200);
  } finally {
    if (prevSandbox !== undefined) process.env.SANDBOX_MODE = prevSandbox;
  }
});

test("Item #140: POST /api/auth/judge-session returns 403 JUDGE_PASSWORDLESS_DISABLED by default, UI has ZERO passwordless judge buttons, and Zhihu OAuth supports CLIENT_ID/SECRET aliases", async () => {
  const prevFlag = process.env.ALLOW_E2E_JUDGE_SESSION;
  delete process.env.ALLOW_E2E_JUDGE_SESSION;
  try {
    // 1. Default (unset) returns HTTP 403 JUDGE_PASSWORDLESS_DISABLED
    const resDefault = await judgeSessionPOST(
      new Request("http://localhost/api/auth/judge-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    assert.equal(resDefault.status, 403);
    assert.equal(resDefault.headers.get("set-cookie"), null);
    const bodyDefault = (await resDefault.json()) as { error?: string; code?: string };
    assert.equal(bodyDefault.code, "JUDGE_PASSWORDLESS_DISABLED");
    assert.equal(bodyDefault.error, "已关闭评委免密通道，请使用知乎账号登录。");

    // 2. Non-"1" values also return 403
    process.env.ALLOW_E2E_JUDGE_SESSION = "0";
    const resZero = await judgeSessionPOST(
      new Request("http://localhost/api/auth/judge-session", { method: "POST" }),
    );
    assert.equal(resZero.status, 403);
    assert.equal(((await resZero.json()) as { code?: string }).code, "JUDGE_PASSWORDLESS_DISABLED");
  } finally {
    if (prevFlag === undefined) delete process.env.ALLOW_E2E_JUDGE_SESSION;
    else process.env.ALLOW_E2E_JUDGE_SESSION = prevFlag;
  }

  // 3. Zero passwordless judge-sandbox buttons or copy in LoginPage.tsx, AuthModal.tsx, HomesPage.tsx & Studio.tsx
  const root = process.cwd();
  const loginSrc = fs.readFileSync(path.join(root, "src/components/home/LoginPage.tsx"), "utf8");
  const authModalSrc = fs.readFileSync(path.join(root, "src/components/auth/AuthModal.tsx"), "utf8");
  const homesSrc = fs.readFileSync(path.join(root, "src/components/home/HomesPage.tsx"), "utf8");
  const studioSrc = fs.readFileSync(path.join(root, "src/components/home/Studio.tsx"), "utf8");

  for (const [name, src] of [
    ["LoginPage.tsx", loginSrc],
    ["AuthModal.tsx", authModalSrc],
  ] as const) {
    for (const forbidden of [
      "judge-session-btn",
      "auth-modal-judge-btn",
      "/api/auth/judge-session",
      "评委 / 体验官免密极速通道",
      "评委 / 体验官一键独立沙盒",
      "一键开启独立体验沙盒",
      "免密隔离",
      "免密秒进",
    ]) {
      assert.ok(!src.includes(forbidden), `${name} must NOT contain "${forbidden}"`);
    }
    assert.ok(src.includes("知乎账号一键登录"), `${name} must display Zhihu OAuth CTA`);
    assert.ok(!src.includes("ZHIHU_OAUTH_CLIENT_ID / SECRET"), `${name} must NOT expose outdated ZHIHU_OAUTH_CLIENT_ID / SECRET to end users`);
    assert.ok(src.includes("missingEnv"), `${name} must consume real missingEnv from /api/auth/zhihu/status`);
  }

  assert.ok(!homesSrc.includes("评委一键"), "HomesPage.tsx must not contain 评委一键 copy");
  assert.ok(!homesSrc.includes("独立沙盒"), "HomesPage.tsx must not contain 独立沙盒 copy");
  assert.ok(!studioSrc.includes("/api/auth/judge-session"), "Studio.tsx must never call /api/auth/judge-session");
  assert.ok(!studioSrc.includes("评委一键"), "Studio.tsx must not contain 评委一键 copy");
  assert.ok(!studioSrc.includes("独立沙盒"), "Studio.tsx must not contain 独立沙盒 copy");

  // 4. Zhihu OAuth config accepts ZHIHU_OAUTH_CLIENT_ID / ZHIHU_OAUTH_CLIENT_SECRET aliases
  const aliasStatus = getZhihuOAuthStatus({
    ZHIHU_OAUTH_CLIENT_ID: "zhihu_client_alias_1",
    ZHIHU_OAUTH_CLIENT_SECRET: "zhihu_secret_alias_1",
    ZHIHU_OAUTH_REDIRECT_URI: "https://kanshan.example.com/api/auth/zhihu/callback",
  });
  assert.equal(aliasStatus.configured, true);
  assert.deepEqual(aliasStatus.missingEnv, []);
});
