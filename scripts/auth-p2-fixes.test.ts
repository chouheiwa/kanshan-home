// Regression tests for all 6 P2 UX/i18n/SSR-lang/lazy-demo improvements + P0 boundary guardrails.
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { GET as demoHomeGET } from "../src/app/api/homes/demo/route";
import { POST as judgeSessionPOST } from "../src/app/api/auth/judge-session/route";
import { T } from "../src/components/home/i18n";
import { listHomes } from "../src/lib/home/store";
import { LANGS } from "../src/lib/home/types";
import { LANG_COOKIE, parseAcceptLanguage, resolvePreferredLang } from "../src/lib/i18nServer";

test("P2-1: /login translates mascot lockup, uses empty initial city for placeholder, language-aware punctuation & mobile wrapping", () => {
  const root = process.cwd();
  const loginSrc = fs.readFileSync(path.join(root, "src/components/home/LoginPage.tsx"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");

  assert.ok(loginSrc.includes("mascotAdvisor:"), "LoginPage must define localized mascotAdvisor copy");
  assert.ok(loginSrc.includes("Kanshan AI Home Advisor"), "LoginPage must provide English mascot advisor translation");
  assert.ok(!loginSrc.includes("· 刘看山 AI 家装顾问"), "LoginPage must not hardcode Chinese mascot title in JSX");
  assert.ok(!loginSrc.includes('useState("佛山顺德")'), "Factory city input must default empty so localized placeholder renders");
  assert.ok(loginSrc.includes('lang === "en" ? ": " : "："'), "Signed-in punctuation must adapt to language");
  assert.ok(css.includes("@media (max-width: 480px)"), "globals.css must include 390px mobile wrapping rules for login");
});

test("P2-2 & P2-3: Studio write triggers stay clickable with lock/clone prompts and demo banner reflects actual L3 permissions", () => {
  const root = process.cwd();
  const studioSrc = fs.readFileSync(path.join(root, "src/components/home/Studio.tsx"), "utf8");
  const cardsSrc = fs.readFileSync(path.join(root, "src/components/home/StudioCards.tsx"), "utf8");

  // P2-2: Upload assets, ComparePlans apply, and Plan dropdown New Plan route through promptWriteBlocked instead of silent disabled
  assert.ok(studioSrc.includes("promptWriteBlocked(t(\"uploadAssetsShort\"))"), "Upload assets button must prompt login/clone");
  assert.ok(studioSrc.includes('data-testid="plan-menu-new-btn"'), "New plan menu item must be test-addressable and prompt login/clone");
  assert.ok(studioSrc.includes("onBlockedAction={promptWriteBlocked}"), "ComparePlans must wire onBlockedAction");
  assert.ok(cardsSrc.includes('data-testid={`compare-apply-${v.mode}`}'), "ComparePlans apply buttons must support soft-blocked clicks");

  // P2-3: 4-language demo/guest banners accurately describe L3 open permissions (3D walk, MEP, Wi-Fi, Fengshui)
  for (const key of ["demoReadOnlyBanner", "guestDemoBanner", "demoCloneToEditHint"] as const) {
    for (const lang of LANGS) {
      assert.ok(T[key][lang].trim().length > 10, `i18n T.${key}.${lang} must be populated`);
    }
  }
  assert.ok(!studioSrc.includes("水电切换与 AI 设计"), "Guest banner must no longer claim MEP viewing is locked");
  assert.ok(T.guestDemoBanner["zh-Hans"].includes("水电 / Wi-Fi / 格局风水"), "zh-Hans guest banner must mention open MEP/Wi-Fi/Fengshui viewing");
  assert.ok(T.guestDemoBanner.en.includes("MEP X-Ray, Wi-Fi & Fengshui"), "en guest banner must mention open MEP/Wi-Fi/Fengshui viewing");
});

test("P2-4: Share page /s/[token] softens locked export actions and mounts AccountMenu without touching P0-3", () => {
  const root = process.cwd();
  const exportViewSrc = fs.readFileSync(path.join(root, "src/components/home/ExportView.tsx"), "utf8");
  const exportActionsSrc = fs.readFileSync(path.join(root, "src/components/home/ExportActions.tsx"), "utf8");

  assert.ok(exportViewSrc.includes("shareMode={!owner}"), "ExportView must pass shareMode={!owner} to PrintButton & ExportPlanButtons");
  assert.ok(exportViewSrc.includes('<AccountMenu compact loginMode="modal" showSyncHint={owner} lang={lang} />'), "ExportView must mount AccountMenu in both owner and share modes");
  assert.ok(!exportViewSrc.includes("onAfterLogout"), "P0-3 guardrail: ExportView must not add logout redirects");
  assert.ok(exportActionsSrc.includes("ex-share-locked-btn"), "ExportActions must style guest share export buttons subtly");
});

test("P2-5: GET /api/homes/demo idempotently bootstraps official read-only demo home on empty DB without login wall", async () => {
  const before = await listHomes({ demoOnly: true });
  assert.equal(before.length, 0, "Fresh memory DB starts with 0 demo homes");

  const res1 = await demoHomeGET(new Request("http://localhost/api/homes/demo"));
  assert.equal(res1.status, 200);
  const body1 = (await res1.json()) as { home: { id: string; isDemo?: boolean; plans: { id: string }[] } };
  assert.equal(body1.home.isDemo, true);
  assert.ok(body1.home.plans.length >= 1, "Bootstrapped demo home must have at least 1 populated plan");

  // Second call is strictly idempotent and returns the same demo home
  const res2 = await demoHomeGET(new Request("http://localhost/api/homes/demo"));
  assert.equal(res2.status, 200);
  const body2 = (await res2.json()) as { home: { id: string } };
  assert.equal(body2.home.id, body1.home.id);

  const after = await listHomes({ demoOnly: true });
  assert.equal(after.length, 1, "Idempotent demo bootstrap must only create 1 demo home");

  const homesPageSrc = fs.readFileSync(path.join(process.cwd(), "src/components/home/HomesPage.tsx"), "utf8");
  assert.ok(homesPageSrc.includes('fetch("/api/homes/demo"'), "HomesPage L3 demo openers must call /api/homes/demo on empty DB");
});

test("P2-6: SSR language resolution follows ?lang= -> kanshan_lang cookie -> Accept-Language -> zh-Hans", () => {
  assert.equal(LANG_COOKIE, "kanshan_lang");

  // Priority 1: ?lang= wins over cookie and Accept-Language
  assert.equal(
    resolvePreferredLang({ queryLang: "ja", cookieLang: "en", acceptLanguage: "zh-CN,zh;q=0.9" }),
    "ja",
  );
  // Priority 2: cookie wins over Accept-Language when queryLang missing/invalid
  assert.equal(
    resolvePreferredLang({ queryLang: "invalid", cookieLang: "en", acceptLanguage: "zh-CN,zh;q=0.9" }),
    "en",
  );
  // Priority 3: Accept-Language header parsing with q-weights
  assert.equal(parseAcceptLanguage("fr-FR;q=0.5, en-US,en;q=0.9"), "en");
  assert.equal(parseAcceptLanguage("zh-TW,zh;q=0.8,en;q=0.5"), "zh-Hant");
  assert.equal(parseAcceptLanguage("zh-HK;q=0.9,en;q=0.8"), "zh-Hant");
  assert.equal(parseAcceptLanguage("zh-CN,zh;q=0.9"), "zh-Hans");
  assert.equal(parseAcceptLanguage("ja-JP,ja;q=0.9,en;q=0.8"), "ja");
  assert.equal(
    resolvePreferredLang({ queryLang: null, cookieLang: null, acceptLanguage: "en-GB,en;q=0.9" }),
    "en",
  );
  // Priority 4: fallback to zh-Hans
  assert.equal(
    resolvePreferredLang({ queryLang: null, cookieLang: null, acceptLanguage: "de-DE,fr;q=0.8" }),
    "zh-Hans",
  );

  // Client & SSR wiring checks
  const root = process.cwd();
  const uiSrc = fs.readFileSync(path.join(root, "src/components/home/ui.tsx"), "utf8");
  assert.ok(uiSrc.includes("kanshan_lang"), "useLang/rememberLang must sync kanshan_lang cookie");
  for (const rel of ["src/app/e/[id]/page.tsx", "src/app/s/[token]/page.tsx", "src/components/home/ExportView.tsx"]) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.ok(src.includes("resolveServerLang"), `${rel} must use resolveServerLang`);
  }
});

test("P0 Scope Guardrails: judge-session remains disabled by default (403)", async () => {
  const prev = process.env.ALLOW_E2E_JUDGE_SESSION;
  delete process.env.ALLOW_E2E_JUDGE_SESSION;
  try {
    const res = await judgeSessionPOST(new Request("http://localhost/api/auth/judge-session", { method: "POST" }));
    assert.equal(res.status, 403);
    assert.equal(((await res.json()) as { code?: string }).code, "JUDGE_PASSWORDLESS_DISABLED");
  } finally {
    if (prev !== undefined) process.env.ALLOW_E2E_JUDGE_SESSION = prev;
  }
});
