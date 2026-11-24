import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";

test.describe("Phase II Unified Workbench E2E (Stages 5, 6, 7, 8)", () => {
  test("desktop (1280px): Ceiling & Wall, Lighting & Sun Study, Themes/Tour/6-Sheet Pack + Share Privacy, Openings & Multi-Level", async ({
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

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/h/${home.id}`);
    await expect(page.locator(".stage-nav")).toBeVisible();

    // ── 0. Desktop 1280px layout: zero horizontal overflow & zero nav/badge overlap ──
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(desktopOverflow).toBeLessThanOrEqual(2);

    const navBox = await page.locator(".stage-nav").boundingBox();
    const badgeBox = await page.locator(".stage-badge").boundingBox();
    expect(navBox).toBeTruthy();
    expect(badgeBox).toBeTruthy();
    // Nav & badge must not overlap vertically or horizontally
    const overlaps =
      navBox!.x < badgeBox!.x + badgeBox!.width - 1 &&
      navBox!.x + navBox!.width > badgeBox!.x + 1 &&
      navBox!.y < badgeBox!.y + badgeBox!.height - 1 &&
      navBox!.y + navBox!.height > badgeBox!.y + 1;
    expect(overlaps).toBe(false);

    // ── 1. Stage 5: Ceiling & Feature Wall Builder + save & reload persistence ──
    await page.locator(".stage-nav button", { hasText: /吊顶与背景墙|Ceiling & Wall/ }).click();
    const cwPanel = page.locator(".cw-panel");
    await expect(cwPanel).toBeVisible();
    await expect(cwPanel.locator(".cw-svg")).toBeVisible();

    // Pick recessed LED cove style
    await cwPanel.locator(".cw-style-card").nth(2).click();
    // Switch to Feature Wall sub-tab and verify preview renders
    await cwPanel.locator(".cw-toolbar button", { hasText: /背景墙|Feature walls/ }).click();
    await expect(cwPanel.locator(".cw-svg")).toBeVisible();

    // Save ceiling & walls and verify status + API persistence
    await cwPanel.getByRole("button", { name: /保存顶墙方案|Save ceiling & walls/ }).click();
    await expect(cwPanel.locator(".cw-toolbar", { hasText: /已保存|Saved/ })).toBeVisible({
      timeout: 10_000,
    });

    const afterCw = (await (await request.get(`/api/designs/${design.id}`)).json()) as {
      design: { ceilingWall?: { rooms: Record<string, { style: string }> } };
    };
    expect(afterCw.design.ceilingWall).toBeTruthy();
    expect(Object.values(afterCw.design.ceilingWall!.rooms).some((r) => r.style === "cove")).toBe(true);

    // ── 2. Stage 6: Lighting Simulation & Year-Round Sun Study ──
    await page.locator(".stage-nav button", { hasText: /光影日照|Lighting/ }).click();
    const lightPanel = page.locator(".lighting-panel");
    await expect(lightPanel).toBeVisible();

    // Switch lighting mood to Warm Home
    await lightPanel.locator(".lighting-mood-card", { hasText: /温馨归家|Warm Home/ }).click();
    // Switch season to Summer Solstice
    await lightPanel.locator(".lighting-season-pills button", { hasText: /夏至|Summer/ }).click();
    // Adjust solar hour via quick-jump button (15:00)
    await lightPanel.locator(".lighting-hour-quick button", { hasText: /15:00/ }).click();
    // Verify Lux health cards render for rooms
    expect(await lightPanel.locator(".lighting-room-card").count()).toBeGreaterThanOrEqual(4);
    await expect(lightPanel.locator(".lighting-plan-svg")).toBeVisible();

    // Save lighting and verify API persistence
    await lightPanel.getByRole("button", { name: /保存光影设置|Save lighting/ }).click();
    await expect(lightPanel.locator(".lighting-save-bar", { hasText: /已保存|Saved/ })).toBeVisible({
      timeout: 10_000,
    });

    const afterLight = (await (await request.get(`/api/designs/${design.id}`)).json()) as {
      design: { lighting?: { mood: string; season: string; hour: number } };
    };
    expect(afterLight.design.lighting?.mood).toBe("warm_home");
    expect(afterLight.design.lighting?.season).toBe("summer");
    expect(afterLight.design.lighting?.hour).toBe(15);

    // ── 3. Stage 7: Style Themes & Budget Sandbox + Cross-Stage Synergy + 720° Tour ──
    await page.locator(".stage-nav button", { hasText: /整屋换装|Themes & Budget/ }).click();
    const themePanel = page.locator('[data-testid="theme-sandbox-panel"]');
    await expect(themePanel).toBeVisible();
    await expect(themePanel.locator(".theme-card")).toHaveCount(5);

    // Apply "japandi_wabi" style theme -> verify Finishes + Tiling + ThemeMeta + Ceiling + Lighting persist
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

    // Verify Budget Slider Sandbox tier button & tradeoffs list
    await themePanel.locator(".sandbox-tiers button", { hasText: /经济实用|Economy/ }).click();
    await expect(themePanel.locator(".sandbox-tradeoffs")).toBeVisible();

    // Open 360° / 720° Hotspot Panorama Tour and verify zero overlap with stage top controls
    await page.locator(".stage-nav button", { hasText: /^360°$/ }).click();
    await expect(page.locator('[data-testid="tour-minimap"]')).toBeVisible();
    const toolsBox = await page.locator(".stage-tools").boundingBox();
    const panoTopBox = await page.locator(".pano-topbar").boundingBox();
    expect(toolsBox).toBeTruthy();
    expect(panoTopBox).toBeTruthy();
    expect(panoTopBox!.y).toBeGreaterThanOrEqual(toolsBox!.y + toolsBox!.height - 2);

    // Teleport room via top room pill
    const roomPills = page.locator(".pano-room-pills button");
    expect(await roomPills.count()).toBeGreaterThanOrEqual(4);
    await roomPills.nth(1).click();
    await expect(roomPills.nth(1)).toHaveAttribute("aria-selected", "true");

    // ── 4. Stage 8: Openings / Balcony Enclosure & Multi-Level Staircase + Persistence ──
    await page.locator(".stage-nav button", { hasText: /门窗与多楼层|Openings & Floors/ }).click();
    const st8Panel = page.locator(".st8-panel");
    await expect(st8Panel).toBeVisible();

    // Auto-match whole home openings
    await st8Panel.getByRole("button", { name: /一键配全屋门窗|Auto-match whole home/ }).click();
    await expect(st8Panel.locator(".st8-elev-svg")).toBeVisible({ timeout: 10_000 });
    expect(await st8Panel.locator(".st8-pills button").count()).toBeGreaterThanOrEqual(2);

    // Run Balcony / Window Vendor Quote Auditor (live reactive on vendor total input)
    await st8Panel
      .locator("label", { hasText: /商家总报价|Vendor quoted total/ })
      .locator('input[type="number"]')
      .fill("12000");
    await expect(st8Panel.locator(".st8-audit-box")).toBeVisible();

    // Switch to Multi-Level Floors & Staircases sub-tab and create 2F Duplex
    await st8Panel.locator('.st8-subtabs [role="tab"]').nth(1).click();
    await st8Panel.getByRole("button", { name: /一键生成两层复式|Create 2F Duplex/ }).click();
    await expect(st8Panel.locator(".st8-elev-svg")).toBeVisible({ timeout: 10_000 });

    // Verify API persistence for Stage 8 openings & levels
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
    await expect(page.locator(".stage-nav")).toBeVisible();
    await page.locator(".stage-nav button", { hasText: /吊顶与背景墙|Ceiling & Wall/ }).click();
    await expect(page.locator(".cw-panel .cw-svg")).toBeVisible();
    await page.locator(".stage-nav button", { hasText: /门窗与多楼层|Openings & Floors/ }).click();
    await expect(page.locator(".st8-panel .st8-pills button").first()).toBeVisible();

    // ── 5. ExportView 6-Sheet Construction Pack (PDF + DXF) & /s/[token] Share Privacy ──
    await page.goto(`/d/${design.id}?lang=zh-Hans`);
    await expect(page.locator('[data-testid="export-panorama-tour"]')).toBeVisible();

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
    await expect(page.locator('[data-testid="export-pack-pdf"]')).toBeVisible();
    const shareHtml = await page.content();
    expect(shareHtml).not.toContain(design.id);
    expect(shareHtml).not.toContain("/q/");

    expect(errors).toEqual([]);
  });

  test("mobile (390x844): Phase II Studio tabs & 720° tour fit cleanly with zero horizontal overflow", async ({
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
    await expect(page.locator(".stage-nav")).toBeVisible();

    const checkNoOverflow = async () => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(2);
    };

    await checkNoOverflow();

    for (const label of [
      /吊顶与背景墙|Ceiling & Wall/,
      /光影日照|Lighting/,
      /整屋换装|Themes & Budget/,
      /门窗与多楼层|Openings & Floors/,
      /^360°$/,
    ]) {
      const btn = page.locator(".stage-nav button", { hasText: label });
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      await checkNoOverflow();
    }

    expect(errors).toEqual([]);
  });
});
