import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test.describe("Item #124 — Option A Enforcement (Unauthenticated Users Cannot Operate)", () => {
  test("backend API security: unauthenticated mutations, LLM, render, upload & clone endpoints ALL return 401 AUTH_REQUIRED", async ({
    request,
  }) => {
    const meta = readMeta();
    const checks: Array<[string, number]> = [];

    const postHomes = await request.post("/api/homes", {
      data: { name: "Unauth Home", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" },
    });
    checks.push(["POST /api/homes", postHomes.status()]);

    const postDesigns = await request.post("/api/designs", {
      data: { market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" },
    });
    checks.push(["POST /api/designs", postDesigns.status()]);

    const postGloss = await request.post("/api/gloss", {
      data: { text: "知乎测试原话", lang: "en" },
    });
    checks.push(["POST /api/gloss", postGloss.status()]);

    const postFloorplan = await request.post("/api/floorplan/import?format=dxf", {
      headers: { "Content-Type": "application/octet-stream" },
      data: "0\nEOF\n",
    });
    checks.push(["POST /api/floorplan/import", postFloorplan.status()]);

    const postClone = await request.post(`/api/homes/${meta.demoHomeId}/clone`);
    checks.push(["POST /api/homes/<demoId>/clone", postClone.status()]);

    const patchDesign = await request.patch(`/api/designs/${meta.demoDesignId}`, {
      data: { title: "Tampered Without Login" },
    });
    checks.push(["PATCH /api/designs/<demoDesignId>", patchDesign.status()]);

    const postChat = await request.post(`/api/designs/${meta.demoDesignId}/chat`, {
      data: { message: "帮我换沙发" },
    });
    checks.push(["POST /api/designs/<demoDesignId>/chat", postChat.status()]);

    const postAiRender = await request.post(`/api/designs/${meta.demoDesignId}/ai-render`, {
      data: { kind: "fast_render", style: "cream_wood" },
    });
    checks.push(["POST /api/designs/<demoDesignId>/ai-render", postAiRender.status()]);

    for (const [label, status] of checks) {
      expect(status, `${label} must return 401`).toBe(401);
    }

    // /api/auth/me returns user=null and quotas=null (no guest free-trial quota copy)
    const meRes = await request.get("/api/auth/me");
    expect(meRes.status()).toBe(200);
    const meJson = (await meRes.json()) as { user: unknown; quotas: unknown };
    expect(meJson.user).toBeNull();
    expect(meJson.quotas).toBeNull();
  });

  test("SSR page gates: unauthenticated /d/<demoDesignId> redirects to /login; /homes/new & /new allow guest preview and gate creation via contextual AuthModal", async ({
    browser,
  }) => {
    const meta = readMeta();
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      let postHomesCalled = false;
      page.on("request", (req) => {
        if (req.url().endsWith("/api/homes") && req.method() === "POST") postHomesCalled = true;
      });

      await page.goto("/homes/new");
      await expect(page.getByTestId("simple-newhome-page")).toBeVisible();
      await page.getByTestId("newhome-primary-create-btn").click();
      await expect(page.getByTestId("auth-modal")).toBeVisible();
      await expect(page.getByTestId("auth-modal")).toHaveAttribute("data-auth-intent", "create_home");
      expect(postHomesCalled).toBe(false);

      await page.goto("/new");
      await page.waitForURL(/\/homes\/new/, { timeout: 15_000 });
      await expect(page.getByTestId("simple-newhome-page")).toBeVisible();

      await page.goto(`/d/${meta.demoDesignId}`);
      await page.waitForURL(/\/login\?/, { timeout: 15_000 });
      expect(page.url()).toContain("reason=auth_required");
    } finally {
      await ctx.close();
    }
  });

  test("Option A frontend studio gate: guest can passively view demo 3D; clicking furniture / MEP craft / Copilot / Clone / Export opens AuthModal without mutating; 1-click Judge unlocks full Studio", async ({
    browser,
  }) => {
    const meta = readMeta();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = trackPageErrors(page);
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        if (/WebGL|context lost|THREE\.WebGLRenderer/i.test(txt)) return;
        consoleErrors.push(txt);
      }
    });

    try {
      await page.goto(`/h/${meta.demoHomeId}`);
      await expect(page.locator(".wb-topbar")).toBeVisible();
      await expect(page.locator(".wb-rail")).toBeVisible();
      await expect(page.getByTestId("guest-readonly-banner")).toBeVisible();
      await expect(page.locator("body")).not.toContainText("免登录体验");

      const authModal = page.getByTestId("auth-modal");

      // 1. Clicking a furniture item in the plan list does NOT open FurnitureSizerPopover and opens AuthModal cleanly
      const firstFurnitureItem = page.locator(".items-list li[data-placement-uid]").first();
      await expect(firstFurnitureItem).toBeVisible();
      await firstFurnitureItem.click();
      await expect(authModal).toBeVisible();
      await expect(page.getByTestId("furniture-sizer-popover")).toHaveCount(0);
      await page.getByTestId("auth-modal-close").click();
      await expect(authModal).toBeHidden();

      // 2. Clicking MEP craft switcher button (via passive X-Ray view) does NOT mutate routing mode and opens AuthModal
      await page.locator(".wb-canvas-controls button.xray-btn").first().click();
      const craftBar = page.getByTestId("xray-craft-bar");
      await expect(craftBar).toBeVisible();
      const beforeCraft = await craftBar.locator("button[aria-pressed='true']").getAttribute("data-testid");
      const otherCraftBtn = craftBar.locator("button[aria-pressed='false']").first();
      await otherCraftBtn.click();
      await expect(authModal).toBeVisible();
      expect(await craftBar.locator("button[aria-pressed='true']").getAttribute("data-testid")).toBe(beforeCraft);
      await page.getByTestId("auth-modal-close").click();
      await expect(authModal).toBeHidden();

      // 3. Clicking Copilot trigger opens AuthModal (no guest quota bar)
      await page.getByTestId("copilot-trigger").click();
      await expect(authModal).toBeVisible();
      await page.getByTestId("auth-modal-close").click();
      await expect(authModal).toBeHidden();

      // 4. Clicking Copy-to-my-plan opens AuthModal
      await page.getByTestId("demo-clone-btn").click();
      await expect(authModal).toBeVisible();
      await page.getByTestId("auth-modal-close").click();
      await expect(authModal).toBeHidden();

      // 5. Clicking Export CTA opens AuthModal with ONLY Zhihu OAuth (ZERO judge sandbox buttons or copy)
      await page.getByTestId("topbar-export-cta").click();
      await expect(authModal).toBeVisible();
      await expect(page.getByTestId("auth-modal-zhihu")).toBeVisible();
      await expect(page.getByTestId("auth-modal-zhihu")).toContainText(/知乎账号一键登录|Sign in with Zhihu/);
      await expect(page.getByTestId("auth-modal-judge-btn")).toHaveCount(0);
      await expect(authModal).not.toContainText("评委");
      await expect(authModal).not.toContainText("独立沙盒");
      await expect(authModal).not.toContainText("免密");
      await page.getByTestId("auth-modal-close").click();
      await expect(authModal).toBeHidden();

      // 5b. DemoDirector takeover as guest opens AuthModal cleanly and NEVER calls /api/auth/judge-session
      let judgeApiCalledFromUi = false;
      page.on("request", (req) => {
        if (req.url().includes("/api/auth/judge-session")) judgeApiCalledFromUi = true;
      });
      await page.goto(`/h/${meta.demoHomeId}?demo=1`);
      await expect(page.getByTestId("demo-director")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("demo-takeover-cta").click();
      await expect(authModal).toBeVisible();
      await expect(page.getByTestId("auth-modal-judge-btn")).toHaveCount(0);
      expect(judgeApiCalledFromUi).toBe(false);

      // 6. Authenticate via E2E harness helper -> lands in unlocked editable Studio!
      const session = await createJudgeSession(page);
      await page.goto(`/h/${session.homeId}?plan=${session.designId}`);
      await expect(page.getByTestId("guest-readonly-banner")).toHaveCount(0);

      // 7. Unlocked: Furniture Sizer opens cleanly!
      const unlockedItem = page.locator(".items-list li[data-placement-uid]").first();
      await expect(unlockedItem).toBeVisible();
      await unlockedItem.click();
      await expect(page.getByTestId("furniture-sizer-popover")).toBeVisible();
      await page.locator(".fsizer-x").click();

      // 8. Unlocked: MEP region switcher switches live!
      await page.locator('.wb-rail [data-rail="home"]').click();
      await page.locator('.wb-drawer .ks-segmented [role="tab"]', { hasText: /水电电路|MEP Design/ }).click();
      await page.getByTestId("mep-region-HK").click();
      await expect(page.getByTestId("mep-redline-card")).toContainText(/EMSD CoP|WR1/);

      // 9. Unlocked: AI Copilot drawer opens cleanly with enabled composer!
      await page.getByTestId("copilot-trigger").click();
      await expect(page.getByTestId("copilot-drawer")).toBeVisible();
      await expect(page.locator(".wb-copilot-overlay textarea")).toBeEnabled();

      expect(errors, `Page errors: ${errors.join("; ")}`).toEqual([]);
      expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});
