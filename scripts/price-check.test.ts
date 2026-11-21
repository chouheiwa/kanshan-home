// 回合结束时强制算价格：什么时候要补算、价格小结的四种语言和入住日提醒。
// 运行：npx tsx --test scripts/price-check.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { needsPriceCheck, priceFooter } from "../src/lib/agent/priceCheck";
import { computeBudget } from "../src/lib/home/budget";
import { buildTimeline } from "../src/lib/home/timeline";
import { LANGS, type Placement } from "../src/lib/home/types";

const ok = (name: string) => ({ name, ok: true });
const fail = (name: string) => ({ name, ok: false });

test("price check: needed only when furniture changed after the last price check", () => {
  assert.equal(needsPriceCheck([]), false, "nothing happened");
  assert.equal(needsPriceCheck([ok("search_catalog"), ok("zhihu_experience")]), false, "read-only turn");
  assert.equal(needsPriceCheck([ok("place_items")]), true, "placed but never priced");
  assert.equal(needsPriceCheck([ok("place_items"), ok("get_budget")]), false, "priced after placing");
  assert.equal(needsPriceCheck([ok("get_budget"), ok("replace_item")]), true, "changed again after pricing");
  assert.equal(needsPriceCheck([ok("place_item"), fail("get_budget")]), true, "a failed price check does not count");
  assert.equal(needsPriceCheck([fail("place_item"), fail("replace_item")]), false, "nothing actually changed");
  assert.equal(needsPriceCheck([ok("get_budget"), ok("move_item"), ok("set_finishes")]), false, "moving or repainting does not change the price");
  for (const name of ["remove_item", "clear_room"]) assert.equal(needsPriceCheck([ok(name)]), true, name);
});

const placements: Placement[] = [
  { uid: "a", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 },
  { uid: "b", itemId: "TBL-COF-OAK", roomId: "living", x: 0, z: 1, rot: 0 },
  { uid: "c", itemId: "BED-Q-OAK", roomId: "master", x: 0, z: 0, rot: 0 },
];

test("price check: footer uses the program's numbers in every language", () => {
  const b = computeBudget(placements, "SG");
  const total = Math.round(b.totalLocal).toLocaleString("en");
  const en = priceFooter({ placements, market: "SG" }, "en")!;
  assert.match(en, /^\*\*Landed cost \(checked by the system\):\*\* SGD /);
  assert.ok(en.includes(`SGD ${total} for 3 items`), en);
  assert.ok(en.includes(`${b.savingPct}% less`), en);
  assert.ok(!/RFQ/.test(en), "no move-in date, so no RFQ deadline");
  const zh = priceFooter({ placements, market: "SG" }, "zh-Hans")!;
  assert.ok(zh.startsWith("**到岸价（系统核算）**："), zh);
  assert.ok(zh.includes(`SGD ${total}，共 3 件`), zh);
  for (const l of LANGS) assert.ok(priceFooter({ placements, market: "SG" }, l)!.includes(total), l);
});

test("price check: move-in date adds the latest RFQ date, or says it is already late", () => {
  const b = computeBudget(placements, "SG");
  const today = "2026-11-21";
  const far = buildTimeline(b, "2027-12-01", today);
  assert.ok(priceFooter({ placements, market: "SG", moveIn: "2027-12-01" }, "zh-Hans", today)!.includes(`最晚 ${far.latestRfq} 发询价单`));
  const soon = buildTimeline(b, "2026-12-15", today);
  assert.ok(soon.slackDays < 0);
  const late = priceFooter({ placements, market: "SG", moveIn: "2026-12-15" }, "en", today)!;
  assert.match(late, new RegExp(`${-soon.slackDays} days past the latest RFQ date \\(${soon.latestRfq}\\)`));
});

test("price check: nothing to say for an empty plan", () => {
  assert.equal(priceFooter({ placements: [], market: "SG" }, "en"), null);
  assert.equal(priceFooter({ placements: [{ uid: "x", itemId: "NOPE", roomId: "living", x: 0, z: 0, rot: 0 }], market: "SG" }, "en"), null);
});
