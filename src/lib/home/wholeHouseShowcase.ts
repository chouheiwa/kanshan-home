// Item #206: Centralized Whole-House Showcase Manifest (server-side filesystem detection + graceful fallback).
// Checks whether `public/demos/minimax-h3-whole-house-showcase.mp4` is bundled; if so, loads its matching
// poster, 3D input, and exact room chapter timestamps from `public/demos/minimax-h3-whole-house-chapters.json`.
// Otherwise gracefully falls back to `/demos/minimax-h3-living-showcase.mp4` with structured chapter metadata
// so the whole-house MP4 can be dropped in with zero code changes.
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_VIDEO_CHAIN_MODE,
  DEFAULT_VIDEO_FPS,
  DEFAULT_VIDEO_HEIGHT,
  DEFAULT_VIDEO_WIDTH,
  FALLBACK_SHOWCASE_CHAPTERS,
  MINIMAX_H3_VIDEO_MODEL,
  ROOM_CHAPTER_I18N,
  SHOWCASE_DEMO_3D_INPUT_URL,
  SHOWCASE_DEMO_POSTER_URL,
  SHOWCASE_DEMO_VIDEO_URL,
  SHOWCASE_VIDEO_DURATION_SEC,
  WHOLE_HOUSE_SHOWCASE_3D_INPUT_URL,
  WHOLE_HOUSE_SHOWCASE_CHAPTERS_PATH,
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

const DEFAULT_WHOLE_HOUSE_FALLBACK_CHAPTERS: VideoRoomChapter[] = [
  { id: "living", name: "客厅", nameEn: "Living Room", nameI18n: ROOM_CHAPTER_I18N.living, startSec: 0.0, endSec: 4.0 },
  { id: "dining_kitchen", name: "餐厨", nameEn: "Dining & Kitchen", nameI18n: ROOM_CHAPTER_I18N.dining_kitchen, startSec: 3.55, endSec: 7.55 },
  { id: "master_bedroom", name: "主卧", nameEn: "Master Bedroom", nameI18n: ROOM_CHAPTER_I18N.master_bedroom, startSec: 7.1, endSec: 11.1 },
  { id: "kids_room", name: "次卧", nameEn: "Bedroom 2", nameI18n: ROOM_CHAPTER_I18N.bed2, startSec: 10.65, endSec: 14.65 },
  { id: "bathroom", name: "卫生间", nameEn: "Bathroom", nameI18n: ROOM_CHAPTER_I18N.bathroom, startSec: 14.2, endSec: 18.2 },
];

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

    let chapters: VideoRoomChapter[] = DEFAULT_WHOLE_HOUSE_FALLBACK_CHAPTERS.map((c) => ({ ...c }));
    let durationSec = 18.2;
    let width = DEFAULT_VIDEO_WIDTH;
    let height = DEFAULT_VIDEO_HEIGHT;
    let fps = DEFAULT_VIDEO_FPS;

    const chaptersPath = path.join(/*turbopackIgnore: true*/ publicRoot, WHOLE_HOUSE_SHOWCASE_CHAPTERS_PATH);
    if (fs.existsSync(chaptersPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(chaptersPath, "utf8")) as {
          chapters?: unknown;
          duration_s?: number;
          durationSec?: number;
          width?: number;
          height?: number;
          fps?: number;
        };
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
        // Keep clean defaults if chapters JSON is malformed
      }
    }

    return {
      hasWholeHouseAsset: true,
      mode: "whole_house",
      chainMode: DEFAULT_VIDEO_CHAIN_MODE,
      videoUrl: WHOLE_HOUSE_SHOWCASE_VIDEO_URL,
      posterUrl,
      input3dUrl,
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
    videoUrl: SHOWCASE_DEMO_VIDEO_URL,
    posterUrl: SHOWCASE_DEMO_POSTER_URL,
    input3dUrl: SHOWCASE_DEMO_3D_INPUT_URL,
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
