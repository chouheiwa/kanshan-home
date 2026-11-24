import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";

test("owner E2E: create home -> open floating AI copilot -> chat with mock LLM -> whole-home budget & items update -> freight quote CBM audit", async ({ page, request }) => {
  const errors = trackPageErrors(page);

  const created = await request.post("/api/homes", {
    data: { name: "[E2E] 新加坡四房式测试屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" },
  });
  expect(created.ok()).toBeTruthy();
  const { home } = (await created.json()) as { home: { id: string } };

  await page.goto(`/h/${home.id}`);
  await expect(page.getByTestId("copilot-trigger")).toBeVisible();

  // 打开底部浮动看山师傅 AI 副驾
  await page.getByTestId("copilot-trigger").click();
  await expect(page.locator(".chat-card")).toBeVisible();

  // 发送配家需求（走 scripts/mock-llm.ts 剧本：自动摆放客厅沙发/地毯/茶几 + 主卧床/床头柜并算预算）
  const textarea = page.locator(".chat-card textarea");
  await textarea.fill("日系原木风，配客厅和主卧");
  await page.locator(".send-btn").click();

  // 等待智能体回复落盘且右侧预算卡片更新为 > 0
  await expect(page.locator(".chat-card")).toContainText("mock reply", { timeout: 25_000 });
  const totalText = await page.locator(".budget-card .big-money b").innerText();
  const totalNum = Number(totalText.replace(/,/g, ""));
  expect(totalNum).toBeGreaterThan(0);

  // 家具清单出现至少 5 件已摆放家具
  await expect(page.locator(".items-list li")).toHaveCount(5, { timeout: 10_000 });

  // 切换到「落单」Tab，点击示例货代账单按钮，验证识别出 CBM 虚报与合计不符
  await page.locator('.inspector-tabs [role="tab"]', { hasText: /落单|Order/ }).click();
  const freightCard = page.locator(".soft-card", { hasText: /核对货代|Check forwarder quote/ });
  await expect(freightCard).toBeVisible();
  await freightCard.getByRole("button", { name: /示例|sample/i }).click();
  await expect(freightCard).toContainText(/疑似虚报体积|合计不符/, { timeout: 15_000 });

  expect(errors).toEqual([]);
});
