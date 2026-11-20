// 家庭成员（长者、婴幼儿、儿童、住家帮佣、猫狗）和美国儿童安全标准的单元测试。
// 运行：npx tsx --test scripts/household-members.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { runTool } from "../src/lib/agent/tools";
import { report } from "../src/lib/home/budget";
import { searchCatalog } from "../src/lib/home/catalog";
import { mergeHousehold, householdBrief } from "../src/lib/home/household";
import { HOUSEHOLD_TEMPLATES, applyTemplate, bedSleeps, hasTurningCircle, peopleOf, seatedOf, tightSpots, validMembers } from "../src/lib/home/members";
import { findItem } from "../src/lib/home/catalog";
import { buildRfqs } from "../src/lib/home/rfq";
import { GLOSSARY } from "../src/lib/home/glossary";
import { LANGS, type Design, type Household, type Placement, type Room } from "../src/lib/home/types";

type Ctx = { design: Design; zhihuCalls: number };

async function home(household: Household, market = "SG"): Promise<{ d: Design; c: Ctx }> {
  const d: Design = { id: "membertest1", createdAt: 0, market, lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [], household };
  const c = { design: d, zhihuCalls: 2 };
  const sofa = (await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c)).data as { uid: string };
  await runTool("place_item", { item_id: "CAB-TV-OAK", room_id: "living", facing_uid: sofa.uid }, c);
  const table = (await runTool("place_item", { item_id: "TBL-DIN-4", room_id: "living" }, c)).data as { uid: string };
  for (let i = 0; i < 4; i++) await runTool("place_item", { item_id: "CHR-DIN-WD", room_id: "living", near_uid: table.uid }, c);
  const bed = (await runTool("place_item", { item_id: "BED-Q-OAK", room_id: "master" }, c)).data as { uid: string };
  await runTool("place_item", { item_id: "NS-OAK", room_id: "master", near_uid: bed.uid }, c);
  await runTool("place_item", { item_id: "WDR-2D-OAK", room_id: "master" }, c);
  await runTool("place_item", { item_id: "BED-Q-PINE", room_id: "bed2" }, c);
  return { d, c };
}

const msgs = (d: Design, kind = "household") => report(d).compliance.filter((x) => x.kind === kind).map((x) => `${x.level} ${x.message.en}`);
const has = (list: string[], re: RegExp) => list.some((m) => re.test(m));
const uidOf = (d: Design, itemId: string) => d.placements.find((p) => p.itemId === itemId)!.uid;

// ---------- 成员表 ----------

test("members: validation keeps age bands, helper only for adults, people follows the list, null clears it", () => {
  const ms = validMembers([{ age: "senior", mobility: "walker", roomId: "master" }, { age: "child", helper: true }, { age: "alien" }, { age: "adult", helper: true, id: "m1" }, "x"])!;
  assert.deepEqual(ms.map((m) => [m.age, m.mobility, m.helper, m.roomId]), [["senior", "walker", undefined, "master"], ["child", undefined, undefined, undefined], ["adult", undefined, true, undefined]]);
  assert.equal(new Set(ms.map((m) => m.id)).size, 3, "ids stay unique");
  const h = mergeHousehold({ people: 2, guests: 6 }, { members: ms, cats: 2, dogs: 99 });
  assert.equal(h.people, 3);
  assert.equal(h.cats, 2);
  assert.equal(h.dogs, 10);
  assert.equal(peopleOf({ ...h, members: [...ms, { id: "b", age: "infant" }] }), 4);
  assert.equal(seatedOf({ ...h, members: [...ms, { id: "b", age: "infant" }] }), 3, "babies do not need a dining or sofa seat");
  assert.equal(mergeHousehold(h, { members: null }).members, undefined);
  assert.match(householdBrief(h), /older person \(65\+\), uses a walker, sleeps in master; .*live-in helper; 2 cats/);
});

test("members: templates fill the members and pets but keep habits", () => {
  for (const t of HOUSEHOLD_TEMPLATES) for (const l of LANGS) assert.ok(t.label[l], `${t.id} ${l}`);
  const h = applyTemplate({ guests: 10, floorSeating: true, cats: 1 }, "three-gen-helper");
  assert.equal(h.members!.length, 6);
  assert.equal(h.people, 6);
  assert.equal(h.members!.filter((m) => m.helper).length, 1);
  assert.equal(h.guests, 10);
  assert.equal(h.floorSeating, true);
  assert.equal(h.cats, undefined, "the template has no cat");
  assert.equal(applyTemplate({}, "pet-couple").cats, 1);
});

test("members: catalog has the new pieces with seat heights, arms and sleeping places", () => {
  assert.deepEqual(searchCatalog({ category: "armchair", minSeatH: 0.45, arms: true }).map((x) => x.id), ["CHR-ARM-HI"]);
  assert.deepEqual(searchCatalog({ category: "bed", minSeatH: 0.5 }).map((x) => x.id).sort(), ["BED-D-MT", "BED-K-UPH", "BED-Q-HI"]);
  assert.ok(searchCatalog({ category: "sofa", minSeatH: 0.45, arms: true }).some((x) => x.id === "SOF-HI-3"));
  assert.equal(bedSleeps(findItem("BED-Q-OAK")!), 2);
  assert.equal(bedSleeps(findItem("BED-S-90")!), 1);
  assert.equal(bedSleeps(findItem("BED-BUNK")!), 2);
  assert.equal(bedSleeps(findItem("CRIB-WD")!), 0);
  for (const id of ["SOF-HI-3", "CHR-ARM-HI", "BED-Q-HI", "BED-S-90", "BED-BUNK", "CRIB-WD", "DSK-KID", "WDR-NARROW"]) for (const l of LANGS) assert.ok(findItem(id)!.name[l], `${id} ${l}`);
});

// ---------- 床位 ----------

test("beds: every person except babies needs a place to sleep, checked per room when rooms are set", async () => {
  const { d, c } = await home(applyTemplate({}, "three-gen"));
  assert.ok(has(msgs(d), /^warn 5 people \(not counting babies\) but the beds sleep 4/));
  await runTool("place_item", { item_id: "BED-S-90", room_id: "bed3" }, c);
  assert.ok(!has(msgs(d), /not counting babies/));
  d.household!.members = d.household!.members!.map((m) => (m.age === "senior" ? { ...m, roomId: "bed3" } : m));
  assert.ok(has(msgs(d), /^warn Bedroom 3: 2 people sleep here but the beds sleep 1/), msgs(d).join("\n"));
  // 婴儿：没有婴儿床时提醒，放了就消失
  d.household = applyTemplate({}, "young-family");
  assert.ok(has(msgs(d), /^info Baby: no crib yet/));
  await runTool("place_item", { item_id: "CRIB-WD", room_id: "master" }, c);
  assert.ok(!has(msgs(d), /no crib yet/));
});

// ---------- 长者 ----------

test("seniors: low sofa and low bed are flagged; a high-seat armchair and a raised bed clear them", async () => {
  const h: Household = { members: [{ id: "a", age: "adult" }, { id: "b", age: "senior", roomId: "master" }] };
  const { d, c } = await home(h);
  let m = msgs(d);
  assert.ok(has(m, /^warn Older members: the living-room seats are low \(Oak-frame 3-seat sofa, linen, seat 42 cm\)/), m.join("\n"));
  assert.ok(has(m, /^warn Master bedroom: Low oak platform bed, queen 1.5m sleeps at about 36 cm/), m.join("\n"));
  assert.ok(has(m, /^info For older members: grab bars/));
  await runTool("place_item", { item_id: "CHR-ARM-HI", room_id: "living" }, c);
  assert.equal((await runTool("replace_item", { uid: uidOf(d, "BED-Q-OAK"), item_id: "BED-Q-HI" }, c)).ok, true);
  m = msgs(d);
  assert.ok(!has(m, /seats are low/), m.join("\n"));
  assert.ok(!has(m, /sleeps at about/), m.join("\n"));
  // 美国用户看到英寸
  d.market = "US";
  await runTool("replace_item", { uid: uidOf(d, "BED-Q-HI"), item_id: "BED-Q-OAK" }, c);
  assert.ok(has(msgs(d), /sleeps at about 14 in\. For an older person 17\.5 in–21\.5 in/), msgs(d).join("\n"));
  // 地坐和长者冲突
  d.household = { ...h, floorSeating: true };
  assert.ok(has(msgs(d), /^info Floor seating with older members/));
});

const square = (w: number, l: number): Room => ({ id: "r", kind: "bedroom", area: w * l, name: { en: "Test room", "zh-Hans": "测试房", "zh-Hant": "測試房", ja: "テスト" }, polygon: [{ x: 0, z: 0 }, { x: w, z: 0 }, { x: w, z: l }, { x: 0, z: l }] });
const put = (uid: string, itemId: string, x: number, z: number, rot: number): Placement => ({ uid, itemId, roomId: "r", x, z, rot });

test("walkways: clearance beside the bed and in front of cupboards; wheelchair turning circle", () => {
  const room = square(3, 3.2);
  const bed = put("bed", "BED-Q-OAK", 0.82, 1.07, 0); // 床头靠 z=0 的墙，右侧到墙 1.38 米
  const wardrobe = put("w", "WDR-2D-OAK", 2.68, 1.0, 270); // 靠右墙，柜门朝床
  const tight = tightSpots(room, [bed, wardrobe], 0.9);
  assert.deepEqual(tight.map((x) => [x.it.id, x.clear]), [["WDR-2D-OAK", 0.76]], "the bed still has its open side");
  assert.equal(tightSpots(room, [bed], 0.9).length, 0);
  const big = square(3.5, 3.2);
  assert.equal(hasTurningCircle(big, [bed]), true);
  assert.equal(hasTurningCircle(big, [bed, put("w", "WDR-SL-WHT", 3.18, 1.3, 270)]), false);
});

test("walkways: a wheelchair user in a furnished flat gets walkway and turning checks", async () => {
  const { d } = await home({ members: [{ id: "a", age: "adult" }, { id: "b", age: "senior", mobility: "wheelchair" }] });
  const m = msgs(d);
  assert.ok(has(m, /^info Tell Kanshan which room the family member using a wheelchair sleeps in/));
  d.household!.members![1].roomId = "master";
  const m2 = msgs(d);
  assert.ok(!has(m2, /Tell Kanshan which room/));
  // 只要求检查跑过、提示里写明房间；具体哪件太窄取决于自动摆放
  for (const x of m2.filter((s) => /wheelchair/.test(s))) assert.match(x, /Living \/ Dining|Master bedroom/);
});

// ---------- 儿童 ----------

test("children: anti-tip, table corners, bunk bed and desks", async () => {
  const { d, c } = await home(applyTemplate({}, "young-family"));
  const m = msgs(d);
  assert.ok(has(m, /^warn Children at home: 1 tall piece \(2-door oak wardrobe 1.2m\) can tip over/), m.join("\n"));
  assert.ok(has(m, /^info Toddler-height corners: .*Oak dining table for 4/));
  assert.ok(has(m, /^info 1 school-age child, 0 desks in the plan/));
  assert.ok(!has(m, /Older members|grab bars/), "no senior advice without seniors");
  await runTool("place_item", { item_id: "DSK-KID", room_id: "bed3" }, c);
  await runTool("place_item", { item_id: "BED-BUNK", room_id: "bed2" }, c);
  const m2 = msgs(d);
  assert.ok(!has(m2, /school-age/));
  assert.ok(has(m2, /^info Bunk bed: the top bunk is not for children under 6/));
  const rfq = buildRfqs(d).map((r) => r.text).join("\n");
  assert.match(rfq, /「WDR-2D-OAK」：买家家里有小孩，请随货附防倾倒固定件/);
  assert.match(rfq, /「TBL-DIN-4」：买家家里有小孩，外露直角请做 R≥10mm 圆角/);
  assert.match(rfq, /「BED-BUNK」：儿童睡具，请使用水性漆/);
});

// ---------- 住家帮佣 ----------

test("helper: choose a room, add storage, and the HDB shelter warning", async () => {
  const { d, c } = await home(applyTemplate({}, "three-gen-helper"));
  assert.ok(has(msgs(d), /^info Live-in helper: choose the room .*Ministry of Manpower/));
  d.household!.members = d.household!.members!.map((m) => (m.helper ? { ...m, roomId: "bed3" } : m));
  await runTool("place_item", { item_id: "BED-S-90", room_id: "bed3" }, c);
  assert.ok(has(msgs(d), /^info Bedroom 3 \(helper's room\): add a wardrobe/));
  await runTool("place_item", { item_id: "WDR-NARROW", room_id: "bed3" }, c);
  assert.ok(!has(msgs(d), /helper's room/));
  d.electric = { shelterRoomId: "bed3" } as Design["electric"];
  assert.ok(has(msgs(d), /^warn Bedroom 3 is the household shelter: no drilling/));
  d.market = "HK";
  d.electric = undefined;
  d.household!.members = d.household!.members!.map((m) => (m.helper ? { ...m, roomId: undefined } : m));
  assert.ok(has(msgs(d), /Labour Department/));
});

// ---------- 猫狗 ----------

test("pets: cats flag scratch-prone fabrics; the scratch-resistant sofa clears the sofa", async () => {
  const { d, c } = await home({ ...applyTemplate({}, "pet-couple") });
  let m = msgs(d);
  assert.ok(has(m, /^warn Cats: Oak-frame 3-seat sofa, linen.*litter box/), m.join("\n"));
  await runTool("replace_item", { uid: uidOf(d, "SOF-JP-3"), item_id: "SOF-HI-3" }, c);
  m = msgs(d);
  assert.ok(!m.some((x) => /Cats: .*Oak-frame 3-seat sofa/.test(x)));
  assert.ok(has(m, /Cats: Wishbone-style oak chair/), "paper-cord chairs are still at risk");
  assert.match(buildRfqs(d).map((r) => r.text).join("\n"), /「CHR-DIN-WD」：买家养猫，请提供防猫抓科技布面料选项/);
  d.household = { members: d.household!.members, dogs: 1 };
  await runTool("replace_item", { uid: uidOf(d, "SOF-HI-3"), item_id: "SOF-JP-3" }, c);
  assert.ok(has(msgs(d), /^info Dogs: .*low-pile rugs/));
});

// ---------- 美国儿童安全标准 ----------

test("US: STURDY for wardrobes, CPC for cribs and bunk beds, written into the RFQ", async () => {
  const { d, c } = await home({}, "US");
  await runTool("place_item", { item_id: "CRIB-WD", room_id: "bed2" }, c);
  await runTool("place_item", { item_id: "BED-BUNK", room_id: "bed3" }, c);
  const local = msgs(d, "local");
  assert.ok(has(local, /^warn 2-door oak wardrobe 1.2m: in the US, clothing storage 27 in or taller must meet the STURDY/));
  assert.ok(has(local, /^warn Convertible solid-wood crib: in the US, full-size cribs must meet 16 CFR 1220/));
  assert.ok(has(local, /^warn Solid pine bunk bed 0.9m, full guard rails: in the US, bunk beds must meet 16 CFR 1513/));
  assert.equal(msgs({ ...d, market: "SG" }, "local").filter((x) => /16 CFR/.test(x)).length, 0, "only for the US");
  const rfq = buildRfqs(d).map((r) => r.text).join("\n");
  assert.match(rfq, /STURDY 防倾倒标准（16 CFR 1261/);
  assert.match(rfq, /婴儿床须符合 16 CFR 1220.*儿童产品证书（CPC）/);
  assert.match(rfq, /上下铺须符合 16 CFR 1513/);
});

// ---------- 智能体工具 ----------

test("set_household: saves members from the conversation, drops unknown rooms, and returns the checks", async () => {
  const { d, c } = await home({});
  const r = await runTool("set_household", {
    members: [{ age: "adult" }, { age: "adult" }, { age: "senior", mobility: "walker", room_id: "bed2" }, { age: "infant", room_id: "nope" }],
    cats: 1,
  }, c);
  assert.equal(r.ok, true);
  assert.deepEqual(d.household!.members!.map((m) => [m.age, m.mobility, m.roomId]), [["adult", undefined, undefined], ["adult", undefined, undefined], ["senior", "walker", "bed2"], ["infant", undefined, undefined]]);
  assert.equal(d.household!.people, 4);
  assert.equal(d.household!.cats, 1);
  const checks = (r.data as { checks: { message: string }[] }).checks.map((x) => x.message);
  assert.ok(checks.some((x) => /Older members/.test(x)) && checks.some((x) => /no crib yet/.test(x)) && checks.some((x) => /Cats:/.test(x)), checks.join("\n"));
  const s = (await runTool("search_catalog", { categories: ["armchair"], min_seat_height_m: 0.45, arms: true }, c)).data as { item_id: string; seat_height: string }[];
  assert.deepEqual(s.map((x) => [x.item_id, x.seat_height]), [["CHR-ARM-HI", "48 cm"]]);
});

test("glossary: anti-tip and CPC are explained in four languages", () => {
  for (const id of ["antitip", "cpc"]) {
    const t = GLOSSARY.find((x) => x.id === id)!;
    for (const l of LANGS) assert.ok(t.plain[l] && t.label[l], `${id} ${l}`);
  }
});

test("variants: the money-saving version keeps senior-friendly heights, arms and sleeping places", async () => {
  const { makeVariant } = await import("../src/lib/home/variants");
  const { d, c } = await home({ members: [{ id: "a", age: "senior" }] });
  await runTool("replace_item", { uid: uidOf(d, "BED-Q-OAK"), item_id: "BED-Q-HI" }, c);
  await runTool("place_item", { item_id: "CHR-ARM-HI", room_id: "living" }, c);
  const save = makeVariant(d, "save");
  for (const p of save.placements) {
    const before = findItem(d.placements.find((q) => q.uid === p.uid)!.itemId)!;
    const after = findItem(p.itemId)!;
    if ((before.seatH ?? 0) >= 0.45) assert.ok((after.seatH ?? 0) >= 0.45, `${before.id} → ${after.id}`);
    if (before.arms) assert.ok(after.arms, `${before.id} → ${after.id}`);
    if (before.shape === "bed") assert.ok(bedSleeps(after) >= bedSleeps(before), `${before.id} → ${after.id}`);
  }
});
