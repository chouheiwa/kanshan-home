#!/usr/bin/env node
// Deploy-time static asset uploader for Aliyun OSS + CDN (Item #208).
// Zero external dependencies (Node.js built-ins only).
// Syncs:
//   - .next/static/**            -> _next/static/... (Cache-Control: public, max-age=31536000, immutable)
//   - public/models/**           -> models/...       (Cache-Control: public, max-age=2592000)
//   - public/demos/**            -> demos/...        (Cache-Control: public, max-age=2592000)
//   - public/showcase/**         -> showcase/...     (Cache-Control: public, max-age=2592000)
//   - public/kanshan/**          -> kanshan/...      (Cache-Control: public, max-age=2592000)
//   - public/pdf.worker.min.mjs  -> pdf.worker.min.mjs (Cache-Control: public, max-age=2592000)
//
// Usage:
//   node scripts/sync-static-to-oss.mjs [--dry-run] [--force]

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const PUBLIC_ASSET_CACHE_CONTROL = "public, max-age=2592000";
const DEFAULT_CONCURRENCY = 6;
const REQUEST_TIMEOUT_MS = 60_000;
const PRE_GZIP_EXTENSIONS = new Set([".glb"]);

const CONTENT_TYPE_MAP = new Map([
  [".js", "application/javascript; charset=utf-8"],
  [".mjs", "application/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".glb", "model/gltf-binary"],
  [".mp4", "video/mp4"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
  [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"],
  [".wasm", "application/wasm"],
  [".map", "application/json; charset=utf-8"],
]);

function loadDotEnvLocal(cwd) {
  const envFile = path.join(cwd, ".env.local");
  if (!fs.existsSync(envFile)) return;
  let text = "";
  try {
    text = fs.readFileSync(envFile, "utf8");
  } catch {
    return;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const stripped = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = stripped.indexOf("=");
    if (eq <= 0) continue;
    const key = stripped.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined && process.env[key] !== "") continue;
    let val = stripped.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

function parseEndpoint(rawEndpoint) {
  const trimmed = (rawEndpoint || "").trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (!u.host) return null;
    return {
      protocol: u.protocol === "http:" ? "http:" : "https:",
      host: u.host,
    };
  } catch {
    return null;
  }
}

function encodeObjectKey(objectKey) {
  return objectKey
    .replace(/^\/+/, "")
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function buildAuthHeader({ method, contentType = "", date, bucket, objectKey, accessKeyId, accessKeySecret }) {
  const cleanKey = objectKey.replace(/^\/+/, "");
  const stringToSign = `${method.toUpperCase()}\n\n${contentType}\n${date}\n/${bucket}/${cleanKey}`;
  const sig = crypto.createHmac("sha1", accessKeySecret).update(stringToSign, "utf8").digest("base64");
  return `OSS ${accessKeyId}:${sig}`;
}

function buildObjectUrl(config, objectKey) {
  const virtualHost = config.endpointHost.toLowerCase().startsWith(`${config.bucket.toLowerCase()}.`)
    ? config.endpointHost
    : `${config.bucket}.${config.endpointHost}`;
  return `${config.endpointProtocol}//${virtualHost}/${encodeObjectKey(objectKey)}`;
}

function getContentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return CONTENT_TYPE_MAP.get(ext) || "application/octet-stream";
}

function walkDirFiles(absDir, keyPrefix, cacheControl, immutable, out) {
  if (!fs.existsSync(absDir)) return;
  const stack = [absDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        const rel = path.relative(absDir, full).split(path.sep).join("/");
        const objectKey = `${keyPrefix}/${rel}`;
        const st = fs.statSync(full);
        const preGzip = PRE_GZIP_EXTENSIONS.has(path.extname(full).toLowerCase());
        out.push({
          filePath: full,
          objectKey,
          size: st.size,
          contentType: getContentType(full),
          contentEncoding: preGzip ? "gzip" : undefined,
          preGzip,
          cacheControl,
          immutable,
        });
      }
    }
  }
}

export function collectSyncItems(cwd) {
  const items = [];
  const distDir = (process.env.NEXT_DIST_DIR || ".next").trim() || ".next";

  // 1. Next.js hashed build static chunks
  walkDirFiles(
    path.join(cwd, distDir, "static"),
    "_next/static",
    IMMUTABLE_CACHE_CONTROL,
    true,
    items,
  );

  // 2. Heavy public static directories
  for (const dirName of ["models", "demos", "showcase", "kanshan"]) {
    walkDirFiles(
      path.join(cwd, "public", dirName),
      dirName,
      PUBLIC_ASSET_CACHE_CONTROL,
      false,
      items,
    );
  }

  // 3. PDF.js worker script
  const pdfWorker = path.join(cwd, "public", "pdf.worker.min.mjs");
  if (fs.existsSync(pdfWorker)) {
    const st = fs.statSync(pdfWorker);
    if (st.isFile()) {
      items.push({
        filePath: pdfWorker,
        objectKey: "pdf.worker.min.mjs",
        size: st.size,
        contentType: getContentType(pdfWorker),
        contentEncoding: undefined,
        preGzip: false,
        cacheControl: PUBLIC_ASSET_CACHE_CONTROL,
        immutable: false,
      });
    }
  }

  items.sort((a, b) => a.objectKey.localeCompare(b.objectKey));
  return items;
}

/**
 * @param {{ filePath: string; preGzip?: boolean }} item
 * @returns {{ body: Buffer; size: number; contentEncoding: string | undefined }}
 */
export function prepareItemPayload(item) {
  const raw = fs.readFileSync(item.filePath);
  if (item.preGzip) {
    const compressed = zlib.gzipSync(raw, { level: zlib.constants.Z_BEST_COMPRESSION });
    return {
      body: compressed,
      size: compressed.byteLength,
      contentEncoding: "gzip",
    };
  }
  return {
    body: raw,
    size: raw.byteLength,
    contentEncoding: undefined,
  };
}

/**
 * @param {{ bucket: string; endpointProtocol: string; endpointHost: string; accessKeyId: string; accessKeySecret: string }} config
 * @param {{ filePath: string; objectKey: string; size: number; contentEncoding?: string; immutable?: boolean }} item
 * @param {{ body: Buffer; size: number; contentEncoding?: string } | null} [preparedPayload]
 */
export async function shouldSkipRemote(config, item, preparedPayload = null) {
  const date = new Date().toUTCString();
  const auth = buildAuthHeader({
    method: "HEAD",
    contentType: "",
    date,
    bucket: config.bucket,
    objectKey: item.objectKey,
    accessKeyId: config.accessKeyId,
    accessKeySecret: config.accessKeySecret,
  });

  try {
    const res = await fetch(buildObjectUrl(config, item.objectKey), {
      method: "HEAD",
      headers: {
        Authorization: auth,
        Date: date,
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return false;

    const expectedSize = preparedPayload ? preparedPayload.size : item.size;
    const remoteLen = Number.parseInt(res.headers.get("content-length") || "", 10);
    if (!Number.isFinite(remoteLen) || remoteLen !== expectedSize) {
      return false;
    }

    const expectedEncoding = preparedPayload ? preparedPayload.contentEncoding : item.contentEncoding;
    if (expectedEncoding) {
      const remoteEncoding = (res.headers.get("content-encoding") || "").trim().toLowerCase();
      if (remoteEncoding !== expectedEncoding) {
        return false;
      }
    }

    // Content-hashed Next.js static chunks with matching size are immutable
    if (item.immutable) return true;

    // For public assets, also verify single-part MD5 ETag when provided by OSS
    const rawEtag = (res.headers.get("etag") || "").replace(/^"+|"+$/g, "").toLowerCase();
    if (/^[a-f0-9]{32}$/.test(rawEtag)) {
      const body = preparedPayload ? preparedPayload.body : fs.readFileSync(item.filePath);
      const localMd5 = crypto.createHash("md5").update(body).digest("hex");
      return localMd5 === rawEtag;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * @param {{ bucket: string; endpointProtocol: string; endpointHost: string; accessKeyId: string; accessKeySecret: string }} config
 * @param {{ filePath: string; objectKey: string; contentType: string; cacheControl: string; preGzip?: boolean }} item
 * @param {{ body: Buffer; size: number; contentEncoding?: string } | null} [preparedPayload]
 */
export async function uploadItem(config, item, preparedPayload = null) {
  const payload = preparedPayload || prepareItemPayload(item);
  const date = new Date().toUTCString();
  const auth = buildAuthHeader({
    method: "PUT",
    contentType: item.contentType,
    date,
    bucket: config.bucket,
    objectKey: item.objectKey,
    accessKeyId: config.accessKeyId,
    accessKeySecret: config.accessKeySecret,
  });

  const headers = {
    Authorization: auth,
    Date: date,
    "Content-Type": item.contentType,
    "Cache-Control": item.cacheControl,
  };
  if (payload.contentEncoding) {
    headers["Content-Encoding"] = payload.contentEncoding;
  }

  const res = await fetch(buildObjectUrl(config, item.objectKey), {
    method: "PUT",
    headers,
    body: new Uint8Array(payload.body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText}`);
  }
  return payload.size;
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx]);
    }
  });
  await Promise.all(workers);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function main() {
  const cwd = process.cwd();
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const force = args.has("--force");

  loadDotEnvLocal(cwd);

  const bucket = (process.env.ALIYUN_OSS_BUCKET || "").trim();
  const rawEndpoint = (process.env.ALIYUN_OSS_ENDPOINT || "").trim();
  const accessKeyId = (process.env.ALIYUN_OSS_ACCESS_KEY_ID || "").trim();
  const accessKeySecret = (process.env.ALIYUN_OSS_ACCESS_KEY_SECRET || "").trim();

  if (!bucket || !rawEndpoint || !accessKeyId || !accessKeySecret) {
    console.log("[oss:sync] Aliyun OSS env vars not configured (ALIYUN_OSS_BUCKET/ENDPOINT/ACCESS_KEY_*) — skipping static asset sync.");
    process.exit(0);
  }

  const parsed = parseEndpoint(rawEndpoint);
  if (!parsed) {
    console.error("[oss:sync] Invalid ALIYUN_OSS_ENDPOINT format — aborting.");
    process.exit(1);
  }

  const config = {
    bucket,
    endpointProtocol: parsed.protocol,
    endpointHost: parsed.host,
    accessKeyId,
    accessKeySecret,
  };

  const items = collectSyncItems(cwd);
  if (items.length === 0) {
    console.log("[oss:sync] No static assets found to sync (run `npm run build` first if expecting .next/static).");
    process.exit(0);
  }

  const parsedConc = Number.parseInt(process.env.OSS_SYNC_CONCURRENCY || "", 10);
  const concurrency =
    Number.isFinite(parsedConc) && parsedConc >= 1 && parsedConc <= 24 ? parsedConc : DEFAULT_CONCURRENCY;

  const t0 = Date.now();
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  let uploadedBytes = 0;

  console.log(
    `[oss:sync] Syncing ${items.length} static assets to bucket "${bucket}" (${parsed.host})${dryRun ? " [dry-run]" : ""}${force ? " [force]" : ""} with concurrency=${concurrency}...`,
  );

  await runPool(items, concurrency, async (item) => {
    try {
      const preparedPayload = item.preGzip ? prepareItemPayload(item) : null;
      if (!force && !dryRun) {
        const identical = await shouldSkipRemote(config, item, preparedPayload);
        if (identical) {
          skipped += 1;
          return;
        }
      }
      if (dryRun) {
        uploaded += 1;
        uploadedBytes += preparedPayload ? preparedPayload.size : item.size;
        return;
      }
      const bytesSent = await uploadItem(config, item, preparedPayload);
      uploaded += 1;
      uploadedBytes += bytesSent;
    } catch (err) {
      failed += 1;
      console.error(
        `[oss:sync] Failed ${item.objectKey}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  });

  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `[oss:sync] Done in ${elapsedSec}s — uploaded: ${uploaded} (${formatBytes(uploadedBytes)}), skipped: ${skipped}, failed: ${failed}`,
  );

  if (failed > 0) {
    process.exit(1);
  }
}

const isDirectRun =
  typeof process.argv[1] === "string" &&
  fs.existsSync(process.argv[1]) &&
  fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main().catch((err) => {
    console.error("[oss:sync] Fatal error:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
