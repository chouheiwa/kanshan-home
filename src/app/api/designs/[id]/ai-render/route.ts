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
import { decodeImageDataUrl, getCloudModelName, newAiRenderId, renderWithProvider } from "@/lib/home/aiRender/provider";
import {
  computeCloudRenderCacheKey,
  computeDesignStructuralHash,
  computeLightingSignature,
  persistRenderImageToOss,
  readCloudRenderCache,
  saveRenderArtifact,
  sha256Hex,
  writeCloudRenderCache,
} from "@/lib/home/aiRender/store";
import { requireUserSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 8_000_000; // 8 MB cap for crisp 1344x832 3D PNG + optional guide & mask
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
  const auth = requireUserSession(req, "请先登录后再使用 AI 效果图渲染。", { action: "ai_render" });
  if (!auth.ok) return auth.response;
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
  const bypassCache = body.bypassCache === true;
  const modelName = getCloudModelName();
  const lightingSig = computeLightingSignature(d);

  // Branch A: Raw-Room Virtual Staging (works even before floorplan upload if desired)
  if (rawKind === "virtual_staging") {
    const rawPhotoDataUrl = typeof body.rawPhotoDataUrl === "string" ? body.rawPhotoDataUrl : "";
    const decodedRawPhoto = decodeImageDataUrl(rawPhotoDataUrl, 6_000_000);
    if (!decodedRawPhoto) {
      return Response.json({ error: "Provide a valid PNG/JPEG/WebP room photo (under 6MB)." }, { status: 400 });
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

    const reqT0 = Date.now();
    const cacheKey = computeCloudRenderCacheKey({
      designStructuralHash: sha256Hex(Buffer.concat([decodedRawPhoto.buffer, Buffer.from(`:${roomKind}:${roomAreaM2 ?? ""}`)])),
      roomId: `staging:${roomKind}`,
      style,
      lighting: lightingSig,
      mode: "virtual_staging",
      normalizedPrompt: customPrompt ?? built.prompt,
      maskHash: "none",
      modelName,
    });

    const renderId = newAiRenderId();
    let out: { mode: "cloud_ai" | "studio_preview"; afterDataUrl: string; providerLabel: string; elapsedMs: number };
    let cacheHit = false;
    let cdnUrl: string | undefined;
    const cached = !bypassCache ? readCloudRenderCache(cacheKey) : null;
    if (cached) {
      cacheHit = true;
      cdnUrl = cached.cdnUrl;
      out = {
        mode: "cloud_ai",
        afterDataUrl: cached.afterDataUrl,
        providerLabel: cached.providerLabel,
        elapsedMs: Math.max(1, Date.now() - reqT0),
      };
    } else {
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
        return Response.json(
          { error: err instanceof Error ? err.message : "AI 渲染服务暂时不可用，请稍后重试。" },
          { status: 502 },
        );
      }
      const decodedOut = decodeImageDataUrl(out.afterDataUrl, 16_000_000);
      if (decodedOut) {
        cdnUrl = (await persistRenderImageToOss(renderId, decodedOut.buffer, decodedOut.mime)) ?? undefined;
        if (out.mode === "cloud_ai") {
          writeCloudRenderCache({
            cacheKey,
            mode: out.mode,
            kind: "virtual_staging",
            style,
            roomId: `staging:${roomKind}`,
            pngBuffer: decodedOut.buffer,
            providerLabel: out.providerLabel,
            modelName,
            cdnUrl,
          });
        }
      }
    }

    const result: AiRenderResult = {
      id: renderId,
      kind: "virtual_staging",
      mode: out.mode,
      style,
      roomKind,
      beforeDataUrl: rawPhotoDataUrl,
      afterDataUrl: out.afterDataUrl,
      ...(cdnUrl ? { cdnUrl } : {}),
      promptUsed: built.prompt,
      negativePrompt: built.negativePrompt,
      elapsedMs: out.elapsedMs,
      createdAt: Date.now(),
      providerLabel: out.providerLabel,
      hasMask: false,
      cacheHit,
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
      cacheHit,
      ...(cdnUrl ? { cdnUrl } : {}),
    });

    return Response.json(result);
  }

  // Branch B: 3D Geometry-Constrained Fast Render / Local Brush Mask Inpainting
  if (d.awaitingFloorplan) {
    return Response.json({ error: "Add a floor plan before rendering." }, { status: 422 });
  }
  const fp = designFloorplan(d);
  const roomId = typeof body.roomId === "string" && body.roomId ? body.roomId : fp.rooms[0]?.id ?? "";
  if (!fp.rooms.some((r) => r.id === roomId)) {
    return Response.json({ error: "Unknown room." }, { status: 400 });
  }

  const sourceImageDataUrl = typeof body.sourceImageDataUrl === "string" ? body.sourceImageDataUrl : "";
  if (!decodeImageDataUrl(sourceImageDataUrl, 6_000_000)) {
    return Response.json({ error: "Provide a valid source viewport image (PNG/JPEG/WebP under 6MB)." }, { status: 400 });
  }

  const guideImageDataUrl =
    typeof body.guideImageDataUrl === "string" && decodeImageDataUrl(body.guideImageDataUrl, 3_000_000)
      ? body.guideImageDataUrl
      : undefined;

  const maskImageDataUrl =
    typeof body.maskImageDataUrl === "string" && body.maskImageDataUrl.length > 0
      ? body.maskImageDataUrl
      : undefined;
  const decodedMask = maskImageDataUrl ? decodeImageDataUrl(maskImageDataUrl, 3_000_000) : null;
  if (maskImageDataUrl && !decodedMask) {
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

  const reqT0 = Date.now();
  const designStructuralHash = computeDesignStructuralHash(d, fp, roomId);
  const cacheKey = computeCloudRenderCacheKey({
    designStructuralHash,
    roomId,
    style,
    lighting: lightingSig,
    mode: kind,
    normalizedPrompt: promptOverride ?? promptBundle.prompt,
    maskHash: decodedMask ? sha256Hex(decodedMask.buffer) : "none",
    modelName,
  });

  const renderId = newAiRenderId();
  let out: { mode: "cloud_ai" | "studio_preview"; afterDataUrl: string; providerLabel: string; elapsedMs: number };
  let cacheHit = false;
  let cdnUrl: string | undefined;
  const cached = !bypassCache ? readCloudRenderCache(cacheKey) : null;
  if (cached) {
    cacheHit = true;
    cdnUrl = cached.cdnUrl;
    out = {
      mode: "cloud_ai",
      afterDataUrl: cached.afterDataUrl,
      providerLabel: cached.providerLabel,
      elapsedMs: Math.max(1, Date.now() - reqT0),
    };
  } else {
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
      return Response.json(
        { error: err instanceof Error ? err.message : "AI 渲染服务暂时不可用，请稍后重试。" },
        { status: 502 },
      );
    }
    const decodedOut = decodeImageDataUrl(out.afterDataUrl, 16_000_000);
    if (decodedOut) {
      cdnUrl = (await persistRenderImageToOss(renderId, decodedOut.buffer, decodedOut.mime)) ?? undefined;
      if (out.mode === "cloud_ai") {
        writeCloudRenderCache({
          cacheKey,
          mode: out.mode,
          kind,
          style,
          roomId,
          pngBuffer: decodedOut.buffer,
          providerLabel: out.providerLabel,
          modelName,
          cdnUrl,
        });
      }
    }
  }

  const result: AiRenderResult = {
    id: renderId,
    kind,
    mode: out.mode,
    style,
    roomId,
    beforeDataUrl: sourceImageDataUrl,
    afterDataUrl: out.afterDataUrl,
    ...(cdnUrl ? { cdnUrl } : {}),
    guideDataUrl: guideImageDataUrl,
    promptUsed: promptBundle.prompt,
    negativePrompt: promptBundle.negativePrompt,
    elapsedMs: out.elapsedMs,
    createdAt: Date.now(),
    providerLabel: out.providerLabel,
    hasMask,
    cacheHit,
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
    cacheHit,
    ...(cdnUrl ? { cdnUrl } : {}),
  });

  // Persist completed room render PNG + metadata for Home covers, ExportView, and Community Gallery
  const decodedAfter = decodeImageDataUrl(result.afterDataUrl, 16_000_000);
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
      cdnUrl,
    });
  }

  return Response.json(result);
}
