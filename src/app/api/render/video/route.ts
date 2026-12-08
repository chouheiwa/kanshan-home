// POST /api/render/video:
// 1. Showcase demo instant playback (zero login required) returning whole-house / showroom manifest + chapters[].
// 2. Authenticated 2C owner live generation proxy to Colab A100 MiniMax-H3:
//    - mode: "whole_house" -> POST /v1/videos/tour (1..6 rooms, single-swap multi-room stitching + chapters)
//    - mode: "single_room" -> POST /v1/videos/generations (legacy 5s single room / FL2VA first->last)
//    with persistent SHA-256 disk MP4 cache + per-user/global concurrency guard.
import crypto from "node:crypto";
import sharp from "sharp";
import { requireUserSession } from "@/lib/auth";
import { decodeImageDataUrl } from "@/lib/home/aiRender/provider";
import {
  buildShowcaseDemoVideoResult,
  buildVideoMotionPrompt,
  computeVideoCacheKey,
  computeWholeHouseCacheKey,
  DEFAULT_VIDEO_CHAIN_MODE,
  DEFAULT_VIDEO_DURATION_SEC,
  DEFAULT_VIDEO_FPS,
  DEFAULT_VIDEO_HEIGHT,
  DEFAULT_VIDEO_WIDTH,
  DEFAULT_WHOLE_HOUSE_CLIP_DURATION_SEC,
  DEFAULT_WHOLE_HOUSE_TRANSITION_SEC,
  getActiveTaskForUser,
  getVideoUpstreamConfig,
  hasCachedVideo,
  isGlobalVideoQueueFull,
  isValidVideoTaskId,
  isVideoChainMode,
  isVideoGenerationMode,
  isVideoMotionPreset,
  MINIMAX_H3_VIDEO_MODEL,
  normalizeUpstreamChapters,
  readCachedVideoStat,
  registerVideoTask,
  resolveCachedVideoUrl,
  SHOWCASE_VIDEO_DURATION_SEC,
  type VideoChainMode,
  type VideoGenerationMode,
  type VideoGenerationResult,
  type VideoMotionPreset,
  type VideoRoomChapter,
} from "@/lib/home/aiVideoRender";
import {
  estimateWholeHouseDurationSec,
  WHOLE_HOUSE_MAX_ROOMS,
  WHOLE_HOUSE_MIN_ROOMS,
} from "@/lib/home/wholeHouseTourPlanner";
import { object } from "@/lib/home/importPlan";
import { loadDesign, loadHome } from "@/lib/home/store";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 42_000_000; // Up to 6 rooms × (start + end frame) data URLs
const MAX_FRAME_BYTES = 8_000_000;
const SUBMIT_TIMEOUT_MS = 30_000;

async function normalizeFrameForUpstream(
  dataUrl: string,
  format: "png" | "jpeg" = "png",
): Promise<{ buffer: Buffer; hash: string } | null> {
  const decoded = decodeImageDataUrl(dataUrl, MAX_FRAME_BYTES);
  if (!decoded) return null;
  const pipeline = sharp(decoded.buffer)
    .rotate()
    .resize({ width: 1280, height: 768, fit: "inside", withoutEnlargement: true });
  const normalized =
    format === "jpeg"
      ? await pipeline.jpeg({ quality: 90, mozjpeg: true }).toBuffer()
      : await pipeline.png({ compressionLevel: 6 }).toBuffer();
  const hash = crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 16);
  return { buffer: normalized, hash };
}

function buildEstimatedChapters(
  rooms: Array<{ id: string; name: string; nameEn?: string }>,
  clipDuration: number,
  transitionSeconds: number,
  chainMode: VideoChainMode = DEFAULT_VIDEO_CHAIN_MODE,
): VideoRoomChapter[] {
  const step = chainMode === "fl2v_chain" ? clipDuration : Math.max(0.5, clipDuration - transitionSeconds);
  return rooms.map((r, i) => {
    const startSec = Math.round(i * step * 100) / 100;
    const endSec = Math.round((startSec + clipDuration) * 100) / 100;
    return {
      id: r.id,
      name: r.name,
      nameEn: r.nameEn,
      startSec,
      endSec,
    };
  });
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, MAX_BODY_BYTES)).toString("utf8")));
  } catch (e) {
    return Response.json(
      { error: e instanceof BodyTooLarge ? "图片体积过大（单次请求上限 42MB）。" : "无效的视频生成请求参数。" },
      { status: e instanceof BodyTooLarge ? 413 : 400 },
    );
  }

  const mode: VideoGenerationMode = isVideoGenerationMode(body.mode)
    ? body.mode
    : Array.isArray(body.rooms) || body.showcase === true
      ? "whole_house"
      : "single_room";

  const designId = typeof body.designId === "string" ? body.designId.trim().slice(0, 80) : "";
  const forceRegenerate = body.forceRegenerate === true || body.bypassCache === true;
  const showcaseFlag = body.showcase === true || body.showcaseDemo === true;

  // 1. Public showcase demo instant playback (zero login required)
  if (showcaseFlag && !forceRegenerate) {
    return Response.json(buildShowcaseDemoVideoResult(mode), {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  let isOfficialDemoDesign = false;
  if (designId) {
    const design = await loadDesign(designId);
    if (design?.homeId) {
      const home = await loadHome(design.homeId);
      if (home?.isDemo) {
        isOfficialDemoDesign = true;
      }
    }
  }

  // 2. Real video generation: strict 2C owner login check (Zhihu OAuth / Judge Sandbox)
  // Unauthenticated users MUST NOT trigger live GPU video generation (both whole_house and single_room).
  const auth = requireUserSession(
    req,
    "请先使用知乎账号登录，即可解锁自定义全屋/房间 MiniMax-H3 实景漫游视频生成。",
    { action: "ai_video" },
  );
  if (!auth.ok) return auth.response;

  const blocked = limited([LIMITS.render, clientKey(req)]);
  if (blocked) return blocked;

  if (designId && !isOfficialDemoDesign) {
    const design = await loadDesign(designId);
    if (design) {
      const denied = await assertDesignAccess(req, designId, "read");
      if (denied) return denied;
    }
  }

  // ==================== MODE A: WHOLE-HOUSE MULTI-ROOM TOUR ====================
  if (mode === "whole_house") {
    const rawRooms = body.rooms;
    if (!Array.isArray(rawRooms) || rawRooms.length < WHOLE_HOUSE_MIN_ROOMS || rawRooms.length > WHOLE_HOUSE_MAX_ROOMS) {
      return Response.json(
        {
          error: `全屋实景漫游需要选择 ${WHOLE_HOUSE_MIN_ROOMS}–${WHOLE_HOUSE_MAX_ROOMS} 个有效房间。`,
        },
        { status: 400 },
      );
    }

    const rawChainMode = body.chainMode ?? body.chain_mode;
    const chainMode: VideoChainMode = isVideoChainMode(rawChainMode) ? rawChainMode : DEFAULT_VIDEO_CHAIN_MODE;
    const stylePrompt = typeof body.stylePrompt === "string" ? body.stylePrompt.trim().slice(0, 480) : "";
    const ratio =
      typeof body.ratio === "string" && /^\d{1,2}:\d{1,2}$/.test(body.ratio.trim()) ? body.ratio.trim() : "16:9";
    const width =
      typeof body.width === "number" && Number.isFinite(body.width)
        ? Math.max(480, Math.min(1280, Math.round(body.width / 16) * 16))
        : DEFAULT_VIDEO_WIDTH;
    const height =
      typeof body.height === "number" && Number.isFinite(body.height)
        ? Math.max(272, Math.min(720, Math.round(body.height / 16) * 16))
        : DEFAULT_VIDEO_HEIGHT;
    const clipDuration =
      typeof body.clipDuration === "number" && Number.isFinite(body.clipDuration)
        ? Math.max(2.5, Math.min(6.0, Math.round(body.clipDuration * 10) / 10))
        : DEFAULT_WHOLE_HOUSE_CLIP_DURATION_SEC;
    const transitionSeconds =
      typeof body.transitionSeconds === "number" && Number.isFinite(body.transitionSeconds)
        ? Math.max(0, Math.min(1.2, Math.round(body.transitionSeconds * 100) / 100))
        : DEFAULT_WHOLE_HOUSE_TRANSITION_SEC;
    const enhanceKeyframes = body.enhanceKeyframes === true;
    const seed =
      typeof body.seed === "number" && Number.isInteger(body.seed) && body.seed >= 0 ? body.seed : undefined;

    type NormalizedTourRoom = {
      id: string;
      name: string;
      nameEn?: string;
      prompt: string;
      firstFrameB64: string;
      firstFrameHash: string;
      lastFrameB64?: string;
      lastFrameHash?: string;
    };

    const normalizedRooms: NormalizedTourRoom[] = [];
    for (let i = 0; i < rawRooms.length; i++) {
      const item = rawRooms[i];
      if (!item || typeof item !== "object") {
        return Response.json({ error: `第 ${i + 1} 个房间参数格式无效。` }, { status: 400 });
      }
      const rec = item as Record<string, unknown>;
      const id =
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim().slice(0, 64)
          : `room_${i + 1}`;
      const name =
        typeof rec.name === "string" && rec.name.trim()
          ? rec.name.trim().slice(0, 60)
          : id;
      const nameEn =
        typeof rec.nameEn === "string" && rec.nameEn.trim()
          ? rec.nameEn.trim().slice(0, 80)
          : typeof rec.name_en === "string" && rec.name_en.trim()
            ? rec.name_en.trim().slice(0, 80)
            : undefined;
      const roomPrompt =
        typeof rec.prompt === "string" && rec.prompt.trim()
          ? rec.prompt.trim().slice(0, 420)
          : `Slow steady architectural walkthrough of the ${nameEn ?? name}, preserving exact walls, windows, and furniture proportions, photorealistic natural daylight.`;

      const rawFirst =
        typeof rec.firstFrameDataUrl === "string"
          ? rec.firstFrameDataUrl
          : typeof rec.image === "string"
            ? rec.image
            : "";
      const firstNorm = await normalizeFrameForUpstream(rawFirst, "jpeg");
      if (!firstNorm) {
        return Response.json(
          { error: `房间「${name}」首帧图片无效或超过 8MB 限制。` },
          { status: 400 },
        );
      }

      const rawLast =
        typeof rec.lastFrameDataUrl === "string" && rec.lastFrameDataUrl.trim().length > 0
          ? rec.lastFrameDataUrl
          : typeof rec.lastFrame === "string" && rec.lastFrame.trim().length > 0
            ? rec.lastFrame
            : "";
      let lastNorm: { buffer: Buffer; hash: string } | null = null;
      if (rawLast) {
        lastNorm = await normalizeFrameForUpstream(rawLast, "jpeg");
        if (!lastNorm) {
          return Response.json(
            { error: `房间「${name}」尾帧图片无效或超过 8MB 限制。` },
            { status: 400 },
          );
        }
      }

      normalizedRooms.push({
        id,
        name,
        nameEn,
        prompt: roomPrompt,
        firstFrameB64: firstNorm.buffer.toString("base64"),
        firstFrameHash: firstNorm.hash,
        lastFrameB64: lastNorm?.buffer.toString("base64"),
        lastFrameHash: lastNorm?.hash,
      });
    }

    const cacheKey = computeWholeHouseCacheKey({
      designId: designId || `user:${auth.user.id}`,
      chainMode,
      stylePrompt,
      clipDuration,
      transitionSeconds,
      enhanceKeyframes,
      ratio,
      width,
      height,
      rooms: normalizedRooms.map((r) => ({
        id: r.id,
        prompt: r.prompt,
        firstFrameHash: r.firstFrameHash,
        lastFrameHash: r.lastFrameHash,
      })),
    });

    const estimatedDuration = estimateWholeHouseDurationSec(
      normalizedRooms.length,
      clipDuration,
      transitionSeconds,
      chainMode,
    );
    const estimatedChapters = buildEstimatedChapters(normalizedRooms, clipDuration, transitionSeconds, chainMode);

    // Check persistent disk cache first
    if (!forceRegenerate && hasCachedVideo(cacheKey)) {
      const stat = readCachedVideoStat(cacheKey);
      const cachedRes: VideoGenerationResult = {
        cacheKey,
        mode: "whole_house",
        chainMode: stat?.meta?.chainMode ?? chainMode,
        status: "succeeded",
        stage: "done",
        progress: 100,
        cached: true,
        videoUrl: resolveCachedVideoUrl(cacheKey, stat?.meta),
        model: stat?.meta?.model ?? MINIMAX_H3_VIDEO_MODEL,
        width: stat?.meta?.width ?? width,
        height: stat?.meta?.height ?? height,
        fps: stat?.meta?.fps ?? DEFAULT_VIDEO_FPS,
        durationSec: stat?.meta?.durationSec ?? estimatedDuration,
        totalRooms: stat?.meta?.totalRooms ?? normalizedRooms.length,
        chapters: stat?.meta?.chapters ?? estimatedChapters,
      };
      return Response.json(cachedRes, { status: 200, headers: { "Cache-Control": "no-store" } });
    }

    // Per-user & global concurrency protection
    const activeUserTask = getActiveTaskForUser(auth.user.id);
    if (activeUserTask) {
      if (activeUserTask.cacheKey === cacheKey) {
        const existingRes: VideoGenerationResult = {
          taskId: activeUserTask.taskId,
          cacheKey: activeUserTask.cacheKey,
          mode: activeUserTask.mode,
          chainMode: activeUserTask.chainMode ?? chainMode,
          status: activeUserTask.status,
          stage: activeUserTask.stage,
          progress: 10,
          model: MINIMAX_H3_VIDEO_MODEL,
          width: activeUserTask.width,
          height: activeUserTask.height,
          fps: activeUserTask.fps,
          durationSec: activeUserTask.durationSec,
          totalRooms: activeUserTask.totalRooms ?? normalizedRooms.length,
          currentRoomIndex: activeUserTask.currentRoomIndex,
          currentRoomName: activeUserTask.currentRoomName,
          chapters: activeUserTask.chapters ?? estimatedChapters,
        };
        return Response.json(existingRes, { status: 202, headers: { "Cache-Control": "no-store" } });
      }
      return Response.json(
        {
          error: "您当前已有一个视频任务正在 GPU 渲染中，请等待其完成后再提交新任务。",
          activeTaskId: activeUserTask.taskId,
        },
        { status: 429, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (isGlobalVideoQueueFull()) {
      return Response.json(
        { error: "当前 A100 视频渲染队列已满，请稍候片刻再试。" },
        { status: 429, headers: { "Cache-Control": "no-store" } },
      );
    }

    const { v1BaseUrl, apiKey } = getVideoUpstreamConfig();
    if (!apiKey) {
      return Response.json(
        {
          error: "云端 MiniMax-H3 视频引擎暂未配置连接密钥，您可以先一键秒播示范屋全屋实景漫游成片。",
          code: "VIDEO_BACKEND_UNCONFIGURED",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    const tourPayload: Record<string, unknown> = {
      chain_mode: chainMode,
      style_prompt:
        stylePrompt ||
        "Warm modern minimalist interior photography, natural daylight, oak wood flooring, refined plaster walls, architectural magazine lighting",
      ratio,
      width,
      height,
      clip_duration: clipDuration,
      transition_s: transitionSeconds,
      enhance_keyframes: enhanceKeyframes,
      rooms: normalizedRooms.map((r) => ({
        id: r.id,
        name: r.name,
        ...(r.nameEn ? { name_en: r.nameEn } : {}),
        prompt: r.prompt,
        first_frame_b64: r.firstFrameB64,
        ...(r.lastFrameB64 ? { last_frame_b64: r.lastFrameB64 } : {}),
      })),
    };
    if (seed !== undefined) tourPayload.seed = seed;

    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(`${v1BaseUrl}/videos/tour`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(tourPayload),
        signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
      });
    } catch (err) {
      return Response.json(
        {
          error:
            err instanceof Error && err.name === "TimeoutError"
              ? "连接 A100 全屋漫游渲染服务超时，请稍后重试。"
              : "无法连接到云端 MiniMax-H3 视频渲染服务，请确认后端在线后重试。",
        },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!upstreamRes.ok) {
      const errPayload = (await upstreamRes.json().catch(() => null)) as { detail?: string; error?: string } | null;
      const msg = errPayload?.detail || errPayload?.error || `视频引擎返回错误（HTTP ${upstreamRes.status}）`;
      return Response.json({ error: msg }, { status: upstreamRes.status === 429 ? 429 : 502 });
    }

    const upstreamJson = (await upstreamRes.json().catch(() => null)) as {
      task_id?: string;
      status?: string;
      mode?: string;
      total_rooms?: number;
      width?: number;
      height?: number;
      fps?: number;
      duration_s?: number;
      chapters?: unknown;
    } | null;

    const taskId = typeof upstreamJson?.task_id === "string" ? upstreamJson.task_id.trim() : "";
    if (!isValidVideoTaskId(taskId)) {
      return Response.json({ error: "视频渲染服务返回了无效的任务编号。" }, { status: 502 });
    }

    const resWidth = typeof upstreamJson?.width === "number" && upstreamJson.width > 0 ? upstreamJson.width : width;
    const resHeight = typeof upstreamJson?.height === "number" && upstreamJson.height > 0 ? upstreamJson.height : height;
    const resFps = typeof upstreamJson?.fps === "number" && upstreamJson.fps > 0 ? upstreamJson.fps : DEFAULT_VIDEO_FPS;
    const resDuration =
      typeof upstreamJson?.duration_s === "number" && upstreamJson.duration_s > 0
        ? upstreamJson.duration_s
        : estimatedDuration;
    const totalRooms =
      typeof upstreamJson?.total_rooms === "number" && upstreamJson.total_rooms > 0
        ? upstreamJson.total_rooms
        : normalizedRooms.length;
    const chapters = normalizeUpstreamChapters(upstreamJson?.chapters) ?? estimatedChapters;

    registerVideoTask({
      taskId,
      cacheKey,
      mode: "whole_house",
      chainMode,
      userId: auth.user.id,
      designId: designId || `user:${auth.user.id}`,
      cameraKey: `tour:${chainMode}:${normalizedRooms.map((r) => r.id).join("+")}`,
      motionPreset: "first_last_flythrough",
      durationSec: resDuration,
      width: resWidth,
      height: resHeight,
      fps: resFps,
      status: "queued",
      stage: "queued",
      totalRooms,
      currentRoomIndex: 0,
      currentRoomName: normalizedRooms[0]?.name,
      chapters,
    });

    const accepted: VideoGenerationResult = {
      taskId,
      cacheKey,
      mode: "whole_house",
      chainMode,
      status: "queued",
      stage: "queued",
      progress: 4,
      model: MINIMAX_H3_VIDEO_MODEL,
      width: resWidth,
      height: resHeight,
      fps: resFps,
      durationSec: resDuration,
      totalRooms,
      currentRoomIndex: 0,
      currentRoomName: normalizedRooms[0]?.name,
      chapters,
    };

    return Response.json(accepted, { status: 202, headers: { "Cache-Control": "no-store" } });
  }

  // ==================== MODE B: LEGACY SINGLE-ROOM 5s CLIP ====================
  const cameraKey = typeof body.cameraKey === "string" ? body.cameraKey.trim().slice(0, 120) : "living";
  const rawMotion = body.motionPreset ?? body.motionMode;
  const motionPreset: VideoMotionPreset = isVideoMotionPreset(rawMotion) ? rawMotion : "push_in";
  const rawImage =
    typeof body.image === "string" && body.image.trim().length > 0
      ? body.image
      : typeof body.imageDataUrl === "string"
        ? body.imageDataUrl
        : "";
  const rawLastFrame =
    typeof body.lastFrame === "string" && body.lastFrame.trim().length > 0
      ? body.lastFrame
      : typeof body.lastFrameDataUrl === "string"
        ? body.lastFrameDataUrl
        : "";
  const hasLastFrameInput = rawLastFrame.trim().length > 0;

  const firstFrame = await normalizeFrameForUpstream(rawImage, "png");
  if (!firstFrame) {
    return Response.json(
      { error: "请提供有效的首帧图片（支持 PNG/JPEG/WebP，小于 8MB）。" },
      { status: 400 },
    );
  }

  let lastFrame: { buffer: Buffer; hash: string } | null = null;
  if (hasLastFrameInput) {
    lastFrame = await normalizeFrameForUpstream(rawLastFrame, "png");
    if (!lastFrame) {
      return Response.json({ error: "尾帧图片格式无效或体积超限（上限 8MB）。" }, { status: 400 });
    }
  }

  const duration =
    typeof body.duration === "number" && Number.isFinite(body.duration)
      ? Math.max(3, Math.min(10, Math.round(body.duration * 10) / 10))
      : DEFAULT_VIDEO_DURATION_SEC;
  const ratio =
    typeof body.ratio === "string" && /^\d{1,2}:\d{1,2}$/.test(body.ratio.trim()) ? body.ratio.trim() : "16:9";
  const customPrompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 360) : "";
  const roomName = typeof body.roomName === "string" ? body.roomName.trim().slice(0, 80) : "";
  const seed =
    typeof body.seed === "number" && Number.isInteger(body.seed) && body.seed >= 0 ? body.seed : undefined;

  const finalPrompt = buildVideoMotionPrompt(motionPreset, customPrompt, roomName);

  const cacheKey = computeVideoCacheKey({
    designId: designId || `user:${auth.user.id}`,
    cameraKey,
    motionPreset,
    duration,
    hasLastFrame: Boolean(lastFrame),
    prompt: customPrompt,
    sourceHash: firstFrame.hash,
    lastFrameHash: lastFrame?.hash,
  });

  // Check persistent MP4 disk cache first
  if (!forceRegenerate && hasCachedVideo(cacheKey)) {
    const stat = readCachedVideoStat(cacheKey);
    const cachedRes: VideoGenerationResult = {
      cacheKey,
      mode: "single_room",
      status: "succeeded",
      stage: "done",
      progress: 100,
      cached: true,
      videoUrl: resolveCachedVideoUrl(cacheKey, stat?.meta),
      model: stat?.meta?.model ?? MINIMAX_H3_VIDEO_MODEL,
      width: stat?.meta?.width ?? DEFAULT_VIDEO_WIDTH,
      height: stat?.meta?.height ?? DEFAULT_VIDEO_HEIGHT,
      fps: stat?.meta?.fps ?? DEFAULT_VIDEO_FPS,
      durationSec: stat?.meta?.durationSec ?? SHOWCASE_VIDEO_DURATION_SEC,
    };
    return Response.json(cachedRes, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  // Per-user & global concurrency protection
  const activeUserTask = getActiveTaskForUser(auth.user.id);
  if (activeUserTask) {
    if (activeUserTask.cacheKey === cacheKey) {
      const existingRes: VideoGenerationResult = {
        taskId: activeUserTask.taskId,
        cacheKey: activeUserTask.cacheKey,
        mode: activeUserTask.mode,
        status: activeUserTask.status,
        stage: activeUserTask.stage,
        progress: 10,
        model: MINIMAX_H3_VIDEO_MODEL,
        width: activeUserTask.width,
        height: activeUserTask.height,
        fps: activeUserTask.fps,
        durationSec: activeUserTask.durationSec,
      };
      return Response.json(existingRes, { status: 202, headers: { "Cache-Control": "no-store" } });
    }
    return Response.json(
      {
        error: "您当前已有一个视频任务正在 GPU 渲染中，请等待其完成后再提交新视角。",
        activeTaskId: activeUserTask.taskId,
      },
      { status: 429, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (isGlobalVideoQueueFull()) {
    return Response.json(
      { error: "当前 A100 视频渲染队列已满，请稍候片刻再试。" },
      { status: 429, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { v1BaseUrl, apiKey } = getVideoUpstreamConfig();
  if (!apiKey) {
    return Response.json(
      {
        error: "云端 MiniMax-H3 视频引擎暂未配置连接密钥，您可以先一键秒播示范屋真实成片。",
        code: "VIDEO_BACKEND_UNCONFIGURED",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Submit async job to Colab A100 MiniMax-H3-FL2VA-INT8-Turbo8
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(firstFrame.buffer)], { type: "image/png" }), "first_frame.png");
  if (lastFrame) {
    form.append("last_frame", new Blob([new Uint8Array(lastFrame.buffer)], { type: "image/png" }), "last_frame.png");
  }
  form.append("prompt", finalPrompt);
  form.append("duration", String(duration));
  form.append("ratio", ratio);
  if (seed !== undefined) {
    form.append("seed", String(seed));
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(`${v1BaseUrl}/videos/generations`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
    });
  } catch (err) {
    return Response.json(
      {
        error:
          err instanceof Error && err.name === "TimeoutError"
            ? "连接 A100 视频渲染服务超时，请稍后重试。"
            : "无法连接到云端 MiniMax-H3 视频渲染服务，请确认后端在线后重试。",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!upstreamRes.ok) {
    const errPayload = (await upstreamRes.json().catch(() => null)) as { detail?: string; error?: string } | null;
    const msg = errPayload?.detail || errPayload?.error || `视频引擎返回错误（HTTP ${upstreamRes.status}）`;
    return Response.json({ error: msg }, { status: upstreamRes.status === 429 ? 429 : 502 });
  }

  const upstreamJson = (await upstreamRes.json().catch(() => null)) as {
    task_id?: string;
    status?: string;
    width?: number;
    height?: number;
    fps?: number;
    duration_s?: number;
  } | null;

  const taskId = typeof upstreamJson?.task_id === "string" ? upstreamJson.task_id.trim() : "";
  if (!isValidVideoTaskId(taskId)) {
    return Response.json({ error: "视频渲染服务返回了无效的任务编号。" }, { status: 502 });
  }

  const width = typeof upstreamJson?.width === "number" && upstreamJson.width > 0 ? upstreamJson.width : DEFAULT_VIDEO_WIDTH;
  const height = typeof upstreamJson?.height === "number" && upstreamJson.height > 0 ? upstreamJson.height : DEFAULT_VIDEO_HEIGHT;
  const fps = typeof upstreamJson?.fps === "number" && upstreamJson.fps > 0 ? upstreamJson.fps : DEFAULT_VIDEO_FPS;
  const durationSec =
    typeof upstreamJson?.duration_s === "number" && upstreamJson.duration_s > 0
      ? upstreamJson.duration_s
      : SHOWCASE_VIDEO_DURATION_SEC;

  registerVideoTask({
    taskId,
    cacheKey,
    mode: "single_room",
    userId: auth.user.id,
    designId: designId || `user:${auth.user.id}`,
    cameraKey,
    motionPreset,
    durationSec,
    width,
    height,
    fps,
    status: "queued",
    stage: "queued",
  });

  const accepted: VideoGenerationResult = {
    taskId,
    cacheKey,
    mode: "single_room",
    status: "queued",
    stage: "queued",
    progress: 4,
    model: MINIMAX_H3_VIDEO_MODEL,
    width,
    height,
    fps,
    durationSec,
  };

  return Response.json(accepted, { status: 202, headers: { "Cache-Control": "no-store" } });
}
