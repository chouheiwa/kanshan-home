// 楼盘与同楼盘社群：npx tsx --test scripts/community.test.ts（内存数据库）
import assert from "node:assert/strict";
import test from "node:test";
import { SAMPLE_ESTATES as ESTATES, suggestedMoveIn } from "../src/lib/home/estates";
import { findEstate } from "../src/lib/home/estateStore";
import { estateInsights, MIN_SHOWN, type EstateMember } from "../src/lib/home/community";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { CATALOG } from "../src/lib/home/catalog";
import { runTool } from "../src/lib/agent/tools";
import * as store from "../src/lib/home/store";
import type { Design, Home, Placement } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";

const estate = findEstate("sg-tengah-a")!;
const sofa = CATALOG.find((i) => i.category === "sofa")!;
const sofa2 = CATALOG.filter((i) => i.category === "sofa")[1];
const bed = CATALOG.find((i) => i.category === "bed")!;
const at = (itemId: string, i: number): Placement => ({ uid: `u${i}`, itemId, roomId: "living", x: 0, z: 0, rot: 0 });
const member = (n: number, floorplanId: string, items: string[]): EstateMember => {
  const home: Home = { id: `home${n}aaaa`, createdAt: 0, name: "", market: "SG", floorplanId, estateId: estate.id };
  const plan = items.length ? ({ id: `plan${n}aaaa`, createdAt: 0, market: "SG", lang: "en", floorplanId, placements: items.map(at), messages: [], notes: [] } as Design) : undefined;
  return { home, plan };
};

test("楼盘里的户型都存在，目的地一致", () => {
  for (const e of ESTATES) for (const l of e.layouts) assert.equal(loadFloorplan(l.floorplanId).id, l.floorplanId, `${e.id}/${l.floorplanId}`);
  assert.equal(suggestedMoveIn(estate), "2027-09-28");
});

test("热门选款：同户型至少 2 户选了才显示，分母是这个品类有家具的户数", () => {
  const ins = estateInsights(estate, [
    member(1, "sg-hdb-4rm", [sofa.id, bed.id]),
    member(2, "sg-hdb-4rm", [sofa.id]),
    member(3, "sg-hdb-4rm", [sofa2.id, bed.id]),
    member(4, "sg-hdb-4rm", []),
    member(5, "sg-hdb-5rm", [sofa.id]),
  ], "2026-11-19");
  const four = ins.layouts.find((l) => l.floorplanId === "sg-hdb-4rm")!;
  assert.equal(four.households, 4);
  assert.equal(four.withPlan, 3);
  assert.deepEqual(four.picks.map((p) => [p.itemId, p.count, p.of]), [[bed.id, 2, 2], [sofa.id, 2, 3]]);
  assert.ok(four.medianLocal && four.medianLocal > 0);
  const five = ins.layouts.find((l) => l.floorplanId === "sg-hdb-5rm")!;
  assert.deepEqual(five.picks, []); // 只有 1 户，不显示
  assert.equal(five.medianLocal, undefined);
  assert.ok(MIN_SHOWN >= 2);
});

test("全楼盘拼柜：一起走比各自走便宜，最晚询价日早于入住日", () => {
  const ins = estateInsights(estate, [1, 2, 3, 4].map((n) => member(n, "sg-hdb-4rm", [sofa.id, bed.id, sofa2.id])), "2026-11-19");
  assert.ok(ins.pool);
  assert.equal(ins.pool!.households, 4);
  assert.ok(ins.pool!.groupCny < ins.pool!.soloCny);
  assert.ok(ins.pool!.savingPerHouseholdCny > 0);
  assert.ok(ins.groupDeadline && ins.groupDeadline.latestRfq < ins.groupDeadline.moveIn);
});

test("体积不够时拼箱没有节省，给出整柜开始划算的体积", () => {
  const ins = estateInsights(estate, [member(1, "sg-hdb-4rm", [sofa.id]), member(2, "sg-hdb-4rm", [sofa.id])]);
  assert.equal(ins.pool!.mode, "LCL");
  assert.equal(ins.pool!.savingPerHouseholdCny, 0);
  assert.ok(ins.pool!.fclFromCbm > ins.pool!.cbm);
});

test("只有 1 户有方案时不出拼柜估算", () => {
  const ins = estateInsights(estate, [member(1, "sg-hdb-4rm", [sofa.id]), member(2, "sg-hdb-4rm", [])]);
  assert.equal(ins.pool, null);
});

test("建房屋时选楼盘；按楼盘查邻居；智能体工具只给匿名汇总", async () => {
  const a = await store.createHome({ name: "A", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", estateId: estate.id, project: estate.name.en });
  const b = await store.createHome({ name: "B", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", estateId: estate.id, project: estate.name.en });
  for (const x of [a, b]) await store.updateDesign(x.design.id, (d) => ({ ...d, placements: [at(sofa.id, 1)] }));
  assert.equal((await store.homesInEstate(estate.id)).length, 2);
  assert.equal(store.estateCounts().get(estate.id), 2);
  assert.equal((await store.homesInProject("SG", estate.name.en)).length, 2);
  const d = (await store.loadDesign(a.design.id))!;
  const out = await runTool("estate_insights", {}, { design: d, zhihuCalls: 0 });
  const data = out.data as { households: number; same_flat_type: { popular_picks: { item_id: string; chosen_by: string }[] } };
  assert.equal(data.households, 2);
  assert.deepEqual(data.same_flat_type.popular_picks.map((p) => [p.item_id, p.chosen_by]), [[sofa.id, "2 of 2"]]);
  assert.ok(!JSON.stringify(out.data).includes("\"B\"")); // 不含邻居名字
});

test("录入真实楼盘：校验、导入户型、覆盖同 id 示例、建房屋时带上导入户型", async () => {
  const { validateEstate, saveEstate, findEstate: find, listEstates, estateImportedPlan, deleteEstate } = await import("../src/lib/home/estateStore");
  const { parseDxf } = await import("../src/lib/home/cad");
  const dxf = (pairs: (string | number)[][]) => pairs.flat().join("\n");
  const room = (kind: string, x: number) => [[0, "LWPOLYLINE"], [8, kind], [90, 4], [70, 1], [10, x], [20, 0], [10, x + 4000], [20, 0], [10, x + 4000], [20, -4000], [10, x], [20, -4000]];
  const plan = parseDxf(dxf([[0, "SECTION"], [2, "HEADER"], [9, "$INSUNITS"], [70, 4], [0, "ENDSEC"], [0, "SECTION"], [2, "ENTITIES"], ...room("ROOM_LIVING", 0), ...room("ROOM_BEDROOM", 4000), [0, "ENDSEC"], [0, "EOF"]]));
  plan.id = "real-a-2room";
  assert.throws(() => validateEstate({ id: "X", market: "SG", kind: "BTO", name: "A", town: "T", keys: "2028-01-01", layouts: [] }), /id/);
  assert.throws(() => validateEstate({ id: "real-a", market: "SG", kind: "BTO", name: "A", town: "T", keys: "2028-01-01", layouts: [{ flatType: "x", units: 1, floorplanId: "nope" }] }), /unknown sample/);
  const e = validateEstate({ id: "real-a", market: "sg", kind: "BTO", name: { en: "Real A", "zh-Hans": "真实 A" }, town: "Town", keys: "2028-01-31", source: "test", layouts: [{ flatType: "2-room", units: 100, importedFloorplan: plan }, { flatType: "4-room", units: 300, floorplanId: "sg-hdb-4rm" }] });
  saveEstate(e);
  assert.equal(find("real-a")?.name["zh-Hans"], "真实 A");
  assert.equal(find("real-a")?.sample, undefined);
  assert.equal(estateImportedPlan("real-a-2room")?.rooms.length, 2);
  assert.ok(listEstates().some((x) => x.id === "sg-tengah-a" && x.sample));
  // 同 id 覆盖示例
  saveEstate({ ...validateEstate({ id: "sg-tengah-a", market: "SG", kind: "BTO", name: "Override", town: "T", keys: "2028-01-01", layouts: [{ flatType: "4-room", units: 1, floorplanId: "sg-hdb-4rm" }] }) });
  assert.equal(find("sg-tengah-a")?.name.en, "Override");
  assert.equal(listEstates().filter((x) => x.id === "sg-tengah-a").length, 1);
  deleteEstate("sg-tengah-a");
  assert.equal(find("sg-tengah-a")?.sample, true, "删掉录入的，回到示例");
});
