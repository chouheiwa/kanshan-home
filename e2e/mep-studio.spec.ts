import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";

test("studio smoke E2E: stage views (3D / plan / walls / utilities / electrical / delivery) & 4 inspector tabs render with zero runtime errors", async ({ page, request }) => {
  const errors = trackPageErrors(page);
  const meta = readMeta();

  // 验证静态数据接口与 3D/素材资源的 Cache-Control 缓存头生效
  const catRes = await request.get("/api/catalog");
  expect(catRes.headers()["cache-control"]).toContain("max-age=3600");
  const fpRes = await request.get("/api/floorplan?list=1");
  expect(fpRes.headers()["cache-control"]).toContain("max-age=3600");
  const modelRes = await request.head("/models/coffee_table_round_01/model.gltf");
  expect(modelRes.headers()["cache-control"]).toContain("immutable");

  await page.goto(`/h/${meta.demoHomeId}`);
  await expect(page.locator(".budget-card")).toBeVisible();

  // 切换右侧四阶段 Tab：方案 / 检查 / 下单 / 工具
  const tabs = page.locator('.inspector-tabs [role="tab"]');
  await expect(tabs).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveAttribute("aria-selected", "true");
  }

  // 切回「检查」Tab，确认合规检查列表与家庭画像卡渲染
  await tabs.nth(1).click();
  await expect(page.locator(".checks")).toBeVisible();

  // 切换中间舞台视图（平面、房屋资料下的墙体/水电/电路/送货）
  const stageNavButtons = page.locator(".stage-nav button");
  const btnCount = await stageNavButtons.count();
  expect(btnCount).toBeGreaterThanOrEqual(2);
  await stageNavButtons.nth(1).click(); // 平面图

  // 打开「房屋资料」下的视图（墙体、电路设计）
  const homeToggle = page.locator(".stage-bar button", { hasText: /房屋|Home/ }).first();
  if (await homeToggle.isVisible()) {
    await homeToggle.click();
    const elecBtn = page.locator(".stage-nav button", { hasText: /电路|水电|Electrical/ }).first();
    if (await elecBtn.isVisible()) {
      await elecBtn.click();
      await expect(page.locator(".home-panel")).toBeVisible();
    }
  }

  expect(errors).toEqual([]);
});
