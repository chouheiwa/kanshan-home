// Regression tests for Item #162 (Full 5-Region hotTopics + globalChecks Purification):
// 1. Dual-gate domain filter strictly rejects Nvidia 10-Q, Wahaha halt, HK generic mainland custom-cabinet leaks,
//    SG US/EU shipping & bulk-carrier logistics spam, and CN SEO advertorials
// 2. Five-region differentiated retrieval (US / SG / HK / JP / CN) with strict region relevance & <2 curated padding
// 3. Honest source badges (hot_list vs zhihu_search vs curated_fallback)
// 4. Summary cleanup ([图片] / [视频] / HTML tags / ASCII dividers / graceful truncation)
// 5. globalChecks strict official domain whitelist + garbage source blacklist:
//    100% rejects HK App Store MWCS, SG 狮城新闻/bedsheet ads, CN 图书大百科 ebook/市场观察,
//    US 工业自动化 UL / third-party lab, JP 贝斯通检测/快懂百科, falling back to verified official .gov/.go.jp anchors
// 6. v2 cache key isolation automatically bypasses legacy poisoned v1 rows in zhihu_api_cache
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
  getRegulatorySpecsForRegion,
  getZhihuEcosystemInsights,
  insightsGlobalSearchCacheKey,
  insightsHotListCacheKey,
  insightsZhihuSearchCacheKey,
  isAuthoritativePolicyUrl,
  scoreHotItem,
  SUPPORTED_INSIGHT_REGIONS,
  validateGlobalCheckCandidate,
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

test("1) Dual-gate filter 100% rejects Nvidia 10-Q, Wahaha halt, cross-region leaks, and low-quality advertorials", () => {
  const globallyForbidden = [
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
    // Newly flagged production advertorial / logistics spam examples
    {
      Title: "上海佳志物流散杂船滚装船海运出口专线",
      Summary: "承接重大件散杂船滚装船国际海运业务，新加坡港口清关。",
    },
    {
      Title: "佛山口碑好弗来ENF级全屋定制工厂推荐",
      Summary: "这4家源头厂口碑好性价比高，全屋定制板材直供。",
    },
    {
      Title: "在香港買了私樓,全屋定制怎麼做才能避免「廉價感」?",
      Summary: "以下為您定制的知乎/頭條風格軟文，去除了 AI 的機械感，語言流暢。",
    },
  ];

  for (const item of globallyForbidden) {
    const generic = scoreHotItem(item, { requireTitleCore: true });
    assert.equal(generic.score, 0, `must reject off-topic/ad item globally: ${item.Title}`);
    assert.ok(generic.rejectedReason, `must provide rejection reason for: ${item.Title}`);

    for (const region of SUPPORTED_INSIGHT_REGIONS) {
      const scoped = scoreHotItem(item, { requireTitleCore: true, country: region });
      assert.equal(scoped.score, 0, `must reject "${item.Title}" for region ${region}`);
    }
  }

  // HK MUST reject generic mainland "全屋定制怎么选" that never mentions Hong Kong
  const genericMainlandCabinet = {
    Title: "全屋定制怎么选？衣柜板材和五金避坑指南",
    Summary: "装修选全屋定制柜要看 ENF 环保等级、封边工艺与五金件。",
  };
  assert.equal(
    scoreHotItem(genericMainlandCabinet, { requireTitleCore: true, country: "HK" }).score,
    0,
    "HK must reject generic mainland custom-cabinet article without HK markers",
  );
  assert.equal(
    scoreHotItem(genericMainlandCabinet, { requireTitleCore: true, country: "SG" }).score,
    0,
    "SG must reject generic mainland custom-cabinet article without SG markers",
  );
  assert.equal(
    scoreHotItem(genericMainlandCabinet, { requireTitleCore: true, country: "US" }).score,
    0,
    "US must reject generic mainland custom-cabinet article without US markers",
  );
  assert.equal(
    scoreHotItem(genericMainlandCabinet, { requireTitleCore: true, country: "JP" }).score,
    0,
    "JP must reject generic mainland custom-cabinet article without JP markers",
  );
  assert.ok(
    scoreHotItem(genericMainlandCabinet, { requireTitleCore: true, country: "CN" }).score > 0,
    "CN accepts genuine domestic custom-cabinet renovation guide",
  );

  // SG MUST reject shipping to US/Canada/Australia/EU
  const usEuShipping = {
    Title: "海运家具加拿大美国澳洲欧盟必看！费用全解析+避坑指南",
    Summary: "不管是加拿大、美国、欧洲还是澳大利亚，海外华人海运家具的费用构成与清关避坑。",
  };
  assert.equal(
    scoreHotItem(usEuShipping, { requireTitleCore: true, country: "SG" }).score,
    0,
    "SG must reject US/CA/AU/EU furniture shipping article",
  );
  assert.ok(
    scoreHotItem(usEuShipping, { requireTitleCore: true, country: "US" }).score > 0,
    "US accepts US/NA furniture shipping article",
  );
});

test("2) Summary sanitization removes [图片]/[视频]/HTML/divider noise and truncates gracefully", () => {
  const dirty =
    "<p>[图片] [图片] 我在<b>美国</b>加州买了一套 80 年代老房子自己装修翻新，[视频] ================== 人工太贵最后从国内海运了全屋橱柜、实木餐桌和沙发，算上关税和清关费一共省了近两万美元。</p>";
  const cleaned = cleanZhihuText(dirty);
  assert.ok(!cleaned.includes("[图片]"), "must strip [图片] placeholder");
  assert.ok(!cleaned.includes("[视频]"), "must strip [视频] placeholder");
  assert.ok(!cleaned.includes("===="), "must strip repeated ASCII dividers");
  assert.ok(!cleaned.includes("<p>") && !cleaned.includes("<b>"), "must strip HTML tags");
  assert.match(cleaned, /^我在美国加州买了一套/);

  const summary = formatInsightSummary(dirty, "默认摘要", 60);
  assert.ok(summary.endsWith("…"), "truncated summary must end gracefully with ellipsis");
  assert.ok(!summary.includes("[图片]"));
  assert.ok(!/[，、；：,.;:(\s]…$/.test(summary), "must not leave dangling punctuation before ellipsis");
  assert.equal(formatInsightSummary("[图片] 【视频】 [动图]", "知乎实测避坑讨论"), "知乎实测避坑讨论");
});

test("3) globalChecks authoritative domain whitelist & garbage source blacklist 100% block all 5 regions' real-world junk URLs", async () => {
  clearAllZhihuCache();

  // Verify every built-in fallbackSourceUrl across all 5 regions is itself on the strict official domain whitelist
  for (const region of SUPPORTED_INSIGHT_REGIONS) {
    for (const spec of getRegulatorySpecsForRegion(region)) {
      assert.equal(
        isAuthoritativePolicyUrl(spec.fallbackSourceUrl, region),
        true,
        `${region} fallback URL ${spec.fallbackSourceUrl} must pass official domain whitelist`,
      );
    }
  }

  // Direct unit assertions for EVERY production junk globalCheck URL/result reported by user/coordinator
  const usNecSpec = getRegulatorySpecsForRegion("US").find((s) => s.code === "US-NEC-UL")!;
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "自动化设备出口北美卡在UL认证?三种模式+关键标准一文讲清_评估_厂检",
        Url: "https://www.sohu.com/a/ul-automation-123",
        Snippet: "做自动化设备的朋友出口北美常卡在 UL 认证...",
        Source: "江苏省",
      },
      usNecSpec,
    ).ok,
    false,
    "US must reject industrial automation UL article on non-official domain",
  );

  const usCpscSpec = getRegulatorySpecsForRegion("US").find((s) => s.code === "CPSC-STURDY")!;
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "Exploring US furniture compliance requirements",
        Url: "https://www.eurofins.com/consumer-product-testing/sturdy",
        Snippet: "STURDY Act ASTM F2057 compliance testing services.",
        Source: "Eurofins Scientific",
      },
      usCpscSpec,
    ).ok,
    false,
    "US must reject third-party commercial testing lab in favor of cpsc.gov",
  );
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "STURDY Act Business Guidance",
        Url: "https://www.cpsc.gov/Business--Manufacturing/STURDY",
        Snippet: "ASTM F2057 clothing storage unit tip-over standard.",
        Source: "U.S. CPSC",
      },
      usCpscSpec,
    ).ok,
    true,
    "US must accept authentic cpsc.gov STURDY page",
  );

  const hkMwcsSpec = getRegulatorySpecsForRegion("HK").find((s) => s.code === "HK-BD-MWCS")!;
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "MWCS - 小型工程錦囊 on the App Store",
        Url: "https://apps.apple.com/hk/app/mwcs/id999999",
        Snippet: "Download MWCS 小型工程錦囊 on the App Store.",
        Source: "App Store",
      },
      hkMwcsSpec,
    ).ok,
    false,
    "HK must reject Apple App Store MWCS link",
  );
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "屋宇署 - 小型工程監管制度 (MWCS)",
        Url: "https://www.bd.gov.hk/tc/building-works/minor-works/index.html",
        Snippet: "屋宇署小型工程監管制度指引。",
        Source: "屋宇署",
      },
      hkMwcsSpec,
    ).ok,
    true,
    "HK must accept authentic bd.gov.hk MWCS page",
  );

  const sgHdbSpec = getRegulatorySpecsForRegion("SG").find((s) => s.code === "HDB-PERMIT")!;
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "今年!新加坡政府出钱,帮你做这件事! | 狮城新闻",
        Url: "https://www.shicheng.news/v/12345",
        Snippet: "新加坡 HDB 组屋最新补贴消息。",
        Source: "狮城新闻",
      },
      sgHdbSpec,
    ).ok,
    false,
    "SG must reject 狮城新闻 clickbait tabloid",
  );

  const sgSs638Spec = getRegulatorySpecsForRegion("SG").find((s) => s.code === "SG-SS638")!;
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "✨新床褥到手,舊床單卻不配✨",
        Url: "https://www.bedsheet-promo.sg/queen-152x190",
        Snippet: "新加坡 Queen 152x190 床褥配床單促銷。",
        Source: "BedShop SG",
      },
      sgSs638Spec,
    ).ok,
    false,
    "SG must reject mattress/bedsheet marketing post",
  );

  const jpPseSpec = getRegulatorySpecsForRegion("JP").find((s) => s.code === "JP-PSE-100V")!;
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "日本PSE认证办理流程 - 贝斯通检测认证机构中心",
        Url: "https://www.bestsure-lab.cn/jp-pse",
        Snippet: "贝斯通检测认证机构中心专业代办日本 PSE 100V 认证。",
        Source: "贝斯通检测认证机构中心",
      },
      jpPseSpec,
    ).ok,
    false,
    "JP must reject 贝斯通 commercial lab site",
  );

  const jpF4Spec = getRegulatorySpecsForRegion("JP").find((s) => s.code === "JP-F4STAR")!;
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "F4星环保标准 - 快懂百科",
        Url: "https://www.baike.com/wiki/f4star",
        Snippet: "日本建筑基准法 F☆☆☆☆ 简介。",
        Source: "快懂百科",
      },
      jpF4Spec,
    ).ok,
    false,
    "JP must reject 快懂百科",
  );

  const cn50327Spec = getRegulatorySpecsForRegion("CN").find((s) => s.code === "CN-GB50327")!;
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "成都成华区装修市场观察：防水施工避坑",
        Url: "https://www.chengdu-deco.com/news/1",
        Snippet: "成都成华区装修市场观察 GB 50327 防水验收。",
        Source: "装修市场观察",
      },
      cn50327Spec,
    ).ok,
    false,
    "CN must reject 成都成华区装修市场观察 advertorial",
  );

  const cn50054Spec = getRegulatorySpecsForRegion("CN").find((s) => s.code === "CN-GB50054")!;
  assert.equal(
    validateGlobalCheckCandidate(
      {
        Title: "GB 50054-2011 mobi epub pdf txt 电子书 下载 2026 -图书大百科",
        Url: "https://www.tushudabaike.com/book/gb50054",
        Snippet: "GB 50054-2011 低压配电设计规范电子书免费下载。",
        Source: "图书大百科",
      },
      cn50054Spec,
    ).ok,
    false,
    "CN must reject 图书大百科 pirated ebook site",
  );

  // End-to-end: when global_search returns ONLY junk URLs across all 5 regions,
  // getZhihuEcosystemInsights() MUST discard every junk URL and fall back to verified official .gov/.go.jp anchors!
  const poisonedGlobalFetch: typeof fetch = async (input) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/v1/content/hot_list") {
      return Response.json({ Code: 0, Message: "ok", Data: { Items: [NVIDIA_HOT_ITEM, WAHAHA_HOT_ITEM] } });
    }
    if (u.pathname === "/api/v1/content/zhihu_search") {
      return Response.json({ Code: 0, Message: "ok", Data: { Items: [] } });
    }
    if (u.pathname === "/api/v1/content/global_search") {
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: "MWCS - 小型工程錦囊 on the App Store",
              Url: "https://apps.apple.com/hk/app/mwcs/id999",
              Snippet: "MWCS 屋宇署 小型工程",
              SiteName: "App Store",
            },
            {
              Title: "GB 50054-2011 mobi epub pdf txt 电子书 下载 2026 -图书大百科",
              Url: "https://www.tushudabaike.com/gb50054",
              Snippet: "GB 50054 低压配电 自动化设备 贝斯通检测认证机构中心 狮城新闻 床单",
              SiteName: "图书大百科",
            },
          ],
        },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const t0 = Date.UTC(2027, 7, 1, 10, 0, 0);
  for (const region of SUPPORTED_INSIGHT_REGIONS) {
    const res = await getZhihuEcosystemInsights(region, {
      fetchImpl: poisonedGlobalFetch,
      env: LIVE_ENV,
      now: t0,
    });
    assert.equal(res.globalChecks.length, 3);
    for (const chk of res.globalChecks) {
      assert.equal(
        isAuthoritativePolicyUrl(chk.sourceUrl, region),
        true,
        `${region} globalCheck ${chk.code} MUST only expose an official whitelisted URL, got ${chk.sourceUrl}`,
      );
      assert.doesNotMatch(
        `${chk.title} ${chk.snippet} ${chk.sourceName} ${chk.sourceUrl}`,
        /apps\.apple\.com|App Store|图书大百科|电子书|狮城新闻|贝斯通|快懂百科|自动化设备|市场观察|床单/i,
        `${region} globalCheck must never leak junk sources`,
      );
    }
  }
});

test("4) Live US/SG/HK/JP/CN retrieval blocks poisoned hot_list, fetches region-specific zhihu_search, and emits honest source badges", async () => {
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
      {
        Title: "新加坡装修可以打墙吗？HDB 承重墙与申请流程实录 - 知乎",
        ContentText: "新加坡组屋 HDB 承重墙和防空壕严禁拆改，敲非承重墙也要提前申请许可。",
        Url: "https://www.zhihu.com/question/sg-reno-2/answer/2",
        VoteUpCount: 320,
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
      {
        Title: "香港私楼旧屋翻新全屋定制怎么避雷？深港跨境实操复盘 - 知乎",
        ContentText: "香港临海气候潮湿，公屋和私楼全屋定制柜体务必选防潮板材并核对电梯尺寸。",
        Url: "https://www.zhihu.com/question/hk-reno-2/answer/2",
        VoteUpCount: 260,
      },
      // Generic mainland article with ZERO HK mention -> MUST be rejected!
      {
        Title: "全屋定制怎么选？新手装修定制衣柜必看",
        ContentText: "选择全屋定制柜要重点看 ENF 板材环保等级和五金品牌。",
        Url: "https://www.zhihu.com/question/mainland-generic-hk-leak/answer/3",
        VoteUpCount: 9999,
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
      {
        Title: "日本家庭装修干湿分离与小空间收纳改造经验总结 - 知乎",
        ContentText: "日式住宅和室与一户建装修非常重视干湿四分离与玄关柜收纳动线。",
        Url: "https://www.zhihu.com/question/jp-reno-2/answer/2",
        VoteUpCount: 310,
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
      {
        Title: "全屋定制的柜子到底该在水电前定还是水电后定？装修过来人经验 - 知乎",
        ContentText: "厨房橱柜和全屋定制柜一定要在水电定位前先出初稿，避免插座和柜体打架。",
        Url: "https://www.zhihu.com/question/cn-reno-2/answer/2",
        VoteUpCount: 430,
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
            NVIDIA_HOT_ITEM,
            WAHAHA_HOT_ITEM,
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
      return Response.json({ Code: 0, Message: "ok", Data: { Items: [] } });
    }
    return new Response("not found", { status: 404 });
  };

  const t0 = Date.UTC(2027, 6, 1, 10, 0, 0);

  for (const region of SUPPORTED_INSIGHT_REGIONS) {
    const insights = await getZhihuEcosystemInsights(region, {
      fetchImpl: mockFetch,
      env: LIVE_ENV,
      now: t0,
    });

    assert.equal(insights.country, region);
    assert.equal(insights.cacheStatus.cacheVersion, ZHIHU_INSIGHTS_CACHE_VERSION);
    assert.ok(insights.hotTopics.length >= 2, `${region} must return >= 2 genuine renovation topics`);

    for (const topic of insights.hotTopics) {
      const text = `${topic.title} ${topic.summary}`;
      assert.doesNotMatch(text, /英伟达|10-Q|娃哈哈|参保人数|暂停生产/i, `${region} must NEVER contain Nvidia/Wahaha`);
      assert.ok(!topic.summary.includes("[图片]"), `${region} summary must not contain residual [图片]`);
      assert.ok(topic.relevanceScore > 0);
    }

    if (region === "US") {
      assert.ok(insights.hotTopics.every((t) => t.source === "zhihu_search"));
      assert.ok(insights.hotTopics.every((t) => t.sourceLabel !== "知乎热榜 · 家装相关"));
      assert.ok(insights.hotTopics.every((t) => /美国|北美|独立屋|橱柜|家具/.test(`${t.title} ${t.summary}`)));
    }
    if (region === "SG") {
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
      assert.ok(
        insights.hotTopics.every((t) => !t.url.includes("mainland-generic-hk-leak")),
        "HK must exclude generic mainland article without Hong Kong mention",
      );
      assert.ok(insights.hotTopics.every((t) => /香港|居屋|公屋|私楼/.test(`${t.title} ${t.summary}`)));
    }
    if (region === "JP") {
      assert.ok(insights.hotTopics.every((t) => t.source === "zhihu_search"));
      assert.ok(insights.hotTopics.every((t) => /日本|一户建|东京|耐震|日式/.test(`${t.title} ${t.summary}`)));
    }
    if (region === "CN") {
      assert.ok(insights.hotTopics.every((t) => t.source === "zhihu_search"));
      assert.ok(insights.hotTopics.every((t) => /装修|水电|全屋定制|佛山/.test(`${t.title} ${t.summary}`)));
    }
  }

  // Offline mode returns curated_fallback with honest "精选避坑指南" label
  for (const region of SUPPORTED_INSIGHT_REGIONS) {
    const offline = await getZhihuEcosystemInsights(region, { bypassCache: true, env: OFFLINE_ENV });
    assert.equal(offline.hotTopics.length, 4);
    assert.ok(
      offline.hotTopics.every(
        (t) => t.source === "curated_fallback" && t.sourceLabel === "精选避坑指南" && t.mode === "offline_fallback",
      ),
    );
  }
});

test("5) v2 cache key upgrade completely bypasses legacy poisoned v1 cache rows in zhihu_api_cache", async () => {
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

  const farFuture = t0 + 24 * 3_600_000;
  conn
    .prepare(
      "INSERT OR REPLACE INTO zhihu_api_cache (cache_key, capability, payload_json, fetched_at, expires_at, stale_until) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run("hot_list:limit=20", "hot_list", JSON.stringify([NVIDIA_HOT_ITEM, WAHAHA_HOT_ITEM]), t0, farFuture, farFuture);

  assert.equal(ZHIHU_INSIGHTS_CACHE_VERSION, "v2");
  assert.match(insightsHotListCacheKey(20), /^insights_v2:hot_list:/);
  assert.match(insightsZhihuSearchCacheKey("美国 房子 装修", 8), /^insights_v2:zhihu_search:/);
  assert.match(insightsGlobalSearchCacheKey("US CPSC STURDY", 2), /^insights_v2:global_search:/);

  let hotFetchCount = 0;
  const cleanMockFetch: typeof fetch = async (input) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/v1/content/hot_list") {
      hotFetchCount++;
      return Response.json({ Code: 0, Message: "ok", Data: { Items: [NVIDIA_HOT_ITEM, WAHAHA_HOT_ITEM] } });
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

  const us = await getZhihuEcosystemInsights("US", {
    fetchImpl: cleanMockFetch,
    env: LIVE_ENV,
    now: t0,
  });
  assert.equal(hotFetchCount, 1, "must bypass legacy v1 cache key and fetch fresh into v2 key");
  assert.ok(us.hotTopics.every((t) => !/英伟达|娃哈哈|10-Q|参保人数/.test(`${t.title} ${t.summary}`)));
  assert.equal(us.hotTopics[0].source, "zhihu_search");
  // When live search returned only 1 item, curated fallback honestly pads to 2 items without masquerading as hot_list
  assert.equal(us.hotTopics.length, 2);
  assert.equal(us.hotTopics[1].source, "curated_fallback");
  assert.equal(us.hotTopics[1].sourceLabel, "精选避坑指南");

  const v2Rows = conn
    .prepare("SELECT cache_key FROM zhihu_api_cache WHERE cache_key LIKE 'insights_v2:%'")
    .all() as Array<{ cache_key: string }>;
  assert.ok(v2Rows.some((r) => r.cache_key === "insights_v2:hot_list:limit=20"));
  assert.ok(v2Rows.some((r) => r.cache_key.startsWith("insights_v2:zhihu_search:")));
  assert.ok(v2Rows.some((r) => r.cache_key.startsWith("insights_v2:global_search:")));

  clearAllZhihuCache();
});
