// 一键克隆官方示范屋（或已有房屋）到当前访客自己的空间，供自由编辑而不污染示范数据。
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { cloneHome } from "@/lib/home/store";
import { assertHomeAccess, sandboxEnabled, sessionFrom, withSessionCookie } from "@/lib/session";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertHomeAccess(req, id, "clone");
  if (denied) return denied;
  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  const sess = sandboxEnabled() ? sessionFrom(req) : null;
  const cloned = await cloneHome(id, sess?.sid);
  if (!cloned) return Response.json({ error: "not found" }, { status: 404 });
  const res = Response.json(cloned);
  return sess ? withSessionCookie(res, sess) : res;
}
