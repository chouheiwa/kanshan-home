// S3 Final Sprint Workstream 1 综合回归测试：
// 1. SQLite WAL 并发配置 + Migration v15（homes.user_id 列与 idx_homes_user_id 索引）
// 2. 多评委并发隔离（已登录账号 user_id + 匿名访客 owner_sid + 官方只读示范屋 + 一键克隆）
// 3. 拼单接口跨访客越权拦截（POST/DELETE /api/groups/[gid] & POST /api/estates/[id]/groups）
// 4. 健康检查端点 GET /api/health 结构与零密钥/零 PII 验证
// 5. 仓库卫生清理、公网部署包与第三方开源合规声明文件验证
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createAuthSession, registerUser } from "../src/lib/auth";
import { db, SCHEMA_VERSION } from "../src/lib/db";
import { ensureDemoFactoryAccounts } from "../src/lib/factoryAuth";
import * as store from "../src/lib/home/store";
import { GET as getHealth } from "../src/app/api/health/route";
import { GET as getHomes, POST as postHome } from "../src/app/api/homes/route";
import { GET as getHome, PATCH as patchHome, DELETE as deleteHome } from "../src/app/api/homes/[id]/route";
import { POST as postClone } from "../src/app/api/homes/[id]/clone/route";
import { POST as postEstateGroup } from "../src/app/api/estates/[id]/groups/route";
import { GET as getGroup, POST as postGroup, DELETE as deleteGroup } from "../src/app/api/groups/[gid]/route";

function createLoggedInCookie(username: string): { userId: string; cookie: string } {
  const reg = registerUser(username, "judgePass123!", username);
  assert.equal(reg.ok, true, `register ${username} should succeed`);
  if (!reg.ok) throw new Error("unreachable");
  const { token } = createAuthSession(reg.user.id, false);
  return { userId: reg.user.id, cookie: `kanshan_auth=${token}` };
}

test("db: Migration v15 adds homes.user_id + idx_homes_user_id and enables WAL + busy_timeout + foreign_keys", () => {
  const conn = db();
  assert.ok(SCHEMA_VERSION >= 15, `SCHEMA_VERSION should be >= 15, got ${SCHEMA_VERSION}`);
  assert.equal(Number(conn.prepare("PRAGMA user_version").get()?.user_version), SCHEMA_VERSION);
  assert.equal(Number(conn.prepare("PRAGMA busy_timeout").get()?.timeout), 5000);
  assert.equal(Number(conn.prepare("PRAGMA foreign_keys").get()?.foreign_keys), 1);

  const cols = new Set(conn.prepare("PRAGMA table_info(homes)").all().map((r) => String(r.name)));
  assert.ok(cols.has("user_id"), "homes table must have user_id column");

  const indexes = new Set(conn.prepare("PRAGMA index_list(homes)").all().map((r) => String(r.name)));
  assert.ok(indexes.has("idx_homes_user_id"), "homes table must have idx_homes_user_id index");

  // Verify WAL journal_mode on a real file-backed SQLite database
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-wal-"));
  const tmpDb = path.join(tmpDir, "test.db");
  const prevDb = process.env.KANSHAN_DB;
  try {
    process.env.KANSHAN_DB = tmpDb;
    const fileConn = db();
    const modeRow = fileConn.prepare("PRAGMA journal_mode").get();
    assert.equal(String(modeRow?.journal_mode).toLowerCase(), "wal", "file-backed DB must run in WAL mode");
    assert.equal(Number(fileConn.prepare("PRAGMA busy_timeout").get()?.timeout), 5000);
    assert.equal(Number(fileConn.prepare("PRAGMA foreign_keys").get()?.foreign_keys), 1);
  } finally {
    process.env.KANSHAN_DB = prevDb;
    db(); // restore in-memory connection
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ownership: POST /api/homes & clone persist user_id even in local dev mode (SANDBOX_MODE unset)", async () => {
  const prevSandbox = process.env.SANDBOX_MODE;
  const prevPub = process.env.PUBLIC_ISOLATION;
  delete process.env.SANDBOX_MODE;
  delete process.env.PUBLIC_ISOLATION;
  try {
    const user = createLoggedInCookie("local_owner_1");
    const sid = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa1111";

    const createRes = await postHome(
      new Request("http://localhost/api/homes", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `${user.cookie}; kanshan_sid=${sid}` },
        body: JSON.stringify({ name: "Local Auth Home", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
      }),
    );
    assert.equal(createRes.status, 200);
    const created = (await createRes.json()) as { home: { id: string; userId?: string; ownerSid?: string } };
    assert.equal(created.home.userId, user.userId);
    assert.equal(created.home.ownerSid, sid);

    const row = db().prepare("SELECT user_id, owner_sid FROM homes WHERE id = ?").get(created.home.id);
    assert.equal(String(row?.user_id), user.userId);
    assert.equal(String(row?.owner_sid), sid);

    const cloneRes = await postClone(
      new Request(`http://localhost/api/homes/${created.home.id}/clone`, {
        method: "POST",
        headers: { cookie: `${user.cookie}; kanshan_sid=${sid}` },
      }),
      { params: Promise.resolve({ id: created.home.id }) },
    );
    assert.equal(cloneRes.status, 200);
    const cloned = (await cloneRes.json()) as { home: { id: string; userId?: string } };
    assert.equal(cloned.home.userId, user.userId);
    const cloneRow = db().prepare("SELECT user_id FROM homes WHERE id = ?").get(cloned.home.id);
    assert.equal(String(cloneRow?.user_id), user.userId);
  } finally {
    if (prevSandbox !== undefined) process.env.SANDBOX_MODE = prevSandbox;
    if (prevPub !== undefined) process.env.PUBLIC_ISOLATION = prevPub;
  }
});

test("isolation: multi-user + guest + read-only demo + clone works cleanly under SANDBOX_MODE=1 and PUBLIC_ISOLATION=1", async () => {
  const prevSandbox = process.env.SANDBOX_MODE;
  const prevPub = process.env.PUBLIC_ISOLATION;
  delete process.env.SANDBOX_MODE;
  process.env.PUBLIC_ISOLATION = "1";
  try {
    const demo = await store.createHome({
      name: "Official S3 Demo Home",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId: "sg-tengah-a",
      isDemo: true,
    });

    const userA = createLoggedInCookie("judge_alpha");
    const userB = createLoggedInCookie("judge_beta");
    const sharedBrowserSid = "bbbbbbbbbbbbbbbbbbbbbbbbbbbb2222";
    const guestSid = "cccccccccccccccccccccccccccc3333";

    // Unauthenticated POST /api/homes is strictly rejected (401 AUTH_REQUIRED)
    const preLoginBlocked = await postHome(
      new Request("http://localhost/api/homes", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `kanshan_sid=${sharedBrowserSid}` },
        body: JSON.stringify({ name: "Pre-Login Draft", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
      }),
    );
    assert.equal(preLoginBlocked.status, 401);
    const preLogin = await store.createHome({
      name: "Legacy Unclaimed Draft",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      ownerSid: sharedBrowserSid,
    });

    // Logged-in User A creates a private authenticated home
    const userARes = await postHome(
      new Request("http://localhost/api/homes", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `${userA.cookie}; kanshan_sid=${sharedBrowserSid}` },
        body: JSON.stringify({ name: "Judge Alpha Private Home", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", estateId: "sg-tengah-a" }),
      }),
    );
    assert.equal(userARes.status, 200);
    const homeA = (await userARes.json()) as { home: { id: string }; design: { id: string } };

    // User A sees own authenticated home + official demo home, and does NOT see unclaimed legacy home
    const listARes = await getHomes(
      new Request("http://localhost/api/homes", { headers: { cookie: `${userA.cookie}; kanshan_sid=${sharedBrowserSid}` } }),
    );
    const listA = (await listARes.json()) as { homes: { id: string }[]; sandbox: boolean };
    assert.equal(listA.sandbox, true);
    assert.ok(listA.homes.some((h) => h.id === homeA.home.id), "User A sees own authenticated home");
    assert.ok(!listA.homes.some((h) => h.id === preLogin.home.id), "Logged-in user must NOT read unclaimed legacy homes from shared browser sid");
    assert.ok(listA.homes.some((h) => h.id === demo.home.id), "User A sees official demo home");

    // Logged-in User B (even with the SAME browser sid!) must NEVER see or access User A's authenticated home OR unclaimed legacy home
    const listBRes = await getHomes(
      new Request("http://localhost/api/homes", { headers: { cookie: `${userB.cookie}; kanshan_sid=${sharedBrowserSid}` } }),
    );
    const listB = (await listBRes.json()) as { homes: { id: string }[] };
    assert.ok(!listB.homes.some((h) => h.id === homeA.home.id), "User B must NOT see User A's authenticated home");
    assert.ok(!listB.homes.some((h) => h.id === preLogin.home.id), "User B must NOT see unclaimed legacy home from shared browser sid");
    assert.ok(listB.homes.some((h) => h.id === demo.home.id), "User B sees official demo home");

    const bReadA = await getHome(
      new Request(`http://localhost/api/homes/${homeA.home.id}`, { headers: { cookie: `${userB.cookie}; kanshan_sid=${sharedBrowserSid}` } }),
      { params: Promise.resolve({ id: homeA.home.id }) },
    );
    assert.equal(bReadA.status, 404, "User B reading User A's home returns 404");

    const bPatchA = await patchHome(
      new Request(`http://localhost/api/homes/${homeA.home.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: `${userB.cookie}; kanshan_sid=${sharedBrowserSid}` },
        body: JSON.stringify({ name: "Hijacked" }),
      }),
      { params: Promise.resolve({ id: homeA.home.id }) },
    );
    assert.equal(bPatchA.status, 404, "User B editing User A's home returns 404");

    // Unauthenticated guest sees ONLY official demo homes (zero private or unclaimed legacy homes)
    const anonSameSidList = (await (
      await getHomes(new Request("http://localhost/api/homes", { headers: { cookie: `kanshan_sid=${sharedBrowserSid}` } }))
    ).json()) as { homes: { id: string }[] };
    assert.ok(!anonSameSidList.homes.some((h) => h.id === homeA.home.id), "Anonymous visitor cannot see logged-in User A's home");
    assert.ok(!anonSameSidList.homes.some((h) => h.id === preLogin.home.id), "Anonymous visitor cannot see private/unclaimed homes");
    assert.ok(anonSameSidList.homes.some((h) => h.id === demo.home.id), "Anonymous visitor sees official demo home");

    // Unauthenticated guest cannot clone demo (401 AUTH_REQUIRED)
    const guestCloneBlocked = await postClone(
      new Request(`http://localhost/api/homes/${demo.home.id}/clone`, { method: "POST", headers: { cookie: `kanshan_sid=${guestSid}` } }),
      { params: Promise.resolve({ id: demo.home.id }) },
    );
    assert.equal(guestCloneBlocked.status, 401);

    // Authenticated user cannot delete Demo (403), CAN clone Demo into own editable home
    const demoMutate = await deleteHome(
      new Request(`http://localhost/api/homes/${demo.home.id}`, { method: "DELETE", headers: { cookie: userA.cookie } }),
      { params: Promise.resolve({ id: demo.home.id }) },
    );
    assert.equal(demoMutate.status, 403, "Demo home cannot be deleted even by authenticated user in sandbox mode");

    const userBCloneRes = await postClone(
      new Request(`http://localhost/api/homes/${demo.home.id}/clone`, { method: "POST", headers: { cookie: userB.cookie } }),
      { params: Promise.resolve({ id: demo.home.id }) },
    );
    assert.equal(userBCloneRes.status, 200);
    const userBCloned = (await userBCloneRes.json()) as { home: { id: string; isDemo?: boolean } };
    assert.equal(userBCloned.home.isDemo, undefined);

    const userBEditOwn = await patchHome(
      new Request(`http://localhost/api/homes/${userBCloned.home.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: userB.cookie },
        body: JSON.stringify({ name: "User B Cloned Copy" }),
      }),
      { params: Promise.resolve({ id: userBCloned.home.id }) },
    );
    assert.equal(userBEditOwn.status, 200);
  } finally {
    if (prevSandbox === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prevSandbox;
    if (prevPub === undefined) delete process.env.PUBLIC_ISOLATION;
    else process.env.PUBLIC_ISOLATION = prevPub;
  }
});

test("security: group order APIs enforce design/home ownership across authenticated users, require login, & protect demo homes", async () => {
  const prev = process.env.SANDBOX_MODE;
  process.env.SANDBOX_MODE = "1";
  try {
    const { userId: userAId, cookie: cookieA } = createLoggedInCookie("group_owner_a");
    const { userId: userBId, cookie: cookieB } = createLoggedInCookie("group_owner_b");
    const estateId = "sg-tengah-a";
    const cutoff = "2028-06-15";

    const homeA = await store.createHome({
      name: "User A Estate Home",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId,
      userId: userAId,
    });
    const homeB = await store.createHome({
      name: "User B Estate Home",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId,
      userId: userBId,
    });
    const demoHome = await store.createHome({
      name: "Demo Estate Home",
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId,
      isDemo: true,
    });

    // Unauthenticated user cannot start a group order -> 401 AUTH_REQUIRED
    const unauthStart = await postEstateGroup(
      new Request(`http://localhost/api/estates/${estateId}/groups`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ designId: homeA.design.id, cutoff }),
      }),
      { params: Promise.resolve({ id: estateId }) },
    );
    assert.equal(unauthStart.status, 401, "Unauthenticated user must login to start group order");

    // User B tries to start a group order using User A's private design -> 404
    const startByBWithA = await postEstateGroup(
      new Request(`http://localhost/api/estates/${estateId}/groups`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieB },
        body: JSON.stringify({ designId: homeA.design.id, cutoff }),
      }),
      { params: Promise.resolve({ id: estateId }) },
    );
    assert.equal(startByBWithA.status, 404, "User B cannot start a group order using User A's private design");

    // User B tries to start a group order using read-only Demo design -> 403
    const startWithDemo = await postEstateGroup(
      new Request(`http://localhost/api/estates/${estateId}/groups`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieB },
        body: JSON.stringify({ designId: demoHome.design.id, cutoff }),
      }),
      { params: Promise.resolve({ id: estateId }) },
    );
    assert.equal(startWithDemo.status, 403, "Demo home cannot be enrolled in a group order");

    // User A legitimately starts a group order with their own design -> 200
    const startByA = await postEstateGroup(
      new Request(`http://localhost/api/estates/${estateId}/groups`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieA },
        body: JSON.stringify({ designId: homeA.design.id, cutoff }),
      }),
      { params: Promise.resolve({ id: estateId }) },
    );
    assert.equal(startByA.status, 200);
    const gid = ((await startByA.json()) as { group: { id: string } }).group.id;

    // User A tries to enroll User B's private design into the group -> 404
    const enrollBByA = await postGroup(
      new Request(`http://localhost/api/groups/${gid}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieA },
        body: JSON.stringify({ designId: homeB.design.id }),
      }),
      { params: Promise.resolve({ gid }) },
    );
    assert.equal(enrollBByA.status, 404, "User A cannot enroll User B's private design");

    // User B tries to snoop User A's membership via GET ?designId= -> 404
    const snoopAByB = await getGroup(
      new Request(`http://localhost/api/groups/${gid}?designId=${homeA.design.id}`, {
        headers: { cookie: cookieB },
      }),
      { params: Promise.resolve({ gid }) },
    );
    assert.equal(snoopAByB.status, 404, "User B cannot snoop User A's group membership");

    // User B tries to remove User A from the group -> 404
    const removeAByB = await deleteGroup(
      new Request(`http://localhost/api/groups/${gid}?designId=${homeA.design.id}`, {
        method: "DELETE",
        headers: { cookie: cookieB },
      }),
      { params: Promise.resolve({ gid }) },
    );
    assert.equal(removeAByB.status, 404, "User B cannot remove User A from the group");

    // User B legitimately joins with their own design, then leaves with their own design -> 200
    const joinB = await postGroup(
      new Request(`http://localhost/api/groups/${gid}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieB },
        body: JSON.stringify({ designId: homeB.design.id }),
      }),
      { params: Promise.resolve({ gid }) },
    );
    assert.equal(joinB.status, 200);

    const leaveB = await deleteGroup(
      new Request(`http://localhost/api/groups/${gid}?designId=${homeB.design.id}`, {
        method: "DELETE",
        headers: { cookie: cookieB },
      }),
      { params: Promise.resolve({ gid }) },
    );
    assert.equal(leaveB.status, 200);
  } finally {
    if (prev === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prev;
  }
});

test("health: GET /api/health returns healthy counts and schemaVersion with ZERO secrets or PII", async () => {
  ensureDemoFactoryAccounts();
  const prevLlm = process.env.LLM_API_KEY;
  const prevZhihu = process.env.ZHIHU_ACCESS_SECRET;
  const prevOauth = process.env.ZHIHU_OAUTH_APP_SECRET;
  const prevSandbox = process.env.SANDBOX_MODE;

  process.env.LLM_API_KEY = "sk-super-secret-llm-key-99999";
  process.env.ZHIHU_ACCESS_SECRET = "zhihu-super-secret-88888";
  process.env.ZHIHU_OAUTH_APP_SECRET = "zhihu-oauth-secret-77777";
  process.env.SANDBOX_MODE = "1";

  try {
    const res = await getHealth();
    assert.equal(res.status, 200);
    const raw = await res.text();
    for (const secret of [
      "sk-super-secret-llm-key-99999",
      "zhihu-super-secret-88888",
      "zhihu-oauth-secret-77777",
      "KANSHAN_DB",
      "password",
    ]) {
      assert.ok(!raw.includes(secret), `/api/health must never leak ${secret}`);
    }

    const body = JSON.parse(raw) as {
      ok: boolean;
      status: string;
      schemaVersion: number;
      counts: { homes: number; demoHomes: number; factories: number };
      uptimeSec: number;
      sandboxMode: boolean;
    };
    assert.equal(body.ok, true);
    assert.equal(body.status, "healthy");
    assert.equal(body.schemaVersion, SCHEMA_VERSION);
    assert.ok(body.counts.homes >= 1);
    assert.ok(body.counts.demoHomes >= 1);
    assert.ok(body.counts.factories >= 2);
    assert.equal(typeof body.uptimeSec, "number");
    assert.ok(body.uptimeSec >= 0);
    assert.equal(body.sandboxMode, true);
  } finally {
    if (prevLlm === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = prevLlm;
    if (prevZhihu === undefined) delete process.env.ZHIHU_ACCESS_SECRET;
    else process.env.ZHIHU_ACCESS_SECRET = prevZhihu;
    if (prevOauth === undefined) delete process.env.ZHIHU_OAUTH_APP_SECRET;
    else process.env.ZHIHU_OAUTH_APP_SECRET = prevOauth;
    if (prevSandbox === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prevSandbox;
  }
});

test("hygiene & deploy pack: retired assets/legacy routes deleted and deployment + OSS notice files present", () => {
  const root = process.cwd();

  const mustNotExist = [
    "scripts/kanshan-assets.ts",
    "src/app/quote",
    "src/app/r",
    "src/app/api/reviews",
    "src/lib/review.ts",
    "src/lib/store.ts",
    "src/components/LegacyQuoteClient.tsx",
    "src/components/ReviewView.tsx",
    "data/demo/sz-89",
    "public/samples/quote-sz-89.png",
  ];
  for (const rel of mustNotExist) {
    assert.equal(fs.existsSync(path.join(root, rel)), false, `${rel} must be removed`);
  }

  // Official Zhihu Liu Kanshan & Brand Icon assets bundled under public/kanshan
  const officialKanshanAssets = [
    "ball.webp",
    "brand-icon-128.png",
    "brand-icon.png",
    "greet.webp",
    "idle.webp",
    "laptop.webp",
    "sleep.webp",
    "static.png",
    "sway.webp",
  ];
  assert.deepEqual(
    fs.readdirSync(path.join(root, "public/kanshan")).sort(),
    officialKanshanAssets,
    "public/kanshan must contain only the 9 official Liu Kanshan & brand icon assets",
  );

  const mustExist = [
    "Dockerfile",
    ".dockerignore",
    "docker-compose.yml",
    "scripts/docker-entrypoint.sh",
    "deploy/nginx.conf.example",
    "docs/DEPLOY_S3.md",
    "THIRD_PARTY_NOTICES.md",
  ];
  for (const rel of mustExist) {
    assert.equal(fs.existsSync(path.join(root, rel)), true, `${rel} must exist`);
  }

  const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
  assert.match(dockerfile, /node:22-slim/);
  assert.match(dockerfile, /docker-entrypoint\.sh/);
  assert.match(dockerfile, /\/app\/data/);

  const compose = fs.readFileSync(path.join(root, "docker-compose.yml"), "utf8");
  assert.match(compose, /SANDBOX_MODE/);
  assert.match(compose, /\/api\/health/);
  assert.match(compose, /kanshan_data:\/app\/data/);

  const nginx = fs.readFileSync(path.join(root, "deploy/nginx.conf.example"), "utf8");
  assert.match(nginx, /proxy_buffering\s+off/);

  const notices = fs.readFileSync(path.join(root, "THIRD_PARTY_NOTICES.md"), "utf8");
  assert.match(notices, /Next\.js/i);
  assert.match(notices, /Three\.js/i);
  assert.match(notices, /Zhihu/i);
  assert.match(notices, /MIT/);
  assert.match(notices, /Apache-2\.0/);
});
