// Stage 9: Custom Showroom Texture & .glb 3D Model Upload domain types + strict security validators.
// Isomorphic pure TypeScript (safe for both client components and Next.js server routes — zero node:* imports).
import type { CatalogItem, Floorplan } from "./types";

import { normalizeImageMime } from "./imageFormats";

export const MAX_TEXTURE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_GLB_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_ASSETS_PER_DESIGN = 24;

/** glTF 2.0 binary header magic ("glTF" little-endian = 0x46546C67). */
export const GLB_MAGIC = 0x46546c67;

export const ALLOWED_TEXTURE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AllowedTextureMime = (typeof ALLOWED_TEXTURE_MIMES)[number];

export const ALLOWED_ASSET_EXTS = ["jpg", "png", "webp", "glb"] as const;
export type AllowedAssetExt = (typeof ALLOWED_ASSET_EXTS)[number];

export type CustomTextureAsset = {
  id: string;
  kind: "texture";
  name: string;
  mime: AllowedTextureMime;
  bytes: number;
  /** Physical real-world repeat width in millimetres (e.g. 800). */
  widthMm: number;
  /** Physical real-world repeat height in millimetres (e.g. 800). */
  heightMm: number;
  surface: "floor" | "wall";
  roughness?: number;
  createdAt: number;
};

export type CustomGlbAsset = {
  id: string;
  kind: "glb";
  name: string;
  mime: "model/gltf-binary";
  bytes: number;
  /** Auto-measured bounding box dimensions in metres. */
  w: number;
  d: number;
  h: number;
  createdAt: number;
};

export type CustomAsset = CustomTextureAsset | CustomGlbAsset;

export type CustomSurfaceBinding = {
  assetId: string;
  widthMm: number;
  heightMm: number;
};

/** Persisted per-design custom showroom textures & GLB models (stored on Design.customAssets). */
export type CustomAssetsState = {
  items: CustomAsset[];
  /** Room ID -> custom floor texture override */
  roomFloors?: Record<string, CustomSurfaceBinding>;
  /** Room ID (or "*" for all walls) -> custom wall texture override */
  roomWalls?: Record<string, CustomSurfaceBinding>;
};

const ASSET_ID_RE = /^[a-z0-9]{8,24}$/;
const DESIGN_ID_RE = /^[a-z0-9]{6,20}$/;

export function isSafeAssetId(id: string): boolean {
  return typeof id === "string" && ASSET_ID_RE.test(id);
}

export function isSafeDesignId(id: string): boolean {
  return typeof id === "string" && DESIGN_ID_RE.test(id);
}

export function isSafeAssetExt(ext: string): ext is AllowedAssetExt {
  return (ALLOWED_ASSET_EXTS as readonly string[]).includes(ext);
}

/** Build a strictly validated relative path `<designId>/<assetId>.<ext>` (blocks path traversal). */
export function safeAssetRelativePath(designId: string, assetId: string, ext: string): string {
  if (!isSafeDesignId(designId)) throw new Error("Invalid design ID.");
  if (!isSafeAssetId(assetId)) throw new Error("Invalid asset ID.");
  if (!isSafeAssetExt(ext)) throw new Error("Unsupported asset file extension.");
  const rel = `${designId}/${assetId}.${ext}`;
  if (rel.includes("..") || rel.includes("\\") || rel.includes("\0")) {
    throw new Error("Unsafe asset path.");
  }
  return rel;
}

export function extForMime(mime: string): AllowedAssetExt | null {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "model/gltf-binary") return "glb";
  return null;
}

export function mimeForExt(ext: AllowedAssetExt): AllowedTextureMime | "model/gltf-binary" {
  if (ext === "jpg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  return "model/gltf-binary";
}

/** Inspect raw image file magic bytes (prevents spoofed MIME or SVG/HTML injection). */
export function detectImageMimeFromBytes(buf: Uint8Array): AllowedTextureMime | null {
  if (buf.byteLength < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export type GlbValidationResult =
  | { ok: true; version: number; declaredLength: number }
  | { ok: false; error: string };

/** Validate binary glTF (.glb) header magic (0x46546C67), version 2, declared length, and max size. */
export function validateGlbBinary(buf: Uint8Array): GlbValidationResult {
  if (buf.byteLength < 12) {
    return { ok: false, error: "File is too small to be a valid .glb 3D model." };
  }
  if (buf.byteLength > MAX_GLB_BYTES) {
    return { ok: false, error: `GLB model exceeds maximum size of ${Math.round(MAX_GLB_BYTES / (1024 * 1024))} MB.` };
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) {
    return { ok: false, error: "Invalid .glb binary header (expected glTF magic 0x46546C67)." };
  }
  const version = view.getUint32(4, true);
  if (version !== 2) {
    return { ok: false, error: `Unsupported glTF binary version ${version} (only glTF 2.0 is supported).` };
  }
  const declaredLength = view.getUint32(8, true);
  if (declaredLength < 12 || declaredLength > buf.byteLength + 4) {
    return { ok: false, error: "Corrupted .glb file length in header." };
  }
  return { ok: true, version, declaredLength };
}

export type TextureValidationResult =
  | { ok: true; mime: AllowedTextureMime; widthMm: number; heightMm: number }
  | { ok: false; error: string };

export function validateTextureUpload(
  buf: Uint8Array,
  declaredMime: string,
  widthMm: number,
  heightMm: number,
): TextureValidationResult {
  if (buf.byteLength === 0) {
    return { ok: false, error: "Texture file is empty." };
  }
  if (buf.byteLength > MAX_TEXTURE_BYTES) {
    return { ok: false, error: `Texture exceeds maximum size of ${Math.round(MAX_TEXTURE_BYTES / (1024 * 1024))} MB.` };
  }
  const detected = detectImageMimeFromBytes(buf);
  if (!detected) {
    return { ok: false, error: "Only valid JPEG, PNG, or WebP images are supported." };
  }
  const normalizedDeclared = declaredMime ? normalizeImageMime(declaredMime) : null;
  if (
    declaredMime &&
    declaredMime.toLowerCase() !== "application/octet-stream" &&
    (!normalizedDeclared || !(ALLOWED_TEXTURE_MIMES as readonly string[]).includes(normalizedDeclared))
  ) {
    return { ok: false, error: `Unsupported image MIME type: ${declaredMime}.` };
  }
  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm < 50 || widthMm > 5000 || heightMm < 50 || heightMm > 5000) {
    return { ok: false, error: "Real-world texture dimensions must be between 50 mm and 5000 mm." };
  }
  return {
    ok: true,
    mime: detected,
    widthMm: Math.round(widthMm),
    heightMm: Math.round(heightMm),
  };
}

export type GlbUploadValidationResult =
  | { ok: true; w: number; d: number; h: number }
  | { ok: false; error: string };

export function validateGlbUpload(
  buf: Uint8Array,
  dims: { w: number; d: number; h: number },
): GlbUploadValidationResult {
  const bin = validateGlbBinary(buf);
  if (!bin.ok) return bin;
  const clamp = (v: number) => Math.round(Math.max(0.08, Math.min(8, v)) * 100) / 100;
  if (!Number.isFinite(dims.w) || !Number.isFinite(dims.d) || !Number.isFinite(dims.h) || dims.w <= 0 || dims.d <= 0 || dims.h <= 0) {
    return { ok: false, error: "Model dimensions (w, d, h) must be positive numbers in metres." };
  }
  return { ok: true, w: clamp(dims.w), d: clamp(dims.d), h: clamp(dims.h) };
}

export function sanitizeAssetName(raw: unknown, fallback = "Custom asset"): string {
  const s = typeof raw === "string" ? raw : "";
  const cleaned = s
    .replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return cleaned || fallback;
}

export function customAssetUrl(designId: string, assetId: string): string {
  return `/api/designs/${encodeURIComponent(designId)}/assets/${encodeURIComponent(assetId)}`;
}

export const CUSTOM_MODEL_PREFIX = "CUSTOM-";

export function customModelItemId(assetId: string): string {
  return `${CUSTOM_MODEL_PREFIX}${assetId}`;
}

export function isCustomModelItemId(itemId: string): boolean {
  return itemId.startsWith(CUSTOM_MODEL_PREFIX);
}

/** Adapt an uploaded CustomGlbAsset into a virtual CatalogItem so Scene3D & Studio treat it natively. */
export function customAssetToCatalogItem(asset: CustomGlbAsset, designId: string): CatalogItem {
  const label = asset.name || "Custom 3D Model";
  const cbm = Math.max(0.05, Math.round(asset.w * asset.d * asset.h * 100) / 100);
  return {
    id: customModelItemId(asset.id),
    category: "custom_model",
    shape: "cabinet",
    name: { en: label, "zh-Hans": label, "zh-Hant": label, ja: label },
    styles: ["modern"],
    w: asset.w,
    d: asset.d,
    h: asset.h,
    color: "#94a3b8",
    material: "custom 3D model (.glb)",
    priceCny: 0,
    factory: "Homeowner Upload",
    city: "Custom",
    leadDays: 0,
    cbm,
    wallAligned: false,
    model: customAssetUrl(designId, asset.id),
  };
}

/** Validate and merge incoming CustomAssetsState updates safely (preserving valid uploaded asset records). */
export function mergeCustomAssets(
  prev: CustomAssetsState | undefined,
  raw: unknown,
  fp?: Floorplan,
): CustomAssetsState {
  const base: CustomAssetsState = prev
    ? structuredClone(prev)
    : { items: [] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const p = raw as Record<string, unknown>;

  // Only keep items that are well-formed (and if prev already has items, allow removing or keeping existing records)
  if (Array.isArray(p.items)) {
    const cleanItems: CustomAsset[] = [];
    const seen = new Set<string>();
    for (const entry of p.items.slice(0, MAX_ASSETS_PER_DESIGN)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const e = entry as Record<string, unknown>;
      if (typeof e.id !== "string" || !isSafeAssetId(e.id) || seen.has(e.id)) continue;
      if (e.kind === "texture") {
        const mime = (ALLOWED_TEXTURE_MIMES as readonly string[]).includes(String(e.mime))
          ? (e.mime as AllowedTextureMime)
          : "image/jpeg";
        const widthMm = typeof e.widthMm === "number" && Number.isFinite(e.widthMm) ? Math.max(50, Math.min(5000, Math.round(e.widthMm))) : 800;
        const heightMm = typeof e.heightMm === "number" && Number.isFinite(e.heightMm) ? Math.max(50, Math.min(5000, Math.round(e.heightMm))) : 800;
        cleanItems.push({
          id: e.id,
          kind: "texture",
          name: sanitizeAssetName(e.name, "Custom texture"),
          mime,
          bytes: typeof e.bytes === "number" && Number.isFinite(e.bytes) ? Math.max(1, Math.min(MAX_TEXTURE_BYTES, Math.round(e.bytes))) : 1,
          widthMm,
          heightMm,
          surface: e.surface === "wall" ? "wall" : "floor",
          ...(typeof e.roughness === "number" && Number.isFinite(e.roughness)
            ? { roughness: Math.max(0.05, Math.min(1, e.roughness)) }
            : {}),
          createdAt: typeof e.createdAt === "number" && Number.isFinite(e.createdAt) ? e.createdAt : Date.now(),
        });
        seen.add(e.id);
      } else if (e.kind === "glb") {
        const clamp = (v: unknown, fb: number) =>
          typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(Math.max(0.08, Math.min(8, v)) * 100) / 100 : fb;
        cleanItems.push({
          id: e.id,
          kind: "glb",
          name: sanitizeAssetName(e.name, "Custom 3D model"),
          mime: "model/gltf-binary",
          bytes: typeof e.bytes === "number" && Number.isFinite(e.bytes) ? Math.max(12, Math.min(MAX_GLB_BYTES, Math.round(e.bytes))) : 12,
          w: clamp(e.w, 1),
          d: clamp(e.d, 1),
          h: clamp(e.h, 1),
          createdAt: typeof e.createdAt === "number" && Number.isFinite(e.createdAt) ? e.createdAt : Date.now(),
        });
        seen.add(e.id);
      }
    }
    base.items = cleanItems;
  }

  const validTextureIds = new Set(base.items.filter((x) => x.kind === "texture").map((x) => x.id));
  const validRoomIds = fp ? new Set(fp.rooms.map((r) => r.id)) : null;

  const sanitizeBindings = (
    incoming: unknown,
    allowWildcard: boolean,
  ): Record<string, CustomSurfaceBinding> | undefined => {
    if (incoming === null) return undefined;
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return undefined;
    const out: Record<string, CustomSurfaceBinding> = {};
    for (const [roomKey, rawBind] of Object.entries(incoming as Record<string, unknown>)) {
      if (roomKey !== "*" && validRoomIds && !validRoomIds.has(roomKey)) continue;
      if (roomKey === "*" && !allowWildcard) continue;
      if (!rawBind || typeof rawBind !== "object" || Array.isArray(rawBind)) continue;
      const b = rawBind as Record<string, unknown>;
      if (typeof b.assetId !== "string" || !validTextureIds.has(b.assetId)) continue;
      const widthMm = typeof b.widthMm === "number" && Number.isFinite(b.widthMm) ? Math.max(50, Math.min(5000, Math.round(b.widthMm))) : 800;
      const heightMm = typeof b.heightMm === "number" && Number.isFinite(b.heightMm) ? Math.max(50, Math.min(5000, Math.round(b.heightMm))) : 800;
      out[roomKey] = { assetId: b.assetId, widthMm, heightMm };
    }
    return Object.keys(out).length ? out : undefined;
  };

  if (p.roomFloors !== undefined) {
    const rf = sanitizeBindings(p.roomFloors, false);
    if (rf) base.roomFloors = rf;
    else delete base.roomFloors;
  } else if (base.roomFloors) {
    const rf = sanitizeBindings(base.roomFloors, false);
    if (rf) base.roomFloors = rf;
    else delete base.roomFloors;
  }

  if (p.roomWalls !== undefined) {
    const rw = sanitizeBindings(p.roomWalls, true);
    if (rw) base.roomWalls = rw;
    else delete base.roomWalls;
  } else if (base.roomWalls) {
    const rw = sanitizeBindings(base.roomWalls, true);
    if (rw) base.roomWalls = rw;
    else delete base.roomWalls;
  }

  return base;
}
