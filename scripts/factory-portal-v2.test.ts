// 佛山合作工厂工作台 v2 + 看山工厂 AI 副驾全栈测试：
// 覆盖：
// 1. POST /api/factory/ai：未登录 401、普通业主 403、全部 4 个确定性工厂工具、严格跨厂租户隔离（foshan_b_boss 查 ord_muyu_sg_01 必返 403）、零业主 PII、三角色 RBAC 权限标记；
// 2. POST /api/factory/orders：报价单 / 同楼盘拼单一键转排产订单（owner / estimator 允许 201 + 审计日志 + CNC 板件，production 必返 403，重复转单 409）；
// 3. 1220×2440 CNC 套料排板算法（packCncSheets）：严格验证任意板件不超 2440×1220 大板边界且同板内两两零重叠。
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";
// 确保单元测试在离线确定性引擎模式下秒级稳定执行（不依赖外部网络 LLM）
delete process.env.LLM_API_KEY;
delete process.env.DEEPSEEK_API_KEY;

import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_FACTORY_PASS, ensureDemoFactoryAccounts, type CutlistPanelSpec } from "../src/lib/factoryAuth";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";
import {
  CNC_BOARD_LENGTH_MM,
  CNC_BOARD_WIDTH_MM,
  packCncSheets,
} from "../src/components/home/FactoryNestingViewer";

import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { POST as factoryAiPOST } from "../src/app/api/factory/ai/route";
import { POST as factoryOrdersPOST } from "../src/app/api/factory/orders/route";

const mkPlacement = (uid: string, itemId: string, roomId = "living") => ({
  uid,
  itemId,
  roomId,
  x: 0,
  z: 0,
  rot: 0,
});

async function signInCookie(username: string, password = DEMO_FACTORY_PASS): Promise<string> {
  const res = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    }),
  );
  assert.equal(res.status, 200, `login failed for ${username}`);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  assert.ok(cookie.startsWith("kanshan_auth="), "must set kanshan_auth cookie");
  return cookie;
}

test("POST /api/factory/ai: 401 unauth, 403 cross-tenant isolation, 4 deterministic tools, zero PII, RBAC flags", async () => {
  ensureDemoFactoryAccounts();

  // 1. 未登录返回 401
  const unauthRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool: "audit_overseas_order" }),
    }),
  );
  assert.equal(unauthRes.status, 401);

  // 2. 准备含极端敏感业主 PII 的测试方案 + 询价单 + 拼单（验证 AI 副驾绝不泄露）
  const piiPhone = "13888997766";
  const piiEmail = "secret_homeowner@example.com";
  const h1 = await store.createHome({
    name: `绝密业主陈女士_${piiPhone}_${piiEmail}`,
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
    ownerSid: "sid_secret_do_not_leak_999999",
  });
  const h2 = await store.createHome({
    name: "绝密邻居李先生_#14-888",
    market: "SG",
    lang: "en",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
  });
  const d1 = (await store.updateDesign(h1.design.id, (d) => ({
    ...d,
    placements: [mkPlacement("p1", "TBL-COF-OAK"), mkPlacement("p2", "BED-Q-OAK")],
  })))!;
  await store.updateDesign(h2.design.id, (d) => ({
    ...d,
    placements: [mkPlacement("p3", "TBL-COF-OAK")],
  }));
  const rfq = buildRfqs(d1).find((r) => r.factory === "Shunde Mulin Furniture")!;
  store.rfqToken(d1.id, rfq.no, snapshotRfq(rfq, "SG"));
  const grp = store.createGroup("sg-tengah-a", h1.home.id, d1.id, "2026-12-30", "2026-11-25");
  store.joinGroup(grp.id, h2.home.id, h2.design.id);

  const bossCookie = await signInCookie("foshan_boss");
  const prodCookie = await signInCookie("foshan_prod");
  const factoryBCookie = await signInCookie("foshan_b_boss");

  // 3. 严格跨厂租户隔离：B 厂厂长（foshan_b_boss）绝不能查询 A 厂的 ord_muyu_sg_01 或 A 厂的 rfq.no！
  const crossOrderRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: factoryBCookie },
      body: JSON.stringify({
        tool: "audit_overseas_order",
        orderId: "ord_muyu_sg_01",
      }),
    }),
  );
  assert.equal(crossOrderRes.status, 403, "Factory B must be blocked with 403 when querying Factory 1 order");

  const crossRfqRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: factoryBCookie },
      body: JSON.stringify({
        tool: "calculate_tiered_quote",
        rfqNo: rfq.no,
      }),
    }),
  );
  assert.equal(crossRfqRes.status, 403, "Factory B must be blocked with 403 when querying Factory 1 RFQ");

  // 4. Tool 1: audit_overseas_order (SG)
  const auditRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({
        tool: "audit_overseas_order",
        orderId: "ord_muyu_sg_01",
      }),
    }),
  );
  assert.equal(auditRes.status, 200);
  const auditBody = await auditRes.json();
  assert.equal(auditBody.toolUsed, "audit_overseas_order");
  assert.equal(auditBody.toolResult.destinationCode, "SG");
  assert.ok(auditBody.toolResult.risks.length >= 3);
  assert.match(JSON.stringify(auditBody.toolResult), /PUR/);
  assert.match(JSON.stringify(auditBody.toolResult), /KD/);
  assert.equal(auditBody.trustedAudit.piiIsolated, true);
  assert.equal(auditBody.trustedAudit.canApplyQuote, true);

  // 5. Tool 2: calculate_tiered_quote (28% target margin) + RBAC comparison for production
  const quoteRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({
        tool: "calculate_tiered_quote",
        rfqNo: rfq.no,
        targetMarginPct: 28,
      }),
    }),
  );
  assert.equal(quoteRes.status, 200);
  const quoteBody = await quoteRes.json();
  assert.equal(quoteBody.toolUsed, "calculate_tiered_quote");
  assert.equal(quoteBody.toolResult.targetMarginPct, 28);
  assert.equal(quoteBody.toolResult.tiers.length, 3);
  assert.ok(quoteBody.toolResult.tiers[0].unitBatchCny > quoteBody.toolResult.tiers[1].unitBatchCny);
  assert.ok(quoteBody.toolResult.tiers[1].unitBatchCny > quoteBody.toolResult.tiers[2].unitBatchCny);
  assert.equal(quoteBody.trustedAudit.canApplyQuote, true);

  // production 角色调用同一接口：允许查算，但 canApplyQuote 必须为 false
  const prodQuoteRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: prodCookie },
      body: JSON.stringify({ tool: "calculate_tiered_quote", rfqNo: rfq.no }),
    }),
  );
  assert.equal(prodQuoteRes.status, 200);
  const prodQuoteBody = await prodQuoteRes.json();
  assert.equal(prodQuoteBody.trustedAudit.rbacRole, "production");
  assert.equal(prodQuoteBody.trustedAudit.canApplyQuote, false);

  // 6. Tool 3: optimize_batch_nesting
  const nestRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ tool: "optimize_batch_nesting" }),
    }),
  );
  assert.equal(nestRes.status, 200);
  const nestBody = await nestRes.json();
  assert.equal(nestBody.toolUsed, "optimize_batch_nesting");
  assert.ok(nestBody.toolResult.totalSeparateBoards >= nestBody.toolResult.totalCombinedBoards);
  assert.ok(nestBody.toolResult.avgAfterUtilPct >= nestBody.toolResult.avgBeforeUtilPct);
  assert.ok(nestBody.toolResult.containerPlan.totalVolumeCbm > 0);
  assert.ok(nestBody.toolResult.containerPlan.loadingSequence.length >= 3);

  // 7. Tool 4: draft_bilingual_reply
  const biRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({
        tool: "draft_bilingual_reply",
        rfqNo: rfq.no,
        bossNote: "告诉新加坡客户换 PUR 封边防潮需要多 3 天，原价格不变",
      }),
    }),
  );
  assert.equal(biRes.status, 200);
  const biBody = await biRes.json();
  assert.equal(biBody.toolUsed, "draft_bilingual_reply");
  assert.match(biBody.toolResult.englishReply, /PUR/i);
  assert.match(biBody.toolResult.englishReply, /3 days/i);
  assert.match(biBody.toolResult.chineseReply, /3 天/);

  // 8. 全面零 PII 审计校验
  const allPayloads = JSON.stringify([auditBody, quoteBody, nestBody, biBody]);
  assert.equal(allPayloads.includes(piiPhone), false, "AI response must never leak homeowner phone");
  assert.equal(allPayloads.includes(piiEmail), false, "AI response must never leak homeowner email");
  assert.equal(allPayloads.includes(d1.id), false, "AI response must never leak designId");
  assert.equal(allPayloads.includes("sid_secret_do_not_leak"), false, "AI response must never leak ownerSid");
});

test("POST /api/factory/orders: quote/group to production order conversion (owner/estimator 201, production 403, duplicate 409)", async () => {
  ensureDemoFactoryAccounts();
  const bossCookie = await signInCookie("foshan_boss");
  const quoteCookie = await signInCookie("foshan_quote");
  const prodCookie = await signInCookie("foshan_prod");
  const factoryBCookie = await signInCookie("foshan_b_boss");

  // 构造一条新询价单与拼单用于转单测试
  const h1 = await store.createHome({
    name: "转单测试户A",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
  });
  const h2 = await store.createHome({
    name: "转单测试户B",
    market: "SG",
    lang: "en",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
  });
  const d1 = (await store.updateDesign(h1.design.id, (d) => ({
    ...d,
    placements: [mkPlacement("p1", "TBL-COF-OAK"), mkPlacement("p2", "BED-Q-OAK")],
  })))!;
  await store.updateDesign(h2.design.id, (d) => ({
    ...d,
    placements: [mkPlacement("p3", "TBL-COF-OAK")],
  }));
  const rfq = buildRfqs(d1).find((r) => r.factory === "Shunde Mulin Furniture")!;
  store.rfqToken(d1.id, rfq.no, snapshotRfq(rfq, "SG"));
  const grp =
    store.allGroups().find((g) => g.estateId === "sg-tengah-a") ??
    store.createGroup("sg-tengah-a", h1.home.id, d1.id, "2026-12-31", "2026-11-26");
  store.joinGroup(grp.id, h2.home.id, h2.design.id);

  // 1. production 角色禁止转单（403）
  const prodRes = await factoryOrdersPOST(
    new Request("http://localhost/api/factory/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: prodCookie },
      body: JSON.stringify({ sourceType: "rfq", rfqNo: rfq.no }),
    }),
  );
  assert.equal(prodRes.status, 403, "production role must receive 403 on quote-to-order conversion");

  // 2. B 厂不能把 A 厂的询价单转入自己排产（404）
  const crossRes = await factoryOrdersPOST(
    new Request("http://localhost/api/factory/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: factoryBCookie },
      body: JSON.stringify({ sourceType: "rfq", rfqNo: rfq.no }),
    }),
  );
  assert.equal(crossRes.status, 404);

  // 3. estimator 可以一键把 RFQ 转入排产订单（201）
  const estRes = await factoryOrdersPOST(
    new Request("http://localhost/api/factory/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: quoteCookie },
      body: JSON.stringify({ sourceType: "rfq", rfqNo: rfq.no }),
    }),
  );
  assert.equal(estRes.status, 201);
  const estBody = await estRes.json();
  assert.equal(estBody.ok, true);
  assert.equal(estBody.order.stage, "confirmed");
  assert.equal(estBody.order.rfqNo, rfq.no);
  assert.ok(estBody.order.cutlistSummary.panels.length >= 2);
  assert.equal(estBody.order.events.length, 1);
  assert.equal("designId" in estBody.order, false);

  // 4. 重复转同一 RFQ 返回 409 防重单
  const dupRes = await factoryOrdersPOST(
    new Request("http://localhost/api/factory/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ sourceType: "rfq", rfqNo: rfq.no }),
    }),
  );
  assert.equal(dupRes.status, 409);

  // 5. owner 可以一键把同楼盘拼单转入排产订单（201）
  const grpRes = await factoryOrdersPOST(
    new Request("http://localhost/api/factory/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ sourceType: "group", groupId: grp.id }),
    }),
  );
  assert.equal(grpRes.status, 201);
  const grpBody = await grpRes.json();
  assert.equal(grpBody.order.groupId, grp.id);
  assert.equal(grpBody.order.stage, "confirmed");
});

test("CNC 1220×2440 nesting layout generator: strict bounds and zero pairwise overlap across all sheets", () => {
  const samplePanels: CutlistPanelSpec[] = [
    { partCode: "WDR-SIDE-L", partName: "主卧衣柜左侧板", material: "ENF 18mm", thicknessMm: 18, widthMm: 580, lengthMm: 2280, qty: 4, edgeBanding: "四边 1.0mm PUR", grainLock: true },
    { partCode: "WDR-DOOR-01", partName: "主卧衣柜门板", material: "ENF 18mm", thicknessMm: 18, widthMm: 448, lengthMm: 2240, qty: 6, edgeBanding: "四边 1.5mm PUR", grainLock: true },
    { partCode: "WDR-SHELF", partName: "活动层板", material: "ENF 18mm", thicknessMm: 18, widthMm: 540, lengthMm: 864, qty: 8, edgeBanding: "前边 1.0mm PUR", grainLock: false },
    { partCode: "BED-HEAD", partName: "床头靠背板", material: "白橡直拼 25mm", thicknessMm: 25, widthMm: 1580, lengthMm: 1020, qty: 2, edgeBanding: "圆角 R8", grainLock: true },
    { partCode: "NS-BODY", partName: "床头柜侧板", material: "ENF 18mm", thicknessMm: 18, widthMm: 400, lengthMm: 480, qty: 6, edgeBanding: "四边 1.0mm PUR", grainLock: false },
  ];

  const sheets = packCncSheets(samplePanels, CNC_BOARD_WIDTH_MM, CNC_BOARD_LENGTH_MM, 4);
  assert.ok(sheets.length >= 3, "26 panels must pack cleanly across multiple 1220×2440 sheets");

  let totalPlaced = 0;
  for (const sheet of sheets) {
    assert.ok(sheet.utilizationPct > 0 && sheet.utilizationPct <= 100);
    for (let i = 0; i < sheet.panels.length; i++) {
      const a = sheet.panels[i];
      totalPlaced++;
      // 1. 严格不超出 2440 × 1220 大板边界
      assert.ok(a.x >= 0, `panel ${a.uid} x=${a.x} must be >= 0`);
      assert.ok(a.y >= 0, `panel ${a.uid} y=${a.y} must be >= 0`);
      assert.ok(
        a.x + a.spanX <= CNC_BOARD_LENGTH_MM,
        `panel ${a.uid} exceeds board length: ${a.x} + ${a.spanX} > ${CNC_BOARD_LENGTH_MM}`,
      );
      assert.ok(
        a.y + a.spanY <= CNC_BOARD_WIDTH_MM,
        `panel ${a.uid} exceeds board width: ${a.y} + ${a.spanY} > ${CNC_BOARD_WIDTH_MM}`,
      );

      // 2. 同张大板内任意两块板件绝对零重叠
      for (let j = i + 1; j < sheet.panels.length; j++) {
        const b = sheet.panels[j];
        const separated =
          a.x + a.spanX <= b.x ||
          b.x + b.spanX <= a.x ||
          a.y + a.spanY <= b.y ||
          b.y + b.spanY <= a.y;
        assert.ok(
          separated,
          `Sheet #${sheet.sheetIndex} overlap between ${a.uid} (${a.x},${a.y},${a.spanX}x${a.spanY}) and ${b.uid} (${b.x},${b.y},${b.spanX}x${b.spanY})`,
        );
      }
    }
  }

  assert.equal(totalPlaced, 26, "every single input panel piece must be placed");
});
