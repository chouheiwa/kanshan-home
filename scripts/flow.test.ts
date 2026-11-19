// 落单流程的单元测试：到岸价扩展、规则库、时间线、拼柜、按预算自动配、工厂回价、询价单、分享文章、找同款、知乎多立场、简体中文。
// 运行：npx tsx --test scripts/flow.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { runTool } from "../src/lib/agent/tools";
import { bestContainers, computeBudget, report } from "../src/lib/home/budget";
import { CATALOG } from "../src/lib/home/catalog";
import { buildTimeline } from "../src/lib/home/timeline";
import { poolEstimate } from "../src/lib/home/pool";
import { fitBudget } from "../src/lib/home/variants";
import { designFloorplan } from "../src/lib/home/floorplan";
import { validate } from "../src/lib/home/layout";
import { parseQuoteText, reviewQuote, validateQuote } from "../src/lib/home/quotes";
import { buildRfqs } from "../src/lib/home/rfq";
import { shareArticle } from "../src/lib/home/share";
import { qcChecklist, arrivalChecklist } from "../src/lib/home/checklists";
import { hintFromText, scoreCatalog } from "../src/lib/home/match";
import { pickPerspectives } from "../src/lib/evidence";
import { T, TOOL_LABEL } from "../src/components/home/i18n";
import { MARKETS } from "../src/lib/home/markets";
import type { Design } from "../src/lib/home/types";

async function sampleDesign(market = "SG"): Promise<Design> {
  const d: Design = { id: "flowtest01", createdAt: 0, market, lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [] };
  const c = { design: d, zhihuCalls: 2 };
  const sofa = (await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c)).data as { uid: string };
  await runTool("place_item", { item_id: "CAB-TV-OAK", room_id: "living", facing_uid: sofa.uid }, c);
  await runTool("place_item", { item_id: "TBL-COF-STN", room_id: "living", near_uid: sofa.uid }, c);
  await runTool("place_item", { item_id: "LMP-FLR-PAPER", room_id: "living", near_uid: sofa.uid }, c);
  await runTool("place_item", { item_id: "CHR-ARM-RAT", room_id: "living" }, c);
  const bed = (await runTool("place_item", { item_id: "BED-Q-OAK", room_id: "master" }, c)).data as { uid: string };
  await runTool("place_item", { item_id: "NS-OAK", room_id: "master", near_uid: bed.uid }, c);
  await runTool("place_item", { item_id: "WDR-2D-OAK", room_id: "master" }, c);
  assert.ok(d.placements.length >= 7, `placed ${d.placements.length}`);
  return d;
}

test("landed cost adds inland, insurance and assembly, gives a range and a local-retail comparison", async () => {
  const d = await sampleDesign();
  const b = computeBudget(d.placements, d.market);
  const parts = b.goodsCny + b.originCny + b.shippingCny + b.insuranceCny + b.dutyCny + b.taxCny + b.assemblyCny;
  assert.ok(Math.abs(parts - b.totalCny) < 0.05, "parts add up to the total");
  assert.ok(b.originCny >= 750 && b.insuranceCny >= 100 && b.assemblyCny > 0);
  assert.ok(b.lowLocal < b.totalLocal && b.totalLocal < b.highLocal, "total sits inside the range");
  assert.ok(b.retailLowLocal > b.totalLocal && b.savingPct > 0, `saving ${b.savingPct}%`);
  assert.equal(b.confidence, "sample");
});

test("container optimiser mixes 40HQ and 20GP", () => {
  assert.deepEqual(bestContainers(50, 9000, 16000), { c20: 0, c40: 1, cny: 16000 });
  assert.deepEqual(bestContainers(70, 9000, 16000), { c20: 1, c40: 1, cny: 25000 });
  assert.equal(bestContainers(10, 9000, 16000).c20, 1);
});

test("rule library: mattress sizes, humid wood, plant fibre, fragile stone, HDB shelter", async () => {
  const d = await sampleDesign();
  const issues = report(d).compliance;
  const size = issues.find((c) => c.kind === "size");
  assert.ok(size && /152×190/.test(size.message.en), "SG queen 152×190 suggested for a 150×200 frame");
  assert.ok(issues.some((c) => c.kind === "climate" && c.level === "info"));
  assert.ok(issues.some((c) => c.kind === "quarantine" && c.level === "info"));
  assert.ok(issues.some((c) => c.kind === "fragile"));
  assert.ok(issues.some((c) => c.kind === "local" && /shelter/.test(c.message.en)));
  const au = report({ ...d, market: "AU" }).compliance;
  assert.ok(au.some((c) => c.kind === "quarantine" && c.level === "warn"), "rattan is a warning for Australia");
  assert.ok(!au.some((c) => c.kind === "local"), "HDB note only for Singapore");
  const ae = report({ ...d, market: "AE", placements: [{ uid: "k", itemId: "BED-K-UPH", roomId: "master", x: 0, z: 0, rot: 0 }] }).compliance;
  assert.ok(!ae.some((c) => c.kind === "size"), "180×200 fits a UAE 180×200 mattress");
});

test("move-in timeline works backwards and flags late plans", () => {
  const b = { leadDays: 30, market: "SG" };
  const tl = buildTimeline(b, "2027-03-01", "2026-11-19");
  // 3 派送 + 4 清关 + 15 船期 + 5 集货 + 2 拖车 + 2 验货 + 30 生产 + 17 询价/比价/余量 = 78 天
  assert.equal(tl.totalDays, 78);
  assert.equal(tl.latestRfq, "2026-12-13");
  assert.equal(tl.latestOrder, "2026-12-30");
  const at = (step: string) => tl.milestones.find((m) => m.step === step)!.date;
  assert.ok(at("production") < at("qc") && at("qc") < at("warehouse") && at("warehouse") < at("depart"));
  assert.equal(tl.status, "ok");
  assert.equal(buildTimeline(b, "2026-12-01", "2026-11-19").status, "late");
  const open = buildTimeline(b, undefined, "2026-11-19");
  assert.equal(open.fromMoveIn, false);
  assert.equal(open.moveIn, "2027-02-05");
});

test("container pooling shares freight by volume", () => {
  const p = poolEstimate("Tengah Garden Vale", "SG", 6, [], 4);
  assert.equal(p.households, 4);
  assert.equal(p.hypothetical, true);
  assert.equal(p.cbm, 24);
  assert.equal(p.mode, "FCL");
  assert.ok(p.savingCny > 0 && Math.abs(p.myShareCny - p.groupCny / 4) < 0.01);
  const real = poolEstimate("x", "SG", 6, [10, 14]);
  assert.equal(real.hypothetical, false);
  assert.equal(real.cbm, 30);
});

test("fit to budget swaps the fewest pieces to get under the target and keeps placements valid", async () => {
  const d = await sampleDesign();
  const cur = computeBudget(d.placements, d.market).totalLocal;
  const v = fitBudget(d, cur * 0.85);
  assert.ok(v.reached && v.totalLocal <= cur * 0.85, `${v.totalLocal} <= ${cur * 0.85}`);
  assert.ok(v.swaps.length > 0);
  const fp = designFloorplan(d);
  for (const p of v.placements) assert.ok(validate(fp, v.placements.filter((q) => q.uid !== p.uid), p).ok, `${p.itemId} valid`);
  const up = fitBudget(d, cur * 1.5);
  assert.ok(up.totalLocal > cur && up.totalLocal <= cur * 1.5, "spare budget is used for upgrades");
  assert.equal(fitBudget(d, 1).reached, false);
});

test("RFQ: target price, local mattress size, natural fibre, fragile packing and reply link", async () => {
  const d = await sampleDesign();
  const rfqs = buildRfqs(d, { replyUrl: (no) => `https://example.test/q/${d.id}/${no.slice(-2)}` });
  const text = rfqs.map((r) => r.text).join("\n");
  assert.match(text, /目标出厂价/);
  assert.match(text, /Queen 152×190cm/);
  assert.match(text, /熏蒸或热处理证明/);
  assert.match(text, /打木架/);
  assert.match(text, /在线回价：请打开 https:\/\/example\.test\/q\/flowtest01\/01/);
  const bed = rfqs.flatMap((r) => r.lines).find((l) => l.item.id === "BED-Q-OAK")!;
  assert.equal(bed.target, 3390); // 3680 × 0.92 取整到 10
  assert.equal(bed.nameCN, "矮身橡木床 1.5米");
});

test("factory reply: parse a WeChat message, then catch the wrong total, high deposit and missing certificate", async () => {
  const d = await sampleDesign();
  const rfq = buildRfqs(d).find((r) => r.lines.some((l) => l.item.id === "LMP-FLR-PAPER"))!;
  const reply = `您好，${rfq.no} 报价如下：
LMP-FLR-PAPER 纸灯笼落地灯 ¥520/个
交期 20 天，50%定金，尾款发货前付清。
包装：五层瓦楞纸箱+珍珠棉
合计：600 元`;
  const raw = parseQuoteText(reply, rfq);
  const q = validateQuote(raw, rfq, "text");
  assert.equal(q.lines[0].unitCny, 520);
  assert.equal(q.leadDays, 20);
  assert.equal(q.deposit, 0.5);
  assert.equal(q.totalCny, 600);
  const rv = reviewQuote(q, rfq, "SG");
  assert.equal(rv.computedTotal, 520);
  const msgs = rv.issues.map((i) => `${i.level} ${i.message.en}`);
  assert.ok(msgs.some((m) => m.startsWith("risk") && /does not match/.test(m)), "total mismatch");
  assert.ok(msgs.some((m) => m.startsWith("risk") && /Deposit of 50%/.test(m)), "high deposit");
  assert.ok(msgs.some((m) => m.startsWith("risk") && /Safety Mark/.test(m)), "missing Safety Mark");
  assert.throws(() => validateQuote({ lines: [{ itemId: "NOT-IN-RFQ", unitCny: 1 }] }, rfq, "form"));
});

test("accepted quotes replace sample prices in the landed cost", async () => {
  const d = await sampleDesign();
  const rfq = buildRfqs(d)[0];
  const line = rfq.lines[0];
  const q = { ...validateQuote({ lines: [{ itemId: line.item.id, unitCny: line.item.priceCny - 100 }] }, rfq, "form"), accepted: true };
  const before = computeBudget(d.placements, d.market);
  const after = computeBudget(d.placements, d.market, [q]);
  assert.equal(Math.round(before.goodsCny - after.goodsCny), 100 * line.qty);
  assert.equal(after.confidence, "partial");
  assert.equal(after.quotedItems, line.qty);
});

test("QC and arrival checklists, and the share article", async () => {
  const d = await sampleDesign();
  const qc = qcChecklist(d).flatMap((s) => s.items);
  assert.ok(qc.find((i) => i.id === "BED-Q-OAK")!.checks.some((c) => /152×190/.test(c)));
  assert.ok(qc.find((i) => i.id === "LMP-FLR-PAPER")!.checks.some((c) => /Safety Mark/.test(c)));
  assert.equal(arrivalChecklist(d, "zh-Hans").length, 6);
  const zh = shareArticle({ ...d, notes: [{ query: "q", quote: "拼箱一定要问清楚目的港费用", author: "测试", url: "https://www.zhihu.com/answer/1", verified: true }] }, "zh-Hans");
  assert.match(zh.title, /新加坡/);
  assert.doesNotMatch(zh.title, /新加坡新加坡/); // 户型名带地名时不重复
  assert.doesNotMatch(shareArticle(d, "en").title, /Singapore.*in Singapore/);
  assert.match(zh.body, /本地中端零售同类约 SGD/);
  assert.match(zh.body, /> 拼箱一定要问清楚目的港费用/);
  assert.match(shareArticle(d, "en").body, /Landed cost/);
});

test("find similar: keywords give category, width and price; the catalog ranks a matching sofa first", () => {
  const h = hintFromText("Castlery Dawson 3-seater sofa, oak legs, W210, S$1,899");
  assert.equal(h.category, "sofa");
  assert.equal(h.widthCm, 210);
  assert.equal(h.priceLocal, 1899);
  assert.equal(h.material, "oak");
  const top = scoreCatalog(h)[0];
  assert.equal(top.item.category, "sofa");
  assert.equal(hintFromText("胡桃木 床头柜 宽45").category, "nightstand");
  assert.equal(hintFromText("IKEA desk lamp").category, "table_lamp");
});

test("Zhihu for & against: only verbatim quotes survive", async () => {
  const pool = [
    { id: "P-1", title: "", url: "https://zhihu.com/a/1", author: "甲", badge: "", votes: 0, text: "实木家具在潮湿地区一定要控制含水率，我家橡木桌三年没开裂。" },
    { id: "P-2", title: "", url: "https://zhihu.com/a/2", author: "乙", badge: "", votes: 0, text: "板材柜子环保等级做到 ENF 以后，其实比实木更稳定，不容易变形。" },
  ];
  const ok = await pickPerspectives("实木还是板材", pool, async () => JSON.stringify({ pro: { source: "P-1", quote: "我家橡木桌三年没开裂" }, con: { source: "P-2", quote: "其实比实木更稳定，不容易变形" } }));
  assert.deepEqual(ok.map((p) => p.stance), ["pro", "con"]);
  const made = await pickPerspectives("实木还是板材", pool, async () => JSON.stringify({ pro: { source: "P-1", quote: "实木永远不会开裂" }, con: { source: "P-2", quote: "其实比实木更稳定，不容易变形" } }));
  assert.deepEqual(made.map((p) => p.stance), ["con"], "a fabricated quote is dropped");
});

test("Simplified Chinese is complete and free of Cantonese wording", () => {
  const canto = /[嘅喺冇咗睇俾嚟佢啲嘢揀諗撳𨋢]|梳化|傢俬/;
  for (const [k, v] of Object.entries(T)) {
    const s = (v as Record<string, string>)["zh-Hans"];
    assert.ok(s, `T.${k} has zh-Hans`);
    assert.ok(!canto.test(s), `T.${k}: ${s}`);
  }
  for (const [k, v] of Object.entries(TOOL_LABEL)) assert.ok(v["zh-Hans"] && !canto.test(v["zh-Hans"]), `TOOL_LABEL.${k}`);
  for (const it of CATALOG) assert.ok(it.name["zh-Hans"] && !canto.test(it.name["zh-Hans"]), it.id);
  for (const m of MARKETS) assert.ok(m.name["zh-Hans"]);
});
