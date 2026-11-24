import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";

test("share link E2E: read-only share page allows family vote/comment, hides designId & RFQ tokens, and invalidates after rotation", async ({ page, request }) => {
  const errors = trackPageErrors(page);
  const meta = readMeta();

  // 生成只读分享链接
  const shareRes = await request.get(`/api/designs/${meta.demoDesignId}/share`);
  expect(shareRes.ok()).toBeTruthy();
  const { path: sharePath } = (await shareRes.json()) as { path: string };
  expect(sharePath.startsWith("/s/")).toBeTruthy();

  // 打开只读分享页，确认不泄露方案 id 且不含工厂询价回价链接
  await page.goto(`${sharePath}?lang=zh-Hans`);
  const html = await page.content();
  expect(html).not.toContain(meta.demoDesignId);
  expect(html).not.toContain("/q/");

  // 家人点赞并验证票数实时 +1
  const fb = page.locator(".fb-widget").first();
  await expect(fb).toBeVisible();
  await fb.locator("button").first().click();
  await expect(fb).toContainText("1");

  // 轮换分享 token（DELETE）后，旧分享链接应立刻返回 404
  const rotRes = await request.delete(`/api/designs/${meta.demoDesignId}/share`);
  expect(rotRes.ok()).toBeTruthy();
  const { path: newSharePath } = (await rotRes.json()) as { path: string };
  expect(newSharePath).not.toBe(sharePath);

  const oldResp = await page.goto(sharePath);
  expect(oldResp?.status()).toBe(404);

  expect(errors).toEqual([]);
});
