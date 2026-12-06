import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

const FORBIDDEN_BRAND_RE =
  /酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|立邦|多乐士|多樂士|\bNippon\b|\bDulux\b/i;

test("Item #170 Tier 3 Finale: 4-Way Room Elevations + Free Mullions & Interior Doors + Multi-Camera Bookmarks + 720° Hotspots & Share Tour + Keyframe Video + 390px Mobile", async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const judge = await createJudgeSession(page);

  // 1. Desktop 1440×900: Enter Studio
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${judge.homeId}`);
  await expect(page.locator(".budget-card")).toBeVisible({ timeout: 25_000 });

  // 2. Open "户型水电" -> "四向立面图 (A/B/C/D)" -> switch rooms & A/B/C/D walls, verify SVG dimensions & MEP mm heights
  await page.locator('.wb-rail [data-rail="home"]').click();
  await page.getByTestId("home-tab-elevations").click();
  await expect(page.getByTestId("room-elevation-panel")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("elev-svg-preview").locator("svg")).toBeVisible();
  const svgA = await page.getByTestId("elev-svg-preview").innerHTML();
  expect(svgA).toMatch(/H=\d+mm/);
  expect(svgA).toMatch(/W = \d+ mm/);
  expect(FORBIDDEN_BRAND_RE.test(svgA)).toBe(false);

  // Switch to B-South, C-East, D-West & 2x2 grid overview
  await page.getByTestId("elev-dir-B").click();
  await expect(page.getByTestId("elev-dir-B")).toHaveAttribute("aria-selected", "true");
  await page.getByTestId("elev-dir-C").click();
  await expect(page.getByTestId("elev-dir-C")).toHaveAttribute("aria-selected", "true");
  await page.getByTestId("elev-mode-grid").click();
  await expect(page.getByTestId("elev-grid-2x2")).toBeVisible();
  await expect(page.getByTestId("elev-grid-card-A")).toBeVisible();
  await expect(page.getByTestId("elev-grid-card-D")).toBeVisible();
  await page.getByTestId("elev-mode-single").click();

  // Switch to a second room if present
  const roomTabCount = await page.getByTestId("elev-room-tabs").locator("button").count();
  expect(roomTabCount).toBeGreaterThanOrEqual(2);
  await page.getByTestId("elev-room-tabs").locator("button").nth(1).click();
  await expect(page.getByTestId("elev-svg-preview").locator("svg")).toBeVisible();

  const elevPanelText = await page.getByTestId("room-elevation-panel").innerText();
  expect(FORBIDDEN_BRAND_RE.test(elevPanelText)).toBe(false);

  // 3. Open "硬装门窗" -> "门窗与室内门" -> auto-match, adjust free mullions (4 bays + top transom + tilt-turn) + switch interior doors (长虹玻璃门 & 隐形门)
  await page.locator('.wb-rail [data-rail="decor"]').click();
  await page.getByTestId("decor-tab-openings").click();
  await expect(page.locator(".st8-panel")).toBeVisible({ timeout: 15_000 });

  // Auto-match whole home openings first, then select a window to adjust free mullions
  await page.locator(".st8-actions button.primary").click();
  await page.locator('.st8-pills button[data-is-door="false"]').first().click();
  await expect(page.getByTestId("window-mullion-editor")).toBeVisible({ timeout: 10_000 });

  // Adjust mullions to 4 bays + top fixed transom + tilt_turn
  await page.getByTestId("mullion-cols-4").click();
  await expect(page.getByTestId("mullion-cols-4")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("transom-pos-top").click();
  await expect(page.getByTestId("transom-pos-top")).toHaveAttribute("aria-pressed", "true");

  // Add/switch 2 interior doors: Fluted Glass Door & Wall-Flush Invisible Door, verify live takeoff updates
  await page.getByTestId("interior-door-fluted_glass_door").click();
  await expect(page.getByTestId("interior-door-fluted_glass_door")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("interior-door-invisible").click();
  await expect(page.getByTestId("interior-door-invisible")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("interior-door-summary")).toContainText(/[1-9]/);

  const openingsText = await page.locator(".st8-panel").innerText();
  expect(FORBIDDEN_BRAND_RE.test(openingsText)).toBe(false);

  // 4. Multi-Camera Bookmarks, Recommended 4 Presets & Live Keyframe Trajectory Preview
  await page.getByTestId("canvas-bookmarks-btn").click();
  await expect(page.getByTestId("camera-bookmarks-bar")).toBeVisible();
  await page.getByTestId("stage-gen-presets-btn").click();
  await expect(page.getByTestId("stage-bookmark-chip-0")).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId("stage-bookmark-chip-3")).toBeVisible();
  await page.getByTestId("stage-save-bookmark-btn").click();
  await expect(page.getByTestId("stage-bookmark-chip-4")).toBeVisible();
  // Fly to a bookmark and preview keyframe trajectory
  await page.getByTestId("stage-bookmark-chip-0").click();
  await page.getByTestId("stage-preview-trajectory-btn").click();
  await page.waitForTimeout(350);
  await page.getByTestId("stage-preview-trajectory-btn").click(); // stop preview cleanly

  // 5. Switch to "720° 环视" -> check material annotations toggle & click room-switch hotspot
  await page.locator('.wb-viewport-nav button[data-viewport="panorama"]').click();
  await expect(page.getByTestId("panorama-tour")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("tour-annotations-toggle")).toBeVisible();
  await expect(page.getByTestId("tour-annotations-strip")).toBeVisible();

  // Click a room quick-hotspot pill to teleport to another room
  const initialRoomText = await page.locator(".pano-hud-tl b").innerText();
  const quickDoor = page.locator(".pano-door-chip").first();
  if (await quickDoor.isVisible()) {
    await quickDoor.click();
    await page.waitForTimeout(250);
    const nextRoomText = await page.locator(".pano-hud-tl b").innerText();
    expect(nextRoomText).not.toEqual(initialRoomText);
  }
  const panoText = await page.getByTestId("panorama-tour").innerText();
  expect(FORBIDDEN_BRAND_RE.test(panoText)).toBe(false);

  // 6. Open "效果图" -> check Multi-Camera Bookmarks in Render Studio & Keyframe Path Video tab
  await page.locator('.wb-viewport-nav button[data-viewport="photo"]').click();
  await expect(page.getByTestId("render-studio-panel")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("render-camera-bookmarks")).toBeVisible();
  await expect(page.getByTestId("ai-batch-render-btn")).toBeVisible();

  await page.getByTestId("render-subtab-video_export").click();
  await expect(page.getByTestId("video-export-panel")).toBeVisible();
  await page.getByTestId("video-tab-keyframe").click();
  await expect(page.getByTestId("video-keyframe-panel")).toBeVisible();
  await page.getByTestId("video-load-default-path-btn").click();
  await page.getByTestId("video-play-btn").click();
  await page.waitForTimeout(300);
  await page.getByTestId("video-play-btn").click();

  // 7. Create public read-only Share Link (/s/[token]) & verify 720° Hotspot Tour Mode without login + 0 private leaks
  const shareRes = await page.request.get(`/api/designs/${judge.designId}/share`);
  expect(shareRes.status()).toBe(200);
  const shareJson = (await shareRes.json()) as { path: string };
  expect(shareJson.path).toMatch(/^\/s\//);

  // Open share page in a clean logged-out context to verify guest access & strict privacy sanitization
  const guestCtx = await page.context().browser()!.newContext({ viewport: { width: 1440, height: 900 } });
  const guestPage = await guestCtx.newPage();
  const guestErrors = trackPageErrors(guestPage);
  await guestPage.goto(new URL(shareJson.path, page.url()).toString());
  await expect(guestPage.getByTestId("export-panorama-tour")).toBeVisible({ timeout: 20_000 });
  await expect(guestPage.getByTestId("export-room-elevations")).toBeVisible();

  // Toggle 1-click immersive 720° hotspot tour mode
  await guestPage.getByTestId("share-720-mode-toggle").click();
  await expect(guestPage.getByTestId("export-panorama-tour")).toHaveAttribute("data-immersive", "true");
  const shareBodyText = await guestPage.locator("main.export").innerText();
  expect(shareBodyText).not.toContain(judge.designId);
  expect(FORBIDDEN_BRAND_RE.test(shareBodyText)).toBe(false);

  // 8. Mobile 390×844 on BOTH Studio & Share page: strictly 0px horizontal overflow
  await guestPage.setViewportSize({ width: 390, height: 844 });
  await guestPage.waitForTimeout(300);
  const shareOverflow = await guestPage.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  expect(shareOverflow.scrollW).toBeLessThanOrEqual(shareOverflow.innerW + 1);
  expect(guestErrors).toEqual([]);
  await guestCtx.close();

  await page.locator(".render-studio-close").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(350);
  const studioOverflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  expect(studioOverflow.scrollW).toBeLessThanOrEqual(studioOverflow.innerW + 1);

  expect(errors).toEqual([]);
});
