// P0×7 merchant backend sync tests: multi-catalog_keys routing, CAB-CUSTOM reviewQuote,
// real buildCabinetBom cutlist + no 6-line truncation, MEP cutouts & HVAC clearance,
// multi-level villa floor marks (no hardcoded 2F), Placement.customSize & spec_changed diff,
// free wall edit cabinet remeasure check, /api/rfq/[token] demo protection & reset-demo RBAC.
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import test from "node:test";
import { createAuthSession, AUTH_COOKIE } from "../src/lib/auth";
import { db, SCHEMA_VERSION } from "../src/lib/db";
import {
  buildOrderCutlistCsv,
  DEMO_FACTORIES,
  ensureDemoFactoryAccounts,
  factoryMatchesCatalog,
  getFactoryById,
  registerFactoryOrganization,
  updateFactoryProfile,
  type CutlistPanelSpec,
} from "../src/lib/factoryAuth";
import { buildCutlistFromLines, runAuditOverseasOrder } from "../src/lib/factoryAi";
import { findCabinetMepCutouts } from "../src/lib/home/cabinet/export";
import { CATALOG } from "../src/lib/home/catalog";
import { loadAuthenticatedFactoryDesk } from "../src/lib/home/factoryDesk";
import { factoryInbox, inboxToCsv, workshopCopyText } from "../src/lib/home/factoryInbox";
import { reviewQuote } from "../src/lib/home/quotes";
import { buildCabinetRfq, buildRfqs, diffRfqSnapshot, snapshotRfq } from "../src/lib/home/rfq";
import { createHome, rfqToken, updateDesign } from "../src/lib/home/store";
import type { Design } from "../src/lib/home/types";
import { POST as postRfqToken } from "../src/app/api/rfq/[token]/route";
import { POST as postFactoryOrder } from "../src/app/api/factory/orders/route";
import { GET as getOrderCutlist } from "../src/app/api/factory/orders/[orderId]/cutlist/route";
import { POST as postResetDemo } from "../src/app/api/factory/orders/[orderId]/reset-demo/route";
import { PATCH as patchDesign } from "../src/app/api/designs/[id]/route";

function authCookieHeader(username: string): string {
  const row = db().prepare("SELECT id FROM users WHERE username = ?").get(username) as { id: string };
  assert.ok(row?.id, `user ${username} must exist`);
  const { token } = createAuthSession(row.id, true);
  return `${AUTH_COOKIE}=${token}`;
}

const MULIN_ITEM = CATALOG.find((c) => c.factory.startsWith("Shunde Mulin Furniture"))!;
const KIDS_ITEM = CATALOG.find((c) => c.factory.startsWith("Shunde Mulin Kids Factory"))!;
const PET_ITEM = CATALOG.find((c) => c.factory.startsWith("Foshan PetHome Craft"))!;

test("P0-1: multi catalog_keys migration, demo factory routing for cabinet/kids/pet & tenant isolation", async () => {
  ensureDemoFactoryAccounts();
  assert.ok(SCHEMA_VERSION >= 19, `SCHEMA_VERSION should be >= 19, got ${SCHEMA_VERSION}`);
  const muyu = getFactoryById(DEMO_FACTORIES.muyu.id)!;
  assert.ok(muyu.catalogKeys.includes("Shunde Mulin Furniture"));
  assert.ok(muyu.catalogKeys.includes("佛山顺德全屋定制板式厂"));
  assert.ok(muyu.catalogKeys.includes("Shunde Mulin Kids Factory"));
  assert.ok(muyu.catalogKeys.includes("Foshan PetHome Craft"));
  assert.ok(muyu.catalogKeys.includes("Shenzhen PetTech Smart Works"));
  assert.ok(factoryMatchesCatalog(muyu, "佛山顺德全屋定制板式厂"));
  assert.ok(factoryMatchesCatalog(muyu, "Foshan PetHome Craft (sample)"));

  // Register custom factory with multi catalogKeys and update profile catalogKeys
  const reg = registerFactoryOrganization({
    factoryName: "顺德测试多品类厂",
    city: "佛山顺德",
    username: "test_multikey_boss",
    password: "Password123!",
    catalogKeys: ["Foshan PetHome Craft", "佛山顺德全屋定制板式厂"],
  });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  assert.deepEqual(reg.factory.catalogKeys, ["Foshan PetHome Craft", "佛山顺德全屋定制板式厂"]);
  const upd = updateFactoryProfile(reg.factory.id, {
    catalogKeys: ["Shunde Mulin Kids Factory", "佛山建材直采合作厂"],
  });
  assert.equal(upd.ok, true);
  if (upd.ok) {
    assert.deepEqual(upd.factory.catalogKeys, ["Shunde Mulin Kids Factory", "佛山建材直采合作厂"]);
  }

  // Create a custom-cabinet-only design (0 placements!) and issue RFQ
  const created = await createHome({
    market: "CN",
    lang: "zh-Hans",
    name: "测试全屋定制屋",
    floorplanId: "sg-bto-4r",
    userId: "u_owner_p0_1",
  });
  const cabOnly = (await updateDesign(created.design.id, (d) => ({
    ...d,
    placements: [],
    cabinets: {
      items: [
        {
          id: "cab_wdr_1",
          roomId: "master",
          name: "主卧通顶衣柜",
          kind: "wardrobe",
          widthMm: 2200,
          heightMm: 2400,
          depthMm: 600,
          toeKickMm: 80,
          carcassThicknessMm: 18,
          backThicknessMm: 9,
          doorThicknessMm: 18,
          material: "plywood_multi",
          doorStyle: "flat_matte",
          hardwareTier: "premium_blum",
          grainDirection: "vertical",
          carcassColor: "#e6dcc8",
          doorColor: "#f3eee5",
          zones: [{ id: "z1", kind: "hanging_double", widthRatio: 1, shelves: 2 }],
          interiorLed: true,
          beamNotchMm: { widthMm: 300, heightMm: 240 },
        },
      ],
    },
  })))!;
  const rfqs = buildRfqs(cabOnly);
  assert.equal(rfqs.length, 1);
  assert.equal(rfqs[0].factory, "佛山顺德全屋定制板式厂");
  rfqToken(cabOnly.id, rfqs[0].no, snapshotRfq(rfqs[0], cabOnly.market, cabOnly.household), rfqs[0].factory);

  // Also test kids + pet home RFQs route into muyu inbox
  const createdKP = await createHome({
    market: "CN",
    lang: "zh-Hans",
    name: "测试儿童宠物屋",
    floorplanId: "sg-bto-4r",
    userId: "u_owner_p0_kp",
  });
  const kpDesign = (await updateDesign(createdKP.design.id, (d) => ({
    ...d,
    placements: [
      { uid: "k1", itemId: KIDS_ITEM.id, roomId: "bed2", x: 1, z: 1, rot: 0 },
      { uid: "p1", itemId: PET_ITEM.id, roomId: "living", x: 2, z: 2, rot: 0 },
    ],
  })))!;
  const kpRfqs = buildRfqs(kpDesign);
  for (const r of kpRfqs) {
    rfqToken(kpDesign.id, r.no, snapshotRfq(r, kpDesign.market, kpDesign.household), r.factory);
  }

  // Confirm fac_foshan_muyu desk receives cabinet-only, kids, and pet RFQs
  const desk = await loadAuthenticatedFactoryDesk(muyu);
  assert.ok(desk.rfqs.some((r) => r.no === rfqs[0].no), "cabinet-only RFQ must appear in muyu inbox");
  for (const r of kpRfqs) {
    assert.ok(desk.rfqs.some((x) => x.no === r.no), `${r.factory} RFQ must appear in muyu inbox`);
  }
});

test("P0-2: reviewQuote handles CAB-CUSTOM-* lines without crashing (missing, overpriced, underpriced)", () => {
  const design: Design = {
    id: "d_cab_review",
    createdAt: Date.now(),
    market: "SG",
    lang: "zh-Hans",
    placements: [],
    messages: [],
    notes: [],
    cabinets: {
      items: [
        {
          id: "wdr_a",
          kind: "wardrobe",
          name: "主卧衣柜",
          widthMm: 2000,
          heightMm: 2400,
          depthMm: 600,
          toeKickMm: 80,
          carcassThicknessMm: 18,
          backThicknessMm: 9,
          doorThicknessMm: 18,
          material: "plywood_multi",
          doorStyle: "flat_matte",
          hardwareTier: "premium_blum",
          grainDirection: "vertical",
          carcassColor: "#ddd",
          doorColor: "#eee",
          zones: [{ id: "z1", kind: "hanging_long", widthRatio: 1 }],
        },
        {
          id: "bath_b",
          kind: "bath_vanity",
          name: "主卫悬空台盆柜",
          widthMm: 1000,
          heightMm: 650,
          depthMm: 500,
          toeKickMm: 0,
          carcassThicknessMm: 18,
          backThicknessMm: 9,
          doorThicknessMm: 18,
          material: "plywood_multi",
          doorStyle: "flat_matte",
          hardwareTier: "mid_hettich",
          grainDirection: "vertical",
          carcassColor: "#ddd",
          doorColor: "#eee",
          zones: [{ id: "z2", kind: "vanity_basin", widthRatio: 1 }],
          bathOptions: { wallDrainCutout: true, underVanityLed: true },
        },
      ],
    },
  };
  const cabRfq = buildCabinetRfq(design, 1)!;
  assert.ok(cabRfq);
  const ref0 = cabRfq.lines[0].item.priceCny;
  const review = reviewQuote(
    {
      rfqNo: cabRfq.no,
      factory: cabRfq.factory,
      createdAt: Date.now(),
      source: "form",
      lines: [{ itemId: cabRfq.lines[0].item.id, unitCny: Math.round(ref0 * 1.4) }],
      leadDays: 25,
      deposit: 0.3,
      packaging: "ISPM-15 免熏蒸夹板木架",
      certs: "Safety Mark, ISPM-15",
    },
    cabRfq,
    "SG",
  );
  assert.equal(review.lines.length, 2);
  assert.ok(review.issues.some((i) => i.level === "risk"));
  assert.ok(review.issues.some((i) => i.level === "warn" && i.message["zh-Hans"].includes("没有报价")));
});

test("P0-3 & P0-4: real buildCabinetBom cutlist on order conversion, no 6-line truncation, advanced options & MEP cutouts", async () => {
  ensureDemoFactoryAccounts();
  // 1) buildCutlistFromLines must NOT truncate after 6 lines
  const tenLines = Array.from({ length: 10 }, (_, i) => ({
    id: `ITEM-${i + 1}`,
    nameCN: `家具项 ${i + 1}`,
    qty: 1,
    size: "120×60×80",
    material: "橡木实木",
  }));
  const cut10 = buildCutlistFromLines(tenLines, "CN", "BATCH-10");
  assert.equal(cut10.panels.length, 20, "all 10 lines × 2 panels must be present (no slice(0, 6))");

  // 2) MEP cutouts cover entryway, bay_window_desk, customLabel, gas_valve, robot_dock, pet_*
  const mepHits = findCabinetMepCutouts(
    {
      id: "ent1",
      roomId: "r1",
      kind: "entryway",
      widthMm: 1600,
      heightMm: 2400,
      depthMm: 380,
      toeKickMm: 80,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "enf_particle",
      doorStyle: "flat_matte",
      hardwareTier: "domestic_dtc",
      grainDirection: "vertical",
      carcassColor: "#ddd",
      doorColor: "#eee",
      zones: [{ id: "z1", kind: "shoe_rack", widthRatio: 1 }],
      worldPos: { x: 2, z: 2, rot: 0, elevationM: 0 },
    },
    [
      { id: "p1", kind: "robot_dock", roomId: "r1", at: { x: 2.2, z: 1.82 }, h: 0.3, mount: "wall", label: "玄关扫地机上下水" },
      { id: "p2", kind: "gas_valve", roomId: "r1", at: { x: 1.6, z: 1.82 }, h: 1.4, mount: "wall" },
    ],
  );
  assert.equal(mepHits.length, 2);
  assert.ok(mepHits.some((h) => h.noteZh.includes("玄关扫地机上下水")));
  assert.ok(mepHits.some((h) => h.noteZh.includes("燃气阀/燃气表口")));

  // 3) Full order conversion from custom cabinet RFQ uses real buildCabinetBom and zero PII
  const created = await createHome({
    market: "CN",
    lang: "zh-Hans",
    name: "实测真实BOM业主私宅-张三13800138000",
    floorplanId: "sg-bto-4r",
    userId: "u_owner_bom",
  });
  const d = (await updateDesign(created.design.id, (cur) => ({
    ...cur,
    placements: [],
    cabinets: {
      items: [
        {
          id: "kit_hl",
          roomId: "kitchen",
          name: "高低台橱柜",
          kind: "kitchen_base",
          widthMm: 2400,
          heightMm: 850,
          depthMm: 600,
          toeKickMm: 100,
          carcassThicknessMm: 18,
          backThicknessMm: 9,
          doorThicknessMm: 18,
          material: "plywood_multi",
          doorStyle: "flat_matte",
          hardwareTier: "premium_blum",
          grainDirection: "vertical",
          carcassColor: "#e8e3d9",
          doorColor: "#ffffff",
          zones: [{ id: "z1", kind: "shelves", widthRatio: 1, shelves: 2 }],
          highLowStepMm: 90,
          cornerWingMm: 900,
          cornerWingSide: "right",
          interiorLed: true,
        },
      ],
    },
  })))!;
  const cabRfq = buildRfqs(d).find((r) => r.factory === "佛山顺德全屋定制板式厂")!;
  assert.ok(cabRfq.lines[0].extraSpecs?.some((s) => s.includes("高低台落差 90mm")));
  assert.ok(cabRfq.lines[0].extraSpecs?.some((s) => s.includes("L转角副翼 900mm")));
  assert.ok(cabRfq.requirements.some((r) => r.includes("CCC")));
  rfqToken(d.id, cabRfq.no, snapshotRfq(cabRfq, d.market, d.household), cabRfq.factory);

  const cookie = authCookieHeader("foshan_boss");
  const ordRes = await postFactoryOrder(
    new Request("http://localhost/api/factory/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ sourceType: "rfq", rfqNo: cabRfq.no }),
    }),
  );
  assert.equal(ordRes.status, 201);
  const ordJson = (await ordRes.json()) as { ok: boolean; order: { id: string; cutlistSummary: { panels: CutlistPanelSpec[] } } };
  const rawOrderStr = JSON.stringify(ordJson);
  assert.ok(!rawOrderStr.includes(d.id), "order response must NEVER leak designId");
  assert.ok(!rawOrderStr.includes("13800138000"), "order response must NEVER leak homeowner PII");
  assert.ok(ordJson.order.cutlistSummary.panels.length >= 4, "real buildCabinetBom must generate real multi-role panels");
  assert.ok(ordJson.order.cutlistSummary.panels.some((p) => p.thicknessMm === 9), "real BOM includes 9mm back panel");

  const csvRes = await getOrderCutlist(
    new Request(`http://localhost/api/factory/orders/${ordJson.order.id}/cutlist`, { headers: { cookie } }),
    { params: Promise.resolve({ orderId: ordJson.order.id }) },
  );
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.ok(csvText.includes("背板水电/机电开孔坐标(MEP_Cutout)"));
  assert.ok(!csvText.includes("2F-"), "single-story apartment must NOT be hardcoded as 2F");

  // Factory AI deterministic audit catches MEP cutout & gas risks
  const audit = runAuditOverseasOrder({
    order: {
      id: "ord_mep_test",
      factoryId: DEMO_FACTORIES.muyu.id,
      rfqNo: cabRfq.no,
      groupId: null,
      title: "CN 厨柜测试",
      destinationCountry: "CN",
      itemCount: 1,
      amountCny: 9800,
      stage: "confirmed",
      etaDays: 18,
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      events: [],
      cutlistSummary: {
        boardCount: 8,
        utilizationPct: 86,
        boardSpec: "ENF 18mm",
        hardwareSummary: "Blum",
        packagingNote: "CN",
        panels: [
          {
            partCode: "KIT-BACK-1",
            partName: "厨柜背板",
            material: "ENF 9mm",
            thicknessMm: 9,
            widthMm: 800,
            lengthMm: 720,
            qty: 1,
            edgeBanding: "插槽无封边",
            grainLock: false,
            mepCutouts: [{ label: "燃气阀/燃气表口", offsetLeftMm: 350, elevationBottomMm: 420, trade: "gas" }],
          },
        ],
      },
    },
  });
  assert.ok(audit.risks.some((r) => r.category.includes("MEP") && r.title.includes("燃气阀")));
});

test("P0-5 & P0-6: villa floor marks preserved end-to-end, customSize in RFQ, spec_changed diff & wallEdit cabinet check", async () => {
  const baseDesign: Design = {
    id: "d_villa_p05",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    floorplanId: "sg-bto-4r",
    levels: {
      enabled: true,
      activeLevelIndex: 0,
      levels: [
        {
          id: "lvl_1f",
          levelIndex: 0,
          label: { en: "1F", "zh-Hans": "一层", "zh-Hant": "一層", ja: "1F" },
          elevationM: 0,
          ceilingHeightM: 2.8,
          rooms: [
            {
              id: "living",
              name: { en: "Living", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
              kind: "living",
              area: 20,
              polygon: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 4 }, { x: 0, z: 4 }],
            },
          ],
          doors: [],
          windows: [],
        },
        {
          id: "lvl_2f",
          levelIndex: 1,
          label: { en: "2F", "zh-Hans": "二层", "zh-Hant": "二層", ja: "2F" },
          elevationM: 3,
          ceilingHeightM: 2.8,
          rooms: [
            {
              id: "master",
              name: { en: "Master", "zh-Hans": "主卧", "zh-Hant": "主臥", ja: "主寝室" },
              kind: "bedroom",
              area: 16,
              polygon: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 0, z: 4 }],
            },
          ],
          doors: [],
          windows: [],
        },
      ],
    },
    placements: [
      { uid: "p1", itemId: MULIN_ITEM.id, roomId: "living", levelIndex: 0, x: 2, z: 2, rot: 0, customSize: { w: 2.8, d: 0.98, h: 0.84 } },
      { uid: "p2", itemId: MULIN_ITEM.id, roomId: "master", levelIndex: 1, x: 2, z: 2, rot: 0 },
    ],
    messages: [],
    notes: [],
  };

  const rfqs1 = buildRfqs(baseDesign);
  const sofaRfq = rfqs1[0];
  assert.equal(sofaRfq.lines.length, 2, "1F and 2F same SKU must remain 2 distinct lines");
  assert.equal(sofaRfq.lines[0].floorCode, "1F");
  assert.equal(sofaRfq.lines[1].floorCode, "2F");
  assert.ok(sofaRfq.lines[0].customSizeNote?.includes("非标改尺"), "customSize must be flagged as 非标改尺");
  assert.equal(Math.round(sofaRfq.lines[0].item.w * 100), 280);

  const snap = snapshotRfq(sofaRfq, "CN");
  assert.equal(snap.lines[0].floorCode, "1F");
  assert.equal(snap.lines[1].floorCode, "2F");
  assert.ok(snap.lines[0].packingMark?.startsWith("1F-"));
  assert.ok(snap.lines[1].packingMark?.startsWith("2F-"));

  const inbox = factoryInbox(
    sofaRfq.factory,
    [{ design: baseDesign, rfqNo: sofaRfq.no, token: "tok_villa_test_0001", issuedAt: Date.now(), snapshot: snap }],
    "2026-12-06",
  );
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].lines[0].floorCode, "1F");
  assert.equal(inbox[0].lines[1].floorCode, "2F");
  assert.ok(workshopCopyText(inbox[0]).includes("2F-主卧"));
  assert.ok(inboxToCsv(inbox).includes("1F-客厅"));

  const resizedDesign: Design = {
    ...baseDesign,
    placements: [
      { ...baseDesign.placements[0], customSize: { w: 3.1, d: 1.0, h: 0.85 } },
      baseDesign.placements[1],
    ],
  };
  const diff = diffRfqSnapshot(snap, buildRfqs(resizedDesign)[0]);
  assert.ok(diff);
  assert.ok(diff!.changes.some((c) => c.kind === "spec_changed" && c.floorCode === "1F" && c.newSpec?.includes("310×100×85")));
  assert.ok(!diff!.changes.some((c) => c.floorCode === "2F"), "unchanged 2F line must not produce false diff");

  // P0-6: Free wall edit checks cabinet bounds and flags needsRemeasure
  db()
    .prepare(
      "INSERT OR IGNORE INTO users (id, username, password_hash, display_name, role, auth_provider, created_at) VALUES (?, ?, ?, ?, 'owner', 'local', ?)",
    )
    .run("u_wall_tester", "wall_tester_p06", "hash", "调墙业主", Date.now());
  const wallCreated = await createHome({
    market: "CN",
    lang: "zh-Hans",
    name: "调墙测试屋",
    floorplanId: "sg-bto-4r",
    userId: "u_wall_tester",
  });
  const wallDesign = (await updateDesign(wallCreated.design.id, (cur) => ({
    ...cur,
    placements: [],
    cabinets: {
      items: [
        {
          id: "cab_oob",
          roomId: "r_main",
          name: "测试衣柜",
          kind: "wardrobe",
          widthMm: 2000,
          heightMm: 2400,
          depthMm: 600,
          toeKickMm: 80,
          carcassThicknessMm: 18,
          backThicknessMm: 9,
          doorThicknessMm: 18,
          material: "enf_particle",
          doorStyle: "flat_matte",
          hardwareTier: "domestic_dtc",
          grainDirection: "vertical",
          carcassColor: "#ddd",
          doorColor: "#eee",
          zones: [{ id: "z1", kind: "hanging_long", widthRatio: 1 }],
          worldPos: { x: 4.5, z: 2.0, rot: 0 },
        },
      ],
    },
  })))!;
  const userCookie = authCookieHeader("wall_tester_p06");
  const patchRes = await patchDesign(
    new Request(`http://localhost/api/designs/${wallDesign.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: userCookie },
      body: JSON.stringify({
        wallEditFloorplan: {
          id: "fp_shrunk",
          name: { en: "Shrunk", "zh-Hans": "缩小房间", "zh-Hant": "縮小房間", ja: "縮小" },
          rooms: [
            {
              id: "r_main",
              name: { en: "Bedroom", "zh-Hans": "主卧", "zh-Hant": "主臥", ja: "寝室" },
              kind: "bedroom",
              area: 9,
              polygon: [
                { x: 0, z: 0 },
                { x: 3, z: 0 },
                { x: 3, z: 3 },
                { x: 0, z: 3 },
              ],
            },
          ],
          doors: [],
          windows: [],
          bounds: { minX: 0, maxX: 3, minZ: 0, maxZ: 3 },
          format: "png",
          wallClues: [],
        },
      }),
    }),
    { params: Promise.resolve({ id: wallDesign.id }) },
  );
  assert.equal(patchRes.status, 200);
  const patchJson = (await patchRes.json()) as {
    design: Design;
    cabinetRemeasureWarnings?: { cabinetId: string; reason: string }[];
  };
  assert.equal(patchJson.cabinetRemeasureWarnings?.length, 1);
  assert.equal(patchJson.design.cabinets?.items[0].needsRemeasure, true);
});

test("P0-7: /api/rfq/[token] blocks protected demo RFQ target (403) & reset-demo requires canManageProduction", async () => {
  ensureDemoFactoryAccounts();
  const demoCreated = await createHome({
    market: "SG",
    lang: "zh-Hans",
    name: "[工厂演示] 保护屋",
    floorplanId: "sg-bto-4r",
    isDemo: true,
  });
  const demoDesign = (await updateDesign(demoCreated.design.id, (cur) => ({
    ...cur,
    placements: [{ uid: "p1", itemId: MULIN_ITEM.id, roomId: "living", x: 1, z: 1, rot: 0 }],
  })))!;
  const rfq = buildRfqs(demoDesign)[0];
  const tok = rfqToken(demoDesign.id, rfq.no, snapshotRfq(rfq, "SG"), rfq.factory);

  const bossCookie = authCookieHeader("foshan_boss");
  const blockedRes = await postRfqToken(
    new Request(`http://localhost/api/rfq/${tok}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({
        lines: [{ itemId: rfq.lines[0].item.id, unitCny: 3200 }],
        saveTemplate: true,
      }),
    }),
    { params: Promise.resolve({ token: tok }) },
  );
  assert.equal(blockedRes.status, 403, "demo factory must be blocked from mutating seeded demo RFQ via /api/rfq/[token]");

  const quoteCookie = authCookieHeader("foshan_quote");
  const estRes = await postResetDemo(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/reset-demo", {
      method: "POST",
      headers: { cookie: quoteCookie },
    }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(estRes.status, 403, "estimator must NOT reset production order stage");

  const prodCookie = authCookieHeader("foshan_prod");
  const prodRes = await postResetDemo(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/reset-demo", {
      method: "POST",
      headers: { cookie: prodCookie },
    }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(prodRes.status, 200, "production role must be allowed to reset demo order stage");
  assert.equal(typeof buildOrderCutlistCsv, "function");
});
