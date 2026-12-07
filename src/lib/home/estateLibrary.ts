// Stage 11: Searchable Multi-Region Residential Estate Floorplan Library (小区户型库)
// 18 realistic curated floorplans across Singapore, Mainland China, Hong Kong, Tokyo, Sydney, and US,
// searchable by estate/keyword, region/market, bedroom count, and area range.
import { tr } from "./electric/labels";
import { VILLA_TEMPLATES, type VillaTemplateId } from "./levels/villaTemplates";
import type { BuildingType } from "./levels/types";
import { boundsOf, splitTJunctions } from "./presets";
import type { Door, Floorplan, I18n, Pt, Room, WallClue, WallClueReason } from "./types";

export type EstateRegion = "SG" | "CN" | "HK" | "JP" | "AU" | "US";

export type EstateFloorplanEntry = {
  id: string;
  region: EstateRegion;
  /** Compatible destination market code from markets.ts (SG/MY/AU/JP/HK/US/AE). */
  market: string;
  estateName: I18n;
  city: I18n;
  layoutTag: I18n;
  highlights: I18n;
  areaM2: number;
  bedrooms: number;
  bathrooms: number;
  tags: string[];
  /** Multi-story villa / townhouse / Japanese Ikkodate metadata (omitted for flat apartments). */
  buildingType?: BuildingType;
  villaTemplateId?: VillaTemplateId;
  floorBadge?: I18n;
  levelCount?: number;
  floorplan: Floorplan;
};

export type EstateSearchFilter = {
  query?: string;
  region?: EstateRegion | "ALL";
  bedrooms?: number | "all" | "4+";
  minAreaM2?: number;
  maxAreaM2?: number;
};

type RoomDef = { id: string; kind: Room["kind"]; name: I18n; rect: [number, number, number, number] };

type WallClueSpec = { a: [number, number]; b: [number, number]; reason: WallClueReason };

type RawEstateSpec = {
  id: string;
  region: EstateRegion;
  market: string;
  estateName: I18n;
  city: I18n;
  layoutTag: I18n;
  highlights: I18n;
  tags: string[];
  rooms: RoomDef[];
  doors: [number, number][];
  wallClues?: WallClueSpec[];
};

const RN = {
  living: tr("Living / Dining", "客餐厅", "客飯廳", "リビング・ダイニング"),
  wideLiving: tr("Wide-Span Living (横厅)", "大横厅客餐厅", "大橫廳客飯廳", "ワイドスパンLDK"),
  ldk: tr("LDK", "LDK 客餐厨", "LDK 客餐廚", "LDK"),
  kitchen: tr("Kitchen", "厨房", "廚房", "キッチン"),
  balcony: tr("Balcony", "观景阳台", "景觀露台", "バルコニー"),
  yard: tr("Service Yard", "生活阳台", "工作露台", "サービスヤード"),
  entry: tr("Entryway", "玄关", "玄關", "玄関ホール"),
  hall: tr("Hallway", "过道", "走廊", "廊下"),
  master: tr("Master Bedroom", "主卧套房", "主人套房", "主寝室"),
  bed2: tr("Bedroom 2", "次卧", "睡房二", "寝室2"),
  bed3: tr("Bedroom 3", "北向次卧 / 儿童房", "睡房三 / 兒童房", "寝室3"),
  bed4: tr("Bedroom 4 / Study", "多功能房 / 书房", "多用途房 / 書房", "寝室4・書斎"),
  bath: tr("Master Bath", "主卫", "主廁", "主浴室"),
  bath2: tr("Common Bath", "客卫", "客廁", "共用浴室"),
  bath3: tr("Powder Room", "次卫", "次廁", "パウダールーム"),
  study: tr("Study", "独立书房", "獨立書房", "書斎"),
  loft: tr("Mezzanine Loft", "二层挑高阁楼", "二層閣樓", "ロフト中2階"),
  wintergarden: tr("Wintergarden", "阳光露台", "陽光露台", "ウィンターガーデン"),
};

const rectPts = ([x0, z0, x1, z1]: RoomDef["rect"]): Pt[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

function sharedRectEdge(r1: RoomDef["rect"], r2: RoomDef["rect"]): [Pt, Pt] | null {
  const eps = 0.02;
  // Vertical shared edge
  if (Math.abs(r1[2] - r2[0]) < eps || Math.abs(r2[2] - r1[0]) < eps) {
    const x = Math.abs(r1[2] - r2[0]) < eps ? r1[2] : r1[0];
    const z0 = Math.max(r1[1], r2[1]);
    const z1 = Math.min(r1[3], r2[3]);
    if (z1 - z0 >= 0.8) return [{ x, z: z0 }, { x, z: z1 }];
  }
  // Horizontal shared edge
  if (Math.abs(r1[3] - r2[1]) < eps || Math.abs(r2[3] - r1[1]) < eps) {
    const z = Math.abs(r1[3] - r2[1]) < eps ? r1[3] : r1[1];
    const x0 = Math.max(r1[0], r2[0]);
    const x1 = Math.min(r1[2], r2[2]);
    if (x1 - x0 >= 0.8) return [{ x: x0, z }, { x: x1, z }];
  }
  return null;
}

function buildEstateWallClues(spec: RawEstateSpec, shift: (p: Pt) => Pt): WallClue[] {
  if (spec.wallClues?.length) {
    return spec.wallClues.map((c) => ({
      a: shift({ x: c.a[0], z: c.a[1] }),
      b: shift({ x: c.b[0], z: c.b[1] }),
      reason: c.reason,
    }));
  }
  const byId = new Map(spec.rooms.map((r) => [r.id, r]));
  const clues: WallClue[] = [];
  const pushPair = (idA: string, idB: string, reason: WallClueReason) => {
    const a = byId.get(idA);
    const b = byId.get(idB);
    if (!a || !b) return;
    const edge = sharedRectEdge(a.rect, b.rect);
    if (!edge) return;
    clues.push({ a: shift(edge[0]), b: shift(edge[1]), reason });
  };

  // Primary interior RC shear wall between living room and master bedroom (realistic structural bay line)
  pushPair("living", "master", "solid_fill");

  // Regional structural cores:
  if (spec.region === "SG" && spec.id.includes("bto")) {
    // Singapore HDB BTO Household Shelter structural wall (kitchen ↔ hall)
    pushPair("kitchen", "hall", "shelter");
    pushPair("bath", "bed3", "solid_fill");
  } else if (spec.region === "CN") {
    // Mainland China balcony counterweight wall (配重墙) + wet-core shear wall
    if (byId.has("balcony") && !spec.id.includes("89")) {
      pushPair("balcony", "living", "counterweight");
    }
    pushPair("master", "bath", "solid_fill");
    if (clues.length < 2) pushPair("living", "bath", "solid_fill");
  } else {
    // HK / JP / AU / US structural core wall around wet core / shaft
    pushPair("living", "bath", "solid_fill");
    if (clues.length < 2) pushPair("living", "bath2", "solid_fill");
    if (clues.length < 2) pushPair("master", "bath", "solid_fill");
  }

  // Fallback: ensure at least 1 interior structural shear wall while keeping other partitions open
  if (clues.length === 0) {
    for (let i = 0; i < spec.rooms.length && clues.length === 0; i++) {
      for (let j = i + 1; j < spec.rooms.length && clues.length === 0; j++) {
        const ra = spec.rooms[i], rb = spec.rooms[j];
        if ((ra.id === "living" && rb.id === "kitchen") || (ra.id === "kitchen" && rb.id === "living")) continue;
        const edge = sharedRectEdge(ra.rect, rb.rect);
        if (edge) clues.push({ a: shift(edge[0]), b: shift(edge[1]), reason: "solid_fill" });
      }
    }
  }
  return clues;
}

function buildEstateEntry(spec: RawEstateSpec): EstateFloorplanEntry {
  const xs = spec.rooms.flatMap((r) => [r.rect[0], r.rect[2]]);
  const zs = spec.rooms.flatMap((r) => [r.rect[1], r.rect[3]]);
  const ox = (Math.min(...xs) + Math.max(...xs)) / 2;
  const oz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const shift = (p: Pt): Pt => ({ x: +(p.x - ox).toFixed(3), z: +(p.z - oz).toFixed(3) });

  const rooms: Room[] = splitTJunctions(
    spec.rooms.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      polygon: rectPts(r.rect).map(shift),
      area: Math.round((r.rect[2] - r.rect[0]) * (r.rect[3] - r.rect[1]) * 10) / 10,
    })),
  );
  const doors: Door[] = spec.doors.map(([x, z], i) => ({ id: `ed${i}`, ...shift({ x, z }), rad: 0 }));
  const wallClues = buildEstateWallClues(spec, shift);
  const areaM2 = Math.round(rooms.reduce((s, r) => s + r.area, 0));
  const bedrooms = rooms.filter((r) => r.kind === "bedroom").length;
  const bathrooms = rooms.filter((r) => r.kind === "bathroom").length;

  const floorplan: Floorplan = {
    id: spec.id,
    name: tr(
      `${spec.estateName.en} · ${spec.layoutTag.en} (~${areaM2} m²)`,
      `${spec.estateName["zh-Hans"]} · ${spec.layoutTag["zh-Hans"]}（约 ${areaM2}㎡）`,
      `${spec.estateName["zh-Hant"]} · ${spec.layoutTag["zh-Hant"]}（約 ${areaM2}㎡）`,
      `${spec.estateName.ja}・${spec.layoutTag.ja}（約${areaM2}㎡）`,
    ),
    blurb: spec.highlights,
    market: spec.market,
    source: `Estate Floorplan Library · ${spec.estateName.en}`,
    rooms,
    doors,
    bounds: boundsOf(rooms),
    ...(wallClues.length ? { wallClues } : {}),
  };

  return {
    id: spec.id,
    region: spec.region,
    market: spec.market,
    estateName: spec.estateName,
    city: spec.city,
    layoutTag: spec.layoutTag,
    highlights: spec.highlights,
    areaM2,
    bedrooms,
    bathrooms,
    tags: spec.tags,
    floorplan,
  };
}

const RAW_ESTATE_SPECS: RawEstateSpec[] = [
  // 1. SG HDB BTO 3-Room
  {
    id: "est-sg-bto-3rm",
    region: "SG",
    market: "SG",
    estateName: tr("Tengah / Punggol BTO", "新加坡登加 / 榜鹅 BTO", "新加坡登加 / 榜鵝 BTO", "テンガ・プンゴル BTO"),
    city: tr("Singapore", "新加坡", "新加坡", "シンガポール"),
    layoutTag: tr("HDB BTO 3-Room", "组屋三房式 BTO", "組屋三房式 BTO", "HDB 3ルーム"),
    highlights: tr("2BR + 2B · efficient galley kitchen & service yard", "两房两卫 · 紧凑明厨与生活阳台", "兩房兩廁 · 緊湊明廚與工作露台", "2寝室・2浴室・効率的なキッチン"),
    tags: ["HDB", "BTO", "3-Room", "新加坡", "组屋", "两房", "compact"],
    rooms: [
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 5.8, 4.0] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [5.8, 0, 8.4, 2.5] },
      { id: "yard", kind: "balcony", name: RN.yard, rect: [8.4, 0, 9.6, 2.5] },
      { id: "hall", kind: "other", name: RN.hall, rect: [5.8, 2.5, 8.4, 4.0] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 4.0, 3.8, 7.6] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [3.8, 4.0, 6.8, 7.6] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [6.8, 4.0, 8.4, 5.8] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [6.8, 5.8, 8.4, 7.6] },
    ],
    doors: [[5.0, 0], [5.8, 1.2], [8.4, 1.2], [5.8, 3.2], [3.0, 4.0], [4.6, 4.0], [7.6, 4.0], [6.8, 6.7]],
  },
  // 2. SG HDB BTO 4-Room
  {
    id: "est-sg-bto-4rm",
    region: "SG",
    market: "SG",
    estateName: tr("Bidadari / Queenstown BTO", "新加坡比达达利 / 女皇镇 BTO", "新加坡比達達利 / 女皇鎮 BTO", "ビダダリ・クイーンズタウン BTO"),
    city: tr("Singapore", "新加坡", "新加坡", "シンガポール"),
    layoutTag: tr("HDB BTO 4-Room", "组屋四房式 BTO", "組屋四房式 BTO", "HDB 4ルーム"),
    highlights: tr("3BR + 2B · open-concept living & dry/wet kitchen ready", "三房两卫 · 可拆厨房墙做开放式岛台", "三房兩廁 · 可拆廚房牆做開放式島台", "3寝室・2浴室・オープンキッチン対応"),
    tags: ["HDB", "BTO", "4-Room", "Bidadari", "Queenstown", "新加坡", "三房"],
    rooms: [
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 6.8, 4.4] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [6.8, 0, 10.2, 2.9] },
      { id: "yard", kind: "balcony", name: RN.yard, rect: [10.2, 0, 11.6, 2.9] },
      { id: "hall", kind: "other", name: RN.hall, rect: [6.8, 2.9, 10.2, 4.4] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 4.4, 4.2, 8.3] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [4.2, 4.4, 7.2, 8.3] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [7.2, 4.4, 8.8, 6.35] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [7.2, 6.35, 8.8, 8.3] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [8.8, 4.4, 11.6, 8.3] },
    ],
    doors: [[6.0, 0], [6.8, 1.5], [10.2, 1.5], [6.8, 3.6], [3.4, 4.4], [5.0, 4.4], [8.0, 4.4], [7.2, 7.3], [9.6, 4.4]],
  },
  // 3. SG HDB BTO 5-Room
  {
    id: "est-sg-bto-5rm",
    region: "SG",
    market: "SG",
    estateName: tr("Tampines / Kallang BTO", "新加坡淡滨尼 / 加冷 BTO", "新加坡淡濱尼 / 加冷 BTO", "タンピネス・カラン BTO"),
    city: tr("Singapore", "新加坡", "新加坡", "シンガポール"),
    layoutTag: tr("HDB BTO 5-Room", "组屋五房式 BTO", "組屋五房式 BTO", "HDB 5ルーム"),
    highlights: tr("3BR + Study + 2B · spacious living/dining for multi-gen family", "三房+独立书房 · 宽敞客餐厅适合多代同堂", "三房+獨立書房 · 寬敞客飯廳適合多代同堂", "3寝室＋書斎・2浴室・ファミリー向け"),
    tags: ["HDB", "BTO", "5-Room", "Tampines", "Kallang", "新加坡", "五房", "书房"],
    rooms: [
      { id: "study", kind: "other", name: RN.study, rect: [-2.8, 0, 0, 3.3] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 7.6, 4.6] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [7.6, 0, 11.0, 3.0] },
      { id: "yard", kind: "balcony", name: RN.yard, rect: [11.0, 0, 12.4, 3.0] },
      { id: "hall", kind: "other", name: RN.hall, rect: [7.6, 3.0, 11.0, 4.6] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 4.6, 4.4, 8.8] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [4.4, 4.6, 7.6, 8.8] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [7.6, 4.6, 9.2, 6.7] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [7.6, 6.7, 9.2, 8.8] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [9.2, 4.6, 12.4, 8.8] },
    ],
    doors: [[6.6, 0], [0, 1.6], [7.6, 1.5], [11.0, 1.5], [7.6, 3.8], [3.6, 4.6], [5.2, 4.6], [8.4, 4.6], [7.6, 7.7], [10.2, 4.6]],
  },
  // 4. SG Condo 2BR + Study
  {
    id: "est-sg-condo-2brs",
    region: "SG",
    market: "SG",
    estateName: tr("River Valley / Marina Condo", "新加坡里峇峇利 / 滨海公寓", "新加坡里峇峇利 / 濱海公寓", "リバーバレー・マリーナ コンド"),
    city: tr("Singapore", "新加坡", "新加坡", "シンガポール"),
    layoutTag: tr("Condo 2BR + Study", "私宅公寓两房+书房", "私宅公寓兩房+書房", "コンド 2BR＋書斎"),
    highlights: tr("2BR + Study + wide balcony sliding doors · dumbbell layout", "哑铃型零过道布局 · 双卧室分居客厅两侧", "啞鈴型零走廊佈局 · 雙睡房分居客廳兩側", "廊下レス・両サイド寝室レイアウト"),
    tags: ["Condo", "私宅", "公寓", "dumbbell", "2BR", "新加坡", "River Valley"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.5, 5.2, 0] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 5.2, 4.4] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [5.2, 0, 7.6, 2.4] },
      { id: "study", kind: "other", name: RN.study, rect: [5.2, 2.4, 7.6, 4.4] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [-3.4, 0, 0, 4.4] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [-3.4, 4.4, -1.2, 6.2] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [0, 4.4, 3.4, 7.6] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [3.4, 4.4, 5.2, 6.6] },
    ],
    doors: [[1.2, 0], [2.2, 0], [3.2, 0], [0, 2.2], [5.2, 1.2], [5.2, 3.4], [2.4, 4.4], [4.2, 4.4], [-2.2, 4.4]],
  },
  // 5. SG Condo 3BR Dual-Key
  {
    id: "est-sg-condo-3br",
    region: "SG",
    market: "SG",
    estateName: tr("East Coast / Bukit Timah Condo", "新加坡东海岸 / 武吉知马公寓", "新加坡東海岸 / 武吉知馬公寓", "イーストコースト コンド"),
    city: tr("Singapore", "新加坡", "新加坡", "シンガポール"),
    layoutTag: tr("Condo 3BR Premium", "私宅三房两卫观景大阳台", "私宅三房兩廁景觀大露台", "コンド 3BR プレミアム"),
    highlights: tr("3BR + 2B + 6m landscape balcony · wet/dry kitchen zone", "三房两卫 · 6米全景阳台与干湿双厨空间", "三房兩廁 · 6米全景露台與乾濕雙廚空間", "3寝室・6mワイドバルコニー"),
    tags: ["Condo", "3BR", "East Coast", "新加坡", "三房", "私宅"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.6, 6.4, 0] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 6.4, 4.8] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [6.4, 0, 9.8, 3.2] },
      { id: "yard", kind: "balcony", name: RN.yard, rect: [9.8, 0, 11.4, 3.2] },
      { id: "hall", kind: "other", name: RN.hall, rect: [6.4, 3.2, 9.8, 4.8] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 4.8, 4.4, 8.6] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [4.4, 4.8, 6.4, 6.8] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [6.4, 4.8, 9.4, 8.6] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [9.4, 4.8, 12.2, 8.6] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [4.4, 6.8, 6.4, 8.6] },
    ],
    doors: [[1.6, 0], [2.8, 0], [4.0, 0], [6.4, 1.6], [9.8, 1.6], [6.4, 4.0], [3.6, 4.8], [7.2, 4.8], [10.2, 4.8], [4.4, 5.8], [5.4, 6.8]],
  },
  // 6. Mainland China Classic 89m² 3BR+1B
  {
    id: "est-cn-89-3br",
    region: "CN",
    market: "CN",
    estateName: tr("Vanke / Poly Classic 89m²", "万科 / 保利经典 89平三房", "萬科 / 保利經典 89平三房", "万科・保利 定番89㎡ 3LDK"),
    city: tr("Shanghai / Shenzhen / Hangzhou", "上海 / 深圳 / 杭州", "上海 / 深圳 / 杭州", "上海・深セン・杭州"),
    layoutTag: tr("89 m² 3BR+1B North-South", "89㎡ 刚需三房一卫南北通透", "89㎡ 剛需三房一衛南北通透", "89㎡ 3寝室・南北通風"),
    highlights: tr("3BR + 1B · classic high-efficiency layout, balcony mergeable", "三开间朝南 · 经典爆款刚需神户型，阳台可打通", "三開間朝南 · 經典剛需神戶型，露台可打通", "南向き3スパン・効率的な3LDK"),
    tags: ["89", "89平", "万科", "保利", "刚需", "三房", "南北通透", "中国内地", "CN"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.5, 3.8, 0] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 3.8, 6.8] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [0, 6.8, 3.8, 9.0] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [3.8, 0, 7.2, 4.0] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [3.8, 4.0, 5.8, 6.4] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [5.8, 4.0, 9.2, 7.2] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [3.8, 6.4, 7.0, 9.2] },
    ],
    doors: [[1.2, 0], [2.4, 0], [1.9, 6.8], [3.8, 3.2], [3.8, 5.0], [5.8, 5.4], [3.8, 7.8]],
  },
  // 7. Mainland China 105m² 3BR+2B
  {
    id: "est-cn-105-3br2b",
    region: "CN",
    market: "CN",
    estateName: tr("Greentown / CR Land 105m²", "绿城 / 华润经典 105平三房两卫", "綠城 / 華潤經典 105平三房兩廁", "緑城・華潤 105㎡ 3LDK"),
    city: tr("Beijing / Chengdu / Suzhou", "北京 / 成都 / 苏州", "北京 / 成都 / 蘇州", "北京・成都・蘇州"),
    layoutTag: tr("105 m² 3BR+2B Classic", "105㎡ 竖厅三房两卫", "105㎡ 豎廳三房兩廁", "105㎡ 3寝室・2浴室"),
    highlights: tr("3BR + 2B · master ensuite + U-shaped kitchen + entry foyer", "三房两卫 · 独立玄关 + 主卧套卫 + U型厨房", "三房兩廁 · 獨立玄關 + 主人套廁 + U型廚房", "主寝室専用浴室＋独立玄関"),
    tags: ["105", "105平", "绿城", "华润", "三房两卫", "竖厅", "中国内地", "CN"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.6, 4.2, 0] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 4.2, 7.2] },
      { id: "entry", kind: "other", name: RN.entry, rect: [0, 7.2, 2.2, 9.2] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [2.2, 7.2, 4.8, 9.6] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [4.2, 0, 7.8, 4.2] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [7.8, 0, 9.8, 2.4] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [4.2, 4.2, 7.4, 7.2] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [7.4, 4.2, 9.6, 6.4] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [4.8, 7.2, 8.2, 10.0] },
    ],
    doors: [[1.4, 0], [2.6, 0], [1.1, 9.2], [2.2, 8.2], [4.2, 3.2], [7.8, 1.4], [4.2, 5.4], [7.4, 5.2], [5.8, 7.2]],
  },
  // 8. Mainland China 118m² 3BR+2B
  {
    id: "est-cn-118-3br2b",
    region: "CN",
    market: "CN",
    estateName: tr("COLI / Merchants 118m²", "中海 / 招商 118平改善三房", "中海 / 招商 118平改善三房", "中海・招商 118㎡ 3LDK+2B"),
    city: tr("Shanghai / Guangzhou / Wuhan", "上海 / 广州 / 武汉", "上海 / 廣州 / 武漢", "上海・広州・武漢"),
    layoutTag: tr("118 m² 3BR+2B Dual-Balcony", "118㎡ 三房两卫南北双阳台", "118㎡ 三房兩廁南北雙露台", "118㎡ 3寝室・両面バルコニー"),
    highlights: tr("3BR + 2B · dual north-south balconies + 6.4m living-study span", "南北双阳台 · 三房两卫明厨明卫，客餐厅动静分区", "南北雙露台 · 三房兩廁明廚明廁，客飯廳動靜分區", "南北2面バルコニー・明快な動線"),
    tags: ["118", "118平", "中海", "招商", "三房两卫", "双阳台", "改善", "中国内地", "CN"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.7, 5.2, 0] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 5.2, 7.4] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [0, 7.4, 3.2, 10.0] },
      { id: "yard", kind: "balcony", name: RN.yard, rect: [3.2, 7.4, 5.2, 10.0] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [5.2, 0, 9.0, 4.4] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [9.0, 0, 11.2, 2.6] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [5.2, 4.4, 8.8, 7.6] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [8.8, 4.4, 11.0, 6.8] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [5.2, 7.6, 8.8, 10.6] },
    ],
    doors: [[1.6, 0], [3.0, 0], [1.6, 7.4], [4.2, 7.4], [5.2, 3.4], [9.0, 1.4], [5.2, 5.6], [8.8, 5.6], [6.2, 7.6]],
  },
  // 9. Mainland China 143m² 4BR 横厅 (Wide-Span Living)
  {
    id: "est-cn-143-4br-wide",
    region: "CN",
    market: "CN",
    estateName: tr("Sunac / Poly 143m² Wide-Hall", "融创 / 保利 143平四房大横厅", "融創 / 保利 143平四房大橫廳", "融創・保利 143㎡ ワイドLDK 4LDK"),
    city: tr("Chengdu / Hangzhou / Nanjing", "成都 / 杭州 / 南京", "成都 / 杭州 / 南京", "成都・杭州・南京"),
    layoutTag: tr("143 m² 4BR Wide-Span Hall", "143㎡ 四房两卫 7.2米大横厅", "143㎡ 四房兩廁 7.2米大橫廳", "143㎡ 4寝室・7.2m横長リビング"),
    highlights: tr("4BR + 2B · 7.2m wide-span living room + sofa-island-study combo", "7.2米超大横厅 + 观景长阳台 · 客厅背后可设开放式书房与岛台", "7.2米超大橫廳 + 景觀長露台 · 客廳背後可設開放式書房與島台", "7.2mワイドスパンLDK＋アイランド書斎"),
    tags: ["143", "143平", "横厅", "大横厅", "四房", "融创", "保利", "改善", "中国内地", "CN"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.8, 7.2, 0] },
      { id: "living", kind: "living", name: RN.wideLiving, rect: [0, 0, 7.2, 5.4] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [7.2, 0, 10.6, 3.4] },
      { id: "entry", kind: "other", name: RN.entry, rect: [7.2, 3.4, 10.6, 5.4] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 5.4, 4.4, 9.6] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [4.4, 5.4, 6.6, 7.6] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [6.6, 5.4, 10.6, 9.6] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [-3.8, 0, 0, 3.8] },
      { id: "bed4", kind: "bedroom", name: RN.bed4, rect: [-3.8, 3.8, 0, 7.4] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [4.4, 7.6, 6.6, 9.6] },
    ],
    doors: [[1.8, 0], [3.4, 0], [5.0, 0], [7.2, 1.8], [9.2, 5.4], [3.4, 5.4], [4.4, 6.4], [7.4, 5.4], [0, 2.2], [0, 4.8], [5.4, 7.6]],
  },
  // 10. Mainland China 168m² 4BR+3B Grand Flat
  {
    id: "est-cn-168-4br3b",
    region: "CN",
    market: "CN",
    estateName: tr("Longfor / Yanlord 168m² Grand", "龙湖 / 仁恒 168平大平层", "龍湖 / 仁恆 168平大平層", "龍湖・仁恒 168㎡ グランドフラット"),
    city: tr("Shanghai / Shenzhen / Suzhou", "上海 / 深圳 / 苏州", "上海 / 深圳 / 蘇州", "上海・深セン・蘇州"),
    layoutTag: tr("168 m² 4BR+3B Dual-Suite", "168㎡ 四房三卫双套房大平层", "168㎡ 四房三廁雙套房大平層", "168㎡ 4寝室・3浴室デュアルスイート"),
    highlights: tr("4BR + 3B · 8m LDK hall + dual ensuites + western/chinese kitchen", "8米客餐大平层 · 双套房设计 + 中西双厨 + 独立玄关", "8米客餐大平層 · 雙套房設計 + 中西雙廚 + 獨立玄關", "8m大空間LDK＋2スイート＋大型キッチン"),
    tags: ["168", "168平", "大平层", "四房", "三卫", "龙湖", "仁恒", "横厅", "CN"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.9, 8.0, 0] },
      { id: "living", kind: "living", name: RN.wideLiving, rect: [0, 0, 8.0, 5.8] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [8.0, 0, 12.0, 3.8] },
      { id: "entry", kind: "other", name: RN.entry, rect: [8.0, 3.8, 12.0, 5.8] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 5.8, 4.8, 10.4] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [4.8, 5.8, 7.2, 8.2] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [7.2, 5.8, 11.2, 9.8] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [11.2, 5.8, 13.4, 8.0] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [-3.8, 0, 0, 4.2] },
      { id: "bed4", kind: "bedroom", name: RN.bed4, rect: [-3.8, 4.2, 0, 8.0] },
      { id: "bath3", kind: "bathroom", name: RN.bath3, rect: [4.8, 8.2, 7.2, 10.4] },
    ],
    doors: [[2.0, 0], [3.8, 0], [5.6, 0], [8.0, 2.0], [10.0, 5.8], [3.8, 5.8], [4.8, 7.0], [8.2, 5.8], [11.2, 6.8], [0, 2.4], [0, 5.2], [6.0, 8.2]],
  },
  // 11. Mainland China 62m² Loft Duplex
  {
    id: "est-cn-62-loft",
    region: "CN",
    market: "CN",
    estateName: tr("CBD 4.5m Loft Duplex", "城市 CBD 4.5米挑高 Loft 复式", "城市 CBD 4.5米挑高 Loft 複式", "都心4.5mロフト複層住戸"),
    city: tr("Beijing / Shanghai / Hangzhou", "北京 / 上海 / 杭州", "北京 / 上海 / 杭州", "北京・上海・杭州"),
    layoutTag: tr("62 m² Loft 2BR Duplex", "62㎡ 挑高两房复式 Loft", "62㎡ 挑高兩房複式 Loft", "62㎡ ロフト2寝室メゾネット"),
    highlights: tr("Double-height living + mezzanine bedroom + spiral/straight stair zone", "挑高大客厅 + 开放厨房 + 阁楼双卧动静上下分层", "挑高大客廳 + 開放廚房 + 閣樓雙臥動靜上下分層", "吹き抜けリビング＋メゾネット寝室"),
    tags: ["Loft", "loft", "复式", "挑高", "62", "两房", "duplex", "CN"],
    rooms: [
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 5.0, 4.8] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [5.0, 0, 7.4, 2.6] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [5.0, 2.6, 7.4, 4.8] },
      { id: "master", kind: "bedroom", name: RN.loft, rect: [0, 4.8, 4.2, 8.2] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [4.2, 4.8, 7.4, 8.2] },
    ],
    doors: [[7.4, 1.3], [5.0, 1.3], [5.0, 3.6], [2.4, 4.8], [5.4, 4.8]],
  },
  // 12. Mainland China 78m² Classic 2BR
  {
    id: "est-cn-78-2br",
    region: "CN",
    market: "CN",
    estateName: tr("Metro Classic 78m² 2BR", "一线学区经典 78平两房", "一線學區經典 78平兩房", "都市型定番 78㎡ 2LDK"),
    city: tr("Beijing / Shanghai / Shenzhen", "北京 / 上海 / 深圳", "北京 / 上海 / 深圳", "北京・上海・深セン"),
    layoutTag: tr("78 m² 2BR+1B Old-Renovation", "78㎡ 经典老破小改造两房", "78㎡ 經典舊屋改造兩房", "78㎡ 2寝室リノベ定番"),
    highlights: tr("2BR + 1B · prime candidate for kitchen-opening & dry/wet bath split", "高频老房翻新户型 · 适合拆改餐厨一体与卫浴干湿分离", "高頻舊樓翻新戶型 · 適合拆改餐廚一體與衛浴乾濕分離", "リノベ人気間取り・LDK一体化に最適"),
    tags: ["78", "78平", "老破小", "旧改", "两房", "学区", "CN"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.4, 3.8, 0] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 3.8, 6.2] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [0, 6.2, 3.8, 8.6] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [3.8, 0, 7.4, 4.2] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [3.8, 4.2, 6.0, 6.4] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [3.8, 6.4, 7.4, 9.6] },
    ],
    doors: [[1.2, 0], [2.4, 0], [1.9, 6.2], [3.8, 3.0], [3.8, 5.2], [3.8, 7.6]],
  },
  // 13. Hong Kong 46m² 2BR (LOHAS Park / Taikoo Shing)
  {
    id: "est-hk-46-2br",
    region: "HK",
    market: "HK",
    estateName: tr("LOHAS Park / Taikoo Shing", "香港日出康城 / 太古城", "香港日出康城 / 太古城", "香港 ロハスパーク・太古城"),
    city: tr("Hong Kong", "香港", "香港", "香港"),
    layoutTag: tr("HK 46 m² (495 sq ft) 2BR", "香港两房一厅（约 495 呎）", "香港兩房一廳（約 495 呎）", "香港 2BR（約46㎡）"),
    highlights: tr("2BR + 1B · ultra-efficient HK footprint with bay-window storage", "经典港式两房 · 窗台地台柜与极简隐形收纳必配", "經典港式兩房 · 窗台地台櫃與極簡隱形收納必配", "香港定番2寝室・出窓収納向け"),
    tags: ["HK", "香港", "日出康城", "太古城", "LOHAS", "Taikoo", "两房", "495"],
    rooms: [
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 3.4, 5.4] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [3.4, 0, 5.4, 2.2] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [3.4, 2.2, 5.4, 4.0] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 5.4, 3.2, 8.4] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [3.2, 5.4, 5.8, 8.4] },
    ],
    doors: [[0.9, 0], [3.4, 1.1], [3.4, 3.1], [2.4, 5.4], [4.0, 5.4]],
  },
  // 14. Hong Kong 68m² 3BR Ensuite (Kai Tak / Olympic)
  {
    id: "est-hk-68-3br",
    region: "HK",
    market: "HK",
    estateName: tr("Kai Tak / Olympic Station", "香港启德 / 奥运站私宅", "香港啟德 / 奧運站私宅", "香港 啓徳・オリンピック駅"),
    city: tr("Hong Kong", "香港", "香港", "香港"),
    layoutTag: tr("HK 68 m² (730 sq ft) 3BR Suite", "香港三房一套（约 730 呎）", "香港三房一套（約 730 呎）", "香港 3BRスイート（約68㎡）"),
    highlights: tr("3BR + 2B + balcony · master ensuite & glass-partition kitchen", "三房两卫带露台 · 可改半开放玻璃厨房增采光", "三房兩廁連露台 · 可改半開放玻璃廚房增採光", "3寝室・2浴室・バルコニー付"),
    tags: ["HK", "香港", "启德", "啟德", "奥运", "Kai Tak", "三房", "730"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.2, 4.0, 0] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 4.2, 5.8] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [4.2, 0, 6.8, 2.6] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [4.2, 2.6, 6.4, 4.6] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 5.8, 3.6, 9.2] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [3.6, 5.8, 5.4, 7.8] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [5.4, 5.8, 8.2, 8.8] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [6.4, 2.6, 8.8, 5.8] },
    ],
    doors: [[1.2, 0], [2.4, 0], [4.2, 1.3], [4.2, 3.6], [2.8, 5.8], [3.6, 6.8], [6.2, 5.8], [6.4, 4.8]],
  },
  // 15. Tokyo 58m² 2LDK
  {
    id: "est-jp-58-2ldk",
    region: "JP",
    market: "JP",
    estateName: tr("Tokyo Bay / Setagaya 2LDK", "东京湾岸 / 世田谷 2LDK", "東京灣岸 / 世田谷 2LDK", "東京湾岸・世田谷マンション 2LDK"),
    city: tr("Tokyo", "东京", "東京", "東京"),
    layoutTag: tr("58 m² 2LDK Tower Mansion", "58㎡ 经典日式 2LDK", "58㎡ 經典日式 2LDK", "58㎡ 2LDK タワマン"),
    highlights: tr("2BR + bright LDK + wide balcony · sliding-partition flexibility", "经典日式 2LDK · 移门隔断可随时切换大开间", "經典日式 2LDK · 趟門間隔可隨時切換大開間", "引き戸間仕切りで広々LDKにも可変"),
    tags: ["JP", "Tokyo", "东京", "東京", "2LDK", "Setagaya", "世田谷", "两房"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.3, 5.8, 0] },
      { id: "living", kind: "living", name: RN.ldk, rect: [0, 0, 5.8, 4.6] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [5.8, 0, 7.8, 2.5] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [5.8, 2.5, 7.8, 4.6] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 4.6, 3.5, 7.7] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [3.5, 4.6, 6.7, 7.7] },
    ],
    doors: [[1.6, 0], [2.8, 0], [7.8, 1.3], [5.8, 1.3], [5.8, 3.6], [2.6, 4.6], [4.5, 4.6]],
  },
  // 16. Tokyo 74m² 3LDK
  {
    id: "est-jp-74-3ldk",
    region: "JP",
    market: "JP",
    estateName: tr("Toyosu / Shinagawa 3LDK", "东京丰洲 / 品川家庭 3LDK", "東京豐洲 / 品川家庭 3LDK", "豊洲・品川 ファミリー 3LDK"),
    city: tr("Tokyo", "东京", "東京", "東京"),
    layoutTag: tr("74 m² 3LDK Family", "74㎡ 日式三居 3LDK", "74㎡ 日式三居 3LDK", "74㎡ 3LDK ファミリー"),
    highlights: tr("3BR + 15-tatami LDK + walk-in entry closet · Japanese dry/wet bath", "三卧一厅 · 日式三分离卫浴与宽敞南向露台", "三臥一廳 · 日式三分離衛浴與寬敞南向露台", "3寝室＋約15畳LDK・南向きバルコニー"),
    tags: ["JP", "Tokyo", "东京", "東京", "3LDK", "Toyosu", "Shinagawa", "三房"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.balcony, rect: [0, -1.5, 6.6, 0] },
      { id: "living", kind: "living", name: RN.ldk, rect: [0, 0, 6.6, 4.8] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [6.6, 0, 9.0, 2.8] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [6.6, 2.8, 9.0, 4.8] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 4.8, 3.8, 8.2] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [3.8, 4.8, 6.6, 8.2] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [6.6, 4.8, 9.4, 8.2] },
    ],
    doors: [[1.8, 0], [3.2, 0], [9.0, 1.4], [6.6, 1.4], [6.6, 3.8], [3.0, 4.8], [4.8, 4.8], [7.4, 4.8]],
  },
  // 17. Sydney 102m² 3BR Apartment
  {
    id: "est-au-102-3br",
    region: "AU",
    market: "AU",
    estateName: tr("Sydney Zetland / Chatswood", "悉尼 Zetland / Chatswood 公寓", "悉尼 Zetland / Chatswood 公寓", "シドニー ゼットランド・チャッツウッド"),
    city: tr("Sydney", "悉尼", "悉尼", "シドニー"),
    layoutTag: tr("102 m² 3BR + Wintergarden", "102㎡ 澳洲三房两卫+阳光房", "102㎡ 澳洲三房兩廁+陽光房", "102㎡ 3BR＋ウィンターガーデン"),
    highlights: tr("3BR + 2B + enclosed wintergarden · open island kitchen", "三房两卫 · 封闭阳光露台与大尺寸中岛厨房", "三房兩廁 · 封閉陽光露台與大尺寸中島廚房", "3寝室・2浴室・開放アイランドキッチン"),
    tags: ["AU", "Sydney", "悉尼", "澳洲", "Zetland", "Chatswood", "3BR", "Wintergarden"],
    rooms: [
      { id: "balcony", kind: "balcony", name: RN.wintergarden, rect: [0, -1.8, 5.8, 0] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 5.8, 5.2] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [5.8, 0, 9.2, 3.4] },
      { id: "hall", kind: "other", name: RN.hall, rect: [5.8, 3.4, 9.2, 5.2] },
      { id: "master", kind: "bedroom", name: RN.master, rect: [0, 5.2, 4.4, 9.0] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [4.4, 5.2, 6.4, 7.2] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [4.4, 7.2, 6.4, 9.0] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [6.4, 5.2, 9.4, 9.0] },
      { id: "bed3", kind: "bedroom", name: RN.bed3, rect: [9.4, 5.2, 12.2, 9.0] },
    ],
    doors: [[1.6, 0], [3.0, 0], [5.8, 1.7], [5.8, 4.3], [3.6, 5.2], [4.4, 6.2], [5.4, 7.2], [7.2, 5.2], [10.2, 5.2]],
  },
  // 18. US 86m² 2BR / 2BA Modern Apartment
  {
    id: "est-us-86-2br",
    region: "US",
    market: "US",
    estateName: tr("NYC / Bay Area Modern 2BR", "纽约 / 湾区现代两房公寓", "紐約 / 灣區現代兩房公寓", "NY・ベイエリア モダン2BR"),
    city: tr("New York / San Francisco", "纽约 / 旧金山", "紐約 / 舊金山", "ニューヨーク・サンフランシスコ"),
    layoutTag: tr("2BR / 2BA (~925 sq ft)", "两房两卫美式公寓（约 86㎡）", "兩房兩廁美式公寓（約 86㎡）", "2BR / 2BA（約86㎡）"),
    highlights: tr("Split 2BR + 2 full baths · open great room & imperial-ready", "双卧分居两侧保证隐私 · 开放式美式大客厅与中岛厨", "雙臥分居兩側保證私隱 · 開放式美式大客廳與中島廚", "プライバシー重視のスプリット2BR"),
    tags: ["US", "USA", "NYC", "Bay Area", "美国", "纽约", "湾区", "2BR", "925"],
    rooms: [
      { id: "master", kind: "bedroom", name: RN.master, rect: [-3.8, 0, 0, 4.6] },
      { id: "bath", kind: "bathroom", name: RN.bath, rect: [-3.8, 4.6, -1.4, 6.8] },
      { id: "living", kind: "living", name: RN.living, rect: [0, 0, 5.6, 5.6] },
      { id: "kitchen", kind: "kitchen", name: RN.kitchen, rect: [0, 5.6, 5.6, 8.0] },
      { id: "bed2", kind: "bedroom", name: RN.bed2, rect: [5.6, 0, 9.0, 4.4] },
      { id: "bath2", kind: "bathroom", name: RN.bath2, rect: [5.6, 4.4, 8.0, 6.6] },
    ],
    doors: [[2.8, 8.0], [0, 2.4], [-2.2, 4.6], [5.6, 2.2], [5.6, 5.2]],
  },
];

const VILLA_ESTATE_ENTRIES: EstateFloorplanEntry[] = VILLA_TEMPLATES.map((tpl) => ({
  id: tpl.id,
  region: tpl.region,
  market: tpl.market,
  estateName: tpl.name,
  city: tpl.city,
  layoutTag: tpl.layoutTag,
  highlights: tpl.highlights,
  areaM2: tpl.totalAreaM2,
  bedrooms: tpl.bedrooms,
  bathrooms: tpl.bathrooms,
  tags: tpl.tags,
  buildingType: tpl.buildingType,
  villaTemplateId: tpl.id,
  floorBadge: tpl.floorBadge,
  levelCount: tpl.levels.levels.length,
  floorplan: tpl.baseFloorplan,
}));

export const ESTATE_FLOORPLANS: EstateFloorplanEntry[] = [
  ...RAW_ESTATE_SPECS.map(buildEstateEntry),
  ...VILLA_ESTATE_ENTRIES,
];

export const ESTATE_REGION_LABEL: Record<EstateRegion | "ALL", I18n> = {
  ALL: tr("All Regions", "全部区域", "全部區域", "すべて"),
  SG: tr("Singapore", "新加坡", "新加坡", "シンガポール"),
  CN: tr("Mainland China", "中国内地", "中國內地", "中国本土"),
  HK: tr("Hong Kong", "香港", "香港", "香港"),
  JP: tr("Japan", "日本", "日本", "日本"),
  AU: tr("Australia", "澳洲", "澳洲", "オーストラリア"),
  US: tr("United States", "美国", "美國", "アメリカ"),
};

/** Lookup a full Floorplan by Estate Floorplan Library ID. */
export function findEstateFloorplan(id?: string): Floorplan | undefined {
  if (!id) return undefined;
  return ESTATE_FLOORPLANS.find((e) => e.id === id)?.floorplan;
}

/** Deterministic multi-criteria search across the 18-layout Residential Estate Floorplan Library. */
export function searchEstateFloorplans(filter: EstateSearchFilter = {}): EstateFloorplanEntry[] {
  const q = (filter.query ?? "").trim().toLowerCase();
  const region = filter.region && filter.region !== "ALL" ? filter.region : undefined;
  const minA = typeof filter.minAreaM2 === "number" && Number.isFinite(filter.minAreaM2) ? filter.minAreaM2 : undefined;
  const maxA = typeof filter.maxAreaM2 === "number" && Number.isFinite(filter.maxAreaM2) ? filter.maxAreaM2 : undefined;

  return ESTATE_FLOORPLANS.filter((entry) => {
    if (region && entry.region !== region) return false;
    if (filter.bedrooms !== undefined && filter.bedrooms !== "all") {
      if (filter.bedrooms === "4+") {
        if (entry.bedrooms < 4) return false;
      } else if (entry.bedrooms !== filter.bedrooms) {
        return false;
      }
    }
    if (minA !== undefined && entry.areaM2 < minA) return false;
    if (maxA !== undefined && entry.areaM2 > maxA) return false;
    if (q) {
      const haystack = [
        entry.id,
        entry.region,
        entry.market,
        `${entry.areaM2}`,
        `${entry.bedrooms}br`,
        `${entry.bedrooms}房`,
        ...Object.values(entry.estateName),
        ...Object.values(entry.city),
        ...Object.values(entry.layoutTag),
        ...Object.values(entry.highlights),
        ...entry.tags,
      ]
        .join(" ")
        .toLowerCase();
      // Support multi-word queries (every token must match)
      const tokens = q.split(/\s+/).filter(Boolean);
      if (!tokens.every((tok) => haystack.includes(tok))) return false;
    }
    return true;
  });
}
