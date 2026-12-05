// Item #158 unit & integration regression tests:
// - Contextual AuthModal scenarios, trust badges & WeChat UA detection (4 languages)
// - /homes/new pending draft persistence & TTL expiry
// - /homes/new guest preview allowed while strictly enforcing 2B factory isolation & 401 backend auth
// - Homepage quick-preset hook, DemoDirector Turn 5 conversion card & Studio read-only conversion triggers
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { POST as homesPOST } from "../src/app/api/homes/route";
import { POST as floorplanImportPOST } from "../src/app/api/floorplan/import/route";
import {
  AUTH_SCENARIO_COPY,
  AUTH_TRUST_BADGES,
  PENDING_NEW_HOME_KEY,
  PENDING_NEW_HOME_TTL_MS,
  WECHAT_OAUTH_TIP,
  clearPendingNewHomeDraft,
  defaultOnboardingConfigForLang,
  isWeChatBrowser,
  normalizeAuthScenario,
  readPendingNewHomeDraft,
  resolveAuthScenario,
  savePendingNewHomeDraft,
  type AuthIntentScenario,
} from "../src/lib/authGrowth";
import { readUploadedPlan, scaleImportedPlanToArea } from "../src/lib/home/readPlan";
import { LANGS } from "../src/lib/home/types";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test("Item #158: Contextual AuthModal scenarios & 3 trust badges cover all 7 intents in all 4 languages", () => {
  const expectedScenarios: AuthIntentScenario[] = [
    "ai_render",
    "ai_chat",
    "create_home",
    "kids_room",
    "fengshui",
    "style_swap",
    "general",
  ];

  for (const s of expectedScenarios) {
    const resolved = resolveAuthScenario(s);
    assert.equal(resolved.scenario, s);
    for (const lang of LANGS) {
      assert.ok(resolved.badge[lang].trim().length > 0, `${s}.badge.${lang} must be non-empty`);
      assert.ok(resolved.title[lang].trim().length > 0, `${s}.title.${lang} must be non-empty`);
      assert.ok(resolved.subtitle[lang].trim().length > 0, `${s}.subtitle.${lang} must be non-empty`);
      for (const forbidden of ["评委", "独立沙盒", "免密", "微信登录", "手机号登录"]) {
        assert.ok(!resolved.title[lang].includes(forbidden), `${s}.title.${lang} must not include "${forbidden}"`);
        assert.ok(!resolved.subtitle[lang].includes(forbidden), `${s}.subtitle.${lang} must not include "${forbidden}"`);
      }
    }
  }

  assert.equal(AUTH_SCENARIO_COPY.ai_render.title["zh-Hans"], "知乎一键登录 · 免费生成你的电影级实景效果图");
  assert.equal(normalizeAuthScenario("render_photo"), "ai_render");
  assert.equal(normalizeAuthScenario("copilot_chat"), "ai_chat");
  assert.equal(normalizeAuthScenario("clone_home"), "create_home");
  assert.equal(normalizeAuthScenario("kids_stage"), "kids_room");
  assert.equal(normalizeAuthScenario("fengshui_fix"), "fengshui");
  assert.equal(normalizeAuthScenario("theme_swap"), "style_swap");
  assert.equal(normalizeAuthScenario("unknown_xyz"), "general");
  assert.equal(normalizeAuthScenario(undefined), "general");

  assert.equal(AUTH_TRUST_BADGES.length, 3);
  for (const badge of AUTH_TRUST_BADGES) {
    for (const lang of LANGS) {
      assert.ok(badge.label[lang].trim().length > 0, `trust badge ${badge.id}.${lang} must be non-empty`);
    }
  }
});

test("Item #158: WeChat browser UA detection & 4-language tip copy", () => {
  assert.equal(
    isWeChatBrowser(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.49(0x18003131) NetType/WIFI Language/zh_CN",
    ),
    true,
  );
  assert.equal(
    isWeChatBrowser(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36 micromessenger/8.0",
    ),
    true,
  );
  assert.equal(
    isWeChatBrowser(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    ),
    false,
  );
  assert.equal(isWeChatBrowser(""), false);

  for (const lang of LANGS) {
    const tip = WECHAT_OAUTH_TIP[lang];
    assert.ok(tip.trim().length > 20, `WECHAT_OAUTH_TIP.${lang} must be populated`);
    assert.ok(!tip.includes("微信登录"), "Must not advertise fake WeChat login");
    assert.ok(!tip.includes("手机号登录"), "Must not advertise fake phone login");
  }
});

test("Item #158: /homes/new pending draft saves, restores, clears & expires cleanly after TTL", () => {
  const storage = makeMemoryStorage();
  const t0 = 1_750_000_000_000;

  const saved = savePendingNewHomeDraft(
    {
      mode: "template",
      floorplanId: "est-cn-105-3br2b",
      name: "我的新家 · 三室两厅",
      market: "CN",
      autoSubmit: true,
      ts: t0,
    },
    storage,
  );
  assert.ok(saved);
  assert.ok(storage.getItem(PENDING_NEW_HOME_KEY));

  const restored = readPendingNewHomeDraft(t0 + 30_000, storage);
  assert.equal(restored?.mode, "template");
  assert.equal(restored?.floorplanId, "est-cn-105-3br2b");
  assert.equal(restored?.name, "我的新家 · 三室两厅");
  assert.equal(restored?.autoSubmit, true);

  // Expired after TTL
  assert.equal(readPendingNewHomeDraft(t0 + PENDING_NEW_HOME_TTL_MS + 1, storage), null);
  assert.equal(storage.getItem(PENDING_NEW_HOME_KEY), null);

  // Clear works cleanly
  savePendingNewHomeDraft({ mode: "upload", autoOpenUpload: true, ts: t0 }, storage);
  clearPendingNewHomeDraft(storage);
  assert.equal(storage.getItem(PENDING_NEW_HOME_KEY), null);
});

test("Item #158: /homes/new SSR allows guest preview while preserving 2B factory isolation & strict 401 backend auth", async () => {
  const root = process.cwd();

  // 1. SSR pages must NOT redirect unauthenticated !user, MUST redirect pure 2B factory users
  for (const rel of ["src/app/homes/new/page.tsx", "src/app/new/page.tsx"]) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.ok(!src.includes("if (!user)"), `${rel} must allow unauthenticated preview without SSR redirect`);
    assert.ok(src.includes("isFactoryOnlyUser"), `${rel} must still block 2B factory users`);
    assert.ok(
      src.includes("/login?tab=owner&reason=factory_needs_zhihu"),
      `${rel} must redirect 2B factory users to /login?tab=owner&reason=factory_needs_zhihu`,
    );
  }

  // 2. Backend write & floorplan import endpoints STILL strictly return 401 for unauthenticated requests
  const homeRes = await homesPOST(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Guest Blocked", market: "CN", lang: "zh-Hans", floorplanId: "est-cn-105-3br2b" }),
    }),
  );
  assert.equal(homeRes.status, 401);

  const importRes = await floorplanImportPOST(
    new Request("http://localhost/api/floorplan/import?format=dxf", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: "0\nEOF\n",
    }),
  );
  assert.equal(importRes.status, 401);
});

test("Item #158: Static wiring checks for AuthModal, LoginPage, NewHome, HomesPage, DemoDirector & Studio", () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

  const authModal = read("src/components/auth/AuthModal.tsx");
  assert.ok(authModal.includes("resolveAuthScenario"));
  assert.ok(authModal.includes('data-testid="auth-modal-trust-badges"'));
  assert.ok(authModal.includes('data-testid="wechat-oauth-tip"'));
  assert.ok(authModal.includes("isWeChatBrowser"));

  const loginPage = read("src/components/home/LoginPage.tsx");
  assert.ok(loginPage.includes("isWeChatBrowser"));
  assert.ok(loginPage.includes('data-testid="login-wechat-oauth-tip"'));

  const newHome = read("src/components/home/NewHome.tsx");
  assert.ok(newHome.includes('data-testid="newhome-upload-hero"'));
  assert.ok(newHome.includes('data-testid="newhome-category-tabs"'));
  assert.ok(newHome.includes('data-testid="newhome-advanced-toggle"'));
  assert.ok(newHome.includes("savePendingNewHomeDraft"));
  assert.ok(newHome.includes("readPendingNewHomeDraft"));
  assert.ok(newHome.includes("onCreateNow"));

  const homesPage = read("src/components/home/HomesPage.tsx");
  assert.ok(homesPage.includes('data-testid="hero-quick-preset-bar"'));
  assert.ok(homesPage.includes('data-testid="hero-preset-upload"'));
  assert.ok(homesPage.includes('data-testid="hero-preset-2br"'));
  assert.ok(homesPage.includes('data-testid="hero-preset-3br"'));
  assert.ok(homesPage.includes('data-testid="hero-preset-4br"'));
  assert.ok(homesPage.includes('data-testid="mobile-growth-cta-bar"'));

  const demoDirector = read("src/components/home/DemoDirector.tsx");
  assert.ok(demoDirector.includes('data-testid="demo-complete-conversion-card"'));
  assert.ok(demoDirector.includes('data-testid="demo-complete-primary-cta"'));
  assert.ok(demoDirector.includes('data-testid="demo-complete-replay-btn"'));
  assert.ok(demoDirector.includes("这套 3D 精装方案就是 AI 60 秒生成的"));

  const studio = read("src/components/home/Studio.tsx");
  assert.ok(studio.includes('"ai_render"'));
  assert.ok(studio.includes('"ai_chat"'));
  assert.ok(studio.includes('"fengshui"'));
  assert.ok(studio.includes('"kids_room"'));
  assert.ok(studio.includes('"style_swap"'));
});

test("Item #158 follow-up: language-inferred default market & area-based floorplan scaling via sqrt(targetArea/rawArea)", async () => {
  // 1. Language -> default market & floorplan mapping
  assert.equal(defaultOnboardingConfigForLang("zh-Hans").market, "CN");
  assert.equal(defaultOnboardingConfigForLang("zh-Hans").floorplanId, "est-cn-105-3br2b");
  assert.equal(defaultOnboardingConfigForLang("zh-Hant").market, "HK");
  assert.equal(defaultOnboardingConfigForLang("ja").market, "JP");
  assert.equal(defaultOnboardingConfigForLang("en").market, "SG");

  // 2. Real JPEG floorplan parsed with area=115 (no width!) scales cleanly to ~115 m²
  const svg = Buffer.from(
    '<svg width="410" height="220" xmlns="http://www.w3.org/2000/svg">' +
      '<rect width="410" height="220" fill="white"/>' +
      '<path d="M12 12 H398 V208 H12 Z M205 12 V85 M205 124 V208" stroke="black" stroke-width="12" fill="none"/>' +
    "</svg>",
  );
  const jpeg = await sharp(svg).jpeg({ quality: 88 }).toBuffer();
  const planByArea = await readUploadedPlan(jpeg, "jpg", undefined, 115);
  const totalArea = planByArea.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(Math.abs(totalArea - 115) < 4, `Expected total area ~115 m², got ${totalArea}`);

  // scaleImportedPlanToArea scales existing plan accurately
  const rescaled = scaleImportedPlanToArea(planByArea, 95);
  const rescaledArea = rescaled.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(Math.abs(rescaledArea - 95) < 3, `Expected rescaled area ~95 m², got ${rescaledArea}`);
});
