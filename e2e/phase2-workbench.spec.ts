import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";

test.describe("Option A Workbench & Phase II E2E (Stages 5, 6, 7, 8)", () => {
  test("desktop (1280px & 1440px): Option A shell (top bar <= 52px, left rail, collapsible drawer, floating copilot) + Stages 5–8 + ExportView CAD menu & Share Privacy", async ({
    page,
    request,
  }) => {
    const errors = trackPageErrors(page);

    // Create isolated test home on sg-hdb-4rm
    const created = await request.post("/api/homes", {
      data: {
        name: "[E2E] Phase II 全屋工作台验证",
        market: "SG",
        lang: "zh-Hans",
        floorplanId: "sg-hdb-4rm",
      },
    });
    expect(created.ok()).toBeTruthy();
    const { home, design } = (await created.json()) as {
      home: { id: string };
      design: { id: string };
    };

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/h/${home.id}`);
    await expect(page.locator(".wb-topbar")).toBeVisible();
    await expect(page.locator(".wb-rail")).toBeVisible();

    // ── 0. Option A Layout & Ergonomics Checks (1280px) ──
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(desktopOverflow).toBeLessThanOrEqual(2);

    // Slim single-row top bar <= 52px with 4 pure viewport modes and zero clipping
    const topbarBox = await page.locator(".wb-topbar").boundingBox();
    expect(topbarBox).toBeTruthy();
    expect(topbarBox!.height).toBeLessThanOrEqual(52);
    const vpButtons = page.locator(".wb-viewport-nav button");
    await expect(vpButtons).toHaveCount(4);

    // Collapsible right drawer expands canvas to > 85% of viewport
    const canvasBeforeCollapse = await page.locator(".wb-canvas-card").boundingBox();
    expect(canvasBeforeCollapse).toBeTruthy();
    await page.getByTestId("drawer-close").click();
    await expect(page.getByTestId("workbench-drawer")).toBeHidden();
    const canvasAfterCollapse = await page.locator(".wb-canvas-card").boundingBox();
    expect(canvasAfterCollapse!.width).toBeGreaterThan(canvasBeforeCollapse!.width + 250);
    const expandedPct = (canvasAfterCollapse!.width * canvasAfterCollapse!.height) / (1280 * 800);
    expect(expandedPct).toBeGreaterThan(0.85);

    // Floating AI Copilot trigger opens cleanly without clipping welcome greeting
    await page.getByTestId("copilot-trigger").click();
    await expect(page.getByTestId("copilot-drawer")).toBeVisible();
    const scrollTop = await page.locator(".wb-copilot-drawer, .wb-copilot-card .chat-log").last().evaluate((el) => el.scrollTop);
    expect(scrollTop).toBe(0);
    await page.locator(".wb-copilot-card .wb-close-btn").click();
    await expect(page.getByTestId("copilot-drawer")).toBeHidden();

    // ── 1. Stage 5: Ceiling & Feature Wall Builder via Left Rail -> Finishes (硬装门窗) ──
    await page.locator('.wb-rail [data-rail="decor"]').click();
    await page.getByTestId("decor-tab-ceiling").click();
    const cwPanel = page.locator(".cw-panel");
    await expect(cwPanel).toBeVisible();
    await expect(cwPanel.locator(".cw-svg")).toBeVisible();

    // Pick recessed LED cove style
    await cwPanel.locator(".cw-style-card").nth(2).click();
    // Switch to Feature Wall sub-tab via unified .ks-segmented and verify preview renders
    await cwPanel.locator('.ks-segmented [role="tab"]', { hasText: /背景墙|Feature walls/ }).click();
    await expect(cwPanel.locator(".cw-svg")).toBeVisible();

    // Save ceiling & walls and verify status + API persistence
    await cwPanel.getByRole("button", { name: /保存顶墙方案|Save ceiling & walls/ }).click();
    await expect(cwPanel.locator('.ks-status-chip[role="status"]', { hasText: /已保存|Saved/ })).toBeVisible({
      timeout: 10_000,
    });

    const afterCw = (await (await request.get(`/api/designs/${design.id}`)).json()) as {
      design: { ceilingWall?: { rooms: Record<string, { style: string }> } };
    };
    expect(afterCw.design.ceilingWall).toBeTruthy();
    expect(Object.values(afterCw.design.ceilingWall!.rooms).some((r) => r.style === "cove")).toBe(true);

    // ── 2. Stage 6: Lighting Simulation & Year-Round Sun Study via Left Rail -> 光影日照 ──
    await page.locator('.wb-rail [data-rail="lighting"]').click();
    const lightPanel = page.locator(".lighting-panel");
    await expect(lightPanel).toBeVisible();

    await lightPanel.locator(".lighting-mood-card", { hasText: /温馨归家|Warm Home/ }).click();
    await lightPanel.locator(".lighting-season-pills button", { hasText: /夏至|Summer/ }).click();
    await lightPanel.locator(".lighting-hour-quick button", { hasText: /15:00/ }).click();
    expect(await lightPanel.locator(".lighting-room-card").count()).toBeGreaterThanOrEqual(4);
    await expect(lightPanel.locator(".lighting-plan-svg")).toBeVisible();

    await lightPanel.getByRole("button", { name: /保存光影设置|Save lighting/ }).click();
    await expect(lightPanel.locator('.ks-status-chip[role="status"]', { hasText: /已保存|Saved/ })).toBeVisible({
      timeout: 10_000,
    });

    const afterLight = (await (await request.get(`/api/designs/${design.id}`)).json()) as {
      design: { lighting?: { mood: string; season: string; hour: number } };
    };
    expect(afterLight.design.lighting?.mood).toBe("warm_home");
    expect(afterLight.design.lighting?.season).toBe("summer");
    expect(afterLight.design.lighting?.hour).toBe(15);

    // ── 3. Stage 7: Style Themes & Budget Sandbox via Left Rail -> 风格换装 + 720° Tour ──
    await page.locator('.wb-rail [data-rail="style"]').click();
    const themePanel = page.locator('[data-testid="theme-sandbox-panel"]');
    await expect(themePanel).toBeVisible();
    await expect(themePanel.locator(".theme-card")).toHaveCount(5);

    const japandiCard = themePanel.locator('[data-testid="theme-card-japandi_wabi"]');
    await japandiCard.getByRole("button", { name: /一键套用|Apply theme/ }).click();
    await expect(japandiCard.getByRole("button", { name: /已应用|Applied/ })).toBeVisible({
      timeout: 10_000,
    });

    const afterTheme = (await (await request.get(`/api/designs/${design.id}`)).json()) as {
      design: {
        themeMeta?: { themeId: string };
        finishes?: { wallColor: string };
        tiling?: { rooms: Record<string, unknown> };
        ceilingWall?: { rooms: Record<string, { style: string }> };
        lighting?: { mood: string };
      };
    };
    expect(afterTheme.design.themeMeta?.themeId).toBe("japandi_wabi");
    expect(afterTheme.design.finishes?.wallColor).toBeTruthy();
    expect(Object.keys(afterTheme.design.tiling?.rooms ?? {}).length).toBeGreaterThanOrEqual(4);
    expect(afterTheme.design.ceilingWall).toBeTruthy();
    expect(afterTheme.design.lighting?.mood).toBe("warm_home");

    await themePanel.locator(".sandbox-tiers button", { hasText: /经济实用|Economy/ }).click();
    await expect(themePanel.locator(".sandbox-tradeoffs")).toBeVisible();

    // Open 720° Tour in top viewport nav -> single unified toolbar (zero duplicate Fullscreen buttons!)
    await page.locator('.wb-viewport-nav [data-viewport="panorama"]').click();
    await expect(page.locator('[data-testid="tour-minimap"]')).toBeVisible();
    const fsBtns = page.locator(".pano-topbar button", { hasText: /全屏|Fullscreen/ });
    await expect(fsBtns).toHaveCount(1);

    const roomPills = page.locator(".pano-room-pills button");
    expect(await roomPills.count()).toBeGreaterThanOrEqual(4);
    await roomPills.nth(1).click();
    await expect(roomPills.nth(1)).toHaveAttribute("aria-selected", "true");

    // ── 4. Stage 8: Openings / Balcony Enclosure & Multi-Level Staircase via Left Rail -> 硬装门窗 -> 门窗楼层 ──
    await page.locator('.wb-viewport-nav [data-viewport="design"]').click();
    await page.locator('.wb-rail [data-rail="decor"]').click();
    await page.getByTestId("decor-tab-openings").click();
    const st8Panel = page.locator(".st8-panel");
    await expect(st8Panel).toBeVisible();

    await st8Panel.getByRole("button", { name: /一键配全屋门窗|Auto-match whole home/ }).click();
    await expect(st8Panel.locator(".st8-elev-svg")).toBeVisible({ timeout: 10_000 });
    expect(await st8Panel.locator(".st8-pills button").count()).toBeGreaterThanOrEqual(2);

    await st8Panel
      .locator("label", { hasText: /商家总报价|Vendor quoted total/ })
      .locator('input[type="number"]')
      .fill("12000");
    await expect(st8Panel.locator(".st8-audit-box")).toBeVisible();

    await st8Panel.locator('.st8-subtabs [role="tab"]').nth(1).click();
    await st8Panel.getByRole("button", { name: /一键生成两层复式|Create 2F Duplex/ }).click();
    await expect(st8Panel.locator(".st8-elev-svg")).toBeVisible({ timeout: 10_000 });

    const afterSt8 = (await (await request.get(`/api/designs/${design.id}`)).json()) as {
      design: {
        openings?: { items: unknown[] };
        levels?: { enabled: boolean; levels: { stairSpec?: unknown }[] };
      };
    };
    expect((afterSt8.design.openings?.items.length ?? 0)).toBeGreaterThanOrEqual(2);
    expect(afterSt8.design.levels?.enabled).toBe(true);
    expect(afterSt8.design.levels?.levels.length).toBe(2);
    expect(afterSt8.design.levels?.levels.some((l) => Boolean(l.stairSpec))).toBe(true);

    // Full page reload and verify persistence across Stage 5 & Stage 8 panels
    await page.reload();
    await expect(page.locator(".wb-rail")).toBeVisible();
    await page.locator('.wb-rail [data-rail="decor"]').click();
    await page.getByTestId("decor-tab-ceiling").click();
    await expect(page.locator(".cw-panel .cw-svg")).toBeVisible();
    await page.getByTestId("decor-tab-openings").click();
    await expect(page.locator(".st8-panel .st8-pills button").first()).toBeVisible();

    // ── 5. ExportView Grouped CAD Menu (6-Sheet Pack PDF + DXF) & /s/[token] Share Privacy ──
    await page.goto(`/d/${design.id}?lang=zh-Hans`);
    await expect(page.locator('[data-testid="export-panorama-tour"]')).toBeVisible();

    await page.getByTestId("export-cad-menu").click();
    const pdfDlPromise = page.waitForEvent("download");
    await page.locator('[data-testid="export-pack-pdf"]').click();
    const pdfDl = await pdfDlPromise;
    expect(pdfDl.suggestedFilename()).toMatch(/-6sheet-pack\.pdf$/);
    const pdfHead = fs.readFileSync((await pdfDl.path())!).subarray(0, 5).toString("ascii");
    expect(pdfHead).toBe("%PDF-");

    const dxfDlPromise = page.waitForEvent("download");
    await page.locator('[data-testid="export-pack-dxf"]').click();
    const dxfDl = await dxfDlPromise;
    expect(dxfDl.suggestedFilename()).toMatch(/-6sheet-pack\.dxf$/);
    const dxfStr = fs.readFileSync((await dxfDl.path())!, "utf8");
    expect(dxfStr).toContain("A-CEIL");
    expect(dxfStr).toContain("E-LIGHT");
    expect(dxfStr).toContain("EOF");

    // Verify share-mode /s/[token] includes 720° tour & 6-Sheet Pack WITHOUT leaking designId or /q/ RFQ links
    const shareRes = await request.get(`/api/designs/${design.id}/share`);
    expect(shareRes.ok()).toBeTruthy();
    const { path: sharePath } = (await shareRes.json()) as { path: string };
    await page.goto(`${sharePath}?lang=zh-Hans`);
    await expect(page.locator('[data-testid="export-panorama-tour"]')).toBeVisible();
    await page.getByTestId("export-cad-menu").click();
    await expect(page.locator('[data-testid="export-pack-pdf"]')).toBeVisible();
    const shareHtml = await page.content();
    expect(shareHtml).not.toContain(design.id);
    expect(shareHtml).not.toContain("/q/");

    expect(errors).toEqual([]);
  });

  test("mobile (390x844): compact <= 56px top bar, fixed bottom bar, slide-up sheets & zero horizontal overflow", async ({
    page,
    request,
  }) => {
    const errors = trackPageErrors(page);
    const created = await request.post("/api/homes", {
      data: {
        name: "[E2E] Phase II Mobile",
        market: "SG",
        lang: "zh-Hans",
        floorplanId: "sg-hdb-4rm",
      },
    });
    expect(created.ok()).toBeTruthy();
    const { home } = (await created.json()) as { home: { id: string } };

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/h/${home.id}`);
    await expect(page.locator(".wb-topbar")).toBeVisible();
    await expect(page.locator(".wb-mobile-bar")).toBeVisible();

    const checkNoOverflow = async () => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(2);
    };

    // Mobile top bar height MUST be <= 56px!
    const headBox = await page.locator(".wb-topbar").boundingBox();
    expect(headBox).toBeTruthy();
    expect(headBox!.height).toBeLessThanOrEqual(56);
    await checkNoOverflow();

    // Open mobile bottom sheet for Chat, Decor (Tiling/Ceiling/Openings), Lighting, Style, Budget
    for (const nav of ["chat", "style", "decor", "cabinets", "lighting", "budget"] as const) {
      await page.locator(`.wb-mobile-bar [data-mobile-nav="${nav}"]`).click();
      await expect(page.getByTestId("mobile-sheet")).toBeVisible();
      await checkNoOverflow();
    }

    // Close sheet & test 720° viewport mode on mobile
    await page.locator(`.wb-mobile-bar [data-mobile-nav="budget"]`).click();
    await expect(page.getByTestId("mobile-sheet")).toBeHidden();
    await page.locator(".wb-mobile-vp button", { hasText: /720°/ }).click();
    await expect(page.locator('[data-testid="tour-minimap"]')).toBeVisible();
    await checkNoOverflow();

    expect(errors).toEqual([]);
  });
});
