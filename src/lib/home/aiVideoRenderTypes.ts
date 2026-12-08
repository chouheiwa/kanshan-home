// Client-safe types, presets, and 4-language stage copy for MiniMax-H3 AI Room Walkthrough Video.
import type { I18n, Lang } from "./types";

export const VIDEO_MOTION_PRESETS = ["push_in", "pan_sweep", "first_last_flythrough"] as const;
export type VideoMotionPreset = (typeof VIDEO_MOTION_PRESETS)[number];

export const VIDEO_TASK_STATUSES = ["queued", "running", "succeeded", "failed"] as const;
export type VideoTaskStatus = (typeof VIDEO_TASK_STATUSES)[number];

export const VIDEO_TASK_STAGES = [
  "queued",
  "acquiring_gpu",
  "unloading_image_model",
  "encoding",
  "denoising",
  "decoding",
  "encoding_mp4",
  "done",
  "failed",
] as const;
export type VideoTaskStage = (typeof VIDEO_TASK_STAGES)[number];

export const SHOWCASE_DEMO_VIDEO_URL = "/demos/minimax-h3-living-showcase.mp4";
export const SHOWCASE_DEMO_POSTER_URL = "/demos/minimax-h3-living-poster.jpg";
export const MINIMAX_H3_VIDEO_MODEL = "MiniMax-H3-FL2VA-INT8-Turbo8";
export const MINIMAX_H3_IMAGE_MODEL = "MiniMax-H3-Image-INT8";
export const DEFAULT_VIDEO_DURATION_SEC = 5.0;
export const SHOWCASE_VIDEO_DURATION_SEC = 5.17;
export const DEFAULT_VIDEO_WIDTH = 960;
export const DEFAULT_VIDEO_HEIGHT = 544;
export const DEFAULT_VIDEO_FPS = 24;

export type VideoMotionPresetMeta = {
  id: VideoMotionPreset;
  label: I18n;
  blurb: I18n;
  badge: I18n;
  supportsLastFrame: boolean;
  defaultPromptEn: string;
};

export const VIDEO_MOTION_PRESET_INFO: Record<VideoMotionPreset, VideoMotionPresetMeta> = {
  push_in: {
    id: "push_in",
    label: {
      en: "Smooth Push-In Walkthrough",
      "zh-Hans": "平稳推进漫游",
      "zh-Hant": "平穩推進漫遊",
      ja: "スムーズ前進ウォーク",
    },
    blurb: {
      en: "Glides gently forward from the current view to reveal material grain and room depth.",
      "zh-Hans": "基于当前实景图/3D 视角向前平滑推进，展示材质肌理与空间纵深。",
      "zh-Hant": "基於當前實景圖/3D 視角向前平滑推進，展示材質肌理與空間縱深。",
      ja: "現在の視点から滑らかに前進し、素材の質感と空間の奥行きを表現します。",
    },
    badge: {
      en: "Default",
      "zh-Hans": "推荐默认",
      "zh-Hant": "推薦預設",
      ja: "標準",
    },
    supportsLastFrame: false,
    defaultPromptEn:
      "Slow smooth cinematic dolly-in camera moving gently forward through the furnished interior room at eye level, preserving exact walls, windows, furniture positions, natural daylight rays and warm wood floor textures, photorealistic architectural walkthrough, quiet indoor room tone.",
  },
  pan_sweep: {
    id: "pan_sweep",
    label: {
      en: "Wide Panoramic Pan",
      "zh-Hans": "缓摇全景展示",
      "zh-Hant": "緩搖全景展示",
      ja: "ワイド緩やかパン",
    },
    blurb: {
      en: "Gentle horizontal tripod pan sweeping across natural daylight and curated furnishings.",
      "zh-Hans": "水平柔和摇镜，环顾室内自然采光、软装层次与动线空间。",
      "zh-Hant": "水平柔和搖鏡，環顧室內自然採光、軟裝層次與動線空間。",
      ja: "水平にゆっくりとパンし、自然採光とインテリアの調和を一覧できます。",
    },
    badge: {
      en: "16:9 Wide",
      "zh-Hans": "广角环扫",
      "zh-Hant": "廣角環掃",
      ja: "広角パン",
    },
    supportsLastFrame: false,
    defaultPromptEn:
      "Slow steady horizontal cinematic pan across the interior living space at eye level, soft window light, preserving exact room geometry, curtains, ceiling fixtures and furniture layout, ultra realistic interior video with subtle natural room ambience.",
  },
  first_last_flythrough: {
    id: "first_last_flythrough",
    label: {
      en: "Dual-Camera First→Last Flythrough",
      "zh-Hans": "双机位首尾一镜到底",
      "zh-Hant": "雙機位首尾一鏡到底",
      ja: "2視点シームレス移動",
    },
    blurb: {
      en: "Capture a 2nd camera angle as the end frame for FL2VA first-to-last frame transition.",
      "zh-Hans": "选取第二个视角作为尾帧，体验 MiniMax-H3 FL2VA 首尾帧一镜穿梭。",
      "zh-Hant": "選取第二個視角作為尾幀，體驗 MiniMax-H3 FL2VA 首尾幀一鏡穿梭。",
      ja: "2つ目のカメラ視点を終了フレームに設定し、FL2VAによる滑らかな連続移動を生成します。",
    },
    badge: {
      en: "FL2VA",
      "zh-Hans": "首尾帧穿梭",
      "zh-Hant": "首尾幀穿梭",
      ja: "FL2VA連結",
    },
    supportsLastFrame: true,
    defaultPromptEn:
      "Seamless single-take architectural walkthrough gliding smoothly from the starting interior camera perspective into the destination camera frame, consistent lighting, wood grain, plaster walls and furniture proportions, cinematic interior tour with calm ambient audio.",
  },
};

export const VIDEO_STAGE_LABELS: Record<VideoTaskStage, I18n> = {
  queued: {
    en: "Queued for GPU",
    "zh-Hans": "排队等待 GPU",
    "zh-Hant": "排隊等待 GPU",
    ja: "GPU待機中",
  },
  acquiring_gpu: {
    en: "Acquiring A100 GPU",
    "zh-Hans": "正在分配 A100 显存",
    "zh-Hant": "正在分配 A100 顯存",
    ja: "A100 GPU確保中",
  },
  unloading_image_model: {
    en: "Switching GPU VRAM (Image → Video)",
    "zh-Hans": "显存切换（图像模型 → 视频引擎）",
    "zh-Hant": "顯存切換（圖像模型 → 影片引擎）",
    ja: "VRAM切替中（画像→動画）",
  },
  encoding: {
    en: "Encoding Frame & Scene Semantics",
    "zh-Hans": "首尾帧与语义编码中",
    "zh-Hant": "首尾幀與語義編碼中",
    ja: "フレーム・意味表現を符号化中",
  },
  denoising: {
    en: "8-Step Turbo Denoising",
    "zh-Hans": "8 步 Turbo 去噪生成中",
    "zh-Hant": "8 步 Turbo 去噪生成中",
    ja: "8ステップ高速デノイズ生成中",
  },
  decoding: {
    en: "Decoding 24fps Frames & Audio",
    "zh-Hans": "解码 24fps 高清帧与立体声",
    "zh-Hant": "解碼 24fps 高清幀與立體聲",
    ja: "24fps映像・ステレオ音声を復号中",
  },
  encoding_mp4: {
    en: "Packaging H.264 MP4 (+faststart)",
    "zh-Hans": "封装 H.264 MP4 视频中",
    "zh-Hant": "封裝 H.264 MP4 影片中",
    ja: "H.264 MP4をパッケージ中",
  },
  done: {
    en: "Video Ready",
    "zh-Hans": "实景视频已生成",
    "zh-Hant": "實景影片已生成",
    ja: "実景動画が完成しました",
  },
  failed: {
    en: "Generation Failed",
    "zh-Hans": "视频生成失败",
    "zh-Hant": "影片生成失敗",
    ja: "動画生成に失敗しました",
  },
};

/** 5-milestone visual pipeline shown in the frontend progress stepper. */
export const VIDEO_PROGRESS_STEPS: ReadonlyArray<{
  key: string;
  stages: readonly VideoTaskStage[];
  label: I18n;
}> = [
  {
    key: "queue",
    stages: ["queued", "acquiring_gpu"],
    label: { en: "Queue", "zh-Hans": "排队中", "zh-Hant": "排隊中", ja: "待機" },
  },
  {
    key: "vram",
    stages: ["unloading_image_model"],
    label: { en: "VRAM Switch", "zh-Hans": "显存切换", "zh-Hant": "顯存切換", ja: "VRAM切替" },
  },
  {
    key: "encode",
    stages: ["encoding"],
    label: { en: "Encoding", "zh-Hans": "语义编码", "zh-Hant": "語義編碼", ja: "意味符号化" },
  },
  {
    key: "denoise",
    stages: ["denoising", "decoding"],
    label: { en: "8-Step Denoise", "zh-Hans": "8 步去噪生成", "zh-Hant": "8 步去噪生成", ja: "8歩デノイズ" },
  },
  {
    key: "package",
    stages: ["encoding_mp4", "done"],
    label: { en: "MP4 Package", "zh-Hans": "视频封装", "zh-Hant": "影片封裝", ja: "MP4封装" },
  },
];

export function isVideoMotionPreset(v: unknown): v is VideoMotionPreset {
  return typeof v === "string" && (VIDEO_MOTION_PRESETS as readonly string[]).includes(v);
}

export function isVideoTaskStage(v: unknown): v is VideoTaskStage {
  return typeof v === "string" && (VIDEO_TASK_STAGES as readonly string[]).includes(v);
}

export function getVideoStageLabel(stage: string | undefined | null, lang: Lang): string {
  const safeStage: VideoTaskStage = isVideoTaskStage(stage) ? stage : "queued";
  const dict = VIDEO_STAGE_LABELS[safeStage];
  return dict[lang] ?? dict["zh-Hans"] ?? dict.en;
}

export function getVideoStageStepIndex(stage: string | undefined | null): number {
  const safeStage: VideoTaskStage = isVideoTaskStage(stage) ? stage : "queued";
  if (safeStage === "done") return VIDEO_PROGRESS_STEPS.length;
  const idx = VIDEO_PROGRESS_STEPS.findIndex((step) => step.stages.includes(safeStage));
  return idx >= 0 ? idx : 0;
}

export function getVideoStageProgressFallback(stage: string | undefined | null, status?: string): number {
  if (status === "succeeded" || stage === "done") return 100;
  if (status === "failed" || stage === "failed") return 0;
  switch (stage) {
    case "queued":
      return 4;
    case "acquiring_gpu":
      return 10;
    case "unloading_image_model":
      return 18;
    case "encoding":
      return 30;
    case "denoising":
      return 62;
    case "decoding":
      return 84;
    case "encoding_mp4":
      return 94;
    default:
      return 8;
  }
}

export function buildVideoMotionPrompt(
  preset: VideoMotionPreset,
  customPrompt?: string,
  roomName?: string,
): string {
  const base = VIDEO_MOTION_PRESET_INFO[preset]?.defaultPromptEn ?? VIDEO_MOTION_PRESET_INFO.push_in.defaultPromptEn;
  const parts = [base];
  if (roomName?.trim()) {
    parts.push(`Interior room focus: ${roomName.trim().slice(0, 80)}.`);
  }
  if (customPrompt?.trim()) {
    parts.push(`Additional art direction: ${customPrompt.trim().slice(0, 300)}.`);
  }
  return parts.join(" ");
}

export type VideoGenerationResult = {
  taskId?: string;
  cacheKey?: string;
  status: VideoTaskStatus;
  stage: VideoTaskStage;
  progress: number;
  cached?: boolean;
  showcase?: boolean;
  videoUrl?: string;
  posterUrl?: string;
  model: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  elapsedSec?: number;
  error?: string | null;
};
