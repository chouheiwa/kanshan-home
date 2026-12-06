import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { T } from "../src/components/home/i18n";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Item #178: SegmentedTabs supports multi-row cols-2/cols-3 grid and CSS safety net prevents single-row 5-6 tab squeezing", () => {
  const primitives = read("src/components/home/PanelPrimitives.tsx");
  assert.match(primitives, /columns\?:\s*2\s*\|\s*3/, "SegmentedTabs must accept columns?: 2 | 3");
  assert.match(primitives, /data-count=\{items\.length\}/, "SegmentedTabs must expose data-count for CSS safety net");
  assert.match(primitives, /cols-\$\{columns\}/, "SegmentedTabs must apply cols-2 / cols-3 class");

  const css = read("src/app/globals.css");
  assert.match(css, /\.ks-segmented\.cols-3\s*\{[\s\S]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.ks-segmented\.cols-2\s*\{[\s\S]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.wb-drawer\s+\.ks-segmented\[data-count="6"\]/, "Drawer safety net must handle 6-tab grids");
  assert.match(css, /\.wb-drawer:not\(\.wide\)\s+\.elev4-dir-row/, "4-way elevation direction cards must wrap 2x2 inside narrow drawers");
});

test("Item #178: Construction/Plan 6-tab labels are distinct, concise, non-colliding in zh-Hans/zh-Hant/en/ja", () => {
  const keys = [
    "railHomeWalls",
    "railHomeRenovation",
    "railHomeUtilities",
    "railHomeElectrical",
    "railHomeElevations",
    "railHomeDelivery",
  ] as const;

  for (const lang of ["zh-Hans", "zh-Hant", "en", "ja"] as const) {
    const labels = keys.map((k) => T[k][lang]);
    assert.equal(new Set(labels).size, keys.length, `Duplicate labels detected in ${lang}: ${labels.join(", ")}`);

    if (lang === "zh-Hans" || lang === "zh-Hant") {
      // No two labels should share the same leading 2-char prefix (prevents prior 「水电… | 水电…」 collision)
      const prefixes = labels.map((l) => l.slice(0, 2));
      assert.equal(new Set(prefixes).size, keys.length, `Colliding 2-char prefix in ${lang}: ${labels.join(", ")}`);
      for (const l of labels) {
        assert.ok(l.length <= 4, `Chinese tab label "${l}" exceeds 4 chars`);
      }
    }
    if (lang === "en") {
      for (const l of labels) {
        assert.ok(l.length <= 14, `English tab label "${l}" too wide for 3-col drawer grid`);
      }
    }
  }
});

test("Item #178: Narrow-drawer multi-tab panels declare explicit multi-row grid columns", () => {
  const studio = read("src/components/home/Studio.tsx");
  assert.match(studio, /className="home-sub-tabs"/);
  assert.match(studio, /columns=\{3\}[\s\S]{0,700}railHomeElevations/);
  assert.match(studio, /value=\{styleSub\}[\s\S]{0,160}columns=\{2\}/);

  for (const rel of [
    "src/components/home/ElectricalPanel.tsx",
    "src/components/home/CabinetStudio.tsx",
    "src/components/home/ConstructionCommandPanel.tsx",
    "src/components/home/RenovationPanel.tsx",
  ]) {
    const src = read(rel);
    assert.match(src, /<SegmentedTabs[\s\S]{0,220}columns=\{2\}/, `${rel} 4-tab SegmentedTabs should use columns={2}`);
  }
});
