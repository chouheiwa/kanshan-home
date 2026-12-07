// Item #186: Unit & SSR render verification for GitHub MIT Open Source highlights on homepage, help & login.
// Run: npx tsx --test scripts/homepage-oss-highlight.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthProvider } from "../src/components/auth/AuthProvider";
import HomesPage from "../src/components/home/HomesPage";
import { LangProvider } from "../src/components/home/langContext";
import { LANGS } from "../src/lib/home/types";
import { GITHUB_REPO_SHORT, GITHUB_REPO_URL, OSS_COPY, OSS_LICENSE_NAME } from "../src/lib/openSource";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const FORBIDDEN_BRAND_PATTERN =
  /酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|Sims-style|シムズ|\bBlender\b/i;

test("Item #186: shared openSource.ts constants and 4-language MIT/GitHub copy are complete and brand-clean", () => {
  assert.equal(GITHUB_REPO_URL, "https://github.com/chouheiwa/kanshan-home");
  assert.equal(GITHUB_REPO_SHORT, "github.com/chouheiwa/kanshan-home");
  assert.equal(OSS_LICENSE_NAME, "MIT");

  assert.equal(OSS_COPY["zh-Hans"].heroBadge, "MIT 开源 · GitHub ↗");
  assert.equal(OSS_COPY["zh-Hans"].navLabel, "开源源码");
  assert.equal(OSS_COPY["zh-Hant"].heroBadge, "MIT 開源 · GitHub ↗");
  assert.equal(OSS_COPY["zh-Hant"].navLabel, "開源碼");
  assert.equal(OSS_COPY.en.heroBadge, "MIT Open Source · GitHub ↗");
  assert.equal(OSS_COPY.en.navLabel, "GitHub");
  assert.equal(OSS_COPY.ja.heroBadge, "MIT オープンソース · GitHub ↗");
  assert.equal(OSS_COPY.ja.navLabel, "GitHub");

  for (const lang of LANGS) {
    const c = OSS_COPY[lang];
    assert.ok(c.heroBadge.includes("MIT") && c.heroBadge.includes("GitHub"), `heroBadge[${lang}] must mention MIT and GitHub`);
    assert.ok(c.footerLinkText.includes("MIT") && c.footerLinkText.includes(GITHUB_REPO_SHORT), `footerLinkText[${lang}] must include MIT and repo path`);
    assert.ok(c.navLabel.trim().length >= 2, `navLabel[${lang}] must be non-empty`);
    assert.ok(c.footerPlazaLabel.trim().length > 4, `footerPlazaLabel[${lang}] must be non-empty`);
  }

  const ossSrc = readSrc("src/lib/openSource.ts");
  assert.equal(FORBIDDEN_BRAND_PATTERN.test(ossSrc), false, "openSource.ts must contain zero competitor brand terms");
});

test("Item #186: HomesPage SSR markup renders GitHub MIT highlights in Hero, Topbar, and Footer across all 4 languages", () => {
  for (const lang of LANGS) {
    const html = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        children: React.createElement(LangProvider, {
          initialLang: lang,
          children: React.createElement(HomesPage),
        }),
      }),
    );

    // Must render the canonical GitHub repository URL in all 3 entry points
    const repoLinkMatches = html.match(/href="https:\/\/github\.com\/chouheiwa\/kanshan-home"/g) ?? [];
    assert.ok(
      repoLinkMatches.length >= 3,
      `Expected >= 3 GitHub repo links on HomesPage (${lang}), found ${repoLinkMatches.length}`,
    );

    // Must include all 3 dedicated testids + parallel Zhihu S3 link in footer
    assert.match(html, /data-testid="hero-github-oss-badge"/, `Missing hero OSS badge (${lang})`);
    assert.match(html, /data-testid="nav-github-oss-link"/, `Missing nav OSS link (${lang})`);
    assert.match(html, /data-testid="footer-oss-card"/, `Missing footer OSS card (${lang})`);
    assert.match(html, /data-testid="footer-github-oss-link"/, `Missing footer OSS link (${lang})`);
    assert.match(html, /data-testid="footer-zhihu-s3-link"/, `Missing footer Zhihu S3 link (${lang})`);

    // Must render localized MIT & GitHub labels
    assert.ok(html.includes(OSS_COPY[lang].heroBadge), `Rendered HTML (${lang}) must include heroBadge`);
    assert.ok(html.includes(OSS_COPY[lang].navLabel), `Rendered HTML (${lang}) must include navLabel`);
    assert.ok(html.includes(OSS_COPY[lang].footerLinkText), `Rendered HTML (${lang}) must include footerLinkText`);
    assert.ok(html.includes(OSS_COPY[lang].footerPlazaLabel), `Rendered HTML (${lang}) must include footerPlazaLabel`);
  }
});

test("Item #186: all external GitHub OSS links use target=_blank + rel=noopener noreferrer and CSS defines responsive & reduced-motion guards", () => {
  for (const relPath of [
    "src/components/home/HomesPage.tsx",
    "src/components/home/HelpPage.tsx",
    "src/components/home/LoginPage.tsx",
  ]) {
    const src = readSrc(relPath);
    assert.match(src, /from\s+"@\/lib\/openSource"/, `${relPath} must import shared openSource constants`);
    const githubAnchorBlocks = src.match(/<a\b[^>]*href=\{GITHUB_REPO_URL\}[\s\S]*?>/g) ?? [];
    assert.ok(githubAnchorBlocks.length >= 1, `${relPath} must contain at least one GITHUB_REPO_URL anchor`);
    for (const tag of githubAnchorBlocks) {
      assert.match(tag, /target="_blank"/, `${relPath} GitHub link must open in new tab`);
      assert.match(tag, /rel="noopener noreferrer"/, `${relPath} GitHub link must set rel="noopener noreferrer"`);
    }
  }

  const css = readSrc("src/app/globals.css");
  assert.match(css, /\.kh-oss-chip-hero\s*\{/);
  assert.match(css, /\.kh-nav-oss-pill\s*\{/);
  assert.match(css, /\.kh-nav\.kh-nav-cinema\.is-dark-glass\s+\.kh-nav-oss-pill\s*\{/);
  assert.match(css, /\.kh-footer-oss-card\s*\{/);
  assert.match(css, /@media\s*\(max-width:\s*1120px\)[\s\S]*?\.kh-nav-oss-label\s*\{\s*display:\s*none;/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.kh-oss-pulse-dot/);
});
