// 中国大陆（CN）国内直发模式 — 佛山工厂工作台 & AI 副驾专项回归测试：
// 覆盖：
// 1. normalizeDestCode() 将 CN / 中国 / 大陆 / 国内 / 深圳 / 广州 / 北京 / 上海 / 杭州 / 成都 全部精确解析为 "CN"（绝不误判为 SG！），且中国香港/中国澳门仍归 HK/MO；
// 2. 演示工厂 fac_foshan_muyu 幂等预置 ord_muyu_cn_04（CN · 深圳南山 118㎡ 精装微改 ENF 全屋定制批次），与海外出口单（SG/US）并列展示；
// 3. 全部 4 个确定性 Factory AI 工具在 ord_muyu_cn_04（CN）上的国内直发行为：
//    - audit_overseas_order：标题「国内直发审单风险清单 · 中国大陆 CN」，含电梯轿厢 ≥2100mm、GB/T 39600 ENF、南北气候工艺、上门复尺安装，零 ISPM-15 / HDB / STURDY 误报；
//    - calculate_tiered_quote：exportCrateCny === 0，包含国内防撞打包+专线物流入户费与上门复尺安装费，输出单户直采 / 3 户同小区团购 / 5 户团购三档报价；
//    - optimize_batch_nesting：计算 1220×2440 ENF 省板与国内货车配载推荐（4.2m 厢式货车 / 6.8m 专车 / 专线零担），零 20GP/40HQ 误导；
//    - draft_bilingual_reply：输出纯中文国内业主/工长沟通回复（含排产交期、专线送货上门、复尺安装与质保），零 Export Team 英文模板、零泄露内部成本；
// 4. 零业主 PII 泄露 + 严格跨厂租户隔离（foshan_b_boss 查 ord_muyu_cn_04 必返 403）+ 3 角色 RBAC + CN 6 阶段标签映射；
// 5. 现有海外出口单（SG / US）100% 保留出口规则、ISPM-15 木架费与 20GP/40HQ 海运装柜测算。
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";
delete process.env.LLM_API_KEY;
delete process.env.DEEPSEEK_API_KEY;

import assert from "node:assert/strict";
import test from "node:test";
import {
  DEST_LABELS,
  normalizeDestCode,
  runAuditOverseasOrder,
  runCalculateTieredQuote,
  runDraftBilingualReply,
  runOptimizeBatchNesting,
} from "../src/lib/factoryAi";
import {
  DEMO_FACTORY_PASS,
  FACTORY_ORDER_STAGE_LABELS,
  FACTORY_ORDER_STAGE_LABELS_CN,
  buildOrderCutlistCsv,
  ensureDemoFactoryAccounts,
  getFactoryById,
  getFactoryOrderForTenant,
  stageLabelForOrder,
} from "../src/lib/factoryAuth";
import { loadAuthenticatedFactoryDesk } from "../src/lib/home/factoryDesk";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";

import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { POST as factoryAiPOST } from "../src/app/api/factory/ai/route";
import { GET as factoryDeskGET } from "../src/app/api/factory/desk/route";
import { PATCH as profilePATCH } from "../src/app/api/factory/profile/route";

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

test("normalizeDestCode() cleanly resolves CN & Chinese domestic cities/terms to 'CN' (never coerced to SG)", () => {
  assert.equal(DEST_LABELS.CN, "中国大陆 · 国内直发");

  for (const input of ["CN", "cn", "中国", "中国大陆", "大陆", "国内", "深圳", "广州", "北京", "上海", "杭州", "成都", "CN · 深圳南山"]) {
    assert.equal(normalizeDestCode(input), "CN", `expected "${input}" -> "CN"`);
  }

  // 港澳与海外出口市场不得被误归入 CN
  assert.equal(normalizeDestCode("中国香港"), "HK");
  assert.equal(normalizeDestCode("香港"), "HK");
  assert.equal(normalizeDestCode("中国澳门"), "MO");
  assert.equal(normalizeDestCode("SG"), "SG");
  assert.equal(normalizeDestCode("新加坡"), "SG");
  assert.equal(normalizeDestCode("US"), "US");
  assert.equal(normalizeDestCode("美国"), "US");
  assert.equal(normalizeDestCode("AU"), "AU");
  assert.equal(normalizeDestCode("JP"), "JP");
});

test("Seeded ord_muyu_cn_04 coexists with SG/US export orders + domestic 6-stage labels & CN supportedPort profile", async () => {
  ensureDemoFactoryAccounts();
  const bossCookie = await signInCookie("foshan_boss");

  const deskRes = await factoryDeskGET(new Request("http://localhost/api/factory/desk", { headers: { cookie: bossCookie } }));
  assert.equal(deskRes.status, 200);
  const deskJson = await deskRes.json();
  const orders = deskJson.desk.orders as Array<{
    id: string;
    destinationCountry: string;
    title: string;
    stage: string;
    amountCny: number;
    cutlistSummary: { boardCount: number; utilizationPct: number };
    events: unknown[];
  }>;

  const cnOrder = orders.find((o) => o.id === "ord_muyu_cn_04");
  assert.ok(cnOrder, "ord_muyu_cn_04 must be seeded under fac_foshan_muyu");
  assert.equal(cnOrder.destinationCountry, "CN");
  assert.match(cnOrder.title, /深圳南山 118㎡ 精装微改 ENF 全屋定制批次/);
  assert.equal(cnOrder.stage, "edge_banding");
  assert.equal(cnOrder.amountCny, 31800);
  assert.equal(cnOrder.cutlistSummary.boardCount, 18);
  assert.equal(cnOrder.cutlistSummary.utilizationPct, 89.4);
  assert.ok(cnOrder.events.length >= 2, "ord_muyu_cn_04 must have realistic workshop audit logs");

  // 海外出口单依然并列存在
  assert.ok(orders.some((o) => o.id === "ord_muyu_sg_01" && o.destinationCountry === "SG"));
  assert.ok(orders.some((o) => o.id === "ord_muyu_us_03" && o.destinationCountry === "US"));

  // 6 阶段 MES 标签映射：国内直发 vs 海外出口
  assert.equal(stageLabelForOrder("packed", "CN"), FACTORY_ORDER_STAGE_LABELS_CN.packed);
  assert.equal(stageLabelForOrder("packed", "CN"), "专线发运");
  assert.equal(stageLabelForOrder("shipped", "CN"), "安装验收");
  assert.equal(stageLabelForOrder("packed", "SG"), FACTORY_ORDER_STAGE_LABELS.packed);
  assert.equal(stageLabelForOrder("shipped", "SG"), "已装船出海");

  // 演示工厂只读防篡改保护：fac_foshan_muyu 直接修改档案返回 403
  const demoProfRes = await profilePATCH(
    new Request("http://localhost/api/factory/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ supportedPorts: ["CN", "SG", "US"] }),
    }),
  );
  assert.equal(demoProfRes.status, 403, "protected demo factory must reject profile mutation with 403");

  // 非演示独立工厂档案支持保存 CN 国内直发口岸
  const { POST: factoryRegisterPOST } = await import("../src/app/api/factory/auth/register/route");
  const cnReg = await factoryRegisterPOST(
    new Request("http://localhost/api/factory/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        factoryName: "佛山三水·华南直发全屋定制厂",
        city: "佛山三水",
        username: "sanshui_cn_owner",
        password: "Password2026!",
        displayName: "郑厂长",
      }),
    }),
  );
  assert.equal(cnReg.status, 201);
  const cnOwnerCookie = (cnReg.headers.get("set-cookie") ?? "").split(";")[0];
  const profRes = await profilePATCH(
    new Request("http://localhost/api/factory/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: cnOwnerCookie },
      body: JSON.stringify({ supportedPorts: ["CN", "SG", "US"] }),
    }),
  );
  assert.equal(profRes.status, 200);
  const profJson = await profRes.json();
  assert.ok(profJson.factory.supportedPorts.includes("CN"), "profile PATCH must accept CN port");

  // 开料单 CSV 无 ISPM-15 且无 PII
  const fac = getFactoryById("fac_foshan_muyu")!;
  const ord = getFactoryOrderForTenant("fac_foshan_muyu", "ord_muyu_cn_04")!;
  const csv = buildOrderCutlistCsv(fac, ord);
  assert.ok(csv.includes("CN 国内直发"));
  assert.ok(csv.includes("CN-WDR-SIDE"));
  assert.ok(!/ISPM-15/i.test(csv), "CN cutlist CSV must not mention ISPM-15");
});

test("All 4 Factory AI tools on ord_muyu_cn_04 (CN): domestic rules, zero export crate/ISPM-15, truck plan, Chinese reply, zero PII, cross-tenant 403", async () => {
  ensureDemoFactoryAccounts();

  // 构造含极端敏感业主 PII 的国内方案与询价单，验证 AI 响应绝不泄露
  const piiPhone = "13966778899";
  const piiEmail = "nanshan_owner_secret@example.com";
  const cnHome = await store.createHome({
    name: `深圳绝密业主王先生_${piiPhone}_${piiEmail}`,
    market: "CN",
    lang: "zh-Hans",
    floorplanId: "sg-condo-2br",
    ownerSid: "sid_cn_secret_do_not_leak_888",
  });
  const cnDesign = (await store.updateDesign(cnHome.design.id, (d) => ({
    ...d,
    placements: [
      { uid: "c1", itemId: "TBL-COF-OAK", roomId: "living", x: 0, z: 0, rot: 0 },
      { uid: "c2", itemId: "BED-Q-OAK", roomId: "bedroom", x: 0, z: 0, rot: 0 },
      { uid: "c3", itemId: "WDR-2D-OAK", roomId: "bedroom", x: 1, z: 0, rot: 0 },
    ],
  })))!;
  const cnRfq = buildRfqs(cnDesign).find((r) => r.factory === "Shunde Mulin Furniture")!;
  store.rfqToken(cnDesign.id, cnRfq.no, snapshotRfq(cnRfq, "CN"));

  const bossCookie = await signInCookie("foshan_boss");
  const prodCookie = await signInCookie("foshan_prod");
  const factoryBCookie = await signInCookie("foshan_b_boss");

  // 0. 严格跨厂租户隔离：B 厂厂长（foshan_b_boss）查 A 厂 ord_muyu_cn_04 必返 403！
  const crossRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: factoryBCookie },
      body: JSON.stringify({ tool: "audit_overseas_order", orderId: "ord_muyu_cn_04" }),
    }),
  );
  assert.equal(crossRes.status, 403, "Factory B must be blocked with 403 when querying ord_muyu_cn_04");

  // 1. Tool 1: audit_overseas_order on ord_muyu_cn_04
  const auditRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ tool: "audit_overseas_order", orderId: "ord_muyu_cn_04" }),
    }),
  );
  assert.equal(auditRes.status, 200);
  const auditBody = await auditRes.json();
  const auditStr = JSON.stringify(auditBody);
  assert.equal(auditBody.toolResult.destinationCode, "CN");
  assert.equal(auditBody.toolResult.destinationName, "中国大陆 · 国内直发");
  assert.equal(auditBody.toolResult.auditTitle, "国内直发审单风险清单 · 中国大陆 CN");
  assert.match(auditStr, /2100mm|货梯|电梯/);
  assert.match(auditStr, /GB\/T 39600|ENF/);
  assert.match(auditStr, /PUR|含水率/);
  assert.match(auditStr, /复尺|安装/);
  assert.ok(!/ISPM-15|HDB|STURDY|海运熏蒸|DAFF/i.test(auditStr), "CN audit must have zero export/ISPM-15/HDB/STURDY false alarms");

  // 2. Tool 2: calculate_tiered_quote on ord_muyu_cn_04
  const quoteRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ tool: "calculate_tiered_quote", orderId: "ord_muyu_cn_04", targetMarginPct: 26 }),
    }),
  );
  assert.equal(quoteRes.status, 200);
  const quoteBody = await quoteRes.json();
  assert.equal(quoteBody.toolResult.destinationCode, "CN");
  assert.equal(quoteBody.toolResult.costBreakdown.exportCrateCny, 0, "CN tiered quote must have exportCrateCny === 0");
  assert.ok(quoteBody.toolResult.costBreakdown.domesticPackAndLogisticsCny > 0, "CN quote must include domestic pack & logistics fee");
  assert.ok(quoteBody.toolResult.costBreakdown.domesticInstallCny > 0, "CN quote must include domestic install fee");
  assert.equal(quoteBody.toolResult.tiers.length, 3);
  assert.match(quoteBody.toolResult.tiers[0].tierLabel, /单户直采/);
  assert.match(quoteBody.toolResult.tiers[1].tierLabel, /3 户.*团购/);
  assert.match(quoteBody.toolResult.tiers[2].tierLabel, /5 户.*团购/);
  assert.ok(quoteBody.toolResult.tiers[0].unitBatchCny > quoteBody.toolResult.tiers[1].unitBatchCny);
  assert.ok(quoteBody.toolResult.tiers[1].unitBatchCny > quoteBody.toolResult.tiers[2].unitBatchCny);
  assert.ok(!/ISPM-15/i.test(JSON.stringify(quoteBody.toolResult)), "CN tiered quote must not mention ISPM-15");

  // RBAC：production 角色查询 CN 报价时 canApplyQuote 必须为 false
  const prodQuoteRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: prodCookie },
      body: JSON.stringify({ tool: "calculate_tiered_quote", orderId: "ord_muyu_cn_04" }),
    }),
  );
  assert.equal(prodQuoteRes.status, 200);
  const prodQuoteBody = await prodQuoteRes.json();
  assert.equal(prodQuoteBody.trustedAudit.canApplyQuote, false);

  // 3. Tool 3: optimize_batch_nesting on ord_muyu_cn_04
  const nestRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({ tool: "optimize_batch_nesting", orderId: "ord_muyu_cn_04" }),
    }),
  );
  assert.equal(nestRes.status, 200);
  const nestBody = await nestRes.json();
  assert.equal(nestBody.toolResult.fulfillmentMode, "domestic_cn");
  assert.equal(nestBody.toolResult.containerPlan.mode, "domestic_cn");
  assert.match(
    nestBody.toolResult.containerPlan.recommendedContainer,
    /4\.2m 厢式货车|6\.8m 专车|国内专线零担/,
    `expected domestic truck plan, got: ${nestBody.toolResult.containerPlan.recommendedContainer}`,
  );
  assert.ok(nestBody.toolResult.totalSeparateBoards >= nestBody.toolResult.totalCombinedBoards);
  assert.ok(nestBody.toolResult.avgAfterUtilPct >= nestBody.toolResult.avgBeforeUtilPct);
  assert.ok(
    !/20GP|40HQ|LCL|海运/i.test(nestBody.reply),
    `CN nesting reply must not recommend sea containers: ${nestBody.reply}`,
  );

  // 4. Tool 4: draft_bilingual_reply on ord_muyu_cn_04
  const replyRes = await factoryAiPOST(
    new Request("http://localhost/api/factory/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: bossCookie },
      body: JSON.stringify({
        tool: "draft_bilingual_reply",
        orderId: "ord_muyu_cn_04",
        bossNote: "通知深圳业主和工长：已按 ENF 同批次大板加 1.0mm PUR 防潮封边排产，10 天内发国内专线送货上门并预约安装",
      }),
    }),
  );
  assert.equal(replyRes.status, 200);
  const replyBody = await replyRes.json();
  assert.equal(replyBody.toolResult.destinationCode, "CN");
  assert.equal(replyBody.toolResult.isDomesticMode, true);
  assert.equal(replyBody.toolResult.englishReply, "", "CN reply must not include English Export Team template");
  assert.match(replyBody.toolResult.chineseReply, /专线|送货上门/);
  assert.match(replyBody.toolResult.chineseReply, /复尺|安装/);
  assert.match(replyBody.toolResult.chineseReply, /质保/);
  assert.ok(!/Export Team|Hello!/i.test(JSON.stringify(replyBody)), "CN reply must not leak English Export Team template");
  assert.ok(!/毛利率|板材成本|¥245/.test(replyBody.toolResult.chineseReply), "CN reply must not leak internal cost");

  // 5. 全面零 PII 审计校验
  const allPayloads = JSON.stringify([auditBody, quoteBody, nestBody, replyBody]);
  assert.equal(allPayloads.includes(piiPhone), false, "must never leak homeowner phone");
  assert.equal(allPayloads.includes(piiEmail), false, "must never leak homeowner email");
  assert.equal(allPayloads.includes(cnDesign.id), false, "must never leak designId");
  assert.equal(allPayloads.includes("sid_cn_secret_do_not_leak"), false, "must never leak ownerSid");
});

test("Existing overseas export orders (SG / US) retain 100% export rules, ISPM-15, English reply & 20GP/40HQ container math", async () => {
  ensureDemoFactoryAccounts();
  const fac = getFactoryById("fac_foshan_muyu")!;
  const desk = await loadAuthenticatedFactoryDesk(fac);
  const sgOrder = desk.orders.find((o) => o.id === "ord_muyu_sg_01")!;
  const usOrder = desk.orders.find((o) => o.id === "ord_muyu_us_03")!;
  assert.ok(sgOrder && usOrder);

  // SG audit still enforces PUR, HDB KD, ISPM-15
  const sgAudit = runAuditOverseasOrder({ order: sgOrder });
  assert.equal(sgAudit.destinationCode, "SG");
  assert.match(JSON.stringify(sgAudit), /HDB/);
  assert.match(JSON.stringify(sgAudit), /ISPM-15/);

  // US audit still enforces STURDY & CARB-P2
  const usAudit = runAuditOverseasOrder({ order: usOrder });
  assert.equal(usAudit.destinationCode, "US");
  assert.match(JSON.stringify(usAudit), /STURDY/);
  assert.match(JSON.stringify(usAudit), /CARB-P2/);

  // SG quote still has non-zero exportCrateCny
  const sgQuote = runCalculateTieredQuote({ order: sgOrder, targetMarginPct: 25 });
  assert.equal(sgQuote.destinationCode, "SG");
  assert.ok(sgQuote.costBreakdown.exportCrateCny >= 380, "SG export quote must retain ISPM-15 export crate fee");

  // Overseas nesting still uses 20GP / 40HQ / LCL sea containers
  const overseasNest = runOptimizeBatchNesting(desk, { focusOrder: sgOrder });
  assert.equal(overseasNest.containerPlan.mode, "export_overseas");
  assert.match(overseasNest.containerPlan.recommendedContainer, /LCL 拼箱|20GP 小柜|40HQ 高柜/);
  assert.ok(overseasNest.containerPlan.fill20GpPct > 0);

  // SG bilingual reply still outputs English Export Team reply
  const sgReply = runDraftBilingualReply({
    bossNote: "换 PUR 封边多 3 天，价格不变",
    order: sgOrder,
    factoryName: fac.name,
  });
  assert.equal(sgReply.destinationCode, "SG");
  assert.match(sgReply.englishReply, /Export Team/);
  assert.match(sgReply.englishReply, /PUR/i);
});
