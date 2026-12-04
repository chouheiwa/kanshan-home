import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test("studio smoke E2E: Option A viewport modes, left rail tools, preferences popover & 4 inspector tabs render with zero runtime errors", async ({ page, request }) => {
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

  // Authenticate via Judge Sandbox before testing interactive 5-Jurisdiction MEP switching on editable Studio
  const judge = await createJudgeSession(page);
  await page.goto(`/h/${judge.homeId}`);
  await expect(page.locator(".budget-card")).toBeVisible();
  expect(apiHits).not.toContain("/api/catalog");
  expect(apiHits).not.toContain("/api/floorplan?list=1");

  // 切换预算避坑四阶段 Tab：方案 / 避坑审核 / 落单 / 工具
  const tabs = page.locator('.inspector-tabs [role="tab"]');
  await expect(tabs).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveAttribute("aria-selected", "true");
  }

  // 切回「避坑审核」和「落单」Tab，确认 keep-alive 生效：可见性正确且不重复拉取 /quotes
  const quotesBefore = apiHits.filter((p) => p.endsWith("/quotes")).length;
  await tabs.nth(1).click();
  await expect(page.locator('[data-tab="check"] .checks')).toBeVisible();
  await tabs.nth(2).click();
  await expect(page.locator('[data-tab="check"] .checks')).toBeHidden();
  expect(apiHits.filter((p) => p.endsWith("/quotes")).length).toBe(quotesBefore);

  // 切换顶部 5 项纯视口模式（鸟瞰 3D / 第一人称 / 2D 平面 / 720° 漫游 / 效果图）
  const vpButtons = page.locator(".wb-viewport-nav button");
  await expect(vpButtons).toHaveCount(5);
  const planBtn = page.locator('.wb-viewport-nav [data-viewport="plan"]');
  await planBtn.click(); // 2D 平面
  await expect(planBtn).toHaveAttribute("aria-pressed", "true");

  // 验证右上角 ⚙ 偏好弹窗包含 4 语言与 cm/in 单位切换，且点击工具轨自动收起弹窗
  await page.getByTestId("topbar-prefs").click();
  await expect(page.locator(".wb-prefs-pop .lang-switch")).toHaveCount(2);

  // 打开左侧工具轨「户型水电」下的墙体与水电电路
  await page.locator('.wb-rail [data-rail="home"]').click();
  await expect(page.locator(".wb-prefs-pop")).toBeHidden();
  await page.locator('.wb-drawer .ks-segmented [role="tab"]', { hasText: /水电电路|MEP Design/ }).click();
  await expect(page.locator(".elec-panel")).toBeVisible();

  // Item #60: 5-Jurisdiction Adaptive MEP Standard switcher & redline card live toggle (CN / HK / MO / SG / JP)
  await expect(page.getByTestId("mep-region-switcher")).toBeVisible();
  await expect(page.getByTestId("mep-redline-card")).toBeVisible();

  await page.getByTestId("mep-region-HK").click();
  await expect(page.getByTestId("mep-redline-card")).toContainText(/EMSD CoP|WR1/);
  await expect(page.getByTestId("mep-redline-card")).toContainText(/WSD GA 2\.0/);

  await page.getByTestId("mep-region-MO").click();
  await expect(page.getByTestId("mep-redline-card")).toContainText(/CEM/);
  await expect(page.getByTestId("mep-redline-card")).toContainText(/DSSCU/);

  await page.getByTestId("mep-region-SG").click();
  await expect(page.getByTestId("mep-redline-card")).toContainText(/SS 638/);
  await expect(page.getByTestId("mep-redline-card")).toContainText(/600×600|600x600/);

  await page.getByTestId("mep-region-JP").click();
  await expect(page.getByTestId("mep-redline-card")).toContainText(/JIS C 0303/);
  await expect(page.getByTestId("mep-redline-card")).toContainText(/さや管ヘッダー工法/);
  await expect(page.getByTestId("mep-redline-card")).toContainText(/引掛シーリング/);

  await page.getByTestId("mep-region-CN").click();
  await expect(page.getByTestId("mep-redline-card")).toContainText(/GB\/T 50786-2012/);

  expect(errors).toEqual([]);
});
