import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test.describe("S3 Auth, Multi-Judge Isolation & Copilot/Reverse-UGC UX", () => {
  test("two concurrent judge contexts receive distinct judge_* accounts, isolated homes, cross-access 404, and valid live Studios", async ({
    browser,
  }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    const errorsA = trackPageErrors(pageA);
    const errorsB = trackPageErrors(pageB);

    try {
      const judgeA = await createJudgeSession(pageA);
      const judgeB = await createJudgeSession(pageB);

      expect(judgeA.user.username).toMatch(/^judge_[a-f0-9]+$/i);
      expect(judgeB.user.username).toMatch(/^judge_[a-f0-9]+$/i);
      expect(judgeA.user.username).not.toBe(judgeB.user.username);
      expect(judgeA.homeId).not.toBe(judgeB.homeId);
      expect(judgeA.designId).not.toBe(judgeB.designId);

      // Verify /api/homes strict isolation: Judge A sees Judge A's home and NEVER Judge B's home (and vice versa)
      const homesResA = await pageA.request.get("/api/homes");
      expect(homesResA.ok()).toBeTruthy();
      const homesA = ((await homesResA.json()) as { homes: { id: string }[] }).homes.map((h) => h.id);
      expect(homesA).toContain(judgeA.homeId);
      expect(homesA).not.toContain(judgeB.homeId);

      const homesResB = await pageB.request.get("/api/homes");
      expect(homesResB.ok()).toBeTruthy();
      const homesB = ((await homesResB.json()) as { homes: { id: string }[] }).homes.map((h) => h.id);
      expect(homesB).toContain(judgeB.homeId);
      expect(homesB).not.toContain(judgeA.homeId);

      // Cross-judge design access must be strictly rejected (404)
      const crossReadA = await pageA.request.get(`/api/designs/${judgeB.designId}`);
      expect(crossReadA.status()).toBe(404);
      const crossReadB = await pageB.request.get(`/api/designs/${judgeA.designId}`);
      expect(crossReadB.status()).toBe(404);

      // Both judges open their cloned live editable Studio cleanly
      await pageA.goto(`/h/${judgeA.homeId}`);
      await expect(pageA.locator(".wb-topbar")).toBeVisible();
      await expect(pageA.locator(".wb-rail")).toBeVisible();
      await expect(pageA.locator(".budget-card")).toBeVisible();

      await pageB.goto(`/h/${judgeB.homeId}`);
      await expect(pageB.locator(".wb-topbar")).toBeVisible();
      await expect(pageB.locator(".wb-rail")).toBeVisible();
      await expect(pageB.locator(".budget-card")).toBeVisible();

      expect(errorsA).toEqual([]);
      expect(errorsB).toEqual([]);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("Option A: unauthenticated /d/[id] redirects to /login; guest on demo /h/[id] triggers AuthModal cleanly, and 1-click Judge unlocks Studio & Reverse-UGC draft copy", async ({
    browser,
  }) => {
    const meta = readMeta();
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);

    try {
      // 1. Unauthenticated visit to /d/[demoDesignId] redirects cleanly to /login?next=...&reason=auth_required
      // and /login displays ONLY Zhihu OAuth for 2C (ZERO 评委 / 独立沙盒 / 免密 buttons or copy)
      await page.goto(`/d/${meta.demoDesignId}?lang=zh-Hans`);
      await page.waitForURL(/\/login\?/, { timeout: 15_000 });
      expect(page.url()).toContain("reason=auth_required");
      await expect(page.getByTestId("login-zhihu-btn")).toBeVisible();
      await expect(page.getByTestId("judge-session-btn")).toHaveCount(0);
      await expect(page.locator(".login-card")).not.toContainText("评委");
      await expect(page.locator(".login-card")).not.toContainText("独立沙盒");
      await expect(page.locator(".login-card")).not.toContainText("免密");

      // 2. Unauthenticated visitor passively views official demo /h/[demoHomeId] -> sees guest read-only banner (zero "免登录" / "3/3" / "评委" copy)
      await page.goto(`/h/${meta.demoHomeId}`);
      await expect(page.locator(".wb-rail")).toBeVisible();
      await expect(page.getByTestId("guest-readonly-banner")).toBeVisible();
      await expect(page.getByTestId("guest-readonly-banner")).not.toContainText("评委");
      await expect(page.getByTestId("copilot-anon-quota-bar")).toHaveCount(0);

      // Clicking AI Copilot trigger pops AuthModal cleanly (Zhihu OAuth ONLY, ZERO judge sandbox buttons/copy, ZERO password inputs)
      await page.getByTestId("copilot-trigger").click();
      const authModal = page.getByTestId("auth-modal");
      await expect(authModal).toBeVisible();
      await expect(page.getByTestId("auth-modal-reason")).toBeVisible();
      await expect(page.getByTestId("auth-modal-zhihu")).toBeVisible();
      await expect(page.getByTestId("auth-modal-zhihu-hint")).toBeVisible();
      await expect(page.getByTestId("auth-modal-judge-btn")).toHaveCount(0);
      await expect(authModal).not.toContainText("评委");
      await expect(authModal).not.toContainText("独立沙盒");
      await expect(authModal).not.toContainText("免密");
      await expect(page.getByTestId("auth-modal-factory-link")).toHaveAttribute("href", "/login?tab=factory");
      await expect(authModal.locator('input[type="password"]')).toHaveCount(0);
      await expect(authModal.locator("input")).toHaveCount(0);

      // 3. Authenticate via E2E harness helper & verify unlocked Studio -> Reverse-UGC card works
      const session = await createJudgeSession(page);
      await page.goto(`/h/${session.homeId}?plan=${session.designId}`);
      await expect(page.locator(".wb-rail")).toBeVisible();
      await expect(page.getByTestId("guest-readonly-banner")).toHaveCount(0);

      // Verify Reverse-UGC card in 避坑审核 tab shows honest offline badge, copy-draft button, and Zhihu S3 plaza CTA
      await page.locator('.inspector-tabs [role="tab"]', { hasText: /避坑|Audit/ }).click();
      const reverseCard = page.getByTestId("zhihu-reverse-ugc-card").first();
      await expect(reverseCard).toBeVisible();
      await expect(reverseCard.getByTestId("reverse-ugc-offline-badge")).toContainText("离线示例");
      await expect(reverseCard.getByTestId("reverse-ugc-plaza-cta")).toBeVisible();

      const copyDraftBtn = reverseCard.getByTestId("reverse-ugc-copy-draft");
      await expect(copyDraftBtn).toContainText("一键复制");
      await copyDraftBtn.click();
      await expect(copyDraftBtn).toContainText("已复制");

      // Verify Studio DOM text contains zero internal Zhihu API IDs, daily quotas, or developer debug jargon
      const studioBodyText = await page.locator("body").innerText();
      for (const forbidden of [
        "hot_list",
        "global_search",
        "zhihu_search",
        "100/day",
        "5000/day",
        "endpoint",
        "/api/v1/",
        "questionsFor()",
        "ZHIHU_ACCESS_SECRET",
      ]) {
        expect(studioBodyText, `Studio UI must not expose "${forbidden}"`).not.toContain(forbidden);
      }

      // 4. Verify Homepage Zhihu Insights section renders clean C-end copy with zero internal quota/API debug tags
      await page.goto("/?lang=zh-Hans");
      const insightsCard = page.getByTestId("zhihu-insights-card");
      await expect(insightsCard).toBeVisible();
      await expect(page.getByTestId("zhihu-hot-topics-col")).toBeVisible();
      await expect(page.getByTestId("zhihu-global-checks-col")).toBeVisible();
      await expect(page.getByTestId("zhihu-capabilities-strip")).toBeVisible();
      const homeBodyText = await page.locator("body").innerText();
      for (const forbidden of [
        "hot_list",
        "global_search",
        "zhihu_search",
        "100/day",
        "5000/day",
        "endpoint",
        "/api/v1/",
        "/api/zhihu/insights",
        "l1_memory",
        "live_fresh",
      ]) {
        expect(homeBodyText, `Homepage UI must not expose "${forbidden}"`).not.toContain(forbidden);
      }

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});
