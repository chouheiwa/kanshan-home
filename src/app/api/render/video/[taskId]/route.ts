// GET /api/render/video/[taskId]:
// Authenticated polling proxy for Colab A100 MiniMax-H3 video tasks.
// When upstream reports `succeeded`, downloads the MP4 once and atomically persists it into `render-video-cache/`.
import { requireUserSession } from "@/lib/auth";
import {
  getVideoStageProgressFallback,
  getVideoTask,
  getVideoUpstreamConfig,
  hasCachedVideo,
  isValidVideoTaskId,
  isVideoTaskStage,
  MINIMAX_H3_VIDEO_MODEL,
  updateVideoTask,
  VIDEO_STAGE_LABELS,
  videoFileApiUrl,
  writeCachedVideoAtomic,
  type VideoGenerationResult,
  type VideoTaskStage,
  type VideoTaskStatus,
} from "@/lib/home/aiVideoRender";

export const runtime = "nodejs";

const POLL_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const MAX_VIDEO_BYTES = 80_000_000;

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

  // Already persisted locally
  if (task.status === "succeeded" && hasCachedVideo(task.cacheKey)) {
    const doneRes: VideoGenerationResult = {
      taskId,
      cacheKey: task.cacheKey,
      status: "succeeded",
      stage: "done",
      progress: 100,
      cached: true,
      videoUrl: videoFileApiUrl(task.cacheKey),
      model: MINIMAX_H3_VIDEO_MODEL,
      width: task.width,
      height: task.height,
      fps: task.fps,
      durationSec: task.durationSec,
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
    progress?: number;
    elapsed_s?: number;
    width?: number;
    height?: number;
    duration_s?: number;
    error?: string | null;
  } | null;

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
  const durationSec =
    typeof payload?.duration_s === "number" && payload.duration_s > 0 ? payload.duration_s : task.durationSec;

  if (status === "failed") {
    const errMsg = typeof payload?.error === "string" && payload.error.trim() ? payload.error.trim() : "视频生成失败，请稍后重试。";
    updateVideoTask(taskId, { status: "failed", stage: "failed", error: errMsg });
    const failedRes: VideoGenerationResult = {
      taskId,
      cacheKey: task.cacheKey,
      status: "failed",
      stage: "failed",
      progress: 0,
      model: MINIMAX_H3_VIDEO_MODEL,
      width,
      height,
      fps: task.fps,
      durationSec,
      elapsedSec,
      error: errMsg,
    };
    return Response.json(failedRes, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  if (status === "succeeded") {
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
      const saved = writeCachedVideoAtomic(task.cacheKey, Buffer.from(arr), {
        designId: task.designId,
        cameraKey: task.cameraKey,
        motionPreset: task.motionPreset,
        durationSec,
        width,
        height,
        fps: task.fps,
        model: MINIMAX_H3_VIDEO_MODEL,
      });
      if (!saved.ok) {
        return Response.json({ error: "本地缓存写入 MP4 失败，请检查磁盘权限。" }, { status: 500 });
      }
    }

    const url = videoFileApiUrl(task.cacheKey);
    updateVideoTask(taskId, {
      status: "succeeded",
      stage: "done",
      videoUrl: url,
      durationSec,
      width,
      height,
    });
    const doneRes: VideoGenerationResult = {
      taskId,
      cacheKey: task.cacheKey,
      status: "succeeded",
      stage: "done",
      progress: 100,
      cached: false,
      videoUrl: url,
      model: MINIMAX_H3_VIDEO_MODEL,
      width,
      height,
      fps: task.fps,
      durationSec,
      elapsedSec,
    };
    return Response.json(doneRes, { status: 200, headers: { "Cache-Control": "no-store" } });
  }

  // Still queued / running
  const progress =
    typeof payload?.progress === "number" && Number.isFinite(payload.progress)
      ? Math.max(0, Math.min(99, Math.round(payload.progress)))
      : getVideoStageProgressFallback(stage, status);

  updateVideoTask(taskId, { status, stage, width, height, durationSec });

  return Response.json(
    {
      taskId,
      cacheKey: task.cacheKey,
      status,
      stage,
      stageLabels: VIDEO_STAGE_LABELS[stage],
      progress,
      elapsedSec,
      durationSec,
      width,
      height,
      fps: task.fps,
      model: MINIMAX_H3_VIDEO_MODEL,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
