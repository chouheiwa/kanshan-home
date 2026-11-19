import { deleteHome, homeDesigns, loadHome, updateHome } from "@/lib/home/store";
import { homeSummary } from "@/lib/home/summary";
import { findMarket } from "@/lib/home/markets";
import { object } from "@/lib/home/importPlan";
import { mergeAccess } from "@/lib/home/access";
import { readBody } from "@/lib/requestBody";
import { estateProject } from "@/lib/home/estates";
import { findEstate } from "@/lib/home/estateStore";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const home = await loadHome((await ctx.params).id);
  if (!home) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(homeSummary(home, await homeDesigns(home.id)));
}

/** 改房屋名、目的地、送货尺寸；会同步到这间屋的所有方案。户型和水电点位经方案接口修改。 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid home data." }, { status: 400 });
  }
  let home;
  try {
    home = await updateHome((await ctx.params).id, (h) => {
    if (typeof body.name === "string") h.name = body.name.trim().slice(0, 60);
    if (typeof body.market === "string" && findMarket(body.market)) h.market = body.market.toUpperCase();
    if (body.access && typeof body.access === "object") h.access = mergeAccess(h.access, object(body.access));
    // 加入 / 退出楼盘社群；加入时项目名改成楼盘名，和同楼盘的人拼柜
    if (body.estateId === null) delete h.estateId;
    else if (typeof body.estateId === "string") {
      const estate = findEstate(body.estateId);
      if (!estate || estate.market !== h.market) throw new Error("Unknown estate for this destination.");
      h.estateId = estate.id;
      h.project = estateProject(estate);
    }
    return h;
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  if (!home) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(homeSummary(home, await homeDesigns(home.id)));
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const ok = await deleteHome((await ctx.params).id);
  return ok ? Response.json({ ok }) : Response.json({ error: "not found" }, { status: 404 });
}
