"use client";

// Browser-side raster image decoding, EXIF orientation normalization, and smart canvas downscaling/compression.
// Prevents mobile high-res JPGs from hitting Nginx 413 / server payload limits or rotating sideways.

import { rgbaToGrayscale, type GrayscaleRaster } from "./takeoff/oneclick";
import {
  detectImageFormatFromFile,
  rasterFormatToMime,
  type RasterPlanFormat,
} from "./imageFormats";

type DecodedSource = {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
};

async function decodeBrowserImage(file: Blob): Promise<DecodedSource> {
  // Prefer createImageBitmap with explicit EXIF orientation handling when available.
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall through to HTMLImageElement fallback (handles edge-case browsers / synthetic test blobs).
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image file."));
      el.src = objectUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      URL.revokeObjectURL(objectUrl);
      throw new Error("Image has zero dimensions.");
    }
    return {
      source: img,
      width,
      height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function renderToCanvas(
  decoded: DecodedSource,
  maxDim: number,
  fillBackground = "#ffffff",
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; width: number; height: number } {
  const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height, 1));
  const width = Math.max(1, Math.round(decoded.width * scale));
  const height = Math.max(1, Math.round(decoded.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D context unavailable.");
  if (fillBackground) {
    ctx.fillStyle = fillBackground;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(decoded.source, 0, 0, width, height);
  return { canvas, ctx, width, height };
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode image."))),
      mime,
      quality,
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read image data."));
    reader.readAsDataURL(blob);
  });
}

export type PreparedRasterPlan = {
  blob: Blob;
  format: RasterPlanFormat;
  previewUrl: string;
  width: number;
  height: number;
  compressed: boolean;
};

/**
 * Prepare a JPG / JPEG / PNG / WebP floorplan image for upload to `/api/floorplan/import`.
 * - Decodes & verifies it is a real browser-readable image (also auto-orienting EXIF).
 * - Preserves small, clean drawings untouched when within `maxDim` and `maxBytes`.
 * - Automatically downscales & compresses large mobile photos (> maxDim or > maxBytes)
 *   so uploads stay fast and never trigger Nginx 413 / server payload limits.
 */
export async function prepareRasterPlanUpload(
  file: File,
  opts?: { maxDim?: number; maxBytes?: number },
): Promise<PreparedRasterPlan> {
  const detected = detectImageFormatFromFile(file);
  if (!detected) {
    throw new Error("Unsupported image format. Please choose a JPG, JPEG, PNG, or WebP image.");
  }
  const maxDim = opts?.maxDim ?? 2048;
  const maxBytes = opts?.maxBytes ?? 3.5 * 1024 * 1024;

  const decoded = await decodeBrowserImage(file);
  try {
    const needsResize = decoded.width > maxDim || decoded.height > maxDim;
    const needsCompress = file.size > maxBytes;

    if (!needsResize && !needsCompress) {
      // Keep original clean drawing untouched (server sharp().rotate() handles EXIF orientation too).
      return {
        blob: file,
        format: detected,
        previewUrl: URL.createObjectURL(file),
        width: decoded.width,
        height: decoded.height,
        compressed: false,
      };
    }

    const { canvas, width, height } = renderToCanvas(decoded, maxDim, "#ffffff");
    // Try JPEG first (dramatically smaller for mobile photos; crisp at q=0.88).
    let blob = await canvasToBlob(canvas, "image/jpeg", 0.88);
    if (blob.size > maxBytes) {
      blob = await canvasToBlob(canvas, "image/jpeg", 0.78);
    }
    if (blob.size > maxBytes) {
      const smaller = renderToCanvas(decoded, Math.min(1600, maxDim), "#ffffff");
      blob = await canvasToBlob(smaller.canvas, "image/jpeg", 0.76);
      return {
        blob,
        format: "jpg",
        previewUrl: URL.createObjectURL(blob),
        width: smaller.width,
        height: smaller.height,
        compressed: true,
      };
    }
    return {
      blob,
      format: "jpg",
      previewUrl: URL.createObjectURL(blob),
      width,
      height,
      compressed: true,
    };
  } finally {
    decoded.cleanup();
  }
}

export type TakeoffRasterSheet = {
  dataUrl: string;
  raster: GrayscaleRaster;
  width: number;
  height: number;
  uploadBlob: Blob;
  uploadFormat: RasterPlanFormat;
  sourceFormat: RasterPlanFormat;
};

/**
 * Decode any raster floorplan image (JPG / JPEG / PNG / WebP) into an EXIF-normalized
 * grayscale takeoff raster, an aligned SVG preview data URL, and a server-uploadable blob.
 */
export async function rasterFileToTakeoff(file: File, maxDim = 1800): Promise<TakeoffRasterSheet> {
  const sourceFormat = detectImageFormatFromFile(file);
  if (!sourceFormat) {
    throw new Error("Unsupported image format. Please choose a JPG, JPEG, PNG, or WebP image.");
  }
  const decoded = await decodeBrowserImage(file);
  try {
    const { canvas, ctx, width, height } = renderToCanvas(decoded, maxDim, "#ffffff");
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const raster = rgbaToGrayscale(rgba, width, height);

    // Produce an orientation-normalized preview dataUrl that matches the exact raster pixel space.
    const previewMime = sourceFormat === "png" ? "image/png" : "image/jpeg";
    const dataUrl = sourceFormat === "png" ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.92);

    // Prepare upload blob for "Auto-recognize page"
    const maxBytes = 3.5 * 1024 * 1024;
    let uploadBlob: Blob;
    let uploadFormat: RasterPlanFormat;
    if (decoded.width <= maxDim && decoded.height <= maxDim && file.size <= maxBytes) {
      uploadBlob = file;
      uploadFormat = sourceFormat;
    } else {
      uploadBlob = await canvasToBlob(canvas, "image/jpeg", 0.88);
      if (uploadBlob.size > maxBytes) {
        uploadBlob = await canvasToBlob(canvas, "image/jpeg", 0.76);
      }
      uploadFormat = "jpg";
    }

    return {
      dataUrl: dataUrl || (await blobToDataUrl(await canvasToBlob(canvas, previewMime, 0.92))),
      raster,
      width,
      height,
      uploadBlob,
      uploadFormat,
      sourceFormat,
    };
  } finally {
    decoded.cleanup();
  }
}

/**
 * Decode, EXIF-orient, optionally downscale/compress any JPG/PNG/WebP File into a canonical
 * `data:image/(jpeg|png|webp);base64,...` data URL safe for JSON API submission.
 * Always handles empty `file.type`, `image/pjpeg`, and uppercase `.JPG` extensions cleanly.
 */
export async function prepareImageDataUrl(
  file: File,
  opts?: { maxDim?: number; maxBytes?: number; preferMime?: "image/jpeg" | "image/png" },
): Promise<string> {
  const detected = detectImageFormatFromFile(file);
  if (!detected) {
    throw new Error("Only JPG, JPEG, PNG, or WebP images are supported.");
  }
  const maxDim = opts?.maxDim ?? 1600;
  const maxBytes = opts?.maxBytes ?? 3.5 * 1024 * 1024;

  const decoded = await decodeBrowserImage(file);
  try {
    const targetMime = opts?.preferMime ?? (detected === "png" ? "image/png" : "image/jpeg");
    const needsResize = decoded.width > maxDim || decoded.height > maxDim;
    const needsReencode =
      needsResize ||
      file.size > maxBytes ||
      opts?.preferMime !== undefined ||
      file.type.toLowerCase() !== rasterFormatToMime(detected);

    if (!needsReencode) {
      const rawUrl = await blobToDataUrl(file);
      if (/^data:image\/(png|jpeg|webp);base64,/i.test(rawUrl)) {
        return rawUrl;
      }
    }

    const { canvas } = renderToCanvas(decoded, maxDim, targetMime === "image/jpeg" ? "#ffffff" : "");
    let blob = await canvasToBlob(canvas, targetMime, targetMime === "image/jpeg" ? 0.88 : undefined);
    if (blob.size > maxBytes) {
      blob = await canvasToBlob(canvas, "image/jpeg", 0.8);
    }
    if (blob.size > maxBytes) {
      const smaller = renderToCanvas(decoded, Math.min(1280, maxDim), "#ffffff");
      blob = await canvasToBlob(smaller.canvas, "image/jpeg", 0.74);
    }
    return await blobToDataUrl(blob);
  } finally {
    decoded.cleanup();
  }
}
