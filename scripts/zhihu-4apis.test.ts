// Unit & integration tests for S3 Workstream 2:
// 1. All 4 official Zhihu Hackathon S3 Open Capabilities (hot_list, zhihu_search, global_search, zhida)
// 2. globalSearch() live mock, 7-day kv_cache hit, and graceful offline fallback
// 3. hotList() live mock + active topic scoring & offline fallback
// 4. getZhihuEcosystemInsights() & GET /api/zhihu/insights route
// 5. Bilateral Zhihu UGC Draft Generator (Homeowner & Factory modes + zero PII leakage)
// Run: npx tsx --test scripts/zhihu-4apis.test.ts
import assert from "node:assert/strict";
import test from "node:test";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import {
  getZhihuCapabilitiesSummary,
  getZhihuEcosystemInsights,
  globalSearch,
  hotList,
  LIVE_GLOBAL_STATUS_LABEL,
  OFFLINE_GLOBAL_STATUS_LABEL,
} from "../src/lib/zhihu";
import { GET as insightsGET } from "../src/app/api/zhihu/insights/route";
import {
  buildFactoryZhihuDraft,
  buildHomeownerZhihuDraft,
  enhanceArticleToHomeownerDraft,
  stripPiiForFactoryDraft,
} from "../src/lib/home/zhihuDraft";

const OFFLINE_ENV: Record<string, string | undefined> = {
  ZHIHU_ACCESS_SECRET: "",
  ZHIHU_CLI: "",
};

const LIVE_ENV: Record<string, string | undefined> = {
  ZHIHU_ACCESS_SECRET: "s3_live_test_secret_token",
  ZHIHU_CLI: "",
};

test("getZhihuCapabilitiesSummary: reports all 4 official S3 APIs, quotas, wiring & live/offline mode", () => {
  const offline = getZhihuCapabilitiesSummary(OFFLINE_ENV);
  assert.equal(offline.totalCount, 4);
  assert.equal(offline.wiredCount, 4);
  assert.equal(offline.mode, "offline_fallback");
  assert.deepEqual(
    offline.capabilities.map((c) => c.id),
    ["hot_list", "zhihu_search", "global_search", "zhida"],
  );
  const byId = Object.fromEntries(offline.capabilities.map((c) => [c.id, c]));
  assert.equal(byId.hot_list.endpoint, "/api/v1/content/hot_list");
  assert.equal(byId.hot_list.dailyQuota, "100/day");
  assert.equal(byId.zhihu_search.endpoint, "/api/v1/content/zhihu_search");
  assert.equal(byId.zhihu_search.dailyQuota, "5000/day");
  assert.equal(byId.global_search.endpoint, "/api/v1/content/global_search");
  assert.equal(byId.global_search.dailyQuota, "5000/day");
  assert.equal(byId.zhida.endpoint, "/v1/chat/completions");
  assert.equal(byId.zhida.dailyQuota, "100/day");

  const live = getZhihuCapabilitiesSummary(LIVE_ENV);
  assert.equal(live.mode, "live");
  assert.equal(live.backend, "http");
  assert.ok(live.capabilities.every((c) => c.mode === "live" && c.active));
});

test("globalSearch(): live mock parses /api/v1/content/global_search, caches 7d in kv_cache, and degrades cleanly offline", async () => {
  let fetchCalls = 0;
  const mockFetch: typeof fetch = async (input, init) => {
    fetchCalls++;
    const url = new URL(String(input));
    assert.equal(url.pathname, "/api/v1/content/global_search");
    assert.equal(url.searchParams.get("Query"), "Singapore IRAS GST 9% test");
    assert.equal(url.searchParams.get("Count"), "3");
    const hdrs = init?.headers as Record<string, string>;
    assert.equal(hdrs.Authorization, "Bearer s3_live_test_secret_token");
    return new Response(
      JSON.stringify({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: "IRAS | GST Rate Change to 9%",
              Url: "https://www.iras.gov.sg/taxes/gst-9",
              Snippet: "The GST rate in Singapore increased from 8% to 9% with effect from 1 Jan 2024.",
              SiteName: "IRAS Official",
              AuthorityLevel: "high",
            },
          ],
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  // 1st call hits live mock
  const first = await globalSearch("Singapore IRAS GST 9% test", 3, {
    fetchImpl: mockFetch,
    env: LIVE_ENV,
  });
  assert.equal(fetchCalls, 1);
  assert.equal(first.length, 1);
  assert.equal(first[0].Title, "IRAS | GST Rate Change to 9%");
  assert.equal(first[0].Source, "IRAS Official");
  assert.equal(first[0].IsOfflineFallback, undefined);

  // 2nd call hits kv_cache (0 additional network calls)
  const second = await globalSearch("Singapore IRAS GST 9% test", 3, {
    fetchImpl: async () => {
      fetchCalls++;
      throw new Error("cache should have served this");
    },
    env: LIVE_ENV,
  });
  assert.equal(fetchCalls, 1, "second call must hit 7-day kv_cache");
  assert.equal(second[0].Url, "https://www.iras.gov.sg/taxes/gst-9");

  // Offline mode (no secret, no CLI) returns labeled offline fallback
  const offline = await globalSearch("US CPSC STURDY Act furniture", 2, {
    bypassCache: true,
    env: OFFLINE_ENV,
  });
  assert.ok(offline.length >= 1);
  assert.equal(offline[0].IsOfflineFallback, true);
  assert.match(offline[0].Title, /STURDY/);

  // Transient upstream failure degrades gracefully without throwing
  const failed = await globalSearch("HDB renovation permit failure test", 2, {
    bypassCache: true,
    env: LIVE_ENV,
    fetchImpl: async () => new Response("upstream error", { status: 503 }),
  });
  assert.ok(failed.length >= 1);
  assert.equal(failed[0].IsOfflineFallback, true);
  assert.match(failed[0].Title, /HDB/);
});

test("hotList() & getZhihuEcosystemInsights(): extracts/scores renovation & export topics live and falls back cleanly offline", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/api/v1/content/hot_list") {
      return new Response(
        JSON.stringify({
          Code: 0,
          Message: "ok",
          Data: {
            Items: [
              {
                Title: "某科技大会今日开幕",
                Url: "https://www.zhihu.com/question/1",
                ThumbnailUrl: "",
                Summary: "科技行业一般动态。",
              },
              {
                Title: "新加坡 BTO 组屋装修如何从佛山直采定制柜省 40%？",
                Url: "https://www.zhihu.com/question/2",
                ThumbnailUrl: "",
                Summary: "算清 9% GST 和海运拼箱后，佛山全屋定制出海优势明显。",
              },
              {
                Title: "全屋定制板材开料避坑：1220×2440 大板封边怎么选",
                Url: "https://www.zhihu.com/question/3",
                ThumbnailUrl: "",
                Summary: "佛山家具工厂实拍分享防潮与套料利用率经验。",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.pathname === "/api/v1/content/global_search") {
      const q = url.searchParams.get("Query") ?? "";
      return new Response(
        JSON.stringify({
          Code: 0,
          Message: "ok",
          Data: {
            Items: [
              {
                Title: `Official verification for ${q.slice(0, 24)}`,
                Url: "https://www.iras.gov.sg/verified",
                Snippet: "Verified regulatory detail from official government portal.",
                SiteName: "Official Gov Portal",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("not found", { status: 404 });
  };

  // Live hotList
  const liveHot = await hotList(10, { fetchImpl: mockFetch, bypassCache: true, env: LIVE_ENV });
  assert.equal(liveHot.length, 3);
  assert.equal(liveHot[0].IsOfflineFallback, undefined);

  // Live ecosystem insights ranks renovation/export topics above unrelated general topics
  const liveInsights = await getZhihuEcosystemInsights("SG", {
    fetchImpl: mockFetch,
    bypassCache: true,
    env: LIVE_ENV,
  });
  assert.equal(liveInsights.mode, "live");
  assert.equal(liveInsights.capabilities.totalCount, 4);
  assert.match(liveInsights.hotTopics[0].title, /新加坡|佛山/);
  assert.ok(liveInsights.hotTopics[0].relevanceScore > 0);
  assert.equal(liveInsights.globalChecks.length, 3);
  assert.equal(liveInsights.globalChecks[0].mode, "live");
  assert.equal(liveInsights.globalChecks[0].statusLabel, LIVE_GLOBAL_STATUS_LABEL);

  // Offline hotList & insights clearly label offline benchmark fallback
  const offlineHot = await hotList(4, { bypassCache: true, env: OFFLINE_ENV });
  assert.equal(offlineHot.length, 4);
  assert.equal(offlineHot[0].IsOfflineFallback, true);

  const offlineInsights = await getZhihuEcosystemInsights("SG", { bypassCache: true, env: OFFLINE_ENV });
  assert.equal(offlineInsights.mode, "offline_fallback");
  assert.equal(offlineInsights.globalChecks.length, 3);
  assert.ok(offlineInsights.globalChecks.every((c) => c.country === "SG"));
  assert.ok(offlineInsights.globalChecks.some((c) => c.code === "IRAS-GST-9%"));
  assert.ok(offlineInsights.globalChecks.some((c) => c.code === "HDB-PERMIT"));
  assert.ok(offlineInsights.globalChecks.some((c) => c.code === "SG-SS638"));
  assert.equal(offlineInsights.globalChecks[0].statusLabel, OFFLINE_GLOBAL_STATUS_LABEL);

  const offlineUsInsights = await getZhihuEcosystemInsights("US", { bypassCache: true, env: OFFLINE_ENV });
  assert.equal(offlineUsInsights.globalChecks.length, 3);
  assert.ok(offlineUsInsights.globalChecks.every((c) => c.country === "US"));
  assert.ok(offlineUsInsights.globalChecks.some((c) => c.code === "CPSC-STURDY"));

  // Route handler GET /api/zhihu/insights?country=SG returns valid JSON schema
  const prevSecret = process.env.ZHIHU_ACCESS_SECRET;
  const prevCli = process.env.ZHIHU_CLI;
  process.env.ZHIHU_ACCESS_SECRET = "";
  process.env.ZHIHU_CLI = "";
  try {
    const res = await insightsGET(new Request("http://localhost:3000/api/zhihu/insights?country=SG"));
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      capabilities: { totalCount: number };
      hotTopics: unknown[];
      globalChecks: unknown[];
      mode: string;
      fetchedAt: string;
    };
    assert.equal(body.capabilities.totalCount, 4);
    assert.ok(body.hotTopics.length >= 3);
    assert.equal(body.globalChecks.length, 3);
    assert.ok(body.mode === "live" || body.mode === "offline_fallback");
    assert.ok(body.fetchedAt.length > 10);
  } finally {
    if (prevSecret === undefined) delete process.env.ZHIHU_ACCESS_SECRET;
    else process.env.ZHIHU_ACCESS_SECRET = prevSecret;
    if (prevCli === undefined) delete process.env.ZHIHU_CLI;
    else process.env.ZHIHU_CLI = prevCli;
  }
});

test("buildHomeownerZhihuDraft() & enhanceArticleToHomeownerDraft(): generates rich Markdown table, GST/freight/savings, trust audit & tags", () => {
  const draft = buildHomeownerZhihuDraft({
    countryName: "新加坡",
    areaSqm: 93,
    planName: "Tengah 4-Room BTO",
    householdProfile: "新加坡四口之家，注重儿童安全与防潮耐用",
    currency: "SGD",
    itemCount: 14,
    exFactoryLocal: 6800,
    freightLocal: 1450,
    taxLocal: 742,
    gstRatePct: 9,
    totalLandedLocal: 8992,
    localRetailLocal: 15800,
    verifiedQuotes: [
      {
        quote: "新加坡组屋的防空房墙体绝对不能打孔或敲改",
        author: "狮城装修过来人",
        url: "https://www.zhihu.com/question/100/answer/200",
        badge: "家装答主",
      },
    ],
    blockedCitationsCount: 3,
    cabinetBoardUtilizationPct: 88,
    cabinetBoardCount: 16,
  });

  assert.equal(draft.mode, "homeowner");
  assert.match(draft.title, /《预算省下 43%：用 3D 零穿模 \+ 佛山直采搞定 新加坡 93㎡ 整屋配家实录》/);
  assert.match(draft.markdown, /\| 费用项目 \| 本地零售同类估算 \| 佛山直采到岸方案 \|/);
  assert.match(draft.markdown, /\| --- \| ---: \| ---: \| --- \|/);
  assert.match(draft.markdown, /9% GST/);
  assert.match(draft.markdown, /SGD 8,992/);
  assert.match(draft.markdown, /SGD 15,800/);
  assert.match(draft.markdown, /狮城装修过来人/);
  assert.match(draft.markdown, /https:\/\/www\.zhihu\.com\/question\/100\/answer\/200/);
  assert.match(draft.markdown, /已拦截 3 条未核实\/软广引用/);
  assert.match(draft.markdown, /1220×2440 mm/);
  assert.match(draft.markdown, /88%/);
  assert.match(draft.markdown, /#装修避坑/);
  assert.match(draft.markdown, /#新加坡BTO/);
  assert.match(draft.markdown, /#佛山家具出海/);
  assert.match(draft.markdown, /#AI家装/);

  // Backward-compatible wrapper from ExportView shareArticle() text
  const upgraded = enhanceArticleToHomeownerDraft(
    `# 新加坡组屋四房式：从大湾区工厂配齐 11 件家具，到岸约 SGD 8,400，比本地零售省约 42%\n新家在新加坡，户型是组屋四房式。\n- 家具出厂价：SGD 5,900\n- 国内拖车 + 出口报关：SGD 400\n- 海运（拼箱，约 6.2 m³）：SGD 1,300\n- 保险 + 关税 + 销售税：SGD 800\n- 合计约 SGD 8,400\n- 本地中端零售同类约 SGD 13,500–15,500，估计省 42%`,
    "zh-Hans",
  );
  assert.match(upgraded.title, /预算省下 42%/);
  assert.match(upgraded.markdown, /\| 费用项目 \| 本地零售同类估算 \| 佛山直采到岸方案 \|/);
});

test("buildFactoryZhihuDraft(): formats B2B GBA export story with Markdown table and guarantees ZERO homeowner PII leakage", () => {
  // Inject adversarial homeowner PII into titles to prove sanitizer strips every trace
  const draft = buildFactoryZhihuDraft({
    factoryName: "佛山南海·木语整屋定制厂",
    city: "广东佛山·南海",
    leadDays: 18,
    specialties: ["全屋板式定制", "实木框架", "PUR 防潮封边"],
    orders: [
      {
        id: "ord_muyu_sg_01",
        title: "新加坡 4-Room BTO 整屋定制（业主电话 +65 9123 4567，邮箱 owner@example.com，住址 Blk 321A #12-345，NRIC S8912345A）",
        destinationCountry: "SG",
        itemCount: 12,
        stageLabel: "封边打孔",
        boardCount: 16,
        utilizationPct: 89,
      },
      {
        id: "ord_muyu_us_02",
        title: "北美书房防倾倒斗柜批次（微信: private_wx9988，3栋1802室）",
        destinationCountry: "US",
        itemCount: 8,
        stageLabel: "质检通过",
        boardCount: 10,
        utilizationPct: 85,
      },
    ],
  });

  assert.equal(draft.mode, "factory");
  assert.equal(draft.title, "《不懂英文、不开跨境店：佛山定制厂用 AI 拆单接下海外整屋订单复盘》");
  assert.match(draft.markdown, /佛山南海·木语整屋定制厂/);
  assert.match(draft.markdown, /广东佛山·南海/);
  assert.match(draft.markdown, /2 笔海外订单（共 20 件）/);
  assert.match(draft.markdown, /平均板材利用率达到 \*\*87%\*\*/);
  assert.match(draft.markdown, /SG \/ US/);
  assert.match(draft.markdown, /\| 批次编号 \| 出口目的地 \| 订单主题（脱敏） \| 件数 \| 套料板数 \/ 利用率 \| 当前工序 \|/);

  // Strict zero PII leakage assertions
  assert.ok(!draft.markdown.includes("9123 4567"), "must not leak Singapore phone number");
  assert.ok(!draft.markdown.includes("owner@example.com"), "must not leak email address");
  assert.ok(!draft.markdown.includes("#12-345"), "must not leak HDB unit number");
  assert.ok(!draft.markdown.includes("Blk 321A"), "must not leak block address");
  assert.ok(!draft.markdown.includes("S8912345A"), "must not leak NRIC");
  assert.ok(!draft.markdown.includes("private_wx9988"), "must not leak WeChat handle");
  assert.ok(!draft.markdown.includes("3栋1802室"), "must not leak Chinese unit number");

  // Direct sanitizer unit check
  const cleaned = stripPiiForFactoryDraft("联系 138-0013-8000 / alice@mail.sg / #09-108");
  assert.ok(!cleaned.includes("138-0013-8000"));
  assert.ok(!cleaned.includes("alice@mail.sg"));
  assert.ok(!cleaned.includes("#09-108"));
});
