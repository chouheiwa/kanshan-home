import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";

test.describe("5-Turn Conversational Build-from-Bare-Shell Demo (?demo=1) — Realistic 4-Phase Pacing", () => {
  test("interactive Turn 1 progresses through typing -> thinking (laptop Liu Kanshan & reasoning) -> sequential tools -> streamed reply -> done, plus speed toggle (1x/2x/instant) & skip settle immediately", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const meta = readMeta();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/h/${meta.demoHomeId}?demo=1`);

    const director = page.getByTestId("demo-director");
    await expect(director).toBeVisible({ timeout: 15_000 });
    await expect(director).toHaveAttribute("data-step", "0");
    await expect(director).toHaveAttribute("data-demo-speed", "1x");

    // Bottom demo composer & speed controls are visible
    await expect(page.getByTestId("demo-composer")).toBeVisible();
    await expect(page.getByTestId("demo-speed-1x")).toHaveAttribute("aria-checked", "true");

    // Switch to 2x so the real 4-phase choreography runs briskly & deterministically in CI (~3.5s)
    await page.getByTestId("demo-speed-2x").click();
    await expect(director).toHaveAttribute("data-demo-speed", "2x");
    await expect(page.getByTestId("demo-speed-2x")).toHaveAttribute("aria-checked", "true");

    // Start Turn 1 interactively -> Phase 1: typing in bottom composer
    await page.getByTestId("demo-start-turn-1").click();
    await expect(director).toHaveAttribute("data-step", "1");
    await expect(director).toHaveAttribute("data-turn-phase", "typing");
    await expect(page.getByTestId("demo-composer")).toHaveAttribute("data-composer-state", /typing|sending/);
    await expect(page.getByTestId("demo-skip-turn-anim")).toBeVisible();

    // Phase 2: thinking — Liu Kanshan switches to `laptop`, reasoning accordion visible & expanded!
    await expect(director).toHaveAttribute("data-turn-phase", "thinking", { timeout: 4_000 });
    await expect(page.getByTestId("demo-turn-1-user")).toBeVisible();
    const turn1Thinking = page.getByTestId("demo-turn-1-thinking");
    await expect(turn1Thinking).toBeVisible();
    await expect(turn1Thinking).toHaveAttribute("data-thinking-state", "active");
    await expect(turn1Thinking).toHaveAttribute("data-expanded", "true");
    await expect(
      page.getByTestId("demo-turn-1-mascot").locator('[data-kanshan-action="laptop"]'),
    ).toBeVisible();

    // Phase 3: sequential tools — tool 1 runs before tool 2 completes
    await expect(director).toHaveAttribute("data-turn-phase", "tools", { timeout: 4_000 });
    const turn1Tools = page.getByTestId("demo-turn-1-tools");
    await expect(turn1Tools).toBeVisible();
    const t1ToolRows = turn1Tools.locator("[data-tool-code]");
    await expect(t1ToolRows).toHaveCount(3);
    // At least one tool should be running or pending while phase === "tools" (never all instant green!)
    await expect(
      turn1Tools.locator('[data-tool-state="running"], [data-tool-state="pending"]').first(),
    ).toBeVisible();

    // Phase 4: replying -> done
    await expect(page.getByTestId("demo-turn-1-reply")).toBeVisible({ timeout: 5_000 });
    await expect(director).toHaveAttribute("data-turn-phase", "done", { timeout: 6_000 });

    // Once done: all 3 tools are done, thinking accordion auto-collapsed & clickable to expand, Liu Kanshan switches to `greet`
    await expect(turn1Tools.locator('[data-tool-state="done"]')).toHaveCount(3);
    await expect(turn1Thinking).toHaveAttribute("data-expanded", "false");
    await expect(
      page.getByTestId("demo-turn-1-mascot").locator('[data-kanshan-action="greet"]'),
    ).toBeVisible();

    // Clicking the collapsed thinking chip expands the engineering reasoning lines cleanly
    await page.getByTestId("demo-turn-1-thinking-toggle").click();
    await expect(turn1Thinking).toHaveAttribute("data-expanded", "true");
    await page.getByTestId("demo-turn-1-thinking-toggle").click();
    await expect(turn1Thinking).toHaveAttribute("data-expanded", "false");

    // Test 2x speed Turn 2 live staggered furniture choreography -> floating Spatial Layout Narration HUD appears without overlapping Demo Dock, and Skip settles cleanly!
    await page.getByTestId("demo-speed-2x").click();
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "2");
    await expect(director).toHaveAttribute("data-turn-phase", "typing");
    await expect(director).toHaveAttribute("data-turn-phase", "tools", { timeout: 5_000 });
    const narrationHud = page.getByTestId("layout-narration-hud");
    await expect(narrationHud).toBeVisible({ timeout: 5_000 });
    await expect(narrationHud).toContainText(/沙发|实墙|餐桌|观影距|sofa|solid wall|dining|bed/i);
    const hudBox = await narrationHud.boundingBox();
    const dockBox = await director.boundingBox();
    expect(hudBox).toBeTruthy();
    expect(dockBox).toBeTruthy();
    // Narration HUD stays cleanly left of the right-hand Demo Dock
    expect(hudBox!.x + hudBox!.width).toBeLessThanOrEqual(dockBox!.x + 2);

    // Immediate Skip settles Turn 2 & choreography cleanly to "done" without waiting!
    await page.getByTestId("demo-skip-turn-anim").click();
    await expect(director).toHaveAttribute("data-turn-phase", "done");
    await expect(page.getByTestId("demo-turn-2-reply")).toBeVisible();
    await expect(page.getByTestId("demo-turn-2-tools").locator('[data-tool-state="done"]')).toHaveCount(2);

    expect(errors).toEqual([]);
  });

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

    // Select Instant speed to walk all 5 turns rapidly in the full-funnel assertion test
    await page.getByTestId("demo-speed-instant").click();
    await expect(director).toHaveAttribute("data-demo-speed", "instant");

    // ── Turn 1 / 5: Hard Finishes & Floating Ceiling (毛坯 → 精装硬装) ──
    await page.getByTestId("demo-start-turn-1").click();
    await expect(director).toHaveAttribute("data-step", "1");
    await expect(page.getByTestId("demo-step-indicator")).toContainText("1 / 5");
    await expect(page.getByTestId("demo-turn-1-user")).toBeVisible();
    await expect(page.getByTestId("demo-turn-1-thinking")).toBeVisible();
    await expect(page.getByTestId("demo-turn-1-tools")).toContainText('set_style("cream_wood")');
    await expect(page.getByTestId("demo-turn-1-tools")).toContainText('set_ceiling("floating")');
    await expect(page.getByTestId("demo-turn-1-reply")).toBeVisible();

    // ── Turn 2 / 5: Full Showroom Soft Furnishings + Dual Bathrooms & Kitchen ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "2");
    await expect(page.getByTestId("demo-turn-2-tools")).toContainText("auto_furnish(full_showroom)");
    await expect(page.getByTestId("demo-turn-2-tools")).toContainText("equip_wet_zones(bath×2, kitchen)");
    await expect(page.getByTestId("demo-turn-2-reply")).toBeVisible();
    // Cumulative chat timeline still preserves Turn 1!
    await expect(page.getByTestId("demo-turn-1")).toBeVisible();

    // ── Turn 3 / 5: 4-Zone Custom Cabinets + Foshan Direct Savings Card ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "3");
    await expect(page.getByTestId("demo-turn-3-tools")).toContainText("generate_cabinets(4 zones)");
    await expect(page.getByTestId("demo-turn-3-tools")).toContainText("cost_estimate(local_vs_foshan_40HQ)");
    await expect(page.getByTestId("demo-turn-3-reply")).toBeVisible();
    await expect(page.getByTestId("demo-turn3-savings-card")).toBeVisible();

    // ── Turn 4 / 5: 3D MEP X-Ray + Deterministic Spatial Fengshui Remedy ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "4");
    await expect(page.getByTestId("demo-turn-4-tools")).toContainText("generate_mep_plan()");
    await expect(page.getByTestId("demo-turn-4-tools")).toContainText("check_fengshui()");
    await expect(page.getByTestId("demo-turn-4-tools")).toContainText("apply_fengshui_remedy()");
    await expect(page.getByTestId("demo-turn-4-reply")).toBeVisible();
    await expect(page.getByTestId("demo-turn4-mep-fengshui-card")).toBeVisible();
    await expect(page.locator(".xray-legend")).toBeVisible();

    // ── Turn 5 / 5: Zhihu Audit + Foshan Factory RFQ & Final Handover Card ──
    await page.getByTestId("demo-next").click();
    await expect(director).toHaveAttribute("data-step", "5");
    await expect(page.getByTestId("demo-step-indicator")).toContainText("5 / 5");
    await expect(page.getByTestId("demo-turn-5-tools")).toContainText("zhihu_pitfall_audit()");
    await expect(page.getByTestId("demo-turn-5-tools")).toContainText("prepare_factory_rfq()");
    await expect(page.getByTestId("demo-turn-5-reply")).toBeVisible();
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

  test("direct URL deep-links ?demo=1&step=2 and ?demo=1&step=5 settle immediately in done state with expandable thinking accordion across 1440px & 1280px", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const meta = readMeta();

    // Direct ?demo=1&step=2 at 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/h/${meta.demoHomeId}?demo=1&step=2`);
    const director = page.getByTestId("demo-director");
    await expect(director).toBeVisible({ timeout: 15_000 });
    await expect(director).toHaveAttribute("data-step", "2");
    await expect(director).toHaveAttribute("data-turn-phase", "done");
    await expect(page.getByTestId("demo-turn-2-reply")).toBeVisible();
    await expect(page.getByTestId("demo-turn-2-thinking")).toHaveAttribute("data-expanded", "false");
    await page.getByTestId("demo-turn-2-thinking-toggle").click();
    await expect(page.getByTestId("demo-turn-2-thinking")).toHaveAttribute("data-expanded", "true");

    // Direct ?demo=1&step=5 at 1280x800
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/h/${meta.demoHomeId}?demo=1&step=5`);
    await expect(director).toBeVisible({ timeout: 15_000 });
    await expect(director).toHaveAttribute("data-step", "5");
    await expect(director).toHaveAttribute("data-turn-phase", "done");
    await expect(page.getByTestId("demo-turn-5-reply")).toBeVisible();
    await expect(page.getByTestId("demo-turn5-handover-card")).toBeVisible();

    // Exit & re-open via topbar trigger at Stage 0
    await page.getByTestId("demo-finish").click();
    await expect(director).toBeHidden();
    await page.getByTestId("topbar-demo-trigger").click();
    await expect(director).toBeVisible();
    await expect(director).toHaveAttribute("data-step", "0");

    expect(errors).toEqual([]);
  });

  test("mobile (390x844): ?demo=1 defaults to Ultra-Compact Peek Dock (<=185px, >=55% 3D viewport), expands to <=44dvh, auto-collapses on step advance, and has 0px overflow & 0 errors", async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const meta = readMeta();

    const viewport = { width: 390, height: 844 };
    await page.setViewportSize(viewport);
    await page.goto(`/h/${meta.demoHomeId}?demo=1`);

    const director = page.getByTestId("demo-director");
    await expect(director).toBeVisible({ timeout: 15_000 });
    await expect(director).toHaveAttribute("data-step", "0");
    await expect(director).toHaveAttribute("data-mobile-expanded", "false");
    await expect(page.getByTestId("demo-mobile-stage-pill")).toBeVisible();
    await expect(page.getByTestId("demo-mobile-status")).toBeVisible();
    await expect(page.getByTestId("demo-mobile-primary")).toBeVisible();
    await expect(page.getByTestId("demo-mobile-real-ai")).toBeVisible();
    await expect(page.locator(".wb-canvas-bottom")).toBeHidden();

    const topBox = await page.locator(".wb-topbar").boundingBox();
    expect(topBox).toBeTruthy();
    expect(topBox!.height).toBeLessThanOrEqual(56);

    const dirBox = await director.boundingBox();
    expect(dirBox).toBeTruthy();
    expect(dirBox!.x).toBeGreaterThanOrEqual(0);
    expect(dirBox!.x + dirBox!.width).toBeLessThanOrEqual(392);
    // Strict Compact Peek Dock height <= 185px (< 26% of 844px viewport)
    expect(dirBox!.height).toBeLessThanOrEqual(185);
    expect(dirBox!.height / viewport.height).toBeLessThan(0.26);
    // Unobstructed 3D canvas area above DemoDirector >= 55% of viewport height
    const visibleCanvasAboveDock = dirBox!.y - (topBox!.y + topBox!.height);
    expect(visibleCanvasAboveDock / viewport.height).toBeGreaterThanOrEqual(0.55);

    const overflowStage0 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowStage0).toBeLessThanOrEqual(0);

    // Speed quick-cycle button cycles 1x -> 2x -> instant cleanly
    await expect(director).toHaveAttribute("data-demo-speed", "1x");
    await page.getByTestId("demo-mobile-speed-cycle").click();
    await expect(director).toHaveAttribute("data-demo-speed", "2x");
    await page.getByTestId("demo-mobile-speed-cycle").click();
    await expect(director).toHaveAttribute("data-demo-speed", "instant");

    // Expand toggle reveals horizontal single-row stepper, chat timeline, composer & reset inside <= 44dvh
    const expandBtn = page.getByTestId("demo-mobile-expand-toggle");
    await expandBtn.click();
    await expect(director).toHaveAttribute("data-mobile-expanded", "true");
    await expect(page.getByTestId("demo-chat-timeline")).toBeVisible();
    await expect(page.getByTestId("demo-composer")).toBeVisible();
    await expect(page.getByTestId("demo-step-dot-0")).toBeVisible();
    await expect(page.getByTestId("demo-step-dot-5")).toBeVisible();
    await expect(page.getByTestId("demo-mobile-reset-bare")).toBeVisible();

    // Wait briefly for CSS max-height transition to settle before measuring expanded height
    await page.waitForTimeout(280);
    const expandedBox = await director.boundingBox();
    expect(expandedBox).toBeTruthy();
    expect(expandedBox!.height).toBeLessThanOrEqual(Math.ceil(viewport.height * 0.44) + 2);

    // Clicking Collapse smoothly folds back to compact state
    await expandBtn.click();
    await expect(director).toHaveAttribute("data-mobile-expanded", "false");
    await page.waitForTimeout(280);
    const collapsedAgainBox = await director.boundingBox();
    expect(collapsedAgainBox).toBeTruthy();
    expect(collapsedAgainBox!.height).toBeLessThanOrEqual(185);

    // Expand again, then advance to Turn 1 -> auto-collapses so user watches 3D house transform!
    await expandBtn.click();
    await expect(director).toHaveAttribute("data-mobile-expanded", "true");
    await page.getByTestId("demo-mobile-primary").click();
    await expect(director).toHaveAttribute("data-step", "1");
    await expect(director).toHaveAttribute("data-mobile-expanded", "false");

    // Advance sequentially from Turn 1 -> Turn 2 at 2x speed: live spatial layout rationale streams directly into Compact Peek Dock Row 2 (dock stays <= 185px, no duplicate top HUD bar!)
    await page.getByTestId("demo-mobile-speed-cycle").click(); // instant -> 1x
    await page.getByTestId("demo-mobile-speed-cycle").click(); // 1x -> 2x
    await expect(director).toHaveAttribute("data-demo-speed", "2x");
    await page.getByTestId("demo-mobile-primary").click();
    await expect(director).toHaveAttribute("data-step", "2");
    await expect(director).toHaveAttribute("data-turn-phase", "tools", { timeout: 6_000 });
    await expect(page.getByTestId("demo-mobile-status")).toContainText(/沙发|实墙|餐桌|观影距|sofa|solid wall|dining|bed/i, { timeout: 5_000 });
    await expect(page.getByTestId("layout-narration-hud")).toBeHidden();
    const turn2RunningBox = await director.boundingBox();
    expect(turn2RunningBox).toBeTruthy();
    expect(turn2RunningBox!.height).toBeLessThanOrEqual(185);
    expect((turn2RunningBox!.y - (topBox!.y + topBox!.height)) / viewport.height).toBeGreaterThanOrEqual(0.55);

    // Direct deep-link ?demo=1&step=2 on mobile starts compact with zero overflow
    await page.goto(`/h/${meta.demoHomeId}?demo=1&step=2`);
    await expect(director).toBeVisible({ timeout: 15_000 });
    await expect(director).toHaveAttribute("data-step", "2");
    await expect(director).toHaveAttribute("data-turn-phase", "done");
    await expect(director).toHaveAttribute("data-mobile-expanded", "false");
    const turn2CompactBox = await director.boundingBox();
    expect(turn2CompactBox).toBeTruthy();
    expect(turn2CompactBox!.height).toBeLessThanOrEqual(185);
    const overflowTurn2 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowTurn2).toBeLessThanOrEqual(0);

    // Expand & jump to Turn 5 on mobile and verify handover card & zero horizontal overflow
    await page.getByTestId("demo-mobile-expand-toggle").click();
    await expect(director).toHaveAttribute("data-mobile-expanded", "true");
    await page.getByTestId("demo-step-dot-5").click();
    await expect(director).toHaveAttribute("data-step", "5");
    await expect(director).toHaveAttribute("data-turn-phase", "done");
    await expect(page.getByTestId("demo-takeover-real-ai")).toBeVisible();
    await expect(page.getByTestId("demo-factory-portal")).toBeVisible();
    const overflowTurn5 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflowTurn5).toBeLessThanOrEqual(0);

    // Exit Demo closes dock cleanly
    await page.getByTestId("demo-mobile-exit").click();
    await expect(director).toBeHidden();
    expect(errors).toEqual([]);
  });
});
