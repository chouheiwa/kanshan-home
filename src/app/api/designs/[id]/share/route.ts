// 只读分享链接：GET 取当前链接；DELETE 重新生成（旧链接立即失效）
import { loadDesign, rotateShareToken, shareToken } from "@/lib/home/store";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ path: `/s/${shareToken(d.id)}` });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ path: `/s/${rotateShareToken(d.id)}` });
}
