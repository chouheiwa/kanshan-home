import { authRequiredResponse, resolveAuthSession } from "@/lib/auth";
import { createDesignInHome } from "@/lib/home/store";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";
import { LANGS, type Lang } from "@/lib/home/types";
import { assertHomeAccess } from "@/lib/session";

/** 在房屋里加一个方案（多版本比选）：要求登录，免费登录后即可管理多版本对比方案并云端同步。 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertHomeAccess(req, id, "write");
  if (denied) return denied;
  const authUser = resolveAuthSession(req);
  if (!authUser) {
    return authRequiredResponse("免费登录后即可为同一套房屋创建多版本比选方案并云端同步。", {
      quotaKey: "homes",
      limit: 1,
      used: 1,
      action: "multi_plan",
    });
  }
  let body: Record<string, unknown>;
  try {
    const raw = await readBody(req, 16 * 1024);
    body = raw.length ? object(JSON.parse(raw.toString("utf8"))) : {};
  } catch {
    return Response.json({ error: "Invalid plan data." }, { status: 400 });
  }
  const lang = LANGS.includes(body.lang as Lang) ? (body.lang as Lang) : "en";
  const d = await createDesignInHome(id, lang, {
    title: typeof body.title === "string" ? body.title : undefined,
    from: typeof body.from === "string" ? body.from : undefined,
  });
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(d);
}
