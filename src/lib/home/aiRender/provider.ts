// Stage 10: Server-side AI Render provider adapter (OpenAI-compatible Image Edit/Generate endpoint)
// PLUS instant high-craft deterministic Architectural Studio Grade Enhancer fallback powered by sharp.
// 100% clean-room native TypeScript, zero external binaries, works end-to-end without paid API keys.
import crypto from "node:crypto";
import sharp from "sharp";
import { getStylePreset } from "./prompts";
import type { AiRenderKind, AiRenderMode, AiRenderStyle, StudioGradeParams } from "./types";

const MAX_DIM = 1024;
const CLOUD_TIMEOUT_MS = 18_000;

export type ProviderRenderInput = {
  kind: AiRenderKind;
  style: AiRenderStyle;
  sourceDataUrl: string;
  guideDataUrl?: string;
  maskDataUrl?: string;
  prompt: string;
  negativePrompt: string;
  promptOverride?: string;
  strength?: number;
};

export type ProviderRenderOutput = {
  mode: AiRenderMode;
  afterDataUrl: string;
  providerLabel: string;
  elapsedMs: number;
};

const DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i;

export function decodeImageDataUrl(dataUrl: string, maxBytes = 4_000_000): { mime: string; buffer: Buffer } | null {
  const m = DATA_URL_RE.exec(dataUrl.trim());
  if (!m) return null;
  const raw = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (!raw.length || raw.byteLength > maxBytes) return null;
  return { mime: `image/${m[1].toLowerCase() === "jpg" ? "jpeg" : m[1].toLowerCase()}`, buffer: raw };
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

/** Optional deterministic color-mood shift when user specifies a material/color keyword during local inpainting. */
function inferPromptTint(promptOverride?: string): [number, number, number] | null {
  if (!promptOverride) return null;
  const q = promptOverride.toLowerCase();
  if (/胡桃|walnut|深木|espresso|dark wood/.test(q)) return [1.06, 0.9, 0.74];
  if (/奶油|cream|米白|ivory|beige/.test(q)) return [1.09, 1.04, 0.93];
  if (/蓝|blue|海|navy|slate/.test(q)) return [0.9, 0.98, 1.14];
  if (/绿|green|橄榄|sage|plant|植物/.test(q)) return [0.92, 1.08, 0.92];
  if (/岩板|大理石|marble|stone|灰|grey|gray/.test(q)) return [0.97, 0.99, 1.03];
  if (/暖|金|gold|warm|amber|灯/.test(q)) return [1.14, 1.02, 0.82];
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [245, 240, 232];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Deterministic Architectural Studio Grade Enhancer:
 * - Filmic S-curve contrast + architectural white balance + style RGB LUT
 * - Real Gaussian highlight bloom (screen-blended for realistic window & cove light glow)
 * - Soft architectural vignette + micro-contrast unsharp pass
 * - Optional local-mask feathered compositing (only transforms brushed region!)
 * - Optional raw-room virtual staging surface harmonization
 */
export async function renderStudioPreview(input: ProviderRenderInput): Promise<ProviderRenderOutput> {
  const t0 = Date.now();
  const decoded = decodeImageDataUrl(input.sourceDataUrl);
  if (!decoded) {
    throw new Error("Invalid source image data URL.");
  }

  const preset = getStylePreset(input.style);
  const grade: StudioGradeParams = preset.grade;
  const strength = Math.max(0.25, Math.min(1, input.strength ?? 0.72));

  // Normalize image dimensions cleanly with sharp
  const baseSharp = sharp(decoded.buffer)
    .rotate()
    .resize({ width: MAX_DIM, height: MAX_DIM, fit: "inside", withoutEnlargement: true });

  const { data: rawData, info } = await baseSharp
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const pixelCount = width * height;

  // Build highlight-only buffer for Gaussian bloom pass
  const hiBuf = Buffer.alloc(pixelCount * 4);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    const lum = 0.299 * rawData[o] + 0.587 * rawData[o + 1] + 0.114 * rawData[o + 2];
    if (lum > 185) {
      const f = (lum - 185) / 70;
      hiBuf[o] = clampByte(rawData[o] * f);
      hiBuf[o + 1] = clampByte(rawData[o + 1] * f);
      hiBuf[o + 2] = clampByte(rawData[o + 2] * f);
      hiBuf[o + 3] = 255;
    } else {
      hiBuf[o + 3] = 255;
    }
  }

  const bloomBlur = await sharp(hiBuf, { raw: { width, height, channels: 4 } })
    .blur(Math.max(4, Math.round(Math.min(width, height) * 0.02)))
    .raw()
    .toBuffer();

  // Optional brush mask buffer (feathered with Gaussian blur for natural inpainting seam)
  let maskAlpha: Buffer | null = null;
  if (input.maskDataUrl) {
    const decodedMask = decodeImageDataUrl(input.maskDataUrl, 2_000_000);
    if (decodedMask) {
      maskAlpha = await sharp(decodedMask.buffer)
        .resize(width, height, { fit: "fill" })
        .ensureAlpha()
        .blur(Math.max(2, Math.round(Math.min(width, height) * 0.012)))
        .raw()
        .toBuffer();
    }
  }

  const [tintR, tintG, tintB] = hexToRgb(grade.ambientTintHex);
  const promptTint = inferPromptTint(input.promptOverride);
  const isStaging = input.kind === "virtual_staging";
  const isInpaint = Boolean(maskAlpha);

  const outBuf = Buffer.alloc(pixelCount * 4);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const maxDist = Math.hypot(cx, cy) || 1;

  for (let y = 0; y < height; y++) {
    const ny = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;

      const sr = rawData[o];
      const sg = rawData[o + 1];
      const sb = rawData[o + 2];

      // 1. Filmic S-curve contrast around architectural midpoint (124)
      const contrast = 1 + (grade.contrast - 1) * strength;
      let r = (sr - 124) * contrast + 124;
      let g = (sg - 124) * contrast + 124;
      let b = (sb - 124) * contrast + 124;

      // 2. Style RGB balance + shadow lift
      const rg = 1 + (grade.rgbGain[0] - 1) * strength;
      const gg = 1 + (grade.rgbGain[1] - 1) * strength;
      const bg = 1 + (grade.rgbGain[2] - 1) * strength;
      r = r * rg + grade.rgbLift[0] * strength;
      g = g * gg + grade.rgbLift[1] * strength;
      b = b * bg + grade.rgbLift[2] * strength;

      // 3. Prompt-driven color shift for local inpainting or custom cues
      if (promptTint && (isInpaint || isStaging)) {
        const pMix = isInpaint ? 0.85 : 0.45;
        r *= 1 + (promptTint[0] - 1) * pMix;
        g *= 1 + (promptTint[1] - 1) * pMix;
        b *= 1 + (promptTint[2] - 1) * pMix;
      }

      // 4. Saturation grading
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = 1 + (grade.saturation - 1) * strength;
      r = luma + (r - luma) * sat;
      g = luma + (g - luma) * sat;
      b = luma + (b - luma) * sat;

      // 5. Ambient architectural tint + Virtual Staging warm wall/floor polish
      let tintAlpha = grade.ambientTintAlpha * strength;
      if (isStaging) {
        // Upper 62%: warm plaster brightening; lower 38%: warm oak/stone floor harmonization
        tintAlpha += ny > 0.62 ? 0.11 : 0.06;
        if (ny > 0.62) {
          r += 10 * strength;
          g += 5 * strength;
          b -= 4 * strength;
        } else {
          r += 8 * strength;
          g += 7 * strength;
          b += 4 * strength;
        }
      }
      r = r * (1 - tintAlpha) + tintR * tintAlpha;
      g = g * (1 - tintAlpha) + tintG * tintAlpha;
      b = b * (1 - tintAlpha) + tintB * tintAlpha;

      // 6. Screen-blend Gaussian highlight bloom
      const bloomAmt = grade.bloomStrength * strength;
      const br = bloomBlur[o];
      const bg2 = bloomBlur[o + 1];
      const bb = bloomBlur[o + 2];
      r = 255 - ((255 - clampByte(r)) * (255 - clampByte(br * bloomAmt))) / 255;
      g = 255 - ((255 - clampByte(g)) * (255 - clampByte(bg2 * bloomAmt))) / 255;
      b = 255 - ((255 - clampByte(b)) * (255 - clampByte(bb * bloomAmt))) / 255;

      // 7. Gentle architectural lens vignette
      const dist = Math.hypot(x - cx, y - cy) / maxDist;
      const vig = 1 - grade.vignette * strength * dist * dist;
      r *= vig;
      g *= vig;
      b *= vig;

      // 8. If brush mask is provided, blend restyled pixels ONLY inside masked area (feathered)
      if (maskAlpha) {
        // Mask pixel is active where alpha > 0 and luminance > 16 (white brush strokes)
        const mA = maskAlpha[o + 3] / 255;
        const mLum = (maskAlpha[o] + maskAlpha[o + 1] + maskAlpha[o + 2]) / (3 * 255);
        const wMask = Math.max(0, Math.min(1, mA * mLum));
        // Boost localized transformation contrast inside brushed region so local edit is unmistakable
        const lr = clampByte(r * 1.04 + (promptTint ? 0 : 8));
        const lg = clampByte(g * 1.02 + (promptTint ? 0 : 4));
        const lb = clampByte(b * 0.99);
        outBuf[o] = clampByte(sr * (1 - wMask) + lr * wMask);
        outBuf[o + 1] = clampByte(sg * (1 - wMask) + lg * wMask);
        outBuf[o + 2] = clampByte(sb * (1 - wMask) + lb * wMask);
        outBuf[o + 3] = 255;
      } else {
        outBuf[o] = clampByte(r);
        outBuf[o + 1] = clampByte(g);
        outBuf[o + 2] = clampByte(b);
        outBuf[o + 3] = 255;
      }
    }
  }

  // Final crisp architectural sharpen + PNG encoding
  const pngBuffer = await sharp(outBuf, { raw: { width, height, channels: 4 } })
    .sharpen({ sigma: 0.9, m1: 0.6, m2: 1.4 })
    .png({ compressionLevel: 6 })
    .toBuffer();

  return {
    mode: "studio_preview",
    afterDataUrl: `data:image/png;base64,${pngBuffer.toString("base64")}`,
    providerLabel: "Kanshan Studio Filmic Engine",
    elapsedMs: Math.max(1, Date.now() - t0),
  };
}

/**
 * Optional cloud OpenAI-compatible Image Edit/Generate adapter.
 * Activated ONLY when AI_RENDER_API_KEY is configured in environment variables.
 * Safely falls back to Architectural Studio Preview if the upstream call errors or times out.
 */
export async function renderWithProvider(input: ProviderRenderInput): Promise<ProviderRenderOutput> {
  const apiKey = process.env.AI_RENDER_API_KEY?.trim();
  if (!apiKey) {
    return renderStudioPreview(input);
  }

  const baseUrl = (process.env.AI_RENDER_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.AI_RENDER_MODEL?.trim() || "gpt-image-1";
  const t0 = Date.now();

  try {
    const decoded = decodeImageDataUrl(input.sourceDataUrl);
    if (!decoded) return renderStudioPreview(input);

    const pngSrc = await sharp(decoded.buffer)
      .resize({ width: MAX_DIM, height: MAX_DIM, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();

    const form = new FormData();
    form.append("model", model);
    form.append("prompt", input.prompt.slice(0, 3800));
    form.append("size", "1024x1024");
    form.append("image", new Blob([new Uint8Array(pngSrc)], { type: "image/png" }), "source.png");

    if (input.maskDataUrl) {
      const decodedMask = decodeImageDataUrl(input.maskDataUrl, 2_000_000);
      if (decodedMask) {
        const pngMask = await sharp(decodedMask.buffer).png().toBuffer();
        form.append("mask", new Blob([new Uint8Array(pngMask)], { type: "image/png" }), "mask.png");
      }
    }

    const res = await fetch(`${baseUrl}/images/edits`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(CLOUD_TIMEOUT_MS),
    });

    if (!res.ok) {
      return renderStudioPreview(input);
    }

    const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const first = json.data?.[0];
    if (first?.b64_json) {
      return {
        mode: "cloud_ai",
        afterDataUrl: `data:image/png;base64,${first.b64_json}`,
        providerLabel: `Cloud AI (${model})`,
        elapsedMs: Math.max(1, Date.now() - t0),
      };
    }

    return renderStudioPreview(input);
  } catch {
    return renderStudioPreview(input);
  }
}

export function newAiRenderId(): string {
  return `air_${crypto.randomBytes(6).toString("hex")}`;
}

/**
 * Pure server-side architectural room perspective synthesizer via sharp SVG rasterization.
 * Powers instant server-only renders (/api/designs/[id]/renders) with zero external render engine binaries.
 */
export async function synthesizeRoomBasePng(opts: {
  wallColor?: string;
  floorHex?: string;
  width?: number;
  height?: number;
}): Promise<string> {
  const w = Math.min(1280, Math.max(320, opts.width ?? 960));
  const h = Math.min(800, Math.max(200, opts.height ?? 600));
  const wall = /^#[0-9a-fA-F]{6}$/.test(opts.wallColor ?? "") ? opts.wallColor! : "#F4F1EA";
  const floor = /^#[0-9a-fA-F]{6}$/.test(opts.floorHex ?? "") ? opts.floorHex! : "#C9A679";
  const bl = Math.round(w * 0.18);
  const br = Math.round(w * 0.82);
  const bt = Math.round(h * 0.18);
  const bb = Math.round(h * 0.68);
  const wx = Math.round(bl + (br - bl) * 0.52);
  const wy = Math.round(bt + (bb - bt) * 0.12);
  const ww = Math.round((br - bl) * 0.36);
  const wh = Math.round((bb - bt) * 0.64);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="#F5F7FA"/>
    <polygon points="0,0 ${bl},${bt} ${bl},${bb} 0,${h}" fill="${wall}" opacity="0.9"/>
    <polygon points="${w},0 ${br},${bt} ${br},${bb} ${w},${h}" fill="${wall}" opacity="0.86"/>
    <rect x="${bl}" y="${bt}" width="${br - bl}" height="${bb - bt}" fill="${wall}"/>
    <polygon points="${bl},${bb} ${br},${bb} ${w},${h} 0,${h}" fill="${floor}"/>
    <rect x="${wx}" y="${wy}" width="${ww}" height="${wh}" fill="#D6E8FA" stroke="#334155" stroke-width="3"/>
    <line x1="${wx + Math.round(ww / 2)}" y1="${wy}" x2="${wx + Math.round(ww / 2)}" y2="${wy + wh}" stroke="#334155" stroke-width="2"/>
    <rect x="${bl + 42}" y="${bb - 74}" width="180" height="74" rx="6" fill="#CBD5E1" stroke="#475569" stroke-width="1.5"/>
    <rect x="${bl + 240}" y="${bb + 12}" width="108" height="38" rx="4" fill="#B08968" stroke="#475569" stroke-width="1.5"/>
    <rect x="${bl}" y="${bt}" width="${br - bl}" height="${bb - bt}" fill="none" stroke="#94A3B8" stroke-width="1.5"/>
  </svg>`;

  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  return `data:image/png;base64,${buf.toString("base64")}`;
}
