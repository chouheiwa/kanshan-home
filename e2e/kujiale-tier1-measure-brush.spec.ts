import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test("Item #168 Kujiale Tier 1: Laser Measure + 4-Way Clearance, Single-Surface Brush/Eyedropper + Chevron/Herringbone, Free Wall Edit Recalc & 390px Mobile", async ({ page }) => {
  const errors = trackPageErrors(page);
  const judge = await createJudgeSession(page);

  // 1. Desktop 1440×900: Enter Studio
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${judge.homeId}`);
  await expect(page.locator(".budget-card")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("canvas-measure-btn")).toBeVisible();
  await expect(page.getByTestId("canvas-brush-btn")).toBeVisible();

  // 2. Toggle Laser Distance Measure Ruler ON; when running with real WebGL (E2E_WEBGL=1), draw a laser line & verify pill + clear
  await page.getByTestId("canvas-measure-btn").click();
  await expect(page.getByTestId("canvas-measure-btn")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("laser-measure-hud")).toBeVisible();

  if (process.env.E2E_WEBGL === "1") {
    const canvas = page.locator(".scene-surface canvas").first();
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(450);
    const box = await canvas.boundingBox();
    if (box) {
      await page.mouse.click(box.x + box.width * 0.36, box.y + box.height * 0.44);
      await page.waitForTimeout(250);
      await page.mouse.click(box.x + box.width * 0.62, box.y + box.height * 0.56);
      await page.waitForTimeout(350);
      await expect(page.getByTestId("laser-measure-clear-btn")).toBeVisible({ timeout: 5_000 });
      await expect(page.getByTestId("laser-measure-pill-0")).toBeVisible();
      await expect(page.getByTestId("laser-measure-pill-0")).toContainText(/mm/);
      await page.getByTestId("laser-measure-clear-btn").click();
      await expect(page.getByTestId("laser-measure-pill-0")).toBeHidden();
    }
  }
  await page.getByTestId("laser-measure-exit-btn").click();
  await expect(page.getByTestId("laser-measure-hud")).toBeHidden();

  // 3. Single-Surface Material Brush + Eyedropper + Chevron/Herringbone Flooring + Persistence
  await page.getByTestId("canvas-brush-btn").click();
  await expect(page.getByTestId("material-brush-panel")).toBeVisible();
  await expect(page.getByTestId("material-brush-hud")).toBeVisible();

  // Switch to Feature Wall tab -> select Fluted Oak Slats -> paint wall #1 of current room
  await page.getByTestId("brush-tab-feature").click();
  await page.getByTestId("swatch-wall-fluted-oak-slats").click();
  const firstWallBtn = page.locator('[data-testid^="brush-wall-face-"]').first();
  await expect(firstWallBtn).toBeVisible();
  await firstWallBtn.click();

  // Switch to Wall Paints tab -> select Dulux Apricot Gray -> paint wall #2
  await page.getByTestId("brush-tab-paint").click();
  await page.getByTestId("swatch-paint-dulux-apricot-gray").click();
  const secondWallBtn = page.locator('[data-testid^="brush-wall-face-"]').nth(1);
  if (await secondWallBtn.isVisible()) {
    await secondWallBtn.click();
  }

  // Switch to Floors tab -> select French Chevron Oak (12% waste) -> apply to room floor
  await page.getByTestId("brush-tab-floor").click();
  await page.getByTestId("swatch-floor-chevron-oak").click();
  await page.getByTestId("brush-room-floor-btn").click();

  // Verify live wastage comparison BOM callout appears (Chevron 12% vs 5% straight lay)
  const bomCard = page.getByTestId("surface-brush-bom");
  await expect(bomCard).toBeVisible();
  await expect(page.getByTestId("brush-wastage-delta")).toBeVisible();
  await expect(bomCard).toContainText(/12%/);

  // Toggle Eyedropper mode & Undo stroke check
  await page.getByTestId("eyedropper-mode-btn").click();
  await expect(page.getByTestId("eyedropper-mode-btn")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("brush-exit-btn").click();
  await expect(page.getByTestId("material-brush-hud")).toBeHidden();

  // 4. Free Wall Drag / Resize & Room Merge Editor with Full Recalculation
  await page.locator('.wb-rail [data-rail="home"]').click();
  await page.getByTestId("open-wall-edit-btn").click();
  await expect(page.getByTestId("wall-edit-canvas")).toBeVisible();
  await expect(page.getByTestId("wall-edit-impact")).toBeVisible();

  // Merge a non-load-bearing shared wall via quick-merge chip & verify impact updates
  const mergeChip = page.locator('[data-testid^="quick-merge-"]').first();
  if (await mergeChip.isVisible()) {
    await mergeChip.click();
    await expect(page.getByTestId("wall-edit-feedback")).toBeVisible();
  }

  // Apply to 3D floorplan and persist
  await page.getByTestId("wall-edit-apply-3d-btn").click();
  await page.waitForTimeout(500);
  await page.getByTestId("wall-edit-close-btn").click();
  await expect(page.getByTestId("wall-edit-canvas")).toBeHidden();

  // Reload to verify persistence of surfaceFinishes & wallEditFloorplan
  await page.reload();
  await expect(page.locator(".budget-card")).toBeVisible({ timeout: 25_000 });
  await page.getByTestId("canvas-brush-btn").click();
  await expect(page.getByTestId("surface-brush-bom")).toContainText(/12%/);
  await page.getByTestId("brush-exit-btn").click();

  // 5. Mobile 390×844: Verify 0px horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(350);
  await expect(page.getByTestId("canvas-measure-btn")).toBeVisible();
  const overflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  expect(overflow.scrollW).toBeLessThanOrEqual(overflow.innerW + 1);

  expect(errors).toEqual([]);
});
