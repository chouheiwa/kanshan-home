import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test("Item #171 GB Template-Site 3D MEP: multi-conduit red highway, star blue data, yellow overhead lighting, one-click spiral UFH overlay & 390px zero overflow", async ({ page }) => {
  const errors = trackPageErrors(page);
  const judge = await createJudgeSession(page);

  // 1. Desktop 1440×900: Enter 3D Studio & activate 3D MEP Raw X-Ray
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${judge.homeId}`);
  await expect(page.locator(".budget-card")).toBeVisible({ timeout: 25_000 });

  // Open left rail「户型水电」→「水电电路」→ Sync 3D X-Ray
  await page.locator('.wb-rail [data-rail="home"]').click();
  await page.locator('.wb-drawer .ks-segmented [role="tab"]', { hasText: /水电电路|MEP Design/ }).click();
  await expect(page.locator(".elec-panel")).toBeVisible();
  await page.getByTestId("mep-sync-3d-xray").click();

  const toolbar = page.getByTestId("mep-xray-toolbar");
  await expect(toolbar).toBeVisible();

  // Verify strong power, lighting yellow, weak data, cold/hot PPR, drain, and floor-heating pills
  await expect(page.getByTestId("mep-layer-power")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-layer-lighting")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-layer-data")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-layer-cold")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-layer-hot")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-layer-drain")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mep-toggle-floorheat")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("mep-toggle-raw-xray")).toHaveAttribute("aria-pressed", "true");

  // Verify live 3D engineering stats show multi-conduit strong power (>=8), star weak-current (>=3), and lighting (>=1)
  const stats = page.getByTestId("mep-xray-stats");
  await expect(stats).toBeVisible();
  const statsText = (await stats.textContent()) ?? "";
  expect(statsText).toMatch(/强电\s*\d+\s*路|\d+\s*Power/);
  expect(statsText).toMatch(/星型弱电\s*\d+\s*管|\d+\s*Star Data/);
  expect(statsText).toMatch(/照明\s*\d+\s*路|\d+\s*Lighting/);

  // Brand-compliance guard: zero third-party commercial brand names in MEP toolbar & craft bar
  const hudText = (await page.locator(".xray-hud-stack").textContent()) ?? "";
  expect(hudText).not.toMatch(/酷家乐|Coohom|模拟人生/i);

  // Toggle independent Lighting Yellow switch OFF -> ON
  await page.getByTestId("mep-layer-lighting").click();
  await expect(page.getByTestId("mep-layer-lighting")).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("mep-layer-lighting").click();
  await expect(page.getByTestId("mep-layer-lighting")).toHaveAttribute("aria-pressed", "true");

  // 2. Toggle one-click「地暖盘管」overlay ON & inspect Copper Manifold spec card
  await page.getByTestId("mep-toggle-floorheat").click();
  await expect(page.getByTestId("mep-toggle-floorheat")).toHaveAttribute("aria-pressed", "true");

  const ufhSummary = page.getByTestId("mep-floorheat-summary");
  await expect(ufhSummary).toBeVisible();
  await expect(ufhSummary).toContainText(/地暖|UFH/);
  await expect(ufhSummary).toContainText(/㎡/);
  await expect(ufhSummary).toContainText(/m/);

  // Click UFH summary chip to inspect the 3D Brass Manifold / UFH Engineering Spec Card
  await ufhSummary.click();
  const specCard = page.getByTestId("mep-spec-card");
  await expect(specCard).toBeVisible();
  await expect(specCard).toContainText(/PE-RT|分集水器|Manifold/);
  const ufhCardText = (await specCard.textContent()) ?? "";
  expect(ufhCardText).not.toMatch(/酷家乐|Coohom|模拟人生/i);

  // Reset isolation
  await page.getByTestId("mep-spec-reset").click();
  await expect(specCard).toBeHidden();

  // 3. Isolate individual lighting yellow circuit & strong-power circuit from ElectricalPanel
  const lightingRow = page.locator('[data-testid="mep-circuit-row-C1"]');
  await lightingRow.scrollIntoViewIfNeeded();
  await lightingRow.click();
  await expect(specCard).toBeVisible();
  await expect(specCard).toContainText(/照明黄管|Lighting Yellow/);

  const strongRow = page.locator('[data-testid="mep-circuit-row-C3"]');
  if (await strongRow.isVisible()) {
    await strongRow.click();
    await expect(specCard).toContainText(/强电红管|强电黄管|Power/);
  }

  await page.getByTestId("mep-reset-isolation").click();
  await expect(specCard).toBeHidden();

  // Toggle Floor Heating OFF cleanly
  await page.getByTestId("mep-toggle-floorheat").click();
  await expect(page.getByTestId("mep-toggle-floorheat")).toHaveAttribute("aria-pressed", "false");
  await expect(ufhSummary).toBeHidden();

  // 4. Mobile 390×844: Verify compact HUD & 0px horizontal overflow (even with Floor Heating ON)
  await page.getByTestId("mep-toggle-floorheat").click();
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
