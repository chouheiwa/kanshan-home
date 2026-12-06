import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";

test.use({ locale: "zh-CN" });

test("factory portal v2 E2E: /login?tab=factory -> 5-section SaaS workbench -> CNC nesting & crate label -> AI Copilot -> 3-role RBAC -> responsive check", async ({ page, request }) => {
  const errors = trackPageErrors(page);

  // 1. 旧版无认证 /f/<anything> 与 /dev/factories 必须彻底返回 404；未登录 AI 与 me 接口返回 401
  expect((await request.get("/f/anything-12345678")).status()).toBe(404);
  expect((await request.get("/dev/factories")).status()).toBe(404);
  expect((await request.get("/api/factory/me")).status()).toBe(401);
  expect((await request.post("/api/factory/ai", { data: { tool: "audit_overseas_order" } })).status()).toBe(401);

  // 2. 未登录访问 /factory 显示认证门槛与演示角色入口
  await page.goto("/factory");
  await expect(page.locator("h1")).toContainText("请登录佛山合作工厂账号");
  await expect(page.getByTestId("gate-demo-owner")).toBeVisible();
  await expect(page.getByTestId("gate-demo-estimator")).toBeVisible();
  await expect(page.getByTestId("gate-demo-production")).toBeVisible();
  await expect(page.getByTestId("gate-demo-factory-b")).toBeVisible();

  // 3. 通过 /login?tab=factory 一键填入厂长账号并登录
  await page.goto("/login?tab=factory");
  await expect(page.getByTestId("login-tab-factory")).toHaveAttribute("aria-selected", "true");
  await page.getByTestId("quick-fill-owner").click();
  await page.getByTestId("factory-login-submit").click();
  await page.waitForURL((url) => url.pathname === "/factory");

  // 4. 验证 v2 左侧工业边栏身份卡、角色徽章、跨境隐私隔离盾与演示工厂只读保护徽章
  await expect(page.getByTestId("factory-portal-name")).toContainText("佛山南海·木语整屋定制厂");
  await expect(page.getByTestId("factory-role-pill")).toContainText("厂长 / 管理员");
  await expect(page.getByTestId("privacy-shield-badge")).toContainText("最小信息隔离");
  await expect(page.getByTestId("demo-factory-protected-badge")).toBeVisible();

  // 5. Tab 1: 总览驾驶舱 — 4-KPI + AI 快捷启动 + 紧急交期
  await page.getByTestId("fp-tab-overview").click();
  await expect(page.getByTestId("fp-panel-overview")).toBeVisible();
  await expect(page.getByTestId("fp-panel-overview")).toContainText("本月板材平均利用率");

  // 6. Tab 2: 海外询价与拼单 Master-Detail — 成本毛利实时试算器可见
  await page.getByTestId("fp-tab-rfqs").click();
  await expect(page.getByTestId("fp-panel-rfqs")).toBeVisible();
  await expect(page.getByTestId("factory-margin-calculator")).toBeVisible();

  // 7. Tab 3: 智能拆单与排产 MES — Master-Detail 队列切换 + 1220×2440 CNC 套料交互 + 可打印车间工单与外箱唛头 + 工序推进 & CSV
  await page.getByTestId("fp-tab-orders").click();
  await expect(page.getByTestId("fp-panel-orders")).toBeVisible();

  // 先检视默认订单的 1220×2440 CNC 套料可视化与装柜进度条
  await expect(page.getByTestId("cnc-nesting-viewer")).toBeVisible();
  await expect(page.getByTestId("cnc-panel-inspector")).toBeVisible();
  await expect(page.getByTestId("container-loading-meter")).toBeVisible();
  if ((await page.getByTestId("cnc-sheet-tab-2").count()) > 0) {
    await page.getByTestId("cnc-sheet-tab-2").click();
    await expect(page.getByTestId("cnc-sheet-tab-2")).toHaveAttribute("aria-selected", "true");
  }

  // 打开可打印佛山车间工单 & 分楼层外箱唛头弹窗
  await page.getByTestId("open-crate-label-modal").click();
  await expect(page.getByTestId("crate-label-modal")).toBeVisible();
  await expect(page.getByTestId("crate-label-modal")).toContainText("零业主 PII 脱敏工单");
  await page.getByTestId("close-crate-label-modal").click();
  await expect(page.getByTestId("crate-label-modal")).toHaveCount(0);

  // 切换至 ord_muyu_grp_02，推进工序并验证审计日志与开料清单 CSV
  await page.getByTestId("order-queue-ord_muyu_grp_02").click();
  const grpOrderCard = page.getByTestId("order-card-ord_muyu_grp_02");
  await expect(grpOrderCard).toBeVisible();
  await grpOrderCard.locator('input[type="text"]').fill("E2E 车间测试：已排机开料");
  await page.getByTestId("advance-order-ord_muyu_grp_02").click();
  await expect(grpOrderCard).toContainText("E2E 车间测试：已排机开料");

  const csvRes = await page.request.get("/api/factory/orders/ord_muyu_grp_02/cutlist");
  expect(csvRes.status()).toBe(200);
  const csvText = await csvRes.text();
  expect(csvText).toContain("ord_muyu_grp_02");
  expect(csvText).toContain("GRP-COF-TOP");

  // 8. 看山工厂 AI 副驾交互（打开抽屉 -> 点击海外审单胶囊 -> 点击 25% 毛利试算 -> 验证可信 AI 审计条）
  await page.getByTestId("factory-ai-trigger").click();
  await expect(page.getByTestId("factory-ai-copilot")).toBeVisible();
  await page.getByTestId("ai-capsule-audit_overseas_order").click();
  await expect(page.getByTestId("ai-result-audit")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("factory-ai-trusted-audit").first()).toContainText("可信 AI");

  await page.getByTestId("ai-capsule-calculate_tiered_quote").click();
  await expect(page.getByTestId("ai-result-quote")).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId("ai-apply-tiered-quote")).toBeVisible();
  await expect(page.getByTestId("factory-numeric-guard-badge").first()).toBeVisible();
  await page.getByTestId("factory-ai-close").click();

  // 9. Tab 4: 成员与权限 — 演示工厂只读防篡改保护（表单禁用 + 403 守卫）
  await page.getByTestId("fp-tab-team").click();
  await expect(page.getByTestId("fp-panel-team")).toBeVisible();
  await expect(page.getByTestId("demo-team-readonly")).toBeVisible();
  await expect(page.locator('input[name="memberUsername"]')).toBeDisabled();
  const blockedMemberRes = await page.request.post("/api/factory/members", {
    data: { username: "e2e_blocked_mem", displayName: "测试跟单员", role: "estimator" },
  });
  expect(blockedMemberRes.status()).toBe(403);

  // 10. Tab 5: 工厂档案 — 演示工厂只读保护（隐藏保存按钮 + 403 守卫）
  await page.getByTestId("fp-tab-profile").click();
  await expect(page.getByTestId("fp-panel-profile")).toBeVisible();
  await expect(page.getByTestId("demo-profile-readonly")).toBeVisible();
  await expect(page.getByRole("button", { name: "保存工厂档案" })).toHaveCount(0);
  const blockedProfileRes = await page.request.patch("/api/factory/profile", {
    data: { name: "Blocked Demo Mutation" },
  });
  expect(blockedProfileRes.status()).toBe(403);

  // 11. 切换至「报价员 (foshan_quote)」验证排产/成员/档案只读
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
  await expect(page.getByTestId("demo-profile-readonly")).toBeVisible();

  // 12. 切换至「生产拆单员 (foshan_prod)」验证询价只读、排产可操作、AI 报价按钮受 RBAC 锁保护
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.waitForURL((url) => url.pathname === "/login");
  await page.getByTestId("quick-fill-production").click();
  await page.getByTestId("factory-login-submit").click();
  await page.waitForURL((url) => url.pathname === "/factory");
  await expect(page.getByTestId("factory-role-pill")).toContainText("生产 / 拆单员");
  await expect(page.getByTestId("rbac-quote-readonly")).toBeVisible();

  await page.getByTestId("fp-tab-orders").click();
  await expect(page.getByTestId("rbac-prod-readonly")).toHaveCount(0);

  // 13. 响应式检验（1440 / 1280 / 390 零横向溢出）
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
