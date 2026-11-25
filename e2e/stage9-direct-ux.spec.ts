import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";

// Minimal valid 1×1 PNG for showroom texture cropper E2E verification
const TINY_PNG_BUFFER = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGNg+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("Stage 9 E2E: Global Undo/Redo (button + keyboard), Canvas Direct Manipulation Context Bar, Custom Texture Cropper & Responsive Layout", async ({ page, request }) => {
  const errors = trackPageErrors(page);

  // Create a clean editable test home & place a sofa so direct manipulation & undo/redo have concrete state
  const created = await request.post("/api/homes", {
    data: { name: "[E2E] Stage 9 Direct UX Studio", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" },
  });
  expect(created.ok()).toBeTruthy();
  const { home, design } = (await created.json()) as { home: { id: string }; design: { id: string } };

  const placed = await request.post(`/api/designs/${design.id}/place`, {
    data: { itemId: "SOF-JP-3" },
  });
  expect(placed.ok()).toBeTruthy();
  const placedJson = (await placed.json()) as { design: { placements: { uid: string; rot: number }[] } };
  const sofaUid = placedJson.design.placements[0].uid;

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/h/${home.id}`);
  await expect(page.locator(".wb-rail")).toBeVisible();

  // 1. Verify Undo/Redo buttons exist and start disabled with 0 steps
  const undoBtn = page.getByTestId("undo-btn");
  const redoBtn = page.getByTestId("redo-btn");
  await expect(undoBtn).toBeVisible();
  await expect(redoBtn).toBeVisible();
  await expect(undoBtn).toBeDisabled();
  await expect(redoBtn).toBeDisabled();

  // 2. Select furniture item -> verify floating Coohom-style CanvasContextBar appears ("点谁改谁")
  await page.locator(`[data-placement-uid="${sofaUid}"]`).first().click();
  const ctxBar = page.getByTestId("canvas-context-bar");
  await expect(ctxBar).toBeVisible();
  await expect(ctxBar).toHaveAttribute("data-selection-kind", "furniture");
  await expect(page.getByTestId("ctx-rotate")).toBeVisible();
  await expect(page.getByTestId("ctx-duplicate")).toBeVisible();
  await expect(page.getByTestId("ctx-swap")).toBeVisible();
  await expect(page.getByTestId("ctx-delete")).toBeVisible();

  // Rotate 90° from the Context Bar -> verify rotation updates & Undo count increments to 1
  const beforeMeta = await ctxBar.locator(".ctx-bar-meta").innerText();
  await page.getByTestId("ctx-rotate").click();
  await expect(undoBtn).toBeEnabled({ timeout: 10_000 });
  await expect(undoBtn).toContainText("1");
  await expect(ctxBar.locator(".ctx-bar-meta")).not.toHaveText(beforeMeta);

  // Test Undo via button -> rotation restores & Redo becomes enabled with count 1
  await undoBtn.click();
  await expect(redoBtn).toBeEnabled({ timeout: 10_000 });
  await expect(redoBtn).toContainText("1");
  await expect(ctxBar.locator(".ctx-bar-meta")).toHaveText(beforeMeta);

  // Test Redo via keyboard shortcut (Control+Shift+Z) -> re-applies rotation cleanly
  await page.keyboard.press("Control+Shift+z");
  await expect(undoBtn).toBeEnabled({ timeout: 10_000 });
  await expect(ctxBar.locator(".ctx-bar-meta")).not.toHaveText(beforeMeta);

  // Test Undo via keyboard shortcut (Control+Z) -> rolls back again
  await page.keyboard.press("Control+z");
  await expect(redoBtn).toBeEnabled({ timeout: 10_000 });
  await expect(ctxBar.locator(".ctx-bar-meta")).toHaveText(beforeMeta);

  // Close context bar cleanly
  await page.getByTestId("ctx-close").click();
  await expect(ctxBar).toBeHidden();

  // 3. Open Custom Showroom Texture Cropper & .glb Upload Modal
  await page.getByTestId("open-asset-upload-btn").click();
  const modal = page.getByTestId("asset-upload-modal");
  await expect(modal).toBeVisible();
  await expect(page.getByTestId("asset-tab-texture")).toHaveAttribute("aria-selected", "true");

  // Upload a valid PNG image -> interactive crop canvas & live 3x3 tiled preview canvas must appear
  await page.getByTestId("texture-file-input").setInputFiles({
    name: "showroom-travertine.png",
    mimeType: "image/png",
    buffer: TINY_PNG_BUFFER,
  });
  await expect(page.getByTestId("texture-crop-canvas")).toBeVisible();
  await expect(page.getByTestId("texture-preview-canvas")).toBeVisible();
  await page.getByTestId("texture-width-mm").fill("800");
  await page.getByTestId("texture-height-mm").fill("800");

  // Submit texture upload & apply to 3D
  await page.getByTestId("texture-upload-submit").click();
  await expect(modal).toBeHidden({ timeout: 10_000 });

  // Reopen modal to verify uploaded texture persists in asset library + test GLB header rejection on invalid file
  await page.getByTestId("open-asset-upload-btn").click();
  await expect(modal).toBeVisible();
  await expect(modal.locator(".asset-lib-list li")).toHaveCount(1);

  await page.getByTestId("asset-tab-glb").click();
  await page.getByTestId("glb-file-input").setInputFiles({
    name: "fake.glb",
    mimeType: "model/gltf-binary",
    buffer: Buffer.from("not-a-valid-glb-file-at-all"),
  });
  await expect(page.getByTestId("asset-modal-error")).toContainText(/0x46546C67|Invalid \.glb/i);
  await page.getByTestId("asset-modal-close").click();
  await expect(modal).toBeHidden();

  // 4. Verify zero horizontal overflow across 1440 / 1280 / 390 viewports
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(2);
  }

  expect(errors).toEqual([]);
});
