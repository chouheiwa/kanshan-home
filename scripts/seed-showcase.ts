// 公网初审 / 路演一键预热脚本：写入 2 套官方示范屋（isDemo=true，风格差异化 + 预置水电起点与智能配置）及 1 个同楼盘拼单组，供访客 10 秒体验全流程。
// 用法：npx tsx scripts/seed-showcase.ts  （加 --refresh 可为已存在的示范屋补齐水电起点）
import { createGroup, createHome, homeDesigns, joinGroup, listGroups, listHomes, saveDesign, updateHome } from "../src/lib/home/store";
import { runTool } from "../src/lib/agent/tools";
import { SAMPLE_ESTATES, estateProject, suggestedMoveIn } from "../src/lib/home/estates";
import { parseFreightText, SAMPLE_FREIGHT_QUOTE } from "../src/lib/home/freightQuote";
import { parseRenoText, SAMPLE_RENO_QUOTE } from "../src/lib/home/renoQuote";
import { PRESETS } from "../src/lib/home/presets";
import { roomInterior } from "../src/lib/home/geometry";
import type { ElectricSettings, Floorplan, UtilityPoint } from "../src/lib/home/types";

function demoMepOrigins(fp: Floorplan): UtilityPoint[] {
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen") ?? fp.rooms[0];
  const baths = fp.rooms.filter((r) => r.kind === "bathroom");
  const livC = roomInterior(living.polygon);
  const kitC = roomInterior(kitchen.polygon);
  const livMinX = Math.min(...living.polygon.map((p) => p.x));
  const livMaxZ = Math.max(...living.polygon.map((p) => p.z));
  const kitMaxX = Math.max(...kitchen.polygon.map((p) => p.x));
  return [
    { kind: "panel", x: Math.round((livMinX + 0.35) * 100) / 100, z: Math.round((livMaxZ - 0.35) * 100) / 100 },
    { kind: "network", x: Math.round((livC.x - 0.3) * 100) / 100, z: Math.round((livMaxZ - 0.35) * 100) / 100 },
    { kind: "supply", x: Math.round(kitC.x * 100) / 100, z: Math.round(kitC.z * 100) / 100 },
    { kind: "stack", x: Math.round((kitMaxX - 0.25) * 100) / 100, z: Math.round(kitC.z * 100) / 100 },
    ...baths.map((b) => {
      const bc = roomInterior(b.polygon);
      return { kind: "stack" as const, x: Math.round(bc.x * 100) / 100, z: Math.round(bc.z * 100) / 100 };
    }),
    { kind: "ac_outdoor", x: Math.round((kitMaxX - 0.2) * 100) / 100, z: Math.round((kitC.z - 0.3) * 100) / 100 },
  ];
}

const DEMO_ELECTRIC_1: ElectricSettings = {
  smartLevel: "wireless",
  protocol: "zigbee",
  acType: "multi",
  waterHeater: "storage",
  kitchen: ["hob", "oven", "dishwasher", "purifier"],
  laundry: ["washer", "dryer"],
  install: "trunking",
  ceilingH: 2.6,
  floorRaiseMm: 80,
};

const DEMO_ELECTRIC_2: ElectricSettings = {
  smartLevel: "ready",
  protocol: "wifi",
  acType: "split",
  waterHeater: "instant",
  kitchen: ["hob", "purifier"],
  laundry: ["washer"],
  install: "concealed",
  ceilingH: 2.6,
  floorRaiseMm: 80,
};

async function populateWetAndBalcony(ctx: { design: Awaited<ReturnType<typeof createHome>>["design"]; zhihuCalls: number }, darkBath = false) {
  const tryOne = async (primary: string, fallback: string | undefined, room_id: string, near_uid?: string) => {
    const r = await runTool("place_item", { item_id: primary, room_id, ...(near_uid ? { near_uid } : {}) }, ctx);
    if (r.ok) return (r.data as { uid?: string }).uid;
    if (!fallback) return undefined;
    const f = await runTool("place_item", { item_id: fallback, room_id, ...(near_uid ? { near_uid } : {}) }, ctx);
    return f.ok ? (f.data as { uid?: string }).uid : undefined;
  };
  // Kitchen: double-door matte fridge + coffee/prep console (pairs cleanly with custom kitchen_base + kitchen_wall)
  await tryOne("APP-FRIDGE-2D", "APP-FRIDGE-SLIM", "kitchen");
  await tryOne("KIT-PREP-120", undefined, "kitchen");
  // Both bathrooms: frameless glass shower + floating vanity with LED mirror + one-piece ceramic toilet
  for (const [bId, dark] of [["bath", darkBath], ["bath2", true]] as const) {
    await tryOne("BTH-SHW-90", "BTH-SHW-80", bId);
    await tryOne(dark ? "BTH-VAN-65" : "BTH-VAN-80", "BTH-VAN-65", bId);
    await tryOne("BTH-WC-01", "BTH-WC-SLIM", bId);
  }
  // Service yard / balcony: leisure cafe table + rattan chair + ceramic planter box
  const outTbl = await tryOne("OUT-TBL-RD", undefined, "yard");
  await tryOne("OUT-CHR-RAT", "OUT-CHR-FOLD", "yard", outTbl);
  await tryOne("OUT-PLT-BOX", undefined, "yard");
  // Hallway / entry storage where clearance permits
  await tryOne("SHO-SLIM", "SHO-BENCH", "hall");
}

async function populateJapandi(designId: string, designObj: Awaited<ReturnType<typeof createHome>>["design"], fp: Floorplan) {
  const ctx = { design: designObj, zhihuCalls: 2 };
  await runTool("set_finishes", { wallColor: "#efe9de", wallpaper: "plain", floor: "oak" }, ctx);
  await runTool("set_household", { members: [{ age: "adult", room_id: "master" }, { age: "adult", room_id: "master" }], cats: 1 }, ctx);
  const sofa = (await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, ctx)).data as { uid: string };
  await runTool("place_items", {
    items: [
      { item_id: "RUG-WOOL-2x3", room_id: "living", near_uid: sofa.uid },
      { item_id: "TBL-COF-WAL", room_id: "living", near_uid: sofa.uid },
      { item_id: "CAB-TV-OAK", room_id: "living", facing_uid: sofa.uid, ref: "tv" },
      { item_id: "LMP-FLR-PAPER", room_id: "living", near_uid: sofa.uid },
      { item_id: "PLT-OLIVE-150", room_id: "living", near_uid: "$tv" },
      { item_id: "CHR-ARM-MC", room_id: "living", near_uid: sofa.uid },
      { item_id: "TBL-DIN-4", room_id: "living", ref: "din" },
      { item_id: "CHR-DIN-WD", room_id: "living", qty: 4, near_uid: "$din" },
      { item_id: "SHF-OAK-5", room_id: "living" },
    ],
  }, ctx);
  const bed = (await runTool("place_item", { item_id: "BED-Q-OAK", room_id: "master" }, ctx)).data as { uid: string };
  await runTool("place_items", {
    items: [
      { item_id: "RUG-BED-12x18", room_id: "master", near_uid: bed.uid },
      { item_id: "NS-OAK", room_id: "master", qty: 2, near_uid: bed.uid },
      { item_id: "WDR-2D-OAK", room_id: "master" },
      { item_id: "BED-Q-PINE", room_id: "bed2", ref: "b2" },
      { item_id: "RUG-BED-12x18", room_id: "bed2", near_uid: "$b2" },
      { item_id: "NS-PINE", room_id: "bed2", near_uid: "$b2" },
      { item_id: "DSK-OAK-12", room_id: "bed2", ref: "desk" },
      { item_id: "CHR-OFF", room_id: "bed2", near_uid: "$desk" },
      { item_id: "BED-S-90", room_id: "bed3", ref: "b3" },
      { item_id: "NS-PINE", room_id: "bed3", near_uid: "$b3" },
      { item_id: "DSK-PINE", room_id: "bed3", ref: "desk3" },
      { item_id: "CHR-OFF", room_id: "bed3", near_uid: "$desk3" },
    ],
  }, ctx);
  await populateWetAndBalcony(ctx, false);
  ctx.design.utilityPoints = demoMepOrigins(fp);
  ctx.design.electric = DEMO_ELECTRIC_1;
  ctx.design.freightQuotes = [{ id: "demo_fq_01", createdAt: Date.now(), parser: "rules", text: SAMPLE_FREIGHT_QUOTE, ...parseFreightText(SAMPLE_FREIGHT_QUOTE) }];
  ctx.design.renoQuotes = [{ id: "demo_rq_01", createdAt: Date.now(), parser: "rules", company: "ABC Renovation Pte Ltd", text: SAMPLE_RENO_QUOTE, ...parseRenoText(SAMPLE_RENO_QUOTE) }];
  await saveDesign(ctx.design);
  return designId;
}

async function populateModern(designId: string, designObj: Awaited<ReturnType<typeof createHome>>["design"], fp: Floorplan) {
  const ctx = { design: designObj, zhihuCalls: 2 };
  await runTool("set_finishes", { wallColor: "#f3f1ed", wallpaper: "linen", floor: "walnut" }, ctx);
  await runTool("set_household", { members: [{ age: "adult", room_id: "master" }, { age: "adult", room_id: "master" }, { age: "child", room_id: "bed2" }] }, ctx);
  const sofa = (await runTool("place_item", { item_id: "SOF-MD-L", room_id: "living" }, ctx)).data as { uid: string } | undefined;
  const sofaUid = sofa?.uid ?? ((await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, ctx)).data as { uid: string }).uid;
  await runTool("place_items", {
    items: [
      { item_id: "RUG-WOOL-2x3", room_id: "living", near_uid: sofaUid },
      { item_id: "TBL-COF-STN", room_id: "living", near_uid: sofaUid },
      { item_id: "CAB-TV-WAL", room_id: "living", facing_uid: sofaUid, ref: "tv" },
      { item_id: "LMP-FLR-ARC", room_id: "living", near_uid: sofaUid },
      { item_id: "PLT-OLIVE-150", room_id: "living", near_uid: "$tv" },
      { item_id: "TBL-DIN-WAL", room_id: "living", ref: "din" },
      { item_id: "CHR-DIN-MD", room_id: "living", qty: 4, near_uid: "$din" },
    ],
  }, ctx);
  const bed = (await runTool("place_item", { item_id: "BED-K-UPH", room_id: "master" }, ctx)).data as { uid: string } | undefined;
  const bedUid = bed?.uid ?? ((await runTool("place_item", { item_id: "BED-Q-OAK", room_id: "master" }, ctx)).data as { uid: string }).uid;
  await runTool("place_items", {
    items: [
      { item_id: "RUG-BED-12x18", room_id: "master", near_uid: bedUid },
      { item_id: "NS-WHT", room_id: "master", qty: 2, near_uid: bedUid },
      { item_id: "WDR-SL-WHT", room_id: "master" },
      { item_id: "BED-S-90", room_id: "bed2", ref: "b2" },
      { item_id: "RUG-BED-12x18", room_id: "bed2", near_uid: "$b2" },
      { item_id: "DSK-LIFT", room_id: "bed2", ref: "desk" },
      { item_id: "CHR-OFF", room_id: "bed2", near_uid: "$desk" },
      { item_id: "BED-S-90", room_id: "bed3", ref: "b3" },
      { item_id: "NS-WHT", room_id: "bed3", near_uid: "$b3" },
      { item_id: "DSK-PINE", room_id: "bed3", ref: "desk3" },
      { item_id: "CHR-OFF", room_id: "bed3", near_uid: "$desk3" },
    ],
  }, ctx);
  await populateWetAndBalcony(ctx, true);
  ctx.design.utilityPoints = demoMepOrigins(fp);
  ctx.design.electric = DEMO_ELECTRIC_2;
  await saveDesign(ctx.design);
  return designId;
}

async function main() {
  const fp4 = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const existing = (await listHomes()).filter((h) => h.isDemo);
  if (existing.length >= 2) {
    if (process.argv.includes("--refresh")) {
      for (let i = 0; i < existing.length; i++) {
        const h = existing[i];
        const origins = demoMepOrigins(fp4);
        const elec = i === 0 ? DEMO_ELECTRIC_1 : DEMO_ELECTRIC_2;
        await updateHome(h.id, (cur) => ({ ...cur, utilityPoints: origins, electric: elec }));
        const plans = await homeDesigns(h.id);
        for (const p of plans) {
          await saveDesign({ ...p, utilityPoints: origins, electric: elec });
        }
      }
      console.log(`已为 ${existing.length} 套官方示范屋补齐预置水电起点与智能配置。`);
      return;
    }
    console.log(`已有 ${existing.length} 套官方示范屋：`, existing.map((h) => `${h.name} (/h/${h.id})`).join(" · "));
    return;
  }

  const tengah = SAMPLE_ESTATES.find((e) => e.id === "sg-tengah-a")!;
  const demo1 = await createHome({
    name: "示范 · 登加 BTO 四房式（日系原木 · 水电透视）",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: tengah.id,
    project: estateProject(tengah),
    moveIn: suggestedMoveIn(tengah),
    title: "日系原木 · 无线智能 + 一拖多",
    isDemo: true,
  });
  await populateJapandi(demo1.design.id, demo1.design, fp4);

  const demo2 = await createHome({
    name: "示范 · 登加邻居（现代简约 · 拼柜方案）",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: tengah.id,
    project: estateProject(tengah),
    moveIn: suggestedMoveIn(tengah),
    title: "现代胡桃木 · 亲子三口",
    isDemo: true,
  });
  await populateModern(demo2.design.id, demo2.design, fp4);

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
  const open = listGroups(tengah.id).find((g) => g.cutoff >= today);
  const group = open ?? createGroup(tengah.id, demo1.home.id, demo1.design.id, cutoff, today);
  joinGroup(group.id, demo2.home.id, demo2.design.id);

  console.log("已创建官方示范屋（含预置全套水电起点）：");
  console.log(`  1) ${demo1.home.name} -> /h/${demo1.home.id}?plan=${demo1.design.id}`);
  console.log(`  2) ${demo2.home.name} -> /h/${demo2.home.id}?plan=${demo2.design.id}`);
  console.log(`  同楼盘社群页 -> /e/${tengah.id}`);
}

void main();
