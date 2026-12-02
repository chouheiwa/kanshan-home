// 工厂工作台演示数据：不经过大模型，建几户海外业主的房屋和方案，签发询价单、回一份价、组一个同楼盘拼单。
// 运行（开发服务器开着也可以）：npx tsx scripts/seed-factory-demo.ts
// 再跑一次会先删掉上次建的演示房屋（名称以「[工厂演示]」开头）。最后打印各工厂的工作台链接。
import { runTool } from "../src/lib/agent/tools";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import { buildTimeline } from "../src/lib/home/timeline";
import { submitQuote } from "../src/lib/home/quoteSubmit";
import { CATALOG } from "../src/lib/home/catalog";
import { factoryName } from "../src/lib/home/factoryInbox";
import { groupRfqs } from "../src/lib/home/groupOrder";
import { validateGroupQuote } from "../src/lib/home/groupQuote";
import * as store from "../src/lib/home/store";
import { DEMO_FACTORIES, DEMO_FACTORY_PASS, ensureDemoFactoryAccounts } from "../src/lib/factoryAuth";
import { ensureDefaultAdmin } from "../src/lib/auth";
import { db } from "../src/lib/db";
import type { Home, Lang } from "../src/lib/home/types";

const PREFIX = "[工厂演示]";
const today = new Date().toISOString().slice(0, 10);
const addDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
/** 找一个入住日，让最晚下定金的日子落在一周后（工作台上显示「两周内要下定金」） */
const tightMoveIn = (market: string, leadDays: number) => {
  for (let n = 30; n < 400; n++) if (buildTimeline({ market, leadDays }, addDays(n), today).latestOrder >= addDays(7)) return addDays(n);
  return addDays(120);
};

type PlaceOp = { item: string; fallback?: string; near?: "sofa" | "bed" | "table" | "desk" | "tv" | "out_table"; facing?: "sofa" };
type Spec = { name: string; market: string; lang: Lang; floorplanId: string; estateId?: string; moveIn: string; household?: Home["household"]; rooms: Record<string, PlaceOp[]> };

const BATH_SHOWROOM_OPS = (dark = false): PlaceOp[] => [
  { item: "BTH-SHW-90", fallback: "BTH-SHW-80" },
  { item: dark ? "BTH-VAN-65" : "BTH-VAN-80", fallback: "BTH-VAN-65" },
  { item: "BTH-WC-01", fallback: "BTH-WC-SLIM" },
];

const KITCHEN_SHOWROOM_OPS: PlaceOp[] = [
  { item: "APP-FRIDGE-2D", fallback: "APP-FRIDGE-SLIM" },
  { item: "KIT-PREP-120" },
];

const BALCONY_SHOWROOM_OPS: PlaceOp[] = [
  { item: "OUT-TBL-RD" },
  { item: "OUT-CHR-RAT", fallback: "OUT-CHR-FOLD", near: "out_table" },
  { item: "OUT-PLT-BOX" },
];

const SPECS: Spec[] = [
  {
    name: `${PREFIX} 三代同堂 · 登加四房`, market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", estateId: "sg-tengah-a", moveIn: "2027-06-30",
    household: { members: [{ id: "m1", age: "senior" }, { id: "m2", age: "senior", mobility: "walker" }, { id: "m3", age: "adult" }, { id: "m4", age: "adult" }, { id: "m5", age: "child" }], cats: 1 },
    rooms: {
      living: [
        { item: "SOF-HI-3" },
        { item: "RUG-WOOL-2x3", near: "sofa" },
        { item: "TBL-COF-OAK", near: "sofa" },
        { item: "CAB-TV-OAK", facing: "sofa" },
        { item: "LMP-FLR-PAPER", near: "sofa" },
        { item: "CHR-ARM-HI", near: "sofa" },
        { item: "PLT-OLIVE-150", near: "tv" },
        { item: "TBL-DIN-4" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
      ],
      bedroom: [
        { item: "BED-Q-HI" },
        { item: "RUG-BED-12x18", near: "bed" },
        { item: "NS-OAK", near: "bed" },
        { item: "NS-OAK", near: "bed" },
        { item: "WDR-2D-OAK" },
      ],
      bedroom2: [
        { item: "BED-Q-OAK" },
        { item: "RUG-BED-12x18", near: "bed" },
        { item: "NS-OAK", near: "bed" },
        { item: "WDR-NARROW" },
      ],
      bedroom3: [
        { item: "BED-S-90" },
        { item: "NS-PINE", near: "bed" },
        { item: "DSK-KID" },
        { item: "CHR-OFF", near: "desk" },
      ],
      kitchen: KITCHEN_SHOWROOM_OPS,
      bath: BATH_SHOWROOM_OPS(false),
      bath2: BATH_SHOWROOM_OPS(true),
      balcony: BALCONY_SHOWROOM_OPS,
      hall: [{ item: "SHO-SLIM", fallback: "SHO-BENCH" }],
    },
  },
  {
    name: `${PREFIX} 年轻夫妇 · 登加四房`, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", estateId: "sg-tengah-a", moveIn: "2027-06-30",
    household: { members: [{ id: "m1", age: "adult" }, { id: "m2", age: "adult" }] },
    rooms: {
      living: [
        { item: "SOF-JP-3" },
        { item: "RUG-WOOL-2x3", near: "sofa" },
        { item: "TBL-COF-OAK", near: "sofa" },
        { item: "CAB-TV-OAK", facing: "sofa" },
        { item: "LMP-FLR-PAPER", near: "sofa" },
        { item: "PLT-OLIVE-150", near: "tv" },
        { item: "TBL-DIN-4" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
      ],
      bedroom: [{ item: "BED-Q-OAK" }, { item: "RUG-BED-12x18", near: "bed" }, { item: "NS-OAK", near: "bed" }, { item: "NS-OAK", near: "bed" }, { item: "WDR-2D-OAK" }],
      bedroom2: [{ item: "DSK-OAK-12" }, { item: "CHR-OFF", near: "desk" }, { item: "SHF-OAK-5" }],
      bedroom3: [{ item: "BED-S-90" }, { item: "NS-PINE", near: "bed" }],
      kitchen: KITCHEN_SHOWROOM_OPS,
      bath: BATH_SHOWROOM_OPS(false),
      bath2: BATH_SHOWROOM_OPS(false),
      balcony: BALCONY_SHOWROOM_OPS,
    },
  },
  {
    name: `${PREFIX} 现代风 · 登加五房`, market: "SG", lang: "en", floorplanId: "sg-hdb-5rm", estateId: "sg-tengah-a", moveIn: "2027-06-30",
    rooms: {
      living: [
        { item: "SOF-MD-L" },
        { item: "RUG-GRY-16", near: "sofa" },
        { item: "TBL-COF-STN", near: "sofa" },
        { item: "CAB-TV-WHT", facing: "sofa" },
        { item: "LMP-FLR-ARC", near: "sofa" },
        { item: "PLT-OLIVE-150", near: "tv" },
        { item: "TBL-DIN-RD" },
        { item: "CHR-DIN-MD", near: "table" },
        { item: "CHR-DIN-MD", near: "table" },
        { item: "CHR-DIN-MD", near: "table" },
        { item: "CHR-DIN-MD", near: "table" },
      ],
      bedroom: [{ item: "BED-K-UPH" }, { item: "RUG-BED-12x18", near: "bed" }, { item: "NS-WHT", near: "bed" }, { item: "NS-WHT", near: "bed" }, { item: "WDR-SL-WHT" }],
      bedroom2: [{ item: "BED-Q-OAK" }, { item: "NS-WHT", near: "bed" }],
      bedroom3: [{ item: "BED-S-90" }, { item: "DSK-LIFT" }, { item: "CHR-OFF", near: "desk" }],
      kitchen: KITCHEN_SHOWROOM_OPS,
      bath: BATH_SHOWROOM_OPS(true),
      bath2: BATH_SHOWROOM_OPS(true),
      balcony: BALCONY_SHOWROOM_OPS,
    },
  },
  {
    name: `${PREFIX} 有娃家庭 · 美国`, market: "US", lang: "en", floorplanId: "sg-condo-2br", moveIn: addDays(240),
    household: { members: [{ id: "m1", age: "adult" }, { id: "m2", age: "adult" }, { id: "m3", age: "infant" }] },
    rooms: {
      living: [
        { item: "SOF-JP-3" },
        { item: "RUG-WOOL-2x3", near: "sofa" },
        { item: "TBL-COF-OAK", near: "sofa" },
        { item: "CAB-TV-OAK", facing: "sofa" },
        { item: "PLT-OLIVE-150", near: "tv" },
        { item: "TBL-DIN-4" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
      ],
      bedroom: [{ item: "BED-Q-OAK" }, { item: "RUG-BED-12x18", near: "bed" }, { item: "WDR-2D-OAK" }, { item: "CRIB-WD" }],
      bedroom2: [{ item: "DSK-OAK-12" }, { item: "CHR-OFF", near: "desk" }],
      kitchen: KITCHEN_SHOWROOM_OPS,
      bath: BATH_SHOWROOM_OPS(false),
      bath2: BATH_SHOWROOM_OPS(false),
      balcony: BALCONY_SHOWROOM_OPS,
    },
  },
  {
    name: `${PREFIX} 赶入住 · 澳洲`, market: "AU", lang: "en", floorplanId: "sg-condo-2br", moveIn: tightMoveIn("AU", 30),
    rooms: {
      living: [
        { item: "SOF-JP-3" },
        { item: "RUG-WOOL-2x3", near: "sofa" },
        { item: "TBL-COF-OAK", near: "sofa" },
        { item: "CAB-TV-OAK", facing: "sofa" },
        { item: "PLT-OLIVE-150", near: "tv" },
      ],
      bedroom: [{ item: "BED-Q-OAK" }, { item: "RUG-BED-12x18", near: "bed" }, { item: "NS-OAK", near: "bed" }, { item: "NS-OAK", near: "bed" }],
      bedroom2: [{ item: "BED-S-90" }, { item: "NS-PINE", near: "bed" }],
      kitchen: KITCHEN_SHOWROOM_OPS,
      bath: BATH_SHOWROOM_OPS(false),
      bath2: BATH_SHOWROOM_OPS(false),
      balcony: BALCONY_SHOWROOM_OPS,
    },
  },
  {
    name: `${PREFIX} 精装微改 · 深圳南山`, market: "CN", lang: "zh-Hans", floorplanId: "sg-condo-2br", moveIn: addDays(90),
    household: { members: [{ id: "m1", age: "adult" }, { id: "m2", age: "adult" }, { id: "m3", age: "child" }] },
    rooms: {
      living: [
        { item: "SOF-JP-3" },
        { item: "RUG-WOOL-2x3", near: "sofa" },
        { item: "TBL-COF-OAK", near: "sofa" },
        { item: "CAB-TV-OAK", facing: "sofa" },
        { item: "LMP-FLR-PAPER", near: "sofa" },
        { item: "PLT-OLIVE-150", near: "tv" },
      ],
      bedroom: [{ item: "BED-Q-OAK" }, { item: "RUG-BED-12x18", near: "bed" }, { item: "NS-OAK", near: "bed" }, { item: "WDR-2D-OAK" }],
      bedroom2: [{ item: "BED-S-90" }, { item: "DSK-KID" }, { item: "CHR-OFF", near: "desk" }],
      kitchen: KITCHEN_SHOWROOM_OPS,
      bath: BATH_SHOWROOM_OPS(false),
      bath2: BATH_SHOWROOM_OPS(true),
      balcony: BALCONY_SHOWROOM_OPS,
    },
  },
];

async function main() {
  ensureDefaultAdmin();
  const adminUsername = (process.env.AUTH_DEFAULT_USER || "admin").trim().toLowerCase();
  const adminRow = db().prepare("SELECT id FROM users WHERE username = ?").get(adminUsername) as { id?: string } | undefined;
  const adminUserId = adminRow?.id ? String(adminRow.id) : undefined;

  for (const h of await store.listHomes()) if (h.name?.startsWith(PREFIX)) await store.deleteHome(h.id);

  const made: { homeId: string; designId: string }[] = [];
  for (const spec of SPECS) {
    const { home, design } = await store.createHome({ name: spec.name, market: spec.market, lang: spec.lang, floorplanId: spec.floorplanId, estateId: spec.estateId, moveIn: spec.moveIn, household: spec.household, userId: adminUserId });
    const fp = loadFloorplan(design.floorplanId);
    const ctx = { design: structuredClone(design), zhihuCalls: 2 };
    const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
    const baths = fp.rooms.filter((r) => r.kind === "bathroom");
    const roomFor: Record<string, string | undefined> = {
      living: fp.rooms.find((r) => r.kind === "living")?.id,
      bedroom: bedrooms[0]?.id,
      bedroom2: bedrooms[1]?.id ?? bedrooms[0]?.id,
      bedroom3: bedrooms[2]?.id,
      kitchen: fp.rooms.find((r) => r.kind === "kitchen")?.id,
      bath: baths[0]?.id,
      bath2: baths[1]?.id,
      balcony: fp.rooms.find((r) => r.kind === "balcony" || r.kind === "terrace")?.id,
      hall: fp.rooms.find((r) => r.kind === "genkan" || (r.kind === "other" && /hall|entry|走廊|玄关/i.test(r.id + r.name.en + r.name["zh-Hans"])))?.id,
    };
    for (const [key, ops] of Object.entries(spec.rooms)) {
      const room = roomFor[key];
      if (!room) continue;
      const anchors: Partial<Record<"sofa" | "bed" | "table" | "desk" | "tv" | "out_table", string>> = {};
      for (const op of ops) {
        const tryPlace = async (itemId: string) => {
          const args: Record<string, unknown> = { item_id: itemId, room_id: room };
          if (op.near && anchors[op.near]) args.near_uid = anchors[op.near];
          if (op.facing && anchors[op.facing]) args.facing_uid = anchors[op.facing];
          return runTool("place_item", args, ctx);
        };
        let r = await tryPlace(op.item);
        if (!r.ok && op.fallback) r = await tryPlace(op.fallback);
        if (!r.ok) {
          console.log("  ✗", op.item, r.summary);
          continue;
        }
        const uid = (r.data as { uid?: string }).uid;
        if (uid) {
          if (op.item.startsWith("SOF-")) anchors.sofa ??= uid;
          if (op.item.startsWith("BED-")) anchors.bed ??= uid;
          if (op.item.startsWith("CAB-TV-")) anchors.tv ??= uid;
          if (op.item.startsWith("TBL-DIN-")) anchors.table ??= uid;
          if (op.item.startsWith("DSK-")) anchors.desk ??= uid;
          if (op.item.startsWith("OUT-TBL-")) anchors.out_table ??= uid;
        }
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
  const existingGroup = store.listGroups("sg-tengah-a").find((x) => x.cutoff >= today);
  const g = existingGroup ?? store.createGroup("sg-tengah-a", tengah[0].homeId, tengah[0].designId, addDays(14), today);
  for (const m of existingGroup ? tengah : tengah.slice(1)) store.joinGroup(g.id, m.homeId, m.designId);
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

  // 初始化佛山合作工厂认证账号（木语整屋定制厂 3 角色 + 顺德乐从匠心板式工厂）并把演示排产单与登加已采用方案关联
  ensureDemoFactoryAccounts();
  if (made[0]?.designId) {
    db().prepare("UPDATE factory_orders SET design_id = ? WHERE id = ?").run(made[0].designId, "ord_muyu_sg_01");
  }

  console.log("\n佛山合作工厂认证工作台（/factory，或 /login?tab=factory）：");
  console.log(`  工厂 1：${DEMO_FACTORIES.muyu.name}（catalog_key: ${DEMO_FACTORIES.muyu.catalogKey}）`);
  for (const acc of DEMO_FACTORIES.muyu.accounts) {
    console.log(`    - ${acc.username.padEnd(14)} / ${DEMO_FACTORY_PASS}  [${acc.role}] ${acc.displayName}`);
  }
  console.log(`  工厂 2：${DEMO_FACTORIES.jiangxin.name}（catalog_key: ${DEMO_FACTORIES.jiangxin.catalogKey}）`);
  for (const acc of DEMO_FACTORIES.jiangxin.accounts) {
    console.log(`    - ${acc.username.padEnd(14)} / ${DEMO_FACTORY_PASS}  [${acc.role}] ${acc.displayName}`);
  }
}
main();
