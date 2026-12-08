// Server-side MiniMax-H3 AI Room Walkthrough Video logic:
// - Persistent disk MP4 cache indexed by deterministic SHA-256 keys (atomic writes)
// - Strict cache key & task_id validation preventing path traversal
// - Process-local taskMap tracking task ownership & per-user/global concurrency limits
// - HTTP Byte Range header parser for smooth Chrome / Safari / iOS <video> seeking
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveAiRenderV1BaseUrl } from "./aiRender/provider";
import { isAliyunOssConfigured, uploadBufferToOss } from "@/lib/storage/aliyunOss";
import {
  DEFAULT_VIDEO_CHAIN_MODE,
  DEFAULT_VIDEO_DURATION_SEC,
  DEFAULT_VIDEO_FPS,
  DEFAULT_VIDEO_HEIGHT,
  DEFAULT_VIDEO_WIDTH,
  DEFAULT_WHOLE_HOUSE_CLIP_DURATION_SEC,
  DEFAULT_WHOLE_HOUSE_TRANSITION_SEC,
  MINIMAX_H3_VIDEO_MODEL,
  SHOWCASE_VIDEO_DURATION_SEC,
  type VideoChainMode,
  type VideoGenerationMode,
  type VideoGenerationResult,
  type VideoMotionPreset,
  type VideoRoomChapter,
  type VideoTaskStage,
  type VideoTaskStatus,
} from "./aiVideoRenderTypes";
import { buildWholeHouseShowcaseResult } from "./wholeHouseShowcase";

export * from "./aiVideoRenderTypes";
export { buildWholeHouseShowcaseResult, resolveWholeHouseShowcaseManifest } from "./wholeHouseShowcase";

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const VIDEO_TASK_ID_RE = /^vid_[a-zA-Z0-9_-]{3,80}$/;
const TASK_TTL_MS = 20 * 60_000; // Auto-expire stale tasks after 20 minutes
const MAX_CONCURRENT_GLOBAL_TASKS = 2;

export type VideoCacheKeyInput = {
  designId: string;
  cameraKey: string;
  motionPreset: VideoMotionPreset;
  duration: number;
  hasLastFrame: boolean;
  prompt?: string;
  sourceHash?: string;
  lastFrameHash?: string;
};

export type WholeHouseCacheKeyInput = {
  designId: string;
  chainMode?: VideoChainMode;
  stylePrompt?: string;
  clipDuration: number;
  transitionSeconds: number;
  enhanceKeyframes: boolean;
  ratio?: string;
  width?: number;
  height?: number;
  rooms: Array<{
    id: string;
    prompt?: string;
    firstFrameHash: string;
    lastFrameHash?: string;
  }>;
};

export type CachedVideoMeta = {
  cacheKey: string;
  mode?: VideoGenerationMode;
  chainMode?: VideoChainMode;
  designId?: string;
  cameraKey?: string;
  motionPreset?: VideoMotionPreset;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  model: string;
  totalRooms?: number;
  chapters?: VideoRoomChapter[];
  ossUrl?: string;
  createdAt: number;
};

export type VideoTaskRecord = {
  taskId: string;
  cacheKey: string;
  mode: VideoGenerationMode;
  chainMode?: VideoChainMode;
  userId: string;
  designId: string;
  cameraKey: string;
  motionPreset: VideoMotionPreset;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  status: VideoTaskStatus;
  stage: VideoTaskStage;
  totalRooms?: number;
  currentRoomIndex?: number;
  currentRoomName?: string;
  chapters?: VideoRoomChapter[];
  createdAt: number;
  updatedAt: number;
  videoUrl?: string;
  error?: string | null;
};

export type ParsedByteRange =
  | { ok: true; start: number; end: number; chunkSize: number; totalSize: number }
  | { ok: false; unsatisfiable: true; totalSize: number };

/**
 * Resolve persistent disk cache directory for generated MP4 videos.
 * Reuses the database parent directory (`<dirname(KANSHAN_DB)>/render-video-cache`) when available.
 */
export function getVideoCacheDir(): string {
  const override = process.env.KANSHAN_VIDEO_CACHE?.trim();
  if (override) return path.resolve(override);
  const dbPath = process.env.KANSHAN_DB?.trim();
  if (dbPath && dbPath !== ":memory:") {
    return path.join(path.dirname(path.resolve(dbPath)), "render-video-cache");
  }
  return path.join(process.cwd(), "data", "render-video-cache");
}

export function isValidVideoCacheKey(key: string): boolean {
  return typeof key === "string" && SHA256_HEX_RE.test(key);
}

export function isValidVideoTaskId(taskId: string): boolean {
  return typeof taskId === "string" && VIDEO_TASK_ID_RE.test(taskId);
}

export function computeVideoCacheKey(input: VideoCacheKeyInput): string {
  const roundedDuration = Math.round(Math.max(1, Math.min(15, input.duration || DEFAULT_VIDEO_DURATION_SEC)) * 10) / 10;
  const normPrompt = (input.prompt ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const payload = JSON.stringify([
    "minimax-h3-video-v1",
    input.designId.trim(),
    input.cameraKey.trim(),
    input.motionPreset,
    roundedDuration,
    Boolean(input.hasLastFrame),
    normPrompt,
    input.sourceHash ?? "",
    input.lastFrameHash ?? "",
  ]);
  return crypto.createHash("sha256").update(payload).digest("hex");
}

export function computeWholeHouseCacheKey(input: WholeHouseCacheKeyInput): string {
  const clipDuration =
    Math.round(Math.max(2, Math.min(8, input.clipDuration || DEFAULT_WHOLE_HOUSE_CLIP_DURATION_SEC)) * 10) / 10;
  const transitionSeconds =
    Math.round(Math.max(0, Math.min(1.5, input.transitionSeconds ?? DEFAULT_WHOLE_HOUSE_TRANSITION_SEC)) * 100) / 100;
  const normStyle = (input.stylePrompt ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const payload = JSON.stringify([
    "minimax-h3-whole-house-v2",
    input.designId.trim(),
    input.chainMode ?? DEFAULT_VIDEO_CHAIN_MODE,
    normStyle,
    clipDuration,
    transitionSeconds,
    Boolean(input.enhanceKeyframes),
    input.ratio ?? "16:9",
    input.width ?? DEFAULT_VIDEO_WIDTH,
    input.height ?? DEFAULT_VIDEO_HEIGHT,
    input.rooms.map((r) => [
      r.id.trim(),
      (r.prompt ?? "").trim().replace(/\s+/g, " ").toLowerCase(),
      r.firstFrameHash,
      r.lastFrameHash ?? "",
    ]),
  ]);
  return crypto.createHash("sha256").update(payload).digest("hex");
}

/**
 * Safely resolve the MP4 file path inside `getVideoCacheDir()`.
 * Returns `null` if the key is invalid or attempts path traversal.
 */
export function resolveCachedVideoPath(cacheKey: string): string | null {
  if (!isValidVideoCacheKey(cacheKey)) return null;
  const baseDir = path.resolve(getVideoCacheDir());
  const target = path.resolve(baseDir, `${cacheKey}.mp4`);
  if (!target.startsWith(`${baseDir}${path.sep}`)) return null;
  return target;
}

function resolveCachedVideoMetaPath(cacheKey: string): string | null {
  if (!isValidVideoCacheKey(cacheKey)) return null;
  const baseDir = path.resolve(getVideoCacheDir());
  const target = path.resolve(baseDir, `${cacheKey}.meta.json`);
  if (!target.startsWith(`${baseDir}${path.sep}`)) return null;
  return target;
}

export function hasCachedVideo(cacheKey: string): boolean {
  const filePath = resolveCachedVideoPath(cacheKey);
  if (!filePath) return false;
  try {
    const st = fs.statSync(filePath);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

export function readCachedVideoStat(
  cacheKey: string,
): { filePath: string; size: number; meta?: CachedVideoMeta } | null {
  const filePath = resolveCachedVideoPath(cacheKey);
  if (!filePath) return null;
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size <= 0) return null;
    let meta: CachedVideoMeta | undefined;
    const metaPath = resolveCachedVideoMetaPath(cacheKey);
    if (metaPath && fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as CachedVideoMeta;
      } catch {
        // ignore malformed metadata
      }
    }
    return { filePath, size: st.size, meta };
  } catch {
    return null;
  }
}

/**
 * Atomically persist an MP4 buffer + metadata JSON into `render-video-cache/`.
 */
export function writeCachedVideoAtomic(
  cacheKey: string,
  mp4Buffer: Buffer,
  meta?: Partial<CachedVideoMeta>,
): { ok: boolean; filePath?: string } {
  const finalPath = resolveCachedVideoPath(cacheKey);
  const metaPath = resolveCachedVideoMetaPath(cacheKey);
  if (!finalPath || !metaPath || !mp4Buffer.byteLength) return { ok: false };
  try {
    const dir = path.dirname(finalPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = path.join(dir, `${cacheKey}.${crypto.randomBytes(6).toString("hex")}.tmp`);
    fs.writeFileSync(tmpPath, mp4Buffer);
    fs.renameSync(tmpPath, finalPath);

    const record: CachedVideoMeta = {
      cacheKey,
      mode: meta?.mode ?? "single_room",
      chainMode: meta?.chainMode,
      designId: meta?.designId,
      cameraKey: meta?.cameraKey,
      motionPreset: meta?.motionPreset,
      durationSec: meta?.durationSec ?? SHOWCASE_VIDEO_DURATION_SEC,
      width: meta?.width ?? DEFAULT_VIDEO_WIDTH,
      height: meta?.height ?? DEFAULT_VIDEO_HEIGHT,
      fps: meta?.fps ?? DEFAULT_VIDEO_FPS,
      model: meta?.model ?? MINIMAX_H3_VIDEO_MODEL,
      totalRooms: meta?.totalRooms,
      chapters: meta?.chapters,
      ossUrl: meta?.ossUrl,
      createdAt: Date.now(),
    };
    const tmpMeta = `${metaPath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    fs.writeFileSync(tmpMeta, JSON.stringify(record));
    fs.renameSync(tmpMeta, metaPath);
    return { ok: true, filePath: finalPath };
  } catch {
    return { ok: false };
  }
}

/**
 * Parse a single HTTP `Range: bytes=...` header against a known `totalSize`.
 * Supports `bytes=start-end`, `bytes=start-`, and suffix `bytes=-suffixLength`.
 * Rejects malformed, multi-range, or out-of-bounds ranges as unsatisfiable (HTTP 416).
 */
export function parseHttpRange(rangeHeader: string | null | undefined, totalSize: number): ParsedByteRange | null {
  if (!rangeHeader || !rangeHeader.trim()) return null;
  if (!Number.isFinite(totalSize) || totalSize <= 0) {
    return { ok: false, unsatisfiable: true, totalSize: Math.max(0, totalSize) };
  }
  const trimmed = rangeHeader.trim();
  const match = /^bytes=([^,]+)$/i.exec(trimmed);
  if (!match) {
    return { ok: false, unsatisfiable: true, totalSize };
  }
  const spec = match[1].trim();
  const parts = spec.split("-");
  if (parts.length !== 2) {
    return { ok: false, unsatisfiable: true, totalSize };
  }
  const [startStr, endStr] = parts;

  // Suffix range: bytes=-500
  if (startStr === "" && endStr !== "") {
    if (!/^\d+$/.test(endStr)) return { ok: false, unsatisfiable: true, totalSize };
    const suffixLen = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
      return { ok: false, unsatisfiable: true, totalSize };
    }
    const start = Math.max(0, totalSize - suffixLen);
    const end = totalSize - 1;
    return { ok: true, start, end, chunkSize: end - start + 1, totalSize };
  }

  // Standard range: bytes=start- or bytes=start-end
  if (!/^\d+$/.test(startStr)) return { ok: false, unsatisfiable: true, totalSize };
  const start = Number.parseInt(startStr, 10);
  if (!Number.isFinite(start) || start < 0 || start >= totalSize) {
    return { ok: false, unsatisfiable: true, totalSize };
  }

  let end = totalSize - 1;
  if (endStr !== "") {
    if (!/^\d+$/.test(endStr)) return { ok: false, unsatisfiable: true, totalSize };
    const parsedEnd = Number.parseInt(endStr, 10);
    if (!Number.isFinite(parsedEnd) || parsedEnd < start) {
      return { ok: false, unsatisfiable: true, totalSize };
    }
    end = Math.min(totalSize - 1, parsedEnd);
  }

  return { ok: true, start, end, chunkSize: end - start + 1, totalSize };
}

// ---------------- Process-Local Video Task Map & Concurrency Protection ----------------

type VideoTaskStore = Map<string, VideoTaskRecord>;
const g = globalThis as unknown as { __kanshanAiVideoTaskMap?: VideoTaskStore };
const taskMap: VideoTaskStore = (g.__kanshanAiVideoTaskMap ??= new Map());

function pruneExpiredTasks(now = Date.now()): void {
  for (const [id, rec] of taskMap.entries()) {
    if (now - rec.updatedAt > TASK_TTL_MS) {
      taskMap.delete(id);
    }
  }
}

export function registerVideoTask(
  record: Omit<VideoTaskRecord, "createdAt" | "updatedAt" | "mode"> & { mode?: VideoGenerationMode },
): VideoTaskRecord {
  pruneExpiredTasks();
  const now = Date.now();
  const full: VideoTaskRecord = {
    ...record,
    mode: record.mode ?? "single_room",
    createdAt: now,
    updatedAt: now,
  };
  taskMap.set(full.taskId, full);
  return full;
}

export function getVideoTask(taskId: string): VideoTaskRecord | null {
  if (!isValidVideoTaskId(taskId)) return null;
  pruneExpiredTasks();
  return taskMap.get(taskId) ?? null;
}

export function updateVideoTask(
  taskId: string,
  patch: Partial<
    Pick<
      VideoTaskRecord,
      | "mode"
      | "chainMode"
      | "status"
      | "stage"
      | "videoUrl"
      | "error"
      | "durationSec"
      | "width"
      | "height"
      | "totalRooms"
      | "currentRoomIndex"
      | "currentRoomName"
      | "chapters"
    >
  >,
): VideoTaskRecord | null {
  const existing = taskMap.get(taskId);
  if (!existing) return null;
  const next: VideoTaskRecord = {
    ...existing,
    ...patch,
    updatedAt: Date.now(),
  };
  taskMap.set(taskId, next);
  return next;
}

export function getActiveTaskForUser(userId: string): VideoTaskRecord | null {
  pruneExpiredTasks();
  for (const rec of taskMap.values()) {
    if (rec.userId === userId && (rec.status === "queued" || rec.status === "running")) {
      return rec;
    }
  }
  return null;
}

export function getActiveGlobalVideoTaskCount(): number {
  pruneExpiredTasks();
  let count = 0;
  for (const rec of taskMap.values()) {
    if (rec.status === "queued" || rec.status === "running") count += 1;
  }
  return count;
}

export function isGlobalVideoQueueFull(): boolean {
  return getActiveGlobalVideoTaskCount() >= MAX_CONCURRENT_GLOBAL_TASKS;
}

export function clearVideoTasksForTests(): void {
  taskMap.clear();
}

export function buildShowcaseDemoVideoResult(requestedMode?: VideoGenerationMode): VideoGenerationResult {
  return buildWholeHouseShowcaseResult({ requestedMode });
}

export function getVideoUpstreamConfig(): { v1BaseUrl: string; apiKey: string } {
  const apiKey = process.env.AI_RENDER_API_KEY?.trim() || "";
  const v1BaseUrl = resolveAiRenderV1BaseUrl(process.env.AI_RENDER_BASE_URL?.trim() || "http://127.0.0.1:8788");
  return { v1BaseUrl, apiKey };
}

export function videoFileApiUrl(cacheKey: string): string {
  return `/api/render/video/file/${cacheKey}`;
}

export function resolveCachedVideoUrl(
  cacheKey: string,
  meta?: Pick<CachedVideoMeta, "ossUrl"> | null,
): string {
  const ossUrl = meta?.ossUrl?.trim();
  if (ossUrl) return ossUrl;
  return videoFileApiUrl(cacheKey);
}

/**
 * Persists a generated MP4 video buffer to Aliyun OSS under `renders/videos/<cacheKey>.mp4`
 * when OSS env vars are configured. Returns the fast CDN URL on success, or `null` to fall back
 * seamlessly to local disk streaming (`/api/render/video/file/<cacheKey>`).
 */
export async function persistVideoBufferToOss(
  cacheKey: string,
  mp4Buffer: Buffer,
): Promise<string | null> {
  if (!isValidVideoCacheKey(cacheKey) || !mp4Buffer.byteLength) return null;
  if (!isAliyunOssConfigured()) return null;
  const uploaded = await uploadBufferToOss({
    objectKey: `renders/videos/${cacheKey}.mp4`,
    body: mp4Buffer,
    contentType: "video/mp4",
    cacheControl: "public, max-age=2592000",
    timeoutMs: 60_000,
  });
  return uploaded?.url ?? null;
}
