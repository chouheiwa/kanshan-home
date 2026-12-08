// Client-safe types, presets, room chapters, and 4-language stage copy for
// MiniMax-H3 Whole-House Multi-Room & Single-Room AI Walkthrough Video.
import type { I18n, Lang } from "./types";

export const VIDEO_GENERATION_MODES = ["whole_house", "single_room"] as const;
export type VideoGenerationMode = (typeof VIDEO_GENERATION_MODES)[number];

export const VIDEO_CHAIN_MODES = ["fl2v_chain", "xfade"] as const;
export type VideoChainMode = (typeof VIDEO_CHAIN_MODES)[number];
export const DEFAULT_VIDEO_CHAIN_MODE: VideoChainMode = "fl2v_chain";

export const VIDEO_MOTION_PRESETS = ["push_in", "pan_sweep", "first_last_flythrough"] as const;
export type VideoMotionPreset = (typeof VIDEO_MOTION_PRESETS)[number];

export const VIDEO_TASK_STATUSES = ["queued", "running", "succeeded", "failed"] as const;
export type VideoTaskStatus = (typeof VIDEO_TASK_STATUSES)[number];

export const VIDEO_TASK_STAGES = [
  "queued",
  "acquiring_gpu",
  "unloading_image_model",
  "enhancing_keyframes",
  "loading_video_model",
  "encoding",
  "denoising",
  "rendering_room",
  "decoding",
  "stitching",
  "encoding_mp4",
  "done",
  "failed",
] as const;
export type VideoTaskStage = (typeof VIDEO_TASK_STAGES)[number];

export const SHOWCASE_DEMO_VIDEO_URL = "/demos/minimax-h3-living-showcase.mp4";
export const SHOWCASE_DEMO_POSTER_URL = "/demos/minimax-h3-living-poster.jpg";
export const SHOWCASE_DEMO_3D_INPUT_URL = "/demos/minimax-h3-living-3d-input.jpg";

export const WHOLE_HOUSE_SHOWCASE_VIDEO_URL = "/demos/minimax-h3-whole-house-showcase.mp4";
export const WHOLE_HOUSE_SHOWCASE_POSTER_URL = "/demos/minimax-h3-whole-house-poster.jpg";
export const WHOLE_HOUSE_SHOWCASE_3D_INPUT_URL = "/demos/minimax-h3-whole-house-3d-input.jpg";
export const WHOLE_HOUSE_SHOWCASE_CHAPTERS_PATH = "demos/minimax-h3-whole-house-chapters.json";

export const MINIMAX_H3_VIDEO_MODEL = "MiniMax-H3-FL2VA-INT8-Turbo8";
export const MINIMAX_H3_IMAGE_MODEL = "MiniMax-H3-Image-INT8";
export const DEFAULT_VIDEO_DURATION_SEC = 5.0;
export const DEFAULT_WHOLE_HOUSE_CLIP_DURATION_SEC = 4.0;
export const DEFAULT_WHOLE_HOUSE_TRANSITION_SEC = 0.45;
export const SHOWCASE_VIDEO_DURATION_SEC = 5.17;
export const WHOLE_HOUSE_SHOWCASE_DURATION_SEC = 20.54;
export const DEFAULT_VIDEO_WIDTH = 960;
export const DEFAULT_VIDEO_HEIGHT = 544;
export const DEFAULT_VIDEO_FPS = 24;

export type VideoRoomChapter = {
  id: string;
  name: string;
  nameEn?: string;
  nameI18n?: Partial<I18n>;
  startSec: number;
  endSec: number;
};

export type WholeHouseTourRoomInput = {
  id: string;
  name: string;
  nameEn?: string;
  prompt?: string;
  firstFrameDataUrl: string;
  lastFrameDataUrl?: string;
};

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
  enhancing_keyframes: {
    en: "Refining Room Keyframes (H3-Image)",
    "zh-Hans": "电影级精修各空间关键帧",
    "zh-Hant": "電影級精修各空間關鍵幀",
    ja: "各空間キーフレームを高精細化中",
  },
  loading_video_model: {
    en: "Loading MiniMax-H3 Video Engine (Single-Swap)",
    "zh-Hans": "加载 MiniMax-H3 视频引擎（单次显存切换）",
    "zh-Hant": "載入 MiniMax-H3 影片引擎（單次顯存切換）",
    ja: "MiniMax-H3 動画エンジンを読込中",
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
  rendering_room: {
    en: "Chaining FL2VA Whole-House Segment",
    "zh-Hans": "正在 FL2VA 首尾帧无缝串联各空间镜头",
    "zh-Hant": "正在 FL2VA 首尾幀無縫串聯各空間鏡頭",
    ja: "FL2VA首尾フレーム連結で各空間を描画中",
  },
  decoding: {
    en: "Decoding 24fps Frames & Audio",
    "zh-Hans": "解码 24fps 高清帧与立体声",
    "zh-Hant": "解碼 24fps 高清幀與立體聲",
    ja: "24fps映像・ステレオ音声を復号中",
  },
  stitching: {
    en: "Seamless FL2VA Chain Assembly & Chapter Indexing",
    "zh-Hans": "正在首尾帧无缝串联封包与章节索引",
    "zh-Hant": "正在首尾幀無縫串聯封包與章節索引",
    ja: "FL2VAシームレス連結・チャプター生成中",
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

/** 5-milestone visual pipeline shown in the frontend progress stepper (single-room). */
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
    stages: ["unloading_image_model", "loading_video_model"],
    label: { en: "VRAM Switch", "zh-Hans": "显存切换", "zh-Hant": "顯存切換", ja: "VRAM切替" },
  },
  {
    key: "encode",
    stages: ["encoding", "enhancing_keyframes"],
    label: { en: "Encoding", "zh-Hans": "语义编码", "zh-Hant": "語義編碼", ja: "意味符号化" },
  },
  {
    key: "denoise",
    stages: ["denoising", "rendering_room", "decoding"],
    label: { en: "8-Step Denoise", "zh-Hans": "8 步去噪生成", "zh-Hant": "8 步去噪生成", ja: "8歩デノイズ" },
  },
  {
    key: "package",
    stages: ["stitching", "encoding_mp4", "done"],
    label: { en: "MP4 Package", "zh-Hans": "视频封装", "zh-Hant": "影片封裝", ja: "MP4封装" },
  },
];

/** 5-milestone visual pipeline for Whole-House Multi-Room Tour generation. */
export const WHOLE_HOUSE_PROGRESS_STEPS: ReadonlyArray<{
  key: string;
  stages: readonly VideoTaskStage[];
  label: I18n;
}> = [
  {
    key: "queue",
    stages: ["queued", "acquiring_gpu"],
    label: { en: "Queue", "zh-Hans": "任务排队", "zh-Hant": "任務排隊", ja: "待機" },
  },
  {
    key: "prepare",
    stages: ["enhancing_keyframes", "unloading_image_model", "loading_video_model"],
    label: { en: "Engine Ready", "zh-Hans": "关键帧与显存", "zh-Hant": "關鍵幀與顯存", ja: "モデル準備" },
  },
  {
    key: "rooms",
    stages: ["encoding", "denoising", "rendering_room", "decoding"],
    label: { en: "FL2VA Chain", "zh-Hans": "首尾帧串联", "zh-Hant": "首尾幀串聯", ja: "FL2VA連結" },
  },
  {
    key: "stitch",
    stages: ["stitching", "encoding_mp4"],
    label: { en: "Seamless Pack", "zh-Hans": "一镜封包", "zh-Hant": "一鏡封包", ja: "無縫封包" },
  },
  {
    key: "done",
    stages: ["done"],
    label: { en: "Tour Ready", "zh-Hans": "全屋成片", "zh-Hant": "全屋成片", ja: "完成" },
  },
];

export const ROOM_CHAPTER_I18N: Record<string, I18n> = {
  genkan: { "zh-Hans": "玄关", "zh-Hant": "玄關", en: "Entry Foyer", ja: "玄関" },
  entry: { "zh-Hans": "玄关", "zh-Hant": "玄關", en: "Entry Foyer", ja: "玄関" },
  living: { "zh-Hans": "客厅", "zh-Hant": "客廳", en: "Living Room", ja: "リビング" },
  living_room: { "zh-Hans": "客厅", "zh-Hant": "客廳", en: "Living Room", ja: "リビング" },
  dining: { "zh-Hans": "餐厅", "zh-Hant": "餐廳", en: "Dining Room", ja: "ダイニング" },
  dining_kitchen: { "zh-Hans": "餐厨", "zh-Hant": "餐廚", en: "Dining & Kitchen", ja: "ダイニング・キッチン" },
  kitchen: { "zh-Hans": "厨房", "zh-Hant": "廚房", en: "Kitchen", ja: "キッチン" },
  master: { "zh-Hans": "主卧", "zh-Hant": "主臥", en: "Master Bedroom", ja: "主寝室" },
  master_bedroom: { "zh-Hans": "主卧", "zh-Hant": "主臥", en: "Master Bedroom", ja: "主寝室" },
  bed1: { "zh-Hans": "主卧", "zh-Hant": "主臥", en: "Master Bedroom", ja: "主寝室" },
  bedroom: { "zh-Hans": "卧室", "zh-Hant": "睡房", en: "Bedroom", ja: "寝室" },
  bed2: { "zh-Hans": "次卧", "zh-Hant": "次臥", en: "Bedroom 2", ja: "セカンド寝室" },
  bed3: { "zh-Hans": "次卧", "zh-Hant": "次臥", en: "Bedroom 3", ja: "サード寝室" },
  kids: { "zh-Hans": "儿童房", "zh-Hant": "兒童房", en: "Kids Room", ja: "子ども部屋" },
  kids_room: { "zh-Hans": "儿童房", "zh-Hant": "兒童房", en: "Kids Room", ja: "子ども部屋" },
  study: { "zh-Hans": "书房", "zh-Hant": "書房", en: "Home Study", ja: "書斎" },
  bathroom: { "zh-Hans": "卫生间", "zh-Hant": "浴室", en: "Bathroom", ja: "バスルーム" },
  bath: { "zh-Hans": "卫生间", "zh-Hant": "浴室", en: "Bathroom", ja: "バスルーム" },
  bath1: { "zh-Hans": "主卫", "zh-Hant": "主衛", en: "Master Bath", ja: "メイン浴室" },
  bath2: { "zh-Hans": "客卫", "zh-Hant": "客衛", en: "Guest Bath", ja: "サブ浴室" },
  balcony: { "zh-Hans": "阳台", "zh-Hant": "陽台", en: "Balcony", ja: "バルコニー" },
  laundry: { "zh-Hans": "家政间", "zh-Hant": "洗衣間", en: "Laundry Room", ja: "ランドリー" },
  washitsu: { "zh-Hans": "和室", "zh-Hant": "和室", en: "Tatami Room", ja: "和室" },
};

export const WHOLE_HOUSE_SHOWCASE_CHAPTERS: readonly VideoRoomChapter[] = [
  {
    id: "living",
    name: "客厅",
    nameEn: "Living Room",
    nameI18n: { "zh-Hans": "客厅", "zh-Hant": "客廳", en: "Living Room", ja: "リビング" },
    startSec: 0.0,
    endSec: 5.17,
  },
  {
    id: "dining",
    name: "餐厅",
    nameEn: "Dining Room",
    nameI18n: { "zh-Hans": "餐厅", "zh-Hant": "餐廳", en: "Dining Room", ja: "ダイニング" },
    startSec: 5.17,
    endSec: 10.29,
  },
  {
    id: "kitchen",
    name: "厨房",
    nameEn: "Kitchen",
    nameI18n: { "zh-Hans": "厨房", "zh-Hant": "廚房", en: "Kitchen", ja: "キッチン" },
    startSec: 10.29,
    endSec: 15.42,
  },
  {
    id: "master",
    name: "主卧",
    nameEn: "Master Bedroom",
    nameI18n: { "zh-Hans": "主卧", "zh-Hant": "主臥", en: "Master Bedroom", ja: "主寝室" },
    startSec: 15.42,
    endSec: 20.54,
  },
];

export const FALLBACK_SHOWCASE_CHAPTERS: readonly VideoRoomChapter[] = [
  {
    id: "living",
    name: "客厅",
    nameEn: "Living Room",
    nameI18n: ROOM_CHAPTER_I18N.living,
    startSec: 0,
    endSec: SHOWCASE_VIDEO_DURATION_SEC,
  },
];

export function isVideoGenerationMode(v: unknown): v is VideoGenerationMode {
  return typeof v === "string" && (VIDEO_GENERATION_MODES as readonly string[]).includes(v);
}

export function isVideoChainMode(v: unknown): v is VideoChainMode {
  return typeof v === "string" && (VIDEO_CHAIN_MODES as readonly string[]).includes(v);
}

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

export function getVideoStageStepIndex(stage: string | undefined | null, mode: VideoGenerationMode = "single_room"): number {
  const steps = mode === "whole_house" ? WHOLE_HOUSE_PROGRESS_STEPS : VIDEO_PROGRESS_STEPS;
  const safeStage: VideoTaskStage = isVideoTaskStage(stage) ? stage : "queued";
  if (safeStage === "done") return steps.length;
  const idx = steps.findIndex((step) => step.stages.includes(safeStage));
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
    case "enhancing_keyframes":
      return 16;
    case "unloading_image_model":
    case "loading_video_model":
      return 22;
    case "encoding":
      return 32;
    case "denoising":
    case "rendering_room":
      return 60;
    case "decoding":
      return 84;
    case "stitching":
      return 91;
    case "encoding_mp4":
      return 95;
    default:
      return 8;
  }
}

function lookupChapterI18n(chapter: Pick<VideoRoomChapter, "id" | "name" | "nameEn">): I18n | null {
  const normId = chapter.id.trim().toLowerCase().replace(/^l-?\d+[_:-]/, "").replace(/[\s-]+/g, "_");
  if (ROOM_CHAPTER_I18N[normId]) return ROOM_CHAPTER_I18N[normId];
  const combined = `${normId} ${chapter.name} ${chapter.nameEn ?? ""}`.toLowerCase();
  if (/餐厨|餐廚|dining.*kitchen|kitchen.*dining/.test(combined)) return ROOM_CHAPTER_I18N.dining_kitchen;
  if (/主卧|主臥|master.*bed|主寝室/.test(combined)) return ROOM_CHAPTER_I18N.master_bedroom;
  if (/儿童|兒童|kids|child|子ども/.test(combined)) return ROOM_CHAPTER_I18N.kids_room;
  if (/玄关|玄關|genkan|foyer|entry/.test(combined)) return ROOM_CHAPTER_I18N.genkan;
  if (/客厅|客廳|living|リビング/.test(combined)) return ROOM_CHAPTER_I18N.living;
  if (/餐厅|餐廳|dining|ダイニング/.test(combined)) return ROOM_CHAPTER_I18N.dining;
  if (/厨房|廚房|kitchen|キッチン/.test(combined)) return ROOM_CHAPTER_I18N.kitchen;
  if (/书房|書房|study|office|書斎/.test(combined)) return ROOM_CHAPTER_I18N.study;
  if (/主卫|主衛|master.*bath/.test(combined)) return ROOM_CHAPTER_I18N.bath1;
  if (/客卫|客衛|guest.*bath/.test(combined)) return ROOM_CHAPTER_I18N.bath2;
  if (/卫|浴|bath|toilet|バス/.test(combined)) return ROOM_CHAPTER_I18N.bathroom;
  if (/阳台|陽台|balcony|terrace|バルコニー/.test(combined)) return ROOM_CHAPTER_I18N.balcony;
  if (/次卧|次臥|bed.*2|second.*bed/.test(combined)) return ROOM_CHAPTER_I18N.bed2;
  if (/卧|睡房|bed|寝室/.test(combined)) return ROOM_CHAPTER_I18N.bedroom;
  return null;
}

export function getLocalizedChapterName(chapter: VideoRoomChapter, lang: Lang): string {
  if (chapter.nameI18n?.[lang]?.trim()) return chapter.nameI18n[lang]!.trim();
  const dict = lookupChapterI18n(chapter);
  if (lang === "en") {
    return chapter.nameEn?.trim() || dict?.en || chapter.name;
  }
  if (lang === "zh-Hans") {
    return chapter.name?.trim() || dict?.["zh-Hans"] || chapter.nameEn || chapter.id;
  }
  return dict?.[lang] || chapter.name?.trim() || chapter.nameEn || chapter.id;
}

export function formatChapterBadgeText(chapter: VideoRoomChapter, index: number, total: number, lang: Lang): string {
  const local = getLocalizedChapterName(chapter, lang);
  const enName = (chapter.nameEn || lookupChapterI18n(chapter)?.en || "").trim();
  const prefix = `${index + 1}/${Math.max(1, total)}`;
  if ((lang === "zh-Hans" || lang === "zh-Hant") && enName && enName.toLowerCase() !== local.toLowerCase()) {
    return `${prefix} ${local} · ${enName}`;
  }
  return `${prefix} ${local}`;
}

export function findActiveChapterIndex(chapters: readonly VideoRoomChapter[] | undefined, currentTimeSec: number): number {
  if (!chapters || chapters.length === 0) return -1;
  const t = Number.isFinite(currentTimeSec) ? Math.max(0, currentTimeSec) : 0;
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const isLast = i === chapters.length - 1;
    if (t >= ch.startSec - 0.05 && (t < ch.endSec - 0.02 || isLast)) {
      return i;
    }
  }
  return t < chapters[0].startSec ? 0 : chapters.length - 1;
}

export function normalizeUpstreamChapters(raw: unknown): VideoRoomChapter[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: VideoRoomChapter[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `room_${i + 1}`;
    const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : id;
    const nameEn =
      typeof rec.name_en === "string" && rec.name_en.trim()
        ? rec.name_en.trim()
        : typeof rec.nameEn === "string" && rec.nameEn.trim()
          ? rec.nameEn.trim()
          : undefined;
    const rawStart = typeof rec.start_s === "number" ? rec.start_s : typeof rec.startSec === "number" ? rec.startSec : 0;
    const rawEnd = typeof rec.end_s === "number" ? rec.end_s : typeof rec.endSec === "number" ? rec.endSec : rawStart + 4;
    const startSec = Number.isFinite(rawStart) ? Math.max(0, Math.round(rawStart * 100) / 100) : 0;
    const endSec = Number.isFinite(rawEnd) ? Math.max(startSec + 0.1, Math.round(rawEnd * 100) / 100) : startSec + 4;
    const dict = lookupChapterI18n({ id, name, nameEn });
    const rawI18n = rec.nameI18n && typeof rec.nameI18n === "object" ? (rec.nameI18n as Partial<I18n>) : undefined;
    const nameJa = typeof rec.name_ja === "string" && rec.name_ja.trim() ? rec.name_ja.trim() : undefined;
    const nameZhTw = typeof rec.name_zh_tw === "string" && rec.name_zh_tw.trim() ? rec.name_zh_tw.trim() : undefined;
    const mergedI18n: Partial<I18n> | undefined =
      rawI18n || nameJa || nameZhTw || dict
        ? {
            ...(dict ?? {}),
            "zh-Hans": name,
            ...(nameEn ? { en: nameEn } : {}),
            ...(nameJa ? { ja: nameJa } : {}),
            ...(nameZhTw ? { "zh-Hant": nameZhTw } : {}),
            ...(rawI18n ?? {}),
          }
        : undefined;
    out.push({
      id,
      name,
      nameEn: nameEn ?? dict?.en,
      nameI18n: mergedI18n,
      startSec,
      endSec,
    });
  }
  return out.length > 0 ? out : undefined;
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
  mode?: VideoGenerationMode;
  chainMode?: VideoChainMode;
  status: VideoTaskStatus;
  stage: VideoTaskStage;
  progress: number;
  cached?: boolean;
  showcase?: boolean;
  isFallbackShowcase?: boolean;
  videoUrl?: string;
  posterUrl?: string;
  input3dUrl?: string;
  model: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  elapsedSec?: number;
  currentRoomIndex?: number;
  totalRooms?: number;
  currentRoomName?: string;
  chapters?: VideoRoomChapter[];
  error?: string | null;
};
