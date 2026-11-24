import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";

test("integrated Stage 1 (2D/PDF/DXF) & Native Tiling E2E: TilingPanel optimize/save -> PlanTools 2D/PDF -> ExportView DXF/PDF/Tiling BOM", async ({ page, request }) => {
  const errors = trackPageErrors(page);

  // Create a clean test home on sg-hdb-4rm so tiling saves & ExportView checks stay isolated
  const created = await request.post("/api/homes", {
    data: { name: "[E2E] Stage1 + Tiling 集成验证屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" },
  });
  expect(created.ok()).toBeTruthy();
  const { home, design } = (await created.json()) as { home: { id: string }; design: { id: string } };
  expect(home.id).toBeTruthy();
  expect(design.id).toBeTruthy();

  await page.goto(`/h/${home.id}`);
  await expect(page.locator(".stage-nav")).toBeVisible();

  // 1. Open TilingPanel from stage nav
  const tilingNavBtn = page.locator(".stage-nav button", { hasText: /铺砖算料|Tiling/ }).first();
  await expect(tilingNavBtn).toBeVisible();
  await tilingNavBtn.click();
  const panel = page.locator(".tiling-panel");
  await expect(panel).toBeVisible();
  await expect(panel.locator(".tiling-room-pills button").first()).toBeVisible();

  // Configure room pattern & run deterministic origin optimizer
  const patternSelect = panel.locator(".elec-form label", { hasText: /铺法|Pattern/ }).locator("select");
  await patternSelect.selectOption("brick");

  await panel.getByRole("button", { name: /一键优排省砖|Optimize origin/ }).click();
  await expect(panel.locator(".tiling-actions .chip.ok")).toContainText(/窄条砖|Slivers/);

  // Check Wall & drill holes sub-tab
  const wallTab = panel.locator('.mep-tabs [role="tab"]', { hasText: /墙面贴砖|Wall/ });
  await wallTab.click();
  await expect(wallTab).toHaveAttribute("aria-selected", "true");
  await expect(panel.locator(".tiling-wall-controls")).toBeVisible();

  // Check Material BOM sub-tab
  const bomTab = panel.locator('.mep-tabs [role="tab"]', { hasText: /算料清单|Material BOM/ });
  await bomTab.click();
  await expect(bomTab).toHaveAttribute("aria-selected", "true");
  await expect(panel.locator(".tiling-kpis .tiling-kpi")).toHaveCount(6);
  const bomRows = panel.locator(".elec-table tbody tr");
  expect(await bomRows.count()).toBeGreaterThanOrEqual(2);

  // Save tiling plan to Design.tiling
  const saveBtn = panel.getByRole("button", { name: /保存铺贴方案|Save tiling/ });
  await saveBtn.click();
  await expect(panel.locator('.tiling-actions [role="status"]', { hasText: /已保存|Saved/ })).toBeVisible({ timeout: 10_000 });

  // 2. Open PlanTools 2D wall/dimension controls in Home -> Walls view
  const homeToggle = page.locator("button", { hasText: /房屋信息|房屋资料|Home/ }).first();
  if (await homeToggle.isVisible()) {
    await homeToggle.click();
  }
  const wallsBtn = page.locator(".stage-nav button", { hasText: /墙体|Walls/ }).first();
  await expect(wallsBtn).toBeVisible();
  await wallsBtn.click();

  // Dimension chains render by default on WallReview
  await expect(page.locator(".plan-dim-chain").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /导出 DXF|Export DXF/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /导出标注 PDF|Export Annotated PDF/ })).toBeVisible();

  // Toggle 2D wall & dimension editor view
  const edit2dCheckbox = page.locator("label", { hasText: /2D 墙体与尺寸编辑|2D wall & dimension editor/ }).locator("input[type='checkbox']");
  await edit2dCheckbox.check();
  await expect(page.locator(".plan2d-editor")).toBeVisible();

  // Open Floor Plan Import modal and confirm PDF / PNG / DXF / DWG input is active
  const importBtn = page.locator("button", { hasText: /导入户型|上传户型|Import floor plan|Upload plan/ }).first();
  if (await importBtn.isVisible()) {
    await importBtn.click();
    const dialog = page.locator("dialog.plan-dialog");
    await expect(dialog).toBeVisible();
    const acceptAttr = await dialog.locator('input[type="file"]').getAttribute("accept");
    expect(acceptAttr).toContain(".pdf");
    await dialog.getByRole("button", { name: /关闭|Close/ }).click();
    await expect(dialog).toBeHidden();
  }

  // 3. Visit ExportView (/d/[id]) and verify Tiling BOM + DXF & Annotated PDF exports
  await page.goto(`/d/${design.id}`);
  const exportBom = page.getByTestId("export-tiling-bom");
  await expect(exportBom).toBeVisible();
  await expect(exportBom).toContainText(/CT1|WD1/);
  await expect(exportBom).toContainText(/踢脚线|Skirting/);
  await expect(exportBom).toContainText(/过门石|Thresholds/);
  await expect(exportBom).toContainText(/美缝|Grout/);

  // Verify English i18n switch on ExportView keeps Tiling BOM rendered cleanly
  await page.goto(`/d/${design.id}?lang=en`);
  await expect(page.getByTestId("export-tiling-bom")).toContainText("Tiling & material BOM");
  await expect(page.getByTestId("export-tiling-bom")).toContainText("Skirting");

  // Trigger pure client-side DXF export and verify valid DXF output
  const dxfDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export DXF" }).click();
  const dxfDownload = await dxfDownloadPromise;
  expect(dxfDownload.suggestedFilename()).toMatch(/\.dxf$/);
  const dxfPath = await dxfDownload.path();
  expect(dxfPath).toBeTruthy();
  const dxfText = fs.readFileSync(dxfPath!, "utf8");
  expect(dxfText).toContain("SECTION");
  expect(dxfText).toContain("EOF");

  // Trigger pure client-side Annotated PDF export and verify valid PDF bytes
  const pdfDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export Annotated PDF" }).click();
  const pdfDownload = await pdfDownloadPromise;
  expect(pdfDownload.suggestedFilename()).toMatch(/-annotated\.pdf$/);
  const pdfPath = await pdfDownload.path();
  expect(pdfPath).toBeTruthy();
  const pdfHead = fs.readFileSync(pdfPath!).subarray(0, 5).toString("ascii");
  expect(pdfHead).toBe("%PDF-");

  expect(errors).toEqual([]);
});
