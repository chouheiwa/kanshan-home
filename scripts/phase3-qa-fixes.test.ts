// Regression tests for all Phase 3 Live E2E QA fixes (2 P1 + 7 P2).
// Run: npx tsx --test scripts/phase3-qa-fixes.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { filterHelpFeatures, normalizeHelpSearchText } from "../src/components/home/helpData";
import { T } from "../src/components/home/i18n";
import { hexToRgba } from "../src/components/home/textures";
import { dedupeChatArtifacts } from "../src/lib/home/conversation";
import { ESTATE_FLOORPLANS, searchEstateFloorplans } from "../src/lib/home/estateLibrary";
import { parseInlineTokens, parseMarkdownBlocks } from "../src/lib/home/markdown";
import { LANGS, type ChatArtifact } from "../src/lib/home/types";

const ROOT = process.cwd();

// ── P1-1: PBR textures use same-hue transparent rgba (ZERO transparent black radial gradients) ──
test("P1-1: hexToRgba converts sRGB hex accurately and textures.ts has zero transparent-black radial gradients", () => {
  assert.equal(hexToRgba("#f6f3ee", 0), "rgba(246, 243, 238, 0)");
  assert.equal(hexToRgba("#ffffff", 0.5), "rgba(255, 255, 255, 0.5)");
  assert.equal(hexToRgba("#abc", 0), "rgba(170, 187, 204, 0)");
  assert.equal(hexToRgba("#1e293b", 1), "rgba(30, 41, 59, 1)");
  assert.equal(hexToRgba("#f6f3ee", -0.5), "rgba(246, 243, 238, 0)");
  assert.equal(hexToRgba("#f6f3ee", 2), "rgba(246, 243, 238, 1)");

  const texSrc = fs.readFileSync(path.join(ROOT, "src/components/home/textures.ts"), "utf8");
  assert.equal(
    /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)/.test(texSrc),
    false,
    "textures.ts must never use transparent black rgba(0,0,0,0) in radial gradients",
  );
  assert.match(texSrc, /grad\.addColorStop\(1,\s*hexToRgba\(base,\s*0\)\)/);
  assert.match(texSrc, /g\.addColorStop\(1,\s*hexToRgba\(baseHex,\s*0\)\)/);
  // Subtle matte plaster cloud opacity <= 0.30
  const alphaMatch = texSrc.match(/pbrPlasterWall[\s\S]*?gAlb\.globalAlpha\s*=\s*([0-9.]+)/);
  assert.ok(alphaMatch, "pbrPlasterWall should explicitly cap gAlb.globalAlpha");
  assert.ok(Number(alphaMatch[1]) <= 0.3, `expected plaster cloud alpha <= 0.30, got ${alphaMatch[1]}`);
});

// ── P1-2: Drawer samplePicker select overflow & vertical label crush prevention ──
test("P1-2: globals.css constrains .inline-field and drawer <select> with nowrap label & ellipsis truncation", () => {
  const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
  assert.match(css, /\.inline-field\s*\{[^}]*max-width:\s*100%/);
  assert.match(css, /\.inline-field\s*>\s*span\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.inline-field\s+select\s*\{[^}]*min-width:\s*0[^}]*text-overflow:\s*ellipsis/);
  assert.match(css, /\.wb-drawer\s+\.inline-field[\s\S]*?flex-direction:\s*column/);
});

// ── P2-1: Clean downloadFile verb across all 4 languages, no duplicate "下载 PNG PNG" or "下载 PNG *.webm" ──
test("P2-1: i18n downloadFile verb prevents duplicate PNG labels in AiRenderPanel and VideoExportPanel", () => {
  for (const lang of LANGS) {
    assert.ok(T.downloadFile[lang].length > 0, `downloadFile[${lang}] must be non-empty`);
    assert.equal(/PNG/i.test(T.downloadFile[lang]), false, `downloadFile[${lang}] must not hardcode PNG`);
  }
  assert.equal(T.downloadFile.en, "Download");
  assert.equal(T.downloadFile["zh-Hans"], "下载");
  assert.equal(T.downloadFile["zh-Hant"], "下載");
  assert.equal(T.downloadFile.ja, "保存");

  const aiPanel = fs.readFileSync(path.join(ROOT, "src/components/home/AiRenderPanel.tsx"), "utf8");
  const vidPanel = fs.readFileSync(path.join(ROOT, "src/components/home/VideoExportPanel.tsx"), "utf8");
  assert.match(aiPanel, /\{t\("downloadFile"\)\}\s+PNG/);
  assert.match(vidPanel, /\{t\("downloadFile"\)\}\s+\{exportInfo\.filename\}/);
});

// ── P2-2: Mobile Demo Mode hides .wb-canvas-controls to avoid DemoDirector overlap ──
test("P2-2: Studio adds .demo-active class and mobile CSS hides .wb-canvas-controls during Demo Mode", () => {
  const studio = fs.readFileSync(path.join(ROOT, "src/components/home/Studio.tsx"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
  assert.match(studio, /wb-shell\$\{demo\.active \? " demo-active" : ""\}/);
  assert.match(css, /\.wb-shell\.demo-active\s+\.wb-canvas-controls\s*\{\s*display:\s*none\s*!important;/);
});

// ── P2-3: 143m² 4BR Wide-Hall computes >= 142.5m² (143 m²) and matches CN + 4BR+ + 140m²+ filter ──
test("P2-3: est-cn-143-4br-wide computes 143 m² and is returned by CN + 4BR+ + 140㎡以上 filter", () => {
  const entry = ESTATE_FLOORPLANS.find((e) => e.id === "est-cn-143-4br-wide");
  assert.ok(entry, "est-cn-143-4br-wide must exist");
  const rawRoomAreaSum = entry.floorplan.rooms.reduce((s, r) => s + r.area, 0);
  assert.ok(rawRoomAreaSum >= 142.5, `expected room area sum >= 142.5 m², got ${rawRoomAreaSum}`);
  assert.equal(entry.areaM2, 143, `expected displayed areaM2 === 143, got ${entry.areaM2}`);
  assert.equal(entry.bedrooms, 4);

  const hits = searchEstateFloorplans({ region: "CN", bedrooms: "4+", minAreaM2: 140 });
  assert.ok(
    hits.some((e) => e.id === "est-cn-143-4br-wide"),
    "CN + 4BR+ + minAreaM2:140 must return est-cn-143-4br-wide",
  );
  assert.ok(
    hits.some((e) => e.id === "est-cn-168-4br3b"),
    "CN + 4BR+ + minAreaM2:140 must still return est-cn-168-4br3b",
  );
});

// ── P2-4: /help search normalizes whitespace & L形/L型 aliases ──
test("P2-4: /help search normalizes whitespace and L形/L型 so 'L 形', 'L型', 'L形' all match L-corner cabinet card", () => {
  assert.equal(normalizeHelpSearchText("L 形"), "l型");
  assert.equal(normalizeHelpSearchText("L型"), "l型");
  assert.equal(normalizeHelpSearchText("L形"), "l型");

  for (const q of ["L 形", "L型", "L形", " l 型 ", "L-Corner"]) {
    const res = filterHelpFeatures(q, "all", "zh-Hans");
    assert.ok(
      res.some((f) => f.id === "cabinet-parametric"),
      `query "${q}" must match cabinet-parametric card`,
    );
  }
  // Multi-token search still works & gibberish still returns 0
  assert.ok(filterHelpFeatures("AI 效果图", "all", "zh-Hans").length >= 1);
  assert.equal(filterHelpFeatures("zzzz-no-such-feature", "all", "zh-Hans").length, 0);
});

// ── P2-5: Markdown blockquote (> ) + *italic* parsing & resultButtons deduplication ──
test("P2-5: markdown.ts parses > blockquotes and *italic* without breaking **bold**, lists, or multiplication", () => {
  const md = [
    "> 注：以上价格均为样本估算，仅供参考。",
    "> 实际落地需以复尺图纸为准。",
    "",
    "*（价格为样本估算，含 **海运** 与 `清关`）*",
    "- *主卧* 尺寸 2.4 * 2.6 m",
  ].join("\n");

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks[0], {
    type: "blockquote",
    lines: ["注：以上价格均为样本估算，仅供参考。", "实际落地需以复尺图纸为准。"],
  });
  assert.deepEqual(blocks[1], {
    type: "p",
    lines: ["*（价格为样本估算，含 **海运** 与 `清关`）*"],
  });
  assert.deepEqual(blocks[2], {
    type: "ul",
    items: ["*主卧* 尺寸 2.4 * 2.6 m"],
  });

  // Inline italic, bold, code, and safe multiplication handling
  assert.deepEqual(parseInlineTokens("*（价格为样本估算）*"), [
    { type: "italic", text: "（价格为样本估算）" },
  ]);
  assert.deepEqual(parseInlineTokens("**粗体** 与 *斜体* 和 `代码`"), [
    { type: "bold", text: "粗体" },
    { type: "text", text: " 与 " },
    { type: "italic", text: "斜体" },
    { type: "text", text: " 和 " },
    { type: "code", text: "代码" },
  ]);
  // Multiplication spaces around * must NOT be parsed as italic
  assert.deepEqual(parseInlineTokens("尺寸 2.4 * 2.6 * 0.6 m"), [
    { type: "text", text: "尺寸 2.4 * 2.6 * 0.6 m" },
  ]);
});

test("P2-5: dedupeChatArtifacts collapses duplicate tool buttons while preserving distinct targets", () => {
  const artifacts: ChatArtifact[] = [
    { kind: "cabinets", revision: 0 },
    { kind: "cabinets", revision: 0, roomId: "master" },
    { kind: "renovation", revision: 0 },
    { kind: "renovation", revision: 0 },
    { kind: "panorama", revision: 0, roomId: "living" },
    { kind: "panorama", revision: 0, roomId: "living" },
    { kind: "panorama", revision: 0, roomId: "master" },
  ];
  const deduped = dedupeChatArtifacts(artifacts);
  assert.equal(deduped.length, 4);
  assert.deepEqual(
    deduped.map((a) => `${a.kind}:${a.roomId ?? ""}`),
    ["cabinets:", "renovation:", "panorama:living", "panorama:master"],
  );
});

// ── P2-6 & P2-7: Concise RenovationPanel sub-tabs & Scene3D PCFShadowMap ──
test("P2-6 & P2-7: RenovationPanel uses concise non-truncating sub-tabs and Scene3D uses THREE.PCFShadowMap", () => {
  const renoSrc = fs.readFileSync(path.join(ROOT, "src/components/home/RenovationPanel.tsx"), "utf8");
  assert.match(renoSrc, /tabWalls:\s*tr\("Walls",\s*"拆砌"/);
  assert.match(renoSrc, /tabStruct:\s*tr\("Struct",\s*"结构"/);
  assert.match(renoSrc, /tabDecor:\s*tr\("Track",\s*"波打灯"/);
  assert.match(renoSrc, /tabBom:\s*tr\("BOM",\s*"清单"/);

  const sceneSrc = fs.readFileSync(path.join(ROOT, "src/components/home/Scene3D.tsx"), "utf8");
  assert.match(sceneSrc, /shadows=\{\{\s*enabled:\s*true,\s*type:\s*THREE\.PCFShadowMap\s*\}\}/);
  assert.equal(/PCFSoftShadowMap/.test(sceneSrc), false);
});

// ── Visual polish: unscoped .risk card rule must not bloat .dot.risk / .wb-rail-dot.risk ──
test("Visual polish: ReviewView card rule is scoped to .risks > .risk so .dot.risk and .wb-rail-dot.risk stay compact dots", () => {
  const css = fs.readFileSync(path.join(ROOT, "src/app/globals.css"), "utf8");
  assert.match(css, /\.risks\s*>\s*\.risk\s*\{/);
  assert.equal(
    /(?:^|\n)\.risk\s*\{/.test(css),
    false,
    "globals.css must not define an unscoped global .risk card rule that collides with .dot.risk / .wb-rail-dot.risk",
  );
});
