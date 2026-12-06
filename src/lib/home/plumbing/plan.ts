// 水路自动设计入口（GB/T 50106-2010 / GB/T 50786-2012 与 5 区域水电规范）：零配置智能起点推断 → 热水树 RH(H-0.22m) + 冷水树 J(H-0.34m)「电上水下 + 热上冷下」+ 日本 さや管ヘッダー工法星型直达 + 连续重力坡度多立管排水树 W → 工程校验与材料汇总。
import type { CabinetSettings } from "../cabinet/types";
import { pointInPolygon } from "../layout";
import type { LevelsSettings } from "../levels/types";
import { buildMultiLevelRisers, type MepVerticalRiser } from "../mep/crossings";
import { resolveMepOrigins, type ResolvedOrigin } from "../mep/origins";
import { MEP_WALL_BOX_SPECS, clampWallBoxElevation, findBestWallSpotAcrossRooms } from "../mep/wallSpans";
import { resolveMepStandard, type MepPlumbingTopology, type MepRegionalStandard } from "../mep/standards";
import type { CatalogItem, ElectricSettings, Floorplan, I18n, MepRegionCode, Placement, Room, UtilityPoint } from "../types";
import { tr } from "../electric/labels";
import { applyPlumbingPointOverrides } from "../electric/overrides";
import type { P3 } from "../electric/routing";
import { resolveElectric, type ResolvedElectric } from "../electric/settings";
import { project, toSegment, wallIndex } from "../electric/walls";
import { plumbingFixtures, type PlumbFixture } from "./fixtures";
import { PLUMB_KIND_LABEL, PLUMB_SYSTEM_LABEL, type PlumbSystem } from "./labels";
import { buildPlumbNetwork, routeHeaderStar, routePlumbTree, shortestCost, type HeaderStarBranch } from "./routing";

export type PlumbRun = {
  id: string;
  system: PlumbSystem;
  originId: string;
  fixtures: string[];
  rooms: string[];
  pipeMm: number; // PPR 20/25、PEX-13A 或 PVC 主管径 50/110
  pipeSpec?: string; // 区域管材规格（如 WSD GA 2.0 无铅铜喉 / 青鞘 PEX-13A / PUB SS 636）
  topology?: MepPlumbingTopology; // branched_overhead | jp_header_star | sg_surface_boxup
  headerBranches?: HeaderStarBranch[]; // 仅日本 さや管ヘッダー工法：分水器直达每个点位的无接头星型支路
  lengthM: number;
  chaseM: number; // 墙面竖向开槽米数
  drain50M?: number; // 仅排水：按边精确统计的 DN50 支管长度
  drain110M?: number; // 仅排水：按边精确统计的 DN110 排污干管长度
  farthestM: number;
  fallMm?: number; // 仅排水：逐终端按 2%（DN50）/ 1.5%（DN110）算出的最大落差（mm）
  bends: number;
  tees: number;
  crossesDryRoom: boolean;
  unreached: string[];
  segments: { a: P3; b: P3; dn?: 50 | 110 }[];
};

export type PlumbIssue = {
  level: "info" | "warn" | "risk";
  code: string;
  message: I18n;
  runId?: string;
};

export type PlumbingPlan = {
  settings: ResolvedElectric;
  standardRegion: MepRegionCode;
  standard: MepRegionalStandard;
  supply?: PlumbFixture;
  /** Central cold/hot header manifold box when running Japan `さや管ヘッダー工法`. */
  headerBox?: PlumbFixture;
  stacks: PlumbFixture[];
  originsInferred: boolean;
  inferredOrigins: ResolvedOrigin[];
  fixtures: PlumbFixture[];
  runs: PlumbRun[];
  risers: MepVerticalRiser[];
  issues: PlumbIssue[];
  totals: {
    coldPipeM: number;
    hotPipeM: number;
    recircPipeM: number;
    gasPipeM: number;
    drain50M: number;
    drain110M: number;
    chaseM: number;
    angleValves: number;
    floorDrains: number;
    tees: number;
    elbows: number;
  };
};

export type PlumbingInput = {
  fp: Floorplan;
  utilityPoints?: UtilityPoint[];
  settings?: ElectricSettings;
  market: string;
  /** Optional explicit regional MEP standard override (CN/HK/MO/SG/JP/US/AU). */
  mepRegion?: MepRegionCode;
  /** Optional home name hint used only when country/market code is unrecognized. */
  homeName?: string;
  levels?: LevelsSettings | null;
  /** Defaults to true (zero-config auto-inferred origins). Pass false to require manual utilityPoints only. */
  autoInferOrigins?: boolean;
  /** Optional furniture placements & custom cabinets used to anchor sink/basin/toilet/shower positions. */
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  cabinets?: CabinetSettings | null;
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** GB/T 50106-2010 / GB/T 50786-2012: 电上水下 + 热上冷下（热水 RH 位于冷水管 J 上方 120mm，防冷管结露滴水） */
export const HOT_WATER_DROP_M = 0.22;
export const COLD_WATER_DROP_M = 0.34;
const WET_KINDS = new Set<Room["kind"]>(["bathroom", "kitchen", "balcony", "laundry"]);

function snapOrigin(fp: Floorplan, idx: ReturnType<typeof wallIndex>, pt: UtilityPoint, id: string, h: number, systems: PlumbSystem[], reason: I18n): PlumbFixture | null {
  let room = fp.rooms.find((r) => pointInPolygon(pt, r.polygon));
  let wall = room && [...(idx.byRoom.get(room.id) ?? [])].sort((a, b) => toSegment(a, pt) - toSegment(b, pt))[0];
  if (!room || !wall) {
    const allWalls = [...idx.byRoom.values()].flat().sort((a, b) => toSegment(a, pt) - toSegment(b, pt));
    const nearest = allWalls[0];
    if (nearest && toSegment(nearest, pt) <= 0.25) {
      wall = nearest;
      room = fp.rooms.find((r) => r.id === nearest.roomId);
    }
  }
  if (!room) return null;
  if (!wall) return { id, kind: pt.kind as "supply" | "stack", roomId: room.id, at: { x: pt.x, z: pt.z }, h, mount: "floor", systems, reason };
  const spec = pt.kind === "stack" ? MEP_WALL_BOX_SPECS.stack : MEP_WALL_BOX_SPECS.supply;
  const safeH = pt.kind === "stack" ? h : clampWallBoxElevation(h, spec.heightM);
  const otherRooms = fp.rooms.filter((r) => r.id !== room!.id && r.kind !== "void" && r.kind !== "courtyard");
  const spot = findBestWallSpotAcrossRooms(fp, idx, [room, ...otherRooms], spec, {
    y: pt.kind === "stack" ? spec.heightM / 2 : safeH,
    preferredWall: wall,
    preferredS: project(wall, pt).s,
    nearPt: pt,
  });
  const hostWall = spot?.wall ?? wall;
  const s = spot ? spot.s : Math.max(0.15, Math.min(wall.len - 0.15, project(wall, pt).s));
  return {
    id, kind: pt.kind as "supply" | "stack", roomId: hostWall.roomId, mount: "wall", wall: hostWall.index, s: Math.round(s * 1000) / 1000, h: safeH,
    at: { x: Math.round((hostWall.a.x + hostWall.u.x * s) * 1000) / 1000, z: Math.round((hostWall.a.z + hostWall.u.z * s) * 1000) / 1000 },
    systems, reason,
  };
}

function originToPlumbFixture(o: ResolvedOrigin, id: string, systems: PlumbSystem[]): PlumbFixture {
  return {
    id,
    kind: o.kind === "stack" ? "stack" : "supply",
    roomId: o.roomId,
    at: { x: o.x, z: o.z },
    h: o.h,
    mount: o.wallIndex !== undefined ? "wall" : "floor",
    wall: o.wallIndex,
    s: o.s,
    systems,
    reason: o.reason,
  };
}

function computeChaseM(segments: { a: P3; b: P3 }[]): number {
  let sum = 0;
  for (const seg of segments) {
    const hDist = Math.hypot(seg.a.x - seg.b.x, seg.a.z - seg.b.z);
    const vDist = Math.abs(seg.a.y - seg.b.y);
    if (hDist < 0.03 && vDist > 0.02) sum += vDist;
  }
  return r1(sum);
}

export function plumbingPlan(input: PlumbingInput): PlumbingPlan {
  const { fp, market, levels } = input;
  const autoInfer = input.autoInferOrigins !== false;
  const effectiveRegionCode = input.mepRegion ?? input.settings?.mepStandard;
  const standard = resolveMepStandard(effectiveRegionCode ?? market, input.homeName);
  const effectiveSettingsInput = effectiveRegionCode
    ? { ...input.settings, mepStandard: effectiveRegionCode } as ElectricSettings
    : input.settings;
  const s = resolveElectric(effectiveSettingsInput, fp, effectiveRegionCode ?? market);
  const idx = wallIndex(fp);
  const baseFixtures = plumbingFixtures(fp, s, idx, {
    placements: input.placements,
    lookup: input.lookup,
    cabinets: input.cabinets,
  });
  const fixtures = applyPlumbingPointOverrides(fp, idx, baseFixtures, s);
  const issues: PlumbIssue[] = [];
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const roomName = (id: string) => roomById.get(id)?.name ?? tr(id, id, id, id);
  const isJpHeader = standard.plumbingTopology === "jp_header_star";

  const resolved = resolveMepOrigins(fp, input.utilityPoints, levels, { shelterRoomId: s.shelterRoomId });
  const markedSupply = input.utilityPoints?.find((p) => p.kind === "supply");
  const markedStacks = (input.utilityPoints ?? []).filter((p) => p.kind === "stack");

  let supply: PlumbFixture | undefined;
  let stacks: PlumbFixture[];
  const inferredOrigins: ResolvedOrigin[] = [];

  if (autoInfer) {
    supply = resolved.supply ? originToPlumbFixture(resolved.supply, "supply", ["cold"]) : undefined;
    stacks = resolved.stacks.map((st, i) => originToPlumbFixture(st, `stack-${i + 1}`, ["drain"]));
    if (resolved.supply?.inferred) inferredOrigins.push(resolved.supply);
    for (const st of resolved.stacks) if (st.inferred) inferredOrigins.push(st);
  } else {
    supply = markedSupply
      ? snapOrigin(fp, idx, markedSupply, "supply", 0.5, ["cold"], tr("Existing water inlet (marked by you)", "现有主进水口（你标的位置）", "現有主入水口（你標嘅位置）", "既存の給水元栓（指定位置）")) ?? undefined
      : undefined;
    stacks = markedStacks
      .map((pt, i) => snapOrigin(fp, idx, pt, `stack-${i + 1}`, 0.05, ["drain"], tr(`Drain stack #${i + 1} (marked by you)`, `排水立管 #${i + 1}（你标的位置）`, `排水立管 #${i + 1}（你標嘅位置）`, `排水立管 #${i + 1}（指定位置）`)))
      .filter((x): x is PlumbFixture => !!x);
  }

  const originsInferred = inferredOrigins.length > 0;
  if (originsInferred) {
    issues.push({
      level: "info",
      code: "inferred_origins",
      message: tr(
        "Water inlet & drain stack origins were auto-inferred from wet-zone geometry — click in Water & electrical to calibrate.",
        "已智能推断总给水阀与主排污立管位置，可在「水电走线」中点击校准。",
        "已智能推斷總給水閥同主排污立管位置，可喺「水電走線」點擊校準。",
        "給水元栓・排水立管を水回り形状から自動推定しました。「給排水・電気」で調整可能です。",
      ),
    });
  }

  if (!supply) {
    issues.push({ level: "warn", code: "no_supply", message: tr(
      "Mark the existing water inlet in Water & electrical to route cold & hot pipes. Fixtures below are a draft without routes.",
      "在「水电走线」里标出现有进水口后才能自动布设冷热水管。下面的用水点先按草案列出。",
      "喺「水電走線」標出現有入水口先可以自動排冷熱水管。下面嘅用水點暫時係草案。",
      "「給排水・電気」で既存の給水口を指定すると給水・給湯配管を作成します。以下は経路なしの案です。",
    ) });
  }
  if (!stacks.length) {
    issues.push({ level: "warn", code: "no_stack", message: tr(
      "Mark one or more existing drain stacks in Water & electrical to calculate gravity drainage routes and slopes.",
      "在「水电走线」里标出一根或多根现有排水立管，才能自动计算排水走向与坡度落差。",
      "喺「水電走線」標出一條或多條現有排水立管，先可以自動計算排水走向同坡度落差。",
      "「給排水・電気」で1本以上の既存排水立管を指定すると排水ルートと勾配を計算します。",
    ) });
  }
  if (supply && supply.roomId === s.shelterRoomId) {
    issues.push({ level: "risk", code: "supply_in_shelter", message: tr(
      "Water inlet is marked inside the household shelter. Move it out of the shelter.",
      "进水口标在防空房内，防空房不能走管。请核对位置。",
      "入水口標咗喺防空房入面，防空房唔可以走喉。請核對位置。",
      "給水口がシェルター内に指定されています。位置を確認してください。",
    ) });
  }
  for (const st of stacks) {
    if (st.roomId === s.shelterRoomId) {
      issues.push({ level: "risk", code: "stack_in_shelter", message: tr(
        "A drain stack is marked inside the household shelter. Check the stack position.",
        "排水立管标在防空房内，防空房不能走管。请核对位置。",
        "排水立管標咗喺防空房入面，防空房唔可以走喉。請核對位置。",
        "排水立管がシェルター内に指定されています。位置を確認してください。",
      ) });
    }
  }

  const runs: PlumbRun[] = [];
  const H = s.ceilingH;
  // Universal physics invariants across ALL 5 regions (GB/T 50106-2010 / GB/T 50786-2012):
  // - 电上水下: Overhead power (H - 0.045..0.18m) > Hot water RH (H - 0.22m) > Cold water J (H - 0.34m)
  // - 热上冷下: HOT_BAND_Y (H - 0.22m) is ALWAYS strictly above COLD_BAND_Y (H - 0.34m) by 120mm!
  const HOT_BAND_Y = r3(H - HOT_WATER_DROP_M);
  const COLD_BAND_Y = r3(H - COLD_WATER_DROP_M);
  const headerBox = isJpHeader ? supply : undefined;

  // 1. 冷水系统 J（电上水下 + 热上冷下：冷水位于 H - 0.34m，距墙 0.12m，混水阀竖管右移 +75mm「右冷」；日本采用 さや管ヘッダー工法 星型无接头直达）
  const coldTargets = fixtures.filter((f) => f.systems.includes("cold"));
  if (supply && coldTargets.length && supply.roomId !== s.shelterRoomId) {
    const net = buildPlumbNetwork(fp, idx, [supply, ...coldTargets], {
      bandY: COLD_BAND_Y,
      insetM: 0.12,
      shelter: s.shelterRoomId,
      mixerSide: "cold",
    });
    const root = net.deviceNode.get(supply.id)!;
    const terms = coldTargets.map((f) => net.deviceNode.get(f.id)).filter((n): n is number => n !== undefined);
    if (isJpHeader) {
      const star = routeHeaderStar(net, root, terms, { bandY: COLD_BAND_Y });
      const reachedIds = new Set([...star.reached].map((n) => net.nodes[n].device));
      const unreached = coldTargets.filter((f) => !reachedIds.has(f.id)).map((f) => f.id);
      runs.push({
        id: "P-COLD-HDR",
        system: "cold",
        originId: supply.id,
        fixtures: coldTargets.map((f) => f.id),
        rooms: star.rooms,
        pipeMm: 13,
        pipeSpec: standard.plumbingPipeSpec.cold,
        topology: "jp_header_star",
        headerBranches: star.branches,
        lengthM: r1(star.lengthM),
        chaseM: 0, // Timber wall cavity / ceiling plenum — no masonry wall chasing
        farthestM: r1(star.farthestM),
        bends: star.bends,
        tees: 0, // Zero mid-wall tees in さや管ヘッダー工法
        crossesDryRoom: false,
        unreached,
        segments: star.segments,
      });
    } else {
      const tree = routePlumbTree(net, root, terms);
      const reachedIds = new Set([...tree.reached].map((n) => net.nodes[n].device));
      const unreached = coldTargets.filter((f) => !reachedIds.has(f.id)).map((f) => f.id);
      runs.push({
        id: "P-COLD",
        system: "cold",
        originId: supply.id,
        fixtures: coldTargets.map((f) => f.id),
        rooms: tree.rooms,
        pipeMm: standard.region === "HK" || standard.region === "SG" ? 22 : 25,
        pipeSpec: standard.plumbingPipeSpec.cold,
        topology: standard.plumbingTopology,
        lengthM: r1(tree.lengthM),
        chaseM: standard.wallChasingAllowed ? computeChaseM(tree.segments) : 0,
        farthestM: r1(tree.farthestM),
        bends: tree.bends,
        tees: tree.junctions,
        crossesDryRoom: false,
        unreached,
        segments: tree.segments,
      });
    }
  }

  // 2. 热水系统 RH（以热水器/燃气热水器/分水器为起点，严格遵循「电上水下 + 热上冷下」位于 H - 0.22m，距冷水管 120mm 垂直分离 + 平行偏移，混水阀左移 -75mm「左热」）
  const heaters = fixtures.filter((f) => f.kind === "water_heater" || f.kind === "gas_heater");
  const hotTargets = fixtures.filter((f) => f.kind !== "water_heater" && f.kind !== "gas_heater" && f.systems.includes("hot"));
  if (hotTargets.length && !heaters.length && s.waterHeater !== "none") {
    issues.push({ level: "warn", code: "no_heater", message: tr(
      `${hotTargets.length} hot-water fixture(s) need hot supply, but no bathroom was found to host a water heater. Consider an under-sink point-of-use heater in the kitchen.`,
      `有 ${hotTargets.length} 个热水用水点，但当前户型没有卫生间可放置热水器。建议在厨房水槽下配小厨宝或核对房间类型。`,
      `有 ${hotTargets.length} 個熱水點位，但目前戶型冇浴室放熱水爐。建議喺廚房星盆底加裝小廚寶或核對房間類型。`,
      `給湯器具が ${hotTargets.length} 箇所ありますが、給湯器を置く浴室がありません。キッチン下の小型電気温水器を検討してください。`,
    ) });
  }
  if (supply && supply.roomId !== s.shelterRoomId && heaters.length && hotTargets.length) {
    // In JP Header Plumbing, central Hot Header sits right beside the Cold Header Box (`supply`) so all
    // dedicated pink-sleeved hot PEX lines radiate cleanly from the central Header Box with zero mid-wall tees.
    const hotOrigins = isJpHeader ? [supply] : heaters;
    const net = buildPlumbNetwork(fp, idx, [...hotOrigins, ...hotTargets], {
      bandY: HOT_BAND_Y,
      insetM: 0.08,
      shelter: s.shelterRoomId,
      mixerSide: "hot",
    });
    const heaterCosts = hotOrigins.map((h) => ({ h, dists: shortestCost(net, net.deviceNode.get(h.id)!) }));
    const byHeater = new Map<string, PlumbFixture[]>();
    for (const f of hotTargets) {
      const node = net.deviceNode.get(f.id);
      if (node === undefined) continue;
      const best = [...heaterCosts].sort((a, b) => a.dists[node] - b.dists[node])[0];
      byHeater.set(best.h.id, [...(byHeater.get(best.h.id) ?? []), f]);
    }
    let hi = 0;
    for (const h of hotOrigins) {
      const group = byHeater.get(h.id) ?? [];
      if (!group.length) continue;
      hi++;
      const root = net.deviceNode.get(h.id)!;
      const terms = group.map((f) => net.deviceNode.get(f.id)!);
      if (isJpHeader) {
        const star = routeHeaderStar(net, root, terms, { bandY: HOT_BAND_Y });
        const reachedIds = new Set([...star.reached].map((n) => net.nodes[n].device));
        const unreached = group.filter((f) => !reachedIds.has(f.id)).map((f) => f.id);
        const runId = "P-HOT-HDR";
        runs.push({
          id: runId,
          system: "hot",
          originId: h.id,
          fixtures: group.map((f) => f.id),
          rooms: star.rooms,
          pipeMm: 13,
          pipeSpec: standard.plumbingPipeSpec.hot,
          topology: "jp_header_star",
          headerBranches: star.branches,
          lengthM: r1(star.lengthM),
          chaseM: 0,
          farthestM: r1(star.farthestM),
          bends: star.bends,
          tees: 0, // Zero mid-wall tees in さや管ヘッダー工法
          crossesDryRoom: false,
          unreached,
          segments: star.segments,
        });
      } else {
        const tree = routePlumbTree(net, root, terms);
        const reachedIds = new Set([...tree.reached].map((n) => net.nodes[n].device));
        const unreached = group.filter((f) => !reachedIds.has(f.id)).map((f) => f.id);
        const runId = hotOrigins.length > 1 ? `P-HOT-${hi}` : "P-HOT";
        runs.push({
          id: runId,
          system: "hot",
          originId: h.id,
          fixtures: group.map((f) => f.id),
          rooms: tree.rooms,
          pipeMm: standard.region === "HK" || standard.region === "SG" ? 15 : 20,
          pipeSpec: standard.plumbingPipeSpec.hot,
          topology: standard.plumbingTopology,
          lengthM: r1(tree.lengthM),
          chaseM: standard.wallChasingAllowed ? computeChaseM(tree.segments) : 0,
          farthestM: r1(tree.farthestM),
          bends: tree.bends,
          tees: tree.junctions,
          crossesDryRoom: false,
          unreached,
          segments: tree.segments,
        });
        if (tree.farthestM > 12 && !s.zeroColdWater) {
          issues.push({ level: "info", code: "hot_long", runId, message: tr(
            `${runId}: farthest hot-water run is ${r1(tree.farthestM)} m (> 12 m). Expect a wait for hot water; consider a recirculation loop or point-of-use heater.`,
            `${runId}：最远热水支管 ${r1(tree.farthestM)} m（超过 12m），放热水等待时间较长，可考虑加回水循环或厨房小厨宝。`,
            `${runId}：最遠熱水支喉 ${r1(tree.farthestM)} m（超過 12m），等熱水時間會較長，可考慮加回水循環或者小廚寶。`,
            `${runId}：最遠給湯配管が ${r1(tree.farthestM)} m（12m超）です。お湯が出るまで時間がかかるため循環回路や小型給湯器の併用を検討してください。`,
          ) });
        }
      }
    }

    // 2b. Item #160: 零冷水回水管（燃气热水器 + zeroColdWater 时，从最远端用水点回水至燃气热水器，位于 H - 0.26m 暖橙色回水管）
    const gasHeater = heaters.find((h) => h.kind === "gas_heater");
    if (gasHeater && s.zeroColdWater && hotTargets.length) {
      const recircBandY = r3(H - 0.26);
      const rNet = buildPlumbNetwork(fp, idx, [gasHeater, ...hotTargets], {
        bandY: recircBandY,
        insetM: 0.1,
        shelter: s.shelterRoomId,
        mixerSide: "hot",
      });
      const rRoot = rNet.deviceNode.get(gasHeater.id);
      if (rRoot !== undefined) {
        const dists = shortestCost(rNet, rRoot);
        const reachable = hotTargets
          .map((f) => ({ f, node: rNet.deviceNode.get(f.id) }))
          .filter((x): x is { f: PlumbFixture; node: number } => x.node !== undefined && Number.isFinite(dists[x.node]))
          .sort((a, b) => dists[b.node] - dists[a.node]);
        const farthest = reachable[0];
        if (farthest) {
          const rTree = routePlumbTree(rNet, rRoot, [farthest.node]);
          runs.push({
            id: "P-RECIRC",
            system: "recirc",
            originId: gasHeater.id,
            fixtures: [farthest.f.id],
            rooms: rTree.rooms,
            pipeMm: 20,
            pipeSpec: "PPR DN20 保温零冷水回水管 + 单向止回阀",
            topology: standard.plumbingTopology,
            lengthM: r1(rTree.lengthM),
            chaseM: standard.wallChasingAllowed ? computeChaseM(rTree.segments) : 0,
            farthestM: r1(rTree.farthestM),
            bends: rTree.bends,
            tees: Math.max(1, rTree.junctions),
            crossesDryRoom: false,
            unreached: [],
            segments: rTree.segments,
          });
          issues.push({
            level: "info",
            code: "zero_cold_water_active",
            runId: "P-RECIRC",
            message: tr(
              `Zero-cold-water loop (P-RECIRC, ${r1(rTree.lengthM)} m insulated PPR20) connects the farthest hot outlet in ${roomName(farthest.f.roomId).en} back to the gas water heater with a check valve.`,
              `已生成零冷水回水管路（P-RECIRC，约 ${r1(rTree.lengthM)} m 保温 PPR20）：由最远端「${roomName(farthest.f.roomId)["zh-Hans"]}」用水点回接至燃气热水器并配单向阀。`,
              `已生成零冷水回水管路（P-RECIRC，約 ${r1(rTree.lengthM)} m）：由最遠端「${roomName(farthest.f.roomId)["zh-Hant"]}」回接至燃氣熱水爐。`,
              `即湯循環ループ（P-RECIRC、約 ${r1(rTree.lengthM)} m）を最遠箇所からガス給湯器へ接続しました。`,
            ),
          });
        }
      }
    }
  }

  // 2c. Item #160: 燃气支管系统（GB 55009：明装镀锌管/不锈钢波纹管，厨房燃气立管至燃气热水器/燃气接口，绿色标识）
  const gasFixtures = fixtures.filter((f) => f.systems.includes("gas"));
  if (gasFixtures.length) {
    const kitchenRoom = fp.rooms.find((r) => r.kind === "kitchen") ?? roomById.get(gasFixtures[0].roomId);
    const gasOrigin = supply && supply.roomId === kitchenRoom?.id ? supply : gasFixtures[0];
    const gasTargets = gasFixtures.filter((f) => f.id !== gasOrigin.id);
    let gasSegments: { a: P3; b: P3 }[] = [];
    let gasLen = 0;
    let gasBends = 0;
    if (gasTargets.length) {
      const gNet = buildPlumbNetwork(fp, idx, [gasOrigin, ...gasTargets], {
        bandY: r3(Math.min(H - 0.16, 2.25)),
        insetM: 0.06,
        shelter: s.shelterRoomId,
      });
      const gRoot = gNet.deviceNode.get(gasOrigin.id);
      const gTerms = gasTargets.map((f) => gNet.deviceNode.get(f.id)).filter((n): n is number => n !== undefined);
      if (gRoot !== undefined && gTerms.length) {
        const gTree = routePlumbTree(gNet, gRoot, gTerms);
        gasSegments = gTree.segments;
        gasLen = r1(gTree.lengthM);
        gasBends = gTree.bends;
      }
    }
    // Always include a vertical exposed riser stub at the gas heater/valve so gas line is visible in 3D
    if (!gasSegments.length) {
      const f = gasFixtures[0];
      gasSegments = [
        { a: { x: f.at.x, y: 0.2, z: f.at.z }, b: { x: f.at.x, y: f.h, z: f.at.z } },
        { a: { x: f.at.x, y: f.h, z: f.at.z }, b: { x: f.at.x, y: Math.min(H - 0.18, f.h + 0.55), z: f.at.z } },
      ];
      gasLen = r1(Math.min(H - 0.18, f.h + 0.55) - 0.2);
    }
    runs.push({
      id: "P-GAS",
      system: "gas",
      originId: gasOrigin.id,
      fixtures: gasFixtures.map((f) => f.id),
      rooms: [...new Set(gasFixtures.map((f) => f.roomId))],
      pipeMm: 15,
      pipeSpec: "DN15 明装镀锌/不锈钢燃气波纹管 (GB 55009)",
      topology: standard.plumbingTopology,
      lengthM: gasLen,
      chaseM: 0, // GB 55009 strictly forbids concealing gas pipes in masonry chases
      farthestM: gasLen,
      bends: gasBends,
      tees: Math.max(0, gasFixtures.length - 1),
      crossesDryRoom: false,
      unreached: [],
      segments: gasSegments,
    });
    issues.push({
      level: "info",
      code: "gb55009_gas_piping",
      runId: "P-GAS",
      message: tr(
        "GB 55009 Gas Safety: gas pipes must remain exposed/accessible (no wall chasing), fitted with stainless corrugated hose & shutoff ball valve, plus ≥300×300 mm gas-meter access hatch.",
        "GB 55009 燃气规范：燃气管道严禁暗埋开槽，须采用明装镀锌管/不锈钢波纹管并配总球阀，橱柜严禁封死燃气表检修口（≥300×300mm）。",
        "GB 55009 燃氣規範：燃氣管嚴禁暗埋，須明裝不銹鋼波紋管並保留燃氣表檢修口。",
        "ガス配管は壁内埋設厳禁です。点検可能な露出配管およびメーター点検口を確保してください。",
      ),
    });
  }

  // 3. 排水系统（多立管支持：每个排水点自动选择最近可达立管，连续 1.5%–2.0% 重力降坡流向立管）
  const drainTargets = fixtures.filter((f) => f.systems.includes("drain"));
  const validStacks = stacks.filter((st) => st.roomId !== s.shelterRoomId);
  if (validStacks.length && drainTargets.length) {
    const net = buildPlumbNetwork(fp, idx, [...validStacks, ...drainTargets], {
      bandY: 0.04,
      insetM: 0.1,
      shelter: s.shelterRoomId,
      penalizeDryRooms: true,
    });
    const stackCosts = validStacks.map((st) => ({ st, dists: shortestCost(net, net.deviceNode.get(st.id)!) }));
    const byStack = new Map<string, PlumbFixture[]>();
    const unroutable: PlumbFixture[] = [];
    for (const f of drainTargets) {
      const node = net.deviceNode.get(f.id);
      if (node === undefined) { unroutable.push(f); continue; }
      const ranked = [...stackCosts].sort((a, b) => a.dists[node] - b.dists[node]);
      if (!Number.isFinite(ranked[0].dists[node])) { unroutable.push(f); continue; }
      byStack.set(ranked[0].st.id, [...(byStack.get(ranked[0].st.id) ?? []), f]);
    }
    let si = 0;
    for (const st of validStacks) {
      const group = byStack.get(st.id) ?? [];
      if (!group.length) continue;
      si++;
      const root = net.deviceNode.get(st.id)!;
      const terms = group.map((f) => net.deviceNode.get(f.id)!);
      const toiletNodeSet = new Set(group.filter((f) => f.kind === "toilet").map((f) => net.deviceNode.get(f.id)!));
      const tree = routePlumbTree(net, root, terms, toiletNodeSet);
      const reachedIds = new Set([...tree.reached].map((n) => net.nodes[n].device));
      const unreached = group.filter((f) => !reachedIds.has(f.id)).map((f) => f.id);
      const hasToilet = toiletNodeSet.size > 0;
      const fallMm = tree.maxFallMm;
      const dryRoomsCrossed = tree.rooms.filter((rid) => !WET_KINDS.has(roomById.get(rid)?.kind ?? "other"));
      const runId = validStacks.length > 1 ? `P-DRAIN-${si}` : "P-DRAIN";
      runs.push({
        id: runId,
        system: "drain",
        originId: st.id,
        fixtures: group.map((f) => f.id),
        rooms: tree.rooms,
        pipeMm: hasToilet ? 110 : 50,
        lengthM: r1(tree.lengthM),
        chaseM: computeChaseM(tree.segments),
        drain50M: r1(tree.drain50M),
        drain110M: r1(tree.drain110M),
        farthestM: r1(tree.farthestM),
        fallMm,
        bends: tree.bends,
        tees: tree.junctions,
        crossesDryRoom: dryRoomsCrossed.length > 0,
        unreached,
        segments: tree.segments,
      });

      const toilets = group.filter((f) => f.kind === "toilet");
      for (const toilet of toilets) {
        const tNode = net.deviceNode.get(toilet.id)!;
        const tTree = routePlumbTree(net, root, [tNode]);
        if (tTree.farthestM > 2.5) {
          issues.push({ level: "warn", code: "toilet_shift", runId, message: tr(
            `${runId}: toilet in ${roomName(toilet.roomId).en} is ${r1(tTree.farthestM)} m from the drain stack (> 2.5 m). Long horizontal DN110 runs risk clogging; keep the toilet near the stack or use a wall-hung / macerator unit.`,
            `${runId}：${roomName(toilet.roomId)["zh-Hans"]}马桶距离排水立管 ${r1(tTree.farthestM)} m（超过 2.5m），长距离横排容易堵塞，建议尽量靠近立管或改用墙排 / 污水提升器。`,
            `${runId}：${roomName(toilet.roomId)["zh-Hant"]}坐廁距離排水立管 ${r1(tTree.farthestM)} m（超過 2.5m），長距離橫排容易淤塞，建議貼近立管或改用掛牆式／污水提升器。`,
            `${runId}：${roomName(toilet.roomId).ja}のトイレが排水立管から ${r1(tTree.farthestM)} m（2.5m超）離れています。詰まり防止のため立管近くへ寄せるか圧送ポンプを検討してください。`,
          ) });
        }
      }

      if (fallMm > s.floorRaiseMm) {
        issues.push({ level: "warn", code: "drain_slope", runId, message: tr(
          `${runId}: farthest drain branch is ${r1(tree.farthestM)} m, needing ~${fallMm} mm gravity fall (exceeds ${s.floorRaiseMm} mm floor raise budget). Mark a closer drain stack or plan a raised wet floor / wall drain.`,
          `${runId}：最长排水支管 ${r1(tree.farthestM)} m，按重力坡度需落差约 ${fallMm} mm（超过可抬高上限 ${s.floorRaiseMm} mm）。建议核对是否有更近的立管，或规划垫高找平 / 墙排方案。`,
          `${runId}：最長排水支喉 ${r1(tree.farthestM)} m，按重力坡度要落差約 ${fallMm} mm（超過可墊高上限 ${s.floorRaiseMm} mm）。建議核對有冇更近嘅立管，或規劃墊高／牆排方案。`,
          `${runId}：最長排水枝管 ${r1(tree.farthestM)} m の勾配落差が約 ${fallMm} mm 必要です（床上げ上限 ${s.floorRaiseMm} mm 超）。近い立管の確認か床上げ・壁排水を検討してください。`,
        ) });
      }

      if (dryRoomsCrossed.length) {
        const namesEn = dryRoomsCrossed.map((id) => roomName(id).en).join(", ");
        const namesZh = dryRoomsCrossed.map((id) => roomName(id)["zh-Hans"]).join("、");
        const namesHant = dryRoomsCrossed.map((id) => roomName(id)["zh-Hant"]).join("、");
        const namesJa = dryRoomsCrossed.map((id) => roomName(id).ja).join("・");
        issues.push({ level: "warn", code: "drain_dry_room", runId, message: tr(
          `${runId}: gravity drain crosses dry area (${namesEn}). Check if a second drain stack exists in the kitchen/balcony to avoid raising dry floors.`,
          `${runId}：排水管穿越干区（${namesZh}）。请核实厨房/阳台是否有独立排水立管（可标记多根立管），避免干区垫高与渗漏风险。`,
          `${runId}：排水喉穿過乾區（${namesHant}）。請核實廚房／露台有冇獨立排水立管（可標記多條立管），避免乾區墊高同滲漏風險。`,
          `${runId}：排水管が居室（${namesJa}）を横断しています。キッチン・バルコニー側に別の立管がないか確認してください（複数指定可能）。`,
        ) });
      }
    }
    if (unroutable.length) {
      issues.push({ level: "warn", code: "drain_unreached", message: tr(
        `${unroutable.length} drain fixture(s) cannot reach any marked stack (blocked by structural wall clues or closed room).`,
        `${unroutable.length} 个排水点找不到通往立管的路径（被承重墙线索或未标门洞阻挡）。`,
        `${unroutable.length} 個排水點搵唔到通往立管嘅路徑（被承重牆線索或未標門洞阻擋）。`,
        `排水器具 ${unroutable.length} 箇所が立管へ接続できません（構造壁の手がかりやドア未指定）。`,
      ) });
    }
  }

  for (const run of runs) {
    if (run.unreached.length) {
      issues.push({ level: "warn", code: "plumb_unreached", runId: run.id, message: tr(
        `${run.id} (${PLUMB_SYSTEM_LABEL[run.system].en}): ${run.unreached.length} fixture(s) have no route. Check doors and structural wall clues.`,
        `${run.id}（${PLUMB_SYSTEM_LABEL[run.system]["zh-Hans"]}）：${run.unreached.length} 个点位找不到走管路径，请核对门位与承重墙线索。`,
        `${run.id}（${PLUMB_SYSTEM_LABEL[run.system]["zh-Hant"]}）：${run.unreached.length} 個點位搵唔到走喉路徑，請核對門位同承重牆線索。`,
        `${run.id}（${PLUMB_SYSTEM_LABEL[run.system].ja}）：${run.unreached.length} 点の経路がありません。ドアと構造壁を確認してください。`,
      ) });
    }
  }

  if (supply && validStacks.length) {
    if (isJpHeader) {
      issues.push({ level: "info", code: "jp_header_star", message: tr(
        `Japan Header Plumbing (さや管ヘッダー工法): dedicated sleeved PEX runs radiate directly from central Header Box (Hot at ${r1(HOT_BAND_Y)} m > Cold at ${r1(COLD_BAND_Y)} m) to every fixture with 0 mid-wall tee joints.`,
        `已启用日本「さや管ヘッダー工法」：冷热集中分水器（热上 ${r1(HOT_BAND_Y)}m / 冷下 ${r1(COLD_BAND_Y)}m）向每个点位发出独立蓝/粉鞘管 PEX 星型直连，墙内零三通接头，日后免拆墙抽换。`,
        `已啟用日本「さや管ヘッダー工法」：冷熱集中分水器（熱上 ${r1(HOT_BAND_Y)}m / 冷下 ${r1(COLD_BAND_Y)}m）星型直達各點位，牆內零三通接頭。`,
        `さや管ヘッダー工法適用：集中ヘッダー（給湯 ${r1(HOT_BAND_Y)}m ＞ 給水 ${r1(COLD_BAND_Y)}m）から各器具へ青・桃さや管PEXを星型直結（壁内チーズ継手ゼロ）。`,
      ) });
    } else {
      issues.push({ level: "info", code: "plumb_top_cold_hot", message: tr(
        `Hot water RH (${standard.plumbingPipeSpec.hot} at ${r1(HOT_BAND_Y)} m) runs strictly above Cold water J (${standard.plumbingPipeSpec.cold} at ${r1(COLD_BAND_Y)} m, 120 mm vertical separation per GB/T 50106; 150 mm left-hot/right-cold mixer drops); gravity drains W slope continuously (1.5% DN110 / 2.0% DN50) toward stacks.`,
        `严格遵循「电上水下、热上冷下、左热右冷 150mm」：热水管 RH（${standard.plumbingPipeSpec.hot}，离地 ${r1(HOT_BAND_Y)}m）位于冷水管 J（${standard.plumbingPipeSpec.cold}，离地 ${r1(COLD_BAND_Y)}m）上方 120mm；排水管 W 按 1.5%–2.0% 连续重力降坡接入立管。`,
        `嚴格遵循「電上水下、熱上冷下、左熱右冷 150mm」：熱水管 RH（${standard.plumbingPipeSpec.hot}，離地 ${r1(HOT_BAND_Y)}m）位於冷水管 J（${standard.plumbingPipeSpec.cold}，離地 ${r1(COLD_BAND_Y)}m）上方 120mm；排水 W 按 1.5%–2.0% 重力降坡接入立管。`,
        `電上水下・湯上水下を厳守：給湯管 RH（${r1(HOT_BAND_Y)}m）を給水管 J（${r1(COLD_BAND_Y)}m）の上方 120mm に配置（左湯右水 150mm）、排水 W は 1.5〜2.0% 連続勾配で立管へ接続しています。`,
      ) });
    }
  }

  // Regional plumbing compliance badges
  if (standard.region === "HK") {
    issues.push({ level: "info", code: "hk_wsd_ga2", message: tr(
      "Hong Kong WSD GA 2.0: potable lines require WSD-approved lead-free copper / press-fit with anti-corrosion sleeving when concealed, pressure testing & water quality sampling by a WSD Licensed Plumber.",
      "香港 WSD GA 2.0：食水喉须采用水务署认可无铅铜喉 / Press-fit 压接件，暗喉加防腐套管并由持牌水喉匠完成试压与水质化验。",
      "香港 WSD GA 2.0：食水喉須用認可無鉛銅喉 / Press-fit，暗喉加防銹膠套並由持牌水喉匠完成試壓及水質化驗。",
      "香港WSD GA 2.0：飲料水配管はWSD免許配管工が無鉛銅管/プレスフィット＋防食スリーブで施工し、耐圧・水質検査を行います。",
    ) });
  } else if (standard.region === "MO") {
    issues.push({ level: "info", code: "mo_dsscu_reg", message: tr(
      "Macau DSSCU Plumbing Reg (Admin Reg 8/2025): use LECM/DSSCU-approved corrosion-resistant pipes, pass pressure & flood testing before closing walls, and maintain balcony greywater anti-backflow slope.",
      "澳门 DSSCU《供排水技术规章》（含第 8/2025 号行政法规）：须采用 LECM/DSSCU 认可抗腐管，封槽前试压闭水并保证阳台废水防倒灌坡度与水封。",
      "澳門 DSSCU《供排水技術規章》（含第 8/2025 號行政法規）：採用 LECM/DSSCU 認可抗腐喉，封坑前試壓試水並保證露台廢水防倒灌斜水。",
      "マカオDSSCU給排水技術規章（第8/2025号行政法規）：LECM認可耐食管・埋設前耐圧湛水試験・バルコニー逆流防止勾配を遵守してください。",
    ) });
  } else if (standard.region === "SG") {
    issues.push({ level: "warn", code: "sg_pub_hatch", message: tr(
      "Singapore PUB SS 636: NO permanent pipe burial in structural RC walls — install surface-mounted or inside box-up false walls with a ≥600×600 mm inspection access hatch + WELS fittings (PUB Licensed Plumber).",
      "新加坡 PUB SS 636 红线：严禁将水管永久封埋入结构墙！须明装或做 Box-up 假墙包管并预留 ≥600×600mm 检修口，由 PUB 持牌水管工施工并选用 WELS 洁具。",
      "新加坡 PUB SS 636 紅線：嚴禁永久封埋入結構牆！須明裝或做 Box-up 假牆並預留 ≥600×600mm 檢修口，由 PUB 持牌水喉匠施工。",
      "シンガポールPUB SS 636：RC壁への配管埋設厳禁。露出配管または600×600mm以上の点検口付ボックスアップ仮壁＋WELS適合器具（PUB免許配管工）。",
    ) });
  }

  const risers = buildMultiLevelRisers(fp, resolved, levels).filter(
    (r) => r.system === "cold" || r.system === "hot" || r.system === "drain",
  );

  const coldPipeM = r1(runs.filter((r) => r.system === "cold").reduce((sum, r) => sum + r.lengthM, 0));
  const hotPipeM = r1(runs.filter((r) => r.system === "hot").reduce((sum, r) => sum + r.lengthM, 0));
  const recircPipeM = r1(runs.filter((r) => r.system === "recirc").reduce((sum, r) => sum + r.lengthM, 0));
  const gasPipeM = r1(runs.filter((r) => r.system === "gas").reduce((sum, r) => sum + r.lengthM, 0));
  const drain50M = r1(runs.filter((r) => r.system === "drain").reduce((sum, r) => sum + (r.drain50M ?? 0), 0));
  const drain110M = r1(runs.filter((r) => r.system === "drain").reduce((sum, r) => sum + (r.drain110M ?? 0), 0));
  const chaseM = r1(runs.reduce((sum, r) => sum + r.chaseM, 0));
  const angleValves = fixtures
    .filter((f) => f.kind !== "shower" && f.kind !== "water_heater" && f.kind !== "gas_heater")
    .reduce((sum, f) => sum + (f.systems.includes("cold") ? 1 : 0) + (f.systems.includes("hot") ? 1 : 0), 0);
  const floorDrains = fixtures.filter((f) => f.kind === "floor_drain").length;
  const tees = runs.reduce((sum, r) => sum + r.tees, 0);
  const elbows = runs.reduce((sum, r) => sum + r.bends, 0);

  return {
    settings: s,
    standardRegion: standard.region,
    standard,
    supply,
    headerBox,
    stacks,
    originsInferred,
    inferredOrigins,
    fixtures,
    runs,
    risers,
    issues,
    totals: { coldPipeM, hotPipeM, recircPipeM, gasPipeM, drain50M, drain110M, chaseM, angleValves, floorDrains, tees, elbows },
  };
}

export { PLUMB_KIND_LABEL, PLUMB_SYSTEM_LABEL };
