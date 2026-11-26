// Villa Stage A: 3 Architecturally Authentic, Zero-Clipping Multi-Story Villa / Townhouse / Japanese Ikkodate Templates.
// Every floor shares a consistent world-space coordinate frame centered at (0, 0) so walls, stairs,
// plumbing risers, double-height atrium voids, roofs, and exterior features align cleanly across storeys.
import { tr } from "../electric/labels";
import { suggestCabinetsForFloorplan } from "../cabinet/presets";
import type { CabinetSettings, CabinetSpec } from "../cabinet/types";
import { autoPlace } from "../layout";
import { boundsOf, splitTJunctions } from "../presets";
import type { Door, Floorplan, I18n, Placement, Pt, Room } from "../types";
import { getBlockedFloorPolygonsForLevel, resolveLevelFloorplan } from "./multiLevel";
import type { BuildingType, ExteriorFeature, FloorLevel, LevelsSettings, RoofSpec, StairSpec, VoidPolygon } from "./types";

export type VillaTemplateId =
  | "villa-jp-ikkodate-3f"
  | "villa-sg-gba-townhouse-3f"
  | "villa-us-single-family-3f"
  | "villa-cn-courtyard-3f";

export type VillaTemplate = {
  id: VillaTemplateId;
  buildingType: BuildingType;
  country: "JP" | "SG" | "US" | "CN";
  market: string;
  region: "JP" | "SG" | "US" | "CN";
  name: I18n;
  city: I18n;
  floorBadge: I18n;
  layoutTag: I18n;
  highlights: I18n;
  totalAreaM2: number;
  bedrooms: number;
  bathrooms: number;
  tags: string[];
  /** Base 1F Floorplan (compatible with Floorplan, EstateFloorplanEntry, and single-level fallback). */
  baseFloorplan: Floorplan;
  /** Full multi-story LevelsSettings (levels, doors, stairs, roof, exterior, voids). */
  levels: LevelsSettings;
};

type RectTuple = [number, number, number, number];
type RawRoomDef = { id: string; kind: Room["kind"]; name: I18n; rect: RectTuple };
type RawLevelDef = {
  id: string;
  levelIndex: number;
  label: I18n;
  elevationM: number;
  ceilingHeightM: number;
  slabThicknessM: number;
  rooms: RawRoomDef[];
  doors: [number, number][];
  stairSpec?: StairSpec;
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

function rectPts([x0, z0, x1, z1]: RectTuple): Pt[] {
  return [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ];
}

function rectTuples([x0, z0, x1, z1]: RectTuple, ox: number, oz: number): Array<[number, number]> {
  return [
    [r3(x0 - ox), r3(z0 - oz)],
    [r3(x1 - ox), r3(z0 - oz)],
    [r3(x1 - ox), r3(z1 - oz)],
    [r3(x0 - ox), r3(z1 - oz)],
  ];
}

function buildVillaTemplate(spec: {
  id: VillaTemplateId;
  buildingType: BuildingType;
  country: "JP" | "SG" | "US" | "CN";
  market: string;
  region: "JP" | "SG" | "US" | "CN";
  name: I18n;
  city: I18n;
  floorBadge: I18n;
  layoutTag: I18n;
  highlights: I18n;
  tags: string[];
  originX: number;
  originZ: number;
  roof: RoofSpec;
  rawLevels: RawLevelDef[];
  rawVoids: Array<{ id: string; label: string; kind: "atrium" | "stairwell"; fromLevelIndex: number; toLevelIndex: number; rect: RectTuple }>;
  rawExterior: Array<{ id: string; kind: ExteriorFeature["kind"]; label: string; rect: RectTuple; elevationM?: number }>;
}): VillaTemplate {
  const { originX: ox, originZ: oz } = spec;
  const shiftPt = (p: Pt): Pt => ({ x: r3(p.x - ox), z: r3(p.z - oz) });

  const levelsList: FloorLevel[] = spec.rawLevels.map((lvl) => {
    const rooms = splitTJunctions(
      lvl.rooms.map((rm) => ({
        id: rm.id,
        kind: rm.kind,
        name: rm.name,
        polygon: rectPts(rm.rect).map(shiftPt),
        area: r1((rm.rect[2] - rm.rect[0]) * (rm.rect[3] - rm.rect[1])),
      })),
    );
    const doors: Door[] = lvl.doors.map(([x, z], i) => ({
      id: `${lvl.id}-d${i}`,
      ...shiftPt({ x, z }),
      rad: 0,
    }));
    const stairSpec: StairSpec | undefined = lvl.stairSpec
      ? { ...lvl.stairSpec, origin: shiftPt(lvl.stairSpec.origin) }
      : undefined;
    const floorAreaM2 = r1(rooms.filter((rm) => rm.kind !== "void").reduce((s, rm) => s + rm.area, 0));
    return {
      id: lvl.id,
      levelIndex: lvl.levelIndex,
      label: lvl.label,
      elevationM: lvl.elevationM,
      ceilingHeightM: lvl.ceilingHeightM,
      slabThicknessM: lvl.slabThicknessM,
      rooms,
      doors,
      ...(stairSpec ? { stairSpec } : {}),
      floorAreaM2,
    };
  });

  const ground = levelsList.find((l) => l.levelIndex === 0) ?? levelsList[0];
  const voids: VoidPolygon[] = spec.rawVoids.map((v) => ({
    id: v.id,
    label: v.label,
    kind: v.kind,
    fromLevelIndex: v.fromLevelIndex,
    toLevelIndex: v.toLevelIndex,
    polygon: rectTuples(v.rect, ox, oz),
  }));

  const exterior: ExteriorFeature[] = spec.rawExterior.map((e) => ({
    id: e.id,
    kind: e.kind,
    label: e.label,
    polygon: rectTuples(e.rect, ox, oz),
    ...(e.elevationM !== undefined ? { elevationM: e.elevationM } : {}),
  }));

  const totalAreaM2 = Math.round(levelsList.reduce((s, l) => s + (l.floorAreaM2 ?? 0), 0));
  const allRooms = levelsList.flatMap((l) => l.rooms ?? []);
  const bedrooms = allRooms.filter((r) => r.kind === "bedroom" || r.kind === "washitsu").length;
  const bathrooms = allRooms.filter((r) => r.kind === "bathroom").length;

  const baseFloorplan: Floorplan = {
    id: spec.id,
    name: tr(
      `${spec.name.en} (~${totalAreaM2} m²)`,
      `${spec.name["zh-Hans"]}（约 ${totalAreaM2}㎡）`,
      `${spec.name["zh-Hant"]}（約 ${totalAreaM2}㎡）`,
      `${spec.name.ja}（約${totalAreaM2}㎡）`,
    ),
    blurb: spec.highlights,
    market: spec.market,
    source: `Villa Multi-Story Template · ${spec.name.en}`,
    rooms: structuredClone(ground.rooms!),
    doors: structuredClone(ground.doors!),
    bounds: boundsOf(ground.rooms!),
  };

  const levels: LevelsSettings = {
    enabled: true,
    activeLevelIndex: 0,
    showStacked3D: true,
    buildingType: spec.buildingType,
    viewMode: "stacked",
    showExteriorShell: true,
    roof: spec.roof,
    exterior,
    voids,
    levels: levelsList,
  };

  return {
    id: spec.id,
    buildingType: spec.buildingType,
    country: spec.country,
    market: spec.market,
    region: spec.region,
    name: spec.name,
    city: spec.city,
    floorBadge: spec.floorBadge,
    layoutTag: spec.layoutTag,
    highlights: spec.highlights,
    totalAreaM2,
    bedrooms,
    bathrooms,
    tags: spec.tags,
    baseFloorplan,
    levels,
  };
}

// ---------- 1. 日本都市三层木造一户建（东京/关西 · 126㎡ · 1F+2F+3F 阁楼露台） ----------
const JP_IKKODATE = buildVillaTemplate({
  id: "villa-jp-ikkodate-3f",
  buildingType: "ikkodate",
  country: "JP",
  market: "JP",
  region: "JP",
  name: tr(
    "Tokyo / Kansai 3F Timber Ikkodate",
    "日本都市三层木造一户建",
    "日本都市三層木造一戶建",
    "東京・関西 3階建て木造一戸建て",
  ),
  city: tr("Tokyo / Osaka / Kyoto", "东京 / 大阪 / 京都", "東京 / 大阪 / 京都", "東京・大阪・京都"),
  floorBadge: tr("1F·2F·3F Gable Roof", "1F·2F·3F 切妻屋顶", "1F·2F·3F 切妻屋頂", "1F・2F・3F 切妻屋根"),
  layoutTag: tr("3F Ikkodate · 3LDK + Washitsu + Roof Terrace", "三层一户建 · 3LDK + 和室 + 屋顶露台", "三層一戶建 · 3LDK + 和室 + 屋頂露台", "3階建て一戸建て・3LDK＋和室＋ルーフテラス"),
  highlights: tr(
    "1F Genkan + LDK + 3-way wet bath + Carport · 2F Master + Washitsu + Kids · 3F Attic Study + Terrace",
    "1F 玄关落尘区 + LDK + 三分离卫浴 + 车位 · 2F 主卧/和室/儿童房 · 3F 阁楼书房 + 屋顶露台",
    "1F 玄關落塵區 + LDK + 三分離衛浴 + 車位 · 2F 主臥/和室/兒童房 · 3F 閣樓書房 + 屋頂露台",
    "1F 玄関土間＋LDK＋3点分離水回り＋駐車スペース・2F 主寝室/和室/子供部屋・3F 書斎＋テラス",
  ),
  tags: ["JP", "一户建", "一戶建", "一戸建て", "ikkodate", "木造", "东京", "关西", "和室", "玄关", "villa", "126"],
  originX: 3.2,
  originZ: 3.9,
  roof: { style: "gable", ridgeHeightM: 1.9, overhangM: 0.45, material: "metal_seam" },
  rawLevels: [
    {
      id: "lvl-0",
      levelIndex: 0,
      label: tr("1F · Genkan & LDK", "1F · 玄关与 LDK", "1F · 玄關與 LDK", "1F・玄関・LDK"),
      elevationM: 0,
      ceilingHeightM: 2.6,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f1-carport", kind: "garage", name: tr("Front Carport", "前庭车位", "前庭車位", "ビルトイン駐車スペース"), rect: [0, 0, 2.4, 3.2] },
        { id: "f1-genkan", kind: "genkan", name: tr("Genkan Entry", "玄关落尘区", "玄關落塵區", "玄関土間"), rect: [2.4, 0, 4.4, 3.2] },
        { id: "f1-stair", kind: "stairwell", name: tr("U-Stairwell", "折返楼梯间", "折返樓梯間", "U字階段室"), rect: [4.4, 0, 6.4, 3.2] },
        { id: "f1-bath", kind: "bathroom", name: tr("Japanese Unit Bath", "日式三分离浴室", "日式三分離浴室", "システムバス"), rect: [0, 3.2, 2.0, 4.8] },
        { id: "f1-laundry", kind: "laundry", name: tr("Washroom & Laundry", "脱衣洗漱家政间", "脫衣洗漱家政間", "洗面脱衣・ランドリー"), rect: [2.0, 3.2, 3.6, 4.8] },
        { id: "f1-kitchen", kind: "kitchen", name: tr("LDK Kitchen", "开放式厨房", "開放式廚房", "対面キッチン"), rect: [3.6, 3.2, 6.4, 4.8] },
        { id: "f1-living", kind: "living", name: tr("LDK Living", "LDK 客厅", "LDK 客廳", "LDK リビング"), rect: [0, 4.8, 4.0, 7.8] },
        { id: "f1-dining", kind: "dining", name: tr("LDK Dining", "LDK 餐厅", "LDK 餐廳", "LDK ダイニング"), rect: [4.0, 4.8, 6.4, 7.8] },
      ],
      doors: [
        [3.4, 0], // genkan main entry
        [4.4, 1.6], // genkan -> stairwell
        [2.8, 3.2], // genkan -> laundry
        [2.0, 4.0], // laundry -> unit bath
        [4.0, 3.2], // genkan -> kitchen
        [5.2, 4.8], // kitchen -> dining
        [4.0, 6.3], // living <-> dining
        [2.8, 4.8], // laundry -> living
      ],
      stairSpec: {
        id: "stair-jp-1f",
        kind: "u_shaped",
        origin: { x: 4.95, z: 0.3 },
        rotationDeg: 0,
        widthM: 0.85,
        floorToFloorM: 2.85,
        targetRiserMm: 178,
        treadDepthMm: 260,
        slabThicknessM: 0.25,
        landingDepthM: 0.85,
        turnDirection: "right",
        splitRatio: 0.5,
        hasHandrail: true,
        material: "oak_steel",
      },
    },
    {
      id: "lvl-1",
      levelIndex: 1,
      label: tr("2F · Bedrooms & Washitsu", "2F · 卧室与和室", "2F · 睡房與和室", "2F・寝室・和室"),
      elevationM: 2.85,
      ceilingHeightM: 2.6,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f2-bed2", kind: "bedroom", name: tr("2F Kids Bedroom", "二层儿童房 / 次卧", "二層兒童房 / 次臥", "2F 子供部屋・洋室"), rect: [0, 0, 3.2, 3.2] },
        { id: "f2-landing", kind: "other", name: tr("2F Stair Landing", "二层楼梯过道", "二層樓梯過道", "2F ホール"), rect: [3.2, 0, 4.4, 3.2] },
        { id: "f2-stair", kind: "stairwell", name: tr("2F Stairwell", "二层楼梯间", "二層樓梯間", "2F 階段室"), rect: [4.4, 0, 6.4, 3.2] },
        { id: "f2-bath", kind: "bathroom", name: tr("2F Toilet & Powder", "二层独立卫生间", "二層獨立衛生間", "2F トイレ・洗面"), rect: [0, 3.2, 2.0, 4.8] },
        { id: "f2-hall", kind: "other", name: tr("2F Hallway", "二层走廊", "二層走廊", "2F 廊下"), rect: [2.0, 3.2, 3.8, 4.8] },
        { id: "f2-balcony", kind: "balcony", name: tr("2F Drying Balcony", "二层南侧阳台", "二層南側露台", "2F バルコニー"), rect: [3.8, 3.2, 6.4, 4.8] },
        { id: "f2-master", kind: "bedroom", name: tr("2F Master Bedroom", "二层主卧", "二層主人房", "2F 主寝室"), rect: [0, 4.8, 3.6, 7.8] },
        { id: "f2-washitsu", kind: "washitsu", name: tr("2F Washitsu (Tatami)", "二层传统和室", "二層傳統和室", "2F 和室（畳）"), rect: [3.6, 4.8, 6.4, 7.8] },
      ],
      doors: [
        [3.2, 1.6], // landing -> kids
        [4.4, 1.6], // stairwell -> landing
        [3.5, 3.2], // landing -> hall
        [2.0, 4.0], // hall -> toilet
        [3.8, 4.0], // hall -> balcony
        [2.8, 4.8], // hall -> master
        [3.7, 4.8], // hall -> washitsu
      ],
      stairSpec: {
        id: "stair-jp-2f",
        kind: "u_shaped",
        origin: { x: 4.95, z: 0.3 },
        rotationDeg: 0,
        widthM: 0.85,
        floorToFloorM: 2.85,
        targetRiserMm: 178,
        treadDepthMm: 260,
        slabThicknessM: 0.25,
        landingDepthM: 0.85,
        turnDirection: "right",
        splitRatio: 0.5,
        hasHandrail: true,
        material: "oak_steel",
      },
    },
    {
      id: "lvl-2",
      levelIndex: 2,
      label: tr("3F · Loft Study & Roof Terrace", "3F · 阁楼书房与露台", "3F · 閣樓書房與露台", "3F・ロフト書斎・テラス"),
      elevationM: 5.7,
      ceilingHeightM: 2.4,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f3-study", kind: "study", name: tr("3F Attic Study", "三层阁楼书房", "三層閣樓書房", "3F 小屋裏書斎"), rect: [0, 0, 4.4, 3.2] },
        { id: "f3-stair", kind: "stairwell", name: tr("3F Stair Arrival", "三层楼梯到达口", "三層樓梯到達口", "3F 階段ホール"), rect: [4.4, 0, 6.4, 3.2] },
        { id: "f3-terrace", kind: "terrace", name: tr("3F Rooftop Terrace", "三层屋顶露台", "三層屋頂露台", "3F ルーフテラス"), rect: [0, 3.2, 4.4, 4.6] },
      ],
      doors: [
        [4.4, 1.6], // stair -> study
        [2.2, 3.2], // study -> rooftop terrace
      ],
    },
  ],
  rawVoids: [
    {
      id: "void-jp-stair",
      label: "Stairwell Opening (1F-3F)",
      kind: "stairwell",
      fromLevelIndex: 0,
      toLevelIndex: 2,
      rect: [4.4, 0, 6.4, 3.2],
    },
  ],
  rawExterior: [
    { id: "ext-jp-carport", kind: "carport", label: "Front Carport Pad", rect: [0, -2.0, 2.8, 0], elevationM: 0 },
    { id: "ext-jp-deck", kind: "wood_deck", label: "Front Timber Deck", rect: [2.8, -1.6, 6.4, 0], elevationM: 0.05 },
    { id: "ext-jp-fence", kind: "perimeter_fence", label: "Timber & Block Perimeter Fence", rect: [-0.4, -2.2, 6.8, 8.2], elevationM: 0 },
  ],
});

// ---------- 2. 新加坡有地排屋 / 大湾区三层联排别墅（B1+1F+2F · 260㎡ · 挑空客厅 + 庭院泳池） ----------
const SG_GBA_TOWNHOUSE = buildVillaTemplate({
  id: "villa-sg-gba-townhouse-3f",
  buildingType: "townhouse",
  country: "SG",
  market: "SG",
  region: "SG",
  name: tr(
    "SG Landed / GBA 3-Storey Townhouse",
    "新加坡有地排屋 / 大湾区三层联排别墅",
    "新加坡有地排屋 / 大灣區三層聯排別墅",
    "シンガポール・大湾区 3層タウンハウス",
  ),
  city: tr("Singapore / Shenzhen / Guangzhou", "新加坡 / 深圳 / 广州", "新加坡 / 深圳 / 廣州", "シンガポール・深セン・広州"),
  floorBadge: tr("B1·1F·2F Atrium & Pool", "B1·1F·2F 挑空庭院", "B1·1F·2F 挑空庭院", "B1・1F・2F 吹き抜け・庭"),
  layoutTag: tr("B1+1F+2F Townhouse · Double-Height Living + Plunge Pool", "联排别墅 B1+1F+2F · 挑空客厅 + 庭院泳池", "聯排別墅 B1+1F+2F · 挑空客廳 + 庭院泳池", "B1+1F+2F タウンハウス・吹き抜けリビング＋プール"),
  highlights: tr(
    "B1 Media + Garage + Utility · 1F Double-Height Atrium Living + Kitchen + Courtyard Pool · 2F Master Suite + 2BR + Gallery",
    "B1 地下影音室/双车库/设备间 · 1F 挑空大客厅 + 中西厨 + 庭院泳池 · 2F 主卧套房 + 双次卧 + 挑空观景廊",
    "B1 地庫影音室/雙車庫/設備間 · 1F 挑空大客廳 + 中西廚 + 庭院泳池 · 2F 主人套房 + 雙次臥 + 挑空觀景廊",
    "B1 シアター＋車庫＋家事室・1F 吹き抜けリビング＋キッチン＋中庭プール・2F 主寝室＋2寝室",
  ),
  tags: ["SG", "GBA", "新加坡", "大湾区", "排屋", "联排", "聯排", "别墅", "別墅", "townhouse", "挑空", "泳池", "地下室", "260"],
  originX: 4.0,
  originZ: 5.7,
  roof: { style: "terrace", ridgeHeightM: 0.9, overhangM: 0.35, material: "concrete_deck" },
  rawLevels: [
    {
      id: "lvl--1",
      levelIndex: -1,
      label: tr("B1 · Basement Media & Garage", "B1 · 地下车库与影音室", "B1 · 地庫車庫與影音室", "B1・地下ガレージ・シアター"),
      elevationM: -3.0,
      ceilingHeightM: 2.75,
      slabThicknessM: 0.25,
      rooms: [
        { id: "b1-garage", kind: "garage", name: tr("B1 Underground Garage", "地下双车库", "地庫雙車庫", "地下ガレージ"), rect: [0, 0, 4.5, 5.4] },
        { id: "b1-stair", kind: "stairwell", name: tr("B1 Stairwell", "地下楼梯间", "地庫樓梯間", "B1 階段室"), rect: [4.5, 0, 8.0, 3.4] },
        { id: "b1-laundry", kind: "laundry", name: tr("B1 Utility & Laundry", "设备 / 储藏家政间", "設備 / 儲藏家政間", "B1 設備・ランドリー室"), rect: [4.5, 3.4, 8.0, 5.4] },
        { id: "b1-media", kind: "basement", name: tr("B1 Home Cinema & Lounge", "地下影音室", "地庫影音室", "B1 ホームシアター"), rect: [0, 5.4, 4.8, 11.4] },
        { id: "b1-bath", kind: "bathroom", name: tr("B1 Powder & Pump Shaft", "地下卫生间 / 污水提升井", "地庫廁所 / 排水泵井", "B1 トイレ・排水ポンプ室"), rect: [4.8, 5.4, 8.0, 8.4] },
        { id: "b1-cellar", kind: "other", name: tr("B1 Wine & Gear Storage", "地下酒窖与储藏室", "地庫酒窖與儲藏室", "B1 ワインセラー・収納"), rect: [4.8, 8.4, 8.0, 11.4] },
      ],
      doors: [
        [4.5, 2.0], // garage -> stairwell
        [4.5, 4.4], // garage -> laundry
        [6.2, 3.4], // stair -> laundry
        [3.6, 5.4], // garage -> media
        [4.8, 6.9], // media -> b1 bath
        [4.8, 9.8], // media -> cellar
      ],
      stairSpec: {
        id: "stair-sg-b1",
        kind: "l_shaped",
        origin: { x: 5.1, z: 0.25 },
        rotationDeg: 0,
        widthM: 0.95,
        floorToFloorM: 3.0,
        targetRiserMm: 176,
        treadDepthMm: 265,
        slabThicknessM: 0.25,
        landingDepthM: 0.95,
        turnDirection: "right",
        splitRatio: 0.5,
        hasHandrail: true,
        material: "concrete_wood",
      },
    },
    {
      id: "lvl-0",
      levelIndex: 0,
      label: tr("1F · Atrium Living & Courtyard", "1F · 挑空客厅与庭院", "1F · 挑空客廳與庭院", "1F・吹き抜けリビング・中庭"),
      elevationM: 0,
      ceilingHeightM: 3.2,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f1-living", kind: "living", name: tr("1F Double-Height Living", "挑空大客厅", "挑空大客廳", "1F 吹き抜けリビング"), rect: [0, 0, 4.5, 5.4] },
        { id: "f1-stair", kind: "stairwell", name: tr("1F L-Stairwell", "一层 L 形楼梯间", "一層 L 形樓梯間", "1F L字階段室"), rect: [4.5, 0, 8.0, 3.4] },
        { id: "f1-bath", kind: "bathroom", name: tr("1F Powder Room", "一层客卫", "一層客廁", "1F パウダールーム"), rect: [4.5, 3.4, 8.0, 5.4] },
        { id: "f1-dining", kind: "dining", name: tr("1F Dining Hall", "中西餐厅", "中西餐廳", "1F ダイニング"), rect: [0, 5.4, 4.8, 8.4] },
        { id: "f1-kitchen", kind: "kitchen", name: tr("1F Wet & Dry Kitchen", "中西双厨", "中西雙廚", "1F キッチン"), rect: [4.8, 5.4, 8.0, 8.4] },
        { id: "f1-courtyard", kind: "courtyard", name: tr("1F Garden Courtyard", "私家花园庭院", "私家花園庭院", "1F プライベート中庭"), rect: [0, 8.4, 8.0, 11.4] },
      ],
      doors: [
        [2.2, 0], // main front entrance
        [4.5, 1.8], // living -> stair
        [4.5, 4.4], // living -> powder room
        [2.4, 5.4], // living <-> dining
        [4.8, 6.9], // dining <-> kitchen
        [2.2, 8.4], // dining -> courtyard sliding door 1
        [3.2, 8.4], // dining -> courtyard sliding door 2
      ],
      stairSpec: {
        id: "stair-sg-1f",
        kind: "l_shaped",
        origin: { x: 5.05, z: 0.2 },
        rotationDeg: 0,
        widthM: 0.95,
        floorToFloorM: 3.45,
        targetRiserMm: 180,
        treadDepthMm: 260,
        slabThicknessM: 0.25,
        landingDepthM: 0.95,
        turnDirection: "right",
        splitRatio: 0.47,
        hasHandrail: true,
        material: "glass_steel",
      },
    },
    {
      id: "lvl-1",
      levelIndex: 1,
      label: tr("2F · Master Suite & Atrium Gallery", "2F · 主卧套房与挑空廊", "2F · 主人套房與挑空廊", "2F・主寝室スイート・吹抜廊下"),
      elevationM: 3.45,
      ceilingHeightM: 3.0,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f2-void", kind: "void", name: tr("2F Double-Height Atrium Void", "挑空中庭洞口", "挑空中庭洞口", "2F 吹き抜け開口"), rect: [0, 0, 3.5, 4.2] },
        { id: "f2-gallery", kind: "other", name: tr("2F Atrium Gallery", "挑空观景走廊", "挑空觀景走廊", "2F 吹抜ギャラリー廊下"), rect: [3.5, 0, 4.5, 7.6] },
        { id: "f2-stair", kind: "stairwell", name: tr("2F Stair Arrival", "二层楼梯口", "二層樓梯口", "2F 階段ホール"), rect: [4.5, 0, 8.0, 3.4] },
        { id: "f2-bath2", kind: "bathroom", name: tr("2F Common Bath", "二层公卫", "二層公廁", "2F 共用浴室"), rect: [4.5, 3.4, 8.0, 5.4] },
        { id: "f2-master-bath", kind: "bathroom", name: tr("2F Master Ensuite", "主卧套卫", "主人套廁", "2F 主寝室専用浴室"), rect: [4.5, 5.4, 8.0, 7.6] },
        { id: "f2-bed2", kind: "bedroom", name: tr("2F Bedroom 2", "二层次卧一", "二層次臥一", "2F 寝室2"), rect: [0, 4.2, 3.5, 7.6] },
        { id: "f2-master", kind: "bedroom", name: tr("2F Master Suite", "二层主卧套房", "二層主人套房", "2F 主寝室スイート"), rect: [0, 7.6, 4.4, 11.4] },
        { id: "f2-bed3", kind: "bedroom", name: tr("2F Bedroom 3", "二层次卧二", "二層次臥二", "2F 寝室3"), rect: [4.4, 7.6, 8.0, 11.4] },
      ],
      doors: [
        [4.5, 1.8], // stair -> gallery
        [4.5, 4.4], // gallery -> common bath
        [4.5, 6.5], // gallery -> master ensuite
        [3.5, 5.8], // gallery -> bed2
        [3.9, 7.6], // gallery -> master
        [5.4, 7.6], // master-bath/corridor -> bed3
      ],
    },
  ],
  rawVoids: [
    {
      id: "void-sg-atrium",
      label: "Double-Height Living Atrium (1F-2F)",
      kind: "atrium",
      fromLevelIndex: 0,
      toLevelIndex: 1,
      rect: [0, 0, 3.5, 4.2],
    },
    {
      id: "void-sg-stair",
      label: "Townhouse Stairwell (B1-2F)",
      kind: "stairwell",
      fromLevelIndex: -1,
      toLevelIndex: 1,
      rect: [4.5, 0, 8.0, 3.4],
    },
  ],
  rawExterior: [
    { id: "ext-sg-lawn", kind: "courtyard_lawn", label: "Tropical Garden Lawn", rect: [0, 8.6, 4.2, 11.4], elevationM: 0 },
    { id: "ext-sg-deck", kind: "wood_deck", label: "Teak Poolside Deck", rect: [4.2, 8.6, 5.6, 11.4], elevationM: 0.06 },
    { id: "ext-sg-pool", kind: "plunge_pool", label: "Courtyard Plunge Pool", rect: [5.6, 8.8, 7.8, 11.2], elevationM: -0.05 },
    { id: "ext-sg-fence", kind: "perimeter_fence", label: "Courtyard Privacy Wall & Fence", rect: [-0.4, -0.4, 8.4, 11.8], elevationM: 0 },
  ],
});

// ---------- 3. 北美独栋两层半别墅（1F+2F+3F 阁楼 · 240㎡ · 双车库 + 挑空门厅） ----------
const US_SINGLE_FAMILY = buildVillaTemplate({
  id: "villa-us-single-family-3f",
  buildingType: "villa",
  country: "US",
  market: "US",
  region: "US",
  name: tr(
    "North American 2.5-Storey Detached Villa",
    "北美独栋两层半别墅",
    "北美獨棟兩層半別墅",
    "北米 2.5階建て一戸建てヴィラ",
  ),
  city: tr("Bay Area / Seattle / Toronto", "硅谷湾区 / 西雅图 / 多伦多", "矽谷灣區 / 西雅圖 / 多倫多", "ベイエリア・シアトル・トロント"),
  floorBadge: tr("1F·2F·3F Double Garage", "1F·2F·3F 双车库", "1F·2F·3F 雙車庫", "1F・2F・3F ダブルガレージ"),
  layoutTag: tr("2.5F Detached House · 4BR + Attic Family Room + 2-Car Garage", "独栋两层半 · 四卧 + 阁楼活动室 + 双车库", "獨棟兩層半 · 四臥 + 閣樓活動室 + 雙車庫", "2.5階建て独立住宅・4BR＋ロフト＋2台車庫"),
  highlights: tr(
    "1F 2-Car Garage + Atrium Great Room + Island Kitchen + Deck · 2F Master + 3BR + Laundry · 3F Attic Family Room",
    "1F 双车库 + 挑空客厅 + 开放岛台厨房 + 后院露台 · 2F 主卧套房 + 3 次卧 + 洗衣房 · 3F 阁楼家庭活动室",
    "1F 雙車庫 + 挑空客廳 + 開放島台廚房 + 後院露台 · 2F 主人套房 + 3 次臥 + 洗衣房 · 3F 閣樓家庭活動室",
    "1F 2台ガレージ＋吹き抜け大リビング＋アイランドキッチン＋デッキ・2F 主寝室＋3寝室・3F ファミリールーム",
  ),
  tags: ["US", "USA", "北美", "美国", "独栋", "獨棟", "别墅", "別墅", "villa", "双车库", "阁楼", "240", "single-family"],
  originX: 5.2,
  originZ: 4.8,
  roof: { style: "gable", ridgeHeightM: 2.2, overhangM: 0.5, material: "tile_slate" },
  rawLevels: [
    {
      id: "lvl-0",
      levelIndex: 0,
      label: tr("1F · Great Room, Island Kitchen & Garage", "1F · 挑空客厅、岛台厨房与双车库", "1F · 挑空客廳、島台廚房與雙車庫", "1F・リビング・キッチン・ガレージ"),
      elevationM: 0,
      ceilingHeightM: 3.0,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f1-garage", kind: "garage", name: tr("1F Two-Car Garage", "美式双车库", "美式雙車庫", "2台用ガレージ"), rect: [0, 0, 4.4, 5.8] },
        { id: "f1-stair", kind: "stairwell", name: tr("1F Foyer Stairwell", "挑空门厅楼梯", "挑空門廳樓梯", "1F エントランス階段"), rect: [4.4, 0, 7.8, 3.4] },
        { id: "f1-bath", kind: "bathroom", name: tr("1F Guest Bath", "一层客卫", "一層客廁", "1F ゲストバス"), rect: [7.8, 0, 10.4, 2.4] },
        { id: "f1-kitchen", kind: "kitchen", name: tr("1F Island Kitchen", "开放岛台厨房", "開放島台廚房", "1F アイランドキッチン"), rect: [7.8, 2.4, 10.4, 5.8] },
        { id: "f1-dining", kind: "dining", name: tr("1F Dining Area", "家庭餐厅", "家庭餐廳", "1F ダイニング"), rect: [4.4, 3.4, 7.8, 5.8] },
        { id: "f1-living", kind: "living", name: tr("1F Atrium Great Room", "挑空门厅大客厅", "挑空門廳大客廳", "1F 吹き抜けグレートルーム"), rect: [0, 5.8, 7.8, 9.6] },
        { id: "f1-terrace", kind: "terrace", name: tr("1F Backyard Deck", "后院木露台", "後院木露台", "1F バックヤードデッキ"), rect: [7.8, 5.8, 10.4, 9.6] },
      ],
      doors: [
        [6.1, 0], // main foyer door
        [4.4, 4.6], // garage -> dining/mudroom
        [7.8, 1.2], // foyer -> guest bath
        [6.1, 3.4], // foyer -> dining
        [7.8, 4.1], // dining -> kitchen
        [6.1, 5.8], // dining -> great room
        [7.8, 7.7], // great room -> backyard deck
      ],
      stairSpec: {
        id: "stair-us-1f",
        kind: "l_shaped",
        origin: { x: 4.9, z: 0.25 },
        rotationDeg: 0,
        widthM: 0.95,
        floorToFloorM: 3.25,
        targetRiserMm: 172,
        treadDepthMm: 265,
        slabThicknessM: 0.25,
        landingDepthM: 0.95,
        turnDirection: "right",
        splitRatio: 0.45,
        hasHandrail: true,
        material: "oak_steel",
      },
    },
    {
      id: "lvl-1",
      levelIndex: 1,
      label: tr("2F · 4 Bedrooms & Laundry", "2F · 主卧套房、三次卧与洗衣房", "2F · 主人套房、三次臥與洗衣房", "2F・4寝室・ランドリー"),
      elevationM: 3.25,
      ceilingHeightM: 2.8,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f2-master", kind: "bedroom", name: tr("2F Primary Suite", "二层主卧套房", "二層主人套房", "2F プライマリースイート"), rect: [0, 0, 4.4, 3.0] },
        { id: "f2-bed2", kind: "bedroom", name: tr("2F Bedroom 2", "二层次卧 2", "二層次臥 2", "2F 寝室2"), rect: [0, 3.0, 4.4, 5.8] },
        { id: "f2-stair", kind: "stairwell", name: tr("2F Stairwell", "二层旋转楼梯间", "二層旋轉樓梯間", "2F らせん階段室"), rect: [4.4, 0, 7.8, 3.4] },
        { id: "f2-hall", kind: "other", name: tr("2F Upper Hall", "二层中心过道", "二層中心過道", "2F センターホール"), rect: [4.4, 3.4, 7.8, 5.8] },
        { id: "f2-master-bath", kind: "bathroom", name: tr("2F Primary Bath", "主卫套浴", "主衛套浴", "2F 主浴室"), rect: [7.8, 0, 10.4, 2.4] },
        { id: "f2-laundry", kind: "laundry", name: tr("2F Laundry & Linen Room", "二层洗衣与布草间", "二層洗衣與布草間", "2F ランドリー・リネン室"), rect: [7.8, 2.4, 10.4, 5.8] },
        { id: "f2-void", kind: "void", name: tr("2F Great Room Atrium Void", "挑空大客厅洞口", "挑空大客廳洞口", "2F 吹き抜け開口"), rect: [0, 5.8, 3.4, 9.6] },
        { id: "f2-bed3", kind: "bedroom", name: tr("2F Bedroom 3", "二层次卧 3", "二層次臥 3", "2F 寝室3"), rect: [3.4, 5.8, 6.8, 9.6] },
        { id: "f2-bed4", kind: "bedroom", name: tr("2F Bedroom 4", "二层次卧 4", "二層次臥 4", "2F 寝室4"), rect: [6.8, 5.8, 10.4, 9.6] },
      ],
      doors: [
        [4.4, 1.5], // stair -> primary suite
        [4.4, 4.4], // hall -> bed2
        [6.1, 3.4], // stair -> hall
        [7.8, 1.2], // stair -> primary bath
        [7.8, 4.1], // hall -> laundry
        [5.1, 5.8], // hall -> bed3
        [7.3, 5.8], // hall -> bed4
      ],
      stairSpec: {
        id: "stair-us-2f",
        kind: "spiral",
        origin: { x: 6.1, z: 1.7 },
        rotationDeg: 0,
        widthM: 0.95,
        innerRadiusM: 0.12,
        outerRadiusM: 1.07,
        totalSweepDeg: 360,
        floorToFloorM: 3.05,
        targetRiserMm: 170,
        treadDepthMm: 265,
        slabThicknessM: 0.25,
        turnDirection: "right",
        hasHandrail: true,
        material: "oak_steel",
      },
    },
    {
      id: "lvl-2",
      levelIndex: 2,
      label: tr("3F · Attic Family Studio & Storage", "3F · 阁楼家庭活动室与储藏区", "3F · 閣樓家庭活動室與儲藏區", "3F・屋根裏ファミリールーム・収納"),
      elevationM: 6.3,
      ceilingHeightM: 2.5,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f3-study", kind: "study", name: tr("3F Attic Family Room", "阁楼家庭活动室 / 书房", "閣樓家庭活動室 / 書房", "3F ファミリールーム・書斎"), rect: [0, 0, 4.4, 5.8] },
        { id: "f3-stair", kind: "stairwell", name: tr("3F Spiral Arrival", "三层楼梯口", "三層樓梯口", "3F 階段ホール"), rect: [4.4, 0, 7.8, 3.4] },
        { id: "f3-storage", kind: "other", name: tr("3F Attic Storage", "阁楼储藏区", "閣樓儲藏區", "3F 小屋裏収納"), rect: [4.4, 3.4, 10.4, 5.8] },
      ],
      doors: [
        [4.4, 2.0], // stair -> attic family room
        [6.1, 3.4], // stair -> attic storage
      ],
    },
  ],
  rawVoids: [
    {
      id: "void-us-atrium",
      label: "Double-Height Foyer & Great Room Atrium (1F-2F)",
      kind: "atrium",
      fromLevelIndex: 0,
      toLevelIndex: 1,
      rect: [0, 5.8, 3.4, 9.6],
    },
    {
      id: "void-us-stair",
      label: "Foyer & Attic Stairwell (1F-3F)",
      kind: "stairwell",
      fromLevelIndex: 0,
      toLevelIndex: 2,
      rect: [4.4, 0, 7.8, 3.4],
    },
  ],
  rawExterior: [
    { id: "ext-us-deck", kind: "wood_deck", label: "Backyard Cedar Deck", rect: [7.8, 5.8, 10.6, 9.8], elevationM: 0.08 },
    { id: "ext-us-lawn", kind: "courtyard_lawn", label: "Backyard Family Lawn", rect: [0, 9.6, 10.4, 13.0], elevationM: 0 },
    { id: "ext-us-fence", kind: "perimeter_fence", label: "Backyard Privacy Fence", rect: [-0.5, -0.5, 11.0, 13.4], elevationM: 0 },
  ],
});

// ---------- 4. 中国大陆三层联排/新中式现代别墅（B1+1F+2F · 255㎡ · 人民币直采 · GB/T 50786 水电） ----------
const CN_COURTYARD_VILLA = buildVillaTemplate({
  id: "villa-cn-courtyard-3f",
  buildingType: "townhouse",
  country: "CN",
  market: "CN",
  region: "CN",
  name: tr(
    "Mainland China 3-Storey Neo-Chinese Courtyard Villa",
    "中国大陆三层联排/新中式现代别墅",
    "中國內地三層聯排/新中式現代別墅",
    "中国本土 3層新中式モダン中庭ヴィラ",
  ),
  city: tr("Hangzhou / Shenzhen / Suzhou / Chengdu", "杭州 / 深圳 / 苏州 / 成都", "杭州 / 深圳 / 蘇州 / 成都", "杭州・深セン・蘇州・成都"),
  floorBadge: tr("B1·1F·2F · 255㎡ · CNY Direct", "B1·1F·2F · 255㎡ · 人民币直采", "B1·1F·2F · 255㎡ · 人民幣直採", "B1・1F・2F・255㎡・人民元直販"),
  layoutTag: tr(
    "B1+1F+2F Neo-Chinese Courtyard Villa · 255 m² · CNY Factory Direct",
    "三层联排院墅 B1+1F+2F · 255㎡ · 新中式庭院 + GB/T 50786 水电",
    "三層聯排院墅 B1+1F+2F · 255㎡ · 新中式庭院 + GB/T 50786 水電",
    "B1+1F+2F 新中式タウンハウス・255㎡・GB/T 50786 設備",
  ),
  highlights: tr(
    "B1 Tea Lounge & Cinema + 2-Car Garage + Utility · 1F Double-Height Living + Wet/Dry Kitchen + Neo-Chinese Courtyard · 2F Master Suite + 2BR + Gallery",
    "B1 地下茶艺影音厅/双车库/防潮设备间 · 1F 挑空新中式客厅 + 中西双厨 + 私家花园庭院 · 2F 主卧套房 + 双次卧 + 挑空观景廊（人民币工厂直采）",
    "B1 地庫茶藝影音廳/雙車庫/設備間 · 1F 挑空客廳 + 中西雙廚 + 新中式庭院 · 2F 主人套房 + 雙次臥 + 觀景廊（人民幣工廠直採）",
    "B1 茶室シアター＋2台車庫・1F 吹き抜けリビング＋中西キッチン＋中庭・2F 主寝室＋2寝室",
  ),
  tags: ["CN", "中国大陆", "中国内地", "联排", "聯排", "别墅", "別墅", "新中式", "院墅", "庭院", "人民币直采", "townhouse", "villa", "255", "B1", "挑空"],
  originX: 4.0,
  originZ: 5.6,
  roof: { style: "gable", ridgeHeightM: 1.8, overhangM: 0.45, material: "tile_slate" },
  rawLevels: [
    {
      id: "lvl--1",
      levelIndex: -1,
      label: tr("B1 · Tea Cinema, Garage & Utility", "B1 · 地下车库、茶艺影音与防潮设备间", "B1 · 地庫車庫、茶藝影音與設備間", "B1・地下ガレージ・茶室シアター"),
      elevationM: -3.0,
      ceilingHeightM: 2.75,
      slabThicknessM: 0.25,
      rooms: [
        { id: "b1-garage", kind: "garage", name: tr("B1 Two-Car Garage", "地下双车库", "地庫雙車庫", "地下2台ガレージ"), rect: [0, 0, 4.4, 5.2] },
        { id: "b1-stair", kind: "stairwell", name: tr("B1 Stairwell", "地下楼梯间", "地庫樓梯間", "B1 階段室"), rect: [4.4, 0, 8.0, 3.4] },
        { id: "b1-laundry", kind: "laundry", name: tr("B1 Dehumidifier & Utility Room", "防潮设备与家政间", "防潮設備與家政間", "B1 除湿設備・ランドリー"), rect: [4.4, 3.4, 8.0, 5.2] },
        { id: "b1-media", kind: "basement", name: tr("B1 Tea Lounge & Home Cinema", "下沉影音茶艺会客厅", "下沉影音茶藝會客廳", "B1 茶室・ホームシアター"), rect: [0, 5.2, 4.8, 11.2] },
        { id: "b1-bath", kind: "bathroom", name: tr("B1 Guest Bath & Pump Shaft", "地下客卫 / 污水提升井", "地庫客廁 / 污水提升井", "B1 トイレ・排水ポンプ室"), rect: [4.8, 5.2, 8.0, 8.2] },
        { id: "b1-storage", kind: "other", name: tr("B1 Tea Cellar & Storage", "地下藏茶酒柜与储藏间", "地庫藏茶酒櫃與儲藏間", "B1 茶酒セラー・収納"), rect: [4.8, 8.2, 8.0, 11.2] },
      ],
      doors: [
        [4.4, 2.0], // garage -> stairwell
        [4.4, 4.3], // garage -> utility
        [6.2, 3.4], // stair -> utility
        [3.6, 5.2], // garage -> tea cinema
        [4.8, 6.7], // tea cinema -> b1 bath
        [4.8, 9.6], // tea cinema -> storage
      ],
      stairSpec: {
        id: "stair-cn-b1",
        kind: "l_shaped",
        origin: { x: 5.05, z: 0.25 },
        rotationDeg: 0,
        widthM: 0.95,
        floorToFloorM: 3.0,
        targetRiserMm: 176,
        treadDepthMm: 265,
        slabThicknessM: 0.25,
        landingDepthM: 0.95,
        turnDirection: "right",
        splitRatio: 0.5,
        hasHandrail: true,
        material: "concrete_wood",
      },
    },
    {
      id: "lvl-0",
      levelIndex: 0,
      label: tr("1F · Atrium Living, Kitchen & Courtyard", "1F · 挑空新中式客厅、中西双厨与庭院", "1F · 挑空新中式客廳、中西雙廚與庭院", "1F・吹き抜けリビング・中庭"),
      elevationM: 0,
      ceilingHeightM: 3.2,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f1-living", kind: "living", name: tr("1F Double-Height Neo-Chinese Living", "挑空新中式大客厅", "挑空新中式大客廳", "1F 吹き抜け新中式リビング"), rect: [0, 0, 4.4, 5.2] },
        { id: "f1-stair", kind: "stairwell", name: tr("1F L-Stairwell", "一层 L 形楼梯间", "一層 L 形樓梯間", "1F L字階段室"), rect: [4.4, 0, 8.0, 3.4] },
        { id: "f1-bath", kind: "bathroom", name: tr("1F Powder Room", "一层公卫", "一層公廁", "1F ゲストトイレ"), rect: [4.4, 3.4, 8.0, 5.2] },
        { id: "f1-dining", kind: "dining", name: tr("1F Family Dining Hall", "家庭宴客餐厅", "家庭宴客餐廳", "1F ダイニングホール"), rect: [0, 5.2, 4.8, 8.2] },
        { id: "f1-kitchen", kind: "kitchen", name: tr("1F Chinese & Western Kitchen", "中西双厨（配可闭合移门）", "中西雙廚（配可閉合趟門）", "1F 中西ダブルキッチン"), rect: [4.8, 5.2, 8.0, 8.2] },
        { id: "f1-courtyard", kind: "courtyard", name: tr("1F Neo-Chinese Garden Courtyard", "新中式私家花园庭院", "新中式私家花園庭院", "1F 新中式プライベート中庭"), rect: [0, 8.2, 8.0, 11.2] },
      ],
      doors: [
        [2.2, 0], // main front entrance
        [4.4, 1.8], // living -> stair
        [4.4, 4.3], // living -> powder room
        [2.4, 5.2], // living <-> dining
        [4.8, 6.7], // dining <-> kitchen (closable partition per GB 55009)
        [2.2, 8.2], // dining -> courtyard sliding door 1
        [3.2, 8.2], // dining -> courtyard sliding door 2
      ],
      stairSpec: {
        id: "stair-cn-1f",
        kind: "l_shaped",
        origin: { x: 5.0, z: 0.2 },
        rotationDeg: 0,
        widthM: 0.95,
        floorToFloorM: 3.45,
        targetRiserMm: 180,
        treadDepthMm: 260,
        slabThicknessM: 0.25,
        landingDepthM: 0.95,
        turnDirection: "right",
        splitRatio: 0.47,
        hasHandrail: true,
        material: "oak_steel",
      },
    },
    {
      id: "lvl-1",
      levelIndex: 1,
      label: tr("2F · Master Suite, 2BR & Atrium Gallery", "2F · 主卧大套房、双次卧与挑空廊", "2F · 主人套房、雙次臥與挑空廊", "2F・主寝室スイート・2寝室"),
      elevationM: 3.45,
      ceilingHeightM: 3.0,
      slabThicknessM: 0.25,
      rooms: [
        { id: "f2-void", kind: "void", name: tr("2F Double-Height Atrium Void", "挑空中庭洞口", "挑空中庭洞口", "2F 吹き抜け開口"), rect: [0, 0, 3.4, 4.0] },
        { id: "f2-gallery", kind: "other", name: tr("2F Atrium Gallery", "二层挑空观景廊", "二層挑空觀景廊", "2F 吹抜ギャラリー廊下"), rect: [3.4, 0, 4.4, 7.4] },
        { id: "f2-stair", kind: "stairwell", name: tr("2F Stair Arrival", "二层楼梯到达口", "二層樓梯到達口", "2F 階段ホール"), rect: [4.4, 0, 8.0, 3.4] },
        { id: "f2-bath2", kind: "bathroom", name: tr("2F Common Bath", "二层客卫", "二層客廁", "2F 共用浴室"), rect: [4.4, 3.4, 8.0, 5.2] },
        { id: "f2-master-bath", kind: "bathroom", name: tr("2F Master Ensuite", "主卧套卫", "主人套廁", "2F 主寝室専用浴室"), rect: [4.4, 5.2, 8.0, 7.4] },
        { id: "f2-bed2", kind: "bedroom", name: tr("2F Elder / Guest Bedroom", "二层老人房 / 次卧", "二層長輩房 / 次臥", "2F ゲスト・シニア寝室"), rect: [0, 4.0, 3.4, 7.4] },
        { id: "f2-master", kind: "bedroom", name: tr("2F Master Suite", "二层南向主卧大套房", "二層南向主人套房", "2F 南向き主寝室スイート"), rect: [0, 7.4, 4.4, 11.2] },
        { id: "f2-bed3", kind: "bedroom", name: tr("2F Kids / Study Bedroom", "二层儿童房 / 书卧", "二層兒童房 / 書臥", "2F 子供部屋・書斎"), rect: [4.4, 7.4, 8.0, 11.2] },
      ],
      doors: [
        [4.4, 1.8], // stair -> gallery
        [4.4, 4.3], // gallery -> common bath
        [4.4, 6.3], // gallery -> master ensuite
        [3.4, 5.7], // gallery -> bed2
        [3.9, 7.4], // gallery -> master
        [5.4, 7.4], // master-bath/corridor -> bed3
      ],
    },
  ],
  rawVoids: [
    {
      id: "void-cn-atrium",
      label: "Double-Height Neo-Chinese Living Atrium (1F-2F)",
      kind: "atrium",
      fromLevelIndex: 0,
      toLevelIndex: 1,
      rect: [0, 0, 3.4, 4.0],
    },
    {
      id: "void-cn-stair",
      label: "Courtyard Villa Stairwell (B1-2F)",
      kind: "stairwell",
      fromLevelIndex: -1,
      toLevelIndex: 1,
      rect: [4.4, 0, 8.0, 3.4],
    },
  ],
  rawExterior: [
    { id: "ext-cn-lawn", kind: "courtyard_lawn", label: "Neo-Chinese Courtyard Garden", rect: [0, 8.4, 4.4, 11.2], elevationM: 0 },
    { id: "ext-cn-deck", kind: "wood_deck", label: "Teak Tea Veranda Deck", rect: [4.4, 8.4, 6.2, 11.2], elevationM: 0.06 },
    { id: "ext-cn-pool", kind: "plunge_pool", label: "Courtyard Koi & Water Feature", rect: [6.2, 8.6, 7.8, 11.0], elevationM: -0.05 },
    { id: "ext-cn-fence", kind: "perimeter_fence", label: "Neo-Chinese Courtyard Perimeter Wall", rect: [-0.4, -0.4, 8.4, 11.6], elevationM: 0 },
  ],
});

export const VILLA_TEMPLATES: VillaTemplate[] = [
  JP_IKKODATE,
  SG_GBA_TOWNHOUSE,
  US_SINGLE_FAMILY,
  CN_COURTYARD_VILLA,
];

export function findVillaTemplate(id?: string): VillaTemplate | undefined {
  if (!id) return undefined;
  return VILLA_TEMPLATES.find((t) => t.id === id);
}

/**
 * Build a complete, deterministic, ZERO-CLIPPING initial multi-story villa design:
 * - Returns cloned `levels`, `baseFloorplan`, per-level `placements` (tagged with `levelIndex`),
 *   and per-level `cabinets` (tagged with `levelIndex`), respecting every stairwell footprint & double-height void!
 */
export function buildInitialVillaDesign(templateId: string): {
  template: VillaTemplate;
  floorplan: Floorplan;
  levels: LevelsSettings;
  placements: Placement[];
  cabinets: CabinetSettings;
} | null {
  const tpl = findVillaTemplate(templateId);
  if (!tpl) return null;

  const levels = structuredClone(tpl.levels);
  const baseFloorplan = structuredClone(tpl.baseFloorplan);
  const allPlacements: Placement[] = [];
  const allCabinetItems: CabinetSpec[] = [];
  let seq = 1;
  let cabGroupSeq = 1;

  const isJp = tpl.country === "JP";
  const isUs = tpl.country === "US";

  for (const lvl of levels.levels) {
    const levelIndex = lvl.levelIndex;
    const lvlFp = resolveLevelFloorplan(baseFloorplan, levels, levelIndex);
    const blockedPolygons = getBlockedFloorPolygonsForLevel(levels, levelIndex);
    const lvlPlacements: Placement[] = [];

    const place = (itemId: string, roomId: string, nearUid?: string, facingUid?: string): Placement | null => {
      const p = autoPlace(lvlFp, lvlPlacements, `v-${levelIndex}-${seq++}`, itemId, roomId, nearUid, facingUid, {
        levelIndex,
        levels,
        blockedPolygons,
        checkDoorSwing: true,
      });
      if (p) lvlPlacements.push(p);
      return p;
    };

    for (const room of lvlFp.rooms) {
      if (room.kind === "void" || room.kind === "stairwell" || room.kind === "garage" || room.kind === "courtyard" || room.kind === "terrace" || room.kind === "balcony" || room.kind === "bathroom" || room.kind === "laundry") {
        continue;
      }

      if (room.kind === "living") {
        const sofaId = isJp ? "SOF-JP-3" : isUs ? "SOF-ND-3" : "SOF-JP-3";
        const sofa = place(sofaId, room.id);
        if (sofa) {
          place("TBL-COF-OAK", room.id, sofa.uid);
          place(isJp ? "LMP-FLR-WASHI" : "LMP-FLR-ARC", room.id, sofa.uid);
        }
      } else if (room.kind === "dining") {
        const tableId = room.area >= 12 ? "TBL-DIN-4" : "TBL-DIN-PINE";
        const tbl = place(tableId, room.id);
        if (tbl) {
          const chairCount = room.area >= 12 ? 4 : 2;
          for (let i = 0; i < chairCount; i++) {
            place("CHR-DIN-WD", room.id, tbl.uid);
          }
        }
      } else if (room.kind === "bedroom") {
        const bedId = room.area >= 14 ? "BED-Q-OAK" : room.area >= 11 ? "BED-Q-PINE" : "BED-S-90";
        const bed = place(bedId, room.id);
        if (bed) {
          place("NS-OAK", room.id, bed.uid);
        }
      } else if (room.kind === "washitsu") {
        const lowTbl = place("TBL-LOW-FOLD", room.id);
        if (lowTbl) {
          place("CUS-FLR", room.id, lowTbl.uid);
          place("CUS-FLR", room.id, lowTbl.uid);
        }
      } else if (room.kind === "study") {
        const desk = place(isUs ? "DSK-LIFT" : "DSK-OAK-12", room.id);
        if (desk) {
          place("CHR-OFF", room.id, desk.uid);
        }
        place("SHF-OAK-5", room.id);
      } else if (room.kind === "basement") {
        const sofa = place("SOF-ND-3", room.id);
        if (sofa) {
          place("TBL-COF-OAK", room.id, sofa.uid);
          place("CAB-TV-OAK", room.id, undefined, sofa.uid);
        }
      } else if (room.kind === "genkan") {
        place("SHO-BENCH", room.id);
      }
    }

    // Generate zero-clipping custom cabinets on this level (respecting furniture + stairwell + voids!)
    const lvlCabs = suggestCabinetsForFloorplan(lvlFp, lvl.ceilingHeightM, {
      placements: lvlPlacements,
      levelIndex,
      levels,
      blockedPolygons,
      idPrefix: `vcab-${cabGroupSeq++}`,
    });

    // Only keep positioned cabinets that belong to real rooms on this floor
    for (const c of lvlCabs.items) {
      if (c.roomId && c.worldPos) {
        allCabinetItems.push({ ...c, levelIndex });
      }
    }
    allPlacements.push(...lvlPlacements);
  }

  return {
    template: tpl,
    floorplan: baseFloorplan,
    levels,
    placements: allPlacements,
    cabinets: {
      items: allCabinetItems,
      boardFormatId: "tall_1220x2750",
      kerfMm: 3,
      minOffcutMm: 150,
    },
  };
}
