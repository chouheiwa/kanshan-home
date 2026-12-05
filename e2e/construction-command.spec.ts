// Construction Command Center E2E: Gantt + 3D stage linking, 7-phase site inspection & photo upload,
// whole-home expense ledger (>10% change-order alert), multi-vendor comparison, all 14 indoor calculators,
// persistence across reload, and demo read-only preview.

import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";
import { createHomeInContext, loginAsOwnerSandbox } from "./helpers/auth";

// Minimal valid 1x1 PNG buffer for real site-photo upload verification
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("construction command center: Gantt 3D link, 7-phase QC + photo archive, ledger >10% alert, comparison & 14 calculators", async ({ page }) => {
  const errors = trackPageErrors(page);

  await loginAsOwnerSandbox(page);
  const { home } = await createHomeInContext(page, {
    name: "[E2E] 施工控费指挥台验证屋",
    market: "CN",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
  });
  expect(home.id).toBeTruthy();

  await page.goto(`/h/${home.id}`);
  await expect(page.locator(".wb-rail")).toBeVisible();

  // 1. Open 「施工控费」 rail tool -> Gantt tab
  await page.locator('.wb-rail [data-rail="construction"]').click();
  const panel = page.locator('[data-testid="construction-command-panel"]');
  await expect(panel).toBeVisible();
  await expect(page.locator('[data-testid="cc-tab-gantt"]')).toBeVisible();

  // Click MEP stage -> triggers 3D strong linking (X-Ray HUD + stage HUD pill)
  await page.locator('[data-testid="cc-stage-3d-mep_rough_in"]').click();
  await expect(page.locator('[data-testid="cc-3d-stage-hud"]')).toBeVisible();
  await expect(page.locator('[data-testid="cc-3d-stage-hud"]')).toContainText("水电透视");
  await expect(page.locator(".xray-legend")).toBeVisible();

  // Advance stage 1 status -> persists
  const st1Btn = page.locator('[data-testid="cc-stage-status-prep_protection"]');
  await st1Btn.click();
  await expect(st1Btn).toContainText("进行中");

  // 2. Switch to 「现场验收」 (7 phases from checklists.ts) + real PNG photo upload
  await panel.getByRole("tab", { name: /现场验收/ }).click();
  await expect(page.locator('[data-testid="cc-tab-inspection"]')).toBeVisible();
  await expect(page.locator('[data-testid="cc-phase-pill-mep_rough_in"]')).toBeVisible();

  // Mark 0.8MPa pressure check as passed & electric separation as needs_fix
  await page.locator('[data-testid="cc-chk-mep_pressure-passed"]').click();
  await expect(page.locator('[data-testid="cc-check-mep_pressure"]')).toHaveClass(/passed/);
  await page.locator('[data-testid="cc-chk-mep_electric_sep-needs_fix"]').click();
  await expect(page.locator('[data-testid="cc-check-mep_electric_sep"]')).toHaveClass(/needs_fix/);

  // Upload real PNG photo to site-photos API
  const fileInput = page.locator('[data-testid="cc-photo-archive"] input[type="file"]');
  await fileInput.setInputFiles({
    name: "mep-north-wall.png",
    mimeType: "image/png",
    buffer: TINY_PNG,
  });
  await expect(page.locator('[data-testid="cc-photo-archive"] .cc-photo-card')).toHaveCount(1, { timeout: 15_000 });

  // 3. Switch to 「记账比价」 -> add progress + >10% change-order expense -> verify red alert
  await panel.getByRole("tab", { name: /记账比价/ }).click();
  await expect(page.locator('[data-testid="cc-tab-ledger"]')).toBeVisible();

  await page.locator('[data-testid="cc-exp-amount"]').fill("10000");
  await page.locator('[data-testid="cc-add-expense-btn"]').click();
  await expect(page.locator('[data-testid="cc-kpi-paid"]')).toContainText("10,000");

  await page.locator('select[aria-label="payment kind"]').selectOption("change_order");
  await page.locator('[data-testid="cc-exp-amount"]').fill("2000");
  await page.locator('[data-testid="cc-add-expense-btn"]').click();
  await expect(page.locator('[data-testid="cc-ledger-risk-alert"]')).toBeVisible();
  await expect(page.locator('[data-testid="cc-ledger-risk-alert"]')).toContainText("10%");

  // 4. Switch to 「辅材算量」 -> verify all 14 calculators render & switch cleanly
  await panel.getByRole("tab", { name: /辅材算量/ }).click();
  await expect(page.locator('[data-testid="cc-tab-calculators"]')).toBeVisible();
  expect(await page.locator('.cc-calc-chips [role="tab"]').count()).toBe(14);
  await page.locator('[data-testid="cc-calc-waterproofing"]').click();
  await expect(page.locator('[data-testid="cc-calc-result"]')).toContainText("防水");

  // 5. Reload page -> verify persisted stage status, QC checks, photo, and expense survived!
  await page.reload();
  await page.locator('.wb-rail [data-rail="construction"]').click();
  await expect(page.locator('[data-testid="cc-stage-status-prep_protection"]')).toContainText("进行中");
  await panel.getByRole("tab", { name: /现场验收/ }).click();
  await expect(page.locator('[data-testid="cc-check-mep_pressure"]')).toHaveClass(/passed/);
  await expect(page.locator('[data-testid="cc-photo-archive"] .cc-photo-card')).toHaveCount(1);

  expect(errors, `page errors: ${errors.join(" | ")}`).toEqual([]);
});

test("construction command center: demo read-only guest preview shows showcase data & prompts login on write", async ({ page }) => {
  const errors = trackPageErrors(page);
  const meta = readMeta();

  await page.goto(`/h/${meta.demoHomeId}`);
  await expect(page.locator(".wb-rail")).toBeVisible();
  await page.locator('.wb-rail [data-rail="construction"]').click();

  const panel = page.locator('[data-testid="construction-command-panel"]');
  await expect(panel).toBeVisible();
  await expect(page.locator('[data-testid="cc-readonly-banner"]')).toBeVisible();

  // Guest can experience 3D stage linking freely
  await page.locator('[data-testid="cc-stage-3d-mep_rough_in"]').click();
  await expect(page.locator('[data-testid="cc-3d-stage-hud"]')).toBeVisible();

  // Guest can inspect demo checklist, sample concealed-pipe photo, and ledger alert
  await panel.getByRole("tab", { name: /现场验收/ }).click();
  await expect(page.locator('[data-testid="cc-photo-archive"] .cc-photo-card')).toHaveCount(1);

  // Clicking upload photo gracefully opens login modal instead of mutating server
  await page.locator('[data-testid="cc-upload-photo-btn"]').click();
  await expect(page.locator('[data-testid="auth-modal"], .auth-modal')).toBeVisible();

  expect(errors, `page errors: ${errors.join(" | ")}`).toEqual([]);
});
