// S3 P0/P1 Polish Sprint — Workstream C (Item #75) Verification Suite:
// - P0-3: Zhihu API 10s timeout, 7-day KV cache (evidence.ts), 5-min negative cache, daily zhida & LLM budget guards
// - P0-4: Truthful Zhihu capabilities summary (no fake active:true offline), zero ZHIHU_ACCESS_SECRET in UI,
//         live hot-list strict relevance filter + zhihu_search supplement, transparent offline gate self-check notice
// - P0-6: Code-enforced numeric consistency guard (numericGuard.ts + agent.ts + factoryAi.ts + ChatBubble.tsx)
// - P1-6: Contextual agent toolset scoping (selectToolsForTurn)
// Run: KANSHAN_DB=:memory: npx tsx --test scripts/s3-zhihu-numeric-guard.test.ts
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import test from "node:test";

import {
  decodeNumericGuardTrace,
  encodeNumericGuardTrace,
  extractMetricsFromFactoryResult,
  NUMERIC_GUARD_TRACE_NAME,
  verifyAndGuardProseNumbers,
  type AuthoritativeMetric,
} from "../src/lib/numericGuard";
import {
  consumeDailyLlmBudget,
  consumeZhidaBudget,
  getDailyLlmBudgetStatus,
  getZhidaBudgetStatus,
  getZhihuCapabilitiesSummary,
  getZhihuEcosystemInsights,
  globalSearch,
  hotList,
  OFFLINE_GLOBAL_STATUS_LABEL,
  zhida,
  type SearchItem,
} from "../src/lib/zhihu";
import {
  findExperience,
  findPerspectives,
  prewarmDemoZhihuEvidence,
} from "../src/lib/evidence";
import { OFFLINE_GATE_SELF_CHECK_NOTICE, signalsWithAuditFor } from "../src/lib/zhihuSignals";
import { selectToolsForTurn, TOOL_DEFS } from "../src/lib/agent/tools";
import { runAgent } from "../src/lib/agent/agent";
import { runCalculateTieredQuote, runFactoryAiCopilot } from "../src/lib/factoryAi";
import { ensureDemoFactoryAccounts, getFactoryById, getFactoryOrderForTenant, type FactorySession } from "../src/lib/factoryAuth";
import { loadAuthenticatedFactoryDesk } from "../src/lib/home/factoryDesk";
import type { Design } from "../src/lib/home/types";

const OFFLINE_ENV: Record<string, string | undefined> = {
  ZHIHU_ACCESS_SECRET: "",
  ZHIHU_CLI: "",
};

const LIVE_ENV: Record<string, string | undefined> = {
  ZHIHU_ACCESS_SECRET: "s3_unit_test_secret",
  ZHIHU_CLI: "",
};

/* ============================================================================
 * 1. P0-6: Numeric Consistency Guard (SGD / CNY / % / board counts + Factory AI + Agent)
 * ========================================================================== */
test("P0-6 verifyAndGuardProseNumbers: passes matching SGD/CNY/percent/board figures cleanly", () => {
  const metrics: AuthoritativeMetric[] = [
    { label: "到岸总价", value: 8992, kind: "money", currency: "SGD", isPrimaryTotal: true, aliases: ["到岸总价", "总价"] },
    { label: "佛山出厂价", value: 31800, kind: "money", currency: "CNY", aliases: ["出厂价", "工厂价"] },
    { label: "板材利用率", value: 89.4, kind: "percent", aliases: ["利用率", "套料"] },
    { label: "大板张数", value: 18, kind: "count", unit: "boards", aliases: ["大板", "标准板", "张"] },
    { label: "家具件数", value: 12, kind: "count", unit: "items", aliases: ["家具", "共"] },
  ];

  const goodProse =
    "本方案共 12 件家具，到岸总价为 S$8,992（对应佛山出厂价 ¥31,800），定制柜共需 18 张大板，套料利用率 89.4%。";
  const res = verifyAndGuardProseNumbers(goodProse, metrics);

  assert.equal(res.passed, true);
  assert.equal(res.correctedCount, 0);
  assert.equal(res.checkedCount, 5);
  assert.equal(res.matchedCount, 5);
  assert.equal(res.mismatches.length, 0);
  assert.equal(res.text, goodProse);
});

test("P0-6 verifyAndGuardProseNumbers: catches and repairs hallucinated SGD/CNY totals, percentages & board counts", () => {
  const metrics: AuthoritativeMetric[] = [
    { label: "到岸总价", value: 8992, kind: "money", currency: "SGD", isPrimaryTotal: true, aliases: ["到岸总价", "总价"] },
    { label: "佛山出厂价", value: 31800, kind: "money", currency: "CNY", aliases: ["出厂价"] },
    { label: "套料利用率", value: 89.4, kind: "percent", aliases: ["利用率", "套料"] },
    { label: "大板张数", value: 18, kind: "count", unit: "boards", aliases: ["大板", "用板"] },
  ];

  const hallucinatedProse =
    "本次方案到岸总价仅需 S$6,200，佛山出厂价约 ¥45,000，预计需要 26 张大板，套料利用率高达 97.5%。";
  const res = verifyAndGuardProseNumbers(hallucinatedProse, metrics);

  assert.equal(res.passed, false);
  assert.equal(res.correctedCount, 4);
  assert.equal(res.mismatches.length, 4);
  assert.ok(res.text.includes("SGD 8,992"), "must repair hallucinated SGD total");
  assert.ok(res.text.includes("¥31,800"), "must repair hallucinated CNY amount");
  assert.ok(res.text.includes("18 张"), "must repair hallucinated board count");
  assert.ok(res.text.includes("89.4%"), "must repair hallucinated utilization %");
  assert.ok(res.text.includes("引擎数值一致性校验已自动纠偏"));

  // Trace codec round-trip
  const encoded = encodeNumericGuardTrace(res);
  const decoded = decodeNumericGuardTrace(encoded);
  assert.deepEqual(decoded?.checkedCount, res.checkedCount);
  assert.deepEqual(decoded?.correctedCount, res.correctedCount);
});

test("P0-6 Factory AI numericGuard: falls back to deterministic template when LLM hallucinates quote total", async () => {
  ensureDemoFactoryAccounts();
  const fac = getFactoryById("fac_foshan_muyu")!;
  const desk = await loadAuthenticatedFactoryDesk(fac);
  const cnOrder = getFactoryOrderForTenant("fac_foshan_muyu", "ord_muyu_cn_04")!;
  const quoteRes = runCalculateTieredQuote({ order: cnOrder, targetMarginPct: 26 });
  const metrics = extractMetricsFromFactoryResult(quoteRes);
  assert.ok(metrics.length >= 10);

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

  let llmText = "";
  const server = createServer(async (req, res) => {
    for await (const _ of req) {
      // drain
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: llmText } }] }));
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

  try {
    // Case A: LLM hallucinates wrong 1-home price & margin -> must fall back to deterministic template
    llmText =
      "根据佛山工厂核算，本次国内直发单户直接成本为 ¥99,888，目标毛利率 48%，单户建议价 ¥188,888，预估 45 张大板。";
    const badRes = await runFactoryAiCopilot(session, desk, {
      tool: "calculate_tiered_quote",
      orderId: "ord_muyu_cn_04",
      targetMarginPct: 26,
    });
    assert.equal(badRes.mode, "deterministic_offline", "must fall back to deterministic template on numeric mismatch");
    assert.ok(badRes.numericGuard && badRes.numericGuard.correctedCount > 0, "must record corrected mismatches");
    assert.equal(badRes.numericGuard.passed, false);
    assert.ok(!badRes.reply.includes("188,888"), "hallucinated price must not appear in final reply");
    assert.ok(badRes.reply.includes(quoteRes.tiers[0].unitBatchCny.toLocaleString("en")), "deterministic quote total must appear");

    // Case B: LLM preserves authoritative figures -> keeps LLM polish with passed=true
    llmText = `已完成国内直发报价复核：本批次预估 ${quoteRes.estimatedSheets} 张大板，按目标毛利率 ${quoteRes.targetMarginPct}% 核算，单户直接成本 ¥${quoteRes.costBreakdown.totalDirectCostCny.toLocaleString("en")}，单户建议价 ¥${quoteRes.tiers[0].unitBatchCny.toLocaleString("en")}，建议优先推 3 户团购方案。`;
    const goodRes = await runFactoryAiCopilot(session, desk, {
      tool: "calculate_tiered_quote",
      orderId: "ord_muyu_cn_04",
      targetMarginPct: 26,
    });
    assert.equal(goodRes.mode, "llm_with_deterministic_tools");
    assert.ok(goodRes.numericGuard && goodRes.numericGuard.passed === true);
    assert.ok(goodRes.numericGuard.checkedCount >= 3);
    assert.equal(goodRes.numericGuard.correctedCount, 0);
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

test("P0-6 Agent numericGuard: catches hallucinated SGD total after get_budget and records numeric_guard trace", async () => {
  const requests: number[] = [];
  const server = createServer(async (req, res) => {
    for await (const _ of req) {
      // drain
    }
    requests.push(1);
    const message =
      requests.length === 1
        ? { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "get_budget", arguments: "{}" } }] }
        : { content: "本次新加坡 4-Room BTO 方案共 2 件家具，到岸总价仅为 S$120，非常划算。" };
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

  try {
    const design: Design = {
      id: "guard-agent-test",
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
    const next = await runAgent(design, "帮我核算一下到岸预算", () => {}, { zhihu: false });
    const assistantMsg = next.messages.at(-1)!;
    const guardTrace = assistantMsg.tools?.find((t) => t.name === NUMERIC_GUARD_TRACE_NAME);
    assert.ok(guardTrace, "must attach numeric_guard trace when numbers were checked");
    const parsed = decodeNumericGuardTrace(guardTrace!.summary)!;
    assert.ok(parsed.checkedCount >= 1);
    assert.ok(parsed.correctedCount >= 1, "hallucinated S$120 must be caught and repaired");
    assert.equal(parsed.passed, false);
    assert.ok(!assistantMsg.content.includes("S$120"), "hallucinated S$120 must be replaced in final prose");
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
 * 2. P0-3 & P0-4: Zhihu Daily Budget Guard, Negative Cache, Hot-List Filter & Truthful UI
 * ========================================================================== */
test("P0-3 Zhihu daily zhida budget guard & global LLM budget guard enforce caps without throwing", async () => {
  const fixedDay = Date.UTC(2027, 2, 15, 4, 0, 0); // isolated future date key in KV cache
  const envCap2: Record<string, string | undefined> = {
    ...LIVE_ENV,
    ZHIHU_DAILY_ZHIDA_BUDGET: "2",
    DAILY_LLM_BUDGET: "2",
  };

  assert.equal(getZhidaBudgetStatus(envCap2, fixedDay).remaining, 2);
  assert.equal(consumeZhidaBudget(1, envCap2, fixedDay).allowed, true);
  assert.equal(consumeZhidaBudget(1, envCap2, fixedDay).allowed, true);
  const third = consumeZhidaBudget(1, envCap2, fixedDay);
  assert.equal(third.allowed, false);
  assert.equal(third.status.exhausted, true);

  // Actual zhida() call with cap=1 stops calling upstream on 2nd invocation and returns "" gracefully
  const cap1Env: Record<string, string | undefined> = {
    ...LIVE_ENV,
    ZHIHU_DAILY_ZHIDA_BUDGET: "1",
  };
  // Reset today's zhida counter by checking remaining after setting cap to current used + 1
  const currentUsed = getZhidaBudgetStatus(cap1Env).used;
  const exactCapEnv: Record<string, string | undefined> = {
    ...LIVE_ENV,
    ZHIHU_DAILY_ZHIDA_BUDGET: String(currentUsed + 1),
  };
  let upstreamCalls = 0;
  const mockFetch: typeof fetch = async () => {
    upstreamCalls++;
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "zhida-ok" } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  const firstOut = await zhida("zhida-fast-1p5", [{ role: "user", content: "hi" }], {
    fetchImpl: mockFetch,
    env: exactCapEnv,
    bypassCache: true,
  });
  const secondOut = await zhida("zhida-fast-1p5", [{ role: "user", content: "hi again" }], {
    fetchImpl: mockFetch,
    env: exactCapEnv,
    bypassCache: true,
  });
  assert.equal(firstOut, "zhida-ok");
  assert.equal(secondOut, "", "must degrade cleanly to empty string when daily zhida cap is exhausted");
  assert.equal(upstreamCalls, 1, "must stop calling upstream zhida once cap is reached");

  // Global daily LLM budget guard (and opt-out with 0)
  assert.equal(consumeDailyLlmBudget(1, envCap2, fixedDay).allowed, true);
  assert.equal(consumeDailyLlmBudget(1, envCap2, fixedDay).allowed, true);
  assert.equal(consumeDailyLlmBudget(1, envCap2, fixedDay).allowed, false);
  assert.equal(getDailyLlmBudgetStatus({ DAILY_LLM_BUDGET: "0" }, fixedDay).unlimited, true);
  assert.equal(consumeDailyLlmBudget(1, { DAILY_LLM_BUDGET: "0" }, fixedDay).allowed, true);
});

test("P0-3 Negative cache avoids hammering failing upstream hot_list & global_search endpoints", async () => {
  let hotCalls = 0;
  const failingHotFetch: typeof fetch = async () => {
    hotCalls++;
    return new Response("upstream timeout", { status: 503 });
  };
  // First call fails -> writes 5-min negative cache & degrades to offline benchmarks
  const h1 = await hotList(7, { fetchImpl: failingHotFetch, env: LIVE_ENV });
  assert.equal(h1[0].IsOfflineFallback, true);
  assert.equal(hotCalls, 1);

  // Second call hits negative cache -> 0 upstream calls
  const h2 = await hotList(7, { fetchImpl: failingHotFetch, env: LIVE_ENV });
  assert.equal(h2[0].IsOfflineFallback, true);
  assert.equal(hotCalls, 1, "negative cache must prevent hammering failing hot_list");

  let globalCalls = 0;
  const failingGlobalFetch: typeof fetch = async () => {
    globalCalls++;
    return new Response("bad gateway", { status: 502 });
  };
  const g1 = await globalSearch("neg-cache-test-unique-query", 2, { fetchImpl: failingGlobalFetch, env: LIVE_ENV });
  assert.equal(g1[0].IsOfflineFallback, true);
  assert.equal(globalCalls, 1);
  const g2 = await globalSearch("neg-cache-test-unique-query", 2, { fetchImpl: failingGlobalFetch, env: LIVE_ENV });
  assert.equal(g2[0].IsOfflineFallback, true);
  assert.equal(globalCalls, 1, "negative cache must prevent hammering failing global_search");
});

test("P0-4 Live hot-list filters out 0-score celebrity topics and supplements from zhihu_search with honest labels", async () => {
  let searchCalled = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/api/v1/content/hot_list") {
      return new Response(
        JSON.stringify({
          Code: 0,
          Message: "ok",
          Data: {
            Items: [
              { Title: "某顶流明星红毯造型引发全网热议", Url: "https://www.zhihu.com/question/celeb-1", ThumbnailUrl: "", Summary: "娱乐圈最新八卦盘点。" },
              { Title: "某电竞战队昨晚逆转夺冠", Url: "https://www.zhihu.com/question/esports-2", ThumbnailUrl: "", Summary: "赛后采访汇总。" },
              { Title: "新加坡 HDB 组屋装修防空壕能打孔吗？", Url: "https://www.zhihu.com/question/hdb-3", ThumbnailUrl: "", Summary: "组屋装修避坑实录。" },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.pathname === "/api/v1/content/zhihu_search") {
      searchCalled++;
      return new Response(
        JSON.stringify({
          Code: 0,
          Message: "ok",
          Data: {
            Items: [
              {
                Title: "佛山家具海运新加坡 BTO 拼箱 9% GST 实测避坑 - 知乎",
                ContentType: "Answer",
                ContentID: "sup-1",
                ContentText: "从佛山顺德直采全屋家具拼箱海运到新加坡，算上 9% GST 依然比本地零售便宜四成。",
                Url: "https://www.zhihu.com/question/sup-1/answer/1",
                CommentCount: 12,
                VoteUpCount: 156,
                AuthorName: "狮城买家",
                AuthorAvatar: "",
                AuthorBadgeText: "",
                EditTime: 0,
                AuthorityLevel: "",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.pathname === "/api/v1/content/global_search") {
      return new Response(
        JSON.stringify({
          Code: 0,
          Message: "ok",
          Data: {
            Items: [
              {
                Title: "IRAS GST 9% Official",
                Url: "https://www.iras.gov.sg/gst",
                Snippet: "9% GST applies to imported goods.",
                SiteName: "IRAS",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("not found", { status: 404 });
  };

  const insights = await getZhihuEcosystemInsights("SG", {
    fetchImpl: mockFetch,
    bypassCache: true,
    env: LIVE_ENV,
  });

  // Zero celebrity/esports topics allowed!
  assert.ok(insights.hotTopics.every((t) => !/明星|红毯|电竞/.test(t.title)), "0-score celebrity/esports topics must be strictly excluded");
  assert.ok(insights.hotTopics.every((t) => t.relevanceScore > 0));
  assert.ok(searchCalled >= 1, "must supplement via zhihu_search when <2 live hot_list items are relevant");
  assert.ok(insights.hotTopics.some((t) => t.source === "hot_list" && t.sourceLabel === "知乎热榜 · 家装相关"));
  assert.ok(insights.hotTopics.some((t) => t.source === "zhihu_search" && /^知乎实测 · /.test(t.sourceLabel)));
});

test("P0-4 Truthful offline capability summary: zero active:true offline & zero ZHIHU_ACCESS_SECRET in user-facing copy", async () => {
  const offline = getZhihuCapabilitiesSummary(OFFLINE_ENV);
  assert.equal(offline.mode, "offline_fallback");
  assert.equal(offline.liveCount, 0);
  assert.ok(offline.capabilities.every((c) => c.active === false), "unconfigured capabilities must NEVER report active: true");
  assert.match(offline.summaryBadge, /离线基线模式/);
  assert.ok(!OFFLINE_GLOBAL_STATUS_LABEL.includes("ZHIHU_ACCESS_SECRET"));

  // Check UI source files for zero developer env-var leaks in user-facing strings
  const uiFiles = [
    "src/components/home/ZhihuInsightsCard.tsx",
    "src/components/home/ZhihuBits.tsx",
    "src/components/home/Studio.tsx",
    "src/lib/zhihuSignals.ts",
  ];
  for (const rel of uiFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.ok(!content.includes("ZHIHU_ACCESS_SECRET"), `${rel} must not expose ZHIHU_ACCESS_SECRET to users`);
  }

  // Offline self-check notice is explicitly transparent
  const offlineAudit = await signalsWithAuditFor([], "SG", async () => [], null);
  assert.equal(offlineAudit.auditSource, "gate_self_check");
  assert.equal(offlineAudit.auditNotice, OFFLINE_GATE_SELF_CHECK_NOTICE);
  assert.match(offlineAudit.auditNotice, /离线闸门自检样本/);
});

/* ============================================================================
 * 3. P0-3: evidence.ts 7-Day KV Cache & No zhida-thinking Fallback
 * ========================================================================== */
test("P0-3 evidence.ts: 7-day KV cache serves repeat queries with 0 extra upstream calls & prewarm skips offline", async () => {
  const realQuote = "新加坡组屋的防空房墙体绝对不能打孔或敲改，提前和装修队确认好许可再进场";
  const mockItems: SearchItem[] = [
    {
      Title: "新加坡组屋装修防空壕 - 知乎",
      ContentType: "Answer",
      ContentID: "ev-cache-1",
      ContentText: `过来人提醒：${realQuote}，这样最稳妥不会返工。`,
      Url: "https://www.zhihu.com/question/888/answer/999",
      CommentCount: 5,
      VoteUpCount: 120,
      AuthorName: "狮城装修人",
      AuthorAvatar: "",
      AuthorBadgeText: "家装答主",
      EditTime: 0,
      AuthorityLevel: "",
    },
  ];

  let searchCalls = 0;
  let askCalls = 0;
  const search = async () => {
    searchCalls++;
    return mockItems;
  };
  const ask = async () => {
    askCalls++;
    return JSON.stringify({ source: "Q-1", quote: realQuote });
  };

  const ev1 = await findExperience("  新加坡  组屋 防空房 缓存测试 ", "HDB shelter", { search, ask });
  assert.ok(ev1?.verified);
  assert.equal(searchCalls, 1);
  assert.equal(askCalls, 1);

  // Repeat query with different whitespace/casing hits 7-day KV cache (0 additional upstream calls)
  const ev2 = await findExperience("新加坡 组屋 防空房 缓存测试", "HDB shelter", { search, ask });
  assert.equal(ev2?.quote, realQuote);
  assert.equal(searchCalls, 1, "repeat experience query must hit 7-day KV cache");
  assert.equal(askCalls, 1, "repeat experience query must not call zhida twice");

  // Perspectives 7-day KV cache
  let pSearch = 0;
  let pAsk = 0;
  const pQuotePro = "实木多层板防潮抗变形表现更稳，适合湿热地区的全屋定制柜体";
  const pQuoteCon = "颗粒板握钉力和成本优势明显，但遇到潮湿封边不好容易鼓包";
  const pItems: SearchItem[] = [
    {
      Title: "板材对比 - 知乎",
      ContentType: "Answer",
      ContentID: "p-1",
      ContentText: `实测对比：${pQuotePro}，预算允许优先考虑。`,
      Url: "https://www.zhihu.com/question/101/answer/1",
      CommentCount: 1,
      VoteUpCount: 50,
      AuthorName: "答主甲",
      AuthorAvatar: "",
      AuthorBadgeText: "",
      EditTime: 0,
      AuthorityLevel: "",
    },
    {
      Title: "板材对比 - 知乎",
      ContentType: "Answer",
      ContentID: "p-2",
      ContentText: `另外提醒：${pQuoteCon}，务必要选 PUR 封边。`,
      Url: "https://www.zhihu.com/question/101/answer/2",
      CommentCount: 1,
      VoteUpCount: 40,
      AuthorName: "答主乙",
      AuthorAvatar: "",
      AuthorBadgeText: "",
      EditTime: 0,
      AuthorityLevel: "",
    },
  ];
  const ps1 = await findPerspectives("实木多层板 颗粒板 缓存测试", "实木多层板 vs 颗粒板", {
    search: async () => {
      pSearch++;
      return pItems;
    },
    ask: async () => {
      pAsk++;
      return JSON.stringify({
        pro: { source: "P-1", quote: pQuotePro },
        con: { source: "P-2", quote: pQuoteCon },
      });
    },
  });
  assert.equal(ps1.length, 2);
  assert.equal(pSearch, 1);
  assert.equal(pAsk, 1);

  const ps2 = await findPerspectives("  实木多层板  颗粒板 缓存测试 ", "实木多层板 vs 颗粒板", {
    search: async () => {
      pSearch++;
      return pItems;
    },
    ask: async () => {
      pAsk++;
      return "{}";
    },
  });
  assert.equal(ps2.length, 2);
  assert.equal(pSearch, 1, "repeat perspectives query must hit 7-day KV cache");
  assert.equal(pAsk, 1);

  // prewarmDemoZhihuEvidence skips cleanly when unconfigured
  const skipped = await prewarmDemoZhihuEvidence({ zhihuOpts: { env: OFFLINE_ENV } });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.warmed, 0);
});

/* ============================================================================
 * 4. P1-6: Contextual Agent Toolset Scoping (selectToolsForTurn)
 * ========================================================================== */
test("P1-6 selectToolsForTurn: narrows standard SG HDB turns to <=25 tools while retaining villa/MEP/CN tools when relevant", () => {
  assert.ok(TOOL_DEFS.length >= 50, "full TOOL_DEFS should still register all 50+ tools");

  // 1) Standard single-floor SG HDB 1-click capsule turn (furnishing + cabinets + budget + compliance + Zhihu)
  const sgCapsuleTools = selectToolsForTurn(
    "帮我给这套新加坡 4-Room BTO 搭配原木家具和定制衣柜，算清含 9% GST 到岸预算，检查合规和知乎避坑",
    { market: "SG", floorplanId: "sg-hdb-4rm" },
  );
  const sgNames = new Set(sgCapsuleTools.map((t) => t.function.name));
  assert.ok(
    sgCapsuleTools.length >= 16 && sgCapsuleTools.length <= 25,
    `expected 16..25 tools for standard SG HDB capsule turn, got ${sgCapsuleTools.length}`,
  );
  assert.ok(sgNames.has("get_floorplan"));
  assert.ok(sgNames.has("place_items"));
  assert.ok(sgNames.has("get_budget"));
  assert.ok(sgNames.has("auto_cabinets"));
  assert.ok(sgNames.has("zhihu_experience"));
  assert.ok(!sgNames.has("add_level_staircase"), "single-floor HDB turn should not bloat prompt with villa staircase tool");
  assert.ok(!sgNames.has("plan_wall_demolition"), "furnishing turn should not include demolition tool");

  // 2) Multi-story villa context automatically unlocks multi-level staircase & openings tools
  const villaTools = selectToolsForTurn("帮我给二楼卧室配床并优化楼梯动线", {
    market: "JP",
    levels: {
      enabled: true,
      buildingType: "ikkodate",
      activeLevelIndex: 1,
      showStacked3D: true,
      levels: [
        { id: "lvl-1f", levelIndex: 0, label: { en: "1F", "zh-Hans": "1F", "zh-Hant": "1F", ja: "1F" }, elevationM: 0, ceilingHeightM: 2.6 },
        { id: "lvl-2f", levelIndex: 1, label: { en: "2F", "zh-Hans": "2F", "zh-Hant": "2F", ja: "2F" }, elevationM: 2.85, ceilingHeightM: 2.6 },
      ],
    },
  });
  const villaNames = new Set(villaTools.map((t) => t.function.name));
  assert.ok(villaNames.has("add_level_staircase"), "multi-story turn must retain add_level_staircase");
  assert.ok(villaNames.has("auto_furnish"));

  // 3) Mainland China domestic MEP + quote audit + contract audit turn retains all CN-relevant tools
  const cnMepQuoteTools = selectToolsForTurn(
    "这是深圳毛坯房，请按国标排一下水电插座回路和地暖，再帮我审一下装修公司半包报价单和合同条款",
    { market: "CN" },
  );
  const cnNames = new Set(cnMepQuoteTools.map((t) => t.function.name));
  assert.ok(cnNames.has("auto_electrical"));
  assert.ok(cnNames.has("auto_plumbing"));
  assert.ok(cnNames.has("auto_heating"));
  assert.ok(cnNames.has("review_reno_quote"));
  assert.ok(cnNames.has("audit_contract"));
});
