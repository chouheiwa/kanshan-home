// Regression tests for Item #162:
// 1. Dual-gate domain filter strictly rejects Nvidia 10-Q / Wahaha factory halt & other off-topic news
// 2. Five-region differentiated retrieval (US / SG / HK / JP / CN) with strict region relevance
// 3. Honest source badges (hot_list vs zhihu_search vs curated_fallback)
// 4. Summary cleanup ([图片] / [视频] / HTML tags / graceful truncation)
// 5. v2 cache key isolation automatically bypasses legacy poisoned v1 rows in zhihu_api_cache
// Run: npx tsx --test scripts/zhihu-insights-relevance.test.ts
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import test from "node:test";
import { db } from "../src/lib/db";
import {
  ZHIHU_INSIGHTS_CACHE_VERSION,
  cleanZhihuText,
  clearZhihuCooldowns,
  clearZhihuL1Cache,
  formatInsightSummary,
  getZhihuEcosystemInsights,
  insightsHotListCacheKey,
  insightsZhihuSearchCacheKey,
  scoreHotItem,
  SUPPORTED_INSIGHT_REGIONS,
  type InsightRegionCode,
} from "../src/lib/zhihu";

const LIVE_ENV: Record<string, string | undefined> = {
  ZHIHU_ACCESS_SECRET: "unit_test_item162_relevance_secret",
  ZHIHU_CLI: "",
};

const OFFLINE_ENV: Record<string, string | undefined> = {
  ZHIHU_ACCESS_SECRET: "",
  ZHIHU_CLI: "",
};

function clearAllZhihuCache() {
  clearZhihuL1Cache();
  clearZhihuCooldowns();
  try {
    db().prepare("DELETE FROM zhihu_api_cache").run();
  } catch {
    // ignore if table not created yet
  }
}

const NVIDIA_HOT_ITEM = {
  Title: "英伟达推迟提交10-Q季报，称内控存在重大缺陷，股价下跌近8%，影响有多大？",
  Url: "https://www.zhihu.com/question/nvidia-10q-fake-id",
  ThumbnailUrl: "",
  Summary:
    "据美国证券交易委员会（SEC）最新披露文件，英伟达推迟提交季度 10-Q 财报，称财务内控存在重大缺陷，引发美股盘后股价大跌近 8%。",
};

const WAHAHA_HOT_ITEM = {
  Title: "娃哈哈 9 年内参保人数骤降 99%，全国至少 6 家工厂暂停生产，娃哈哈衰落的根本原因是什么？",
  Url: "https://www.zhihu.com/question/wahaha-factory-fake-id",
  ThumbnailUrl: "",
  Summary:
    "公开工商数据显示，娃哈哈多家关联公司参保人数在 9 年内骤降 99%，全国至少 6 家工厂暂停生产，引发外界对其经营与渠道的讨论。",
};

test("1) Dual-gate filter 100% rejects Nvidia 10-Q, Wahaha factory halt, and broad-keyword traps across all 5 regions", () => {
  const forbiddenItems = [
    NVIDIA_HOT_ITEM,
    WAHAHA_HOT_ITEM,
    {
      Title: "某跨国企业在美国新设工厂投产，出海合规审查趋严",
      Summary: "美国当地工厂生产成本上升，跨境外贸企业面临新合规挑战。",
    },
    {
      Title: "2026 美股科技股财报季：芯片与算力市值会继续回调吗？",
      Summary: "多家美国芯片巨头发布季报，投资者关注 SEC 监管与美联储利率。",
    },
    {
      Title: "新款旗舰手机防水评测与官方翻新机值不值得买？",
      Summary: "数码博主实测防水等级与二手翻新机电池健康度。",
    },
    {
      Title: "西南某大型水电站发电量创历史新高",
      Summary: "清洁能源发电与电网外送能力持续提升。",
    },
    {
      Title: "家具海运美国专线一站式搞定，需要的加微信 foshan888 免费报价",
      Summary: "佛山家具海运到美国双清包税，私信报价点击主页联系客服。",
    },
  ];

  for (const item of forbiddenItems) {
    const generic = scoreHotItem(item, { requireTitleCore: true });
    assert.equal(generic.score, 0, `must reject off-topic/ad item globally: ${item.Title}`);
    assert.ok(generic.rejectedReason, `must provide rejection reason for: ${item.Title}`);

    for (const region of SUPPORTED_INSIGHT_REGIONS) {
      const scoped = scoreHotItem(item, { requireTitleCore: true, country: region });
      assert.equal(scoped.score, 0, `must reject "${item.Title}" for region ${region}`);
    }
  }

  // Genuine region-specific renovation items MUST pass with strong positive scores
  const usValid = scoreHotItem(
    {
      Title: "在美国买了一栋老独立屋翻新装修，从国内海运家具到底能省多少？",
      Summary: "实测北美 120V 灯具 UL 认证、定制橱柜尺寸与海运清关避坑清单。",
    },
    { requireTitleCore: true, country: "US" },
  );
  assert.ok(usValid.score > 10, "genuine US renovation + furniture shipping must score high");

  // Same US item must be rejected when querying JP or SG
  assert.equal(
    scoreHotItem(
      {
        Title: "在美国买了一栋老独立屋翻新装修，从国内海运家具到底能省多少？",
        Summary: "实测北美 120V 灯具 UL 认证与海运清关避坑。",
      },
      { requireTitleCore: true, country: "JP" },
    ).score,
    0,
    "US renovation item must not leak into JP",
  );
});

test("2) Summary sanitization removes [图片]/[视频]/HTML noise and truncates gracefully", () => {
  const dirty =
    "<p>[图片] [图片] 我在<b>美国</b>加州买了一套 80 年代老房子自己装修翻新，[视频] 人工太贵最后从国内海运了全屋橱柜、实木餐桌和沙发，算上关税和清关费一共省了近两万美元，顺便分享防倾倒锚固和水电改造避坑细节，希望能帮到同样准备翻新独立屋的业主。</p>";
  const cleaned = cleanZhihuText(dirty);
  assert.ok(!cleaned.includes("[图片]"), "must strip [图片] placeholder");
  assert.ok(!cleaned.includes("[视频]"), "must strip [视频] placeholder");
  assert.ok(!cleaned.includes("<p>") && !cleaned.includes("<b>"), "must strip HTML tags");
  assert.match(cleaned, /^我在美国加州买了一套/);

  const summary = formatInsightSummary(dirty, "默认摘要", 60);
  assert.ok(summary.endsWith("…"), "truncated summary must end gracefully with ellipsis");
  assert.ok(!summary.includes("[图片]"));
  assert.ok(!/[，、；：,.;:(\s]…$/.test(summary), "must not leave dangling punctuation before ellipsis");

  // Pure placeholder input falls back cleanly
  assert.equal(formatInsightSummary("[图片] 【视频】 [动图]", "知乎实测避坑讨论"), "知乎实测避坑讨论");
});

test("3) Live US/SG/HK/JP/CN retrieval blocks poisoned hot_list, fetches region-specific zhihu_search, and emits honest source badges", async () => {
  clearAllZhihuCache();

  const searchFixturesByRegion: Record<
    InsightRegionCode,
    Array<{ Title: string; ContentText: string; Url: string; VoteUpCount: number }>
  > = {
    US: [
      {
        Title: "在美国买二手独立屋自己装修翻新，水电和橱柜有哪些坑？ - 知乎",
        ContentText:
          "[图片] 在美国加州翻新独立屋一定要先查 permit 和 120V NEC 电路，定制橱柜从国内海运家具能省一半预算。",
        Url: "https://www.zhihu.com/question/us-reno-1/answer/1",
        VoteUpCount: 620,
      },
      {
        Title: "海运家具到美国实测：从佛山买沙发和全屋定制柜值得吗？ - 知乎",
        ContentText:
          "北美业主亲测从佛山顺德采购实木床架、沙发和定制衣柜拼箱海运到洛杉矶，注意 EPA TSCA 板材认证和防倾倒配件。",
        Url: "https://www.zhihu.com/question/us-reno-2/answer/2",
        VoteUpCount: 410,
      },
      // Inject off-topic noise into search results too -> must be rejected!
      {
        Title: NVIDIA_HOT_ITEM.Title,
        ContentText: NVIDIA_HOT_ITEM.Summary,
        Url: "https://www.zhihu.com/question/nvidia-search-poison/answer/9",
        VoteUpCount: 9999,
      },
    ],
    SG: [
      {
        Title: "新加坡 4-Room BTO 组屋装修全流程避坑：防空壕与 9% GST 实测 - 知乎",
        ContentText:
          "[图片] 新加坡 BTO 组屋装修千万别动防空壕墙体，从佛山买全屋家具海运拼箱要算好 9% GST 和 Queen 152×190 床垫尺寸。",
        Url: "https://www.zhihu.com/question/sg-reno-1/answer/1",
        VoteUpCount: 540,
      },
    ],
    HK: [
      {
        Title: "香港居屋与公屋小户型装修避坑：屋宇署报批与佛山全屋定制衣柜实录 - 知乎",
        ContentText:
          "[图片] 香港私楼和居屋做顶天立地衣柜和地台床，从佛山定制过关前一定要复尺升降机净空，水电记得拿 EMSD WR1 完工纸。",
        Url: "https://www.zhihu.com/question/hk-reno-1/answer/1",
        VoteUpCount: 380,
      },
    ],
    JP: [
      {
        Title: "日本一户建老房翻新避坑：耐震壁红线、F4星板材与 100V 灯具选型 - 知乎",
        ContentText:
          "[图片] 在东京买中古一户建装修改造，木构耐震壁不能拆，定制柜和地板优先认准 F☆☆☆☆ 环保等级，灯具确认 PSE 100V。",
        Url: "https://www.zhihu.com/question/jp-reno-1/answer/1",
        VoteUpCount: 490,
      },
    ],
    CN: [
      {
        Title: "第一次毛坯房装修全流程避坑：水电改造、48小时闭水试验与 ENF 全屋定制 - 知乎",
        ContentText:
          "[图片] 国内新房装修强弱电分管间距至少 30cm，厨卫防水做满 48 小时闭水试验，去佛山直采全屋定制衣柜先查 GB/T 39600 ENF 报告。",
        Url: "https://www.zhihu.com/question/cn-reno-1/answer/1",
        VoteUpCount: 890,
      },
    ],
  };

  const mockFetch: typeof fetch = async (input) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/v1/content/hot_list") {
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            // Real-world production culprits MUST be 100% filtered out!
            NVIDIA_HOT_ITEM,
            WAHAHA_HOT_ITEM,
            // Only SG has a genuine hot_list renovation hit
            {
              Title: "新加坡 HDB 组屋装修防空壕不能打孔是真的吗？",
              Url: "https://www.zhihu.com/question/sg-hot-real",
              ThumbnailUrl: "",
              Summary: "[图片] 新加坡建屋局明确禁止擅自拆改防空壕承重墙。",
            },
          ],
        },
      });
    }
    if (u.pathname === "/api/v1/content/zhihu_search") {
      const q = u.searchParams.get("Query") ?? "";
      const region: InsightRegionCode = /美国|北美/.test(q)
        ? "US"
        : /新加坡/.test(q)
          ? "SG"
          : /香港/.test(q)
            ? "HK"
            : /日本/.test(q)
              ? "JP"
              : "CN";
      const items = searchFixturesByRegion[region].map((it, idx) => ({
        Title: it.Title,
        ContentType: "Answer",
        ContentID: `${region}-${idx}`,
        ContentText: it.ContentText,
        Url: it.Url,
        CommentCount: 18,
        VoteUpCount: it.VoteUpCount,
        AuthorName: `${region}装修答主`,
        AuthorAvatar: "",
        AuthorBadgeText: "",
        EditTime: 1750000000,
        AuthorityLevel: "3",
      }));
      return Response.json({ Code: 0, Message: "ok", Data: { Items: items } });
    }
    if (u.pathname === "/api/v1/content/global_search") {
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: "Official Code Reference",
              Url: "https://official.example.gov/code",
              Snippet: "Verified regulatory detail.",
              SiteName: "Official Authority",
            },
          ],
        },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const t0 = Date.UTC(2027, 6, 1, 10, 0, 0);

  // Verify all 5 regions
  for (const region of SUPPORTED_INSIGHT_REGIONS) {
    const insights = await getZhihuEcosystemInsights(region, {
      fetchImpl: mockFetch,
      env: LIVE_ENV,
      now: t0,
    });

    assert.equal(insights.country, region);
    assert.equal(insights.cacheStatus.cacheVersion, ZHIHU_INSIGHTS_CACHE_VERSION);
    assert.ok(insights.hotTopics.length >= 1, `${region} must return genuine live renovation topics`);

    for (const topic of insights.hotTopics) {
      const text = `${topic.title} ${topic.summary}`;
      assert.doesNotMatch(text, /英伟达|10-Q|娃哈哈|参保人数|暂停生产/i, `${region} must NEVER contain Nvidia/Wahaha`);
      assert.ok(!topic.summary.includes("[图片]"), `${region} summary must not contain residual [图片]`);
      assert.ok(topic.relevanceScore > 0);
    }

    if (region === "US") {
      // US has NO hot_list match (Nvidia & Wahaha rejected!) -> must come strictly from zhihu_search with honest label
      assert.ok(insights.hotTopics.every((t) => t.source === "zhihu_search"));
      assert.ok(
        insights.hotTopics.every((t) => t.sourceLabel !== "知乎热榜 · 家装相关"),
        "US search items must never masquerade as hot_list",
      );
      assert.ok(
        insights.hotTopics.some((t) => t.sourceLabel === "知乎实测 · 美国装修改造" || t.sourceLabel === "知乎实测 · 佛山出海"),
        `US sourceLabel must honestly reflect US renovation or Foshan export, got: ${insights.hotTopics.map((t) => t.sourceLabel).join(", ")}`,
      );
      assert.ok(insights.hotTopics.every((t) => /美国|北美|独立屋|橱柜|家具/.test(`${t.title} ${t.summary}`)));
    }

    if (region === "SG") {
      // SG gets 1 genuine hot_list match + supplemented zhihu_search match with distinct honest badges
      assert.ok(insights.hotTopics.some((t) => t.source === "hot_list" && t.sourceLabel === "知乎热榜 · 家装相关"));
      assert.ok(
        insights.hotTopics.some(
          (t) =>
            t.source === "zhihu_search" &&
            (t.sourceLabel === "知乎实测 · 新加坡装修" || t.sourceLabel === "知乎实测 · 佛山出海"),
        ),
      );
    }

    if (region === "HK") {
      assert.ok(insights.hotTopics.every((t) => t.source === "zhihu_search"));
      assert.ok(insights.hotTopics.every((t) => /香港|居屋|公屋|私楼/.test(`${t.title} ${t.summary}`)));
    }

    if (region === "JP") {
      assert.ok(insights.hotTopics.every((t) => t.source === "zhihu_search"));
      assert.ok(insights.hotTopics.every((t) => /日本|一户建|东京|耐震/.test(`${t.title} ${t.summary}`)));
    }

    if (region === "CN") {
      assert.ok(insights.hotTopics.every((t) => t.source === "zhihu_search"));
      assert.ok(insights.hotTopics.every((t) => /装修|水电|全屋定制|佛山/.test(`${t.title} ${t.summary}`)));
    }
  }

  // Offline mode must return curated_fallback with honest "精选避坑指南" label and zero off-topic news
  for (const region of SUPPORTED_INSIGHT_REGIONS) {
    const offline = await getZhihuEcosystemInsights(region, { bypassCache: true, env: OFFLINE_ENV });
    assert.ok(offline.hotTopics.length === 4);
    assert.ok(
      offline.hotTopics.every(
        (t) => t.source === "curated_fallback" && t.sourceLabel === "精选避坑指南" && t.mode === "offline_fallback",
      ),
      `${region} offline fallback must honestly label source as curated_fallback / 精选避坑指南`,
    );
  }
});

test("4) v2 cache key upgrade completely bypasses legacy poisoned v1 cache rows in zhihu_api_cache", async () => {
  clearAllZhihuCache();

  const t0 = Date.UTC(2027, 6, 2, 10, 0, 0);
  const conn = db();
  conn.exec(`
    CREATE TABLE IF NOT EXISTS zhihu_api_cache (
      cache_key TEXT PRIMARY KEY,
      capability TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      fetched_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      stale_until INTEGER NOT NULL
    );
  `);

  // Seed legacy v1 cache keys poisoned with Nvidia + Wahaha (valid far into the future)
  const farFuture = t0 + 24 * 3_600_000;
  conn
    .prepare(
      "INSERT OR REPLACE INTO zhihu_api_cache (cache_key, capability, payload_json, fetched_at, expires_at, stale_until) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run("hot_list:limit=20", "hot_list", JSON.stringify([NVIDIA_HOT_ITEM, WAHAHA_HOT_ITEM]), t0, farFuture, farFuture);

  assert.equal(ZHIHU_INSIGHTS_CACHE_VERSION, "v2");
  assert.match(insightsHotListCacheKey(20), /^insights_v2:hot_list:/);
  assert.match(insightsZhihuSearchCacheKey("美国 房子 装修", 8), /^insights_v2:zhihu_search:/);

  let hotFetchCount = 0;
  const cleanMockFetch: typeof fetch = async (input) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/v1/content/hot_list") {
      hotFetchCount++;
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: { Items: [NVIDIA_HOT_ITEM, WAHAHA_HOT_ITEM] },
      });
    }
    if (u.pathname === "/api/v1/content/zhihu_search") {
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: "美国独立屋装修与海运家具避坑实测 - 知乎",
              ContentType: "Answer",
              ContentID: "v2-us-1",
              ContentText: "从国内买橱柜和家具海运到美国，重点避坑 120V 灯具和 CPSC 防倾倒规范。",
              Url: "https://www.zhihu.com/question/v2-us-1/answer/1",
              CommentCount: 10,
              VoteUpCount: 300,
              AuthorName: "北美业主",
              AuthorAvatar: "",
              AuthorBadgeText: "",
              EditTime: 1750000000,
              AuthorityLevel: "3",
            },
          ],
        },
      });
    }
    if (u.pathname === "/api/v1/content/global_search") {
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: "US CPSC STURDY Act",
              Url: "https://www.cpsc.gov/STURDY",
              Snippet: "ASTM F2057 tip-over standard.",
              SiteName: "CPSC",
            },
          ],
        },
      });
    }
    return new Response("not found", { status: 404 });
  };

  // Must NOT hit legacy v1 "hot_list:limit=20" row -> must fetch fresh under insights_v2:*
  const us = await getZhihuEcosystemInsights("US", {
    fetchImpl: cleanMockFetch,
    env: LIVE_ENV,
    now: t0,
  });
  assert.equal(hotFetchCount, 1, "must bypass legacy v1 cache key and fetch fresh into v2 key");
  assert.ok(us.hotTopics.every((t) => !/英伟达|娃哈哈|10-Q|参保人数/.test(`${t.title} ${t.summary}`)));
  assert.equal(us.hotTopics[0].source, "zhihu_search");

  const v2Rows = conn
    .prepare("SELECT cache_key FROM zhihu_api_cache WHERE cache_key LIKE 'insights_v2:%'")
    .all() as Array<{ cache_key: string }>;
  assert.ok(v2Rows.some((r) => r.cache_key === "insights_v2:hot_list:limit=20"));
  assert.ok(v2Rows.some((r) => r.cache_key.startsWith("insights_v2:zhihu_search:")));

  clearAllZhihuCache();
});
