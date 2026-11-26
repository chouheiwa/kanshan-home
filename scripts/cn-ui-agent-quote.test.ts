// Mainland China (CN) Domestic UI Copy, Domestic AI Agent Persona & Zhihu Pitfalls, and CNY Renovation Quote Audit tests
// Run: npx tsx --test scripts/cn-ui-agent-quote.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { systemPrompt, woodQueries, zhihuBackfillNeeds } from "../src/lib/agent/agent";
import { priceFooter } from "../src/lib/agent/priceCheck";
import { runTool } from "../src/lib/agent/tools";
import { PRESETS } from "../src/lib/home/presets";
import {
  auditRenoQuote,
  CN_UNIT_RANGE,
  normaliseLines,
  parseRenoText,
  reviewRenoQuote,
  SAMPLE_CN_RENO_QUOTE,
  SAMPLE_RENO_QUOTE,
} from "../src/lib/home/renoQuote";
import { T } from "../src/components/home/i18n";
import { LANGS, type Design, type Placement } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";
process.env.LLM_API_KEY = "";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;

const samplePlacements: Placement[] = [
  { uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 1, z: 1, rot: 0 },
  { uid: "p2", itemId: "TBL-COF-OAK", roomId: "living", x: 1, z: 2, rot: 0 },
  { uid: "p3", itemId: "BED-Q-OAK", roomId: "master", x: 1, z: 1, rot: 0 },
];

function makeDesign(market: string, lang: Design["lang"] = "zh-Hans"): Design {
  return {
    id: `cn_test_${market.toLowerCase()}`,
    createdAt: Date.now(),
    market,
    lang,
    floorplanId: hdb.id,
    placements: samplePlacements,
    messages: [],
    notes: [],
  };
}

test("1. parseRenoText() parses Chinese CNY formats (¥/￥/RMB/CNY/元/块/万) and preserves metric units (m2/m) with zero sqft/ft conversion", () => {
  const quoteText = [
    "金典装饰工程（套内面积 90㎡）",
    "1. 水电改造（预估按实结算） 18,500元",
    "2. 瓷砖铺贴 95㎡ × ¥120/㎡ = ¥11,400",
    "3. 全屋定制衣柜 22㎡ ¥1,280/㎡",
    "4. 橱柜地柜 4.5延米 × 1,800元/延米 = 8,100元",
    "5. 封阳台断桥铝窗 12㎡ × RMB 980/㎡ = CNY 11,760",
    "6. 墙面乳胶漆 340㎡ × ￥50/㎡ = 17,000块",
    "总计 18.5万",
  ].join("\n");

  const parsed = parseRenoText(quoteText, { market: "CN" });
  assert.equal(parsed.statedTotal, 185000, "18.5万 must parse as 185000");
  assert.equal(parsed.lines.length, 6);

  const mep = parsed.lines.find((l) => l.cat === "wiring")!;
  assert.equal(mep.amount, 18500);

  const tile = parsed.lines.find((l) => l.cat === "floor_tiling")!;
  assert.equal(tile.qty, 95, "must keep 95 m² without converting to sqft");
  assert.equal(tile.qtyUnit, "m2");
  assert.equal(tile.unit, 120);
  assert.equal(tile.amount, 11400);

  const ward = parsed.lines.find((l) => l.cat === "wardrobe")!;
  assert.equal(ward.qty, 22, "must keep 22 m² projection area without converting to ft/sqft");
  assert.equal(ward.qtyUnit, "m2");
  assert.equal(ward.unit, 1280);
  assert.equal(ward.amount, undefined, "unit price ¥1,280/㎡ must not be mistaken for total amount");

  const kBase = parsed.lines.find((l) => l.cat === "kitchen_base")!;
  assert.equal(kBase.qty, 4.5, "must keep 4.5 延米 without converting to ft");
  assert.equal(kBase.qtyUnit, "m");
  assert.equal(kBase.unit, 1800);
  assert.equal(kBase.amount, 8100);

  const win = parsed.lines.find((l) => l.cat === "window")!;
  assert.equal(win.qty, 12);
  assert.equal(win.qtyUnit, "m2");
  assert.equal(win.unit, 980);
  assert.equal(win.amount, 11760);

  const paint = parsed.lines.find((l) => l.cat === "painting")!;
  assert.equal(paint.qty, 340);
  assert.equal(paint.qtyUnit, "m2");
  assert.equal(paint.unit, 50);
  assert.equal(paint.amount, 17000);

  // Auto-detection without opts.market also preserves metric for CNY quotes
  const parsedAuto = parseRenoText(quoteText);
  assert.ok(parsedAuto.lines.every((l) => l.qtyUnit !== "sqft" && l.qtyUnit !== "ft"));

  // normaliseLines with market="CN" preserves metric
  const [normTile] = normaliseLines(
    [{ text: "瓷砖铺贴 95㎡", category: "floor_tiling", qty: 95, qty_unit: "㎡", unit_price: 120, amount: 11400 }],
    { market: "CN" },
  );
  assert.equal(normTile.qty, 95);
  assert.equal(normTile.qtyUnit, "m2");
  assert.equal(normTile.unit, 120);
});

test("2. auditRenoQuote() catches all 5 Mainland China traps on SAMPLE_CN_RENO_QUOTE with CNY totals & metric units", () => {
  assert.ok(CN_UNIT_RANGE.demolition && CN_UNIT_RANGE.wiring && CN_UNIT_RANGE.waterproofing);
  assert.ok(CN_UNIT_RANGE.floor_tiling && CN_UNIT_RANGE.ceiling && CN_UNIT_RANGE.painting);
  assert.ok(CN_UNIT_RANGE.wardrobe && CN_UNIT_RANGE.window);

  const parsed = parseRenoText(SAMPLE_CN_RENO_QUOTE, { market: "CN" });
  const review = auditRenoQuote({ ...parsed, text: SAMPLE_CN_RENO_QUOTE }, null, "CN", "CNY");

  assert.equal(review.currency, "CNY");
  assert.equal(review.statedTotal, 120000);
  // 3800 + 18500 + 1820 + 11400 + 6480 + 17680 + (22*1280=28160) + 8100 + 11760 + 11500 = 119200
  assert.equal(review.sum, 119200);

  // Zero sqft / ft units anywhere in rows or zh-Hans messages
  assert.ok(review.rows.every((r) => r.unit !== "sqft" && r.unit !== "ft"), "CN rows must never convert to sqft/ft");
  const allZh = review.issues.map((i) => i.message["zh-Hans"]).join("\n");
  assert.ok(!/平方英尺|sq ft|\bft\b|英尺/.test(allZh), `CN audit issues must not use imperial units: ${allZh}`);

  const codes = new Set(review.issues.map((i) => i.code));
  assert.ok(codes.has("cn_mep_uncapped"), `expected cn_mep_uncapped, got ${[...codes]}`);
  assert.ok(codes.has("cn_paint_area_inflated"), `expected cn_paint_area_inflated, got ${[...codes]}`);
  assert.ok(codes.has("cn_cabinet_spec_missing"), `expected cn_cabinet_spec_missing, got ${[...codes]}`);
  assert.ok(codes.has("cn_mgmt_fee_high"), `expected cn_mgmt_fee_high (>8%), got ${[...codes]}`);
  assert.ok(codes.has("cn_hidden_addons"), `expected cn_hidden_addons, got ${[...codes]}`);
  assert.ok(codes.has("cn_payment_warranty_redline"), `expected cn_payment_warranty_redline, got ${[...codes]}`);
  assert.ok(codes.has("total"), `expected stated total mismatch, got ${[...codes]}`);

  // SG overseas quotation regression check: still parses $ and runs SG checks cleanly
  const sgParsed = parseRenoText(SAMPLE_RENO_QUOTE);
  const sgRev = reviewRenoQuote({ ...sgParsed, text: SAMPLE_RENO_QUOTE }, null, "SG", "SGD");
  assert.equal(sgRev.currency, "SGD");
  assert.equal(sgRev.sum, 6800);
  assert.ok(sgRev.issues.some((i) => i.code === "shelter"));
  assert.ok(!sgRev.issues.some((i) => i.code.startsWith("cn_")));
});

test("3. agent.ts domestic CN prompt & Zhihu backfill queries contain ZERO sea-freight/customs/GST terms while SG preserves overseas prompt", () => {
  const cnDesign = makeDesign("CN", "zh-Hans");
  const cnPrompt = systemPrompt(cnDesign);

  assert.ok(cnPrompt.includes("中国大陆业主的看山全屋装修与佛山直采顾问"));
  assert.ok(cnPrompt.includes("国内工厂直采"));
  assert.ok(cnPrompt.includes("GB/T 50786"));
  assert.ok(cnPrompt.includes("ENF"));

  for (const forbidden of ["海运", "清关", "GST", "LCL", "20GP", "40HQ", "海运到中国大陆"]) {
    assert.ok(!cnPrompt.includes(forbidden), `CN system prompt must NOT contain "${forbidden}"`);
  }

  const cnNeeds = zhihuBackfillNeeds(cnDesign);
  assert.ok(cnNeeds.length >= 1);
  const allCnQueries = [...cnNeeds.flatMap((n) => n.queries), ...woodQueries("CN", "中国大陆")].join(" | ");
  for (const forbidden of ["海运", "清关", "GST", "货代", "拼箱", "海运到中国大陆"]) {
    assert.ok(!allCnQueries.includes(forbidden), `CN Zhihu queries must NOT contain "${forbidden}", got: ${allCnQueries}`);
  }
  assert.ok(allCnQueries.includes("佛山") && allCnQueries.includes("避坑"));

  // SG keeps exact overseas prompt & sea-freight backfill
  const sgDesign = makeDesign("SG", "zh-Hans");
  const sgPrompt = systemPrompt(sgDesign);
  assert.ok(sgPrompt.includes("overseas homeowners"));
  assert.ok(sgPrompt.includes("LCL"));
  assert.ok(sgPrompt.includes("review_freight_quote"));
  const sgNeeds = zhihuBackfillNeeds(sgDesign);
  assert.ok(sgNeeds.some((n) => n.queries.some((q) => q.includes("海运家具"))));
});

test("4. priceCheck.ts & tools.ts use domestic CNY factory-direct terminology for CN and preserve overseas landed/GST for SG", async () => {
  const cnDesign = makeDesign("CN", "zh-Hans");
  const cnFooter = priceFooter(cnDesign, "zh-Hans")!;
  assert.ok(cnFooter.includes("国内工厂直采总价"));
  assert.ok(cnFooter.includes("专线物流入户"));
  assert.ok(cnFooter.includes("上门安装"));
  assert.ok(cnFooter.includes("¥"));
  for (const forbidden of ["到岸价", "海运", "清关", "GST"]) {
    assert.ok(!cnFooter.includes(forbidden), `CN priceFooter must NOT contain "${forbidden}": ${cnFooter}`);
  }

  // SG priceFooter unchanged
  const sgDesign = makeDesign("SG", "zh-Hans");
  const sgFooter = priceFooter(sgDesign, "zh-Hans")!;
  assert.ok(sgFooter.startsWith("**到岸价（系统核算）**：SGD "));

  // tools.ts get_budget & pool_estimate for CN
  const budgetOut = await runTool("get_budget", {}, { design: cnDesign, zhihuCalls: 0 });
  assert.equal(budgetOut.ok, true);
  assert.ok(budgetOut.summary.includes("国内工厂直采总价"));
  assert.ok(!budgetOut.summary.includes("到岸价"));
  const budgetData = budgetOut.data as Record<string, unknown>;
  assert.equal(budgetData.domestic_mode, true);
  assert.equal(budgetData.delivery_mode, "国内专线物流入户 + 上门安装");
  assert.equal(budgetData.container_recommendation, undefined);
  assert.ok(!String(budgetData.note).includes("LCL") && !String(budgetData.note).includes("sea freight"));

  const poolOut = await runTool("pool_estimate", { households: 3 }, { design: cnDesign, zhihuCalls: 0 });
  assert.equal(poolOut.ok, true);
  assert.ok(poolOut.summary.includes("同小区团购"));

  // tools.ts review_reno_quote for CN returns metric units and CN traps
  const quoteOut = await runTool("review_reno_quote", { text: SAMPLE_CN_RENO_QUOTE }, { design: cnDesign, zhihuCalls: 0 });
  assert.equal(quoteOut.ok, true);
  const qData = quoteOut.data as { currency: string; by_category: { quoted: unknown }[]; issues: { code: string }[] };
  assert.equal(qData.currency, "CNY");
  assert.ok(qData.by_category.some((c) => typeof c.quoted === "string" && c.quoted.includes("㎡")));
  assert.ok(qData.by_category.some((c) => typeof c.quoted === "string" && c.quoted.includes("延米")));
  assert.ok(qData.issues.some((i) => i.code === "cn_mep_uncapped"));
});

test("5. Domestic UI i18n keys & component copy switching cover CN capsules, labels, and remove overseas GST/sea-freight copy", () => {
  // All CN i18n keys exist in all 4 languages with no @auto placeholders
  const cnKeys = [
    "crossBorderDetailCn",
    "freightCn",
    "inlandCn",
    "leadCn",
    "poolCn",
    "stage_warehouse_cn",
    "stage_shipped_cn",
    "stage_arrived_cn",
  ] as const;
  for (const key of cnKeys) {
    for (const lang of LANGS) {
      assert.ok(T[key][lang].length > 0 && !T[key][lang].includes("@auto"), `${key}.${lang} must be filled`);
    }
  }
  assert.equal(T.crossBorderDetailCn["zh-Hans"], "工厂直采总价");
  assert.equal(T.freightCn["zh-Hans"], "国内专线物流+入户");
  assert.equal(T.poolCn["zh-Hans"], "同小区团购 · 工厂拼单享阶梯价");

  // Verify required CN strings in Studio.tsx, ExportView.tsx, Flow.tsx, RenoQuoteCard.tsx while overseas strings remain intact
  const root = path.resolve(process.cwd(), "src/components/home");
  const studioSrc = fs.readFileSync(path.join(root, "Studio.tsx"), "utf8");
  const exportSrc = fs.readFileSync(path.join(root, "ExportView.tsx"), "utf8");
  const quoteCardSrc = fs.readFileSync(path.join(root, "RenoQuoteCard.tsx"), "utf8");

  assert.ok(studioSrc.includes("国内三房零穿模配家 + 算全屋人民币总预算"));
  assert.ok(studioSrc.includes("主卧加 L 型 ENF 定制衣柜并出佛山开料单"));
  assert.ok(studioSrc.includes("核查国内水电/燃气/环保避坑与小区团购省钱"));
  assert.ok(studioSrc.includes("确定性引擎核算国内直采总预算"));
  assert.ok(studioSrc.includes("确定性引擎核算 9% GST 到岸价"), "SG streaming label must remain intact");
  assert.ok(studioSrc.includes("{!cn && <FreightQuoteCard"), "FreightQuoteCard must be hidden for CN");

  assert.ok(exportSrc.includes("预计整屋总预算（工厂直采+入户安装）"));
  assert.ok(exportSrc.includes("国内专线物流与入户搬运"));
  assert.ok(exportSrc.includes("排产+国内物流周期"));
  assert.ok(exportSrc.includes("整栋分层预算与国内专车发运单"));
  assert.ok(exportSrc.includes("预计到岸总价"), "Overseas export label must remain intact");

  assert.ok(quoteCardSrc.includes("填入国内半包示例报价单"));
});
