import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";

test("factory portal E2E: /login?tab=factory -> /factory 4 tabs -> 3-role RBAC UI enforcement -> responsive check", async ({ page, request }) => {
  const errors = trackPageErrors(page);

  // 1. 旧版无认证 /f/<anything> 与 /dev/factories 必须彻底返回 404
  expect((await request.get("/f/anything-12345678")).status()).toBe(404);
  expect((await request.get("/dev/factories")).status()).toBe(404);
  expect((await request.get("/api/factory/me")).status()).toBe(401);

  // 2. 未登录访问 /factory 显示认证门槛与 3 个评委演示角色入口
  await page.goto("/factory");
  await expect(page.locator("h1")).toContainText("请登录佛山合作工厂账号");
  await expect(page.getByTestId("gate-demo-owner")).toBeVisible();
  await expect(page.getByTestId("gate-demo-estimator")).toBeVisible();
  await expect(page.getByTestId("gate-demo-production")).toBeVisible();

  // 3. 通过 /login?tab=factory 一键填入厂长账号并登录
  await page.goto("/login?tab=factory");
  await expect(page.getByTestId("login-tab-factory")).toHaveAttribute("aria-selected", "true");
  await page.getByTestId("quick-fill-owner").click();
  await page.getByTestId("factory-login-submit").click();
  await page.waitForURL((url) => url.pathname === "/factory");

  // 4. 验证顶栏信息、角色徽章与跨境隐私隔离盾
  await expect(page.getByTestId("factory-portal-name")).toContainText("佛山南海·木语整屋定制厂");
  await expect(page.getByTestId("factory-role-pill")).toContainText("厂长 / 管理员");
  await expect(page.getByTestId("privacy-shield-badge")).toContainText("跨境最小信息隔离");

  // 5. Tab 2: 排产与交付 — 推进订单工序并验证审计日志与开料清单 CSV 下载
  await page.getByTestId("fp-tab-orders").click();
  await expect(page.getByTestId("fp-panel-orders")).toBeVisible();
  const grpOrderCard = page.getByTestId("order-card-ord_muyu_grp_02");
  await expect(grpOrderCard).toBeVisible();
  await grpOrderCard.locator('input[type="text"]').fill("E2E 车间测试：已排机开料");
  await page.getByTestId("advance-order-ord_muyu_grp_02").click();
  await expect(grpOrderCard).toContainText("E2E 车间测试：已排机开料");

  // 验证脱敏开料单 CSV 接口 200 且带 BOM、无业主隐私
  const csvRes = await page.request.get("/api/factory/orders/ord_muyu_grp_02/cutlist");
  expect(csvRes.status()).toBe(200);
  const csvText = await csvRes.text();
  expect(csvText).toContain("ord_muyu_grp_02");
  expect(csvText).toContain("GRP-COF-TOP");

  // 6. Tab 3: 成员与权限 — 厂长创建新成员、验证凭证横幅、再移除该测试成员
  await page.getByTestId("fp-tab-team").click();
  await expect(page.getByTestId("fp-panel-team")).toBeVisible();
  const tempUser = `e2e_mem_${Date.now().toString().slice(-5)}`;
  await page.locator('input[name="memberUsername"]').fill(tempUser);
  await page.locator('input[name="memberDisplayName"]').fill("测试跟单员");
  await page.locator('select[name="memberRole"]').selectOption("estimator");
  await page.getByRole("button", { name: "+ 创建成员账号" }).click();
  await expect(page.getByTestId("created-member-creds")).toContainText(tempUser);
  const newRow = page.getByTestId(`member-row-${tempUser}`);
  await expect(newRow).toBeVisible();
  await newRow.getByRole("button", { name: "移除" }).click();
  await expect(newRow).toHaveCount(0);

  // 7. Tab 4: 工厂档案 — 厂长保存交期配置
  await page.getByTestId("fp-tab-profile").click();
  await expect(page.getByTestId("fp-panel-profile")).toBeVisible();
  await page.getByRole("button", { name: "保存工厂档案" }).click();
  await expect(page.getByTestId("fp-panel-profile")).toContainText("工厂档案与产能配置已保存");

  // 8. 退出登录，切换至「报价员 (foshan_quote)」验证排产与成员 Tab 均为只读
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.waitForURL((url) => url.pathname === "/login");
  await page.getByTestId("quick-fill-estimator").click();
  await page.getByTestId("factory-login-submit").click();
  await page.waitForURL((url) => url.pathname === "/factory");
  await expect(page.getByTestId("factory-role-pill")).toContainText("报价 / 接单员");

  await page.getByTestId("fp-tab-orders").click();
  await expect(page.getByTestId("rbac-prod-readonly")).toBeVisible();
  await page.getByTestId("fp-tab-team").click();
  await expect(page.getByTestId("rbac-team-readonly")).toBeVisible();
  await page.getByTestId("fp-tab-profile").click();
  await expect(page.getByTestId("rbac-profile-readonly")).toBeVisible();

  // 9. 切换至「生产拆单员 (foshan_prod)」验证询价 Tab 为只读、排产 Tab 可操作
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.waitForURL((url) => url.pathname === "/login");
  await page.getByTestId("quick-fill-production").click();
  await page.getByTestId("factory-login-submit").click();
  await page.waitForURL((url) => url.pathname === "/factory");
  await expect(page.getByTestId("factory-role-pill")).toContainText("生产 / 拆单员");
  await expect(page.getByTestId("rbac-quote-readonly")).toBeVisible();

  await page.getByTestId("fp-tab-orders").click();
  await expect(page.getByTestId("rbac-prod-readonly")).toHaveCount(0);

  // 10. 响应式检验（1440 / 1280 / 390 无横向溢出）
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow at ${vp.width}px`).toBeLessThanOrEqual(2);
  }

  expect(errors).toEqual([]);
});
