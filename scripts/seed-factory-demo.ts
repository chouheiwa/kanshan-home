// 工厂工作台演示数据：不经过大模型，建几户海外业主的房屋和方案，签发询价单、回一份价、组一个同楼盘拼单。
// 运行（开发服务器开着也可以）：npx tsx scripts/seed-factory-demo.ts
// 再跑一次会先删掉上次建的演示房屋（名称以「[工厂演示]」开头）。最后打印各工厂的工作台链接。
import { runTool } from "../src/lib/agent/tools";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import { buildTimeline } from "../src/lib/home/timeline";
import { submitQuote } from "../src/lib/home/quoteSubmit";
import { CATALOG } from "../src/lib/home/catalog";
import { catalogFactories, factoryName } from "../src/lib/home/factoryInbox";
import { groupRfqs } from "../src/lib/home/groupOrder";
import { validateGroupQuote } from "../src/lib/home/groupQuote";
import * as store from "../src/lib/home/store";
import type { Home, Lang } from "../src/lib/home/types";

const PREFIX = "[工厂演示]";
const today = new Date().toISOString().slice(0, 10);
const addDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
/** 找一个入住日，让最晚下定金的日子落在一周后（工作台上显示「两周内要下定金」） */
const tightMoveIn = (market: string, leadDays: number) => {
  for (let n = 30; n < 400; n++) if (buildTimeline({ market, leadDays }, addDays(n), today).latestOrder >= addDays(7)) return addDays(n);
  return addDays(120);
};

type Spec = { name: string; market: string; lang: Lang; floorplanId: string; estateId?: string; moveIn: string; household?: Home["household"]; rooms: Record<string, string[]> };

const SPECS: Spec[] = [
  {
    name: `${PREFIX} 三代同堂 · 登加四房`, market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", estateId: "sg-tengah-a", moveIn: "2027-06-30",
    household: { members: [{ id: "m1", age: "senior" }, { id: "m2", age: "senior", mobility: "walker" }, { id: "m3", age: "adult" }, { id: "m4", age: "adult" }, { id: "m5", age: "child" }], cats: 1 },
    rooms: { living: ["SOF-HI-3", "CHR-ARM-HI", "TBL-COF-OAK", "TBL-DIN-4", "CHR-DIN-WD", "CHR-DIN-WD", "CHR-DIN-WD", "CHR-DIN-WD"], bedroom: ["BED-Q-HI", "NS-OAK", "WDR-2D-OAK"], bedroom2: ["BED-S-90", "DSK-KID"] },
  },
  {
    name: `${PREFIX} 年轻夫妇 · 登加四房`, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", estateId: "sg-tengah-a", moveIn: "2027-06-30",
    household: { members: [{ id: "m1", age: "adult" }, { id: "m2", age: "adult" }] },
    rooms: { living: ["SOF-JP-3", "TBL-COF-OAK", "CAB-TV-OAK", "LMP-FLR-PAPER"], bedroom: ["BED-Q-OAK", "NS-OAK", "NS-OAK", "WDR-2D-OAK"] },
  },
  {
    name: `${PREFIX} 现代风 · 登加五房`, market: "SG", lang: "en", floorplanId: "sg-hdb-5rm", estateId: "sg-tengah-a", moveIn: "2027-06-30",
    rooms: { living: ["SOF-MD-L", "TBL-COF-STN", "CAB-TV-WHT"], bedroom: ["BED-K-UPH", "NS-WHT", "NS-WHT", "WDR-SL-WHT"] },
  },
  {
    name: `${PREFIX} 有娃家庭 · 美国`, market: "US", lang: "en", floorplanId: "sg-condo-2br", moveIn: addDays(240),
    household: { members: [{ id: "m1", age: "adult" }, { id: "m2", age: "adult" }, { id: "m3", age: "infant" }] },
    rooms: { living: ["SOF-JP-3", "TBL-DIN-4", "CHR-DIN-WD", "CHR-DIN-WD"], bedroom: ["BED-Q-OAK", "WDR-2D-OAK", "CRIB-WD"] },
  },
  {
    name: `${PREFIX} 赶入住 · 澳洲`, market: "AU", lang: "en", floorplanId: "sg-condo-2br", moveIn: tightMoveIn("AU", 30),
    rooms: { living: ["SOF-JP-3", "TBL-COF-OAK"], bedroom: ["BED-Q-OAK", "NS-OAK", "NS-OAK"] },
  },
];

async function main() {
  for (const h of await store.listHomes()) if (h.name?.startsWith(PREFIX)) await store.deleteHome(h.id);

  const made: { homeId: string; designId: string }[] = [];
  for (const spec of SPECS) {
    const { home, design } = await store.createHome({ name: spec.name, market: spec.market, lang: spec.lang, floorplanId: spec.floorplanId, estateId: spec.estateId, moveIn: spec.moveIn, household: spec.household });
    const fp = loadFloorplan(design.floorplanId);
    const ctx = { design: structuredClone(design), zhihuCalls: 2 };
    const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
    const roomFor: Record<string, string | undefined> = { living: fp.rooms.find((r) => r.kind === "living")?.id, bedroom: bedrooms[0]?.id, bedroom2: bedrooms[1]?.id ?? bedrooms[0]?.id };
    for (const [key, items] of Object.entries(spec.rooms)) {
      const room = roomFor[key];
      if (!room) continue;
      let anchor: string | undefined;
      for (const item of items) {
        const r = await runTool("place_item", { item_id: item, room_id: room, near_uid: anchor }, ctx);
        if (!r.ok) console.log("  ✗", item, r.summary);
        anchor ??= (r.data as { uid?: string }).uid;
      }
    }
    await store.updateDesign(design.id, (x) => ({ ...x, placements: ctx.design.placements }));
    const saved = (await store.loadDesign(design.id))!;
    // 业主打开询价单 = 签发每张单的回价链接（并保存规格快照）
    for (const r of buildRfqs(saved)) store.rfqToken(saved.id, r.no, snapshotRfq(r, saved.market, saved.household));
    made.push({ homeId: home.id, designId: design.id });
    console.log(`✓ ${spec.name}：${saved.placements.length} 件，${buildRfqs(saved).length} 张询价单`);
  }

  // 年轻夫妇那户：木林家具已经回价；三代同堂那户：采用了木林的报价
  for (const [i, accept] of [[1, false], [0, true]] as const) {
    const d = (await store.loadDesign(made[i].designId))!;
    const rfq = buildRfqs(d).find((r) => r.factory === "Shunde Mulin Furniture");
    if (!rfq) continue;
    await submitQuote(
      d.id,
      rfq,
      {
        lines: rfq.lines.map((l) => ({ itemId: l.item.id, unitCny: l.target })),
        taxMode: "ex_tax",
        extras: { cratingCny: 480, deliveryCny: 280 },
        leadDays: rfq.leadDays,
        deposit: 30,
        packaging: "五层瓦楞纸箱 + 护角，床架打免熏蒸夹板木架（ISPM-15 热处理）",
        validDays: 30,
      },
      "form",
    );
    if (accept) await store.updateDesign(d.id, (x) => ({ ...x, quotes: x.quotes?.map((q) => (q.rfqNo === rfq.no ? { ...q, accepted: true } : q)) }));
  }

  // 登加三户拼单，两周后截单，并由木林家具提交一份拼单阶梯报价示例
  const tengah = made.slice(0, 3);
  const g = store.createGroup("sg-tengah-a", tengah[0].homeId, tengah[0].designId, addDays(14), today);
  for (const m of tengah.slice(1)) store.joinGroup(g.id, m.homeId, m.designId);
  const gMembers = await store.groupMembers(g.id);
  const mulinGroupRfq = groupRfqs(g, gMembers, "SG", "登加 示例 BTO 项目 A").find((r) => factoryName(r.factory) === "Shunde Mulin Furniture");
  if (mulinGroupRfq) {
    const gq = validateGroupQuote(
      {
        lines: mulinGroupRfq.lines.map((l) => ({ itemId: l.itemId, baseUnitCny: CATALOG.find((c) => c.id === l.itemId)!.priceCny })),
        tiers: [
          { minHouseholds: 2, discountPct: 5 },
          { minHouseholds: 4, discountPct: 10, freeDelivery: true },
          { minHouseholds: 6, discountPct: 15, freeDelivery: true, freeCrating: true },
        ],
        leadDays: 22,
        deposit: 30,
        validDays: 20,
        perHouseholdPack: true,
        notes: "按户贴 A/B/C 户号唛头分包出货，截单前免费寄橡木色板与面料小样。",
      },
      mulinGroupRfq,
      g.id,
      "Shunde Mulin Furniture",
    );
    store.saveGroupQuote(gq);
  }
  console.log(`✓ 拼单：登加 示例 BTO 项目 A，${tengah.length} 户，${addDays(14)} 截单（已附木林家具阶梯报价）`);

  console.log("\n工厂工作台：");
  for (const f of catalogFactories(CATALOG)) console.log(`  ${f.factory.padEnd(28)} /f/${store.factoryToken(f.factory)}`);
}
main();
