// Scale calibration, dimension-check verification, and measurement provenance.
// Clean-room pure TypeScript inspired by HexNinja555/opentakeoff (Apache-2.0).

import type { Pt } from "../types";

export type PxPoint = { x: number; y: number };
export type ScaleUnit = "m" | "cm" | "mm" | "ft" | "in";
export type CalibrationMethod = "two_point" | "page_width" | "ratio_label" | "cad_units";

export type ScaleCalibration = {
  metresPerPixel: number;
  pixelsPerMetre: number;
  method: CalibrationMethod;
  referencePoints?: [PxPoint, PxPoint];
  referenceMetres?: number;
  labelText?: string;
  dpi?: number;
  pageNumber?: number;
  createdAt: number;
};

export type DimensionCheckStatus = "pass" | "warn" | "fail";

export type DimensionCheck = {
  pointA: PxPoint;
  pointB: PxPoint;
  expectedMetres: number;
  measuredMetres: number;
  errorMetres: number;
  errorPct: number;
  status: DimensionCheckStatus;
  checkedAt: number;
};

export type ScaleProvenance = {
  calibration: ScaleCalibration;
  checks: DimensionCheck[];
  sourceFormat: "pdf" | "png" | "jpg" | "webp" | "dxf" | "dwg";
  sourceName?: string;
  pageNumber?: number;
  verified: boolean;
};

const UNIT_TO_METRES: Record<ScaleUnit, number> = {
  m: 1,
  cm: 0.01,
  mm: 0.001,
  ft: 0.3048,
  in: 0.0254,
};

export const DEFAULT_CHECK_PASS_PCT = 2.0;
export const DEFAULT_CHECK_WARN_PCT = 5.0;

const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000;
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function toMetres(value: number, unit: ScaleUnit): number {
  if (!Number.isFinite(value)) throw new Error("Dimension value must be finite.");
  return value * UNIT_TO_METRES[unit];
}

export function fromMetres(metres: number, unit: ScaleUnit): number {
  if (!Number.isFinite(metres)) throw new Error("Metre value must be finite.");
  return metres / UNIT_TO_METRES[unit];
}

export function pxDistance(a: PxPoint, b: PxPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Parse architectural scale labels from PDF text or user input.
 * Supports metric ratios ("1:100", "SCALE 1 : 50", "1/100") and imperial ("1/4\" = 1'-0\"", "1/8\" = 1'").
 */
export function parseScaleRatio(text: string): { ratio: number; label: string } | null {
  const clean = text.trim();
  if (!clean) return null;

  // Metric architectural ratios: 1:20, 1:50, 1:75, 1:100, 1:150, 1:200, 1:250, 1:500
  const metric = clean.match(/\b1\s*[:：]\s*(\d{2,4}(?:\.\d+)?)\b/);
  if (metric) {
    const ratio = Number(metric[1]);
    if (Number.isFinite(ratio) && ratio >= 5 && ratio <= 2000) {
      return { ratio, label: `1:${ratio}` };
    }
  }

  // Imperial fractional inch to foot: 1/4" = 1'-0" -> 1 ft = 12 in => ratio = 12 / (1/4) = 48
  const imperialFrac = clean.match(/\b(\d+)\s*\/\s*(\d+)\s*(?:"|″|in\.?)\s*=\s*1\s*(?:'|′|ft\.?)/i);
  if (imperialFrac) {
    const num = Number(imperialFrac[1]);
    const den = Number(imperialFrac[2]);
    if (num > 0 && den > 0) {
      const ratio = round4((12 * den) / num);
      if (ratio >= 4 && ratio <= 1000) {
        return { ratio, label: `${num}/${den}" = 1'-0"` };
      }
    }
  }

  // Imperial whole/decimal inch to foot: 1" = 10' -> ratio = 120
  const imperialDec = clean.match(/\b(\d+(?:\.\d+)?)\s*(?:"|″|in\.?)\s*=\s*(\d+(?:\.\d+)?)\s*(?:'|′|ft\.?)/i);
  if (imperialDec) {
    const inches = Number(imperialDec[1]);
    const feet = Number(imperialDec[2]);
    if (inches > 0 && feet > 0) {
      const ratio = round4((feet * 12) / inches);
      if (ratio >= 4 && ratio <= 2000) {
        return { ratio, label: `${inches}" = ${feet}'` };
      }
    }
  }

  return null;
}

/**
 * Calibrate scale from two user-picked points and their known real-world distance in metres.
 */
export function calibrateFromTwoPoints(
  a: PxPoint,
  b: PxPoint,
  knownMetres: number,
  opts?: { pageNumber?: number; dpi?: number; now?: number },
): ScaleCalibration {
  const distPx = pxDistance(a, b);
  if (!Number.isFinite(distPx) || distPx < 4) {
    throw new Error("Pick two distinct points at least 4 pixels apart to calibrate scale.");
  }
  if (!Number.isFinite(knownMetres) || knownMetres < 0.05 || knownMetres > 120) {
    throw new Error("Known reference dimension must be between 0.05 m and 120 m.");
  }
  const metresPerPixel = knownMetres / distPx;
  return {
    metresPerPixel: round6(metresPerPixel),
    pixelsPerMetre: round4(distPx / knownMetres),
    method: "two_point",
    referencePoints: [{ x: round3(a.x), y: round3(a.y) }, { x: round3(b.x), y: round3(b.y) }],
    referenceMetres: round4(knownMetres),
    dpi: opts?.dpi,
    pageNumber: opts?.pageNumber,
    createdAt: opts?.now ?? Date.now(),
  };
}

/**
 * Calibrate scale from total raster span in pixels and real-world width in metres.
 */
export function calibrateFromPageWidth(
  pixelWidth: number,
  realWidthMetres: number,
  opts?: { pageNumber?: number; dpi?: number; now?: number },
): ScaleCalibration {
  if (!Number.isFinite(pixelWidth) || pixelWidth < 8) {
    throw new Error("Raster pixel width must be at least 8 pixels.");
  }
  if (!Number.isFinite(realWidthMetres) || realWidthMetres < 1 || realWidthMetres > 120) {
    throw new Error("Plan width must be between 1 m and 120 m.");
  }
  const metresPerPixel = realWidthMetres / pixelWidth;
  return {
    metresPerPixel: round6(metresPerPixel),
    pixelsPerMetre: round4(pixelWidth / realWidthMetres),
    method: "page_width",
    referenceMetres: round4(realWidthMetres),
    dpi: opts?.dpi,
    pageNumber: opts?.pageNumber,
    createdAt: opts?.now ?? Date.now(),
  };
}

/**
 * Calibrate scale from a printed architectural scale ratio (e.g. 100 for 1:100) and render DPI.
 * At `dpi` pixels per inch, 1 pixel on paper = 0.0254 / dpi metres, so in world space:
 * metresPerPixel = (0.0254 / dpi) * ratio.
 */
export function calibrateFromRatio(
  ratio: number,
  dpi: number,
  opts?: { labelText?: string; pageNumber?: number; now?: number },
): ScaleCalibration {
  if (!Number.isFinite(ratio) || ratio < 5 || ratio > 2000) {
    throw new Error("Scale ratio must be between 1:5 and 1:2000.");
  }
  if (!Number.isFinite(dpi) || dpi < 24 || dpi > 1200) {
    throw new Error("DPI must be between 24 and 1200.");
  }
  const metresPerPixel = (0.0254 / dpi) * ratio;
  return {
    metresPerPixel: round6(metresPerPixel),
    pixelsPerMetre: round4(1 / metresPerPixel),
    method: "ratio_label",
    labelText: opts?.labelText ?? `1:${ratio}`,
    dpi,
    pageNumber: opts?.pageNumber,
    createdAt: opts?.now ?? Date.now(),
  };
}

export function measureDistanceMetres(a: PxPoint, b: PxPoint, calibration: ScaleCalibration): number {
  return pxDistance(a, b) * calibration.metresPerPixel;
}

/**
 * Verify an existing calibration against a second known dimension ("Check a dimension").
 * Returns absolute/percentage error and pass/warn/fail classification to catch 2x scale errors.
 */
export function verifyDimensionCheck(
  a: PxPoint,
  b: PxPoint,
  expectedMetres: number,
  calibration: ScaleCalibration,
  opts?: { passPct?: number; warnPct?: number; now?: number },
): DimensionCheck {
  if (!Number.isFinite(expectedMetres) || expectedMetres < 0.05 || expectedMetres > 120) {
    throw new Error("Expected dimension must be between 0.05 m and 120 m.");
  }
  const measured = measureDistanceMetres(a, b, calibration);
  const errorMetres = measured - expectedMetres;
  const errorPct = (Math.abs(errorMetres) / expectedMetres) * 100;
  const passPct = opts?.passPct ?? DEFAULT_CHECK_PASS_PCT;
  const warnPct = opts?.warnPct ?? DEFAULT_CHECK_WARN_PCT;
  const status: DimensionCheckStatus = errorPct <= passPct ? "pass" : errorPct <= warnPct ? "warn" : "fail";
  return {
    pointA: { x: round3(a.x), y: round3(a.y) },
    pointB: { x: round3(b.x), y: round3(b.y) },
    expectedMetres: round4(expectedMetres),
    measuredMetres: round4(measured),
    errorMetres: round4(errorMetres),
    errorPct: Math.round(errorPct * 100) / 100,
    status,
    checkedAt: opts?.now ?? Date.now(),
  };
}

export function createProvenance(
  calibration: ScaleCalibration,
  sourceFormat: ScaleProvenance["sourceFormat"],
  opts?: { sourceName?: string; pageNumber?: number },
): ScaleProvenance {
  return {
    calibration,
    checks: [],
    sourceFormat,
    sourceName: opts?.sourceName?.slice(0, 120),
    pageNumber: opts?.pageNumber ?? calibration.pageNumber,
    verified: false,
  };
}

export function appendDimensionCheck(provenance: ScaleProvenance, check: DimensionCheck): ScaleProvenance {
  const checks = [...provenance.checks.slice(-9), check];
  return {
    ...provenance,
    checks,
    verified: check.status === "pass",
  };
}

export function pixelToWorld(p: PxPoint, origin: PxPoint, calibration: ScaleCalibration): Pt {
  return {
    x: round3((p.x - origin.x) * calibration.metresPerPixel),
    z: round3((p.y - origin.y) * calibration.metresPerPixel),
  };
}

export function worldToPixel(p: Pt, origin: PxPoint, calibration: ScaleCalibration): PxPoint {
  return {
    x: round3(origin.x + p.x * calibration.pixelsPerMetre),
    y: round3(origin.y + p.z * calibration.pixelsPerMetre),
  };
}

/**
 * Validate and sanitize an untrusted ScaleProvenance object (e.g. coming from an API payload).
 */
export function sanitizeScaleProvenance(raw: unknown): ScaleProvenance | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const calRaw = obj.calibration;
  if (!calRaw || typeof calRaw !== "object" || Array.isArray(calRaw)) return undefined;
  const cal = calRaw as Record<string, unknown>;
  const mpp = Number(cal.metresPerPixel);
  if (!Number.isFinite(mpp) || mpp <= 0 || mpp > 1) return undefined;
  const methods: CalibrationMethod[] = ["two_point", "page_width", "ratio_label", "cad_units"];
  const method = methods.includes(cal.method as CalibrationMethod) ? (cal.method as CalibrationMethod) : "two_point";
  const formats: ScaleProvenance["sourceFormat"][] = ["pdf", "png", "jpg", "webp", "dxf", "dwg"];
  const rawFormat = typeof obj.sourceFormat === "string" ? obj.sourceFormat.toLowerCase() : "";
  const normalizedFormat = rawFormat === "jpeg" || rawFormat === "jfif" ? "jpg" : rawFormat;
  const sourceFormat = formats.includes(normalizedFormat as ScaleProvenance["sourceFormat"])
    ? (normalizedFormat as ScaleProvenance["sourceFormat"])
    : "pdf";

  const calibration: ScaleCalibration = {
    metresPerPixel: round6(mpp),
    pixelsPerMetre: round4(1 / mpp),
    method,
    referenceMetres: typeof cal.referenceMetres === "number" && Number.isFinite(cal.referenceMetres) ? round4(cal.referenceMetres) : undefined,
    labelText: typeof cal.labelText === "string" ? cal.labelText.slice(0, 40) : undefined,
    dpi: typeof cal.dpi === "number" && Number.isFinite(cal.dpi) ? Math.round(cal.dpi) : undefined,
    pageNumber: typeof cal.pageNumber === "number" && Number.isInteger(cal.pageNumber) && cal.pageNumber > 0 ? cal.pageNumber : undefined,
    createdAt: typeof cal.createdAt === "number" && Number.isFinite(cal.createdAt) ? cal.createdAt : Date.now(),
  };

  const checks: DimensionCheck[] = Array.isArray(obj.checks)
    ? obj.checks.slice(0, 10).flatMap((entry): DimensionCheck[] => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
        const c = entry as Record<string, unknown>;
        const exp = Number(c.expectedMetres);
        const meas = Number(c.measuredMetres);
        const pct = Number(c.errorPct);
        if (!Number.isFinite(exp) || !Number.isFinite(meas) || !Number.isFinite(pct)) return [];
        const pa = c.pointA as Record<string, unknown> | undefined;
        const pb = c.pointB as Record<string, unknown> | undefined;
        if (!pa || !pb || typeof pa.x !== "number" || typeof pa.y !== "number" || typeof pb.x !== "number" || typeof pb.y !== "number") {
          return [];
        }
        const status: DimensionCheckStatus = c.status === "pass" || c.status === "warn" || c.status === "fail" ? c.status : "fail";
        return [{
          pointA: { x: round3(pa.x), y: round3(pa.y) },
          pointB: { x: round3(pb.x), y: round3(pb.y) },
          expectedMetres: round4(exp),
          measuredMetres: round4(meas),
          errorMetres: round4(meas - exp),
          errorPct: Math.round(Math.abs(pct) * 100) / 100,
          status,
          checkedAt: typeof c.checkedAt === "number" && Number.isFinite(c.checkedAt) ? c.checkedAt : Date.now(),
        }];
      })
    : [];

  return {
    calibration,
    checks,
    sourceFormat,
    sourceName: typeof obj.sourceName === "string" ? obj.sourceName.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 120) : undefined,
    pageNumber: typeof obj.pageNumber === "number" && Number.isInteger(obj.pageNumber) && obj.pageNumber > 0 ? obj.pageNumber : calibration.pageNumber,
    verified: Boolean(obj.verified) && checks.some((c) => c.status === "pass"),
  };
}
