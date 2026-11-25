// Regression tests for all QA Acceptance Report P1 (1-3) and P2 (1-5) fixes.
// Run: npx tsx --test scripts/qa-fixes.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { T } from "../src/components/home/i18n";
import { computeBudget, report } from "../src/lib/home/budget";
import { buildCabinetBom, createCabinetFromPreset, suggestCabinetsForFloorplan } from "../src/lib/home/cabinet";
import { runCabinetTool } from "../src/lib/home/cabinet/agentTools";
import { parseInlineTokens, parseMarkdownBlocks } from "../src/lib/home/markdown";
import { findMarket } from "../src/lib/home/markets";
import { PRESETS } from "../src/lib/home/presets";
import { SAMPLE_CARPENTRY_QUOTE, SAMPLE_FULL_TRADE_QUOTE, SAMPLE_RENO_QUOTE } from "../src/lib/home/renoQuote";
import { hasHighRuleCoverage, parseRenoQuote, RENO_LLM_TIMEOUT_MS } from "../src/lib/home/renoQuoteParse";
import { analyzeFloorplanUsage } from "../src/lib/home/spatial";
import { computeThemeCostBreakdown } from "../src/lib/home/themes/apply";
import { LANGS, type Design } from "../src/lib/home/types";

// ── P1-1: Cabinet BOM currency clarity ──
test("P1-1: cabinet agent tools include *_local showroom prices converted with exact market.perCny and currency_note", () => {
  for (const marketCode of ["SG", "US", "JP"] as const) {
    const m = findMarket(marketCode)!;
    const d: Design = {
      id: `p11-${marketCode}`,
      createdAt: 0,
      market: marketCode,
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      placements: [],
      messages: [],
      notes: [],
    };
    const addRes = runCabinetTool(
      "add_cabinet",
      { preset_id: "wardrobe_master_2400", room_id: "master", width_mm: 2400 },
      { design: d },
    );
    assert.equal(addRes.ok, true);
    const bomRes = runCabinetTool("get_cabinet_bom", {}, { design: d });
    assert.equal(bomRes.ok, true);

    const cost = (bomRes.data as {
      cost: {
        currency: string;
        currency_note: string;
        showroom_projection_cny: number;
        showroom_projection_local: number;
        showroom_expanded_cny: number;
        showroom_expanded_local: number;
        local_retail_range_local: [number, number];
      };
    }).cost;

    assert.equal(cost.currency, m.currency);
    assert.ok(cost.currency_note.includes(m.currency));
    assert.ok(cost.currency_note.includes("Never report *_cny figures"));
    assert.equal(cost.showroom_projection_local, Math.round(cost.showroom_projection_cny * m.perCny * 100) / 100);
    assert.equal(cost.showroom_expanded_local, Math.round(cost.showroom_expanded_cny * m.perCny * 100) / 100);
    assert.ok(
      cost.showroom_projection_local < cost.local_retail_range_local[1],
      `${marketCode}: showroom projection local (${cost.showroom_projection_local}) < retail high (${cost.local_retail_range_local[1]})`,
    );
  }
});

// ── P1-2: ChatBubble Markdownish parser (tables, mixed heading+list, inline formatting) ──
test("P1-2: parseMarkdownBlocks renders GFM pipe tables cleanly with alignment and inline tokens", () => {
  const md = [
    "### 全屋瓷砖算料清单",
    "| 规格 | 区域 | 面积 | 箱数 |",
    "| :--- | :--- | ---: | :---: |",
    "| `800×800` 通铺 | **客厅** | 30.8 m² | 26 |",
    "| `300×600` 墙砖 | 厨卫 | 42.0 m² | 38 |",
  ].join("\n");

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[0], { type: "heading", level: 3, text: "全屋瓷砖算料清单" });
  assert.equal(blocks[1].type, "table");
  if (blocks[1].type === "table") {
    assert.deepEqual(blocks[1].headers, ["规格", "区域", "面积", "箱数"]);
    assert.deepEqual(blocks[1].aligns, ["left", "left", "right", "center"]);
    assert.equal(blocks[1].rows.length, 2);
    assert.deepEqual(blocks[1].rows[0], ["`800×800` 通铺", "**客厅**", "30.8 m²", "26"]);
  }

  const inline = parseInlineTokens("使用 `800×800` 搭配 **暖白美缝** 效果最好");
  assert.deepEqual(inline, [
    { type: "text", text: "使用 " },
    { type: "code", text: "800×800" },
    { type: "text", text: " 搭配 " },
    { type: "bold", text: "暖白美缝" },
    { type: "text", text: " 效果最好" },
  ]);
});

test("P1-2: parseMarkdownBlocks splits bold/heading lines immediately followed by list items without blank lines", () => {
  const md = [
    "**避坑提醒**",
    "- 卫生间湿区墙砖建议先做 1.8m 防水层",
    "- 卧室门扇回转区需留足 **82 cm** 净空",
    "1. 先确认门洞尺寸",
    "2. 再核对 `cab-1` 板材排料图",
  ].join("\n");

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks[0], { type: "p", lines: ["**避坑提醒**"] });
  assert.deepEqual(blocks[1], {
    type: "ul",
    items: ["卫生间湿区墙砖建议先做 1.8m 防水层", "卧室门扇回转区需留足 **82 cm** 净空"],
  });
  assert.deepEqual(blocks[2], {
    type: "ol",
    items: ["先确认门洞尺寸", "再核对 `cab-1` 板材排料图"],
  });
  // Verify no raw "- " marker leaks into any paragraph block
  for (const b of blocks) {
    if (b.type === "p") {
      for (const l of b.lines) assert.ok(!/^\s*[-*•]\s+/.test(l));
    }
  }
});

// ── P1-3: Fast deterministic reno-quote parsing + short-timeout LLM fallback ──
test("P1-3: structured contractor quotes parse deterministically in <50ms without calling LLM", async () => {
  let llmCalls = 0;
  const fakeChat = async () => {
    llmCalls++;
    return { content: "{}" };
  };

  for (const sample of [
    SAMPLE_FULL_TRADE_QUOTE,
    SAMPLE_RENO_QUOTE,
    `${SAMPLE_RENO_QUOTE.replace(/\nTotal:.*$/, "")}\n${SAMPLE_CARPENTRY_QUOTE}\nTotal: $27,260`,
  ]) {
    const t0 = performance.now();
    const q = await parseRenoQuote(sample, { chatFn: fakeChat });
    const elapsedMs = performance.now() - t0;
    assert.equal(q.parser, "rules");
    assert.ok(q.lines.length >= 8, `parsed ${q.lines.length} lines`);
    assert.equal(llmCalls, 0, "high-coverage structured quote must not invoke slow LLM");
    assert.ok(elapsedMs < 50, `expected <50ms deterministic parse, got ${elapsedMs.toFixed(1)}ms`);
  }
});

test("P1-3: unstructured prose quote calls LLM with short timeout & maxRetries=0 and falls back gracefully on timeout", async () => {
  const freeform = "微信语音转文字报价：全屋水电包干大概要 12000，主卧定制衣柜两米四大概 8500，厨房防水两千。";
  let seenOpts: { timeoutMs?: number; maxRetries?: number } | undefined;

  const hangingChat = async (_msgs: unknown, _tools: unknown, opts?: { timeoutMs?: number; maxRetries?: number }) => {
    seenOpts = opts;
    throw new Error("timeout after 8s");
  };

  const q = await parseRenoQuote(freeform, { chatFn: hangingChat as never });
  assert.equal(seenOpts?.timeoutMs, RENO_LLM_TIMEOUT_MS);
  assert.equal(seenOpts?.maxRetries, 0);
  assert.equal(q.parser, "rules", "falls back cleanly to deterministic parser on timeout");

  // Also verify LLM success path works when freeform returns valid JSON within timeout
  const okChat = async () => ({
    content: JSON.stringify({
      company: "WeChat Contractor",
      lines: [
        { text: "全屋水电包干", category: "wiring", qty: 1, amount: 12000 },
        { text: "主卧定制衣柜 2.4m", category: "wardrobe", qty: 2.4, qty_unit: "m", amount: 8500 },
      ],
      total: 20500,
    }),
  });
  const qOk = await parseRenoQuote(freeform, { chatFn: okChat as never });
  assert.equal(qOk.parser, "llm");
  assert.equal(qOk.lines.length, 2);
  assert.equal(qOk.statedTotal, 20500);
  assert.equal(hasHighRuleCoverage(freeform, { lines: [] }), false);
});

// ── P2-1: Unified Budget Ledger (0 SGD discrepancy between Cabinet BOM & Landed Cost) ──
test("P2-1: 0 SGD discrepancy between Cabinet BOM, whole-home ledger cabinetsLocal, and cross-border landed breakdown", () => {
  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const auto = suggestCabinetsForFloorplan(fp, 2.6);
  const withEntryway = {
    ...auto,
    items: [...auto.items, createCabinetFromPreset("entryway_shoe_1400", { id: `cab-${auto.items.length + 1}` })],
  };

  const design: Design = {
    id: "p21-ledger",
    createdAt: 0,
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    placements: [], // 0 loose furniture items
    cabinets: withEntryway,
    messages: [],
    notes: [],
  };

  const bom = buildCabinetBom(withEntryway, "SG");
  const landed = computeBudget(design.placements, "SG", design.quotes, design.cabinets);
  const themeCost = computeThemeCostBreakdown(design, "SG", undefined, fp);

  assert.equal(themeCost.furnitureLocal, 0);
  assert.equal(
    themeCost.cabinetsLocal,
    landed.totalLocal,
    `cabinetsLocal (${themeCost.cabinetsLocal}) must equal cross-border landed (${landed.totalLocal})`,
  );
  assert.equal(
    themeCost.cabinetsLocal,
    themeCost.furnishingLandedLocal,
    `cabinetsLocal (${themeCost.cabinetsLocal}) must equal furnishingLandedLocal (${themeCost.furnishingLandedLocal})`,
  );
  assert.equal(
    bom.cost.factoryLandedLocal,
    landed.totalLocal,
    `Cabinet BOM factoryLandedLocal (${bom.cost.factoryLandedLocal}) must equal computeBudget totalLocal (${landed.totalLocal})`,
  );
});

// ── P2-2: Default sg-hdb-4rm (and all presets) auto-cabinets have 0 door-swing collisions ──
test("P2-2: suggestCabinetsForFloorplan yields 0 door-swing collisions on sg-hdb-4rm and all built-in presets", () => {
  for (const fp of PRESETS) {
    const cabinets = suggestCabinetsForFloorplan(fp, 2.6);
    const usage = analyzeFloorplanUsage(fp, [], { cabinets });
    assert.equal(
      usage.doorSwingConflicts.length,
      0,
      `${fp.id} should have 0 door-swing collisions, got: ${usage.doorSwingConflicts.map((c) => c.message.en).join("; ")}`,
    );
  }

  // Also check full compliance report on sg-hdb-4rm
  const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const cabinets = suggestCabinetsForFloorplan(hdb, 2.6);
  const rep = report({
    placements: [],
    market: "SG",
    floorplanId: "sg-hdb-4rm",
    cabinets,
  });
  const doorIssues = rep.compliance.filter((c) => /door swing|门扇/i.test(c.message.en + c.message["zh-Hans"]));
  assert.equal(doorIssues.length, 0, "sg-hdb-4rm compliance report has 0 door-swing warnings");
});

// ── P2-3 & P2-4: i18n dropPlanHint includes PDF & NewHome stat labels are natural in all 4 languages ──
test("P2-3 & P2-4: dropPlanHint lists PDF in all 4 languages and stat labels have no leading Chinese measure words", () => {
  for (const lang of LANGS) {
    assert.match(T.dropPlanHint[lang], /PDF/, `dropPlanHint[${lang}] includes PDF`);
    assert.match(T.dropPlanHint[lang], /PNG/, `dropPlanHint[${lang}] includes PNG`);
    assert.match(T.dropPlanHint[lang], /DXF/, `dropPlanHint[${lang}] includes DXF`);
    assert.match(T.dropPlanHint[lang], /DWG/, `dropPlanHint[${lang}] includes DWG`);
    assert.ok(T.statRooms[lang].length > 0);
    assert.ok(T.statBedrooms[lang].length > 0);
    assert.ok(T.statDoors[lang].length > 0);
  }
  assert.equal(T.statRooms["zh-Hans"], "房间");
  assert.equal(T.statBedrooms["zh-Hans"], "卧室");
  assert.equal(T.statDoors["zh-Hans"], "门洞");
});
