import { expect, test } from "@playwright/test";
import { readMeta, trackPageErrors } from "./helpers";

test("Help & Feature Guide (/help): homepage & studio entry points, filter/search, FAQ, prompt copy, i18n, and responsive desktop/mobile", async ({
  page,
}) => {
  const errors = trackPageErrors(page);
  const meta = readMeta();

  // 1. Verify Homepage has zero third-party brand copy (both default locale & zh-Hans) & navigate from Homepage navbar -> /help at 1440x900
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const homeBodyDefault = await page.locator("body").innerText();
  expect(homeBodyDefault).not.toMatch(/酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|Sims-style|SIMS-STYLE|シムズ/i);
  await expect(page.getByTestId("bento-tile-sizer")).toContainText(
    /自由家具卖场尺码模拟器|Interactive Furniture Sizer Simulator/,
  );
  await expect(page.getByTestId("bento-tile-sizer")).not.toContainText(/模拟人生|SIMS-STYLE|Sims/i);

  await page.goto("/?lang=zh-Hans");
  const homeBodyZh = await page.locator("body").innerText();
  expect(homeBodyZh).not.toMatch(/酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|Sims-style|SIMS-STYLE|シムズ/i);
  await expect(page.getByTestId("bento-tile-sizer")).toContainText("自由家具卖场尺码模拟器");
  await expect(page.getByTestId("bento-tile-sizer")).not.toContainText(/模拟人生|SIMS-STYLE|Sims/i);

  const homeHelpLink = page.locator('.kh-nav-links a[href="/help"]');
  await expect(homeHelpLink).toBeVisible();
  await homeHelpLink.click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.locator("h1")).toBeVisible();

  // Check zero horizontal overflow at 1440x900
  const overflow1440 = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow1440).toBeLessThanOrEqual(2);

  // 2. Compact single-button globe language dropdown (aria-expanded, Escape/outside-click close, EN -> zh-Hans -> zh-Hant -> ja -> zh-Hans)
  const langTrigger = page.getByTestId("lang-switch-trigger");
  await expect(langTrigger).toBeVisible();
  await expect(langTrigger).toHaveAttribute("aria-haspopup", "menu");
  await expect(langTrigger).toHaveAttribute("aria-expanded", "false");
  const triggerBox = await langTrigger.boundingBox();
  expect(triggerBox).toBeTruthy();
  expect(triggerBox!.width).toBeLessThanOrEqual(105);

  // Open & close with Escape
  await langTrigger.click();
  await expect(langTrigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("lang-switch-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(langTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("lang-switch-menu")).toBeHidden();

  // Open & close with outside click
  await langTrigger.click();
  await expect(page.getByTestId("lang-switch-menu")).toBeVisible();
  await page.locator("h1").click();
  await expect(page.getByTestId("lang-switch-menu")).toBeHidden();

  // Switch across all 4 languages
  const switchLang = async (code: "en" | "zh-Hans" | "zh-Hant" | "ja") => {
    await langTrigger.click();
    await page.locator(`[data-lang-option="${code}"]`).click();
    await expect(page.getByTestId("lang-switch-menu")).toBeHidden();
  };

  await switchLang("zh-Hans");
  await expect(page.locator("h1")).toContainText("3 分钟上手看山家装");

  await switchLang("zh-Hant");
  await expect(page.locator("h1")).toContainText("3 分鐘上手看山家裝");

  await switchLang("ja");
  await expect(page.locator("h1")).toContainText("3分でわかる看山ホーム完全ガイド");

  await switchLang("zh-Hans");
  await expect(page.locator("h1")).toContainText("3 分钟上手看山家装");

  // 3. Category filtering
  const featureCards = page.locator('[data-testid="help-features-grid"] .kh-help-feat-card');
  const totalCount = await featureCards.count();
  expect(totalCount).toBeGreaterThanOrEqual(16);

  await page.locator('[data-help-cat="cabinets"]').click();
  const cabinetCount = await featureCards.count();
  expect(cabinetCount).toBeGreaterThan(0);
  expect(cabinetCount).toBeLessThan(totalCount);

  await page.locator('[data-help-cat="all"]').click();
  await expect(featureCards).toHaveCount(totalCount);

  // 4. Keyword search + empty state + reset + Item #174 public copy guardrails
  const forbiddenHelpPattern =
    /npm run mcp|scripts\/mcp-server\.ts|本地\s*MCP|Local\s*MCP|ローカルMCP|Claude Desktop|Cursor|数据全部保存在本地|酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|Sims-style|シムズ|Blender|免密评委/i;
  const helpBodyZh = await page.locator("body").innerText();
  expect(helpBodyZh).not.toMatch(forbiddenHelpPattern);
  await expect(page.locator('.kh-help-feat-card[data-feat-id="ai-copilot"]')).toContainText("看山师傅 AI 副驾");
  await expect(page.locator('.kh-help-feat-card[data-feat-id="laser-measure-wall-brush"]')).toBeVisible();
  await expect(page.locator('.kh-help-feat-card[data-feat-id="kids-room-air"]')).toBeVisible();
  await expect(page.locator('.kh-help-feat-card[data-feat-id="pet-friendly-home"]')).toBeVisible();
  await expect(page.locator('.kh-help-feat-card[data-feat-id="construction-command"]')).toBeVisible();
  await expect(page.locator('.kh-help-faq-item[data-faq-id="faq-mcp"]')).toHaveCount(0);

  // Also check English copy on /help has zero MCP or third-party brand strings
  await switchLang("en");
  const helpBodyEn = await page.locator("body").innerText();
  expect(helpBodyEn).not.toMatch(forbiddenHelpPattern);
  await switchLang("zh-Hans");

  const searchInput = page.getByTestId("help-search-input");
  await searchInput.fill("激光测距");
  await expect(featureCards).toHaveCount(1);
  await expect(featureCards.first()).toContainText("激光测距");

  await searchInput.fill("25+ 项 3D 实时工具");
  await expect(featureCards).toHaveCount(1);
  await expect(featureCards.first()).toContainText("看山师傅 AI 副驾");

  await searchInput.fill("zzzz-no-such-feature");
  await expect(page.getByTestId("help-empty-state")).toBeVisible();
  await page.getByTestId("help-empty-state").getByRole("button").click();
  await expect(featureCards).toHaveCount(totalCount);

  // 5. Prompt copy interaction
  const copyBtn = page.getByTestId("copy-prompt-prompt-tiling");
  await expect(copyBtn).toContainText("复制指令");
  await copyBtn.click();
  await expect(copyBtn).toContainText("已复制");

  // 6. FAQ accordion toggle (including new cloud-sync FAQ replacing old MCP FAQ)
  const secondFaq = page.locator('.kh-help-faq-item[data-faq-id="faq-scale"]');
  const secondBtn = secondFaq.locator(".kh-help-faq-q");
  const secondPanel = secondFaq.locator(".kh-help-faq-a");
  await expect(secondBtn).toHaveAttribute("aria-expanded", "false");
  await expect(secondPanel).toBeHidden();
  await secondBtn.click();
  await expect(secondBtn).toHaveAttribute("aria-expanded", "true");
  await expect(secondPanel).toBeVisible();
  await secondBtn.click();
  await expect(secondBtn).toHaveAttribute("aria-expanded", "false");

  const cloudFaq = page.locator('.kh-help-faq-item[data-faq-id="faq-cloud-sync"]');
  await expect(cloudFaq).toBeVisible();
  await cloudFaq.locator(".kh-help-faq-q").click();
  await expect(cloudFaq.locator(".kh-help-faq-a")).toBeVisible();
  await expect(cloudFaq.locator(".kh-help-faq-a")).toContainText("知乎账号一键登录");
  await expect(cloudFaq.locator(".kh-help-faq-a")).not.toContainText(forbiddenHelpPattern);

  // 7. Check responsive 1280x800 and 390x844 on /help (zero horizontal overflow)
  await page.setViewportSize({ width: 1280, height: 800 });
  const overflow1280 = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow1280).toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow390 = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow390).toBeLessThanOrEqual(2);

  // 8. Studio topbar `?` help link check across 1440, 1280, and 390 mobile (height & zero overflow)
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/h/${meta.demoHomeId}`);
  const studioHelpBtn = page.getByTestId("topbar-help");
  await expect(studioHelpBtn).toBeVisible();
  await expect(studioHelpBtn).toHaveAttribute("href", "/help");
  await expect(studioHelpBtn).toHaveAttribute("target", "_blank");

  const desktopTopBox = await page.locator(".wb-topbar").boundingBox();
  expect(desktopTopBox).toBeTruthy();
  expect(desktopTopBox!.height).toBeLessThanOrEqual(52);
  const studioOverflow1280 = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(studioOverflow1280).toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(studioHelpBtn).toBeVisible();
  const mobileTopBox = await page.locator(".wb-topbar").boundingBox();
  expect(mobileTopBox).toBeTruthy();
  expect(mobileTopBox!.height).toBeLessThanOrEqual(56);
  const studioOverflow390 = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(studioOverflow390).toBeLessThanOrEqual(2);

  expect(errors).toEqual([]);
});
