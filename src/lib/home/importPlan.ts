import { pointInPolygon } from "./layout";
import { boundsOf, splitTJunctions } from "./presets";
import { sanitizeScaleProvenance } from "./takeoff/scale";
import type { ImportedFloorplan, Pt, RecognitionMeta, Room, WallClue } from "./types";

export const ROOM_KINDS = [
  "living",
  "bedroom",
  "kitchen",
  "bathroom",
  "balcony",
  "basement",
  "courtyard",
  "garage",
  "void",
  "stairwell",
  "terrace",
  "laundry",
  "study",
  "dining",
  "genkan",
  "washitsu",
  "other",
] as const;
const labels: Record<Room["kind"], [string, string, string, string]> = {
  living: ["Living room", "客飯廳", "リビング", "客饭厅"],
  bedroom: ["Bedroom", "睡房", "寝室", "卧室"],
  kitchen: ["Kitchen", "廚房", "キッチン", "厨房"],
  bathroom: ["Bathroom", "浴室", "浴室", "浴室"],
  balcony: ["Balcony", "露台", "バルコニー", "阳台"],
  basement: ["Basement", "地庫", "地下室", "地下室"],
  courtyard: ["Courtyard", "庭院", "中庭・庭", "庭院"],
  garage: ["Garage", "車庫", "ガレージ", "车库"],
  void: ["Double-Height Void", "挑空中庭", "吹き抜け", "挑空"],
  stairwell: ["Stairwell", "樓梯間", "階段室", "楼梯间"],
  terrace: ["Terrace", "屋頂露台", "ルーフテラス", "露台"],
  laundry: ["Laundry / Utility", "家政洗衣房", "ランドリー・家事室", "洗衣房"],
  study: ["Study", "書房", "書斎", "书房"],
  dining: ["Dining room", "餐廳", "ダイニング", "餐厅"],
  genkan: ["Genkan Entry", "玄關落塵區", "玄関土間", "玄关"],
  washitsu: ["Washitsu (Tatami)", "和室榻榻米", "和室（畳）", "和室"],
  other: ["Room", "房間", "部屋", "房间"],
};

export function roomKind(label: string): Room["kind"] {
  const norm = label.replaceAll("_", " ");
  if (/genkan|玄关|玄關|玄関|门厅|門廳|入户/i.test(norm)) return "genkan";
  if (/washitsu|tatami|和室|榻榻米|畳/i.test(norm)) return "washitsu";
  if (/stair|楼梯|樓梯|階段/i.test(norm)) return "stairwell";
  if (/void|atrium|挑空|中庭|吹抜|吹き抜け/i.test(norm)) return "void";
  if (/garage|carport|车库|車庫|ガレージ|駐車/i.test(norm)) return "garage";
  if (/basement|cellar|地下|地庫|地窖/i.test(norm)) return "basement";
  if (/courtyard|garden|yard|庭院|花园|花園|中庭|庭/i.test(norm)) return "courtyard";
  if (/terrace|rooftop|屋顶露台|屋頂露台|テラス/i.test(norm)) return "terrace";
  if (/laundry|utility|洗衣|家政|脱衣|ランドリー/i.test(norm)) return "laundry";
  if (/study|office|书房|書房|書斎|多功能/i.test(norm)) return "study";
  if (/living|客餐厅|客餐廳|客厅|客廳|起居|横厅|竖厅|リビング/i.test(norm)) return "living";
  if (/dining|餐厅|餐廳|饭厅|飯廳|ダイニング/i.test(norm)) return "dining";
  if (/kitchen|厨房|廚房|キッチン/i.test(norm)) return "kitchen";
  if (/bath|toilet|\bwc\b|卫生间|衛生間|主卫|客卫|公卫|明卫|暗卫|浴室|洗手間|厕所/i.test(norm)) return "bathroom";
  if (/bed|卧室|臥室|主卧|次卧|儿童房|兒童房|老人房|客房|睡房|寝室/i.test(norm)) return "bedroom";
  if (/balcony|阳台|陽台|露台|バルコニー/i.test(norm)) return "balcony";
  return "other";
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid floor-plan data.");
  return value as Record<string, unknown>;
}

export function metricPoint(value: unknown): Pt {
  const { x, z } = object(value);
  if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z) || Math.max(Math.abs(x), Math.abs(z)) > 90)
    throw new Error("Invalid floor-plan coordinates.");
  return { x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000 };
}

export function polygonArea(points: Pt[]): number {
  return Math.abs(points.reduce((area, a, i) => {
    const b = points[(i + 1) % points.length];
    return area + a.x * b.z - a.z * b.x;
  }, 0)) / 2;
}

const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

export function distanceToEdge(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

function intersects(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const orient = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) return true;
  return distanceToEdge(a, c, d) < 0.0005 || distanceToEdge(b, c, d) < 0.0005 ||
    distanceToEdge(c, a, b) < 0.0005 || distanceToEdge(d, a, b) < 0.0005;
}

function sanitizeRecognitionMeta(value: unknown): RecognitionMeta | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const engine = raw.engine;
  if (engine !== "vision_ai" && engine !== "cv_enhanced" && engine !== "cad" && engine !== "manual") return undefined;
  const confidence = raw.confidence === "high" || raw.confidence === "medium" || raw.confidence === "low" ? raw.confidence : "medium";
  const meta: RecognitionMeta = { engine, confidence };
  if (raw.sourceCrop && typeof raw.sourceCrop === "object" && !Array.isArray(raw.sourceCrop)) {
    const c = raw.sourceCrop as Record<string, unknown>;
    const x = Number(c.x), y = Number(c.y), w = Number(c.w), h = Number(c.h);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h) && w > 0.05 && h > 0.05 && x >= -0.05 && y >= -0.05 && w <= 1.1 && h <= 1.1) {
      meta.sourceCrop = {
        x: Math.max(0, Math.min(0.95, Math.round(x * 10000) / 10000)),
        y: Math.max(0, Math.min(0.95, Math.round(y * 10000) / 10000)),
        w: Math.max(0.05, Math.min(1, Math.round(w * 10000) / 10000)),
        h: Math.max(0.05, Math.min(1, Math.round(h * 10000) / 10000)),
      };
    }
  }
  if (typeof raw.detectedAreaM2 === "number" && Number.isFinite(raw.detectedAreaM2) && raw.detectedAreaM2 >= 10 && raw.detectedAreaM2 <= 1500) {
    meta.detectedAreaM2 = Math.round(raw.detectedAreaM2 * 10) / 10;
  }
  if (typeof raw.note === "string" && raw.note.trim()) {
    meta.note = raw.note.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 200);
  }
  if (typeof raw.model === "string" && raw.model.trim()) {
    meta.model = raw.model.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 80);
  }
  return meta;
}

export function validateImportedPlan(input: unknown): ImportedFloorplan {
  const raw = object(input);
  const rawFormat = typeof raw.format === "string" ? raw.format.trim().toLowerCase() : "";
  const format = rawFormat === "jpeg" || rawFormat === "jfif" ? "jpg" : rawFormat;
  if (format !== "png" && format !== "jpg" && format !== "webp" && format !== "dxf" && format !== "dwg" && format !== "pdf") {
    throw new Error("Unknown floor-plan format.");
  }
  if (!Array.isArray(raw.rooms) || !raw.rooms.length || raw.rooms.length > 36) throw new Error("No usable room outlines (maximum 36 rooms).");
  const rooms = raw.rooms.map((value, i): Room => {
    const room = object(value);
    if (!Array.isArray(room.polygon) || room.polygon.length < 3 || room.polygon.length > 100) throw new Error("Invalid room outline.");
    const polygon = room.polygon.map(metricPoint);
    if (distance(polygon[0], polygon[polygon.length - 1]) < 0.001) polygon.pop();
    const area = polygonArea(polygon);
    if (polygon.length < 3 || area < 0.4 || area > 1000) throw new Error("Room area is outside the supported scale.");
    polygon.forEach((a, j) => {
      const b = polygon[(j + 1) % polygon.length];
      if (distance(a, b) < 0.005) throw new Error("A room has a degenerate edge.");
      for (let k = j + 2; k < polygon.length; k++) {
        if (j === 0 && k === polygon.length - 1) continue;
        if (intersects(a, b, polygon[k], polygon[(k + 1) % polygon.length])) throw new Error("A room outline intersects itself.");
      }
    });
    const kind = ROOM_KINDS.find((k) => k === room.kind) ?? "other";
    const custom = room.label ?? room.importLabel;
    const names = labels[kind];
    const label = typeof custom === "string" ? custom.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 55) : "";
    return { id: `room-${i + 1}`, kind, area: Math.round(area * 10) / 10, polygon, importLabel: label || undefined,
      name: label ? { en: label, "zh-Hans": label, "zh-Hant": label, ja: label } : { en: `${names[0]} ${i + 1}`, "zh-Hans": `${names[3]} ${i + 1}`, "zh-Hant": `${names[1]} ${i + 1}`, ja: `${names[2]} ${i + 1}` } };
  });
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const a = rooms[i].polygon, b = rooms[j].polygon;
    const signature = (poly: Pt[]) => poly.map((p) => `${p.x},${p.z}`).sort().join("|");
    const inside = (p: Pt, poly: Pt[]) => pointInPolygon(p, poly) && poly.every((q, k) => distanceToEdge(p, q, poly[(k + 1) % poly.length]) > 0.025);
    const samples = (poly: Pt[]) => poly.flatMap((p, k) => {
      const q = poly[(k + 1) % poly.length];
      return [p, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }];
    });
    if (signature(a) === signature(b) || samples(a).some((p) => inside(p, b)) || samples(b).some((p) => inside(p, a)))
      throw new Error("Room outlines overlap. Check the drawing or export separate room outlines.");
  }
  const bounds = boundsOf(rooms);
  if (Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) > 60) throw new Error("The recognized plan is larger than 60 metres. Check the scale.");
  const onPlan = (p: Pt) => p.x >= bounds.minX - 0.6 && p.x <= bounds.maxX + 0.6 && p.z >= bounds.minZ - 0.6 && p.z <= bounds.maxZ + 0.6;
  const doors = (Array.isArray(raw.doors) ? raw.doors : []).slice(0, 72).map(metricPoint)
    .filter((p) => onPlan(p) && rooms.some((r) => r.polygon.some((a, i) => distanceToEdge(p, a, r.polygon[(i + 1) % r.polygon.length]) < 0.25)))
    .map((p, i) => ({ ...p, id: `door-${i + 1}`, rad: 0 }));
  const wallClues: WallClue[] = (Array.isArray(raw.wallClues) ? raw.wallClues : []).slice(0, 140).flatMap((entry) => {
    const { a: start, b: end, reason } = object(entry);
    if (reason !== "label" && reason !== "thick") return [];
    const a = metricPoint(start), b = metricPoint(end);
    return onPlan(a) && onPlan(b) && distance(a, b) >= 0.2 ? [{ a, b, reason }] : [];
  });
  const scaleProvenance = sanitizeScaleProvenance(raw.scaleProvenance);
  const recognition = sanitizeRecognitionMeta(raw.recognition);
  // Bounds and room IDs are always regenerated, including on confirmation.
  return {
    id: "imported", format, rooms: splitTJunctions(rooms), doors, wallClues, bounds,
    ...(scaleProvenance ? { scaleProvenance } : {}),
    ...(recognition ? { recognition } : {}),
    name: { en: "My imported home", "zh-Hans": "我的户型", "zh-Hant": "我嘅戶型", ja: "取り込んだ間取り" },
    blurb: { en: "Imported floor plan", "zh-Hans": "导入户型", "zh-Hant": "匯入戶型", ja: "取り込んだ間取り" },
    source: format.toUpperCase(),
  };
}
