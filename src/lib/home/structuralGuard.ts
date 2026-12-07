// Unified Structural Wall Classifier & Load-Bearing Demolition Guard (Single Source of Truth).
// Pure deterministic geometry (browser-safe, zero Three.js / Node dependencies).
// Enforces hard demolition blocking on exterior/party walls, solid-filled RC shear walls,
// balcony counterweight walls (配重墙), and Singapore HDB Household Shelter walls (防空壕).
import { tr } from "./electric/labels";
import { ESTATE_FLOORPLANS } from "./estateLibrary";
import { distanceToEdge } from "./importPlan";
import { pointInPolygon } from "./layout";
import { PRESETS } from "./presets";
import {
  WALL_CLUE_REASONS,
  type ElectricSettings,
  type Floorplan,
  type I18n,
  type Pt,
  type Room,
  type WallClue,
  type WallClueReason,
} from "./types";

export type StructuralWallKind = "exterior" | "shear" | "counterweight" | "shelter" | "partition";

export type WallSegmentLike =
  | { a: Pt; b: Pt; isLoadBearing?: boolean }
  | { p1: Pt; p2: Pt; isLoadBearing?: boolean };

export type StructuralGuardOptions = {
  shelterRoomId?: string;
  electric?: Pick<ElectricSettings, "shelterRoomId"> | null;
  market?: string;
  forceLoadBearing?: boolean;
};

export type StructuralWallClassification = {
  isExterior: boolean;
  isLoadBearing: boolean;
  kind: StructuralWallKind;
  clueReason?: WallClueReason;
  thicknessMm: number;
  adjacentRoomIds: string[];
  badge: I18n;
  reason: I18n;
};

export type WallDemolitionGuardResult = {
  allowed: boolean;
  blocked: boolean;
  isLoadBearing: boolean;
  kind: StructuralWallKind;
  clueReason?: WallClueReason;
  reason: I18n;
  legalWarning?: I18n;
  classification: StructuralWallClassification;
};

export const STRUCTURAL_LEGEND_COPY = {
  loadBearing: tr(
    "Solid thick wall: Load-bearing (No Demolition)",
    "实心粗墙：承重墙（严禁拆改）",
    "實心粗牆：承重牆（嚴禁拆改）",
    "黒塗太壁：耐力壁（解体禁止）",
  ),
  partition: tr(
    "Hollow double-line: Partition (Removable)",
    "空心双线：非承重墙（可打通）",
    "空心雙線：非承重牆（可打通）",
    "中空二重線：非耐力間仕切（撤去可）",
  ),
  badgeLocked: tr(
    "Load-Bearing · No Demolition",
    "承重墙 · 严禁拆改",
    "承重牆 · 嚴禁拆改",
    "耐力壁・解体禁止",
  ),
  badgeShelter: tr(
    "HDB Shelter · Strictly Protected",
    "防空壕墙 · 严禁拆改钻孔",
    "防空壕牆 · 嚴禁拆改鑽孔",
    "シェルター壁・加工禁止",
  ),
  badgeCounterweight: tr(
    "Counterweight Wall · No Demolition",
    "阳台配重墙 · 严禁拆除",
    "露台配重牆 · 嚴禁拆除",
    "配重構造壁・解体禁止",
  ),
  badgePartition: tr(
    "Non-Load-Bearing · Removable",
    "非承重隔断 · 可打通",
    "非承重隔斷 · 可打通",
    "非耐力間仕切・撤去可",
  ),
};

export function isValidWallClueReason(v: unknown): v is WallClueReason {
  return typeof v === "string" && (WALL_CLUE_REASONS as readonly string[]).includes(v);
}

function extractEndpoints(seg: WallSegmentLike): { a: Pt; b: Pt; forced: boolean } {
  if ("a" in seg) return { a: seg.a, b: seg.b, forced: Boolean(seg.isLoadBearing) };
  return { a: seg.p1, b: seg.p2, forced: Boolean(seg.isLoadBearing) };
}

/**
 * Parallel collinear segment overlap test.
 * Prevents perpendicular T-junctions from falsely triggering a load-bearing match.
 */
export function segmentsCollinearOverlap(a1: Pt, b1: Pt, a2: Pt, b2: Pt, distTol = 0.22): boolean {
  const dx1 = b1.x - a1.x;
  const dz1 = b1.z - a1.z;
  const len1 = Math.hypot(dx1, dz1);
  const dx2 = b2.x - a2.x;
  const dz2 = b2.z - a2.z;
  const len2 = Math.hypot(dx2, dz2);
  if (len1 < 0.05 || len2 < 0.05) return false;

  const ux1 = dx1 / len1;
  const uz1 = dz1 / len1;
  const ux2 = dx2 / len2;
  const uz2 = dz2 / len2;

  // Must be roughly parallel (within ~25 degrees)
  const cos = Math.abs(ux1 * ux2 + uz1 * uz2);
  if (cos < 0.9) return false;

  // Check perpendicular distance between the two lines
  const mid1 = { x: (a1.x + b1.x) / 2, z: (a1.z + b1.z) / 2 };
  const mid2 = { x: (a2.x + b2.x) / 2, z: (a2.z + b2.z) / 2 };
  const perpDist1 = Math.abs((mid2.x - a1.x) * -uz1 + (mid2.z - a1.z) * ux1);
  const perpDist2 = Math.abs((mid1.x - a2.x) * -uz2 + (mid1.z - a2.z) * ux2);
  if (Math.min(perpDist1, perpDist2) > distTol) return false;

  // Project segment 2 onto segment 1's axis and measure longitudinal overlap
  const t2a = (a2.x - a1.x) * ux1 + (a2.z - a1.z) * uz1;
  const t2b = (b2.x - a1.x) * ux1 + (b2.z - a1.z) * uz1;
  const lo = Math.max(0, Math.min(t2a, t2b));
  const hi = Math.min(len1, Math.max(t2a, t2b));
  const overlap = hi - lo;
  const minRequired = Math.min(0.25, Math.min(len1, len2) * 0.45);
  return overlap >= minRequired;
}

function segmentMatchesAnyRoomEdge(fp: Floorplan, a: Pt, b: Pt): boolean {
  for (const room of fp.rooms) {
    const poly = room.polygon;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      if (segmentsCollinearOverlap(a, b, p, q, 0.22)) return true;
    }
  }
  return false;
}

/** Look up template fallback clues for legacy saved plans whose JSON pre-dated `fp.wallClues`. */
function lookupTemplateWallClues(fp: Floorplan): WallClue[] {
  const cleanId = fp.id.replace(/^custom-/, "");
  const fromPreset = PRESETS.find((p) => p.id === cleanId || p.id === fp.id)?.wallClues;
  if (fromPreset?.length) return fromPreset;
  const fromEstate = ESTATE_FLOORPLANS.find((e) => e.id === cleanId || e.id === fp.id)?.floorplan.wallClues;
  if (fromEstate?.length) return fromEstate;
  return [];
}

/**
 * Resolve all effective structural wall clues for a floorplan:
 * 1. Explicit `fp.wallClues` (from presets, estate library, VLM/CV recognition, or CAD import)
 * 2. Automatic preset/estate backfill for legacy saved plans & public demo homes lacking persisted `wallClues`
 * 3. All 4 perimeter walls of the Singapore HDB `shelterRoomId` (Household Shelter)
 */
export function getEffectiveWallClues(
  fp: Floorplan & { wallClues?: WallClue[] },
  opts?: { electric?: Pick<ElectricSettings, "shelterRoomId"> | null; shelterRoomId?: string },
): WallClue[] {
  const base: WallClue[] = [];
  const rawClues = fp.wallClues?.length ? fp.wallClues : lookupTemplateWallClues(fp);
  for (const c of rawClues) {
    if (!isValidWallClueReason(c.reason)) continue;
    // When backfilling from a preset onto a possibly edited/merged plan, only keep clues still sitting on a wall
    if (fp.wallClues?.length || segmentMatchesAnyRoomEdge(fp, c.a, c.b)) {
      base.push(c);
    }
  }

  const shelterId = opts?.shelterRoomId ?? opts?.electric?.shelterRoomId;
  if (shelterId) {
    const shelterRoom = fp.rooms.find((r) => r.id === shelterId);
    if (shelterRoom) {
      const poly = shelterRoom.polygon;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        if (Math.hypot(b.x - a.x, b.z - a.z) < 0.15) continue;
        if (!base.some((c) => c.reason === "shelter" && segmentsCollinearOverlap(c.a, c.b, a, b, 0.12))) {
          base.push({ a, b, reason: "shelter" });
        }
      }
    }
  }
  return base;
}

/**
 * Determine whether a segment aligns with an exterior perimeter edge of the floorplan
 * (an edge belonging to a room whose outside side is not inside any other room).
 */
function analyzeSegmentTopology(fp: Floorplan, a: Pt, b: Pt): {
  adjacentRooms: Room[];
  onExteriorEdge: boolean;
  onAnyRoomEdge: boolean;
} {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const nx = -dz / len;
  const nz = dx / len;

  const sideA = { x: mid.x + nx * 0.14, z: mid.z + nz * 0.14 };
  const sideB = { x: mid.x - nx * 0.14, z: mid.z - nz * 0.14 };
  const roomA = fp.rooms.find((r) => pointInPolygon(sideA, r.polygon));
  const roomB = fp.rooms.find((r) => pointInPolygon(sideB, r.polygon));
  const adjacentRooms = [roomA, roomB].filter((r): r is Room => Boolean(r));
  const uniqueIds = new Set(adjacentRooms.map((r) => r.id));

  let onAnyRoomEdge = false;
  let onExteriorEdge = false;

  for (const room of fp.rooms) {
    const poly = room.polygon;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      if (!segmentsCollinearOverlap(a, b, p, q, 0.2)) continue;
      onAnyRoomEdge = true;
      const eLen = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      const eMid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
      const enx = -(q.z - p.z) / eLen;
      const enz = (q.x - p.x) / eLen;
      const s1 = fp.rooms.find((r) => pointInPolygon({ x: eMid.x + enx * 0.14, z: eMid.z + enz * 0.14 }, r.polygon));
      const s2 = fp.rooms.find((r) => pointInPolygon({ x: eMid.x - enx * 0.14, z: eMid.z - enz * 0.14 }, r.polygon));
      if (!s1 || !s2 || s1.id === s2.id) {
        onExteriorEdge = true;
      }
    }
  }

  // Also detect segments directly hugging the outer bounding box envelope of the unit
  if (!onExteriorEdge && uniqueIds.size < 2) {
    const { minX, maxX, minZ, maxZ } = fp.bounds;
    const tol = 0.14;
    const onLeft = Math.abs(a.x - minX) < tol && Math.abs(b.x - minX) < tol;
    const onRight = Math.abs(a.x - maxX) < tol && Math.abs(b.x - maxX) < tol;
    const onTop = Math.abs(a.z - minZ) < tol && Math.abs(b.z - minZ) < tol;
    const onBot = Math.abs(a.z - maxZ) < tol && Math.abs(b.z - maxZ) < tol;
    if (onLeft || onRight || onTop || onBot) {
      onExteriorEdge = true;
      onAnyRoomEdge = true;
    }
  }

  return {
    adjacentRooms: [...new Map(adjacentRooms.map((r) => [r.id, r])).values()],
    onExteriorEdge,
    onAnyRoomEdge,
  };
}

/** Market-specific legal prohibition warning for demolishing protected structural walls. */
export function legalWarningForMarket(kind: StructuralWallKind, market?: string): I18n {
  const m = String(market ?? "SG").trim().toUpperCase();

  if (kind === "shelter") {
    return tr(
      "LEGAL PROHIBITION (Singapore HDB / SCDF): Household Shelter reinforced concrete walls, ceiling & slab MUST NOT be hacked, cut, demolished or drilled. Violations carry heavy statutory penalties and mandatory reinstatement.",
      "法规严禁（新加坡 HDB / SCDF 防空壕铁律）：防空壕（Household Shelter）四面钢筋混凝土墙体严禁拆除、切割、开洞或钻孔！违规将面临 HDB 严厉罚款与强制复原。",
      "法規嚴禁（新加坡 HDB / SCDF 防空壕鐵律）：防空壕（Household Shelter）四面鋼筋混凝土牆體嚴禁拆除、切割、開洞或鑽孔！違規將面臨 HDB 嚴厲罰款與強制還原。",
      "法令禁止（シンガポール HDB / SCDF）：家庭用シェルター（防空壕）のRC構造壁は解体・切断・穴あけ一切厳禁です。",
    );
  }

  if (kind === "counterweight") {
    return tr(
      "LEGAL PROHIBITION (Building Structural Safety): Balcony counterweight walls anchor cantilevered balcony slabs. Removing them is strictly illegal under Mainland China Residential Decoration Regulations and risks catastrophic balcony collapse.",
      "法规严禁（《住宅室内装饰装修管理办法》）：阳台配重墙起压重平衡挑板作用，严禁拆除、开大洞或削薄！擅自拆除将破坏建筑悬挑结构安全，面临责令恢复原状、高额罚款及民事/刑事法律责任。",
      "法規嚴禁（建築結構安全條例）：露台配重牆負責壓重平衡懸挑露台板，嚴禁拆除或削薄！擅自拆除屬嚴重違規，可引致露台傾覆並承擔法律責任。",
      "法令禁止（構造安全規制）：バルコニーのカウンターウェイト壁は片持ちスラブを支える重要構造体であり、撤去は厳禁です。",
    );
  }

  if (m === "CN") {
    return tr(
      "LEGAL PROHIBITION (Mainland China Residential Interior Decoration Regulations, Order No. 110): Altering the building's main load-bearing structure, shear walls, exterior walls, or balcony counterweight walls is strictly illegal. Violators face mandatory restoration, statutory fines, and legal liability.",
      "法规严禁（住建部《住宅室内装饰装修管理办法》第五条）：严禁未经原设计单位同意变动建筑主体和承重结构（含剪力墙、外墙、配重墙）！擅自砸墙将危害整栋楼结构安全，须强制恢复原状并依法罚款追责。",
      "法規嚴禁（《住宅室內裝飾裝修管理辦法》）：嚴禁擅自變動建築主體和承重結構（含剪力牆、外牆、配重牆）！違者將被責令恢復原狀並依法處罰。",
      "法令禁止（中国《住宅室内装飾装修管理弁法》）：建物の主要構造体・耐力壁・外壁・配重壁の無断解体は法律で厳禁されています。",
    );
  }

  if (m === "SG") {
    return tr(
      "LEGAL PROHIBITION (Singapore HDB / BCA Building Control Act): Structural RC walls, exterior party walls, and Household Shelter walls cannot be hacked or altered without HDB/BCA PE approval. Unauthorized hacking incurs fines and mandatory reinstatement.",
      "法规严禁（新加坡 HDB / BCA 建筑管制法）：承重剪力墙、外墙/分户墙及防空壕墙体严禁未经 HDB 与专业工程师（PE）审批擅自拆除！违规拆改将面临严厉罚款并强制还原。",
      "法規嚴禁（新加坡 HDB / BCA 建築管制法）：承重剪力牆、外牆及防空壕牆體嚴禁未經 HDB 與專業工程師（PE）審批擅自拆除！",
      "法令禁止（シンガポール HDB / BCA）：構造耐力壁・外壁・シェルター壁の無許可解体は法律で禁止されており、原状回復命令・罰金の対象です。",
    );
  }

  if (m === "HK") {
    return tr(
      "LEGAL PROHIBITION (Hong Kong Buildings Ordinance Cap. 123): Removing or cutting a structural load-bearing wall without Buildings Department & Authorized Person (AP/RSE) approval is a criminal offence carrying heavy fines, imprisonment, and reinstatement orders.",
      "法规严禁（香港屋宇署《建筑物条例》第 123 章）：严禁未经屋宇署及注册结构工程师（RSE）批准私拆主力墙/结构墙！违者将遭屋宇署检控、高额罚款及勒令复原。",
      "法規嚴禁（香港屋宇署《建築物條例》第 123 章）：嚴禁未經屋宇署及註冊結構工程師（RSE）批准私拆主力牆/結構牆！違者將被檢控及勒令還原。",
      "法令禁止（香港建築物条例 第123章）：建築署の承認なく構造壁（主力壁）を解体することは違法であり、訴追・原状回復命令の対象です。",
    );
  }

  if (m === "JP") {
    return tr(
      "LEGAL PROHIBITION (Japan Building Standards Act & Condominium Bylaws): Removing structural shear walls (耐力壁) or party/exterior walls violates the Building Standards Act and compromises earthquake resistance.",
      "法规严禁（日本《建筑基准法》与公寓管理规约）：耐力壁/剪力墙与外墙/户境墙直接关系建筑抗震安全，严禁擅自拆除或开洞！",
      "法規嚴禁（日本《建築基準法》與公寓管理規約）：耐力壁與外牆/戶境牆關乎抗震安全，嚴禁擅自拆除！",
      "法令禁止（建築基準法・マンション管理規約）：耐力壁・外壁・戸境壁の撤去は耐震性能を著しく損なうため、法律および管理規約で厳禁されています。",
    );
  }

  return tr(
    "LEGAL PROHIBITION (Structural Building Code / IBC): Removing load-bearing, shear, or exterior perimeter walls without a licensed structural engineer's stamped permit is strictly prohibited and threatens building safety.",
    "法规严禁（建筑结构安全规范）：承重墙、剪力墙与建筑外墙严禁未经持牌结构工程师审批擅自拆除！违规拆改将危及整栋建筑结构安全。",
    "法規嚴禁（建築結構安全規範）：承重牆、剪力牆與建築外牆嚴禁未經持牌結構工程師審批擅自拆除！",
    "法令禁止（建築構造基準）：耐力壁・外壁の撤去は構造設計士の許可なく行うことは禁止されています。",
  );
}

/**
 * Classify a floorplan wall segment into its exact structural category:
 * shelter > counterweight > exterior > shear (solid_fill / label / thick / forced) > partition.
 */
export function classifyFloorplanWall(
  fp: Floorplan & { wallClues?: WallClue[] },
  seg: WallSegmentLike,
  opts?: StructuralGuardOptions,
): StructuralWallClassification {
  const { a, b, forced } = extractEndpoints(seg);
  const topo = analyzeSegmentTopology(fp, a, b);
  const clues = getEffectiveWallClues(fp, opts);
  const adjacentRoomIds = topo.adjacentRooms.map((r) => r.id).sort();

  const shelterId = opts?.shelterRoomId ?? opts?.electric?.shelterRoomId;
  const touchesShelterRoom = Boolean(shelterId && adjacentRoomIds.includes(shelterId));

  // Match collinear structural clues, prioritizing shelter > counterweight > solid_fill/label/thick
  const matchedClues = clues.filter((c) => segmentsCollinearOverlap(a, b, c.a, c.b, 0.22));
  const shelterClue = matchedClues.find((c) => c.reason === "shelter");
  const counterweightClue = matchedClues.find((c) => c.reason === "counterweight");
  const shearClue = matchedClues.find((c) => c.reason === "solid_fill" || c.reason === "label" || c.reason === "thick");

  if (touchesShelterRoom || shelterClue) {
    return {
      isExterior: topo.onExteriorEdge,
      isLoadBearing: true,
      kind: "shelter",
      clueReason: "shelter",
      thicknessMm: 240,
      adjacentRoomIds,
      badge: STRUCTURAL_LEGEND_COPY.badgeShelter,
      reason: tr(
        "HDB Household Shelter reinforced concrete wall — strictly protected against hacking, demolition or drilling.",
        "新加坡组屋防空壕（Household Shelter）钢筋混凝土墙体，严禁拆除、切割或钻孔！",
        "新加坡組屋防空壕（Household Shelter）鋼筋混凝土牆體，嚴禁拆除、切割或鑽孔！",
        "HDB シェルター（防空壕）のRC構造壁のため、解体・穴あけ一切禁止です。",
      ),
    };
  }

  if (counterweightClue) {
    return {
      isExterior: topo.onExteriorEdge,
      isLoadBearing: true,
      kind: "counterweight",
      clueReason: "counterweight",
      thicknessMm: 240,
      adjacentRoomIds,
      badge: STRUCTURAL_LEGEND_COPY.badgeCounterweight,
      reason: tr(
        "Balcony counterweight wall — anchors the cantilevered balcony slab and MUST NOT be demolished.",
        "阳台配重墙（压重平衡悬挑阳台结构），严禁拆除打通！",
        "露台配重牆（壓重平衡懸挑露台結構），嚴禁拆除打通！",
        "バルコニー配重壁のため、解体・撤去は厳禁です。",
      ),
    };
  }

  if (topo.onExteriorEdge) {
    return {
      isExterior: true,
      isLoadBearing: true,
      kind: "exterior",
      clueReason: shearClue?.reason,
      thicknessMm: 240,
      adjacentRoomIds,
      badge: STRUCTURAL_LEGEND_COPY.badgeLocked,
      reason: tr(
        "Exterior facade / party structural wall — cannot be demolished or shifted.",
        "建筑外墙 / 分户承重墙，严禁拆除打通或非法外扩！",
        "建築外牆 / 分戶承重牆，嚴禁拆除打通或非法外擴！",
        "外壁・戸境構造壁のため解体・移動不可です。",
      ),
    };
  }

  if (shearClue || forced || opts?.forceLoadBearing) {
    const clueReason = shearClue?.reason ?? "solid_fill";
    return {
      isExterior: false,
      isLoadBearing: true,
      kind: "shear",
      clueReason,
      thicknessMm: 220,
      adjacentRoomIds,
      badge: STRUCTURAL_LEGEND_COPY.badgeLocked,
      reason:
        clueReason === "label"
          ? tr(
              "Blueprint-labelled structural shear / load-bearing wall — strictly locked against demolition.",
              "图纸标注承重/剪力墙，已触发承重安全锁，严禁拆改！",
              "圖紙標註承重/剪力牆，已觸發承重安全鎖，嚴禁拆改！",
              "図面表記の耐力壁・構造壁のため解体禁止です。",
            )
          : tr(
              "Solid-filled structural RC shear wall — Load-Bearing Lock active, strictly prohibited from demolition.",
              "实心加粗钢筋混凝土承重剪力墙，已触发承重铁律拦截，严禁拆改！",
              "實心加粗鋼筋混凝土承重剪力牆，已觸發承重鐵律攔截，嚴禁拆改！",
              "黒塗りの構造耐力壁のため、安全ロックにより解体厳禁です。",
            ),
    };
  }

  return {
    isExterior: false,
    isLoadBearing: false,
    kind: "partition",
    thicknessMm: 120,
    adjacentRoomIds,
    badge: STRUCTURAL_LEGEND_COPY.badgePartition,
    reason: tr(
      "Non-load-bearing hollow partition wall — safe to demolish & merge adjacent rooms.",
      "空心双线非承重隔断墙，可安全打通合并相邻空间。",
      "空心雙線非承重隔斷牆，可安全打通合併相鄰空間。",
      "中空二重線の非耐力間仕切り壁です。撤去して隣接空間を統合可能です。",
    ),
  };
}

/**
 * Single authoritative demolition guard verdict used across UI, WallEdit, Renovation, AI Tools, and PATCH API.
 */
export function checkWallDemolitionGuard(
  fp: Floorplan & { wallClues?: WallClue[] },
  wallOrSeg: WallSegmentLike,
  opts?: StructuralGuardOptions,
): WallDemolitionGuardResult {
  const classification = classifyFloorplanWall(fp, wallOrSeg, opts);
  const market = opts?.market ?? fp.market ?? "SG";

  if (classification.isLoadBearing) {
    const legalWarning = legalWarningForMarket(classification.kind, market);
    return {
      allowed: false,
      blocked: true,
      isLoadBearing: true,
      kind: classification.kind,
      clueReason: classification.clueReason,
      reason: classification.reason,
      legalWarning,
      classification,
    };
  }

  return {
    allowed: true,
    blocked: false,
    isLoadBearing: false,
    kind: "partition",
    reason: classification.reason,
    classification,
  };
}

/**
 * Server-side structural integrity check comparing a persisted floorplan (`prevFp`) against an incoming
 * `wallEditFloorplan` (`nextFp`). Rejects any attempt to bypass client locks and demolish/shift
 * protected interior shear walls, shelter walls, counterweight walls, or exterior perimeter walls.
 */
export function detectStructuralViolationInFloorplanEdit(
  prevFp: Floorplan & { wallClues?: WallClue[] },
  nextFp: Floorplan & { wallClues?: WallClue[] },
  opts?: StructuralGuardOptions,
): WallDemolitionGuardResult | null {
  const prevRoomIds = new Set(prevFp.rooms.map((r) => r.id));
  const sharedRoomCount = nextFp.rooms.filter((r) => prevRoomIds.has(r.id)).length;
  // Only enforce diff-based structural lock when editing the same home's plan (shared room IDs)
  if (sharedRoomCount === 0) return null;

  const eps = 0.08;
  const seen = new Set<string>();

  const nextHasEdgeCovering = (a: Pt, b: Pt): boolean => {
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    for (const room of nextFp.rooms) {
      const poly = room.polygon;
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i];
        const q = poly[(i + 1) % poly.length];
        if (segmentsCollinearOverlap(a, b, p, q, 0.14) && distanceToEdge(mid, p, q) < 0.14) {
          return true;
        }
      }
    }
    return false;
  };

  for (const room of prevFp.rooms) {
    const poly = room.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.25) continue;
      const p1 = `${Math.min(a.x, b.x).toFixed(2)},${Math.min(a.z, b.z).toFixed(2)}`;
      const p2 = `${Math.max(a.x, b.x).toFixed(2)},${Math.max(a.z, b.z).toFixed(2)}`;
      const key = `${p1}|${p2}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const guard = checkWallDemolitionGuard(prevFp, { a, b }, opts);
      if (!guard.blocked) continue;

      // Check 1: Did a protected wall disappear into the interior of a merged room?
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      const engulfedByMergedRoom = nextFp.rooms.some(
        (nr) =>
          pointInPolygon(mid, nr.polygon) &&
          nr.polygon.every((p, k) => distanceToEdge(mid, p, nr.polygon[(k + 1) % nr.polygon.length]) > eps),
      );
      if (engulfedByMergedRoom) return guard;

      // Check 2: Was a protected exterior, shelter, counterweight, or interior shear wall removed/shifted?
      if (!nextHasEdgeCovering(a, b)) {
        return guard;
      }
    }
  }

  return null;
}
