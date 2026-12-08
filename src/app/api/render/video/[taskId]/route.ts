// GET /api/render/video/[taskId]:
// Authenticated polling proxy for Colab A100 MiniMax-H3 video tasks (both whole_house and single_room).
// Propagates per-room progress & chapters[], and when upstream reports `succeeded`, downloads the MP4 once
// (with generous >=60s timeout for 15–30MB whole-house videos) and atomically persists it into `render-video-cache/`.
import { requireUserSession } from "@/lib/auth";
import {
  getVideoStageProgressFallback,
  getVideoTask,
  getVideoUpstreamConfig,
  hasCachedVideo,
  isValidVideoTaskId,
  isVideoChainMode,
  isVideoGenerationMode,
  isVideoTaskStage,
  MINIMAX_H3_VIDEO_MODEL,
  normalizeUpstreamChapters,
  persistVideoBufferToOss,
  readCachedVideoStat,
  resolveCachedVideoUrl,
  updateVideoTask,
  VIDEO_STAGE_LABELS,
  videoFileApiUrl,
  writeCachedVideoAtomic,
  type VideoChainMode,
  type VideoGenerationMode,
  type VideoGenerationResult,
  type VideoTaskStage,
  type VideoTaskStatus,
} from "@/lib/home/aiVideoRender";

export const runtime = "nodejs";

const POLL_TIMEOUT_MS = 25_000;
const DOWNLOAD_TIMEOUT_MS = 90_000;
const MAX_VIDEO_BYTES = 120_000_000;

export async function GET(req: Request, ctx: { params: Promise<{ taskId: string }> }) {
  const { taskId } = await ctx.params;
  if (!isValidVideoTaskId(taskId)) {
    return Response.json({ error: "无效的视频任务编号。" }, { status: 400 });
  }

  const auth = requireUserSession(req, "请先登录后查看视频渲染进度。", { action: "ai_video" });
  if (!auth.ok) return auth.response;

  const task = getVideoTask(taskId);
  if (!task) {
    return Response.json({ error: "未找到对应的视频渲染任务或任务已过期。" }, { status: 404 });
  }
  if (task.userId !== auth.user.id && auth.user.role !== "admin") {
    return Response.json({ error: "无权查看其他用户的视频渲染任务。" }, { status: 403 });
  }

  // Already persisted locally (or on OSS CDN)
  if (task.status === "succeeded" && hasCachedVideo(task.cacheKey)) {
    const stat = readCachedVideoStat(task.cacheKey);
    const doneRes: VideoGenerationResult = {
      taskId,
      cacheKey: task.cacheKey,
      mode: task.mode,
      chainMode: task.chainMode ?? stat?.meta?.chainMode,
      status: "succeeded",
      stage: "done",
      progress: 100,
      cached: true,
      videoUrl: task.videoUrl || resolveCachedVideoUrl(task.cacheKey, stat?.meta),
      model: MINIMAX_H3_VIDEO_MODEL,
      width: task.width,
      height: task.height,
      fps: task.fps,
      durationSec: task.durationSec,
      totalRooms: task.totalRooms ?? stat?.meta?.totalRooms,
      chapters: task.chapters ?? stat?.meta?.chapters,
    };
    return Response.json(doneRes, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  const { v1BaseUrl, apiKey } = getVideoUpstreamConfig();
  if (!apiKey) {
    return Response.json({ error: "云端 MiniMax-H3 视频服务未配置访问密钥。" }, { status: 503 });
  }

  let pollRes: Response;
  try {
    pollRes = await fetch(`${v1BaseUrl}/videos/tasks/${encodeURIComponent(taskId)}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
    });
  } catch {
    return Response.json({ error: "轮询云端视频任务状态超时，请稍后重试。" }, { status: 502 });
  }

  if (!pollRes.ok) {
    if (pollRes.status === 404) {
      updateVideoTask(taskId, { status: "failed", stage: "failed", error: "Upstream task not found" });
      return Response.json({ error: "云端视频任务已过期或不存在。" }, { status: 404 });
    }
    return Response.json({ error: `查询视频状态失败（HTTP ${pollRes.status}）。` }, { status: 502 });
  }

  const payload = (await pollRes.json().catch(() => null)) as {
    status?: string;
    stage?: string;
    mode?: string;
    chain_mode?: string;
    progress?: number;
    elapsed_s?: number;
    width?: number;
    height?: number;
    fps?: number;
    duration_s?: number;
    current_room_index?: number;
    total_rooms?: number;
    current_room_name?: string;
    chapters?: unknown;
    error?: string | null;
  } | null;

  const mode: VideoGenerationMode = isVideoGenerationMode(payload?.mode) ? payload.mode : task.mode;
  const chainMode: VideoChainMode | undefined = isVideoChainMode(payload?.chain_mode)
    ? payload.chain_mode
    : task.chainMode;
  const rawStatus = payload?.status;
  const status: VideoTaskStatus =
    rawStatus === "succeeded" || rawStatus === "failed" || rawStatus === "running" || rawStatus === "queued"
      ? rawStatus
      : "running";
  const stage: VideoTaskStage = isVideoTaskStage(payload?.stage)
    ? payload.stage
    : status === "succeeded"
      ? "done"
      : status === "failed"
        ? "failed"
        : "queued";
  const elapsedSec =
    typeof payload?.elapsed_s === "number" && Number.isFinite(payload.elapsed_s)
      ? Math.round(payload.elapsed_s * 10) / 10
      : Math.max(0, Math.round((Date.now() - task.createdAt) / 100) / 10);
  const width = typeof payload?.width === "number" && payload.width > 0 ? payload.width : task.width;
  const height = typeof payload?.height === "number" && payload.height > 0 ? payload.height : task.height;
  const fps = typeof payload?.fps === "number" && payload.fps > 0 ? payload.fps : task.fps;
  const durationSec =
    typeof payload?.duration_s === "number" && payload.duration_s > 0 ? payload.duration_s : task.durationSec;

  const totalRooms =
    typeof payload?.total_rooms === "number" && payload.total_rooms > 0
      ? Math.trunc(payload.total_rooms)
      : task.totalRooms;
  const currentRoomIndex =
    typeof payload?.current_room_index === "number" && Number.isFinite(payload.current_room_index)
      ? Math.max(0, Math.trunc(payload.current_room_index))
      : task.currentRoomIndex;
  const currentRoomName =
    typeof payload?.current_room_name === "string" && payload.current_room_name.trim()
      ? payload.current_room_name.trim()
      : task.currentRoomName;
  const chapters = normalizeUpstreamChapters(payload?.chapters) ?? task.chapters;

  if (status === "failed") {
    const errMsg =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error.trim()
        : "视频生成失败，请稍后重试。";
    updateVideoTask(taskId, {
      mode,
      status: "failed",
      stage: "failed",
      error: errMsg,
      totalRooms,
      currentRoomIndex,
      currentRoomName,
      chapters,
    });
    const failedRes: VideoGenerationResult = {
      taskId,
      cacheKey: task.cacheKey,
      mode,
      chainMode,
      status: "failed",
      stage: "failed",
      progress: 0,
      model: MINIMAX_H3_VIDEO_MODEL,
      width,
      height,
      fps,
      durationSec,
      elapsedSec,
      totalRooms,
      currentRoomIndex,
      currentRoomName,
      chapters,
      error: errMsg,
    };
    return Response.json(failedRes, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  if (status === "succeeded") {
    let ossUrl: string | null = null;
    if (!hasCachedVideo(task.cacheKey)) {
      let fileRes: Response;
      try {
        fileRes = await fetch(`${v1BaseUrl}/videos/tasks/${encodeURIComponent(taskId)}/file`, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
        });
      } catch {
        return Response.json({ error: "下载已生成的 MP4 视频超时，请稍后重试。" }, { status: 502 });
      }
      if (!fileRes.ok) {
        return Response.json({ error: `获取 MP4 成片失败（HTTP ${fileRes.status}）。` }, { status: 502 });
      }
      const arr = await fileRes.arrayBuffer();
      if (!arr.byteLength || arr.byteLength > MAX_VIDEO_BYTES) {
        return Response.json({ error: "MP4 成片文件异常或超出大小限制。" }, { status: 502 });
      }
      const mp4Buffer = Buffer.from(arr);
      ossUrl = await persistVideoBufferToOss(task.cacheKey, mp4Buffer);
      const saved = writeCachedVideoAtomic(task.cacheKey, mp4Buffer, {
        mode,
        chainMode,
        designId: task.designId,
        cameraKey: task.cameraKey,
        motionPreset: task.motionPreset,
        durationSec,
        width,
        height,
        fps,
        model: MINIMAX_H3_VIDEO_MODEL,
        totalRooms,
        chapters,
        ossUrl: ossUrl ?? undefined,
      });
      if (!saved.ok && !ossUrl) {
        return Response.json({ error: "本地缓存写入 MP4 失败，请检查磁盘权限。" }, { status: 500 });
      }
    } else {
      const stat = readCachedVideoStat(task.cacheKey);
      ossUrl = stat?.meta?.ossUrl ?? null;
    }

    const url = ossUrl || videoFileApiUrl(task.cacheKey);
    updateVideoTask(taskId, {
      mode,
      chainMode,
      status: "succeeded",
      stage: "done",
      videoUrl: url,
      durationSec,
      width,
      height,
      totalRooms,
      currentRoomIndex: totalRooms ? Math.max(0, totalRooms - 1) : currentRoomIndex,
      currentRoomName,
      chapters,
    });
    const doneRes: VideoGenerationResult = {
      taskId,
      cacheKey: task.cacheKey,
      mode,
      chainMode,
      status: "succeeded",
      stage: "done",
      progress: 100,
      cached: false,
      videoUrl: url,
      model: MINIMAX_H3_VIDEO_MODEL,
      width,
      height,
      fps,
      durationSec,
      elapsedSec,
      totalRooms,
      chapters,
    };
    return Response.json(doneRes, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  // Still queued / running
  const progress =
    typeof payload?.progress === "number" && Number.isFinite(payload.progress)
      ? Math.max(0, Math.min(99, Math.round(payload.progress)))
      : getVideoStageProgressFallback(stage, status);

  updateVideoTask(taskId, {
    mode,
    chainMode,
    status,
    stage,
    width,
    height,
    durationSec,
    totalRooms,
    currentRoomIndex,
    currentRoomName,
    chapters,
  });

  return Response.json(
    {
      taskId,
      cacheKey: task.cacheKey,
      mode,
      chainMode,
      status,
      stage,
      stageLabels: VIDEO_STAGE_LABELS[stage],
      progress,
      elapsedSec,
      durationSec,
      width,
      height,
      fps,
      totalRooms,
      currentRoomIndex,
      currentRoomName,
      chapters,
      model: MINIMAX_H3_VIDEO_MODEL,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
