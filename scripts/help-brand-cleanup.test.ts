// Item #174: Unit guard tests for /help public copy accuracy & site-wide third-party brand cleanup.
// Run: npx tsx --test scripts/help-brand-cleanup.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  filterHelpFeatures,
  HELP_CATEGORIES,
  HELP_FAQS,
  HELP_FEATURES,
  HELP_PROMPTS,
  HELP_STEPS,
} from "../src/components/home/helpData";
import { T } from "../src/components/home/i18n";
import { LANGS } from "../src/lib/home/types";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const FORBIDDEN_MCP_PATTERN =
  /npm run mcp|scripts\/mcp-server\.ts|本地\s*MCP|Local\s*MCP|ローカルMCP|Claude Desktop|\bClaude\b|\bCursor\b|数据全部保存在本地|local SQLite|ローカルDB/i;

const FORBIDDEN_BRAND_PATTERN =
  /酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|Sims-style|SIMS-STYLE|シムズ|\bBlender\b|免密评委/i;

test("Item #174: /help data & metadata contain zero local MCP, Claude/Cursor, or third-party brand strings", () => {
  const serializedHelp = JSON.stringify({
    HELP_STEPS,
    HELP_CATEGORIES,
    HELP_FEATURES,
    HELP_PROMPTS,
    HELP_FAQS,
  });

  assert.equal(
    FORBIDDEN_MCP_PATTERN.test(serializedHelp),
    false,
    "helpData.ts must contain zero local MCP / Claude / Cursor / local SQLite references",
  );
  assert.equal(
    FORBIDDEN_BRAND_PATTERN.test(serializedHelp),
    false,
    "helpData.ts must contain zero third-party brand or outdated legacy engine references",
  );

  const helpPageSrc = readSrc("src/app/help/page.tsx");
  assert.equal(FORBIDDEN_MCP_PATTERN.test(helpPageSrc), false, "src/app/help/page.tsx metadata must not mention MCP");
  assert.equal(
    FORBIDDEN_BRAND_PATTERN.test(helpPageSrc),
    false,
    "src/app/help/page.tsx metadata must not mention third-party brands",
  );

  // All help* keys in i18n.ts across all 4 languages
  const helpI18nEntries = Object.entries(T).filter(([key]) => key.startsWith("help"));
  assert.ok(helpI18nEntries.length >= 15, "Expected help* i18n keys");
  for (const [key, dict] of helpI18nEntries) {
    for (const lang of LANGS) {
      const value = dict[lang];
      assert.equal(
        /\bMCP\b/i.test(value) || FORBIDDEN_MCP_PATTERN.test(value),
        false,
        `i18n key ${key}[${lang}] must not mention MCP: ${value}`,
      );
      assert.equal(
        FORBIDDEN_BRAND_PATTERN.test(value),
        false,
        `i18n key ${key}[${lang}] must not mention third-party brands: ${value}`,
      );
    }
  }

  // Backend MCP script itself must remain intact on disk
  assert.equal(
    fs.existsSync(path.join(ROOT, "scripts/mcp-server.ts")),
    true,
    "scripts/mcp-server.ts must not be deleted",
  );
});

test("Item #174: /help includes refreshed AI Copilot, cloud-sync FAQ, and newly launched flagship modules", () => {
  assert.equal(HELP_FEATURES.some((f) => f.id === "ai-copilot-mcp"), false, "old ai-copilot-mcp id should be replaced");
  const copilot = HELP_FEATURES.find((f) => f.id === "ai-copilot");
  assert.ok(copilot, "ai-copilot feature card must exist");
  assert.match(copilot.title["zh-Hans"], /看山师傅 AI 副驾/);
  assert.match(copilot.title["zh-Hans"], /25\+/);

  // New launched feature cards exist & are searchable
  for (const expectedId of [
    "laser-measure-wall-brush",
    "kids-room-air",
    "pet-friendly-home",
    "construction-command",
  ]) {
    assert.ok(
      HELP_FEATURES.some((f) => f.id === expectedId),
      `Expected newly launched feature card in /help: ${expectedId}`,
    );
  }

  assert.ok(filterHelpFeatures("激光测距", "all", "zh-Hans").some((f) => f.id === "laser-measure-wall-brush"));
  assert.ok(filterHelpFeatures("鱼骨拼", "all", "zh-Hans").some((f) => f.id === "laser-measure-wall-brush"));
  assert.ok(filterHelpFeatures("甲醛", "all", "zh-Hans").some((f) => f.id === "kids-room-air"));
  assert.ok(filterHelpFeatures("宠物友好", "all", "zh-Hans").some((f) => f.id === "pet-friendly-home"));
  assert.ok(filterHelpFeatures("施工控费", "all", "zh-Hans").some((f) => f.id === "construction-command"));
  assert.ok(filterHelpFeatures("自动过滤户外", "all", "zh-Hans").some((f) => f.id === "floorplan-import"));

  // Cloud-sync FAQ replaces old MCP FAQ
  assert.equal(HELP_FAQS.some((q) => q.id === "faq-mcp"), false, "old faq-mcp must be removed");
  const cloudFaq = HELP_FAQS.find((q) => q.id === "faq-cloud-sync");
  assert.ok(cloudFaq, "faq-cloud-sync must exist");
  assert.match(cloudFaq.question["zh-Hans"], /保存在哪里/);
  assert.match(cloudFaq.answer["zh-Hans"], /知乎账号一键登录/);
});

test("Item #174: Homepage, Bento showcase, and wallEdit source string contain zero third-party brand names", () => {
  const homesSrc = readSrc("src/components/home/HomesPage.tsx");
  const bentoSrc = readSrc("src/components/home/HeroBentoShowcase.tsx");
  const wallEditSrc = readSrc("src/lib/home/wallEdit.ts");

  for (const [label, src] of [
    ["HomesPage.tsx", homesSrc],
    ["HeroBentoShowcase.tsx", bentoSrc],
  ] as const) {
    assert.equal(
      /模拟人生|模擬人生|The Sims|Sims-style|SIMS-STYLE|シムズ|酷家乐|酷家樂/.test(src),
      false,
      `${label} must not contain third-party brand terms`,
    );
  }

  assert.match(homesSrc, /自由家具尺码测距/);
  assert.match(homesSrc, /实时拖拉自定义家具尺码测距/);
  assert.match(bentoSrc, /自由家具卖场尺码模拟器/);
  assert.match(bentoSrc, /03 · INTERACTIVE CLEARANCE ENGINE/);
  assert.equal(
    /Kujiale-style Free Wall Editor/.test(wallEditSrc),
    false,
    "wallEdit.ts fallback floorplan source must not contain competitor brand name",
  );
});
