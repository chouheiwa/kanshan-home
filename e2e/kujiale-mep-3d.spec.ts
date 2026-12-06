import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test("Item #166 Kujiale 3D BIM MEP: raw X-Ray default ON, red/yellow toggle, height ruler, single-circuit isolation spec card & 390px mobile zero overflow", async ({ page }) => {
  const errors = trackPageErrors(page);
  const judge = await createJudgeSession(page);

  // 1. Desktop 1440×900: Enter Studio and activate 3D MEP X-Ray
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${judge.homeId}`);
  await expect(page.locator(".budget-card")).toBeVisible({ timeout: 25_000 });

  // Open left rail「户型水电」→「水电电路」
  await page.locator('.wb-rail [data-rail="home"]').click();
  await page.locator('.wb-drawer .ks-segmented [role="tab"]', { hasText: /水电电路|MEP Design/ }).click();
  await expect(page.locator(".elec-panel")).toBeVisible();

  // Turn on 3D MEP X-Ray
  await page.getByTestId("mep-sync-3d-xray").click();
  const toolbar = page.getByTestId("mep-xray-toolbar");
  await expect(toolbar).toBeVisible();

  // Verify Kujiale layer pills & default ON「毛坯 X 光」mode
  await expect(page.getByTestId("mep-layer-power")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-layer-data")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-layer-cold")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-layer-hot")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-layer-drain")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-toggle-raw-xray")).toHaveAttribute("aria-pressed", "true");

  // Toggle Red / Yellow strong power conduit style
  const powerBtn = page.getByTestId("mep-layer-power");
  await expect(powerBtn).toContainText(/强电红管|Power Red/);
  await page.getByTestId("mep-power-style-toggle").click();
  await expect(powerBtn).toContainText(/强电黄管|Power Yellow/);
  await page.getByTestId("mep-power-style-toggle").click();
  await expect(powerBtn).toContainText(/强电红管|Power Red/);

  // Toggle「毛坯 X 光」OFF -> ON (0-delay restoration & re-entry)
  await page.getByTestId("mep-toggle-raw-xray").click();
  await expect(page.getByTestId("mep-toggle-raw-xray")).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("mep-toggle-raw-xray").click();
  await expect(page.getByTestId("mep-toggle-raw-xray")).toHaveAttribute("aria-pressed", "true");

  // Toggle「高度标尺」ON
  await page.getByTestId("mep-toggle-height-ruler").click();
  await expect(page.getByTestId("mep-toggle-height-ruler")).toHaveAttribute("aria-pressed", "true");

  // Click a circuit row in the ElectricalPanel to isolate it & inspect the 3D Engineering Spec Card
  const firstCircuitRow = page.locator('[data-testid^="mep-circuit-row-"]').first();
  await firstCircuitRow.scrollIntoViewIfNeeded();
  await firstCircuitRow.click();

  const specCard = page.getByTestId("mep-spec-card");
  await expect(specCard).toBeVisible();
  await expect(specCard).toContainText(/Ø20mm|BV/);
  await expect(page.getByTestId("mep-spec-reset")).toBeVisible();
  await expect(page.getByTestId("mep-reset-isolation")).toBeVisible();

  // Direct jump「调高度 / 编辑点位」if visible
  const editPointBtn = page.getByTestId("mep-spec-edit-point");
  if (await editPointBtn.isVisible()) {
    await editPointBtn.click();
    await expect(page.locator(".elec-panel")).toBeVisible();
  }

  // Reset isolation
  await page.getByTestId("mep-spec-reset").click();
  await expect(specCard).toBeHidden();

  // 2. Mobile 390×844: Verify compact scrollable toolbar & 0px horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await expect(toolbar).toBeVisible();
  const overflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  expect(overflow.scrollW).toBeLessThanOrEqual(overflow.innerW + 1);

  expect(errors).toEqual([]);
});
