// 格局风水 Studio E2E：抽屉面板（评分环/罗盘/双视角卡）+ 2D/3D 叠层开关 + 一键空间化解 + AI 顾问入口。
import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers";
import { createHomeInContext, loginAsOwnerSandbox } from "./helpers/auth";

test("fengshui studio: 格局风水面板、2D/3D 冲线叠层与一键空间化解全流程", async ({ page }) => {
  const errors = trackPageErrors(page);

  await loginAsOwnerSandbox(page);
  const { home } = await createHomeInContext(page, {
    name: "[E2E] 格局风水验证屋",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-condo-2br", // 真实模板：开门见卫 warning，可一键屏风化解
  });
  expect(home.id).toBeTruthy();

  await page.goto(`/h/${home.id}`);
  await expect(page.locator(".wb-rail")).toBeVisible();

  // ── 1. 打开「格局风水」工具轨抽屉 ──
  await page.locator('.wb-rail [data-rail="fengshui"]').click();
  const panel = page.locator('[data-testid="fs-panel"]');
  await expect(panel).toBeVisible();
  await expect(page.locator('[data-testid="workbench-drawer"]')).toHaveAttribute("data-tool", "fengshui");

  // 评分环 + 罗盘坐向 + 双视角发现卡
  const score = page.locator('[data-testid="fs-score"]');
  await expect(score).toBeVisible();
  await expect(score).toContainText("100");
  await expect(page.locator('[data-testid="fs-compass"]')).toBeVisible();
  await expect(page.locator('[data-testid="fs-bearing"]')).toContainText("坐");
  const cards = page.locator('[data-testid="fs-finding-card"]');
  expect(await cards.count()).toBeGreaterThanOrEqual(2);
  const warnCard = cards.filter({ hasText: "开门见卫" }).first();
  await expect(warnCard).toBeVisible();
  await expect(warnCard).toContainText("传统讲究");
  await expect(warnCard).toContainText("人居科学");
  await expect(panel).toContainText("融合传统居住文化");

  // ── 2. 2D/3D 叠层开关：打开抽屉默认 ON，可干净切换 ──
  const overlayToggle = page.locator('[data-testid="fs-overlay-toggle"]');
  await expect(overlayToggle).toHaveAttribute("aria-pressed", "true");
  await overlayToggle.click();
  await expect(overlayToggle).toHaveAttribute("aria-pressed", "false");
  await overlayToggle.click();
  await expect(overlayToggle).toHaveAttribute("aria-pressed", "true");

  // 2D 平面视图下叠层开关保持可用
  await page.locator('[data-viewport="plan"]').click();
  await expect(overlayToggle).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-viewport="design"]').click();

  // 点击发现卡 → 高亮选中态
  await warnCard.click();
  await expect(warnCard).toHaveClass(/active/);

  // ── 3. 一键空间化解：评分即时上升 + 提示 toast ──
  const scoreNum = score.locator(".fs-score-num");
  const before = Number(await scoreNum.textContent());
  const remedyBtn = warnCard.locator('[data-testid="fs-remedy-btn"]');
  await expect(remedyBtn).toBeVisible();
  await remedyBtn.click();
  await expect(page.locator(".kanshan-toast")).toContainText("→");
  await expect
    .poll(async () => Number(await scoreNum.textContent()), { timeout: 10_000 })
    .toBeGreaterThan(before);
  // 化解后「开门见卫」warning 消失，转为藏风聚气佳局
  await expect(cards.filter({ hasText: "开门见卫" })).toHaveCount(0);
  await expect(panel).toContainText("藏风聚气");

  // 筛选 tab：佳局
  await page.locator('[data-testid="fs-filter-good"]').click();
  expect(await page.locator('[data-testid="fs-finding-card"][data-severity="good"]').count()).toBeGreaterThanOrEqual(1);
  await page.locator('.fs-panel .ks-segmented [role="tab"]').first().click();

  // ── 4. AI 顾问入口：展开副驾并发起风水解读 ──
  await page.locator('[data-testid="fs-ask-ai"]').click();
  await expect(page.locator(".wb-copilot-card")).toBeVisible();

  // ── 5. 关闭抽屉 → 叠层自动干净关闭 ──
  await page.locator('[data-testid="drawer-close"]').click();
  await expect(panel).toBeHidden();
  await page.locator('.wb-rail [data-rail="fengshui"]').click();
  await expect(overlayToggle).toHaveAttribute("aria-pressed", "true");

  expect(errors, `page errors: ${errors.join(" | ")}`).toEqual([]);
});