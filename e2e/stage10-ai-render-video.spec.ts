import { expect, test, type Page } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createHomeInContext, loginAsOwnerSandbox } from "./helpers/auth";

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  expect(metrics.scrollW, `${label}: horizontal overflow ${metrics.scrollW} > ${metrics.innerW}`).toBeLessThanOrEqual(
    metrics.innerW + 2,
  );
}

test("Stage 10 E2E: AI 10s Render + Before/After wipe, Virtual Staging, 5-Stage MEP Growth & Walkthrough Video, responsive 1440/1280/390", async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (/WebGL|context lost|THREE\./i.test(text)) return;
      consoleErrors.push(text);
    }
  });

  await loginAsOwnerSandbox(page);
  const { home } = await createHomeInContext(page, {
    name: "[E2E] Stage10 AI快渲与视频验证屋",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
  });

  // 1. Desktop 1440x900: Open Studio -> 效果图 (photo viewport)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${home.id}`);
  await expect(page.locator(".wb-topbar")).toBeVisible();

  await page.locator('.wb-viewport-nav [data-viewport="photo"]').click();
  await expect(page.getByTestId("render-studio-panel")).toBeVisible();
  // Strictly 4 clean tabs (AI Photo | AI Room Video | Virtual Staging | Walkthrough & MEP Video), zero legacy local renderer tab
  await expect(page.getByTestId("render-studio-tabs").locator('[role="tab"]')).toHaveCount(4);
  await expect(page.getByTestId("render-subtab-ai_video")).toBeVisible();
  await expect(page.getByTestId("render-studio-panel")).not.toContainText(/Blender/i);
  await expect(page.getByTestId("ai-fast-render-panel")).toBeVisible();

  // Inspect Sobel structural guide toggle & brush mask tool
  await page.getByTestId("ai-toggle-guide").click();
  await page.getByTestId("ai-toggle-guide").click();
  await page.getByTestId("ai-toggle-brush").click();
  await expect(page.getByTestId("ai-mask-canvas")).toBeVisible();
  await page.getByTestId("ai-toggle-brush").click();

  // Select Warm Evening style & run 10s fast render
  await page.locator('.ai-style-card[data-style="warm_evening"]').click();
  await page.getByTestId("ai-render-submit").click();

  // Verify Before/After Drag Wipe Slider & PNG download appear cleanly
  await expect(page.getByTestId("ai-before-after-compare")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("ai-render-mode-badge")).toBeVisible();
  await expect(page.getByTestId("ai-render-download")).toBeVisible();

  const wipeSlider = page.getByTestId("ai-wipe-slider");
  await wipeSlider.fill("75");
  await expect(wipeSlider).toHaveValue("75");

  await assertNoHorizontalOverflow(page, "1440 AI Fast Render");

  // 2. Switch to 毛坯照一键翻新 (Virtual Staging) tab
  await page.getByTestId("render-subtab-virtual_staging").click();
  await expect(page.getByTestId("virtual-staging-panel")).toBeVisible();
  await page.getByTestId("ai-staging-room-select").selectOption("living");
  await page.locator('.ai-style-card[data-style="light_french"]').click();
  await page.getByTestId("ai-staging-submit").click();

  await expect(page.getByTestId("ai-before-after-compare")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("ai-staging-summary")).toBeVisible();
  await expect(page.getByTestId("ai-staging-summary")).toContainText(/SGD/);

  // 3. Switch to 漫游与水电视频 (Walkthrough & 5-Stage MEP Growth Animation) tab
  await page.getByTestId("render-subtab-video_export").click();
  await expect(page.getByTestId("video-export-panel")).toBeVisible();
  await expect(page.getByTestId("video-preview-canvas")).toBeVisible();
  await expect(page.getByTestId("mep-growth-stages").locator(".mep-stage-item")).toHaveCount(5);

  // Play 5-stage MEP growth animation briefly and verify progress advances
  const beforePct = await page.getByTestId("video-progress-pct").textContent();
  await page.getByTestId("video-play-btn").click();
  await page.waitForTimeout(650);
  await page.getByTestId("video-play-btn").click();
  const afterPct = await page.getByTestId("video-progress-pct").textContent();
  expect(afterPct).not.toBe(beforePct);

  // Jump to Stage 4 (plumbing) & switch to 3D Camera Walkthrough preview
  await page.locator('.mep-stage-item[data-stage="plumbing"]').click();
  await page.getByTestId("video-tab-walkthrough").click();
  await expect(page.getByTestId("video-preview-canvas")).toBeVisible();

  await assertNoHorizontalOverflow(page, "1440 Video Export");

  // 4. Verify zero horizontal overflow at 1280x800 and 390x844 mobile
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(150);
  await assertNoHorizontalOverflow(page, "1280 Video Export");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  await assertNoHorizontalOverflow(page, "390 Video Export");

  await page.getByTestId("render-subtab-ai_fast").click();
  await expect(page.getByTestId("ai-fast-render-panel")).toBeVisible();
  await assertNoHorizontalOverflow(page, "390 AI Fast Render");

  expect(errors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
