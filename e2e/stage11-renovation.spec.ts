import { expect, test, type Page } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { loginAsOwnerSandbox } from "./helpers/auth";

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const diff = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(diff, `${label}: horizontal overflow ${diff}px`).toBeLessThanOrEqual(2);
}

test("Stage 11 E2E: Estate Floorplan Library search -> RenovationPanel Red/Blue & Safety Lock + persistence -> CabinetStudio L-corner & 3D door animation -> responsive check", async ({ page }) => {
  const errors = trackPageErrors(page);
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const txt = msg.text();
      if (/WebGL|context lost|THREE\.WebGLRenderer/i.test(txt)) return;
      consoleErrors.push(txt);
    }
  });

  // ── 1. Searchable Residential Estate Floorplan Library on /homes/new (requires auth under Option A) ──
  await loginAsOwnerSandbox(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/homes/new");
  await expect(page.getByTestId("estate-floorplan-library")).toBeVisible();
  await assertNoHorizontalOverflow(page, "NewHome 1440px");

  // Search for 143m² Wide-Hall ("横厅")
  const searchInput = page.getByTestId("estate-lib-search-input");
  await searchInput.fill("143");
  const card143 = page.getByTestId("estate-card-est-cn-143-4br-wide");
  await expect(card143).toBeVisible();
  await card143.click();
  await expect(card143).toHaveAttribute("aria-pressed", "true");

  // Fill home name & submit to create the project
  await page.locator('input[placeholder]').first().fill("[E2E] Stage11 143平大横厅拆改测试");
  await page.locator('button[type="submit"], .form-actions button.primary').last().click();
  await page.waitForURL(/\/h\/[a-z0-9]+/i, { timeout: 20_000 });
  await expect(page.locator(".wb-rail")).toBeVisible();

  // ── 2. RenovationPanel inside 户型水电 -> 拆改造型 (Red/Blue Walls + Load-Bearing Safety Lock + Structure + Decor + Reload Persistence) ──
  await page.locator('.wb-rail [data-rail="home"]').click();
  await page.getByTestId("home-tab-renovation").click();
  const renoPanel = page.getByTestId("renovation-panel");
  await expect(renoPanel).toBeVisible();

  // Add a Red demolished wall & Blue new partition
  await page.getByTestId("reno-add-demolish").click();
  await page.getByTestId("reno-add-build").click();
  await expect(renoPanel.locator(".reno-item-card")).toHaveCount(2);

  // Toggle Load-Bearing Safety Lock on the first demolished wall -> Safety Lock Alert must appear!
  await renoPanel.locator('input[type="checkbox"]').first().check();
  await expect(page.getByTestId("reno-safety-lock-alert")).toBeVisible();

  // Switch to Structure sub-tab -> Auto-fill typical flues / pipe shaft / arch / wall niche
  await page.getByTestId("reno-sub-structure").click();
  await page.getByTestId("reno-auto-struct").click();
  await expect(renoPanel.locator(".reno-item-card").first()).toBeVisible();

  // Switch to Borders & Track sub-tab -> Add floor border & magnetic track
  await page.getByTestId("reno-sub-decor").click();
  await page.getByTestId("reno-add-border").click();
  await page.getByTestId("reno-add-track").click();

  // Inspect live BOM tab
  await page.getByTestId("reno-sub-bom").click();
  await expect(page.getByTestId("reno-bom-view")).toBeVisible();

  // Save & verify reload persistence
  const saveRenoBtn = page.getByTestId("reno-save-btn");
  await expect(saveRenoBtn).toBeEnabled();
  await saveRenoBtn.click();
  await expect(renoPanel.locator(".ks-status-chip")).toContainText(/已保存|Saved/, { timeout: 10_000 });

  await page.reload();
  await expect(page.locator(".wb-rail")).toBeVisible();
  await page.locator('.wb-rail [data-rail="home"]').click();
  await page.getByTestId("home-tab-renovation").click();
  await expect(page.getByTestId("renovation-panel")).toBeVisible();
  await expect(page.getByTestId("reno-safety-lock-alert")).toBeVisible();
  await expect(page.getByTestId("renovation-panel").locator(".reno-item-card")).toHaveCount(2);

  // ── 3. Advanced CabinetStudio: L-Corner Return, Beam Notch, Interior LED & 3D Door/Drawer Open Animation ──
  await page.locator('.wb-rail [data-rail="cabinets"]').click();
  const cabStudio = page.locator(".cab-studio");
  await expect(cabStudio).toBeVisible();

  await cabStudio.getByRole("button", { name: /按户型一键配柜|Auto-design for home/ }).click();
  await expect(cabStudio.locator(".cab-elev-svg")).toBeVisible();

  // Toggle L-Corner Return, Beam Notch & Interior LED
  await page.getByTestId("cab-lcorner-toggle").check();
  await page.getByTestId("cab-beam-notch-toggle").check();
  await page.getByTestId("cab-interior-led-toggle").check();
  await expect(cabStudio.locator(".cab-elev-svg")).toContainText("BEAM");
  await expect(cabStudio.locator(".cab-elev-svg")).toContainText("L +1000mm");

  // Toggle Interactive 3D Door & Drawer Open/Close Animation
  const animBtn = page.getByTestId("cab-toggle-doors-anim");
  await expect(animBtn).toHaveAttribute("aria-pressed", "false");
  await animBtn.click();
  await expect(animBtn).toHaveAttribute("aria-pressed", "true");

  // Save cabinets
  await cabStudio.getByRole("button", { name: /保存定制柜方案|Save cabinets/ }).click();
  await expect(cabStudio.locator(".ks-status-chip")).toContainText(/已保存|Saved/, { timeout: 10_000 });

  // ── 4. Zero Horizontal Overflow at 1440 / 1280 / 390 ──
  await assertNoHorizontalOverflow(page, "Studio 1440px");
  await page.setViewportSize({ width: 1280, height: 800 });
  await assertNoHorizontalOverflow(page, "Studio 1280px");
  await page.setViewportSize({ width: 390, height: 844 });
  await assertNoHorizontalOverflow(page, "Studio 390px");

  // Also check /homes/new at 390px
  await page.goto("/homes/new");
  await expect(page.getByTestId("estate-floorplan-library")).toBeVisible();
  await assertNoHorizontalOverflow(page, "NewHome 390px");

  expect(errors, `Page errors: ${errors.join("; ")}`).toEqual([]);
  expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
});
