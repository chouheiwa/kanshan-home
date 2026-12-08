// Stage 10: Pure-TS disk-backed render artifact store (replaces legacy server render queue).
// Stores completed AI / Studio preview PNGs + metadata under KANSHAN_RENDERS (default data/renders/)
// so Home covers, ExportView, and anonymous Community Gallery work seamlessly without any external binaries.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Design, Floorplan } from "../types";
import type { AiRenderKind, AiRenderMode, AiRenderStyle } from "./types";
import { isAliyunOssConfigured, uploadBufferToOss } from "@/lib/storage/aliyunOss";

export type StoredRenderRecord = {
  id: string;
  designId: string;
  roomId: string;
  quality: "preview" | "final" | "panorama" | "ai_fast" | "inpaint";
  status: "done" | "error";
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  etaSec: number;
  style?: AiRenderStyle;
  mode?: AiRenderMode;
  providerLabel?: string;
  cdnUrl?: string;
  cached?: boolean;
  error?: string;
};

const ROOT = process.cwd();
const outDir = () => process.env.KANSHAN_RENDERS || path.join(ROOT, "data/renders");
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,40}$/;

type MemStore = Map<string, StoredRenderRecord>;
const g = globalThis as unknown as { __stage10RenderStore?: MemStore };
const memStore: MemStore = (g.__stage10RenderStore ??= new Map());

export function isValidRenderId(id: string): boolean {
  return SAFE_ID_RE.test(id);
}

export function imagePath(jobId: string): string {
  return path.join(outDir(), `${jobId}.png`);
}

function metaPath(jobId: string): string {
  return path.join(outDir(), `${jobId}.meta.json`);
}

export function saveRenderArtifact(opts: {
  id?: string;
  designId: string;
  roomId: string;
  quality: StoredRenderRecord["quality"];
  pngBuffer: Buffer;
  style?: AiRenderStyle;
  mode?: AiRenderMode;
  providerLabel?: string;
  cdnUrl?: string;
}): StoredRenderRecord {
  const id =
    opts.id && isValidRenderId(opts.id)
      ? opts.id
      : crypto.randomBytes(8).toString("hex");
  const now = Date.now();
  const record: StoredRenderRecord = {
    id,
    designId: opts.designId,
    roomId: opts.roomId,
    quality: opts.quality,
    status: "done",
    createdAt: now,
    startedAt: now,
    finishedAt: now,
    etaSec: 1,
    style: opts.style,
    mode: opts.mode,
    providerLabel: opts.providerLabel,
    ...(opts.cdnUrl ? { cdnUrl: opts.cdnUrl } : {}),
  };
  try {
    fs.mkdirSync(outDir(), { recursive: true });
    fs.writeFileSync(imagePath(id), opts.pngBuffer);
    fs.writeFileSync(metaPath(id), JSON.stringify(record));
  } catch {
    // Non-fatal in read-only filesystems; keep in memory cache
  }
  memStore.set(id, record);
  return record;
}

export function getJob(id: string): StoredRenderRecord | null {
  if (!isValidRenderId(id)) return null;
  const mem = memStore.get(id);
  if (mem && fs.existsSync(imagePath(id))) return mem;
  try {
    const raw = JSON.parse(fs.readFileSync(metaPath(id), "utf8")) as StoredRenderRecord;
    if (fs.existsSync(imagePath(id))) {
      memStore.set(id, raw);
      return raw;
    }
  } catch {
    // missing or malformed
  }
  return null;
}

export function listJobs(designId: string): StoredRenderRecord[] {
  const out = new Map<string, StoredRenderRecord>();
  try {
    for (const f of fs.readdirSync(outDir())) {
      if (!f.endsWith(".meta.json")) continue;
      const id = f.slice(0, -".meta.json".length);
      const j = getJob(id);
      if (j && j.designId === designId) out.set(j.id, j);
    }
  } catch {
    // render directory may not exist yet
  }
  for (const j of memStore.values()) {
    if (j.designId === designId && fs.existsSync(imagePath(j.id))) {
      out.set(j.id, j);
    }
  }
  return [...out.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function queuePosition(_id: string): number {
  return -1;
}

// ---------------- Persistent Disk Cloud Render Cache (KANSHAN_RENDERS/cache/) ----------------

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

export function cloudCacheDir(): string {
  return path.join(outDir(), "cache");
}

function cacheImagePath(cacheKey: string): string {
  return path.join(cloudCacheDir(), `${cacheKey}.png`);
}

function cacheMetaPath(cacheKey: string): string {
  return path.join(cloudCacheDir(), `${cacheKey}.meta.json`);
}

export function sha256Hex(data: string | Buffer): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/**
 * Deterministic structural hash of the design state that affects a room's 3D geometry & finishes.
 * Excludes transient chat/notes/timestamps so cache hits reliably across sessions until the design changes.
 */
export function computeDesignStructuralHash(design: Design, fp: Floorplan, roomId?: string): string {
  const targetRooms = roomId ? fp.rooms.filter((r) => r.id === roomId) : fp.rooms;
  const targetPlacements = (roomId
    ? design.placements.filter((p) => p.roomId === roomId)
    : design.placements
  )
    .map((p) => ({
      itemId: p.itemId,
      roomId: p.roomId,
      x: Math.round(p.x * 1000) / 1000,
      z: Math.round(p.z * 1000) / 1000,
      rot: Math.round(p.rot * 100) / 100,
      customSize: p.customSize ?? null,
    }))
    .sort((a, b) => `${a.roomId}:${a.itemId}:${a.x}:${a.z}`.localeCompare(`${b.roomId}:${b.itemId}:${b.x}:${b.z}`));

  const structural = {
    fpId: fp.id,
    rooms: targetRooms.map((r) => ({ id: r.id, kind: r.kind, polygon: r.polygon })),
    doors: fp.doors,
    finishes: design.finishes ?? null,
    tiling: roomId ? design.tiling?.rooms?.[roomId] ?? null : design.tiling ?? null,
    placements: targetPlacements,
    cabinets: design.cabinets ?? null,
    ceilingWall: design.ceilingWall ?? null,
    openings: design.openings ?? null,
    renovation: design.renovation ?? null,
    customAssets: design.customAssets ?? null,
    north: design.north ?? null,
  };
  return sha256Hex(JSON.stringify(structural));
}

export function computeLightingSignature(design: Design): string {
  return sha256Hex(JSON.stringify(design.lighting ?? "default"));
}

export type CloudRenderCacheKeyInput = {
  designStructuralHash: string;
  roomId: string;
  style: AiRenderStyle;
  lighting: string;
  mode: string;
  normalizedPrompt: string;
  maskHash: string;
  modelName: string;
};

/**
 * Content-addressed SHA-256 key for persistent cloud AI renders:
 * SHA-256(designStructuralHash + roomId + style + lighting + mode + normalizedPrompt + maskHash + modelName)
 */
export function computeCloudRenderCacheKey(input: CloudRenderCacheKeyInput): string {
  const normPrompt = input.normalizedPrompt.trim().replace(/\s+/g, " ").toLowerCase();
  const payload = JSON.stringify([
    input.designStructuralHash,
    input.roomId,
    input.style,
    input.lighting,
    input.mode,
    normPrompt,
    input.maskHash || "none",
    input.modelName,
  ]);
  return sha256Hex(payload);
}

export type CachedCloudRenderMeta = {
  cacheKey: string;
  mode: "cloud_ai";
  kind: AiRenderKind;
  style: AiRenderStyle;
  roomId?: string;
  providerLabel: string;
  modelName: string;
  cdnUrl?: string;
  createdAt: number;
};

export type CachedCloudRender = CachedCloudRenderMeta & {
  pngBuffer: Buffer;
  afterDataUrl: string;
};

/**
 * Read a persisted cloud AI render from disk cache (`KANSHAN_RENDERS/cache/`).
 * Only ever returns verified `mode === "cloud_ai"` entries so degraded studio previews can never pollute cloud cache.
 */
export function readCloudRenderCache(cacheKey: string): CachedCloudRender | null {
  if (!SHA256_HEX_RE.test(cacheKey)) return null;
  try {
    const imgFile = cacheImagePath(cacheKey);
    const metaFile = cacheMetaPath(cacheKey);
    if (!fs.existsSync(imgFile) || !fs.existsSync(metaFile)) return null;
    const meta = JSON.parse(fs.readFileSync(metaFile, "utf8")) as CachedCloudRenderMeta;
    if (meta.mode !== "cloud_ai") return null;
    const pngBuffer = fs.readFileSync(imgFile);
    if (!pngBuffer.byteLength) return null;
    return {
      ...meta,
      pngBuffer,
      afterDataUrl: `data:image/png;base64,${pngBuffer.toString("base64")}`,
    };
  } catch {
    return null;
  }
}

/**
 * Persist a verified cloud AI render PNG + metadata to `KANSHAN_RENDERS/cache/`.
 * STRICT INVARIANT: refuses to persist anything other than `mode === "cloud_ai"`.
 */
export function writeCloudRenderCache(opts: {
  cacheKey: string;
  mode: AiRenderMode;
  kind: AiRenderKind;
  style: AiRenderStyle;
  roomId?: string;
  pngBuffer: Buffer;
  providerLabel: string;
  modelName: string;
  cdnUrl?: string;
}): boolean {
  if (opts.mode !== "cloud_ai") return false;
  if (!SHA256_HEX_RE.test(opts.cacheKey)) return false;
  if (!opts.pngBuffer.byteLength) return false;
  try {
    fs.mkdirSync(cloudCacheDir(), { recursive: true });
    const meta: CachedCloudRenderMeta = {
      cacheKey: opts.cacheKey,
      mode: "cloud_ai",
      kind: opts.kind,
      style: opts.style,
      roomId: opts.roomId,
      providerLabel: opts.providerLabel,
      modelName: opts.modelName,
      ...(opts.cdnUrl ? { cdnUrl: opts.cdnUrl } : {}),
      createdAt: Date.now(),
    };
    fs.writeFileSync(cacheImagePath(opts.cacheKey), opts.pngBuffer);
    fs.writeFileSync(cacheMetaPath(opts.cacheKey), JSON.stringify(meta));
    return true;
  } catch {
    return false;
  }
}

/**
 * Persists a rendered image buffer to Aliyun OSS under `renders/images/<id>.<ext>`
 * when OSS env vars are configured. Returns the CDN URL on success or `null` otherwise.
 */
export async function persistRenderImageToOss(
  id: string,
  imageBuffer: Buffer,
  mimeType = "image/png",
): Promise<string | null> {
  if (!isValidRenderId(id) || !imageBuffer.byteLength) return null;
  if (!isAliyunOssConfigured()) return null;
  const normMime = mimeType.toLowerCase();
  const ext = normMime === "image/jpeg" ? "jpg" : normMime === "image/webp" ? "webp" : "png";
  const contentType = normMime === "image/jpeg" || normMime === "image/webp" ? normMime : "image/png";
  const uploaded = await uploadBufferToOss({
    objectKey: `renders/images/${id}.${ext}`,
    body: imageBuffer,
    contentType,
    cacheControl: "public, max-age=2592000",
    timeoutMs: 30_000,
  });
  return uploaded?.url ?? null;
}
