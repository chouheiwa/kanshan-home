// 只读分享链接：GET 取/生成当前链接；DELETE 撤销旧链接并重新生成（旧链接立即失效）。均要求 C 端已登录。
import { authRequiredResponse, resolveAuthSession } from "@/lib/auth";
import { loadDesign, rotateShareToken, shareToken } from "@/lib/home/store";
import { assertDesignAccess } from "@/lib/session";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  if (!resolveAuthSession(req)) {
    return authRequiredResponse("请先登录后再生成只读分享链接，登录后可随时撤销或重置链接。", {
      action: "share_link",
    });
  }
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ path: `/s/${shareToken(d.id)}` }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  if (!resolveAuthSession(req)) {
    return authRequiredResponse("请先登录后再撤销或重置分享链接。", {
      action: "share_revoke",
    });
  }
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ path: `/s/${rotateShareToken(d.id)}` }, { headers: { "Cache-Control": "no-store" } });
}
