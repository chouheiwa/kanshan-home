import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";
import { loginAsOwnerSandbox } from "./helpers/auth";

const WECHAT_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.49(0x18003131) NetType/WIFI Language/zh_CN";

test.describe("Item #158 — Growth Conversion & Ultra-Simple 1-Step /homes/new", () => {
  test("Homepage quick-preset hook -> /homes/new guest preview -> draft saved + contextual AuthModal -> resume after auth", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);

    try {
      // 1. Homepage Hero quick-preset hook bar
      await page.goto("/");
      await expect(page.getByTestId("hero-quick-preset-bar")).toBeVisible();
      await expect(page.getByTestId("hero-preset-upload")).toBeVisible();
      await expect(page.getByTestId("hero-preset-2br")).toBeVisible();
      await expect(page.getByTestId("hero-preset-3br")).toBeVisible();
      await expect(page.getByTestId("hero-preset-4br")).toBeVisible();

      // Click 3-Bed preset -> lands directly on /homes/new?preset=3br without login wall
      await page.getByTestId("hero-preset-3br").click();
      await page.waitForURL(/\/homes\/new\?preset=3br/, { timeout: 15_000 });

      await expect(page.getByTestId("simple-newhome-page")).toBeVisible();
      await expect(page.getByTestId("newhome-upload-hero")).toBeVisible();
      await expect(page.getByTestId("newhome-upload-plan-btn")).toBeVisible();
      await expect(page.getByTestId("newhome-category-tabs")).toBeVisible();
      // Advanced settings collapsed by default
      await expect(page.getByTestId("newhome-advanced-toggle")).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByTestId("newhome-advanced-body")).toHaveCount(0);
      // Preselected 3-bed card is highlighted
      await expect(page.getByTestId("estate-card-est-cn-105-3br2b")).toHaveAttribute("aria-pressed", "true");

      // 2. Clicking 1-click create as guest saves draft in sessionStorage & pops contextual AuthModal (zero POST /api/homes)
      let postHomesCalled = false;
      page.on("request", (req) => {
        if (req.url().endsWith("/api/homes") && req.method() === "POST") postHomesCalled = true;
      });

      await page.getByTestId("quick-create-est-cn-105-3br2b").click();
      const authModal = page.getByTestId("auth-modal");
      await expect(authModal).toBeVisible();
      await expect(authModal).toHaveAttribute("data-auth-intent", "create_home");
      await expect(page.getByTestId("auth-modal-title")).toContainText("保存并生成你的 3D 户型");
      await expect(page.getByTestId("auth-modal-trust-badges").locator("li")).toHaveCount(3);
      await expect(authModal.locator("input")).toHaveCount(0);
      expect(postHomesCalled).toBe(false);

      const savedDraft = await page.evaluate(() => sessionStorage.getItem("kanshan_pending_new_home"));
      expect(savedDraft).toBeTruthy();
      expect(savedDraft).toContain("est-cn-105-3br2b");

      // 3. Authenticate via E2E harness and return to /homes/new?resume=1 -> auto-creates and lands in Studio!
      await loginAsOwnerSandbox(page);
      await page.goto("/homes/new?resume=1");
      await page.waitForURL(/\/h\/[a-z0-9]+/i, { timeout: 20_000 });
      await expect(page.locator(".wb-rail")).toBeVisible({ timeout: 20_000 });

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test("WeChat browser UA shows gentle tip on AuthModal & /login; Studio read-only triggers pop scenario-specific AuthModal; ?demo=1 completion card works", async ({
    browser,
  }) => {
    const meta = readMeta();
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: "zh-CN",
      userAgent: WECHAT_UA,
    });
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);

    try {
      // 1. /login inside WeChat UA shows wechat tip
      await page.goto("/login");
      await expect(page.getByTestId("login-wechat-oauth-tip")).toBeVisible();
      await expect(page.getByTestId("login-wechat-oauth-tip")).toContainText("在浏览器打开");

      // 2. Demo Studio read-only contextual AuthModal triggers (Style Swap & Fengshui)
      await page.goto(`/h/${meta.demoHomeId}`);
      await expect(page.getByTestId("guest-readonly-banner")).toBeVisible();

      // Style Swap panel apply button pops style_swap AuthModal + WeChat tip
      await page.locator('.wb-rail [data-rail="style"]').click();
      await page.locator('[data-testid^="apply-theme-"]').first().click();
      const authModal = page.getByTestId("auth-modal");
      await expect(authModal).toBeVisible();
      await expect(authModal).toHaveAttribute("data-auth-intent", "style_swap");
      await expect(page.getByTestId("auth-modal-title")).toContainText("一键换装与材质搭配");
      await expect(page.getByTestId("wechat-oauth-tip")).toBeVisible();
      await page.getByTestId("auth-modal-close").click();
      await expect(authModal).toBeHidden();

      // Fengshui panel ask-AI button pops fengshui AuthModal
      await page.locator('.wb-rail [data-rail="fengshui"]').click();
      await page.getByTestId("fs-ask-ai").click();
      await expect(authModal).toBeVisible();
      await expect(authModal).toHaveAttribute("data-auth-intent", "fengshui");
      await expect(page.getByTestId("auth-modal-title")).toContainText("一键格局风水化煞");
      await page.getByTestId("auth-modal-close").click();
      await expect(authModal).toBeHidden();

      // 3. ?demo=1&step=5 Completion Strong Conversion Card
      await page.goto(`/h/${meta.demoHomeId}?demo=1&step=5`);
      const convCard = page.getByTestId("demo-complete-conversion-card");
      await expect(convCard).toBeVisible({ timeout: 15_000 });
      await expect(convCard).toContainText("这套 3D 精装方案就是 AI 60 秒生成的");
      await expect(page.getByTestId("demo-complete-primary-cta")).toContainText("知乎一键登录");
      await expect(page.getByTestId("demo-complete-replay-btn")).toBeVisible();

      await page.getByTestId("demo-complete-primary-cta").click();
      await expect(authModal).toBeVisible();
      await expect(authModal).toHaveAttribute("data-auth-intent", "create_home");
      await page.getByTestId("auth-modal-close").click();

      // Replay button resets cleanly to Stage 0
      await page.getByTestId("demo-complete-replay-btn").click();
      await expect(page.getByTestId("demo-director")).toHaveAttribute("data-step", "0");

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  test("Mobile 390x844: Homepage & /homes/new show visible conversion CTAs with 0px horizontal overflow", async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "zh-CN" });
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);

    try {
      await page.goto("/");
      await expect(page.getByTestId("account-login-btn")).toBeVisible();
      await expect(page.getByTestId("mobile-growth-cta-bar")).toBeVisible();
      await expect(page.getByTestId("hero-quick-preset-bar")).toBeVisible();
      const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(homeOverflow, `Homepage 390px overflow ${homeOverflow}px`).toBeLessThanOrEqual(2);

      await page.goto("/homes/new");
      await expect(page.getByTestId("simple-newhome-page")).toBeVisible();
      await expect(page.getByTestId("newhome-upload-plan-btn")).toBeVisible();
      await expect(page.getByTestId("account-login-btn")).toBeVisible();
      await expect(page.getByTestId("cn-renovation-status-row")).toBeVisible();
      const newOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(newOverflow, `/homes/new 390px overflow ${newOverflow}px`).toBeLessThanOrEqual(2);

      // Verify all 4 mobile category tabs render full text with ZERO ellipsis truncation & zero right-edge clipping
      const tabsContainer = page.getByTestId("newhome-category-tabs");
      const tabsBox = await tabsContainer.boundingBox();
      expect(tabsBox).toBeTruthy();
      const tabButtons = tabsContainer.locator('[role="tab"]');
      const tabCount = await tabButtons.count();
      expect(tabCount).toBe(4);
      for (let i = 0; i < tabCount; i++) {
        const truncated = await tabButtons.nth(i).evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(truncated, `Category tab #${i} text truncated by ${truncated}px`).toBeLessThanOrEqual(2);
        const btnBox = await tabButtons.nth(i).boundingBox();
        expect(btnBox).toBeTruthy();
        expect(btnBox!.x + btnBox!.width, `Category tab #${i} clipped past right edge`).toBeLessThanOrEqual(
          tabsBox!.x + tabsBox!.width + 2,
        );
      }

      // Verify preset cards across CN / SG / Villa / Community have zero vertical clipping and full CTA visibility
      for (const tabId of ["newhome-cat-cn", "newhome-cat-sg", "newhome-cat-villa", "newhome-cat-community"] as const) {
        await page.getByTestId(tabId).click();
        const cardReport = await page.evaluate(() => {
          const wraps = [...document.querySelectorAll(".nh-plan-card-wrap")];
          return wraps.map((w) => {
            const btn = w.querySelector("button.sample");
            const qbtn = w.querySelector(".nh-card-quick-btn");
            const wr = w.getBoundingClientRect();
            const qr = qbtn ? qbtn.getBoundingClientRect() : null;
            return {
              wrapH: wr.height,
              wrapVClip: w.scrollHeight - w.clientHeight,
              btnVClip: btn ? btn.scrollHeight - btn.clientHeight : 0,
              qbtnVisible: qr ? qr.height >= 30 && qr.bottom <= wr.bottom + 2 : false,
            };
          });
        });
        expect(cardReport.length, `${tabId} should render preset cards`).toBeGreaterThan(0);
        for (const c of cardReport) {
          expect(c.wrapH, `${tabId} card collapsed vertically`).toBeGreaterThanOrEqual(120);
          expect(c.wrapVClip, `${tabId} card wrap clipped vertically`).toBeLessThanOrEqual(2);
          expect(c.btnVClip, `${tabId} card button clipped vertically`).toBeLessThanOrEqual(2);
          expect(c.qbtnVisible, `${tabId} card CTA button clipped/hidden`).toBe(true);
        }
      }

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});
