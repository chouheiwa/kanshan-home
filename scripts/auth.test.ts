import test from "node:test";
import assert from "node:assert/strict";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import { db, SCHEMA_VERSION } from "../src/lib/db";
import * as auth from "../src/lib/auth";
import { DEMO_FACTORY_PASS, ensureDemoFactoryAccounts } from "../src/lib/factoryAuth";
import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { POST as registerPOST } from "../src/app/api/auth/register/route";
import { POST as factoryRegisterPOST } from "../src/app/api/factory/auth/register/route";
import { POST as logoutPOST } from "../src/app/api/auth/logout/route";
import { GET as meGET } from "../src/app/api/auth/me/route";

test("Migration v13 & password hashing helper use salted scrypt hashes", () => {
  const conn = db();
  assert.equal(Number(conn.prepare("PRAGMA user_version").get()?.user_version), SCHEMA_VERSION);
  assert.ok(SCHEMA_VERSION >= 13);

  auth.ensureDefaultAdmin();
  const row = conn.prepare("SELECT username, password_hash, role FROM users WHERE username = 'admin'").get();
  assert.ok(row, "default admin row should exist");
  assert.equal(String(row.role), "admin");
  assert.ok(String(row.password_hash).startsWith("scrypt:"), "password must be stored as scrypt hash");
  assert.ok(!String(row.password_hash).includes("123456"), "password must never be stored in plaintext");

  const ok = auth.authenticateUser("Admin", "123456");
  assert.ok(ok);
  assert.equal(ok.username, "admin");
  assert.equal(ok.role, "admin");

  assert.equal(auth.authenticateUser("admin", "wrongpass"), null);
  assert.equal(auth.authenticateUser("nobody", "123456"), null);
});

test("registerUser validates input, rejects duplicates, and authenticates new user", () => {
  const badShort = auth.registerUser("ab", "123456");
  assert.equal(badShort.ok, false);
  if (!badShort.ok) assert.equal(badShort.status, 400);

  const badPass = auth.registerUser("owner01", "123");
  assert.equal(badPass.ok, false);
  if (!badPass.ok) assert.equal(badPass.status, 400);

  const created = auth.registerUser("owner01", "secret88", "Alice");
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.user.username, "owner01");
    assert.equal(created.user.displayName, "Alice");
    assert.equal(created.user.role, "owner");
  }

  const dup = auth.registerUser("OWNER01", "another99");
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.status, 409);

  const authed = auth.authenticateUser("owner01", "secret88");
  assert.equal(authed?.username, "owner01");
});

test("auth API routes: 2C password login/register blocked (403), 2B factory login/register/me/logout 100% working, and safeNextPath protection", async () => {
  ensureDemoFactoryAccounts();

  // 错误密码返回 401
  const badRes = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "foshan_boss", password: "bad" }),
    }),
  );
  assert.equal(badRes.status, 401);

  // 非工厂 2C 账号（如 admin）禁止通过账号密码登录 -> 403 且绝不签发 Cookie
  const ownerBlockedRes = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "123456", remember: true }),
    }),
  );
  assert.equal(ownerBlockedRes.status, 403);
  assert.equal(ownerBlockedRes.headers.get("set-cookie"), null);
  const ownerBlockedBody = (await ownerBlockedRes.json()) as { code?: string; error?: string };
  assert.equal(ownerBlockedBody.code, "OWNER_PASSWORD_LOGIN_DISABLED");

  // 2C 账号密码注册接口禁止 -> 403 且绝不签发 Cookie
  const regBlockedRes = await registerPOST(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "tester_home", password: "password123" }),
    }),
  );
  assert.equal(regBlockedRes.status, 403);
  assert.equal(regBlockedRes.headers.get("set-cookie"), null);
  const regBlockedBody = (await regBlockedRes.json()) as { code?: string; error?: string };
  assert.equal(regBlockedBody.code, "OWNER_PASSWORD_REGISTER_DISABLED");

  // 2B 佛山合作工厂账号登录成功并种 HttpOnly Cookie
  const okRes = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "foshan_boss", password: DEMO_FACTORY_PASS, remember: true }),
    }),
  );
  assert.equal(okRes.status, 200);
  const body = (await okRes.json()) as { user: auth.AuthUser; factory: { id: string } | null };
  assert.equal(body.user.username, "foshan_boss");
  assert.ok(body.factory?.id, "2B factory login must return factory summary");
  const setCookie = okRes.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /kanshan_auth=/);
  assert.match(setCookie, /HttpOnly/i);
  const cookiePair = setCookie.split(";")[0];

  // GET /api/auth/me 校验会话有效
  const meRes = await meGET(new Request("http://localhost/api/auth/me", { headers: { cookie: cookiePair } }));
  assert.equal(meRes.status, 200);
  const me = (await meRes.json()) as { user: auth.AuthUser | null };
  assert.equal(me.user?.username, "foshan_boss");

  // POST /api/auth/logout 销毁会话并清空 Cookie
  const outRes = await logoutPOST(new Request("http://localhost/api/auth/logout", { method: "POST", headers: { cookie: cookiePair } }));
  assert.equal(outRes.status, 200);
  assert.match(outRes.headers.get("set-cookie") ?? "", /Max-Age=0/);

  // 退出后原 Cookie 失效
  const meAfter = await meGET(new Request("http://localhost/api/auth/me", { headers: { cookie: cookiePair } }));
  assert.equal(((await meAfter.json()) as { user: auth.AuthUser | null }).user, null);

  // 2B 工厂入驻注册接口（/api/factory/auth/register）保持 201 完整可用
  const facRegRes = await factoryRegisterPOST(
    new Request("http://localhost/api/factory/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        factoryName: "佛山顺德·测试定制厂",
        city: "佛山顺德",
        username: "tester_factory_boss",
        password: "Password2026!",
      }),
    }),
  );
  assert.equal(facRegRes.status, 201);
  assert.match(facRegRes.headers.get("set-cookie") ?? "", /kanshan_auth=/);

  // 防开放重定向校验
  assert.equal(auth.safeNextPath("/h/abc123"), "/h/abc123");
  assert.equal(auth.safeNextPath("https://evil.example"), "/");
  assert.equal(auth.safeNextPath("//evil.example"), "/");
  assert.equal(auth.safeNextPath("/\\evil.example"), "/");
});
