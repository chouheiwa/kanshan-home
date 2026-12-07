// Item #195 unit tests: Zhihu anti-pitfall review article & Pin generator, 4-language i18n,
// multi-region currency/regulations (SG HDB, CN 3-bed, JP house), brand-word redline, and zero-login-wall wiring.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCabinetFromPreset } from "../src/lib/home/cabinet/presets";
import { generateZhihuSharePost, PUBLIC_EXPERIENCE_URL } from "../src/lib/home/zhihuSharePost";
import { PRESETS } from "../src/lib/home/presets";
import { LANGS, type Design, type Floorplan, type Lang } from "../src/lib/home/types";

const FORBIDDEN_BRAND_WORDS = [
  "酷家乐",
  "Coohom",
  "模拟人生",
  "The Sims",
  "立邦",
  "多乐士",
];

function getPreset(id: string): Floorplan {
  const fp = PRESETS.find((p) => p.id === id);
  assert.ok(fp, `Preset ${id} must exist`);
  return fp;
}

function makeDesign(opts: {
  id: string;
  market: string;
  floorplanId: string;
  withHeating?: boolean;
  withCabinets?: boolean;
  withPets?: boolean;
}): Design {
  return {
    id: opts.id,
    homeId: `home-${opts.id}`,
    title: `${opts.market} 3D Plan`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    market: opts.market,
    lang: "zh-Hans",
    floorplanId: opts.floorplanId,
    placements: [
      { uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 2.2, z: 2.0, rot: 0 },
      { uid: "p2", itemId: "TBL-COF-WAL", roomId: "living", x: 2.2, z: 3.1, rot: 0 },
      { uid: "p3", itemId: "TBL-DIN-4", roomId: "living", x: 4.8, z: 2.0, rot: 0 },
      { uid: "p4", itemId: "BED-Q-OAK", roomId: "master", x: 2.0, z: 6.2, rot: 0 },
      { uid: "p5", itemId: "NS-OAK", roomId: "master", x: 0.7, z: 6.0, rot: 0 },
      { uid: "p6", itemId: "WDR-2D-OAK", roomId: "master", x: 3.4, z: 5.2, rot: 180 },
      { uid: "p7", itemId: "LMP-FLR-PAPER", roomId: "living", x: 1.0, z: 1.6, rot: 0 },
    ],
    finishes: { wallColor: "#f3efe8", wallpaper: "plain", floor: "oak" },
    electric: {
      smartLevel: "wireless",
      acType: "multi",
      waterHeater: "storage",
      kitchen: ["hob", "oven"],
      laundry: ["washer"],
      install: "concealed",
      ceilingH: 2.6,
      ...(opts.withHeating
        ? { heating: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 180 } }
        : {}),
    },
    ...(opts.withCabinets
      ? {
          cabinets: {
            boardFormatId: "foshan_1220x2440",
            kerfMm: 4,
            minOffcutMm: 220,
            items: [
              createCabinetFromPreset("wardrobe_sliding", {
                id: "cab-wardrobe-1",
                name: "主卧衣柜",
                roomId: "master",
                worldPos: { x: 0.35, z: 7.95, rot: 0 },
              }),
              createCabinetFromPreset("kitchen_base_standard", {
                id: "cab-kitchen-1",
                name: "厨房地柜",
                roomId: "kitchen",
                worldPos: { x: 2.0, z: 8.6, rot: 180 },
              }),
            ],
          },
        }
      : {}),
    ...(opts.withPets
      ? {
          household: {
            members: [{ id: "m1", age: "adult", roomId: "master" }],
            cats: 1,
          },
        }
      : {}),
    messages: [],
    notes: [],
  };
}

function assertCleanOutput(text: string, label: string) {
  assert.ok(text.trim().length > 0, `${label} must be non-empty`);
  assert.ok(!/\bNaN\b/.test(text), `${label} must not contain NaN`);
  assert.ok(!/\bundefined\b/.test(text), `${label} must not contain undefined`);
  assert.ok(!/\bnull\b/.test(text), `${label} must not contain null`);
  for (const word of FORBIDDEN_BRAND_WORDS) {
    assert.ok(!text.includes(word), `${label} must not contain forbidden brand word "${word}"`);
  }
}

test("SG HDB 4-room generates complete Zhihu article & pin with real metrics, SGD currency & HDB/SS 638 compliance", () => {
  const fp = getPreset("sg-hdb-4rm");
  const design = makeDesign({
    id: "sg-demo",
    market: "SG",
    floorplanId: "sg-hdb-4rm",
    withCabinets: true,
    withPets: true,
  });

  const bundle = generateZhihuSharePost({
    design,
    floorplan: fp,
    lang: "zh-Hans",
    homeName: "新加坡登加 BTO 四房式",
  });

  assertCleanOutput(bundle.article.title, "SG article title");
  assertCleanOutput(bundle.article.markdown, "SG article markdown");
  assertCleanOutput(bundle.pin.text, "SG pin text");

  // Metrics sanity
  assert.ok(bundle.metrics.areaSqm >= 80 && bundle.metrics.areaSqm <= 120, `expected realistic SG 4-room area, got ${bundle.metrics.areaSqm}`);
  assert.equal(bundle.metrics.currency, "SGD");
  assert.equal(bundle.metrics.fourStages.length, 4);
  assert.ok(bundle.metrics.wholeHomeTotalLocal > 0);
  assert.ok(bundle.metrics.circuitCount >= 4);
  assert.ok(bundle.metrics.conduitLengthM > 0);
  assert.ok(bundle.metrics.savingPct > 0);

  // Article structure & real content
  assert.ok(bundle.article.markdown.includes(`${bundle.metrics.areaSqm}㎡`));
  assert.ok(bundle.article.markdown.includes("SGD"));
  assert.ok(bundle.article.markdown.includes("1. 毛坯"));
  assert.ok(bundle.article.markdown.includes("2. 硬装"));
  assert.ok(bundle.article.markdown.includes("3. 软装"));
  assert.ok(bundle.article.markdown.includes("4. 家具入场"));
  assert.ok(bundle.article.markdown.includes("HDB") || bundle.article.markdown.includes("SS 638"));
  assert.ok(bundle.article.markdown.includes("230V"));
  assert.ok(bundle.article.markdown.includes("40HQ") || bundle.article.markdown.includes("佛山"));
  assert.ok(bundle.article.markdown.includes(PUBLIC_EXPERIENCE_URL));

  // Pin short-post requirements (220–360 chars sweet spot + required hashtags)
  assert.ok(
    bundle.pin.charCount >= 200 && bundle.pin.charCount <= 360,
    `SG zh-Hans pin length should be 200-360 chars, got ${bundle.pin.charCount}:\n${bundle.pin.text}`,
  );
  for (const tag of ["#看山家装", "#装修避坑", "#全屋定制", "#AI家装", "#佛山家具直采"]) {
    assert.ok(bundle.pin.text.includes(tag), `Pin must include required tag ${tag}`);
  }
});

test("CN 3-bedroom generates CNY domestic budget, GB/T 50786 & JGJ 142 double-spiral UFH metrics", () => {
  const fp = getPreset("cn-89-3br");
  const design = makeDesign({
    id: "cn-demo",
    market: "CN",
    floorplanId: "cn-89-3br",
    withHeating: true,
    withCabinets: true,
  });

  const bundle = generateZhihuSharePost({
    design,
    floorplan: fp,
    lang: "zh-Hans",
    homeName: "国内 89㎡ 刚需三房",
  });

  assertCleanOutput(bundle.article.markdown, "CN article markdown");
  assertCleanOutput(bundle.pin.text, "CN pin text");

  assert.equal(bundle.metrics.currency, "CNY");
  assert.equal(bundle.metrics.isDomesticCn, true);
  assert.equal(bundle.metrics.heatingEnabled, true);
  assert.ok(bundle.metrics.heatingPipeLengthM > 50, `Expected realistic UFH pipe length, got ${bundle.metrics.heatingPipeLengthM}`);
  assert.ok(bundle.article.markdown.includes("CNY"));
  assert.ok(bundle.article.markdown.includes("GB/T 50786"));
  assert.ok(bundle.article.markdown.includes("JGJ 142"));
  assert.ok(bundle.article.markdown.includes("220V"));
  assert.ok(
    bundle.pin.charCount >= 200 && bundle.pin.charCount <= 360,
    `CN zh-Hans pin length should be 200-360 chars, got ${bundle.pin.charCount}`,
  );
});

test("JP house generates JPY budget, PSE / JIS C 0303 / JEAC 8001 regulatory baseline & 100V voltage", () => {
  const fp = getPreset("jp-2ldk");
  const design = makeDesign({
    id: "jp-demo",
    market: "JP",
    floorplanId: "jp-2ldk",
    withHeating: true,
  });

  const bundle = generateZhihuSharePost({
    design,
    floorplan: fp,
    lang: "zh-Hans",
    homeName: "日本 2LDK 住宅",
  });

  assertCleanOutput(bundle.article.markdown, "JP article markdown");
  assertCleanOutput(bundle.pin.text, "JP pin text");

  assert.equal(bundle.metrics.currency, "JPY");
  assert.equal(bundle.metrics.standardRegion, "JP");
  assert.ok(bundle.article.markdown.includes("JPY"));
  assert.ok(bundle.article.markdown.includes("PSE") || bundle.article.markdown.includes("JIS C 0303") || bundle.article.markdown.includes("JEAC 8001"));
  assert.ok(bundle.article.markdown.includes("100V"));
});

test("All 4 languages (zh-Hans, zh-Hant, en, ja) produce valid, distinct, non-empty article and pin outputs", () => {
  const fp = getPreset("sg-hdb-4rm");
  const design = makeDesign({
    id: "i18n-demo",
    market: "SG",
    floorplanId: "sg-hdb-4rm",
    withCabinets: true,
  });

  const seenArticles = new Set<string>();
  const seenPins = new Set<string>();

  for (const lang of LANGS as readonly Lang[]) {
    const bundle = generateZhihuSharePost({
      design,
      floorplan: fp,
      lang,
    });
    assertCleanOutput(bundle.article.title, `${lang} title`);
    assertCleanOutput(bundle.article.markdown, `${lang} article`);
    assertCleanOutput(bundle.pin.text, `${lang} pin`);
    assert.ok(bundle.article.markdown.length > 400, `${lang} article should be substantial`);
    assert.ok(bundle.pin.text.length > 140, `${lang} pin should be meaningful`);
    assert.ok(bundle.metrics.topPosterChecks.length === 3, `${lang} poster must have top 3 checks`);
    seenArticles.add(bundle.article.markdown);
    seenPins.add(bundle.pin.text);
  }

  assert.equal(seenArticles.size, 4, "All 4 languages must produce distinct article copy");
  assert.equal(seenPins.size, 4, "All 4 languages must produce distinct pin copy");
});

test("Zero forbidden commercial brand terms and zero login wall in Item #195 source files", () => {
  const root = process.cwd();
  const files = [
    "src/lib/home/zhihuSharePost.ts",
    "src/lib/home/zhihuSharePoster.ts",
    "src/components/home/ZhihuSharePostModal.tsx",
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    for (const word of FORBIDDEN_BRAND_WORDS) {
      assert.ok(!src.includes(word), `${rel} must not mention forbidden brand word "${word}"`);
    }
    assert.ok(!src.includes("requireAuth"), `${rel} must NOT gate Zhihu share preview/copy/export behind requireAuth`);
    assert.ok(!src.includes("gateGuest"), `${rel} must NOT gate Zhihu share preview/copy/export behind gateGuest`);
  }

  const studioSrc = fs.readFileSync(path.join(root, "src/components/home/Studio.tsx"), "utf8");
  assert.ok(studioSrc.includes('data-testid="budget-zhihu-share-cta"'), "Studio must expose Entry A inside budget drawer");
  assert.ok(studioSrc.includes('data-testid="topbar-zhihu-share-cta"'), "Studio must expose zero-barrier topbar trigger");

  const exportSrc = fs.readFileSync(path.join(root, "src/components/home/ExportView.tsx"), "utf8");
  assert.ok(exportSrc.includes("ZhihuSharePostEntryCard"), "ExportView must expose Entry B inside Delivery & Export center");

  const posterSrc = fs.readFileSync(path.join(root, "src/lib/home/zhihuSharePoster.ts"), "utf8");
  assert.ok(posterSrc.includes("/kanshan/brand-icon-128.png"), "Poster must load official Kanshan Home / Liu Kanshan brand icon");
  assert.ok(!posterSrc.includes("roof + peak"), "Poster must NOT draw mountain peak icons");
});
