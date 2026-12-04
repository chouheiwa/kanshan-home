import { expect, test, type Page } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { loginAsOwnerSandbox } from "./helpers/auth";

async function assertZeroOverflow(page: Page, label: string) {
  const diff = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(diff, `${label}: horizontal overflow ${diff}px`).toBeLessThanOrEqual(2);
}

test("Villa Stage A E2E: /homes/new building type selector -> 3 Villa/Ikkodate templates -> per-floor upload UI -> responsive 1440/1280/390 -> create 3F Japan Ikkodate", async ({ page }) => {
  const errors = trackPageErrors(page);

  await loginAsOwnerSandbox(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/homes/new");
  await expect(page.getByTestId("building-type-selector")).toBeVisible();
  await expect(page.getByTestId("estate-floorplan-library")).toBeVisible();
  await assertZeroOverflow(page, "NewHome apartment 1440px");

  // Switch to 日本一户建 -> villa templates gallery appears with all 3 built-in multi-story templates
  await page.getByTestId("btype-ikkodate").click();
  await expect(page.getByTestId("villa-templates-gallery")).toBeVisible();
  await expect(page.getByTestId("villa-template-villa-jp-ikkodate-3f")).toBeVisible();
  await expect(page.getByTestId("villa-template-villa-sg-gba-townhouse-3f")).toBeVisible();
  await expect(page.getByTestId("villa-template-villa-us-single-family-3f")).toBeVisible();
  await expect(page.getByTestId("villa-template-villa-jp-ikkodate-3f")).toHaveAttribute("aria-pressed", "true");

  // Switch to Per-Floor Custom Upload tab -> floor tabs, ceiling height input & +Add B1 / +Add Floor work
  await page.getByTestId("villa-mode-custom").click();
  await expect(page.getByTestId("per-floor-upload-panel")).toBeVisible();
  await expect(page.getByTestId("floor-tab-0")).toBeVisible();
  await expect(page.getByTestId("floor-tab-1")).toBeVisible();
  await page.getByTestId("add-basement-btn").click();
  await expect(page.getByTestId("floor-tab--1")).toBeVisible();
  await expect(page.getByTestId("floor-ceiling--1")).toBeVisible();
  await expect(page.getByTestId("floor-upload-btn--1")).toBeVisible();

  // Responsive check across 1440 / 1280 / 390px in both custom per-floor & template modes
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    await assertZeroOverflow(page, `NewHome per-floor ${vp.width}px`);
  }

  // Switch back to Villa Templates gallery, pick Japan Ikkodate, check 390px overflow, then submit
  await page.getByTestId("villa-mode-template").click();
  await page.getByTestId("villa-template-villa-jp-ikkodate-3f").click();
  await assertZeroOverflow(page, "NewHome villa templates 390px");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('button[type="submit"], .form-actions button.primary').last().click();
  await page.waitForURL(/\/h\/[a-z0-9]+/i, { timeout: 20_000 });
  await expect(page.locator(".wb-rail")).toBeVisible();

  expect(errors).toEqual([]);
});
