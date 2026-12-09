import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { parseDxf } from "./cad";
import {
  detectRasterFormatFromBytes,
  isRasterPlanFormat,
  normalizePlanFormatParam,
} from "./imageFormats";
import { isOutdoorRoom, polygonArea, validateImportedPlan } from "./importPlan";
import { analyzeRasterStructure, planFromRaster } from "./rasterPlan";
import type { ImportedFloorplan } from "./types";
import {
  fuseCvGeometryWithVlmLabels,
  recognizeFloorplanWithVision,
  resolveFloorplanVisionConfig,
  scoreRecognizedFloorplan,
} from "./visionPlan";

export const MAX_PLAN_BYTES = 10 * 1024 * 1024;

// Same-image deterministic recognition cache (keyed by image SHA-256 + scaling/engine options)
const PLAN_CACHE_MAX = 64;
const PLAN_CACHE_TTL_MS = 30 * 60 * 1000;
const planRecognitionCache = new Map<string, { plan: ImportedFloorplan; expiresAt: number }>();

export function clearPlanRecognitionCache(): void {
  planRecognitionCache.clear();
}

function getCachedPlan(key: string): ImportedFloorplan | null {
  const hit = planRecognitionCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    planRecognitionCache.delete(key);
    return null;
  }
  // Refresh LRU order
  planRecognitionCache.delete(key);
  planRecognitionCache.set(key, hit);
  return structuredClone(hit.plan);
}

function setCachedPlan(key: string, plan: ImportedFloorplan): void {
  const rec = plan.recognition;
  // Cache high-confidence plans (or connected medium-confidence plans) so repeated uploads stay 100% consistent
  if (!rec || rec.confidence === "low" || (rec.connectedComponents ?? 1) > 1) return;
  if (planRecognitionCache.size >= PLAN_CACHE_MAX) {
    const oldest = planRecognitionCache.keys().next().value;
    if (oldest) planRecognitionCache.delete(oldest);
  }
  planRecognitionCache.set(key, {
    plan: structuredClone(plan),
    expiresAt: Date.now() + PLAN_CACHE_TTL_MS,
  });
}

export type ReadUploadedPlanOptions = {
  includeOutdoor?: boolean;
  /** Non-authoritative auto-estimated width used ONLY as fallback when neither explicit width nor printed/target area is available */
  estimatedWidthMetres?: number;
  /** Bypass same-image deterministic cache (used by "重新识别" button) */
  forceRefresh?: boolean;
  /** Force specific recognition engine ("auto" = Vision + CV arbitration, "cv" = deterministic local CV only) */
  engine?: "auto" | "cv" | "vision";
  /** Optional observability hook invoked with cacheHit status */
  onDiagnostic?: (info: { cacheHit: boolean }) => void;
};

function logFallbackEvent(data: Record<string, unknown>): void {
  try {
    console.info(`[floorplan.fallback] ${JSON.stringify(data)}`);
  } catch {
    // Never let diagnostics disrupt recognition flow
  }
}

export function scaleImportedPlanToArea(plan: ImportedFloorplan, targetAreaM2: number): ImportedFloorplan {
  if (!Number.isFinite(targetAreaM2) || targetAreaM2 < 10 || targetAreaM2 > 1500) return plan;
  const totalArea = plan.rooms.reduce((sum, r) => sum + r.area, 0);
  const indoorArea = plan.rooms
    .filter((r) => !isOutdoorRoom({ kind: r.kind, label: r.importLabel ?? r.name["zh-Hans"] }))
    .reduce((sum, r) => sum + r.area, 0);
  // Outdoor sunken courtyards / rooftop terraces are excluded from residential floor area (建筑面积/套内面积)
  const rawArea = indoorArea > 0.5 && indoorArea >= totalArea * 0.25 ? indoorArea : totalArea;
  if (!Number.isFinite(rawArea) || rawArea <= 0.1) return plan;
  const k = Math.max(0.15, Math.min(6, Math.sqrt(targetAreaM2 / rawArea)));
  if (Math.abs(k - 1) < 0.002) return plan;
  const scalePt = (p: { x: number; z: number }) => ({ x: p.x * k, z: p.z * k });
  const scaledRecognition = plan.recognition
    ? {
        ...plan.recognition,
        ...(plan.recognition.excludedOutdoor?.length
          ? {
              excludedOutdoor: plan.recognition.excludedOutdoor.map((z) => {
                const scaledPoly = z.room.polygon.map(scalePt);
                const scaledArea = Math.round(polygonArea(scaledPoly) * 10) / 10;
                return {
                  ...z,
                  area: scaledArea,
                  room: {
                    ...z.room,
                    area: scaledArea,
                    polygon: scaledPoly,
                  },
                };
              }),
            }
          : {}),
        ...(plan.recognition.excludedOutdoorDoors?.length
          ? {
              excludedOutdoorDoors: plan.recognition.excludedOutdoorDoors.map(scalePt),
            }
          : {}),
      }
    : undefined;
  return validateImportedPlan({
    format: plan.format,
    rooms: plan.rooms.map((r) => ({
      kind: r.kind,
      label: r.importLabel ?? "",
      polygon: r.polygon.map(scalePt),
    })),
    doors: plan.doors.map((d) => scalePt(d)),
    wallClues: (plan.wallClues ?? []).map((w) => ({
      a: scalePt(w.a),
      b: scalePt(w.b),
      reason: w.reason,
    })),
    ...(plan.scaleProvenance ? { scaleProvenance: plan.scaleProvenance } : {}),
    ...(scaledRecognition ? { recognition: scaledRecognition } : {}),
  });
}

function rgbToLuminance(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const count = width * height;
  const pixels = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 3;
    pixels[i] = Math.round(0.299 * rgb[o] + 0.587 * rgb[o + 1] + 0.114 * rgb[o + 2]);
  }
  return pixels;
}

export async function readUploadedPlan(
  bytes: Buffer,
  rawFormat: string,
  widthMetres?: number,
  targetAreaM2?: number,
  options?: ReadUploadedPlanOptions,
): Promise<ImportedFloorplan> {
  if (!bytes.length || bytes.length > MAX_PLAN_BYTES) throw new Error("Upload a file under 10 MB.");
  const format = normalizePlanFormatParam(rawFormat);
  if (!format) throw new Error("Upload a JPG, JPEG, PNG, WebP, ASCII DXF, or DWG file.");
  if (format === "dxf") {
    const parsed = parseDxf(bytes.toString("utf8"), widthMetres);
    const withMeta: ImportedFloorplan = {
      ...parsed,
      recognition: parsed.recognition ?? { engine: "cad", confidence: "high" },
    };
    return !widthMetres && targetAreaM2 ? scaleImportedPlanToArea(withMeta, targetAreaM2) : withMeta;
  }
  if (format === "dwg") {
    if (!/^AC10\d{2}$/.test(bytes.subarray(0, 6).toString("ascii"))) throw new Error("Invalid DWG file.");
    const dir = await mkdtemp(path.join(tmpdir(), "kanshan-dwg-"));
    try {
      const input = path.join(dir, "input.dwg"), output = path.join(dir, "plan.dxf");
      await writeFile(input, bytes);
      try {
        await promisify(execFile)(process.env.DWG2DXF_BIN || "dwg2dxf", ["-o", output, input], { cwd: dir, timeout: 20_000, maxBuffer: 128 * 1024, env: { PATH: process.env.PATH ?? "", NODE_ENV: process.env.NODE_ENV } });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new Error("DWG conversion is unavailable on this server. Export an ASCII DXF, JPG, or PNG.");
        throw new Error("DWG conversion failed. Export a 2D ASCII DXF from your CAD editor.");
      }
      if ((await stat(output)).size > 12 * 1024 * 1024) throw new Error("Converted CAD drawing is too large.");
      const parsed = parseDxf(await readFile(output, "utf8"), widthMetres, "dwg");
      const withMeta: ImportedFloorplan = {
        ...parsed,
        recognition: parsed.recognition ?? { engine: "cad", confidence: "high" },
      };
      return !widthMetres && targetAreaM2 ? scaleImportedPlanToArea(withMeta, targetAreaM2) : withMeta;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  if (!isRasterPlanFormat(format)) throw new Error("Upload a JPG, JPEG, PNG, WebP, ASCII DXF, or DWG file.");
  const detected = detectRasterFormatFromBytes(bytes);
  if (!detected) throw new Error("Upload a valid JPG, JPEG, PNG, WebP, ASCII DXF, or DWG file.");
  const estimatedWidth = options?.estimatedWidthMetres;
  if (!widthMetres && !targetAreaM2 && !estimatedWidth) {
    throw new Error("Enter the actual plan width in metres or approximate floor area for an image floor plan.");
  }
  const effectiveWidth =
    widthMetres ??
    estimatedWidth ??
    Math.min(24, Math.max(6, Math.round(Math.sqrt((targetAreaM2 ?? 100) * 1.25) * 10) / 10));

  const requestedEngine = options?.engine ?? "auto";
  const visionCfg = requestedEngine === "cv" ? null : resolveFloorplanVisionConfig();
  const imgHash = crypto.createHash("sha256").update(bytes).digest("hex");
  const cacheKey = [
    imgHash,
    requestedEngine,
    visionCfg ? `${visionCfg.baseUrl}|${visionCfg.model}` : "cv_only",
    options?.includeOutdoor ? "1" : "0",
    widthMetres ?? "",
    targetAreaM2 ?? "",
    estimatedWidth ?? "",
  ].join("|");

  if (!options?.forceRefresh && requestedEngine !== "cv") {
    const cached = getCachedPlan(cacheKey);
    if (cached) {
      options?.onDiagnostic?.({ cacheHit: true });
      return cached;
    }
  }
  options?.onDiagnostic?.({ cacheHit: false });

  // Decode raster once up front so both deterministic CV backbone & Vision pre-crop/snapping share identical pixel space.
  // .rotate() normalizes EXIF Orientation on phone-captured JPEGs before resizing/tracing.
  const image = sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().flatten({ background: "#ffffff" });
  const { data: rgbBuf, info } = await image
    .resize(840, 840, { fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rgb = new Uint8Array(rgbBuf.buffer, rgbBuf.byteOffset, rgbBuf.byteLength);
  const pixels = rgbToLuminance(rgb, info.width, info.height);
  const cvStructure = analyzeRasterStructure({ pixels, rgb, width: info.width, height: info.height });

  const finalize = (plan: ImportedFloorplan): ImportedFloorplan => {
    const scaled = !widthMetres && targetAreaM2 ? scaleImportedPlanToArea(plan, targetAreaM2) : plan;
    if (requestedEngine !== "cv") {
      setCachedPlan(cacheKey, scaled);
    }
    return scaled;
  };

  // Engine A: Multimodal Vision LLM + Reliability-Gated CV Pre-Crop + Manhattan Wall Peak Snap + 1x Self-Check Retry
  let visionPlan: ImportedFloorplan | null = null;
  let visionErrReason: string | null = null;
  const visionStartMs = Date.now();
  if (visionCfg) {
    try {
      visionPlan = await recognizeFloorplanWithVision(bytes, {
        format: detected,
        fallbackWidthMetres: effectiveWidth,
        explicitWidthMetres: widthMetres,
        targetAreaM2,
        includeOutdoor: options?.includeOutdoor,
        cvStructure,
      });
      if (!visionPlan) {
        visionErrReason = "vision_returned_null";
        logFallbackEvent({
          event: "vision_null",
          model: visionCfg.model,
          elapsedMs: Date.now() - visionStartMs,
          cvCropReliable: Boolean(cvStructure.cvCropReliable),
          cvEnclosedRooms: cvStructure.enclosedRoomCount ?? 0,
          cvBboxFill: cvStructure.bboxFillRatio ?? 0,
        });
      } else {
        const vComps = visionPlan.recognition?.connectedComponents ?? 1;
        const vConf = visionPlan.recognition?.confidence;
        // Fast-accept when VLM produced >= 2 connected rooms without severe topology degradation
        if (visionPlan.rooms.length >= 2 && vComps === 1 && vConf !== "low") {
          return finalize(visionPlan);
        }
      }
    } catch (err) {
      visionErrReason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      logFallbackEvent({
        event: "vision_error",
        model: visionCfg.model,
        elapsedMs: Date.now() - visionStartMs,
        error: visionErrReason.slice(0, 240),
        cvCropReliable: Boolean(cvStructure.cvCropReliable),
      });
    }
  }

  // Engine B: Enhanced deterministic local CV engine (used when Vision is disabled, forced CV, failed, or degraded)
  try {
    const traced = planFromRaster(
      { pixels, rgb, width: info.width, height: info.height },
      effectiveWidth,
      detected,
      { includeOutdoor: options?.includeOutdoor },
    );

    if (visionPlan && requestedEngine !== "cv") {
      const cvConnected = (traced.recognition?.connectedComponents ?? 1) === 1;
      const cvFill = traced.recognition?.bboxFillRatio ?? 0;
      const vDisconnected = (visionPlan.recognition?.connectedComponents ?? 1) > 1;
      const vTooFewRooms = visionPlan.rooms.length < 2;
      const vScore = scoreRecognizedFloorplan(visionPlan);
      const cvScore = scoreRecognizedFloorplan(traced);

      // Only attempt CV-VLM hybrid geometry takeover when VLM has real topological breakage (floating islands
      // or < 2 rooms) AND local CV extracted a genuinely complete, connected footprint (>= 65% of VLM rooms,
      // >= 55% bbox fill) whose fused quality score strictly beats the VLM plan.
      const cvMinRooms = Math.max(2, Math.ceil(visionPlan.rooms.length * 0.65));
      if ((vDisconnected || vTooFewRooms) && cvConnected && traced.rooms.length >= cvMinRooms && cvFill >= 0.55) {
        const hybrid = fuseCvGeometryWithVlmLabels(traced, visionPlan);
        const hybridScore = scoreRecognizedFloorplan(hybrid);
        if (hybridScore > vScore) {
          logFallbackEvent({
            event: "arbitration_hybrid",
            vlmRooms: visionPlan.rooms.length,
            vlmConf: visionPlan.recognition?.confidence ?? null,
            vlmComps: visionPlan.recognition?.connectedComponents ?? 1,
            vlmScore: vScore,
            cvRooms: traced.rooms.length,
            cvFill,
            cvScore,
            hybridScore,
          });
          // Scale hybrid to detectedAreaM2 if no explicit width or target area was supplied by user
          const hybridTargetArea =
            !widthMetres && !targetAreaM2 && hybrid.recognition?.detectedAreaM2
              ? Math.round(hybrid.recognition.detectedAreaM2 * 0.85 * 10) / 10
              : targetAreaM2;
          const scaledHybrid = !widthMetres && hybridTargetArea ? scaleImportedPlanToArea(hybrid, hybridTargetArea) : hybrid;
          setCachedPlan(cacheKey, scaledHybrid);
          return scaledHybrid;
        }
      }

      // Never overwrite a multi-room VLM plan with an incomplete CV fragment (e.g. 2 top rooms vs 6 VLM rooms)
      if (
        (traced.rooms.length <= 1 && traced.recognition?.confidence === "low") ||
        (visionPlan.rooms.length >= 2 && (traced.rooms.length < cvMinRooms || cvFill < 0.45))
      ) {
        logFallbackEvent({
          event: "arbitration_keep_vlm",
          reason: "cv_incomplete",
          vlmRooms: visionPlan.rooms.length,
          vlmScore: vScore,
          cvRooms: traced.rooms.length,
          cvFill,
          cvScore,
        });
        return finalize(visionPlan);
      }

      // Otherwise arbitrate strictly by topological quality score
      if (vScore >= cvScore) {
        logFallbackEvent({
          event: "arbitration_keep_vlm",
          reason: "higher_score",
          vlmRooms: visionPlan.rooms.length,
          vlmScore: vScore,
          cvRooms: traced.rooms.length,
          cvFill,
          cvScore,
        });
        return finalize(visionPlan);
      }

      logFallbackEvent({
        event: "arbitration_prefer_cv",
        vlmRooms: visionPlan.rooms.length,
        vlmScore: vScore,
        cvRooms: traced.rooms.length,
        cvFill,
        cvScore,
      });
    } else if (visionCfg && requestedEngine !== "cv") {
      logFallbackEvent({
        event: "cv_fallback",
        reason: visionErrReason ?? "vision_unavailable",
        cvRooms: traced.rooms.length,
        cvConf: traced.recognition?.confidence ?? null,
        cvComps: traced.recognition?.connectedComponents ?? 1,
        cvFill: traced.recognition?.bboxFillRatio ?? 0,
      });
    }

    return finalize(traced);
  } catch (err) {
    if (visionPlan) {
      logFallbackEvent({
        event: "cv_error_keep_vlm",
        error: (err instanceof Error ? err.message : String(err)).slice(0, 240),
        vlmRooms: visionPlan.rooms.length,
      });
      return finalize(visionPlan);
    }
    throw err;
  }
}
