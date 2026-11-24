import { createDesignInHome } from "@/lib/home/store";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";
import { LANGS, type Lang } from "@/lib/home/types";
import { assertHomeAccess } from "@/lib/session";

/** 在房屋里加一个方案：{ lang, title?, from?（复制哪个方案的摆放和物料） } */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertHomeAccess(req, id, "write");
  if (denied) return denied;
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
