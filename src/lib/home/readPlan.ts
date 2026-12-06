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
import { planFromRaster } from "./rasterPlan";
import type { ImportedFloorplan } from "./types";
import { recognizeFloorplanWithVision, resolveFloorplanVisionConfig } from "./visionPlan";

export const MAX_PLAN_BYTES = 10 * 1024 * 1024;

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
  options?: { includeOutdoor?: boolean },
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
  if (!widthMetres && !targetAreaM2) {
    throw new Error("Enter the actual plan width in metres or approximate floor area for an image floor plan.");
  }
  const effectiveWidth =
    widthMetres ??
    Math.min(24, Math.max(6, Math.round(Math.sqrt((targetAreaM2 ?? 100) * 1.25) * 10) / 10));

  // Engine A: Multimodal Vision LLM + Geometric Orthogonal Snap Stitcher
  let visionPlan: ImportedFloorplan | null = null;
  if (resolveFloorplanVisionConfig()) {
    try {
      visionPlan = await recognizeFloorplanWithVision(bytes, {
        format: detected,
        fallbackWidthMetres: effectiveWidth,
        explicitWidthMetres: widthMetres,
        targetAreaM2,
        includeOutdoor: options?.includeOutdoor,
      });
      if (visionPlan && visionPlan.rooms.length >= 2) {
        return !widthMetres && targetAreaM2 ? scaleImportedPlanToArea(visionPlan, targetAreaM2) : visionPlan;
      }
    } catch {
      // Gracefully degrade to enhanced local CV engine whenever vision fails, times out, or is unsupported.
    }
  }

  // Engine B: Enhanced color/saturation + double-line + Manhattan backbone + directional door-seal CV engine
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
  try {
    const traced = planFromRaster(
      { pixels, rgb, width: info.width, height: info.height },
      effectiveWidth,
      detected,
      { includeOutdoor: options?.includeOutdoor },
    );
    // If VLM returned 1 room and CV also found only 1 low-confidence room, prefer VLM's semantic result
    if (visionPlan && traced.rooms.length <= 1 && traced.recognition?.confidence === "low") {
      return !widthMetres && targetAreaM2 ? scaleImportedPlanToArea(visionPlan, targetAreaM2) : visionPlan;
    }
    return !widthMetres && targetAreaM2 ? scaleImportedPlanToArea(traced, targetAreaM2) : traced;
  } catch (err) {
    if (visionPlan) {
      return !widthMetres && targetAreaM2 ? scaleImportedPlanToArea(visionPlan, targetAreaM2) : visionPlan;
    }
    throw err;
  }
}
