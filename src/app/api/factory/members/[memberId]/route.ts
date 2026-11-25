// PATCH/DELETE /api/factory/members/[memberId]：仅限本厂 owner 修改成员角色/状态/岗位或移除成员（严格租户隔离 + 禁止停用/删除最后一位 owner）
import {
  deleteFactoryMember,
  isFactoryRole,
  requireFactorySession,
  updateFactoryMember,
} from "@/lib/factoryAuth";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export async function PATCH(req: Request, ctx: { params: Promise<{ memberId: string }> }) {
  const auth = requireFactorySession(req, "canManageMembers");
  if (!auth.ok) return auth.response;
  const { memberId } = await ctx.params;

  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 16 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const patch: { role?: "owner" | "estimator" | "production"; status?: "active" | "disabled"; title?: string } = {};
  if (body.role !== undefined) {
    if (!isFactoryRole(body.role)) {
      return Response.json({ error: "无效的角色类型。" }, { status: 400 });
    }
    patch.role = body.role;
  }
  if (body.status !== undefined) {
    if (body.status !== "active" && body.status !== "disabled") {
      return Response.json({ error: "无效的成员状态。" }, { status: 400 });
    }
    patch.status = body.status;
  }
  if (body.title !== undefined && typeof body.title === "string") {
    patch.title = body.title;
  }

  const res = updateFactoryMember(auth.session.factory.id, memberId, patch);
  if (!res.ok) return Response.json({ error: res.error }, { status: res.status });
  return Response.json({ member: res.member });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ memberId: string }> }) {
  const auth = requireFactorySession(req, "canManageMembers");
  if (!auth.ok) return auth.response;
  const { memberId } = await ctx.params;

  const res = deleteFactoryMember(auth.session.factory.id, memberId);
  if (!res.ok) return Response.json({ error: res.error }, { status: res.status });
  return Response.json({ ok: true });
}
