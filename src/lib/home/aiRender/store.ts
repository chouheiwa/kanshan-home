// Stage 10: Pure-TS disk-backed render artifact store (replaces legacy server render queue).
// Stores completed AI / Studio preview PNGs + metadata under KANSHAN_RENDERS (default data/renders/)
// so Home covers, ExportView, and anonymous Community Gallery work seamlessly without any external binaries.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AiRenderMode, AiRenderStyle } from "./types";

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
