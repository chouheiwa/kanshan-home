// Zhihu Live API Dual-Layer Cache (L1 Memory + L2 SQLite `zhihu_api_cache`),
// Singleflight Concurrency Deduplication, Quota-Tiered TTLs, Stale-If-Error & 10-Min Cooldown Tests
// Run: npx tsx --test scripts/zhihu-s3-cache-hardening.test.ts
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import test from "node:test";
import { db, SCHEMA_VERSION } from "../src/lib/db";
import {
  clearZhihuCooldowns,
  clearZhihuL1Cache,
  getZhihuCooldownStatus,
  getZhihuEcosystemInsights,
  globalSearch,
  hotList,
  normalizeZhihuQuery,
  questionRecommend,
  ZHIHU_CACHE_TTL_MS,
  ZHIHU_COOLDOWN_MS,
  zhida,
  zhihuSearch,
} from "../src/lib/zhihu";
import { GET as insightsGET } from "../src/app/api/zhihu/insights/route";

const LIVE_ENV: Record<string, string | undefined> = {
  ZHIHU_ACCESS_SECRET: "unit_test_zhihu_cache_secret_never_leak",
  ZHIHU_CLI: "",
};

test("Zhihu cache schema & quota-tiered TTL constants match S3 anti-quota-burn policy", () => {
  assert.ok(SCHEMA_VERSION >= 18);
  const cols = db()
    .prepare("PRAGMA table_info(zhihu_api_cache)")
    .all()
    .map((r) => String(r.name));
  for (const col of ["cache_key", "capability", "payload_json", "fetched_at", "expires_at", "stale_until"]) {
    assert.ok(cols.includes(col), `zhihu_api_cache must have column ${col}`);
  }

  const H = 3_600_000;
  const D = 86_400_000;
  assert.deepEqual(ZHIHU_CACHE_TTL_MS.hot_list, { freshMs: 2 * H, staleMs: 24 * H });
  assert.deepEqual(ZHIHU_CACHE_TTL_MS.question_discovery, { freshMs: 6 * H, staleMs: 24 * H });
  assert.deepEqual(ZHIHU_CACHE_TTL_MS.zhida, { freshMs: 6 * H, staleMs: 24 * H });
  assert.deepEqual(ZHIHU_CACHE_TTL_MS.zhihu_search, { freshMs: 6 * H, staleMs: 48 * H });
  assert.deepEqual(ZHIHU_CACHE_TTL_MS.global_search, { freshMs: 7 * D, staleMs: 30 * D });
  assert.equal(ZHIHU_COOLDOWN_MS, 10 * 60_000);
  assert.equal(normalizeZhihuQuery("  Singapore   BTO\tGST  "), "singapore bto gst");
});

test("1) L1 memory cache hit avoids duplicate upstream calls & normalizes query keys across whitespace/case", async () => {
  clearZhihuL1Cache();
  clearZhihuCooldowns();
  let upstreamCalls = 0;
  const t0 = Date.UTC(2027, 5, 1, 10, 0, 0);

  const mockFetch: typeof fetch = async () => {
    upstreamCalls++;
    return Response.json({
      Code: 0,
      Message: "success",
      Data: {
        HasMore: false,
        Items: [
          {
            Title: "新加坡 BTO 装修佛山直采实录",
            ContentType: "Answer",
            ContentID: "c1",
            ContentText: "从佛山直采定制柜运到新加坡很划算。",
            Url: "https://www.zhihu.com/question/101/answer/202",
            CommentCount: 5,
            VoteUpCount: 99,
            AuthorName: "狮城业主",
            AuthorAvatar: "",
            AuthorBadgeText: "",
            EditTime: 1710000000,
            AuthorityLevel: "3",
          },
        ],
      },
    });
  };

  const r1 = await zhihuSearch("  Singapore   BTO  家具 ", 6, { fetchImpl: mockFetch, env: LIVE_ENV, now: t0 });
  assert.equal(upstreamCalls, 1);
  assert.equal(r1.length, 1);

  // Normalized equivalent query within 6h hits L1 memory -> 0 upstream calls
  const r2 = await zhihuSearch("singapore bto 家具", 6, {
    fetchImpl: async () => {
      upstreamCalls++;
      throw new Error("L1 cache should have served this request");
    },
    env: LIVE_ENV,
    now: t0 + 30 * 60_000,
  });
  assert.equal(upstreamCalls, 1);
  assert.equal(r2[0].ContentID, "c1");
});

test("2) Singleflight deduplicates 5 concurrent identical requests into exactly 1 upstream fetch", async () => {
  clearZhihuL1Cache();
  clearZhihuCooldowns();
  let upstreamCalls = 0;
  const t0 = Date.UTC(2027, 5, 2, 10, 0, 0);

  const slowMockFetch: typeof fetch = async () => {
    upstreamCalls++;
    await new Promise((r) => setTimeout(r, 40));
    return Response.json({
      Code: 0,
      Message: "success",
      Data: {
        Total: 1,
        Items: [
          {
            Title: "2026 佛山定制家具海运新加坡全流程实测",
            Url: "https://www.zhihu.com/question/sf-1",
            ThumbnailUrl: "",
            Summary: "单次请求由 Singleflight 共享给 5 个并发评委。",
          },
        ],
      },
    });
  };

  const results = await Promise.all(
    Array.from({ length: 5 }, () => hotList(18, { fetchImpl: slowMockFetch, env: LIVE_ENV, now: t0 })),
  );
  assert.equal(upstreamCalls, 1, "5 concurrent hotList calls must trigger exactly 1 upstream fetch");
  for (const r of results) {
    assert.equal(r.length, 1);
    assert.equal(r[0].Url, "https://www.zhihu.com/question/sf-1");
  }

  // Also verify Singleflight on zhida (100/day quota) shares 1 upstream call across 5 concurrent requests
  let zhidaCalls = 0;
  const slowZhidaFetch: typeof fetch = async () => {
    zhidaCalls++;
    await new Promise((r) => setTimeout(r, 35));
    return Response.json({
      choices: [{ message: { content: "直答合并后的统一回答" } }],
    });
  };
  const zhidaOut = await Promise.all(
    Array.from({ length: 5 }, () =>
      zhida("zhida-fast-1p5", [{ role: "user", content: "  新加坡 HDB  防空壕   能打孔吗  " }], {
        fetchImpl: slowZhidaFetch,
        env: LIVE_ENV,
        now: t0,
      }),
    ),
  );
  assert.equal(zhidaCalls, 1, "5 concurrent identical zhida calls must trigger exactly 1 upstream fetch");
  assert.ok(zhidaOut.every((x) => x === "直答合并后的统一回答"));
});

test("3) Clearing L1 memory (simulated server restart) hits L2 SQLite persistent cache with 0 upstream calls", async () => {
  clearZhihuL1Cache();
  clearZhihuCooldowns();
  let upstreamCalls = 0;
  const t0 = Date.UTC(2027, 5, 3, 10, 0, 0);

  const mockFetch: typeof fetch = async () => {
    upstreamCalls++;
    return Response.json({
      Code: 0,
      Message: "success",
      Data: {
        Items: [
          {
            Title: "新加坡组屋装修前如何向 HDB 申请许可？",
            Url: "https://www.zhihu.com/question/qdisc-1",
          },
        ],
      },
    });
  };

  // Prime L1 + L2 SQLite
  const first = await questionRecommend("新加坡 HDB 装修", 5, { fetchImpl: mockFetch, env: LIVE_ENV, now: t0 });
  assert.equal(upstreamCalls, 1);
  assert.equal(first.length, 1);

  // Confirm row is persisted in zhihu_api_cache table
  const row = db()
    .prepare("SELECT capability, fetched_at, expires_at, stale_until FROM zhihu_api_cache WHERE capability = 'question_discovery'")
    .get() as { capability?: string; fetched_at?: number; expires_at?: number; stale_until?: number } | undefined;
  assert.equal(row?.capability, "question_discovery");
  assert.equal(Number(row?.expires_at) - Number(row?.fetched_at), ZHIHU_CACHE_TTL_MS.question_discovery.freshMs);
  assert.equal(Number(row?.stale_until) - Number(row?.fetched_at), ZHIHU_CACHE_TTL_MS.question_discovery.staleMs);

  // Simulate process restart by wiping L1 memory cache completely
  clearZhihuL1Cache();

  // Read again 2 hours later (within 6h fresh TTL) -> must hit L2 SQLite with 0 upstream calls!
  const afterRestart = await questionRecommend("新加坡 HDB 装修", 5, {
    fetchImpl: async () => {
      upstreamCalls++;
      throw new Error("L2 SQLite persistent cache should serve after restart");
    },
    env: LIVE_ENV,
    now: t0 + 2 * 3_600_000,
  });
  assert.equal(upstreamCalls, 1, "post-restart read must hit L2 SQLite without calling upstream");
  assert.equal(afterRestart[0].Url, "https://www.zhihu.com/question/qdisc-1");
});

test("4) Upstream 429/error after fresh TTL falls back to real stale L2 cache (not static fake data) & triggers 10-min cooldown", async () => {
  clearZhihuL1Cache();
  clearZhihuCooldowns();
  const t0 = Date.UTC(2027, 5, 4, 8, 0, 0);
  let upstreamCalls = 0;

  // Step A: Populate live hot_list at t0 (fresh 2h, stale 24h)
  const liveHot = await hotList(12, {
    fetchImpl: async () => {
      upstreamCalls++;
      return Response.json({
        Code: 0,
        Message: "success",
        Data: {
          Total: 1,
          Items: [
            {
              Title: "真实热榜：佛山实木定制运新加坡避坑经验",
              Url: "https://www.zhihu.com/question/real-hot-429",
              ThumbnailUrl: "",
              Summary: "真实 live 拉取并持久化在 SQLite L2 的热榜内容。",
            },
          ],
        },
      });
    },
    env: LIVE_ENV,
    now: t0,
  });
  assert.equal(upstreamCalls, 1);
  assert.equal(liveHot[0].IsOfflineFallback, undefined);

  // Step B: Simulate restart + advance 3 hours (past 2h fresh TTL, still inside 24h stale_until)
  // Upstream returns HTTP 429 rate-limited!
  clearZhihuL1Cache();
  const tAfterFresh = t0 + 3 * 3_600_000;
  const staleRes = await hotList(12, {
    fetchImpl: async () => {
      upstreamCalls++;
      return new Response(JSON.stringify({ Code: 30001, Message: "rate limit" }), { status: 429 });
    },
    env: LIVE_ENV,
    now: tAfterFresh,
  });

  // Must serve REAL stale L2 live data (NOT static OFFLINE_HOT_BENCHMARKS) and enter 10-minute cooldown!
  assert.equal(upstreamCalls, 2);
  assert.equal(staleRes[0].Title, "真实热榜：佛山实木定制运新加坡避坑经验");
  assert.equal(staleRes[0].IsOfflineFallback, undefined, "stale L2 live cache must not degrade to static offline fallback");
  const cd = getZhihuCooldownStatus("hot_list", tAfterFresh + 1000);
  assert.equal(cd.active, true, "hot_list must enter 10-minute circuit-breaker cooldown after 429");

  // Step C: Subsequent refresh 2 minutes later during cooldown -> 0 upstream calls, STILL serves real stale L2 data!
  const duringCooldown = await hotList(12, {
    fetchImpl: async () => {
      upstreamCalls++;
      throw new Error("must not hammer upstream during 10-minute cooldown");
    },
    env: LIVE_ENV,
    now: tAfterFresh + 2 * 60_000,
  });
  assert.equal(upstreamCalls, 2, "must not hit upstream while in cooldown");
  assert.equal(duringCooldown[0].Title, "真实热榜：佛山实木定制运新加坡避坑经验");

  // Step D: Empty / error upstream results must NEVER overwrite or pollute zhihu_api_cache!
  const emptyKeyCountBefore = Number(
    (db().prepare("SELECT COUNT(*) AS c FROM zhihu_api_cache").get() as { c: number }).c,
  );
  await zhihuSearch("empty-result-never-persisted-query", 5, {
    fetchImpl: async () => Response.json({ Code: 0, Message: "success", Data: { Items: [] } }),
    env: LIVE_ENV,
    now: tAfterFresh,
  });
  const emptyKeyCountAfter = Number(
    (db().prepare("SELECT COUNT(*) AS c FROM zhihu_api_cache").get() as { c: number }).c,
  );
  assert.equal(emptyKeyCountAfter, emptyKeyCountBefore, "empty responses must NEVER be persisted into zhihu_api_cache");
});

test("5) GET /api/zhihu/insights returns HTTP Cache-Control (max-age=120, stale-while-revalidate=1800), transparent cacheStatus, and zero secret leaks", async () => {
  clearZhihuL1Cache();
  clearZhihuCooldowns();
  const t0 = Date.UTC(2027, 5, 5, 10, 0, 0);
  let hotCalls = 0;
  let globalCalls = 0;

  const mockInsightsFetch: typeof fetch = async (input) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/v1/content/hot_list") {
      hotCalls++;
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: "新加坡 BTO 佛山全屋定制避坑复盘",
              Url: "https://www.zhihu.com/question/ins-1",
              ThumbnailUrl: "",
              Summary: "新加坡 9% GST 与佛山板材直采经验。",
            },
            {
              Title: "佛山定制家具海运新加坡如何算体积重？",
              Url: "https://www.zhihu.com/question/ins-2",
              ThumbnailUrl: "",
              Summary: "拼箱海运避坑清单。",
            },
          ],
        },
      });
    }
    if (u.pathname === "/api/v1/content/global_search") {
      globalCalls++;
      return Response.json({
        Code: 0,
        Message: "ok",
        Data: {
          Items: [
            {
              Title: "Official SG GST 9%",
              Url: "https://www.iras.gov.sg/gst",
              Snippet: "9% GST rate applies.",
              SiteName: "IRAS",
            },
          ],
        },
      });
    }
    return new Response("not found", { status: 404 });
  };

  // First call fetches live; second call hits L1; after clearing L1 hits L2 SQLite
  const i1 = await getZhihuEcosystemInsights("SG", { fetchImpl: mockInsightsFetch, env: LIVE_ENV, now: t0 });
  assert.equal(i1.mode, "live");
  assert.equal(i1.cacheStatus.source, "live_fresh");
  assert.equal(hotCalls, 1);
  assert.equal(globalCalls, 3);

  const i2 = await getZhihuEcosystemInsights("SG", { fetchImpl: mockInsightsFetch, env: LIVE_ENV, now: t0 + 60_000 });
  assert.equal(i2.cacheStatus.source, "l1_memory");
  assert.equal(hotCalls, 1);
  assert.equal(globalCalls, 3);

  clearZhihuL1Cache();
  const i3 = await getZhihuEcosystemInsights("SG", { fetchImpl: mockInsightsFetch, env: LIVE_ENV, now: t0 + 120_000 });
  assert.equal(i3.cacheStatus.source, "l2_sqlite");
  assert.equal(hotCalls, 1);
  assert.equal(globalCalls, 3);

  // Route handler HTTP Cache-Control header & zero secret leakage
  const prevSecret = process.env.ZHIHU_ACCESS_SECRET;
  const prevCli = process.env.ZHIHU_CLI;
  process.env.ZHIHU_ACCESS_SECRET = "";
  process.env.ZHIHU_CLI = "";
  try {
    const res = await insightsGET(new Request("http://localhost:3000/api/zhihu/insights?country=SG"));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "public, max-age=120, stale-while-revalidate=1800");
    const raw = await res.text();
    assert.ok(!raw.includes("unit_test_zhihu_cache_secret_never_leak"));
    const body = JSON.parse(raw) as { cacheStatus?: { source?: string; ttlPolicy?: Record<string, string> } };
    assert.ok(body.cacheStatus?.source);
    assert.equal(body.cacheStatus?.ttlPolicy?.hot_list, "fresh 2h / stale 24h");
    assert.equal(body.cacheStatus?.ttlPolicy?.global_search, "fresh 7d / stale 30d");
  } finally {
    if (prevSecret === undefined) delete process.env.ZHIHU_ACCESS_SECRET;
    else process.env.ZHIHU_ACCESS_SECRET = prevSecret;
    if (prevCli === undefined) delete process.env.ZHIHU_CLI;
    else process.env.ZHIHU_CLI = prevCli;
  }

  // Cleanup globalSearch check for 7d/30d persistence
  clearZhihuL1Cache();
  const gRow = db()
    .prepare("SELECT fetched_at, expires_at, stale_until FROM zhihu_api_cache WHERE capability = 'global_search' LIMIT 1")
    .get() as { fetched_at?: number; expires_at?: number; stale_until?: number } | undefined;
  assert.ok(gRow);
  assert.equal(Number(gRow!.expires_at) - Number(gRow!.fetched_at), ZHIHU_CACHE_TTL_MS.global_search.freshMs);
  assert.equal(Number(gRow!.stale_until) - Number(gRow!.fetched_at), ZHIHU_CACHE_TTL_MS.global_search.staleMs);
  const gRe = await globalSearch("Singapore IRAS GST 9% imported goods furniture CIF", 2, {
    fetchImpl: async () => {
      throw new Error("should hit L2 SQLite 7d cache");
    },
    env: LIVE_ENV,
    now: t0 + 3 * 86_400_000,
  });
  assert.equal(gRe[0].IsOfflineFallback, undefined);
});
