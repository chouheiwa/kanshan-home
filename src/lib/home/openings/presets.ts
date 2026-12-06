// Stage 8: C-end presets, 4-language labels, metric/imperial helpers & input sanitization for Openings.
import { tr } from "../electric/labels";
import { windowFor } from "../geometry";
import type { Floorplan, I18n, Room, Units } from "../types";
import { fmtDims } from "../units";
import {
  GLASS_SPECS,
  INTERIOR_DOOR_KINDS,
  OPENING_KINDS,
  PROFILE_SERIES,
  WINDOW_SASH_MODES,
  type GlassSpec,
  type InteriorDoorKind,
  type OpeningConfig,
  type OpeningKind,
  type OpeningsSettings,
  type ProfileSeries,
  type TransomPosition,
  type WindowSashMode,
} from "./types";

export const OPENING_KIND_LABEL: Record<OpeningKind, I18n> = {
  casement_window: tr("Casement window", "断桥铝平开窗", "斷橋鋁平開窗", "開き窓（断熱アルミ）"),
  sliding_window: tr("Sliding window", "推拉窗", "推拉窗", "引き違い窓"),
  bay_window: tr("Bay window & sill", "飘窗与台面石", "飄窗與枱面石", "出窓＋窓台"),
  folding_door: tr("Folding partition door", "多扇折叠门", "多扇摺疊門", "折れ戸（パーテーション）"),
  sliding_door: tr("Sliding patio / partition door", "推拉门 / 移门", "趟門 / 推拉門", "引き戸（大開口）"),
  fluted_glass_door: tr("Slim fluted-glass door", "极窄长虹玻璃门", "極窄長虹玻璃門", "スリム枠リブガラス戸"),
  solid_wood: tr("Flush solid-wood composite door", "极简平板烤漆/实木复合门", "極簡平板烤漆/實木複合門", "フラット木製複合ドア"),
  invisible: tr("Wall-flush invisible door", "同色墙面隐形门", "同色牆面隱形門", "壁面同化インビジブルドア"),
  pocket_sliding: tr("Top-rail ultra-slim sliding / folding door", "吊轨极窄推拉 / 联动折叠门", "吊軌極窄推拉 / 聯動摺疊門", "上吊り極細引き戸・折れ戸"),
  balcony_enclosure: tr("Balcony enclosure system", "封阳台整窗系统", "封露台整窗系統", "バルコニー囲いシステム窓"),
};

export const WINDOW_SASH_MODE_LABEL: Record<WindowSashMode, I18n> = {
  fixed_floor_glass: tr("Fixed floor-to-ceiling glass", "固定大落地玻璃", "固定大落地玻璃", "FIX大判ガラス"),
  tilt_turn: tr("Inward tilt & turn", "内开内倒", "內開內倒", "内開き内倒し"),
  sliding: tr("Dual-track sliding", "推拉开启", "推拉開啟", "引き違い"),
  bay_corner: tr("Bay corner mullion", "飘窗转角", "飄窗轉角", "出窓コーナー"),
};

export const TRANSOM_POSITION_LABEL: Record<TransomPosition, I18n> = {
  none: tr("Full-height glass", "通顶无横梃", "通頂無橫梃", "欄間なし"),
  top: tr("Upper fixed vent transom", "上部固定气窗", "上部固定氣窗", "上部FIX欄間"),
  bottom: tr("Lower safety guardrail transom", "下部护栏横梃", "下部護欄橫梃", "下部安全欄間"),
  both: tr("Top vent + bottom guardrail", "上下双横梃", "上下雙橫梃", "上下欄間付き"),
};

export const PROFILE_SERIES_LABEL: Record<ProfileSeries, I18n> = {
  al_70: tr("70 Series broken-bridge Al (1.4mm)", "70 系列断桥铝（标配卧室）", "70 系列斷橋鋁（標配睡房）", "70シリーズ断熱アルミ（標準）"),
  al_80: tr("80 Series broken-bridge Al (1.6mm)", "80 系列断桥铝（隔音进阶）", "80 系列斷橋鋁（隔音進階）", "80シリーズ断熱アルミ（防音強化）"),
  al_108: tr("108 Series window-screen Al (1.8mm+)", "108 窗纱一体断桥铝（高抗风压）", "108 窗紗一體斷橋鋁（高抗風壓）", "108シリーズ網戸一体断熱アルミ（高耐風圧）"),
  slim_16: tr("16mm Ultra-slim Al interior frame", "16 极窄钛镁合金室内门框", "16 極窄鈦鎂合金室內門框", "16mm極細アルミ室内ドア枠"),
};

export const GLASS_SPEC_LABEL: Record<GlassSpec, I18n> = {
  double_clear: tr("Double insulated clear (5+12A+5)", "双层中空普白钢化 (5+12A+5)", "雙層中空普白鋼化 (5+12A+5)", "複層クリア強化ガラス (5+12A+5)"),
  double_lowe: tr("Double insulated Low-E (5+20A+5)", "双层中空 Low-E 隔热防晒 (5+20A+5)", "雙層中空 Low-E 隔熱防曬 (5+20A+5)", "複層Low-E断熱強化ガラス (5+20A+5)"),
  triple_lowe: tr("Triple insulated Low-E (3-pane)", "三玻两腔 Low-E（极寒/强隔音）", "三玻兩腔 Low-E（極寒/強隔音）", "トリプルLow-Eガラス（高断熱・防音）"),
  laminated_soundproof: tr("Laminated acoustic insulated glass", "三层夹胶中空隔音玻璃（临街防噪）", "三層夾膠中空隔音玻璃（臨街防噪）", "合わせ防音複層ガラス（幹線道路向け）"),
  fluted_tempered: tr("Ultra-clear fluted + tempered safety", "超白长虹 + 磨砂双层钢化玻璃", "超白長虹 + 磨砂雙層鋼化玻璃", "高透過リブ＋型板強化ガラス"),
};

export const FRAME_COLOR_SWATCHES = [
  { hex: "#1f2022", label: tr("Matte black", "哑光黑", "啞光黑", "マットブラック") },
  { hex: "#c5a880", label: tr("Champagne gold", "香槟金", "香檳金", "シャンパンゴールド") },
  { hex: "#f3efe6", label: tr("Cream white broken-bridge Al", "奶白断桥铝", "奶白斷橋鋁", "クリームホワイト断熱アルミ") },
  { hex: "#2d3136", label: tr("Matte charcoal", "氟碳星空灰", "氟碳星空灰", "マットチャコール") },
  { hex: "#5a4d41", label: tr("Warm bronze", "深咖古铜", "深啡古銅", "ウォームブロンズ") },
] as const;

export type OpeningPreset = {
  id: string;
  kind: OpeningKind;
  label: I18n;
  blurb: I18n;
  roomKinds: Room["kind"][];
  defaults: Omit<OpeningConfig, "id" | "roomId" | "worldPos">;
};

export const OPENING_PRESETS: OpeningPreset[] = [
  {
    id: "balcony_enclosure_108_lowe",
    kind: "balcony_enclosure",
    label: tr("Balcony Enclosure (108 Al + Low-E)", "封阳台 · 108 断桥铝 + Low-E", "封露台 · 108 斷橋鋁 + Low-E", "バルコニー囲い（108アルミ＋Low-E）"),
    blurb: tr(
      "Full L/straight balcony glazing with 108 window-screen profile, Low-E glass, 2 casement sashes & waterproof sealant",
      "断桥铝 108 窗纱一体 + 双层中空 Low-E + 2 扇开启扇 + 转角立柱，直接拆清隐藏增项",
      "斷橋鋁 108 窗紗一體 + 雙層中空 Low-E + 2 扇開啟扇 + 轉角立柱，直接拆清隱藏增項",
      "108網戸一体断熱アルミ＋Low-E複層ガラス＋開き窓2面＋コーナ支柱・防水シーリング",
    ),
    roomKinds: ["balcony", "living"],
    defaults: {
      presetId: "balcony_enclosure_108_lowe",
      kind: "balcony_enclosure",
      profile: "al_108",
      glass: "double_lowe",
      widthMm: 3800,
      heightMm: 1850,
      sillHeightMm: 950,
      frameColor: "#2d3136",
      mullionCols: 4,
      transomRow: false,
      openingSashes: 2,
      hasScreenMesh: true,
      cornerPosts: 1,
      floorLevel: 12,
      removeOldWindow: true,
      waterproofSealant: true,
    },
  },
  {
    id: "kitchen_fluted_slim_door",
    kind: "fluted_glass_door",
    label: tr("Kitchen Slim Fluted-Glass Sliding Door", "厨房极窄长虹玻璃推拉门", "廚房極窄長虹玻璃趟門", "キッチン極細リブガラス引き戸"),
    blurb: tr(
      "16mm ultra-slim charcoal aluminum frame + ultra-clear fluted tempered glass (blocks oil fumes, preserves daylight)",
      "16 极窄铝框 + 超白长虹双层钢化，隔油烟不挡采光，吊轨/极简地轨可选",
      "16 極窄鋁框 + 超白長虹雙層鋼化，隔油煙唔擋採光，吊軌/極簡地軌可選",
      "16mm極細アルミ枠＋高透過リブ強化ガラス（油煙を遮り採光を確保）",
    ),
    roomKinds: ["kitchen"],
    defaults: {
      presetId: "kitchen_fluted_slim_door",
      kind: "fluted_glass_door",
      profile: "slim_16",
      glass: "fluted_tempered",
      widthMm: 1600,
      heightMm: 2200,
      sillHeightMm: 0,
      frameColor: "#1f2022",
      mullionCols: 2,
      transomRow: false,
      openingSashes: 2,
      hasScreenMesh: false,
      cornerPosts: 0,
      floorLevel: 6,
      waterproofSealant: false,
    },
  },
  {
    id: "balcony_trifold_door",
    kind: "folding_door",
    label: tr("Balcony Tri-Fold Partition Door", "客厅阳台三联动折叠门", "客廳露台三聯動摺疊門", "バルコニー3枚折れ戸"),
    blurb: tr(
      "80 series thermally-broken tri-fold glass door opening 85% of the balcony span for indoor-outdoor flow",
      "80 断桥铝三扇折叠门，可全开 85% 净宽，连通客厅与阳台视野",
      "80 斷橋鋁三扇摺疊門，可全開 85% 淨寬，連通客廳與露台視野",
      "80断熱アルミ3枚折れ戸。開口の約85%を全開でき内外を一体化",
    ),
    roomKinds: ["living", "balcony"],
    defaults: {
      presetId: "balcony_trifold_door",
      kind: "folding_door",
      profile: "al_80",
      glass: "double_lowe",
      widthMm: 2400,
      heightMm: 2250,
      sillHeightMm: 0,
      frameColor: "#2d3136",
      mullionCols: 3,
      transomRow: false,
      openingSashes: 3,
      hasScreenMesh: false,
      cornerPosts: 0,
      floorLevel: 6,
      waterproofSealant: true,
    },
  },
  {
    id: "bedroom_soundproof_casement",
    kind: "casement_window",
    label: tr("Bedroom Soundproof Casement Window", "卧室隔音平开窗（夹胶中空）", "睡房隔音平開窗（夾膠中空）", "寝室防音開き窓（合わせ複層）"),
    blurb: tr(
      "80 series casement + laminated acoustic glass + 304 mesh screen for street-facing bedrooms",
      "80 系列断桥铝 + 三层夹胶中空玻璃 + 304 纱窗，针对临街低频交通噪音",
      "80 系列斷橋鋁 + 三層夾膠中空玻璃 + 304 紗窗，針對臨街低頻交通噪音",
      "80断熱アルミ＋防音合わせ複層ガラス＋網戸（幹線道路沿いの寝室向け）",
    ),
    roomKinds: ["bedroom"],
    defaults: {
      presetId: "bedroom_soundproof_casement",
      kind: "casement_window",
      profile: "al_80",
      glass: "laminated_soundproof",
      widthMm: 1800,
      heightMm: 1500,
      sillHeightMm: 900,
      frameColor: "#2d3136",
      mullionCols: 3,
      transomRow: false,
      openingSashes: 1,
      hasScreenMesh: true,
      cornerPosts: 0,
      floorLevel: 6,
      waterproofSealant: true,
    },
  },
  {
    id: "bay_window_sill_suite",
    kind: "bay_window",
    label: tr("Bay Window + Stone Sill", "三面飘窗 + 飘窗台面石", "三面飄窗 + 飄窗枱面石", "出窓＋ストーン窓台"),
    blurb: tr(
      "3-sided bay glazing with 2 corner posts, safety lower transom & quartz/marble sill slab",
      "含 2 根转角立柱 + 下部安全防护横挺 + 600mm 石英/大理石飘窗台面",
      "含 2 支轉角立柱 + 下部安全防護橫挺 + 600mm 石英/雲石飄窗枱面",
      "コーナー支柱2本＋下部安全欄間＋奥行600mmの石材窓台付き",
    ),
    roomKinds: ["bedroom", "living"],
    defaults: {
      presetId: "bay_window_sill_suite",
      kind: "bay_window",
      profile: "al_80",
      glass: "double_lowe",
      widthMm: 2200,
      heightMm: 1650,
      sillHeightMm: 500,
      bayDepthMm: 600,
      frameColor: "#5a4d41",
      mullionCols: 3,
      transomRow: true,
      openingSashes: 1,
      hasScreenMesh: true,
      cornerPosts: 2,
      floorLevel: 6,
      waterproofSealant: true,
    },
  },
  {
    id: "living_sliding_window",
    kind: "sliding_window",
    label: tr("Wide-View Sliding Window", "大视野断桥推拉窗", "大視野斷橋推拉窗", "ワイド引き違い窓"),
    blurb: tr(
      "70 series thermally-broken dual-track sliding window with zero inward sash intrusion",
      "70 系列断桥推拉窗，不占室内窗帘和书桌空间，高性价比采光",
      "70 系列斷橋推拉窗，唔佔室內窗簾同書枱空間，高性價比採光",
      "70断熱アルミ引き違い窓。室内側に開かずカーテンや家具と干渉しない",
    ),
    roomKinds: ["living", "bedroom", "other"],
    defaults: {
      presetId: "living_sliding_window",
      kind: "sliding_window",
      profile: "al_70",
      glass: "double_clear",
      widthMm: 2400,
      heightMm: 1500,
      sillHeightMm: 900,
      frameColor: "#2d3136",
      mullionCols: 2,
      transomRow: false,
      openingSashes: 2,
      hasScreenMesh: true,
      cornerPosts: 0,
      floorLevel: 6,
      waterproofSealant: true,
    },
  },
];

/** Item #170: Dedicated 4-style Interior Door Catalog with real 3D geometry & hardware takeoff. */
export const INTERIOR_DOOR_PRESETS: OpeningPreset[] = [
  {
    id: "interior_solid_wood_door",
    kind: "solid_wood",
    label: tr("Flush Solid-Wood Composite Door", "极简平板烤漆 / 实木复合门", "極簡平板烤漆 / 實木複合門", "フラット木製複合ドア"),
    blurb: tr(
      "45mm bridge-core solid-wood composite leaf with ultra-slim casing & silent magnetic lock",
      "45mm 桥洞力学板实木复合门 + 极简门套线 + 磁吸静音锁，卧室隔音标配",
      "45mm 實木複合門 + 極簡門套線 + 磁吸靜音鎖，睡房隔音標配",
      "45mm木製複合ドア＋スリム枠＋マグネット静音ロック（寝室標準）",
    ),
    roomKinds: ["bedroom", "study", "other"],
    defaults: {
      presetId: "interior_solid_wood_door",
      kind: "solid_wood",
      profile: "slim_16",
      glass: "double_clear",
      widthMm: 880,
      heightMm: 2150,
      sillHeightMm: 0,
      frameColor: "#d9cfc2",
      mullionCols: 1,
      transomRow: false,
      openingSashes: 1,
      hasScreenMesh: false,
      cornerPosts: 0,
      floorLevel: 6,
      waterproofSealant: false,
    },
  },
  {
    id: "interior_invisible_door",
    kind: "invisible",
    label: tr("Wall-Flush Invisible Door", "同色墙面隐形门", "同色牆面隱形門", "壁面同化インビジブルドア"),
    blurb: tr(
      "Frameless trim-free leaf flush with adjacent wall finish, 4mm shadow reveal & concealed 3D hydraulic hinges",
      "无门套线与墙面同色齐平，3D 呈现 4mm 极简缝隙与三维暗藏液压合页，电视墙/背景墙一体化神器",
      "無門套線與牆面同色齊平，呈現 4mm 極簡縫隙與暗藏液壓合頁，背景牆一體化必備",
      "枠なし壁面フラット仕上げ・4mmスリット目地・隠し油圧丁番仕様",
    ),
    roomKinds: ["living", "bedroom", "bathroom", "other"],
    defaults: {
      presetId: "interior_invisible_door",
      kind: "invisible",
      profile: "slim_16",
      glass: "double_clear",
      widthMm: 860,
      heightMm: 2200,
      sillHeightMm: 0,
      frameColor: "#ede6da",
      mullionCols: 1,
      transomRow: false,
      openingSashes: 1,
      hasScreenMesh: false,
      cornerPosts: 0,
      floorLevel: 6,
      waterproofSealant: false,
    },
  },
  {
    id: "interior_fluted_glass_door",
    kind: "fluted_glass_door",
    label: tr("16mm Slim Fluted-Glass Kitchen/Bath Door", "极窄铝框长虹玻璃厨卫门", "極窄鋁框長虹玻璃廚衛門", "16mm極細リブガラス室内戸"),
    blurb: tr(
      "16mm ultra-slim matte black or champagne aluminum frame + translucent vertical fluted tempered glass",
      "16mm 极窄黑/香槟金钛镁铝框 + 超白长虹竖纹双层钢化玻璃，透光不透影、厨卫颜值标配",
      "16mm 極窄黑/香檳金鋁框 + 超白長虹豎紋雙層鋼化玻璃，透光不透影",
      "16mm極細ブラック/シャンパン枠＋高透過縦リブ強化ガラス（キッチン・浴室向け）",
    ),
    roomKinds: ["kitchen", "bathroom", "laundry"],
    defaults: {
      presetId: "interior_fluted_glass_door",
      kind: "fluted_glass_door",
      profile: "slim_16",
      glass: "fluted_tempered",
      widthMm: 900,
      heightMm: 2200,
      sillHeightMm: 0,
      frameColor: "#1f2022",
      mullionCols: 1,
      transomRow: false,
      openingSashes: 1,
      hasScreenMesh: false,
      cornerPosts: 0,
      floorLevel: 6,
      waterproofSealant: false,
    },
  },
  {
    id: "interior_pocket_sliding_door",
    kind: "pocket_sliding",
    label: tr("Top-Rail Ultra-Slim Sliding / Linked Folding Door", "吊轨极窄推拉门 / 联动折叠门", "吊軌極窄推拉門 / 聯動摺疊門", "上吊り極細引き戸・連動折れ戸"),
    blurb: tr(
      "Floor-track-free heavy-duty top hanging rail with soft-close rollers for wide kitchen or balcony openings",
      "无地轨顶装吊轨 + 缓冲阻尼滑轮 + 多扇极窄联动，扫地机器人无障碍通行，适合厨房/阳台大洞口",
      "無地軌頂裝吊軌 + 緩衝滑輪 + 多扇極窄聯動，掃地機械人無障礙通行",
      "床レールレス上吊り戸＋ソフトクローズ仕様（キッチン・バルコニー大開口向け）",
    ),
    roomKinds: ["kitchen", "living", "balcony"],
    defaults: {
      presetId: "interior_pocket_sliding_door",
      kind: "pocket_sliding",
      profile: "slim_16",
      glass: "double_clear",
      widthMm: 1800,
      heightMm: 2250,
      sillHeightMm: 0,
      frameColor: "#1f2022",
      mullionCols: 3,
      transomRow: false,
      openingSashes: 3,
      hasScreenMesh: false,
      cornerPosts: 0,
      floorLevel: 6,
      waterproofSealant: false,
    },
  },
];

const ALL_OPENING_PRESETS: OpeningPreset[] = [...OPENING_PRESETS, ...INTERIOR_DOOR_PRESETS];

export function findOpeningPreset(id?: string): OpeningPreset {
  return ALL_OPENING_PRESETS.find((p) => p.id === id) ?? OPENING_PRESETS[0];
}

export function defaultPresetForOpeningKind(kind: OpeningKind): OpeningPreset {
  return ALL_OPENING_PRESETS.find((p) => p.kind === kind) ?? OPENING_PRESETS[0];
}

export function formatOpeningDims(cfg: Pick<OpeningConfig, "widthMm" | "heightMm" | "sillHeightMm">, units: Units): string {
  return fmtDims([cfg.widthMm / 1000, cfg.heightMm / 1000], units);
}

export function createOpeningFromPreset(
  presetId: string,
  overrides: Partial<OpeningConfig> & { id: string },
): OpeningConfig {
  const preset = findOpeningPreset(presetId);
  return {
    ...structuredClone(preset.defaults),
    ...overrides,
    presetId: preset.id,
  };
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function isInteriorDoorKind(kind: OpeningKind): kind is InteriorDoorKind {
  return (INTERIOR_DOOR_KINDS as readonly string[]).includes(kind);
}

export function isDoorKind(kind: OpeningKind): boolean {
  return (
    kind === "folding_door" ||
    kind === "sliding_door" ||
    kind === "fluted_glass_door" ||
    kind === "solid_wood" ||
    kind === "invisible" ||
    kind === "pocket_sliding"
  );
}

export function sanitizeOpening(raw: unknown, index: number, fp?: Floorplan, defaultFloor = 6): OpeningConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const kind: OpeningKind = OPENING_KINDS.includes(r.kind as OpeningKind)
    ? (r.kind as OpeningKind)
    : "casement_window";
  const preset = typeof r.presetId === "string"
    ? findOpeningPreset(r.presetId)
    : defaultPresetForOpeningKind(kind);
  const d = preset.defaults;

  const id = typeof r.id === "string" && /^[a-zA-Z0-9_-]{1,36}$/.test(r.id) ? r.id : `op-${index + 1}`;
  const profile: ProfileSeries = PROFILE_SERIES.includes(r.profile as ProfileSeries)
    ? (r.profile as ProfileSeries)
    : d.profile;
  const glass: GlassSpec = GLASS_SPECS.includes(r.glass as GlassSpec)
    ? (r.glass as GlassSpec)
    : d.glass;

  const widthMm = Math.round(clamp(typeof r.widthMm === "number" && Number.isFinite(r.widthMm) ? r.widthMm : d.widthMm, 400, 12000));
  const heightMm = Math.round(clamp(typeof r.heightMm === "number" && Number.isFinite(r.heightMm) ? r.heightMm : d.heightMm, 400, 3200));
  const rawSill = typeof r.sillHeightMm === "number" && Number.isFinite(r.sillHeightMm) ? r.sillHeightMm : d.sillHeightMm;
  const sillHeightMm = isDoorKind(kind) ? 0 : Math.round(clamp(rawSill, 0, 1400));
  const bayDepthMm = kind === "bay_window"
    ? Math.round(clamp(typeof r.bayDepthMm === "number" && Number.isFinite(r.bayDepthMm) ? r.bayDepthMm : (d.bayDepthMm ?? 600), 300, 1200))
    : undefined;

  const mullionCols = Math.round(clamp(typeof r.mullionCols === "number" && Number.isFinite(r.mullionCols) ? r.mullionCols : d.mullionCols, 1, 10));
  const maxSashes = Math.max(1, mullionCols);
  const openingSashes = Math.round(
    clamp(
      typeof r.openingSashes === "number" && Number.isFinite(r.openingSashes) ? r.openingSashes : d.openingSashes,
      isDoorKind(kind) ? 1 : 0,
      maxSashes,
    ),
  );
  const cornerPosts = Math.round(clamp(typeof r.cornerPosts === "number" && Number.isFinite(r.cornerPosts) ? r.cornerPosts : d.cornerPosts, 0, 4));
  const floorLevel = Math.round(clamp(typeof r.floorLevel === "number" && Number.isFinite(r.floorLevel) ? r.floorLevel : (defaultFloor || d.floorLevel), 1, 60));

  const frameColor = typeof r.frameColor === "string" && /^#[0-9a-fA-F]{6}$/.test(r.frameColor) ? r.frameColor : d.frameColor;
  const roomId = typeof r.roomId === "string" && (!fp || fp.rooms.some((rm) => rm.id === r.roomId)) ? r.roomId : undefined;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 48) || undefined : undefined;

  let worldPos: OpeningConfig["worldPos"];
  if (r.worldPos && typeof r.worldPos === "object") {
    const wp = r.worldPos as Record<string, unknown>;
    if (typeof wp.x === "number" && typeof wp.z === "number" && typeof wp.rot === "number" && Number.isFinite(wp.x) && Number.isFinite(wp.z) && Number.isFinite(wp.rot)) {
      worldPos = {
        x: Math.round(wp.x * 1000) / 1000,
        z: Math.round(wp.z * 1000) / 1000,
        rot: ((wp.rot % 360) + 360) % 360,
        ...(typeof wp.elevationM === "number" && Number.isFinite(wp.elevationM) ? { elevationM: Math.round(wp.elevationM * 1000) / 1000 } : {}),
      };
    }
  }

  const transomPosition =
    r.transomPosition === "top" || r.transomPosition === "bottom" || r.transomPosition === "both"
      ? r.transomPosition
      : undefined;
  const transomRow = typeof r.transomRow === "boolean" ? r.transomRow : Boolean(transomPosition) || Boolean(d.transomRow);
  const sashMode = WINDOW_SASH_MODES.includes(r.sashMode as WindowSashMode)
    ? (r.sashMode as WindowSashMode)
    : undefined;

  return {
    id,
    presetId: preset.id,
    ...(roomId ? { roomId } : {}),
    ...(name ? { name } : {}),
    kind,
    profile,
    glass,
    widthMm,
    heightMm,
    sillHeightMm,
    ...(bayDepthMm !== undefined ? { bayDepthMm } : {}),
    frameColor,
    mullionCols,
    transomRow,
    ...(transomPosition ? { transomPosition } : {}),
    ...(sashMode ? { sashMode } : {}),
    openingSashes,
    hasScreenMesh: isDoorKind(kind) ? false : typeof r.hasScreenMesh === "boolean" ? r.hasScreenMesh : d.hasScreenMesh,
    cornerPosts,
    floorLevel,
    ...(typeof r.villaLevelIndex === "number" && Number.isFinite(r.villaLevelIndex)
      ? { villaLevelIndex: Math.round(clamp(r.villaLevelIndex, -2, 5)) }
      : {}),
    removeOldWindow: typeof r.removeOldWindow === "boolean" ? r.removeOldWindow : Boolean(d.removeOldWindow),
    ...(typeof r.needsCrane === "boolean" ? { needsCrane: r.needsCrane } : {}),
    waterproofSealant: typeof r.waterproofSealant === "boolean" ? r.waterproofSealant : Boolean(d.waterproofSealant),
    ...(worldPos ? { worldPos } : {}),
  };
}

export function mergeOpeningsSettings(
  prev: OpeningsSettings | undefined,
  patch: unknown,
  fp?: Floorplan,
): OpeningsSettings {
  const base: OpeningsSettings = prev ? structuredClone(prev) : { items: [], buildingFloor: 6 };
  if (!patch || typeof patch !== "object") return base;
  const p = patch as Record<string, unknown>;
  const buildingFloor = typeof p.buildingFloor === "number" && Number.isFinite(p.buildingFloor)
    ? Math.round(clamp(p.buildingFloor, 1, 60))
    : (base.buildingFloor ?? 6);
  const rawItems = Array.isArray(p.items) ? p.items : base.items;
  const seen = new Set<string>();
  const items: OpeningConfig[] = [];
  for (let i = 0; i < Math.min(rawItems.length, 32); i++) {
    const clean = sanitizeOpening(rawItems[i], i, fp, buildingFloor);
    if (!clean) continue;
    let uid = clean.id;
    while (seen.has(uid)) uid = `${uid}x`;
    seen.add(uid);
    items.push({ ...clean, id: uid });
  }
  return { items, buildingFloor };
}

export function detachOpeningRoomRefs(settings: OpeningsSettings): OpeningsSettings {
  return {
    ...settings,
    items: settings.items.map(({ roomId: _r, worldPos: _wp, ...rest }) => rest),
  };
}

/** Auto-suggest whole-home parametric openings from a floorplan's rooms & exterior walls. */
export function suggestOpeningsForFloorplan(fp: Floorplan, buildingFloor = 8): OpeningsSettings {
  const items: OpeningConfig[] = [];
  let seq = 1;

  for (const room of fp.rooms) {
    const extWin = windowFor(room, fp);
    const wallSpanMm = extWin ? Math.round(clamp(extWin.width * 1000, 1200, 6000)) : 2000;
    const worldPos = extWin
      ? {
          x: Math.round(((extWin.a.x + extWin.b.x) / 2) * 1000) / 1000,
          z: Math.round(((extWin.a.z + extWin.b.z) / 2) * 1000) / 1000,
          rot: Math.round((Math.atan2(extWin.b.z - extWin.a.z, extWin.b.x - extWin.a.x) * 180) / Math.PI),
        }
      : undefined;

    if (room.kind === "balcony") {
      const widthMm = Math.max(2800, wallSpanMm);
      const cols = clamp(Math.round(widthMm / 950), 3, 6);
      items.push(
        createOpeningFromPreset("balcony_enclosure_108_lowe", {
          id: `op-${seq++}`,
          roomId: room.id,
          name: room.name["zh-Hans"],
          widthMm,
          mullionCols: cols,
          openingSashes: Math.min(2, cols - 1),
          floorLevel: buildingFloor,
          ...(worldPos ? { worldPos } : {}),
        }),
      );
    } else if (room.kind === "kitchen") {
      items.push(
        createOpeningFromPreset("kitchen_fluted_slim_door", {
          id: `op-${seq++}`,
          roomId: room.id,
          name: room.name["zh-Hans"],
          floorLevel: buildingFloor,
        }),
      );
    } else if (room.kind === "bedroom") {
      const widthMm = clamp(wallSpanMm, 1500, 2600);
      const cols = widthMm >= 2100 ? 3 : 2;
      items.push(
        createOpeningFromPreset("bedroom_soundproof_casement", {
          id: `op-${seq++}`,
          roomId: room.id,
          name: room.name["zh-Hans"],
          widthMm,
          mullionCols: cols,
          openingSashes: 1,
          floorLevel: buildingFloor,
          ...(worldPos ? { worldPos } : {}),
        }),
      );
    } else if (room.kind === "living") {
      const hasBalcony = fp.rooms.some((r) => r.kind === "balcony");
      items.push(
        createOpeningFromPreset(hasBalcony ? "balcony_trifold_door" : "living_sliding_window", {
          id: `op-${seq++}`,
          roomId: room.id,
          name: room.name["zh-Hans"],
          widthMm: clamp(wallSpanMm, 2100, 3200),
          floorLevel: buildingFloor,
          ...(worldPos ? { worldPos } : {}),
        }),
      );
    }
  }

  return { items, buildingFloor };
}
