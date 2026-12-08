// Zero-dependency Node.js Aliyun OSS client (Item #208).
// Implements Aliyun OSS V1 HMAC-SHA1 canonicalized-resource request signing using built-in
// `node:crypto` + `fetch`, with automatic graceful fallback (`null`) when OSS env vars are
// unset or transiently unavailable. Never logs credentials or secrets.
import crypto from "node:crypto";

export type AliyunOssConfig = {
  bucket: string;
  endpoint: string;
  endpointProtocol: "http:" | "https:";
  endpointHost: string;
  accessKeyId: string;
  accessKeySecret: string;
  publicBaseUrl: string;
};

export type BuildOssAuthHeaderParams = {
  method: string;
  contentMd5?: string;
  contentType?: string;
  date: string;
  bucket: string;
  objectKey: string;
  accessKeyId: string;
  accessKeySecret: string;
  ossHeaders?: Record<string, string>;
};

export type UploadBufferToOssParams = {
  objectKey: string;
  body: Buffer | Uint8Array;
  contentType: string;
  cacheControl?: string;
  timeoutMs?: number;
};

export type UploadBufferToOssResult = {
  url: string;
  objectKey: string;
};

const DEFAULT_UPLOAD_TIMEOUT_MS = 45_000;

function parseEndpoint(rawEndpoint: string): { protocol: "http:" | "https:"; host: string } | null {
  const trimmed = rawEndpoint.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (!u.host) return null;
    const protocol: "http:" | "https:" = u.protocol === "http:" ? "http:" : "https:";
    return { protocol, host: u.host };
  } catch {
    return null;
  }
}

function buildDefaultPublicBaseUrl(bucket: string, endpointHost: string): string {
  const publicHost = endpointHost.replace(/-internal(?=\.)/i, "");
  const virtualHost = publicHost.toLowerCase().startsWith(`${bucket.toLowerCase()}.`)
    ? publicHost
    : `${bucket}.${publicHost}`;
  return `https://${virtualHost}`;
}

/**
 * Dynamically reads Aliyun OSS configuration from environment variables.
 * Returns `null` if any required credential or bucket/endpoint variable is missing or malformed.
 */
export function getAliyunOssConfig(): AliyunOssConfig | null {
  const bucket = (process.env.ALIYUN_OSS_BUCKET || "").trim();
  const rawEndpoint = (process.env.ALIYUN_OSS_ENDPOINT || "").trim();
  const accessKeyId = (process.env.ALIYUN_OSS_ACCESS_KEY_ID || "").trim();
  const accessKeySecret = (process.env.ALIYUN_OSS_ACCESS_KEY_SECRET || "").trim();

  if (!bucket || !rawEndpoint || !accessKeyId || !accessKeySecret) {
    return null;
  }

  const parsed = parseEndpoint(rawEndpoint);
  if (!parsed) return null;

  const explicitPublic = (
    process.env.ALIYUN_OSS_PUBLIC_BASE_URL ||
    process.env.NEXT_PUBLIC_ASSET_CDN_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  const publicBaseUrl = explicitPublic || buildDefaultPublicBaseUrl(bucket, parsed.host);

  return {
    bucket,
    endpoint: `${parsed.protocol}//${parsed.host}`,
    endpointProtocol: parsed.protocol,
    endpointHost: parsed.host,
    accessKeyId,
    accessKeySecret,
    publicBaseUrl,
  };
}

/** Returns true when all required Aliyun OSS env vars are configured and valid. */
export function isAliyunOssConfigured(): boolean {
  return getAliyunOssConfig() !== null;
}

/**
 * Normalizes an OSS object key by stripping leading slashes and rejecting traversal segments.
 * Returns `null` if the key is empty or unsafe.
 */
export function normalizeOssObjectKey(objectKey: string): string | null {
  const clean = objectKey.trim().replace(/^\/+/, "");
  if (!clean) return null;
  const segments = clean.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || seg.includes("\\") || seg.includes("\0")) {
      return null;
    }
  }
  return clean;
}

/** Percent-encodes each path segment of an OSS object key while keeping `/` delimiters. */
export function encodeOssObjectKey(objectKey: string): string {
  const clean = objectKey.replace(/^\/+/, "");
  return clean
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

/**
 * Builds the Aliyun OSS Signature V1 `Authorization` header (`OSS <AccessKeyId>:<HMAC-SHA1-Base64>`).
 * Pure and deterministic for unit testing.
 */
export function buildOssAuthHeader(params: BuildOssAuthHeaderParams): string {
  const verb = params.method.trim().toUpperCase();
  const contentMd5 = params.contentMd5 ?? "";
  const contentType = params.contentType ?? "";
  const date = params.date;

  let canonicalizedHeaders = "";
  if (params.ossHeaders) {
    const entries = Object.entries(params.ossHeaders)
      .map(([k, v]) => [k.trim().toLowerCase(), v.trim()] as const)
      .filter(([k]) => k.startsWith("x-oss-"))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    for (const [k, v] of entries) {
      canonicalizedHeaders += `${k}:${v}\n`;
    }
  }

  const cleanKey = params.objectKey.replace(/^\/+/, "");
  const canonicalizedResource = `/${params.bucket}/${cleanKey}`;
  const stringToSign = `${verb}\n${contentMd5}\n${contentType}\n${date}\n${canonicalizedHeaders}${canonicalizedResource}`;

  const signature = crypto
    .createHmac("sha1", params.accessKeySecret)
    .update(stringToSign, "utf8")
    .digest("base64");

  return `OSS ${params.accessKeyId}:${signature}`;
}

/** Builds the virtual-hosted-style OSS REST request URL (`https://<bucket>.<endpointHost>/<encodedKey>`). */
export function buildOssObjectRequestUrl(
  config: Pick<AliyunOssConfig, "bucket" | "endpointProtocol" | "endpointHost">,
  objectKey: string,
): string {
  const virtualHost = config.endpointHost.toLowerCase().startsWith(`${config.bucket.toLowerCase()}.`)
    ? config.endpointHost
    : `${config.bucket}.${config.endpointHost}`;
  return `${config.endpointProtocol}//${virtualHost}/${encodeOssObjectKey(objectKey)}`;
}

/** Builds the public CDN/OSS URL for a stored object key. */
export function buildOssPublicUrl(
  objectKey: string,
  config?: Pick<AliyunOssConfig, "publicBaseUrl">,
): string {
  const base = (
    config?.publicBaseUrl ||
    getAliyunOssConfig()?.publicBaseUrl ||
    ""
  ).replace(/\/+$/, "");
  const encodedKey = encodeOssObjectKey(objectKey);
  return base ? `${base}/${encodedKey}` : `/${encodedKey}`;
}

/**
 * Uploads an in-memory Buffer/Uint8Array to Aliyun OSS via virtual-hosted-style PUT.
 * Gracefully returns `null` (with a structured warning log, never throwing and never logging secrets)
 * when OSS is unconfigured or a transient network/HTTP error occurs.
 */
export async function uploadBufferToOss(
  params: UploadBufferToOssParams,
): Promise<UploadBufferToOssResult | null> {
  const config = getAliyunOssConfig();
  if (!config) return null;

  const cleanKey = normalizeOssObjectKey(params.objectKey);
  if (!cleanKey) {
    console.warn("[aliyun-oss] skipped upload: invalid objectKey", { objectKey: params.objectKey });
    return null;
  }

  const bytes = params.body instanceof Uint8Array ? params.body : new Uint8Array(params.body);
  if (!bytes.byteLength) {
    console.warn("[aliyun-oss] skipped upload: empty payload", { objectKey: cleanKey });
    return null;
  }

  const date = new Date().toUTCString();
  const contentType = params.contentType || "application/octet-stream";
  const authHeader = buildOssAuthHeader({
    method: "PUT",
    contentType,
    date,
    bucket: config.bucket,
    objectKey: cleanKey,
    accessKeyId: config.accessKeyId,
    accessKeySecret: config.accessKeySecret,
  });

  const headers: Record<string, string> = {
    Authorization: authHeader,
    Date: date,
    "Content-Type": contentType,
  };
  if (params.cacheControl) {
    headers["Cache-Control"] = params.cacheControl;
  }

  const requestUrl = buildOssObjectRequestUrl(config, cleanKey);
  const timeoutMs =
    typeof params.timeoutMs === "number" && Number.isFinite(params.timeoutMs) && params.timeoutMs >= 1000
      ? params.timeoutMs
      : DEFAULT_UPLOAD_TIMEOUT_MS;

  try {
    const res = await fetch(requestUrl, {
      method: "PUT",
      headers,
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      console.warn("[aliyun-oss] upload failed", {
        objectKey: cleanKey,
        status: res.status,
        statusText: res.statusText,
      });
      return null;
    }

    return {
      url: buildOssPublicUrl(cleanKey, config),
      objectKey: cleanKey,
    };
  } catch (err) {
    console.warn("[aliyun-oss] upload error", {
      objectKey: cleanKey,
      message: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
