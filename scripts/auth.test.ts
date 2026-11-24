import test from "node:test";
import assert from "node:assert/strict";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import { db, SCHEMA_VERSION } from "../src/lib/db";
import * as auth from "../src/lib/auth";
import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { POST as registerPOST } from "../src/app/api/auth/register/route";
import { POST as logoutPOST } from "../src/app/api/auth/logout/route";
import { GET as meGET } from "../src/app/api/auth/me/route";

test("Migration v13 & default admin/123456 authentication use salted scrypt hashes", () => {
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

test("auth API routes: login -> me -> logout lifecycle and safeNextPath protection", async () => {
  // 错误密码返回 401
  const badRes = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "bad" }),
    }),
  );
  assert.equal(badRes.status, 401);

  // admin / 123456 登录成功并种 HttpOnly Cookie
  const okRes = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "123456", remember: true }),
    }),
  );
  assert.equal(okRes.status, 200);
  const body = (await okRes.json()) as { user: auth.AuthUser };
  assert.equal(body.user.username, "admin");
  const setCookie = okRes.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /kanshan_auth=/);
  assert.match(setCookie, /HttpOnly/i);
  const cookiePair = setCookie.split(";")[0];

  // GET /api/auth/me 校验会话有效
  const meRes = await meGET(new Request("http://localhost/api/auth/me", { headers: { cookie: cookiePair } }));
  assert.equal(meRes.status, 200);
  const me = (await meRes.json()) as { user: auth.AuthUser | null };
  assert.equal(me.user?.username, "admin");

  // POST /api/auth/logout 销毁会话并清空 Cookie
  const outRes = await logoutPOST(new Request("http://localhost/api/auth/logout", { method: "POST", headers: { cookie: cookiePair } }));
  assert.equal(outRes.status, 200);
  assert.match(outRes.headers.get("set-cookie") ?? "", /Max-Age=0/);

  // 退出后原 Cookie 失效
  const meAfter = await meGET(new Request("http://localhost/api/auth/me", { headers: { cookie: cookiePair } }));
  assert.equal(((await meAfter.json()) as { user: auth.AuthUser | null }).user, null);

  // 注册接口返回 201 并自动登录
  const regRes = await registerPOST(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "tester_home", password: "password123" }),
    }),
  );
  assert.equal(regRes.status, 201);
  assert.match(regRes.headers.get("set-cookie") ?? "", /kanshan_auth=/);

  // 防开放重定向校验
  assert.equal(auth.safeNextPath("/h/abc123"), "/h/abc123");
  assert.equal(auth.safeNextPath("https://evil.example"), "/");
  assert.equal(auth.safeNextPath("//evil.example"), "/");
  assert.equal(auth.safeNextPath("/\\evil.example"), "/");
});
