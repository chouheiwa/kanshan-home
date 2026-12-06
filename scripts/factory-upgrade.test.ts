// 佛山供应商端升级单元测试（P0 回价/快照/工艺/车间导出 + P1 拼单阶梯价回价）
// 运行：npx tsx --test scripts/factory-upgrade.test.ts
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import test from "node:test";
import { authenticateUser, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { DEMO_FACTORY_PASS, ensureDemoFactoryAccounts, registerFactoryOrganization } from "../src/lib/factoryAuth";
import { CATALOG, findItem } from "../src/lib/home/catalog";
import { computeBudget } from "../src/lib/home/budget";
import { loadFactoryDesk } from "../src/lib/home/factoryDesk";
import { factoryInbox, factoryName, inboxToCsv, workshopCopyText } from "../src/lib/home/factoryInbox";
import { groupRfqs } from "../src/lib/home/groupOrder";
import { discountLabelCN, evaluateGroupQuote, validateGroupQuote } from "../src/lib/home/groupQuote";
import { findMarket } from "../src/lib/home/markets";
import { reviewQuote, validateQuote } from "../src/lib/home/quotes";
import { QuoteInputError, submitQuote } from "../src/lib/home/quoteSubmit";
import { buildRfqs, diffRfqSnapshot, itemSpecsCN, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";
import { POST as postGroupQuote } from "../src/app/api/factory/group-quotes/route";
import { GET as getGroup } from "../src/app/api/groups/[gid]/route";
import { POST as postRfqReply } from "../src/app/api/rfq/[token]/route";

const mkPlacement = (uid: string, itemId: string, roomId = "living") => ({ uid, itemId, roomId, x: 0, z: 0, rot: 0 });

test("P0-1: quote extras & taxMode review objectively and flow into computeBudget", async () => {
  const { design } = await store.createHome({ name: "报价附加费测试", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" });
  const updated = (await store.updateDesign(design.id, (d) => ({
    ...d,
    placements: [mkPlacement("p1", "SOF-JP-3"), mkPlacement("p2", "TBL-COF-OAK")],
  })))!;
  const rfq = buildRfqs(updated)[0];
  const item = rfq.lines[0].item;

  // 含 13% 增值税专票 + 单件小单，单价高于参考价 20% 不应被误杀为 risk
  const qVat = validateQuote(
    {
      lines: rfq.lines.map((l) => ({ itemId: l.item.id, unitCny: Math.round(l.item.priceCny * 1.2) })),
      taxMode: "vat13",
      extras: { cratingCny: 600, customCny: 300, deliveryCny: 250 },
      leadDays: rfq.leadDays,
      deposit: 30,
      packaging: "五层瓦楞纸箱 + 护角 + 免熏蒸夹板木架（ISPM-15）",
      certs: "ISPM-15",
      validDays: 15,
    },
    rfq,
    "form",
  );
  const rv = reviewQuote(qVat, rfq, "SG");
  assert.equal(rv.extrasTotal, 1150);
  assert.equal(rv.computedTotal, rv.linesTotal + 1150);
  assert.equal(rv.lines.find((l) => l.itemId === item.id)?.level, "info", "VAT13 + single-piece +20% should not trigger risk");
  assert.ok(rv.issues.some((i) => i.level === "info" && /13%/.test(i.message["zh-Hans"])));

  // 明显虚高（+45%）仍严格标红 risk
  const qHigh = validateQuote(
    { lines: [{ itemId: item.id, unitCny: Math.round(item.priceCny * 1.45) }], taxMode: "vat13" },
    rfq,
    "form",
  );
  assert.equal(reviewQuote(qHigh, rfq, "SG").lines.find((l) => l.itemId === item.id)?.level, "risk");

  // 已采用报价的附加费计入到岸价，且各分项之和严格等于 totalCny
  const acceptedQuote = { ...qVat, accepted: true };
  const bBase = computeBudget(updated.placements, "SG", [{ ...qVat, extras: undefined, accepted: true }]);
  const bWithExtras = computeBudget(updated.placements, "SG", [acceptedQuote]);
  assert.equal(Math.round(bWithExtras.goodsCny - bBase.goodsCny), 900, "crating + custom added to goodsCny");
  assert.equal(Math.round(bWithExtras.originCny - bBase.originCny), 250, "delivery added to originCny");
  const sumParts = bWithExtras.goodsCny + bWithExtras.originCny + bWithExtras.shippingCny + bWithExtras.insuranceCny + bWithExtras.dutyCny + bWithExtras.taxCny + bWithExtras.assemblyCny;
  assert.ok(Math.abs(sumParts - bWithExtras.totalCny) < 0.05, "parts add up cleanly to totalCny");
});

test("P0-1: accepted quote locks against accidental overwrite, supports revision & factory template saving", async () => {
  const { design } = await store.createHome({ name: "已采用锁定测试", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" });
  const d1 = (await store.updateDesign(design.id, (d) => ({ ...d, placements: [mkPlacement("p1", "TBL-COF-OAK")] })))!;
  const rfq = buildRfqs(d1)[0];
  const token = store.rfqToken(d1.id, rfq.no, snapshotRfq(rfq, "SG"));

  // 未登录勾选 saveTemplate 被 401 AUTH_REQUIRED 拦截，防止匿名篡改全厂模板
  const unauthTplRes = await postRfqReply(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lines: [{ itemId: "TBL-COF-OAK", unitCny: 900 }],
        saveTemplate: true,
      }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(unauthTplRes.status, 401);

  // 使用独立注册并绑定 Shunde Mulin Furniture 的本厂认证账号提交并保存为本厂常用模板（演示工厂模板已受 P0-7 只读保护）
  ensureDemoFactoryAccounts();
  const indReg = registerFactoryOrganization({
    factoryName: "独立测试实木厂",
    city: "佛山顺德",
    username: "upgrade_tpl_boss",
    password: DEMO_FACTORY_PASS,
    catalogKeys: ["Shunde Mulin Furniture"],
  });
  assert.equal(indReg.ok, true);
  const indUser = authenticateUser("upgrade_tpl_boss", DEMO_FACTORY_PASS)!;
  const indCookie = `kanshan_auth=${createAuthSession(indUser.id, false).token}`;
  const res1 = await postRfqReply(
    new Request(`http://localhost/api/rfq/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: indCookie },
      body: JSON.stringify({
        lines: [{ itemId: "TBL-COF-OAK", unitCny: 900 }],
        taxMode: "ex_tax",
        deposit: 30,
        leadDays: 18,
        packaging: "五层瓦楞箱 + 护角",
        validDays: 20,
        saveTemplate: true,
      }),
    }),
    { params: Promise.resolve({ token }) },
  );
  assert.equal(res1.status, 200);
  const tpl = store.loadFactoryTemplate(rfq.factory);
  assert.equal(tpl?.taxMode, "ex_tax");
  assert.equal(tpl?.deposit, 30);
  assert.equal(tpl?.packaging, "五层瓦楞箱 + 护角");

  // 业主采用报价
  await store.updateDesign(d1.id, (d) => ({ ...d, quotes: d.quotes?.map((q) => ({ ...q, accepted: true })) }));

  // 未解锁提交被 409 拦截
  await assert.rejects(
    () => submitQuote(d1.id, rfq, { lines: [{ itemId: "TBL-COF-OAK", unitCny: 950 }] }, "form"),
    (e: unknown) => e instanceof QuoteInputError && e.status === 409,
  );

  // 解锁修订成功：revision 递增为 2，accepted 复位为 false，needsReconfirm 为 true
  const revised = await submitQuote(d1.id, rfq, { lines: [{ itemId: "TBL-COF-OAK", unitCny: 950 }] }, "form", { allowRevision: true });
  assert.equal(revised?.quote.revision, 2);
  assert.equal(revised?.quote.accepted, false);
  assert.equal(revised?.quote.needsReconfirm, true);
});

test("P0-2 & P0-3: itemSpecsCN, RFQ snapshot diff fallback, workshop copy & CSV export", async () => {
  const sg = findMarket("SG")!;
  const household = {
    members: [{ id: "m1", age: "senior" as const }, { id: "m2", age: "child" as const }],
    cats: 1,
  };
  const bed = findItem("BED-Q-HI")!;
  const lamp = findItem("LMP-FLR-PAPER")!;
  const sofa = findItem("SOF-JP-3")!;
  const bedSpecs = itemSpecsCN(bed, sg, household);
  assert.ok(bedSpecs.some((s) => /睡面高/.test(s)), "bed sleeping height");
  assert.ok(bedSpecs.some((s) => /长者适用/.test(s)), "senior tag");
  assert.ok(itemSpecsCN(lamp, sg, household).some((s) => /Safety Mark/.test(s)), "electric spec");
  assert.ok(itemSpecsCN(sofa, sg, household).some((s) => /防猫抓/.test(s)), "cat fabric spec");

  // 快照在方案改动后给出精准 diff，即使整厂款式被删除，工作台仍稳定保留单据
  const { design } = await store.createHome({ name: "快照变更测试", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", household });
  const d1 = (await store.updateDesign(design.id, (d) => ({
    ...d,
    placements: [mkPlacement("p1", "TBL-COF-OAK"), mkPlacement("p2", "BED-Q-HI")],
  })))!;
  const rfq1 = buildRfqs(d1).find((r) => r.factory === "Shunde Mulin Furniture")!;
  const snap = snapshotRfq(rfq1, "SG", household);
  const tok = store.rfqToken(d1.id, rfq1.no, snap);

  // 业主删掉茶几、再加一张床
  const d2 = (await store.updateDesign(d1.id, (d) => ({
    ...d,
    placements: [mkPlacement("p2", "BED-Q-HI"), mkPlacement("p3", "BED-Q-HI")],
  })))!;
  const rfq2 = buildRfqs(d2).find((r) => r.no === rfq1.no);
  const diff = diffRfqSnapshot(snap, rfq2);
  assert.ok(diff && !diff.removedOrder);
  assert.ok(diff.changes.some((c) => c.itemId === "TBL-COF-OAK" && c.kind === "removed"));
  assert.ok(diff.changes.some((c) => c.itemId === "BED-Q-HI" && c.kind === "qty" && c.oldQty === 1 && c.newQty === 2));

  // 业主清空方案，工作台通过快照回退仍可见该单并标明 removedOrder
  const d3 = (await store.updateDesign(d1.id, (d) => ({ ...d, placements: [] })))!;
  const inbox = factoryInbox("Shunde Mulin Furniture", [{ design: d3, rfqNo: rfq1.no, token: tok, issuedAt: Date.now(), snapshot: snap }], "2026-11-22");
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].diff?.removedOrder, true);
  assert.ok(inbox[0].lines[0].color.startsWith("#"), "line includes color swatch");

  // 车间核价单与 CSV 不包含方案 id，且 CSV 带 UTF-8 BOM
  const copy = workshopCopyText(inbox[0]);
  const csv = inboxToCsv(inbox);
  assert.ok(copy.includes("【车间核价 / 排产单】") && !copy.includes(d1.id));
  assert.ok(csv.startsWith("\uFEFF") && csv.includes(rfq1.no) && !csv.includes(d1.id));
});

test("P1: tiered group quotes — validation, evaluation, factory API auth, bilateral community visibility & cleanup", async () => {
  const today = "2026-11-22";
  const { user: u1 } = createIsolatedJudgeUser();
  const u1Cookie = `kanshan_auth=${createAuthSession(u1.id).token}`;
  const h1 = await store.createHome({ name: "拼单户A", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", estateId: "sg-tengah-a", userId: u1.id });
  const h2 = await store.createHome({ name: "拼单户B", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", estateId: "sg-tengah-a" });
  const h3 = await store.createHome({ name: "拼单户C", market: "SG", lang: "en", floorplanId: "sg-hdb-5rm", estateId: "sg-tengah-a" });

  await store.updateDesign(h1.design.id, (d) => ({ ...d, placements: [mkPlacement("a1", "TBL-COF-OAK"), mkPlacement("a2", "BED-Q-OAK")] }));
  await store.updateDesign(h2.design.id, (d) => ({ ...d, placements: [mkPlacement("b1", "TBL-COF-OAK"), mkPlacement("b2", "BED-Q-OAK")] }));
  await store.updateDesign(h3.design.id, (d) => ({ ...d, placements: [mkPlacement("c1", "TBL-COF-OAK")] }));

  const g = store.createGroup("sg-tengah-a", h1.home.id, h1.design.id, "2026-12-15", today);
  store.joinGroup(g.id, h2.home.id, h2.design.id);
  store.joinGroup(g.id, h3.home.id, h3.design.id);

  const members = await store.groupMembers(g.id);
  const rfqs = groupRfqs(g, members, "SG", "登加 示例 BTO 项目 A");
  const mulinRfq = rfqs.find((r) => factoryName(r.factory) === "Shunde Mulin Furniture")!;
  assert.ok(mulinRfq, "Mulin should be in the group order");

  // 校验规则：递减折扣被拒绝，越权款号被拒绝
  assert.throws(() =>
    validateGroupQuote(
      {
        lines: [{ itemId: "TBL-COF-OAK", baseUnitCny: 1000 }],
        tiers: [
          { minHouseholds: 2, discountPct: 10 },
          { minHouseholds: 4, discountPct: 5 },
        ],
      },
      mulinRfq,
      g.id,
      "Shunde Mulin Furniture",
    ),
  );
  assert.throws(() =>
    validateGroupQuote(
      { lines: [{ itemId: "NOT-IN-GROUP", baseUnitCny: 500 }], tiers: [{ minHouseholds: 2, discountPct: 5 }] },
      mulinRfq,
      g.id,
      "Shunde Mulin Furniture",
    ),
  );

  // 通过认证工厂工作台 API 提交阶梯报价：未登录 401，无关工厂（顺德乐从）403，本厂（佛山南海木语 / Shunde Mulin）200
  ensureDemoFactoryAccounts();
  const mulinUser = authenticateUser("foshan_boss", DEMO_FACTORY_PASS)!;
  const otherUser = authenticateUser("foshan_b_boss", DEMO_FACTORY_PASS)!;
  const mulinCookie = `kanshan_auth=${createAuthSession(mulinUser.id, false).token}`;
  const otherCookie = `kanshan_auth=${createAuthSession(otherUser.id, false).token}`;

  const unauthRes = await postGroupQuote(
    new Request("http://localhost/api/factory/group-quotes", { method: "POST", body: JSON.stringify({ groupId: g.id }) }),
  );
  assert.equal(unauthRes.status, 401);

  const otherRes = await postGroupQuote(
    new Request("http://localhost/api/factory/group-quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: otherCookie },
      body: JSON.stringify({ groupId: g.id, lines: [{ itemId: "TBL-COF-OAK", baseUnitCny: 1000 }], tiers: [{ minHouseholds: 2, discountPct: 5 }] }),
    }),
  );
  assert.equal(otherRes.status, 403);

  const okRes = await postGroupQuote(
    new Request("http://localhost/api/factory/group-quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: mulinCookie },
      body: JSON.stringify({
        groupId: g.id,
        lines: [
          { itemId: "TBL-COF-OAK", baseUnitCny: 1000 },
          { itemId: "BED-Q-OAK", baseUnitCny: 3000 },
        ],
        tiers: [
          { minHouseholds: 2, discountPct: 5 },
          { minHouseholds: 4, discountPct: 10, freeDelivery: true },
          { minHouseholds: 6, discountPct: 15, freeDelivery: true, freeCrating: true },
        ],
        leadDays: 20,
        deposit: 30,
        perHouseholdPack: true,
        notes: "免费寄橡木色卡",
      }),
    }),
  );
  assert.equal(okRes.status, 200);
  const body = await okRes.json();
  assert.equal(body.eval.households, 3);
  assert.equal(body.eval.activeTier.minHouseholds, 2);
  assert.equal(body.eval.activeTier.discountPct, 5);
  assert.equal(body.eval.nextTier.minHouseholds, 4);
  assert.equal(body.eval.nextTier.householdsNeeded, 1);
  // 基准合计 = 3×1000 + 2×3000 = 9000；95 折 = 8550；总省 450；户均省 150
  assert.equal(body.eval.baseTotalCny, 9000);
  assert.equal(body.eval.currentTotalCny, 8550);
  assert.equal(body.eval.currentSavingCny, 450);
  assert.equal(body.eval.savingPerHouseholdCny, 150);
  assert.equal(discountLabelCN(5), "9.5 折");
  assert.equal(discountLabelCN(10), "9 折");

  // 工厂工作台加载能看到已提交的阶梯报价
  const desk = await loadFactoryDesk("Shunde Mulin Furniture", today);
  const dg = desk.groups.find((x) => x.id === g.id);
  assert.ok(dg?.quote && dg.eval?.activeTier?.discountPct === 5);

  // 业主侧 GET /api/groups/[gid] 同步看到工厂阶梯价与下一档解锁提示，不含任何工厂认证 Cookie
  const grpRes = await getGroup(new Request(`http://localhost/api/groups/${g.id}?designId=${h1.design.id}`, { headers: { cookie: u1Cookie } }), { params: Promise.resolve({ gid: g.id }) });
  assert.equal(grpRes.status, 200);
  const grpJson = await grpRes.json();
  assert.equal(grpJson.groupQuotes.length, 1);
  assert.equal(grpJson.groupQuotes[0].nextTier.householdsNeeded, 1);
  assert.ok(!JSON.stringify(grpJson).includes(mulinCookie), "factory auth token must never leak to owner API");

  // 所有户退出拼单后，group_quotes 一起被清理
  store.leaveGroup(g.id, h1.home.id);
  store.leaveGroup(g.id, h2.home.id);
  store.leaveGroup(g.id, h3.home.id);
  assert.equal(store.loadGroupQuotes(g.id).length, 0);
});
