// 指北针：角度校验、文字说明、换户型时清掉、礼拜空地提示随之变化。
// 运行：npx tsx --test scripts/north.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { normNorth, northBrief, northText } from "../src/lib/home/north";
import { applyConversationPlan } from "../src/lib/home/conversation";
import { checkHousehold } from "../src/lib/home/household";
import { PRESETS } from "../src/lib/home/presets";
import { LANGS, type Design } from "../src/lib/home/types";

test("north: angles are normalised to whole degrees 0–359", () => {
  assert.equal(normNorth(0), 0);
  assert.equal(normNorth(360), 0);
  assert.equal(normNorth(-90), 270);
  assert.equal(normNorth(45.4), 45);
  assert.equal(normNorth("725"), 5);
  for (const bad of [undefined, null, "", "north", NaN, Infinity, {}]) assert.equal(normNorth(bad), undefined);
});

test("north: plain description in four languages, and the agent brief", () => {
  assert.equal(northText(0, "en"), "North is up on the plan (0° clockwise)");
  assert.equal(northText(90, "zh-Hans"), "北在图的右方（顺时针 90°）");
  assert.equal(northText(225, "zh-Hant"), "北喺圖嘅左下方（順時針 225°）");
  assert.equal(northText(315, "ja"), "北は図の左上（時計回り 315°）");
  assert.equal(northText(300, "en"), "North is to the upper left on the plan (300° clockwise)");
  assert.equal(northText(340, "en"), "North is up on the plan (340° clockwise)", "nearest of eight directions");
  for (const l of LANGS) assert.ok(northText(undefined, l).length > 0);
  assert.match(northBrief(undefined), /not set/);
  assert.equal(northBrief(30), "north points 30° clockwise from the top of the plan");
});

test("north: replacing the floor plan clears the north arrow and the rooms people sleep in", () => {
  const d: Design = {
    id: "northtest1", createdAt: 0, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [],
    north: 120, household: { members: [{ id: "a", age: "senior", roomId: "master" }, { id: "b", age: "adult" }], guests: 6 },
  };
  applyConversationPlan(d, PRESETS.find((p) => p.id === "sg-condo-2br")!, false);
  assert.equal(d.north, undefined);
  assert.deepEqual(d.household!.members, [{ id: "a", age: "senior" }, { id: "b", age: "adult" }]);
  assert.equal(d.household!.guests, 6);
});

test("north: the prayer-area advice points to the north arrow once it is set", () => {
  const base = { placements: [{ uid: "s", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 }], floorplanId: "sg-hdb-4rm", units: "metric" as const, household: { people: 2, prayerSpace: true } };
  const unset = checkHousehold(base).map((x) => x.message.en).join(" ");
  assert.match(unset, /no compass bearing yet \(set the north arrow on the floor plan\)/);
  const set = checkHousehold({ ...base, north: 90 }).map((x) => x.message["zh-Hans"]).join(" ");
  assert.match(set, /按户型图上的指北针判断朝向/);
});
