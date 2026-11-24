import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

process.env.KANSHAN_DB = ":memory:";

import { db, SCHEMA_VERSION } from "../src/lib/db";
import * as store from "../src/lib/home/store";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import { loadFactoryDesk } from "../src/lib/home/factoryDesk";
import { estateMembers } from "../src/lib/home/communityStore";
import { listEstates } from "../src/lib/home/estateStore";
import { CATALOG } from "../src/lib/home/catalog";

test("Migration v12 adds rfq_tokens.factory column & indexes and filters issuedRfqs(factory)", async () => {
  const conn = db();
  assert.equal(Number(conn.prepare("PRAGMA user_version").get()?.user_version), SCHEMA_VERSION);
  assert.ok(SCHEMA_VERSION >= 12);

  const cols = new Set(conn.prepare("PRAGMA table_info(rfq_tokens)").all().map((r) => String(r.name)));
  assert.ok(cols.has("factory"), "rfq_tokens should have factory column");

  const idxNames = new Set(
    conn.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((r) => String(r.name)),
  );
  assert.ok(idxNames.has("rfq_tokens_factory"), "rfq_tokens_factory index should exist");
  assert.ok(idxNames.has("group_members_group_joined"), "group_members_group_joined index should exist");

  // 选两个不同工厂的商品创建方案
  const distinctFactories: typeof CATALOG = [];
  for (const item of CATALOG) {
    if (!distinctFactories.some((x) => x.factory === item.factory)) distinctFactories.push(item);
    if (distinctFactories.length === 2) break;
  }
  assert.equal(distinctFactories.length, 2);

  const { design } = await store.createHome({
    name: "Perf Test Home",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-bto-4room",
  });
  await store.updateDesign(design.id, (d) => ({
    ...d,
    placements: [
      { uid: "u1", itemId: distinctFactories[0].id, roomId: "living", x: 1, z: 1, rot: 0 },
      { uid: "u2", itemId: distinctFactories[1].id, roomId: "living", x: 2, z: 2, rot: 0 },
    ],
  }));
  const loaded = (await store.loadDesign(design.id))!;
  const rfqs = buildRfqs(loaded);
  assert.ok(rfqs.length >= 2);

  const r0 = rfqs[0];
  const r1 = rfqs[1];
  const t0 = store.rfqToken(loaded.id, r0.no, snapshotRfq(r0, "SG"));
  const t1 = store.rfqToken(loaded.id, r1.no, snapshotRfq(r1, "SG"));
  // 也模拟一条旧版未带 factory 列的记录（应保留兼容可见）
  const legacyTok = store.rfqToken(loaded.id, "LEGACY-NO-FAC");

  const only0 = store.issuedRfqs(r0.factory);
  assert.ok(only0.some((x) => x.token === t0), "matching factory token should be returned");
  assert.ok(!only0.some((x) => x.token === t1), "other factory token should be filtered out by index");
  assert.ok(only0.some((x) => x.token === legacyTok), "legacy null-factory token stays backwards-compatible");

  const desk0 = await loadFactoryDesk(r0.factory);
  assert.ok(desk0.rfqs.some((r) => r.no === r0.no));
  assert.ok(!desk0.rfqs.some((r) => r.no === r1.no));
});

test("batch loaders (loadDesignsByIds, homeDesignsBatch, groupMembersBatch) match single-row queries", async () => {
  const estate = listEstates()[0];
  const h1 = await store.createHome({ name: "Batch H1", market: estate.market, lang: "zh-Hans", floorplanId: estate.layouts[0].floorplanId, estateId: estate.id });
  const h2 = await store.createHome({ name: "Batch H2", market: estate.market, lang: "zh-Hans", floorplanId: estate.layouts[0].floorplanId, estateId: estate.id });
  await store.updateDesign(h1.design.id, (d) => ({ ...d, placements: [{ uid: "p1", itemId: CATALOG[0].id, roomId: "living", x: 1, z: 1, rot: 0 }] }));
  await store.updateDesign(h2.design.id, (d) => ({ ...d, placements: [{ uid: "p2", itemId: CATALOG[0].id, roomId: "living", x: 1, z: 1, rot: 0 }] }));
  const d1b = (await store.createDesignInHome(h1.home.id, "zh-Hans", { title: "Plan B" }))!;

  // loadDesignsByIds: 去重、忽略非法 id
  const byId = await store.loadDesignsByIds([h1.design.id, h2.design.id, d1b.id, h1.design.id, "bad!id"]);
  assert.equal(byId.size, 3);
  assert.equal(byId.get(h1.design.id)?.homeId, h1.home.id);
  assert.equal(byId.get(d1b.id)?.title, "Plan B");
  assert.equal((await store.loadDesignsByIds([])).size, 0);

  // homeDesignsBatch 与单查 homeDesigns 完全一致
  const byHome = await store.homeDesignsBatch([h1.home.id, h2.home.id, h1.home.id]);
  assert.deepEqual(
    (byHome.get(h1.home.id) ?? []).map((d) => d.id),
    (await store.homeDesigns(h1.home.id)).map((d) => d.id),
  );
  assert.deepEqual(
    (byHome.get(h2.home.id) ?? []).map((d) => d.id),
    (await store.homeDesigns(h2.home.id)).map((d) => d.id),
  );

  // estateMembers 使用批量查询能准确查出全部楼盘成员
  const members = await estateMembers(estate.id);
  assert.ok(members.some((m) => m.home.id === h1.home.id && m.plan));
  assert.ok(members.some((m) => m.home.id === h2.home.id && m.plan));

  // groupMembers & groupMembersBatch 单次 JOIN 查询与顺序一致
  const g = store.createGroup(estate.id, h1.home.id, h1.design.id, "2028-06-01", "2026-01-01");
  store.joinGroup(g.id, h2.home.id, h2.design.id);
  const single = await store.groupMembers(g.id);
  const batch = (await store.groupMembersBatch([g.id])).get(g.id) ?? [];
  assert.equal(single.length, 2);
  assert.deepEqual(
    batch.map((m) => [m.homeId, m.design.id]),
    single.map((m) => [m.homeId, m.design.id]),
  );
});

test("all packed 3D models are valid self-contained GLB 2.0 files with zero external URIs", () => {
  const modelsRoot = path.join(process.cwd(), "public/models");
  const modelIds = [...new Set(CATALOG.map((c) => c.model).filter((m): m is string => Boolean(m)))];
  assert.ok(modelIds.length >= 10);

  let totalBytes = 0;
  for (const id of modelIds) {
    const glbPath = path.join(modelsRoot, id, "model.glb");
    assert.ok(fs.existsSync(glbPath), `missing packed GLB: ${glbPath}`);
    const buf = fs.readFileSync(glbPath);
    totalBytes += buf.length;

    // 12-byte GLB header
    assert.equal(buf.readUInt32LE(0), 0x46546c67, `${id}: bad GLB magic`);
    assert.equal(buf.readUInt32LE(4), 2, `${id}: bad GLB version`);
    assert.equal(buf.readUInt32LE(8), buf.length, `${id}: header length mismatch`);

    // Chunk 0: JSON
    const jsonLen = buf.readUInt32LE(12);
    assert.equal(buf.readUInt32LE(16), 0x4e4f534a, `${id}: chunk 0 not JSON`);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8")) as {
      buffers: { byteLength: number; uri?: string }[];
      bufferViews: { byteOffset?: number; byteLength: number }[];
      images?: { uri?: string; bufferView?: number; mimeType?: string }[];
    };

    // Chunk 1: BIN
    const binStart = 20 + jsonLen;
    const binLen = buf.readUInt32LE(binStart);
    assert.equal(buf.readUInt32LE(binStart + 4), 0x004e4942, `${id}: chunk 1 not BIN`);
    assert.equal(binStart + 8 + binLen, buf.length, `${id}: total length mismatch`);
    assert.equal(gltf.buffers.length, 1);
    assert.equal(gltf.buffers[0].uri, undefined, `${id}: buffer must not have external uri`);
    assert.equal(gltf.buffers[0].byteLength, binLen);

    for (const img of gltf.images ?? []) {
      assert.equal(img.uri, undefined, `${id}: image must be embedded, not external uri`);
      assert.equal(typeof img.bufferView, "number", `${id}: image missing bufferView`);
      const bv = gltf.bufferViews[img.bufferView!];
      assert.ok(bv && (bv.byteOffset ?? 0) + bv.byteLength <= binLen, `${id}: image bufferView out of bounds`);
    }
  }
  assert.ok(totalBytes < 8 * 1024 * 1024, `total GLB payload should stay compact (<8 MB), got ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
});
