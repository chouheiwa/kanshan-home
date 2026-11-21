// 公网初审 / 路演一键预热脚本：写入 2 套官方示范屋（isDemo=true）及 1 个同楼盘拼单组，供访客 10 秒体验全流程。
// 用法：npx tsx scripts/seed-showcase.ts
import { createGroup, createHome, joinGroup, listGroups, listHomes, saveDesign } from "../src/lib/home/store";
import { runTool } from "../src/lib/agent/tools";
import { SAMPLE_ESTATES, estateProject, suggestedMoveIn } from "../src/lib/home/estates";
import { parseFreightText, SAMPLE_FREIGHT_QUOTE } from "../src/lib/home/freightQuote";
import { parseRenoText, SAMPLE_RENO_QUOTE } from "../src/lib/home/renoQuote";

async function populateJapandi(designId: string, designObj: Awaited<ReturnType<typeof createHome>>["design"]) {
  const ctx = { design: designObj, zhihuCalls: 2 };
  await runTool("set_finishes", { wallColor: "#efe9de", wallpaper: "plain", floor: "oak" }, ctx);
  await runTool("set_household", { members: [{ age: "adult", room_id: "master" }, { age: "adult", room_id: "master" }], cats: 1 }, ctx);
  const sofa = (await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, ctx)).data as { uid: string };
  await runTool("place_items", {
    items: [
      { item_id: "RUG-WOOL-2x3", room_id: "living", near_uid: sofa.uid },
      { item_id: "TBL-COF-WAL", room_id: "living", near_uid: sofa.uid },
      { item_id: "CAB-TV-OAK", room_id: "living", facing_uid: sofa.uid },
      { item_id: "LMP-FLR-PAPER", room_id: "living", near_uid: sofa.uid },
      { item_id: "CHR-ARM-MC", room_id: "living", near_uid: sofa.uid },
      { item_id: "TBL-DIN-4", room_id: "living", ref: "din" },
      { item_id: "CHR-DIN-WD", room_id: "living", qty: 4, near_uid: "$din" },
      { item_id: "SHF-OAK-5", room_id: "living" },
    ],
  }, ctx);
  const bed = (await runTool("place_item", { item_id: "BED-Q-OAK", room_id: "master" }, ctx)).data as { uid: string };
  await runTool("place_items", {
    items: [
      { item_id: "NS-OAK", room_id: "master", qty: 2, near_uid: bed.uid },
      { item_id: "WDR-2D-OAK", room_id: "master" },
      { item_id: "DSK-OAK-12", room_id: "bed2", ref: "desk" },
      { item_id: "CHR-OFF", room_id: "bed2", near_uid: "$desk" },
    ],
  }, ctx);
  // 附带一份已核对的示例货代账单与示例装修报价，方便评委点开即看「三单全核」
  ctx.design.freightQuotes = [{ id: "demo_fq_01", createdAt: Date.now(), parser: "rules", text: SAMPLE_FREIGHT_QUOTE, ...parseFreightText(SAMPLE_FREIGHT_QUOTE) }];
  ctx.design.renoQuotes = [{ id: "demo_rq_01", createdAt: Date.now(), parser: "rules", company: "ABC Renovation Pte Ltd", text: SAMPLE_RENO_QUOTE, ...parseRenoText(SAMPLE_RENO_QUOTE) }];
  await saveDesign(ctx.design);
  return designId;
}

async function main() {
  const existing = (await listHomes()).filter((h) => h.isDemo);
  if (existing.length >= 2) {
    console.log(`已有 ${existing.length} 套官方示范屋：`, existing.map((h) => `${h.name} (/h/${h.id})`).join(" · "));
    return;
  }

  const tengah = SAMPLE_ESTATES.find((e) => e.id === "sg-tengah-a")!;
  const demo1 = await createHome({
    name: "示范 · 登加 BTO 四房式（日系原木）",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: tengah.id,
    project: estateProject(tengah),
    moveIn: suggestedMoveIn(tengah),
    title: "日系原木 · 约 S$5,800",
    isDemo: true,
  });
  await populateJapandi(demo1.design.id, demo1.design);

  const demo2 = await createHome({
    name: "示范 · 登加邻居（同楼盘拼单）",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: tengah.id,
    project: estateProject(tengah),
    moveIn: suggestedMoveIn(tengah),
    title: "现代简约 · 拼柜方案",
    isDemo: true,
  });
  await populateJapandi(demo2.design.id, demo2.design);

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
  const open = listGroups(tengah.id).find((g) => g.cutoff >= today);
  const group = open ?? createGroup(tengah.id, demo1.home.id, demo1.design.id, cutoff, today);
  joinGroup(group.id, demo2.home.id, demo2.design.id);

  console.log("已创建官方示范屋：");
  console.log(`  1) ${demo1.home.name} -> /h/${demo1.home.id}?plan=${demo1.design.id}`);
  console.log(`  2) ${demo2.home.name} -> /h/${demo2.home.id}?plan=${demo2.design.id}`);
  console.log(`  同楼盘社群页 -> /e/${tengah.id}`);
}

void main();
