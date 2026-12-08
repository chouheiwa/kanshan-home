// POST /api/render/video:
// 1. Showcase demo instant playback (0.5s, zero login required) for public demo showroom living room.
// 2. Authenticated 2C owner live generation proxy to Colab A100 MiniMax-H3-FL2VA-INT8-Turbo8
//    with persistent SHA-256 disk MP4 cache + per-user/global concurrency guard.
import crypto from "node:crypto";
import sharp from "sharp";
import { requireUserSession } from "@/lib/auth";
import { decodeImageDataUrl } from "@/lib/home/aiRender/provider";
import {
  buildShowcaseDemoVideoResult,
  buildVideoMotionPrompt,
  computeVideoCacheKey,
  DEFAULT_VIDEO_DURATION_SEC,
  DEFAULT_VIDEO_FPS,
  DEFAULT_VIDEO_HEIGHT,
  DEFAULT_VIDEO_WIDTH,
  getActiveTaskForUser,
  getVideoUpstreamConfig,
  hasCachedVideo,
  isGlobalVideoQueueFull,
  isValidVideoTaskId,
  isVideoMotionPreset,
  MINIMAX_H3_VIDEO_MODEL,
  readCachedVideoStat,
  registerVideoTask,
  SHOWCASE_VIDEO_DURATION_SEC,
  videoFileApiUrl,
  type VideoGenerationResult,
  type VideoMotionPreset,
} from "@/lib/home/aiVideoRender";
import { object } from "@/lib/home/importPlan";
import { loadDesign, loadHome } from "@/lib/home/store";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 16_000_000; // Up to start frame + optional last_frame data URLs
const MAX_FRAME_BYTES = 8_000_000;
const SUBMIT_TIMEOUT_MS = 35_000;

async function normalizeFrameForUpstream(dataUrl: string): Promise<{ buffer: Buffer; hash: string } | null> {
  const decoded = decodeImageDataUrl(dataUrl, MAX_FRAME_BYTES);
  if (!decoded) return null;
  const normalized = await sharp(decoded.buffer)
    .rotate()
    .resize({ width: 1280, height: 768, fit: "inside", withoutEnlargement: true })
    .png({ compressionLevel: 6 })
    .toBuffer();
  const hash = crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 16);
  return { buffer: normalized, hash };
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, MAX_BODY_BYTES)).toString("utf8")));
  } catch (e) {
    return Response.json(
      { error: e instanceof BodyTooLarge ? "图片体积过大（单次请求上限 16MB）。" : "无效的视频生成请求参数。" },
      { status: e instanceof BodyTooLarge ? 413 : 400 },
    );
  }

  const designId = typeof body.designId === "string" ? body.designId.trim().slice(0, 80) : "";
  const cameraKey = typeof body.cameraKey === "string" ? body.cameraKey.trim().slice(0, 120) : "living";
  const motionPreset: VideoMotionPreset = isVideoMotionPreset(body.motionPreset) ? body.motionPreset : "push_in";
  const forceRegenerate = body.forceRegenerate === true || body.bypassCache === true;
  const showcaseDemoFlag = body.showcaseDemo === true;
  const hasLastFrameInput = typeof body.lastFrame === "string" && body.lastFrame.trim().length > 0;

  // 1. Public showcase demo instant playback (no login required)
  if (showcaseDemoFlag && !forceRegenerate) {
    return Response.json(buildShowcaseDemoVideoResult(), {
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

  const isDefaultDemoLivingView =
    isOfficialDemoDesign &&
    !forceRegenerate &&
    !hasLastFrameInput &&
    motionPreset === "push_in" &&
    (!cameraKey || cameraKey === "living" || cameraKey.startsWith("living:"));

  if (isDefaultDemoLivingView) {
    return Response.json(buildShowcaseDemoVideoResult(), {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  // 2. Real video generation: strict 2C owner login check (Zhihu OAuth / Judge Sandbox)
  const auth = requireUserSession(
    req,
    "请先使用知乎账号登录，即可解锁自定义房间 MiniMax-H3 实景漫游视频生成。",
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

  const rawImage = typeof body.image === "string" ? body.image : "";
  const firstFrame = await normalizeFrameForUpstream(rawImage);
  if (!firstFrame) {
    return Response.json(
      { error: "请提供有效的首帧图片（支持 PNG/JPEG/WebP，小于 8MB）。" },
      { status: 400 },
    );
  }

  let lastFrame: { buffer: Buffer; hash: string } | null = null;
  if (hasLastFrameInput) {
    lastFrame = await normalizeFrameForUpstream(String(body.lastFrame));
    if (!lastFrame) {
      return Response.json({ error: "尾帧图片格式无效或体积超限（上限 8MB）。" }, { status: 400 });
    }
  }

  const duration =
    typeof body.duration === "number" && Number.isFinite(body.duration)
      ? Math.max(3, Math.min(10, Math.round(body.duration * 10) / 10))
      : DEFAULT_VIDEO_DURATION_SEC;
  const ratio = typeof body.ratio === "string" && /^\d{1,2}:\d{1,2}$/.test(body.ratio.trim()) ? body.ratio.trim() : "16:9";
  const customPrompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 360) : "";
  const roomName = typeof body.roomName === "string" ? body.roomName.trim().slice(0, 80) : "";
  const seed =
    typeof body.seed === "number" && Number.isInteger(body.seed) && body.seed >= 0
      ? body.seed
      : undefined;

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

  // 3. Check persistent MP4 disk cache first
  if (!forceRegenerate && hasCachedVideo(cacheKey)) {
    const stat = readCachedVideoStat(cacheKey);
    const cachedRes: VideoGenerationResult = {
      cacheKey,
      status: "succeeded",
      stage: "done",
      progress: 100,
      cached: true,
      videoUrl: videoFileApiUrl(cacheKey),
      model: stat?.meta?.model ?? MINIMAX_H3_VIDEO_MODEL,
      width: stat?.meta?.width ?? DEFAULT_VIDEO_WIDTH,
      height: stat?.meta?.height ?? DEFAULT_VIDEO_HEIGHT,
      fps: stat?.meta?.fps ?? DEFAULT_VIDEO_FPS,
      durationSec: stat?.meta?.durationSec ?? SHOWCASE_VIDEO_DURATION_SEC,
    };
    return Response.json(cachedRes, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  // 4. Per-user & global concurrency protection
  const activeUserTask = getActiveTaskForUser(auth.user.id);
  if (activeUserTask) {
    if (activeUserTask.cacheKey === cacheKey) {
      const existingRes: VideoGenerationResult = {
        taskId: activeUserTask.taskId,
        cacheKey: activeUserTask.cacheKey,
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

  // 5. Submit async job to Colab A100 MiniMax-H3-FL2VA-INT8-Turbo8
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
