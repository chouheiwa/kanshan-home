// 冷启动起步方案：三问（谁住 / 风格 / 预算）→ 按风格程序逐件摆放，不调大模型。
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { createDesignInHome, loadHome, saveDesign } from "@/lib/home/store";
import { runTool } from "@/lib/agent/tools";
import { designFloorplan } from "@/lib/home/floorplan";
import { fitBudget } from "@/lib/home/variants";
import { report } from "@/lib/home/budget";
import { findStarterStyle, starterOps, type Occupants } from "@/lib/home/starter";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";
import { LANGS, type Lang } from "@/lib/home/types";
import { assertHomeAccess } from "@/lib/session";

const OCCUPANTS: Occupants[] = ["couple", "family", "solo"];

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const homeId = (await ctx.params).id;
  const denied = await assertHomeAccess(req, homeId, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  const home = await loadHome(homeId);
  if (!home) return Response.json({ error: "not found" }, { status: 404 });
  if (home.awaitingFloorplan) return Response.json({ error: "Choose a floor plan first." }, { status: 400 });
  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const style = findStarterStyle(String(input.style ?? ""));
  if (!style) return Response.json({ error: "Unknown style." }, { status: 400 });
  const occupants = OCCUPANTS.includes(input.occupants as Occupants) ? (input.occupants as Occupants) : "couple";
  const lang: Lang = LANGS.includes(input.lang as Lang) ? (input.lang as Lang) : "en";
  const d = await createDesignInHome(homeId, lang, { title: style.name[lang] });
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  const fp = designFloorplan(d);
  const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
  const roomFor: Record<string, string | undefined> = {
    living: fp.rooms.find((r) => r.kind === "living")?.id ?? fp.rooms[0]?.id,
    master: bedrooms[0]?.id,
    bed2: bedrooms[1]?.id,
  };
  const toolCtx = { design: d, zhihuCalls: 2 };
  const nearUid: Record<string, string> = {};
  let placed = 0;
  for (const op of starterOps(style, occupants)) {
    const roomId = roomFor[op.room];
    if (!roomId) continue;
    const args: Record<string, unknown> = { item_id: op.item, room_id: roomId };
    if (op.near && nearUid[op.near]) args.near_uid = nearUid[op.near];
    if (op.facing && nearUid[op.facing]) args.facing_uid = nearUid[op.facing];
    const r = await runTool("place_item", args, toolCtx);
    if (!r.ok) continue;
    placed++;
    const uid = (r.data as { uid: string }).uid;
    if (op.item.startsWith("SOF-")) nearUid.sofa = uid;
    if (op.item.startsWith("BED-")) nearUid.bed = uid;
    if (op.item.startsWith("TBL-DIN-")) nearUid.table = uid;
    if (op.item.startsWith("DSK-")) nearUid.desk = uid;
  }
  d.finishes = style.finishes;
  const budget = Number(input.budget);
  let fitted = false;
  if (Number.isFinite(budget) && budget > 0 && placed > 0) {
    const fit = fitBudget(d, budget);
    if (fit.reached) {
      d.placements = fit.placements;
      fitted = true;
    }
  }
  await saveDesign(d);
  return Response.json({ design: d, placed, fitted, ...report(d) });
}