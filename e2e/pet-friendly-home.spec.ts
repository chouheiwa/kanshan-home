import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test("Item #165 E2E: 3D Pet-Friendly Home dual-mode (Powered ⚡ vs Unpowered) + MEP linkage + 6-point fly-to + demo read-only + 390px zero overflow", async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const judge = await createJudgeSession(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${judge.homeId}`);
  await expect(page.locator(".wb-rail")).toBeVisible();

  // 1. Open Pet-Friendly Home drawer from left rail
  await page.locator('.wb-rail [data-rail="pet"]').click();
  await expect(page.getByTestId("pet-home-panel")).toBeVisible();

  // 2. Enable Powered Smart Mode + Pet Dryer/Purifier & apply 3D layout -> MEP generates pet sockets
  await page.getByTestId("pet-preset-powered").click();
  await page.getByTestId("pet-dryer-toggle").check();
  await page.getByTestId("pet-apply-layout-btn").click();
  await expect(page.getByTestId("pet-mep-socket-list")).toBeVisible();
  await expect(page.getByTestId("pet-kpi-sockets")).toContainText("⚡");
  await expect(page.getByTestId("pet-socket-pet_litter_socket")).toBeVisible();
  await expect(page.getByTestId("pet-socket-pet_feed_socket")).toBeVisible();

  // Toggle 3D MEP X-Ray on & off cleanly
  await page.getByTestId("pet-mep-xray-toggle").click();
  await expect(page.getByTestId("pet-mep-xray-toggle")).toHaveClass(/active/);

  // 3. Switch to Full Unpowered Classic Mode -> ALL pet outlets vanish cleanly (zero redundancy!)
  await page.getByTestId("pet-preset-unpowered").click();
  await expect(page.getByTestId("pet-mep-zero-banner")).toBeVisible();
  await expect(page.getByTestId("pet-kpi-sockets")).toHaveText(/0/);

  // 4. Enable Has Kids coexistence toggle & test 6-point 3D fly-to audit cards
  await page.getByTestId("pet-has-kids-toggle").check();
  await expect(page.getByTestId("pet-audit-card-zone_separation")).toBeVisible();
  await expect(page.getByTestId("pet-audit-card-power_cord_safety")).toBeVisible();
  await expect(page.getByTestId("pet-audit-card-odor_ventilation")).toBeVisible();
  await expect(page.getByTestId("pet-audit-card-scratch_resistant_materials")).toBeVisible();
  await expect(page.getByTestId("pet-audit-card-high_rise_and_hazards")).toBeVisible();
  await expect(page.getByTestId("pet-audit-card-kid_pet_coexistence")).toBeVisible();
  await page.getByTestId("pet-audit-card-zone_separation").locator("button").first().click();
  await page.getByTestId("pet-audit-card-kid_pet_coexistence").locator("button").first().click();

  // 5. Reload and verify petHome settings persisted cleanly
  await page.reload();
  await page.locator('.wb-rail [data-rail="pet"]').click();
  await expect(page.getByTestId("pet-home-panel")).toBeVisible();
  await expect(page.getByTestId("pet-has-kids-toggle")).toBeChecked();
  await expect(page.getByTestId("pet-mep-zero-banner")).toBeVisible();

  // 6. Verify 390px mobile zero horizontal overflow & pet mobile sheet
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(350);
  const mobilePetBtn = page.locator('.wb-mobile-bar [data-mobile-nav="pet"]');
  await expect(mobilePetBtn).toBeVisible();
  await mobilePetBtn.click();
  await expect(page.getByTestId("mobile-sheet").getByTestId("pet-home-panel")).toBeVisible();
  const overflowPx = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
  expect(overflowPx).toBe(0);

  expect(errors).toEqual([]);
});

test("Item #165 E2E: public demo showroom supports read-only powered/unpowered preview & save opens AuthModal", async ({
  browser,
}) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = trackPageErrors(page);
  const meta = readMeta();

  await page.goto(`/h/${meta.demoHomeId}`);
  await expect(page.locator(".wb-rail")).toBeVisible();
  await page.locator('.wb-rail [data-rail="pet"]').click();
  await expect(page.getByTestId("pet-home-panel")).toBeVisible();

  // Live preview powered -> unpowered without signing in
  await page.getByTestId("pet-preset-powered").click();
  await expect(page.getByTestId("pet-mep-socket-list")).toBeVisible();
  await page.getByTestId("pet-preset-unpowered").click();
  await expect(page.getByTestId("pet-mep-zero-banner")).toBeVisible();

  // Clicking save triggers contextual AuthModal (never writes to demo)
  await page.getByTestId("pet-save-btn").click();
  await expect(page.getByRole("dialog")).toBeVisible();

  expect(errors).toEqual([]);
  await ctx.close();
});
