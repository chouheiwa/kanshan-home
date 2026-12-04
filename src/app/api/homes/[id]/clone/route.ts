// 一键克隆官方示范屋（或已有房屋）到当前已登录账号名下，供自由编辑而不污染示范数据。
import { requireUserSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { cloneHome } from "@/lib/home/store";
import { assertHomeAccess, readSessionId } from "@/lib/session";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再复制示范屋到你的个人空间。", { action: "clone_home" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertHomeAccess(req, id, "clone");
  if (denied) return denied;
  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  const ownerSid = readSessionId(req) ?? undefined;
  const cloned = await cloneHome(id, ownerSid, auth.user.id);
  if (!cloned) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(cloned);
}
