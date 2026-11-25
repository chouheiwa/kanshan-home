import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";

test.describe("Interactive Full-Flow Guided Demo Mode (?demo=1)", () => {
  test("homepage CTA launches strictly read-only live Studio at Step 1/8, drives all 8 steps with zero DB mutations or LLM calls, returns cleanly to / on Exit Demo, and has zero overflow at 1440px & 1280px", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const mutationRequests: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      const method = req.method();
      if (/\/api\/designs\/[^/]+\/chat$/.test(url)) {
        mutationRequests.push(`${method} ${url}`);
      } else if (/\/api\/(designs|homes)\//.test(url) && method !== "GET") {
        mutationRequests.push(`${method} ${url}`);
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    // 1. Click "▶ 观看全流程演示" / "Watch Full-Flow Demo" on Homepage Hero
    const heroDemoBtn = page.getByTestId("hero-guided-demo-btn");
    await expect(heroDemoBtn).toBeVisible();
    await heroDemoBtn.click();

    await page.waitForURL(/\/h\/.+demo=1/);
    const director = page.getByTestId("demo-director");
    await expect(director).toBeVisible({ timeout: 15_000 });

    // Strict read-only badge visible; clone/takeover banner hidden during guided demo
    await expect(page.getByTestId("demo-step-indicator")).toContainText(/Read-Only|只读|唯讀|閲覧専用/);
    await expect(page.locator(".demo-banner")).toBeHidden();

    // Topbar height <= 52px and zero horizontal overflow at 1440x900
    const topBox1440 = await page.locator(".wb-topbar").boundingBox();
    expect(topBox1440).toBeTruthy();
    expect(topBox1440!.height).toBeLessThanOrEqual(52);
    const overflow1440 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow1440).toBeLessThanOrEqual(2);

    // ── Step 1 / 8: 2D Plan + Home Walls Drawer ──
    await expect(director).toHaveAttribute("data-step", "1");
    await expect(page.getByTestId("demo-step-indicator")).toContainText("1 / 8");
    await expect(page.locator('.wb-viewport-nav button[data-viewport="plan"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('.wb-drawer[data-tool="home"]')).toBeVisible();

    // ── Step 2 / 8: 3D Scene + Style Themes Drawer ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "2");
    await expect(page.locator('.wb-viewport-nav button[data-viewport="design"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('.wb-drawer[data-tool="style"]')).toBeVisible();

    // ── Step 3 / 8: Hard Decor -> Tiling Panel (Save disabled in read-only demo) ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "3");
    await expect(page.locator('.wb-drawer[data-tool="decor"]')).toBeVisible();
    await expect(page.locator(".tiling-panel")).toBeVisible();
    await expect(page.locator(".tiling-panel .btn-pill.primary")).toBeDisabled();

    // ── Step 4 / 8: Hard Decor -> Ceiling & Feature Wall Panel (Save disabled) ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "4");
    await expect(page.locator('.wb-drawer[data-tool="decor"]')).toBeVisible();
    await expect(page.locator(".cw-panel")).toBeVisible();
    await expect(page.locator(".cw-panel .btn-pill.primary")).toBeDisabled();

    // ── Step 5 / 8: Custom Cabinets Studio (populated via ephemeral preview, Save disabled) ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "5");
    await expect(page.locator('.wb-drawer[data-tool="cabinets"]')).toBeVisible();
    await expect(page.locator('.wb-drawer[data-tool="cabinets"] svg').first()).toBeVisible();
    await expect(page.locator('.wb-drawer[data-tool="cabinets"] .btn-pill.primary')).toBeDisabled();

    // ── Step 6 / 8: Lighting & Sun Study + 3D Low-Wall Cutaway + MEP X-Ray ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "6");
    await expect(page.locator('.wb-drawer[data-tool="lighting"]')).toBeVisible();
    await expect(page.locator(".lighting-panel")).toBeVisible();
    await expect(page.locator(".lighting-panel .btn-pill.primary")).toBeDisabled();
    const controls = page.locator(".wb-canvas-controls");
    await expect(controls).toHaveClass(/demo-spotlight/);
    await expect(controls.locator(".xray-btn").nth(0)).toHaveAttribute("aria-pressed", "true");
    await expect(controls.locator(".xray-btn").nth(1)).toHaveAttribute("aria-pressed", "true");

    // ── Step 7 / 8: 720° Panorama Tour + Floating AI Copilot Sample Prompt Preview (read-only) ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "7");
    await expect(page.locator('.wb-viewport-nav button[data-viewport="panorama"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("copilot-drawer")).toBeVisible();
    await expect(page.getByTestId("demo-copilot-preview")).toBeVisible();
    const promptInput = page.locator('[data-testid="copilot-drawer"] textarea');
    await expect(promptInput).toBeDisabled();
    expect((await promptInput.inputValue()).trim().length).toBeGreaterThan(10);

    // ── Step 8 / 8: Unified Budget Ledger, Audit, Top-Right Export Spotlight & Create My New Home CTA ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "8");
    await expect(page.getByTestId("demo-step-indicator")).toContainText("8 / 8");
    await expect(page.locator('.wb-viewport-nav button[data-viewport="design"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('.wb-drawer[data-tool="budget"]')).toBeVisible();
    await expect(page.locator(".budget-card")).toBeVisible();
    await expect(page.locator('.inspector-panel[data-tab="check"]')).toBeVisible();
    await expect(page.locator(".wb-export-cta")).toHaveClass(/demo-spotlight/);
    const createHomeCta = page.getByTestId("demo-create-home");
    await expect(createHomeCta).toBeVisible();
    await expect(createHomeCta).toHaveAttribute("href", "/homes/new");

    // Test clickable progress jump + Auto-Play toggle at 1280x800
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByTestId("demo-step-dot-2").click();
    await expect(director).toHaveAttribute("data-step", "2");

    const topBox1280 = await page.locator(".wb-topbar").boundingBox();
    expect(topBox1280).toBeTruthy();
    expect(topBox1280!.height).toBeLessThanOrEqual(52);
    const overflow1280 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow1280).toBeLessThanOrEqual(2);

    const playBtn = page.getByTestId("demo-play");
    await expect(playBtn).toHaveAttribute("aria-pressed", "false");
    await playBtn.click();
    await expect(playBtn).toHaveAttribute("aria-pressed", "true");
    await playBtn.click();
    await expect(playBtn).toHaveAttribute("aria-pressed", "false");

    // Exit Demo Mode MUST navigate cleanly back to Homepage "/" (never leaving user editing the demo design!)
    await page.getByTestId("demo-exit").click();
    await page.waitForURL((url) => url.pathname === "/");
    await expect(page.getByTestId("hero-guided-demo-btn")).toBeVisible();

    // Zero DB mutation requests, zero automatic external LLM calls, zero uncaught page errors
    expect(mutationRequests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("Studio topbar Demo trigger launches read-only Demo Mode and Exit Demo returns cleanly to /", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const meta = readMeta();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/h/${meta.demoHomeId}`);
    await expect(page.getByTestId("demo-director")).toBeHidden();

    await page.getByTestId("topbar-demo-trigger").click();
    await expect(page.getByTestId("demo-director")).toBeVisible();
    await expect(page.getByTestId("demo-director")).toHaveAttribute("data-step", "1");

    // Jump to Step 8 and click Finish/Exit button -> returns cleanly to "/"
    await page.getByTestId("demo-step-dot-8").click();
    await expect(page.getByTestId("demo-director")).toHaveAttribute("data-step", "8");
    await page.getByTestId("demo-finish").click();
    await page.waitForURL((url) => url.pathname === "/");
    await expect(page.getByTestId("hero-guided-demo-btn")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("mobile (390x844): ?demo=1 DemoDirector & topbar demo trigger fit viewport cleanly with zero horizontal overflow and Exit Demo returns to /", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const meta = readMeta();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/h/${meta.demoHomeId}?demo=1`);

    const director = page.getByTestId("demo-director");
    await expect(director).toBeVisible({ timeout: 15_000 });
    await expect(director).toHaveAttribute("data-step", "1");
    await expect(page.getByTestId("demo-step-indicator")).toContainText(/Read-Only|只读|唯讀|閲覧専用/);

    const topBox = await page.locator(".wb-topbar").boundingBox();
    expect(topBox).toBeTruthy();
    expect(topBox!.height).toBeLessThanOrEqual(56);

    const dirBox = await director.boundingBox();
    expect(dirBox).toBeTruthy();
    expect(dirBox!.x).toBeGreaterThanOrEqual(0);
    expect(dirBox!.x + dirBox!.width).toBeLessThanOrEqual(392);

    const overflowStep1 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowStep1).toBeLessThanOrEqual(2);

    // Jump to Step 8 on mobile and verify Create My New Home CTA + zero horizontal overflow
    await page.getByTestId("demo-step-dot-8").click();
    await expect(director).toHaveAttribute("data-step", "8");
    await expect(page.getByTestId("demo-create-home")).toBeVisible();
    const overflowStep8 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowStep8).toBeLessThanOrEqual(2);

    // Exit Demo returns cleanly to Homepage "/"
    await page.getByTestId("demo-exit").click();
    await page.waitForURL((url) => url.pathname === "/");
    await expect(page.getByTestId("hero-guided-demo-btn")).toBeVisible();

    expect(errors).toEqual([]);
  });
});
