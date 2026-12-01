import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";

test.describe("Animated Interactive Guided Product Tour (?demo=1)", () => {
  test("homepage CTA launches strictly read-only live Studio at Step 1/8, drives all 8 animated steps with DOM spotlight & zero DB mutations or LLM calls, returns cleanly to / on Exit, and has zero overflow at 1440px & 1280px", async ({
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

    // Strict read-only badge & skip-to-real-AI shortcut visible; clone/takeover banner hidden during guided demo
    await expect(page.getByTestId("demo-step-indicator")).toContainText(/Read-Only|只读|唯讀|閲覧専用/);
    await expect(page.getByTestId("demo-skip-real-ai")).toBeVisible();
    await expect(page.getByTestId("demo-live-status")).toBeVisible();
    await expect(page.locator(".demo-banner")).toBeHidden();

    // Topbar height <= 52px and zero horizontal overflow at 1440x900
    const topBox1440 = await page.locator(".wb-topbar").boundingBox();
    expect(topBox1440).toBeTruthy();
    expect(topBox1440!.height).toBeLessThanOrEqual(52);
    const overflow1440 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow1440).toBeLessThanOrEqual(2);

    // ── Step 1 / 8: Smart Floorplan 2D -> 3D Reveal + Floorplan Drawer Spotlight ──
    await expect(director).toHaveAttribute("data-step", "1");
    await expect(page.getByTestId("demo-step-indicator")).toContainText("1 / 8");
    await expect(page.locator('.wb-viewport-nav button[data-viewport="design"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('.wb-drawer[data-tool="home"]')).toBeVisible();
    await expect(page.getByTestId("demo-spotlight")).toHaveAttribute("data-target", "floorplan-panel");
    await expect(page.getByTestId("demo-spotlight-callout")).toBeVisible();

    // ── Step 2 / 8: One-Click Style Live Cycle + Budget Delta ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "2");
    await expect(page.locator('.wb-drawer[data-tool="style"]')).toBeVisible();
    await expect(page.getByTestId("demo-spotlight")).toHaveAttribute("data-target", "theme-panel");
    await expect(page.getByTestId("demo-live-status")).toContainText(/原木奶油|现代极简|日式侘寂|Cream|Modern|Japandi|クリーム|モダン/);

    // ── Step 3 / 8: 3D Custom Cabinet Studio & Opening Doors + Foshan CNC Cutlist ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "3");
    await expect(page.locator('.wb-drawer[data-tool="cabinets"]')).toBeVisible();
    await expect(page.locator('.wb-drawer[data-tool="cabinets"] svg').first()).toBeVisible();
    await expect(page.locator('.wb-drawer[data-tool="cabinets"] .btn-pill.primary').first()).toBeDisabled();
    await expect(page.getByTestId("cab-toggle-doors-anim")).toHaveAttribute("aria-pressed", "true", { timeout: 5_000 });
    await expect(page.getByTestId("demo-spotlight")).toHaveAttribute("data-target", "cabinet-panel");

    // ── Step 4 / 8: Hard Decor (Ceilings, Feature Walls & Tiling) ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "4");
    await expect(page.locator('.wb-drawer[data-tool="decor"]')).toBeVisible();
    await expect(page.locator(".cw-panel")).toBeVisible();
    await expect(page.locator(".cw-panel .btn-pill.primary")).toBeDisabled();
    await expect(page.getByTestId("demo-spotlight")).toHaveAttribute("data-target", "hardfinish-panel");

    // ── Step 5 / 8: Full-Day Sun Sweep & 3000K Warm Evening Lighting ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "5");
    await expect(page.locator('.wb-drawer[data-tool="lighting"]')).toBeVisible();
    await expect(page.locator(".lighting-panel")).toBeVisible();
    await expect(page.locator(".lighting-panel .btn-pill.primary")).toBeDisabled();
    await expect(page.getByTestId("demo-spotlight")).toHaveAttribute("data-target", "lighting-panel");
    const sunText1 = await page.getByTestId("demo-live-status").innerText();
    expect(sunText1).toMatch(/\d{2}:\d{2}/);

    // ── Step 6 / 8: 3D MEP X-Ray Routing + Sequential Circuit Spotlight ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "6");
    await expect(page.locator('.wb-drawer[data-tool="home"]')).toBeVisible();
    await expect(page.getByTestId("demo-spotlight")).toHaveAttribute("data-target", "mep-panel");
    const controls = page.locator(".wb-canvas-controls");
    await expect(controls).toHaveClass(/demo-spotlight/);
    await expect(controls.locator(".xray-btn").nth(0)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".xray-legend")).toBeVisible();

    // ── Step 7 / 8: Live Animated Agent-Does-Design Conversation + 3 Interactive Commands + Zhihu Trust Gate ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "7");
    await expect(page.getByTestId("copilot-drawer")).toBeVisible();
    await expect(page.getByTestId("demo-copilot-preview")).toBeVisible();
    await expect(page.getByTestId("demo-trusted-ai-walkthrough")).toBeVisible();
    await expect(page.getByTestId("demo-agent-commands")).toBeVisible();
    await expect(page.getByTestId("demo-agent-reply-intro_full")).toBeVisible({ timeout: 8_000 });
    await expect(page.getByTestId("demo-trusted-ai-audit-strip").first()).toBeVisible();
    await expect(page.locator('.wb-drawer[data-tool="budget"]')).toBeVisible();
    await expect(page.locator('.inspector-panel[data-tab="check"]')).toBeVisible();
    await expect(page.getByTestId("demo-spotlight")).toHaveAttribute("data-target", "trust-ai-panel");
    const promptInput = page.locator('[data-testid="copilot-drawer"] textarea');
    await expect(promptInput).toBeDisabled();
    expect((await promptInput.inputValue()).trim().length).toBeGreaterThan(10);

    // Click an interactive read-only Agent design command ("帮我换成日式侘寂风并对比造价") -> live reply + 0 DB writes!
    await page.getByTestId("demo-agent-cmd-style_wabi").click();
    await expect(page.getByTestId("demo-agent-reply-style_wabi")).toBeVisible({ timeout: 6_000 });
    // Click MEP X-Ray Agent design command -> engages live 3D X-Ray with 0 DB writes!
    await page.getByTestId("demo-agent-cmd-mep_xray").click();
    await expect(page.getByTestId("demo-agent-reply-mep_xray")).toBeVisible({ timeout: 6_000 });
    await expect(page.locator(".xray-legend")).toBeVisible();

    // ── Step 8 / 8: 6-Sheet Export + Foshan Factory Bilateral Sync + /homes/new & /factory CTAs ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "8");
    await expect(page.getByTestId("demo-step-indicator")).toContainText("8 / 8");
    await expect(page.locator('.wb-drawer[data-tool="budget"]')).toBeVisible();
    await expect(page.locator('.inspector-panel[data-tab="order"]')).toBeVisible();
    await expect(page.getByTestId("factory-fulfillment-card")).toBeVisible();
    await expect(page.getByTestId("demo-spotlight")).toHaveAttribute("data-target", "factory-sync-panel");
    await expect(page.locator(".wb-export-cta")).toHaveClass(/demo-spotlight/);
    const createHomeCta = page.getByTestId("demo-create-home");
    await expect(createHomeCta).toBeVisible();
    await expect(createHomeCta).toHaveAttribute("href", "/homes/new");
    const factoryCta = page.getByTestId("demo-factory-portal");
    await expect(factoryCta).toBeVisible();
    await expect(factoryCta).toHaveAttribute("href", "/factory");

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

    // Jump to Step 8 on mobile and verify Create My New Home + Foshan Factory CTAs & zero horizontal overflow
    await page.getByTestId("demo-step-dot-8").click();
    await expect(director).toHaveAttribute("data-step", "8");
    await expect(page.getByTestId("demo-create-home")).toBeVisible();
    await expect(page.getByTestId("demo-factory-portal")).toBeVisible();
    const overflowStep8 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowStep8).toBeLessThanOrEqual(2);

    // Exit Demo returns cleanly to Homepage "/"
    await page.getByTestId("demo-exit").click();
    await page.waitForURL((url) => url.pathname === "/");
    await expect(page.getByTestId("hero-guided-demo-btn")).toBeVisible();

    expect(errors).toEqual([]);
  });
});
