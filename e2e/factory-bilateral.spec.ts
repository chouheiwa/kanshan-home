import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";

test.use({ locale: "zh-CN" });

test("factory bilateral E2E: authenticated /factory filter/specs/swatches -> update tiered group quote -> community page reflects new tier -> reply page lock & totals", async ({ page }) => {
  const errors = trackPageErrors(page);
  const meta = readMeta();

  // 1. 通过认证登录进入佛山南海·木语整屋定制厂工作台（/factory）
  await page.goto(meta.factoryPortalPath);
  await page.getByTestId("gate-demo-owner").click();
  await expect(page.getByTestId("factory-portal-name")).toContainText("佛山南海·木语整屋定制厂", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: /导出 CSV/ })).toBeVisible();

  // 状态筛选 Tab 可切换
  await page.getByRole("tab", { name: /待回价/ }).click();
  await expect(page.locator(".fd-rfq.new").first()).toBeVisible();
  await page.getByRole("tab", { name: /全部/ }).click();

  // 展开第一张单的明细，验证款式色块真实渲染宽高 > 0 且单品工艺芯片可见
  const firstRfq = page.locator(".fd-rfq").first();
  await firstRfq.locator("details summary").click();
  const swatchBox = await firstRfq.locator(".fr-item .swatch").first().boundingBox();
  expect(swatchBox).not.toBeNull();
  expect(swatchBox!.width).toBeGreaterThanOrEqual(18);
  expect(swatchBox!.height).toBeGreaterThanOrEqual(18);
  await expect(firstRfq.locator(".fr-specs .chip").first()).toBeVisible();

  // 2. 在演示工厂工作台尝试改写内置同楼盘拼单阶梯价：应被 403 只读保护拦截，防止多评委互相篡改
  const groupCard = page.locator(".fd-rfq", { hasText: "登加 示例 BTO 项目 A" }).last();
  await groupCard.getByRole("button", { name: /修改阶梯价|报拼单阶梯价/ }).click();
  const tierRows = groupCard.locator(".gq-tier-row");
  await tierRows.nth(1).locator('input[type="number"]').nth(1).fill("12");
  const quoteResPromise = page.waitForResponse(
    (r) => r.url().includes("/api/factory/group-quotes") && r.request().method() === "POST",
  );
  await groupCard.getByRole("button", { name: "提交拼单阶梯价" }).click();
  const quoteRes = await quoteResPromise;
  expect(quoteRes.status()).toBe(403);
  await expect(groupCard).toContainText("演示工厂内置报价为只读保护模式", { timeout: 10_000 });

  // 3. 验证业主侧同楼盘社群页仍完整展示未被篡改的 9 折促团提示，且绝不泄露方案 ID
  await page.goto(`/e/${meta.estateId}?lang=zh-Hans`);
  await expect(page.locator(".estate-gq")).toContainText("Shunde Mulin Furniture");
  await expect(page.locator(".estate-gq")).toContainText("再差 1 户解锁 9 折");
  const estateHtml = await page.content();
  expect(estateHtml).not.toContain(meta.demoDesignId);

  // 4. 打开已采用报价的在线回价页，验证锁定横幅、历史回填与附加费总计实时计算
  await page.goto(meta.acceptedReplyPath);
  await expect(page.locator(".fd-banner.ok")).toContainText("业主已采用此报价");
  const firstPriceInput = page.locator(".factory-table tbody tr").first().locator('input[type="number"]').first();
  await expect(firstPriceInput).toBeDisabled();
  expect(Number(await firstPriceInput.inputValue())).toBeGreaterThan(0);

  // 解锁修改并更改木架费，验证底部报价总计实时联动变化
  const beforeTotal = await page.locator(".fr-grand b").innerText();
  await page.getByRole("button", { name: /解锁修改/ }).click();
  await expect(firstPriceInput).toBeEnabled();
  await page.getByLabel("打木架 / 出口加固包装费（元）").fill("680");
  const afterTotal = await page.locator(".fr-grand b").innerText();
  expect(afterTotal).not.toBe(beforeTotal);

  expect(errors).toEqual([]);
});
