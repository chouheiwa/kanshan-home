import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test("Item #160 MEP/HVAC upgrade E2E: manual point editor, dual-control & gas heater, 3D HVAC/ERV panel, handover sheet & 390px zero overflow", async ({ page }) => {
  const errors = trackPageErrors(page);
  const judge = await createJudgeSession(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${judge.homeId}`);
  await expect(page.locator(".wb-rail")).toBeVisible();

  // Open Left Rail -> 户型水电 -> 水电电路
  await page.locator('.wb-rail [data-rail="home"]').click();
  await page.locator('.wb-drawer .ks-segmented [role="tab"]', { hasText: /水电电路|MEP Design/ }).click();
  const elecPanel = page.locator(".elec-panel");
  await expect(elecPanel).toBeVisible();

  // 1. Add a manual MEP point (Zero-built-in fridge side socket @ 1150mm)
  await expect(elecPanel.getByTestId("mep-point-editor-card")).toBeVisible();
  await elecPanel.getByTestId("mep-add-kind").selectOption("socket_switched");
  await elecPanel.getByTestId("mep-add-height").fill("1150");
  await elecPanel.locator(".mep-label-input").fill("零嵌冰箱侧面插座");
  await elecPanel.getByTestId("mep-add-point-btn").click();
  await expect(elecPanel.getByTestId("mep-point-list")).toContainText("零嵌冰箱侧面插座");

  // 2. Switch to Dual-Control & Appliance Reserves -> enable Gas Water Heater + Zero-Cold-Water + quick-add Robot Dock
  await elecPanel.getByTestId("mep-nav-controls").click();
  await expect(elecPanel.getByTestId("mep-switch-controls-card")).toBeVisible();
  await expect(elecPanel.getByTestId("mep-appliance-audit-card")).toBeVisible();
  await elecPanel.getByTestId("mep-gas-heater-toggle").check();
  await elecPanel.getByTestId("mep-zero-cold-toggle").check();
  const addDockBtn = elecPanel.getByTestId("mep-quick-add-robot-dock");
  if (await addDockBtn.isVisible()) {
    await addDockBtn.click();
  }
  await expect(elecPanel.getByTestId("mep-appliance-audit-card")).toContainText(/扫地机上下水基站|Robot Vacuum/);

  // 3. Switch to Central AC & ERV 3D tab -> select Multi-Split + Ceiling ERV
  await elecPanel.getByTestId("mep-nav-hvac").click();
  await expect(elecPanel.getByTestId("mep-hvac-erv-card")).toBeVisible();
  await elecPanel.getByTestId("hvac-ac-type-multi").click();
  await elecPanel.getByTestId("hvac-erv-mode-ceiling_supply_return").click();
  await expect(elecPanel.getByTestId("mep-hvac-erv-card")).toContainText(/m³\/h/);
  await expect(page.getByTestId("canvas-hvac-overlay-btn")).toHaveAttribute("aria-pressed", "true");

  // 4. Switch to Handover Height Sheet -> verify table + Print Preview + CSV download
  await elecPanel.getByTestId("mep-nav-handover").click();
  await expect(elecPanel.getByTestId("mep-handover-sheet-card")).toBeVisible();
  await expect(elecPanel.getByTestId("mep-handover-sheet-card")).toContainText("零嵌冰箱侧面插座");
  await elecPanel.getByTestId("mep-handover-print-btn").click();
  await expect(elecPanel.getByTestId("mep-handover-print-preview")).toBeVisible();
  const csvPromise = page.waitForEvent("download");
  await elecPanel.getByTestId("mep-handover-csv-btn").click();
  const csvDl = await csvPromise;
  expect(csvDl.suggestedFilename()).toMatch(/^mep-handover-heights-.*\.csv$/);

  // 5. Verify 390px mobile responsive 0px horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const overflowPx = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
  expect(overflowPx).toBe(0);

  expect(errors).toEqual([]);
});
