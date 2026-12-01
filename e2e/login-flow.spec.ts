import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";

test("login E2E: dual-tab owner/factory UI & judge 1-click session render, rejects wrong password, signs in with admin/123456, and logs out cleanly", async ({ page, request }) => {
  const errors = trackPageErrors(page);

  // 早期遗留 /quote、/api/reviews、/f/<token> 与 /dev/factories 默认关闭（404）
  expect((await request.get("/quote")).status()).toBe(404);
  expect((await request.get("/api/reviews")).status()).toBe(404);
  expect((await request.get("/f/legacy-token-123456")).status()).toBe(404);
  expect((await request.get("/dev/factories")).status()).toBe(404);

  await page.goto("/login");
  // 切到简体中文（默认 localStorage 可能为 en），使用紧凑单按钮语言下拉菜单
  const langTrigger = page.getByTestId("lang-switch-trigger");
  await expect(langTrigger).toBeVisible();
  await langTrigger.click();
  await page.locator('[data-lang-option="zh-Hans"]').click();

  await expect(page.locator(".login-showcase")).toBeVisible();
  await expect(page.locator(".login-budget-float")).toContainText("SGD");
  // 验证 383ce06 双角色 Tab（业主登录 / 佛山合作工厂）+ 评委一键独立体验账号 + 知乎账号登录
  await expect(page.getByTestId("login-tab-owner")).toContainText("业主登录");
  await expect(page.getByTestId("login-tab-factory")).toContainText("佛山合作工厂");
  await expect(page.locator(".login-card")).toContainText("评委一键生成独立体验账号");
  await expect(page.locator(".login-card")).toContainText("知乎账号登录");
  await expect(page.locator(".login-card")).not.toContainText("微信登录");
  await expect(page.locator(".login-card")).not.toContainText("邮箱验证码");
  await expect(page.locator(".login-card")).not.toContainText("Google 继续");

  // 错误密码报错
  await page.locator('input[name="username"]').fill("admin");
  await page.locator('input[name="password"]').fill("wrongpass");
  await page.locator('button[type="submit"]').click();
  await expect(page.locator(".login-alert.error")).toBeVisible();

  // 默认账号 admin / 123456 登录并跳转首页
  await page.locator('input[name="password"]').fill("123456");
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.locator(".auth-pill")).toContainText(/admin/i);

  // 退出登录恢复为登录按钮
  await page.locator(".auth-logout").click();
  await expect(page.getByTestId("account-login-btn")).toBeVisible();
  await expect(page.locator('a[href^="/login"]').first()).toBeVisible();

  // 移动端 390×844 无横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(2);

  expect(errors).toEqual([]);
});
