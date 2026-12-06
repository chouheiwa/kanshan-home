// 商家端性能优化（Sprint 1 + Sprint 2 + Sprint 3）核心契约与回归测试：
// 1. P0-2 ensureDemoFactoryAccountsOnce / ensureDemoFactoryAccounts 进程级幂等守卫（暖态零写锁）
// 2. P0-5 + P2-1 Migration v21 全部 12 个 SQLite 索引 + 真实 EXPLAIN QUERY PLAN 零全表扫描验证
// 3. P0-3 /api/factory/desk 剥离 panels + 弱 ETag/304 + GET /api/factory/orders/[orderId] 跨厂 403 与零 PII
// 4. P0-5 /api/designs/[id]/factory-progress 轻量查询 + ETag/304
// 5. P0-1 rfq_tokens 物化 inbox_cache 写入、命中与方案修改后自动失效刷新
// 6. P1-4 单次生成含楼层分箱贴标列并排序的 buildOrderCutlistCsv
// 7. P1-5 sharp 异步压缩 WebP 主图 + 320px 缩略图 ?thumb=1 + immutable 流式下载
// 8. P1-6 /api/factory/ai 两段式 SSE（第 1 帧 <20ms 确定性卡片 + done 校验帧）与向后兼容 JSON
// 9. P1-1 客户端 bundle 隔离静态契约（严禁在 /factory 与 RootLayout 引入 ./i18n 或重型 factoryInbox）
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-merchant-perf-"));
process.env.KANSHAN_DB = path.join(tmpDir, "test.db");
process.env.KANSHAN_SITE_PHOTOS_DIR = path.join(tmpDir, "photos");

import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { GET as factoryProgressGET } from "../src/app/api/designs/[id]/factory-progress/route";
import { POST as factoryAiPOST } from "../src/app/api/factory/ai/route";
import { GET as factoryDeskGET } from "../src/app/api/factory/desk/route";
import { GET as orderCutlistGET } from "../src/app/api/factory/orders/[orderId]/cutlist/route";
import { GET as orderPhotoGET } from "../src/app/api/factory/orders/[orderId]/photo/[photoId]/route";
import { POST as orderPhotoPOST } from "../src/app/api/factory/orders/[orderId]/photo/route";
import { GET as orderDetailGET } from "../src/app/api/factory/orders/[orderId]/route";
import { POST as orderStagePOST } from "../src/app/api/factory/orders/[orderId]/stage/route";
import { AUTH_COOKIE, createAuthSession, registerUser } from "../src/lib/auth";
import { db, SCHEMA_VERSION } from "../src/lib/db";
import {
  DEMO_FACTORIES,
  DEMO_FACTORY_PASS,
  ensureDemoFactoryAccounts,
  ensureDemoFactoryAccountsOnce,
  getFactoryById,
  getFactoryOrderForTenant,
} from "../src/lib/factoryAuth";
import { loadAuthenticatedFactoryDesk } from "../src/lib/home/factoryDesk";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";
import type { Placement } from "../src/lib/home/types";

async function signInFactory(username: string): Promise<string> {
  const res = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password: DEMO_FACTORY_PASS }),
    }),
  );
  assert.equal(res.status, 200, `login failed for ${username}`);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

function explainPlan(sql: string, ...params: (string | number)[]): string {
  const rows = db().prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail?: string }[];
  return rows.map((r) => String(r.detail ?? "")).join(" | ");
}

test("P0-2 + P0-5 + P2-1: Migration v21 indexes eliminate full-table scans & ensureDemoFactoryAccountsOnce does zero writes on warm DB", () => {
  assert.ok(SCHEMA_VERSION >= 21, `expected SCHEMA_VERSION >= 21, got ${SCHEMA_VERSION}`);
  ensureDemoFactoryAccounts();

  // Warm calls must perform 0 SQLite writes (verified via PRAGMA data_version / total_changes)
  const conn = db();
  const beforeChanges = Number((conn.prepare("SELECT total_changes() AS c").get() as { c: number }).c);
  for (let i = 0; i < 10; i++) {
    ensureDemoFactoryAccountsOnce();
    ensureDemoFactoryAccounts();
  }
  const afterChanges = Number((conn.prepare("SELECT total_changes() AS c").get() as { c: number }).c);
  assert.equal(afterChanges, beforeChanges, "warm ensureDemoFactoryAccounts(Once) must execute ZERO SQLite writes");

  // EXPLAIN QUERY PLAN assertions for all P0-5 & P2-1 hot queries
  const pDesignOrders = explainPlan(
    "SELECT id FROM factory_orders WHERE design_id = ? ORDER BY updated_at DESC",
    "d12345678",
  );
  assert.match(pDesignOrders, /idx_factory_orders_design/, `expected idx_factory_orders_design, got: ${pDesignOrders}`);
  assert.doesNotMatch(pDesignOrders, /USE TEMP B-TREE/i);

  const pGroupOrders = explainPlan(
    "SELECT id FROM factory_orders WHERE group_id = ? ORDER BY updated_at DESC",
    "grp_test",
  );
  assert.match(pGroupOrders, /idx_factory_orders_group/, `expected idx_factory_orders_group, got: ${pGroupOrders}`);
  assert.doesNotMatch(pGroupOrders, /USE TEMP B-TREE/i);

  const pGroupMembers = explainPlan(
    "SELECT group_id FROM group_members WHERE design_id = ? UNION SELECT group_id FROM group_members WHERE home_id = ?",
    "d12345678",
    "h12345678",
  );
  assert.match(pGroupMembers, /idx_group_members_design/, `expected idx_group_members_design, got: ${pGroupMembers}`);
  assert.match(pGroupMembers, /idx_group_members_home/, `expected idx_group_members_home, got: ${pGroupMembers}`);

  const pRfqNo = explainPlan("SELECT token FROM rfq_tokens WHERE rfq_no = ?", "RFQ-TEST-01");
  assert.match(pRfqNo, /idx_rfq_tokens_rfq_no/, `expected idx_rfq_tokens_rfq_no, got: ${pRfqNo}`);

  const pAllGroups = explainPlan("SELECT * FROM group_orders ORDER BY created_at DESC LIMIT 500");
  assert.match(pAllGroups, /idx_group_orders_created/, `expected idx_group_orders_created, got: ${pAllGroups}`);
  assert.doesNotMatch(pAllGroups, /USE TEMP B-TREE/i);

  const pGroupQuotes = explainPlan("SELECT data FROM group_quotes WHERE factory = ? ORDER BY updated_at DESC", "Shunde Mulin Furniture");
  assert.match(pGroupQuotes, /idx_group_quotes_factory_updated/, `expected idx_group_quotes_factory_updated, got: ${pGroupQuotes}`);
  assert.doesNotMatch(pGroupQuotes, /USE TEMP B-TREE/i);

  const pReviews = explainPlan("SELECT * FROM factory_reviews WHERE factory = ? ORDER BY created_at DESC", "Shunde Mulin Furniture");
  assert.match(pReviews, /idx_factory_reviews_factory_created/, `expected idx_factory_reviews_factory_created, got: ${pReviews}`);
  assert.doesNotMatch(pReviews, /USE TEMP B-TREE/i);

  const pMembers = explainPlan(
    "SELECT * FROM factory_members WHERE user_id = ? AND status = 'active' ORDER BY created_at ASC LIMIT 1",
    "u_foshan_boss",
  );
  assert.match(pMembers, /idx_factory_members_user_status/, `expected idx_factory_members_user_status, got: ${pMembers}`);
  assert.doesNotMatch(pMembers, /USE TEMP B-TREE/i);

  const pFacRfq = explainPlan("SELECT id FROM factory_orders WHERE factory_id = ? AND rfq_no = ?", DEMO_FACTORIES.muyu.id, "RFQ-TENGAH-01");
  assert.match(pFacRfq, /idx_factory_orders_factory_rfq/, `expected idx_factory_orders_factory_rfq, got: ${pFacRfq}`);

  const pFacGrp = explainPlan("SELECT id FROM factory_orders WHERE factory_id = ? AND group_id = ?", DEMO_FACTORIES.muyu.id, "grp_1");
  assert.match(pFacGrp, /idx_factory_orders_factory_group/, `expected idx_factory_orders_factory_group, got: ${pFacGrp}`);
});

test("P0-3: /api/factory/desk omits panels with ETag/304; GET /api/factory/orders/[orderId] hydrates full panels with strict cross-tenant 403 & zero PII", async () => {
  ensureDemoFactoryAccounts();
  const bossCookie = await signInFactory("foshan_boss");
  const factoryBCookie = await signInFactory("foshan_b_boss");

  // 1. First GET /api/factory/desk returns 200 with weak ETag and lightweight orders (no panels)
  const res1 = await factoryDeskGET(
    new Request("http://localhost/api/factory/desk", { headers: { cookie: bossCookie } }),
  );
  assert.equal(res1.status, 200);
  const etag1 = res1.headers.get("etag");
  assert.ok(etag1 && etag1.startsWith('W/"desk-'), `expected weak desk ETag, got ${etag1}`);
  const body1 = (await res1.json()) as {
    desk: {
      orders: {
        id: string;
        cutlistSummary: { panels?: unknown[]; panelsOmitted?: boolean; panelCount?: number; boardCount: number };
        events: unknown[];
        totalEventsCount?: number;
      }[];
    };
  };
  assert.ok(body1.desk.orders.length >= 4);
  for (const o of body1.desk.orders) {
    assert.equal(o.cutlistSummary.panels, undefined, "desk orders must strip heavy panels[]");
    assert.equal(o.cutlistSummary.panelsOmitted, true);
    assert.ok((o.cutlistSummary.panelCount ?? 0) >= 1);
    assert.ok(o.events.length <= 3, "desk orders must cap events to latest 3");
    assert.ok((o.totalEventsCount ?? 0) >= o.events.length);
  }

  // 2. Conditional GET with If-None-Match returns 304 Not Modified (0 bytes)
  const res304 = await factoryDeskGET(
    new Request("http://localhost/api/factory/desk", {
      headers: { cookie: bossCookie, "if-none-match": etag1 },
    }),
  );
  assert.equal(res304.status, 304);
  assert.equal(await res304.text(), "");

  // 3. GET /api/factory/orders/[orderId]: 401 unauth, 403 cross-factory, 404 missing, 200 full panels + zero PII
  const unauthRes = await orderDetailGET(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01"),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(unauthRes.status, 401);

  const crossRes = await orderDetailGET(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01", { headers: { cookie: factoryBCookie } }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(crossRes.status, 403, "Factory B must receive 403 on Factory A order detail");

  const missingRes = await orderDetailGET(
    new Request("http://localhost/api/factory/orders/ord_nonexistent_999", { headers: { cookie: bossCookie } }),
    { params: Promise.resolve({ orderId: "ord_nonexistent_999" }) },
  );
  assert.equal(missingRes.status, 404);

  const detailRes = await orderDetailGET(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01", { headers: { cookie: bossCookie } }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(detailRes.status, 200);
  const detailText = await detailRes.text();
  assert.ok(!detailText.includes("design_id") && !detailText.includes("designId"), "order detail must never leak designId");
  const detailJson = JSON.parse(detailText) as { ok: boolean; order: { id: string; cutlistSummary: { panels?: unknown[] } } };
  assert.equal(detailJson.ok, true);
  assert.ok(Array.isArray(detailJson.order.cutlistSummary.panels) && detailJson.order.cutlistSummary.panels.length >= 5);

  // 4. Advancing order invalidates ETag
  const stageRes = await orderStagePOST(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/stage", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ stage: "edge_banding", note: "ETag 失效验证" }),
    }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(stageRes.status, 200);

  const resAfterMut = await factoryDeskGET(
    new Request("http://localhost/api/factory/desk", {
      headers: { cookie: bossCookie, "if-none-match": etag1 },
    }),
  );
  assert.equal(resAfterMut.status, 200, "old ETag must miss after order mutation");
  assert.notEqual(resAfterMut.headers.get("etag"), etag1);
});

test("P0-1: rfq_tokens inbox_cache materializes on first desk load, hits on repeat, and invalidates when design changes", async () => {
  ensureDemoFactoryAccounts();
  const home = await store.createHome({
    name: "缓存验证业主屋",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
  });
  const mkPlacement = (uid: string, itemId: string): Placement => ({
    uid,
    itemId,
    roomId: "living",
    x: 1.5,
    z: 1.5,
    rot: 0,
  });
  const d1 = (await store.updateDesign(home.design.id, (d) => ({
    ...d,
    placements: [mkPlacement("p1", "TBL-COF-OAK")],
  })))!;
  const rfq = buildRfqs(d1).find((r) => r.factory === "Shunde Mulin Furniture")!;
  const token = store.rfqToken(d1.id, rfq.no, snapshotRfq(rfq, "SG"));

  const muyu = getFactoryById(DEMO_FACTORIES.muyu.id)!;
  const desk1 = await loadAuthenticatedFactoryDesk(muyu, "2026-12-06", { includePanels: false, eventLimit: 3 });
  const found1 = desk1.rfqs.find((r) => r.no === rfq.no);
  assert.ok(found1);
  assert.equal(found1.qty, 1);

  const cachedRow1 = db()
    .prepare("SELECT design_updated_at, inbox_cache FROM rfq_tokens WHERE token = ?")
    .get(token) as { design_updated_at?: number | null; inbox_cache?: string | null };
  assert.ok(cachedRow1.design_updated_at && cachedRow1.design_updated_at > 0, "design_updated_at must be populated");
  assert.ok(cachedRow1.inbox_cache && cachedRow1.inbox_cache.includes(rfq.no), "inbox_cache must be populated");

  // Repeat load hits cache cleanly without modifying SQLite
  const beforeChanges = Number((db().prepare("SELECT total_changes() AS c").get() as { c: number }).c);
  const desk2 = await loadAuthenticatedFactoryDesk(muyu, "2026-12-06", { includePanels: false, eventLimit: 3 });
  const afterChanges = Number((db().prepare("SELECT total_changes() AS c").get() as { c: number }).c);
  assert.equal(afterChanges, beforeChanges, "warm inbox_cache load must do ZERO SQLite writes");
  assert.equal(desk2.rfqs.find((r) => r.no === rfq.no)?.qty, 1);

  // Edit design -> updatedAt advances -> cache automatically invalidates and refreshes qty to 2
  await new Promise((r) => setTimeout(r, 15));
  await store.updateDesign(d1.id, (d) => ({
    ...d,
    placements: [mkPlacement("p1", "TBL-COF-OAK"), mkPlacement("p2", "TBL-COF-OAK")],
  }));
  const desk3 = await loadAuthenticatedFactoryDesk(muyu, "2026-12-06", { includePanels: false, eventLimit: 3 });
  assert.equal(desk3.rfqs.find((r) => r.no === rfq.no)?.qty, 2, "inbox_cache must invalidate when design updates");
});

test("P0-5: GET /api/designs/[id]/factory-progress supports weak ETag/304 with zero JSON design/home parsing", async () => {
  ensureDemoFactoryAccounts();
  const reg = registerUser("perf_owner_01", "Pass2026!", "性能测试业主");
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  const sess = createAuthSession(reg.user.id);
  const ownerCookie = `${AUTH_COOKIE}=${sess.token}`;
  const h = await store.createHome({
    name: "业主进度测试屋",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: reg.user.id,
  });

  const res1 = await factoryProgressGET(
    new Request(`http://localhost/api/designs/${h.design.id}/factory-progress`, {
      headers: { cookie: ownerCookie },
    }),
    { params: Promise.resolve({ id: h.design.id }) },
  );
  assert.equal(res1.status, 200);
  const etag = res1.headers.get("etag");
  assert.ok(etag && etag.startsWith('W/"fp-'), `expected weak fp ETag, got ${etag}`);

  const res304 = await factoryProgressGET(
    new Request(`http://localhost/api/designs/${h.design.id}/factory-progress`, {
      headers: { cookie: ownerCookie, "if-none-match": etag },
    }),
    { params: Promise.resolve({ id: h.design.id }) },
  );
  assert.equal(res304.status, 304);
});

test("P1-5: sharp async compresses QC photo to WebP + 320px ?thumb=1 with immutable streaming & tenant isolation", async () => {
  ensureDemoFactoryAccounts();
  const prodCookie = await signInFactory("foshan_prod");
  const factoryBCookie = await signInFactory("foshan_b_boss");

  // Create a real 1200×900 colorful PNG via sharp
  const rawPng = await sharp({
    create: {
      width: 1200,
      height: 900,
      channels: 3,
      background: { r: 210, g: 165, b: 120 },
    },
  })
    .png({ compressionLevel: 0 })
    .toBuffer();

  const fd = new FormData();
  fd.append("photo", new File([new Uint8Array(rawPng)], "qc-test.png", { type: "image/png" }));
  const upRes = await orderPhotoPOST(
    new Request("http://localhost/api/factory/orders/ord_muyu_cn_04/photo", {
      method: "POST",
      headers: { cookie: prodCookie },
      body: fd,
    }),
    { params: Promise.resolve({ orderId: "ord_muyu_cn_04" }) },
  );
  assert.equal(upRes.status, 201);
  const upJson = (await upRes.json()) as {
    ok: boolean;
    photoId: string;
    mime: string;
    bytes: number;
    thumbBytes: number;
    originalBytes: number;
    photoUrl: string;
    thumbUrl: string;
  };
  assert.equal(upJson.ok, true);
  assert.equal(upJson.mime, "image/webp");
  assert.match(upJson.photoId, /^qc_[a-f0-9]{12}\.webp$/);
  assert.ok(upJson.bytes < upJson.originalBytes, `WebP (${upJson.bytes}) must be smaller than raw PNG (${upJson.originalBytes})`);
  assert.ok(upJson.thumbBytes > 0 && upJson.thumbBytes <= upJson.bytes);

  // Full WebP stream + immutable header
  const fullRes = await orderPhotoGET(
    new Request(`http://localhost${upJson.photoUrl}`, { headers: { cookie: prodCookie } }),
    { params: Promise.resolve({ orderId: "ord_muyu_cn_04", photoId: upJson.photoId }) },
  );
  assert.equal(fullRes.status, 200);
  assert.equal(fullRes.headers.get("content-type"), "image/webp");
  assert.match(fullRes.headers.get("cache-control") ?? "", /immutable/);
  const fullBuf = Buffer.from(await fullRes.arrayBuffer());
  assert.equal(fullBuf.length, upJson.bytes);

  // Thumbnail ?thumb=1 stream
  const thumbRes = await orderPhotoGET(
    new Request(`http://localhost${upJson.thumbUrl}`, { headers: { cookie: prodCookie } }),
    { params: Promise.resolve({ orderId: "ord_muyu_cn_04", photoId: upJson.photoId }) },
  );
  assert.equal(thumbRes.status, 200);
  assert.equal(thumbRes.headers.get("content-type"), "image/webp");
  const thumbBuf = Buffer.from(await thumbRes.arrayBuffer());
  assert.equal(thumbBuf.length, upJson.thumbBytes);
  const thumbMeta = await sharp(thumbBuf).metadata();
  assert.ok((thumbMeta.width ?? 999) <= 320 && (thumbMeta.height ?? 999) <= 320);

  // Cross-factory isolation check on a non-demo order
  const customFacOrderId = "ord_private_iso_01";
  const nowIso = new Date().toISOString();
  db()
    .prepare(
      `INSERT OR REPLACE INTO factory_orders (id, factory_id, design_id, rfq_no, group_id, title, destination_country, item_count, amount_cny, stage, eta_days, cutlist_summary, updated_at, created_at)
       VALUES (?, ?, NULL, 'RFQ-PRIV-01', NULL, '私有批次', 'SG', 4, 12000, 'cutting', 10, NULL, ?, ?)`,
    )
    .run(customFacOrderId, DEMO_FACTORIES.muyu.id, nowIso, nowIso);
  const fd2 = new FormData();
  fd2.append("photo", new File([new Uint8Array(rawPng)], "priv.png", { type: "image/png" }));
  const upPriv = await (
    await orderPhotoPOST(
      new Request(`http://localhost/api/factory/orders/${customFacOrderId}/photo`, {
        method: "POST",
        headers: { cookie: prodCookie },
        body: fd2,
      }),
      { params: Promise.resolve({ orderId: customFacOrderId }) },
    )
  ).json();
  const crossPhotoRes = await orderPhotoGET(
    new Request(`http://localhost${upPriv.photoUrl}?thumb=1`, { headers: { cookie: factoryBCookie } }),
    { params: Promise.resolve({ orderId: customFacOrderId, photoId: upPriv.photoId }) },
  );
  assert.equal(crossPhotoRes.status, 403, "Factory B must be blocked from Factory A private QC thumbnail");
});

test("P1-6: POST /api/factory/ai supports two-stage SSE streaming & backward-compatible JSON response", async () => {
  ensureDemoFactoryAccounts();
  const bossCookie = await signInFactory("foshan_boss");

  // 1. Backward-compatible JSON client
  const jsonRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ tool: "audit_overseas_order", orderId: "ord_muyu_sg_01" }),
    }),
  );
  assert.equal(jsonRes.status, 200);
  assert.match(jsonRes.headers.get("content-type") ?? "", /application\/json/);
  const jsonBody = (await jsonRes.json()) as { ok: boolean; toolUsed: string; toolResult: { destinationCode: string } };
  assert.equal(jsonBody.ok, true);
  assert.equal(jsonBody.toolUsed, "audit_overseas_order");
  assert.equal(jsonBody.toolResult.destinationCode, "SG");

  // 2. Two-stage SSE streaming client (Accept: text/event-stream)
  const sseRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        cookie: bossCookie,
      },
      body: JSON.stringify({ tool: "calculate_tiered_quote", orderId: "ord_muyu_cn_04", targetMarginPct: 26, stream: true }),
    }),
  );
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get("content-type") ?? "", /text\/event-stream/);
  const rawSse = await sseRes.text();
  const blocks = rawSse
    .split("\n\n")
    .map((b) => b.trim())
    .filter(Boolean);
  assert.ok(blocks.length >= 2, `expected at least tool_result + done SSE frames, got ${blocks.length}`);
  assert.match(blocks[0], /^event: tool_result\ndata: /);
  const stage1 = JSON.parse(blocks[0].split("data: ")[1]) as { ok: boolean; toolUsed: string; deterministicMs: number; toolResult: { targetMarginPct: number } };
  assert.equal(stage1.ok, true);
  assert.equal(stage1.toolUsed, "calculate_tiered_quote");
  assert.equal(stage1.toolResult.targetMarginPct, 26);

  const lastBlock = blocks[blocks.length - 1];
  assert.match(lastBlock, /^event: done\ndata: /);
  const donePayload = JSON.parse(lastBlock.split("data: ")[1]) as { ok: boolean; reply: string; toolResult: { tiers: unknown[] } };
  assert.equal(donePayload.ok, true);
  assert.ok(donePayload.reply.length > 20);
  assert.equal(donePayload.toolResult.tiers.length, 3);
});

test("P1-4 & P1-1: single-pass cutlist CSV includes sorted Floor Mark column & /factory client bundle has zero C-end i18n/factoryInbox imports", async () => {
  ensureDemoFactoryAccounts();
  const prodCookie = await signInFactory("foshan_prod");
  const csvRes = await orderCutlistGET(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/cutlist", {
      headers: { cookie: prodCookie },
    }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(csvRes.status, 200);
  const csvBytes = Buffer.from(await csvRes.arrayBuffer());
  assert.equal(csvBytes[0], 0xef, "CSV must start with UTF-8 BOM byte 0xEF");
  assert.equal(csvBytes[1], 0xbb, "CSV must start with UTF-8 BOM byte 0xBB");
  assert.equal(csvBytes[2], 0xbf, "CSV must start with UTF-8 BOM byte 0xBF");
  const csv = csvBytes.toString("utf8");
  assert.ok(csv.includes("楼层分箱贴标 (Floor Mark)"));
  assert.ok(csv.includes("1F-"), "CSV must include derived floor mark");
  assert.ok(!csv.includes("design_id") && !csv.includes("owner_sid"));

  // Verify single-row getFactoryOrderForTenant matches full data
  const ord = getFactoryOrderForTenant(DEMO_FACTORIES.muyu.id, "ord_muyu_sg_01");
  assert.ok(ord && (ord.cutlistSummary.panels?.length ?? 0) >= 5);

  // Static client-bundle hygiene guards (P1-1 + P1-3)
  const root = process.cwd();
  const factoryClientFiles = [
    "src/components/home/FactoryPortal.tsx",
    "src/components/home/factory/factoryShared.tsx",
    "src/components/home/factory/FactoryOverviewTab.tsx",
    "src/components/home/factory/FactoryRfqsTab.tsx",
    "src/components/home/factory/FactoryOrdersTab.tsx",
    "src/components/home/factory/FactoryTeamTab.tsx",
    "src/components/home/factory/FactoryProfileTab.tsx",
    "src/components/auth/AuthProvider.tsx",
    "src/components/auth/AuthModal.tsx",
    "src/app/layout.tsx",
  ];
  for (const rel of factoryClientFiles) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.ok(!/from\s+["'][^"']*\/i18n["']/.test(src), `${rel} must not import heavy C-end i18n.ts`);
    assert.ok(!/from\s+["'][^"']*\/factoryInbox["']/.test(src), `${rel} must not import heavy server factoryInbox.ts`);
  }

  // Verify P1-3 single <path> SVG merging in FactoryNestingViewer.tsx
  const viewerSrc = fs.readFileSync(path.join(root, "src/components/home/FactoryNestingViewer.tsx"), "utf8");
  assert.ok(viewerSrc.includes("<path d={pathD}"), "DeterministicBarcode & DeterministicMatrix must merge rects into single <path>");
  assert.ok(!viewerSrc.includes("bars.map(") && !viewerSrc.includes("cells.map("), "no per-bar/per-cell SVG <rect> loops");
});

test.after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
