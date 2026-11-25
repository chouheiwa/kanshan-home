// Stage 3: C-end custom cabinet presets, board formats, 4-language labels, room auto-suggestion & input sanitization.
import { tr } from "../electric/labels";
import { cutDoors } from "../geometry";
import { pointInPolygon } from "../layout";
import type { Floorplan, I18n, Pt, Room } from "../types";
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
  shaker: tr("Shaker framed door", "简欧 / 美式造型吸塑门", "簡歐 / 美式造型吸塑門", "框組みシェーカー扉"),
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
  bedroom: 3,
  kitchen: 2,
  balcony: 2,
  other: 1,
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

/** Find the longest contiguous sub-interval [t0, t1] along wall segment (a->b) clear of all inward door-swing arcs. */
function longestDoorClearInterval(
  a: Pt,
  u: Pt,
  inward: Pt,
  len: number,
  depthM: number,
  arcs: InwardSwingArc[],
): { start: number; end: number } | null {
  const pad = 0.1; // 100mm scribing / corner clearance on each end
  if (len <= pad * 2 + 0.6) return null;
  if (!arcs.length) return { start: pad, end: len - pad };

  const step = 0.04;
  const depthSamples = [0.01, depthM * 0.5 + 0.01, depthM + 0.01];
  let bestStart = 0;
  let bestEnd = 0;
  let curStart: number | null = null;

  for (let t = pad; t <= len - pad + 1e-6; t += step) {
    const tc = Math.min(t, len - pad);
    let blocked = false;
    for (const d of depthSamples) {
      const p = { x: a.x + u.x * tc + inward.x * d, z: a.z + u.z * tc + inward.z * d };
      if (arcs.some((arc) => pointNearDoorSwing(p, arc))) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      if (curStart === null) curStart = tc;
      if (tc - curStart > bestEnd - bestStart) {
        bestStart = curStart;
        bestEnd = tc;
      }
    } else {
      curStart = null;
    }
  }
  return bestEnd - bestStart >= 0.8 ? { start: bestStart, end: bestEnd } : null;
}

/** Pick the longest door-swing-clear wall segment of a room and compute flush cabinet world placement. */
function bestWallPlacement(
  room: Room,
  fp: Floorplan,
  depthMm: number,
  maxWidthMm: number,
  elevationM = 0,
): { widthMm: number; worldPos: { x: number; z: number; rot: number; elevationM?: number } } | null {
  const poly = room.polygon;
  const depthM = depthMm / 1000;
  const arcs = roomInwardDoorArcs(room, fp);

  type Candidate = { a: Pt; u: Pt; inward: Pt; start: number; end: number; clearLen: number };
  let bestClear: Candidate | null = null;
  let bestRaw: { a: Pt; b: Pt; len: number; inward: Pt } | null = null;

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const segs = cutDoors(a, b, fp);
    for (const s of segs) {
      const len = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);
      if (len < 1.1) continue;
      const mid = { x: (s.a.x + s.b.x) / 2, z: (s.a.z + s.b.z) / 2 };
      const ux = (s.b.x - s.a.x) / len;
      const uz = (s.b.z - s.a.z) / len;
      let inward = { x: -uz, z: ux };
      if (!pointInPolygon({ x: mid.x + inward.x * 0.12, z: mid.z + inward.z * 0.12 }, poly)) {
        inward = { x: -inward.x, z: -inward.z };
      }
      if (!bestRaw || len > bestRaw.len) bestRaw = { a: s.a, b: s.b, len, inward };

      const interval = longestDoorClearInterval(s.a, { x: ux, z: uz }, inward, len, depthM, arcs);
      if (interval) {
        const clearLen = interval.end - interval.start;
        if (!bestClear || clearLen > bestClear.clearLen) {
          bestClear = { a: s.a, u: { x: ux, z: uz }, inward, start: interval.start, end: interval.end, clearLen };
        }
      }
    }
  }

  if (bestClear) {
    const usableMm = Math.floor((bestClear.clearLen * 1000) / 100) * 100;
    const widthMm = Math.max(800, Math.min(maxWidthMm, usableMm));
    const midT = (bestClear.start + bestClear.end) / 2;
    const halfD = depthMm / 2000 + 0.01;
    const cx = Math.round((bestClear.a.x + bestClear.u.x * midT + bestClear.inward.x * halfD) * 1000) / 1000;
    const cz = Math.round((bestClear.a.z + bestClear.u.z * midT + bestClear.inward.z * halfD) * 1000) / 1000;
    const rotRad = Math.atan2(bestClear.inward.x, bestClear.inward.z);
    const rot = Math.round((((rotRad * 180) / Math.PI) % 360 + 360) % 360);
    return {
      widthMm,
      worldPos: { x: cx, z: cz, rot, ...(elevationM > 0 ? { elevationM } : {}) },
    };
  }

  if (!bestRaw) return null;
  // Fallback if every wall segment is tighter than 80cm after door-swing trimming
  const usableMm = Math.floor((bestRaw.len * 1000 - 200) / 100) * 100;
  const widthMm = Math.max(800, Math.min(maxWidthMm, usableMm));
  const mid = { x: (bestRaw.a.x + bestRaw.b.x) / 2, z: (bestRaw.a.z + bestRaw.b.z) / 2 };
  const halfD = depthMm / 2000 + 0.01;
  const cx = Math.round((mid.x + bestRaw.inward.x * halfD) * 1000) / 1000;
  const cz = Math.round((mid.z + bestRaw.inward.z * halfD) * 1000) / 1000;
  const rotRad = Math.atan2(bestRaw.inward.x, bestRaw.inward.z);
  const rot = Math.round((((rotRad * 180) / Math.PI) % 360 + 360) % 360);
  return {
    widthMm,
    worldPos: { x: cx, z: cz, rot, ...(elevationM > 0 ? { elevationM } : {}) },
  };
}

/** Auto-suggest realistic C-end custom cabinets for a floorplan's rooms. */
export function suggestCabinetsForFloorplan(fp: Floorplan, ceilingH = 2.6): CabinetSettings {
  const fullHeightMm = Math.max(2000, Math.min(2650, Math.round((ceilingH * 1000 - 150) / 50) * 50));
  const items: CabinetSpec[] = [];
  let seq = 1;

  for (const room of fp.rooms) {
    if (room.kind === "bedroom") {
      const presetId = room.area >= 11 ? "wardrobe_master_2400" : "wardrobe_compact_1600";
      const preset = findCabinetPreset(presetId)!;
      const wall = bestWallPlacement(room, fp, preset.defaults.depthMm, room.area >= 11 ? 2600 : 1800);
      items.push(
        createCabinetFromPreset(presetId, {
          id: `cab-${seq++}`,
          roomId: room.id,
          widthMm: wall?.widthMm ?? preset.defaults.widthMm,
          heightMm: fullHeightMm,
          ...(wall ? { worldPos: wall.worldPos } : {}),
        }),
      );
    } else if (room.kind === "kitchen") {
      const basePreset = findCabinetPreset("kitchen_base_2400")!;
      const wall = bestWallPlacement(room, fp, basePreset.defaults.depthMm, 2800);
      const runW = wall?.widthMm ?? 2400;
      items.push(
        createCabinetFromPreset("kitchen_base_2400", {
          id: `cab-${seq++}`,
          roomId: room.id,
          widthMm: runW,
          ...(wall ? { worldPos: wall.worldPos } : {}),
        }),
      );
      const upperWall = bestWallPlacement(room, fp, 350, runW, 1.48);
      items.push(
        createCabinetFromPreset("kitchen_wall_2400", {
          id: `cab-${seq++}`,
          roomId: room.id,
          widthMm: runW,
          ...(upperWall ? { worldPos: upperWall.worldPos } : {}),
        }),
      );
    } else if (room.kind === "living" && !items.some((c) => c.kind === "tv_wall")) {
      const tvPreset = findCabinetPreset("tv_wall_3000")!;
      const wall = bestWallPlacement(room, fp, tvPreset.defaults.depthMm, 3200);
      items.push(
        createCabinetFromPreset("tv_wall_3000", {
          id: `cab-${seq++}`,
          roomId: room.id,
          widthMm: wall?.widthMm ?? 2800,
          heightMm: fullHeightMm,
          ...(wall ? { worldPos: wall.worldPos } : {}),
        }),
      );
    }
  }

  // Fallback if floorplan has no standard bedroom/kitchen/living rooms
  if (!items.length) {
    items.push(createCabinetFromPreset("wardrobe_master_2400", { id: "cab-1", heightMm: fullHeightMm }));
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

  return {
    id,
    ...(roomId ? { roomId } : {}),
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
    ...(interiorLed !== undefined ? { interiorLed } : {}),
  };
}

/** Merge & validate partial/full CabinetSettings payload (used by PATCH /api/designs/[id] and agent tools). */
export function mergeCabinetSettings(
  existing: CabinetSettings | undefined,
  raw: unknown,
  fp?: Floorplan,
): CabinetSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid cabinet configuration.");
  }
  const o = raw as Record<string, unknown>;
  const validRooms = fp ? new Set(fp.rooms.map((r) => r.id)) : undefined;

  const items = Array.isArray(o.items)
    ? o.items.slice(0, 24).map((it, idx) => sanitizeCabinetSpec(it, idx, validRooms)).filter((x): x is CabinetSpec => x !== null)
    : (existing?.items ?? []);

  const boardFormatId =
    typeof o.boardFormatId === "string" && BOARD_FORMATS.some((b) => b.id === o.boardFormatId)
      ? o.boardFormatId
      : (existing?.boardFormatId ?? "std_1220x2440");

  return {
    items,
    boardFormatId,
    kerfMm: numVal(o.kerfMm, existing?.kerfMm ?? 3, 0, 8),
    minOffcutMm: numVal(o.minOffcutMm, existing?.minOffcutMm ?? 150, 50, 600),
  };
}
