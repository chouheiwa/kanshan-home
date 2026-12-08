// Stage 10: Geometry-Constrained AI 10-Second Photoreal Render, Local Mask Inpainting,
// and Raw-Room Virtual Staging types. 100% clean-room native TypeScript.
import type { I18n, Room } from "../types";

export const AI_RENDER_STYLES = [
  "cream_wood",
  "modern_minimal",
  "light_french",
  "japandi",
  "warm_evening",
  "luxury_stone",
] as const;

export type AiRenderStyle = (typeof AI_RENDER_STYLES)[number];

export type AiRenderMode = "cloud_ai" | "studio_preview";

export type AiRenderKind = "fast_render" | "inpaint" | "virtual_staging";

export type StudioGradeParams = {
  /** Multiplicative RGB gain for architectural color balance */
  rgbGain: [number, number, number];
  /** Additive lift in [-30, 30] applied to shadows/midtones */
  rgbLift: [number, number, number];
  /** S-curve contrast strength (1.0 = neutral, 1.15 = architectural crisp) */
  contrast: number;
  /** Saturation multiplier (0.75 = muted japandi, 1.15 = rich evening) */
  saturation: number;
  /** Highlight bloom blend strength (0..0.45) */
  bloomStrength: number;
  /** Subtle corner vignette darkening (0..0.35) */
  vignette: number;
  /** Subtle warm/cool architectural tint overlay hex */
  ambientTintHex: string;
  /** Ambient tint opacity (0..0.22) */
  ambientTintAlpha: number;
};

export type AiRenderStylePreset = {
  id: AiRenderStyle;
  label: I18n;
  blurb: I18n;
  swatch: [string, string, string];
  colorTempK: number;
  promptKeywords: string[];
  lightingCue: string;
  materialCue: string;
  grade: StudioGradeParams;
};

export type AiRenderRequest = {
  kind?: "fast_render" | "inpaint";
  roomId: string;
  style: AiRenderStyle;
  /** Base64 PNG/JPEG/WebP data URL captured from 3D canvas or architectural preview */
  sourceImageDataUrl: string;
  /** Optional Sobel edge/depth guide data URL for geometry-constrained generation */
  guideImageDataUrl?: string;
  /** Optional brush mask PNG data URL (opaque white = region to redraw) */
  maskImageDataUrl?: string;
  /** Optional user instruction for local redraw or styling nuance */
  promptOverride?: string;
  /** Stylization strength 0.2..0.95 (default 0.65) */
  strength?: number;
  /** Force regeneration bypassing persistent cloud render disk cache */
  bypassCache?: boolean;
};

export type VirtualStagingRequest = {
  kind: "virtual_staging";
  roomKind: Room["kind"];
  style: AiRenderStyle;
  /** Base64 PNG/JPEG/WebP data URL of raw/empty room photo */
  rawPhotoDataUrl: string;
  /** Optional room area estimate in m² for matched cost/material summary */
  roomAreaM2?: number;
  /** Optional custom instruction */
  customPrompt?: string;
  /** Optional market code override (defaults to design.market) */
  market?: string;
  /** Force regeneration bypassing persistent cloud render disk cache */
  bypassCache?: boolean;
};

export type VirtualStagingMaterialItem = {
  category: I18n;
  spec: I18n;
  estCny: number;
  estLocal: number;
};

export type VirtualStagingMaterialSummary = {
  roomKind: Room["kind"];
  style: AiRenderStyle;
  areaM2: number;
  currency: string;
  estimatedLowCny: number;
  estimatedHighCny: number;
  estimatedLowLocal: number;
  estimatedHighLocal: number;
  materials: VirtualStagingMaterialItem[];
};

export type AiRenderResult = {
  id: string;
  kind: AiRenderKind;
  mode: AiRenderMode;
  style: AiRenderStyle;
  roomId?: string;
  roomKind?: Room["kind"];
  beforeDataUrl: string;
  afterDataUrl: string;
  /** Optional Aliyun OSS / CDN URL when persistent cloud object storage is configured. */
  cdnUrl?: string;
  guideDataUrl?: string;
  promptUsed: string;
  negativePrompt: string;
  elapsedMs: number;
  createdAt: number;
  providerLabel: string;
  hasMask: boolean;
  cacheHit?: boolean;
  stagingSummary?: VirtualStagingMaterialSummary;
};

export type AiRenderHistoryItem = {
  id: string;
  designId: string;
  kind: AiRenderKind;
  mode: AiRenderMode;
  style: AiRenderStyle;
  roomId?: string;
  roomKind?: Room["kind"];
  promptUsed: string;
  elapsedMs: number;
  createdAt: number;
  providerLabel: string;
  hasMask: boolean;
  cacheHit?: boolean;
  cdnUrl?: string;
};

export type ArchitecturalPromptBundle = {
  prompt: string;
  negativePrompt: string;
  roomId?: string;
  roomNameEn: string;
  roomDimsM: { width: number; depth: number; areaM2: number };
  materialsUsed: string[];
  furnitureCount: number;
  stylePreset: AiRenderStylePreset;
};
