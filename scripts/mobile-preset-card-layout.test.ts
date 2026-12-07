import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");

function extractBlock(source: string, selectorRegex: RegExp): string {
  const m = source.match(selectorRegex);
  assert.ok(m, `Expected CSS block matching ${selectorRegex}`);
  return m[0];
}

test("mobile preset cards: grid containers declare grid-auto-rows: max-content so WebKit never crushes rows", () => {
  const estateGrid = extractBlock(css, /\.estate-lib-grid\s*\{[^}]+\}/);
  assert.match(estateGrid, /grid-auto-rows:\s*max-content\s*;/);

  const quickGrid = extractBlock(css, /\.nh-quick-grid\s*\{[^}]+\}/);
  assert.match(quickGrid, /grid-auto-rows:\s*max-content\s*;/);
});

test("mobile preset cards: .nh-plan-card-wrap and inner buttons prevent WebKit flex-shrink & vertical clipping", () => {
  const wrap = extractBlock(css, /\.nh-plan-card-wrap\s*\{[^}]+\}/);
  assert.match(wrap, /min-height:\s*max-content\s*;/);
  assert.match(wrap, /overflow:\s*visible\s*;/);

  const btn = extractBlock(css, /\.nh-plan-card-wrap\s*>\s*button\.sample\s*\{[^}]+\}/);
  assert.match(btn, /flex:\s*1\s+0\s+auto\s*;/, "Must use flex: 1 0 auto instead of flex: 1 (1 1 0%) to avoid WebKit button collapse");
  assert.match(btn, /align-items:\s*stretch\s*;/);

  const rowBetween = extractBlock(css, /\.nh-plan-card-wrap\s*>\s*button\.sample\s+\.row-between\s*\{[^}]+\}/);
  assert.match(rowBetween, /width:\s*100%\s*;/, "Header row inside <button> must explicitly stretch to 100% width on iOS WebKit");

  const quickBtn = extractBlock(css, /\.nh-card-quick-btn\s*\{[^}]+\}/);
  assert.match(quickBtn, /flex:\s*0\s+0\s+auto\s*;/);
});

test("mobile <= 768px: removes nested scroll max-height on .estate-lib-grid and uses 2-col grid for category tabs", () => {
  const anchor = css.indexOf("/* Mobile-only Sticky Bottom Growth Conversion Bar (<= 768px) */");
  assert.ok(anchor > 0, "Expected mobile 768px NewHome CSS section");
  const mobileSlice = css.slice(anchor, anchor + 5000);

  assert.match(
    mobileSlice,
    /@media\s*\(max-width:\s*768px\)/,
    "Expected @media (max-width: 768px) rule for mobile NewHome overrides",
  );
  assert.match(
    mobileSlice,
    /\.estate-lib-grid\s*\{[^}]*max-height:\s*none\s*;[^}]*overflow-y:\s*visible\s*;/,
    "Mobile preset card grid must not trap scrolling or compress cards inside a fixed max-height",
  );
  assert.match(
    mobileSlice,
    /\.nh-cat-tabs-row\s+\.ks-segmented\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*;/,
    "Mobile 4-tab category strip must render as a 2x2 grid so tabs never clip off the right edge",
  );
});
