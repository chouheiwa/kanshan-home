import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createJudgeSession } from "./helpers/auth";

test("share link E2E: read-only share page shows viral CTA, allows family vote/comment, hides designId & RFQ tokens, and invalidates after rotation", async ({ page }) => {
  const errors = trackPageErrors(page);
  const { designId } = await createJudgeSession(page);

  // 生成只读分享链接（L1 鉴权：使用同一浏览器上下文已登录的评委账号）
  const shareRes = await page.request.get(`/api/designs/${designId}/share`);
  expect(shareRes.ok()).toBeTruthy();
  const { path: sharePath } = (await shareRes.json()) as { path: string };
  expect(sharePath.startsWith("/s/")).toBeTruthy();

  // 打开只读分享页，确认不泄露方案 id 且不含工厂询价回价链接，并展示 S3 裂变 CTA
  await page.goto(`${sharePath}?lang=zh-Hans`);
  await expect(page.getByTestId("share-viral-cta")).toBeVisible();
  await expect(page.getByTestId("share-viral-cta")).toContainText("30 秒体验同款 3D 样板间");
  const html = await page.content();
  expect(html).not.toContain(designId);
  expect(html).not.toContain("/q/");

  // 家人点赞并验证票数实时 +1
  const fb = page.locator(".fb-widget").first();
  await expect(fb).toBeVisible();
  await fb.locator("button").first().click();
  await expect(fb).toContainText("1");

  // 轮换分享 token（DELETE）后，旧分享链接应立刻返回 404
  const rotRes = await page.request.delete(`/api/designs/${designId}/share`);
  expect(rotRes.ok()).toBeTruthy();
  const { path: newSharePath } = (await rotRes.json()) as { path: string };
  expect(newSharePath).not.toBe(sharePath);

  const oldResp = await page.goto(sharePath);
  expect(oldResp?.status()).toBe(404);

  expect(errors).toEqual([]);
});
