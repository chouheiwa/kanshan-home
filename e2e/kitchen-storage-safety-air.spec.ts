import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test("Item #161 Wave 3 E2E: living cabinets + storage/kitchen ergonomics + whole-home child safety + HCHO/TVOC air tracker + 390px zero overflow", async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const judge = await createJudgeSession(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${judge.homeId}`);
  await expect(page.locator(".wb-rail")).toBeVisible();

  // 1. Open Cabinets Studio -> Quick-add Sideboard, Balcony Laundry & Floating Bath Vanity
  await page.locator('.wb-rail [data-rail="cabinets"]').click();
  await expect(page.locator(".cab-studio")).toBeVisible();
  await page.getByTestId("cab-quick-add-sideboard_waterbar_1800").click();
  await page.getByTestId("cab-quick-add-balcony_laundry_1800").click();
  await page.getByTestId("cab-quick-add-bath_vanity_1000").click();
  await expect(page.getByTestId("cab-bath-options")).toBeVisible();
  await expect(page.getByTestId("cab-bath-wall-toilet-toggle")).toBeChecked();

  // Switch to Storage & Kitchen/Bath Audit sub-tab -> verify ratio & chef height high-low countertop
  await page.getByTestId("cab-storage-ratio-pill").click();
  await expect(page.getByTestId("storage-audit-card")).toBeVisible();
  await expect(page.getByTestId("kitchen-bath-audit-card")).toBeVisible();
  await expect(page.getByTestId("ergo-prep-cm")).toContainText("90 cm");
  await expect(page.getByTestId("ergo-hob-cm")).toContainText("81 cm");
  await page.getByTestId("kb-check-high_low_counter").click();

  // 2. Open Kids Room / Whole-Home Child Safety / Air Quality drawer
  await page.locator('.wb-rail [data-rail="kids"]').click();
  await expect(page.getByTestId("kids-room-panel")).toBeVisible();

  // Switch to Whole-Home Child Safety -> tick Low-VOC eco material & click 3D fly-to item
  await page.getByTestId("kids-subtab-whole_safety").click();
  await expect(page.getByTestId("whole-home-safety-panel")).toBeVisible();
  await expect(page.getByTestId("eco-materials-card")).toBeVisible();
  await page.getByTestId("eco-mat-enf_boards").click();
  await page.getByTestId("eco-mat-ms_mildew_sealant").click();
  await page.getByTestId("whole-safety-high_rise_window_guard").locator("button").click();

  // 3. Switch to Air Quality (HCHO / TVOC) -> verify decay chart + log a room check-in & persist
  await page.getByTestId("kids-subtab-air_quality").click();
  await expect(page.getByTestId("air-quality-panel")).toBeVisible();
  await expect(page.getByTestId("air-decay-chart")).toBeVisible();
  await page.getByTestId("air-input-hcho").fill("0.036");
  await page.getByTestId("air-input-tvoc").fill("0.22");
  await page.getByTestId("air-submit-btn").click();
  await expect(page.getByTestId("air-overall-verdict")).toContainText(/达标可入住|Safe to Move In/);

  // 4. Verify 390px mobile zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const overflowPx = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
  expect(overflowPx).toBe(0);

  expect(errors).toEqual([]);
});
