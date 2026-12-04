// Regression tests for all 9 P1 auth/login/UI/security fixes.
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { parseClaimedCount } from "../src/components/auth/AuthProvider";
import { createAuthSession, registerUser } from "../src/lib/auth";
import {
  AUTH_API_ERROR_COPY,
  AUTH_UI_COPY,
  authCopy,
  localizeAuthApiError,
  resolveLoginNotice,
} from "../src/lib/authI18n";
import {
  AUTH_INTENT_STORAGE_KEY,
  AUTH_INTENT_TTL_MS,
  clearAuthIntent,
  consumeAuthIntent,
  normalizeIntentPath,
  peekAuthIntent,
  saveAuthIntent,
} from "../src/lib/authIntent";
import * as store from "../src/lib/home/store";
import { LANGS } from "../src/lib/home/types";
import { classifyDesignPageAccess, classifyHomePageAccess } from "../src/lib/session";
import { getZhihuOAuthStatus } from "../src/lib/zhihuOAuth";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

test("P1-1 & P1-2: .fp-topbar HUD rules are scoped under .fp-hud and cinema dark nav defines high-contrast judge badge", () => {
  const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");

  // Exactly one unscoped `.fp-topbar {` rule (for FactoryPortal sticky header); HUD rules must be `.fp-hud .fp-topbar`
  const unscopedMatches = css.match(/^\.fp-topbar\s*\{/gm) ?? [];
  assert.equal(unscopedMatches.length, 1, "Only FactoryPortal sticky .fp-topbar may be unscoped");
  const hudScopedMatches = css.match(/\.fp-hud\s+\.fp-topbar\s*\{/g) ?? [];
  assert.ok(hudScopedMatches.length >= 2, "FirstPersonHUD desktop & mobile rules must be scoped to .fp-hud .fp-topbar");

  // Dark glass judge badge contrast override
  assert.ok(
    css.includes(".kh-nav.kh-nav-cinema.is-dark-glass .account-judge-badge"),
    "Dark cinema nav must style .account-judge-badge for high contrast",
  );
  assert.ok(css.includes("#7DD3FC"), "Dark glass judge badge should use high-contrast bright cyan #7DD3FC");

  // .kh-nav-inner widened >= 1360px
  const navInnerMatch = css.match(/\.kh-nav-inner\s*\{[\s\S]*?max-width:\s*(\d+)px/);
  assert.ok(navInnerMatch && Number(navInnerMatch[1]) >= 1360, ".kh-nav-inner max-width must be >= 1360px");
});

test("P1-3: authIntent persists/restores intent & draft across OAuth redirects with 5-minute TTL", () => {
  const storage = makeMemoryStorage();
  const t0 = 1_700_000_000_000;

  // Empty input is ignored
  assert.equal(saveAuthIntent({ path: "/h/demo1" }, storage), null);
  assert.equal(storage.getItem(AUTH_INTENT_STORAGE_KEY), null);

  // Save draft + actionLabel
  const saved = saveAuthIntent(
    {
      actionLabel: "继续看山师傅 AI 对话",
      path: "/h/demo1?plan=p1",
      intent: "ai_chat",
      draftText: "帮我把客厅沙发换成原木三人位",
      homeId: "demo1",
      ts: t0,
    },
    storage,
  );
  assert.ok(saved);
  assert.equal(saved.path, "/h/demo1?plan=p1");

  // Peek before TTL
  const peeked = peekAuthIntent(t0 + 60_000, storage);
  assert.equal(peeked?.draftText, "帮我把客厅沙发换成原木三人位");

  // Mismatched pathname does NOT consume
  assert.equal(consumeAuthIntent("/other", t0 + 60_000, storage), null);
  assert.ok(peekAuthIntent(t0 + 60_000, storage), "Mismatched path must leave intent intact");

  // Returning to same path with ?claimed=1 consumes & clears
  assert.equal(normalizeIntentPath("/h/demo1?plan=p1&claimed=1"), "/h/demo1?plan=p1");
  const consumed = consumeAuthIntent("/h/demo1?plan=p1&claimed=1", t0 + 60_000, storage);
  assert.equal(consumed?.actionLabel, "继续看山师傅 AI 对话");
  assert.equal(consumed?.draftText, "帮我把客厅沙发换成原木三人位");
  assert.equal(peekAuthIntent(t0 + 61_000, storage), null, "Consumed intent must be cleared");

  // Expired intent (> 5 min TTL) returns null and cleans up
  saveAuthIntent({ actionLabel: "Old", path: "/h/demo1", ts: t0 }, storage);
  assert.equal(peekAuthIntent(t0 + AUTH_INTENT_TTL_MS + 1, storage), null);
  assert.equal(storage.getItem(AUTH_INTENT_STORAGE_KEY), null);

  // Clear works cleanly
  saveAuthIntent({ actionLabel: "ClearMe", path: "/", ts: t0 }, storage);
  clearAuthIntent(storage);
  assert.equal(storage.getItem(AUTH_INTENT_STORAGE_KEY), null);

  // Dead onSuccess prop removed from AuthModal.tsx
  const authModalSrc = fs.readFileSync(path.join(process.cwd(), "src/components/auth/AuthModal.tsx"), "utf8");
  assert.ok(!authModalSrc.includes("onSuccess"), "Dead onSuccess prop must be removed from AuthModal.tsx");
  assert.ok(authModalSrc.includes("saveAuthIntent"), "AuthModal must persist intent before OAuth redirect");
});

test("P1-4: Zhihu OAuth frontend copy hides outdated CLIENT_ID/SECRET and matches backend missingEnv", () => {
  const status = getZhihuOAuthStatus({});
  assert.deepEqual(status.missingEnv, [
    "ZHIHU_OAUTH_APP_ID",
    "ZHIHU_OAUTH_APP_KEY",
    "ZHIHU_OAUTH_REDIRECT_URI",
  ]);
  for (const rel of ["src/components/home/LoginPage.tsx", "src/components/auth/AuthModal.tsx"]) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.ok(!src.includes("ZHIHU_OAUTH_CLIENT_ID / SECRET"), `${rel} must not hardcode wrong env var hint`);
    assert.ok(src.includes("missingEnv"), `${rel} must render real missingEnv from /api/auth/zhihu/status`);
  }
});

test("P1-5: parseClaimedCount bounds check & AuthProvider only toasts ?claimed=N after confirming nextUser !== null", () => {
  assert.equal(parseClaimedCount("1"), 1);
  assert.equal(parseClaimedCount("50"), 50);
  assert.equal(parseClaimedCount("0"), null);
  assert.equal(parseClaimedCount("-2"), null);
  assert.equal(parseClaimedCount("51"), null);
  assert.equal(parseClaimedCount("1.5"), null);
  assert.equal(parseClaimedCount("abc"), null);
  assert.equal(parseClaimedCount(null), null);

  const providerSrc = fs.readFileSync(path.join(process.cwd(), "src/components/auth/AuthProvider.tsx"), "utf8");
  assert.ok(providerSrc.includes("const nextUser = await refreshAuth()"));
  assert.ok(providerSrc.includes("nextUser !== null && claimed !== null"));
});

test("P1-6: resolveLoginNotice decouples zhihu_oauth, generic error, and reason params cleanly", () => {
  assert.deepEqual(resolveLoginNotice({ errorParam: "session_expired" }), {
    kind: "session_expired",
    severity: "info",
    isZhihuOAuth: false,
  });
  assert.deepEqual(resolveLoginNotice({ errorParam: "totally_unknown_error" }), {
    kind: "generic_error",
    severity: "info",
    isZhihuOAuth: false,
  });
  assert.deepEqual(resolveLoginNotice({ zhihuOAuth: "error", reason: "account_unverified" }), {
    kind: "zhihu_account_unverified",
    severity: "error",
    isZhihuOAuth: true,
  });
  assert.deepEqual(resolveLoginNotice({ zhihuOAuth: "error", reason: "invalid_state" }), {
    kind: "zhihu_invalid_state",
    severity: "error",
    isZhihuOAuth: true,
  });
  assert.deepEqual(resolveLoginNotice({ zhihuOAuth: "unconfigured" }), {
    kind: "zhihu_unconfigured",
    severity: "info",
    isZhihuOAuth: true,
  });
  assert.deepEqual(resolveLoginNotice({ reason: "auth_required" }), {
    kind: "auth_required",
    severity: "info",
    isZhihuOAuth: false,
  });
  assert.deepEqual(resolveLoginNotice({ reason: "private" }), {
    kind: "private",
    severity: "info",
    isZhihuOAuth: false,
  });
  assert.deepEqual(resolveLoginNotice({}), {
    kind: "none",
    severity: "info",
    isZhihuOAuth: false,
  });
});

test("P1-7: Share page 0-vote 0-comment feedback entry is reachable & viral CTA aligns with /?demo=1", () => {
  const feedbackSrc = fs.readFileSync(path.join(process.cwd(), "src/components/home/Feedback.tsx"), "utf8");
  assert.ok(
    feedbackSrc.includes("(Boolean(token) || total > 0 || hasComments)"),
    "FeedbackWidget must render comment toggle whenever share token is present even at 0 votes / 0 comments",
  );

  const sharePageSrc = fs.readFileSync(path.join(process.cwd(), "src/app/s/[token]/page.tsx"), "utf8");
  assert.ok(sharePageSrc.includes('href="/?demo=1"'), "Share page primary CTA must link to /?demo=1");
  assert.ok(sharePageSrc.includes("30 秒体验同款 3D 样板间"), "Share page primary CTA copy must align with zero-barrier 3D demo");
});

test("P1-8: /api/auth/login returns structured machine codes & all auth UI dictionaries cover 4 languages", async () => {
  // Invalid JSON -> 400 INVALID_REQUEST
  const badJson = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    }),
  );
  assert.equal(badJson.status, 400);
  assert.equal(((await badJson.json()) as { code?: string }).code, "INVALID_REQUEST");

  // Missing credentials -> 400 MISSING_CREDENTIALS
  const missingCreds = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "   ", password: "" }),
    }),
  );
  assert.equal(missingCreds.status, 400);
  assert.equal(((await missingCreds.json()) as { code?: string }).code, "MISSING_CREDENTIALS");

  // Wrong password -> 401 INVALID_CREDENTIALS
  const wrongCreds = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "foshan_boss", password: "wrong_password" }),
    }),
  );
  assert.equal(wrongCreds.status, 401);
  assert.equal(((await wrongCreds.json()) as { code?: string }).code, "INVALID_CREDENTIALS");

  // Verify 4-language completeness for all auth UI copy & API error codes
  for (const key of Object.keys(AUTH_UI_COPY) as Array<keyof typeof AUTH_UI_COPY>) {
    for (const lang of LANGS) {
      assert.ok(authCopy(key, lang).trim().length > 0, `AUTH_UI_COPY.${key}.${lang} must be non-empty`);
    }
  }
  for (const code of Object.keys(AUTH_API_ERROR_COPY)) {
    for (const lang of LANGS) {
      assert.ok(
        localizeAuthApiError(code, null, lang, "fallback").trim().length > 0,
        `AUTH_API_ERROR_COPY.${code}.${lang} must be non-empty`,
      );
    }
  }
  assert.equal(
    localizeAuthApiError("INVALID_CREDENTIALS", "raw", "en", "fallback"),
    "Invalid username or password.",
  );
  assert.equal(
    localizeAuthApiError("OWNER_PASSWORD_LOGIN_DISABLED", "raw", "en", "fallback").includes("Zhihu OAuth"),
    true,
  );

  // AccountMenu and AuthModal both integrate useLang()
  const accountSrc = fs.readFileSync(path.join(process.cwd(), "src/components/auth/AccountMenu.tsx"), "utf8");
  const modalSrc = fs.readFileSync(path.join(process.cwd(), "src/components/auth/AuthModal.tsx"), "utf8");
  assert.ok(accountSrc.includes("useLang"), "AccountMenu must use useLang()");
  assert.ok(modalSrc.includes("useLang"), "AuthModal must use useLang()");
});

test("P1-9: /h/[id] & /d/[id] eliminate unauthenticated private home ID enumeration oracle", async () => {
  const demo = await store.createHome({
    name: "P1-9 Demo",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    isDemo: true,
  });
  const regA = registerUser("p1_enum_owner", "Password123!");
  const regB = registerUser("p1_enum_other", "Password123!");
  assert.ok(regA.ok && regB.ok);
  const cookieA = `kanshan_auth=${createAuthSession(regA.user.id).token}`;
  const cookieB = `kanshan_auth=${createAuthSession(regB.user.id).token}`;

  const priv = await store.createHome({
    name: "P1-9 Private",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: regA.user.id,
  });

  // Unauthenticated: demo -> ok; private & nonexistent BOTH -> login_required (zero existence oracle!)
  assert.equal(await classifyHomePageAccess(new Request("http://localhost"), demo.home.id), "ok");
  assert.equal(await classifyHomePageAccess(new Request("http://localhost"), priv.home.id), "login_required");
  assert.equal(await classifyHomePageAccess(new Request("http://localhost"), "does_not_exist_999"), "login_required");
  assert.equal(await classifyDesignPageAccess(new Request("http://localhost"), priv.design.id), "login_required");
  assert.equal(await classifyDesignPageAccess(new Request("http://localhost"), "does_not_exist_design"), "login_required");

  // Authenticated: owner -> ok; other user & nonexistent -> missing
  assert.equal(await classifyHomePageAccess(new Request("http://localhost", { headers: { cookie: cookieA } }), priv.home.id), "ok");
  assert.equal(await classifyHomePageAccess(new Request("http://localhost", { headers: { cookie: cookieB } }), priv.home.id), "missing");
  assert.equal(await classifyHomePageAccess(new Request("http://localhost", { headers: { cookie: cookieA } }), "does_not_exist_999"), "missing");
  assert.equal(await classifyDesignPageAccess(new Request("http://localhost", { headers: { cookie: cookieA } }), "does_not_exist_design"), "missing");

  // /h/[id]/page.tsx redirects with reason=auth_required (matching /d/[id])
  const hPageSrc = fs.readFileSync(path.join(process.cwd(), "src/app/h/[id]/page.tsx"), "utf8");
  assert.ok(hPageSrc.includes("reason=auth_required"), "/h/[id]/page.tsx must redirect with reason=auth_required");
});
