import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";

test.describe("5-Turn Conversational Build-from-Bare-Shell Demo (?demo=1)", () => {
  test("homepage CTA launches Bare Shell Stage 0 -> drives all 5 User × AI Agent dialogue turns cumulatively with live 3D + MEP/Fengshui + Foshan savings & zero DB mutations or LLM calls, supports Jump/Reset/Exit cleanly at 1440px & 1280px", async ({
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

    // 1. Click Guided Demo CTA on Homepage Hero
    const heroDemoBtn = page.getByTestId("hero-guided-demo-btn");
    await expect(heroDemoBtn).toBeVisible();
    await heroDemoBtn.click();

    await page.waitForURL(/\/h\/.+demo=1/);
    const director = page.getByTestId("demo-director");
    await expect(director).toBeVisible({ timeout: 15_000 });

    // Honest Demo Badge, Stage 0 Bare Shell opening state, Take Over Real AI CTA
    await expect(page.getByTestId("demo-honest-badge")).toBeVisible();
    await expect(page.getByTestId("demo-step-indicator")).toContainText(/Read-Only|只读|唯讀|閲覧専用/);
    await expect(page.getByTestId("demo-skip-real-ai")).toBeVisible();
    await expect(page.getByTestId("demo-takeover-cta")).toBeVisible();
    await expect(page.locator(".demo-banner")).toBeHidden();

    // Topbar height <= 52px & zero horizontal overflow at 1440x900
    const topBox1440 = await page.locator(".wb-topbar").boundingBox();
    expect(topBox1440).toBeTruthy();
    expect(topBox1440!.height).toBeLessThanOrEqual(52);
    const overflow1440 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow1440).toBeLessThanOrEqual(2);

    // ── Stage 0: Bare Shell Empty Apartment (毛坯空房) ──
    await expect(director).toHaveAttribute("data-step", "0");
    await expect(page.getByTestId("demo-bare-shell-card")).toBeVisible();
    await expect(page.getByTestId("demo-start-turn-1")).toBeVisible();

    // ── Turn 1 / 5: Hard Finishes & Floating Ceiling (毛坯 → 精装硬装) ──
    await page.getByTestId("demo-start-turn-1").click();
    await expect(director).toHaveAttribute("data-step", "1");
    await expect(page.getByTestId("demo-step-indicator")).toContainText("1 / 5");
    await expect(page.getByTestId("demo-turn-1-user")).toBeVisible();
    await expect(page.getByTestId("demo-turn-1-tools")).toBeVisible({ timeout: 3_000 });
    await expect(page.getByTestId("demo-turn-1-tools")).toContainText('set_style("cream_wood")');
    await expect(page.getByTestId("demo-turn-1-tools")).toContainText('set_ceiling("floating")');
    await expect(page.getByTestId("demo-turn-1-reply")).toBeVisible({ timeout: 4_000 });

    // ── Turn 2 / 5: Full Showroom Soft Furnishings + Dual Bathrooms & Kitchen ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "2");
    await expect(page.getByTestId("demo-turn-2-tools")).toContainText("auto_furnish(full_showroom)");
    await expect(page.getByTestId("demo-turn-2-tools")).toContainText("equip_wet_zones(bath×2, kitchen)");
    await expect(page.getByTestId("demo-turn-2-reply")).toBeVisible({ timeout: 4_000 });
    // Cumulative chat timeline still preserves Turn 1!
    await expect(page.getByTestId("demo-turn-1")).toBeVisible();

    // ── Turn 3 / 5: 4-Zone Custom Cabinets + Foshan Direct Savings Card ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "3");
    await expect(page.getByTestId("demo-turn-3-tools")).toContainText("generate_cabinets(4 zones)");
    await expect(page.getByTestId("demo-turn-3-tools")).toContainText("cost_estimate(local_vs_foshan_40HQ)");
    await expect(page.getByTestId("demo-turn-3-reply")).toBeVisible({ timeout: 4_000 });
    await expect(page.getByTestId("demo-turn3-savings-card")).toBeVisible();

    // ── Turn 4 / 5: 3D MEP X-Ray + Deterministic Spatial Fengshui Remedy ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "4");
    await expect(page.getByTestId("demo-turn-4-tools")).toContainText("generate_mep_plan()");
    await expect(page.getByTestId("demo-turn-4-tools")).toContainText("check_fengshui()");
    await expect(page.getByTestId("demo-turn-4-tools")).toContainText("apply_fengshui_remedy()");
    await expect(page.getByTestId("demo-turn-4-reply")).toBeVisible({ timeout: 4_000 });
    await expect(page.getByTestId("demo-turn4-mep-fengshui-card")).toBeVisible();
    await expect(page.locator(".xray-legend")).toBeVisible();

    // ── Turn 5 / 5: Zhihu Audit + Foshan Factory RFQ & Final Handover Card ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "5");
    await expect(page.getByTestId("demo-step-indicator")).toContainText("5 / 5");
    await expect(page.getByTestId("demo-turn-5-tools")).toContainText("zhihu_pitfall_audit()");
    await expect(page.getByTestId("demo-turn-5-tools")).toContainText("prepare_factory_rfq()");
    await expect(page.getByTestId("demo-turn-5-reply")).toBeVisible({ timeout: 4_000 });
    await expect(page.locator(".xray-legend")).toBeHidden();
    await expect(page.getByTestId("demo-turn5-handover-card")).toBeVisible();
    await expect(page.getByTestId("demo-takeover-real-ai")).toBeVisible();
    await expect(page.getByTestId("demo-factory-portal")).toHaveAttribute("href", "/factory");
    await expect(page.getByTestId("demo-create-home")).toHaveAttribute("href", "/homes/new");

    // Test direct Jump, Reset to Bare Shell, and Auto-Play toggle at 1280x800
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByTestId("demo-step-dot-2").click();
    await expect(director).toHaveAttribute("data-step", "2");
    await page.getByTestId("demo-reset-bare").click();
    await expect(director).toHaveAttribute("data-step", "0");
    await expect(page.getByTestId("demo-start-turn-1")).toBeVisible();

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

    // Exit Guide leaves scripted demo cleanly in-place and strips ?demo=1 from URL
    await page.getByTestId("demo-exit").click();
    await expect(director).toBeHidden();
    expect(page.url()).not.toContain("demo=1");

    // Zero DB mutation requests, zero automatic external LLM calls, zero uncaught page errors
    expect(mutationRequests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("URL query ?demo=1&step=3 jumps deterministically to Turn 3 and topbar trigger starts/exits cleanly", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const meta = readMeta();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/h/${meta.demoHomeId}?demo=1&step=3`);

    const director = page.getByTestId("demo-director");
    await expect(director).toBeVisible({ timeout: 15_000 });
    await expect(director).toHaveAttribute("data-step", "3");
    await expect(page.getByTestId("demo-turn-1")).toBeVisible();
    await expect(page.getByTestId("demo-turn-2")).toBeVisible();
    await expect(page.getByTestId("demo-turn-3")).toBeVisible();
    await expect(page.getByTestId("demo-turn3-savings-card")).toBeVisible();

    // Jump to Turn 5 and click Exit Guide · Edit 3D Freely
    await page.getByTestId("demo-step-dot-5").click();
    await expect(director).toHaveAttribute("data-step", "5");
    await page.getByTestId("demo-finish").click();
    await expect(director).toBeHidden();

    // Topbar trigger re-opens guided demo at Stage 0 Bare Shell
    await page.getByTestId("topbar-demo-trigger").click();
    await expect(director).toBeVisible();
    await expect(director).toHaveAttribute("data-step", "0");

    expect(errors).toEqual([]);
  });

  test("mobile (390x844): ?demo=1 Conversational Demo Dock fits viewport cleanly as compact bottom drawer with zero horizontal overflow", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const meta = readMeta();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/h/${meta.demoHomeId}?demo=1`);

    const director = page.getByTestId("demo-director");
    await expect(director).toBeVisible({ timeout: 15_000 });
    await expect(director).toHaveAttribute("data-step", "0");
    await expect(page.getByTestId("demo-step-indicator")).toContainText(/Read-Only|只读|唯讀|閲覧専用/);

    const topBox = await page.locator(".wb-topbar").boundingBox();
    expect(topBox).toBeTruthy();
    expect(topBox!.height).toBeLessThanOrEqual(56);

    const dirBox = await director.boundingBox();
    expect(dirBox).toBeTruthy();
    expect(dirBox!.x).toBeGreaterThanOrEqual(0);
    expect(dirBox!.x + dirBox!.width).toBeLessThanOrEqual(392);

    const overflowStage0 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowStage0).toBeLessThanOrEqual(2);

    // Jump to Turn 5 on mobile and verify handover card & zero horizontal overflow
    await page.getByTestId("demo-step-dot-5").click();
    await expect(director).toHaveAttribute("data-step", "5");
    await expect(page.getByTestId("demo-takeover-real-ai")).toBeVisible();
    await expect(page.getByTestId("demo-factory-portal")).toBeVisible();
    const overflowTurn5 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowTurn5).toBeLessThanOrEqual(2);

    // Exit Demo closes dock cleanly
    await page.getByTestId("demo-exit").click();
    await expect(director).toBeHidden();
    expect(errors).toEqual([]);
  });
});
