import test from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_FREIGHT_QUOTE, parseFreightText, reviewFreightQuote } from "../src/lib/home/freightQuote";
import { swatchRequest } from "../src/lib/home/checklists";
import { runTool } from "../src/lib/agent/tools";
import type { Design } from "../src/lib/home/types";

function sampleDesign(): Design {
  return {
    id: "fqtest01",
    createdAt: Date.now(),
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    placements: [
      { uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 2.0, z: 0.5, rot: 0 },
      { uid: "p2", itemId: "BED-Q-OAK", roomId: "master", x: 2.0, z: 6.0, rot: 0 },
      { uid: "p3", itemId: "WDR-2D-OAK", roomId: "master", x: 0.6, z: 5.0, rot: 0 },
    ],
    messages: [],
    notes: [],
  };
}

test("parseFreightText and reviewFreightQuote catch inflated CBM, wrong total, raw wood crate and hidden SG fees", () => {
  const parsed = parseFreightText(SAMPLE_FREIGHT_QUOTE);
  assert.equal(parsed.currency, "CNY");
  assert.equal(parsed.quotedCbm, 9.8);
  assert.equal(parsed.ratePerCbm, 680);
  assert.equal(parsed.statedTotal, 9100);
  assert.equal(parsed.lines.length, 4);

  const review = reviewFreightQuote({ id: "q1", createdAt: 1, parser: "rules", text: SAMPLE_FREIGHT_QUOTE, ...parsed }, 6.0, "SG");
  assert.equal(review.sum, 8614);
  assert.ok(review.cbmDiffPct && review.cbmDiffPct > 50, "should compute CBM inflation %");
  assert.ok(review.cbmFollowupCN && review.cbmFollowupCN.includes("卷尺"), "should generate CN tape-measure follow-up");

  const msgs = review.issues.map((i) => i.message.en).join("\n");
  assert.match(msgs, /Total doesn't match/);
  assert.match(msgs, /inflated CBM/);
  assert.match(msgs, /GST/);
  assert.match(msgs, /void deck/i);
  assert.match(msgs, /disposal/i);
  assert.match(msgs, /ISPM-15/);
});

test("reviewFreightQuote gives clean result when CBM, total and terms are transparent", () => {
  const clean = `靠谱专线 — SG DDP 报价
1. 海运拼箱（含 9% GST 双清包税、电梯送货上门、拆木架带走垃圾、免熏蒸夹板） 4.2 方 @ ¥880/方 = ¥3,696
合计：¥3,696`;
  const parsed = parseFreightText(clean);
  const review = reviewFreightQuote({ id: "q2", createdAt: 1, parser: "rules", text: clean, ...parsed }, 4.0, "SG");
  assert.equal(review.issues.filter((i) => i.level === "risk" || i.level === "warn").length, 0);
  assert.equal(review.cbmFollowupCN, undefined);
});

test("agent tool review_freight_quote saves quote on design without changing placements", async () => {
  const d = sampleDesign();
  const prevKey = process.env.LLM_API_KEY;
  process.env.LLM_API_KEY = "";
  try {
    const out = await runTool("review_freight_quote", { text: SAMPLE_FREIGHT_QUOTE }, { design: d, zhihuCalls: 2 });
    assert.equal(out.ok, true);
    assert.equal(d.freightQuotes?.length, 1);
    assert.equal(d.placements.length, 3);
    assert.ok(Array.isArray((out.data as { issues?: unknown[] }).issues));
  } finally {
    if (prevKey !== undefined) process.env.LLM_API_KEY = prevKey;
  }
});

test("swatchRequest generates Chinese WeChat message grouped by factory", () => {
  const d = sampleDesign();
  const reqs = swatchRequest(d);
  assert.equal(reqs.length, 1);
  assert.match(reqs[0].text, /色卡|小样/);
  assert.match(reqs[0].text, /新加坡/);
  assert.match(reqs[0].text, /E0 \/ ENF/);
});
