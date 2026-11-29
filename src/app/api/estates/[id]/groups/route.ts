// 楼盘的拼单：GET 公开列表（只有截单日、户数、合计体积）；POST 发起拼单 { designId, cutoff }
import { authRequiredResponse, resolveAuthSession } from "@/lib/auth";
import { findEstate } from "@/lib/home/estateStore";
import { createGroup, groupMembers, groupMembersBatch, listGroups, loadDesign } from "@/lib/home/store";
import { summarise } from "@/lib/home/groupOrder";
import { validDate } from "@/lib/home/timeline";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { assertDesignAccess, assertHomeAccess } from "@/lib/session";

const today = () => new Date().toISOString().slice(0, 10);

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const estate = findEstate((await ctx.params).id);
  if (!estate) return Response.json({ error: "not found" }, { status: 404 });
  const rawGroups = listGroups(estate.id);
  const membersByGroup = await groupMembersBatch(rawGroups.map((g) => g.id));
  const groups = rawGroups.map((g) => summarise(g, membersByGroup.get(g.id) ?? [], estate.market, today()));
  return Response.json({ groups });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  const estate = findEstate((await ctx.params).id);
  if (!estate) return Response.json({ error: "not found" }, { status: 404 });
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const designId = typeof body.designId === "string" ? body.designId : "";
  if (!resolveAuthSession(req)) {
    return authRequiredResponse("请先登录后再发起同楼盘拼单，确保拼单成员真实可联系。", {
      action: "group_order",
    });
  }
  if (designId) {
    const denied = await assertDesignAccess(req, designId, "write");
    if (denied) return denied;
  }
  const d = designId ? await loadDesign(designId) : null;
  if (!d || d.estateId !== estate.id || !d.homeId) return Response.json({ error: "Only homes in this estate can start a group order." }, { status: 403 });
  const deniedHome = await assertHomeAccess(req, d.homeId, "write");
  if (deniedHome) return deniedHome;
  if (!validDate(body.cutoff) || body.cutoff < today()) return Response.json({ error: "Pick a cut-off date from today on, like 2027-01-15." }, { status: 400 });
  try {
    const g = createGroup(estate.id, d.homeId, d.id, body.cutoff, today());
    return Response.json({ group: summarise(g, await groupMembers(g.id), estate.market, today()) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
  }
}
