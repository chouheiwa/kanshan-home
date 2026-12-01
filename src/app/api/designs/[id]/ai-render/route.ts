// Stage 10: Geometry-Constrained AI 10-Second Render, Local Brush Mask Inpainting & Raw-Room Virtual Staging API.
import { designFloorplan } from "@/lib/home/floorplan";
import { object } from "@/lib/home/importPlan";
import { loadDesign } from "@/lib/home/store";
import type { Room } from "@/lib/home/types";
import {
  buildArchitecturalPrompt,
  buildVirtualStagingPrompt,
  buildVirtualStagingSummary,
  isAiRenderStyle,
  type AiRenderHistoryItem,
  type AiRenderResult,
} from "@/lib/home/aiRender";
import { decodeImageDataUrl, newAiRenderId, renderWithProvider } from "@/lib/home/aiRender/provider";
import { saveRenderArtifact } from "@/lib/home/aiRender/store";
import { enforceAnonQuota, refundAnonQuota } from "@/lib/anonQuota";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess, withSessionCookie } from "@/lib/session";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 4_800_000; // 4.8 MB strict cap for base64 image + optional mask
const MAX_HISTORY_PER_DESIGN = 12;
const ROOM_KINDS: readonly Room["kind"][] = ["living", "bedroom", "kitchen", "bathroom", "balcony", "other"];

type HistoryStore = Map<string, AiRenderHistoryItem[]>;
const g = globalThis as unknown as { __aiRenderHistory?: HistoryStore };
const historyStore: HistoryStore = (g.__aiRenderHistory ??= new Map());

function recordHistory(item: AiRenderHistoryItem) {
  const list = historyStore.get(item.designId) ?? [];
  list.unshift(item);
  if (list.length > MAX_HISTORY_PER_DESIGN) list.length = MAX_HISTORY_PER_DESIGN;
  historyStore.set(item.designId, list);
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({
    items: historyStore.get(id) ?? [],
    cloudConfigured: Boolean(process.env.AI_RENDER_API_KEY?.trim()),
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.render, clientKey(req)]);
  if (blocked) return blocked;

  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, MAX_BODY_BYTES)).toString("utf8")));
  } catch (e) {
    return Response.json(
      { error: e instanceof BodyTooLarge ? "Image payload too large (max 4.5MB)." : "Invalid AI render request." },
      { status: e instanceof BodyTooLarge ? 413 : 400 },
    );
  }

  const rawKind = typeof body.kind === "string" ? body.kind : "fast_render";
  const style = isAiRenderStyle(body.style) ? body.style : null;
  if (!style) {
    return Response.json({ error: "Unsupported style preset." }, { status: 400 });
  }

  const strength =
    typeof body.strength === "number" && Number.isFinite(body.strength)
      ? Math.max(0.2, Math.min(0.95, body.strength))
      : 0.72;

  // L2 匿名渲染体验额度（与 /renders 合并赠送 1 次；第 2 次起返回 401 AUTH_REQUIRED）
  const quota = enforceAnonQuota(req, "render");
  if (!quota.ok) return quota.response;
  const refundIfAnon = () => {
    if (quota.sess) refundAnonQuota(quota.sess.sid, "render", quota.ip);
  };
  const finish = (res: Response) => (quota.sess ? withSessionCookie(res, quota.sess, req) : res);

  // Branch A: Raw-Room Virtual Staging (works even before floorplan upload if desired)
  if (rawKind === "virtual_staging") {
    const rawPhotoDataUrl = typeof body.rawPhotoDataUrl === "string" ? body.rawPhotoDataUrl : "";
    if (!decodeImageDataUrl(rawPhotoDataUrl, 4_000_000)) {
      refundIfAnon();
      return Response.json({ error: "Provide a valid PNG/JPEG/WebP room photo (under 4MB)." }, { status: 400 });
    }
    const rawRoomKind = typeof body.roomKind === "string" ? body.roomKind : "living";
    const roomKind: Room["kind"] = ROOM_KINDS.includes(rawRoomKind as Room["kind"])
      ? (rawRoomKind as Room["kind"])
      : "living";
    const roomAreaM2 =
      typeof body.roomAreaM2 === "number" && Number.isFinite(body.roomAreaM2) && body.roomAreaM2 > 0
        ? Math.min(200, Math.max(3, body.roomAreaM2))
        : undefined;
    const customPrompt = typeof body.customPrompt === "string" ? body.customPrompt.slice(0, 400) : undefined;
    const marketCode = typeof body.market === "string" && body.market.trim() ? body.market.trim() : d.market;

    const built = buildVirtualStagingPrompt({ roomKind, style, roomAreaM2, customPrompt });
    const stagingSummary = buildVirtualStagingSummary({ roomKind, style, roomAreaM2, marketCode });

    let out;
    try {
      out = await renderWithProvider({
        kind: "virtual_staging",
        style,
        sourceDataUrl: rawPhotoDataUrl,
        prompt: built.prompt,
        negativePrompt: built.negativePrompt,
        promptOverride: customPrompt,
        strength,
      });
    } catch (err) {
      refundIfAnon();
      return finish(
        Response.json(
          { error: err instanceof Error ? err.message : "AI 渲染服务暂时不可用，未消耗您的免费体验次数。" },
          { status: 502 },
        ),
      );
    }

    const result: AiRenderResult = {
      id: newAiRenderId(),
      kind: "virtual_staging",
      mode: out.mode,
      style,
      roomKind,
      beforeDataUrl: rawPhotoDataUrl,
      afterDataUrl: out.afterDataUrl,
      promptUsed: built.prompt,
      negativePrompt: built.negativePrompt,
      elapsedMs: out.elapsedMs,
      createdAt: Date.now(),
      providerLabel: out.providerLabel,
      hasMask: false,
      stagingSummary,
    };

    recordHistory({
      id: result.id,
      designId: d.id,
      kind: result.kind,
      mode: result.mode,
      style: result.style,
      roomKind: result.roomKind,
      promptUsed: result.promptUsed,
      elapsedMs: result.elapsedMs,
      createdAt: result.createdAt,
      providerLabel: result.providerLabel,
      hasMask: false,
    });

    return finish(Response.json(result));
  }

  // Branch B: 3D Geometry-Constrained Fast Render / Local Brush Mask Inpainting
  if (d.awaitingFloorplan) {
    refundIfAnon();
    return Response.json({ error: "Add a floor plan before rendering." }, { status: 422 });
  }
  const fp = designFloorplan(d);
  const roomId = typeof body.roomId === "string" && body.roomId ? body.roomId : fp.rooms[0]?.id ?? "";
  if (!fp.rooms.some((r) => r.id === roomId)) {
    refundIfAnon();
    return Response.json({ error: "Unknown room." }, { status: 400 });
  }

  const sourceImageDataUrl = typeof body.sourceImageDataUrl === "string" ? body.sourceImageDataUrl : "";
  if (!decodeImageDataUrl(sourceImageDataUrl, 4_000_000)) {
    refundIfAnon();
    return Response.json({ error: "Provide a valid source viewport image (PNG/JPEG/WebP under 4MB)." }, { status: 400 });
  }

  const guideImageDataUrl =
    typeof body.guideImageDataUrl === "string" && decodeImageDataUrl(body.guideImageDataUrl, 2_000_000)
      ? body.guideImageDataUrl
      : undefined;

  const maskImageDataUrl =
    typeof body.maskImageDataUrl === "string" && body.maskImageDataUrl.length > 0
      ? body.maskImageDataUrl
      : undefined;
  if (maskImageDataUrl && !decodeImageDataUrl(maskImageDataUrl, 2_000_000)) {
    refundIfAnon();
    return Response.json({ error: "Invalid brush mask image." }, { status: 400 });
  }

  const promptOverride = typeof body.promptOverride === "string" ? body.promptOverride.slice(0, 400) : undefined;
  const hasMask = Boolean(maskImageDataUrl);
  const kind = hasMask || rawKind === "inpaint" ? "inpaint" : "fast_render";

  const promptBundle = buildArchitecturalPrompt(d, fp, {
    roomId,
    style,
    promptOverride,
    hasMask,
  });

  let out;
  try {
    out = await renderWithProvider({
      kind,
      style,
      sourceDataUrl: sourceImageDataUrl,
      guideDataUrl: guideImageDataUrl,
      maskDataUrl: maskImageDataUrl,
      prompt: promptBundle.prompt,
      negativePrompt: promptBundle.negativePrompt,
      promptOverride,
      strength,
    });
  } catch (err) {
    refundIfAnon();
    return finish(
      Response.json(
        { error: err instanceof Error ? err.message : "AI 渲染服务暂时不可用，未消耗您的免费体验次数。" },
        { status: 502 },
      ),
    );
  }

  const result: AiRenderResult = {
    id: newAiRenderId(),
    kind,
    mode: out.mode,
    style,
    roomId,
    beforeDataUrl: sourceImageDataUrl,
    afterDataUrl: out.afterDataUrl,
    guideDataUrl: guideImageDataUrl,
    promptUsed: promptBundle.prompt,
    negativePrompt: promptBundle.negativePrompt,
    elapsedMs: out.elapsedMs,
    createdAt: Date.now(),
    providerLabel: out.providerLabel,
    hasMask,
  };

  recordHistory({
    id: result.id,
    designId: d.id,
    kind: result.kind,
    mode: result.mode,
    style: result.style,
    roomId: result.roomId,
    promptUsed: result.promptUsed,
    elapsedMs: result.elapsedMs,
    createdAt: result.createdAt,
    providerLabel: result.providerLabel,
    hasMask,
  });

  // Persist completed room render PNG + metadata for Home covers, ExportView, and Community Gallery
  const decodedAfter = decodeImageDataUrl(result.afterDataUrl, 8_000_000);
  if (decodedAfter && result.roomId) {
    saveRenderArtifact({
      id: result.id,
      designId: d.id,
      roomId: result.roomId,
      quality: kind === "inpaint" ? "inpaint" : "ai_fast",
      pngBuffer: decodedAfter.buffer,
      style: result.style,
      mode: result.mode,
      providerLabel: result.providerLabel,
    });
  }

  return finish(Response.json(result));
}
