// Stage 10: Pure-TS room render route (replaces legacy server render queue with zero external binaries).
import { buildArchitecturalPrompt, isAiRenderStyle, type AiRenderStyle } from "@/lib/home/aiRender";
import { decodeImageDataUrl, newAiRenderId, renderWithProvider, synthesizeRoomBasePng } from "@/lib/home/aiRender/provider";
import { listJobs, persistRenderImageToOss, saveRenderArtifact } from "@/lib/home/aiRender/store";
import { designFloorplan } from "@/lib/home/floorplan";
import { object } from "@/lib/home/importPlan";
import { loadDesign } from "@/lib/home/store";
import { requireUserSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";

export const runtime = "nodejs";

/** Instant pure-TS / AI architectural render endpoint: { roomId, quality?, style? } */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再渲染效果图或全景图。", { action: "render_room" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.render, clientKey(req)]);
  if (blocked) return blocked;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  if (d.awaitingFloorplan) return Response.json({ error: "Add a floor plan before rendering." }, { status: 422 });

  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "Invalid render request." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const fp = designFloorplan(d);
  const roomId = typeof body.roomId === "string" ? body.roomId : "";
  if (!fp.rooms.some((r) => r.id === roomId)) return Response.json({ error: "Unknown room" }, { status: 400 });

  const rawQuality = typeof body.quality === "string" ? body.quality : "preview";
  const quality = rawQuality === "panorama" || rawQuality === "final" ? rawQuality : "preview";
  const style: AiRenderStyle = isAiRenderStyle(body.style) ? body.style : "cream_wood";

  const roomTile = d.tiling?.rooms?.[roomId];
  const floorHex =
    roomTile?.color ??
    (d.finishes?.floor === "walnut" ? "#8A6242" : d.finishes?.floor === "tile" ? "#D6D8DC" : "#C9A679");

  const baseDataUrl = await synthesizeRoomBasePng({
    wallColor: d.finishes?.wallColor,
    floorHex,
    width: quality === "panorama" ? 1200 : quality === "final" ? 1024 : 880,
    height: quality === "panorama" ? 600 : quality === "final" ? 640 : 540,
  });

  const promptBundle = buildArchitecturalPrompt(d, fp, { roomId, style });
  const out = await renderWithProvider({
    kind: "fast_render",
    style,
    sourceDataUrl: baseDataUrl,
    prompt: promptBundle.prompt,
    negativePrompt: promptBundle.negativePrompt,
  });

  const decoded = decodeImageDataUrl(out.afterDataUrl, 8_000_000);
  if (!decoded) return Response.json({ error: "Failed to encode rendered image." }, { status: 500 });

  const renderId = newAiRenderId();
  const cdnUrl = (await persistRenderImageToOss(renderId, decoded.buffer, decoded.mime)) ?? undefined;
  const record = saveRenderArtifact({
    id: renderId,
    designId: d.id,
    roomId,
    quality,
    pngBuffer: decoded.buffer,
    style,
    mode: out.mode,
    providerLabel: out.providerLabel,
    cdnUrl,
  });

  return Response.json(record);
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  return Response.json({ jobs: listJobs(id) });
}
