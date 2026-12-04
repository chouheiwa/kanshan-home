import { deleteHome, homeDesigns, loadHome, updateHome } from "@/lib/home/store";
import { homeSummary } from "@/lib/home/summary";
import { findMarket } from "@/lib/home/markets";
import { object } from "@/lib/home/importPlan";
import { mergeAccess } from "@/lib/home/access";
import { readBody } from "@/lib/requestBody";
import { estateProject } from "@/lib/home/estates";
import { findEstate } from "@/lib/home/estateStore";
import { requireUserSession } from "@/lib/auth";
import { assertHomeAccess } from "@/lib/session";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertHomeAccess(req, id, "read");
  if (denied) return denied;
  const home = await loadHome(id);
  if (!home) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(homeSummary(home, await homeDesigns(home.id)));
}

/** 改房屋名、目的地、送货尺寸；会同步到这间屋的所有方案。户型和水电点位经方案接口修改。 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再修改房屋信息。", { action: "update_home" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertHomeAccess(req, id, "write");
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid home data." }, { status: 400 });
  }
  let home;
  try {
    home = await updateHome(id, (h) => {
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

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再删除房屋。", { action: "delete_home" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertHomeAccess(req, id, "write");
  if (denied) return denied;
  const ok = await deleteHome(id);
  return ok ? Response.json({ ok }) : Response.json({ error: "not found" }, { status: 404 });
}
