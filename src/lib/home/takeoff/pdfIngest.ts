// Multi-page PDF floorplan inspection & browser rendering using pdfjs-dist (Apache-2.0) and pdf-lib (MIT).
// Clean-room pure TypeScript inspired by HexNinja555/opentakeoff (Apache-2.0).

import { parseScaleRatio } from "./scale";
import { rgbaToGrayscale, type GrayscaleRaster } from "./oneclick";
import { resolvePublicAssetUrl } from "../assetUrl";

export const MAX_PDF_BYTES = 15 * 1024 * 1024;
export const DEFAULT_THUMBNAIL_DPI = 56;
export const DEFAULT_CAPTURE_DPI = 150;
export const PDF_RENDER_MAX_DIM_PX = 1800;
export const PDF_UPLOAD_MAX_BYTES = 3.5 * 1024 * 1024;

export type PdfPageSummary = {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  aspect: number;
  detectedScale: { ratio: number; label: string } | null;
  textSnippet?: string;
};

export type PdfDocumentInfo = {
  pageCount: number;
  pages: PdfPageSummary[];
  title?: string;
};

export type RenderedPdfPage = {
  pageNumber: number;
  width: number;
  height: number;
  dpi: number;
  scale: number;
  dataUrl: string;
  raster: GrayscaleRaster;
  /** Compressed upload blob (JPEG preferred, PNG fallback) ready for `/api/floorplan/import` */
  pngBlob?: Blob;
  uploadFormat?: "jpg" | "png";
  detectedScale: { ratio: number; label: string } | null;
};

/**
 * Decode a `data:image/...;base64,...` URL into a Blob.
 * Used as a Safari-safe fallback when `canvas.toBlob` returns `null` under memory pressure.
 */
export function dataUrlToBlob(dataUrl: string): Blob | undefined {
  const m = /^data:([^;,]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!m) return undefined;
  const mime = m[1];
  const b64 = m[2].replace(/\s+/g, "");
  try {
    const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return new Blob([out], { type: mime });
  } catch {
    return undefined;
  }
}

export type CanvasEncoderLike = {
  toDataURL: (type?: string, quality?: number) => string;
  toBlob: (cb: (blob: Blob | null) => void, type?: string, quality?: number) => void;
};

/**
 * Encode a rendered PDF page canvas into a compact JPEG (<= 3.5 MB) for `/api/floorplan/import`
 * while gracefully falling back to `dataUrlToBlob` if Safari's `canvas.toBlob` returns `null`.
 */
export async function encodeCanvasForFloorplanUpload(
  canvas: CanvasEncoderLike,
  opts?: { maxBytes?: number },
): Promise<{ dataUrl: string; blob: Blob | undefined; format: "jpg" | "png" }> {
  const maxBytes = opts?.maxBytes ?? PDF_UPLOAD_MAX_BYTES;
  const toBlobAsync = (mime: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), mime, quality);
      } catch {
        resolve(null);
      }
    });

  let dataUrl = "";
  try {
    dataUrl = canvas.toDataURL("image/jpeg", 0.88);
  } catch {
    dataUrl = "";
  }
  if (!dataUrl || !dataUrl.startsWith("data:image/")) {
    try {
      dataUrl = canvas.toDataURL("image/png");
    } catch {
      dataUrl = "";
    }
  }

  let blob = await toBlobAsync("image/jpeg", 0.88);
  if (blob && blob.size > maxBytes) {
    const smaller = await toBlobAsync("image/jpeg", 0.76);
    if (smaller) blob = smaller;
  }
  if (blob && blob.size > maxBytes) {
    const tiny = await toBlobAsync("image/jpeg", 0.64);
    if (tiny) blob = tiny;
  }
  if (blob) {
    const format: "jpg" | "png" = blob.type === "image/png" ? "png" : "jpg";
    return { dataUrl, blob, format };
  }

  // Safari memory-pressure fallback: decode dataUrl directly when canvas.toBlob returns null
  const fromDataUrl = dataUrl ? dataUrlToBlob(dataUrl) : undefined;
  const format: "jpg" | "png" =
    fromDataUrl?.type === "image/png" || dataUrl.startsWith("data:image/png") ? "png" : "jpg";
  return { dataUrl, blob: fromDataUrl, format };
}

export function buildSheetRecognitionQuery(params: {
  uploadFormat: "jpg" | "png" | "webp";
  width: number;
  height: number;
  units?: "metric" | "imperial";
  rawWidth?: string;
  rawArea?: string;
  calibration?: { metresPerPixel: number } | null;
}): { query: URLSearchParams; estimatedWidthM: number | null } {
  const query = new URLSearchParams({ format: params.uploadFormat });
  const units = params.units ?? "metric";
  const rawWidth = (params.rawWidth ?? "").trim();
  const rawArea = (params.rawArea ?? "").trim();

  if (rawWidth) {
    const num = Number(rawWidth);
    if (Number.isFinite(num) && num > 0) {
      const metres = units === "imperial" ? Math.round(num * 0.3048 * 1000) / 1000 : num;
      if (metres >= 1 && metres <= 60) {
        query.set("width", String(metres));
        return { query, estimatedWidthM: null };
      }
    }
  }

  if (params.calibration && Number.isFinite(params.calibration.metresPerPixel) && params.calibration.metresPerPixel > 0) {
    const widthM = Math.max(1, Math.min(60, Math.round(params.width * params.calibration.metresPerPixel * 100) / 100));
    query.set("width", String(widthM));
    return { query, estimatedWidthM: null };
  }

  if (rawArea) {
    const areaNum = Number(rawArea);
    if (Number.isFinite(areaNum) && areaNum > 0) {
      const areaM2 = units === "imperial" ? Math.round((areaNum / 10.7639) * 10) / 10 : areaNum;
      if (areaM2 >= 10 && areaM2 <= 1500) {
        query.set("area", String(areaM2));
        return { query, estimatedWidthM: null };
      }
    }
  }

  const aspect = params.width > 0 && params.height > 0 ? params.width / params.height : 1.35;
  const estimatedM = Math.min(18, Math.max(8, Math.round(aspect * 8.5 * 2) / 2));
  query.set("estimatedWidth", String(estimatedM));
  query.set("autoScale", "1");
  return { query, estimatedWidthM: estimatedM };
}

export function isPdfBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false;
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d; // "%PDF-"
}

/**
 * Inspect PDF page count & page dimensions in Node or browser without DOM/Canvas dependency.
 */
export async function inspectPdfBytes(bytes: Uint8Array | ArrayBuffer): Promise<PdfDocumentInfo> {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!data.length || data.length > MAX_PDF_BYTES) {
    throw new Error("Upload a PDF file under 15 MB.");
  }
  if (!isPdfBytes(data)) {
    throw new Error("Invalid PDF file header.");
  }
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(data, { ignoreEncryption: true });
  const pages: PdfPageSummary[] = doc.getPages().map((page, idx) => {
    const { width, height } = page.getSize();
    return {
      pageNumber: idx + 1,
      widthPt: Math.round(width * 10) / 10,
      heightPt: Math.round(height * 10) / 10,
      aspect: width > 0 ? Math.round((height / width) * 1000) / 1000 : 1,
      detectedScale: null,
    };
  });
  return {
    pageCount: pages.length,
    pages,
    title: doc.getTitle() || undefined,
  };
}

let workerConfigured = false;

async function getPdfJs() {
  // Use pdfjs-dist legacy build for broad Safari compatibility (avoids ES2025/2026 worker crashes on Safari < 26.2)
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (!workerConfigured && typeof window !== "undefined") {
    // Always resolve via same-origin path (resolvePublicAssetUrl excludes /pdf.worker.min.mjs from cross-origin CDN)
    pdfjs.GlobalWorkerOptions.workerSrc = resolvePublicAssetUrl("/pdf.worker.min.mjs");
    workerConfigured = true;
  }
  return pdfjs;
}

export type BrowserPdfHandle = {
  info: PdfDocumentInfo;
  renderPage: (pageNumber: number, dpi?: number) => Promise<RenderedPdfPage>;
  renderThumbnail: (pageNumber: number, maxDimPx?: number) => Promise<string>;
  destroy: () => Promise<void>;
};

/**
 * Load a multi-page PDF in the browser via pdfjs-dist, scan text for scale labels,
 * and expose fast page thumbnail & high-DPI raster rendering for one-click room capture.
 */
export async function openPdfInBrowser(input: ArrayBuffer | Uint8Array): Promise<BrowserPdfHandle> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("openPdfInBrowser must be called in a browser environment.");
  }
  const raw = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!raw.length || raw.length > MAX_PDF_BYTES) {
    throw new Error("Upload a PDF file under 15 MB.");
  }
  if (!isPdfBytes(raw)) {
    throw new Error("Invalid PDF file.");
  }

  const pdfjs = await getPdfJs();
  // Copy bytes because pdf.js transfers the buffer to its worker
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const task = pdfjs.getDocument({ data: copy });
  const doc = await task.promise;

  const pageCount = doc.numPages;
  const pages: PdfPageSummary[] = [];
  const maxInspectPages = Math.min(pageCount, 30);

  for (let p = 1; p <= maxInspectPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    let detectedScale: { ratio: number; label: string } | null = null;
    let textSnippet = "";
    try {
      const content = await page.getTextContent();
      const joined = content.items
        .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      textSnippet = joined.slice(0, 140);
      detectedScale = parseScaleRatio(joined);
    } catch {
      // Scanned image-only PDFs may have no text layer
    }
    pages.push({
      pageNumber: p,
      widthPt: Math.round(vp.width * 10) / 10,
      heightPt: Math.round(vp.height * 10) / 10,
      aspect: vp.width > 0 ? Math.round((vp.height / vp.width) * 1000) / 1000 : 1,
      detectedScale,
      textSnippet: textSnippet || undefined,
    });
  }

  const renderToCanvas = async (pageNumber: number, scale: number) => {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale });
    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    await page.render({ canvasContext: ctx, canvas, viewport }).promise;
    return { canvas, ctx, width, height };
  };

  return {
    info: { pageCount, pages },
    async renderThumbnail(pageNumber: number, maxDimPx = 180): Promise<string> {
      const page = await doc.getPage(pageNumber);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(1.5, maxDimPx / Math.max(vp1.width, vp1.height, 1));
      const { canvas } = await renderToCanvas(pageNumber, scale);
      return canvas.toDataURL("image/png");
    },
    async renderPage(pageNumber: number, dpi = DEFAULT_CAPTURE_DPI): Promise<RenderedPdfPage> {
      const clampedDpi = Math.max(72, Math.min(240, dpi));
      const page = await doc.getPage(pageNumber);
      const vp1 = page.getViewport({ scale: 1 });
      let scale = clampedDpi / 72;
      // Cap rendered canvas to 1800px max dimension so Safari memory, flood-fill, and JPEG upload stay fast & < 10 MB
      const maxEdge = Math.max(vp1.width * scale, vp1.height * scale);
      if (maxEdge > PDF_RENDER_MAX_DIM_PX) scale *= PDF_RENDER_MAX_DIM_PX / maxEdge;
      const effectiveDpi = Math.round(scale * 72);

      const { canvas, ctx, width, height } = await renderToCanvas(pageNumber, scale);
      const imageData = ctx.getImageData(0, 0, width, height);
      const raster = rgbaToGrayscale(imageData.data, width, height);
      const encoded = await encodeCanvasForFloorplanUpload(canvas);
      const summary = pages.find((p) => p.pageNumber === pageNumber);

      return {
        pageNumber,
        width,
        height,
        dpi: effectiveDpi,
        scale,
        dataUrl: encoded.dataUrl,
        raster,
        pngBlob: encoded.blob,
        uploadFormat: encoded.format,
        detectedScale: summary?.detectedScale ?? null,
      };
    },
    async destroy(): Promise<void> {
      await task.destroy();
    },
  };
}
