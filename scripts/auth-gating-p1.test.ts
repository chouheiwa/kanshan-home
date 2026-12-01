// P1 分层登录拦截 + 匿名免费体验额度 + 全站账号菜单与登录页清理回归测试
// 运行：npx tsx --test scripts/auth-gating-p1.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";
process.env.LLM_API_KEY = "";

import { AUTH_COOKIE, createAuthSession, registerUser } from "../src/lib/auth";
import { ANON_QUOTA_LIMITS, getAnonQuotasSnapshot } from "../src/lib/anonQuota";
import { db } from "../src/lib/db";
import * as store from "../src/lib/home/store";
import { runTool } from "../src/lib/agent/tools";
import { GET as getAuthMe } from "../src/app/api/auth/me/route";
import { GET as getHomes, POST as postHome } from "../src/app/api/homes/route";
import { POST as postHomeDesign } from "../src/app/api/homes/[id]/designs/route";
import { POST as postChat } from "../src/app/api/designs/[id]/chat/route";
import { POST as postRender } from "../src/app/api/designs/[id]/renders/route";
import { POST as postAiRender } from "../src/app/api/designs/[id]/ai-render/route";
import { POST as postFloorplanImport } from "../src/app/api/floorplan/import/route";
import { POST as postFreightQuote } from "../src/app/api/designs/[id]/freight-quote/route";
import { POST as postMatch } from "../src/app/api/designs/[id]/match/route";
import { GET as getShare, DELETE as deleteShare } from "../src/app/api/designs/[id]/share/route";
import { PATCH as patchDesign } from "../src/app/api/designs/[id]/route";
import { PATCH as patchQuotes } from "../src/app/api/designs/[id]/quotes/route";
import { POST as postFactoryReview } from "../src/app/api/designs/[id]/factory-review/route";
import { POST as postEstateGroup } from "../src/app/api/estates/[id]/groups/route";
import { GET as getGroup, POST as postGroup, DELETE as deleteGroup } from "../src/app/api/groups/[gid]/route";
import { GET as getCatalog } from "../src/app/api/catalog/route";
import { GET as getEstates } from "../src/app/api/estates/route";
import { POST as postShareFeedback } from "../src/app/api/share/[token]/feedback/route";
import { SAMPLE_FREIGHT_QUOTE } from "../src/lib/home/freightQuote";
import type { FactoryQuote } from "../src/lib/home/types";

function makeSid(hexPrefix: string) {
  return (hexPrefix + "0".repeat(32)).slice(0, 32);
}

function makeUserCookie(username: string, displayName: string) {
  const reg = registerUser(username, "pass1234", displayName);
  assert.ok(reg.ok, `registerUser(${username}) failed`);
  return {
    user: reg.user,
    cookie: `${AUTH_COOKIE}=${createAuthSession(reg.user.id).token}`,
  };
}

test("P1-1: Migration v16 anon_quotas table & /api/auth/me returns quotas + issues kanshan_sid", async () => {
  const tables = db()
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'anon_quotas'")
    .all() as { name: string }[];
  assert.equal(tables.length, 1, "anon_quotas table should exist from Migration v16");

  const res = await getAuthMe(new Request("http://localhost/api/auth/me"));
  assert.equal(res.status, 200);
  const setCookie = res.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /kanshan_sid=/, "Unauthenticated /api/auth/me should issue kanshan_sid");
  const json = (await res.json()) as {
    user: unknown;
    quotas: { homes: { limit: number }; chat: { limit: number }; render: { limit: number } };
  };
  assert.equal(json.user, null);
  assert.equal(json.quotas.homes.limit, ANON_QUOTA_LIMITS.homes);
  assert.equal(json.quotas.chat.limit, ANON_QUOTA_LIMITS.chat);
  assert.equal(json.quotas.render.limit, ANON_QUOTA_LIMITS.render);
});

test("P1-2.1: Anonymous visitor gets 1 free home; 2nd home & extra plan return 401 AUTH_REQUIRED; logged-in unlimited", async () => {
  const sid = makeSid("a10000000001");
  const first = await postHome(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
      body: JSON.stringify({ name: "Anon First Home", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
    }),
  );
  assert.equal(first.status, 200);
  const firstBody = (await first.json()) as { home: { id: string }; design: { id: string } };

  // 2nd anonymous home -> 401 AUTH_REQUIRED (quotaKey: "homes")
  const second = await postHome(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
      body: JSON.stringify({ name: "Anon Second Home", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
    }),
  );
  assert.equal(second.status, 401);
  const secondBody = (await second.json()) as { code: string; quotaKey: string; limit: number; used: number };
  assert.equal(secondBody.code, "AUTH_REQUIRED");
  assert.equal(secondBody.quotaKey, "homes");
  assert.equal(secondBody.limit, 1);
  assert.equal(secondBody.used, 1);

  // Additional plan inside anonymous home -> 401 AUTH_REQUIRED
  const extraPlan = await postHomeDesign(
    new Request(`http://localhost/api/homes/${firstBody.home.id}/designs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
      body: JSON.stringify({ lang: "zh-Hans" }),
    }),
    { params: Promise.resolve({ id: firstBody.home.id }) },
  );
  assert.equal(extraPlan.status, 401);
  assert.equal(((await extraPlan.json()) as { code: string }).code, "AUTH_REQUIRED");

  // Logged-in user can create multiple homes & extra plans freely
  const { cookie } = makeUserCookie("p1_multi_home_user", "Multi Owner");
  const uHome1 = await postHome(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ name: "Owner Home 1", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
    }),
  );
  assert.equal(uHome1.status, 200);
  const uHome1Body = (await uHome1.json()) as { home: { id: string } };

  const uHome2 = await postHome(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ name: "Owner Home 2", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
    }),
  );
  assert.equal(uHome2.status, 200);

  const uPlan2 = await postHomeDesign(
    new Request(`http://localhost/api/homes/${uHome1Body.home.id}/designs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ lang: "zh-Hans" }),
    }),
    { params: Promise.resolve({ id: uHome1Body.home.id }) },
  );
  assert.equal(uPlan2.status, 200);
});

test("P1-2.2 & 2.3: Anonymous chat (3), render (1), floorplan (1), quote_audit (1) quotas enforce 401 AUTH_REQUIRED and bypass for logged-in users", async () => {
  const sid = makeSid("b20000000001");
  const { design } = await store.createHome({
    name: "Quota Test Home",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    ownerSid: sid,
  });

  // 1) AI Chat: 3 free successful turns -> 4th returns 401 AUTH_REQUIRED (failed LLM turns refund quota)
  const origFetch = globalThis.fetch;
  const origKey = process.env.LLM_API_KEY;
  process.env.LLM_API_KEY = "sk-test-p1-chat-quota";
  globalThis.fetch = (async () =>
    Response.json({
      choices: [{ message: { role: "assistant", content: "好的，已为您记录客厅设计偏好。" } }],
    })) as typeof fetch;
  try {
    for (let i = 1; i <= 3; i++) {
      const r = await postChat(
        new Request(`http://localhost/api/designs/${design.id}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
          body: JSON.stringify({ message: `Turn ${i}` }),
        }),
        { params: Promise.resolve({ id: design.id }) },
      );
      assert.equal(r.status, 200, `Chat turn ${i} should pass`);
      await r.text(); // drain stream
    }
    const chat4 = await postChat(
      new Request(`http://localhost/api/designs/${design.id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
        body: JSON.stringify({ message: "Turn 4" }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    );
    assert.equal(chat4.status, 401);
    const chat4Body = (await chat4.json()) as { code: string; quotaKey: string; limit: number; used: number };
    assert.equal(chat4Body.code, "AUTH_REQUIRED");
    assert.equal(chat4Body.quotaKey, "chat");
    assert.equal(chat4Body.limit, 3);
    assert.equal(chat4Body.used, 3);
  } finally {
    globalThis.fetch = origFetch;
    process.env.LLM_API_KEY = origKey ?? "";
  }

  // 2) Render: 1 free render -> 2nd (ai-render) returns 401 AUTH_REQUIRED
  const r1 = await postRender(
    new Request(`http://localhost/api/designs/${design.id}/renders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
      body: JSON.stringify({ roomId: "living", quality: "preview" }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(r1.status, 200);

  const r2 = await postAiRender(
    new Request(`http://localhost/api/designs/${design.id}/ai-render`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
      body: JSON.stringify({
        kind: "fast_render",
        roomId: "living",
        style: "cream_wood",
        sourceImageDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(r2.status, 401);
  const r2Body = (await r2.json()) as { code: string; quotaKey: string; limit: number };
  assert.equal(r2Body.code, "AUTH_REQUIRED");
  assert.equal(r2Body.quotaKey, "render");
  assert.equal(r2Body.limit, 1);

  // 3) Quote audit & match (shared quota = 1): 1st freight-quote succeeds -> 2nd match returns 401
  const q1 = await postFreightQuote(
    new Request(`http://localhost/api/designs/${design.id}/freight-quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
      body: JSON.stringify({ text: SAMPLE_FREIGHT_QUOTE }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(q1.status, 200);

  const q2 = await postMatch(
    new Request(`http://localhost/api/designs/${design.id}/match`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
      body: JSON.stringify({ text: "实木三人沙发 220cm" }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(q2.status, 401);
  const q2Body = (await q2.json()) as { code: string; quotaKey: string };
  assert.equal(q2Body.code, "AUTH_REQUIRED");
  assert.equal(q2Body.quotaKey, "quote_audit");

  // 4) Floorplan import (quota = 1): 1st consumes quota -> 2nd returns 401
  const minimalDxf = [
    "0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC",
    "0", "SECTION", "2", "ENTITIES",
    "0", "LWPOLYLINE", "8", "ROOM_LIVING", "90", "4", "70", "1",
    "10", "0", "20", "0",
    "10", "4000", "20", "0",
    "10", "4000", "20", "-4000",
    "10", "0", "20", "-4000",
    "0", "ENDSEC", "0", "EOF",
  ].join("\n");
  const fp1 = await postFloorplanImport(
    new Request("http://localhost/api/floorplan/import?format=dxf", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", cookie: `kanshan_sid=${sid}` },
      body: minimalDxf,
    }),
  );
  assert.equal(fp1.status, 200);

  const fp2 = await postFloorplanImport(
    new Request("http://localhost/api/floorplan/import?format=dxf", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", cookie: `kanshan_sid=${sid}` },
      body: minimalDxf,
    }),
  );
  assert.equal(fp2.status, 401);
  assert.equal(((await fp2.json()) as { quotaKey: string }).quotaKey, "floorplan");

  // Snapshot reflects all consumed anonymous quotas cleanly
  const snap = getAnonQuotasSnapshot(sid);
  assert.equal(snap.chat.used, 3);
  assert.equal(snap.chat.remaining, 0);
  assert.equal(snap.render.used, 1);
  assert.equal(snap.quote_audit.used, 1);
  assert.equal(snap.floorplan.used, 1);

  // Claim home and verify logged-in user bypasses quotas
  const { user: u, cookie } = makeUserCookie("p1_quota_bypass", "Quota Bypass User");
  store.claimAnonymousHomesForUser(sid, u.id);

  const authedMatch = await postMatch(
    new Request(`http://localhost/api/designs/${design.id}/match`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ text: "实木三人沙发 220cm" }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(authedMatch.status, 200);

  const authedFp = await postFloorplanImport(
    new Request("http://localhost/api/floorplan/import?format=dxf", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", cookie },
      body: minimalDxf,
    }),
  );
  assert.equal(authedFp.status, 200);
});

test("P1-2.4 & P1-3.1: L1 strong gating (share, gallery, accept quote, review, group orders) returns 401 without login and succeeds with login", async () => {
  const sid = makeSid("c30000000001");
  const { home, design } = await store.createHome({
    name: "L1 Gate Home",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
    ownerSid: sid,
  });
  await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, { design, zhihuCalls: 1 });
  const factory = "Shunde Mulin Furniture (sample)";
  const q: FactoryQuote = { rfqNo: "01", factory, createdAt: Date.now(), source: "form", lines: [{ itemId: "SOF-JP-3", unitCny: 3100 }], accepted: false };
  design.quotes = [q];
  await store.saveDesign(design);

  // All L1 / L2-login-only endpoints reject unauthenticated visitors with 401 AUTH_REQUIRED
  const unauthChecks = [
    await getShare(
      new Request(`http://localhost/api/designs/${design.id}/share`, { headers: { cookie: `kanshan_sid=${sid}` } }),
      { params: Promise.resolve({ id: design.id }) },
    ),
    await deleteShare(
      new Request(`http://localhost/api/designs/${design.id}/share`, { method: "DELETE", headers: { cookie: `kanshan_sid=${sid}` } }),
      { params: Promise.resolve({ id: design.id }) },
    ),
    await patchDesign(
      new Request(`http://localhost/api/designs/${design.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
        body: JSON.stringify({ gallery: true }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    ),
    await patchQuotes(
      new Request(`http://localhost/api/designs/${design.id}/quotes`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
        body: JSON.stringify({ rfqNo: "01", accepted: true }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    ),
    await postFactoryReview(
      new Request(`http://localhost/api/designs/${design.id}/factory-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
        body: JSON.stringify({ factory, rating: 5, tags: ["onTime"], comment: "good" }),
      }),
      { params: Promise.resolve({ id: design.id }) },
    ),
    await postEstateGroup(
      new Request("http://localhost/api/estates/sg-tengah-a/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
        body: JSON.stringify({ designId: design.id, cutoff: "2028-09-01" }),
      }),
      { params: Promise.resolve({ id: "sg-tengah-a" }) },
    ),
  ];
  for (const res of unauthChecks) {
    assert.equal(res.status, 401);
    const body = (await res.json()) as { code: string };
    assert.equal(body.code, "AUTH_REQUIRED");
  }

  // L3: Anonymous visitor CAN still edit their own home's non-gallery fields!
  const normalEdit = await patchDesign(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sid}` },
      body: JSON.stringify({ title: "My Anon Draft Plan" }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(normalEdit.status, 200);

  // Now login & claim -> share generate + revoke, accept quote, review, group start/join/leave all succeed!
  const { user: u, cookie } = makeUserCookie("p1_l1_owner", "L1 Owner");
  assert.equal(store.claimAnonymousHomesForUser(sid, u.id), 1);

  const share1 = await getShare(
    new Request(`http://localhost/api/designs/${design.id}/share`, { headers: { cookie } }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(share1.status, 200);
  const s1 = (await share1.json()) as { path: string };
  assert.match(s1.path, /^\/s\/[a-zA-Z0-9_-]+$/);
  const tok1 = s1.path.replace(/^\/s\//, "");

  // L3 regression: unauthenticated family member can submit feedback on shared link!
  const fbRes = await postShareFeedback(
    new Request(`http://localhost/api/share/${tok1}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: "SOF-JP-3", vote: "up", comment: "很好看" }),
    }),
    { params: Promise.resolve({ token: tok1 }) },
  );
  assert.equal(fbRes.status, 200);

  // Revoke rotates share token
  const share2 = await deleteShare(
    new Request(`http://localhost/api/designs/${design.id}/share`, { method: "DELETE", headers: { cookie } }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(share2.status, 200);
  const s2 = (await share2.json()) as { path: string };
  assert.notEqual(s2.path, s1.path);

  // Accept quote -> 200
  const acceptRes = await patchQuotes(
    new Request(`http://localhost/api/designs/${design.id}/quotes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ rfqNo: "01", accepted: true }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(acceptRes.status, 200);

  // Submit review -> 200
  const revRes = await postFactoryReview(
    new Request(`http://localhost/api/designs/${design.id}/factory-review`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ factory, rating: 5, tags: ["onTime"], comment: "靠谱" }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(revRes.status, 200);

  // Start group order -> 200; unauthenticated POST/DELETE group -> 401; unauthenticated GET group -> 200
  const grpStart = await postEstateGroup(
    new Request("http://localhost/api/estates/sg-tengah-a/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ designId: design.id, cutoff: "2028-09-01" }),
    }),
    { params: Promise.resolve({ id: "sg-tengah-a" }) },
  );
  assert.equal(grpStart.status, 200);
  const gid = ((await grpStart.json()) as { group: { id: string } }).group.id;

  const grpReadOpen = await getGroup(
    new Request(`http://localhost/api/groups/${gid}`),
    { params: Promise.resolve({ gid }) },
  );
  assert.equal(grpReadOpen.status, 200);

  const grpJoinUnauth = await postGroup(
    new Request(`http://localhost/api/groups/${gid}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ designId: design.id }),
    }),
    { params: Promise.resolve({ gid }) },
  );
  assert.equal(grpJoinUnauth.status, 401);

  const grpLeaveUnauth = await deleteGroup(
    new Request(`http://localhost/api/groups/${gid}?designId=${design.id}`, { method: "DELETE" }),
    { params: Promise.resolve({ gid }) },
  );
  assert.equal(grpLeaveUnauth.status, 401);

  const grpLeaveAuthed = await deleteGroup(
    new Request(`http://localhost/api/groups/${gid}?designId=${design.id}`, { method: "DELETE", headers: { cookie } }),
    { params: Promise.resolve({ gid }) },
  );
  assert.equal(grpLeaveAuthed.status, 200);

  // Verify L3 public browse APIs remain open without login
  assert.equal((await getHomes(new Request("http://localhost/api/homes"))).status, 200);
  assert.equal((await getCatalog()).status, 200);
  assert.equal((await getEstates()).status, 200);
  assert.ok(home.id);
});

test("P1-3.2 & Scope Guardrails: 2C converged to Zhihu + Judge Sandbox (zero 2C password/admin/fake OAuth), 2B Factory 4 roles intact, AccountMenu mounted across 6 pages", () => {
  const root = process.cwd();
  const loginSrc = fs.readFileSync(path.join(root, "src/components/home/LoginPage.tsx"), "utf8");
  // Fake Phone tab, Google button, and 2C admin/123456 quick-fill removed
  assert.ok(!loginSrc.includes("tabPhone"), "Fake phone tab should be removed from LoginPage.tsx");
  assert.ok(!loginSrc.includes("GoogleIcon"), "Fake GoogleIcon should be removed from LoginPage.tsx");
  assert.ok(!loginSrc.includes("Google 继续"), "Fake Google button copy should be removed from LoginPage.tsx");
  assert.ok(!loginSrc.includes("手机号登录"), "Fake phone login copy should be removed from LoginPage.tsx");
  assert.ok(!loginSrc.includes("123456"), "Shared 2C admin/123456 quick-fill must be removed from LoginPage.tsx");
  assert.ok(!loginSrc.includes("/api/auth/register"), "2C owner registration endpoint must be removed from LoginPage.tsx");

  // 2C Zhihu OAuth + 1-click isolated judge sandbox + 4 Foshan 2B factory role quick-fills MUST remain intact
  assert.ok(loginSrc.includes("login-zhihu-btn"), "Zhihu OAuth button must be present");
  assert.ok(loginSrc.includes("judge-session-btn"), "1-click isolated judge session button must be preserved");
  assert.ok(
    loginSrc.includes("foshan_boss") &&
      loginSrc.includes("foshan_quote") &&
      loginSrc.includes("foshan_prod") &&
      loginSrc.includes("foshan_b_boss"),
    "4 Foshan factory role quick-fills must be preserved",
  );

  const authModalSrc = fs.readFileSync(path.join(root, "src/components/auth/AuthModal.tsx"), "utf8");
  assert.ok(!authModalSrc.includes('type="password"'), "AuthModal must have zero password inputs");
  assert.ok(!authModalSrc.includes("123456"), "AuthModal must not contain admin/123456");
  assert.ok(authModalSrc.includes("auth-modal-zhihu"), "AuthModal must contain Zhihu OAuth button");
  assert.ok(authModalSrc.includes("auth-modal-judge-btn"), "AuthModal must contain 1-click judge sandbox button");
  assert.ok(authModalSrc.includes("/login?tab=factory"), "AuthModal must link to 2B factory portal");

  const factoryPortalSrc = fs.readFileSync(path.join(root, "src/components/home/FactoryPortal.tsx"), "utf8");
  for (const role of ["foshan_boss", "foshan_quote", "foshan_prod", "foshan_b_boss"]) {
    assert.ok(factoryPortalSrc.includes(role), `FactoryPortal.tsx must preserve demo card ${role}`);
  }

  // AccountMenu mounted across all 6 target pages
  const mountedFiles = [
    "src/components/home/HomesPage.tsx",
    "src/components/home/Studio.tsx",
    "src/components/home/NewHome.tsx",
    "src/components/home/ExportView.tsx",
    "src/app/e/[id]/page.tsx",
    "src/components/home/HelpPage.tsx",
  ];
  for (const rel of mountedFiles) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.ok(src.includes("<AccountMenu"), `${rel} must mount <AccountMenu />`);
  }
});
