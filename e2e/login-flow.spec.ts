import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test("login E2E: 2C Owner tab shows ONLY Zhihu OAuth (ZERO passwordless judge sandbox buttons/copy, ZERO password inputs), 2B Factory tab keeps password login/registration, and 2C password APIs return 403", async ({
  page,
  request,
}) => {
  const errors = trackPageErrors(page);

  // 1. 早期遗留路由默认关闭（404）
  expect((await request.get("/quote")).status()).toBe(404);
  expect((await request.get("/api/reviews")).status()).toBe(404);
  expect((await request.get("/f/legacy-token-123456")).status()).toBe(404);
  expect((await request.get("/dev/factories")).status()).toBe(404);

  // 2. 后端严格强制 2B-only 账号密码：2C 注册与非工厂账号密码登录均返回 403
  const regBlocked = await request.post("/api/auth/register", {
    data: { username: "e2e_owner_blocked", password: "Password123!" },
  });
  expect(regBlocked.status()).toBe(403);
  expect(((await regBlocked.json()) as { code?: string }).code).toBe("OWNER_PASSWORD_REGISTER_DISABLED");

  const ownerLoginBlocked = await request.post("/api/auth/login", {
    data: { username: "admin", password: "123456" },
  });
  expect(ownerLoginBlocked.status()).toBe(403);
  expect(((await ownerLoginBlocked.json()) as { code?: string }).code).toBe("OWNER_PASSWORD_LOGIN_DISABLED");

  // 3. 访问 /login 并切换简体中文
  await page.goto("/login");
  const langTrigger = page.getByTestId("lang-switch-trigger");
  await expect(langTrigger).toBeVisible();
  await langTrigger.click();
  await page.locator('[data-lang-option="zh-Hans"]').click();

  await expect(page.locator(".login-showcase")).toBeVisible();
  await expect(page.locator(".login-budget-float")).toContainText("SGD");
  await expect(page.getByTestId("login-tab-owner")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("login-tab-owner")).toContainText("业主登录");
  await expect(page.getByTestId("login-tab-factory")).toContainText("佛山合作工厂");

  // 4. 2C 业主 Tab：严格仅知乎 OAuth 登录，严禁出现任何评委免密沙盒按钮/文案、用户名/密码输入框或 admin/123456
  await expect(page.getByTestId("login-zhihu-btn")).toBeVisible();
  await expect(page.getByTestId("login-zhihu-btn")).toContainText("知乎账号一键登录");
  await expect(page.getByTestId("login-zhihu-subtitle")).toBeVisible();
  await expect(page.getByTestId("judge-session-btn")).toHaveCount(0);
  await expect(page.locator(".login-card")).not.toContainText("评委");
  await expect(page.locator(".login-card")).not.toContainText("独立沙盒");
  await expect(page.locator(".login-card")).not.toContainText("免密");
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.locator('input[name="username"]')).toHaveCount(0);
  await expect(page.locator(".login-card")).not.toContainText("123456");
  await expect(page.locator(".login-card")).not.toContainText("微信登录");
  await expect(page.locator(".login-card")).not.toContainText("邮箱验证码");
  await expect(page.locator(".login-card")).not.toContainText("Google 继续");
  await expect(page.getByTestId("switch-to-factory-link")).toBeVisible();

  // 5. 切换至 2B 佛山合作工厂 Tab：保留完整账号密码登录、新厂入驻注册与 4 角色演示快捷填入
  await page.getByTestId("login-tab-factory").click();
  await expect(page.getByTestId("login-tab-factory")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('input[name="factoryUsername"]')).toBeVisible();
  await expect(page.locator('input[name="factoryPassword"]')).toBeVisible();
  await expect(page.getByTestId("quick-fill-owner")).toBeVisible();
  await expect(page.getByTestId("quick-fill-estimator")).toBeVisible();
  await expect(page.getByTestId("quick-fill-production")).toBeVisible();
  await expect(page.getByTestId("quick-fill-factory-b")).toBeVisible();

  // 错误密码报错校验
  await page.locator('input[name="factoryUsername"]').fill("foshan_boss");
  await page.locator('input[name="factoryPassword"]').fill("wrongpass");
  await page.getByTestId("factory-login-submit").click();
  await expect(page.locator(".login-alert.error")).toBeVisible();

  // 校验新厂入驻注册子 Tab 完整存在
  await page.getByTestId("factory-subtab-register").click();
  await expect(page.locator('input[name="factoryName"]')).toBeVisible();
  await expect(page.locator('input[name="factoryRegUsername"]')).toBeVisible();
  await expect(page.locator('input[name="factoryRegPassword"]')).toBeVisible();
  await expect(page.getByTestId("factory-register-submit")).toBeVisible();

  // 6. 已登录态访问私有工作台后点击退出：立即清屏并重定向至 /login?next=...&reason=private（P0-3）
  const session = await createJudgeSession(page);
  await page.goto(`/h/${session.homeId}?plan=${session.designId}`);
  await expect(page.getByTestId("account-logout-btn")).toBeVisible();
  await page.getByTestId("account-logout-btn").click();
  await page.waitForURL(/\/login\?/, { timeout: 15_000 });
  expect(page.url()).toContain("reason=private");
  await expect(page.getByTestId("login-zhihu-btn")).toBeVisible();

  // 7. 移动端 390×844 无横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByTestId("judge-session-btn")).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(2);

  expect(errors).toEqual([]);
});
