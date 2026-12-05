// Shared image & floorplan upload format detection, MIME normalization, and magic-byte validation.
// Pure TypeScript (no Node-only imports) so both browser components and API routes stay 100% consistent.

export type RasterPlanFormat = "jpg" | "png" | "webp";
export type FloorplanUploadFormat = RasterPlanFormat | "pdf" | "dxf" | "dwg";
export type CanonicalImageMime = "image/jpeg" | "image/png" | "image/webp";

/** Explicit accept attribute for raster image inputs (handles macOS/iOS/Windows/WeChat MIME quirks). */
export const RASTER_IMAGE_ACCEPT =
  "image/jpeg,.jpg,.jpeg,.jfif,image/png,.png,image/webp,.webp";

/** Explicit accept attribute for floorplan drawing inputs (raster images + PDF + CAD). */
export const FLOORPLAN_UPLOAD_ACCEPT =
  "image/jpeg,.jpg,.jpeg,.jfif,image/png,.png,image/webp,.webp,.pdf,application/pdf,.dxf,.dwg";

const EXT_TO_RASTER: Record<string, RasterPlanFormat> = {
  jpg: "jpg",
  jpeg: "jpg",
  jfif: "jpg",
  pjpeg: "jpg",
  pjp: "jpg",
  png: "png",
  webp: "webp",
};

const EXT_TO_FLOORPLAN: Record<string, FloorplanUploadFormat> = {
  ...EXT_TO_RASTER,
  pdf: "pdf",
  dxf: "dxf",
  dwg: "dwg",
};

/**
 * Normalize an image MIME type string (including legacy/browser quirks such as `image/pjpeg`,
 * `image/jpg`, uppercase strings, or trailing `;charset=...` parameters).
 */
export function normalizeImageMime(mime: string | null | undefined): CanonicalImageMime | null {
  if (!mime) return null;
  const base = mime.split(";")[0].trim().toLowerCase();
  if (base === "image/jpeg" || base === "image/jpg" || base === "image/pjpeg") return "image/jpeg";
  if (base === "image/png" || base === "image/x-png") return "image/png";
  if (base === "image/webp") return "image/webp";
  return null;
}

export function mimeToRasterFormat(mime: string | null | undefined): RasterPlanFormat | null {
  const canonical = normalizeImageMime(mime);
  if (canonical === "image/jpeg") return "jpg";
  if (canonical === "image/png") return "png";
  if (canonical === "image/webp") return "webp";
  return null;
}

export function rasterFormatToMime(format: RasterPlanFormat): CanonicalImageMime {
  if (format === "jpg") return "image/jpeg";
  if (format === "webp") return "image/webp";
  return "image/png";
}

function fileExtension(name: string | undefined): string {
  if (!name) return "";
  const idx = name.lastIndexOf(".");
  if (idx < 0 || idx === name.length - 1) return "";
  return name.slice(idx + 1).trim().toLowerCase();
}

/**
 * Determine whether a browser File-like object is a supported raster image (JPG/JPEG/JFIF/PNG/WebP).
 * Tolerates uppercase extensions (`.JPG`), empty `file.type` (WeChat / OS drag-drop), and `image/pjpeg`.
 */
export function detectImageFormatFromFile(file: { name?: string; type?: string } | null | undefined): RasterPlanFormat | null {
  if (!file) return null;
  const ext = fileExtension(file.name);
  if (ext && ext in EXT_TO_RASTER) return EXT_TO_RASTER[ext];
  // If extension is present and explicitly a known non-image extension (e.g., .svg, .pdf, .txt), reject
  // unless MIME clearly says raster image.
  const fromMime = mimeToRasterFormat(file.type);
  if (fromMime && (!ext || ext === "bin" || ext === "tmp" || ext === "image")) return fromMime;
  if (!ext && fromMime) return fromMime;
  return null;
}

/**
 * Determine the floorplan upload format for a browser File-like object.
 * Supports JPG/JPEG/JFIF, PNG, WebP, PDF, DXF, DWG (case-insensitive extensions + MIME fallbacks).
 */
export function detectFloorplanFormat(file: { name?: string; type?: string } | null | undefined): FloorplanUploadFormat | null {
  if (!file) return null;
  const ext = fileExtension(file.name);
  if (ext && ext in EXT_TO_FLOORPLAN) return EXT_TO_FLOORPLAN[ext];
  const baseMime = (file.type ?? "").split(";")[0].trim().toLowerCase();
  if (baseMime === "application/pdf") return "pdf";
  const raster = mimeToRasterFormat(file.type);
  if (raster) return raster;
  return null;
}

export function isRasterPlanFormat(format: string | null | undefined): format is RasterPlanFormat {
  return format === "jpg" || format === "png" || format === "webp";
}

/** Normalize the `format` query param for `/api/floorplan/import`. */
export function normalizePlanFormatParam(raw: string | null | undefined): RasterPlanFormat | "dxf" | "dwg" | null {
  if (!raw) return null;
  const clean = raw.trim().toLowerCase().replace(/^\./, "");
  if (clean === "jpg" || clean === "jpeg" || clean === "jfif" || clean === "pjpeg") return "jpg";
  if (clean === "png") return "png";
  if (clean === "webp") return "webp";
  if (clean === "dxf") return "dxf";
  if (clean === "dwg") return "dwg";
  return null;
}

/**
 * Inspect raw binary magic bytes to identify a real PNG, JPEG, or WebP image.
 * Prevents spoofed extensions/MIME types (such as SVG/HTML renamed to `.jpg`).
 */
export function detectRasterFormatFromBytes(buf: Uint8Array): RasterPlanFormat | null {
  if (buf.byteLength < 4) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "jpg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.byteLength >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "png";
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    buf.byteLength >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

const IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|pjpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Validate and canonicalize a base64 image data URL (normalizing `image/jpg` and `image/pjpeg` to `image/jpeg`).
 */
export function normalizeImageDataUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = IMAGE_DATA_URL_RE.exec(raw.trim());
  if (!m) return null;
  const sub = m[1].toLowerCase();
  const canon = sub === "jpg" || sub === "pjpeg" ? "jpeg" : sub;
  const b64 = m[2].replace(/\s+/g, "");
  if (!b64) return null;
  return `data:image/${canon};base64,${b64}`;
}
