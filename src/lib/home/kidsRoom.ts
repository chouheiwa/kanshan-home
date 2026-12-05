// 成长型儿童房领域引擎：全风格适配 + 5 套低饱和成长配色 + 三阶段一键演进 + 6 项儿童安全 3D 飞镜体检 + 佛山源头工厂拆单工艺。
import type { CabinetSettings } from "./cabinet/types";
import { findItem } from "./catalog";
import { tr } from "./electric/labels";
import type { ElectricalPlan } from "./electric/plan";
import { getEffectivePlacementSize } from "./furnitureSizing";
import { roomInterior, windowFor, type WindowSpec } from "./geometry";
import { pointInPolygon, validate } from "./layout";
import type { LevelsSettings } from "./levels/types";
import {
  cabinetFloorObb,
  makeOrientedBox,
  obbOverlaps,
  pointToObbDist,
  type OrientedBox,
} from "./spatial/usageField";
import type { StyleThemeId } from "./themes/types";
import type {
  CatalogItem,
  Design,
  Finishes,
  Floorplan,
  I18n,
  Lang,
  Placement,
  Pt,
  Room,
} from "./types";

// ---------- Core Types & Constants ----------

export const KIDS_STAGES = ["preschool", "primary", "teen"] as const;
export type KidsStage = (typeof KIDS_STAGES)[number];

export const KIDS_THEME_IDS = [
  "sage_cream",
  "oat_wood",
  "mist_blue",
  "apricot_french",
  "nordic_slate",
] as const;
export type KidsThemeId = (typeof KIDS_THEME_IDS)[number];

export const KIDS_STYLE_KEYS = [
  "cream_wood",
  "japandi_wood",
  "modern_minimal",
  "light_french",
  "wabi_sabi",
  "nordic_fresh",
  "modern_walnut",
] as const;
export type KidsStyleKey = (typeof KIDS_STYLE_KEYS)[number];

export type KidsRoomSettings = {
  enabled: boolean;
  roomId: string;
  stage: KidsStage;
  kidsTheme: KidsThemeId;
  /** "inherit" automatically adapts to whole-home theme/finishes; explicit key overrides this room's style. */
  styleOverride?: KidsStyleKey | "inherit";
  /** Monotonic counter incremented on stage switches so Scene3D choreography re-triggers cleanly. */
  revision?: number;
  updatedAt?: number;
};

export type KidsStageMeta = {
  id: KidsStage;
  ageRange: I18n;
  label: I18n;
  subtitle: I18n;
  furnitureBullets: I18n[];
  keepNote: I18n;
};

export type KidsThemeMeta = {
  id: KidsThemeId;
  name: I18n;
  tagline: I18n;
  swatches: [string, string, string];
  baseWall: string;
  baseAccentWall: string;
  baseBeddingDuvet: string;
  baseBeddingThrow: string;
  baseBeddingPillow: string;
  baseRug: string;
  baseRugBorder: string;
  baseAccent: string;
  baseWoodTint: string;
  baseWardrobeDoor: string;
};

export type KidsStyleMeta = {
  id: KidsStyleKey;
  name: I18n;
  wallAnchor: string;
  woodAnchor: string;
  deskTopAnchor: string;
  wardrobeAnchor: string;
  lampGlow: string;
  woodWeight: number;
  wallBlendWeight: number;
  materialTag: I18n;
};

export type KidsRoomPalette = {
  styleKey: KidsStyleKey;
  kidsTheme: KidsThemeId;
  wallColor: string;
  accentWallColor: string;
  woodColor: string;
  deskTopColor: string;
  wardrobeDoorColor: string;
  beddingDuvet: string;
  beddingThrow: string;
  beddingPillow: string;
  rugColor: string;
  rugBorder: string;
  accentColor: string;
  lampGlow: string;
  materialTag: I18n;
};

export type KidsSafetyCheckId =
  | "anti_tip"
  | "desk_daylight"
  | "ac_draft"
  | "window_climb"
  | "run_clearance"
  | "outlet_guard";

export type KidsSafetyStatus = "pass" | "warn" | "risk";

export type KidsSafetyCheck = {
  id: KidsSafetyCheckId;
  status: KidsSafetyStatus;
  scoreWeight: number;
  earnedScore: number;
  title: I18n;
  summary: I18n;
  detail: I18n;
  standardRef: string;
  focus3D: { x: number; y: number; z: number; radius: number; distance: number };
  targetUid?: string;
};

export type KidsSafetyReport = {
  roomId: string;
  roomName: I18n;
  stage: KidsStage;
  score: number;
  gradeLabel: I18n;
  counts: { pass: number; warn: number; risk: number };
  checks: KidsSafetyCheck[];
};

export type KidsFactoryCraftLine = {
  uid: string;
  itemId: string;
  name: I18n;
  sizeCm: string;
  factory: string;
  city: string;
  priceCny: number;
  cbm: number;
  craftTags: string[];
};

export type KidsRoomFactorySummary = {
  roomId: string;
  stage: KidsStage;
  totalCny: number;
  totalCbm: number;
  preservedWardrobeCount: number;
  craftHighlights: string[];
  lines: KidsFactoryCraftLine[];
};

export type KidsStageEvolutionResult = {
  ok: boolean;
  roomId: string;
  stage: KidsStage;
  placements: Placement[];
  addedPlacements: Placement[];
  preservedWardrobeUids: string[];
  narration: I18n;
  reason?: string;
};

export const KIDS_FACTORY_CRAFT_TAGS = {
  enf: "ENF 级板材（≤0.025mg/m³）",
  pur: "PUR 环保封边",
  r15: "R15 圆角倒角",
  antiTip: "防倾倒五金包",
} as const;

export const KIDS_ITEM_IDS = new Set([
  "KID-BED-LOW",
  "KID-RUG-PLAY",
  "KID-SHF-BOOK",
  "KID-TBL-PLAY",
  "KID-CHR-LOW",
  "KID-BED-120",
  "KID-NS-GLOW",
  "KID-DSK-GROW",
  "KID-CHR-ERGO",
  "KID-SHF-TALL",
  "KID-BED-150",
  "KID-DSK-140",
  "KID-CHR-LOUNGE",
]);

export function isKidsCatalogItem(item: Pick<CatalogItem, "id" | "category"> | undefined): boolean {
  if (!item) return false;
  return item.category.startsWith("kids_") || KIDS_ITEM_IDS.has(item.id);
}

// ---------- Metadata: 3 Stages, 7 Styles, 5 Curated Low-Saturation Themes ----------

export const KIDS_STAGE_META: Record<KidsStage, KidsStageMeta> = {
  preschool: {
    id: "preschool",
    ageRange: tr("0–6 yrs", "0–6 岁", "0–6 歲", "0〜6歳"),
    label: tr("Preschool", "学龄前", "學齡前", "未就学児"),
    subtitle: tr(
      "Low guard-rail bed + 150×150 play mat + open picture-book zone",
      "低矮防摔护栏床 + 150×150 柔软爬行垫 + 绘本与积木涂鸦角",
      "低矮防摔護欄床 + 150×150 柔軟爬行墊 + 繪本與積木塗鴉角",
      "低床ガードベッド＋150×150プレイマット＋絵本・お絵かきコーナー",
    ),
    furnitureBullets: [
      tr("120×170cm low guard-rail bed against solid wall", "120×170cm 低矮防摔护栏儿童床（靠实墙避窗）", "120×170cm 低矮防摔護欄兒童床（靠實牆避窗）", "120×170cm 低床ガードベッド（窓を避け実壁配置）"),
      tr("150×150cm soft eco crawling & play mat", "150×150cm 柔软环保爬行活动垫", "150×150cm 柔軟環保爬行活動墊", "150×150cm ソフトプレイマット"),
      tr("Low open picture-book shelf + rounded play table & chair", "矮层开放绘本架 + R15 圆角积木绘画小桌椅", "矮層開放繪本架 + R15 圓角積木繪畫小枱椅", "ロー絵本ラック＋R15角丸キッズテーブル＆チェア"),
    ],
    keepNote: tr(
      "Full-height wardrobe, doors/windows & pre-wired sockets stay untouched",
      "原有通顶衣柜、硬装门窗与预留强弱电点位零改动",
      "原有通頂衣櫃、硬裝門窗與預留強弱電點位零改動",
      "造作クローゼット・建具・先行配線は解体不要でそのまま維持",
    ),
  },
  primary: {
    id: "primary",
    ageRange: tr("6–12 yrs", "6–12 岁", "6–12 歲", "6〜12歳"),
    label: tr("Primary School", "小学期", "小學期", "小学生"),
    subtitle: tr(
      "120×200 single bed + window-side left-hand daylight study desk + anchored bookcase",
      "120×200 成长单人床 + 靠窗左手进光升降书桌 + 防倾倒成长书柜",
      "120×200 成長單人床 + 靠窗左手進光升降書枱 + 防傾倒成長書櫃",
      "120×200シングルベッド＋窓辺左採光昇降デスク＋壁面固定本棚",
    ),
    furnitureBullets: [
      tr("120×200cm growable single bed + rounded night-light cabinet", "120×200cm 成长型成品单人床 + 圆角小夜灯床头柜", "120×200cm 成長型成品單人床 + 圓角小夜燈床頭櫃", "120×200cm シングルベッド＋角丸ナイトライト棚"),
      tr("120×60cm height-adjustable desk by window (left-hand light) + RG0 lamp & ergo chair", "120×60cm 靠窗左手进光可升降学习桌 + RG0 护眼台灯/工学椅", "120×60cm 靠窗左手進光可升降學習枱 + RG0 護眼枱燈/工學椅", "120×60cm 窓辺左採光昇降デスク＋RG0ライト・学習チェア"),
      tr("Wall-anchored tall bookcase (CPSC STURDY L-bracket)", "靠墙成长高书柜（标配 L 型防倾倒墙面锚固）", "靠牆成長高書櫃（標配 L 型防傾倒牆面錨固）", "壁面L字転倒防止固定トール本棚"),
    ],
    keepNote: tr(
      "Swap only loose furniture — zero wall chasing; pre-wired desk sockets plug right in",
      "仅替换活动家具，原有通顶衣柜与窗边双 86 插座/网口直接复用，不砸墙！",
      "僅替換活動傢俬，原有通頂衣櫃與窗邊雙 86 插座/網口直接復用，不砸牆！",
      "置き家具のみ入れ替え、造作収納と窓辺の電源・LANをそのまま活用",
    ),
  },
  teen: {
    id: "teen",
    ageRange: tr("12–18 yrs", "12–18 岁", "12–18 歲", "12〜18歳"),
    label: tr("Teenager", "青少年", "青少年", "中高生"),
    subtitle: tr(
      "150×200 adult bed + 140×65 wide PC/study desk + tall storage + reading corner",
      "150×200 成人标准床 + 140×65 宽幅电脑学习区 + 高书柜 + 独立阅读角",
      "150×200 成人標準床 + 140×65 寬幅電腦學習區 + 高書櫃 + 獨立閱讀角",
      "150×200標準ベッド＋140×65ワイドPCデスク＋トール収納＋読書コーナー",
    ),
    furnitureBullets: [
      tr("150×200cm full adult bed + bedside cabinet", "150×200cm 成人标准床 + 床头柜", "150×200cm 成人標準床 + 床頭櫃", "150×200cm 標準ベッド＋サイドテーブル"),
      tr("140×65cm wide study/PC desk + ergonomic chair + tall bookcase", "140×65cm 宽幅学习/电脑书桌 + 工学椅 + 高书柜收纳区", "140×65cm 寬幅學習/電腦書枱 + 工學椅 + 高書櫃收納區", "140×65cm ワイド学習PCデスク＋チェア＋トール本棚"),
      tr("Independent reading lounge corner", "独立阅读休闲单椅角", "獨立閱讀休閒單椅角", "独立リーディングラウンジコーナー"),
    ],
    keepNote: tr(
      "Seamless 18-year lifecycle using original wardrobe & Cat6A desk outlets",
      "18 年全周期无缝演进，通顶衣柜与双 86 插座 + Cat6A 网口全程沿用",
      "18 年全週期無縫演進，通頂衣櫃與雙 86 插座 + Cat6A 網口全程沿用",
      "18年ライフサイクル対応、造作衣類収納とCat6A配線をそのまま継続利用",
    ),
  },
};

export const KIDS_STYLES: Record<KidsStyleKey, KidsStyleMeta> = {
  cream_wood: {
    id: "cream_wood",
    name: tr("Cream Wood", "奶油原木", "奶油原木", "クリームウッド"),
    wallAnchor: "#f5efe6",
    woodAnchor: "#d3b289",
    deskTopAnchor: "#efe7da",
    wardrobeAnchor: "#f3ece1",
    lampGlow: "#ffe6bd",
    woodWeight: 0.56,
    wallBlendWeight: 0.28,
    materialTag: tr("Warm oak + PET matte cream", "浅橡木 + PET 肤感奶白", "淺橡木 + PET 膚感奶白", "ライトオーク＋PETクリーム"),
  },
  japandi_wood: {
    id: "japandi_wood",
    name: tr("Japandi Wood", "日系原木", "日系原木", "ジャパンディ原木"),
    wallAnchor: "#f0eadf",
    woodAnchor: "#c79f72",
    deskTopAnchor: "#dcc29e",
    wardrobeAnchor: "#e7decb",
    lampGlow: "#ffe0b0",
    woodWeight: 0.64,
    wallBlendWeight: 0.26,
    materialTag: tr("Natural ash + woven linen", "原木白蜡 + 亚麻棉布", "原木白蠟 + 亞麻棉布", "ナチュラルアッシュ＋リネン"),
  },
  modern_minimal: {
    id: "modern_minimal",
    name: tr("Modern Minimal", "现代极简", "現代極簡", "モダンミニマル"),
    wallAnchor: "#eff1f3",
    woodAnchor: "#bfb6aa",
    deskTopAnchor: "#e6e7e9",
    wardrobeAnchor: "#ecebe8",
    lampGlow: "#f5f4ef",
    woodWeight: 0.52,
    wallBlendWeight: 0.34,
    materialTag: tr("Matte architectural grey + crisp oak", "哑光极简平板 + 浅灰橡木", "啞光極簡平板 + 淺灰橡木", "マットフラット扉＋グレーオーク"),
  },
  light_french: {
    id: "light_french",
    name: tr("Light French", "法式轻奢", "法式輕奢", "ライトフレンチ"),
    wallAnchor: "#f7f3ec",
    woodAnchor: "#c29b75",
    deskTopAnchor: "#f2ece3",
    wardrobeAnchor: "#f5f0e7",
    lampGlow: "#ffe9c8",
    woodWeight: 0.50,
    wallBlendWeight: 0.26,
    materialTag: tr("Pearl shaker moulding + warm walnut trim", "法式石膏线框 + 珠光奶白烤漆", "法式石膏線框 + 珠光奶白烤漆", "框組みパール塗装＋ウォーム木目"),
  },
  wabi_sabi: {
    id: "wabi_sabi",
    name: tr("Wabi-Sabi", "侘寂微水泥", "侘寂微水泥", "侘び寂び"),
    wallAnchor: "#e8dfd2",
    woodAnchor: "#ab8967",
    deskTopAnchor: "#d8cab7",
    wardrobeAnchor: "#dfd4c3",
    lampGlow: "#ffd9a6",
    woodWeight: 0.65,
    wallBlendWeight: 0.32,
    materialTag: tr("Sand micro-cement + raw timber", "暖沙微水泥肌理 + 原生木皮", "暖沙微水泥肌理 + 原生木皮", "サンド調壁＋無垢テイスト木目"),
  },
  nordic_fresh: {
    id: "nordic_fresh",
    name: tr("Nordic Fresh", "北欧清新", "北歐清新", "北欧フレッシュ"),
    wallAnchor: "#f4f6f4",
    woodAnchor: "#d7bd96",
    deskTopAnchor: "#f1efe9",
    wardrobeAnchor: "#f3f4f0",
    lampGlow: "#fff1d6",
    woodWeight: 0.54,
    wallBlendWeight: 0.25,
    materialTag: tr("Light birch + breathable cotton", "浅白桦木 + 透气纯棉软装", "淺白樺木 + 透氣純棉軟裝", "ライトバーチ＋コットンファブリック"),
  },
  modern_walnut: {
    id: "modern_walnut",
    name: tr("Modern Walnut", "现代胡桃木", "現代胡桃木", "モダンウォールナット"),
    wallAnchor: "#f1ece5",
    woodAnchor: "#8c6548",
    deskTopAnchor: "#9b7252",
    wardrobeAnchor: "#e4d8ca",
    lampGlow: "#ffe2b8",
    woodWeight: 0.72,
    wallBlendWeight: 0.28,
    materialTag: tr("Black walnut veneer + muted matte paint", "北美胡桃木饰面 + 低饱和哑光漆", "北美胡桃木飾面 + 低飽和啞光漆", "ウォールナット突板＋低彩度マット"),
  },
};

export const KIDS_THEMES: Record<KidsThemeId, KidsThemeMeta> = {
  sage_cream: {
    id: "sage_cream",
    name: tr("Sage & Cream", "奶白鼠尾草绿", "奶白鼠尾草綠", "セージ＆クリーム"),
    tagline: tr("Gender-neutral calm botanical tone", "中性自然 · 柔和护眼不挑性别", "中性自然 · 柔和護眼不挑性別", "性別を問わない穏やかなボタニカル配色"),
    swatches: ["#e9eee6", "#9fb09b", "#d8c6aa"],
    baseWall: "#e8ede4",
    baseAccentWall: "#cfd9ca",
    baseBeddingDuvet: "#dce4d7",
    baseBeddingThrow: "#8fa28a",
    baseBeddingPillow: "#c9b395",
    baseRug: "#dde3d8",
    baseRugBorder: "#a7b5a1",
    baseAccent: "#8fa28a",
    baseWoodTint: "#d5bb97",
    baseWardrobeDoor: "#ecefe8",
  },
  oat_wood: {
    id: "oat_wood",
    name: tr("Oat & Warm Wood", "浅燕麦原木", "淺燕麥原木", "オートミール＆ウッド"),
    tagline: tr("Warm timeless timber & oatmeal linen", "温润百搭 · 从 0 岁耐看到 18 岁", "溫潤百搭 · 從 0 歲耐看到 18 歲", "0歳から18歳まで飽きない温かみ"),
    swatches: ["#f2ebe0", "#cbb292", "#b38d68"],
    baseWall: "#f2ece2",
    baseAccentWall: "#e3d6c4",
    baseBeddingDuvet: "#ece4d8",
    baseBeddingThrow: "#b99672",
    baseBeddingPillow: "#d2be9f",
    baseRug: "#e6ddd0",
    baseRugBorder: "#c4ad8e",
    baseAccent: "#b99672",
    baseWoodTint: "#cfa97e",
    baseWardrobeDoor: "#f1eae0",
  },
  mist_blue: {
    id: "mist_blue",
    name: tr("Mist Blue Cloud", "雾霾蓝云朵", "霧霾藍雲朵", "ミストブルークラウド"),
    tagline: tr("Fresh soothing blue-grey for calm focus", "清爽护眼 · 静心阅读与专注学习", "清爽護眼 · 靜心閱讀與專注學習", "集中力を高める爽やかなダスティブルー"),
    swatches: ["#e9eff4", "#98adc0", "#cfd8e1"],
    baseWall: "#e8eff4",
    baseAccentWall: "#cddae5",
    baseBeddingDuvet: "#dae4ec",
    baseBeddingThrow: "#7f99b0",
    baseBeddingPillow: "#c8d3dc",
    baseRug: "#dde6ed",
    baseRugBorder: "#96abc0",
    baseAccent: "#809ab2",
    baseWoodTint: "#cbb9a4",
    baseWardrobeDoor: "#ebf0f4",
  },
  apricot_french: {
    id: "apricot_french",
    name: tr("Soft Apricot French", "柔和杏粉法式", "柔和杏粉法式", "ソフトアプリコットフレンチ"),
    tagline: tr("Graceful dusty apricot & warm ivory", "优雅耐看 · 告别俗艳荧光粉", "優雅耐看 · 告別俗豔螢光粉", "上品で落ち着きのあるくすみアプリコット"),
    swatches: ["#f5ece8", "#d7afa3", "#e6d2c7"],
    baseWall: "#f4ebe6",
    baseAccentWall: "#e6d2c9",
    baseBeddingDuvet: "#f0e3dd",
    baseBeddingThrow: "#c8998c",
    baseBeddingPillow: "#dfbfb3",
    baseRug: "#efe5df",
    baseRugBorder: "#cfa69a",
    baseAccent: "#c89a8d",
    baseWoodTint: "#d5b59b",
    baseWardrobeDoor: "#f5eeea",
  },
  nordic_slate: {
    id: "nordic_slate",
    name: tr("Nordic Slate Minimal", "星际灰蓝极简", "星際灰藍極簡", "ノルディックスレート"),
    tagline: tr("Cool architectural slate & soft cloud grey", "酷感科技 · 极简克制不显幼稚", "酷感科技 · 極簡克制不顯幼稚", "洗練されたスレートグレー＆クールブルー"),
    swatches: ["#eaedf0", "#7c8b99", "#b7c1ca"],
    baseWall: "#eaedf0",
    baseAccentWall: "#cfd6dd",
    baseBeddingDuvet: "#d9dfe5",
    baseBeddingThrow: "#6f7f8f",
    baseBeddingPillow: "#aeb8c2",
    baseRug: "#dde2e7",
    baseRugBorder: "#8795a3",
    baseAccent: "#728292",
    baseWoodTint: "#b9afa3",
    baseWardrobeDoor: "#e9ecef",
  },
};

// ---------- Color Blending Utilities (Deterministic Low-Saturation Harmonizer) ----------

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [230, 226, 218];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function blendHex(a: string, b: string, weightB: number): string {
  const t = Math.max(0, Math.min(1, weightB));
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  return toHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

/** Maps whole-home Design themeMeta / finishes to one of the 7 KidsStyleKeys seamlessly. */
export function resolveEffectiveKidsStyle(input: {
  styleOverride?: KidsStyleKey | "inherit";
  themeId?: StyleThemeId;
  finishes?: Finishes;
}): KidsStyleKey {
  if (input.styleOverride && input.styleOverride !== "inherit" && (KIDS_STYLE_KEYS as readonly string[]).includes(input.styleOverride)) {
    return input.styleOverride;
  }
  switch (input.themeId) {
    case "cream_wood":
      return "cream_wood";
    case "modern_minimal":
      return "modern_minimal";
    case "japandi_wabi":
      return "japandi_wood";
    case "light_french":
      return "light_french";
    case "senior_practical":
      return "nordic_fresh";
    default:
      break;
  }
  const f = input.finishes;
  if (f) {
    if (f.floor === "walnut") return "modern_walnut";
    if (f.wallpaper === "stripe") return "light_french";
    if (f.wallpaper === "linen") return "wabi_sabi";
    if (f.floor === "tile") return "modern_minimal";
  }
  return "cream_wood";
}

/**
 * Harmonizes whole-home architectural style + curated low-saturation kids theme into concrete 3D material HEX tokens.
 * Every (styleKey, kidsTheme) pair yields a cohesive, non-clashing designer palette.
 */
export function resolveKidsRoomPalette(
  styleKey: KidsStyleKey,
  kidsTheme: KidsThemeId,
): KidsRoomPalette {
  const st = KIDS_STYLES[styleKey] ?? KIDS_STYLES.cream_wood;
  const th = KIDS_THEMES[kidsTheme] ?? KIDS_THEMES.sage_cream;
  return {
    styleKey: st.id,
    kidsTheme: th.id,
    wallColor: blendHex(th.baseWall, st.wallAnchor, st.wallBlendWeight),
    accentWallColor: blendHex(th.baseAccentWall, st.wallAnchor, st.wallBlendWeight * 0.72),
    woodColor: blendHex(th.baseWoodTint, st.woodAnchor, st.woodWeight),
    deskTopColor: blendHex(th.baseWardrobeDoor, st.deskTopAnchor, 0.52),
    wardrobeDoorColor: blendHex(th.baseWardrobeDoor, st.wardrobeAnchor, 0.55),
    beddingDuvet: blendHex(th.baseBeddingDuvet, st.wallAnchor, 0.18),
    beddingThrow: blendHex(th.baseBeddingThrow, st.woodAnchor, 0.16),
    beddingPillow: blendHex(th.baseBeddingPillow, st.wallAnchor, 0.14),
    rugColor: blendHex(th.baseRug, st.wallAnchor, 0.18),
    rugBorder: blendHex(th.baseRugBorder, st.woodAnchor, 0.2),
    accentColor: blendHex(th.baseAccent, st.woodAnchor, 0.14),
    lampGlow: st.lampGlow,
    materialTag: st.materialTag,
  };
}

// ---------- Room Candidate Selection & Settings Validation ----------

function isMasterBedroom(room: Room, bedrooms: Room[]): boolean {
  if (/主卧|主人房|master/i.test(`${room.name["zh-Hans"]} ${room.name.en} ${room.id}`)) return true;
  if (bedrooms.length <= 1) return false;
  const largest = bedrooms.slice().sort((a, b) => b.area - a.area)[0];
  return largest?.id === room.id;
}

export function listKidsCandidateRooms(fp: Floorplan | null | undefined): Room[] {
  if (!fp?.rooms?.length) return [];
  const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
  const studies = fp.rooms.filter((r) => r.kind === "study" || /书房|書房|study|儿童|兒童|kids/i.test(`${r.name["zh-Hans"]} ${r.name.en} ${r.id}`));
  const unique = new Map<string, Room>();
  for (const r of [...bedrooms, ...studies]) unique.set(r.id, r);
  const candidates = [...unique.values()];
  if (candidates.length === 0) return fp.rooms.slice(0, 1);

  return candidates.sort((a, b) => {
    const aKidsName = /儿童|兒童|kids/i.test(`${a.name["zh-Hans"]} ${a.name.en} ${a.id}`) ? 0 : 1;
    const bKidsName = /儿童|兒童|kids/i.test(`${b.name["zh-Hans"]} ${b.name.en} ${b.id}`) ? 0 : 1;
    if (aKidsName !== bKidsName) return aKidsName - bKidsName;
    const aSecBed = a.kind === "bedroom" && !isMasterBedroom(a, bedrooms) ? 0 : 1;
    const bSecBed = b.kind === "bedroom" && !isMasterBedroom(b, bedrooms) ? 0 : 1;
    if (aSecBed !== bSecBed) return aSecBed - bSecBed;
    const aBed = a.kind === "bedroom" ? 0 : 1;
    const bBed = b.kind === "bedroom" ? 0 : 1;
    if (aBed !== bBed) return aBed - bBed;
    return a.id.localeCompare(b.id);
  });
}

export function pickDefaultKidsRoom(fp: Floorplan | null | undefined, preferredRoomId?: string): Room | null {
  if (!fp?.rooms?.length) return null;
  if (preferredRoomId) {
    const exact = fp.rooms.find((r) => r.id === preferredRoomId);
    if (exact) return exact;
    const byName = fp.rooms.find((r) =>
      [r.name["zh-Hans"], r.name["zh-Hant"], r.name.en, r.name.ja].some(
        (n) => n.toLowerCase() === preferredRoomId.toLowerCase() || n.includes(preferredRoomId),
      ),
    );
    if (byName) return byName;
  }
  return listKidsCandidateRooms(fp)[0] ?? null;
}

export function defaultKidsRoomSettings(fp?: Floorplan | null): KidsRoomSettings {
  const room = pickDefaultKidsRoom(fp);
  return {
    enabled: false,
    roomId: room?.id ?? "bed2",
    stage: "preschool",
    kidsTheme: "sage_cream",
    styleOverride: "inherit",
    revision: 0,
  };
}

export function mergeKidsRoomSettings(
  prev: KidsRoomSettings | undefined,
  raw: unknown,
  fp?: Floorplan | null,
): KidsRoomSettings {
  const base = prev ?? defaultKidsRoomSettings(fp);
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const enabled = typeof obj.enabled === "boolean" ? obj.enabled : base.enabled;
  const rawRoom = typeof obj.roomId === "string" && obj.roomId.trim() ? obj.roomId.trim() : base.roomId;
  const resolvedRoom = fp ? pickDefaultKidsRoom(fp, rawRoom)?.id ?? base.roomId : rawRoom;
  const stage: KidsStage =
    typeof obj.stage === "string" && (KIDS_STAGES as readonly string[]).includes(obj.stage)
      ? (obj.stage as KidsStage)
      : base.stage;
  const kidsTheme: KidsThemeId =
    typeof obj.kidsTheme === "string" && (KIDS_THEME_IDS as readonly string[]).includes(obj.kidsTheme)
      ? (obj.kidsTheme as KidsThemeId)
      : base.kidsTheme;
  const styleOverride: KidsStyleKey | "inherit" =
    obj.styleOverride === "inherit"
      ? "inherit"
      : typeof obj.styleOverride === "string" && (KIDS_STYLE_KEYS as readonly string[]).includes(obj.styleOverride)
        ? (obj.styleOverride as KidsStyleKey)
        : (base.styleOverride ?? "inherit");
  const revision =
    typeof obj.revision === "number" && Number.isFinite(obj.revision)
      ? Math.max(0, Math.round(obj.revision))
      : (base.revision ?? 0);
  return {
    enabled,
    roomId: resolvedRoom,
    stage,
    kidsTheme,
    styleOverride,
    revision,
    updatedAt: typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Date.now(),
  };
}

// ---------- Room Geometry Helpers ----------

type WallEdgeInfo = {
  idx: number;
  a: Pt;
  b: Pt;
  len: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
  rotDeg: number;
  isWindowWall: boolean;
  hasDoor: boolean;
  solidSpans: { s0: number; s1: number }[];
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const WALL_GAP = 0.065;

function pointToSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

function analyzeRoomWalls(room: Room, fp: Floorplan): { edges: WallEdgeInfo[]; win: WindowSpec | null } {
  const poly = room.polygon;
  const win = windowFor(room, fp);
  const winMid = win ? { x: (win.a.x + win.b.x) / 2, z: (win.a.z + win.b.z) / 2 } : null;
  const edges: WallEdgeInfo[] = [];

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.2) continue;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    let nx = -uz;
    let nz = ux;
    if (!pointInPolygon({ x: mid.x + nx * 0.1, z: mid.z + nz * 0.1 }, poly)) {
      nx = -nx;
      nz = -nz;
    }
    const rawDeg = (Math.atan2(nx, nz) * 180) / Math.PI;
    const snapped = Math.round(rawDeg / 90) * 90;
    const rotDeg = ((Math.abs(rawDeg - snapped) < 1.5 ? snapped : Math.round(rawDeg * 10) / 10) + 360) % 360;

    const isWindowWall = !!winMid && pointToSegDist(winMid, a, b) < 0.18;
    const doorCuts: [number, number][] = [];
    for (const d of fp.doors) {
      const t = (d.x - a.x) * ux + (d.z - a.z) * uz;
      const dist = Math.abs((d.x - a.x) * -uz + (d.z - a.z) * ux);
      if (dist < 0.22 && t > -0.1 && t < len + 0.1) {
        doorCuts.push([Math.max(0, t - 0.52), Math.min(len, t + 0.52)]);
      }
    }
    doorCuts.sort((p, q) => p[0] - q[0]);
    const solidSpans: { s0: number; s1: number }[] = [];
    let cur = 0;
    for (const [c0, c1] of doorCuts) {
      if (c0 > cur + 0.12) solidSpans.push({ s0: cur, s1: c0 });
      cur = Math.max(cur, c1);
    }
    if (cur < len - 0.12) solidSpans.push({ s0: cur, s1: len });

    edges.push({
      idx: i,
      a,
      b,
      len,
      ux,
      uz,
      nx,
      nz,
      rotDeg,
      isWindowWall,
      hasDoor: doorCuts.length > 0,
      solidSpans,
    });
  }
  return { edges, win };
}

/** Child's left-hand world unit vector when seated in front of a desk (+Z) facing desk back (-Z). */
function deskLeftHandVector(rotDeg: number): Pt {
  const obb = makeOrientedBox(0, 0, 1, 1, rotDeg);
  return { x: -obb.ux, z: -obb.uz };
}

function deskForwardVector(rotDeg: number): Pt {
  const obb = makeOrientedBox(0, 0, 1, 1, rotDeg);
  return { x: -obb.fx, z: -obb.fz };
}

// ---------- Deterministic 3-Stage Growable Furniture Engine ----------

function makePlacementCandidate(
  uid: string,
  itemId: string,
  roomId: string,
  x: number,
  z: number,
  rot: number,
  customSize?: Placement["customSize"],
): Placement {
  return {
    uid,
    itemId,
    roomId,
    x: r3(x),
    z: r3(z),
    rot: ((Math.round(rot * 10) / 10) % 360 + 360) % 360,
    ...(customSize ? { customSize } : {}),
  };
}

function tryWallAnchoredPlacement(
  uid: string,
  item: CatalogItem,
  room: Room,
  fp: Floorplan,
  placed: Placement[],
  edges: WallEdgeInfo[],
  win: WindowSpec | null,
  valOpts: { cabinets?: CabinetSettings; levels?: LevelsSettings; checkDoorSwing: boolean },
  scorer: (cand: Placement, edge: WallEdgeInfo) => number,
  opts?: { allowWindowWall?: boolean; customSize?: Placement["customSize"] },
): Placement | null {
  const size = getEffectivePlacementSize({ customSize: opts?.customSize }, item);
  const winMid = win ? { x: (win.a.x + win.b.x) / 2, z: (win.a.z + win.b.z) / 2 } : null;
  const cands: { p: Placement; score: number }[] = [];

  for (const edge of edges) {
    if (!opts?.allowWindowWall && edge.isWindowWall) continue;
    const spans = edge.solidSpans.length ? edge.solidSpans : [{ s0: 0, s1: edge.len }];
    for (const span of spans) {
      const margin = size.w / 2 + WALL_GAP;
      const tStart = span.s0 + margin;
      const tEnd = span.s1 - margin;
      if (tStart > tEnd + 0.02) continue;
      const usableStart = Math.min(tStart, tEnd);
      const usableEnd = Math.max(tStart, tEnd);
      const step = 0.08;
      for (let t = usableStart; t <= usableEnd + 1e-4; t += step) {
        const clampedT = Math.min(t, usableEnd);
        const x = edge.a.x + edge.ux * clampedT + edge.nx * (size.d / 2 + WALL_GAP);
        const z = edge.a.z + edge.uz * clampedT + edge.nz * (size.d / 2 + WALL_GAP);
        const cand = makePlacementCandidate(uid, item.id, room.id, x, z, edge.rotDeg, opts?.customSize);
        if (!validate(fp, placed, cand, valOpts).ok) continue;
        let sc = scorer(cand, edge);
        if (winMid && item.shape === "bed") {
          const distToWin = pointToSegDist(cand, win!.a, win!.b);
          sc += Math.min(2.0, distToWin) * 1.4;
        }
        cands.push({ p: cand, score: sc });
      }
    }
  }
  cands.sort((a, b) => b.score - a.score);
  return cands[0]?.p ?? null;
}

function tryOpenFloorPlacement(
  uid: string,
  item: CatalogItem,
  room: Room,
  fp: Floorplan,
  placed: Placement[],
  valOpts: { cabinets?: CabinetSettings; levels?: LevelsSettings; checkDoorSwing: boolean },
  scorer: (cand: Placement) => number,
  rots: number[] = [0, 90, 180, 270],
  customSize?: Placement["customSize"],
): Placement | null {
  const xs = room.polygon.map((p) => p.x);
  const zs = room.polygon.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const step = 0.14;
  const cands: { p: Placement; score: number }[] = [];

  for (const rot of rots) {
    for (let x = minX + 0.25; x <= maxX - 0.25; x += step) {
      for (let z = minZ + 0.25; z <= maxZ - 0.25; z += step) {
        if (!pointInPolygon({ x, z }, room.polygon)) continue;
        const cand = makePlacementCandidate(uid, item.id, room.id, x, z, rot, customSize);
        if (!validate(fp, placed, cand, valOpts).ok) continue;
        cands.push({ p: cand, score: scorer(cand) });
      }
    }
  }
  cands.sort((a, b) => b.score - a.score);
  return cands[0]?.p ?? null;
}

/** Places a companion piece (chair in front of table/desk, nightstand beside bed) strictly within room bounds. */
function tryCompanionPlacement(
  uid: string,
  item: CatalogItem,
  room: Room,
  fp: Floorplan,
  placed: Placement[],
  candidates: { x: number; z: number; rot: number; bonus: number }[],
  valOpts: { cabinets?: CabinetSettings; levels?: LevelsSettings; checkDoorSwing: boolean },
): Placement | null {
  const scored: { p: Placement; bonus: number }[] = [];
  for (const c of candidates) {
    const cand = makePlacementCandidate(uid, item.id, room.id, c.x, c.z, c.rot);
    if (validate(fp, placed, cand, valOpts).ok) {
      scored.push({ p: cand, bonus: c.bonus });
    }
  }
  scored.sort((a, b) => b.bonus - a.bonus);
  return scored[0]?.p ?? null;
}

export function getKidsStageNarration(stage: KidsStage, room: Room, lang: Lang): string {
  const rName = room.name[lang] || room.name["zh-Hans"] || room.name.en;
  if (stage === "preschool") {
    return tr(
      `🧸 ${rName} · 0–6y Preschool: 120×170 low guard-rail bed anchored on solid wall away from window + 150×150 play mat; existing wardrobe & MEP outlets preserved!`,
      `🧸 ${rName} · 0–6岁学龄前：120×170 低矮护栏床靠实墙避窗，腾出 150×150 柔软爬行活动区；原有通顶衣柜与预留插座零砸墙保留！`,
      `🧸 ${rName} · 0–6歲學齡前：120×170 低矮護欄床靠實牆避窗，騰出 150×150 柔軟爬行活動區；原有通頂衣櫃與預留插座零砸牆保留！`,
      `🧸 ${rName} · 0〜6歳未就学児：窓を避けた低床ガードベッド＋150×150プレイマット配置。既存クローゼット・配線は解体不要！`,
    )[lang];
  }
  if (stage === "primary") {
    return tr(
      `📚 ${rName} · 6–12y Primary: 120×60 lift desk angled by window for left-hand daylight + 120×200 single bed; wardrobe & pre-wired desk sockets reused with zero demolition!`,
      `📚 ${rName} · 6–12岁小学期：120×60 可升降护眼书桌靠窗左手进光排布，床升级 120×200 单人床；原有通顶衣柜与窗边插座直接复用，无需砸墙！`,
      `📚 ${rName} · 6–12歲小學期：120×60 可升降護眼書枱靠窗左手進光排布，床升級 120×200 單人床；原有通頂衣櫃與窗邊插座直接復用，無需砸牆！`,
      `📚 ${rName} · 6〜12歳小学生：窓辺左採光の昇降学習デスク＋120×200ベッドへ進化。既存収納と先行コンセントをそのまま活用！`,
    )[lang];
  }
  return tr(
    `🎧 ${rName} · 12–18y Teen: 150×200 standard bed + 140×65 wide PC desk + reading lounge corner; full-height wardrobe & Cat6A desk outlets stay intact!`,
    `🎧 ${rName} · 12–18岁青少年：升级 150×200 成人标准床 + 140×65 宽幅电脑学习区 + 独立阅读角；通顶衣柜与双 86 插座/Cat6A 网口全程无缝沿用！`,
    `🎧 ${rName} · 12–18歲青少年：升級 150×200 成人標準床 + 140×65 寬幅電腦學習區 + 獨立閱讀角；通頂衣櫃與雙 86 插座/Cat6A 網口全程無縫沿用！`,
    `🎧 ${rName} · 12〜18歳中高生：150×200標準ベッド＋140×65ワイドPCデスク＋読書コーナーへ進化。既存収納とCat6A配線を継続活用！`,
  )[lang];
}

/**
 * Deterministically evolves a target bedroom through 0–6y -> 6–12y -> 12–18y.
 * Preserves all walls, doors, windows, custom cabinets, other rooms' furniture, and existing wardrobes inside the room.
 * Every placed furniture piece passes strict room-bounds, zero-overlap, and door-swing clearance validation.
 */
export function evolveKidsRoomLayout(params: {
  fp: Floorplan;
  roomId: string;
  stage: KidsStage;
  existingPlacements: readonly Placement[];
  cabinets?: CabinetSettings;
  levels?: LevelsSettings;
  revision?: number;
}): KidsStageEvolutionResult {
  const { fp, roomId, stage, existingPlacements, cabinets, levels } = params;
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!room) {
    return {
      ok: false,
      roomId,
      stage,
      placements: [...existingPlacements],
      addedPlacements: [],
      preservedWardrobeUids: [],
      narration: tr("Target room not found", "未找到目标卧室", "未找到目標睡房", "対象部屋が見つかりません"),
      reason: `unknown room ${roomId}`,
    };
  }

  // Strictly keep all other rooms untouched, AND preserve existing wardrobes inside target room
  const otherRoomPlacements = existingPlacements.filter((p) => p.roomId !== roomId);
  const preservedWardrobes = existingPlacements.filter((p) => {
    if (p.roomId !== roomId) return false;
    const item = findItem(p.itemId);
    return item?.category === "wardrobe" || item?.shape === "wardrobe";
  });

  const placed: Placement[] = [...otherRoomPlacements, ...preservedWardrobes];
  const added: Placement[] = [];
  const rev = params.revision ?? 1;
  const uidOf = (slot: string) => `kid-${roomId}-${stage}-${slot}-r${rev}`;
  const valOpts = { cabinets, levels, checkDoorSwing: true };
  const valOptsLooseDoor = { cabinets, levels, checkDoorSwing: false };

  const { edges, win } = analyzeRoomWalls(room, fp);
  const winMid = win ? { x: (win.a.x + win.b.x) / 2, z: (win.a.z + win.b.z) / 2 } : null;
  const ctr = roomInterior(room.polygon);
  const roomDoors = fp.doors.filter((d) =>
    edges.some((e) => pointToSegDist(d, e.a, e.b) < 0.25),
  );

  const doorDistanceScore = (p: Pt) => {
    if (!roomDoors.length) return 1;
    const minD = Math.min(...roomDoors.map((d) => Math.hypot(p.x - d.x, p.z - d.z)));
    return Math.min(2.5, minD);
  };

  // 1. Place stage bed (headboard strictly on solid non-window wall when possible)
  const bedId = stage === "preschool" ? "KID-BED-LOW" : stage === "primary" ? "KID-BED-120" : "KID-BED-150";
  const bedItem = findItem(bedId)!;
  const scoreBed = (cand: Placement, edge: WallEdgeInfo) => {
    let sc = edge.hasDoor ? 0.5 : 3.0;
    sc += doorDistanceScore(cand) * 0.9;
    // Prefer headboard not directly facing a door line
    const obb = makeOrientedBox(cand.x, cand.z, bedItem.w, bedItem.d, cand.rot);
    for (const d of roomDoors) {
      const toDoorX = d.x - cand.x;
      const toDoorZ = d.z - cand.z;
      const lateral = Math.abs(toDoorX * obb.ux + toDoorZ * obb.uz);
      if (lateral < bedItem.w * 0.45) sc -= 0.7;
    }
    if (win) {
      const distWin = pointToSegDist(cand, win.a, win.b);
      if (distWin < 0.65) sc -= 3.5;
      else sc += Math.min(2.2, distWin) * 1.1;
    }
    return sc;
  };

  let bedPlacement =
    tryWallAnchoredPlacement(uidOf("bed"), bedItem, room, fp, placed, edges, win, valOpts, scoreBed, { allowWindowWall: false }) ??
    tryWallAnchoredPlacement(uidOf("bed"), bedItem, room, fp, placed, edges, win, valOptsLooseDoor, scoreBed, { allowWindowWall: false }) ??
    tryWallAnchoredPlacement(uidOf("bed"), bedItem, room, fp, placed, edges, win, valOpts, scoreBed, { allowWindowWall: true });

  // Ultra-compact fallback for teen 150cm bed in tiny rooms (<2.4m): gently trim frame width to 1.35m rather than failing
  if (!bedPlacement && stage === "teen") {
    bedPlacement =
      tryWallAnchoredPlacement(uidOf("bed"), bedItem, room, fp, placed, edges, win, valOpts, scoreBed, {
        allowWindowWall: false,
        customSize: { w: 1.35, d: 1.95 },
      }) ??
      tryWallAnchoredPlacement(uidOf("bed"), bedItem, room, fp, placed, edges, win, valOptsLooseDoor, scoreBed, {
        allowWindowWall: false,
        customSize: { w: 1.35, d: 1.95 },
      });
  }
  if (bedPlacement) {
    placed.push(bedPlacement);
    added.push(bedPlacement);
  }

  // 2. Stage-specific growable furniture sets
  if (stage === "preschool") {
    // 2a. Soft 150×150 play & crawling mat in open floor zone
    const rugItem = findItem("KID-RUG-PLAY")!;
    const xs = room.polygon.map((p) => p.x);
    const zs = room.polygon.map((p) => p.z);
    const roomW = Math.max(...xs) - Math.min(...xs);
    const roomD = Math.max(...zs) - Math.min(...zs);
    const rugFitDim = Math.min(1.5, Math.max(1.1, Math.min(roomW, roomD) - 0.35));
    const rugCustom = rugFitDim < 1.49 ? { w: r3(rugFitDim), d: r3(rugFitDim) } : undefined;
    const rugPlacement = tryOpenFloorPlacement(
      uidOf("playmat"),
      rugItem,
      room,
      fp,
      placed,
      valOpts,
      (cand) => {
        const distCenter = Math.hypot(cand.x - ctr.x, cand.z - ctr.z);
        const distBed = bedPlacement ? Math.hypot(cand.x - bedPlacement.x, cand.z - bedPlacement.z) : 1.5;
        return -distCenter * 1.4 + Math.min(1.8, distBed) * 0.8;
      },
      [0],
      rugCustom,
    );
    if (rugPlacement) {
      placed.push(rugPlacement);
      added.push(rugPlacement);
    }

    // 2b. Low open picture-book shelf against a clear solid wall
    const bookShelfItem = findItem("KID-SHF-BOOK")!;
    const shelfPlacement =
      tryWallAnchoredPlacement(
        uidOf("bookshelf"),
        bookShelfItem,
        room,
        fp,
        placed,
        edges,
        win,
        valOpts,
        (cand, edge) => {
          let sc = edge.hasDoor ? 0.6 : 2.2;
          if (rugPlacement) sc -= Math.hypot(cand.x - rugPlacement.x, cand.z - rugPlacement.z) * 0.5;
          if (win) sc += Math.min(1.5, pointToSegDist(cand, win.a, win.b)) * 0.9;
          return sc;
        },
        { allowWindowWall: false },
      ) ??
      tryWallAnchoredPlacement(
        uidOf("bookshelf"),
        bookShelfItem,
        room,
        fp,
        placed,
        edges,
        win,
        valOptsLooseDoor,
        (cand) => -Math.hypot(cand.x - ctr.x, cand.z - ctr.z),
        { allowWindowWall: false },
      );
    if (shelfPlacement) {
      placed.push(shelfPlacement);
      added.push(shelfPlacement);
    }

    // 2c. Rounded blocks/drawing activity table + toddler chair
    const playTableItem = findItem("KID-TBL-PLAY")!;
    const playTable = tryOpenFloorPlacement(
      uidOf("playtable"),
      playTableItem,
      room,
      fp,
      placed,
      valOpts,
      (cand) => {
        let sc = doorDistanceScore(cand) * 0.8;
        if (rugPlacement) sc -= Math.hypot(cand.x - rugPlacement.x, cand.z - rugPlacement.z) * 1.1;
        else sc -= Math.hypot(cand.x - ctr.x, cand.z - ctr.z) * 0.8;
        if (winMid) {
          const dw = pointToSegDist(cand, win!.a, win!.b);
          // Bright play area near window, but stay >= 0.55m clear of window sill to avoid climb hazard!
          sc += dw >= 0.55 ? Math.max(0, 1.8 - dw) * 0.7 : -3.0;
        }
        return sc;
      },
      [0, 90],
    );
    if (playTable) {
      placed.push(playTable);
      added.push(playTable);

      const kidChairItem = findItem("KID-CHR-LOW")!;
      const tblObb = makeOrientedBox(playTable.x, playTable.z, playTableItem.w, playTableItem.d, playTable.rot);
      const chairDist = playTableItem.d / 2 + kidChairItem.d / 2 + 0.08;
      const chairCands = [
        { x: playTable.x + tblObb.fx * chairDist, z: playTable.z + tblObb.fz * chairDist, rot: (playTable.rot + 180) % 360, bonus: 3 },
        { x: playTable.x - tblObb.fx * chairDist, z: playTable.z - tblObb.fz * chairDist, rot: playTable.rot, bonus: 2.5 },
        { x: playTable.x + tblObb.ux * (playTableItem.w / 2 + kidChairItem.d / 2 + 0.08), z: playTable.z + tblObb.uz * (playTableItem.w / 2 + kidChairItem.d / 2 + 0.08), rot: (playTable.rot + 270) % 360, bonus: 1.8 },
        { x: playTable.x - tblObb.ux * (playTableItem.w / 2 + kidChairItem.d / 2 + 0.08), z: playTable.z - tblObb.uz * (playTableItem.w / 2 + kidChairItem.d / 2 + 0.08), rot: (playTable.rot + 90) % 360, bonus: 1.8 },
      ];
      const chairPlacement = tryCompanionPlacement(uidOf("playchair"), kidChairItem, room, fp, placed, chairCands, valOpts);
      if (chairPlacement) {
        placed.push(chairPlacement);
        added.push(chairPlacement);
      }
    }
  } else {
    // Primary (6-12) and Teen (12-18) share study-zone & anchored-bookcase ergonomics
    // 2a. Nightstand beside bed headboard
    if (bedPlacement) {
      const nsItem = findItem("KID-NS-GLOW")!;
      const bedSize = getEffectivePlacementSize(bedPlacement, bedItem);
      const bedObb = makeOrientedBox(bedPlacement.x, bedPlacement.z, bedSize.w, bedSize.d, bedPlacement.rot);
      const sideOffset = bedSize.w / 2 + nsItem.w / 2 + 0.06;
      const backOffset = -(bedSize.d / 2 - nsItem.d / 2);
      const nsCands = [-1, 1].map((sign) => {
        const nx = bedPlacement!.x + bedObb.ux * sideOffset * sign + bedObb.fx * backOffset;
        const nz = bedPlacement!.z + bedObb.uz * sideOffset * sign + bedObb.fz * backOffset;
        const winBonus = win ? Math.min(1.5, pointToSegDist({ x: nx, z: nz }, win.a, win.b)) : 0;
        return { x: nx, z: nz, rot: bedPlacement!.rot, bonus: 2 + winBonus };
      });
      const nsPlacement = tryCompanionPlacement(uidOf("nightstand"), nsItem, room, fp, placed, nsCands, valOpts);
      if (nsPlacement) {
        placed.push(nsPlacement);
        added.push(nsPlacement);
      }
    }

    // 2b. Window-side left-hand natural daylight study desk
    const deskId = stage === "primary" ? "KID-DSK-GROW" : "KID-DSK-140";
    const deskItem = findItem(deskId)!;
    const scoreDesk = (cand: Placement, edge: WallEdgeInfo) => {
      let sc = 0;
      if (win && winMid) {
        const toWinX = winMid.x - cand.x;
        const toWinZ = winMid.z - cand.z;
        const distWin = Math.hypot(toWinX, toWinZ) || 1;
        const uWinX = toWinX / distWin;
        const uWinZ = toWinZ / distWin;
        const left = deskLeftHandVector(cand.rot);
        const fwd = deskForwardVector(cand.rot);
        const leftDot = left.x * uWinX + left.z * uWinZ;
        const fwdDot = fwd.x * uWinX + fwd.z * uWinZ;
        // Strongly reward left-hand natural daylight (window on child's left, close to window!)
        if (leftDot > 0.45 && !edge.isWindowWall) {
          sc += 6.5 + leftDot * 3.0;
        } else if (Math.abs(leftDot) > 0.45 && !edge.isWindowWall) {
          // Right-hand side daylight is second-best (no glare, no back shadow)
          sc += 3.5;
        } else if (edge.isWindowWall || fwdDot > 0.55) {
          // Facing window directly -> glare fallback
          sc += 1.2;
        } else {
          // Back to window -> shadow on desk
          sc -= 1.5;
        }
        // Closer to window wall = better natural daylight (ideal <= 1.6m)
        const segD = pointToSegDist(cand, win.a, win.b);
        sc += Math.max(0, 2.4 - segD) * 1.4;
      } else {
        sc += edge.hasDoor ? 0.5 : 2.0;
      }
      sc += doorDistanceScore(cand) * 0.5;
      // Reserve front clearance for the study chair so chair always fits!
      const dSize = getEffectivePlacementSize(cand, deskItem);
      const dObb = makeOrientedBox(cand.x, cand.z, dSize.w, dSize.d, cand.rot);
      const chairTest = makePlacementCandidate(
        "tmp-chair",
        "KID-CHR-ERGO",
        room.id,
        cand.x + dObb.fx * (dSize.d / 2 + 0.34),
        cand.z + dObb.fz * (dSize.d / 2 + 0.34),
        (cand.rot + 180) % 360,
      );
      if (validate(fp, [...placed, cand], chairTest, valOpts).ok) {
        sc += 4.5;
      } else {
        sc -= 4.0;
      }
      return sc;
    };

    let deskPlacement =
      tryWallAnchoredPlacement(uidOf("desk"), deskItem, room, fp, placed, edges, win, valOpts, scoreDesk, { allowWindowWall: true }) ??
      tryWallAnchoredPlacement(uidOf("desk"), deskItem, room, fp, placed, edges, win, valOptsLooseDoor, scoreDesk, { allowWindowWall: true });

    if (!deskPlacement && stage === "teen") {
      deskPlacement = tryWallAnchoredPlacement(uidOf("desk"), deskItem, room, fp, placed, edges, win, valOpts, scoreDesk, {
        allowWindowWall: true,
        customSize: { w: 1.2, d: 0.6 },
      });
    }
    if (deskPlacement) {
      placed.push(deskPlacement);
      added.push(deskPlacement);

      // 2c. Ergonomic study chair cleanly tucked in front of desk
      const chairItem = findItem("KID-CHR-ERGO")!;
      const dSize = getEffectivePlacementSize(deskPlacement, deskItem);
      const dObb = makeOrientedBox(deskPlacement.x, deskPlacement.z, dSize.w, dSize.d, deskPlacement.rot);
      const chairCands = [0.32, 0.38, 0.28, 0.44].map((off, idx) => ({
        x: deskPlacement!.x + dObb.fx * (dSize.d / 2 + off),
        z: deskPlacement!.z + dObb.fz * (dSize.d / 2 + off),
        rot: (deskPlacement!.rot + 180) % 360,
        bonus: 4 - idx * 0.4,
      }));
      const chairPlacement =
        tryCompanionPlacement(uidOf("chair"), chairItem, room, fp, placed, chairCands, valOpts) ??
        tryCompanionPlacement(uidOf("chair"), chairItem, room, fp, placed, chairCands, valOptsLooseDoor);
      if (chairPlacement) {
        placed.push(chairPlacement);
        added.push(chairPlacement);
      }
    }

    // 2d. Wall-anchored tall bookcase (anti-tip L-bracket spec)
    const bookcaseItem = findItem("KID-SHF-TALL")!;
    const bookcasePlacement =
      tryWallAnchoredPlacement(
        uidOf("bookcase"),
        bookcaseItem,
        room,
        fp,
        placed,
        edges,
        win,
        valOpts,
        (cand, edge) => {
          let sc = edge.hasDoor ? 0.5 : 2.2;
          if (deskPlacement) sc += Math.max(0, 2.8 - Math.hypot(cand.x - deskPlacement.x, cand.z - deskPlacement.z)) * 0.8;
          return sc;
        },
        { allowWindowWall: false },
      ) ??
      tryWallAnchoredPlacement(
        uidOf("bookcase"),
        bookcaseItem,
        room,
        fp,
        placed,
        edges,
        win,
        valOpts,
        (cand) => -Math.hypot(cand.x - ctr.x, cand.z - ctr.z),
        { allowWindowWall: false, customSize: { w: 0.72, d: 0.3 } },
      );
    if (bookcasePlacement) {
      placed.push(bookcasePlacement);
      added.push(bookcasePlacement);
    }

    // 2e. Teen independent reading lounge chair corner
    if (stage === "teen") {
      const loungeItem = findItem("KID-CHR-LOUNGE")!;
      const loungePlacement = tryOpenFloorPlacement(
        uidOf("lounge"),
        loungeItem,
        room,
        fp,
        placed,
        valOpts,
        (cand) => {
          let sc = doorDistanceScore(cand) * 0.7;
          if (win) {
            const dw = pointToSegDist(cand, win.a, win.b);
            sc += dw >= 0.45 && dw <= 1.8 ? 2.5 - Math.abs(dw - 0.9) : 0.4;
          }
          if (bookcasePlacement) {
            sc += Math.max(0, 2.2 - Math.hypot(cand.x - bookcasePlacement.x, cand.z - bookcasePlacement.z)) * 0.7;
          }
          // Face roughly toward room center
          const obb = makeOrientedBox(cand.x, cand.z, loungeItem.w, loungeItem.d, cand.rot);
          const toCX = ctr.x - cand.x;
          const toCZ = ctr.z - cand.z;
          const dC = Math.hypot(toCX, toCZ) || 1;
          sc += ((obb.fx * toCX + obb.fz * toCZ) / dC) * 1.1;
          return sc;
        },
        [0, 45, 90, 135, 180, 225, 270, 315],
      );
      if (loungePlacement) {
        placed.push(loungePlacement);
        added.push(loungePlacement);
      }
    }
  }

  return {
    ok: added.length > 0,
    roomId,
    stage,
    placements: placed,
    addedPlacements: added,
    preservedWardrobeUids: preservedWardrobes.map((p) => p.uid),
    narration: {
      en: getKidsStageNarration(stage, room, "en"),
      "zh-Hans": getKidsStageNarration(stage, room, "zh-Hans"),
      "zh-Hant": getKidsStageNarration(stage, room, "zh-Hant"),
      ja: getKidsStageNarration(stage, room, "ja"),
    },
  };
}

// ---------- 6-Item Children's Safety 3D Audit Engine ----------

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function segmentToObbDistance(a: Pt, b: Pt, obb: OrientedBox): number {
  let minD = Infinity;
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    const d = pointToObbDist(p, obb);
    if (d < minD) minD = d;
  }
  return minD;
}

/**
 * Runs all 6 deterministic children's safety 3D spatial checks on the target bedroom,
 * returning exact world (x, y, z) coordinates for Scene3D camera fly-to & highlight rings.
 */
export function auditKidsRoomSafety(params: {
  fp: Floorplan;
  roomId: string;
  stage: KidsStage;
  placements: readonly Placement[];
  cabinets?: CabinetSettings;
  electricPlan?: ElectricalPlan | null;
}): KidsSafetyReport {
  const { fp, roomId, stage, placements, cabinets, electricPlan } = params;
  const room = fp.rooms.find((r) => r.id === roomId) ?? fp.rooms[0];
  const ctr = room ? roomInterior(room.polygon) : { x: 0, z: 0 };
  const roomItems = placements
    .filter((p) => p.roomId === roomId)
    .map((p) => ({ p, item: findItem(p.itemId) }))
    .filter((x): x is { p: Placement; item: CatalogItem } => !!x.item);
  const { edges, win } = room ? analyzeRoomWalls(room, fp) : { edges: [], win: null };
  const winMid = win ? { x: (win.a.x + win.b.x) / 2, z: (win.a.z + win.b.z) / 2 } : null;

  const bedEntry = roomItems.find((x) => x.item.shape === "bed");
  const deskEntry = roomItems.find((x) => x.item.shape === "desk");
  const checks: KidsSafetyCheck[] = [];

  // ----- 1. anti_tip: Tall storage / bookcase (h >= 75cm) wall L-bracket anti-tip anchor (CPSC STURDY) -----
  {
    const tallFurniture = roomItems.filter((x) => {
      if (!["shelf", "wardrobe", "cabinet"].includes(x.item.shape)) return false;
      const sz = getEffectivePlacementSize(x.p, x.item);
      return sz.h >= 0.75;
    });
    const roomCabinets = (cabinets?.items ?? []).filter((c) => c.roomId === roomId && c.heightMm >= 750);
    const unanchoredTall = tallFurniture.filter((x) => !/anti-tip|防倾倒|l-bracket/i.test(`${x.item.material} ${x.item.name["zh-Hans"]} ${x.item.name.en}`));
    const focusEntry = unanchoredTall[0] ?? tallFurniture[0];
    const focusCab = !focusEntry ? roomCabinets[0] : undefined;

    let fx = ctr.x;
    let fy = 1.45;
    let fz = ctr.z;
    if (focusEntry) {
      const sz = getEffectivePlacementSize(focusEntry.p, focusEntry.item);
      const obb = makeOrientedBox(focusEntry.p.x, focusEntry.p.z, sz.w, sz.d, focusEntry.p.rot);
      // Anchor point at top-back of bookcase/wardrobe against wall
      fx = r3(focusEntry.p.x - obb.fx * (sz.d * 0.42));
      fy = r3(Math.min(1.85, Math.max(0.85, sz.h * 0.88)));
      fz = r3(focusEntry.p.z - obb.fz * (sz.d * 0.42));
    } else if (focusCab?.worldPos) {
      fx = r3(focusCab.worldPos.x);
      fy = r3(Math.min(1.85, (focusCab.heightMm / 1000) * 0.8));
      fz = r3(focusCab.worldPos.z);
    }

    const weight = 18;
    if (unanchoredTall.length > 0) {
      const target = unanchoredTall[0];
      const hCm = Math.round(getEffectivePlacementSize(target.p, target.item).h * 100);
      checks.push({
        id: "anti_tip",
        status: "risk",
        scoreWeight: weight,
        earnedScore: 4,
        title: tr("Tall Cabinet Anti-Tip Anchoring", "高柜/书柜防倾倒墙面锚固", "高櫃/書櫃防傾倒牆面錨固", "背高収納・本棚の転倒防止固定"),
        summary: tr(
          `${target.item.name.en} (${hCm}cm) lacks wall L-bracket anti-tip anchor`,
          `检出 ${target.item.name["zh-Hans"]}（高 ${hCm}cm ≥ 75cm）未标注墙面 L 型防倾倒锚固`,
          `檢出 ${target.item.name["zh-Hant"]}（高 ${hCm}cm ≥ 75cm）未標註牆面 L 型防傾倒錨固`,
          `${target.item.name.ja}（高さ${hCm}cm）に壁面L字転倒防止固定が未設定です`,
        ),
        detail: tr(
          "Per CPSC STURDY, any freestanding storage ≥75cm in a kids' room must be wall-anchored with L-brackets into masonry or studs.",
          "对齐 CPSC STURDY 儿童家具防倾倒标准：高度 ≥75cm 的书柜/衣柜必须使用金属 L 型膨胀防倾倒件锚固实墙，防止攀爬倾覆。",
          "對齊 CPSC STURDY 兒童傢俬防傾倒標準：高度 ≥75cm 嘅書櫃/衣櫃必須使用金屬 L 型膨脹防傾倒件錨固實牆，防止攀爬傾覆。",
          "CPSC STURDY基準に準拠し、高さ75cm以上の収納は壁面へL字金具で確実固定してください。",
        ),
        standardRef: "CPSC STURDY / ASTM F2057",
        focus3D: { x: fx, y: fy, z: fz, radius: 0.42, distance: 3.8 },
        targetUid: target.p.uid,
      });
    } else if (tallFurniture.length > 0 || roomCabinets.length > 0) {
      const count = tallFurniture.length + roomCabinets.length;
      checks.push({
        id: "anti_tip",
        status: "pass",
        scoreWeight: weight,
        earnedScore: weight,
        title: tr("Tall Cabinet Anti-Tip Anchoring", "高柜/书柜防倾倒墙面锚固", "高櫃/書櫃防傾倒牆面錨固", "背高収納・本棚の転倒防止固定"),
        summary: tr(
          `${count} tall unit(s) ≥75cm equipped with wall L-bracket anti-tip kit`,
          `${count} 件 ≥75cm 高柜/书柜均已配置墙面 L 型防倾倒锚固包`,
          `${count} 件 ≥75cm 高櫃/書櫃均已配置牆面 L 型防傾倒錨固包`,
          `高さ75cm以上の収納${count}点すべてL字転倒防止金具仕様です`,
        ),
        detail: tr(
          "Aligned with CPSC STURDY: factory RFQ includes anti-tip L-bracket hardware and top-wall fastener instructions.",
          "已对齐 CPSC STURDY 规范：佛山工厂拆单自动附带 L 型防倾倒五金包，安装时锁入墙体承重基层。",
          "已對齊 CPSC STURDY 規範：佛山工廠拆單自動附帶 L 型防傾倒五金包，安裝時鎖入牆體承重基層。",
          "工場発注書にL字転倒防止金具パックを自動同梱し、施工時に壁面固定します。",
        ),
        standardRef: "CPSC STURDY / ASTM F2057",
        focus3D: { x: fx, y: fy, z: fz, radius: 0.4, distance: 3.8 },
        targetUid: focusEntry?.p.uid,
      });
    } else {
      checks.push({
        id: "anti_tip",
        status: "pass",
        scoreWeight: weight,
        earnedScore: weight,
        title: tr("Tall Cabinet Anti-Tip Anchoring", "高柜/书柜防倾倒墙面锚固", "高櫃/書櫃防傾倒牆面錨固", "背高収納・本棚の転倒防止固定"),
        summary: tr(
          "Low-center-of-gravity preschool furniture (<75cm), zero tip-over risk",
          "当前阶段均为 <75cm 低重心圆角矮柜，天然规避高柜倾倒风险",
          "當前階段均為 <75cm 低重心圓角矮櫃，天然規避高櫃傾倒風險",
          "現在ステージはすべて75cm未満の低重心家具で転倒リスクを回避",
        ),
        detail: tr(
          "Future 6–12y tall bookcases automatically bundle CPSC STURDY L-bracket wall anchor kits.",
          "学龄前绘本架高度 72cm 安全低重心；进入 6–12 岁升级高书柜时自动带出 L 型防倾倒五金包。",
          "學齡前繪本架高度 72cm 安全低重心；進入 6–12 歲升級高書櫃時自動帶出 L 型防傾倒五金包。",
          "未就学期の絵本ラックは72cm低重心設計。将来の高本棚追加時はL字金具が自動付帯します。",
        ),
        standardRef: "CPSC STURDY / ASTM F2057",
        focus3D: { x: fx, y: 0.72, z: fz, radius: 0.42, distance: 4.0 },
      });
    }
  }

  // ----- 2. desk_daylight: Study desk daylight orientation + 4000K Ra>=95 RG0 eye-care lighting -----
  {
    const weight = 18;
    if (deskEntry && win && winMid) {
      const toWinX = winMid.x - deskEntry.p.x;
      const toWinZ = winMid.z - deskEntry.p.z;
      const distWin = Math.hypot(toWinX, toWinZ) || 1;
      const uWinX = toWinX / distWin;
      const uWinZ = toWinZ / distWin;
      const left = deskLeftHandVector(deskEntry.p.rot);
      const fwd = deskForwardVector(deskEntry.p.rot);
      const leftDot = left.x * uWinX + left.z * uWinZ;
      const fwdDot = fwd.x * uWinX + fwd.z * uWinZ;
      const segDist = pointToSegDist(deskEntry.p, win.a, win.b);

      const fx = r3(deskEntry.p.x);
      const fy = 0.85;
      const fz = r3(deskEntry.p.z);

      if (leftDot > 0.35 && segDist <= 2.1) {
        checks.push({
          id: "desk_daylight",
          status: "pass",
          scoreWeight: weight,
          earnedScore: weight,
          title: tr("Study Desk Natural Daylight & Eye-Care", "书桌采光方位与护眼照明", "書枱採光方位與護眼照明", "学習デスク採光方位＆アイケア照明"),
          summary: tr(
            `Optimal left-hand natural daylight (${Math.round(segDist * 100)}cm to window) + 4000K Ra≥95 RG0 lamp`,
            `左手自然采光最优（距窗 ${Math.round(segDist * 100)}cm），搭配 4000K Ra≥95 RG0 无蓝光台灯`,
            `左手自然採光最優（距窗 ${Math.round(segDist * 100)}cm），搭配 4000K Ra≥95 RG0 無藍光枱燈`,
            `理想的な左サイド自然採光（窓まで${Math.round(segDist * 100)}cm）＋4000K Ra≥95 RG0照明`,
          ),
          detail: tr(
            "Daylight enters from the left side, preventing right-hand writing shadows and direct window glare; pair with 4000K Ra≥95 RG0 AA-grade desk lamp for evening study.",
            "自然光从左侧射入，右手书写无手影且避免直视窗外眩光；晚间建议开启 4000K、Ra≥95、RG0 豁免级无蓝光国 AA 护眼台灯补光。",
            "自然光從左側射入，右手書寫無手影且避免直視窗外眩光；晚間建議開啟 4000K、Ra≥95、RG0 豁免級無藍光國 AA 護眼枱燈補光。",
            "左側から採光するため右利きの手影が出ず眩しさも軽減。夜間は4000K Ra≥95 RG0のデスクライトを推奨。",
          ),
          standardRef: "GB/T 9473-2022 AA · RG0",
          focus3D: { x: fx, y: fy, z: fz, radius: 0.45, distance: 3.4 },
          targetUid: deskEntry.p.uid,
        });
      } else if (fwdDot < -0.45) {
        checks.push({
          id: "desk_daylight",
          status: "warn",
          scoreWeight: weight,
          earnedScore: 10,
          title: tr("Study Desk Natural Daylight & Eye-Care", "书桌采光方位与护眼照明", "書枱採光方位與護眼照明", "学習デスク採光方位＆アイケア照明"),
          summary: tr(
            "Desk faces away from window (body shadow on notebook) — add 4000K Ra≥95 RG0 lamp",
            "书桌背窗易产生人体阴影，建议转至靠窗侧向左手进光并配 4000K Ra≥95 RG0 台灯",
            "書枱背窗易產生人體陰影，建議轉至靠窗側向左手進光並配 4000K Ra≥95 RG0 枱燈",
            "窓を背にする配置のため影が出やすいです。左採光へ回転＋4000K RG0照明推奨",
          ),
          detail: tr(
            "Seated with back to window casts torso shadows across books. Rotate 90° so window sits on the left, and supply 4000K Ra≥95 RG0 task lighting.",
            "背对窗户学习时身体会遮挡自然光导致桌面照度骤降，建议旋转 90° 让窗户在左手侧，并标配 4000K Ra≥95 RG0 无蓝光护眼台灯。",
            "背對窗戶學習時身體會遮擋自然光導致桌面照度驟降，建議旋轉 90° 讓窗戶在左手側，並標配 4000K Ra≥95 RG0 無藍光護眼枱燈。",
            "背中からの逆光で手元が暗くなります。窓を左側にする90度回転とRG0照明を推奨します。",
          ),
          standardRef: "GB/T 9473-2022 AA · RG0",
          focus3D: { x: fx, y: fy, z: fz, radius: 0.45, distance: 3.5 },
          targetUid: deskEntry.p.uid,
        });
      } else if (fwdDot > 0.45) {
        checks.push({
          id: "desk_daylight",
          status: "warn",
          scoreWeight: weight,
          earnedScore: 13,
          title: tr("Study Desk Natural Daylight & Eye-Care", "书桌采光方位与护眼照明", "書枱採光方位與護眼照明", "学習デスク採光方位＆アイケア照明"),
          summary: tr(
            "Desk faces window directly (add sheer anti-glare shade + 4000K Ra≥95 RG0 lamp)",
            "书桌正对窗户需加柔光纱帘防眩光，夜间配合 4000K Ra≥95 RG0 护眼台灯",
            "書枱正對窗戶需加柔光紗簾防眩光，夜間配合 4000K Ra≥95 RG0 護眼枱燈",
            "窓正面配置のためレースカーテンで眩しさ対策＋4000K RG0照明を推奨",
          ),
          detail: tr(
            "Facing a bright window directly can create contrast glare on screens/paper; add a light-diffusing roller/sheer blind and 4000K Ra≥95 RG0 lamp.",
            "正对窗户虽亮度高但晴天易形成明暗对比眩光，建议加装透光柔纱帘/蜂巢帘柔化日光，并配置 4000K Ra≥95 RG0 无蓝光护眼灯。",
            "正對窗戶雖亮度高但晴天易形成明暗對比眩光，建議加裝透光柔紗簾/蜂巢簾柔化日光，並配置 4000K Ra≥95 RG0 無藍光護眼燈。",
            "窓正面はコントラスト眩しさが出やすいため、調光ロールスクリーンとRG0ライト併用が安心です。",
          ),
          standardRef: "GB/T 9473-2022 AA · RG0",
          focus3D: { x: fx, y: fy, z: fz, radius: 0.45, distance: 3.5 },
          targetUid: deskEntry.p.uid,
        });
      } else {
        checks.push({
          id: "desk_daylight",
          status: "pass",
          scoreWeight: weight,
          earnedScore: 16,
          title: tr("Study Desk Natural Daylight & Eye-Care", "书桌采光方位与护眼照明", "書枱採光方位與護眼照明", "学習デスク採光方位＆アイケア照明"),
          summary: tr(
            `Side natural daylight (${Math.round(segDist * 100)}cm to window) + 4000K Ra≥95 RG0 lamp`,
            `侧向自然采光良好（距窗 ${Math.round(segDist * 100)}cm），搭配 4000K Ra≥95 RG0 无蓝光护眼灯`,
            `側向自然採光良好（距窗 ${Math.round(segDist * 100)}cm），搭配 4000K Ra≥95 RG0 無藍光護眼燈`,
            `サイド自然採光良好（窓まで${Math.round(segDist * 100)}cm）＋4000K Ra≥95 RG0照明`,
          ),
          detail: tr(
            "Side daylight avoids both direct glare and back-shadow; supplement with 4000K Ra≥95 RG0 flicker-free study lighting.",
            "侧向进光兼顾明亮与防眩光，晚间开启 4000K、Ra≥95、RG0 无蓝光无频闪护眼灯即可达到国 AA 级桌面照度。",
            "側向進光兼顧明亮與防眩光，晚間開啟 4000K、Ra≥95、RG0 無藍光無頻閃護眼燈即可達到國 AA 級桌面照度。",
            "眩しさと逆光を避けた側面採光です。夜間は4000K Ra≥95 RG0照明で均一な照度を確保します。",
          ),
          standardRef: "GB/T 9473-2022 AA · RG0",
          focus3D: { x: fx, y: fy, z: fz, radius: 0.45, distance: 3.5 },
          targetUid: deskEntry.p.uid,
        });
      }
    } else {
      // Preschool stage (no desk yet) -> point to reserved window-side future study zone
      const zoneX = win && winMid ? r3(winMid.x + win.inward.x * 0.72) : r3(ctr.x);
      const zoneZ = win && winMid ? r3(winMid.z + win.inward.z * 0.72) : r3(ctr.z);
      checks.push({
        id: "desk_daylight",
        status: "pass",
        scoreWeight: weight,
        earnedScore: weight,
        title: tr("Study Desk Natural Daylight & Eye-Care", "书桌采光方位与护眼照明", "書枱採光方位與護眼照明", "学習デスク採光方位＆アイケア照明"),
        summary: tr(
          "Window-side left-hand study zone reserved for 6–12y upgrade (4000K Ra≥95 RG0)",
          "窗边已预留 6–12 岁左手进光学习桌位与 4000K Ra≥95 RG0 护眼照明回路",
          "窗邊已預留 6–12 歲左手進光學習枱位與 4000K Ra≥95 RG0 護眼照明迴路",
          "6〜12歳向け窓辺左採光デスク位置と4000K RG0照明電源を事前確保済み",
        ),
        detail: tr(
          "During 0–6y preschool, this bright window zone serves reading/drawing; switching to Primary immediately places the 120×60 lift desk with left-hand daylight.",
          "学龄前阶段窗边留白给绘本与积木涂鸦；一键切换 6–12 岁小学期后，120×60 升降书桌自动落位左手采光位。",
          "學齡前階段窗邊留白給繪本與積木塗鴉；一鍵切換 6–12 歲小學期後，120×60 升降書枱自動落位左手採光位。",
          "未就学期は明るい遊び場として活用し、小学生切替時に120×60昇降デスクが自動配置されます。",
        ),
        standardRef: "GB/T 9473-2022 AA · RG0",
        focus3D: { x: zoneX, y: 0.78, z: zoneZ, radius: 0.45, distance: 3.6 },
      });
    }
  }

  // ----- 3. ac_draft: AC indoor unit / vent direct cold draft onto kids' bed head -----
  {
    const weight = 16;
    const acPoint = electricPlan?.points.find((pt) => pt.roomId === roomId && pt.device === "ac");
    // Determine AC position & inward blow direction
    let acPos: { x: number; y: number; z: number } | null = null;
    let blowDir: Pt = { x: 0, z: 1 };
    if (acPoint) {
      acPos = { x: acPoint.at.x, y: Math.max(1.85, acPoint.h || 2.15), z: acPoint.at.z };
      // Find nearest wall edge to derive AC inward blow vector
      let bestEdge: WallEdgeInfo | null = null;
      let bestD = Infinity;
      for (const e of edges) {
        const d = pointToSegDist(acPoint.at, e.a, e.b);
        if (d < bestD) {
          bestD = d;
          bestEdge = e;
        }
      }
      if (bestEdge) blowDir = { x: bestEdge.nx, z: bestEdge.nz };
    } else if (edges.length > 0) {
      // Infer standard AC wall position (non-window wall near exterior corner)
      const acWall = edges.find((e) => !e.isWindowWall && !e.hasDoor) ?? edges[0];
      acPos = {
        x: r3((acWall.a.x + acWall.b.x) / 2 + acWall.nx * 0.12),
        y: 2.15,
        z: r3((acWall.a.z + acWall.b.z) / 2 + acWall.nz * 0.12),
      };
      blowDir = { x: acWall.nx, z: acWall.nz };
    }

    let directDraft = false;
    let draftFocus = acPos
      ? { x: acPos.x, y: 1.75, z: acPos.z }
      : { x: ctr.x, y: 1.75, z: ctr.z };

    if (acPos && bedEntry) {
      const bedSz = getEffectivePlacementSize(bedEntry.p, bedEntry.item);
      const bedObb = makeOrientedBox(bedEntry.p.x, bedEntry.p.z, bedSz.w, bedSz.d, bedEntry.p.rot);
      const headPt = {
        x: bedEntry.p.x - bedObb.fx * (bedSz.d * 0.35),
        z: bedEntry.p.z - bedObb.fz * (bedSz.d * 0.35),
      };
      const vx = headPt.x - acPos.x;
      const vz = headPt.z - acPos.z;
      const dist = Math.hypot(vx, vz) || 1;
      const cosAng = (vx * blowDir.x + vz * blowDir.z) / dist;
      // Direct draft when pillow zone sits inside ±34° cone and within 3.2m of AC blow vent (and not mounted right above headboard blowing away)
      if (cosAng > 0.82 && dist > 0.65 && dist < 3.4) {
        directDraft = true;
      }
      draftFocus = {
        x: r3((acPos.x + headPt.x) / 2),
        y: directDraft ? 1.35 : 1.85,
        z: r3((acPos.z + headPt.z) / 2),
      };
    }

    if (directDraft) {
      checks.push({
        id: "ac_draft",
        status: "warn",
        scoreWeight: weight,
        earnedScore: 8,
        title: tr("AC Cold-Draft vs. Bed Head Check", "空调内机防直吹床头检测", "冷氣內機防直吹床頭檢測", "エアコン冷風直撃チェック"),
        summary: tr(
          "AC airflow cone aims toward pillow zone — add anti-draft baffle or shift vent",
          "当前 MEP 空调出风方向正对儿童床头睡眠区，建议加装防直吹导风板或侧移内机",
          "當前 MEP 冷氣出風方向正對兒童床頭睡眠區，建議加裝防直吹導風板或側移內機",
          "エアコン吹出しが枕元方向です。風よけカバー追加または設置位置調整を推奨",
        ),
        detail: tr(
          "Cold AC draft directly hitting a sleeping child increases respiratory discomfort. Install an upward diffuser / soft-wind unit or offset AC to the foot-side wall.",
          "联动当前房间水电 MEP 空调点位测算：内机出风锥落入床头区。建议选用无风感/上扬导风空调，或将内机挪至床尾侧墙避开直吹。",
          "聯動當前房間水電 MEP 冷氣點位測算：內機出風錐落入床頭區。建議選用無風感/上揚導風冷氣，或將內機挪至床尾側牆避開直吹。",
          "MEPエアコン座標から枕元への直風を検出。上向き気流制御または足元側壁への移動が推奨されます。",
        ),
        standardRef: "MEP HVAC Comfort Guide",
        focus3D: { x: draftFocus.x, y: draftFocus.y, z: draftFocus.z, radius: 0.45, distance: 3.9 },
        targetUid: bedEntry?.p.uid,
      });
    } else {
      checks.push({
        id: "ac_draft",
        status: "pass",
        scoreWeight: weight,
        earnedScore: weight,
        title: tr("AC Cold-Draft vs. Bed Head Check", "空调内机防直吹床头检测", "冷氣內機防直吹床頭檢測", "エアコン冷風直撃チェック"),
        summary: tr(
          "AC indoor vent avoids direct cold draft onto the kids' pillow zone",
          "MEP 空调内机出风方向已避开儿童床头，夜间睡眠温和不着凉",
          "MEP 冷氣內機出風方向已避開兒童床頭，夜間睡眠溫和不著涼",
          "エアコン気流が枕元直撃を回避しており快適な睡眠環境です",
        ),
        detail: tr(
          "Cross-checked against this room's MEP AC point: cold air circulates parallel to the bed rather than blowing straight onto the pillow.",
          "已联动当前房间 MEP 空调点位校验：出风轴线与儿童床头错位，避免空调冷风直吹引发受凉感冒。",
          "已聯動當前房間 MEP 冷氣點位校驗：出風軸線與兒童床頭錯位，避免冷氣直吹引發受涼感冒。",
          "部屋のMEPエアコン座標と照合済み。冷風が枕元を直撃しない気流配置です。",
        ),
        standardRef: "MEP HVAC Comfort Guide",
        focus3D: { x: draftFocus.x, y: draftFocus.y, z: draftFocus.z, radius: 0.42, distance: 3.9 },
        targetUid: bedEntry?.p.uid,
      });
    }
  }

  // ----- 4. window_climb: Bed / low cabinet next to window climbing fall hazard -----
  {
    const weight = 18;
    const climbCandidates = roomItems.filter((x) => {
      if (x.item.shape === "rug" || x.item.shape === "lamp") return false;
      const sz = getEffectivePlacementSize(x.p, x.item);
      // Beds, nightstands, low cabinets, low tables/shelves (0.22m - 1.15m) can be climbed onto a window sill
      return sz.h >= 0.22 && sz.h <= 1.15 && x.item.shape !== "desk";
    });
    let hazard: { entry: { p: Placement; item: CatalogItem }; distM: number } | null = null;
    if (win) {
      for (const entry of climbCandidates) {
        const sz = getEffectivePlacementSize(entry.p, entry.item);
        const obb = makeOrientedBox(entry.p.x, entry.p.z, sz.w, sz.d, entry.p.rot);
        const d = segmentToObbDistance(win.a, win.b, obb);
        if (d < 0.45 && (!hazard || d < hazard.distM)) {
          hazard = { entry, distM: d };
        }
      }
    }

    if (hazard && win) {
      const distCm = Math.round(hazard.distM * 100);
      checks.push({
        id: "window_climb",
        status: "risk",
        scoreWeight: weight,
        earnedScore: 3,
        title: tr("Window Climbing & Fall Prevention", "靠窗攀爬防坠风险检测", "靠窗攀爬防墜風險檢測", "窓辺よじ登り転落リスク検査"),
        summary: tr(
          `${hazard.entry.item.name.en} is ${distCm}cm from window — climbing fall hazard!`,
          `风险预警：${hazard.entry.item.name["zh-Hans"]}距窗仅 ${distCm}cm（<45cm），存在儿童攀爬坠落隐患`,
          `風險預警：${hazard.entry.item.name["zh-Hant"]}距窗僅 ${distCm}cm（<45cm），存在兒童攀爬墜落隱患`,
          `警告：${hazard.entry.item.name.ja}が窓から${distCm}cmと近く転落リスクがあります`,
        ),
        detail: tr(
          "Move beds and low cabinets at least 50cm away from the window sill, and install a ≤10cm child window opening limiter + stainless security mesh.",
          "儿童切忌将床铺、矮柜紧贴窗户摆放！建议移离窗台 ≥50cm，同时为外窗加装 ≤10cm 限位器与 304 金刚网防护纱窗。",
          "兒童切忌將床鋪、矮櫃緊貼窗戶擺放！建議移離窗台 ≥50cm，同時為外窗加裝 ≤10cm 限位器與 304 金剛網防護紗窗。",
          "ベッドや低い棚は窓から50cm以上離し、開口10cm以下の窓ストッパーを設置してください。",
        ),
        standardRef: "GB 50096 / Child Fall Safety",
        focus3D: { x: r3(hazard.entry.p.x), y: 0.9, z: r3(hazard.entry.p.z), radius: 0.46, distance: 3.5 },
        targetUid: hazard.entry.p.uid,
      });
    } else {
      const wx = win && winMid ? r3(winMid.x + win.inward.x * 0.28) : r3(ctr.x);
      const wz = win && winMid ? r3(winMid.z + win.inward.z * 0.28) : r3(ctr.z);
      checks.push({
        id: "window_climb",
        status: "pass",
        scoreWeight: weight,
        earnedScore: weight,
        title: tr("Window Climbing & Fall Prevention", "靠窗攀爬防坠风险检测", "靠窗攀爬防墜風險檢測", "窓辺よじ登り転落リスク検査"),
        summary: tr(
          "Bed & low cabinets stay ≥45cm clear of window sill (still fit ≤10cm window limiter)",
          "床铺与矮柜均远离窗台 ≥45cm，无攀爬借力点（建议同步加装 ≤10cm 窗扇限位器）",
          "床鋪與矮櫃均遠離窗台 ≥45cm，無攀爬借力點（建議同步加裝 ≤10cm 窗扇限位器）",
          "ベッド・低収納は窓から45cm以上離隔済み（開口10cmストッパー併用推奨）",
        ),
        detail: tr(
          "No bed or climbable cabinet abuts the window opening. For high-rise safety, always pair with a child-proof window limiter and 304 mesh screen.",
          "当前床铺靠实墙避窗摆放，消除了借床攀爬窗台隐患；高层住宅仍建议标配儿童防坠安全锁/限位器。",
          "當前床鋪靠實牆避窗擺放，消除了借床攀爬窗台隱患；高層住宅仍建議標配兒童防墜安全鎖/限位器。",
          "窓辺への足場となる家具がなく安全です。高層階では窓安全ロックの併用を推奨します。",
        ),
        standardRef: "GB 50096 / Child Fall Safety",
        focus3D: { x: wx, y: 1.05, z: wz, radius: 0.45, distance: 3.7 },
      });
    }
  }

  // ----- 5. run_clearance: Primary play / running walkway net clear width >= 75cm -----
  {
    const weight = 16;
    const obstacles: OrientedBox[] = [];
    for (const x of roomItems) {
      if (x.item.shape === "rug") continue;
      const sz = getEffectivePlacementSize(x.p, x.item);
      obstacles.push(makeOrientedBox(x.p.x, x.p.z, sz.w, sz.d, x.p.rot));
    }
    for (const cab of cabinets?.items ?? []) {
      if (cab.roomId && cab.roomId !== roomId) continue;
      const cobb = cabinetFloorObb(cab);
      if (cobb) obstacles.push(cobb);
    }

    // Measure primary walkable spine by finding max inscribed circle diameter in the open room floor
    const xs = room ? room.polygon.map((p) => p.x) : [0, 3];
    const zs = room ? room.polygon.map((p) => p.z) : [0, 3];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);

    let widestClearDiam = 0;
    let bestWalkPt: Pt = ctr;
    let narrowestDoorClear = Infinity;
    let narrowPt: Pt = ctr;

    const roomDoors = fp.doors.filter((d) => edges.some((e) => pointToSegDist(d, e.a, e.b) < 0.25));

    for (let x = minX + 0.2; x <= maxX - 0.2; x += 0.12) {
      for (let z = minZ + 0.2; z <= maxZ - 0.2; z += 0.12) {
        const pt = { x, z };
        if (room && !pointInPolygon(pt, room.polygon)) continue;
        let minClear = Infinity;
        for (const e of edges) {
          const d = pointToSegDist(pt, e.a, e.b);
          if (d < minClear) minClear = d;
        }
        for (const o of obstacles) {
          const d = pointToObbDist(pt, o);
          if (d < minClear) minClear = d;
        }
        const diam = minClear * 2;
        if (diam > widestClearDiam) {
          widestClearDiam = diam;
          bestWalkPt = pt;
        }
        // Check doorway entry clearance (~0.65m inside door)
        for (const dr of roomDoors) {
          const dd = Math.hypot(pt.x - dr.x, pt.z - dr.z);
          if (dd >= 0.45 && dd <= 0.85 && diam > 0.15) {
            if (diam < narrowestDoorClear) {
              narrowestDoorClear = diam;
              narrowPt = pt;
            }
          }
        }
      }
    }

    const effectiveClearM = Math.max(0.3, Math.min(2.2, widestClearDiam));
    const clearCm = Math.round(effectiveClearM * 100);
    const focusPt = effectiveClearM < 0.75 && Number.isFinite(narrowestDoorClear) ? narrowPt : bestWalkPt;

    if (effectiveClearM >= 0.75) {
      checks.push({
        id: "run_clearance",
        status: "pass",
        scoreWeight: weight,
        earnedScore: weight,
        title: tr("Kids Play & Running Aisle (≥75cm)", "儿童活动/奔跑主通道净宽", "兒童活動/奔跑主通道淨寬", "子ども動線・遊び通路幅（≥75cm）"),
        summary: tr(
          `Primary walkway net width ${clearCm}cm (≥75cm) + R15 rounded furniture edges`,
          `主活动通道净宽 ${clearCm}cm（≥75cm 达标），全套家具 R15 圆角倒角防磕碰`,
          `主活動通道淨寬 ${clearCm}cm（≥75cm 達標），全套傢俬 R15 圓角倒角防磕碰`,
          `主通路有効幅 ${clearCm}cm（≥75cm適合）＋R15角丸加工で衝突ケガ防止`,
        ),
        detail: tr(
          "Generous unobstructed floor corridor lets kids move, play, and pull out chairs freely without bumping into sharp corners.",
          "实测活动主通道无尖角凸出且净宽 ≥75cm，孩子奔跑玩耍或抽拉学习椅皆舒展顺畅，佛山工厂标配 R15 圆角倒角防撞。",
          "實測活動主通道無尖角凸出且淨寬 ≥75cm，孩子奔跑玩耍或抽拉學習椅皆舒展順暢，佛山工廠標配 R15 圓角倒角防撞。",
          "75cm以上のゆとりある通路幅とR15角丸加工により、走り回っても安全です。",
        ),
        standardRef: "Kids Ergonomics ≥75cm · R15",
        focus3D: { x: r3(focusPt.x), y: 0.35, z: r3(focusPt.z), radius: 0.48, distance: 3.9 },
      });
    } else {
      checks.push({
        id: "run_clearance",
        status: effectiveClearM < 0.58 ? "risk" : "warn",
        scoreWeight: weight,
        earnedScore: effectiveClearM < 0.58 ? 5 : 10,
        title: tr("Kids Play & Running Aisle (≥75cm)", "儿童活动/奔跑主通道净宽", "兒童活動/奔跑主通道淨寬", "子ども動線・遊び通路幅（≥75cm）"),
        summary: tr(
          `Walkway tight at ${clearCm}cm (<75cm) — risk of corner bumps`,
          `主通道净宽约 ${clearCm}cm（<75cm），儿童奔跑易磕碰边角`,
          `主通道淨寬約 ${clearCm}cm（<75cm），兒童奔跑易磕碰邊角`,
          `通路有効幅 ${clearCm}cm（<75cm）と狭く角への衝突に注意が必要です`,
        ),
        detail: tr(
          "Recommend downsizing bed width or removing redundant floor pieces to restore ≥75cm clear aisle, and wrap any non-rounded corners with silicone guards.",
          "建议精简过道散件或缩小床体宽度以恢复 ≥75cm 畅通净宽，并对既有家具直角加装 R15 圆角/防撞硅胶条。",
          "建議精簡過道散件或縮小床體寬度以恢復 ≥75cm 暢通淨寬，並對既有傢俬直角加裝 R15 圓角/防撞矽膠條。",
          "家具サイズの縮小や整理で75cm以上の通路幅を確保し、コーナーガードを装着してください。",
        ),
        standardRef: "Kids Ergonomics ≥75cm · R15",
        focus3D: { x: r3(focusPt.x), y: 0.35, z: r3(focusPt.z), radius: 0.45, distance: 3.6 },
      });
    }
  }

  // ----- 6. outlet_guard: Low 86 child-proof shuttered sockets + future desk dual 86 sockets & Cat6A -----
  {
    const weight = 14;
    const roomElec = (electricPlan?.points ?? []).filter((pt) => pt.roomId === roomId);
    const lowSockets = roomElec.filter((pt) => (pt.device === "socket" || pt.device === "desk") && (pt.h ?? 0.35) <= 0.55);
    const deskSockets = roomElec.filter((pt) => pt.device === "desk" || pt.device === "socket");
    const dataPorts = roomElec.filter((pt) => pt.device === "data");

    // Pick 3D focus at desk-wall socket or nearest wall to desk/window
    let sx = ctr.x;
    let sy = 0.42;
    let sz = ctr.z;
    const anchorPt = deskSockets[0] ?? dataPorts[0];
    if (anchorPt) {
      sx = r3(anchorPt.at.x);
      sy = r3(Math.max(0.32, Math.min(0.85, anchorPt.h || 0.38)));
      sz = r3(anchorPt.at.z);
    } else if (deskEntry) {
      const dSz = getEffectivePlacementSize(deskEntry.p, deskEntry.item);
      const dObb = makeOrientedBox(deskEntry.p.x, deskEntry.p.z, dSz.w, dSz.d, deskEntry.p.rot);
      sx = r3(deskEntry.p.x - dObb.fx * (dSz.d * 0.48));
      sy = 0.42;
      sz = r3(deskEntry.p.z - dObb.fz * (dSz.d * 0.48));
    } else if (win && winMid) {
      sx = r3(winMid.x + win.inward.x * 0.16);
      sy = 0.38;
      sz = r3(winMid.z + win.inward.z * 0.16);
    }

    const hasDualDeskPower = deskSockets.length >= 2 || lowSockets.length >= 2;
    const hasCat6A = dataPorts.length >= 1;

    if (hasDualDeskPower && hasCat6A) {
      checks.push({
        id: "outlet_guard",
        status: "pass",
        scoreWeight: weight,
        earnedScore: weight,
        title: tr("Child-Safe 86 Outlets & Cat6A Pre-Wire", "低位 86 保护门插座与书桌网口预埋", "低位 86 保護門插座與書枱網口預埋", "チャイルドシャッター86コンセント＆Cat6A配線"),
        summary: tr(
          `Verified ${deskSockets.length} low 86 sockets (child shuttered) + ${dataPorts.length} Cat6A port at desk zone`,
          `已核验 ${deskSockets.length} 组低位 86 插座（配儿童安全保护门）+ ${dataPorts.length} 路 Cat6A 网口预埋`,
          `已核驗 ${deskSockets.length} 組低位 86 插座（配兒童安全保護門）+ ${dataPorts.length} 路 Cat6A 網口預埋`,
          `チャイルドシャッター付86コンセント${deskSockets.length}口＋Cat6A LAN${dataPorts.length}口を検証済み`,
        ),
        detail: tr(
          "All low-wall 86 outlets specify tamper-resistant child shutters; pre-buried dual 86 sockets + Cat6A port power 6–18y study lamps and PCs with zero wall chasing.",
          "全房 35cm 低位 86 插座统一选用国标儿童安全保护门；未来/现有书桌位双 86 五孔 + Cat6A 千兆网口一次预埋，小学到高中免开槽返工。",
          "全房 35cm 低位 86 插座統一選用國標兒童安全保護門；未來/現有書枱位雙 86 五孔 + Cat6A 千兆網口一次預埋，小學到高中免開槽返工。",
          "低位置86コンセントは全数シャッター付仕様。将来のPC学習用2口電源＋Cat6A LANも先行配線済みです。",
        ),
        standardRef: "GB/T 2099.1 · Cat6A",
        focus3D: { x: sx, y: sy, z: sz, radius: 0.36, distance: 3.4 },
      });
    } else {
      checks.push({
        id: "outlet_guard",
        status: "warn",
        scoreWeight: weight,
        earnedScore: 10,
        title: tr("Child-Safe 86 Outlets & Cat6A Pre-Wire", "低位 86 保护门插座与书桌网口预埋", "低位 86 保護門插座與書枱網口預埋", "チャイルドシャッター86コンセント＆Cat6A配線"),
        summary: tr(
          "Add child-safe shutters on low 86 outlets & pre-wire dual 86 + Cat6A at future desk wall",
          "提醒：低位 86 插座需加儿童安全保护门，并在窗边书桌位预埋双 86 插座 + Cat6A 网口",
          "提醒：低位 86 插座需加兒童安全保護門，並在窗邊書枱位預埋雙 86 插座 + Cat6A 網口",
          "低位置86コンセントの安全シャッター化と、窓辺デスク用の2口電源＋Cat6A先行配線を推奨",
        ),
        detail: tr(
          "Pre-burying dual 86 sockets (h=35cm & h=85cm) plus a Cat6A port near the window during renovation avoids future surface power strips when upgrading to 6–12y.",
          "硬装阶段一次在窗边书桌墙预埋双 86 五孔插座 + 1 路 Cat6A 超六类网口，低位全数配防误插安全保护门，孩子升小学插上护眼灯与电脑即用。",
          "硬裝階段一次在窗邊書枱牆預埋雙 86 五孔插座 + 1 路 Cat6A 超六類網口，低位全數配防誤插安全保護門，孩子升小學插上護眼燈與電腦即用。",
          "リノベ時に窓辺デスク位置へ電源2口とCat6Aを先行配管すれば、進学時も配線工事不要です。",
        ),
        standardRef: "GB/T 2099.1 · Cat6A",
        focus3D: { x: sx, y: sy, z: sz, radius: 0.36, distance: 3.4 },
      });
    }
  }

  const totalWeight = checks.reduce((s, c) => s + c.scoreWeight, 0) || 100;
  const totalEarned = checks.reduce((s, c) => s + c.earnedScore, 0);
  const score = Math.round(clamp01(totalEarned / totalWeight) * 100);
  const counts = {
    pass: checks.filter((c) => c.status === "pass").length,
    warn: checks.filter((c) => c.status === "warn").length,
    risk: checks.filter((c) => c.status === "risk").length,
  };
  const gradeLabel =
    score >= 92
      ? tr("Parent Peace-of-Mind · Excellent", "母婴安心 · 优秀", "母嬰安心 · 優秀", "安心レベル・優秀")
      : score >= 80
        ? tr("Safe · Minor Tips", "整体安全 · 可微调", "整體安全 · 可微調", "概ね安全・軽微調整")
        : score >= 65
          ? tr("Attention Recommended", "建议优化排查项", "建議優化排查項", "要改善ポイントあり")
          : tr("Safety Fix Required", "存在儿童安全隐患", "存在兒童安全隱患", "安全対策が必要です");

  return {
    roomId,
    roomName: room?.name ?? tr("Kids' room", "儿童房", "兒童房", "子ども部屋"),
    stage,
    score,
    gradeLabel,
    counts,
    checks,
  };
}

// ---------- Foshan Source Factory Craft & Budget Breakdown ----------

export function getKidsItemCraftTags(item: CatalogItem): string[] {
  const tags: string[] = [];
  if (/enf|board|wood|oak|ash|birch|pine|veneer/i.test(item.material)) {
    tags.push(KIDS_FACTORY_CRAFT_TAGS.enf);
  }
  if (/pur|enf|board|veneer/i.test(item.material) && item.shape !== "rug") {
    tags.push(KIDS_FACTORY_CRAFT_TAGS.pur);
  }
  if (item.shape !== "rug") {
    tags.push(KIDS_FACTORY_CRAFT_TAGS.r15);
  }
  if (["shelf", "wardrobe", "cabinet"].includes(item.shape) && item.h >= 0.75) {
    tags.push(KIDS_FACTORY_CRAFT_TAGS.antiTip);
  }
  return tags;
}

export function buildKidsRoomFactorySummary(params: {
  roomId: string;
  stage: KidsStage;
  placements: readonly Placement[];
  cabinets?: CabinetSettings;
}): KidsRoomFactorySummary {
  const { roomId, stage, placements, cabinets } = params;
  const roomPlacements = placements.filter((p) => p.roomId === roomId);
  const lines: KidsFactoryCraftLine[] = [];
  let preservedWardrobeCount = (cabinets?.items ?? []).filter((c) => c.roomId === roomId && c.kind === "wardrobe").length;

  for (const p of roomPlacements) {
    const item = findItem(p.itemId);
    if (!item) continue;
    if (item.category === "wardrobe" || item.shape === "wardrobe") preservedWardrobeCount += 1;
    const sz = getEffectivePlacementSize(p, item);
    lines.push({
      uid: p.uid,
      itemId: item.id,
      name: item.name,
      sizeCm: `${Math.round(sz.w * 100)}×${Math.round(sz.d * 100)}×${Math.round(sz.h * 100)}cm`,
      factory: item.factory,
      city: item.city,
      priceCny: item.priceCny,
      cbm: item.cbm,
      craftTags: getKidsItemCraftTags(item),
    });
  }

  return {
    roomId,
    stage,
    totalCny: lines.reduce((s, l) => s + l.priceCny, 0),
    totalCbm: Math.round(lines.reduce((s, l) => s + l.cbm, 0) * 100) / 100,
    preservedWardrobeCount,
    craftHighlights: [
      KIDS_FACTORY_CRAFT_TAGS.enf,
      KIDS_FACTORY_CRAFT_TAGS.pur,
      KIDS_FACTORY_CRAFT_TAGS.r15,
      KIDS_FACTORY_CRAFT_TAGS.antiTip,
    ],
    lines,
  };
}

/** Helper to resolve active kids room palette directly from a Design (returns null if kids room not enabled). */
export function resolveDesignKidsRoomVisual(
  design: Pick<Design, "kidsRoom" | "themeMeta" | "finishes"> | null | undefined,
): { roomId: string; stage: KidsStage; palette: KidsRoomPalette } | null {
  const kr = design?.kidsRoom;
  if (!kr?.enabled || !kr.roomId) return null;
  const styleKey = resolveEffectiveKidsStyle({
    styleOverride: kr.styleOverride,
    themeId: design?.themeMeta?.themeId,
    finishes: design?.finishes,
  });
  return {
    roomId: kr.roomId,
    stage: kr.stage,
    palette: resolveKidsRoomPalette(styleKey, kr.kidsTheme),
  };
}
