import { requireUserSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { MAX_PLAN_BYTES, readUploadedPlan } from "@/lib/home/readPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export const maxDuration = 75;

export async function POST(req: Request) {
  const auth = requireUserSession(req, "请先登录后再上传或识别户型图。", { action: "import_floorplan" });
  if (!auth.ok) return auth.response;
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  if (req.headers.get("content-type")?.split(";")[0] !== "application/octet-stream") return Response.json({ error: "Expected a binary plan upload." }, { status: 415 });
  const query = new URL(req.url).searchParams;
  const format = query.get("format") ?? "";
  if (!["png", "dxf", "dwg"].includes(format)) return Response.json({ error: "Choose a PNG, DXF, or DWG." }, { status: 415 });
  const width = query.has("width") ? Number(query.get("width")) : undefined;
  if (width !== undefined && (!Number.isFinite(width) || width < 1 || width > 60)) return Response.json({ error: "Enter a plan width from 1 to 60 metres." }, { status: 400 });

  try {
    return Response.json(await readUploadedPlan(await readBody(req, MAX_PLAN_BYTES), format, width));
  } catch (error) {
    if (error instanceof BodyTooLarge) return Response.json({ error: "Upload a file under 5 MB." }, { status: 413 });
    return Response.json({ error: error instanceof Error && error.message.length < 180 ? error.message : "Could not read the floor plan." }, { status: 422 });
  }
}
