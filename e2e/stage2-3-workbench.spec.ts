import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";

test("integrated Stage 2 (3D cutaway, Heating/MEP BOM, Quote/Contract Audit) & Stage 3 (Custom Cabinet Studio + persistence) E2E", async ({ page, request }) => {
  const errors = trackPageErrors(page);

  const created = await request.post("/api/homes", {
    data: { name: "[E2E] Stage2+3 全屋集成验证屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" },
  });
  expect(created.ok()).toBeTruthy();
  const { home, design } = (await created.json()) as { home: { id: string }; design: { id: string } };
  expect(home.id).toBeTruthy();
  expect(design.id).toBeTruthy();

  await page.goto(`/h/${home.id}`);
  await expect(page.locator(".wb-rail")).toBeVisible();

  // ── 1. Stage 2: 3D Low-Wall Cutaway & MEP X-Ray toggles in floating canvas bar ──
  const cutawayBtn = page.locator(".wb-canvas-controls button", { hasText: /低墙剖视|Low-Wall/ });
  await expect(cutawayBtn).toBeVisible();
  await expect(cutawayBtn).toHaveAttribute("aria-pressed", "false");
  await cutawayBtn.click();
  await expect(page.locator(".wb-canvas-controls button", { hasText: /恢复全高墙|Full Wall/ })).toHaveAttribute("aria-pressed", "true");

  const xrayBtn = page.locator(".wb-canvas-controls button", { hasText: /水电透视|MEP X-Ray/ });
  await expect(xrayBtn).toBeVisible();
  await xrayBtn.click();
  await expect(page.locator(".xray-legend")).toBeVisible();
  await page.locator(".wb-canvas-controls button", { hasText: /退出透视|Exit X-Ray/ }).click();
  await page.locator(".wb-canvas-controls button", { hasText: /恢复全高墙|Full Wall/ }).click();

  // ── 2. Stage 2: ElectricalPanel Heating controls & MEP BOM via Left Rail -> 户型水电 -> 水电电路 ──
  await page.locator('.wb-rail [data-rail="home"]').click();
  await page.locator('.wb-drawer .ks-segmented [role="tab"]', { hasText: /水电电路|MEP Design/ }).click();
  const elecPanel = page.locator(".elec-panel");
  await expect(elecPanel).toBeVisible();

  const mepTabs = elecPanel.locator('.ks-segmented [role="tab"]');
  await expect(mepTabs).toHaveCount(4);

  // Open Heating & MEP BOM sub-tab
  const heatingTab = mepTabs.filter({ hasText: /地暖与水电BOM|Heating & BOM/ });
  await heatingTab.click();
  await expect(heatingTab).toHaveAttribute("aria-selected", "true");

  const heatingCard = elecPanel.locator(".elec-card", { hasText: /地暖盘管排布|Underfloor Heating/ });
  const heatingCheckbox = heatingCard.locator("label", { hasText: /开启地暖排布|Enable underfloor heating/ }).locator('input[type="checkbox"]');
  await expect(heatingCheckbox).toBeVisible();
  await heatingCheckbox.check();
  await expect(heatingCard.locator(".elec-form select").first()).toBeVisible({ timeout: 10_000 });
  await expect(heatingCard.locator("table.elec-table tbody tr").first()).toBeVisible();
  expect(await heatingCard.locator("table.elec-table tbody tr").count()).toBeGreaterThanOrEqual(4);

  // Check Unified Priced MEP BOM CSV export
  const mepCsvDownloadPromise = page.waitForEvent("download");
  await elecPanel.getByRole("button", { name: /导出 CSV 清单|Download CSV/ }).click();
  const mepCsvDownload = await mepCsvDownloadPromise;
  expect(mepCsvDownload.suggestedFilename()).toMatch(/^mep-bom-.*\.csv$/);
  const mepCsvPath = await mepCsvDownload.path();
  expect(mepCsvPath).toBeTruthy();
  const mepCsvText = fs.readFileSync(mepCsvPath!, "utf8");
  expect(mepCsvText).toContain("Trade,Code,Item");
  expect(mepCsvText).toContain("TOTAL,");

  // ── 2b. Unified RenoQuoteCard (Full-Trade Quote + Contract Risk Audit) inside 预算避坑 -> 避坑审核 ──
  await page.locator('.wb-rail [data-rail="budget"]').click();
  await page.locator('.inspector-tabs [role="tab"]', { hasText: /避坑|Audit/ }).click();
  const renoCard = page.locator(".reno-card");
  await expect(renoCard).toBeVisible();

  await renoCard.getByRole("button", { name: /全工种避坑示例|Full-trade sample/ }).click();
  await renoCard.getByRole("button", { name: /^核对$|^Check$/ }).click();
  await expect(renoCard.locator(".reno-result").first()).toBeVisible({ timeout: 10_000 });
  await expect(renoCard.locator(".reno-result .elec-issues li").first()).toBeVisible();

  await renoCard.locator('.ks-segmented [role="tab"]', { hasText: /合同避坑审核|Contract risk audit/ }).click();
  await renoCard.getByRole("button", { name: /用高风险合同示例试试|Try risky contract sample/ }).click();
  const contractResult = renoCard.locator(".reno-result");
  await expect(contractResult).toBeVisible();
  await expect(contractResult).toContainText("/100");
  expect(await contractResult.locator(".elec-issues li").count()).toBeGreaterThanOrEqual(5);

  // ── 3. Stage 3: Custom Cabinet Studio via Left Rail -> 定制柜 ──
  await page.locator('.wb-rail [data-rail="cabinets"]').click();
  const cabStudio = page.locator(".cab-studio");
  await expect(cabStudio).toBeVisible();

  await cabStudio.getByRole("button", { name: /按户型一键配柜|Auto-design for home/ }).click();
  const cabPills = cabStudio.locator(".cab-toolbar .cab-pills button");
  const initialCount = await cabPills.count();
  expect(initialCount).toBeGreaterThanOrEqual(3);
  await expect(cabStudio.locator(".cab-elev-svg")).toBeVisible();

  await cabStudio.locator(".cab-preset-select").selectOption("entryway_shoe_1400");
  await expect(cabPills).toHaveCount(initialCount + 1);

  await cabStudio.getByRole("button", { name: /关闭门板外观|Closed doors/ }).click();
  await expect(cabStudio.getByRole("button", { name: /透视内部格局|Show interior/ })).toBeVisible();

  // Tab 2: Cost & anti-pitfall via unified .ks-segmented
  const costTab = cabStudio.locator('.ks-segmented [role="tab"]', { hasText: /透明核价|Pricing|Cost/ });
  await costTab.click();
  await expect(costTab).toHaveAttribute("aria-selected", "true");
  const priceCards = cabStudio.locator(".cab-compare-grid .cab-price-card");
  await expect(priceCards).toHaveCount(3);
  await expect(priceCards.nth(0)).toContainText("¥");
  await expect(priceCards.nth(1)).toContainText("×");
  await expect(priceCards.nth(2)).toContainText("%");
  expect(await cabStudio.locator(".cab-table tbody tr").count()).toBeGreaterThanOrEqual(2);

  // Tab 3: 2D Sheet Cutlist & DXF/CSV/glTF exports
  const cutlistTab = cabStudio.locator('.ks-segmented [role="tab"]', { hasText: /板材排料|Cutlist|Sheet cutlist/ });
  await cutlistTab.click();
  await expect(cutlistTab).toHaveAttribute("aria-selected", "true");
  await expect(cabStudio.locator(".tiling-kpis .tiling-kpi")).toHaveCount(4);
  await expect(cabStudio.locator(".cab-sheet-svg")).toBeVisible();

  const dxfDlPromise = page.waitForEvent("download");
  await cabStudio.getByRole("button", { name: /下载工厂 DXF 排料图|Download DXF cutlist/ }).click();
  const dxfDl = await dxfDlPromise;
  expect(dxfDl.suggestedFilename()).toMatch(/\.dxf$/);
  const dxfContent = fs.readFileSync((await dxfDl.path())!, "utf8");
  expect(dxfContent).toContain("SECTION");
  expect(dxfContent).toContain("EOF");

  const csvDlPromise = page.waitForEvent("download");
  await cabStudio.getByRole("button", { name: /下载 CSV 板件\/五金表|Download CSV BOM/ }).click();
  const csvDl = await csvDlPromise;
  expect(csvDl.suggestedFilename()).toMatch(/\.csv$/);
  const csvContent = fs.readFileSync((await csvDl.path())!, "utf8");
  expect(csvContent).toContain("# SECTION: PANEL CUTLIST");

  const gltfDlPromise = page.waitForEvent("download");
  await cabStudio.getByRole("button", { name: /下载 3D glTF 模型|Download 3D glTF/ }).click();
  const gltfDl = await gltfDlPromise;
  expect(gltfDl.suggestedFilename()).toMatch(/\.gltf$/);
  const gltfJson = JSON.parse(fs.readFileSync((await gltfDl.path())!, "utf8")) as { asset?: { version?: string } };
  expect(gltfJson.asset?.version).toBe("2.0");

  // Save cabinets and verify persistence across full page reload
  await cabStudio.getByRole("button", { name: /保存定制柜方案|Save cabinets/ }).click();
  await expect(cabStudio.locator('.ks-status-chip[role="status"]', { hasText: /已保存|Saved/ })).toBeVisible({ timeout: 10_000 });

  const designRes = await request.get(`/api/designs/${design.id}`);
  expect(designRes.ok()).toBeTruthy();
  const designJson = (await designRes.json()) as {
    design: { cabinets?: { items: unknown[] }; electric?: { heating?: { enabled?: boolean } } };
    budget: { lines: { itemId: string }[] };
  };
  expect(designJson.design.cabinets?.items.length).toBe(initialCount + 1);
  expect(designJson.design.electric?.heating?.enabled).toBe(true);
  expect(designJson.budget.lines.some((l) => l.itemId.startsWith("CAB-CUSTOM-"))).toBe(true);

  await page.reload();
  await expect(page.locator(".wb-rail")).toBeVisible();
  await page.locator('.wb-rail [data-rail="cabinets"]').click();
  await expect(page.locator(".cab-studio .cab-toolbar .cab-pills button")).toHaveCount(initialCount + 1);

  expect(errors).toEqual([]);
});
