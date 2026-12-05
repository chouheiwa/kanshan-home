import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildReverseUgcZhihuDraft, localizeStudioApiError } from "../src/components/home/Studio";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("P0-3: layout.tsx resolves production metadataBase to https://kanshanhome.chouheiwa.top (never localhost)", () => {
  const src = readSrc("src/app/layout.tsx");
  assert.match(src, /NEXT_PUBLIC_SITE_URL/);
  assert.match(src, /NEXT_PUBLIC_APP_URL/);
  assert.match(src, /NODE_ENV === "production" \? "https:\/\/kanshanhome\.chouheiwa\.top"/);
  assert.match(src, /url:\s*"\/og-s3\.png"/);

  // Simulate production fallback resolution logic directly
  const resolveProd = (env: Record<string, string | undefined>) => {
    const raw = (
      env.NEXT_PUBLIC_SITE_URL ||
      env.NEXT_PUBLIC_APP_URL ||
      (env.NODE_ENV === "production" ? "https://kanshanhome.chouheiwa.top" : "http://localhost:3000")
    ).trim();
    return new URL(raw);
  };

  const prodBase = resolveProd({ NODE_ENV: "production" });
  assert.equal(prodBase.origin, "https://kanshanhome.chouheiwa.top");
  assert.equal(new URL("/og-s3.png", prodBase).href, "https://kanshanhome.chouheiwa.top/og-s3.png");

  const customBase = resolveProd({ NODE_ENV: "production", NEXT_PUBLIC_APP_URL: "https://demo.kanshan.cn" });
  assert.equal(new URL("/og-s3.png", customBase).href, "https://demo.kanshan.cn/og-s3.png");

  const siteOverride = resolveProd({
    NODE_ENV: "production",
    NEXT_PUBLIC_SITE_URL: "https://s3.kanshanhome.top",
    NEXT_PUBLIC_APP_URL: "https://ignored.example.com",
  });
  assert.equal(siteOverride.origin, "https://s3.kanshanhome.top");
});

test("P1-2: HomesPage openHeroDemo awaits /api/homes when homes === null and project URL reads NEXT_PUBLIC_S3_PLAZA_URL", () => {
  const src = readSrc("src/components/home/HomesPage.tsx");
  assert.match(
    src,
    /process\.env\.NEXT_PUBLIC_S3_PLAZA_URL\s*\|\|\s*"https:\/\/www\.zhihu\.com\/hackathon\/project\/30210\?activity_code=zhihu_hackathon_2026_p3"/,
  );

  // Ensure openHeroDemo checks list === null and fetches /api/homes before falling back to launchShowroom
  const fnMatch = src.match(/async function openHeroDemo\(\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(fnMatch, "openHeroDemo function should exist");
  const fnBody = fnMatch[0];
  assert.match(fnBody, /if\s*\(list === null\)/);
  assert.match(fnBody, /fetch\("\/api\/homes",\s*\{\s*cache:\s*"no-store"\s*\}\)/);
  assert.match(fnBody, /const existingDemo = list\?\.find\(\(h\) => h\.isDemo\) \?\? list\?\.\[0\]/);
});

test("P1-5: /s/[token] share page includes viral 3D demo CTA banner aligned with /?demo=1 without leaking designId or /q/ or 免登录 copy", () => {
  const src = readSrc("src/app/s/[token]/page.tsx");
  assert.match(src, /data-testid="share-viral-banner"/);
  assert.match(src, /data-testid="share-viral-cta"/);
  assert.match(src, /✨ 30 秒体验同款 3D 样板间/);
  assert.doesNotMatch(src, /免登录/);
  assert.match(src, /className="no-print"/);
  assert.match(src, /href="\/\?demo=1"/);
  assert.doesNotMatch(src, /\/q\//);
  assert.doesNotMatch(src, /\/d\/\$\{/);
});

test("P0-8 & P1-2: Studio localizeStudioApiError translates raw English API errors into friendly Chinese with next steps", () => {
  const nf = localizeStudioApiError("not found", "zh-Hans");
  assert.match(nf, /未找到该方案/);
  assert.doesNotMatch(nf, /^not found$/i);

  const rl = localizeStudioApiError("Too many requests", "zh-Hans");
  assert.match(rl, /请求过于频繁/);

  const ro = localizeStudioApiError("Demo home is read-only. Clone it to your workspace first.", "zh-Hans");
  assert.match(ro, /示范屋为只读保护模式/);

  const net = localizeStudioApiError("Failed to fetch", "zh-Hans");
  assert.match(net, /网络连接暂时中断/);

  // LLM_API_KEY sentinel must remain untouched so Studio renders t("noKey")
  assert.equal(localizeStudioApiError("Missing LLM_API_KEY", "zh-Hans"), "Missing LLM_API_KEY");

  // English mode returns clean English guidance
  const nfEn = localizeStudioApiError("not found", "en");
  assert.match(nfEn, /could not be found/i);
});

test("P0-8: buildReverseUgcZhihuDraft produces structured data-backed Zhihu drafts for both SG overseas and CN domestic modes", () => {
  const sgDraft = buildReverseUgcZhihuDraft({
    marketCode: "SG",
    totalLabel: "SGD 12,880",
    itemCount: 13,
    cabinetCount: 3,
    savingPct: 42,
    complianceTakeaways: ["230V/50Hz BS-1363 插头校验通过", "电梯门宽 900mm 搬运无阻"],
    shareUrl: "https://kanshanhome.chouheiwa.top/d/des_demo_01",
  });
  assert.match(sgDraft, /SGD 12,880/);
  assert.match(sgDraft, /约省 42%/);
  assert.match(sgDraft, /活动家具 13 件，定制柜 3 组/);
  assert.match(sgDraft, /230V\/50Hz BS-1363/);
  assert.match(sgDraft, /https:\/\/kanshanhome\.chouheiwa\.top\/d\/des_demo_01/);

  const cnDraft = buildReverseUgcZhihuDraft({
    marketCode: "CN",
    totalLabel: "¥ 38,600",
    itemCount: 8,
    cabinetCount: 2,
    savingPct: 31,
    shareUrl: "https://kanshanhome.chouheiwa.top/d/des_cn_01",
  });
  assert.match(cnDraft, /佛山源头工厂直采/);
  assert.match(cnDraft, /¥ 38,600/);
  assert.match(cnDraft, /ENF/);
});

test("P0-8 & P1-2: Studio.tsx wires Option A guest read-only bar (zero 免登录 quota copy), tool_start SSE spinner, honest offline Reverse-UGC badge, and DemoDirector skip/ready-gating", () => {
  const studioSrc = readSrc("src/components/home/Studio.tsx");
  assert.match(studioSrc, /data-testid="guest-readonly-banner"/);
  assert.match(studioSrc, /data-testid="copilot-guest-readonly-bar"/);
  assert.doesNotMatch(studioSrc, /免登录体验/);
  assert.match(studioSrc, /e\.type === "tool_start"/);
  assert.match(studioSrc, /data-testid="reverse-ugc-copy-draft"/);
  assert.match(studioSrc, /data-testid="reverse-ugc-plaza-cta"/);
  assert.match(studioSrc, /data-testid="reverse-ugc-offline-badge"/);
  assert.match(studioSrc, /离线示例 · 精选相关知乎热问/);
  assert.doesNotMatch(studioSrc, /questionsFor\(\)/);
  assert.doesNotMatch(studioSrc, /ZHIHU_ACCESS_SECRET/);
  assert.match(studioSrc, /source === "offline_sample"/);
  assert.match(studioSrc, /onSkipToRealAi=/);

  // Verify frontend Zhihu UI components never expose internal API IDs, daily quotas, or endpoint paths
  const insightsSrc = readSrc("src/components/home/ZhihuInsightsCard.tsx");
  assert.doesNotMatch(insightsSrc, /100\/day|5000\/day|dailyQuota|cap\.wiredIn|\/api\/v1\//);
  assert.doesNotMatch(insightsSrc, /hot_list ·|global_search ·|zhihu_search ·/);
  assert.doesNotMatch(insightsSrc, /项能力已接入|实时接口已连通|离线基线模式/);
  assert.match(insightsSrc, /知乎实时内容驱动/);
  assert.match(insightsSrc, /源自知乎真实讨论与跨境政策核验/);

  const zhihuBitsSrc = readSrc("src/components/home/ZhihuBits.tsx");
  assert.doesNotMatch(zhihuBitsSrc, /遥测|子串比对|正则过滤|离线闸门自检样本/);

  const directorSrc = readSrc("src/components/home/DemoDirector.tsx");
  assert.match(directorSrc, /data-testid="demo-skip-real-ai"/);
  assert.match(directorSrc, /跳过导览 · 直接用真实 AI 体验/);
  assert.match(directorSrc, /data-step-ready=\{targetReady \? "true" : "false"\}/);
  assert.match(directorSrc, /if \(!playing \|\| !targetReady\) return;/);
});

test("Brand Sync: new 3D brand icons, favicons, manifest, unified brand title, and published Zhihu S3 project URL", () => {
  // Brand icon PNGs & Next.js App Router icons exist; conflicting icon.svg removed
  for (const rel of [
    "public/kanshan/brand-icon.png",
    "public/kanshan/brand-icon-128.png",
    "src/app/icon.png",
    "src/app/apple-icon.png",
    "src/app/favicon.ico",
    "src/app/manifest.ts",
    // Existing transparent 3D animated Liu Kanshan mascot assets must remain intact
    "public/kanshan/greet.webp",
    "public/kanshan/laptop.webp",
    "public/kanshan/idle.webp",
    "public/kanshan/sway.webp",
    "public/kanshan/ball.webp",
    "public/kanshan/sleep.webp",
    "public/kanshan/static.png",
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Expected asset to exist: ${rel}`);
  }
  assert.ok(!fs.existsSync(path.join(ROOT, "src/app/icon.svg")), "Old src/app/icon.svg must be removed");

  // KanshanLogo uses the new brand-icon PNGs
  const logoSrc = readSrc("src/components/home/KanshanLogo.tsx");
  assert.match(logoSrc, /\/kanshan\/brand-icon-128\.png/);
  assert.match(logoSrc, /\/kanshan\/brand-icon\.png/);

  // Unified full title in layout.tsx & manifest.ts
  const layoutSrc = readSrc("src/app/layout.tsx");
  assert.match(layoutSrc, /看山家装：AI 3D全屋设计与佛山直采/);
  const manifestSrc = readSrc("src/app/manifest.ts");
  assert.match(manifestSrc, /看山家装：AI 3D全屋设计与佛山直采/);
  assert.match(manifestSrc, /short_name:\s*"看山家装"/);

  // Zero "看山工作台" leftovers in user-facing UI dictionaries
  assert.doesNotMatch(readSrc("src/components/home/i18n.ts"), /看山工作台/);
  assert.doesNotMatch(readSrc("src/components/home/helpData.ts"), /看山工作台/);

  // Published Zhihu S3 project direct URL across all CTA entry points
  const projectUrl = "https://www.zhihu.com/hackathon/project/30210?activity_code=zhihu_hackathon_2026_p3";
  for (const rel of [
    "src/components/home/HomesPage.tsx",
    "src/components/home/Studio.tsx",
    "src/components/home/DemoDirector.tsx",
    "src/components/home/ZhihuBits.tsx",
    ".env.example",
  ]) {
    const content = readSrc(rel);
    assert.ok(content.includes(projectUrl), `${rel} must reference published Zhihu S3 project URL`);
    assert.ok(!content.includes("hackathon-s3.event.zhihu.com"), `${rel} must not retain legacy placeholder plaza URL`);
  }
});
