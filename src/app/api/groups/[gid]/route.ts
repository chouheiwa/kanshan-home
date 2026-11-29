// 一个拼单：成员凭自己的方案 id 操作。
//   GET ?designId=  成员可见：汇总 + 合并询价单 + 自己的户号；非成员只看到汇总
//   POST { designId }  加入（同楼盘的房屋，截单前）；同一户再次加入 = 换成这个方案
//   DELETE ?designId=  退出
import { authRequiredResponse, resolveAuthSession } from "@/lib/auth";
import { findEstate } from "@/lib/home/estateStore";
import { factoryName } from "@/lib/home/factoryInbox";
import { groupMembers, joinGroup, leaveGroup, loadDesign, loadGroup, loadGroupQuotes, memberOf } from "@/lib/home/store";
import { groupRfqs, groupStatus, householdCode, summarise } from "@/lib/home/groupOrder";
import { evaluateGroupQuote, type GroupQuoteEval } from "@/lib/home/groupQuote";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";
import { assertDesignAccess, assertHomeAccess } from "@/lib/session";

const today = () => new Date().toISOString().slice(0, 10);

async function view(gid: string, designId: string | null) {
  const g = loadGroup(gid);
  const estate = g ? findEstate(g.estateId) : undefined;
  if (!g || !estate) return null;
  const members = await groupMembers(g.id);
  const d = designId ? await loadDesign(designId) : null;
  const mine = d?.homeId ? members.findIndex((m) => m.homeId === d.homeId) : -1;
  const summary = summarise(g, members, estate.market, today());
  const allRfqs = members.length >= 2 ? groupRfqs(g, members, estate.market, estate.name["zh-Hans"]) : [];
  const rfqByFactory = new Map(allRfqs.map((r) => [factoryName(r.factory), r]));
  const groupQuotes: GroupQuoteEval[] = loadGroupQuotes(g.id).flatMap((q) => {
    const r = rfqByFactory.get(q.factory);
    return r ? [evaluateGroupQuote(q, r, members.length)] : [];
  });
  if (mine < 0) return { summary, member: false, groupQuotes };
  return { summary, member: true, myCode: householdCode(mine), myDesignId: members[mine].design.id, rfqs: groupRfqs(g, members, estate.market, estate.name["zh-Hans"]), groupQuotes };
}

export async function GET(req: Request, ctx: { params: Promise<{ gid: string }> }) {
  const designId = new URL(req.url).searchParams.get("designId");
  if (designId) {
    const denied = await assertDesignAccess(req, designId, "read");
    if (denied) return denied;
  }
  const out = await view((await ctx.params).gid, designId);
  return out ? Response.json(out) : Response.json({ error: "not found" }, { status: 404 });
}

export async function POST(req: Request, ctx: { params: Promise<{ gid: string }> }) {
  const gid = (await ctx.params).gid;
  const g = loadGroup(gid);
  if (!g) return Response.json({ error: "not found" }, { status: 404 });
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const designId = typeof body.designId === "string" ? body.designId : "";
  if (!resolveAuthSession(req)) {
    return authRequiredResponse("请先登录后再加入或切换同楼盘拼单。", {
      action: "group_order",
    });
  }
  if (designId) {
    const denied = await assertDesignAccess(req, designId, "write");
    if (denied) return denied;
  }
  const d = designId ? await loadDesign(designId) : null;
  if (!d || d.estateId !== g.estateId || !d.homeId) return Response.json({ error: "Only homes in this estate can join." }, { status: 403 });
  const deniedHome = await assertHomeAccess(req, d.homeId, "write");
  if (deniedHome) return deniedHome;
  if (groupStatus(g, today()) === "closed") return Response.json({ error: "This group order has closed." }, { status: 409 });
  joinGroup(g.id, d.homeId, d.id);
  return Response.json(await view(g.id, d.id));
}

export async function DELETE(req: Request, ctx: { params: Promise<{ gid: string }> }) {
  const gid = (await ctx.params).gid;
  const designId = new URL(req.url).searchParams.get("designId") ?? "";
  if (!resolveAuthSession(req)) {
    return authRequiredResponse("请先登录后再管理同楼盘拼单成员状态。", {
      action: "group_order",
    });
  }
  if (designId) {
    const denied = await assertDesignAccess(req, designId, "write");
    if (denied) return denied;
  }
  const d = await loadDesign(designId);
  if (!d?.homeId || !memberOf(gid, d.homeId)) return Response.json({ error: "not a member" }, { status: 404 });
  const deniedHome = await assertHomeAccess(req, d.homeId, "write");
  if (deniedHome) return deniedHome;
  leaveGroup(gid, d.homeId);
  return Response.json((await view(gid, d.id)) ?? { deleted: true });
}
