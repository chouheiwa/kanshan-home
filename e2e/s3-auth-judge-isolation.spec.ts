import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";
import { createHomeInContext, createJudgeSession } from "./helpers/auth";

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

  test("anonymous visitor hitting L1-gated action triggers AuthModal cleanly, and sees Copilot quota bar + Reverse-UGC draft copy", async ({
    browser,
  }) => {
    const meta = readMeta();
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);

    try {
      // 1. Anonymous visitor clicks L1-gated "Copy share link" on public demo export page -> AuthModal appears cleanly
      await page.goto(`/d/${meta.demoDesignId}?lang=zh-Hans`);
      const copyShareBtn = page.getByTestId("copy-share-btn");
      await expect(copyShareBtn).toBeVisible();
      await copyShareBtn.click();

      const authModal = page.getByTestId("auth-modal");
      await expect(authModal).toBeVisible();
      await expect(page.getByTestId("auth-modal-reason")).toBeVisible();
      await expect(page.getByTestId("auth-modal-zhihu")).toBeVisible();
      await expect(page.getByTestId("auth-modal-zhihu-hint")).toBeVisible();
      await expect(page.getByTestId("auth-modal-judge-btn")).toBeVisible();
      await expect(page.getByTestId("auth-modal-factory-link")).toHaveAttribute("href", "/login?tab=factory");
      await expect(authModal.locator('input[type="password"]')).toHaveCount(0);
      await expect(authModal.locator("input")).toHaveCount(0);
      await page.getByTestId("auth-modal-close").click();
      await expect(authModal).toBeHidden();

      // 2. Anonymous visitor creates their 1 free sandbox home -> Copilot displays remaining quota bar & Reverse-UGC card works
      const { home } = await createHomeInContext(page, {
        name: "[E2E] 匿名额度与反向UGC体验屋",
        market: "SG",
        lang: "zh-Hans",
        floorplanId: "sg-hdb-4rm",
      });

      await page.goto(`/h/${home.id}`);
      await expect(page.locator(".wb-rail")).toBeVisible();

      // Open floating AI Copilot drawer -> verify non-intrusive remaining quota bar
      await page.getByTestId("copilot-trigger").click();
      const quotaBar = page.getByTestId("copilot-anon-quota-bar");
      await expect(quotaBar).toBeVisible();
      await expect(page.getByTestId("copilot-anon-quota-text")).toContainText("3/3");

      // Clicking quick-login link on quota bar opens AuthModal without crashing
      await page.getByTestId("copilot-quota-login-btn").click();
      await expect(authModal).toBeVisible();
      await page.getByTestId("auth-modal-close").click();
      await expect(authModal).toBeHidden();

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

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});
