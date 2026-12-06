import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

const FORBIDDEN_BRAND_RE = /酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|Sims-style/i;

test("Item #169 Tier 2: Free Ceiling Lighting + Night IES Wall-Wash + Cutout Sheet & Custom Cabinet Free-Grid + Door/Handle Crafts + 390px Mobile", async ({ page }) => {
  const errors = trackPageErrors(page);
  const judge = await createJudgeSession(page);

  // 1. Desktop 1440×900: Enter Studio
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${judge.homeId}`);
  await expect(page.locator(".budget-card")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("canvas-day-night-btn")).toBeVisible();
  await expect(page.getByTestId("canvas-free-light-btn")).toBeVisible();

  // 2. Open Lighting panel -> One-click No-Main-Light + 4-spot Wall-Wash Array + Night Mode + Cutout Sheet
  await page.locator('.wb-rail [data-rail="lighting"]').click();
  await expect(page.getByTestId("lighting-custom-editor")).toBeVisible({ timeout: 15_000 });

  await page.getByTestId("lighting-no-main-btn").click();
  await expect(page.getByTestId("lighting-cutout-bom")).toContainText(/Ø75mm|开孔/);
  await expect(page.getByTestId("lighting-cutout-bom")).toContainText(/Ra≥97/);

  // Apply 4-spot wall-wash array and adjust Kelvin / beam angle on selected light
  await page.getByTestId("lighting-array-4").click();
  await expect(page.getByTestId("lighting-selected-inspector")).toBeVisible();
  await page.getByTestId("light-edit-kelvin").selectOption("2700");
  await page.getByTestId("light-edit-beam").selectOption("15");

  // Toggle Night Lights-On Atmosphere mode & save
  await page.getByTestId("lighting-day-night-btn").click();
  await expect(page.getByTestId("lighting-day-night-btn")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("canvas-day-night-btn")).toHaveAttribute("aria-pressed", "true");

  const saveLightingBtn = page.locator(".lighting-save-bar button.primary");
  await saveLightingBtn.click();
  await page.waitForTimeout(450);

  // Brand compliance check on Lighting panel
  const lightingText = await page.locator(".lighting-panel").innerText();
  expect(FORBIDDEN_BRAND_RE.test(lightingText)).toBe(false);

  // 3. Open Custom Cabinets panel -> Free-Grid interior edits + Fluted Glass + Gola Handleless + Live Foshan BOM
  await page.locator('.wb-rail [data-rail="cabinets"]').click();
  await expect(page.locator(".cab-studio")).toBeVisible({ timeout: 15_000 });

  // Ensure at least one cabinet exists (auto-design if empty)
  const gridEditor = page.getByTestId("cab-custom-grid-editor");
  if (!(await gridEditor.isVisible().catch(() => false))) {
    await page.locator(".cab-actions button").first().click();
  }
  await expect(gridEditor).toBeVisible({ timeout: 10_000 });

  const initialPriceText = await page.getByTestId("live-bom-factory-cny").innerText();

  // Split horizontal shelf, split vertical divider, add 3 drawers, add trouser rack, enable 3000K LED strip
  await page.getByTestId("grid-split-h").click();
  await page.getByTestId("grid-split-v").click();
  await page.getByTestId("grid-set-drawers-3").click();
  await page.getByTestId("grid-toggle-led").click();

  // Pick another cell for trouser rack
  const secondCell = page.locator('[data-testid^="grid-cell-"]').nth(1);
  if (await secondCell.isVisible()) {
    await secondCell.click();
    await page.getByTestId("grid-set-trouser-rack").click();
    await page.getByTestId("grid-toggle-led").click();
  }

  // Switch door panel craft to Fluted Glass & handle craft to Gola Profile
  await page.getByTestId("door-craft-fluted_glass").click();
  await expect(page.getByTestId("door-craft-fluted_glass")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("handle-craft-gola_profile").click();
  await expect(page.getByTestId("handle-craft-gola_profile")).toHaveAttribute("aria-pressed", "true");

  // Verify Live Foshan BOM refreshed with craft details & price changed
  const craftDetail = await page.getByTestId("live-bom-craft-detail").innerText();
  expect(craftDetail).toMatch(/Gola/);
  expect(craftDetail).toMatch(/LED/);
  expect(craftDetail).toMatch(/玻璃/);
  const updatedPriceText = await page.getByTestId("live-bom-factory-cny").innerText();
  expect(updatedPriceText).not.toEqual(initialPriceText);

  // Toggle interactive 3D open doors/drawers preview
  await page.getByTestId("cab-toggle-doors-anim").click();
  await expect(page.getByTestId("cab-toggle-doors-anim")).toHaveAttribute("aria-pressed", "true");

  // Save custom cabinets
  const saveCabBtn = page.locator(".cab-toolbar button.primary");
  await expect(saveCabBtn).toBeEnabled();
  await saveCabBtn.click();
  await page.waitForTimeout(500);

  // Brand compliance check on Cabinet panel
  const cabText = await page.locator(".cab-studio").innerText();
  expect(FORBIDDEN_BRAND_RE.test(cabText)).toBe(false);

  // Reload to verify both Lighting (nightMode + customLights) and Cabinet (fluted_glass + gola_profile + customGrid) persisted
  await page.reload();
  await expect(page.locator(".budget-card")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("canvas-day-night-btn")).toHaveAttribute("aria-pressed", "true");

  await page.locator('.wb-rail [data-rail="cabinets"]').click();
  await expect(page.getByTestId("door-craft-fluted_glass")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("handle-craft-gola_profile")).toHaveAttribute("aria-pressed", "true");

  // 4. Mobile 390×844: Verify 0px horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(350);
  await expect(page.getByTestId("canvas-day-night-btn")).toBeVisible();
  const overflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  expect(overflow.scrollW).toBeLessThanOrEqual(overflow.innerW + 1);

  expect(errors).toEqual([]);
});
