// 内置典型户型（示意，按常见户型的尺度手绘，不对应任何真实楼盘）。
// 坐标单位米，x 向右、z 向「下」（与 3D 世界坐标一致）。房间用矩形拼成，门用墙上的点表示（每个点开 0.9m 门洞，
// 几个点挨着就是一扇宽推拉门）。
import type { Door, Floorplan, I18n, Pt, Room, WallClue, WallClueReason } from "./types";

type RoomSpec = { id: string; kind: Room["kind"]; name: I18n; rect: [number, number, number, number] };
type WallClueSpec = { a: [number, number]; b: [number, number]; reason: WallClueReason };
type PresetSpec = {
  id: string;
  name: I18n;
  blurb: I18n;
  market: string;
  rooms: RoomSpec[];
  doors: [number, number][];
  wallClues?: WallClueSpec[];
};

const N = {
  living: { en: "Living / Dining", "zh-Hans": "客饭厅", "zh-Hant": "客飯廳", ja: "リビング・ダイニング" },
  ldk: { en: "LDK", "zh-Hans": "客饭厅（LDK）", "zh-Hant": "客飯廳（LDK）", ja: "LDK" },
  kitchen: { en: "Kitchen", "zh-Hans": "厨房", "zh-Hant": "廚房", ja: "キッチン" },
  yard: { en: "Service yard", "zh-Hans": "工作露台", "zh-Hant": "工作露台", ja: "サービスヤード" },
  balcony: { en: "Balcony", "zh-Hans": "露台", "zh-Hant": "露台", ja: "バルコニー" },
  hall: { en: "Hallway", "zh-Hans": "走廊", "zh-Hant": "走廊", ja: "廊下" },
  master: { en: "Master bedroom", "zh-Hans": "主卧", "zh-Hant": "主人房", ja: "主寝室" },
  bed2: { en: "Bedroom 2", "zh-Hans": "卧室二", "zh-Hant": "睡房二", ja: "寝室2" },
  bed3: { en: "Bedroom 3", "zh-Hans": "卧室三", "zh-Hant": "睡房三", ja: "寝室3" },
  bath: { en: "Bathroom", "zh-Hans": "浴室", "zh-Hant": "浴室", ja: "浴室" },
  bath2: { en: "Bathroom 2", "zh-Hans": "浴室二", "zh-Hant": "浴室二", ja: "浴室2" },
  study: { en: "Study", "zh-Hans": "书房", "zh-Hant": "書房", ja: "書斎" },
} satisfies Record<string, I18n>;

const SPECS: PresetSpec[] = [
  {
    id: "sg-hdb-4rm",
    market: "SG",
    name: { en: "Singapore HDB 4-room (~95 m²)", "zh-Hans": "新加坡组屋四房式（约 95㎡）", "zh-Hant": "新加坡組屋四房式（約 95㎡）", ja: "シンガポール HDB 4ルーム（約95㎡）" },
    blurb: { en: "3 bedrooms, 2 baths, service yard", "zh-Hans": "三房两浴、工作露台", "zh-Hant": "三房兩浴、工作露台", ja: "3寝室・2浴室・サービスヤード" },
    rooms: [
      { id: "living", kind: "living", name: N.living, rect: [0, 0, 7, 4.4] },
      { id: "kitchen", kind: "kitchen", name: N.kitchen, rect: [7, 0, 10.4, 3.0] },
      { id: "yard", kind: "balcony", name: N.yard, rect: [10.4, 0, 11.8, 3.0] },
      { id: "hall", kind: "other", name: N.hall, rect: [7, 3.0, 10.4, 4.4] },
      { id: "master", kind: "bedroom", name: N.master, rect: [0, 4.4, 4.2, 8.4] },
      { id: "bed2", kind: "bedroom", name: N.bed2, rect: [4.2, 4.4, 7.4, 8.4] },
      { id: "bath", kind: "bathroom", name: N.bath, rect: [7.4, 4.4, 9.0, 6.4] },
      { id: "bath2", kind: "bathroom", name: N.bath2, rect: [7.4, 6.4, 9.0, 8.4] },
      { id: "bed3", kind: "bedroom", name: N.bed3, rect: [9.0, 4.4, 11.8, 8.4] },
    ],
    doors: [
      [6.2, 0], // 大门
      [7, 1.6], // 客厅 ↔ 厨房
      [10.4, 1.5], // 厨房 ↔ 工作露台
      [7, 3.7], // 客厅 ↔ 走廊
      [3.4, 4.4], // 主人房
      [5.0, 4.4], // 睡房二
      [8.2, 4.4], // 浴室
      [7.4, 7.4], // 睡房二 ↔ 浴室二
      [9.7, 4.4], // 睡房三
    ],
    wallClues: [
      { a: [0, 4.4], b: [4.2, 4.4], reason: "solid_fill" }, // 客厅 ↔ 主卧 钢筋混凝土剪力墙
      { a: [7, 3.0], b: [10.4, 3.0], reason: "shelter" }, // 新加坡 HDB 防空壕核心承重墙
      { a: [9.0, 4.4], b: [9.0, 8.4], reason: "solid_fill" }, // 浴室 ↔ 睡房三 剪力墙
    ],
  },
  {
    id: "sg-hdb-3rm",
    market: "SG",
    name: { en: "Singapore HDB 3-room (~67 m²)", "zh-Hans": "新加坡组屋三房式（约 67㎡）", "zh-Hant": "新加坡組屋三房式（約 67㎡）", ja: "シンガポール HDB 3ルーム（約67㎡）" },
    blurb: { en: "2 bedrooms, 2 baths, service yard", "zh-Hans": "两房两浴、工作露台", "zh-Hant": "兩房兩浴、工作露台", ja: "2寝室・2浴室・サービスヤード" },
    rooms: [
      { id: "living", kind: "living", name: N.living, rect: [0, 0, 6, 4] },
      { id: "kitchen", kind: "kitchen", name: N.kitchen, rect: [6, 0, 8.6, 2.6] },
      { id: "yard", kind: "balcony", name: N.yard, rect: [8.6, 0, 9.8, 2.6] },
      { id: "hall", kind: "other", name: N.hall, rect: [6, 2.6, 8.6, 4] },
      { id: "master", kind: "bedroom", name: N.master, rect: [0, 4, 3.8, 7.6] },
      { id: "bed2", kind: "bedroom", name: N.bed2, rect: [3.8, 4, 6.6, 7.6] },
      { id: "bath", kind: "bathroom", name: N.bath, rect: [6.6, 4, 8.2, 5.8] },
      { id: "bath2", kind: "bathroom", name: N.bath2, rect: [6.6, 5.8, 8.2, 7.6] },
    ],
    doors: [
      [5.2, 0], // 大门
      [6, 1.3], // 客厅 ↔ 厨房
      [8.6, 1.3], // 厨房 ↔ 工作露台
      [6, 3.3], // 客厅 ↔ 走廊
      [3.0, 4], // 主卧
      [4.6, 4], // 卧室二
      [7.4, 4], // 浴室
      [6.6, 6.8], // 卧室二 ↔ 浴室二
    ],
    wallClues: [
      { a: [0, 4], b: [3.8, 4], reason: "solid_fill" }, // 客厅 ↔ 主卧 剪力墙
      { a: [6, 2.6], b: [8.6, 2.6], reason: "shelter" }, // 新加坡 HDB 防空壕结构墙
    ],
  },
  {
    id: "sg-hdb-5rm",
    market: "SG",
    name: { en: "Singapore HDB 5-room (~113 m²)", "zh-Hans": "新加坡组屋五房式（约 113㎡）", "zh-Hant": "新加坡組屋五房式（約 113㎡）", ja: "シンガポール HDB 5ルーム（約113㎡）" },
    blurb: { en: "3 bedrooms + study, 2 baths", "zh-Hans": "三房加书房、两浴", "zh-Hant": "三房加書房、兩浴", ja: "3寝室＋書斎・2浴室" },
    rooms: [
      { id: "study", kind: "other", name: N.study, rect: [-2.8, 0, 0, 3.2] },
      { id: "living", kind: "living", name: N.living, rect: [0, 0, 7.6, 4.6] },
      { id: "kitchen", kind: "kitchen", name: N.kitchen, rect: [7.6, 0, 11, 3.0] },
      { id: "yard", kind: "balcony", name: N.yard, rect: [11, 0, 12.4, 3.0] },
      { id: "hall", kind: "other", name: N.hall, rect: [7.6, 3.0, 11, 4.6] },
      { id: "master", kind: "bedroom", name: N.master, rect: [0, 4.6, 4.4, 8.8] },
      { id: "bed2", kind: "bedroom", name: N.bed2, rect: [4.4, 4.6, 7.6, 8.8] },
      { id: "bath", kind: "bathroom", name: N.bath, rect: [7.6, 4.6, 9.2, 6.6] },
      { id: "bath2", kind: "bathroom", name: N.bath2, rect: [7.6, 6.6, 9.2, 8.8] },
      { id: "bed3", kind: "bedroom", name: N.bed3, rect: [9.2, 4.6, 12.4, 8.8] },
    ],
    doors: [
      [6.6, 0], // 大门
      [7.6, 1.5], // 客厅 ↔ 厨房
      [11, 1.5], // 厨房 ↔ 工作露台
      [7.6, 3.9], // 客厅 ↔ 走廊
      [0, 1.6], // 客厅 ↔ 书房
      [3.6, 4.6], // 主卧
      [5.2, 4.6], // 卧室二
      [8.4, 4.6], // 浴室
      [7.6, 7.7], // 卧室二 ↔ 浴室二
      [10.2, 4.6], // 卧室三
    ],
    wallClues: [
      { a: [0, 4.6], b: [4.4, 4.6], reason: "solid_fill" }, // 客厅 ↔ 主卧 剪力墙
      { a: [7.6, 3.0], b: [11, 3.0], reason: "shelter" }, // 新加坡 HDB 防空壕结构墙
      { a: [9.2, 4.6], b: [9.2, 8.8], reason: "solid_fill" }, // 浴室 ↔ 卧室三 剪力墙
    ],
  },
  {
    id: "sg-condo-2br",
    market: "SG",
    name: { en: "Singapore condo 2-bedroom (~70 m²)", "zh-Hans": "新加坡公寓两房（约 70㎡）", "zh-Hant": "新加坡公寓兩房（約 70㎡）", ja: "シンガポール コンド 2寝室（約70㎡）" },
    blurb: { en: "Open living with balcony sliding doors", "zh-Hans": "开放式客厅、露台推拉门", "zh-Hant": "開放式客廳、露台趟門", ja: "バルコニー付きオープンリビング" },
    rooms: [
      { id: "balcony", kind: "balcony", name: N.balcony, rect: [0, -1.5, 4, 0] },
      { id: "living", kind: "living", name: N.living, rect: [0, 0, 6, 4.2] },
      { id: "kitchen", kind: "kitchen", name: N.kitchen, rect: [6, 0, 8.6, 2.6] },
      { id: "bath", kind: "bathroom", name: N.bath, rect: [6, 2.6, 8.6, 4.2] },
      { id: "master", kind: "bedroom", name: N.master, rect: [0, 4.2, 3.8, 8.0] },
      { id: "bed2", kind: "bedroom", name: N.bed2, rect: [3.8, 4.2, 6.8, 7.2] },
      { id: "bath2", kind: "bathroom", name: N.bath2, rect: [6.8, 4.2, 8.6, 6.2] },
    ],
    doors: [
      [1.2, 0], [2.0, 0], [2.8, 0], // 露台推拉门（约 2.5m 宽）
      [0, 3.5], // 大门
      [6, 1.3], // 厨房
      [6, 3.4], // 浴室
      [3.0, 4.2], // 主人房
      [4.6, 4.2], // 睡房二
      [6.8, 5.2], // 睡房二 ↔ 浴室二
    ],
    wallClues: [
      { a: [0, 4.2], b: [3.8, 4.2], reason: "solid_fill" }, // 客厅 ↔ 主卧 结构剪力墙
      { a: [6, 2.6], b: [6, 4.2], reason: "solid_fill" }, // 客厅 ↔ 浴室 结构核心墙
    ],
  },
  {
    id: "jp-2ldk",
    market: "JP",
    name: { en: "Tokyo 2LDK (~55 m²)", "zh-Hans": "东京 2LDK（约 55㎡）", "zh-Hant": "東京 2LDK（約 55㎡）", ja: "東京 2LDK（約55㎡）" },
    blurb: { en: "Compact LDK, two 6-tatami bedrooms", "zh-Hans": "紧凑型 LDK、两间六叠卧室", "zh-Hant": "緊湊型 LDK、兩間六疊睡房", ja: "コンパクトLDK・6畳×2" },
    rooms: [
      { id: "balcony", kind: "balcony", name: N.balcony, rect: [0, -1.2, 5.5, 0] },
      { id: "living", kind: "living", name: N.ldk, rect: [0, 0, 5.5, 4.5] },
      { id: "kitchen", kind: "kitchen", name: N.kitchen, rect: [5.5, 0, 7.5, 2.4] },
      { id: "bath", kind: "bathroom", name: N.bath, rect: [5.5, 2.4, 7.5, 4.5] },
      { id: "master", kind: "bedroom", name: N.master, rect: [0, 4.5, 3.4, 7.5] },
      { id: "bed2", kind: "bedroom", name: N.bed2, rect: [3.4, 4.5, 6.4, 7.5] },
    ],
    doors: [
      [1.5, 0], [2.3, 0], // 阳台推拉门
      [7.5, 1.2], // 玄关（从厨房一侧进门）
      [5.5, 1.2], // LDK ↔ 厨房
      [5.5, 3.6], // 浴室
      [2.6, 4.5], // 主卧
      [4.2, 4.5], // 次卧
    ],
    wallClues: [
      { a: [0, 4.5], b: [3.4, 4.5], reason: "solid_fill" }, // LDK ↔ 主寝室 耐力壁
      { a: [5.5, 2.4], b: [5.5, 4.5], reason: "solid_fill" }, // LDK ↔ 浴室 構造壁
    ],
  },
  {
    id: "cn-89-3br",
    market: "CN",
    name: { en: "Mainland China 89 m² 3BR Classic", "zh-Hans": "中国大陆 89㎡ 经典刚需三房", "zh-Hant": "中國內地 89㎡ 經典剛需三房", ja: "中国本土 89㎡ 定番3LDK" },
    blurb: { en: "3 bedrooms, 1 bath, north-south ventilation & south balcony", "zh-Hans": "三房一卫、南北通透、南向观景阳台", "zh-Hant": "三房一廁、南北通透、南向露台", ja: "3寝室・1浴室・南北通風" },
    rooms: [
      { id: "balcony", kind: "balcony", name: N.balcony, rect: [0, -1.5, 3.8, 0] },
      { id: "living", kind: "living", name: N.living, rect: [0, 0, 3.8, 6.8] },
      { id: "kitchen", kind: "kitchen", name: N.kitchen, rect: [0, 6.8, 3.8, 9.0] },
      { id: "master", kind: "bedroom", name: N.master, rect: [3.8, 0, 7.2, 4.0] },
      { id: "bath", kind: "bathroom", name: N.bath, rect: [3.8, 4.0, 5.8, 6.4] },
      { id: "bed2", kind: "bedroom", name: N.bed2, rect: [5.8, 4.0, 9.2, 7.2] },
      { id: "bed3", kind: "bedroom", name: N.bed3, rect: [3.8, 6.4, 7.0, 9.2] },
    ],
    doors: [
      [1.2, 0], [2.4, 0],
      [1.9, 6.8],
      [3.8, 3.2],
      [3.8, 5.0],
      [5.8, 5.4],
      [3.8, 7.8],
    ],
    wallClues: [
      { a: [3.8, 0], b: [3.8, 4.0], reason: "solid_fill" }, // 客餐厅 ↔ 主卧 钢筋混凝土剪力墙
      { a: [0, 0], b: [3.8, 0], reason: "counterweight" }, // 南向阳台配重墙（严禁拆除）
      { a: [3.8, 4.0], b: [5.8, 4.0], reason: "solid_fill" }, // 主卧 ↔ 浴室 结构剪力墙
    ],
  },
  {
    id: "cn-143-4br",
    market: "CN",
    name: { en: "Mainland China 143 m² 4BR Wide-Hall", "zh-Hans": "中国大陆 143㎡ 四房大横厅", "zh-Hant": "中國內地 143㎡ 四房大橫廳", ja: "中国本土 143㎡ ワイドLDK 4LDK" },
    blurb: { en: "4 bedrooms, 2 baths, 7.2m wide-span living room & balcony", "zh-Hans": "四房两卫、7.2 米大横厅与长阳台", "zh-Hant": "四房兩廁、7.2 米大橫廳與長露台", ja: "4寝室・2浴室・7.2m横長リビング" },
    rooms: [
      { id: "balcony", kind: "balcony", name: N.balcony, rect: [0, -1.8, 7.2, 0] },
      { id: "living", kind: "living", name: N.living, rect: [0, 0, 7.2, 5.4] },
      { id: "kitchen", kind: "kitchen", name: N.kitchen, rect: [7.2, 0, 10.6, 3.4] },
      { id: "hall", kind: "other", name: N.hall, rect: [7.2, 3.4, 10.6, 5.4] },
      { id: "master", kind: "bedroom", name: N.master, rect: [0, 5.4, 4.4, 9.6] },
      { id: "bath", kind: "bathroom", name: N.bath, rect: [4.4, 5.4, 6.6, 7.6] },
      { id: "bed2", kind: "bedroom", name: N.bed2, rect: [6.6, 5.4, 10.6, 9.6] },
      { id: "bed3", kind: "bedroom", name: N.bed3, rect: [-3.8, 0, 0, 3.8] },
      { id: "study", kind: "bedroom", name: N.study, rect: [-3.8, 3.8, 0, 7.4] },
      { id: "bath2", kind: "bathroom", name: N.bath2, rect: [4.4, 7.6, 6.6, 9.6] },
    ],
    doors: [
      [1.8, 0], [3.4, 0], [5.0, 0],
      [7.2, 1.8],
      [7.2, 4.4],
      [9.2, 5.4],
      [3.4, 5.4],
      [4.4, 6.4],
      [7.4, 5.4],
      [0, 2.2],
      [0, 4.8],
      [5.4, 7.6],
    ],
    wallClues: [
      { a: [0, 5.4], b: [4.4, 5.4], reason: "solid_fill" }, // 大横厅 ↔ 主卧 承重剪力墙
      { a: [0, 0], b: [7.2, 0], reason: "counterweight" }, // 观景长阳台配重墙
      { a: [0, 0], b: [0, 3.8], reason: "solid_fill" }, // 大横厅 ↔ 卧室三 结构剪力墙
    ],
  },
];

const rect = ([x0, z0, x1, z1]: RoomSpec["rect"]): Pt[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

/** 在每条边上补上落在边内部的其他房间顶点（T 形接头），这样相邻房间的共用墙能完全对齐去重 */
export function splitTJunctions(rooms: Room[]): Room[] {
  const all = rooms.flatMap((r) => r.polygon);
  return rooms.map((r) => {
    const out: Pt[] = [];
    const poly = r.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      out.push(a);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const mids = all
        .map((p) => ({ p, t: ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (len * len) }))
        .filter(({ p, t }) => t > 1e-6 && t < 1 - 1e-6 && Math.abs((p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x)) / len < 1e-6)
        .sort((u, v) => u.t - v.t);
      for (const { p } of mids) if (!out.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1e-6)) out.push(p);
    }
    return { ...r, polygon: out };
  });
}

export function boundsOf(rooms: Room[]): Floorplan["bounds"] {
  const all = rooms.flatMap((r) => r.polygon);
  return {
    minX: Math.min(...all.map((p) => p.x)),
    maxX: Math.max(...all.map((p) => p.x)),
    minZ: Math.min(...all.map((p) => p.z)),
    maxZ: Math.max(...all.map((p) => p.z)),
  };
}

function build(s: PresetSpec): Floorplan {
  // 整体平移到以户型中心为原点，3D 视角和渲染机位都更好算
  const xs = s.rooms.flatMap((r) => [r.rect[0], r.rect[2]]);
  const zs = s.rooms.flatMap((r) => [r.rect[1], r.rect[3]]);
  const ox = (Math.min(...xs) + Math.max(...xs)) / 2;
  const oz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const sh = (p: Pt): Pt => ({ x: +(p.x - ox).toFixed(3), z: +(p.z - oz).toFixed(3) });
  const rooms: Room[] = splitTJunctions(
    s.rooms.map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      polygon: rect(r.rect).map(sh),
      area: Math.round((r.rect[2] - r.rect[0]) * (r.rect[3] - r.rect[1]) * 10) / 10,
    })),
  );
  const doors: Door[] = s.doors.map(([x, z], i) => ({ id: `d${i}`, ...sh({ x, z }), rad: 0 }));
  const wallClues: WallClue[] = (s.wallClues ?? []).map((c) => ({
    a: sh({ x: c.a[0], z: c.a[1] }),
    b: sh({ x: c.b[0], z: c.b[1] }),
    reason: c.reason,
  }));
  return {
    id: s.id,
    name: s.name,
    blurb: s.blurb,
    market: s.market,
    source: "Sample floor plan (hand-drawn, typical layout)",
    rooms,
    doors,
    bounds: boundsOf(rooms),
    ...(wallClues.length ? { wallClues } : {}),
  };
}

export const PRESETS: Floorplan[] = SPECS.map(build);
