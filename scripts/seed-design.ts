// 不经过大模型，直接调用智能体工具生成一份示范设计（用于开发检查和离线演示）
// npx tsx scripts/seed-design.ts [market] [lang] [floorplanId]
import { createDesign, saveDesign } from "../src/lib/home/store";
import { runTool } from "../src/lib/agent/tools";
import { loadFloorplan } from "../src/lib/home/floorplan";
import type { Lang } from "../src/lib/home/types";

async function main() {
  const [market = "SG", lang = "en", floorplanId] = process.argv.slice(2);
  const d = await createDesign(market, lang as Lang, floorplanId);
  const fp = loadFloorplan(d.floorplanId);
  const ctx = { design: d, zhihuCalls: 2 }; // 不调用知乎，避免消耗额度
  const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
  const living = fp.rooms.find((r) => r.kind === "living")!.id;
  const place = async (item: string, room: string, near?: string, facing?: string) => {
    const r = await runTool("place_item", { item_id: item, room_id: room, near_uid: near, facing_uid: facing }, ctx);
    console.log(r.ok ? "✓" : "✗", item, r.summary);
    return (r.data as { uid?: string }).uid;
  };
  const sofa = await place("SOF-JP-3", living);
  await place("RUG-WOOL-2x3", living, sofa);
  await place("TBL-COF-STN", living, sofa);
  await place("CHR-ARM-MC", living, sofa);
  await place("CAB-TV-OAK", living, undefined, sofa);
  await place("LMP-FLR-PAPER", living, sofa);
  await place("SHF-WHT-90", living);
  const table = await place("TBL-DIN-4", living);
  for (let i = 0; i < 4; i++) await place("CHR-DIN-WD", living, table);
  if (bedrooms[0]) {
    const bed = await place("BED-Q-OAK", bedrooms[0].id);
    await place("NS-OAK", bedrooms[0].id, bed);
    await place("NS-OAK", bedrooms[0].id, bed);
    await place("WDR-2D-OAK", bedrooms[0].id);
  }
  const study = bedrooms[1] ?? bedrooms[0];
  if (study) {
    const desk = await place("DSK-OAK-12", study.id);
    await place("CHR-OFF", study.id, desk);
  }
  const b = await runTool("get_budget", {}, ctx);
  console.log("budget", b.summary);
  await saveDesign(ctx.design);
  console.log("design", d.id, fp.id);
}
main();
