// Item #142 — Official Zhihu Hackathon S3 OAuth 2.0 & Open Platform HTTP API Protocol Compliance Tests
// Covers exact openapi.zhihu.com S3 OAuth endpoints, verified live deviations (authorization_code, omitted state,
// code: 20000 success, lossless int64 uid parsing), intent cookie CSRF/expiry, SQLite persistence, logout behavior,
// zero secret leakage, and developer.zhihu.com Bearer HTTP API alignment.
// Run: npx tsx --test scripts/zhihu-s3-oauth-protocol.test.ts
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { AUTH_COOKIE, resolveAuthToken } from "../src/lib/auth";
import { db } from "../src/lib/db";
import {
  buildZhihuAuthorizeUrl,
  decodeZhihuIntentCookie,
  DEFAULT_ZHIHU_AUTHORIZE_URL,
  DEFAULT_ZHIHU_TOKEN_URL,
  DEFAULT_ZHIHU_USERINFO_URL,
  encodeZhihuIntentCookie,
  exchangeZhihuCodeForToken,
  fetchZhihuUserProfile,
  getZhihuOAuthConfig,
  getZhihuOAuthStatus,
  handleZhihuCallback,
  handleZhihuStart,
  parseZhihuUserProfileRaw,
  preserveInt64UidInJson,
  ZHIHU_INTENT_COOKIE,
  ZHIHU_STATE_TTL_SEC,
} from "../src/lib/zhihuOAuth";
import {
  getZhihuCapabilitiesSummary,
  globalSearch,
  hotList,
  questionRecommend,
  zhihuSearch,
} from "../src/lib/zhihu";
import { GET as zhihuStatusGET } from "../src/app/api/auth/zhihu/status/route";
import { GET as authMeGET } from "../src/app/api/auth/me/route";
import { POST as authLogoutPOST } from "../src/app/api/auth/logout/route";

const OFFICIAL_S3_ENV: Record<string, string | undefined> = {
  ZHIHU_OAUTH_APP_ID: "zhihu_s3_app_id_2026",
  ZHIHU_OAUTH_APP_KEY: "zhihu_s3_app_key_secret_do_not_leak_998877",
  ZHIHU_OAUTH_REDIRECT_URI: "https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback",
  ZHIHU_ACCESS_SECRET: "zhihu_open_access_secret_do_not_leak_445566",
};

test("S3 OAuth env resolution: supports official APP_ID/APP_KEY, CLIENT_ID/CLIENT_SECRET aliases, and NEXT_PUBLIC_SITE_URL redirect fallback", () => {
  // 1. Official S3 defaults point to openapi.zhihu.com
  assert.equal(DEFAULT_ZHIHU_AUTHORIZE_URL, "https://openapi.zhihu.com/authorize");
  assert.equal(DEFAULT_ZHIHU_TOKEN_URL, "https://openapi.zhihu.com/access_token");
  assert.equal(DEFAULT_ZHIHU_USERINFO_URL, "https://openapi.zhihu.com/user");

  const official = getZhihuOAuthConfig(OFFICIAL_S3_ENV);
  assert.equal(official.appId, "zhihu_s3_app_id_2026");
  assert.equal(official.appKey, "zhihu_s3_app_key_secret_do_not_leak_998877");
  assert.equal(official.redirectUri, "https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback");
  assert.equal(official.authorizeUrl, "https://openapi.zhihu.com/authorize");
  assert.equal(official.tokenUrl, "https://openapi.zhihu.com/access_token");
  assert.equal(official.userinfoUrl, "https://openapi.zhihu.com/user");

  // 2. Alias env vars ZHIHU_OAUTH_CLIENT_ID / ZHIHU_OAUTH_CLIENT_SECRET + NEXT_PUBLIC_SITE_URL fallback
  const aliasedEnv = {
    ZHIHU_OAUTH_CLIENT_ID: "legacy_client_id_01",
    ZHIHU_OAUTH_CLIENT_SECRET: "legacy_client_secret_01",
    NEXT_PUBLIC_SITE_URL: "https://kanshanhome.chouheiwa.top/",
  };
  const aliased = getZhihuOAuthConfig(aliasedEnv);
  assert.equal(aliased.appId, "legacy_client_id_01");
  assert.equal(aliased.appKey, "legacy_client_secret_01");
  assert.equal(aliased.redirectUri, "https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback");

  const aliasStatus = getZhihuOAuthStatus(aliasedEnv);
  assert.equal(aliasStatus.configured, true);
  assert.equal(aliasStatus.redirectUri, "https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback");
  assert.deepEqual(aliasStatus.missingEnv, []);

  // 3. Unconfigured reports exact official missingEnv names
  const emptyStatus = getZhihuOAuthStatus({});
  assert.equal(emptyStatus.configured, false);
  assert.deepEqual(emptyStatus.missingEnv, [
    "ZHIHU_OAUTH_APP_ID",
    "ZHIHU_OAUTH_APP_KEY",
    "ZHIHU_OAUTH_REDIRECT_URI",
  ]);
});

test("S3 OAuth authorize URL & login-intent cookie: exact openapi.zhihu.com/authorize params & Secure HttpOnly SameSite=Lax intent cookie", () => {
  // Bare official URL without state matches oauth.md:63 verbatim
  const bare = buildZhihuAuthorizeUrl(undefined, "/h/sg-demo", { env: OFFICIAL_S3_ENV });
  assert.equal(
    bare.url,
    "https://openapi.zhihu.com/authorize?redirect_uri=https%3A%2F%2Fkanshanhome.chouheiwa.top%2Fapi%2Fauth%2Fzhihu%2Fcallback&app_id=zhihu_s3_app_id_2026&response_type=code",
  );
  assert.equal(bare.nextPath, "/h/sg-demo");

  // /api/auth/zhihu/start sets short-lived (10 min) HttpOnly SameSite=Lax Secure kanshan_zhihu_oauth_intent cookie on HTTPS
  const startRes = handleZhihuStart(
    new Request("https://kanshanhome.chouheiwa.top/api/auth/zhihu/start?next=%2Fh%2Fhome-42"),
    OFFICIAL_S3_ENV,
  );
  assert.equal(startRes.status, 302);
  const loc = new URL(startRes.headers.get("location")!);
  assert.equal(loc.origin + loc.pathname, "https://openapi.zhihu.com/authorize");
  assert.equal(loc.searchParams.get("app_id"), "zhihu_s3_app_id_2026");
  assert.equal(loc.searchParams.get("client_id"), null, "must use official app_id, not client_id");
  assert.equal(loc.searchParams.get("redirect_uri"), "https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback");
  assert.equal(loc.searchParams.get("response_type"), "code");
  assert.equal(loc.searchParams.get("scope"), null, "must not send undocumented scope by default");

  const setCookie = startRes.headers.get("set-cookie") ?? "";
  assert.ok(setCookie.startsWith(`${ZHIHU_INTENT_COOKIE}=`), "must set kanshan_zhihu_oauth_intent cookie");
  assert.match(setCookie, /Path=\//);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Secure/i, "HTTPS request must set Secure on intent cookie");
  assert.match(setCookie, /Max-Age=600/);

  const rawCookieVal = setCookie.split(";")[0].split("=").slice(1).join("=");
  const decoded = decodeZhihuIntentCookie(rawCookieVal, Date.now(), OFFICIAL_S3_ENV);
  assert.ok(decoded, "signed intent cookie must decode cleanly");
  assert.equal(decoded!.next, "/h/home-42");
  assert.ok(decoded!.nonce.length >= 32);
  assert.equal(typeof decoded!.issuedAt, "number");

  // Intent cookie expires strictly at 10 minutes
  assert.equal(
    decodeZhihuIntentCookie(rawCookieVal, decoded!.issuedAt + ZHIHU_STATE_TTL_SEC * 1000, OFFICIAL_S3_ENV),
    null,
    "intent cookie must be rejected once >= 10 minutes old",
  );
});

test("S3 OAuth token exchange: exact x-www-form-urlencoded app_id/app_key/grant_type/redirect_uri/code & accepts code=20000", async () => {
  let seenUrl = "";
  let seenContentType = "";
  let seenParams: URLSearchParams | null = null;

  const mockFetch: typeof fetch = async (input, init) => {
    seenUrl = String(input);
    const hdrs = init?.headers as Record<string, string>;
    seenContentType = hdrs["Content-Type"] ?? "";
    seenParams = new URLSearchParams(String(init?.body ?? ""));
    return new Response(
      JSON.stringify({
        code: 20000,
        access_token: "tok_123",
        token_type: "Bearer",
        expires_in: 3600,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const tok = await exchangeZhihuCodeForToken("live_auth_code_888", mockFetch, OFFICIAL_S3_ENV);
  assert.equal(seenUrl, "https://openapi.zhihu.com/access_token");
  assert.equal(seenContentType, "application/x-www-form-urlencoded");
  assert.equal(seenParams!.get("app_id"), OFFICIAL_S3_ENV.ZHIHU_OAUTH_APP_ID);
  assert.equal(seenParams!.get("app_key"), OFFICIAL_S3_ENV.ZHIHU_OAUTH_APP_KEY);
  assert.equal(seenParams!.get("grant_type"), "authorization_code");
  assert.equal(seenParams!.get("redirect_uri"), OFFICIAL_S3_ENV.ZHIHU_OAUTH_REDIRECT_URI);
  assert.equal(seenParams!.get("code"), "live_auth_code_888");
  assert.equal(seenParams!.get("client_id"), null);
  assert.equal(seenParams!.get("client_secret"), null);

  assert.equal(tok.accessToken, "tok_123");
  assert.equal(tok.tokenType, "Bearer");
  assert.equal(tok.expiresIn, 3600);

  // Rejects HTTP 200 error payload without access_token
  await assert.rejects(
    () =>
      exchangeZhihuCodeForToken(
        "bad_code",
        async () => new Response(JSON.stringify({ code: 40001, message: "invalid_code" }), { status: 200 }),
        OFFICIAL_S3_ENV,
      ),
    /missing access_token/i,
  );
});

test("S3 OAuth user profile parser: lossless int64 uid (969570047710216203), accepts code=20000, rejects HTTP 200 code=404 & missing identifiers", async () => {
  // Confirm JS IEEE-754 Number WOULD corrupt 969570047710216203 -> 969570047710216200!
  const rawProfileJson =
    '{"code":20000,"uid":969570047710216203,"hash_id":"0e4f7a88bc99","fullname":"狮城装修业主","gender":"male","headline":"登加四房 BTO 筹备中","description":"笔记里提到 \\"uid\\": 111111111111111111 不应干扰解析","avatar_path":"https://picx.zhimg.com/v2-avatar-s3.jpg","url":"https://openapi.zhihu.com/users/969570047710216203","email":"","phone_no":"","phone":""}';
  assert.equal(
    String((JSON.parse(rawProfileJson) as { uid: number }).uid),
    "969570047710216200",
    "sanity check: raw JSON.parse corrupts 64-bit integer uid",
  );

  // Our lossless pre-pass + parser preserves exact trailing digit '3'!
  const losslessJson = preserveInt64UidInJson(rawProfileJson);
  assert.ok(losslessJson.includes('"uid":"969570047710216203"'));
  const parsed = parseZhihuUserProfileRaw(rawProfileJson);
  assert.equal(parsed.uid, "969570047710216203", "int64 uid must be preserved with zero IEEE-754 precision loss");
  assert.equal(parsed.hashId, "0e4f7a88bc99");
  assert.equal(parsed.fullname, "狮城装修业主");
  assert.equal(parsed.name, "狮城装修业主");
  assert.equal(parsed.headline, "登加四房 BTO 筹备中");
  assert.equal(parsed.avatarPath, "https://picx.zhimg.com/v2-avatar-s3.jpg");
  assert.equal(parsed.avatarUrl, "https://picx.zhimg.com/v2-avatar-s3.jpg");
  assert.equal(parsed.gender, "male");
  assert.equal(parsed.profileUrl, "https://openapi.zhihu.com/users/969570047710216203");
  assert.match(parsed.description ?? "", /111111111111111111/);

  // Rejects HTTP 200 {"code":404,"data":"User don't exist"} (hackathon-user-profile-api.md:82)
  assert.throws(
    () => parseZhihuUserProfileRaw('{"code":404,"data":"User don\'t exist"}'),
    /error code 404/i,
  );

  // Rejects response missing BOTH uid and hash_id
  assert.throws(
    () => parseZhihuUserProfileRaw('{"code":20000,"fullname":"无标识用户"}'),
    /missing user identifier/i,
  );

  // Accepts hash_id-only user if uid is omitted
  const hashOnly = parseZhihuUserProfileRaw('{"hash_id":"hash_only_999","fullname":"哈希用户"}');
  assert.equal(hashOnly.uid, "hash_only_999");
  assert.equal(hashOnly.hashId, "hash_only_999");

  // fetchZhihuUserProfile sends ONLY Authorization: Bearer <access_token> (no ZHIHU_ACCESS_SECRET!)
  let seenProfileUrl = "";
  let seenProfileHeaders: Record<string, string> = {};
  const fetched = await fetchZhihuUserProfile(
    "oauth_user_token_abc",
    async (input, init) => {
      seenProfileUrl = String(input);
      seenProfileHeaders = (init?.headers as Record<string, string>) ?? {};
      return new Response(rawProfileJson, { status: 200, headers: { "Content-Type": "application/json" } });
    },
    OFFICIAL_S3_ENV,
  );
  assert.equal(seenProfileUrl, "https://openapi.zhihu.com/user");
  assert.equal(seenProfileHeaders.Authorization, "Bearer oauth_user_token_abc");
  assert.equal(seenProfileHeaders["X-OAuth-Token"], undefined);
  assert.equal(seenProfileHeaders["X-Request-Timestamp"], undefined);
  assert.ok(!JSON.stringify(seenProfileHeaders).includes(OFFICIAL_S3_ENV.ZHIHU_ACCESS_SECRET!));
  assert.equal(fetched.uid, "969570047710216203");
});

test("S3 OAuth live callback deviations: ?authorization_code with NO state succeeds with valid intent cookie, rejects missing/expired cookie or state mismatch, persists lossless uid + avatar & clean logout", async () => {
  // 1. Start OAuth flow to get signed kanshan_zhihu_oauth_intent cookie
  const startRes = handleZhihuStart(
    new Request("https://kanshanhome.chouheiwa.top/api/auth/zhihu/start?next=%2Fh%2Fbto-93"),
    OFFICIAL_S3_ENV,
  );
  const intentCookieLine = startRes.headers.get("set-cookie") ?? "";
  const intentCookiePair = intentCookieLine.split(";")[0];

  const mockLiveZhihuFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === "https://openapi.zhihu.com/access_token") {
      const params = new URLSearchParams(String(init?.body ?? ""));
      assert.equal(params.get("code"), "zh_live_authorization_code_777");
      assert.equal(params.get("app_id"), OFFICIAL_S3_ENV.ZHIHU_OAUTH_APP_ID);
      assert.equal(params.get("app_key"), OFFICIAL_S3_ENV.ZHIHU_OAUTH_APP_KEY);
      assert.equal(params.get("grant_type"), "authorization_code");
      assert.equal(params.get("redirect_uri"), OFFICIAL_S3_ENV.ZHIHU_OAUTH_REDIRECT_URI);
      return new Response(
        JSON.stringify({
          code: 20000,
          access_token: "super_sensitive_oauth_access_token_xyz",
          token_type: "Bearer",
          expires_in: 3600,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url === "https://openapi.zhihu.com/user") {
      const hdrs = (init?.headers as Record<string, string>) ?? {};
      assert.equal(hdrs.Authorization, "Bearer super_sensitive_oauth_access_token_xyz");
      return new Response(
        '{"code":20000,"uid":969570047710216203,"hash_id":"0e4f7a88bc99","fullname":"看山知乎用户","headline":"全屋定制避坑中","avatar_path":"https://picx.zhimg.com/v2-real-avatar.jpg"}',
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("not found", { status: 404 });
  };

  // 2. Callback with ?authorization_code=... and NO state param (live Zhihu behavior!) -> SUCCEEDS!
  const cbOk = await handleZhihuCallback(
    new Request(
      "https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback?authorization_code=zh_live_authorization_code_777",
      { headers: { cookie: intentCookiePair } },
    ),
    mockLiveZhihuFetch,
    OFFICIAL_S3_ENV,
  );
  assert.equal(cbOk.status, 302);
  assert.equal(cbOk.headers.get("location"), "/h/bto-93");

  const setCookies = cbOk.headers.getSetCookie?.() ?? [cbOk.headers.get("set-cookie") ?? ""];
  const authCookieLine = setCookies.find((c) => c.startsWith(`${AUTH_COOKIE}=`)) ?? "";
  const clearedIntentLine = setCookies.find((c) => c.startsWith(`${ZHIHU_INTENT_COOKIE}=`)) ?? "";
  assert.ok(authCookieLine.includes("HttpOnly"), "kanshan_auth must be HttpOnly");
  assert.ok(clearedIntentLine.includes("Max-Age=0"), "intent cookie must be cleared after single use");

  // Zero leakage of access_token or app_key in callback headers!
  const serializedHeaders = JSON.stringify(Array.from(cbOk.headers.entries()));
  assert.ok(!serializedHeaders.includes("super_sensitive_oauth_access_token_xyz"), "access_token must never appear in response headers");
  assert.ok(!serializedHeaders.includes(OFFICIAL_S3_ENV.ZHIHU_OAUTH_APP_KEY!), "app_key must never appear in response headers");

  // Verify SQLite persistence of lossless int64 uid, hash_id, fullname, avatar_url, headline
  const authToken = authCookieLine.split(";")[0].split("=")[1];
  const resolved = resolveAuthToken(authToken);
  assert.ok(resolved);
  assert.equal(resolved!.displayName, "看山知乎用户");
  assert.equal(resolved!.avatarUrl, "https://picx.zhimg.com/v2-real-avatar.jpg");
  assert.equal(resolved!.headline, "全屋定制避坑中");
  assert.equal(resolved!.authProvider, "zhihu");

  const dbRow = db()
    .prepare("SELECT zhihu_uid, zhihu_hash_id, display_name, avatar_url, headline, auth_provider FROM users WHERE id = ?")
    .get(resolved!.id) as Record<string, unknown>;
  assert.equal(dbRow.zhihu_uid, "969570047710216203", "SQLite users.zhihu_uid must store exact lossless int64 string");
  assert.equal(dbRow.zhihu_hash_id, "0e4f7a88bc99");
  assert.equal(dbRow.display_name, "看山知乎用户");
  assert.equal(dbRow.avatar_url, "https://picx.zhimg.com/v2-real-avatar.jpg");
  assert.equal(dbRow.headline, "全屋定制避坑中");
  assert.equal(dbRow.auth_provider, "zhihu");

  // GET /api/auth/me exposes user profile cleanly and NEVER leaks access_token or app_key
  const meRes = await authMeGET(
    new Request("https://kanshanhome.chouheiwa.top/api/auth/me", {
      headers: { cookie: `${AUTH_COOKIE}=${authToken}` },
    }),
  );
  const meText = await meRes.text();
  assert.ok(!meText.includes("super_sensitive_oauth_access_token_xyz"));
  assert.ok(!meText.includes(OFFICIAL_S3_ENV.ZHIHU_OAUTH_APP_KEY!));
  const meJson = JSON.parse(meText) as { user: { displayName: string; avatarUrl: string; headline: string } };
  assert.equal(meJson.user.displayName, "看山知乎用户");
  assert.equal(meJson.user.avatarUrl, "https://picx.zhimg.com/v2-real-avatar.jpg");
  assert.equal(meJson.user.headline, "全屋定制避坑中");

  // Logout clears app session cleanly and does NOT auto-relogin
  const logoutRes = await authLogoutPOST(
    new Request("https://kanshanhome.chouheiwa.top/api/auth/logout", {
      method: "POST",
      headers: { cookie: `${AUTH_COOKIE}=${authToken}` },
    }),
  );
  assert.equal(logoutRes.status, 200);
  assert.match(logoutRes.headers.get("set-cookie") ?? "", /Max-Age=0/);
  assert.equal(resolveAuthToken(authToken), null, "deleted session must not resolve after logout");

  // 3. Callback with ?authorization_code=... and NO intent cookie -> FAILS (invalid_state)
  const noCookieRes = await handleZhihuCallback(
    new Request("https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback?authorization_code=abc"),
    async () => {
      throw new Error("upstream must not be called when intent cookie is missing");
    },
    OFFICIAL_S3_ENV,
  );
  assert.equal(noCookieRes.status, 302);
  assert.equal(noCookieRes.headers.get("location"), "/login?zhihu_oauth=error&reason=invalid_state");

  // 4. Callback with expired intent cookie (>10 min old) -> FAILS (invalid_state)
  const expiredCookie = encodeZhihuIntentCookie(
    "abcdef1234567890abcdef1234567890",
    "/h/bto-93",
    Date.now() - (ZHIHU_STATE_TTL_SEC + 30) * 1000,
    OFFICIAL_S3_ENV,
  );
  const expiredRes = await handleZhihuCallback(
    new Request("https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback?authorization_code=abc", {
      headers: { cookie: `${ZHIHU_INTENT_COOKIE}=${expiredCookie}` },
    }),
    async () => {
      throw new Error("upstream must not be called when intent cookie is expired");
    },
    OFFICIAL_S3_ENV,
  );
  assert.equal(expiredRes.status, 302);
  assert.equal(expiredRes.headers.get("location"), "/login?zhihu_oauth=error&reason=invalid_state");

  // 5. Callback with present BUT mismatched state param -> FAILS (invalid_state)
  const mismatchStateRes = await handleZhihuCallback(
    new Request(
      "https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback?authorization_code=abc&state=wrong_state_0000000000000000",
      { headers: { cookie: intentCookiePair } },
    ),
    async () => {
      throw new Error("upstream must not be called on state mismatch");
    },
    OFFICIAL_S3_ENV,
  );
  assert.equal(mismatchStateRes.status, 302);
  assert.equal(mismatchStateRes.headers.get("location"), "/login?zhihu_oauth=error&reason=invalid_state");

  // 6. Callback with empty ?state= param -> FAILS (invalid_state)
  const emptyStateRes = await handleZhihuCallback(
    new Request("https://kanshanhome.chouheiwa.top/api/auth/zhihu/callback?authorization_code=abc&state=", {
      headers: { cookie: intentCookiePair },
    }),
    async () => {
      throw new Error("upstream must not be called on empty state");
    },
    OFFICIAL_S3_ENV,
  );
  assert.equal(emptyStateRes.status, 302);
  assert.equal(emptyStateRes.headers.get("location"), "/login?zhihu_oauth=error&reason=invalid_state");
});

test("S3 OAuth /api/auth/zhihu/status & .env.example: zero secret leakage and official S3 docs alignment", async () => {
  const prevAppId = process.env.ZHIHU_OAUTH_APP_ID;
  const prevAppKey = process.env.ZHIHU_OAUTH_APP_KEY;
  const prevRedirect = process.env.ZHIHU_OAUTH_REDIRECT_URI;
  const prevAccessSecret = process.env.ZHIHU_ACCESS_SECRET;

  process.env.ZHIHU_OAUTH_APP_ID = OFFICIAL_S3_ENV.ZHIHU_OAUTH_APP_ID;
  process.env.ZHIHU_OAUTH_APP_KEY = OFFICIAL_S3_ENV.ZHIHU_OAUTH_APP_KEY;
  process.env.ZHIHU_OAUTH_REDIRECT_URI = OFFICIAL_S3_ENV.ZHIHU_OAUTH_REDIRECT_URI;
  process.env.ZHIHU_ACCESS_SECRET = OFFICIAL_S3_ENV.ZHIHU_ACCESS_SECRET;
  try {
    const res = await zhihuStatusGET();
    assert.equal(res.status, 200);
    const raw = await res.text();
    assert.ok(!raw.includes(OFFICIAL_S3_ENV.ZHIHU_OAUTH_APP_KEY!), "/api/auth/zhihu/status must never leak ZHIHU_OAUTH_APP_KEY");
    assert.ok(!raw.includes(OFFICIAL_S3_ENV.ZHIHU_ACCESS_SECRET!), "/api/auth/zhihu/status must never leak ZHIHU_ACCESS_SECRET");
    const body = JSON.parse(raw) as {
      configured: boolean;
      redirectUri: string;
      authorizeBase: string;
      missingEnv: string[];
    };
    assert.equal(body.configured, true);
    assert.equal(body.redirectUri, OFFICIAL_S3_ENV.ZHIHU_OAUTH_REDIRECT_URI);
    assert.equal(body.authorizeBase, "https://openapi.zhihu.com/authorize");
    assert.deepEqual(body.missingEnv, []);
  } finally {
    if (prevAppId === undefined) delete process.env.ZHIHU_OAUTH_APP_ID;
    else process.env.ZHIHU_OAUTH_APP_ID = prevAppId;
    if (prevAppKey === undefined) delete process.env.ZHIHU_OAUTH_APP_KEY;
    else process.env.ZHIHU_OAUTH_APP_KEY = prevAppKey;
    if (prevRedirect === undefined) delete process.env.ZHIHU_OAUTH_REDIRECT_URI;
    else process.env.ZHIHU_OAUTH_REDIRECT_URI = prevRedirect;
    if (prevAccessSecret === undefined) delete process.env.ZHIHU_ACCESS_SECRET;
    else process.env.ZHIHU_ACCESS_SECRET = prevAccessSecret;
  }

  const envExample = fs.readFileSync(path.join(process.cwd(), ".env.example"), "utf8");
  for (const required of [
    "ZHIHU_OAUTH_APP_ID",
    "ZHIHU_OAUTH_APP_KEY",
    "ZHIHU_OAUTH_REDIRECT_URI",
    "ZHIHU_ACCESS_SECRET",
    "https://www.zhihu.com/hackathon?activity_code=zhihu_hackathon_2026_p3",
    "https://developer.zhihu.com/profile",
    "https://openapi.zhihu.com/authorize",
    "https://openapi.zhihu.com/access_token",
    "https://openapi.zhihu.com/user",
  ]) {
    assert.ok(envExample.includes(required), `.env.example must include ${required}`);
  }
});

test("Zhihu Open Platform HTTP API (src/lib/zhihu.ts): exact Bearer auth, Unix seconds X-Request-Timestamp, capital Query/Count/Limit, and honest offline fallback", async () => {
  const liveEnv = { ZHIHU_ACCESS_SECRET: "open_platform_secret_s3", ZHIHU_CLI: "" };
  const offlineEnv = { ZHIHU_ACCESS_SECRET: "", ZHIHU_CLI: "" };

  const calls: Array<{ url: URL; headers: Record<string, string> }> = [];
  const mockApiFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const hdrs = (init?.headers as Record<string, string>) ?? {};
    calls.push({ url, headers: hdrs });
    if (url.pathname === "/api/v1/content/zhihu_search") {
      return Response.json({ Code: 0, Message: "success", Data: { HasMore: false, Items: [] } });
    }
    if (url.pathname === "/api/v1/content/hot_list") {
      return Response.json({
        Code: 0,
        Message: "success",
        Data: { Total: 1, Items: [{ Title: "装修热榜", Url: "https://www.zhihu.com/question/1", ThumbnailUrl: "", Summary: "摘要" }] },
      });
    }
    if (url.pathname === "/api/v1/user/question_recommendations") {
      return Response.json({ Code: 0, Message: "success", Data: { Items: [] } });
    }
    return new Response("not found", { status: 404 });
  };

  await zhihuSearch("新加坡 BTO 装修", 25, { fetchImpl: mockApiFetch, env: liveEnv, bypassCache: true });
  await hotList(99, { fetchImpl: mockApiFetch, env: liveEnv, bypassCache: true });
  await questionRecommend("   ", 50, { fetchImpl: mockApiFetch, env: liveEnv });

  assert.equal(calls.length, 3);
  for (const c of calls) {
    assert.equal(c.url.origin, "https://developer.zhihu.com");
    assert.equal(c.headers.Authorization, "Bearer open_platform_secret_s3");
    assert.equal(c.headers["Content-Type"], "application/json");
    assert.match(c.headers["X-Request-Timestamp"], /^\d{10}$/, "X-Request-Timestamp must be Unix seconds");
  }
  assert.equal(calls[0].url.pathname, "/api/v1/content/zhihu_search");
  assert.equal(calls[0].url.searchParams.get("Query"), "新加坡 BTO 装修");
  assert.equal(calls[0].url.searchParams.get("Count"), "10", "zhihu_search Count max is 10 per http-api.md");
  assert.equal(calls[1].url.pathname, "/api/v1/content/hot_list");
  assert.equal(calls[1].url.searchParams.get("Limit"), "30", "hot_list Limit max is 30 per http-api.md");
  assert.equal(calls[2].url.pathname, "/api/v1/user/question_recommendations");
  assert.equal(calls[2].url.searchParams.has("Query"), false, "empty Query must be omitted to avoid 10001");
  assert.equal(calls[2].url.searchParams.get("Count"), "20", "question_recommendations Count max is 20");

  // Honest offline fallback when ZHIHU_ACCESS_SECRET is unset (zero crashes, zero fake live badge)
  assert.deepEqual(await zhihuSearch("装修", 5, { env: offlineEnv }), []);
  assert.deepEqual(await questionRecommend("装修", 5, { env: offlineEnv }), []);
  const offlineHot = await hotList(5, { env: offlineEnv, bypassCache: true });
  assert.ok(offlineHot.length > 0 && offlineHot.every((h) => h.IsOfflineFallback === true));
  const offlineGlobal = await globalSearch("Singapore GST", 2, { env: offlineEnv, bypassCache: true });
  assert.ok(offlineGlobal.length > 0 && offlineGlobal.every((g) => g.IsOfflineFallback === true));
  const capSummary = getZhihuCapabilitiesSummary(offlineEnv);
  assert.equal(capSummary.mode, "offline_fallback");
  assert.equal(capSummary.liveCount, 0);
});
