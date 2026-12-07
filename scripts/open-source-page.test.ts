// Item #198: Unit & SSR tests for /open-source credits page, verified package.json sync,
// 4-language completeness, brand compliance, and all 4 site-wide navigation entries.
// Run: npx tsx --test scripts/open-source-page.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthProvider } from "../src/components/auth/AuthProvider";
import HelpPage from "../src/components/home/HelpPage";
import HomesPage from "../src/components/home/HomesPage";
import LoginPage from "../src/components/home/LoginPage";
import OpenSourceCreditsPage from "../src/components/home/OpenSourceCreditsPage";
import { LangProvider } from "../src/components/home/langContext";
import { LANGS } from "../src/lib/home/types";
import {
  GITHUB_LICENSE_URL,
  GITHUB_REPO_URL,
  OPEN_SOURCE_PAGE_PATH,
  OSS_COPY,
} from "../src/lib/openSource";
import {
  DIRECT_DEPENDENCIES,
  filterDirectDependencies,
  getAllCuratedNpmPackages,
  getOpenSourceStats,
  OPEN_SOURCE_CATEGORIES,
  OPEN_SOURCE_INSPIRATIONS,
  OPEN_SOURCE_PAGE_COPY,
} from "../src/lib/openSourceCredits";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const pkgJson = JSON.parse(readSrc("package.json")) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const FORBIDDEN_BRAND_PATTERN =
  /酷家乐|酷家樂|Coohom|Kujiale|模拟人生|模擬人生|The Sims|Sims-style|シムズ|\bBlender\b|住小帮|土巴兔|三维家|躺平设计家|SketchUp|AutoCAD|立邦|多乐士|多樂士|Nippon|Dulux/i;

const VALID_LICENSE_PATTERN =
  /^(MIT|Apache-2\.0|ISC|Zlib|BSD-3-Clause|OFL-1\.1|CC0-1\.0|Public Domain|Realsee SDK License)(\s*\/\s*(MIT|Apache-2\.0|ISC|Zlib|BSD-3-Clause|OFL-1\.1|CC0-1\.0|Public Domain))*$/;

test("Item #198: every curated npm item exists in real package.json (zero fabricated packages)", () => {
  const realDeps = new Set([
    ...Object.keys(pkgJson.dependencies ?? {}),
    ...Object.keys(pkgJson.devDependencies ?? {}),
  ]);

  const curatedNpmPkgs = getAllCuratedNpmPackages();
  assert.ok(curatedNpmPkgs.length >= 14, `Expected >= 14 curated npm packages, got ${curatedNpmPkgs.length}`);

  for (const pkgName of curatedNpmPkgs) {
    assert.ok(
      realDeps.has(pkgName),
      `Curated npm package "${pkgName}" does NOT exist in package.json!`,
    );
  }

  for (const cat of OPEN_SOURCE_CATEGORIES) {
    for (const item of cat.items) {
      if (item.kind === "npm") {
        assert.ok(
          item.npmPackages && item.npmPackages.length > 0,
          `Curated item "${item.id}" has kind="npm" but is missing npmPackages array`,
        );
      }
      assert.match(item.url, /^https:\/\//, `Item "${item.id}" must use https URL`);
      assert.match(
        item.license,
        VALID_LICENSE_PATTERN,
        `Item "${item.id}" has unexpected license label: ${item.license}`,
      );
    }
  }
});

test("Item #198: DIRECT_DEPENDENCIES covers 100% of package.json dependencies and devDependencies with valid licenses", () => {
  const pkgDeps = pkgJson.dependencies ?? {};
  const pkgDevDeps = pkgJson.devDependencies ?? {};

  const directMap = new Map(DIRECT_DEPENDENCIES.map((d) => [d.name, d]));

  for (const [name, version] of Object.entries(pkgDeps)) {
    const entry = directMap.get(name);
    assert.ok(entry, `Missing runtime dependency "${name}" in DIRECT_DEPENDENCIES`);
    assert.equal(entry.scope, "dependencies");
    assert.equal(entry.version, version);
    assert.match(entry.license, VALID_LICENSE_PATTERN, `Invalid license for ${name}: ${entry.license}`);
    assert.match(entry.url, /^https:\/\//, `Invalid URL for ${name}: ${entry.url}`);
  }

  for (const [name, version] of Object.entries(pkgDevDeps)) {
    const entry = directMap.get(name);
    assert.ok(entry, `Missing devDependency "${name}" in DIRECT_DEPENDENCIES`);
    assert.equal(entry.scope, "devDependencies");
    assert.equal(entry.version, version);
    assert.match(entry.license, VALID_LICENSE_PATTERN, `Invalid license for ${name}: ${entry.license}`);
    assert.match(entry.url, /^https:\/\//, `Invalid URL for ${name}: ${entry.url}`);
  }

  const stats = getOpenSourceStats();
  assert.equal(stats.runtimeCount, Object.keys(pkgDeps).length);
  assert.equal(stats.devCount, Object.keys(pkgDevDeps).length);
  assert.equal(stats.totalDirectCount, Object.keys(pkgDeps).length + Object.keys(pkgDevDeps).length);

  // Filter helpers work cleanly
  const apacheDeps = filterDirectDependencies("", "all", "Apache-2.0", "zh-Hans");
  assert.ok(apacheDeps.some((d) => d.name === "sharp"));
  assert.ok(apacheDeps.some((d) => d.name === "pdfjs-dist"));
  const threeSearch = filterDirectDependencies("three", "dependencies", "all", "en");
  assert.ok(threeSearch.some((d) => d.name === "three"));
  assert.ok(threeSearch.every((d) => d.scope === "dependencies"));
});

test("Item #198: 4-language copy is complete, non-empty, and 100% brand-clean across all open-source modules", () => {
  for (const lang of LANGS) {
    const pageCopy = OPEN_SOURCE_PAGE_COPY[lang];
    for (const [k, v] of Object.entries(pageCopy)) {
      assert.ok(typeof v === "string" && v.trim().length > 0, `OPEN_SOURCE_PAGE_COPY.${lang}.${k} must be non-empty`);
      assert.equal(FORBIDDEN_BRAND_PATTERN.test(v), false, `Competitor term in OPEN_SOURCE_PAGE_COPY.${lang}.${k}`);
    }

    const oss = OSS_COPY[lang];
    assert.ok(oss.creditsNavLabel.trim().length > 0, `OSS_COPY.${lang}.creditsNavLabel must be non-empty`);
    assert.ok(oss.creditsLinkLabel.trim().length > 0, `OSS_COPY.${lang}.creditsLinkLabel must be non-empty`);
    assert.ok(oss.creditsCardCta.trim().length > 0, `OSS_COPY.${lang}.creditsCardCta must be non-empty`);

    for (const cat of OPEN_SOURCE_CATEGORIES) {
      assert.ok(cat.title[lang].trim().length > 0);
      assert.ok(cat.subtitle[lang].trim().length > 0);
      assert.equal(FORBIDDEN_BRAND_PATTERN.test(cat.title[lang]), false);
      assert.equal(FORBIDDEN_BRAND_PATTERN.test(cat.subtitle[lang]), false);
      for (const item of cat.items) {
        assert.ok(item.role[lang].trim().length > 4, `Item ${item.id} role[${lang}] too short`);
        assert.equal(FORBIDDEN_BRAND_PATTERN.test(item.role[lang]), false, `Competitor term in item ${item.id}`);
      }
    }

    for (const dep of DIRECT_DEPENDENCIES) {
      assert.ok(dep.purpose[lang].trim().length > 3, `Dependency ${dep.name} purpose[${lang}] too short`);
      assert.equal(FORBIDDEN_BRAND_PATTERN.test(dep.purpose[lang]), false, `Competitor term in dep ${dep.name}`);
    }

    for (const insp of OPEN_SOURCE_INSPIRATIONS) {
      assert.ok(insp.direction[lang].trim().length > 8, `Inspiration ${insp.id} direction[${lang}] too short`);
      assert.equal(FORBIDDEN_BRAND_PATTERN.test(insp.direction[lang]), false, `Competitor term in inspiration ${insp.id}`);
      if (insp.licenseLabel) {
        assert.ok(insp.licenseLabel[lang].trim().length > 3, `Inspiration ${insp.id} licenseLabel[${lang}] empty`);
        assert.equal(FORBIDDEN_BRAND_PATTERN.test(insp.licenseLabel[lang]), false);
      }
    }
  }

  for (const rel of [
    "src/lib/openSource.ts",
    "src/lib/openSourceCredits.ts",
    "src/app/open-source/page.tsx",
    "src/components/home/OpenSourceCreditsPage.tsx",
  ]) {
    const src = readSrc(rel);
    assert.equal(FORBIDDEN_BRAND_PATTERN.test(src), false, `${rel} must contain zero competitor brand terms`);
  }
});

test("Item #198: /open-source route exists and SSR renders all 5 categories, direct deps table & MIT links across 4 languages", () => {
  const routePath = path.join(ROOT, "src/app/open-source/page.tsx");
  assert.equal(fs.existsSync(routePath), true, "src/app/open-source/page.tsx must exist");
  assert.equal(OPEN_SOURCE_PAGE_PATH, "/open-source");

  for (const lang of LANGS) {
    const html = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        children: React.createElement(LangProvider, {
          initialLang: lang,
          children: React.createElement(OpenSourceCreditsPage),
        }),
      }),
    );

    assert.match(html, /data-testid="open-source-page"/);
    assert.match(html, /data-testid="oss-hero-mit-badge"/);
    assert.match(html, /data-testid="oss-stats-strip"/);
    assert.match(html, /data-testid="oss-deps-table"/);
    assert.match(html, /data-testid="oss-mit-contribute-card"/);
    assert.ok(html.includes(GITHUB_REPO_URL), `Missing GitHub repo URL on /open-source (${lang})`);
    assert.ok(html.includes(GITHUB_LICENSE_URL), `Missing MIT license URL on /open-source (${lang})`);

    for (const cat of OPEN_SOURCE_CATEGORIES) {
      assert.ok(
        html.includes(`data-testid="oss-category-${cat.id}"`),
        `Missing category ${cat.id} on /open-source (${lang})`,
      );
    }

    assert.match(html, /data-testid="oss-inspirations-section"/, `Missing inspirations section (${lang})`);
    assert.match(html, /data-testid="oss-cleanroom-compliance-card"/, `Missing clean-room compliance card (${lang})`);
    for (const insp of OPEN_SOURCE_INSPIRATIONS) {
      assert.ok(
        html.includes(`data-testid="oss-insp-card-${insp.id}"`),
        `Missing inspiration card ${insp.id} on /open-source (${lang})`,
      );
      assert.ok(html.includes(insp.url), `Missing inspiration URL ${insp.url} on /open-source (${lang})`);
    }

    for (const depName of Object.keys(pkgJson.dependencies ?? {})) {
      assert.ok(
        html.includes(`data-dep-name="${depName}"`),
        `Missing runtime dep row ${depName} on /open-source (${lang})`,
      );
    }
  }
});

test("Item #198: all 4 site-wide entries (Homepage topbar, Homepage footer, /help, /login) link to /open-source", () => {
  for (const lang of LANGS) {
    const homeHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        children: React.createElement(LangProvider, {
          initialLang: lang,
          children: React.createElement(HomesPage),
        }),
      }),
    );
    assert.match(homeHtml, /data-testid="nav-open-source-link"/, `Missing homepage topbar /open-source link (${lang})`);
    assert.match(homeHtml, /data-testid="footer-open-source-credits-link"/, `Missing homepage footer card /open-source CTA (${lang})`);
    assert.match(homeHtml, /data-testid="footer-meta-open-source-link"/, `Missing homepage footer meta /open-source link (${lang})`);
    assert.ok(homeHtml.includes('href="/open-source"'), `Homepage (${lang}) missing href="/open-source"`);

    const helpHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        children: React.createElement(LangProvider, {
          initialLang: lang,
          children: React.createElement(HelpPage),
        }),
      }),
    );
    assert.match(helpHtml, /data-testid="help-nav-open-source-link"/, `Missing /help topbar /open-source link (${lang})`);
    assert.match(helpHtml, /data-testid="help-footer-open-source-link"/, `Missing /help footer /open-source link (${lang})`);

    const loginHtml = renderToStaticMarkup(
      React.createElement(AuthProvider, {
        children: React.createElement(LangProvider, {
          initialLang: lang,
          children: React.createElement(LoginPage, { initialUser: null, nextPath: "/" }),
        }),
      }),
    );
    assert.match(loginHtml, /data-testid="login-open-source-link"/, `Missing /login /open-source link (${lang})`);
    assert.ok(loginHtml.includes('href="/open-source"'), `/login (${lang}) missing href="/open-source"`);
  }
});

test("Item #198 follow-up: all 9 verified architectural inspirations & EasyTile clean-room compliance guardrail are accurate", () => {
  assert.equal(OPEN_SOURCE_INSPIRATIONS.length, 9, "Expected exactly 9 verified architectural inspiration entries");

  const expectedRepos = [
    ["laurent512/opencalque", "https://github.com/laurent512/opencalque", "MIT"],
    ["HexNinja555/opentakeoff", "https://github.com/HexNinja555/opentakeoff", "Apache-2.0"],
    ["egmalt/house-planner", "https://github.com/egmalt/house-planner", "MIT"],
    ["RajwanYair/WoodworkingShop", "https://github.com/RajwanYair/WoodworkingShop", "MIT"],
    ["pascalorg/editor", "https://github.com/pascalorg/editor", "MIT"],
    ["estimatorsuite/construction-calculators", "https://github.com/estimatorsuite/construction-calculators", "MIT"],
    ["zx029w/zhuangxiu-skills", "https://github.com/zx029w/zhuangxiu-skills", "MIT"],
    ["jingguanzhang/EasyTile", "https://github.com/jingguanzhang/EasyTile", "仅产品交互启发 / 零代码复用"],
    ["polyhaven.com", "https://polyhaven.com", "CC0-1.0"],
  ] as const;

  for (const [slug, url, license] of expectedRepos) {
    const found = OPEN_SOURCE_INSPIRATIONS.find((i) => i.repoSlug === slug);
    assert.ok(found, `Missing expected inspiration entry: ${slug}`);
    assert.equal(found.url, url, `Unexpected URL for ${slug}`);
    assert.equal(found.license, license, `Unexpected license for ${slug}`);
  }

  const easyTile = OPEN_SOURCE_INSPIRATIONS.find((i) => i.repoSlug === "jingguanzhang/EasyTile");
  assert.ok(easyTile);
  assert.equal(easyTile.licenseKind, "inspiration-only");
  assert.equal(easyTile.cleanRoomBuilt, true);
  assert.match(easyTile.kanshanModule, /src\/lib\/home\/tiling\//);
  assert.match(easyTile.direction["zh-Hans"], /零复制.*净室自研/);
});
