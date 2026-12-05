// Item #160: True 3D Central AC Multi-Split / Ducted Engine + Whole-Home Fresh Air ERV Routing & Clash Audit.
// Pure deterministic geometry engine: computes realistic indoor unit sizing by room area,
// 350×350 mm maintenance access hatches, side supply / bottom return grilles, sloped condensate runs,
// custom cabinet / wardrobe hatch-occlusion collision detection, ceiling drop & direct-blow checks,
// ERV airflow recommendation (250 / 350 / 500 m³/h), blue supply & orange return duct routing,
// 3D beam-crossing / over-beam adapter nodes, and cross-duct headroom checks.
import { CABINET_KIND_LABEL } from "../cabinet/presets";
import type { CabinetSettings, CabinetSpec } from "../cabinet/types";
import { findItem } from "../catalog";
import type { CeilingWallSettings } from "../ceilingWall/types";
import { tr } from "../electric/labels";
import { resolveElectric } from "../electric/settings";
import { along, dist, doorsOf, project, wallIndex, type Wall } from "../electric/walls";
import { getEffectivePlacementSize } from "../furnitureSizing";
import { roomInterior } from "../geometry";
import { pointInPolygon } from "../layout";
import type { CatalogItem, ElectricSettings, Floorplan, Household, I18n, Placement, Pt, Room } from "../types";
import type {
  CentralAcIndoorUnit,
  ErvBeamCrossing,
  ErvDuctSegment,
  ErvMode,
  ErvPlan,
  ErvTerminal,
  HvacCollision,
  HvacPlan,
  P3,
} from "./types";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export type HvacInput = {
  fp: Floorplan;
  market: string;
  settings?: ElectricSettings;
  placements?: Placement[];
  cabinets?: CabinetSettings | null;
  ceilingWall?: CeilingWallSettings | null;
  household?: Household | null;
  lookup?: (id: string) => CatalogItem | undefined;
};

/** Realistic central AC indoor unit sizing by room area (living 2.5–3P, bedroom 1–1.5P) */
export function sizeCentralAcUnit(areaM2: number, roomKind: Room["kind"]): {
  hp: number;
  coolingKw: number;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  requiredDropMm: number;
} {
  if (roomKind === "living" || areaM2 > 24) {
    if (areaM2 >= 26) {
      return { hp: 3.0, coolingKw: 7.2, widthMm: 1400, depthMm: 450, heightMm: 210, requiredDropMm: 300 };
    }
    return { hp: 2.5, coolingKw: 6.3, widthMm: 1200, depthMm: 450, heightMm: 210, requiredDropMm: 300 };
  }
  if (areaM2 > 14) {
    return { hp: 1.5, coolingKw: 3.6, widthMm: 1000, depthMm: 450, heightMm: 200, requiredDropMm: 280 };
  }
  return { hp: 1.0, coolingKw: 2.5, widthMm: 800, depthMm: 450, heightMm: 200, requiredDropMm: 280 };
}

/** Auto-recommends ERV airflow (m³/h: 250 / 350 / 500 for ducted, 150 / 250 for wall-mounted) */
export function recommendErvAirflow(totalAreaM2: number, ceilingH: number, peopleCount: number, mode: ErvMode): number {
  if (mode === "none") return 0;
  if (mode === "wall_mounted") {
    return totalAreaM2 > 75 || peopleCount >= 4 ? 250 : 150;
  }
  // Dual-criterion GB/T 18883: max(0.7 ACH × volume, 35 m³/h × residents)
  const raw = Math.max(totalAreaM2 * ceilingH * 0.7, peopleCount * 35);
  if (raw <= 250) return 250;
  if (raw <= 350) return 350;
  return 500;
}

type TallObstacle = {
  id: string;
  roomId?: string;
  name: I18n;
  cx: number;
  cz: number;
  w: number;
  d: number;
  rotDeg: number;
  topY: number;
  kind: "cabinet" | "furniture";
};

function pointInOrientedRect(px: number, pz: number, ob: TallObstacle, padM: number): boolean {
  const rad = (ob.rotDeg * Math.PI) / 180;
  const dx = px - ob.cx;
  const dz = pz - ob.cz;
  const localX = dx * Math.cos(rad) - dz * Math.sin(rad);
  const localZ = dx * Math.sin(rad) + dz * Math.cos(rad);
  return Math.abs(localX) <= ob.w / 2 + padM && Math.abs(localZ) <= ob.d / 2 + padM;
}

function segmentsIntersect2D(a1: Pt, a2: Pt, b1: Pt, b2: Pt): Pt | null {
  const d1x = a2.x - a1.x;
  const d1z = a2.z - a1.z;
  const d2x = b2.x - b1.x;
  const d2z = b2.z - b1.z;
  const denom = d1x * d2z - d1z * d2x;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1.x - a1.x) * d2z - (b1.z - a1.z) * d2x) / denom;
  const u = ((b1.x - a1.x) * d1z - (b1.z - a1.z) * d1x) / denom;
  if (t > 0.04 && t < 0.96 && u > 0.04 && u < 0.96) {
    return { x: r3(a1.x + t * d1x), z: r3(a1.z + t * d1z) };
  }
  return null;
}

function resolveEffectiveCeilingDropMm(
  hvacDropMm: number | undefined,
  ceilingWall: CeilingWallSettings | null | undefined,
): number {
  if (hvacDropMm !== undefined && Number.isFinite(hvacDropMm)) return hvacDropMm;
  const roomCeilings = ceilingWall?.rooms ? Object.values(ceilingWall.rooms) : [];
  const drops = roomCeilings
    .map((rc) => Math.max(rc.acSoffitMm ?? 0, rc.dropMm ?? 0))
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 120);
  if (drops.length) return Math.max(...drops);
  return 300;
}

function pickBestAcWall(
  room: Room,
  walls: Wall[],
  doors: ReturnType<typeof doorsOf>,
  bedsAndSofas: { shape: string; cx: number; cz: number; rotDeg: number }[],
): Wall | undefined {
  if (!walls.length) return undefined;
  const doorWalls = new Set(doors.map((d) => d.wall));
  // Prefer doorway wall (soffit over door entry = standard central AC best practice in China: avoids bed headboard & blends into entry drop!)
  const candidates = walls.filter((w) => w.len >= 1.15);
  const pool = candidates.length ? candidates : walls;
  const ranked = [...pool].sort((a, b) => {
    const score = (w: Wall) => {
      let s = 0;
      if (doorWalls.has(w)) s -= 3.5; // doorway soffit is gold standard
      if (w.exterior < 0.4) s -= 1.0; // interior soffit avoids curtain box clash
      // Check if unit on this wall would sit right above a bed headboard
      const mid = along(w, w.len / 2);
      for (const f of bedsAndSofas) {
        if (f.shape === "bed") {
          const dWall = Math.abs((f.cx - w.a.x) * w.n.x + (f.cz - w.a.z) * w.n.z);
          if (dWall < 1.25) s += 2.2;
        }
        void mid;
      }
      s -= Math.min(w.len, 4) * 0.2;
      return s;
    };
    return score(a) - score(b);
  });
  return ranked[0];
}

/**
 * Deterministic 3D Central AC Multi-Split + Whole-Home ERV layout & clash engine.
 */
export function computeHvacPlan(input: HvacInput): HvacPlan {
  const { fp, market, placements = [], cabinets, ceilingWall, household } = input;
  const lookup = input.lookup ?? findItem;
  const s = resolveElectric(input.settings, fp, market);
  const idx = wallIndex(fp);
  const H = s.ceilingH;
  const acType = s.acType;
  const isCentralAc = acType === "multi" || acType === "ducted";
  const ceilingDropMm = resolveEffectiveCeilingDropMm(s.hvac.ceilingDropMm, ceilingWall);
  const dropM = ceilingDropMm / 1000;
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));

  // Collect tall cabinets & wardrobes for inspection-hatch / return-grille occlusion collision checks
  const tallObstacles: TallObstacle[] = [];
  const cabItems: CabinetSpec[] = cabinets?.items ?? [];
  for (const cab of cabItems) {
    if (!cab.worldPos) continue;
    const elev = cab.worldPos.elevationM ?? 0;
    const topY = elev + cab.heightMm / 1000;
    if (topY < H - 0.85) continue; // only tall / wall cabinets can block ceiling soffit / hatch
    const label = CABINET_KIND_LABEL[cab.kind] ?? tr("Custom cabinet", "定制柜", "訂製櫃", "造作収納");
    tallObstacles.push({
      id: cab.id,
      roomId: cab.roomId,
      name: cab.name ? tr(cab.name, cab.name, cab.name, cab.name) : label,
      cx: cab.worldPos.x,
      cz: cab.worldPos.z,
      w: cab.widthMm / 1000,
      d: cab.depthMm / 1000,
      rotDeg: cab.worldPos.rot,
      topY,
      kind: "cabinet",
    });
  }
  const bedsAndSofasByRoom = new Map<string, { shape: "bed" | "sofa"; name: I18n; cx: number; cz: number; w: number; d: number; rotDeg: number }[]>();
  for (const p of placements) {
    const it = lookup(p.itemId);
    if (!it) continue;
    const eff = getEffectivePlacementSize(p, it);
    if (it.shape === "bed" || it.shape === "sofa") {
      bedsAndSofasByRoom.set(p.roomId, [
        ...(bedsAndSofasByRoom.get(p.roomId) ?? []),
        { shape: it.shape, name: it.name, cx: p.x, cz: p.z, w: eff.w, d: eff.d, rotDeg: p.rot },
      ]);
    }
    if ((it.shape === "wardrobe" || it.shape === "cabinet" || it.category === "wardrobe") && eff.h >= H - 0.85) {
      tallObstacles.push({
        id: p.uid,
        roomId: p.roomId,
        name: it.name,
        cx: p.x,
        cz: p.z,
        w: eff.w,
        d: eff.d,
        rotDeg: p.rot,
        topY: eff.h,
        kind: "furniture",
      });
    }
  }

  const collisions: HvacCollision[] = [];
  const acUnits: CentralAcIndoorUnit[] = [];

  // Nearest wet-zone drain stack target for condensate pipe routing
  const wetRooms = fp.rooms.filter((r) => r.kind === "bathroom" || r.kind === "balcony" || r.kind === "kitchen");
  const drainAnchorFor = (pt: Pt): Pt => {
    const sorted = [...wetRooms]
      .map((r) => ({ r, c: roomInterior(r.polygon) }))
      .sort((a, b) => dist(a.c, pt) - dist(b.c, pt));
    return sorted[0]?.c ?? pt;
  };

  // ==================== 1. CENTRAL AC MULTI-SPLIT / DUCTED INDOOR UNITS ====================
  if (isCentralAc) {
    let acIdx = 0;
    for (const roomId of s.acRooms) {
      const room = roomById.get(roomId);
      if (!room || room.id === s.shelterRoomId) continue;
      const walls = idx.byRoom.get(room.id) ?? [];
      const roomDoors = doorsOf(fp, idx, room.id);
      const roomBedsSofas = bedsAndSofasByRoom.get(room.id) ?? [];
      const wall = pickBestAcWall(room, walls, roomDoors, roomBedsSofas);
      if (!wall) continue;

      acIdx++;
      const spec = sizeCentralAcUnit(room.area, room.kind);
      const widthM = spec.widthMm / 1000;
      const depthM = spec.depthMm / 1000;
      const heightM = spec.heightMm / 1000;
      const soffitDepthM = Math.max(0.6, depthM + 0.16);
      const soffitWidthM = Math.min(Math.max(widthM + 0.45, 1.25), Math.max(1.1, wall.len - 0.12));
      const soffitHeightM = Math.max(dropM, heightM + 0.06);

      // Center indoor unit near middle of chosen wall, clamped safely inside wall span
      const halfSpan = Math.min(soffitWidthM / 2 + 0.06, wall.len / 2);
      const alongS = Math.max(halfSpan, Math.min(wall.len - halfSpan, wall.len * 0.5));
      const wallPt = along(wall, alongS);
      const insetFromWall = depthM / 2 + 0.08;
      const unitY = r3(H - heightM / 2 - 0.04); // 40mm top suspension rod clearance
      const center: P3 = {
        x: r3(wallPt.x + wall.n.x * insetFromWall),
        y: unitY,
        z: r3(wallPt.z + wall.n.z * insetFromWall),
      };
      const rotY = Math.atan2(wall.n.x, wall.n.z);

      const soffitBottomY = r3(H - soffitHeightM);
      const soffitCenter: P3 = {
        x: r3(wallPt.x + wall.n.x * (soffitDepthM / 2)),
        y: r3(H - soffitHeightM / 2),
        z: r3(wallPt.z + wall.n.z * (soffitDepthM / 2)),
      };

      const supplyGrille = {
        center: {
          x: r3(wallPt.x + wall.n.x * (soffitDepthM + 0.008)),
          y: r3(soffitBottomY + Math.min(0.14, soffitHeightM * 0.45)),
          z: r3(wallPt.z + wall.n.z * (soffitDepthM + 0.008)),
        },
        widthM: r3(Math.min(widthM * 0.92, soffitWidthM - 0.16)),
        heightM: 0.14,
      };

      const returnGrille = {
        center: {
          x: r3(wallPt.x + wall.n.x * (insetFromWall + 0.02)),
          y: r3(soffitBottomY - 0.005),
          z: r3(wallPt.z + wall.n.z * (insetFromWall + 0.02)),
        },
        widthM: r3(Math.min(widthM * 0.85, soffitWidthM - 0.42)),
        depthM: 0.26,
      };

      // Mandatory 350×350 mm maintenance inspection hatch on motor/electric box end of indoor unit
      const hatchSizeM = 0.35;
      const hatchSideSign = alongS + widthM / 2 + 0.22 <= wall.len - 0.1 ? 1 : -1;
      const hatchOffsetAlong = hatchSideSign * Math.min(widthM / 2 + 0.16, Math.max(0.28, soffitWidthM / 2 - 0.18));
      const hatchWallPt = along(wall, Math.max(0.2, Math.min(wall.len - 0.2, alongS + hatchOffsetAlong)));
      const hatchCenter: P3 = {
        x: r3(hatchWallPt.x + wall.n.x * (insetFromWall + 0.02)),
        y: r3(soffitBottomY - 0.008),
        z: r3(hatchWallPt.z + wall.n.z * (insetFromWall + 0.02)),
      };

      // Check cabinet / wardrobe occlusion against 350×350 access hatch AND bottom return grille
      let hatchBlocked = false;
      let hatchBlockerName: I18n | undefined;
      for (const ob of tallObstacles) {
        if (ob.roomId && ob.roomId !== room.id) continue;
        // Cabinet top reaching within 200mm of soffit bottom blocks service access / return airflow
        if (ob.topY < soffitBottomY - 0.22) continue;
        if (pointInOrientedRect(hatchCenter.x, hatchCenter.z, ob, hatchSizeM / 2 + 0.04)) {
          hatchBlocked = true;
          hatchBlockerName = ob.name;
          collisions.push({
            id: `ac-hatch-clash-${room.id}-${ob.id}`,
            severity: "risk",
            code: "ac_hatch_blocked",
            roomId: room.id,
            roomName: room.name,
            at: hatchCenter,
            title: tr("AC 350×350 Inspection Hatch Blocked!", "空调 350×350 检修口被柜体封死！", "冷氣 350×350 檢修口被櫃體封死！", "空調 350×350 点検口が収納と干渉！"),
            detail: tr(
              `${ob.name.en} (top ${(ob.topY * 1000).toFixed(0)} mm) blocks the 350×350 mm AC inspection hatch in ${room.name.en}. Lower cabinet top by ≥250 mm or shift AC soffit clear of the wardrobe!`,
              `${room.name["zh-Hans"]}「${ob.name["zh-Hans"]}」（顶高 ${Math.round(ob.topY * 1000)}mm）直接顶死中央空调 350×350mm 检修口！将来主板/电机故障无法维修，必须缩短柜宽、降低上封板或平移内机位。`,
              `${room.name["zh-Hant"]}「${ob.name["zh-Hant"]}」堵死中央冷氣 350×350mm 檢修口，請調整櫃體高度或平移內機。`,
              `${room.name.ja}の${ob.name.ja}が350×350mm点検口を塞いでいます。収納高を下げるか室内機を移設してください。`,
            ),
          });
        } else if (pointInOrientedRect(returnGrille.center.x, returnGrille.center.z, ob, 0.16)) {
          collisions.push({
            id: `ac-return-clash-${room.id}-${ob.id}`,
            severity: "risk",
            code: "ac_return_blocked",
            roomId: room.id,
            roomName: room.name,
            at: returnGrille.center,
            title: tr("AC Bottom Return Grille Obstructed", "空调下回风口被高柜/衣柜遮挡", "冷氣下回風口被衣櫃遮擋", "空調吸込グリルが収納と干渉"),
            detail: tr(
              `${ob.name.en} obstructs the bottom return air grille in ${room.name.en}, causing short-cycling, condensation & noise.`,
              `${room.name["zh-Hans"]}「${ob.name["zh-Hans"]}」遮挡了内机下回风口，会导致制冷制热衰减、回风短路与凝露滴水！`,
              `${room.name["zh-Hant"]}「${ob.name["zh-Hant"]}」遮擋內機下回風口，易引起製冷衰減同凝露。`,
              `${room.name.ja}の${ob.name.ja}が下吸込グリルを塞ぎ、ショートサイクルや結露の原因になります。`,
            ),
          });
        }
      }

      // Check ceiling drop clearance (chassis height + 50mm installation margin + keel ≈ 280–320mm)
      if (ceilingDropMm < spec.requiredDropMm) {
        collisions.push({
          id: `ac-drop-short-${room.id}`,
          severity: "risk",
          code: "ac_ceiling_drop_short",
          roomId: room.id,
          roomName: room.name,
          at: center,
          title: tr("Ceiling Drop Insufficient for Indoor Unit", "吊顶下吊高度不足（内机装不下）", "假天花下吊高度不足", "天井懐不足（室内機収まり不可）"),
          detail: tr(
            `${room.name.en} needs ≥${spec.requiredDropMm} mm soffit drop (${spec.heightMm} mm chassis + 50 mm margin + keel), but current drop is ${ceilingDropMm} mm.`,
            `${room.name["zh-Hans"]} ${spec.hp}P 内机机身厚 ${spec.heightMm}mm，含减震吊杆与龙骨至少需下吊 ${spec.requiredDropMm}mm，当前仅 ${ceilingDropMm}mm，请加深局部边吊或改用超薄机型。`,
            `${room.name["zh-Hant"]} ${spec.hp}P 內機最少需下吊 ${spec.requiredDropMm}mm，目前僅 ${ceilingDropMm}mm。`,
            `${room.name.ja}の室内機（厚${spec.heightMm}mm）には最低${spec.requiredDropMm}mmの天井懐が必要です（現在${ceilingDropMm}mm）。`,
          ),
        });
      }

      // Check finished headroom under soffit (< 2.35m warns about headroom compression)
      const finishedHeadroomM = r3(H - Math.max(dropM, spec.requiredDropMm / 1000));
      if (finishedHeadroomM < 2.35) {
        collisions.push({
          id: `ac-headroom-low-${room.id}`,
          severity: "warn",
          code: "ac_headroom_low",
          roomId: room.id,
          roomName: room.name,
          at: soffitCenter,
          title: tr("Soffit Compresses Room Headroom", "空调边吊后局部层高偏低提示", "冷氣邊吊後淨高偏低提示", "下がり天井による有効高さ低下"),
          detail: tr(
            `Finished height under AC soffit in ${room.name.en} drops to ${(finishedHeadroomM * 1000).toFixed(0)} mm (< 2350 mm). Keep drop strictly local along the doorway wall (≤650 mm wide).`,
            `${room.name["zh-Hans"]}原始层高 ${Math.round(H * 1000)}mm，做 ${Math.max(ceilingDropMm, spec.requiredDropMm)}mm 空调吊顶后局部净高仅 ${Math.round(finishedHeadroomM * 1000)}mm，建议仅做局部边吊（宽≤650mm）保留中间原顶层高。`,
            `${room.name["zh-Hant"]}做完冷氣吊頂後局部淨高約 ${Math.round(finishedHeadroomM * 1000)}mm，建議只做局部邊吊。`,
            `${room.name.ja}の下がり天井下は有効高さ約 ${Math.round(finishedHeadroomM * 1000)}mm です。局所下がり天井に留めることを推奨します。`,
          ),
        });
      }

      // Direct-blow check onto bed headboard or sofa seating
      let directBlowTarget: CentralAcIndoorUnit["directBlowTarget"];
      for (const f of roomBedsSofas) {
        const vx = f.cx - supplyGrille.center.x;
        const vz = f.cz - supplyGrille.center.z;
        const forward = vx * wall.n.x + vz * wall.n.z;
        const lateral = Math.abs(vx * wall.u.x + vz * wall.u.z);
        if (forward >= 0.35 && forward <= 3.1 && lateral <= Math.max(supplyGrille.widthM / 2, f.w / 2) + 0.15) {
          directBlowTarget = { kind: f.shape, name: f.name, at: { x: f.cx, z: f.cz } };
          collisions.push({
            id: `ac-direct-blow-${room.id}-${f.shape}`,
            severity: "warn",
            code: "ac_direct_blow",
            roomId: room.id,
            roomName: room.name,
            at: supplyGrille.center,
            title: tr("AC Supply Air Blows Directly on Bed/Sofa", "空调出风口直吹床头 / 沙发提示", "冷氣出風口直吹床頭 / 梳化", "空調吹出口の直風警告"),
            detail: tr(
              `Supply grille in ${room.name.en} blows directly onto ${f.name.en} (${r1(forward)} m ahead). Shift indoor unit toward foot-of-bed/doorway or use double-deflection louver blades.`,
              `${room.name["zh-Hans"]}空调侧出风口正前方 ${r1(forward)}m 为「${f.name["zh-Hans"]}」，冷风直吹头顶易引起不适！建议改装在床尾/门口侧，或选用双层可调百叶加长导风口。`,
              `${room.name["zh-Hant"]}出風口直吹「${f.name["zh-Hant"]}」（${r1(forward)}m），建議改位或加雙層導風百葉。`,
              `${room.name.ja}の吹出口が${f.name.ja}（${r1(forward)}m先）へ直風します。設置壁変更や風向ルーバー調整を推奨します。`,
            ),
          });
          break;
        }
      }

      // Sloped condensate drain pipe (1.5% slope toward nearest wet-zone stack)
      const drainTarget = drainAnchorFor(center);
      const condStart: P3 = {
        x: r3(center.x - wall.u.x * (widthM / 2 - 0.08) * hatchSideSign),
        y: r3(unitY - heightM / 2 + 0.03),
        z: r3(center.z - wall.u.z * (widthM / 2 - 0.08) * hatchSideSign),
      };
      const condMid: P3 = {
        x: r3(drainTarget.x),
        y: r3(Math.max(soffitBottomY + 0.02, condStart.y - Math.abs(drainTarget.x - condStart.x) * 0.015)),
        z: r3(condStart.z),
      };
      const condEnd: P3 = {
        x: r3(drainTarget.x),
        y: r3(Math.max(soffitBottomY, condMid.y - Math.abs(drainTarget.z - condMid.z) * 0.015)),
        z: r3(drainTarget.z),
      };
      const condDrop: P3 = { x: condEnd.x, y: 0.35, z: condEnd.z };
      const condensateSegments = [
        { a: condStart, b: condMid },
        { a: condMid, b: condEnd },
        { a: condEnd, b: condDrop },
      ].filter((seg) => Math.hypot(seg.a.x - seg.b.x, seg.a.y - seg.b.y, seg.a.z - seg.b.z) > 0.05);
      const condensateLengthM = r1(
        condensateSegments.reduce((sum, seg) => sum + Math.hypot(seg.a.x - seg.b.x, seg.a.y - seg.b.y, seg.a.z - seg.b.z), 0),
      );

      acUnits.push({
        id: `ac-indoor-${acIdx}`,
        roomId: room.id,
        roomName: room.name,
        roomAreaM2: r1(room.area),
        hp: spec.hp,
        coolingKw: spec.coolingKw,
        widthMm: spec.widthMm,
        depthMm: spec.depthMm,
        heightMm: spec.heightMm,
        requiredDropMm: spec.requiredDropMm,
        effectiveDropMm: ceilingDropMm,
        center,
        rotY,
        blowDir: { x: wall.n.x, z: wall.n.z },
        supplyGrille,
        returnGrille,
        accessHatch: {
          center: hatchCenter,
          sizeM: hatchSizeM,
          blocked: hatchBlocked,
          ...(hatchBlockerName ? { blockerName: hatchBlockerName } : {}),
        },
        soffit: {
          center: soffitCenter,
          widthM: r3(soffitWidthM),
          depthM: r3(soffitDepthM),
          heightM: r3(soffitHeightM),
        },
        condensateSegments,
        condensateLengthM,
        ...(directBlowTarget ? { directBlowTarget } : {}),
      });
    }
  }

  // ==================== 2. WHOLE-HOME ERV FRESH AIR ENGINE ====================
  const ervMode: ErvMode = s.hvac.ervMode ?? "none";
  const totalAreaM2 = r1(fp.rooms.reduce((sum, r) => sum + (Number.isFinite(r.area) ? r.area : 0), 0));
  const bedroomCount = fp.rooms.filter((r) => r.kind === "bedroom").length;
  const peopleCount =
    household?.members?.length ??
    household?.people ??
    Math.max(2, bedroomCount + 1);
  const recommendedAirflowM3h = recommendErvAirflow(totalAreaM2, H, peopleCount, ervMode === "none" ? "ceiling_supply_return" : ervMode);
  const airflowM3h = ervMode === "none" ? 0 : (s.hvac.ervAirflowM3h ?? recommendErvAirflow(totalAreaM2, H, peopleCount, ervMode));

  const supplySegments: ErvDuctSegment[] = [];
  const returnSegments: ErvDuctSegment[] = [];
  const terminals: ErvTerminal[] = [];
  const beamCrossings: ErvBeamCrossing[] = [];
  let ervHost: ErvPlan["host"];

  if (ervMode !== "none") {
    // Select ERV host ceiling room: user override -> balcony -> kitchen -> bathroom -> first room
    const preferredHost =
      (s.hvac.ervHostRoomId ? roomById.get(s.hvac.ervHostRoomId) : undefined) ??
      fp.rooms.find((r) => r.kind === "balcony" && r.id !== s.shelterRoomId) ??
      fp.rooms.find((r) => r.kind === "kitchen" && r.id !== s.shelterRoomId) ??
      fp.rooms.find((r) => r.kind === "bathroom" && r.id !== s.shelterRoomId) ??
      fp.rooms.find((r) => r.id !== s.shelterRoomId);

    if (preferredHost) {
      const hostWalls = idx.byRoom.get(preferredHost.id) ?? [];
      const extWall = [...hostWalls].sort((a, b) => b.exterior - a.exterior || b.len - a.len)[0];
      const hostCenter2D = roomInterior(preferredHost.polygon);
      const isWallMounted = ervMode === "wall_mounted";
      const hostY = isWallMounted ? 1.55 : r3(H - 0.16);
      const hostW = isWallMounted ? 0.36 : 0.72;
      const hostD = isWallMounted ? 0.22 : 0.56;
      const hostH = isWallMounted ? 0.62 : 0.24;

      const hostCenter: P3 = extWall
        ? {
            x: r3(along(extWall, extWall.len * 0.5).x + extWall.n.x * (isWallMounted ? 0.14 : Math.min(0.45, Math.max(0.32, dist(along(extWall, extWall.len * 0.5), hostCenter2D) * 0.55)))),
            y: hostY,
            z: r3(along(extWall, extWall.len * 0.5).z + extWall.n.z * (isWallMounted ? 0.14 : Math.min(0.45, Math.max(0.32, dist(along(extWall, extWall.len * 0.5), hostCenter2D) * 0.55)))),
          }
        : { x: r3(hostCenter2D.x), y: hostY, z: r3(hostCenter2D.z) };
      const hostRotY = extWall ? Math.atan2(extWall.n.x, extWall.n.z) : 0;

      // Outdoor intake & exhaust ports on exterior wall (check >= 1.5m separation to prevent short-circuiting)
      const spacingSpan = extWall ? Math.min(Math.max(1.55, extWall.len * 0.65), Math.max(0.9, extWall.len - 0.3)) : 1.6;
      const sMid = extWall ? extWall.len * 0.5 : 0;
      const intake2D = extWall ? along(extWall, Math.max(0.15, sMid - spacingSpan / 2)) : { x: hostCenter.x - 0.8, z: hostCenter.z };
      const exhaust2D = extWall ? along(extWall, Math.min(extWall.len - 0.15, sMid + spacingSpan / 2)) : { x: hostCenter.x + 0.8, z: hostCenter.z };
      const outdoorIntake: P3 = { x: r3(intake2D.x), y: hostY, z: r3(intake2D.z) };
      const outdoorExhaust: P3 = { x: r3(exhaust2D.x), y: hostY, z: r3(exhaust2D.z) };
      const outdoorSpacingM = r1(dist(intake2D, exhaust2D));
      const outdoorSpacingOk = outdoorSpacingM >= 1.5;

      ervHost = {
        roomId: preferredHost.id,
        roomName: preferredHost.name,
        center: hostCenter,
        rotY: hostRotY,
        widthM: hostW,
        depthM: hostD,
        heightM: hostH,
        outdoorIntake,
        outdoorExhaust,
        outdoorSpacingM,
        outdoorSpacingOk,
      };

      terminals.push(
        {
          id: "erv-outdoor-intake",
          kind: "outdoor_intake",
          roomId: preferredHost.id,
          roomName: preferredHost.name,
          at: outdoorIntake,
          mount: "wall",
          airflowM3h,
        },
        {
          id: "erv-outdoor-exhaust",
          kind: "outdoor_exhaust",
          roomId: preferredHost.id,
          roomName: preferredHost.name,
          at: outdoorExhaust,
          mount: "wall",
          airflowM3h,
        },
      );

      if (!outdoorSpacingOk && !isWallMounted) {
        collisions.push({
          id: "erv-outdoor-spacing-warn",
          severity: "warn",
          code: "erv_outdoor_spacing",
          roomId: preferredHost.id,
          roomName: preferredHost.name,
          at: outdoorIntake,
          title: tr("ERV Outdoor Intake/Exhaust Spacing < 1.5m", "新风室外进排风口间距不足 1.5m", "新風室外進排風口間距不足 1.5m", "給排気屋外フード離隔1.5m未満"),
          detail: tr(
            `Outdoor intake & exhaust ports in ${preferredHost.name.en} are ${outdoorSpacingM} m apart (< 1.5 m). Separate by ≥1.5 m or route exhaust around a corner to avoid stale-air short-circuiting.`,
            `「${preferredHost.name["zh-Hans"]}」外墙新风进风口与排风口间距仅 ${outdoorSpacingM}m（规范建议 ≥1.5m），建议拉开间距或分置相邻外墙拐角，防止废气回吸短路。`,
            `「${preferredHost.name["zh-Hant"]}」進排風口間距僅 ${outdoorSpacingM}m（建議 ≥1.5m），防廢氣回吸短路。`,
            `屋外給気・排気フード間隔が ${outdoorSpacingM}m です。ショートサーキット防止のため1.5m以上離してください。`,
          ),
        });
      }

      if (!isWallMounted) {
        const isFloorSupply = ervMode === "floor_supply_ceiling_return";
        const supplyY = isFloorSupply ? 0.045 : r3(H - 0.19);
        const returnY = r3(H - 0.25);
        const supplyDia = isFloorSupply ? 75 : 110;

        // Route ducts through central living/corridor spine to every bedroom + living room
        const livingRoom = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
        const spine2D = livingRoom ? roomInterior(livingRoom.polygon) : hostCenter2D;
        const supplyRooms = fp.rooms.filter(
          (r) => r.id !== s.shelterRoomId && (r.kind === "living" || r.kind === "bedroom" || r.kind === "study" || r.kind === "dining"),
        );
        const returnRooms = fp.rooms.filter(
          (r) => r.id !== s.shelterRoomId && (r.kind === "living" || r.kind === "dining" || r.kind === "genkan"),
        );
        const effectiveReturnRooms = returnRooms.length ? returnRooms : supplyRooms.slice(0, 1);

        // Main supply trunk from ERV host to central spine (and drop to floor if floor_supply)
        const hostSupplyStart: P3 = { x: hostCenter.x, y: supplyY, z: hostCenter.z };
        if (isFloorSupply) {
          supplySegments.push({
            a: hostCenter,
            b: hostSupplyStart,
            diameterMm: 110,
            flat: true,
            kind: "supply",
            roomId: preferredHost.id,
          });
        }
        const spineSupply: P3 = { x: r3(spine2D.x), y: supplyY, z: r3(spine2D.z) };
        const trunkElbow: P3 = { x: r3(spine2D.x), y: supplyY, z: r3(hostCenter.z) };
        supplySegments.push(
          { a: hostSupplyStart, b: trunkElbow, diameterMm: 160, flat: isFloorSupply, kind: "supply", roomId: preferredHost.id },
          { a: trunkElbow, b: spineSupply, diameterMm: 160, flat: isFloorSupply, kind: "supply", roomId: livingRoom?.id },
        );

        const perRoomSupply = supplyRooms.length ? Math.round(airflowM3h / supplyRooms.length) : airflowM3h;
        for (const r of supplyRooms) {
          const c = roomInterior(r.polygon);
          // Offset supply terminal slightly toward window / far side of room for cross-ventilation
          const target2D: Pt = { x: r3(c.x + 0.25), z: r3(c.z + 0.15) };
          const termPt2D = pointInPolygon(target2D, r.polygon) ? target2D : c;
          const termP3: P3 = { x: r3(termPt2D.x), y: supplyY, z: r3(termPt2D.z) };
          const elbowP3: P3 = { x: r3(termPt2D.x), y: supplyY, z: r3(spineSupply.z) };
          if (dist(spineSupply, elbowP3) > 0.08) {
            supplySegments.push({ a: spineSupply, b: elbowP3, diameterMm: supplyDia, flat: isFloorSupply, kind: "supply", roomId: r.id });
          }
          if (dist(elbowP3, termP3) > 0.08) {
            supplySegments.push({ a: elbowP3, b: termP3, diameterMm: supplyDia, flat: isFloorSupply, kind: "supply", roomId: r.id });
          }
          terminals.push({
            id: `erv-sup-${r.id}`,
            kind: "supply",
            roomId: r.id,
            roomName: r.name,
            at: termP3,
            mount: isFloorSupply ? "floor" : "ceiling",
            airflowM3h: perRoomSupply,
          });
        }

        // Return/exhaust ducts (always ceiling-routed, warm orange)
        const hostReturnStart: P3 = { x: r3(hostCenter.x + 0.14), y: returnY, z: r3(hostCenter.z + 0.1) };
        const perRoomReturn = Math.round(airflowM3h / Math.max(1, effectiveReturnRooms.length));
        for (const r of effectiveReturnRooms) {
          const c = roomInterior(r.polygon);
          const ret2D: Pt = { x: r3(c.x - 0.35), z: r3(c.z - 0.22) };
          const pt2D = pointInPolygon(ret2D, r.polygon) ? ret2D : c;
          const termP3: P3 = { x: r3(pt2D.x), y: returnY, z: r3(pt2D.z) };
          const elbowP3: P3 = { x: r3(hostReturnStart.x), y: returnY, z: r3(pt2D.z) };
          if (dist(hostReturnStart, elbowP3) > 0.08) {
            returnSegments.push({ a: hostReturnStart, b: elbowP3, diameterMm: 160, kind: "return", roomId: r.id });
          }
          if (dist(elbowP3, termP3) > 0.08) {
            returnSegments.push({ a: elbowP3, b: termP3, diameterMm: 110, kind: "return", roomId: r.id });
          }
          terminals.push({
            id: `erv-ret-${r.id}`,
            kind: "return",
            roomId: r.id,
            roomName: r.name,
            at: termP3,
            mount: "ceiling",
            airflowM3h: perRoomReturn,
          });
        }

        // Detect beam-crossing / partition-lintel penetration nodes wherever ceiling ERV ducts cross shared walls
        const seenCrossKeys = new Set<string>();
        const allCeilingDucts = [...supplySegments.filter((seg) => !seg.flat), ...returnSegments];
        for (const seg of allCeilingDucts) {
          for (const sp of idx.shared) {
            const wallA = sp.a;
            const wa = along(wallA, sp.s0);
            const wb = along(wallA, sp.s1);
            const hit = segmentsIntersect2D(seg.a, seg.b, wa, wb);
            if (!hit) continue;
            const key = `${Math.round(hit.x * 4)},${Math.round(hit.z * 4)},${seg.kind}`;
            if (seenCrossKeys.has(key)) continue;
            seenCrossKeys.add(key);
            const adapterType = seg.diameterMm >= 160 ? "over_beam_adapter" : "beam_sleeve";
            const fromRoom = roomById.get(sp.a.roomId);
            const toRoom = roomById.get(sp.b.roomId);
            const nodeAt: P3 = { x: hit.x, y: r3((seg.a.y + seg.b.y) / 2), z: hit.z };
            const bcId = `erv-beam-${beamCrossings.length + 1}`;
            const label =
              adapterType === "over_beam_adapter"
                ? tr("Over-beam flat adapter", "过梁器节点 (扁管绕梁)", "過樑器節點", "梁下フラット変換")
                : tr(`Beam core sleeve Ø${seg.diameterMm}`, `穿梁打孔节点 Ø${seg.diameterMm}`, `穿樑打孔 Ø${seg.diameterMm}`, `梁貫通スリーブ Ø${seg.diameterMm}`);
            const warning = tr(
              `ERV ${seg.kind} duct (Ø${seg.diameterMm} mm) crosses between ${fromRoom?.name.en ?? sp.a.roomId} & ${toRoom?.name.en ?? sp.b.roomId}. Verify beam depth with property management — NEVER cut main rebar; use an over-beam adapter if beam is structural!`,
              `新风${seg.kind === "supply" ? "送风" : "回风"}管（Ø${seg.diameterMm}mm）跨越「${fromRoom?.name["zh-Hans"] ?? sp.a.roomId} ↔ ${toRoom?.name["zh-Hans"] ?? sp.b.roomId}」隔墙梁位！务必向物业核实结构梁高、严禁切断主筋，孔距梁底≥100mm或改用扁管过梁器绕梁。`,
              `新風管（Ø${seg.diameterMm}mm）跨越「${fromRoom?.name["zh-Hant"] ?? sp.a.roomId} ↔ ${toRoom?.name["zh-Hant"] ?? sp.b.roomId}」樑位，嚴禁切斷主筋，建議改用過樑器。`,
              `換気ダクト（Ø${seg.diameterMm}mm）が部屋間梁を横断します。主筋切断厳禁・梁高確認または過梁アダプターを使用してください。`,
            );
            beamCrossings.push({
              id: bcId,
              at: nodeAt,
              fromRoomId: sp.a.roomId,
              toRoomId: sp.b.roomId,
              ductKind: seg.kind,
              diameterMm: seg.diameterMm,
              adapterType,
              label,
              warning,
            });
            collisions.push({
              id: `clash-${bcId}`,
              severity: "warn",
              code: "erv_beam_crossing",
              roomId: sp.a.roomId,
              roomName: fromRoom?.name ?? tr(sp.a.roomId, sp.a.roomId, sp.a.roomId, sp.a.roomId),
              at: nodeAt,
              title: label,
              detail: warning,
            });
          }
        }

        // Cross-duct headroom clash check: ERV ceiling duct crossing Central AC indoor unit soffit
        if (acUnits.length && ervMode === "ceiling_supply_return") {
          for (const unit of acUnits) {
            const crossedDuct = allCeilingDucts.find((seg) => {
              const mid = { x: (seg.a.x + seg.b.x) / 2, z: (seg.a.z + seg.b.z) / 2 };
              return dist(mid, unit.center) < Math.max(unit.soffit.widthM, unit.soffit.depthM) * 0.72;
            });
            if (crossedDuct) {
              const combinedMm = unit.heightMm + crossedDuct.diameterMm + 40;
              if (combinedMm > ceilingDropMm + 20) {
                collisions.push({
                  id: `erv-ac-clash-${unit.id}`,
                  severity: "risk",
                  code: "erv_ac_duct_clash",
                  roomId: unit.roomId,
                  roomName: unit.roomName,
                  at: unit.center,
                  title: tr("ERV Duct vs Central AC Headroom Clash", "新风管道与中央空调内机交叉净高冲突", "新風管與中央冷氣交叉淨高衝突", "換気ダクトと空調内機の高さ干渉"),
                  detail: tr(
                    `ERV Ø${crossedDuct.diameterMm}mm duct overlaps ${unit.roomName.en} AC soffit (${unit.heightMm}mm): combined stack needs ~${combinedMm}mm vs ${ceilingDropMm}mm drop. Switch ERV to floor-supply flat duct or route around AC unit!`,
                    `「${unit.roomName["zh-Hans"]}」新风管（Ø${crossedDuct.diameterMm}mm）与中央空调内机（厚 ${unit.heightMm}mm）在吊顶交叉，叠高需 ${combinedMm}mm（当前下吊 ${ceilingDropMm}mm）！建议错位绕行、换扁管或改用「地送顶回」新风。`,
                    `「${unit.roomName["zh-Hant"]}」新風管與中央冷氣交叉叠高需 ${combinedMm}mm（目前下吊 ${ceilingDropMm}mm），建議改位或轉地送頂回。`,
                    `${unit.roomName.ja}で換気ダクトと空調内機が交差（必要懐${combinedMm}mm vs 現在${ceilingDropMm}mm）。迂回または床吹出方式を推奨します。`,
                  ),
                });
              }
            }
          }
        }
      } else {
        // Wall-mounted ERV terminal inside living / host room
        terminals.push({
          id: `erv-wall-${preferredHost.id}`,
          kind: "supply",
          roomId: preferredHost.id,
          roomName: preferredHost.name,
          at: hostCenter,
          mount: "wall",
          airflowM3h,
        });
      }
    }
  }

  const segLen = (segs: ErvDuctSegment[]) =>
    r1(segs.reduce((sum, seg) => sum + Math.hypot(seg.a.x - seg.b.x, seg.a.y - seg.b.y, seg.a.z - seg.b.z), 0));
  const supplyDuctM = segLen(supplySegments);
  const returnDuctM = segLen(returnSegments);
  const totalDuctM = r1(supplyDuctM + returnDuctM);

  const erv: ErvPlan = {
    enabled: ervMode !== "none",
    mode: ervMode,
    recommendedAirflowM3h,
    airflowM3h,
    peopleCount,
    totalAreaM2,
    ...(ervHost ? { host: ervHost } : {}),
    supplySegments,
    returnSegments,
    terminals,
    beamCrossings,
    totals: {
      supplyDuctM,
      returnDuctM,
      totalDuctM,
      supplyGrilles: terminals.filter((t) => t.kind === "supply").length,
      returnGrilles: terminals.filter((t) => t.kind === "return").length,
      beamAdapters: beamCrossings.length,
    },
  };

  return {
    acType,
    isCentralAc,
    ceilingH: H,
    ceilingDropMm,
    acUnits,
    erv,
    collisions,
    totals: {
      acUnitCount: acUnits.length,
      totalCoolingKw: r1(acUnits.reduce((sum, u) => sum + u.coolingKw, 0)),
      totalHp: r1(acUnits.reduce((sum, u) => sum + u.hp, 0)),
      condensatePipeM: r1(acUnits.reduce((sum, u) => sum + u.condensateLengthM, 0)),
      ervDuctM: totalDuctM,
      ervGrilles: erv.totals.supplyGrilles + erv.totals.returnGrilles,
      beamCrossings: beamCrossings.length,
      riskCount: collisions.filter((c) => c.severity === "risk").length,
      warnCount: collisions.filter((c) => c.severity === "warn").length,
    },
  };
}
