// Unit & regression tests for Zhihu Hackathon S3 upgrade package:
// 1. Zhihu OAuth 2.0 adapter layer & /api/auth/zhihu/{status,start,callback}
// 2. Verbatim citation verification gate & CitationAuditSummary
// 3. Real regulatory/industry anchors & Trusted AI division policy
// 4. Bilateral Going-Global 8-step Demo Flow (?demo=1 -> /factory)
// Run: npx tsx --test scripts/zhihu-s3-trust.test.ts
import assert from "node:assert/strict";
import test from "node:test";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import { db } from "../src/lib/db";
import { resolveAuthToken } from "../src/lib/auth";
import {
  buildZhihuAuthorizeUrl,
  decodeZhihuStateCookie,
  encodeZhihuStateCookie,
  exchangeZhihuCodeForToken,
  fetchZhihuUserProfile,
  getZhihuOAuthStatus,
  handleZhihuCallback,
  handleZhihuStart,
  isZhihuOAuthConfigured,
  sanitizeNextPath,
  verifyZhihuState,
  ZHIHU_STATE_COOKIE,
} from "../src/lib/zhihuOAuth";
import { GET as zhihuStatusGET } from "../src/app/api/auth/zhihu/status/route";
import {
  auditQuoteCandidates,
  verifyQuote,
  verifyQuoteDetailed,
} from "../src/lib/evidence";
import {
  discussionFor,
  looksLikeAd,
  runCitationGateSelfCheck,
  signalsWithAuditFor,
} from "../src/lib/zhihuSignals";
import {
  AI_DIVISION_POLICY,
  anchorsForMarket,
  classifyToolResponsibility,
  TRUST_ANCHORS,
} from "../src/lib/home/anchors";
import {
  DEMO_BILATERAL_LINKS,
  DEMO_STEPS,
} from "../src/lib/home/demoScript";
import type { SearchItem } from "../src/lib/zhihu";
import type { Source } from "../src/lib/types";
import type { ComplianceIssue } from "../src/lib/home/types";

const CONFIGURED_ENV: Record<string, string | undefined> = {
  ZHIHU_OAUTH_APP_ID: "zhihu_app_s3_demo",
  ZHIHU_OAUTH_APP_KEY: "super_secret_do_not_leak_999",
  ZHIHU_OAUTH_REDIRECT_URI: "https://kanshan.example.com/api/auth/zhihu/callback",
  ZHIHU_OAUTH_AUTHORIZE_URL: "https://openapi.zhihu.com/authorize",
  ZHIHU_OAUTH_TOKEN_URL: "https://openapi.zhihu.com/access_token",
  ZHIHU_OAUTH_USERINFO_URL: "https://openapi.zhihu.com/user",
};

test("Zhihu OAuth adapter: config detection, status non-leakage & unconfigured graceful fallback", async () => {
  const emptyStatus = getZhihuOAuthStatus({});
  assert.equal(emptyStatus.configured, false);
  assert.deepEqual(emptyStatus.missingEnv, [
    "ZHIHU_OAUTH_APP_ID",
    "ZHIHU_OAUTH_APP_KEY",
    "ZHIHU_OAUTH_REDIRECT_URI",
  ]);
  assert.equal(emptyStatus.redirectUriConfigured, false);
  assert.equal(isZhihuOAuthConfigured({}), false);

  const okStatus = getZhihuOAuthStatus(CONFIGURED_ENV);
  assert.equal(okStatus.configured, true);
  assert.deepEqual(okStatus.missingEnv, []);
  assert.equal(okStatus.redirectUriConfigured, true);
  assert.equal(okStatus.redirectUri, CONFIGURED_ENV.ZHIHU_OAUTH_REDIRECT_URI);
  assert.equal(okStatus.authorizeBase, "https://openapi.zhihu.com/authorize");
  assert.ok(!JSON.stringify(okStatus).includes(CONFIGURED_ENV.ZHIHU_OAUTH_APP_KEY!), "status must never leak appKey");

  // Route handler /api/auth/zhihu/status never leaks secret even when env is set
  const prevKey = process.env.ZHIHU_OAUTH_APP_KEY;
  process.env.ZHIHU_OAUTH_APP_KEY = "route_secret_should_never_appear";
  try {
    const res = await zhihuStatusGET();
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes("route_secret_should_never_appear"));
  } finally {
    if (prevKey === undefined) delete process.env.ZHIHU_OAUTH_APP_KEY;
    else process.env.ZHIHU_OAUTH_APP_KEY = prevKey;
  }

  // Unconfigured /start: HTML redirect vs JSON 503
  const htmlStart = handleZhihuStart(new Request("https://kanshan.example.com/api/auth/zhihu/start", { headers: { Accept: "text/html" } }), {});
  assert.equal(htmlStart.status, 302);
  assert.equal(htmlStart.headers.get("location"), "/login?zhihu_oauth=unconfigured");

  const jsonStart = handleZhihuStart(new Request("https://kanshan.example.com/api/auth/zhihu/start", { headers: { Accept: "application/json" } }), {});
  assert.equal(jsonStart.status, 503);
  const jsonBody = (await jsonStart.json()) as { configured: boolean; missingEnv: string[] };
  assert.equal(jsonBody.configured, false);
  assert.equal(jsonBody.missingEnv.length, 3);
});

test("Zhihu OAuth adapter: authorize URL generation, exact redirect_uri check & open-redirect blocking", () => {
  assert.equal(sanitizeNextPath("/h/demo-1?plan=abc"), "/h/demo-1?plan=abc");
  assert.equal(sanitizeNextPath("https://evil.example/steal"), "/");
  assert.equal(sanitizeNextPath("//evil.example/steal"), "/");
  assert.equal(sanitizeNextPath("/\\evil.example"), "/");
  assert.equal(sanitizeNextPath("javascript:alert(1)"), "/");
  assert.equal(sanitizeNextPath("/ok\r\nSet-Cookie: evil=1"), "/");

  const state = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4";
  const built = buildZhihuAuthorizeUrl(state, "https://evil.example/phish", {
    expectedRedirectUri: CONFIGURED_ENV.ZHIHU_OAUTH_REDIRECT_URI,
    env: CONFIGURED_ENV,
  });
  assert.equal(built.nextPath, "/", "open redirect must be normalized to /");
  const u = new URL(built.url);
  assert.equal(u.origin + u.pathname, "https://openapi.zhihu.com/authorize");
  assert.equal(u.searchParams.get("app_id"), "zhihu_app_s3_demo");
  assert.equal(u.searchParams.get("redirect_uri"), "https://kanshan.example.com/api/auth/zhihu/callback");
  assert.equal(u.searchParams.get("response_type"), "code");
  assert.equal(u.searchParams.get("state"), state);

  assert.throws(
    () =>
      buildZhihuAuthorizeUrl(state, "/", {
        expectedRedirectUri: "https://evil.example/callback",
        env: CONFIGURED_ENV,
      }),
    /redirect_uri mismatch/,
  );
});

test("Zhihu OAuth adapter: start -> state validation -> mocked token & profile exchange -> SQLite session", async () => {
  // 1. Start sets HttpOnly SameSite=Lax state cookie and redirects to Zhihu
  const startRes = handleZhihuStart(
    new Request("https://kanshan.example.com/api/auth/zhihu/start?next=%2Fh%2Fhome-sg"),
    CONFIGURED_ENV,
  );
  assert.equal(startRes.status, 302);
  const authorizeLoc = startRes.headers.get("location") ?? "";
  const stateParam = new URL(authorizeLoc).searchParams.get("state") ?? "";
  assert.ok(stateParam.length >= 32);
  const stateCookie = startRes.headers.get("set-cookie") ?? "";
  assert.match(stateCookie, new RegExp(`${ZHIHU_STATE_COOKIE}=`));
  assert.match(stateCookie, /HttpOnly/i);
  assert.match(stateCookie, /SameSite=Lax/i);
  assert.match(stateCookie, /Max-Age=600/);

  const stateCookiePair = stateCookie.split(";")[0];
  const decoded = decodeZhihuStateCookie(stateCookiePair.split("=")[1], Date.now(), CONFIGURED_ENV);
  assert.equal(decoded?.next, "/h/home-sg");
  assert.equal(verifyZhihuState(stateParam, decoded?.state), true);
  assert.equal(verifyZhihuState("wrong-state-value-12345", decoded?.state), false);

  // 2. Callback rejects missing or mismatched state with 302 redirect to /login?zhihu_oauth=error&reason=invalid_state
  const badStateRes = await handleZhihuCallback(
    new Request(`https://kanshan.example.com/api/auth/zhihu/callback?code=abc&state=tampered_state_000000000000000000`, {
      headers: { cookie: stateCookiePair },
    }),
    async () => {
      throw new Error("should not call upstream on invalid state");
    },
    CONFIGURED_ENV,
  );
  assert.equal(badStateRes.status, 302);
  assert.equal(badStateRes.headers.get("location"), "/login?zhihu_oauth=error&reason=invalid_state");

  // 3. Direct token + profile helper calls with injectable fetchImpl
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url === CONFIGURED_ENV.ZHIHU_OAUTH_TOKEN_URL) {
      assert.equal(init?.method, "POST");
      const bodyStr = String(init?.body ?? "");
      assert.ok(bodyStr.includes("code=auth_code_777"));
      assert.ok(bodyStr.includes("app_id=zhihu_app_s3_demo"));
      assert.ok(bodyStr.includes("app_key=super_secret_do_not_leak_999"));
      return new Response(JSON.stringify({ code: 20000, access_token: "zh_tok_xyz", token_type: "Bearer", expires_in: 7200 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url === CONFIGURED_ENV.ZHIHU_OAUTH_USERINFO_URL) {
      const authHeader = (init?.headers as Record<string, string>)?.Authorization ?? "";
      assert.equal(authHeader, "Bearer zh_tok_xyz");
      return new Response(
        JSON.stringify({ id: "u_987654", url_token: "sg-bto-owner", name: "新加坡看房人", headline: "BTO 业主" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("not found", { status: 404 });
  };

  const tok = await exchangeZhihuCodeForToken("auth_code_777", mockFetch, CONFIGURED_ENV);
  assert.equal(tok.accessToken, "zh_tok_xyz");
  const prof = await fetchZhihuUserProfile(tok.accessToken, mockFetch, CONFIGURED_ENV);
  assert.equal(prof.uid, "u_987654");
  assert.equal(prof.name, "新加坡看房人");

  // 4. Full callback flow creates user, auth_sessions row, sets kanshan_auth, clears state cookie, and redirects to safe nextPath
  const cbRes = await handleZhihuCallback(
    new Request(`https://kanshan.example.com/api/auth/zhihu/callback?code=auth_code_777&state=${encodeURIComponent(stateParam)}`, {
      headers: { cookie: stateCookiePair },
    }),
    mockFetch,
    CONFIGURED_ENV,
  );
  assert.equal(cbRes.status, 302);
  assert.equal(cbRes.headers.get("location"), "/h/home-sg");
  const allCookies = cbRes.headers.getSetCookie?.() ?? [cbRes.headers.get("set-cookie") ?? ""];
  const authCookieLine = allCookies.find((c) => c.startsWith("kanshan_auth=")) ?? "";
  const clearedStateLine = allCookies.find((c) => c.startsWith(`${ZHIHU_STATE_COOKIE}=`)) ?? "";
  assert.ok(authCookieLine.includes("HttpOnly"), "kanshan_auth must be HttpOnly");
  assert.ok(clearedStateLine.includes("Max-Age=0"), "state cookie must be cleared");

  const authToken = authCookieLine.split(";")[0].split("=")[1];
  const sessionUser = resolveAuthToken(authToken);
  assert.ok(sessionUser, "session token must resolve to authenticated user");
  assert.equal(sessionUser.username, "zhihu_u_987654");
  assert.equal(sessionUser.displayName, "新加坡看房人");

  // Re-login with same Zhihu uid updates display_name idempotently without duplicating users
  const state2 = "f6e5d4c3b2a1f6e5d4c3b2a1f6e5d4c3";
  const cookie2 = `${ZHIHU_STATE_COOKIE}=${encodeZhihuStateCookie(state2, "/", Date.now(), CONFIGURED_ENV)}`;
  const cbRes2 = await handleZhihuCallback(
    new Request(`https://kanshan.example.com/api/auth/zhihu/callback?code=auth_code_777&state=${state2}`, {
      headers: { cookie: cookie2 },
    }),
    mockFetch,
    CONFIGURED_ENV,
  );
  assert.equal(cbRes2.status, 302);
  const countRow = db()
    .prepare("SELECT COUNT(*) AS c, MAX(zhihu_uid) AS zhihu_uid, MAX(auth_provider) AS auth_provider FROM users WHERE username = 'zhihu_u_987654'")
    .get() as { c: number; zhihu_uid: string | null; auth_provider: string | null };
  assert.equal(Number(countRow.c), 1, "Zhihu user upsert must be idempotent");
  assert.equal(countRow.zhihu_uid, "u_987654", "v14 users.zhihu_uid must be persisted");
  assert.equal(countRow.auth_provider, "zhihu", "v14 users.auth_provider must be 'zhihu'");
});

test("Verbatim citation trust layer: verified quotes pass, paraphrased/hallucinated dropped, ads filtered", async () => {
  const src: Source = {
    id: "S1",
    title: "新加坡组屋装修避坑",
    url: "https://www.zhihu.com/question/1001/answer/2002",
    author: "过来人A",
    badge: "装修达人",
    votes: 120,
    text: "新加坡四房式组屋的防空壕承重墙绝对不能打孔，进场前一定要先向 HDB 提交装修许可，不然会被责令还原。",
  };

  // Exact verbatim quote passes
  assert.equal(verifyQuote("防空壕承重墙绝对不能打孔", src), true);
  assert.deepEqual(verifyQuoteDetailed("防空壕承重墙绝对不能打孔", src), { ok: true });

  // Paraphrased / hallucinated quote is rejected as not_verbatim
  assert.equal(verifyQuote("防空壕墙体用膨胀螺丝浅打孔其实没问题", src), false);
  assert.deepEqual(verifyQuoteDetailed("防空壕墙体用膨胀螺丝浅打孔", src), { ok: false, reason: "not_verbatim" });

  // Too short (<6 chars) rejected
  assert.deepEqual(verifyQuoteDetailed("防空壕", src), { ok: false, reason: "too_short" });

  // Structured audit summary counts all 3 buckets cleanly
  const summary = auditQuoteCandidates([
    { quote: "进场前一定要先向 HDB 提交装修许可", source: src },
    { quote: "模型自己改写编造的一句不存在的话", source: src },
    { quote: "太短了", source: src },
    { quote: "佛山海运专线一站式搞定，加微信 abc888 免费报价", isAd: true },
  ]);
  assert.equal(summary.totalCandidates, 4);
  assert.equal(summary.verifiedCount, 1);
  assert.equal(summary.droppedUnverifiedCount, 2);
  assert.equal(summary.filteredAdCount, 1);
  assert.deepEqual(
    summary.samplesDropped.map((s) => s.reason),
    ["not_verbatim", "too_short", "ad_filtered"],
  );

  // Offline deterministic gate self-check proves active verification & interception
  const issues: ComplianceIssue[] = [
    { uid: "i1", itemId: "BED-Q-OAK", level: "warn", kind: "size", message: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" } },
  ];
  const gateAudit = runCitationGateSelfCheck(issues, "SG");
  assert.ok(gateAudit.verifiedCount >= 2, "gate self-check must verify genuine verbatim excerpts");
  assert.ok(gateAudit.droppedUnverifiedCount >= 1, "gate self-check must intercept hallucinated/short quotes");
  assert.ok(gateAudit.filteredAdCount >= 1, "gate self-check must intercept ad candidates");
  assert.ok(gateAudit.samplesDropped.some((s) => s.reason === "not_verbatim"));
  assert.ok(gateAudit.samplesDropped.some((s) => s.reason === "ad_filtered"));

  // Live signalsWithAuditFor preserves runtime counts when search + ask run
  const longText = "新加坡组屋买国内床架时，如果按一米五乘两米做，配当地一米五二乘一米九床垫会明显对不上，必须提前让佛山厂改内径。";
  const mockItems: SearchItem[] = [
    {
      Title: "国内买床架运新加坡 - 知乎",
      ContentType: "Answer",
      ContentID: "live-1",
      ContentText: longText,
      Url: "https://www.zhihu.com/question/555/answer/666",
      CommentCount: 2,
      VoteUpCount: 88,
      AuthorName: "狮城买家",
      AuthorAvatar: "",
      AuthorBadgeText: "",
      EditTime: 0,
      AuthorityLevel: "",
    },
    {
      Title: "海运专线",
      ContentType: "Answer",
      ContentID: "live-ad",
      ContentText: `${longText} 需要的加微信 ship999 免费报价`,
      Url: "https://www.zhihu.com/question/555/answer/777",
      CommentCount: 0,
      VoteUpCount: 300,
      AuthorName: "推广号",
      AuthorAvatar: "",
      AuthorBadgeText: "",
      EditTime: 0,
      AuthorityLevel: "",
    },
  ];
  assert.equal(looksLikeAd(mockItems[1]), true);
  const liveRes = await signalsWithAuditFor(
    issues,
    "SG",
    async () => mockItems,
    async () => JSON.stringify({ source: "S1", quote: "配当地一米五二乘一米九床垫会明显对不上" }),
  );
  assert.equal(liveRes.auditSource, "live");
  assert.equal(liveRes.signals.length, 1);
  assert.equal(liveRes.audit.verifiedCount, 1);
  assert.equal(liveRes.audit.filteredAdCount, 1);

  // Live hallucinated pick is dropped and tracked in audit
  const hallRes = await discussionFor(
    "climate",
    "SG",
    async () => mockItems,
    async () => JSON.stringify({ source: "S1", quote: "这是大模型杜撰的一段完全不在原文里的话" }),
  );
  assert.equal(hallRes?.quote, undefined);
  assert.equal(hallRes?.audit?.droppedUnverifiedCount, 1);
});

test("Real regulatory & industry anchors integrity and Trusted AI division policy", () => {
  assert.ok(TRUST_ANCHORS.length >= 5);
  const sg = anchorsForMarket("SG");
  const codes = new Set(sg.verified.map((a) => a.code));
  assert.ok(codes.has("IRAS-GST-9%"), "SG must include 9% IRAS GST anchor");
  assert.ok(codes.has("HDB-4RM-PERMIT"), "SG must include HDB 4-Room & Permit anchor");
  assert.ok(codes.has("FOSHAN-1220x2440"), "must include Foshan 1220x2440mm 4mm kerf anchor");
  assert.ok(codes.has("LCL-CBM-RULE"), "must include LCL CBM freight anchor");
  assert.equal(sg.boundaries.length, 1);
  assert.equal(sg.boundaries[0].code, "HONEST-BOUNDARY");

  // Verify specific factual figures are embedded
  const gst = sg.verified.find((a) => a.code === "IRAS-GST-9%")!;
  assert.match(gst.metric["zh-Hans"], /9%/);
  const foshan = sg.verified.find((a) => a.code === "FOSHAN-1220x2440")!;
  assert.match(foshan.metric["zh-Hans"], /1220\s*[×x]\s*2440/);
  assert.match(foshan.metric["zh-Hans"], /4\s*mm/);
  const hdb = sg.verified.find((a) => a.code === "HDB-4RM-PERMIT")!;
  assert.match(hdb.metric["zh-Hans"], /90–97/);

  // Trusted AI policy & tool classification
  assert.match(AI_DIVISION_POLICY.badge["zh-Hans"], /AI 只能决策，不能算账/);
  assert.equal(classifyToolResponsibility("place_item"), "spatial");
  assert.equal(classifyToolResponsibility("get_budget"), "cost_bom");
  assert.equal(classifyToolResponsibility("zhihu_experience"), "compliance_zhihu");
});

test("Bilateral Going-Global Demo Flow (?demo=1): 6 conversational turns, /factory handoff & MiniMax-H3 finale", () => {
  assert.equal(DEMO_STEPS.length, 6);
  assert.equal(DEMO_BILATERAL_LINKS.createHome, "/homes/new");
  assert.equal(DEMO_BILATERAL_LINKS.factoryPortal, "/factory");

  // Narrative emphasizes Trusted AI ("AI 只能决策，不能算账"), Foshan 1220×2440 CNC, Zhihu verbatim trust layer, /factory & MiniMax-H3
  assert.match(DEMO_STEPS[0].title["zh-Hans"], /AI 只能决策/);
  assert.match(DEMO_STEPS[2].title["zh-Hans"], /AI 只能决策，不能算账/);
  assert.match(DEMO_STEPS[2].narration["zh-Hans"], /1220×2440/);
  assert.match(DEMO_STEPS[4].narration["zh-Hans"], /知乎/);
  assert.match(DEMO_STEPS[4].narration["zh-Hans"], /\/factory/);
  assert.match(DEMO_STEPS[5].title["zh-Hans"], /MiniMax-H3-Image/);
  assert.match(DEMO_STEPS[5].title["zh-Hans"], /MiniMax-H3/);
});
