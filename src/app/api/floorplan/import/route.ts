import crypto from "node:crypto";
import { requireUserSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { normalizePlanFormatParam } from "@/lib/home/imageFormats";
import { MAX_PLAN_BYTES, readUploadedPlan } from "@/lib/home/readPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export const maxDuration = 180;

function logImportSummary(data: Record<string, unknown>): void {
  try {
    console.info(`[floorplan.import] ${JSON.stringify(data)}`);
  } catch {
    // Ignore logging errors
  }
}

export async function POST(req: Request) {
  const reqId = crypto.randomUUID().slice(0, 8);
  const startedAt = Date.now();
  const auth = requireUserSession(req, "请先登录后再上传或识别户型图。", { action: "import_floorplan" });
  if (!auth.ok) return auth.response;
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  const contentType = req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (contentType !== "application/octet-stream" && !["image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/webp"].includes(contentType)) {
    return Response.json({ error: "Expected a binary plan upload." }, { status: 415 });
  }
  const query = new URL(req.url).searchParams;
  const format = normalizePlanFormatParam(query.get("format"));
  if (!format) return Response.json({ error: "Choose a JPG, JPEG, PNG, WebP, DXF, or DWG." }, { status: 415 });
  const width = query.has("width") ? Number(query.get("width")) : undefined;
  if (width !== undefined && (!Number.isFinite(width) || width < 1 || width > 60)) return Response.json({ error: "Enter a plan width from 1 to 60 metres." }, { status: 400 });
  const estimatedWidth = query.has("estimatedWidth") ? Number(query.get("estimatedWidth")) : undefined;
  if (estimatedWidth !== undefined && (!Number.isFinite(estimatedWidth) || estimatedWidth < 1 || estimatedWidth > 60)) {
    return Response.json({ error: "Estimated width must be from 1 to 60 metres." }, { status: 400 });
  }
  const area = query.has("area") ? Number(query.get("area")) : undefined;
  if (area !== undefined && (!Number.isFinite(area) || area < 10 || area > 1500)) return Response.json({ error: "Enter an approximate floor area from 10 to 1500 m²." }, { status: 400 });
  const includeOutdoorParam = query.get("includeOutdoor");
  const includeOutdoor = includeOutdoorParam === "1" || includeOutdoorParam === "true";
  const forceRefreshParam = query.get("forceRefresh");
  const forceRefresh = forceRefreshParam === "1" || forceRefreshParam === "true";
  const rawEngine = query.get("engine")?.trim().toLowerCase();
  const engine = rawEngine === "cv" || rawEngine === "vision" ? rawEngine : "auto";

  let bytesLen = 0;
  let cacheHit = false;
  try {
    const bodyBytes = await readBody(req, MAX_PLAN_BYTES);
    bytesLen = bodyBytes.length;
    const plan = await readUploadedPlan(bodyBytes, format, width, area, {
      includeOutdoor,
      estimatedWidthMetres: estimatedWidth,
      forceRefresh,
      engine,
      onDiagnostic: (d) => {
        cacheHit = d.cacheHit;
      },
    });
    logImportSummary({
      reqId,
      format,
      bytes: bytesLen,
      width: width ?? null,
      estimatedWidth: estimatedWidth ?? null,
      area: area ?? null,
      requestedEngine: engine,
      resultEngine: plan.recognition?.engine ?? null,
      rooms: plan.rooms.length,
      confidence: plan.recognition?.confidence ?? null,
      components: plan.recognition?.connectedComponents ?? 1,
      bboxFillRatio: plan.recognition?.bboxFillRatio ?? null,
      issues: (plan.recognition?.issues ?? []).map((it) => it.code),
      cacheHit,
      elapsedMs: Date.now() - startedAt,
      status: 200,
    });
    return Response.json(plan);
  } catch (error) {
    const status = error instanceof BodyTooLarge ? 413 : 422;
    const errMessage = error instanceof Error ? error.message : String(error);
    logImportSummary({
      reqId,
      format,
      bytes: bytesLen,
      width: width ?? null,
      estimatedWidth: estimatedWidth ?? null,
      area: area ?? null,
      requestedEngine: engine,
      resultEngine: null,
      rooms: 0,
      confidence: null,
      components: null,
      bboxFillRatio: null,
      issues: [],
      cacheHit,
      elapsedMs: Date.now() - startedAt,
      status,
      error: errMessage.slice(0, 240),
    });
    if (error instanceof BodyTooLarge) return Response.json({ error: "Upload a file under 10 MB." }, { status: 413 });
    return Response.json({ error: error instanceof Error && error.message.length < 180 ? error.message : "Could not read the floor plan." }, { status: 422 });
  }
}
