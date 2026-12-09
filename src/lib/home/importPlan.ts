import { pointInPolygon } from "./layout";
import { boundsOf, splitTJunctions } from "./presets";
import { sanitizeScaleProvenance } from "./takeoff/scale";
import type {
  ExcludedOutdoorZone,
  FloorplanQualityIssue,
  FloorplanQualityIssueCode,
  FloorplanSourceImageAsset,
  FloorplanZone,
  I18n,
  ImportedFloorplan,
  Pt,
  RecognitionConfidence,
  RecognitionMeta,
  Room,
  WallClue,
} from "./types";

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

export const OUTDOOR_LABEL_RE =
  /(?:下沉)?庭院|私家花园|私家花園|花园|花園|院子|前院|后院|後院|草坪|室外露台|屋[顶頂]露台|大露台|外廊|架空[层層]|露天|[绿綠]化|公共走道|公[摊攤]|[电電]梯[厅廳]|[楼樓]梯[间間]外部|\bcourtyard\b|\bgarden\b|\byard\b|\bpatio\b|\blawn\b|\boutdoor\b|\bterrace\b|\brooftop\b|ルーフテラス|テラス/i;
const INDOOR_BALCONY_RE = /阳台|陽台|\bbalcony\b|バルコニー/i;

export function classifyRoomZone(input: {
  kind?: Room["kind"] | string;
  label?: string;
  zone?: string;
}): FloorplanZone {
  const label = (input.label ?? "").replaceAll("_", " ").trim();
  const kind = typeof input.kind === "string" ? input.kind.trim().toLowerCase() : "";
  const zone = typeof input.zone === "string" ? input.zone.trim().toLowerCase() : "";

  // 1. Explicit outdoor keywords in label always classify as outdoor
  if (label && OUTDOOR_LABEL_RE.test(label)) return "outdoor";

  // 2. Explicit outdoor kinds (courtyard / terrace) are always outdoor
  if (kind === "courtyard" || kind === "terrace") return "outdoor";

  // 3. Attached residential balconies (开敞阳台 / 景观阳台 / 生活阳台) stay indoor by default
  if (kind === "balcony" || (label && INDOOR_BALCONY_RE.test(label))) return "indoor";

  // 4. Honor explicit VLM outdoor tag for other exterior / public spaces
  if (zone === "outdoor") return "outdoor";

  return "indoor";
}

export function isOutdoorRoom(input: {
  kind?: Room["kind"] | string;
  label?: string;
  zone?: string;
}): boolean {
  return classifyRoomZone(input) === "outdoor";
}

export function defaultRoomName(kind: Room["kind"], index1Based: number): Room["name"] {
  const names = labels[kind];
  return {
    en: `${names[0]} ${index1Based}`,
    "zh-Hans": `${names[3]} ${index1Based}`,
    "zh-Hant": `${names[1]} ${index1Based}`,
    ja: `${names[2]} ${index1Based}`,
  };
}

export function buildRoomLabelName(kind: Room["kind"], label: string, index1Based: number): Room["name"] {
  const cleaned = label.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 55);
  return cleaned
    ? { en: cleaned, "zh-Hans": cleaned, "zh-Hant": cleaned, ja: cleaned }
    : defaultRoomName(kind, index1Based);
}

export function roomKind(label: string): Room["kind"] {
  const norm = label.replaceAll("_", " ");
  if (/genkan|玄关|玄關|玄関|门厅|門廳|入户/i.test(norm)) return "genkan";
  if (/washitsu|tatami|和室|榻榻米|畳/i.test(norm)) return "washitsu";
  if (/stair|楼梯|樓梯|階段/i.test(norm)) return "stairwell";
  if (/void|atrium|挑空|中庭|吹抜|吹き抜け/i.test(norm)) return "void";
  if (/garage|carport|车库|車庫|ガレージ|駐車/i.test(norm)) return "garage";
  if (/basement|cellar|地下|地庫|地窖/i.test(norm)) return "basement";
  if (/courtyard|garden|yard|patio|lawn|庭院|花园|花園|院子|前院|后院|後院|草坪|绿化|綠化|中庭|庭/i.test(norm)) return "courtyard";
  if (/terrace|rooftop|室外露台|屋顶露台|屋頂露台|大露台|露天|外廊|テラス/i.test(norm)) return "terrace";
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

const VALID_ISSUE_CODES: ReadonlySet<string> = new Set<FloorplanQualityIssueCode>([
  "isolated_room",
  "disconnected_components",
  "orphan_wall_clues",
  "duplicate_kitchen",
  "oversized_bathroom",
  "low_bbox_fill",
  "cv_bounds_mismatch",
  "cv_fallback_used",
]);

const DUAL_KITCHEN_RE = /中厨|西厨|中西厨|开放厨房|湿厨|干厨|中式厨房|西式厨房|wet\s*kitchen|dry\s*kitchen|chinese\s*kitchen|western\s*kitchen/i;

export type FloorplanQualityReport = {
  confidence: RecognitionConfidence;
  connectedComponents: number;
  isolatedRoomIds: string[];
  orphanWallCluesCount: number;
  bboxFillRatio: number;
  issues: FloorplanQualityIssue[];
};

function roomsShareWall(a: Pt[], b: Pt[], gapTolM: number, minOverlapM: number): boolean {
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i];
    const a2 = a[(i + 1) % a.length];
    const dx1 = a2.x - a1.x;
    const dz1 = a2.z - a1.z;
    const len1 = Math.hypot(dx1, dz1);
    if (len1 < 0.1) continue;
    const ux1 = dx1 / len1;
    const uz1 = dz1 / len1;

    for (let j = 0; j < b.length; j++) {
      const b1 = b[j];
      const b2 = b[(j + 1) % b.length];
      const dx2 = b2.x - b1.x;
      const dz2 = b2.z - b1.z;
      const len2 = Math.hypot(dx2, dz2);
      if (len2 < 0.1) continue;
      const ux2 = dx2 / len2;
      const uz2 = dz2 / len2;

      // Nearly parallel segments (within ~18 degrees)
      const cos = Math.abs(ux1 * ux2 + uz1 * uz2);
      if (cos < 0.95) continue;

      // Perpendicular separation between the two parallel wall lines
      const perp1 = Math.abs((b1.x - a1.x) * -uz1 + (b1.z - a1.z) * ux1);
      const perp2 = Math.abs((b2.x - a1.x) * -uz1 + (b2.z - a1.z) * ux1);
      if (Math.max(perp1, perp2) > gapTolM) continue;

      // Longitudinal overlap along segment a's axis
      const t1 = (b1.x - a1.x) * ux1 + (b1.z - a1.z) * uz1;
      const t2 = (b2.x - a1.x) * ux1 + (b2.z - a1.z) * uz1;
      const lo = Math.max(0, Math.min(t1, t2));
      const hi = Math.min(len1, Math.max(t1, t2));
      const overlap = hi - lo;
      const req = Math.min(minOverlapM, Math.min(len1, len2) * 0.5);
      if (overlap >= req) return true;
    }
  }
  return false;
}

/**
 * Deterministic topology & semantic quality evaluator for recognized/edited floorplans.
 * Checks shared-wall room graph connectivity, orphan load-bearing clues, bbox fill ratio,
 * duplicate single-instance rooms (e.g. two kitchens), oversized wet rooms, and CV alignment.
 */
export function evaluateFloorplanQuality(
  rooms: Array<{ id: string; kind: Room["kind"]; area: number; polygon: Pt[]; name?: I18n; importLabel?: string }>,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  opts?: {
    adjacencyGapTolM?: number;
    minSharedEdgeM?: number;
    orphanWallCluesCount?: number;
    cvBoundsMismatchRatio?: number;
    usedRelaxedCv?: boolean;
    cvFallbackUsed?: boolean;
  },
): FloorplanQualityReport {
  const n = rooms.length;
  const gapTol = opts?.adjacencyGapTolM ?? 0.08;
  const minOverlap = opts?.minSharedEdgeM ?? 0.35;
  const orphanWallCluesCount = Math.max(0, Math.round(opts?.orphanWallCluesCount ?? 0));

  const spanW = Math.max(0.5, bounds.maxX - bounds.minX);
  const spanH = Math.max(0.5, bounds.maxZ - bounds.minZ);
  const totalRoomArea = rooms.reduce((s, r) => s + Math.max(0, r.area), 0);
  const bboxFillRatio = Math.round(Math.min(1, totalRoomArea / (spanW * spanH)) * 1000) / 1000;

  // Build undirected shared-wall adjacency graph
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (roomsShareWall(rooms[i].polygon, rooms[j].polygon, gapTol, minOverlap)) {
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }

  // Connected components via BFS
  const visited = new Uint8Array(n);
  const components: number[][] = [];
  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    const comp: number[] = [];
    const q = [i];
    visited[i] = 1;
    for (let head = 0; head < q.length; head++) {
      const cur = q[head];
      comp.push(cur);
      for (const nb of adj[cur]) {
        if (!visited[nb]) {
          visited[nb] = 1;
          q.push(nb);
        }
      }
    }
    components.push(comp);
  }

  const connectedComponents = components.length;
  const isolatedRoomIds: string[] = [];
  if (connectedComponents > 1 && n >= 2) {
    // Sort components by total area descending; rooms outside the main component are detached/isolated
    const sortedComps = [...components].sort(
      (c1, c2) =>
        c2.reduce((s, idx) => s + rooms[idx].area, 0) - c1.reduce((s, idx) => s + rooms[idx].area, 0),
    );
    for (let c = 1; c < sortedComps.length; c++) {
      for (const idx of sortedComps[c]) {
        isolatedRoomIds.push(rooms[idx].id);
      }
    }
  }

  const issues: FloorplanQualityIssue[] = [];
  const labelOf = (r: (typeof rooms)[number]) =>
    r.importLabel?.trim() || r.name?.["zh-Hans"] || r.name?.en || r.id;

  // 1. Topology connectivity check (hard error -> confidence = "low")
  if (connectedComponents > 1 && isolatedRoomIds.length > 0) {
    const detachedNamesZh = isolatedRoomIds
      .map((id) => {
        const r = rooms.find((x) => x.id === id);
        return r ? labelOf(r) : id;
      })
      .join("、");
    const detachedNamesEn = isolatedRoomIds
      .map((id) => {
        const r = rooms.find((x) => x.id === id);
        return r ? r.importLabel?.trim() || r.name?.en || r.id : id;
      })
      .join(", ");
    issues.push({
      code: isolatedRoomIds.length === 1 ? "isolated_room" : "disconnected_components",
      severity: "error",
      roomIds: isolatedRoomIds,
      message: {
        en: `Disconnected room(s) detected (${detachedNamesEn}) with no shared wall to the main layout — likely a missed hallway or shifted boundary.`,
        "zh-Hans": `检测到 ${isolatedRoomIds.length} 间悬空脱节房间（${detachedNamesZh}）未与主户型共墙相连，可能遗漏了过渡空间或边界偏移。`,
        "zh-Hant": `偵測到 ${isolatedRoomIds.length} 間懸空脫節房間（${detachedNamesZh}）未與主戶型共牆相連，可能遺漏了過渡空間或邊界偏移。`,
        ja: `主間取りと壁を共有していない孤立した部屋（${detachedNamesZh}）を検出しました。廊下の見落としや境界ズレの可能性があります。`,
      },
    });
  }

  // 2. Orphan structural wall clues check (unmatched solid walls floating in voids)
  if (orphanWallCluesCount >= 1) {
    issues.push({
      code: "orphan_wall_clues",
      severity: orphanWallCluesCount >= 2 ? "error" : "warn",
      message: {
        en: `${orphanWallCluesCount} structural wall segment(s) on the drawing had no matching room boundary — check for missing rooms in empty gaps.`,
        "zh-Hans": `图纸中有 ${orphanWallCluesCount} 段实心墙体未落到任何已识别房间边界上，空缺区域可能漏识了房间。`,
        "zh-Hant": `圖紙中有 ${orphanWallCluesCount} 段實心牆體未落到任何已識別房間邊界上，空缺區域可能漏識了房間。`,
        ja: `図面上の構造壁 ${orphanWallCluesCount} 箇所が部屋の境界と一致しませんでした。空白エリアに部屋の見落としがある可能性があります。`,
      },
    });
  }

  // 3. Semantic sanity: duplicate kitchen (without explicit wet/dry or Chinese/Western labels)
  const indoorRooms = rooms.filter(
    (r) => !isOutdoorRoom({ kind: r.kind, label: r.importLabel ?? r.name?.["zh-Hans"] }),
  );
  const kitchens = indoorRooms.filter((r) => r.kind === "kitchen");
  if (kitchens.length >= 2) {
    const hasExplicitDualLabel = kitchens.some((k) => DUAL_KITCHEN_RE.test(labelOf(k)));
    if (!hasExplicitDualLabel) {
      issues.push({
        code: "duplicate_kitchen",
        severity: "warn",
        roomIds: kitchens.map((k) => k.id),
        message: {
          en: `${kitchens.length} kitchens were recognized (${kitchens.map((k) => `${k.area} m²`).join(", ")}) — check if one should be a bedroom, dining room, or study.`,
          "zh-Hans": `识别出 ${kitchens.length} 间「厨房」（${kitchens.map((k) => `${k.area}㎡`).join("、")}），请核对是否存在功能区误判（如卧室/餐厅误标为厨房）。`,
          "zh-Hant": `識別出 ${kitchens.length} 間「廚房」（${kitchens.map((k) => `${k.area}㎡`).join("、")}），請核對是否存在功能區誤判。`,
          ja: `キッチンが ${kitchens.length} 室認識されました（${kitchens.map((k) => `${k.area}㎡`).join("・")}）。寝室やダイニングの誤判定がないかご確認ください。`,
        },
      });
    }
  }

  // 4. Semantic sanity: abnormally large bathroom (> 10 m² and larger than smallest bedroom or > 16% of total area)
  const bedrooms = indoorRooms.filter((r) => r.kind === "bedroom");
  const minBedroomArea = bedrooms.length ? Math.min(...bedrooms.map((b) => b.area)) : Infinity;
  const oversizedBaths = indoorRooms.filter(
    (r) =>
      r.kind === "bathroom" &&
      r.area > 10 &&
      (r.area >= minBedroomArea || (totalRoomArea > 20 && r.area / totalRoomArea > 0.16)),
  );
  if (oversizedBaths.length > 0 && totalRoomArea < 220) {
    issues.push({
      code: "oversized_bathroom",
      severity: "warn",
      roomIds: oversizedBaths.map((b) => b.id),
      message: {
        en: `Bathroom area looks unusually large (${oversizedBaths.map((b) => `${b.area} m²`).join(", ")}) — verify room boundaries or total area scale.`,
        "zh-Hans": `部分卫生间面积偏大（${oversizedBaths.map((b) => `${labelOf(b)} ${b.area}㎡`).join("、")}），请对照原图核对墙体边界或总面积比例。`,
        "zh-Hant": `部分衛生間面積偏大（${oversizedBaths.map((b) => `${labelOf(b)} ${b.area}㎡`).join("、")}），請對照原圖核對牆體邊界或總面積比例。`,
        ja: `浴室の面積が通常より大きく認識されています（${oversizedBaths.map((b) => `${b.area}㎡`).join("・")}）。境界線や縮尺をご確認ください。`,
      },
    });
  }

  // 5. Large interior void / low bounding-box fill ratio
  if (n >= 3 && bboxFillRatio < 0.65) {
    issues.push({
      code: "low_bbox_fill",
      severity: "warn",
      message: {
        en: `Recognized rooms cover only ${Math.round(bboxFillRatio * 100)}% of the outer footprint — check for missed rooms or large empty gaps.`,
        "zh-Hans": `已识别房间仅占外框面积的 ${Math.round(bboxFillRatio * 100)}%，请核对空缺区域是否漏识房间。`,
        "zh-Hant": `已識別房間僅佔外框面積的 ${Math.round(bboxFillRatio * 100)}%，請核對空缺區域是否漏識房間。`,
        ja: `認識された部屋が外枠面積の ${Math.round(bboxFillRatio * 100)}% のみです。見落としの部屋がないかご確認ください。`,
      },
    });
  }

  // 6. Significant divergence between VLM bounding box and deterministic CV wall backbone
  if (typeof opts?.cvBoundsMismatchRatio === "number" && opts.cvBoundsMismatchRatio > 0.22) {
    issues.push({
      code: "cv_bounds_mismatch",
      severity: "warn",
      message: {
        en: "AI room outline drifted from detected wall strokes on the drawing — toggle the original overlay to verify alignment.",
        "zh-Hans": "AI 识别外框与图纸墙体像素骨架存在一定偏移，建议开启原图叠底核对边界。",
        "zh-Hant": "AI 識別外框與圖紙牆體像素骨架存在一定偏移，建議開啟原圖疊底核對邊界。",
        ja: "AI認識の外枠と図面の壁線にズレがあります。元図面の重ね合わせ表示で位置をご確認ください。",
      },
    });
  }

  // 7. Honest notice when CV-VLM hybrid fallback rescued a broken VLM topology
  if (opts?.cvFallbackUsed) {
    issues.push({
      code: "cv_fallback_used",
      severity: "warn",
      message: {
        en: "Combined local wall-tracing geometry with AI room labels to prevent disconnected rooms — please verify room names.",
        "zh-Hans": "已自动结合本地墙体骨架轮廓与 AI 房间语义标签，避免房间脱节；请核对各房间名称与尺寸。",
        "zh-Hant": "已自動結合本地牆體骨架輪廓與 AI 房間語義標籤，避免房間脫節；請核對各房間名稱與尺寸。",
        ja: "部屋の分離を防ぐため、ローカル壁認識の形状とAIの部屋ラベルを統合しました。部屋名と寸法をご確認ください。",
      },
    });
  }

  const errorCount = issues.filter((it) => it.severity === "error").length;
  const warnCount = issues.filter((it) => it.severity === "warn").length;
  // cv_bounds_mismatch is a soft informational alignment hint (colored brochures often have noisy CV bounds)
  // and must NOT combine with low_bbox_fill on L-shaped apartments to falsely downgrade a connected plan to "low".
  const significantWarnCount = issues.filter(
    (it) => it.severity === "warn" && it.code !== "cv_bounds_mismatch",
  ).length;

  let confidence: RecognitionConfidence;
  if (n <= 1 || connectedComponents > 1 || orphanWallCluesCount >= 2 || errorCount > 0) {
    confidence = "low";
  } else if (significantWarnCount >= 2) {
    confidence = "low";
  } else if (warnCount >= 1 || opts?.usedRelaxedCv) {
    confidence = "medium";
  } else {
    confidence = "high";
  }

  return {
    confidence,
    connectedComponents,
    isolatedRoomIds,
    orphanWallCluesCount,
    bboxFillRatio,
    issues,
  };
}

function sanitizeQualityIssues(raw: unknown): FloorplanQualityIssue[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: FloorplanQualityIssue[] = [];
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    if (typeof o.code !== "string" || !VALID_ISSUE_CODES.has(o.code)) continue;
    const severity = o.severity === "error" ? "error" : "warn";
    const m = o.message && typeof o.message === "object" && !Array.isArray(o.message)
      ? (o.message as Record<string, unknown>)
      : null;
    if (!m) continue;
    const cleanText = (v: unknown) =>
      typeof v === "string" ? v.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 260) : "";
    const zhHans = cleanText(m["zh-Hans"]) || cleanText(m.en);
    const en = cleanText(m.en) || zhHans;
    if (!en) continue;
    const zhHant = cleanText(m["zh-Hant"]) || zhHans;
    const ja = cleanText(m.ja) || en;
    const roomIds = Array.isArray(o.roomIds)
      ? o.roomIds.filter((id): id is string => typeof id === "string" && id.length <= 48).slice(0, 24)
      : undefined;
    out.push({
      code: o.code as FloorplanQualityIssueCode,
      severity,
      message: { en, "zh-Hans": zhHans, "zh-Hant": zhHant, ja },
      ...(roomIds?.length ? { roomIds } : {}),
    });
  }
  return out.length ? out : undefined;
}

function sanitizeSourceImageAsset(raw: unknown): FloorplanSourceImageAsset | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!/^[a-zA-Z0-9_-]{6,48}$/.test(id)) return undefined;
  const mime = o.mime;
  if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") return undefined;
  const width = typeof o.width === "number" && Number.isFinite(o.width) && o.width > 0 && o.width <= 8000 ? Math.round(o.width) : undefined;
  const height = typeof o.height === "number" && Number.isFinite(o.height) && o.height > 0 && o.height <= 8000 ? Math.round(o.height) : undefined;
  return { id, mime, ...(width ? { width } : {}), ...(height ? { height } : {}) };
}

function sanitizeRecognitionMeta(value: unknown): RecognitionMeta | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const engine = raw.engine;
  if (
    engine !== "vision_ai" &&
    engine !== "cv_enhanced" &&
    engine !== "cv_vlm_hybrid" &&
    engine !== "cad" &&
    engine !== "manual"
  ) {
    return undefined;
  }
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
  const issues = sanitizeQualityIssues(raw.issues);
  if (issues) meta.issues = issues;
  if (typeof raw.connectedComponents === "number" && Number.isFinite(raw.connectedComponents) && raw.connectedComponents >= 1 && raw.connectedComponents <= 36) {
    meta.connectedComponents = Math.round(raw.connectedComponents);
  }
  if (Array.isArray(raw.isolatedRoomIds) && raw.isolatedRoomIds.length > 0) {
    const ids = raw.isolatedRoomIds.filter((x): x is string => typeof x === "string" && x.length <= 48).slice(0, 36);
    if (ids.length) meta.isolatedRoomIds = ids;
  }
  if (typeof raw.orphanWallCluesCount === "number" && Number.isFinite(raw.orphanWallCluesCount) && raw.orphanWallCluesCount >= 0 && raw.orphanWallCluesCount <= 200) {
    meta.orphanWallCluesCount = Math.round(raw.orphanWallCluesCount);
  }
  if (typeof raw.bboxFillRatio === "number" && Number.isFinite(raw.bboxFillRatio) && raw.bboxFillRatio >= 0 && raw.bboxFillRatio <= 1) {
    meta.bboxFillRatio = Math.round(raw.bboxFillRatio * 1000) / 1000;
  }
  const sourceImageAsset = sanitizeSourceImageAsset(raw.sourceImageAsset);
  if (sourceImageAsset) meta.sourceImageAsset = sourceImageAsset;
  if (raw.fromUpload === true) meta.fromUpload = true;
  if (Array.isArray(raw.excludedOutdoor) && raw.excludedOutdoor.length > 0) {
    const cleaned: ExcludedOutdoorZone[] = [];
    for (const entry of raw.excludedOutdoor.slice(0, 16)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const e = entry as Record<string, unknown>;
      const rawRoom = e.room && typeof e.room === "object" && !Array.isArray(e.room)
        ? (e.room as Record<string, unknown>)
        : null;
      if (!rawRoom || !Array.isArray(rawRoom.polygon) || rawRoom.polygon.length < 3 || rawRoom.polygon.length > 100) continue;
      let polygon: Pt[];
      try {
        polygon = rawRoom.polygon.map(metricPoint);
      } catch {
        continue;
      }
      if (distance(polygon[0], polygon[polygon.length - 1]) < 0.001) polygon.pop();
      const area = polygonArea(polygon);
      if (polygon.length < 3 || area < 0.4 || area > 1000) continue;
      let badPoly = false;
      for (let j = 0; j < polygon.length && !badPoly; j++) {
        const a = polygon[j], b = polygon[(j + 1) % polygon.length];
        if (distance(a, b) < 0.005) { badPoly = true; break; }
        for (let k = j + 2; k < polygon.length; k++) {
          if (j === 0 && k === polygon.length - 1) continue;
          if (intersects(a, b, polygon[k], polygon[(k + 1) % polygon.length])) { badPoly = true; break; }
        }
      }
      if (badPoly) continue;
      const kind = ROOM_KINDS.find((k) => k === rawRoom.kind) ?? ROOM_KINDS.find((k) => k === e.kind) ?? "courtyard";
      const labelRaw =
        typeof rawRoom.importLabel === "string"
          ? rawRoom.importLabel
          : typeof rawRoom.label === "string"
            ? rawRoom.label
            : typeof e.name === "string"
              ? e.name
              : "";
      const label = labelRaw.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 55);
      const roundedArea = Math.round(area * 10) / 10;
      const idx = cleaned.length + 1;
      const room: Room = {
        id: `outdoor-${idx}`,
        kind,
        area: roundedArea,
        polygon,
        importLabel: label || undefined,
        name: buildRoomLabelName(kind, label, idx),
      };
      cleaned.push({
        name: label || labels[kind][3],
        kind,
        area: roundedArea,
        room,
      });
    }
    if (cleaned.length > 0) meta.excludedOutdoor = cleaned;
  }
  if (Array.isArray(raw.excludedOutdoorDoors) && raw.excludedOutdoorDoors.length > 0) {
    const cleanedDoors: Pt[] = [];
    for (const d of raw.excludedOutdoorDoors.slice(0, 36)) {
      try {
        cleanedDoors.push(metricPoint(d));
      } catch {
        // skip invalid door point
      }
    }
    if (cleanedDoors.length > 0) meta.excludedOutdoorDoors = cleanedDoors;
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
    if (reason !== "solid_fill" && reason !== "label" && reason !== "thick" && reason !== "shelter" && reason !== "counterweight") return [];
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

/**
 * Determine whether an ImportedFloorplan truly originated from a user-uploaded floorplan/CAD
 * (as opposed to a built-in preset floorplan that later underwent a standard wall edit).
 * Used to strictly gate Recognition Correction Mode so built-in presets can NEVER bypass load-bearing locks.
 */
export function isUploadedImportedFloorplan(
  fp: ImportedFloorplan | null | undefined,
): boolean {
  if (!fp) return false;
  if (fp.recognition?.fromUpload === true) return true;
  if (fp.recognition?.sourceImageAsset) return true;
  if (fp.recognition?.engine && fp.recognition.engine !== "manual") return true;
  return fp.id === "imported" || fp.id === "custom-imported";
}

/**
 * Choose shared-wall adjacency gap tolerance when re-evaluating topology quality.
 * Centerline-snapped CV plans, VLM plans, and CAD plans meet at 0.00m (well within 0.14m),
 * while legacy persisted raster/CV plans may retain 0.16m..0.38m physical wall thickness gaps
 * (still strictly below true floating-island gaps >= 0.55m).
 */
export function resolveAdjacencyGapTolM(
  fp?: {
    format?: string;
    recognition?: { engine?: string; fromUpload?: boolean; sourceImageAsset?: unknown };
  } | null,
): number {
  const eng = fp?.recognition?.engine;
  if (eng === "cv_enhanced" || eng === "cv_vlm_hybrid") return 0.42;
  const fmt = fp?.format?.toLowerCase();
  const isRaster = fmt === "jpg" || fmt === "jpeg" || fmt === "png" || fmt === "webp";
  if (eng === "manual" && isRaster && (fp?.recognition?.fromUpload || fp?.recognition?.sourceImageAsset)) {
    return 0.42;
  }
  return 0.14;
}

/**
 * Remap normalized [0..1] sourceCrop when a plan's metric bounds change (e.g. toggling outdoor zones
 * or editing rooms) so the pixel-aligned original underlay stays locked in world coordinates with zero drift.
 */
export function remapSourceCropForBounds(
  prevBounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  prevCrop: { x: number; y: number; w: number; h: number } | undefined,
  nextBounds: { minX: number; maxX: number; minZ: number; maxZ: number },
): { x: number; y: number; w: number; h: number } | undefined {
  if (!prevCrop || prevCrop.w <= 0.05 || prevCrop.h <= 0.05) return prevCrop;
  const prevW = Math.max(0.5, prevBounds.maxX - prevBounds.minX);
  const prevH = Math.max(0.5, prevBounds.maxZ - prevBounds.minZ);
  const imgW = prevW / prevCrop.w;
  const imgH = prevH / prevCrop.h;
  const imgX0 = prevBounds.minX - prevCrop.x * imgW;
  const imgY0 = prevBounds.minZ - prevCrop.y * imgH;
  const nextW = Math.max(0.5, nextBounds.maxX - nextBounds.minX);
  const nextH = Math.max(0.5, nextBounds.maxZ - nextBounds.minZ);
  return {
    x: Math.max(0, Math.min(0.95, Math.round(((nextBounds.minX - imgX0) / imgW) * 10000) / 10000)),
    y: Math.max(0, Math.min(0.95, Math.round(((nextBounds.minZ - imgY0) / imgH) * 10000) / 10000)),
    w: Math.max(0.05, Math.min(1, Math.round((nextW / imgW) * 10000) / 10000)),
    h: Math.max(0.05, Math.min(1, Math.round((nextH / imgH) * 10000) / 10000)),
  };
}

function sameRoomFootprint(a: { polygon: Pt[]; area: number }, b: { polygon: Pt[]; area: number }): boolean {
  if (Math.abs(a.area - b.area) > 0.25) return false;
  const box = (pts: Pt[]) => ({
    minX: Math.min(...pts.map((p) => p.x)),
    maxX: Math.max(...pts.map((p) => p.x)),
    minZ: Math.min(...pts.map((p) => p.z)),
    maxZ: Math.max(...pts.map((p) => p.z)),
  });
  const ba = box(a.polygon), bb = box(b.polygon);
  return (
    Math.abs(ba.minX - bb.minX) < 0.06 &&
    Math.abs(ba.maxX - bb.maxX) < 0.06 &&
    Math.abs(ba.minZ - bb.minZ) < 0.06 &&
    Math.abs(ba.maxZ - bb.maxZ) < 0.06
  );
}

/**
 * Toggle optional inclusion of auto-filtered outdoor zones (courtyards / gardens / terraces)
 * while keeping sourceCrop locked to the exact same original-image world coordinates.
 */
export function applyIncludeOutdoor(
  plan: ImportedFloorplan,
  include: boolean,
  savedOutdoor?: { zones: ExcludedOutdoorZone[]; doors?: Pt[] },
): ImportedFloorplan {
  const zones = savedOutdoor?.zones ?? plan.recognition?.excludedOutdoor ?? [];
  const extraDoors = savedOutdoor?.doors ?? plan.recognition?.excludedOutdoorDoors ?? [];
  if (!zones.length) return plan;

  if (include) {
    const existing = plan.rooms.map((r) => ({
      kind: r.kind,
      label: r.importLabel ?? "",
      polygon: r.polygon,
    }));
    const toAdd = zones
      .filter((z) => !plan.rooms.some((r) => sameRoomFootprint(r, z.room)))
      .map((z) => ({
        kind: z.room.kind,
        label: z.room.importLabel ?? z.name,
        polygon: z.room.polygon,
      }));
    if (!toAdd.length) return plan;
    const nextRooms = [...existing, ...toAdd];
    const nextBounds = boundsOf(nextRooms.map((r) => ({ polygon: r.polygon } as Room)));
    const nextCrop = remapSourceCropForBounds(plan.bounds, plan.recognition?.sourceCrop, nextBounds);
    return validateImportedPlan({
      format: plan.format,
      rooms: nextRooms,
      doors: [...plan.doors.map((d) => ({ x: d.x, z: d.z })), ...extraDoors],
      wallClues: plan.wallClues,
      scaleProvenance: plan.scaleProvenance,
      recognition: plan.recognition
        ? {
            ...plan.recognition,
            sourceCrop: nextCrop,
            excludedOutdoor: undefined,
            excludedOutdoorDoors: undefined,
          }
        : undefined,
    });
  }

  // Restore indoor-only plan by stripping previously restored outdoor zones
  const remaining = plan.rooms.filter((r) => !zones.some((z) => sameRoomFootprint(r, z.room)));
  if (!remaining.length || remaining.length === plan.rooms.length) return plan;
  const nextBounds = boundsOf(remaining);
  const nextCrop = remapSourceCropForBounds(plan.bounds, plan.recognition?.sourceCrop, nextBounds);
  return validateImportedPlan({
    format: plan.format,
    rooms: remaining.map((r) => ({
      kind: r.kind,
      label: r.importLabel ?? "",
      polygon: r.polygon,
    })),
    doors: plan.doors.map((d) => ({ x: d.x, z: d.z })),
    wallClues: plan.wallClues,
    scaleProvenance: plan.scaleProvenance,
    recognition: plan.recognition
      ? {
          ...plan.recognition,
          sourceCrop: nextCrop,
          excludedOutdoor: zones,
          ...(extraDoors.length > 0 ? { excludedOutdoorDoors: extraDoors } : {}),
        }
      : undefined,
  });
}
