// Stage 3: C-end custom cabinet presets, board formats, 4-language labels, room auto-suggestion & input sanitization.
import { findItem } from "../catalog";
import { HANDLE_CRAFTS, sanitizeCabinetGrid, type HandleCraft } from "../cabinetCustom";
import { tr } from "../electric/labels";
import { getEffectivePlacementSize } from "../furnitureSizing";
import { cutDoors, windowFor } from "../geometry";
import { obbOverlapsPolygon, pointInPolygon } from "../layout";
import { getBlockedFloorPolygonsForLevel } from "../levels/multiLevel";
import type { LevelsSettings } from "../levels/types";
import type { Floorplan, I18n, Placement, Pt, Room } from "../types";
import {
  CABINET_DOOR_CLEARANCE_HINGED_M,
  CABINET_DOOR_CLEARANCE_SLIDING_M,
  CABINET_ELEVATED_THRESHOLD_M,
  cabinetDoorClearanceObb,
  furnitureBlocksCabinetDoor,
  sameWallOrientation,
} from "./clearance";
import {
  BOARD_MATERIALS,
  CABINET_KINDS,
  DOOR_STYLES,
  GRAIN_DIRECTIONS,
  HARDWARE_TIERS,
  ZONE_KINDS,
  type BoardFormat,
  type BoardMaterial,
  type CabinetKind,
  type CabinetSettings,
  type CabinetSpec,
  type DoorStyle,
  type GrainDirection,
  type HardwareTier,
  type ZoneConfig,
  type ZoneKind,
} from "./types";

export const CABINET_KIND_LABEL: Record<CabinetKind, I18n> = {
  wardrobe: tr("Wardrobe", "定制衣柜", "訂造衣櫃", "ワードローブ"),
  kitchen_base: tr("Kitchen base cabinet", "厨房地柜", "廚房地櫃", "キッチン下台"),
  kitchen_wall: tr("Kitchen wall cabinet", "厨房吊柜", "廚房吊櫃", "キッチン吊戸棚"),
  kitchen_tall: tr("Kitchen tall / appliance cabinet", "厨房高柜 / 电器柜", "廚房高櫃 / 電器櫃", "キッチントール・家電収納"),
  entryway: tr("Entryway shoe & coat cabinet", "玄关鞋柜 / 满墙入户柜", "玄關鞋櫃 / 入戶櫃", "玄関シューズクローク"),
  tv_wall: tr("TV storage wall", "客厅满墙电视柜", "客廳滿牆電視櫃", "壁面テレビ収納ボード"),
  sideboard: tr("Dining sideboard & water bar", "餐边柜（含水吧台 + 玻璃吊柜）", "餐邊櫃（含水吧台 + 玻璃吊櫃）", "ダイニングボード・水バー"),
  balcony_laundry: tr("Balcony washer-dryer & housekeeping", "阳台洗烘家政柜（含扫地机基站）", "陽台洗烘家政櫃（含掃地機基站）", "バルコニー洗乾・家事収納"),
  bath_vanity: tr("Floating bath vanity + mirror cabinet", "浴室悬浮柜 + 镜柜（可配壁挂马桶）", "浴室懸浮櫃 + 鏡櫃（可配壁掛馬桶）", "フロート洗面化粧台＋ミラーキャビネット"),
  bay_window_desk: tr("Bay-window drawer & study desk", "飘窗抽屉柜 / 书桌一体柜", "飄窗抽屜櫃 / 書桌一體櫃", "出窓引き出し＋一体型デスク"),
};

export const BOARD_MATERIAL_LABEL: Record<BoardMaterial, I18n> = {
  enf_particle: tr("ENF particle board (18mm)", "ENF 级实木颗粒板 (18mm)", "ENF 級實木顆粒板 (18mm)", "ENF級パーティクルボード (18mm)"),
  plywood_multi: tr("Multi-layer plywood (moisture-resistant)", "ENF 级多层实木板（防潮）", "ENF 級多層實木板（防潮）", "多層合板（耐湿仕様）"),
  osb_enf: tr("ENF oriented strand board (OSB)", "ENF 级欧松板 (OSB)", "ENF 級歐松板 (OSB)", "ENF級OSBボード"),
  mdf_lacquer: tr("MDF matte lacquer", "中纤板哑光烤漆", "中纖板啞光烤漆", "MDFマット塗装"),
  solid_oak: tr("Solid oak panel", "橡木实木直拼板", "橡木實木直拼板", "無垢オーク集成材"),
};

export const DOOR_STYLE_LABEL: Record<DoorStyle, I18n> = {
  flat_matte: tr("Flat matte melamine", "极简平板（肤感哑光）", "極簡平板（膚感啞光）", "フラットマット"),
  pet_skin: tr("PET anti-fingerprint matte", "PET 高定肤感门板", "PET 高定膚感門板", "PET指紋防止マット"),
  shaker: tr("Shaker framed door", "法式 / 美式铣型凹凸框门", "法式 / 美式銑型凹凸框門", "框組みシェーカー扉"),
  louver: tr("Breathable louver door", "百叶透气门", "百葉透氣門", "通気ルーバー扉"),
  glass_alu: tr("Aluminium-framed tinted glass", "极窄铝框长虹/茶玻门", "極窄鋁框長虹/茶玻門", "アルミフレームガラス扉"),
  sliding: tr("Sliding door (space-saving)", "推拉移门（省过道）", "推拉趟門（慳過道）", "引き戸（省スペース）"),
  open: tr("Open shelving (no doors)", "开放格（无门板）", "開放格（無門板）", "オープン収納（扉なし）"),
  // Stage 11
  flat: tr("Minimalist flat door", "极简纯平板门", "極簡純平板門", "ミニマルフラット扉"),
  fluted_glass: tr("Fluted glass aluminium door", "长虹玻璃极窄铝框门", "長虹玻璃極窄鋁框門", "モールガラスアルミ扉"),
  handleless_tall: tr("Handleless tall J-pull door", "免拉手一门到顶高门", "免拉手一門到頂高門", "ハンドルレス・トール扉"),
};

export const HARDWARE_TIER_LABEL: Record<HardwareTier, I18n> = {
  domestic_dtc: tr("DTC / Dongtai (value)", "东泰 DTC 缓冲五金（高性价比）", "東泰 DTC 緩衝五金（高性價比）", "DTCソフトクローズ金物（標準）"),
  mid_hettich: tr("Hettich (mid-range)", "海蒂诗 Hettich 阻尼五金", "海蒂詩 Hettich 阻尼五金", "ヘティヒ金物（中級）"),
  premium_blum: tr("Blum (flagship)", "百隆 Blum 顶级缓冲五金", "百隆 Blum 頂級緩衝五金", "ブルム金物（ハイグレード）"),
};

export const GRAIN_DIR_LABEL: Record<GrainDirection, I18n> = {
  vertical: tr("Vertical grain (locked)", "竖纹锁定（顺纹开料）", "豎紋鎖定（順紋開料）", "縦木目（方向固定）"),
  horizontal: tr("Horizontal grain (locked)", "横纹锁定（顺纹开料）", "橫紋鎖定（順紋開料）", "横木目（方向固定）"),
  none: tr("Solid colour (free rotation)", "纯色无纹（可旋转省料）", "純色無紋（可旋轉慳料）", "無地（回転最適化可）"),
};

export const ZONE_KIND_LABEL: Record<ZoneKind, I18n> = {
  hanging_long: tr("Long hanging", "长衣挂衣区", "長衣掛衣區", "ロングハンガー"),
  hanging_double: tr("Double hanging", "上下双挂短衣区", "上下雙掛短衣區", "上下2段ハンガー"),
  shelves: tr("Adjustable shelves", "活动层板叠放区", "活動層板疊放區", "可動棚エリア"),
  drawers: tr("Drawer stack", "抽屉收纳区", "抽屜收納區", "引き出しユニット"),
  appliance_bay: tr("Built-in appliance bay", "嵌入式电器位", "嵌入式電器位", "ビルトイン家電枠"),
  shoe_rack: tr("Shoe rack shelves", "鞋柜多层板", "鞋櫃多層板", "シューズ棚"),
  tv_niche: tr("TV recess & console", "电视内嵌区 + 地台抽", "電視內嵌區 + 地台抽", "テレビニッチ＋下台"),
  open_display: tr("Open display niche", "开放展示格", "開放展示格", "オープン飾り棚"),
  water_bar: tr("Water bar & track socket alcove", "水吧镂空台 + 轨道插座槽", "水吧鏤空台 + 軌道插座槽", "水バー・電源レールニッチ"),
  washer_dryer_stack: tr("600×650mm stacked washer/dryer bay", "洗烘叠放 600×650 嵌入位", "洗烘疊放 600×650 嵌入位", "洗濯乾燥機ビルトイン枠"),
  cleaning_tall: tr("Cleaning tall & robot-dock cutout", "家政工具高柜 + 扫地机基站位", "家政工具高櫃 + 掃地機基站位", "掃除用具トール＋ロボット掃除機基地"),
  vanity_basin: tr("Floating basin & wall-drain cutout", "台下盆 + 墙排下水避让区", "台下盆 + 牆排下水避讓區", "洗面ボウル＋壁排水回避枠"),
  bay_desk: tr("Cantilevered bay-window desk", "飘窗延伸书桌位", "飄窗延伸書桌位", "出窓一体型デスク部"),
};

export const BOARD_FORMATS: BoardFormat[] = [
  {
    id: "std_1220x2440",
    label: tr("Standard 4×8 ft (1220×2440 mm)", "国标 4×8 尺 (1220×2440 mm)", "標準 4×8 呎 (1220×2440 mm)", "標準 4×8板 (1220×2440 mm)"),
    widthMm: 1220,
    lengthMm: 2440,
    trimMm: 10,
  },
  {
    id: "tall_1220x2750",
    label: tr("Tall 9 ft one-piece door (1220×2750 mm)", "加长 9 尺一门到顶 (1220×2750 mm)", "加長 9 呎一門到頂 (1220×2750 mm)", "トール 9尺板 (1220×2750 mm)"),
    widthMm: 1220,
    lengthMm: 2750,
    trimMm: 10,
  },
  {
    id: "wide_1830x2440",
    label: tr("Wide 6×8 ft (1830×2440 mm)", "宽幅 6×8 尺 (1830×2440 mm)", "寬幅 6×8 呎 (1830×2440 mm)", "ワイド 6×8板 (1830×2440 mm)"),
    widthMm: 1830,
    lengthMm: 2440,
    trimMm: 10,
  },
];

export function findBoardFormat(id?: string): BoardFormat {
  return BOARD_FORMATS.find((b) => b.id === id) ?? BOARD_FORMATS[0];
}

export type CabinetPreset = {
  id: string;
  kind: CabinetKind;
  label: I18n;
  blurb: I18n;
  roomKinds: Room["kind"][];
  defaults: Omit<CabinetSpec, "id" | "roomId" | "worldPos">;
};

export const CABINET_PRESETS: CabinetPreset[] = [
  {
    id: "wardrobe_master_2400",
    kind: "wardrobe",
    label: tr("Master Wardrobe (2.4m)", "主卧顶天立地衣柜 (2.4m)", "主人房頂天立地衣櫃 (2.4m)", "主寝室ワードローブ (2.4m)"),
    blurb: tr("Long coat bay + double shirts + 3 drawers + top bedding shelf", "长衣区 + 双挂短衣 + 3 抽屉 + 顶部被褥区", "長衣區 + 雙掛短衣 + 3 抽屜 + 頂部被褥區", "コート掛け＋2段ハンガー＋引出し3段＋天袋"),
    roomKinds: ["bedroom"],
    defaults: {
      presetId: "wardrobe_master_2400",
      kind: "wardrobe",
      widthMm: 2400,
      heightMm: 2400,
      depthMm: 600,
      toeKickMm: 80,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "enf_particle",
      doorStyle: "pet_skin",
      hardwareTier: "domestic_dtc",
      grainDirection: "vertical",
      carcassColor: "#e8dfd2",
      doorColor: "#f3efe8",
      zones: [
        { id: "z1", kind: "hanging_long", widthRatio: 1, shelves: 1, hangingRods: 1 },
        { id: "z2", kind: "hanging_double", widthRatio: 1, shelves: 1, hangingRods: 2 },
        { id: "z3", kind: "drawers", widthRatio: 1, shelves: 3, drawers: 3 },
      ],
    },
  },
  {
    id: "wardrobe_compact_1600",
    kind: "wardrobe",
    label: tr("Compact Bedroom Wardrobe (1.6m)", "次卧紧凑双区衣柜 (1.6m)", "客房緊湊雙區衣櫃 (1.6m)", "コンパクト衣類収納 (1.6m)"),
    blurb: tr("Double hanging + shelves & 2 drawers for secondary bedrooms", "短衣双挂 + 叠放层板 + 2 抽屉，适合次卧/儿童房", "短衣雙掛 + 疊放層板 + 2 抽屜，適合客房/兒童房", "2段ハンガー＋棚＋引出し2段（個室向け）"),
    roomKinds: ["bedroom"],
    defaults: {
      presetId: "wardrobe_compact_1600",
      kind: "wardrobe",
      widthMm: 1600,
      heightMm: 2400,
      depthMm: 580,
      toeKickMm: 80,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "enf_particle",
      doorStyle: "flat_matte",
      hardwareTier: "domestic_dtc",
      grainDirection: "vertical",
      carcassColor: "#e6dccf",
      doorColor: "#ede7dc",
      zones: [
        { id: "z1", kind: "hanging_double", widthRatio: 1, shelves: 1, hangingRods: 2 },
        { id: "z2", kind: "drawers", widthRatio: 1, shelves: 3, drawers: 2 },
      ],
    },
  },
  {
    id: "wardrobe_sliding_2000",
    kind: "wardrobe",
    label: tr("Sliding-Door Wardrobe (2.0m)", "窄过道推拉门衣柜 (2.0m)", "窄過道趟門衣櫃 (2.0m)", "引き戸ワードローブ (2.0m)"),
    blurb: tr("Zero door-swing clearance for tight bedroom walkways", "免平开门回转半径，适合床侧窄过道卧室", "免平開門轉彎位，適合床側窄過道睡房", "扉の開閉スペース不要で狭い通路に最適"),
    roomKinds: ["bedroom"],
    defaults: {
      presetId: "wardrobe_sliding_2000",
      kind: "wardrobe",
      widthMm: 2000,
      heightMm: 2400,
      depthMm: 620,
      toeKickMm: 80,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "enf_particle",
      doorStyle: "sliding",
      hardwareTier: "mid_hettich",
      grainDirection: "none",
      carcassColor: "#e8e0d4",
      doorColor: "#f5f2ec",
      zones: [
        { id: "z1", kind: "hanging_long", widthRatio: 1, shelves: 1, hangingRods: 1 },
        { id: "z2", kind: "drawers", widthRatio: 1, shelves: 3, drawers: 2 },
      ],
    },
  },
  {
    id: "kitchen_base_2400",
    kind: "kitchen_base",
    label: tr("Kitchen Base Run (2.4m)", "厨房标准地柜 (2.4m)", "廚房標準地櫃 (2.4m)", "キッチン下台セット (2.4m)"),
    blurb: tr("Moisture-resistant plywood carcass with pot drawers & sink bay", "防潮多层板柜体 + 锅具大抽 + 水槽柜位", "防潮多層板櫃體 + 鍋具大抽 + 洗碗盆櫃位", "耐湿合板キャビネット＋鍋用引出し＋シンク下収納"),
    roomKinds: ["kitchen"],
    defaults: {
      presetId: "kitchen_base_2400",
      kind: "kitchen_base",
      widthMm: 2400,
      heightMm: 820,
      depthMm: 600,
      toeKickMm: 100,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "plywood_multi",
      doorStyle: "pet_skin",
      hardwareTier: "mid_hettich",
      grainDirection: "none",
      carcassColor: "#ebe8e2",
      doorColor: "#d9dfd8",
      zones: [
        { id: "z1", kind: "shelves", widthRatio: 1, shelves: 1, applianceLabel: "sink" },
        { id: "z2", kind: "drawers", widthRatio: 1, shelves: 0, drawers: 3 },
        { id: "z3", kind: "shelves", widthRatio: 1, shelves: 1, applianceLabel: "hob" },
      ],
    },
  },
  {
    id: "kitchen_wall_2400",
    kind: "kitchen_wall",
    label: tr("Kitchen Wall Cabinet (2.4m)", "厨房吊柜 (2.4m)", "廚房吊櫃 (2.4m)", "キッチン吊戸棚 (2.4m)"),
    blurb: tr("350mm shallow wall cabinets with adjustable shelves", "350mm 防碰头浅吊柜，内置活动隔板", "350mm 防撞頭淺吊櫃，內置活動隔板", "頭を打ちにくい奥行350mmの吊戸棚"),
    roomKinds: ["kitchen"],
    defaults: {
      presetId: "kitchen_wall_2400",
      kind: "kitchen_wall",
      widthMm: 2400,
      heightMm: 720,
      depthMm: 350,
      toeKickMm: 0,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "plywood_multi",
      doorStyle: "pet_skin",
      hardwareTier: "mid_hettich",
      grainDirection: "none",
      carcassColor: "#f0ede8",
      doorColor: "#f4f2ee",
      zones: [
        { id: "z1", kind: "shelves", widthRatio: 1, shelves: 2 },
        { id: "z2", kind: "shelves", widthRatio: 1, shelves: 2 },
        { id: "z3", kind: "shelves", widthRatio: 1, shelves: 2 },
      ],
    },
  },
  {
    id: "kitchen_tall_1200",
    kind: "kitchen_tall",
    label: tr("Kitchen Oven & Pantry Tall Unit (1.2m)", "厨房高柜 + 蒸烤箱电器位 (1.2m)", "廚房高櫃 + 蒸焗爐電器位 (1.2m)", "家電収納＋パントリー高台 (1.2m)"),
    blurb: tr("Built-in oven/steamer bay + deep pantry shelves & drawers", "内置蒸烤箱电器格 + 深层零食拉篮/储物柜", "內置蒸焗爐電器格 + 深層零食儲物櫃", "ビルトインオーブン枠＋食品庫棚・引出し"),
    roomKinds: ["kitchen"],
    defaults: {
      presetId: "kitchen_tall_1200",
      kind: "kitchen_tall",
      widthMm: 1200,
      heightMm: 2350,
      depthMm: 600,
      toeKickMm: 100,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "plywood_multi",
      doorStyle: "pet_skin",
      hardwareTier: "mid_hettich",
      grainDirection: "none",
      carcassColor: "#e9e4dc",
      doorColor: "#d9dfd8",
      zones: [
        { id: "z1", kind: "appliance_bay", widthRatio: 1, shelves: 2, drawers: 2, applianceLabel: "oven" },
        { id: "z2", kind: "shelves", widthRatio: 1, shelves: 5, drawers: 1 },
      ],
    },
  },
  {
    id: "entryway_shoe_1400",
    kind: "entryway",
    label: tr("Entryway Shoe & Coat Cabinet (1.4m)", "玄关顶天立地鞋柜 (1.4m)", "玄關頂天立地鞋櫃 (1.4m)", "玄関シューズ・コート収納 (1.4m)"),
    blurb: tr("Adjustable shoe shelves + open key niche + coat hanging bay", "活动层板鞋位 + 中空置物台 + 次净衣挂区", "活動層板鞋位 + 中空置物台 + 外套掛衣區", "可動靴棚＋鍵置きニッチ＋コート掛け"),
    roomKinds: ["living", "other"],
    defaults: {
      presetId: "entryway_shoe_1400",
      kind: "entryway",
      widthMm: 1400,
      heightMm: 2400,
      depthMm: 380,
      toeKickMm: 120,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "enf_particle",
      doorStyle: "flat_matte",
      hardwareTier: "domestic_dtc",
      grainDirection: "vertical",
      carcassColor: "#dfc9ac",
      doorColor: "#f3efe8",
      zones: [
        { id: "z1", kind: "shoe_rack", widthRatio: 1.4, shelves: 6, drawers: 1 },
        { id: "z2", kind: "hanging_long", widthRatio: 0.8, shelves: 2, hangingRods: 1 },
      ],
    },
  },
  {
    id: "tv_wall_3000",
    kind: "tv_wall",
    label: tr("Living Room TV Storage Wall (3.0m)", "客厅满墙电视储物柜 (3.0m)", "客廳滿牆電視儲物櫃 (3.0m)", "リビング壁面テレビ収納 (3.0m)"),
    blurb: tr("80% closed storage + 20% display + recessed TV bay & drawers", "藏八露二满墙收纳 + 电视内嵌区 + 底部抽屉", "藏八露二滿牆收納 + 電視內嵌區 + 底部抽屜", "見せる・隠す収納＋テレビニッチ＋下台引出し"),
    roomKinds: ["living"],
    defaults: {
      presetId: "tv_wall_3000",
      kind: "tv_wall",
      widthMm: 3000,
      heightMm: 2400,
      depthMm: 380,
      toeKickMm: 60,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "enf_particle",
      doorStyle: "pet_skin",
      hardwareTier: "domestic_dtc",
      grainDirection: "vertical",
      carcassColor: "#d9c2a3",
      doorColor: "#f2eee7",
      zones: [
        { id: "z1", kind: "open_display", widthRatio: 0.7, shelves: 5 },
        { id: "z2", kind: "tv_niche", widthRatio: 1.8, shelves: 1, drawers: 3, applianceLabel: "tv" },
        { id: "z3", kind: "shelves", widthRatio: 0.8, shelves: 5 },
      ],
    },
  },
  // Item #161 Wave 3: 4 High-Frequency Living Custom Cabinetry Presets
  {
    id: "sideboard_waterbar_1800",
    kind: "sideboard",
    label: tr("Dining Sideboard & Water Bar (1.8m)", "餐边柜 + 水吧台/玻璃展示吊柜 (1.8m)", "餐邊櫃 + 水吧台/玻璃展示吊櫃 (1.8m)", "水バー付ダイニングボード (1.8m)"),
    blurb: tr(
      "Water-dispenser & coffee alcove + power track slot + tinted glass display uppers + 3 drawers",
      "管线机/咖啡机镂空水吧台 + 轨道插座槽位 + 极窄玻璃展示吊柜 + 3 抽屉收纳",
      "管線機/咖啡機鏤空水吧台 + 軌道插座槽位 + 極窄玻璃展示吊櫃 + 3 抽屜收納",
      "給湯器・コーヒーニッチ＋電源レール＋ガラス吊戸棚＋引出し3段",
    ),
    roomKinds: ["dining", "living"],
    defaults: {
      presetId: "sideboard_waterbar_1800",
      kind: "sideboard",
      widthMm: 1800,
      heightMm: 2350,
      depthMm: 400,
      toeKickMm: 80,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "enf_particle",
      doorStyle: "fluted_glass",
      hardwareTier: "mid_hettich",
      grainDirection: "vertical",
      carcassColor: "#e6dbc8",
      doorColor: "#f4f0e8",
      interiorLed: true,
      zones: [
        { id: "z1", kind: "water_bar", widthRatio: 1.8, shelves: 2, drawers: 3, applianceLabel: "water_bar" },
        { id: "z2", kind: "shelves", widthRatio: 0.9, shelves: 5 },
      ],
    },
  },
  {
    id: "balcony_laundry_1800",
    kind: "balcony_laundry",
    label: tr("Balcony Washer-Dryer Housekeeping Unit (1.8m)", "阳台洗烘家政柜 + 扫地机基站位 (1.8m)", "陽台洗烘家政櫃 + 掃地機基站位 (1.8m)", "バルコニー洗乾・家事収納 (1.8m)"),
    blurb: tr(
      "600×650mm stacked washer/dryer bay + hand-wash basin + robot-dock cutout + broom tall bay",
      "洗烘叠放 600×650mm 嵌入机身 + 侧边手洗搓衣台 + 底部扫地机上下水基站镂空 + 清洁高柜",
      "洗烘疊放 600×650mm 嵌入機身 + 側邊手洗搓衣台 + 底部掃地機上下水基站鏤空 + 清潔高櫃",
      "洗濯乾燥機縦積み＋手洗いシンク＋ロボット掃除機基地＋掃除用具高台",
    ),
    roomKinds: ["balcony", "laundry", "living"],
    defaults: {
      presetId: "balcony_laundry_1800",
      kind: "balcony_laundry",
      widthMm: 1800,
      heightMm: 2350,
      depthMm: 680,
      toeKickMm: 80,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "plywood_multi",
      doorStyle: "pet_skin",
      hardwareTier: "mid_hettich",
      grainDirection: "none",
      carcassColor: "#eae6df",
      doorColor: "#f3f1ec",
      zones: [
        { id: "z1", kind: "washer_dryer_stack", widthRatio: 1.1, shelves: 1, applianceLabel: "washer_dryer" },
        { id: "z2", kind: "vanity_basin", widthRatio: 1.0, shelves: 2, drawers: 1, applianceLabel: "handwash_sink" },
        { id: "z3", kind: "cleaning_tall", widthRatio: 0.85, shelves: 3, applianceLabel: "robot_dock" },
      ],
    },
  },
  {
    id: "bath_vanity_1000",
    kind: "bath_vanity",
    label: tr("Floating Bath Vanity + Mirror Cabinet (1.0m)", "浴室悬浮柜 + 镜柜（含壁挂马桶预览）(1.0m)", "浴室懸浮櫃 + 鏡櫃（含壁掛馬桶預覽）(1.0m)", "フロート洗面台＋ミラーキャビネット (1.0m)"),
    blurb: tr(
      "Suspended anti-splash LED vanity + mirror cabinet w/ hairdryer cubby + wall-drain cutout + optional wall-hung toilet",
      "防潮多层板悬浮浴室柜 + 下沿感应灯带 + 半开放吹风机镜柜 + 墙排避让 + 可勾选壁挂马桶/干湿挡水条",
      "防潮多層板懸浮浴室櫃 + 下沿感應燈帶 + 半開放風筒鏡櫃 + 牆排避讓 + 可勾選壁掛馬桶/乾濕擋水條",
      "耐湿フロート洗面台＋下端LED＋ドライヤー棚ミラー＋壁掛けトイレ対応",
    ),
    roomKinds: ["bathroom"],
    defaults: {
      presetId: "bath_vanity_1000",
      kind: "bath_vanity",
      widthMm: 1000,
      heightMm: 520,
      depthMm: 500,
      toeKickMm: 0,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "plywood_multi",
      doorStyle: "pet_skin",
      hardwareTier: "mid_hettich",
      grainDirection: "none",
      carcassColor: "#e6e2da",
      doorColor: "#d9e0dc",
      interiorLed: true,
      bathOptions: {
        wallHungToilet: true,
        wetDryShowerCurb: true,
        underVanityLed: true,
        wallDrainCutout: true,
      },
      zones: [
        { id: "z1", kind: "vanity_basin", widthRatio: 1.4, shelves: 1, drawers: 2, applianceLabel: "basin" },
        { id: "z2", kind: "open_display", widthRatio: 0.6, shelves: 2, applianceLabel: "hairdryer" },
      ],
    },
  },
  {
    id: "bay_window_desk_1800",
    kind: "bay_window_desk",
    label: tr("Bay-Window Drawer & Study Desk (1.8m)", "飘窗抽屉柜 / 书桌一体柜 (1.8m)", "飄窗抽屜櫃 / 書桌一體櫃 (1.8m)", "出窓引き出し＋一体型書斎デスク (1.8m)"),
    blurb: tr(
      "Low bay-window storage drawers + cantilevered writing desk + side open bookshelf for bedroom/study/living",
      "飘窗矮抽屉储物 + 延伸防碰腿书桌台面 + 侧边绘本/书架格，适配卧室/书房/客厅/阳台",
      "飄窗矮抽屜儲物 + 延伸防撞腳書桌台面 + 側邊繪本/書架格，適配睡房/書房/客廳/陽台",
      "出窓下引き出し収納＋一体型デスク＋本棚オープン収納（寝室・書斎向け）",
    ),
    roomKinds: ["bedroom", "study", "living", "balcony", "dining"],
    defaults: {
      presetId: "bay_window_desk_1800",
      kind: "bay_window_desk",
      widthMm: 1800,
      heightMm: 750,
      depthMm: 550,
      toeKickMm: 60,
      carcassThicknessMm: 18,
      backThicknessMm: 9,
      doorThicknessMm: 18,
      material: "enf_particle",
      doorStyle: "flat_matte",
      hardwareTier: "domestic_dtc",
      grainDirection: "horizontal",
      carcassColor: "#e3d3bc",
      doorColor: "#f3efe6",
      zones: [
        { id: "z1", kind: "drawers", widthRatio: 1.2, shelves: 0, drawers: 3 },
        { id: "z2", kind: "bay_desk", widthRatio: 1.3, shelves: 1, drawers: 1, applianceLabel: "desk" },
        { id: "z3", kind: "open_display", widthRatio: 0.6, shelves: 3 },
      ],
    },
  },
];

export function findCabinetPreset(id?: string): CabinetPreset | undefined {
  return CABINET_PRESETS.find((p) => p.id === id);
}

export function defaultPresetForKind(kind: CabinetKind): CabinetPreset {
  return CABINET_PRESETS.find((p) => p.kind === kind) ?? CABINET_PRESETS[0];
}

export function createCabinetFromPreset(
  presetId: string,
  overrides: Partial<CabinetSpec> & { id: string },
): CabinetSpec {
  const preset = findCabinetPreset(presetId) ?? CABINET_PRESETS[0];
  return {
    ...structuredClone(preset.defaults),
    ...overrides,
    zones: overrides.zones ? structuredClone(overrides.zones) : structuredClone(preset.defaults.zones),
  };
}

const SWING_PRIORITY: Record<Room["kind"], number> = {
  bathroom: 4,
  laundry: 4,
  bedroom: 3,
  washitsu: 3,
  study: 3,
  kitchen: 2,
  balcony: 2,
  terrace: 2,
  garage: 2,
  basement: 2,
  genkan: 2,
  courtyard: 1,
  dining: 1,
  other: 1,
  stairwell: 0,
  void: 0,
  living: 0,
};

type InwardSwingArc = { hinge: Pt; inward: Pt; latchDir: Pt; leafRadiusM: number };

/** Compute inward-swinging hinged door arcs for a room (matching spatial/usageField.ts without circular import). */
function roomInwardDoorArcs(room: Room, fp: Floorplan, leafM = 0.82): InwardSwingArc[] {
  const poly = room.polygon;
  const matched: { doorId: string; x: number; z: number; edgeIdx: number; t: number; len: number; u: Pt; inward: Pt }[] = [];

  for (const door of fp.doors) {
    let best: (typeof matched)[number] | null = null;
    let bestDist = 0.25;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.2) continue;
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      const t = (door.x - a.x) * ux + (door.z - a.z) * uz;
      const perp = Math.abs((door.x - a.x) * -uz + (door.z - a.z) * ux);
      if (perp < bestDist && t > 0.05 && t < len - 0.05) {
        bestDist = perp;
        const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
        let inward = { x: -uz, z: ux };
        if (!pointInPolygon({ x: mid.x + inward.x * 0.1, z: mid.z + inward.z * 0.1 }, poly)) {
          inward = { x: -inward.x, z: -inward.z };
        }
        best = { doorId: door.id, x: door.x, z: door.z, edgeIdx: i, t, len, u: { x: ux, z: uz }, inward };
      }
    }
    if (best) matched.push(best);
  }

  const arcs: InwardSwingArc[] = [];
  for (const m of matched) {
    const isSliding = matched.some(
      (o) => o.doorId !== m.doorId && o.edgeIdx === m.edgeIdx && Math.abs(o.t - m.t) <= 1.05,
    );
    if (isSliding) continue;

    const outside = { x: m.x - m.inward.x * 0.35, z: m.z - m.inward.z * 0.35 };
    const adj = fp.rooms.find((r) => r.id !== room.id && pointInPolygon(outside, r.polygon));
    if (adj) {
      const myPrio = SWING_PRIORITY[room.kind];
      const adjPrio = SWING_PRIORITY[adj.kind];
      const swingsIntoMe =
        myPrio > adjPrio ||
        (myPrio === adjPrio && (room.area < adj.area || (room.area === adj.area && room.id < adj.id)));
      if (!swingsIntoMe) continue;
    }

    const sign = m.t <= m.len / 2 ? -1 : 1;
    const halfLeaf = leafM / 2;
    arcs.push({
      hinge: { x: m.x + m.u.x * sign * halfLeaf, z: m.z + m.u.z * sign * halfLeaf },
      inward: m.inward,
      latchDir: { x: -m.u.x * sign, z: -m.u.z * sign },
      leafRadiusM: leafM,
    });
  }
  return arcs;
}

function pointNearDoorSwing(p: Pt, arc: InwardSwingArc, marginM = 0.05): boolean {
  const rx = p.x - arc.hinge.x;
  const rz = p.z - arc.hinge.z;
  const d = Math.hypot(rx, rz);
  if (d > arc.leafRadiusM + marginM) return false;
  const alongInward = rx * arc.inward.x + rz * arc.inward.z;
  const alongLatch = rx * arc.latchDir.x + rz * arc.latchDir.z;
  return alongInward >= -marginM && alongLatch >= -marginM;
}

const CAB_WALL_OFFSET_M = 0.065; // clears WALL_T/2 (0.06m) inner wall plaster + 5mm scribe gap
const ELEVATED_CAB_THRESHOLD_M = CABINET_ELEVATED_THRESHOLD_M;

type SimpleObb = {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  ux: number;
  uz: number;
  fx: number;
  fz: number;
};

function makeSimpleObb(cx: number, cz: number, w: number, d: number, rotDeg: number): SimpleObb {
  const rad = (rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { cx, cz, halfW: w / 2, halfD: d / 2, ux: c, uz: -s, fx: s, fz: c };
}

function simpleObbOverlaps(a: SimpleObb, b: SimpleObb, eps = 0.005): boolean {
  const dx = b.cx - a.cx;
  const dz = b.cz - a.cz;
  const axes: [number, number][] = [
    [a.ux, a.uz],
    [a.fx, a.fz],
    [b.ux, b.uz],
    [b.fx, b.fz],
  ];
  for (const [ax, az] of axes) {
    const dist = Math.abs(dx * ax + dz * az);
    const ra = Math.abs(a.ux * ax + a.uz * az) * a.halfW + Math.abs(a.fx * ax + a.fz * az) * a.halfD;
    const rb = Math.abs(b.ux * ax + b.uz * az) * b.halfW + Math.abs(b.fx * ax + b.fz * az) * b.halfD;
    if (dist >= ra + rb - eps) return false;
  }
  return true;
}

function simpleObbInsidePoly(obb: SimpleObb, poly: Pt[], inset = 0.01): boolean {
  const hw = Math.max(0, obb.halfW - inset);
  const hd = Math.max(0, obb.halfD - inset);
  for (const sx of [-1, 0, 1]) {
    for (const sz of [-1, 0, 1]) {
      const p: Pt = {
        x: obb.cx + obb.ux * hw * sx + obb.fx * hd * sz,
        z: obb.cz + obb.uz * hw * sx + obb.fz * hd * sz,
      };
      if (!pointInPolygon(p, poly)) return false;
    }
  }
  return true;
}

function obbHitsDoorArc(obb: SimpleObb, arc: InwardSwingArc, marginM = 0.03): boolean {
  for (const sx of [-1, -0.5, 0, 0.5, 1]) {
    for (const sz of [-1, 0, 1]) {
      const p: Pt = {
        x: obb.cx + obb.ux * obb.halfW * sx + obb.fx * obb.halfD * sz,
        z: obb.cz + obb.uz * obb.halfW * sx + obb.fz * obb.halfD * sz,
      };
      if (pointNearDoorSwing(p, arc, marginM)) return true;
    }
  }
  return false;
}

function roomObstaclesForCabinet(
  room: Room,
  elevationM: number,
  placements?: Placement[],
  existingCabinets?: CabinetSpec[],
  levelIndex = 0,
): { bodyObstacles: SimpleObb[]; doorObstacles: SimpleObb[] } {
  const bodyObstacles: SimpleObb[] = [];
  const doorObstacles: SimpleObb[] = [];
  const isElevated = elevationM >= ELEVATED_CAB_THRESHOLD_M;

  if (!isElevated && placements?.length) {
    for (const p of placements) {
      if ((p.levelIndex ?? 0) !== levelIndex) continue;
      if (p.roomId !== room.id) continue;
      const it = findItem(p.itemId);
      if (!it || it.shape === "rug" || it.shape === "cushion") continue;
      const eff = getEffectivePlacementSize(p, it);
      // Pad body obstacle by 0.06m total (3cm per side) so cabinets never touch or clip into furniture
      bodyObstacles.push(makeSimpleObb(p.x, p.z, eff.w + 0.06, eff.d + 0.06, p.rot));
      if (furnitureBlocksCabinetDoor(it)) {
        doorObstacles.push(makeSimpleObb(p.x, p.z, eff.w + 0.02, eff.d + 0.02, p.rot));
      }
    }
  }

  if (existingCabinets?.length) {
    for (const c of existingCabinets) {
      if (!c.worldPos) continue;
      if ((c.levelIndex ?? 0) !== levelIndex) continue;
      if (c.roomId && c.roomId !== room.id) continue;
      const cElev = c.worldPos.elevationM ?? (c.kind === "kitchen_wall" ? 1.48 : 0);
      const cIsElevated = cElev >= ELEVATED_CAB_THRESHOLD_M;
      if (cIsElevated !== isElevated) continue;
      const cabObb = makeSimpleObb(
        c.worldPos.x,
        c.worldPos.z,
        c.widthMm / 1000 + 0.04,
        c.depthMm / 1000 + 0.04,
        c.worldPos.rot,
      );
      bodyObstacles.push(cabObb);
      if (!isElevated) {
        doorObstacles.push(cabObb);
        // Never place a new floor-standing cabinet inside an existing cabinet's door-opening zone
        const existingDoor = cabinetDoorClearanceObb(c);
        if (existingDoor) {
          bodyObstacles.push({
            cx: existingDoor.cx,
            cz: existingDoor.cz,
            halfW: existingDoor.halfW,
            halfD: existingDoor.halfD,
            ux: existingDoor.ux,
            uz: existingDoor.uz,
            fx: existingDoor.fx,
            fz: existingDoor.fz,
          });
        }
      }
    }
  }
  return { bodyObstacles, doorObstacles };
}

/**
 * Find all maximal contiguous clear intervals [start, end] along wall segment (a->b) clear of door swings,
 * body obstacles, front door-opening clearance obstacles & blocked stairwell/void polygons.
 */
function clearIntervalsAlongWall(
  a: Pt,
  u: Pt,
  inward: Pt,
  len: number,
  depthM: number,
  rot: number,
  arcs: InwardSwingArc[],
  bodyObstacles: SimpleObb[],
  doorObstacles: SimpleObb[],
  doorClearDepthM: number,
  minSpanM: number,
  blockedPolygons: Pt[][] = [],
): { start: number; end: number }[] {
  const pad = 0.09; // wall-corner scribing clearance
  if (len <= pad * 2 + minSpanM - 1e-4) return [];

  const step = 0.04;
  const depthSamples = [CAB_WALL_OFFSET_M, CAB_WALL_OFFSET_M + depthM * 0.5, CAB_WALL_OFFSET_M + depthM];
  const out: { start: number; end: number }[] = [];
  let curStart: number | null = null;
  let lastGood = pad;

  for (let t = pad; t <= len - pad + 1e-6; t += step) {
    const tc = Math.min(t, len - pad);
    let blocked = false;

    for (const d of depthSamples) {
      const p = { x: a.x + u.x * tc + inward.x * d, z: a.z + u.z * tc + inward.z * d };
      if (arcs.some((arc) => pointNearDoorSwing(p, arc))) {
        blocked = true;
        break;
      }
      if (blockedPolygons.some((poly) => pointInPolygon(p, poly))) {
        blocked = true;
        break;
      }
    }

    if (!blocked && (bodyObstacles.length || blockedPolygons.length)) {
      const probeCx = a.x + u.x * tc + inward.x * (CAB_WALL_OFFSET_M + depthM / 2);
      const probeCz = a.z + u.z * tc + inward.z * (CAB_WALL_OFFSET_M + depthM / 2);
      const probe = makeSimpleObb(probeCx, probeCz, 0.08, depthM, rot);
      if (bodyObstacles.some((ob) => simpleObbOverlaps(probe, ob, 0))) {
        blocked = true;
      }
      if (!blocked && blockedPolygons.length) {
        const probeOriented = { ...probe, rotDeg: rot };
        if (blockedPolygons.some((poly) => obbOverlapsPolygon(probeOriented, poly, 0.02))) {
          blocked = true;
        }
      }
    }

    // Hard check: front door-opening clearance zone must stay clear of blocking furniture (beds/sofas/desks/nightstands/counters)
    if (!blocked && doorClearDepthM > 0 && doorObstacles.length) {
      const frontCx = a.x + u.x * tc + inward.x * (CAB_WALL_OFFSET_M + depthM + doorClearDepthM / 2);
      const frontCz = a.z + u.z * tc + inward.z * (CAB_WALL_OFFSET_M + depthM + doorClearDepthM / 2);
      const frontProbe = makeSimpleObb(frontCx, frontCz, 0.08, doorClearDepthM, rot);
      if (doorObstacles.some((ob) => simpleObbOverlaps(frontProbe, ob, 0.01))) {
        blocked = true;
      }
    }

    if (!blocked) {
      if (curStart === null) curStart = tc;
      lastGood = tc;
    } else if (curStart !== null) {
      if (lastGood - curStart >= minSpanM) out.push({ start: curStart, end: lastGood });
      curStart = null;
    }
  }
  if (curStart !== null && lastGood - curStart >= minSpanM) {
    out.push({ start: curStart, end: lastGood });
  }
  return out;
}

function pointToSimpleObbDist(p: Pt, obb: SimpleObb): number {
  const dx = p.x - obb.cx;
  const dz = p.z - obb.cz;
  const lx = dx * obb.ux + dz * obb.uz;
  const lz = dx * obb.fx + dz * obb.fz;
  const cx = Math.max(-obb.halfW, Math.min(obb.halfW, lx));
  const cz = Math.max(-obb.halfD, Math.min(obb.halfD, lz));
  return Math.hypot(lx - cx, lz - cz);
}

/**
 * In an empty bedroom, verify whether placing a wardrobe (body + front door clearance) still leaves
 * a clean wall spot for a standard bed without blocking the wardrobe doors.
 * Returns 2 if a solid non-window wall fits the bed, 1 if only a window wall fits, 0 if no bed fits.
 */
function emptyBedroomBedFitScore(
  room: Room,
  fp: Floorplan,
  cabObb: SimpleObb,
  cabFrontObb: SimpleObb | null,
  cabRot: number,
  arcs: InwardSwingArc[],
  win: ReturnType<typeof windowFor>,
  blockedPolys: Pt[][],
): 0 | 1 | 2 {
  const poly = room.polygon;
  const bedW = room.area >= 14 ? 1.6 : room.area >= 11 ? 1.58 : 1.0;
  const bedD = room.area >= 14 ? 2.1 : room.area >= 11 ? 2.08 : 2.02;
  let bestFit: 0 | 1 | 2 = 0;

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const segs = cutDoors(a, b, fp);
    for (const s of segs) {
      const len = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);
      if (len < bedW + 0.08) continue;
      const ux = (s.b.x - s.a.x) / len;
      const uz = (s.b.z - s.a.z) / len;
      const mid = { x: (s.a.x + s.b.x) / 2, z: (s.a.z + s.b.z) / 2 };
      let inward = { x: -uz, z: ux };
      if (!pointInPolygon({ x: mid.x + inward.x * 0.12, z: mid.z + inward.z * 0.12 }, poly)) {
        inward = { x: -inward.x, z: -inward.z };
      }
      const rot = Math.round((((Math.atan2(inward.x, inward.z) * 180) / Math.PI) % 360 + 360) % 360);
      // Do not share the wardrobe wall for the bed headboard
      if (sameWallOrientation(rot, cabRot, 0.7)) continue;
      const isWinWall = segmentOverlapsWindow(s.a, s.b, win);
      if (isWinWall && bestFit >= 1) continue;

      for (let t = bedW / 2 + 0.05; t <= len - bedW / 2 - 0.05 + 1e-6; t += 0.25) {
        const tc = Math.min(t, len - bedW / 2 - 0.05);
        const bx = s.a.x + ux * tc + inward.x * (CAB_WALL_OFFSET_M + bedD / 2);
        const bz = s.a.z + uz * tc + inward.z * (CAB_WALL_OFFSET_M + bedD / 2);
        const bedObb = makeSimpleObb(bx, bz, bedW, bedD, rot);
        if (!simpleObbInsidePoly(bedObb, poly, 0.01)) continue;
        if (fp.doors.some((d) => pointToSimpleObbDist(d, bedObb) < 0.5)) continue;
        if (arcs.some((arc) => obbHitsDoorArc(bedObb, arc, 0.02))) continue;
        if (simpleObbOverlaps(bedObb, cabObb, 0.005)) continue;
        if (cabFrontObb && simpleObbOverlaps(bedObb, cabFrontObb, 0.01)) continue;
        if (blockedPolys.length && blockedPolys.some((bp) => obbOverlapsPolygon({ ...bedObb, rotDeg: rot }, bp, 0.03))) continue;
        if (!isWinWall) return 2;
        bestFit = 1;
      }
    }
  }
  return bestFit;
}

/** In an empty living room, check whether a 3-seater sofa can sit facing this TV wall at comfortable viewing distance. */
function emptyLivingHasFacingSofaSpace(
  room: Room,
  fp: Floorplan,
  cabObb: SimpleObb,
  cabFrontObb: SimpleObb | null,
  inward: Pt,
  cabRot: number,
  blockedPolys: Pt[][],
): boolean {
  const poly = room.polygon;
  const oppRot = (cabRot + 180) % 360;
  for (const dist of [2.4, 2.8, 3.2, 3.6, 2.0]) {
    const sx = cabObb.cx + inward.x * dist;
    const sz = cabObb.cz + inward.z * dist;
    const sofaObb = makeSimpleObb(sx, sz, 2.1, 0.88, oppRot);
    if (!simpleObbInsidePoly(sofaObb, poly, 0.01)) continue;
    if (fp.doors.some((d) => pointToSimpleObbDist(d, sofaObb) < 0.5)) continue;
    if (simpleObbOverlaps(sofaObb, cabObb, 0.005)) continue;
    if (cabFrontObb && simpleObbOverlaps(sofaObb, cabFrontObb, 0.01)) continue;
    if (blockedPolys.length && blockedPolys.some((bp) => obbOverlapsPolygon({ ...sofaObb, rotDeg: oppRot }, bp, 0.03))) continue;
    return true;
  }
  return false;
}

function segmentOverlapsWindow(a: Pt, b: Pt, win: ReturnType<typeof windowFor>): boolean {
  if (!win) return false;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len < 0.1) return false;
  const ux = (b.x - a.x) / len;
  const uz = (b.z - a.z) / len;
  const perpA = Math.abs((win.a.x - a.x) * -uz + (win.a.z - a.z) * ux);
  const perpB = Math.abs((win.b.x - a.x) * -uz + (win.b.z - a.z) * ux);
  if (perpA > 0.15 || perpB > 0.15) return false;
  const tA = (win.a.x - a.x) * ux + (win.a.z - a.z) * uz;
  const tB = (win.b.x - a.x) * ux + (win.b.z - a.z) * uz;
  const lo = Math.min(tA, tB);
  const hi = Math.max(tA, tB);
  return hi > 0.05 && lo < len - 0.05;
}

export type PlaceCabinetOptions = {
  kind: CabinetKind;
  depthMm: number;
  maxWidthMm: number;
  minWidthMm?: number;
  elevationM?: number;
  doorStyle?: DoorStyle;
  /** When true (default for wardrobes), fall back to sliding doors (500mm clearance) if hinged (550mm) cannot fit cleanly. */
  allowSlidingFallback?: boolean;
  placements?: Placement[];
  existingCabinets?: CabinetSpec[];
  levelIndex?: number;
  levels?: LevelsSettings;
  blockedPolygons?: Pt[][];
};

/**
 * Pick the best collision-free, door-swing-clear & cabinet-door-clearance-safe wall placement for a custom cabinet.
 * Hard rules:
 * - Never place a bedroom wardrobe on a bed's headboard wall;
 * - Never place a living room TV wall on the sofa's back wall;
 * - Always enforce >= 550mm (hinged) or >= 500mm (sliding/open) unobstructed front opening clearance,
 *   automatically trimming cabinet width around nightstands/desks or switching wardrobes to sliding doors when needed.
 */
export function placeCabinetOnBestWall(
  room: Room,
  fp: Floorplan,
  opts: PlaceCabinetOptions,
): { widthMm: number; worldPos: { x: number; z: number; rot: number; elevationM?: number }; recommendedDoorStyle?: DoorStyle } | null {
  if (room.kind === "void" || room.kind === "stairwell") return null;
  const poly = room.polygon;
  const depthM = opts.depthMm / 1000;
  const elevationM =
    opts.elevationM ?? (opts.kind === "kitchen_wall" ? 1.48 : opts.kind === "bath_vanity" ? 0.3 : 0);
  const isElevated = elevationM >= ELEVATED_CAB_THRESHOLD_M || opts.kind === "kitchen_wall";
  const minWidthMm = Math.max(500, opts.minWidthMm ?? (opts.kind === "bath_vanity" ? 700 : 800));
  const minSpanM = minWidthMm / 1000;
  const targetLevel = opts.levelIndex ?? 0;
  const blockedPolys = opts.blockedPolygons ?? (opts.levels ? getBlockedFloorPolygonsForLevel(opts.levels, targetLevel) : []);
  const arcs = roomInwardDoorArcs(room, fp);
  const { bodyObstacles, doorObstacles } = roomObstaclesForCabinet(
    room,
    elevationM,
    opts.placements,
    opts.existingCabinets,
    targetLevel,
  );
  const win = windowFor(room, fp);

  // Room semantic anchors (sofa for TV wall facing; beds for bedroom wardrobe clearance)
  const roomPlacements = (opts.placements ?? []).filter((p) => p.roomId === room.id && (p.levelIndex ?? 0) === targetLevel);
  const sofa = roomPlacements.find((p) => findItem(p.itemId)?.shape === "sofa");
  const sofaFront = sofa ? { x: Math.sin((sofa.rot * Math.PI) / 180), z: Math.cos((sofa.rot * Math.PI) / 180) } : null;
  const beds = roomPlacements.filter((p) => findItem(p.itemId)?.shape === "bed");

  type ScoredCand = {
    widthMm: number;
    worldPos: { x: number; z: number; rot: number; elevationM?: number };
    score: number;
  };

  const evaluateClearancePass = (doorClearDepthM: number): ScoredCand | null => {
    let best: ScoredCand | null = null;

    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const segs = cutDoors(a, b, fp);
      for (const s of segs) {
        const len = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);
        if (len < minSpanM + 0.12) continue;
        const mid = { x: (s.a.x + s.b.x) / 2, z: (s.a.z + s.b.z) / 2 };
        const ux = (s.b.x - s.a.x) / len;
        const uz = (s.b.z - s.a.z) / len;
        let inward = { x: -uz, z: ux };
        if (!pointInPolygon({ x: mid.x + inward.x * 0.12, z: mid.z + inward.z * 0.12 }, poly)) {
          inward = { x: -inward.x, z: -inward.z };
        }
        const rotRad = Math.atan2(inward.x, inward.z);
        const rot = Math.round((((rotRad * 180) / Math.PI) % 360 + 360) % 360);
        const hasWindow = segmentOverlapsWindow(s.a, s.b, win);

        // HARD RULE 1: Bedroom wardrobe NEVER goes on a bed's headboard wall
        if (opts.kind === "wardrobe" && beds.length > 0 && beds.some((bd) => sameWallOrientation(bd.rot, rot, 0.7))) {
          continue;
        }
        // HARD RULE 2: Living room TV/storage wall NEVER goes behind the sofa's back
        if (opts.kind === "tv_wall" && sofa && sameWallOrientation(sofa.rot, rot, 0.5)) {
          continue;
        }

        const intervals = clearIntervalsAlongWall(
          s.a,
          { x: ux, z: uz },
          inward,
          len,
          depthM,
          rot,
          arcs,
          bodyObstacles,
          doorObstacles,
          doorClearDepthM,
          minSpanM,
          blockedPolys,
        );

        for (const iv of intervals) {
          const spanLen = iv.end - iv.start;
          const maxFitMm = Math.min(opts.maxWidthMm, Math.floor((spanLen * 1000) / 100) * 100);
          if (maxFitMm < minWidthMm) continue;

          // Try fitting full width (shrinking in 100mm steps if needed) and verify exact body OBB + front door clearance OBB + polygon + door swing
          let fit: { widthMm: number; cx: number; cz: number; obb: SimpleObb; frontZone: SimpleObb | null } | null = null;
          for (let wMm = maxFitMm; wMm >= minWidthMm; wMm -= 100) {
            const wM = wMm / 1000;
            const halfW = wM / 2;
            // Prefer aligning opposite the sofa when placing a TV wall, else centered in the clear interval
            let targetT = (iv.start + iv.end) / 2;
            if (opts.kind === "tv_wall" && sofa && sofaFront) {
              const dot = inward.x * sofaFront.x + inward.z * sofaFront.z;
              if (dot < -0.5) {
                const projT = (sofa.x - s.a.x) * ux + (sofa.z - s.a.z) * uz;
                targetT = Math.max(iv.start + halfW, Math.min(iv.end - halfW, projT));
              }
            }
            const tryTs = [targetT, (iv.start + iv.end) / 2, iv.start + halfW, iv.end - halfW];
            for (const t of tryTs) {
              const tc = Math.max(iv.start + halfW, Math.min(iv.end - halfW, t));
              const off = CAB_WALL_OFFSET_M + depthM / 2;
              const cx = Math.round((s.a.x + ux * tc + inward.x * off) * 1000) / 1000;
              const cz = Math.round((s.a.z + uz * tc + inward.z * off) * 1000) / 1000;
              const obb = makeSimpleObb(cx, cz, wM, depthM, rot);
              if (!simpleObbInsidePoly(obb, poly, 0.005)) continue;
              if (arcs.some((arc) => obbHitsDoorArc(obb, arc, 0.02))) continue;
              if (bodyObstacles.some((ob) => simpleObbOverlaps(obb, ob, 0.002))) continue;
              if (blockedPolys.length && blockedPolys.some((bp) => obbOverlapsPolygon({ ...obb, rotDeg: rot }, bp, 0.03))) continue;

              let frontZone: SimpleObb | null = null;
              if (doorClearDepthM > 0) {
                const fCx = cx + inward.x * (depthM / 2 + doorClearDepthM / 2);
                const fCz = cz + inward.z * (depthM / 2 + doorClearDepthM / 2);
                frontZone = makeSimpleObb(fCx, fCz, Math.max(0.2, wM - 0.04), doorClearDepthM, rot);
                // Hard guarantee: door-opening clearance zone must be clear of walls directly in front AND clear of all door-blocking furniture
                if (!simpleObbInsidePoly(frontZone, poly, 0.04)) continue;
                if (doorObstacles.some((ob) => simpleObbOverlaps(frontZone!, ob, 0.008))) continue;
              }

              fit = { widthMm: wMm, cx, cz, obb, frontZone };
              break;
            }
            if (fit) break;
          }
          if (!fit) continue;

          let score = fit.widthMm / 1000;
          // Tall cabinets strongly avoid blocking the window wall; bay_window_desk PREFERS the window wall!
          if (hasWindow && opts.kind === "bay_window_desk") score += 2.6;
          else if (hasWindow && opts.kind !== "kitchen_base" && opts.kind !== "bath_vanity") score -= 3.2;

          if (opts.kind === "tv_wall") {
            if (sofa && sofaFront) {
              const dot = inward.x * sofaFront.x + inward.z * sofaFront.z;
              if (dot < -0.5) {
                // Directly opposite wall facing the sofa — ideal architectural TV wall!
                const lateral = Math.abs((fit.cx - sofa.x) * sofaFront.z - (fit.cz - sofa.z) * sofaFront.x);
                score += 6.0 - Math.min(2.5, lateral * 0.5);
              }
            } else if (!roomPlacements.length) {
              // Empty living room: prefer a TV wall with clear viewing depth for a facing sofa
              score += emptyLivingHasFacingSofaSpace(room, fp, fit.obb, fit.frontZone, inward, rot, blockedPolys) ? 4.0 : -4.0;
            }
          }

          if (opts.kind === "wardrobe") {
            if (beds.length > 0) {
              // Prefer perpendicular side wall or bed-foot wall with generous > 0.75m walkway in front
              const generousCx = fit.cx + inward.x * (depthM / 2 + 0.4);
              const generousCz = fit.cz + inward.z * (depthM / 2 + 0.4);
              const generousZone = makeSimpleObb(generousCx, generousCz, Math.max(0.2, fit.widthMm / 1000 - 0.04), 0.75, rot);
              if (!doorObstacles.some((ob) => simpleObbOverlaps(generousZone, ob, 0.01))) {
                score += 1.2;
              }
              const perpToBed = beds.some((bd) => {
                const br = (bd.rot * Math.PI) / 180;
                return Math.abs(Math.sin(br) * inward.x + Math.cos(br) * inward.z) < 0.3;
              });
              if (perpToBed) score += 0.6;
            } else if (!roomPlacements.length && room.kind === "bedroom") {
              // Empty bedroom: reserve the primary solid bed wall so subsequent auto_furnish places the bed cleanly
              const bedFit = emptyBedroomBedFitScore(room, fp, fit.obb, fit.frontZone, rot, arcs, win, blockedPolys);
              score += bedFit === 2 ? 6.0 : bedFit === 1 ? 2.0 : -8.0;
            }
          }

          if (!best || score > best.score) {
            best = {
              widthMm: fit.widthMm,
              worldPos: {
                x: fit.cx,
                z: fit.cz,
                rot,
                ...(elevationM > 0 ? { elevationM } : {}),
              },
              score,
            };
          }
        }
      }
    }

    return best;
  };

  const primaryClearDepth = isElevated
    ? 0
    : opts.doorStyle === "sliding" || opts.doorStyle === "open"
      ? CABINET_DOOR_CLEARANCE_SLIDING_M
      : CABINET_DOOR_CLEARANCE_HINGED_M;

  const primaryBest = evaluateClearancePass(primaryClearDepth);
  const canTrySliding =
    !isElevated &&
    opts.kind === "wardrobe" &&
    opts.allowSlidingFallback !== false &&
    opts.doorStyle !== "sliding" &&
    primaryClearDepth > CABINET_DOOR_CLEARANCE_SLIDING_M;

  if (canTrySliding && (!primaryBest || primaryBest.widthMm < 1200)) {
    const slidingBest = evaluateClearancePass(CABINET_DOOR_CLEARANCE_SLIDING_M);
    if (
      slidingBest &&
      (!primaryBest || slidingBest.widthMm >= primaryBest.widthMm + 400 || slidingBest.score > primaryBest.score + 1.5)
    ) {
      return {
        widthMm: slidingBest.widthMm,
        worldPos: slidingBest.worldPos,
        recommendedDoorStyle: "sliding",
      };
    }
  }

  return primaryBest ? { widthMm: primaryBest.widthMm, worldPos: primaryBest.worldPos } : null;
}

/** Auto-suggest realistic C-end custom cabinets for a floorplan's rooms (furniture-aware, level-aware & zero-clipping). */
export function suggestCabinetsForFloorplan(
  fp: Floorplan,
  ceilingH = 2.6,
  opts?: { placements?: Placement[]; levelIndex?: number; levels?: LevelsSettings; blockedPolygons?: Pt[][]; idPrefix?: string },
): CabinetSettings {
  const fullHeightMm = Math.max(2000, Math.min(2650, Math.round((ceilingH * 1000 - 150) / 50) * 50));
  const items: CabinetSpec[] = [];
  const placements = opts?.placements;
  const levelIndex = opts?.levelIndex ?? 0;
  const levelTag = opts?.levelIndex !== undefined ? { levelIndex: opts.levelIndex } : {};
  const idPrefix = opts?.idPrefix ?? "cab";
  let seq = 1;

  for (const room of fp.rooms) {
    if (room.kind === "bedroom") {
      const presetId = room.area >= 11 ? "wardrobe_master_2400" : "wardrobe_compact_1600";
      const preset = findCabinetPreset(presetId)!;
      const wall = placeCabinetOnBestWall(room, fp, {
        kind: "wardrobe",
        depthMm: preset.defaults.depthMm,
        maxWidthMm: room.area >= 11 ? 2600 : 1800,
        doorStyle: preset.defaults.doorStyle,
        allowSlidingFallback: true,
        placements,
        existingCabinets: items,
        levelIndex,
        levels: opts?.levels,
        blockedPolygons: opts?.blockedPolygons,
      });
      if (!wall) continue;
      items.push(
        createCabinetFromPreset(presetId, {
          id: `${idPrefix}-${seq++}`,
          roomId: room.id,
          ...levelTag,
          widthMm: wall.widthMm,
          heightMm: fullHeightMm,
          ...(wall.recommendedDoorStyle ? { doorStyle: wall.recommendedDoorStyle } : {}),
          worldPos: wall.worldPos,
        }),
      );
    } else if (room.kind === "kitchen") {
      const basePreset = findCabinetPreset("kitchen_base_2400")!;
      const wall = placeCabinetOnBestWall(room, fp, {
        kind: "kitchen_base",
        depthMm: basePreset.defaults.depthMm,
        maxWidthMm: 2800,
        placements,
        existingCabinets: items,
        levelIndex,
        levels: opts?.levels,
        blockedPolygons: opts?.blockedPolygons,
      });
      if (!wall) continue;
      const runW = wall.widthMm;
      items.push(
        createCabinetFromPreset("kitchen_base_2400", {
          id: `${idPrefix}-${seq++}`,
          roomId: room.id,
          ...levelTag,
          widthMm: runW,
          worldPos: wall.worldPos,
        }),
      );
      // Align upper wall cabinet directly above the base run (flush against the same wall)
      const rad = (wall.worldPos.rot * Math.PI) / 180;
      const inwardX = Math.sin(rad);
      const inwardZ = Math.cos(rad);
      const depthShift = (basePreset.defaults.depthMm - 350) / 2000;
      const upperPos = {
        x: Math.round((wall.worldPos.x - inwardX * depthShift) * 1000) / 1000,
        z: Math.round((wall.worldPos.z - inwardZ * depthShift) * 1000) / 1000,
        rot: wall.worldPos.rot,
        elevationM: 1.48,
      };
      items.push(
        createCabinetFromPreset("kitchen_wall_2400", {
          id: `${idPrefix}-${seq++}`,
          roomId: room.id,
          ...levelTag,
          widthMm: runW,
          worldPos: upperPos,
        }),
      );
    } else if (room.kind === "genkan") {
      const entryPreset = findCabinetPreset("entryway_shoe_1400")!;
      const wall = placeCabinetOnBestWall(room, fp, {
        kind: "entryway",
        depthMm: entryPreset.defaults.depthMm,
        maxWidthMm: 1600,
        minWidthMm: 700,
        placements,
        existingCabinets: items,
        levelIndex,
        levels: opts?.levels,
        blockedPolygons: opts?.blockedPolygons,
      });
      if (!wall) continue;
      items.push(
        createCabinetFromPreset("entryway_shoe_1400", {
          id: `${idPrefix}-${seq++}`,
          roomId: room.id,
          ...levelTag,
          widthMm: wall.widthMm,
          heightMm: fullHeightMm,
          worldPos: wall.worldPos,
        }),
      );
    } else if (room.kind === "living" && !items.some((c) => c.kind === "tv_wall")) {
      // Skip auto-adding a full custom TV wall if the living room already has a freestanding catalog TV cabinet
      const hasCatalogTv = (placements ?? []).some(
        (p) => p.roomId === room.id && (p.levelIndex ?? 0) === levelIndex && findItem(p.itemId)?.category === "tv_cabinet",
      );
      if (hasCatalogTv) continue;
      const tvPreset = findCabinetPreset("tv_wall_3000")!;
      const wall = placeCabinetOnBestWall(room, fp, {
        kind: "tv_wall",
        depthMm: tvPreset.defaults.depthMm,
        maxWidthMm: 3200,
        placements,
        existingCabinets: items,
        levelIndex,
        levels: opts?.levels,
        blockedPolygons: opts?.blockedPolygons,
      });
      if (!wall) continue;
      items.push(
        createCabinetFromPreset("tv_wall_3000", {
          id: `${idPrefix}-${seq++}`,
          roomId: room.id,
          ...levelTag,
          widthMm: wall.widthMm,
          heightMm: fullHeightMm,
          worldPos: wall.worldPos,
        }),
      );
    }
  }

  // Fallback only if floorplan has no standard rooms and no placements at all
  if (!items.length && !placements?.length) {
    items.push(createCabinetFromPreset("wardrobe_master_2400", { id: `${idPrefix}-1`, heightMm: fullHeightMm, ...levelTag }));
  }

  return {
    items,
    boardFormatId: fullHeightMm > 2420 ? "tall_1220x2750" : "std_1220x2440",
    kerfMm: 3,
    minOffcutMm: 150,
  };
}

/** Cleanly detach room-linked references (`roomId`, `worldPos`) when floorplanRevision bumps. */
export function detachCabinetRoomRefs(settings?: CabinetSettings): CabinetSettings | undefined {
  if (!settings) return undefined;
  return {
    ...settings,
    items: settings.items.map((item) => {
      const { roomId: _r, worldPos: _w, ...rest } = item;
      return rest;
    }),
  };
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const numVal = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(clamp(v, min, max)) : fallback;

function sanitizeZone(raw: unknown, idx: number): ZoneConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const z = raw as Record<string, unknown>;
  const kind = ZONE_KINDS.includes(z.kind as ZoneKind) ? (z.kind as ZoneKind) : "shelves";
  const id = typeof z.id === "string" && z.id.trim() ? z.id.trim().slice(0, 32) : `z${idx + 1}`;
  const widthRatio = typeof z.widthRatio === "number" && Number.isFinite(z.widthRatio) ? clamp(Math.round(z.widthRatio * 100) / 100, 0.3, 4) : 1;
  const out: ZoneConfig = { id, kind, widthRatio };
  if (typeof z.shelves === "number" && Number.isFinite(z.shelves)) out.shelves = Math.round(clamp(z.shelves, 0, 8));
  if (typeof z.drawers === "number" && Number.isFinite(z.drawers)) out.drawers = Math.round(clamp(z.drawers, 0, 6));
  if (typeof z.hangingRods === "number" && Number.isFinite(z.hangingRods)) out.hangingRods = Math.round(clamp(z.hangingRods, 0, 2));
  if (typeof z.doorCount === "number" && Number.isFinite(z.doorCount)) out.doorCount = Math.round(clamp(z.doorCount, 0, 2));
  if (typeof z.applianceLabel === "string" && z.applianceLabel.trim()) out.applianceLabel = z.applianceLabel.trim().slice(0, 24);
  return out;
}

function sanitizeCabinetSpec(raw: unknown, idx: number, validRooms?: Set<string>): CabinetSpec | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const kind = CABINET_KINDS.includes(o.kind as CabinetKind) ? (o.kind as CabinetKind) : "wardrobe";
  const preset = findCabinetPreset(typeof o.presetId === "string" ? o.presetId : undefined) ?? defaultPresetForKind(kind);
  const base = preset.defaults;

  const id = typeof o.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(o.id) ? o.id : `cab-${idx + 1}`;
  const rawZones = Array.isArray(o.zones)
    ? o.zones.slice(0, 8).map((z, zi) => sanitizeZone(z, zi)).filter((z): z is ZoneConfig => z !== null)
    : [];
  const zones = rawZones.length ? rawZones : structuredClone(base.zones);

  const roomId = typeof o.roomId === "string" && (!validRooms || validRooms.has(o.roomId)) ? o.roomId : undefined;
  let worldPos: CabinetSpec["worldPos"];
  if (o.worldPos && typeof o.worldPos === "object" && !Array.isArray(o.worldPos)) {
    const wp = o.worldPos as Record<string, unknown>;
    if (typeof wp.x === "number" && Number.isFinite(wp.x) && typeof wp.z === "number" && Number.isFinite(wp.z) && typeof wp.rot === "number" && Number.isFinite(wp.rot)) {
      worldPos = {
        x: Math.round(clamp(wp.x, -50, 50) * 1000) / 1000,
        z: Math.round(clamp(wp.z, -50, 50) * 1000) / 1000,
        rot: ((Math.round(wp.rot) % 360) + 360) % 360,
        ...(typeof wp.elevationM === "number" && Number.isFinite(wp.elevationM) ? { elevationM: Math.round(clamp(wp.elevationM, 0, 2.5) * 1000) / 1000 } : {}),
      };
    }
  }

  // Stage 11: sanitize optional L-corner wing, ceiling-beam notch & interior sensor LED
  const cornerWingMm =
    typeof o.cornerWingMm === "number" && Number.isFinite(o.cornerWingMm) && o.cornerWingMm >= 600
      ? Math.round(clamp(o.cornerWingMm, 600, 2400))
      : undefined;
  const cornerWingSide = o.cornerWingSide === "left" || o.cornerWingSide === "right" ? o.cornerWingSide : undefined;
  let beamNotchMm: CabinetSpec["beamNotchMm"];
  if (o.beamNotchMm && typeof o.beamNotchMm === "object" && !Array.isArray(o.beamNotchMm)) {
    const bn = o.beamNotchMm as Record<string, unknown>;
    if (
      typeof bn.widthMm === "number" &&
      Number.isFinite(bn.widthMm) &&
      typeof bn.heightMm === "number" &&
      Number.isFinite(bn.heightMm) &&
      bn.widthMm >= 80 &&
      bn.heightMm >= 80
    ) {
      beamNotchMm = {
        widthMm: Math.round(clamp(bn.widthMm, 80, 800)),
        heightMm: Math.round(clamp(bn.heightMm, 80, 650)),
      };
    }
  }
  const interiorLed = typeof o.interiorLed === "boolean" ? o.interiorLed : undefined;
  let bathOptions: CabinetSpec["bathOptions"];
  if (o.bathOptions && typeof o.bathOptions === "object" && !Array.isArray(o.bathOptions)) {
    const bo = o.bathOptions as Record<string, unknown>;
    bathOptions = {
      ...(typeof bo.wallHungToilet === "boolean" ? { wallHungToilet: bo.wallHungToilet } : {}),
      ...(typeof bo.wetDryShowerCurb === "boolean" ? { wetDryShowerCurb: bo.wetDryShowerCurb } : {}),
      ...(typeof bo.underVanityLed === "boolean" ? { underVanityLed: bo.underVanityLed } : {}),
      ...(typeof bo.wallDrainCutout === "boolean" ? { wallDrainCutout: bo.wallDrainCutout } : {}),
    };
  } else if (kind === "bath_vanity" && base.bathOptions) {
    bathOptions = { ...base.bathOptions };
  }
  const highLowStepMm =
    typeof o.highLowStepMm === "number" && Number.isFinite(o.highLowStepMm)
      ? Math.round(clamp(o.highLowStepMm, 0, 140))
      : undefined;
  const levelIndex =
    typeof o.levelIndex === "number" && Number.isFinite(o.levelIndex)
      ? Math.round(clamp(o.levelIndex, -2, 5))
      : undefined;
  const customGrid = o.customGrid ? sanitizeCabinetGrid(o.customGrid) : undefined;
  const handleCraft = HANDLE_CRAFTS.includes(o.handleCraft as HandleCraft)
    ? (o.handleCraft as HandleCraft)
    : undefined;

  return {
    id,
    ...(roomId ? { roomId } : {}),
    ...(levelIndex !== undefined ? { levelIndex } : {}),
    ...(typeof o.name === "string" && o.name.trim() ? { name: o.name.trim().slice(0, 48) } : {}),
    kind,
    presetId: preset.id,
    widthMm: numVal(o.widthMm, base.widthMm, 400, 6000),
    heightMm: numVal(o.heightMm, base.heightMm, 400, 3000),
    depthMm: numVal(o.depthMm, base.depthMm, 240, 900),
    toeKickMm: numVal(o.toeKickMm, base.toeKickMm, 0, 200),
    carcassThicknessMm: numVal(o.carcassThicknessMm, base.carcassThicknessMm, 15, 25),
    backThicknessMm: numVal(o.backThicknessMm, base.backThicknessMm, 5, 18),
    doorThicknessMm: numVal(o.doorThicknessMm, base.doorThicknessMm, 15, 25),
    material: BOARD_MATERIALS.includes(o.material as BoardMaterial) ? (o.material as BoardMaterial) : base.material,
    doorStyle: DOOR_STYLES.includes(o.doorStyle as DoorStyle) ? (o.doorStyle as DoorStyle) : base.doorStyle,
    hardwareTier: HARDWARE_TIERS.includes(o.hardwareTier as HardwareTier) ? (o.hardwareTier as HardwareTier) : base.hardwareTier,
    grainDirection: GRAIN_DIRECTIONS.includes(o.grainDirection as GrainDirection) ? (o.grainDirection as GrainDirection) : base.grainDirection,
    carcassColor: typeof o.carcassColor === "string" && HEX_RE.test(o.carcassColor) ? o.carcassColor.toLowerCase() : base.carcassColor,
    doorColor: typeof o.doorColor === "string" && HEX_RE.test(o.doorColor) ? o.doorColor.toLowerCase() : base.doorColor,
    zones,
    ...(worldPos ? { worldPos } : {}),
    ...(cornerWingMm ? { cornerWingMm } : {}),
    ...(cornerWingSide ? { cornerWingSide } : {}),
    ...(beamNotchMm ? { beamNotchMm } : {}),
    ...(customGrid ? { customGrid } : {}),
    ...(handleCraft ? { handleCraft } : {}),
    ...(interiorLed !== undefined ? { interiorLed } : {}),
    ...(bathOptions ? { bathOptions } : {}),
    ...(highLowStepMm !== undefined ? { highLowStepMm } : {}),
  };
}

/** Merge & validate partial/full CabinetSettings payload (used by PATCH /api/designs/[id] and agent tools). */
export function mergeCabinetSettings(
  existing: CabinetSettings | undefined,
  raw: unknown,
  fp?: Floorplan,
  levels?: LevelsSettings,
): CabinetSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid cabinet configuration.");
  }
  const o = raw as Record<string, unknown>;
  const validRooms = fp
    ? new Set([
        ...fp.rooms.map((r) => r.id),
        ...(levels?.enabled ? levels.levels.flatMap((l) => (l.rooms ?? []).map((r) => r.id)) : []),
      ])
    : undefined;

  const items = Array.isArray(o.items)
    ? o.items.slice(0, 36).map((it, idx) => sanitizeCabinetSpec(it, idx, validRooms)).filter((x): x is CabinetSpec => x !== null)
    : (existing?.items ?? []);

  const boardFormatId =
    typeof o.boardFormatId === "string" && BOARD_FORMATS.some((b) => b.id === o.boardFormatId)
      ? o.boardFormatId
      : (existing?.boardFormatId ?? "std_1220x2440");

  const kitchenChefHeightCm =
    typeof o.kitchenChefHeightCm === "number" && Number.isFinite(o.kitchenChefHeightCm)
      ? Math.round(clamp(o.kitchenChefHeightCm, 140, 205))
      : existing?.kitchenChefHeightCm;

  return {
    items,
    boardFormatId,
    kerfMm: numVal(o.kerfMm, existing?.kerfMm ?? 3, 0, 8),
    minOffcutMm: numVal(o.minOffcutMm, existing?.minOffcutMm ?? 150, 50, 600),
    ...(kitchenChefHeightCm !== undefined ? { kitchenChefHeightCm } : {}),
  };
}
