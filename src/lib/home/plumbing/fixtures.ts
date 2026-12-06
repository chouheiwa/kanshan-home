// 水路点位推导（确定性规则，不靠模型）：由户型湿区房间（厨房、卫生间、阳台）和需求单推出冷热水与排水点位。
import type { CabinetSettings } from "../cabinet/types";
import { findItem } from "../catalog";
import { getEffectivePlacementSize } from "../furnitureSizing";
import { roomInterior } from "../geometry";
import { pointInPolygon } from "../layout";
import type { CatalogItem, Floorplan, I18n, Placement, Pt } from "../types";
import { tr } from "../electric/labels";
import type { ResolvedElectric } from "../electric/settings";
import { along, dist, doorsOf, project, toSegment, wallIndex, type Wall, type WallIndex } from "../electric/walls";
import { MEP_WALL_BOX_SPECS, findBestWallSpot, type MepWallBoxSpec } from "../mep/wallSpans";
import type { PlumbKind, PlumbSystem } from "./labels";

export type PlumbingFixtureContext = {
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  cabinets?: CabinetSettings | null;
};

export type PlumbFixture = {
  id: string;
  kind: PlumbKind;
  roomId: string;
  at: Pt;
  h: number; // 出水口 / 排水口标高（米）
  mount: "wall" | "floor";
  wall?: number;
  s?: number;
  systems: PlumbSystem[];
  drainDiameterMm?: 50 | 110;
  reason: I18n;
  /** Item #160: Manual/override metadata */
  source?: "auto" | "manual";
  manualPointId?: string;
  customLabel?: string;
  note?: string;
  overridden?: boolean;
};

const R = {
  sink: tr("Kitchen sink (cold, hot & DN50 waste under counter)", "厨房水槽（台下冷热水角阀 + DN50 排水）", "廚房星盆（枱底冷熱水角閥 + DN50 排水）", "キッチンシンク（給水・給湯・DN50排水）"),
  dishwasher: tr("Dishwasher cold inlet & shared DN50 drain beside sink", "洗碗机冷水口与排水，紧邻水槽", "洗碗碟機冷水口同排水，緊鄰星盆", "食洗機の給水・排水（シンク横）"),
  purifier: tr("Under-sink purifier cold tee & waste line", "水槽下净水器冷水三通与浓缩水排水", "星盆底濾水器冷水三通同排水", "シンク下浄水器の分岐給水・排水"),
  disposer: tr("Under-sink food waste disposer drain connection", "水槽下垃圾处理器排水接口", "星盆底廚餘機排水接口", "ディスポーザー排水接続"),
  basin: tr("Bathroom basin near the door side (cold, hot & DN50 drain)", "浴室洗手盆，靠门一侧（冷热水 + DN50 排水）", "浴室洗手盆，近門嗰邊（冷熱水 + DN50 排水）", "洗面台（入口側、給水・給湯・DN50排水）"),
  shower: tr("Shower mixer at the far end from the door (cold & hot, 1.1 m high)", "淋浴花洒，在离门最远一端（冷热水，离地 1.1m）", "淋浴花灑，喺離門最遠嗰邊（冷熱水，離地 1.1m）", "シャワー水栓（ドアから最も遠い側、高さ1.1m）"),
  showerDrain: tr("Shower floor drain (DN50 trap)", "淋浴区地漏（DN50 存水弯）", "淋浴區地漏（DN50 隔氣）", "シャワー床排水口（DN50トラップ）"),
  toilet: tr("Toilet cold angle valve & DN110 soil outlet", "马桶冷水角阀与 DN110 排污口", "坐廁冷水角閥同 DN110 排污口", "トイレ給水・DN110汚水管"),
  heater: tr("Water heater cold inlet & hot outlet manifold", "热水器冷水进水与热水总出口", "熱水爐冷水入水同熱水總出口", "給湯器の給水入口・給湯出口"),
  gasHeater: tr("Gas water heater (GB 55009 exterior flue, cold/hot/gas & optional zero-cold-water return, H=1.45 m)", "燃气热水器（GB 55009 强排直通室外，离地 1450mm，含冷热燃气及零冷水回水接口）", "燃氣熱水爐（GB 55009 強排直通室外，離地 1450mm）", "ガス給湯器（屋外強制排気・高さ1450mm）"),
  washer: tr("Washing machine cold tap (1.1 m) & DN50 drain", "洗衣机冷水龙头（离地 1.1m）与 DN50 排水", "洗衣機冷水龍頭（離地 1.1m）同 DN50 排水", "洗濯機水栓（高さ1.1m）とDN50排水"),
  balconyDrain: tr("Balcony / laundry floor drain (DN50)", "阳台 / 洗衣区地漏（DN50）", "露台 / 洗衣區地漏（DN50）", "バルコニー・洗濯場床排水口（DN50）"),
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function anchorWallForBox(
  cx: number,
  cz: number,
  d: number,
  rotDeg: number,
  walls: Wall[],
): { wall: Wall; s: number } | null {
  if (!walls.length) return null;
  const rad = (rotDeg * Math.PI) / 180;
  const back = { x: cx - (Math.sin(rad) * d) / 2, z: cz - (Math.cos(rad) * d) / 2 };
  let best: Wall | null = null;
  let bestD = 0.45;
  for (const w of walls) {
    const dd = toSegment(w, back);
    if (dd < bestD) {
      best = w;
      bestD = dd;
    }
  }
  if (!best) return null;
  const s = Math.max(0.25, Math.min(best.len - 0.25, project(best, { x: cx, z: cz }).s));
  return { wall: best, s };
}

export function plumbingFixtures(
  fp: Floorplan,
  s: ResolvedElectric,
  idx: WallIndex = wallIndex(fp),
  ctx?: PlumbingFixtureContext,
): PlumbFixture[] {
  const rooms = fp.rooms.filter((r) => r.id !== s.shelterRoomId);
  const wallsOf = (id: string) => idx.byRoom.get(id) ?? [];
  const doors = new Map(rooms.map((r) => [r.id, doorsOf(fp, idx, r.id)]));
  const hasHot = s.waterHeater !== "none";
  const out: PlumbFixture[] = [];
  let seq = 0;

  const lookupFn = ctx?.lookup ?? findItem;
  const placements = ctx?.placements ?? [];
  const cabinetItems = ctx?.cabinets?.items ?? [];

  const findPlacementAnchor = (roomId: string, wallList: Wall[], categories: string[]) => {
    for (const p of placements) {
      if (p.roomId !== roomId) continue;
      const it = lookupFn(p.itemId);
      if (!it || !categories.includes(it.category)) continue;
      const eff = getEffectivePlacementSize(p, it);
      const anchor = anchorWallForBox(p.x, p.z, eff.d, p.rot, wallList);
      if (anchor) return { ...anchor, p, eff };
    }
    return null;
  };

  const plumbSpecFor = (kind: PlumbKind): MepWallBoxSpec => {
    if (kind === "water_heater") {
      return s.waterHeater === "storage" ? MEP_WALL_BOX_SPECS.water_heater_storage : MEP_WALL_BOX_SPECS.water_heater_instant;
    }
    if (kind === "gas_heater") return MEP_WALL_BOX_SPECS.gas_heater;
    return MEP_WALL_BOX_SPECS.plumb_valve;
  };

  const wallPt = (
    kind: PlumbKind,
    wall: Wall,
    atS: number,
    h: number,
    systems: PlumbSystem[],
    reason: I18n,
    drainDiameterMm?: 50 | 110,
    fallbackWalls?: Wall[],
  ): PlumbFixture => {
    const spec = plumbSpecFor(kind);
    const roomWalls = fallbackWalls?.length ? fallbackWalls : wallsOf(wall.roomId);
    const candidates = [wall, ...roomWalls.filter((w) => w !== wall)];
    const spot = findBestWallSpot(fp, candidates, spec, {
      y: h,
      preferredWall: wall,
      preferredS: atS,
    });
    const hostWall = spot?.wall ?? wall;
    const clamped = spot ? spot.s : Math.max(0.2, Math.min(wall.len - 0.2, atS));
    const p = along(hostWall, clamped);
    const fx: PlumbFixture = {
      id: `w${++seq}`, kind, roomId: hostWall.roomId, at: { x: r3(p.x), z: r3(p.z) }, h, mount: "wall",
      wall: hostWall.index, s: r3(clamped), systems, reason,
      ...(drainDiameterMm ? { drainDiameterMm } : {}),
    };
    out.push(fx);
    return fx;
  };

  const floorPt = (kind: PlumbKind, roomId: string, at: Pt, systems: PlumbSystem[], reason: I18n, drainDiameterMm: 50 | 110 = 50): PlumbFixture => {
    const fx: PlumbFixture = {
      id: `w${++seq}`, kind, roomId, at: { x: r3(at.x), z: r3(at.z) }, h: 0.05, mount: "floor",
      systems, drainDiameterMm, reason,
    };
    out.push(fx);
    return fx;
  };

  // ---------- 厨房 ----------
  for (const r of rooms.filter((x) => x.kind === "kitchen")) {
    const roomWalls = wallsOf(r.id);
    const walls = roomWalls.filter((w) => w.len >= 1.2);
    const doorWalls = new Set(doors.get(r.id)!.map((d) => d.wall));
    const placedKitchen = findPlacementAnchor(r.id, roomWalls, ["kitchen_counter"]);
    const placedBaseCab = !placedKitchen
      ? (() => {
          const cab = cabinetItems.find((c) => c.roomId === r.id && c.kind === "kitchen_base" && c.worldPos);
          if (!cab?.worldPos) return null;
          return anchorWallForBox(cab.worldPos.x, cab.worldPos.z, cab.depthMm / 1000, cab.worldPos.rot, roomWalls);
        })()
      : null;
    const counter =
      placedKitchen?.wall ??
      placedBaseCab?.wall ??
      [...walls].sort((a, b) => (doorWalls.has(a) ? 1 : 0) - (doorWalls.has(b) ? 1 : 0) || b.len - a.len)[0] ??
      roomWalls[0];
    if (!counter) continue;
    const sinkS = placedKitchen?.s ?? placedBaseCab?.s ?? counter.len / 3;
    wallPt("sink", counter, sinkS, 0.5, hasHot ? ["cold", "hot", "drain"] : ["cold", "drain"], R.sink, 50);
    if (s.kitchen.includes("dishwasher")) wallPt("dishwasher", counter, sinkS - 0.4, 0.45, ["cold", "drain"], R.dishwasher, 50);
    if (s.kitchen.includes("purifier")) wallPt("purifier", counter, sinkS + 0.2, 0.45, ["cold", "drain"], R.purifier, 50);
    if (s.kitchen.includes("disposer")) wallPt("disposer", counter, sinkS + 0.35, 0.4, ["drain"], R.disposer, 50);
    // Gas water heater placed in kitchen (or ventilated balcony fallback below), NEVER inside enclosed bathroom (GB 55009)
    if (s.waterHeater === "gas" && !out.some((f) => f.kind === "gas_heater")) {
      const extWall = [...roomWalls].sort((a, b) => b.exterior - a.exterior || b.len - a.len)[0] ?? counter;
      const gasS = Math.max(0.35, Math.min(extWall.len - 0.35, extWall.len * 0.25));
      wallPt("gas_heater", extWall, gasS, 1.45, s.zeroColdWater ? ["cold", "hot", "recirc", "gas"] : ["cold", "hot", "gas"], R.gasHeater);
    }
  }

  // ---------- 卫生间 ----------
  for (const r of rooms.filter((x) => x.kind === "bathroom")) {
    const walls = wallsOf(r.id);
    if (!walls.length) continue;
    const door = doors.get(r.id)![0];
    const doorAt = door?.at ?? walls[0].a;
    const nonDoor = walls.filter((w) => w !== door?.wall);
    const candidates = nonDoor.length ? nonDoor : walls;

    // 1. 洗手盆：优先锚定实际摆放的浴室柜，否则选离门最近的非门墙
    const placedBasin = findPlacementAnchor(r.id, walls, ["bath_vanity"]);
    const basinWall =
      placedBasin?.wall ??
      [...candidates].sort((a, b) => dist(along(a, a.len / 2), doorAt) - dist(along(b, b.len / 2), doorAt))[0];
    const basinS =
      placedBasin?.s ??
      Math.max(0.35, Math.min(basinWall.len - 0.35, project(basinWall, doorAt).s));
    wallPt("basin", basinWall, basinS, 0.55, hasHot ? ["cold", "hot", "drain"] : ["cold", "drain"], R.basin, 50);

    // 2. 淋浴：优先锚定实际摆放的淋浴房，否则选离门最远的墙
    const placedShower = findPlacementAnchor(r.id, walls, ["shower_enclosure"]);
    const showerWall =
      placedShower?.wall ??
      [...candidates].sort((a, b) => dist(along(b, b.len / 2), doorAt) - dist(along(a, a.len / 2), doorAt))[0];
    const showerS = placedShower?.s ?? showerWall.len / 2;
    const showerFx = wallPt("shower", showerWall, showerS, 1.1, hasHot ? ["cold", "hot"] : ["cold"], R.shower, undefined, candidates);
    const actualShowerWall = walls.find((w) => w.index === showerFx.wall) ?? showerWall;
    const inside = roomInterior(r.polygon);
    const shPos = along(actualShowerWall, showerFx.s ?? showerS);
    const drainAt = placedShower
      ? { x: placedShower.p.x, z: placedShower.p.z }
      : { x: shPos.x + actualShowerWall.n.x * 0.35, z: shPos.z + actualShowerWall.n.z * 0.35 };
    floorPt("floor_drain", r.id, pointInPolygon(drainAt, r.polygon) ? drainAt : inside, ["drain"], R.showerDrain, 50);

    // 3. 马桶：优先锚定实际摆放的马桶，否则选第三面墙或洗手盆同墙另一侧
    const placedToilet = findPlacementAnchor(r.id, walls, ["toilet"]);
    const thirdWall = placedToilet?.wall ?? candidates.find((w) => w !== basinWall && w !== showerWall) ?? basinWall;
    const toiletS =
      placedToilet?.s ??
      (thirdWall === basinWall
        ? (basinS < thirdWall.len / 2 ? Math.min(thirdWall.len - 0.35, basinS + 0.75) : Math.max(0.35, basinS - 0.75))
        : thirdWall.len / 2);
    wallPt("toilet", thirdWall, toiletS, 0.25, ["cold", "drain"], R.toilet, 110, candidates);

    // 4. 热水器：电热水器放卫生间离门最远实墙高位（避开窗户与墙角）；燃气热水器严禁放卫生间（GB 55009）
    if (hasHot && s.waterHeater !== "gas") {
      const whWalls = [...walls].sort((a, b) => dist(along(b, b.len / 2), doorAt) - dist(along(a, a.len / 2), doorAt));
      wallPt("water_heater", whWalls[0], whWalls[0].len / 2, s.waterHeater === "storage" ? 1.9 : 1.75, ["cold", "hot"], R.heater, undefined, whWalls);
    }
  }

  // Fallback gas water heater on ventilated balcony if floorplan has no kitchen
  if (s.waterHeater === "gas" && !out.some((f) => f.kind === "gas_heater")) {
    const bal = rooms.find((x) => x.kind === "balcony");
    const balWalls = bal ? wallsOf(bal.id) : [];
    const extWall = [...balWalls].sort((a, b) => b.exterior - a.exterior || b.len - a.len)[0];
    if (extWall) {
      wallPt("gas_heater", extWall, extWall.len / 2, 1.45, s.zeroColdWater ? ["cold", "hot", "recirc", "gas"] : ["cold", "hot", "gas"], R.gasHeater);
    }
  }

  // ---------- 洗衣（和厨房相邻的阳台优先，其次任意阳台，否则厨房） ----------
  const kitchens = rooms.filter((x) => x.kind === "kitchen").map((x) => x.id);
  const balconies = rooms.filter((x) => x.kind === "balcony");
  const laundry = balconies.find((b) => idx.shared.some((sp) => (sp.a.roomId === b.id && kitchens.includes(sp.b.roomId)) || (sp.b.roomId === b.id && kitchens.includes(sp.a.roomId))))
    ?? balconies[0] ?? rooms.find((x) => x.kind === "kitchen");
  if (laundry && s.laundry.includes("washer")) {
    const doorWalls = new Set(doors.get(laundry.id)!.map((d) => d.wall));
    const wall = wallsOf(laundry.id).filter((w) => !doorWalls.has(w)).sort((a, b) => b.len - a.len)[0] ?? wallsOf(laundry.id)[0];
    if (wall) {
      wallPt("washer", wall, wall.len / 2, 1.1, ["cold", "drain"], R.washer, 50);
      const fd = { x: along(wall, wall.len / 2).x + wall.n.x * 0.35, z: along(wall, wall.len / 2).z + wall.n.z * 0.35 };
      if (laundry.kind === "balcony") floorPt("floor_drain", laundry.id, pointInPolygon(fd, laundry.polygon) ? fd : roomInterior(laundry.polygon), ["drain"], R.balconyDrain, 50);
    }
  }

  return out;
}
