// 录入 / 更新真实楼盘（存进数据库 estates 表，同 id 覆盖内置示例）。
//   npx tsx scripts/import-estate.ts <estate.json>     录入或更新
//   npx tsx scripts/import-estate.ts --list            列出全部楼盘（含示例）
//   npx tsx scripts/import-estate.ts --delete <id>     删除录入的楼盘（内置示例删不掉）
//
// estate.json 示例见 docs/estate-example.json。每个户型三选一：
//   "floorplanId": 内置示意户型 id（如 "sg-hdb-4rm"）
//   "plan": 户型图文件路径（DXF / PNG，相对 estate.json），PNG 需要同时给 "widthMetres"（户型总宽度，米）
//   "importedFloorplan": 已经是看山户型格式的 JSON
// 户型图请用 HDB / 开发商公开的售楼资料，并在 "source" 写明出处；导入后在网页「户型和墙体」里核对房间和门。
import fs from "node:fs";
import path from "node:path";
import { readUploadedPlan } from "../src/lib/home/readPlan";
import { deleteEstate, listEstates, saveEstate, validateEstate } from "../src/lib/home/estateStore";

async function main() {
  const [arg, extra] = process.argv.slice(2);
  if (!arg) {
    console.error("用法：npx tsx scripts/import-estate.ts <estate.json> | --list | --delete <id>");
    process.exit(2);
  }
  if (arg === "--list") {
    for (const e of listEstates())
      console.log(`${e.id}\t${e.sample ? "示例" : "录入"}\t${e.market}\t${e.name["zh-Hans"]}\t拿钥匙 ${e.keys}\t${e.layouts.map((l) => `${l.flatType["zh-Hans"]}${l.importedFloorplan ? "（导入户型）" : ""}`).join("、")}`);
    return;
  }
  if (arg === "--delete") {
    console.log(deleteEstate(extra ?? "") ? `已删除 ${extra}` : `没有录入过 ${extra}（内置示例不能删）`);
    return;
  }
  const file = path.resolve(arg);
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  // 户型图文件 → 看山户型
  for (const [i, l] of (raw.layouts ?? []).entries()) {
    if (typeof l.plan !== "string") continue;
    const planPath = path.resolve(path.dirname(file), l.plan);
    const format = path.extname(planPath).slice(1).toLowerCase();
    if (!["dxf", "dwg", "png"].includes(format)) throw new Error(`layouts[${i}].plan: 只支持 DXF / DWG / PNG`);
    const plan = await readUploadedPlan(fs.readFileSync(planPath), format, typeof l.widthMetres === "number" ? l.widthMetres : undefined);
    const flat = typeof l.flatType === "string" ? l.flatType : l.flatType?.en ?? `layout-${i + 1}`;
    plan.id = `${raw.id}-${String(flat).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
    l.importedFloorplan = plan;
    delete l.plan;
    console.log(`户型 ${flat}：识别出 ${plan.rooms.length} 个房间、${plan.doors.length} 个门`);
  }
  const estate = validateEstate(raw);
  saveEstate(estate);
  console.log(`已录入 ${estate.id}（${estate.name["zh-Hans"]}），${estate.layouts.length} 个户型。新建房屋时可以选它。`);
}

main().catch((e) => {
  console.error(`录入失败：${(e as Error).message}`);
  process.exit(1);
});
