import { resolveAuthSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { createDesign } from "@/lib/home/store";
import { findMarket } from "@/lib/home/markets";
import { listFloorplans } from "@/lib/home/floorplan";
import { validateImportedPlan } from "@/lib/home/importPlan";
import { LANGS, type ImportedFloorplan, type Lang } from "@/lib/home/types";
import { readSessionId, sandboxEnabled, sessionFrom, withSessionCookie } from "@/lib/session";

export async function POST(req: Request) {
  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  let input: Record<string, unknown>;
  try {
    const body = await readBody(req, 512 * 1024);
    input = body.length ? JSON.parse(body.toString("utf8")) : {};
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
  } catch (error) {
    return error instanceof BodyTooLarge
      ? Response.json({ error: "Design payload is too large." }, { status: 413 })
      : Response.json({ error: "Invalid design data." }, { status: 400 });
  }
  const { market = "SG", lang = "en", floorplanId, importedFloorplan: raw } = input ?? {};
  if (typeof market !== "string" || !findMarket(market) || !LANGS.includes(lang as Lang))
    return Response.json({ error: "bad market or lang" }, { status: 400 });
  let importedFloorplan: ImportedFloorplan | undefined;
  try {
    if (raw !== undefined) importedFloorplan = validateImportedPlan(raw);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 422 });
  }
  if (!importedFloorplan && floorplanId !== undefined && floorplanId !== null && !listFloorplans().some((f) => f.id === floorplanId))
    return Response.json({ error: "unknown floor plan" }, { status: 400 });
  const authUser = resolveAuthSession(req);
  const sess = sandboxEnabled() ? sessionFrom(req) : null;
  const ownerSid = sess?.sid ?? readSessionId(req) ?? undefined;
  const created = await createDesign(
    market.toUpperCase(),
    lang as Lang,
    typeof floorplanId === "string" || floorplanId === null ? floorplanId : undefined,
    importedFloorplan,
    { ownerSid, userId: authUser?.id },
  );
  const res = Response.json(created);
  return sess ? withSessionCookie(res, sess, req) : res;
}
