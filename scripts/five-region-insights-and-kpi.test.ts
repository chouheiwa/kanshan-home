import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { GET as insightsGET } from "../src/app/api/zhihu/insights/route";
import { db } from "../src/lib/db";
import { computeOfficialHeroKpis } from "../src/lib/home/heroKpis";
import {
  SUPPORTED_INSIGHT_REGIONS,
  ZHIHU_CACHE_TTL_MS,
  clearZhihuCooldowns,
  clearZhihuL1Cache,
  getZhihuEcosystemInsights,
  normalizeInsightCountry,
  type InsightRegionCode,
} from "../src/lib/zhihu";

const ROOT = process.cwd();
const OFFLINE_ENV: Record<string, string | undefined> = {
  ZHIHU_ACCESS_SECRET: "",
  ZHIHU_CLI: "",
};
const LIVE_ENV: Record<string, string | undefined> = {
  ZHIHU_ACCESS_SECRET: "unit_test_five_region_secret",
  ZHIHU_CLI: "",
};

const EXPECTED_CODES_BY_REGION: Record<InsightRegionCode, readonly string[]> = {
  SG: ["IRAS-GST-9%", "HDB-PERMIT", "SG-SS638"],
  US: ["CPSC-STURDY", "US-NEC-UL", "US-TSCA-VI"],
  HK: ["HK-BD-MWCS", "HK-EMSD-WR1", "HK-EPD-NOISE"],
  JP: ["JP-PSE-100V", "JP-F4STAR", "JP-SEISMIC"],
  CN: ["CN-GB-ENF", "CN-GB50327", "CN-GB50054"],
};

function clearAllZhihuCache() {
  clearZhihuL1Cache();
  clearZhihuCooldowns();
  try {
    db().prepare("DELETE FROM zhihu_api_cache").run();
  } catch {
    // ignore if table not initialized yet
  }
}

test("Five-region policy verification: SG/US/HK/JP/CN return strictly region-owned globalChecks, disjoint codes, and region-specific hotTopics", async () => {
  clearAllZhihuCache();

  assert.deepEqual([...SUPPORTED_INSIGHT_REGIONS], ["SG", "US", "HK", "JP", "CN"]);
  assert.equal(normalizeInsightCountry("jp"), "JP");
  assert.equal(normalizeInsightCountry("hk"), "HK");
  assert.equal(normalizeInsightCountry("unknown"), "SG");

  const codeSets = new Map<InsightRegionCode, Set<string>>();
  const allCodes = new Set<string>();
  const topicFingerprints = new Set<string>();

  for (const region of SUPPORTED_INSIGHT_REGIONS) {
    const insights = await getZhihuEcosystemInsights(region, {
      bypassCache: true,
      env: OFFLINE_ENV,
    });

    assert.equal(insights.country, region);
    assert.equal(insights.globalChecks.length, 3, `${region} must return exactly 3 policy checks`);
    assert.ok(
      insights.globalChecks.every((chk) => chk.country === region),
      `${region} globalChecks must strictly belong to ${region}`,
    );

    const codes = insights.globalChecks.map((chk) => chk.code);
    assert.deepEqual(codes, [...EXPECTED_CODES_BY_REGION[region]], `${region} policy codes mismatch`);

    const set = new Set(codes);
    assert.equal(set.size, 3, `${region} policy codes must be unique`);
    codeSets.set(region, set);
    for (const c of codes) allCodes.add(c);

    // Non-SG regions must NEVER leak Singapore IRAS/HDB rules or topics
    if (region !== "SG") {
      for (const chk of insights.globalChecks) {
        assert.doesNotMatch(
          `${chk.code} ${chk.title} ${chk.snippet}`,
          /IRAS|HDB|防空壕|BTO/i,
          `${region} globalChecks must never leak SG IRAS/HDB rules`,
        );
      }
      for (const topic of insights.hotTopics) {
        assert.doesNotMatch(
          `${topic.title} ${topic.summary}`,
          /IRAS|HDB|新加坡|BTO|防空壕/i,
          `${region} hotTopics must never leak SG topics`,
        );
      }
    }

    assert.ok(insights.hotTopics.length >= 3, `${region} must return region-specific hotTopics`);
    topicFingerprints.add(insights.hotTopics.map((t) => t.title).join("||"));
  }

  // Pairwise disjointness across all 5 regions (5 * 3 = 15 unique codes)
  assert.equal(allCodes.size, 15, "All 5 regions' 3 policy codes must be pairwise disjoint (15 total)");
  for (let i = 0; i < SUPPORTED_INSIGHT_REGIONS.length; i++) {
    for (let j = i + 1; j < SUPPORTED_INSIGHT_REGIONS.length; j++) {
      const a = SUPPORTED_INSIGHT_REGIONS[i];
      const b = SUPPORTED_INSIGHT_REGIONS[j];
      for (const code of codeSets.get(a)!) {
        assert.ok(!codeSets.get(b)!.has(code), `${a} and ${b} must not share policy code ${code}`);
      }
    }
  }
  assert.equal(topicFingerprints.size, 5, "All 5 regions must return distinct hotTopics sets");

  // Verify HTTP API route GET /api/zhihu/insights?country=... for all 5 regions
  const prevSecret = process.env.ZHIHU_ACCESS_SECRET;
  const prevCli = process.env.ZHIHU_CLI;
  process.env.ZHIHU_ACCESS_SECRET = "";
  process.env.ZHIHU_CLI = "";
  try {
    for (const region of SUPPORTED_INSIGHT_REGIONS) {
      const res = await insightsGET(new Request(`http://localhost:3000/api/zhihu/insights?country=${region}`));
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        country: string;
        globalChecks: Array<{ country: string; code: string }>;
        hotTopics: Array<{ title: string }>;
      };
      assert.equal(body.country, region);
      assert.equal(body.globalChecks.length, 3);
      assert.ok(body.globalChecks.every((c) => c.country === region));
      assert.deepEqual(
        body.globalChecks.map((c) => c.code),
        [...EXPECTED_CODES_BY_REGION[region]],
      );
      assert.ok(body.hotTopics.length >= 3);
    }
  } finally {
    if (prevSecret === undefined) delete process.env.ZHIHU_ACCESS_SECRET;
    else process.env.ZHIHU_ACCESS_SECRET = prevSecret;
    if (prevCli === undefined) delete process.env.ZHIHU_CLI;
    else process.env.ZHIHU_CLI = prevCli;
  }
});

test("Five-region cache isolation: L1 + L2 SQLite + Singleflight + 429 Stale-If-Error never cross-contaminate across countries", async () => {
  clearAllZhihuCache();

  let failWith429 = false;
  let globalCalls = 0;
  let searchCalls = 0;

  const mockFetch: typeof fetch = async (input) => {
    const u = new URL(String(input));
    if (failWith429) {
      return new Response("Too Many Requests", { status: 429 });
    }
    if (u.pathname === "/api/v1/content/hot_list") {
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: "新加坡 4-Room BTO 组屋装修如何避坑 HDB 防空壕",
              Url: "https://www.zhihu.com/question/sg-hot-1",
              ThumbnailUrl: "",
              Summary: "新加坡 IRAS 9% GST 与 HDB 许可实操。",
            },
          ],
        },
      });
    }
    if (u.pathname === "/api/v1/content/zhihu_search") {
      searchCalls++;
      const q = u.searchParams.get("Query") ?? "";
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: `${q} 实测攻略 - 知乎`,
              ContentType: "Answer",
              ContentID: `cid-${searchCalls}`,
              ContentText: `针对 ${q} 的真实装修避坑与验收经验总结。`,
              Url: `https://www.zhihu.com/question/search-${encodeURIComponent(q)}`,
              CommentCount: 12,
              VoteUpCount: 180,
              AuthorName: "家装实测答主",
              AuthorAvatar: "",
              AuthorBadgeText: "",
              EditTime: 0,
              AuthorityLevel: "",
            },
          ],
        },
      });
    }
    if (u.pathname === "/api/v1/content/global_search") {
      globalCalls++;
      const q = u.searchParams.get("Query") ?? "";
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: `Official Doc: ${q.slice(0, 32)}`,
              Url: `https://official.example.gov/doc?q=${encodeURIComponent(q.slice(0, 20))}`,
              Snippet: `Verified authority snippet for ${q}`,
              SiteName: "Official Authority",
            },
          ],
        },
      });
    }
    return new Response("not found", { status: 404 });
  };

  const t0 = 1_760_000_000_000;

  // Concurrent Singleflight for JP + HK simultaneously
  const [jp1, jp1Dup, hk1] = await Promise.all([
    getZhihuEcosystemInsights("JP", { fetchImpl: mockFetch, env: LIVE_ENV, now: t0 }),
    getZhihuEcosystemInsights("JP", { fetchImpl: mockFetch, env: LIVE_ENV, now: t0 }),
    getZhihuEcosystemInsights("HK", { fetchImpl: mockFetch, env: LIVE_ENV, now: t0 }),
  ]);

  assert.equal(jp1.country, "JP");
  assert.equal(jp1Dup.country, "JP");
  assert.equal(hk1.country, "HK");
  assert.deepEqual(
    jp1.globalChecks.map((c) => c.code),
    [...EXPECTED_CODES_BY_REGION.JP],
  );
  assert.deepEqual(
    hk1.globalChecks.map((c) => c.code),
    [...EXPECTED_CODES_BY_REGION.HK],
  );
  // Singleflight coalesced duplicate JP request -> only 3 (JP) + 3 (HK) = 6 global calls
  assert.equal(globalCalls, 6);
  // SG hot_list item must have been excluded from JP and HK live hotTopics!
  assert.ok(jp1.hotTopics.every((t) => !/新加坡|HDB|BTO|防空壕/.test(t.title)));
  assert.ok(hk1.hotTopics.every((t) => !/新加坡|HDB|BTO|防空壕/.test(t.title)));

  // L1 memory hit for JP & HK with 0 extra upstream calls
  const jpL1 = await getZhihuEcosystemInsights("JP", { fetchImpl: mockFetch, env: LIVE_ENV, now: t0 + 30_000 });
  const hkL1 = await getZhihuEcosystemInsights("HK", { fetchImpl: mockFetch, env: LIVE_ENV, now: t0 + 30_000 });
  assert.equal(jpL1.cacheStatus.globalSearchSource, "l1_memory");
  assert.equal(hkL1.cacheStatus.globalSearchSource, "l1_memory");
  assert.equal(globalCalls, 6);

  // L2 SQLite hit after clearing L1 (simulates server restart)
  clearZhihuL1Cache();
  const jpL2 = await getZhihuEcosystemInsights("JP", { fetchImpl: mockFetch, env: LIVE_ENV, now: t0 + 60_000 });
  const hkL2 = await getZhihuEcosystemInsights("HK", { fetchImpl: mockFetch, env: LIVE_ENV, now: t0 + 60_000 });
  assert.equal(jpL2.cacheStatus.globalSearchSource, "l2_sqlite");
  assert.equal(hkL2.cacheStatus.globalSearchSource, "l2_sqlite");
  assert.deepEqual(
    jpL2.globalChecks.map((c) => c.code),
    [...EXPECTED_CODES_BY_REGION.JP],
  );
  assert.deepEqual(
    hkL2.globalChecks.map((c) => c.code),
    [...EXPECTED_CODES_BY_REGION.HK],
  );
  assert.equal(globalCalls, 6);

  // 429 Stale-If-Error after fresh TTL expires (8 days > 7d fresh, < 30d stale)
  failWith429 = true;
  clearZhihuL1Cache();
  const tStale = t0 + ZHIHU_CACHE_TTL_MS.global_search.freshMs + 86_400_000;
  const jpStale = await getZhihuEcosystemInsights("JP", { fetchImpl: mockFetch, env: LIVE_ENV, now: tStale });
  const hkStale = await getZhihuEcosystemInsights("HK", { fetchImpl: mockFetch, env: LIVE_ENV, now: tStale });
  assert.equal(jpStale.cacheStatus.globalSearchSource, "stale_if_error");
  assert.equal(hkStale.cacheStatus.globalSearchSource, "stale_if_error");
  assert.deepEqual(
    jpStale.globalChecks.map((c) => c.code),
    [...EXPECTED_CODES_BY_REGION.JP],
  );
  assert.deepEqual(
    hkStale.globalChecks.map((c) => c.code),
    [...EXPECTED_CODES_BY_REGION.HK],
  );

  clearAllZhihuCache();
});

test("Homepage Hero KPIs & ZhihuInsightsCard: deterministic real SSR metrics with zero count-up fake animation and 5-region UI capsules", () => {
  // 1) Deterministic server-computed Hero KPIs are identical across repeated calls
  const kpi1 = computeOfficialHeroKpis();
  const kpi2 = computeOfficialHeroKpis();
  assert.deepEqual(kpi1, kpi2);
  assert.ok(Number.isInteger(kpi1.furnishingCount) && kpi1.furnishingCount >= 30, "furnishingCount must reflect real official demo showroom");
  assert.ok(
    kpi1.wifi5gCoveragePct >= 95 && kpi1.wifi5gCoveragePct <= 100,
    `AC+PoE 5GHz coverage on official demo must be 95%-100% (got ${kpi1.wifi5gCoveragePct}%)`,
  );
  assert.equal(kpi1.regionStandardCount, 5, "Built-in regional MEP standards count must be 5");
  assert.ok(kpi1.foshanSavingPct >= 25 && kpi1.foshanSavingPct <= 75, "Foshan direct savings % must be a realistic computed value");

  // 2) page.tsx computes Hero KPIs on the server and passes them to HomesPage
  const pageSrc = fs.readFileSync(path.join(ROOT, "src/app/page.tsx"), "utf8");
  assert.match(pageSrc, /computeOfficialHeroKpis/);
  assert.match(pageSrc, /heroKpis=\{heroKpis\}/);

  // 3) HomesPage.tsx contains ZERO JS count-up fake animation, keeps CSS stagger reveal & stable data-testids
  const homesSrc = fs.readFileSync(path.join(ROOT, "src/components/home/HomesPage.tsx"), "utf8");
  assert.doesNotMatch(homesSrc, /setMetricVals|metricVals|metricAnimatedRef/, "Must completely remove count-up state/animation");
  assert.match(homesSrc, /kh-metric-ticker kh-metric-cinema kh-stagger kh-stagger-5/);
  assert.match(homesSrc, /data-testid="hero-metric-ticker"/);
  assert.match(homesSrc, /hero-kpi-furnishings/);
  assert.match(homesSrc, /hero-kpi-wifi/);
  assert.match(homesSrc, /hero-kpi-regions/);
  assert.match(homesSrc, /hero-kpi-saving/);

  // 4) ZhihuInsightsCard.tsx provides all 5 region pills and leaks zero internal API IDs or quotas
  const cardSrc = fs.readFileSync(path.join(ROOT, "src/components/home/ZhihuInsightsCard.tsx"), "utf8");
  for (const label of ["新加坡 SG", "美国 US", "香港 HK", "日本 JP", "内地 CN"]) {
    assert.ok(cardSrc.includes(label), `ZhihuInsightsCard must include region pill: ${label}`);
  }
  assert.match(cardSrc, /data-testid="zhihu-country-switch"/);
  assert.doesNotMatch(cardSrc, /100\/day|5000\/day|dailyQuota|\/api\/v1\//);
});
