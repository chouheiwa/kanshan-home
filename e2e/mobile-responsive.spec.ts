import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";

test("mobile E2E (390x844): factory reply, desk & Option A Studio fit viewport cleanly without horizontal overflow", async ({ page }) => {
  const errors = trackPageErrors(page);
  const meta = readMeta();

  // 1. 手机微信端打开在线回价页（未回价单）：无横向滚动条、表格切为逐品卡片、可一键填入目标价
  await page.goto(meta.openReplyPath);
  await expect(page.locator(".factory-form")).toBeVisible();
  const replyOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(replyOverflow).toBeLessThanOrEqual(2);

  await page.getByRole("button", { name: /按参考价填入|Fill Reference Prices/ }).click();
  const firstInput = page.locator(".factory-table tbody tr").first().locator('input[type="number"]').first();
  expect(Number(await firstInput.inputValue())).toBeGreaterThan(0);

  // 2. 手机端打开认证版工厂工作台：无横向溢出、标题与筛选可见
  await page.goto(meta.factoryPortalPath);
  await page.getByTestId("gate-demo-owner").click();
  await expect(page.getByTestId("factory-portal-name")).toContainText("佛山南海·木语整屋定制厂", { timeout: 15_000 });
  const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(deskOverflow).toBeLessThanOrEqual(2);

  // 3. 手机端打开 Option A 示范房屋工作台：顶栏 <= 56px 单行、底部导航可见、整页零横向溢出
  await page.goto(`/h/${meta.demoHomeId}`);
  await expect(page.locator(".wb-topbar")).toBeVisible();
  await expect(page.locator(".wb-mobile-bar")).toBeVisible();
  const topBox = await page.locator(".wb-topbar").boundingBox();
  expect(topBox).toBeTruthy();
  expect(topBox!.height).toBeLessThanOrEqual(56);
  const studioOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(studioOverflow).toBeLessThanOrEqual(2);

  expect(errors).toEqual([]);
});
