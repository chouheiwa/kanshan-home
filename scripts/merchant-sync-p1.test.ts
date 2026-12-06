// P1-1 ~ P1-5 merchant backend sync tests:
// - P1-1: Construction Command Center <-> 6-stage MES sync, workshop QC photo upload/serving (with cross-factory isolation),
//         Gantt install date tag in inbox, one-click quote adoption -> ledger.expenses
// - P1-2: Pet-friendly home (#165) & overseas kids cabinet full-chain sync (embedded Ø220mm cat hole, PET-CAT-TREE anti-tip)
// - P1-3: Eco & air health (#161) structured ecoGrade/ecoReportNo declaration, factory certifications, airQuality/wholeHomeSafety RFQ clauses
// - P1-4: CN domestic dual-mode parity (reviewQuote skips ISPM-15, groupRfqs CN compound & custom cabinets)
// - P1-5: Factory AI copilot craftContext upgrade (MEP/pet/eco/schedule clash/exactSheetCount/real floor loading)
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-p1-uploads-"));
process.env.KANSHAN_UPLOADS_DIR = tmpUploads;

import { AUTH_COOKIE, createAuthSession } from "../src/lib/auth";
import { db, SCHEMA_VERSION } from "../src/lib/db";
import {
  advanceFactoryOrderStage,
  DEMO_FACTORIES,
  ensureDemoFactoryAccounts,
  getFactoryById,
  updateFactoryProfile,
  registerFactoryOrganization,
} from "../src/lib/factoryAuth";
import {
  runAuditOverseasOrder,
  runCalculateTieredQuote,
  runOptimizeBatchNesting,
} from "../src/lib/factoryAi";
import { CATALOG } from "../src/lib/home/catalog";
import { loadAuthenticatedFactoryDesk } from "../src/lib/home/factoryDesk";
import { factoryInbox } from "../src/lib/home/factoryInbox";
import { groupRfqs } from "../src/lib/home/groupOrder";
import { reviewQuote, validateQuote } from "../src/lib/home/quotes";
import { buildCabinetRfq, buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import { createHome, loadDesign, rfqToken, updateDesign } from "../src/lib/home/store";
import type { Design } from "../src/lib/home/types";
import { POST as postFactoryOrder } from "../src/app/api/factory/orders/route";
import { POST as postOrderPhoto } from "../src/app/api/factory/orders/[orderId]/photo/route";
import { GET as getOrderPhoto } from "../src/app/api/factory/orders/[orderId]/photo/[photoId]/route";
import { POST as postOrderStage } from "../src/app/api/factory/orders/[orderId]/stage/route";
import { GET as getFactoryProgress } from "../src/app/api/designs/[id]/factory-progress/route";
import { PATCH as patchDesignQuotes } from "../src/app/api/designs/[id]/quotes/route";

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
  "base64",
);

function authCookieHeader(username: string): string {
  const row = db().prepare("SELECT id FROM users WHERE username = ?").get(username) as { id: string };
  assert.ok(row?.id, `user ${username} must exist`);
  const { token } = createAuthSession(row.id, true);
  return `${AUTH_COOKIE}=${token}`;
}

test("P1-1: MES stage syncs d.construction.materials, uploads/serves QC photo with isolation, Gantt tag & ledger deposit", async () => {
  ensureDemoFactoryAccounts();
  assert.ok(SCHEMA_VERSION >= 20, `SCHEMA_VERSION should be >= 20, got ${SCHEMA_VERSION}`);

  // Create owner user & design with construction schedule + materials
  db()
    .prepare(
      "INSERT OR IGNORE INTO users (id, username, password_hash, display_name, role, auth_provider, created_at) VALUES (?, ?, ?, ?, 'owner', 'local', ?)",
    )
    .run("u_p1_owner", "p1_owner_user", "hash", "P1业主", Date.now());
  const ownerCookie = authCookieHeader("p1_owner_user");
  const bossCookie = authCookieHeader("foshan_boss");
  const factoryBCookie = authCookieHeader("foshan_b_boss");
  const quoteCookie = authCookieHeader("foshan_quote");

  const { design } = await createHome({
    market: "CN",
    lang: "zh-Hans",
    name: "P1施工联动屋",
    floorplanId: "sg-bto-4r",
    userId: "u_p1_owner",
  });
  const d1 = (await updateDesign(design.id, (d) => ({
    ...d,
    placements: [],
    cabinets: {
      items: [
        {
          id: "cab_sync_1",
          roomId: "master",
          name: "主卧衣柜",
          kind: "wardrobe",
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
          carcassColor: "#eee",
          doorColor: "#fff",
          zones: [{ id: "z1", kind: "hanging_long", widthRatio: 1 }],
        },
      ],
    },
    construction: {
      schedule: {
        startDate: "2026-12-10",
        stages: {
          carpentry_cabinet_measure: { status: "passed" },
        },
      },
      materials: {
        items: [
          {
            id: "mat_cab_01",
            category: "cabinets",
            name: "全屋定制衣柜",
            linkedStageId: "install_grout",
            leadDaysBeforeStage: 25,
            status: "comparing",
            vendors: [],
          },
        ],
      },
    },
  })))!;

  const rfq = buildRfqs(d1)[0];
  rfqToken(d1.id, rfq.no, snapshotRfq(rfq, "CN"), rfq.factory);

  // Check inbox exposes desensitized Gantt remeasure & install date tag
  const muyu = getFactoryById(DEMO_FACTORIES.muyu.id)!;
  const desk = await loadAuthenticatedFactoryDesk(muyu, "2026-12-06");
  const inboxRfq = desk.rfqs.find((r) => r.no === rfq.no);
  assert.ok(inboxRfq);
  assert.ok(inboxRfq!.tags.some((t) => t.includes("木工已复尺") && t.includes("预计进场")));
  assert.ok(inboxRfq!.craftContext?.targetInstallDate);
  assert.equal(inboxRfq!.craftContext?.carpentryMeasured, true);

  // Convert RFQ to production order
  const ordRes = await postFactoryOrder(
    new Request("http://localhost/api/factory/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ sourceType: "rfq", rfqNo: rfq.no }),
    }),
  );
  assert.equal(ordRes.status, 201);
  const { order } = (await ordRes.json()) as { order: { id: string } };

  // Upload QC photo: estimator gets 403, Factory B gets 404, Factory A owner gets 201
  const dataUrl = `data:image/png;base64,${TINY_PNG.toString("base64")}`;
  const estPhotoRes = await postOrderPhoto(
    new Request(`http://localhost/api/factory/orders/${order.id}/photo`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: quoteCookie },
      body: JSON.stringify({ dataUrl }),
    }),
    { params: Promise.resolve({ orderId: order.id }) },
  );
  assert.equal(estPhotoRes.status, 403);

  const facBPhotoRes = await postOrderPhoto(
    new Request(`http://localhost/api/factory/orders/${order.id}/photo`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: factoryBCookie },
      body: JSON.stringify({ dataUrl }),
    }),
    { params: Promise.resolve({ orderId: order.id }) },
  );
  assert.equal(facBPhotoRes.status, 404);

  const okPhotoRes = await postOrderPhoto(
    new Request(`http://localhost/api/factory/orders/${order.id}/photo`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ dataUrl }),
    }),
    { params: Promise.resolve({ orderId: order.id }) },
  );
  assert.equal(okPhotoRes.status, 201);
  const { photoId, photoUrl } = (await okPhotoRes.json()) as { photoId: string; photoUrl: string };
  assert.ok(photoUrl.includes(`/api/factory/orders/${order.id}/photo/${photoId}`));

  // Advance stage to packed with photoUrl -> syncs d.construction.materials to awaiting_delivery & exposes photoUrl to C-end
  const stageRes = await postOrderStage(
    new Request(`http://localhost/api/factory/orders/${order.id}/stage`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ stage: "packed", note: "防撞护角打包完成，附车间实拍", photoUrl }),
    }),
    { params: Promise.resolve({ orderId: order.id }) },
  );
  assert.equal(stageRes.status, 200);

  const refreshedDesign = (await loadDesign(d1.id))!;
  assert.equal(refreshedDesign.construction?.materials?.items[0].status, "awaiting_delivery");
  assert.ok(refreshedDesign.construction?.materials?.items[0].note?.includes("专线发运"));

  // C-end factory-progress endpoint returns photoUrl, and owner can GET the photo while Factory B gets 403
  const progRes = await getFactoryProgress(
    new Request(`http://localhost/api/designs/${d1.id}/factory-progress`, { headers: { cookie: ownerCookie } }),
    { params: Promise.resolve({ id: d1.id }) },
  );
  assert.equal(progRes.status, 200);
  const progJson = (await progRes.json()) as { orders: { events: { photoUrl?: string }[] }[] };
  assert.equal(progJson.orders[0].events[0].photoUrl, photoUrl);

  const ownerImgRes = await getOrderPhoto(
    new Request(`http://localhost${photoUrl}`, { headers: { cookie: ownerCookie } }),
    { params: Promise.resolve({ orderId: order.id, photoId }) },
  );
  assert.equal(ownerImgRes.status, 200);
  assert.equal(ownerImgRes.headers.get("content-type"), "image/png");

  const facBImgRes = await getOrderPhoto(
    new Request(`http://localhost${photoUrl}`, { headers: { cookie: factoryBCookie } }),
    { params: Promise.resolve({ orderId: order.id, photoId }) },
  );
  assert.equal(facBImgRes.status, 403);

  // Adopt quote with recordToLedger: true -> appends 30% deposit to d.construction.ledger.expenses
  await updateDesign(d1.id, (cur) => ({
    ...cur,
    quotes: [
      {
        rfqNo: rfq.no,
        factory: rfq.factory,
        createdAt: Date.now(),
        source: "form",
        lines: [{ itemId: rfq.lines[0].item.id, unitCny: 10000 }],
        deposit: 0.3,
      },
    ],
  }));
  const adoptRes = await patchDesignQuotes(
    new Request(`http://localhost/api/designs/${d1.id}/quotes`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: ownerCookie },
      body: JSON.stringify({ rfqNo: rfq.no, accepted: true, recordToLedger: true, ledgerPaymentKind: "deposit" }),
    }),
    { params: Promise.resolve({ id: d1.id }) },
  );
  assert.equal(adoptRes.status, 200);
  const adoptJson = (await adoptRes.json()) as { design: Design; ledgerEntry?: { amountLocal: number; category: string } };
  assert.equal(adoptJson.ledgerEntry?.category, "custom_cabinets");
  assert.equal(adoptJson.ledgerEntry?.amountLocal, 3000);
  assert.equal(adoptJson.design.construction?.ledger?.expenses.length, 1);
  assert.equal(typeof advanceFactoryOrderStage, "function");
});

test("P1-2 & P1-3: pet-home embedded Ø220mm cat hole, overseas kids cabinet, ecoGrade/ecoReportNo & factory certs", () => {
  const catTree = CATALOG.find((c) => c.id === "PET-CAT-TREE")!;
  const petDesign: Design = {
    id: "d_pet_kids_eco",
    createdAt: Date.now(),
    market: "SG",
    lang: "zh-Hans",
    kidsRoom: { enabled: true, roomId: "bed2", stage: "primary", kidsTheme: "oat_wood", updatedAt: Date.now() },
    petHome: {
      enabled: true,
      petType: "both",
      petCount: 2,
      hasKids: true,
      litterBox: { enabled: true, powered: true, location: "cabinet_embedded" },
      waterFountain: { enabled: true, powered: true },
      autoFeeder: { enabled: false, powered: false },
      catTreeOrWallRun: true,
      petDryerOrPurifier: false,
      pawWashStation: false,
    },
    wholeHomeSafety: {
      ecoMaterialsChecked: ["enf_boards"],
    },
    airQuality: {
      records: [
        {
          id: "aq1",
          roomId: "bed2",
          date: "2026-12-01",
          method: "cma_lab",
          hchoMgM3: 0.072,
          tvocMgM3: 0.48,
          tempC: 24,
          humidityPct: 55,
          sealed12h: true,
        },
      ],
    },
    placements: [{ uid: "p_tree", itemId: catTree.id, roomId: "living", x: 1, z: 1, rot: 0 }],
    cabinets: {
      items: [
        {
          id: "cab_kid_1",
          roomId: "bed2",
          name: "儿童房学习衣柜",
          kind: "wardrobe",
          widthMm: 1600,
          heightMm: 2200,
          depthMm: 550,
          toeKickMm: 80,
          carcassThicknessMm: 18,
          backThicknessMm: 9,
          doorThicknessMm: 18,
          material: "plywood_multi",
          doorStyle: "flat_matte",
          hardwareTier: "premium_blum",
          grainDirection: "vertical",
          carcassColor: "#eee",
          doorColor: "#fff",
          zones: [{ id: "z1", kind: "hanging_long", widthRatio: 1 }],
        },
      ],
    },
    messages: [],
    notes: [],
  };

  // Overseas cabinet RFQ MUST include kidsCabReq, embedded Ø220mm cat hole, and strict low-VOC eco clauses
  const cabRfq = buildCabinetRfq(petDesign, 1)!;
  assert.ok(cabRfq.requirements.some((r) => r.includes("儿童房专属工艺")), "overseas cabinet RFQ must include kidsCabReq");
  assert.ok(cabRfq.requirements.some((r) => r.includes("Ø220mm")), "cabinet RFQ must inject Ø220mm cat hole");
  assert.ok(cabRfq.requirements.some((r) => r.includes("CMA/SGS")), "airQuality/wholeHomeSafety must tighten eco clause");

  // Furniture RFQ includes PET-CAT-TREE anti-tip & pet-friendly requirements, no stale E0/E1 text
  const furnRfqs = buildRfqs(petDesign);
  const petFurnRfq = furnRfqs.find((r) => r.lines.some((l) => l.item.id === "PET-CAT-TREE"))!;
  assert.ok(petFurnRfq.requirements.some((r) => r.includes("猫爬架") && r.includes("防倾倒")));
  assert.ok(!petFurnRfq.requirements.some((r) => r.includes("E0/E1")));

  // validateQuote + reviewQuote handle ecoGrade & ecoReportNo
  const q = validateQuote(
    {
      lines: [{ itemId: cabRfq.lines[0].item.id, unitCny: cabRfq.lines[0].target }],
      leadDays: 22,
      deposit: 30,
      packaging: "ISPM-15 免熏蒸夹板木架",
      certs: "ISPM-15",
      ecoGrade: "E0",
      ecoReportNo: "CMA-2026-001",
    },
    cabRfq,
    "form",
  );
  assert.equal(q.ecoGrade, "E0");
  assert.equal(q.ecoReportNo, "CMA-2026-001");
  const rev = reviewQuote(q, cabRfq, "SG");
  assert.ok(rev.issues.some((i) => i.level === "warn" && i.message["zh-Hans"].includes("低于本单要求")));

  // Factory certifications persist via register & updateFactoryProfile
  const reg = registerFactoryOrganization({
    factoryName: "顺德环保认证测试厂",
    username: "eco_cert_boss",
    password: "Password123!",
    certifications: ["ENF", "F☆☆☆☆", "R15 儿童圆角"],
  });
  assert.equal(reg.ok, true);
  if (reg.ok) {
    assert.deepEqual(reg.factory.certifications, ["ENF", "F☆☆☆☆", "R15 儿童圆角"]);
    const upd = updateFactoryProfile(reg.factory.id, { certifications: ["ENF", "CARB-P2", "防猫抓面料"] });
    assert.equal(upd.ok, true);
    if (upd.ok) assert.deepEqual(upd.factory.certifications, ["ENF", "CARB-P2", "防猫抓面料"]);
  }
});

test("P1-4 & P1-5: CN domestic reviewQuote skips ISPM-15, CN groupRfqs includes custom cabinets, AI tools consume craftContext", async () => {
  ensureDemoFactoryAccounts();
  const cnCabDesign: Design = {
    id: "d_cn_parity",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    placements: [],
    cabinets: {
      items: [
        {
          id: "cn_wdr_1",
          roomId: "master",
          name: "主卧衣柜",
          kind: "wardrobe",
          widthMm: 2400,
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
          carcassColor: "#eee",
          doorColor: "#fff",
          zones: [{ id: "z1", kind: "hanging_double", widthRatio: 1, shelves: 3 }],
        },
      ],
    },
    petHome: {
      enabled: true,
      petType: "cat",
      petCount: 1,
      hasKids: false,
      litterBox: { enabled: true, powered: false, location: "cabinet_embedded" },
      waterFountain: { enabled: false, powered: false },
      autoFeeder: { enabled: false, powered: false },
      catTreeOrWallRun: false,
      petDryerOrPurifier: false,
      pawWashStation: false,
    },
    construction: {
      schedule: {
        startDate: "2026-12-01",
        stages: { carpentry_cabinet_measure: { status: "in_progress" } },
      },
    },
    messages: [],
    notes: [],
  };

  // CN reviewQuote skips ISPM-15 even when packaging mentions 木框/木架
  const cnRfq = buildCabinetRfq(cnCabDesign, 1)!;
  const cnQuote = validateQuote(
    {
      lines: [{ itemId: cnRfq.lines[0].item.id, unitCny: cnRfq.lines[0].target }],
      taxMode: "vat13",
      leadDays: 20,
      deposit: 30,
      packaging: "五层防撞护角纸箱 + 玻璃门防撞木架，专线入户含上门安装，质保2年",
      ecoGrade: "ENF",
      ecoReportNo: "CMA-CN-2026-999",
    },
    cnRfq,
    "form",
  );
  const cnReview = reviewQuote(cnQuote, cnRfq, "CN");
  assert.ok(!cnReview.issues.some((i) => i.message["zh-Hans"].includes("ISPM-15")), "CN domestic review must NOT warn about ISPM-15");

  // groupRfqs supports CN domestic copy + custom cabinets
  const grpRfqs = groupRfqs(
    { id: "grp_cn_1", estateId: "est_cn", cutoff: "2026-12-30", createdAt: Date.now(), creatorHome: "h1" },
    [
      { homeId: "h1", design: cnCabDesign },
      { homeId: "h2", design: { ...cnCabDesign, id: "d_cn_parity_2" } },
    ],
    "CN",
    "深圳华润城润玺",
  );
  assert.equal(grpRfqs.length, 1);
  assert.equal(grpRfqs[0].factory, "佛山顺德全屋定制板式厂");
  assert.ok(grpRfqs[0].text.includes("同小区团购拼单"));
  assert.ok(grpRfqs[0].text.includes("无需出口熏蒸"));
  assert.equal(grpRfqs[0].lines[0].total, 2);

  // P1-5: Factory AI tools consume craftContext (exactSheetCount, mepCutoutCount, pet, floorSummary, schedule clash)
  const inbox = factoryInbox(
    "佛山顺德全屋定制板式厂",
    [{ design: cnCabDesign, rfqNo: cnRfq.no, token: "tok_ai_ctx_00001", issuedAt: Date.now() }],
    "2026-12-06",
  );
  assert.equal(inbox.length, 1);
  const targetRfq = {
    ...inbox[0],
    craftContext: {
      ...inbox[0].craftContext,
      mepCutoutCount: 3,
      hasGasCutout: true,
      hasHvacHatchConflict: true,
      floorSummary: ["B1", "1F", "2F"],
      targetInstallDate: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    },
  };

  const audit = runAuditOverseasOrder({ rfq: targetRfq });
  assert.ok(audit.risks.some((r) => r.category.includes("MEP") && r.title.includes("3 处")));
  assert.ok(audit.risks.some((r) => r.category.includes("宠物友好") && r.title.includes("Ø220mm")));
  assert.ok(audit.risks.some((r) => r.category.includes("施工进场排期冲突")));

  const quoteCalc = runCalculateTieredQuote({ rfq: targetRfq, targetMarginPct: 25 });
  assert.equal(quoteCalc.estimatedSheets, targetRfq.craftContext.exactSheetCount, "quoteCalc must use exactSheetCount from real BOM");
  assert.equal(quoteCalc.fulfillmentMode, "domestic_cn");
  assert.equal(quoteCalc.costBreakdown.exportCrateCny, 0);
  assert.ok((quoteCalc.costBreakdown.domesticPackAndLogisticsCny ?? 0) > 0);

  const muyu = getFactoryById(DEMO_FACTORIES.muyu.id)!;
  const desk = await loadAuthenticatedFactoryDesk(muyu);
  const nest = runOptimizeBatchNesting(desk, { focusRfq: targetRfq });
  assert.equal(nest.fulfillmentMode, "domestic_cn");
  assert.ok(
    nest.containerPlan.loadingSequence.some((s) => s.includes("B1 → 1F → 2F")),
    "loading sequence must use real floorSummary from craftContext",
  );

  // Clean up tmp upload dir
  fs.rmSync(tmpUploads, { recursive: true, force: true });
});
