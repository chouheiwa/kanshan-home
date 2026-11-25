// 读取如视公开 Work 数据集里的户型数据（@realsee/open-works，调试用公开数据），转换成 3D 世界坐标。
// 户型坐标单位是毫米、原点在 bounding.origin；换算：x = (X - ox) / 1000，z = -(Y - oy) / 1000。
// 这个换算与如视模型坐标一致（已用房间标签位置核对）。
import fs from "node:fs";
import path from "node:path";
import { PRESETS, boundsOf, splitTJunctions } from "./presets";
import { ESTATE_FLOORPLANS, findEstateFloorplan } from "./estateLibrary"; // Stage 11
import type { Design, Door, Floorplan, I18n, Pt, Room } from "./types";

export const DEMO_WORK = "81gmMq5a7zbF9leWMk";
export const REALSEE_ID = "realsee-" + DEMO_WORK;
export const DEFAULT_FLOORPLAN = "sg-hdb-4rm";

/** 按 id 取户型；未知或缺省（早期设计）回到如视扫描户型 */
export function loadFloorplan(id?: string): Floorplan {
  return PRESETS.find((p) => p.id === id) ?? findEstateFloorplan(id) ?? loadRealsee(); // Stage 11
}

export function designFloorplan(design: Design): Floorplan {
  return design.importedFloorplan ?? loadFloorplan(design.floorplanId);
}

export function listFloorplans(): Floorplan[] {
  return [...PRESETS, ...ESTATE_FLOORPLANS.map((e) => e.floorplan), loadRealsee()]; // Stage 11
}

const ROOM_NAMES: Record<string, { kind: Room["kind"]; name: I18n }> = {
  卧室: { kind: "bedroom", name: { en: "Bedroom", "zh-Hans": "卧室", "zh-Hant": "睡房", ja: "寝室" } },
  客厅: { kind: "living", name: { en: "Living / Dining", "zh-Hans": "客饭厅", "zh-Hant": "客飯廳", ja: "リビング・ダイニング" } },
  厨房: { kind: "kitchen", name: { en: "Kitchen", "zh-Hans": "厨房", "zh-Hant": "廚房", ja: "キッチン" } },
  卫生间: { kind: "bathroom", name: { en: "Bathroom", "zh-Hans": "浴室", "zh-Hant": "浴室", ja: "浴室" } },
  阳台: { kind: "balcony", name: { en: "Balcony", "zh-Hans": "露台", "zh-Hant": "露台", ja: "バルコニー" } },
};

type RawPt = { x: number; y: number };
type Raw = {
  computed_data: {
    bounding: { origin: RawPt };
    doors: { id: string; position: { x: number; z: number }; rad: number }[];
    floor_datas: { rooms: { id: string; name: string; path: RawPt[]; size: number }[] }[];
  };
};

let cache: Floorplan | null = null;

function loadRealsee(): Floorplan {
  if (cache) return cache;
  const file = path.join(process.cwd(), "node_modules/@realsee/open-works/virtual", DEMO_WORK, "floorplanServerData.json");
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Raw;
  const o = raw.computed_data.bounding.origin;
  const toW = (p: RawPt): Pt => ({ x: round((p.x - o.x) / 1000), z: round(-(p.y - o.y) / 1000) });

  const rooms0: Room[] = raw.computed_data.floor_datas[0].rooms.map((r) => {
    const meta = ROOM_NAMES[r.name] ?? { kind: "other" as const, name: { en: r.name, "zh-Hans": r.name, "zh-Hant": r.name, ja: r.name } };
    return { id: r.id, kind: meta.kind, name: meta.name, polygon: dedupe(r.path.map(toW)), area: round(r.size / 1e6, 1) };
  });
  // 同一扇门在两侧房间各记一次，按位置去重
  const doors: Door[] = [];
  for (const d of raw.computed_data.doors) {
    const p = { x: round(d.position.x), z: round(d.position.z) };
    if (!doors.some((e) => Math.hypot(e.x - p.x, e.z - p.z) < 0.05)) doors.push({ id: d.id, ...p, rad: d.rad });
  }
  const rooms = splitTJunctions(rooms0);
  cache = {
    id: REALSEE_ID,
    name: { en: "Realsee 3D-scanned flat (~51 m²)", "zh-Hans": "如视实景扫描户型（约 51㎡）", "zh-Hant": "如視實景掃描戶型（約 51㎡）", ja: "Realsee 実測スキャン住戸（約51㎡）" },
    blurb: { en: "Real scan data · 1 bedroom", "zh-Hans": "真实扫描数据・一房", "zh-Hant": "真實掃描數據・一房", ja: "実測データ・1寝室" },
    source: "Realsee open-works (debug dataset) · " + DEMO_WORK,
    rooms,
    doors,
    bounds: boundsOf(rooms),
  };
  return cache;
}

function round(n: number, d = 3) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

function dedupe(pts: Pt[]): Pt[] {
  return pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length];
    return Math.hypot(p.x - q.x, p.z - q.z) > 0.01;
  });
}
