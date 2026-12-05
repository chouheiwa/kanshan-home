import sharp from "sharp";
import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { loginAsOwnerSandbox } from "./helpers/auth";

const FLOORPLAN_SVG = Buffer.from(
  '<svg width="410" height="220" xmlns="http://www.w3.org/2000/svg">' +
    '<rect width="410" height="220" fill="white"/>' +
    '<path d="M12 12 H398 V208 H12 Z M205 12 V85 M205 124 V208" stroke="black" stroke-width="12" fill="none"/>' +
  "</svg>",
);

async function makeRealJpegFloorplan(): Promise<Buffer> {
  const buf = await sharp(FLOORPLAN_SVG).jpeg({ quality: 88 }).toBuffer();
  expect(buf[0]).toBe(0xff);
  expect(buf[1]).toBe(0xd8);
  expect(buf[2]).toBe(0xff);
  return buf;
}

test("Item #155 E2E: /homes/new single-floor JPG upload, Studio replace JPG + one-click takeoff, and multi-floor Villa per-floor JPG upload", async ({ page }) => {
  const errors = trackPageErrors(page);
  const badResponses: string[] = [];
  page.on("response", (res) => {
    if (res.status() >= 400) {
      badResponses.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });

  const jpegBuffer = await makeRealJpegFloorplan();
  await loginAsOwnerSandbox(page);

  // ── 1. /homes/new single-floor real .JPG upload -> recognize -> create home -> enter Studio ──
  await page.goto("/homes/new");
  await page.getByTestId("newhome-tab-quick").click();

  const uploadBtn = page.getByTestId("newhome-upload-plan-btn");
  await expect(uploadBtn).toBeVisible();
  await expect(uploadBtn).toContainText(/JPG/);
  await uploadBtn.click();

  const dialog = page.locator("dialog.plan-dialog:not(.action-dialog)");
  await expect(dialog).toBeVisible();

  const fileInput = dialog.locator('input[name="plan"][type="file"]');
  const acceptAttr = (await fileInput.getAttribute("accept")) ?? "";
  expect(acceptAttr).toContain("image/jpeg");
  expect(acceptAttr).toContain(".jpg");
  expect(acceptAttr).toContain(".jpeg");
  expect(acceptAttr).toContain("image/png");
  expect(acceptAttr).toContain("image/webp");
  expect(acceptAttr).toContain(".pdf");
  expect(acceptAttr).toContain(".dxf");

  // Upload uppercase .JPG file
  await fileInput.setInputFiles({
    name: "LIVING_PLAN.JPG",
    mimeType: "image/jpeg",
    buffer: jpegBuffer,
  });

  // Preview image appears and decodes cleanly
  const previewImg = dialog.getByTestId("plan-upload-preview").locator("img");
  await expect(previewImg).toBeVisible();
  const previewLoaded = await previewImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);
  expect(previewLoaded).toBe(true);

  // Enter actual plan width and recognize via /api/floorplan/import
  await dialog.locator('input[name="width"]').fill("8");
  const importResPromise = page.waitForResponse(
    (r) => r.url().includes("/api/floorplan/import") && r.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: /识别图纸|Recognize drawing/ }).click();
  const importRes = await importResPromise;
  expect(importRes.status()).toBe(200);
  expect(importRes.url()).toContain("format=jpg");

  // Review screen renders recognized rooms + original drawing preview
  await expect(dialog.locator(".plan-review")).toBeVisible();
  await expect(dialog.locator(".plan-room-list label")).toHaveCount(2);
  await expect(dialog.locator("details summary", { hasText: /原始户型图|Original drawing/ })).toBeVisible();

  // Confirm scale & outlines -> use floor plan
  await dialog.locator("label", { hasText: /核对房间轮廓|checked the room outlines/ }).locator('input[type="checkbox"]').check();
  await dialog.getByRole("button", { name: /使用这个户型|Use this floor plan/ }).click();
  await expect(dialog).toBeHidden();

  // Side preview reflects the 2 imported rooms
  await expect(page.locator(".stat-tiles")).toContainText("2");

  // Submit /homes/new to create home and land in 3D Studio
  await page.locator('input[maxlength="60"]').fill("[E2E] JPG 户型验证屋");
  const createResPromise = page.waitForResponse(
    (r) => r.url().endsWith("/api/homes") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: /创建房屋|Create home/ }).click();
  const createRes = await createResPromise;
  expect(createRes.status()).toBe(200);

  await page.waitForURL(/\/h\/[^?]+\?plan=/, { timeout: 20_000 });
  await expect(page.locator(".wb-rail")).toBeVisible({ timeout: 20_000 });

  // ── 1b. 2D -> 3D Build Animation auto-triggers once, strips ?buildAnim=1, supports Skip & Replay ──
  await expect(page.getByTestId("replay-build-anim-btn")).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => new URL(page.url()).searchParams.has("buildAnim")).toBe(false);
  const hud = page.getByTestId("build-anim-hud");
  if (await hud.isVisible()) {
    const skipBtn = page.getByTestId("build-anim-skip-btn");
    if (await skipBtn.isVisible()) {
      await skipBtn.click();
      await expect(hud).toHaveAttribute("data-phase", "done");
    }
  }
  // Replay 2D->3D build animation button works cleanly on demand
  await page.getByTestId("replay-build-anim-btn").click();
  await expect(hud).toBeVisible();
  await page.getByTestId("build-anim-skip-btn").click();
  await expect(hud).toHaveAttribute("data-phase", "done");

  // ── 2. Studio Replace Floorplan modal: upload .jpeg -> Open one-click capture -> Auto-recognize page ──
  await page.locator('.wb-rail [data-rail="home"]').click();
  const studioImportBtn = page
    .locator("button", { hasText: /导入户型|上传户型|换一张户型图|Import floor plan|Upload plan|Replace floor plan/ })
    .first();
  await expect(studioImportBtn).toBeVisible();
  await studioImportBtn.click();
  await expect(dialog).toBeVisible();

  await dialog.locator('input[name="plan"][type="file"]').setInputFiles({
    name: "studio-replace.jpeg",
    mimeType: "image/jpeg",
    buffer: jpegBuffer,
  });
  await expect(dialog.getByTestId("plan-upload-preview").locator("img")).toBeVisible();

  // Enter interactive one-click room capture mode on JPEG
  await dialog.getByRole("button", { name: /打开一键识房|Open one-click capture/ }).click();
  await expect(dialog.locator(".takeoff-svg")).toBeVisible();
  const takeoffHref = await dialog.locator(".takeoff-svg image").getAttribute("href");
  expect(takeoffHref).toMatch(/^data:image\/(jpeg|png);base64,/);

  // Switch to step 3 (Click rooms) and run "Auto-recognize page" on the JPEG sheet
  await dialog.getByRole("button", { name: /3\. 单击识房|3\. Click rooms/ }).click();
  const autoRecPromise = page.waitForResponse(
    (r) => r.url().includes("/api/floorplan/import") && r.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: /自动识别整页|Auto-recognize page/ }).click();
  const autoRecRes = await autoRecPromise;
  expect(autoRecRes.status()).toBe(200);
  await expect(dialog.locator(".plan-room-list label")).toHaveCount(2);

  await dialog.getByRole("button", { name: /关闭|Close/ }).click();
  await expect(dialog).toBeHidden();

  // ── 3. /homes/new Multi-Story Villa Per-Floor JPG upload (1F + 2F) ──
  await page.goto("/homes/new");
  await page.getByTestId("btype-villa").click();
  await page.getByTestId("villa-mode-custom").click();
  await expect(page.getByTestId("per-floor-upload-panel")).toBeVisible();

  // Upload 1F JPG (note: default villa template may switch units to imperial ft -> ~26 ft ≈ 8 m)
  await page.getByTestId("floor-upload-btn-0").click();
  await expect(dialog).toBeVisible();
  await dialog.locator('input[name="plan"][type="file"]').setInputFiles({
    name: "villa-1F.jpg",
    mimeType: "image/jpeg",
    buffer: jpegBuffer,
  });
  const widthInput1 = dialog.locator('input[name="width"]');
  const isImperial1 = (await widthInput1.getAttribute("max")) === "200";
  await widthInput1.fill(isImperial1 ? "26" : "8");
  await dialog.getByRole("button", { name: /识别图纸|Recognize drawing/ }).click();
  await expect(dialog.locator(".plan-room-list label")).toHaveCount(2);
  await dialog.locator("label", { hasText: /核对房间轮廓|checked the room outlines/ }).locator('input[type="checkbox"]').check();
  await dialog.getByRole("button", { name: /使用这个户型|Use this floor plan/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("floor-editor-0")).toContainText(/已识别|Uploaded/);

  // Switch to 2F and upload 2F JPEG
  await page.getByTestId("floor-tab-1").click();
  await page.getByTestId("floor-upload-btn-1").click();
  await expect(dialog).toBeVisible();
  await dialog.locator('input[name="plan"][type="file"]').setInputFiles({
    name: "VILLA_2F.JPEG",
    mimeType: "image/jpeg",
    buffer: jpegBuffer,
  });
  const widthInput2 = dialog.locator('input[name="width"]');
  const isImperial2 = (await widthInput2.getAttribute("max")) === "200";
  await widthInput2.fill(isImperial2 ? "26" : "8");
  await dialog.getByRole("button", { name: /识别图纸|Recognize drawing/ }).click();
  await expect(dialog.locator(".plan-room-list label")).toHaveCount(2);
  await dialog.locator("label", { hasText: /核对房间轮廓|checked the room outlines/ }).locator('input[type="checkbox"]').check();
  await dialog.getByRole("button", { name: /使用这个户型|Use this floor plan/ }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("floor-editor-1")).toContainText(/已识别|Uploaded/);

  expect(badResponses, `Unexpected 4xx/5xx network responses: ${badResponses.join("; ")}`).toEqual([]);
  expect(errors, `Unexpected console/page errors: ${errors.join("; ")}`).toEqual([]);
});
