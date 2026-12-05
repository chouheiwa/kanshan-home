// Comprehensive regression tests for P0-2 (2B/2C account scope boundary),
// P0-3 (private-route immediate logout & BroadcastChannel multi-tab sync),
// plus P1-4 origin fallback, P1-6 factory_needs_zhihu mapping, and P1-8 factory register error codes.
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { GET as meGET } from "../src/app/api/auth/me/route";
import { POST as aiRenderPOST } from "../src/app/api/designs/[id]/ai-render/route";
import { POST as chatPOST } from "../src/app/api/designs/[id]/chat/route";
import { PATCH as designPATCH } from "../src/app/api/designs/[id]/route";
import { GET as shareGET } from "../src/app/api/designs/[id]/share/route";
import { POST as designsPOST } from "../src/app/api/designs/route";
import { POST as factoryRegisterPOST } from "../src/app/api/factory/auth/register/route";
import { GET as factoryDeskGET } from "../src/app/api/factory/desk/route";
import { POST as floorplanImportPOST } from "../src/app/api/floorplan/import/route";
import { POST as glossPOST } from "../src/app/api/gloss/route";
import { POST as clonePOST } from "../src/app/api/homes/[id]/clone/route";
import { GET as homesGET, POST as homesPOST } from "../src/app/api/homes/route";
import { POST as shareFeedbackPOST } from "../src/app/api/share/[token]/feedback/route";
import {
  AUTH_COOKIE,
  createAuthSession,
  createIsolatedJudgeUser,
  isFactoryOnlyUser,
  requireOwnerSession,
  resolveAccountScope,
} from "../src/lib/auth";
import { resolveLoginNotice } from "../src/lib/authI18n";
import {
  AUTH_SYNC_CHANNEL,
  buildPrivateLogoutRedirectUrl,
  isAlwaysPrivateAuthPath,
} from "../src/lib/authSync";
import {
  DEMO_FACTORY_PASS,
  ensureDemoFactoryAccounts,
} from "../src/lib/factoryAuth";
import * as store from "../src/lib/home/store";
import { assertHomeAccess } from "../src/lib/session";
import { getZhihuOAuthConfig, getZhihuOAuthStatus, upsertZhihuUser } from "../src/lib/zhihuOAuth";
import {
  DEFAULT_LANG,
  htmlLangAttr,
  matchBrowserLanguages,
  parseAcceptLanguage,
  resolvePreferredLang,
} from "../src/lib/i18nLang";

async function loginFactoryCookie(username: string, password = DEMO_FACTORY_PASS): Promise<string> {
  const res = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    }),
  );
  assert.equal(res.status, 200, `Expected ${username} factory login to succeed`);
  const setCookie = res.headers.get("set-cookie") ?? "";
  const pair = setCookie.split(";")[0];
  assert.ok(pair.startsWith(`${AUTH_COOKIE}=`), "Must receive kanshan_auth cookie");
  return pair;
}

test("P0-2: Pure 2B factory accounts are classified as factory_staff and blocked (HTTP 403 FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API) from ALL 2C owner APIs", async () => {
  ensureDemoFactoryAccounts();
  const bossCookie = await loginFactoryCookie("foshan_boss");

  // 1. /api/auth/me exposes accountScope = "factory_staff"
  const meRes = await meGET(new Request("http://localhost/api/auth/me", { headers: { cookie: bossCookie } }));
  assert.equal(meRes.status, 200);
  const meJson = (await meRes.json()) as {
    user: { id: string; username: string };
    accountScope: string;
    factory: { id: string } | null;
  };
  assert.equal(meJson.user.username, "foshan_boss");
  assert.equal(meJson.accountScope, "factory_staff");
  assert.ok(meJson.factory?.id);

  // Create a demo home & share token for endpoint testing
  const demo = await store.createHome({
    name: "P0-2 Official Demo",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    isDemo: true,
  });
  const shareTok = store.shareToken(demo.design.id);

  // 2. Every 2C owner write / AI / clone / share / feedback endpoint must return 403 + FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API
  const checks: Array<[string, Promise<Response>]> = [
    [
      "POST /api/homes",
      homesPOST(
        new Request("http://localhost/api/homes", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: bossCookie },
          body: JSON.stringify({ name: "Factory Illegal Home", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
        }),
      ),
    ],
    [
      "POST /api/designs",
      designsPOST(
        new Request("http://localhost/api/designs", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: bossCookie },
          body: JSON.stringify({ market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
        }),
      ),
    ],
    [
      "POST /api/homes/[id]/clone",
      clonePOST(
        new Request(`http://localhost/api/homes/${demo.home.id}/clone`, {
          method: "POST",
          headers: { cookie: bossCookie },
        }),
        { params: Promise.resolve({ id: demo.home.id }) },
      ),
    ],
    [
      "PATCH /api/designs/[id]",
      designPATCH(
        new Request(`http://localhost/api/designs/${demo.design.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", cookie: bossCookie },
          body: JSON.stringify({ title: "Tamper" }),
        }),
        { params: Promise.resolve({ id: demo.design.id }) },
      ),
    ],
    [
      "POST /api/designs/[id]/chat",
      chatPOST(
        new Request(`http://localhost/api/designs/${demo.design.id}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: bossCookie },
          body: JSON.stringify({ message: "换沙发" }),
        }),
        { params: Promise.resolve({ id: demo.design.id }) },
      ),
    ],
    [
      "POST /api/designs/[id]/ai-render",
      aiRenderPOST(
        new Request(`http://localhost/api/designs/${demo.design.id}/ai-render`, {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: bossCookie },
          body: JSON.stringify({ kind: "fast_render", style: "cream_wood" }),
        }),
        { params: Promise.resolve({ id: demo.design.id }) },
      ),
    ],
    [
      "POST /api/gloss",
      glossPOST(
        new Request("http://localhost/api/gloss", {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: bossCookie },
          body: JSON.stringify({ text: "测试", lang: "en" }),
        }),
      ),
    ],
    [
      "POST /api/floorplan/import",
      floorplanImportPOST(
        new Request("http://localhost/api/floorplan/import?format=dxf", {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream", cookie: bossCookie },
          body: "0\nEOF\n",
        }),
      ),
    ],
    [
      "GET /api/designs/[id]/share",
      shareGET(
        new Request(`http://localhost/api/designs/${demo.design.id}/share`, {
          headers: { cookie: bossCookie },
        }),
        { params: Promise.resolve({ id: demo.design.id }) },
      ),
    ],
    [
      "POST /api/share/[token]/feedback",
      shareFeedbackPOST(
        new Request(`http://localhost/api/share/${shareTok}/feedback`, {
          method: "POST",
          headers: { "Content-Type": "application/json", cookie: bossCookie },
          body: JSON.stringify({ itemId: "SOF-JP-3", vote: "up" }),
        }),
        { params: Promise.resolve({ token: shareTok }) },
      ),
    ],
  ];

  for (const [label, promise] of checks) {
    const res = await promise;
    assert.equal(res.status, 403, `${label} must return 403 for factory_staff`);
    const body = (await res.json()) as { code?: string };
    assert.equal(body.code, "FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API", `${label} must return FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API`);
  }

  // 3. assertHomeAccess write/clone also rejects factory_staff with 403
  const deniedClone = await assertHomeAccess(
    new Request("http://localhost", { headers: { cookie: bossCookie } }),
    demo.home.id,
    "clone",
  );
  assert.ok(deniedClone);
  assert.equal(deniedClone.status, 403);

  // 4. Factory user still retains full 2B Factory Portal access!
  const deskRes = await factoryDeskGET(new Request("http://localhost/api/factory/desk", { headers: { cookie: bossCookie } }));
  assert.equal(deskRes.status, 200, "foshan_boss must retain full /api/factory/desk access");

  // 5. Newly registered 2B factory account is also factory_staff and blocked from POST /api/homes
  const regRes = await factoryRegisterPOST(
    new Request("http://localhost/api/factory/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        factoryName: "佛山顺德测试新厂",
        city: "佛山顺德",
        username: "p02_new_factory_boss",
        password: "Password123!",
      }),
    }),
  );
  assert.equal(regRes.status, 201);
  const newFacCookie = (regRes.headers.get("set-cookie") ?? "").split(";")[0];
  const newFacHomeRes = await homesPOST(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: newFacCookie },
      body: JSON.stringify({ name: "Should Fail", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
    }),
  );
  assert.equal(newFacHomeRes.status, 403);
  assert.equal(((await newFacHomeRes.json()) as { code?: string }).code, "FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API");
});

test("P0-2: Zhihu OAuth owner_zhihu and E2E judge_sandbox retain full 2C owner privileges", async () => {
  const zhihuUser = upsertZhihuUser({
    uid: "998877665544332211",
    fullname: "知乎业主测试",
    name: "知乎业主测试",
    headline: "看山家装业主",
  });
  assert.equal(resolveAccountScope(zhihuUser), "owner_zhihu");
  assert.equal(isFactoryOnlyUser(zhihuUser), false);

  const zhihuCookie = `${AUTH_COOKIE}=${createAuthSession(zhihuUser.id).token}`;
  const ownerCheck = requireOwnerSession(new Request("http://localhost", { headers: { cookie: zhihuCookie } }));
  assert.equal(ownerCheck.ok, true);
  if (ownerCheck.ok) {
    assert.equal(ownerCheck.scope, "owner_zhihu");
  }

  const createZhihuHome = await homesPOST(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: zhihuCookie },
      body: JSON.stringify({ name: "知乎业主私人屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
    }),
  );
  assert.equal(createZhihuHome.status, 200);

  // Judge sandbox retains 2C access
  const { user: judgeUser } = createIsolatedJudgeUser();
  assert.equal(resolveAccountScope(judgeUser), "judge_sandbox");
  assert.equal(isFactoryOnlyUser(judgeUser), false);

  const judgeCookie = `${AUTH_COOKIE}=${createAuthSession(judgeUser.id).token}`;
  const createJudgeHome = await homesPOST(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: judgeCookie },
      body: JSON.stringify({ name: "评委沙盒测试屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
    }),
  );
  assert.equal(createJudgeHome.status, 200);

  // Pure factory user listing /api/homes only sees demo homes, never private owner homes
  const bossCookie = await loginFactoryCookie("foshan_boss");
  const listForFactory = await homesGET(new Request("http://localhost/api/homes", { headers: { cookie: bossCookie } }));
  assert.equal(listForFactory.status, 200);
  const listed = ((await listForFactory.json()) as { homes: Array<{ isDemo?: boolean }> }).homes;
  assert.ok(listed.every((h) => h.isDemo === true), "Factory account GET /api/homes must only expose demo homes");
});

test("P0-2 SSR & LoginPage wiring + P1-6 factory_needs_zhihu mapping", () => {
  const root = process.cwd();
  for (const rel of ["src/app/homes/new/page.tsx", "src/app/new/page.tsx", "src/app/d/[id]/page.tsx"]) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.ok(src.includes("isFactoryOnlyUser"), `${rel} must block pure factory users on SSR`);
    assert.ok(
      src.includes("/login?tab=owner&reason=factory_needs_zhihu"),
      `${rel} must redirect factory_staff to /login?tab=owner&reason=factory_needs_zhihu`,
    );
  }

  const loginSrc = fs.readFileSync(path.join(root, "src/components/home/LoginPage.tsx"), "utf8");
  assert.ok(loginSrc.includes("isPureFactoryUser"), "LoginPage must handle pure factory user on owner tab");
  assert.ok(loginSrc.includes('data-testid="factory-owner-boundary-notice"'));
  assert.ok(loginSrc.includes('data-testid="factory-goto-portal-btn"'));

  // P1-6 mapping
  assert.deepEqual(resolveLoginNotice({ reason: "factory_needs_zhihu" }), {
    kind: "factory_needs_zhihu",
    severity: "info",
    isZhihuOAuth: false,
  });
  assert.deepEqual(resolveLoginNotice({ errorParam: "factory_needs_zhihu" }), {
    kind: "factory_needs_zhihu",
    severity: "info",
    isZhihuOAuth: false,
  });
});

test("P0-3: Private-route logout URL builder, always-private matcher & BroadcastChannel('kanshan_auth') wiring", () => {
  assert.equal(AUTH_SYNC_CHANNEL, "kanshan_auth");
  assert.equal(
    buildPrivateLogoutRedirectUrl("/d/abc123"),
    "/login?next=%2Fd%2Fabc123&reason=private",
  );
  assert.equal(
    buildPrivateLogoutRedirectUrl("/h/home_42"),
    "/login?next=%2Fh%2Fhome_42&reason=private",
  );
  assert.equal(
    buildPrivateLogoutRedirectUrl("//evil.example"),
    "/login?next=%2F&reason=private",
  );
  assert.equal(isAlwaysPrivateAuthPath("/d/abc123"), true);
  assert.equal(isAlwaysPrivateAuthPath("/homes/new"), true);
  assert.equal(isAlwaysPrivateAuthPath("/new"), true);
  assert.equal(isAlwaysPrivateAuthPath("/"), false);
  assert.equal(isAlwaysPrivateAuthPath("/s/sharetok"), false);

  const root = process.cwd();
  const providerSrc = fs.readFileSync(path.join(root, "src/components/auth/AuthProvider.tsx"), "utf8");
  assert.ok(providerSrc.includes("subscribeAuthLogout"));
  assert.ok(providerSrc.includes("broadcastAuthLogout"));
  assert.ok(providerSrc.includes("redirectAfterPrivateLogout"));

  const studioSrc = fs.readFileSync(path.join(root, "src/components/home/Studio.tsx"), "utf8");
  assert.ok(studioSrc.includes("privateRoute={!isDemoReadOnly}"));
  assert.ok(studioSrc.includes("redirectAfterPrivateLogout"));

  const newHomeSrc = fs.readFileSync(path.join(root, "src/components/home/NewHome.tsx"), "utf8");
  assert.ok(newHomeSrc.includes("redirectAfterPrivateLogout"));

  const exportSrc = fs.readFileSync(path.join(root, "src/components/home/ExportView.tsx"), "utf8");
  assert.ok(exportSrc.includes("privateRoute={owner}"));
});

test("P1-4 request-origin callback fallback & P1-8 factory register structured error codes", async () => {
  // P1-4: With appId & appKey set but no explicit REDIRECT_URI / SITE_URL, request origin derives callback URI
  const envNoRedirect = {
    ZHIHU_OAUTH_APP_ID: "app_12345",
    ZHIHU_OAUTH_APP_KEY: "secret_key_999",
  };
  const req = new Request("https://demo.kanshan.test/api/auth/zhihu/status", {
    headers: { host: "demo.kanshan.test", "x-forwarded-proto": "https" },
  });
  const cfg = getZhihuOAuthConfig(envNoRedirect, req);
  assert.equal(cfg.redirectUri, "https://demo.kanshan.test/api/auth/zhihu/callback");
  const st = getZhihuOAuthStatus(envNoRedirect, req);
  assert.equal(st.configured, true);
  assert.deepEqual(st.missingEnv, []);

  // P1-8: /api/factory/auth/register returns structured error codes
  const badName = await factoryRegisterPOST(
    new Request("http://localhost/api/factory/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ factoryName: "A", username: "fac_valid", password: "Password123!" }),
    }),
  );
  assert.equal(badName.status, 400);
  assert.equal(((await badName.json()) as { code?: string }).code, "FACTORY_NAME_INVALID");

  const badPass = await factoryRegisterPOST(
    new Request("http://localhost/api/factory/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ factoryName: "佛山有效工厂", username: "fac_valid_2", password: "123" }),
    }),
  );
  assert.equal(badPass.status, 400);
  assert.equal(((await badPass.json()) as { code?: string }).code, "PASSWORD_INVALID");
});

test("Browser language auto-detection (SSR + Client): follows ?lang -> saved/cookie -> Accept-Language/navigator.languages -> zh-Hans fallback", () => {
  assert.equal(DEFAULT_LANG, "zh-Hans");

  // Accept-Language header parsing with q-value weights
  assert.equal(parseAcceptLanguage("zh-CN,zh;q=0.9,en;q=0.8"), "zh-Hans");
  assert.equal(parseAcceptLanguage("zh-TW,zh;q=0.9"), "zh-Hant");
  assert.equal(parseAcceptLanguage("zh-HK,zh;q=0.9,en;q=0.8"), "zh-Hant");
  assert.equal(parseAcceptLanguage("zh-MO;q=0.9,zh-CN;q=0.8"), "zh-Hant");
  assert.equal(parseAcceptLanguage("ja-JP,ja;q=0.9,en;q=0.8"), "ja");
  assert.equal(parseAcceptLanguage("en-US,en;q=0.9"), "en");
  assert.equal(parseAcceptLanguage("fr-FR,de-DE;q=0.8"), null);
  assert.equal(parseAcceptLanguage(""), null);
  assert.equal(parseAcceptLanguage(null), null);

  // Client navigator.languages matching
  assert.equal(matchBrowserLanguages(["zh-CN", "en-US"]), "zh-Hans");
  assert.equal(matchBrowserLanguages(["zh-SG", "en"]), "zh-Hans");
  assert.equal(matchBrowserLanguages(["zh-TW", "zh-CN"]), "zh-Hant");
  assert.equal(matchBrowserLanguages(["ja-JP", "en-US"]), "ja");
  assert.equal(matchBrowserLanguages(["en-GB", "zh-CN"]), "en");
  assert.equal(matchBrowserLanguages(["fr-FR", "es-ES"]), null);

  // Full resolver priority: ?lang > saved/cookie > Accept-Language / browserLanguages > zh-Hans fallback
  assert.equal(
    resolvePreferredLang({ acceptLanguage: "zh-CN,zh;q=0.9,en;q=0.8" }),
    "zh-Hans",
  );
  assert.equal(
    resolvePreferredLang({ acceptLanguage: "zh-TW,zh;q=0.9" }),
    "zh-Hant",
  );
  assert.equal(
    resolvePreferredLang({ acceptLanguage: "ja-JP,ja;q=0.9,en;q=0.8" }),
    "ja",
  );
  assert.equal(
    resolvePreferredLang({ acceptLanguage: "en-US,en;q=0.9" }),
    "en",
  );
  // Empty / unknown language strictly falls back to zh-Hans (never en!)
  assert.equal(resolvePreferredLang({ acceptLanguage: "" }), "zh-Hans");
  assert.equal(resolvePreferredLang({ acceptLanguage: "fr-FR" }), "zh-Hans");
  assert.equal(resolvePreferredLang({ browserLanguages: ["fr-FR", "de-DE"] }), "zh-Hans");
  assert.equal(resolvePreferredLang({}), "zh-Hans");

  // Manual user preference (cookie or saved localStorage) overrides browser language
  assert.equal(
    resolvePreferredLang({ cookieLang: "en", acceptLanguage: "zh-CN,zh;q=0.9" }),
    "en",
  );
  assert.equal(
    resolvePreferredLang({ savedLang: "ja", browserLanguages: ["zh-CN", "en-US"] }),
    "ja",
  );

  // Explicit URL ?lang= overrides saved preference and browser language
  assert.equal(
    resolvePreferredLang({ queryLang: "zh-Hant", savedLang: "en", cookieLang: "en", acceptLanguage: "en-US" }),
    "zh-Hant",
  );

  // HTML lang attribute mapping
  assert.equal(htmlLangAttr("zh-Hans"), "zh-CN");
  assert.equal(htmlLangAttr("zh-Hant"), "zh-TW");
  assert.equal(htmlLangAttr("ja"), "ja");
  assert.equal(htmlLangAttr("en"), "en");

  // Source guardrails: ui.tsx no longer hardcodes useState<Lang>("en") and layout.tsx injects SSR initialLang
  const root = process.cwd();
  const uiSrc = fs.readFileSync(path.join(root, "src/components/home/ui.tsx"), "utf8");
  assert.ok(!uiSrc.includes('useState<Lang>("en")'), "ui.tsx must not hardcode useState<Lang>('en')");
  assert.ok(uiSrc.includes("LangProvider"), "ui.tsx must export LangProvider for SSR->client hydration sync");

  const layoutSrc = fs.readFileSync(path.join(root, "src/app/layout.tsx"), "utf8");
  assert.ok(layoutSrc.includes("resolveServerLang"), "layout.tsx must resolve SSR language from cookie/Accept-Language");
  assert.ok(layoutSrc.includes("<LangProvider initialLang={initialLang}>"), "layout.tsx must pass initialLang to LangProvider");
});
