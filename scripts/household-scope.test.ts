// 按房间使用智能体、家庭画像、术语白话、尺寸单位的单元测试。
// 运行：npx tsx --test scripts/household-scope.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { runTool } from "../src/lib/agent/tools";
import { validRooms } from "../src/lib/agent/agent";
import { GET as getVariants, POST as postVariants } from "../src/app/api/designs/[id]/variants/route";
import * as store from "../src/lib/home/store";
import { report } from "../src/lib/home/budget";
import { CATALOG, findItem, searchCatalog } from "../src/lib/home/catalog";
import { checkHousehold, freeArea, mergeHousehold } from "../src/lib/home/household";
import { fitBudget, makeVariant } from "../src/lib/home/variants";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { GLOSSARY, splitTerms, termsIn } from "../src/lib/home/glossary";
import { buildRfqs } from "../src/lib/home/rfq";
import { bigInputOf, defaultUnits, fmtArea, fmtCm, fmtDims, fmtLen, fmtRoomLen, fmtVolume, inputOf, metresFrom, metresFromBig, unitsOf } from "../src/lib/home/units";
import { LANGS, type Design } from "../src/lib/home/types";

async function home(market = "SG"): Promise<{ d: Design; c: { design: Design; zhihuCalls: number; rooms?: string[] } }> {
  const d: Design = { id: "scopetest1", createdAt: 0, market, lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [] };
  const c = { design: d, zhihuCalls: 2 };
  const sofa = (await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c)).data as { uid: string };
  await runTool("place_item", { item_id: "CAB-TV-OAK", room_id: "living", facing_uid: sofa.uid }, c);
  const table = (await runTool("place_item", { item_id: "TBL-DIN-4", room_id: "living" }, c)).data as { uid: string };
  for (let i = 0; i < 4; i++) await runTool("place_item", { item_id: "CHR-DIN-WD", room_id: "living", near_uid: table.uid }, c);
  const bed = (await runTool("place_item", { item_id: "BED-Q-OAK", room_id: "master" }, c)).data as { uid: string };
  await runTool("place_item", { item_id: "NS-OAK", room_id: "master", near_uid: bed.uid }, c);
  await runTool("place_item", { item_id: "WDR-2D-OAK", room_id: "master" }, c);
  await runTool("place_item", { item_id: "BED-Q-PINE", room_id: "bed2" }, c);
  assert.ok(d.placements.length >= 10, `placed ${d.placements.length}`);
  return { d, c };
}

// ---------- 尺寸单位 ----------

test("units: metric and imperial formatting, defaults by market, and input round-trips", () => {
  assert.equal(fmtDims([2.1, 0.88, 0.8], "metric"), "210×88×80 cm");
  assert.equal(fmtDims([2.1, 0.88, 0.8], "imperial"), "82.5 × 34.5 × 31.5 in");
  assert.equal(fmtLen(0.9, "imperial"), "35.5 in");
  assert.equal(fmtCm([152, 203], "imperial"), "60 × 80 in"); // 美国 Queen 床垫
  assert.equal(fmtRoomLen(4.2, "metric"), "4.2 m");
  assert.equal(fmtRoomLen(4.2, "imperial"), "13′ 9″");
  assert.equal(fmtRoomLen(3.048, "imperial"), "10′");
  assert.equal(fmtArea(97, "imperial"), "1,044 sq ft");
  assert.equal(fmtArea(97, "metric"), "97 m²");
  assert.equal(fmtVolume(6.2, "imperial"), "6.2 m³ (219 ft³)");
  assert.equal(defaultUnits("US"), "imperial");
  assert.equal(defaultUnits("SG"), "metric");
  assert.equal(unitsOf({ market: "US", units: "metric" }), "metric");
  assert.equal(inputOf(0.9, "metric"), 90);
  assert.ok(Math.abs(metresFrom(inputOf(0.9, "imperial"), "imperial") - 0.9) < 0.01);
  assert.ok(Math.abs(metresFromBig(bigInputOf(9.6, "imperial"), "imperial") - 9.6) < 0.02);
});

test("units: compliance messages follow the home's units (US mattress and door sizes in inches)", async () => {
  const { d } = await home();
  const us = report({ ...d, market: "US", access: { doorW: 0.8, doorH: 2.1, liftDoorW: 0.8, liftDepth: 1.2, liftH: 2.2 } }).compliance;
  const bed = us.find((x) => x.kind === "size")!;
  assert.match(bed.message.en, /Queen 60 × 80 in/);
  assert.doesNotMatch(bed.message.en, / cm/);
  const door = us.find((x) => x.kind === "access")!;
  assert.match(door.message.en, / in door/);
  const sg = report(d).compliance.find((x) => x.kind === "size")!;
  assert.match(sg.message.en, /Queen 152×190 cm/);
  // 美国用户的询价单仍按厘米写给工厂，但附上英寸
  assert.match(buildRfqs({ ...d, market: "US" }).map((r) => r.text).join("\n"), /152×203cm（60 × 80 in）/);
});

// ---------- 按房间使用智能体 ----------

test("room scope: tools refuse to change furniture outside the selected rooms", async () => {
  const { d } = await home();
  const c = { design: d, zhihuCalls: 2, rooms: ["master"] };
  const livingSofa = d.placements.find((p) => p.itemId === "SOF-JP-3")!;
  const masterBed = d.placements.find((p) => p.itemId === "BED-Q-OAK")!;
  const before = JSON.stringify(d.placements.filter((p) => p.roomId !== "master"));

  for (const [name, args] of [
    ["place_item", { item_id: "LMP-FLR-LINEN", room_id: "living" }],
    ["move_item", { uid: livingSofa.uid, room_id: "living" }],
    ["move_item", { uid: masterBed.uid, room_id: "bed2" }],
    ["replace_item", { uid: livingSofa.uid, item_id: "SOF-PINE-3" }],
    ["remove_item", { uid: livingSofa.uid }],
  ] as const) {
    const r = await runTool(name, args, c);
    assert.equal(r.ok, false, `${name} should be refused`);
    assert.match(JSON.stringify(r.data), /limited to rooms master/);
  }
  assert.equal(JSON.stringify(d.placements.filter((p) => p.roomId !== "master")), before, "other rooms untouched");

  assert.equal((await runTool("replace_item", { uid: masterBed.uid, item_id: "BED-Q-WAL" }, c)).ok, true);
  assert.equal((await runTool("place_item", { item_id: "LMP-TBL-LINEN", room_id: "master" }, c)).ok, true);
  const fp = (await runTool("get_floorplan", {}, c)).data as { rooms: { room_id: string; in_selected_rooms?: boolean }[]; selected_rooms: string[] };
  assert.deepEqual(fp.selected_rooms, ["master"]);
  assert.equal(fp.rooms.find((r) => r.room_id === "master")!.in_selected_rooms, true);
  assert.equal(fp.rooms.find((r) => r.room_id === "living")!.in_selected_rooms, false);
  const budget = (await runTool("get_budget", {}, c)).data as { selected_rooms: { items: number; goods_local: number } };
  assert.ok(budget.selected_rooms.items >= 3 && budget.selected_rooms.goods_local > 0);
});

test("room scope: budget and premium swaps stay inside the selected rooms", async () => {
  const { d } = await home();
  const outside = (ps: Design["placements"]) => JSON.stringify(ps.filter((p) => p.roomId !== "bed2").map((p) => [p.uid, p.itemId]).sort());
  const prem = makeVariant(d, "premium", ["bed2"]);
  assert.ok(prem.swaps.length > 0);
  assert.equal(outside(prem.placements), outside(d.placements));
  assert.ok(prem.swaps.every((s) => d.placements.find((p) => p.uid === s.uid)!.roomId === "bed2"));
  const fit = fitBudget(d, 1, ["living"]);
  assert.ok(fit.swaps.every((s) => d.placements.find((p) => p.uid === s.uid)!.roomId === "living"));
  assert.ok(fitBudget(d, 1).swaps.length > fit.swaps.length, "whole-home fit swaps more");
});

test("room scope: only rooms that exist are kept; selecting every room means the whole home", async () => {
  const { d } = await home();
  assert.deepEqual(validRooms(d, ["master", "nope", "master", 3]), ["master"]);
  assert.equal(validRooms(d, loadFloorplan("sg-hdb-4rm").rooms.map((r) => r.id)), undefined);
  assert.equal(validRooms(d, []), undefined);
  assert.equal(validRooms({ ...d, awaitingFloorplan: true }, ["master"]), undefined);
});

// ---------- 家庭画像 ----------

test("household: profile validation keeps only known habits", () => {
  const h = mergeHousehold(undefined, { people: "8", guests: 120, shoes: -3, floorSeating: true, prayerSpace: "yes", religion: "x" } as Record<string, unknown>);
  assert.deepEqual(h, { people: 8, guests: 40, shoes: 0, floorSeating: true });
  assert.deepEqual(mergeHousehold(h, { people: null, altar: true }), { guests: 40, shoes: 0, floorSeating: true, altar: true });
});

test("household: a big family flags the small table, sofa and shoe storage; bigger pieces clear the checks", async () => {
  const { d, c } = await home();
  d.household = { people: 8, guests: 12, heavyCooking: true };
  const msgs = report(d).compliance.filter((x) => x.kind === "household").map((x) => `${x.level} ${x.message.en}`);
  assert.ok(msgs.some((m) => /^warn The dining table seats 4, but 8 people/.test(m)), "table too small");
  assert.ok(msgs.some((m) => /^warn Living-room seating for 3/.test(m)), "sofa too small");
  assert.ok(msgs.some((m) => /^warn Shoe storage for 0 pairs, but the family has about 64 \(estimated/.test(m)), "shoes estimated at 8 a person");
  assert.ok(msgs.some((m) => /^info Heavy cooking: .*fabric piece/.test(m)), "linen sofa near the kitchen");

  // 换成 8 人餐桌、L 形沙发，加高鞋柜
  const table = d.placements.find((p) => p.itemId === "TBL-DIN-4")!;
  for (const ch of d.placements.filter((p) => p.itemId === "CHR-DIN-WD")) await runTool("remove_item", { uid: ch.uid }, c);
  assert.equal((await runTool("replace_item", { uid: table.uid, item_id: "TBL-DIN-8" }, c)).ok, true);
  const big = d.placements.find((p) => p.itemId === "TBL-DIN-8")!;
  let chairs = 0;
  for (let i = 0; i < 8; i++) if ((await runTool("place_item", { item_id: "CHR-DIN-VEL", room_id: "living", near_uid: big.uid }, c)).ok) chairs++;
  assert.ok(chairs >= 8, `${chairs} chairs around the 8-seat table`);
  const sofa = d.placements.find((p) => p.itemId === "SOF-JP-3")!;
  assert.equal((await runTool("replace_item", { uid: sofa.uid, item_id: "SOF-L-6" }, c)).ok, true);
  await runTool("place_item", { item_id: "CHR-ARM-MC", room_id: "living" }, c);
  assert.equal((await runTool("place_item", { item_id: "SHO-TALL", room_id: "living" }, c)).ok, true);
  assert.equal((await runTool("place_item", { item_id: "SHO-TALL", room_id: "master" }, c)).ok, true);
  await runTool("place_item", { item_id: "SHO-SLIM", room_id: "bed3" }, c);
  const after = report(d).compliance.filter((x) => x.kind === "household").map((x) => x.message.en);
  assert.ok(!after.some((m) => /dining table seats/.test(m)), after.join("\n"));
  assert.ok(!after.some((m) => /Shoe storage/.test(m)), after.join("\n"));
  assert.ok(after.some((m) => /host up to 12 .* seats at most 8/.test(m)), "12 guests still exceed the table");
  assert.ok(!after.some((m) => /dining chairs for/.test(m)), "8 chairs for 8 people");
});

test("household: floor seating, prayer area and altar checks", async () => {
  const { d, c } = await home();
  d.household = { people: 4, floorSeating: true, prayerSpace: true, altar: true };
  let msgs = checkHousehold({ ...d, units: "metric" }).map((x) => x.message.en);
  assert.ok(msgs.some((m) => /Floor seating: add a large rug .* and a low table and floor cushions/.test(m)));
  assert.ok(msgs.some((m) => /altar \/ prayer cabinet — none in the plan/.test(m)));
  assert.ok(msgs.some((m) => /Prayer area: .* keeps about .* clear/.test(m)), msgs.join("\n"));
  // 矮桌 + 坐垫围一圈 + 大地毯
  const low = (await runTool("place_item", { item_id: "TBL-LOW-TEAK", room_id: "living" }, c)).data as { uid: string };
  let cushions = 0;
  for (let i = 0; i < 6; i++) if ((await runTool("place_item", { item_id: "CUS-FLR", room_id: "living", near_uid: low.uid }, c)).ok) cushions++;
  assert.ok(cushions >= 4, `${cushions} cushions around the low table`);
  await runTool("place_item", { item_id: "RUG-XL-3x4", room_id: "living", near_uid: low.uid }, c);
  await runTool("place_item", { item_id: "ALT-SLIM", room_id: "living" }, c);
  msgs = checkHousehold({ ...d, units: "metric" }).map((x) => x.message.en);
  assert.ok(!msgs.some((m) => /Floor seating: add/.test(m)), msgs.join("\n"));
  assert.ok(!msgs.some((m) => /none in the plan/.test(m)));
  // 卧室塞满家具后，就没有礼拜空地
  const fp = loadFloorplan("sg-hdb-4rm");
  const living = fp.rooms.find((r) => r.id === "living")!;
  assert.ok(freeArea(living, d.placements) < living.area);
  const crowded = { ...d, household: { people: 4, prayerSpace: true }, floorplanId: "sg-hdb-4rm", placements: [...d.placements] };
  const filled = checkHousehold({ ...crowded, units: "imperial", placements: crowded.placements.concat(fp.rooms.filter((r) => r.kind !== "kitchen" && r.kind !== "bathroom").map((r, i) => ({ uid: `x${i}`, itemId: "RUG-XL-3x4", roomId: r.id, x: 0, z: 0, rot: 0 }))) });
  assert.ok(filled.length > 0);
  assert.match(checkHousehold({ ...d, units: "imperial", household: { people: 4, prayerSpace: true } }).map((x) => x.message.en).join(" "), /sq ft/);
});

test("household: catalog search by seats and shoe pairs; savings never cut seats", async () => {
  assert.ok(searchCatalog({ category: "dining_table", minSeats: 8 }).every((x) => (x.seatsMax ?? x.seats ?? 0) >= 8));
  assert.deepEqual(searchCatalog({ category: "dining_table", minSeats: 10 }).map((x) => x.id).sort(), ["TBL-DIN-10", "TBL-DIN-EXT"]);
  assert.deepEqual(searchCatalog({ category: "shoe_cabinet", minPairs: 18 }).map((x) => x.id).sort(), ["SHO-SLIM", "SHO-TALL"]);
  for (const cat of ["floor_table", "floor_cushion", "altar_cabinet", "shoe_cabinet"]) assert.ok(searchCatalog({ category: cat }).length >= 1, cat);
  for (const s of ["luxe", "tropical"]) assert.ok(searchCatalog({ style: s }).length >= 5, s);
  const { d, c } = await home();
  const table = d.placements.find((p) => p.itemId === "TBL-DIN-4")!;
  await runTool("replace_item", { uid: table.uid, item_id: "TBL-DIN-8" }, c);
  const save = makeVariant(d, "save");
  const swapped = save.placements.find((p) => p.uid === table.uid)!;
  assert.ok((findItem(swapped.itemId)!.seats ?? 0) >= 8, "the money-saving version keeps 8 seats");
  const r = await runTool("search_catalog", { categories: ["shoe_cabinet"], min_pairs: 20 }, c);
  assert.deepEqual((r.data as { item_id: string; shoe_pairs: number }[]).map((x) => [x.item_id, x.shoe_pairs]), [["SHO-TALL", 30]]);
});

test("household: set_household saves the profile from the conversation and returns the checks", async () => {
  const { d, c } = await home();
  const r = await runTool("set_household", { people: 7, guests: 14, floor_seating: true, shoes: 50 }, c);
  assert.equal(r.ok, true);
  assert.deepEqual(d.household, { people: 7, guests: 14, shoes: 50, floorSeating: true });
  assert.ok((r.data as { checks: unknown[] }).checks.length >= 3);
  assert.equal((await runTool("set_household", {}, c)).ok, false);
});

test("household: every new catalog item has all four languages and fits a room", async () => {
  for (const it of CATALOG) for (const l of LANGS) assert.ok(it.name[l], `${it.id} ${l}`);
  const fp = loadFloorplan("sg-hdb-4rm");
  const { c } = await home();
  for (const id of ["TBL-DIN-10", "SOF-U-7", "SOF-4-VEL", "ALT-WOOD", "CAB-TV-TEAK"]) {
    const fresh = { design: { ...c.design, placements: [] }, zhihuCalls: 2 };
    const r = await runTool("place_item", { item_id: id, room_id: "living" }, fresh);
    assert.equal(r.ok, true, `${id} fits the ${fp.rooms.find((x) => x.id === "living")!.name.en}`);
  }
});

// ---------- 术语白话 ----------

test("glossary: every term is explained in four languages; terms are marked once and matched as whole words", () => {
  for (const term of GLOSSARY) for (const l of LANGS) assert.ok(term.plain[l] && term.label[l], `${term.id} ${l}`);
  const parts = splitTerms("Ship LCL now. LCL is cheaper than FCL; check the full ISPM-15 stamp and UL listing.");
  const marked = parts.filter((p) => typeof p !== "string") as { term: string; text: string }[];
  assert.deepEqual(marked.map((m) => m.term), ["lcl", "fcl", "ispm15", "cert"]);
  assert.equal(parts.map((p) => (typeof p === "string" ? p : p.text)).join(""), "Ship LCL now. LCL is cheaper than FCL; check the full ISPM-15 stamp and UL listing.");
  assert.deepEqual(splitTerms("拼箱还是整柜？起订量多少？").filter((p) => typeof p !== "string").map((p) => (p as { term: string }).term), ["lcl", "fcl", "moq"]);
  assert.equal(splitTerms("a careful, useful rule").filter((p) => typeof p !== "string").length, 0);
});

test("glossary: the export picks up the jargon used in the RFQs", async () => {
  const { d } = await home();
  const ids = termsIn(...buildRfqs(d).map((r) => r.text)).map((t) => t.id);
  for (const id of ["ispm15", "moq", "consolidation", "deposit"]) assert.ok(ids.includes(id), `${id} in ${ids.join(",")}`);
});

// ---------- 批量摆放、清空房间、按房间方案对比接口 ----------

test("batch tools: place_items supports ref/$ref & qty and clear_room respects room scope", async () => {
  const d: Design = { id: "batchtest1", createdAt: 0, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [] };
  const c = { design: d, zhihuCalls: 2 };
  const r = await runTool("place_items", {
    items: [
      { ref: "tbl", item_id: "TBL-DIN-4", room_id: "living" },
      { item_id: "CHR-DIN-WD", room_id: "living", near_uid: "$tbl", qty: 4 },
      { item_id: "BED-Q-OAK", room_id: "master" },
    ],
  }, c);
  assert.equal(r.ok, true);
  assert.equal((r.data as { placed: unknown[] }).placed.length, 6);
  assert.equal(d.placements.filter((p) => p.roomId === "living").length, 5);
  assert.equal(d.placements.filter((p) => p.roomId === "master").length, 1);

  // 限定房间为 master 时，place_items 和 clear_room 都不能动 living
  const scopedCtx = { design: d, zhihuCalls: 2, rooms: ["master"] };
  const blockedPlace = await runTool("place_items", { items: [{ item_id: "LMP-FLR-LINEN", room_id: "living" }] }, scopedCtx);
  assert.equal(blockedPlace.ok, false);
  const blockedClear = await runTool("clear_room", { room_id: "living" }, scopedCtx);
  assert.equal(blockedClear.ok, false);
  assert.equal(d.placements.filter((p) => p.roomId === "living").length, 5);

  const clearedMaster = await runTool("clear_room", { room_id: "master" }, scopedCtx);
  assert.equal(clearedMaster.ok, true);
  assert.equal(d.placements.filter((p) => p.roomId === "master").length, 0);
  assert.equal(d.placements.filter((p) => p.roomId === "living").length, 5);
});

test("variants API: GET and POST respect rooms scope and reject bad JSON with 400", async () => {
  process.env.KANSHAN_DB = ":memory:";
  const { user } = createIsolatedJudgeUser();
  const cookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  const { design } = await store.createHome({ name: "对比范围", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", userId: user.id });
  const c = { design, zhihuCalls: 2 };
  await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c);
  await runTool("place_item", { item_id: "BED-Q-PINE", room_id: "bed2" }, c);
  await store.saveDesign(design);

  const g = await getVariants(new Request("http://localhost/api/designs/x/variants?rooms=bed2", { headers: { cookie } }), { params: Promise.resolve({ id: design.id }) });
  assert.equal(g.status, 200);
  const gj = await g.json();
  assert.deepEqual(gj.rooms, ["bed2"]);
  const premSwaps = gj.variants.find((v: { mode: string }) => v.mode === "premium").swaps;
  assert.ok(premSwaps.length > 0);
  assert.ok(premSwaps.every((s: { uid: string }) => design.placements.find((p) => p.uid === s.uid)?.roomId === "bed2"));

  const p = await postVariants(
    new Request("http://localhost/api/designs/x/variants", { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify({ mode: "premium", rooms: ["bed2"] }) }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(p.status, 200);
  const pj = await p.json();
  assert.equal(pj.design.placements.find((x: { roomId: string }) => x.roomId === "living").itemId, "SOF-JP-3", "living room untouched");
  assert.notEqual(pj.design.placements.find((x: { roomId: string }) => x.roomId === "bed2").itemId, "BED-Q-PINE", "bed2 upgraded");

  const bad = await postVariants(
    new Request("http://localhost/api/designs/x/variants", { method: "POST", headers: { cookie }, body: "{not json" }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(bad.status, 400);
});
