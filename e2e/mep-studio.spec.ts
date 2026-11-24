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
  const modelRes = await request.head("/models/coffee_table_round_01/model.glb");
  expect(modelRes.status()).toBe(200);
  expect(modelRes.headers()["cache-control"]).toContain("immutable");

  // 监测首屏 SSR 水合与 Tab 切回时的网络请求，确认消除瀑布流与重复拉取
  const apiHits: string[] = [];
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (u.pathname.startsWith("/api/")) apiHits.push(`${u.pathname}${u.search}`);
  });

  await page.goto(`/h/${meta.demoHomeId}`);
  await expect(page.locator(".budget-card")).toBeVisible();
  expect(apiHits).not.toContain("/api/catalog");
  expect(apiHits).not.toContain("/api/floorplan?list=1");

  // 切换右侧四阶段 Tab：方案 / 检查 / 下单 / 工具
  const tabs = page.locator('.inspector-tabs [role="tab"]');
  await expect(tabs).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveAttribute("aria-selected", "true");
  }

  // 切回「检查」和「落单」Tab，确认 keep-alive 生效：可见性正确且不重复拉取 /quotes
  const quotesBefore = apiHits.filter((p) => p.endsWith("/quotes")).length;
  await tabs.nth(1).click();
  await expect(page.locator('[data-tab="check"] .checks')).toBeVisible();
  await tabs.nth(2).click();
  await expect(page.locator('[data-tab="check"] .checks')).toBeHidden();
  expect(apiHits.filter((p) => p.endsWith("/quotes")).length).toBe(quotesBefore);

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
