// Unit & static-audit tests for Zhihu Hackathon S3 Workstream A (P0-1, P0-8, P1-2, P1-3, P1-9):
// Run: KANSHAN_DB=:memory: npx tsx --test scripts/s3-honest-demo-ui.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  DEMO_AGENT_SCENARIOS,
  DEMO_TRUSTED_AI_STAGES,
  interpolateDemoTemplate,
} from "../src/lib/home/demoScript";
import { MARKETS, findMarket, getMarketNotes } from "../src/lib/home/markets";
import { T } from "../src/components/home/i18n";
import { LANGS } from "../src/lib/home/types";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("P0-1: demoScript.ts contains ZERO hard-coded Zhihu counts and uses honest deterministic replay copy", () => {
  const demoSrc = readSrc("src/lib/home/demoScript.ts");

  for (const forbidden of [
    "通过 2 条",
    "通过 **2 条**",
    "拦截 3 条",
    "拦截未核实/软广 3 条",
    "拦截未核实/软广 **3 条**",
    "知乎 2✓/3🛡",
    "Zhihu 2✓/3🛡",
    "2 Verbatim Quotes Verified",
    "已为你实时操刀完成",
  ]) {
    assert.ok(!demoSrc.includes(forbidden), `demoScript.ts must NOT contain hard-coded/misleading string: ${forbidden}`);
  }

  // Honest replay phrasing present across DEMO_AGENT_SCENARIOS
  const intro = DEMO_AGENT_SCENARIOS.find((s) => s.id === "intro_full")!;
  assert.ok(intro.assistantReply["zh-Hans"].includes("已按真实引擎计算并演示完成"));
  assert.ok(intro.assistantReply["zh-Hans"].includes("{zhihuGateSummary}"));
  assert.ok(intro.auditEngine["zh-Hans"].includes("{zhihuGateShort}"));

  // Interpolating without live Zhihu vars defaults honestly to offline self-check (zero fake numbers)
  const renderedOffline = interpolateDemoTemplate(intro.assistantReply["zh-Hans"], {
    total: "SGD 15,800",
    delta: "+SGD 400",
    boards: 12,
    yieldPct: 84,
    cabCount: 4,
  });
  assert.ok(renderedOffline.includes("离线核验闸门自检"));
  assert.ok(!renderedOffline.includes("通过 2 条"));
  assert.ok(!renderedOffline.includes("拦截 3 条"));

  // DEMO_TRUSTED_AI_STAGES has no hard-coded counts and full 4-language copy
  for (const stage of DEMO_TRUSTED_AI_STAGES) {
    for (const lang of LANGS) {
      assert.ok(!stage.title[lang].includes("通过 2 条"));
      assert.ok(!stage.title[lang].includes("3 条"));
      assert.ok(!stage.title[lang].includes("@auto"));
    }
  }
});

test("P0-1: Studio.tsx removes ALL fabricated number floors, removes misleading live-AI wording, and wires Real-AI CTA", () => {
  const studioSrc = readSrc("src/components/home/Studio.tsx");

  // Zero fabricated number floors
  for (const forbidden of [
    "Math.max(8,",
    "?? 86",
    "Math.max(4, demoElec",
    "Math.max(2, crossings",
    "Math.max(1, cabCount",
    "正在联动 3D 执行设计工具",
    "看山师傅实时执行",
    "通过 2 条",
    "拦截 3 条",
    "知乎 2✓/3🛡",
  ]) {
    assert.ok(!studioSrc.includes(forbidden), `Studio.tsx must NOT contain fabricated/misleading pattern: ${forbidden}`);
  }

  // Honest replay copy & real fallback marker "—"
  assert.ok(studioSrc.includes("演示回放 · 数值来自真实确定性引擎（非实时大模型）"));
  assert.ok(studioSrc.includes("已按真实引擎计算并演示完成"));
  assert.ok(studioSrc.includes("知乎原话逐字核对与软广过滤已启用（离线预览示例）"));
  assert.ok(studioSrc.includes('cabBom ? cabBom.layout.totalSheets : "—"'));
  assert.ok(studioSrc.includes('cabBom ? Math.round(cabBom.layout.overallUtilizationPct) : "—"'));

  // High-contrast "Run with Real AI" CTA opens AuthModal for guests and clones via /clone (never calls /api/auth/judge-session)
  assert.ok(studioSrc.includes("▶ 用真实 AI 跑一次（克隆独立示范屋）"));
  assert.ok(!studioSrc.includes("/api/auth/judge-session"));
  assert.ok(studioSrc.includes("gateGuest("));
  assert.ok(studioSrc.includes("/clone"));
  assert.ok(studioSrc.includes("aiPrompt"));
  assert.ok(studioSrc.includes('data-testid="demo-run-real-ai-btn"'));
  assert.ok(studioSrc.includes('data-testid="demo-completion-real-ai-btn"'));
});

test("P0-8: layout.tsx, OG image, Homepage Hero copy, and honest AI advisor branding (no misleading Liu Kanshan IP)", () => {
  const layoutSrc = readSrc("src/app/layout.tsx");
  const notFoundSrc = readSrc("src/app/not-found.tsx");
  const kanshanSrc = readSrc("src/components/home/Kanshan.tsx");
  const i18nSrc = readSrc("src/components/home/i18n.ts");

  // HTML lang + S3 metadata + OG/Twitter cards (supports SSR dynamic htmlLangAttr with zh-Hans/zh-CN default)
  assert.ok(
    layoutSrc.includes('<html lang="zh-CN">') ||
      (layoutSrc.includes("<html lang={htmlLangAttr(initialLang)}>") &&
        layoutSrc.includes('resolveServerLang(undefined, "zh-Hans")')),
    'layout.tsx must set <html lang="zh-CN"> or dynamic htmlLangAttr(initialLang) defaulting to zh-Hans',
  );
  assert.ok(!layoutSrc.includes('<html lang="en">'));
  assert.ok(layoutSrc.includes("看山家装"));
  assert.ok(layoutSrc.includes("佛山源头工厂直供"));
  assert.ok(layoutSrc.includes("同步支持国内家装"));
  assert.ok(layoutSrc.includes("openGraph"));
  assert.ok(layoutSrc.includes("twitter"));
  assert.ok(fs.existsSync(path.join(ROOT, "public/og-s3.png")), "public/og-s3.png must exist");

  // Homepage S3 Hero thesis in all 4 languages
  assert.ok(T.heroHeadline["zh-Hans"].includes("新加坡/海外 3D 配家 ⇄ 佛山工厂直供，知乎原话核验避坑"));
  assert.ok(T.heroSubtitle["zh-Hans"].includes("AI 只做设计决策"));
  assert.ok(T.heroSubtitle["zh-Hans"].includes("同步支持国内家装"));
  for (const key of ["heroEyebrow", "heroHeadline", "heroSubtitle", "kanshan", "kanshanIntro", "kanshanIntroCn"] as const) {
    for (const lang of LANGS) {
      assert.ok(T[key][lang].trim().length > 0 && !T[key][lang].includes("@auto"), `${key}.${lang} must be filled`);
    }
  }

  // No misleading Liu Kanshan IP self-identification on geometric sparkle icon
  assert.ok(!notFoundSrc.includes('alt="刘看山"'));
  assert.ok(notFoundSrc.includes('alt="看山家装"'));
  assert.ok(!i18nSrc.includes("知乎的刘看山"));
  assert.ok(!i18nSrc.includes("Zhihu's Liu Kanshan"));
  assert.ok(!i18nSrc.includes("知乎嘅劉看山"));
  assert.ok(!i18nSrc.includes("知乎の劉看山"));
  assert.ok(T.kanshan["zh-Hans"].includes("看山家装 AI 顾问"));
  assert.ok(kanshanSrc.includes("看山家装"));
});

test("P1-2 & P1-3: Reverse-UGC questionsFor() loop surfaced in Studio.tsx and Popularity Award Funnel on Homepage & Demo Step 8", () => {
  const studioSrc = readSrc("src/components/home/Studio.tsx");
  const homesSrc = readSrc("src/components/home/HomesPage.tsx");

  // Reverse-UGC loop in Studio
  assert.ok(studioSrc.includes("反向回流知乎社区 · 用你的真实预算与实测数据回答知乎问题"));
  assert.ok(studioSrc.includes("/zhihu?questions=1"));
  assert.ok(studioSrc.includes('data-testid="zhihu-reverse-ugc-card"'));

  // Popularity Award Funnel on both Homepage and Demo Step 8 completion bar
  const projectUrl = "https://www.zhihu.com/hackathon/project/30210?activity_code=zhihu_hackathon_2026_p3";
  assert.ok(homesSrc.includes(projectUrl), "HomesPage.tsx must link to published Zhihu S3 project page");
  assert.ok(homesSrc.includes("知乎黑客松 S3 参赛作品 · 去作品页点赞评论 / 体验反馈 ↗"));
  assert.ok(studioSrc.includes(projectUrl), "Studio.tsx Demo completion must link to published Zhihu S3 project page");
  assert.ok(studioSrc.includes("知乎黑客松 S3 参赛作品 · 去作品页点赞评论 / 体验反馈 ↗"));
});

test("P1-9: MARKETS preserves CN domestic entry & order untouched, and provides transparent tariffNote & benchmarkNote", () => {
  // CN MUST remain at index 1 right after SG (untouched ordering!)
  assert.equal(MARKETS[0].code, "SG");
  assert.equal(MARKETS[1].code, "CN");
  assert.ok(findMarket("CN"), "CN Mainland China domestic market must remain intact");

  for (const m of MARKETS) {
    const notes = getMarketNotes(m.code);
    assert.ok(notes, `getMarketNotes(${m.code}) must return metadata`);
    for (const lang of LANGS) {
      assert.ok(m.tariffNote[lang].trim().length > 8, `${m.code}.tariffNote.${lang} missing`);
      assert.ok(m.benchmarkNote[lang].trim().length > 8, `${m.code}.benchmarkNote.${lang} missing`);
      assert.ok(!m.tariffNote[lang].includes("@auto"));
      assert.ok(!m.benchmarkNote[lang].includes("@auto"));
    }
  }

  // Specific audit requirements for US 25% tariff & SG benchmark range
  const us = findMarket("US")!;
  assert.equal(us.dutyFurniture, 0.25);
  assert.ok(us.tariffNote["zh-Hans"].includes("估算示意") && us.tariffNote["zh-Hans"].includes("2026"));

  const sg = findMarket("SG")!;
  assert.ok(sg.benchmarkNote["zh-Hans"].includes("行业估算示意区间"));
  assert.ok(sg.tariffNote["zh-Hans"].includes("9% GST"));

  const studioSrc = readSrc("src/components/home/Studio.tsx");
  assert.ok(studioSrc.includes('data-testid="market-benchmark-note"'));
});
