// Item #206: Centralized Whole-House Showcase Manifest (server-side filesystem detection + graceful fallback).
// Checks whether `public/demos/minimax-h3-whole-house-showcase.mp4` is bundled; if so, loads its matching
// poster, 3D input, and exact room chapter timestamps from `public/demos/minimax-h3-whole-house-chapters.json`.
// Otherwise gracefully falls back to `/demos/minimax-h3-living-showcase.mp4` with structured chapter metadata
// so the whole-house MP4 can be dropped in with zero code changes.
import fs from "node:fs";
import path from "node:path";
import { resolvePublicAssetUrl } from "./assetUrl";
import {
  DEFAULT_VIDEO_CHAIN_MODE,
  DEFAULT_VIDEO_FPS,
  DEFAULT_VIDEO_HEIGHT,
  DEFAULT_VIDEO_WIDTH,
  FALLBACK_SHOWCASE_CHAPTERS,
  isVideoChainMode,
  MINIMAX_H3_VIDEO_MODEL,
  SHOWCASE_DEMO_3D_INPUT_URL,
  SHOWCASE_DEMO_POSTER_URL,
  SHOWCASE_DEMO_VIDEO_URL,
  SHOWCASE_VIDEO_DURATION_SEC,
  WHOLE_HOUSE_SHOWCASE_3D_INPUT_URL,
  WHOLE_HOUSE_SHOWCASE_CHAPTERS,
  WHOLE_HOUSE_SHOWCASE_CHAPTERS_PATH,
  WHOLE_HOUSE_SHOWCASE_DURATION_SEC,
  WHOLE_HOUSE_SHOWCASE_POSTER_URL,
  WHOLE_HOUSE_SHOWCASE_VIDEO_URL,
  normalizeUpstreamChapters,
  type VideoChainMode,
  type VideoGenerationMode,
  type VideoGenerationResult,
  type VideoRoomChapter,
} from "./aiVideoRenderTypes";

export type WholeHouseShowcaseManifest = {
  hasWholeHouseAsset: boolean;
  mode: VideoGenerationMode;
  chainMode: VideoChainMode;
  videoUrl: string;
  posterUrl: string;
  input3dUrl: string;
  model: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  chapters: VideoRoomChapter[];
};

const DEFAULT_WHOLE_HOUSE_VERIFIED_CHAPTERS: VideoRoomChapter[] = WHOLE_HOUSE_SHOWCASE_CHAPTERS.map((c) => ({
  ...c,
  nameI18n: c.nameI18n ? { ...c.nameI18n } : undefined,
}));

function publicFileExists(publicRoot: string, relUrl: string): boolean {
  const cleanRel = relUrl.replace(/^\/+/, "");
  const full = path.join(/*turbopackIgnore: true*/ publicRoot, cleanRel);
  try {
    const st = fs.statSync(full);
    return st.isFile() && st.size > 1024;
  } catch {
    return false;
  }
}

export function resolveWholeHouseShowcaseManifest(opts?: {
  publicDir?: string;
  requestedMode?: VideoGenerationMode;
}): WholeHouseShowcaseManifest {
  const publicRoot = opts?.publicDir ?? path.join(process.cwd(), "public");
  const requestedMode = opts?.requestedMode;

  const hasWholeHouseMp4 = publicFileExists(publicRoot, WHOLE_HOUSE_SHOWCASE_VIDEO_URL);

  if (hasWholeHouseMp4 && requestedMode !== "single_room") {
    const posterUrl = publicFileExists(publicRoot, WHOLE_HOUSE_SHOWCASE_POSTER_URL)
      ? WHOLE_HOUSE_SHOWCASE_POSTER_URL
      : SHOWCASE_DEMO_POSTER_URL;
    const input3dUrl = publicFileExists(publicRoot, WHOLE_HOUSE_SHOWCASE_3D_INPUT_URL)
      ? WHOLE_HOUSE_SHOWCASE_3D_INPUT_URL
      : SHOWCASE_DEMO_3D_INPUT_URL;

    let chapters: VideoRoomChapter[] = DEFAULT_WHOLE_HOUSE_VERIFIED_CHAPTERS.map((c) => ({ ...c }));
    let durationSec = WHOLE_HOUSE_SHOWCASE_DURATION_SEC;
    let chainMode: VideoChainMode = DEFAULT_VIDEO_CHAIN_MODE;
    let width = DEFAULT_VIDEO_WIDTH;
    let height = DEFAULT_VIDEO_HEIGHT;
    let fps = DEFAULT_VIDEO_FPS;

    const chaptersPath = path.join(/*turbopackIgnore: true*/ publicRoot, WHOLE_HOUSE_SHOWCASE_CHAPTERS_PATH);
    if (fs.existsSync(chaptersPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(chaptersPath, "utf8")) as {
          chain_mode?: string;
          chainMode?: string;
          chapters?: unknown;
          duration_s?: number;
          durationSec?: number;
          width?: number;
          height?: number;
          fps?: number;
        };
        const rawChain = parsed.chain_mode ?? parsed.chainMode;
        if (isVideoChainMode(rawChain)) chainMode = rawChain;
        const normalized = normalizeUpstreamChapters(parsed.chapters);
        if (normalized && normalized.length > 0) {
          chapters = normalized;
        }
        const parsedDur =
          typeof parsed.duration_s === "number"
            ? parsed.duration_s
            : typeof parsed.durationSec === "number"
              ? parsed.durationSec
              : chapters[chapters.length - 1]?.endSec;
        if (typeof parsedDur === "number" && Number.isFinite(parsedDur) && parsedDur > 0) {
          durationSec = Math.round(parsedDur * 100) / 100;
        }
        if (typeof parsed.width === "number" && parsed.width > 0) width = parsed.width;
        if (typeof parsed.height === "number" && parsed.height > 0) height = parsed.height;
        if (typeof parsed.fps === "number" && parsed.fps > 0) fps = parsed.fps;
      } catch {
        // Keep verified defaults if chapters JSON is malformed
      }
    }

    return {
      hasWholeHouseAsset: true,
      mode: "whole_house",
      chainMode,
      videoUrl: resolvePublicAssetUrl(WHOLE_HOUSE_SHOWCASE_VIDEO_URL),
      posterUrl: resolvePublicAssetUrl(posterUrl),
      input3dUrl: resolvePublicAssetUrl(input3dUrl),
      model: MINIMAX_H3_VIDEO_MODEL,
      width,
      height,
      fps,
      durationSec,
      chapters,
    };
  }

  // Graceful fallback to existing real MiniMax-H3 living-room showcase MP4
  const fallbackChapters: VideoRoomChapter[] = FALLBACK_SHOWCASE_CHAPTERS.map((c) => ({ ...c }));
  return {
    hasWholeHouseAsset: false,
    mode: requestedMode ?? "whole_house",
    chainMode: DEFAULT_VIDEO_CHAIN_MODE,
    videoUrl: resolvePublicAssetUrl(SHOWCASE_DEMO_VIDEO_URL),
    posterUrl: resolvePublicAssetUrl(SHOWCASE_DEMO_POSTER_URL),
    input3dUrl: resolvePublicAssetUrl(SHOWCASE_DEMO_3D_INPUT_URL),
    model: MINIMAX_H3_VIDEO_MODEL,
    width: DEFAULT_VIDEO_WIDTH,
    height: DEFAULT_VIDEO_HEIGHT,
    fps: DEFAULT_VIDEO_FPS,
    durationSec: SHOWCASE_VIDEO_DURATION_SEC,
    chapters: fallbackChapters,
  };
}

export function buildWholeHouseShowcaseResult(opts?: {
  publicDir?: string;
  requestedMode?: VideoGenerationMode;
}): VideoGenerationResult {
  const manifest = resolveWholeHouseShowcaseManifest(opts);
  return {
    mode: manifest.mode,
    chainMode: manifest.chainMode,
    status: "succeeded",
    stage: "done",
    progress: 100,
    cached: true,
    showcase: true,
    isFallbackShowcase: !manifest.hasWholeHouseAsset,
    videoUrl: manifest.videoUrl,
    posterUrl: manifest.posterUrl,
    input3dUrl: manifest.input3dUrl,
    model: manifest.model,
    width: manifest.width,
    height: manifest.height,
    fps: manifest.fps,
    durationSec: manifest.durationSec,
    totalRooms: manifest.chapters.length,
    chapters: manifest.chapters,
  };
}
