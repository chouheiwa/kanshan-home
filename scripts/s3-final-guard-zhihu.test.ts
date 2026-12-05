// Zhihu Hackathon S3 Final Polish — Workstream 2 (Item #92) Verification Suite:
// - P0-7: Numeric Guard escape hatches (statutory GST rate <=0.1, percent floor 0.15, get_budget taxAmount,
//         NFKC full-width digits, scientific notation guard, Chinese N万M千 / bare "3.8 万" / bare budget numbers,
//         zero-tool turn fallback via report(), tool_start stream event, factoryAi margin & lead-time extraction)
// - P1-1 & P1-3: Visual Numeric Guard emerald underline + before/after diff in ChatBubble & FactoryAiCopilot,
//                Factory AI deterministicMs + 12s LLM polish cap
// - P0-8 & P1-4: Offline questionsFor() representative SG & CN samples, Zhihu 3-line "想法体" share copy + UTM + S3 plaza link,
//                zhihu.ts runCli <= 15_000ms timeout
// Run: KANSHAN_DB=:memory: npx tsx --test scripts/s3-final-guard-zhihu.test.ts
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import test from "node:test";

import {
  decodeNumericGuardTrace,
  extractLeadTimeDays,
  extractMetricsFromAgentTool,
  extractMetricsFromFactoryResult,
  NUMERIC_GUARD_TRACE_NAME,
  verifyAndGuardProseNumbers,
  type AuthoritativeMetric,
} from "../src/lib/numericGuard";
import { runAgent, type AgentToolStartEvent } from "../src/lib/agent/agent";
import {
  FACTORY_AI_LLM_TIMEOUT_MS,
  parseMarginFromMessage,
  runCalculateTieredQuote,
  runDraftBilingualReply,
  runFactoryAiCopilot,
} from "../src/lib/factoryAi";
import { ensureDemoFactoryAccounts, getFactoryById, getFactoryOrderForTenant, type FactorySession } from "../src/lib/factoryAuth";
import { loadAuthenticatedFactoryDesk } from "../src/lib/home/factoryDesk";
import { report } from "../src/lib/home/budget";
import { ZHIHU_CLI_TIMEOUT_MS } from "../src/lib/zhihu";
import { OFFLINE_QUESTIONS_HONEST_NOTICE, questionsFor } from "../src/lib/zhihuSignals";
import { buildZhihuIdeaCopy, withZhihuUtm, ZHIHU_S3_FEEDBACK_LABEL } from "../src/components/home/ZhihuBits";
import type { AgentEvent, Design } from "../src/lib/home/types";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/* ============================================================================
 * 1. P0-7: Statutory GST Rate (9% vs 10%) & Tightened Percent Tolerance
 * ========================================================================== */
test("P0-7: catches and corrects 10% GST when authoritative statutory rate is 9%", () => {
  const metrics: AuthoritativeMetric[] = [
    {
      label: "GST 税率",
      value: 9,
      kind: "percent",
      isStatutoryTaxRate: true,
      toleranceAbs: 0.1,
      aliases: ["gst", "消费税", "税率"],
    },
    {
      label: "套料利用率",
      value: 89.4,
      kind: "percent",
      aliases: ["利用率", "套料"],
    },
  ];

  // 10% GST must be caught & replaced with 9%
  const bad = verifyAndGuardProseNumbers("新加坡进口家具统一征收 10% GST，套料利用率 89.4%。", metrics);
  assert.equal(bad.passed, false);
  assert.ok(bad.correctedCount >= 1, "10% GST vs 9% must trigger correction");
  assert.ok(bad.text.includes("9% GST"), `expected repaired 9% GST, got: ${bad.text}`);
  assert.ok(!bad.text.includes("10% GST"), "hallucinated 10% GST must be replaced");
  assert.ok(bad.mismatches.some((m) => m.label === "GST 税率" && m.found === "10%" && m.expected === "9%"));

  // Exact 9% GST passes cleanly and records verifiedItems
  const good = verifyAndGuardProseNumbers("新加坡进口家具统一征收 9% GST，套料利用率 89.4%。", metrics);
  assert.equal(good.passed, true);
  assert.equal(good.correctedCount, 0);
  assert.equal(good.matchedCount, 2);
  assert.ok(good.verifiedItems.some((v) => v.text === "9%" && v.label === "GST 税率"));

  // General percent floor tightened to 0.15: 8% vs 9% margin is caught (diff=1 > max(0.15, 0.08))
  const marginMetrics: AuthoritativeMetric[] = [
    { label: "目标毛利率", value: 8, kind: "percent", aliases: ["毛利率", "目标毛利"] },
  ];
  const badMargin = verifyAndGuardProseNumbers("按目标毛利率 9% 核算报价。", marginMetrics);
  assert.equal(badMargin.passed, false);
  assert.equal(badMargin.correctedCount, 1);
  assert.ok(badMargin.text.includes("8%"));
});

/* ============================================================================
 * 2. P0-7: NFKC Full-Width Digits, Chinese N万M千, Bare "3.8 万", Bare Budget
 *          Numbers, and Scientific Notation Tail Exclusion
 * ========================================================================== */
test("P0-7: extracts & corrects 3.8 万, 18600, 3万8千元, full-width １８６００元 without garbling, ignoring 1.2e4元", () => {
  const cnMetrics: AuthoritativeMetric[] = [
    {
      label: "国内工厂直采总价",
      value: 25600,
      kind: "money",
      currency: "CNY",
      isPrimaryTotal: true,
      aliases: ["总价", "预算", "合计", "落地价", "报价", "费用", "花费"],
    },
  ];

  // A) Bare "总价约 3.8 万"
  const rBareWan = verifyAndGuardProseNumbers("本套全屋定制方案总价约 3.8 万左右。", cnMetrics);
  assert.equal(rBareWan.passed, false);
  assert.equal(rBareWan.correctedCount, 1);
  assert.ok(rBareWan.text.includes("¥25,600"), `expected ¥25,600, got: ${rBareWan.text}`);
  assert.ok(!rBareWan.text.includes("3.8 万"), "3.8 万 must be replaced cleanly");

  // B) Bare "总价约 18600" & "合计 18,600"
  const rBareNum = verifyAndGuardProseNumbers("本方案总价约 18600，分摊后合计 18,600。", cnMetrics);
  assert.equal(rBareNum.passed, false);
  assert.equal(rBareNum.correctedCount, 2);
  assert.ok(!rBareNum.text.includes("18600") && !rBareNum.text.includes("18,600"));
  assert.ok(rBareNum.text.includes("¥25,600"));

  // C) Compound Chinese "3万8千元" MUST replace entire span (ZERO "3万¥..." garbling!)
  const rCompound = verifyAndGuardProseNumbers("全屋落地总价约 3万8千元，含专线送货安装。", cnMetrics);
  assert.equal(rCompound.passed, false);
  assert.equal(rCompound.correctedCount, 1);
  assert.ok(rCompound.text.includes("总价约 ¥25,600，"), `unexpected replacement: ${rCompound.text}`);
  assert.ok(!rCompound.text.includes("3万¥"), "must NEVER produce garbled '3万¥...' output");
  assert.ok(!rCompound.text.includes("3万8千"), "entire compound span must be replaced");

  // D) Full-width digits "１８６００元" after multi-unit char "㎡" & "…" (offset safety check!)
  const rFullWidth = verifyAndGuardProseNumbers("套内 93㎡ 方案… 总价约 １８６００元，不含软装。", cnMetrics);
  assert.equal(rFullWidth.passed, false);
  assert.equal(rFullWidth.correctedCount, 1);
  assert.ok(rFullWidth.text.includes("套内 93㎡ 方案… 总价约 ¥25,600，不含软装。"), `offset shifted: ${rFullWidth.text}`);

  // E) Scientific notation tail "1.2e4元" must NOT be mis-extracted as "4元"
  const rSci = verifyAndGuardProseNumbers("参考公式系数 1.2e4元 仅用于示意说明。", cnMetrics);
  assert.equal(rSci.checkedCount, 0, "scientific notation tail 1.2e4元 must not mis-extract 4元");
  assert.equal(rSci.correctedCount, 0);
});

/* ============================================================================
 * 3. P0-7: extractMetricsFromAgentTool("get_budget") extracts taxAmount & gstRate
 * ========================================================================== */
test("P0-7: extractMetricsFromAgentTool('get_budget') extracts taxAmount (derived & explicit) and guards GST hallucinations", () => {
  // Derived from real report(d).budget (taxCny + market='SG')
  const sgDesign: Design = {
    id: "sg-tax-extract",
    createdAt: 0,
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    placements: [
      { uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 },
      { uid: "p2", itemId: "BED-Q-OAK", roomId: "bedroom-1", x: 0, z: 0, rot: 0 },
    ],
    messages: [],
    notes: [],
  };
  const { budget } = report(sgDesign);
  const metrics = extractMetricsFromAgentTool("get_budget", { ...budget, items: budget.lines.length });

  const taxMetric = metrics.find((m) => m.label.includes("GST") && m.kind === "money" && m.currency === "SGD");
  const rateMetric = metrics.find((m) => m.label.includes("GST") && m.kind === "percent");
  assert.ok(taxMetric && taxMetric.value > 0, "must extract local SGD GST taxAmount from get_budget");
  assert.ok(rateMetric && rateMetric.value === 9 && rateMetric.isStatutoryTaxRate, "must extract 9% statutory GST rate");

  // Explicit taxAmount field in get_budget data
  const explicitMetrics = extractMetricsFromAgentTool("get_budget", {
    market: "SG",
    currency: "SGD",
    totalLocal: 12000,
    taxAmount: 985,
  });
  const explicitTax = explicitMetrics.find((m) => m.kind === "money" && m.currency === "SGD" && m.value === 985);
  assert.ok(explicitTax, "must extract explicit taxAmount field");

  const guarded = verifyAndGuardProseNumbers(
    "本套新加坡方案到岸总价 SGD 12,000，按 10% GST 核算，GST 约 SGD 1,674。",
    explicitMetrics,
  );
  assert.equal(guarded.passed, false);
  assert.equal(guarded.correctedCount, 2, "must catch both 10% GST rate and hallucinated SGD 1,674 GST amount");
  assert.ok(guarded.text.includes("9% GST"));
  assert.ok(guarded.text.includes("SGD 985"));
  assert.ok(!guarded.text.includes("1,674"));
});

/* ============================================================================
 * 4. P0-7: Zero-Tool Turn Fallback Guard & tool_start Event in agent.ts
 * ========================================================================== */
test("P0-7: runAgent zero-tool turn injects report() totals into numericGuard AND tool turns emit tool_start", async () => {
  let mode: "zero_tool" | "with_tool" = "zero_tool";
  let stepCount = 0;

  const server = createServer(async (req, res) => {
    for await (const _ of req) {
      // drain
    }
    stepCount += 1;
    let message: Record<string, unknown>;
    if (mode === "zero_tool") {
      // LLM directly answers price question WITHOUT calling get_budget!
      message = {
        content: "您这套新加坡 4-Room 方案大概总价约 SGD 500，其中包含 10% GST，非常划算。",
      };
    } else if (stepCount === 1) {
      message = {
        content: null,
        tool_calls: [{ id: "tc1", type: "function", function: { name: "get_budget", arguments: "{}" } }],
      };
    } else {
      message = { content: "已完成核算，价格见明细。" };
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message }] }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.address() as { port: number }).port;
  const prev = { base: process.env.LLM_BASE_URL, key: process.env.LLM_API_KEY, budget: process.env.DAILY_LLM_BUDGET };
  process.env.LLM_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.LLM_API_KEY = "test-key";
  process.env.DAILY_LLM_BUDGET = "0";

  const design: Design = {
    id: "zero-tool-guard-test",
    createdAt: 0,
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    placements: [
      { uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 },
      { uid: "p2", itemId: "BED-Q-OAK", roomId: "bedroom-1", x: 0, z: 0, rot: 0 },
    ],
    messages: [],
    notes: [],
  };

  try {
    // 1) Zero-tool turn: must STILL guard hallucinated SGD 500 & 10% GST via report(d) fallback!
    mode = "zero_tool";
    stepCount = 0;
    const expectedTotal = Math.round(report(design).budget.totalLocal).toLocaleString("en");
    const zeroNext = await runAgent(design, "大概多少钱？", () => {}, { zhihu: false });
    const zeroReply = zeroNext.messages.at(-1)!;
    const guardTrace = zeroReply.tools?.find((t) => t.name === NUMERIC_GUARD_TRACE_NAME);
    assert.ok(guardTrace, "zero-tool turn mentioning prices MUST attach numeric_guard trace");
    const parsed = decodeNumericGuardTrace(guardTrace!.summary)!;
    assert.ok(parsed.correctedCount >= 2, `expected >=2 corrections (total + GST rate), got ${parsed.correctedCount}`);
    assert.ok(!zeroReply.content.includes("SGD 500"), "hallucinated SGD 500 must be repaired");
    assert.ok(zeroReply.content.includes(`SGD ${expectedTotal}`), `must inject authoritative SGD ${expectedTotal}`);
    assert.ok(zeroReply.content.includes("9% GST"), "hallucinated 10% GST must be repaired to 9% GST");

    // 2) Tool turn: must emit { type: "tool_start", name, label } before { type: "tool" }
    mode = "with_tool";
    stepCount = 0;
    const events: Array<AgentEvent | AgentToolStartEvent> = [];
    await runAgent(design, "帮我核算一下到岸预算", (e) => events.push(e), { zhihu: false });
    const startIdx = events.findIndex((e) => e.type === "tool_start" && e.name === "get_budget");
    const doneIdx = events.findIndex((e) => e.type === "tool" && e.name === "get_budget");
    assert.ok(startIdx >= 0, "must emit tool_start event before running tool");
    assert.ok(doneIdx > startIdx, "tool_start must be emitted BEFORE tool completion event");
    const startEv = events[startIdx] as AgentToolStartEvent;
    assert.ok(startEv.label.trim().length > 0, "tool_start event must include a human-readable label");
  } finally {
    server.close();
    if (prev.base === undefined) delete process.env.LLM_BASE_URL;
    else process.env.LLM_BASE_URL = prev.base;
    if (prev.key === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = prev.key;
    if (prev.budget === undefined) delete process.env.DAILY_LLM_BUDGET;
    else process.env.DAILY_LLM_BUDGET = prev.budget;
  }
});

/* ============================================================================
 * 5. P0-7 & P1-3: Factory AI Margin Regex ("8%", "35个点"), Lead-Time Binding,
 *                 deterministicMs & 12s Timeout Cap
 * ========================================================================== */
test("P0-7 & P1-3: factoryAi parses 8% / 35% / 35个点 margins, binds lead-time strictly to 工期/交期, caps LLM timeout <= 12s", async () => {
  assert.equal(parseMarginFromMessage("按 8% 毛利给我试算"), 8);
  assert.equal(parseMarginFromMessage("按 35% 目标毛利率算一下"), 35);
  assert.equal(parseMarginFromMessage("帮我留 35个点 毛利报价"), 35);
  assert.equal(parseMarginFromMessage("下午 3 点前按 8 个点算报价"), 8);
  assert.equal(parseMarginFromMessage("全角 １８％ 毛利"), 18);

  assert.ok(FACTORY_AI_LLM_TIMEOUT_MS <= 12_000, `LLM timeout should be <= 12000ms, got ${FACTORY_AI_LLM_TIMEOUT_MS}`);

  // Lead-time extraction strictly bound to 工期|交期|生产周期|预计
  assert.equal(extractLeadTimeDays("前 7 天刚签单，为了防潮升级 PUR 封边预计增加 3 天工期"), 3);
  assert.equal(extractLeadTimeDays("昨天连续下雨 2 天，交期多 5 天"), 5);
  assert.equal(extractLeadTimeDays("生产周期 14 天，原报价不变"), 14);
  assert.equal(extractLeadTimeDays("前 7 天刚签单，连续下雨 2 天，按原报价出货"), null);

  ensureDemoFactoryAccounts();
  const fac = getFactoryById("fac_foshan_muyu")!;
  const desk = await loadAuthenticatedFactoryDesk(fac);
  const sgOrder = getFactoryOrderForTenant("fac_foshan_muyu", "ord_muyu_sg_01")!;

  // NumericGuard metric extraction for draft_bilingual_reply ignores unrelated "7 天"
  const replyWithUnrelatedDays = runDraftBilingualReply({
    bossNote: "前 7 天刚签单，升级 PUR 封边预计增加 4 天工期，原报价不变",
    order: sgOrder,
    factoryName: fac.name,
  });
  const replyMetrics = extractMetricsFromFactoryResult(replyWithUnrelatedDays);
  const daysMetric = replyMetrics.find((m) => m.kind === "days");
  assert.equal(daysMetric?.value, 4, "must bind lead-time to 4 天工期, NOT unrelated 前 7 天");
  assert.match(replyWithUnrelatedDays.englishReply, /4 days/i);

  const replyWithOnlyUnrelatedDays = runDraftBilingualReply({
    bossNote: "上周下雨 2 天，确认按原报价发货",
    order: sgOrder,
    factoryName: fac.name,
  });
  const noDaysMetrics = extractMetricsFromFactoryResult(replyWithOnlyUnrelatedDays);
  assert.equal(noDaysMetrics.length, 0, "unrelated '2 天' without 工期/交期/生产周期/预计 must not create lead-time metric");

  // 8% margin passes all the way through runCalculateTieredQuote & runFactoryAiCopilot with deterministicMs
  const q8 = runCalculateTieredQuote({ order: sgOrder, targetMarginPct: 8 });
  assert.equal(q8.targetMarginPct, 8);

  const session: FactorySession = {
    user: { id: "u_boss", username: "foshan_boss", displayName: "厂长", role: "owner" },
    factory: fac,
    member: { id: "m_boss", role: "owner", title: "厂长", status: "active" },
    permissions: {
      canQuote: true,
      canManageProduction: true,
      canEditProfile: true,
      canManageMembers: true,
      canDownloadCutlist: true,
    },
  };
  const copilotRes = await runFactoryAiCopilot(session, desk, {
    message: "帮我留 35个点 毛利试算三档阶梯价",
    orderId: "ord_muyu_sg_01",
    skipLlm: true,
  });
  assert.equal(copilotRes.toolUsed, "calculate_tiered_quote");
  assert.equal(copilotRes.toolResult.tool, "calculate_tiered_quote");
  if (copilotRes.toolResult.tool === "calculate_tiered_quote") {
    assert.equal(copilotRes.toolResult.targetMarginPct, 35);
  }
  assert.equal(typeof copilotRes.deterministicMs, "number");
  assert.ok((copilotRes.deterministicMs ?? -1) >= 0);
});

/* ============================================================================
 * 6. P0-8: Offline questionsFor() (SG & CN) + Zhihu "想法体" + UTM + Plaza Link
 * ========================================================================== */
test("P0-8: offline questionsFor() returns 3–5 representative offline_sample questions for both SG and CN", async () => {
  const sgDesign: Design = {
    id: "offline-q-sg",
    createdAt: 0,
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    placements: [{ uid: "s1", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 }],
    messages: [],
    notes: [],
  };
  const sgQs = await questionsFor(
    sgDesign,
    async () => [],
    async () => [],
  );
  assert.ok(sgQs.length >= 3 && sgQs.length <= 5, `SG offline questions must be 3..5, got ${sgQs.length}`);
  assert.ok(sgQs.every((q) => q.source === "offline_sample"), "every SG offline pick must be tagged offline_sample");
  assert.ok(sgQs.every((q) => q.honestNotice === OFFLINE_QUESTIONS_HONEST_NOTICE));
  assert.ok(sgQs.some((q) => /新加坡|BTO|HDB|GST/.test(q.title)));

  const cnDesign: Design = {
    id: "offline-q-cn",
    createdAt: 0,
    market: "CN",
    lang: "zh-Hans",
    floorplanId: "cn-3br-105",
    placements: [{ uid: "s1", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 }],
    messages: [],
    notes: [],
  };
  const cnQs = await questionsFor(
    cnDesign,
    async () => [],
    async () => [],
  );
  assert.ok(cnQs.length >= 3 && cnQs.length <= 5, `CN offline questions must be 3..5, got ${cnQs.length}`);
  assert.ok(cnQs.every((q) => q.source === "offline_sample"), "every CN offline pick must be tagged offline_sample");
  assert.ok(cnQs.every((q) => q.honestNotice === OFFLINE_QUESTIONS_HONEST_NOTICE));
  assert.ok(cnQs.some((q) => /佛山|全屋定制|ENF|半包/.test(q.title)));
  assert.ok(cnQs.every((q) => !/海运|GST|BTO|HDB/.test(q.title)), "CN domestic questions must not mention sea freight/GST/BTO");
});

test("P0-8 & P1-1 & P1-4: ZhihuBits UTM & 3-line 想法体 copy, ChatBubble/FactoryAiCopilot guard visuals, and zhihu.ts 15s CLI timeout", () => {
  // P1-4: zhihu.ts runCli timeout <= 15_000ms and zero 240_000 leftovers
  assert.ok(ZHIHU_CLI_TIMEOUT_MS <= 15_000, `ZHIHU_CLI_TIMEOUT_MS must be <= 15000ms, got ${ZHIHU_CLI_TIMEOUT_MS}`);
  const zhihuSrc = readSrc("src/lib/zhihu.ts");
  assert.ok(!zhihuSrc.includes("240_000"), "src/lib/zhihu.ts must not retain 240_000ms CLI timeout");
  assert.ok(!zhihuSrc.includes('"240s"'), "src/lib/zhihu.ts must not pass 240s CLI flag");

  // P0-8: UTM helper + 3-line Zhihu Idea copy
  const utmUrl = withZhihuUtm("https://www.zhihu.com/question/12345");
  assert.ok(utmUrl.includes("utm_source=kanshan_home") && utmUrl.includes("utm_medium=s3_demo"));

  const ideaHome = buildZhihuIdeaCopy({
    title: "测试实录",
    markdown: "本次全屋共配置 **12 件**家具，到岸总价 **SGD 8,992**，共省下 **SGD 6,100（约 40%）**，综合板材利用率 **87%**。",
    mode: "homeowner",
    tags: ["#装修避坑", "#新加坡BTO", "#佛山家具出海"],
  });
  assert.equal(ideaHome.split("\n").length, 3, "Zhihu Idea copy must be exactly 3 lines");
  assert.ok(ideaHome.includes("SGD 8,992") && ideaHome.includes("87%") && ideaHome.includes("utm_source=kanshan_home"));

  const ideaFactory = buildZhihuIdeaCopy({
    title: "工厂出海复盘",
    markdown: "累计排产 **3 笔海外订单（共 28 件）**，累计开料 **42 张**大板，平均利用率 **89%**。",
    mode: "factory",
    tags: ["#佛山家具出海", "#全屋定制"],
  });
  assert.equal(ideaFactory.split("\n").length, 3, "Factory Zhihu Idea copy must be exactly 3 lines");
  assert.ok(ideaFactory.includes("42 张") && ideaFactory.includes("89%") && ideaFactory.includes("utm_source=kanshan_home"));

  // Static audit of UI components for required P0-8 & P1-1 elements
  const zhihuBitsSrc = readSrc("src/components/home/ZhihuBits.tsx");
  assert.ok(zhihuBitsSrc.includes("一键复制知乎想法体（3 行实测数据 + 链接）"));
  assert.ok(zhihuBitsSrc.includes(ZHIHU_S3_FEEDBACK_LABEL));
  assert.ok(zhihuBitsSrc.includes("https://www.zhihu.com/hackathon/project/30210?activity_code=zhihu_hackathon_2026_p3"));
  assert.ok(zhihuBitsSrc.includes("utm_source"));
  assert.ok(zhihuBitsSrc.includes("utm_medium"));
  assert.ok(!zhihuBitsSrc.includes("ZHIHU_ACCESS_SECRET"), "ZhihuBits must not leak ZHIHU_ACCESS_SECRET");

  const chatBubbleSrc = readSrc("src/components/home/ChatBubble.tsx");
  assert.ok(chatBubbleSrc.includes("确定性引擎核定"));
  assert.ok(chatBubbleSrc.includes("已由确定性引擎自动纠偏"));
  assert.ok(chatBubbleSrc.includes("numeric-guard-inline-verified"));
  assert.ok(chatBubbleSrc.includes("numeric-guard-diff-panel"));

  const factoryCopilotSrc = readSrc("src/components/home/FactoryAiCopilot.tsx");
  assert.ok(factoryCopilotSrc.includes("确定性引擎核算 · AI 已润色"));
  assert.ok(factoryCopilotSrc.includes("确定性引擎直出"));
  assert.ok(factoryCopilotSrc.includes("确定性引擎核定"));
  assert.ok(factoryCopilotSrc.includes("factory-numeric-guard-diff-panel"));
});
