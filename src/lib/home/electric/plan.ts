// 电路设计入口：零配置智能起点推断 → 点位与≥300mm强弱电避让 → 分回路 → 多通道正交走线 → 交叉过桥弯与层间立管 → 材料汇总。
import type { CabinetSettings } from "../cabinet/types";
import { roomInterior } from "../geometry";
import { pointInPolygon } from "../layout";
import type { LevelsSettings } from "../levels/types";
import {
  buildMultiLevelRisers,
  detectMepCrossings,
  enforceStrongWeakWallClearance,
  type MepCrossing,
  type MepVerticalRiser,
} from "../mep/crossings";
import { resolveMepOrigins, type ResolvedOrigin } from "../mep/origins";
import { MEP_WALL_BOX_SPECS, clampWallBoxElevation, findBestWallSpotAcrossRooms } from "../mep/wallSpans";
import { resolveMepStandard, type MepRegionalStandard, type MepSocketTopology } from "../mep/standards";
import { computeWifiCoverage, type WifiCoverageResult } from "../mep/wifiHeatmap";
import type { CatalogItem, ElectricSettings, Floorplan, I18n, MepRegionCode, Placement, UtilityPoint } from "../types";
import type { PetHomeSettings } from "../petHome";
import { groupCircuits, sizeCircuit, type Sizing } from "./circuits";
import { CEILING_FIXTURE_DROP_M, electricPoints, type ElecPoint } from "./fixtures";
import { CLASS_LABEL, DEVICE_LABEL, tr, type CircuitClass, type DeviceKind } from "./labels";
import type { ApplianceReserveCheck, ResolvedSwitchControl } from "./manualTypes";
import { applyElectricPointOverrides, auditApplianceReserves, resolveSwitchControls } from "./overrides";
import { buildNetwork, INSET, LANE_PITCH, routeRingFinal, routeTree, sweepHorizontalBends, type P3 } from "./routing";
import { COPPER_RHO, DROP_LIMIT, SIMULTANEITY, resolveElectric, type ResolvedElectric } from "./settings";
import { dist, project, toSegment, wallIndex } from "./walls";
import { checkStrongWeakClearance, evaluateWireless, type LowVoltageBranch, type LowVoltageRoute, type WirelessCoverage } from "./wireless";

export type Circuit = Sizing & {
  id: string;
  cls: CircuitClass;
  /** Engineering sub-role (e.g. "lighting_public", "general_living", "fridge", "bathroom_bath") */
  role?: string;
  /** Localized engineering circuit label (e.g. "L1 客餐厅主灯与灯槽", "主卧普插", "冰箱常电专线") */
  label?: I18n;
  points: string[];
  rooms: string[];
  lengthM: number; // 线管长度（一管一回路）
  conduitM: number; // 线管米数别名
  chaseM: number; // 墙面竖向开槽米数
  laneIndex: number; // 独立平行通道序号（28mm 间距）
  farthestM: number; // 配电箱到最远点位的走线长度
  bends: number;
  elbowCount: number;
  junctions: number;
  unreached: string[];
  segments: { a: P3; b: P3 }[];
  /** Circuit topology: "radial" (CN/MO/JP/US/AU) vs "ring_final" (HK EMSD CoP / SG SS 638 13A 32A MCB Ring). */
  topology?: MepSocketTopology;
  /** True when a Ring Final Circuit explicitly closes its return leg back to the DB box. */
  ringClosed?: boolean;
  /** Length (m) of the Ring Final return leg back to DB. */
  returnLegM?: number;
  /** Segments belonging to the Ring Final closing return leg back to DB (for 2D/3D visual distinction). */
  returnLegSegments?: { a: P3; b: P3 }[];
  /** Floor area (m²) served by this circuit (used for HK/SG ≤100m² Ring Final compliance check). */
  servedAreaM2?: number;
};
export type ElecIssue = { level: "info" | "warn" | "risk"; code: string; message: I18n; circuitId?: string; pointId?: string };
export type RefrigerantRun = {
  originId: string;
  marked: boolean;
  indoorPoints: string[];
  lengthM: number;
  unreached: string[];
  segments: { a: P3; b: P3 }[];
};
export type ElectricalPlan = {
  settings: ResolvedElectric;
  standardRegion: MepRegionCode;
  standard: MepRegionalStandard;
  voltage: number;
  panel?: ElecPoint;
  networkBox?: ElecPoint;
  acOutdoors: ElecPoint[];
  originsInferred: boolean;
  inferredOrigins: ResolvedOrigin[];
  points: ElecPoint[];
  circuits: Circuit[];
  dataRoute?: LowVoltageRoute;
  wireless?: WirelessCoverage;
  wifi: WifiCoverageResult;
  refrigerant?: RefrigerantRun;
  crossings: MepCrossing[];
  risers: MepVerticalRiser[];
  /** Item #160: Resolved dual-way / three-way switch control groups */
  switchControls: ResolvedSwitchControl[];
  /** Item #160: Built-in appliance offset & gas compliance reserve audits */
  applianceChecks: ApplianceReserveCheck[];
  /** Item #160: Original auto-generated points before user hiddenAutoPointIds filter (for restore UX) */
  hiddenAutoPoints: ElecPoint[];
  issues: ElecIssue[];
  totals: {
    circuits: number;
    demandA: number;
    conduitM: number;
    chaseM: number;
    cableM: Record<string, number>;
    cat6M: number;
    refrigerantM: number;
    boxes: number;
    junctions: number;
    neutralSwitches: number;
    dataPoints: number;
    apCount: number;
    crossingCount: number;
    powerDataBridgeCount: number;
    manualPoints: number;
    multiWayConduitM: number;
    multiWaySwitchPanels: number;
  };
};

export type PlanInput = {
  fp: Floorplan;
  placements: Placement[];
  utilityPoints?: UtilityPoint[];
  settings?: ElectricSettings;
  market: string;
  /** Optional explicit regional MEP standard override (CN/HK/MO/SG/JP/US/AU) for live comparison or home setting. */
  mepRegion?: MepRegionCode;
  /** Optional home name hint used only if country/market code is unrecognized. */
  homeName?: string;
  lookup: (id: string) => CatalogItem | undefined;
  levels?: LevelsSettings | null;
  cabinets?: CabinetSettings | null;
  /** Item #165: Optional pet-friendly home settings (powers pet dryer/purifier outlet & dual-mode MEP linkage). */
  petHome?: PetHomeSettings | null;
  /** Defaults to true (zero-config auto-inferred origins). Pass false to require manual utilityPoints only. */
  autoInferOrigins?: boolean;
};

const r1 = (n: number) => Math.round(n * 10) / 10;

function snapMarkedPoint(
  fp: Floorplan,
  idx: ReturnType<typeof wallIndex>,
  marked: UtilityPoint,
  id: string,
  device: DeviceKind,
  cls: CircuitClass,
  h: number,
  reason: I18n,
): ElecPoint | undefined {
  let room = fp.rooms.find((r) => pointInPolygon(marked, r.polygon));
  let wall = room && [...(idx.byRoom.get(room.id) ?? [])].sort((a, b) => toSegment(a, marked) - toSegment(b, marked))[0];
  if (!room || !wall) {
    const allWalls = [...idx.byRoom.values()].flat().sort((a, b) => toSegment(a, marked) - toSegment(b, marked));
    const nearest = allWalls[0];
    if (nearest && (marked.kind === "ac_outdoor" || toSegment(nearest, marked) <= 0.25)) {
      wall = nearest;
      room = fp.rooms.find((r) => r.id === nearest.roomId);
    }
  }
  if (!room || !wall) return undefined;
  const spec =
    marked.kind === "panel"
      ? MEP_WALL_BOX_SPECS.panel
      : marked.kind === "network"
        ? MEP_WALL_BOX_SPECS.network
        : MEP_WALL_BOX_SPECS.ac_outdoor;
  const safeH = clampWallBoxElevation(h, spec.heightM);
  const otherRooms = fp.rooms.filter((r) => r.id !== room!.id && r.kind !== "void" && r.kind !== "courtyard");
  const spot = findBestWallSpotAcrossRooms(fp, idx, [room, ...otherRooms], spec, {
    y: safeH,
    preferredWall: wall,
    preferredS: project(wall, marked).s,
    nearPt: marked,
    preferExteriorWalls: marked.kind === "ac_outdoor",
  });
  const hostWall = spot?.wall ?? wall;
  const at = spot ? spot.s : Math.max(0.15, Math.min(wall.len - 0.15, project(wall, marked).s));
  return {
    id, device, cls, roomId: hostWall.roomId, mount: "wall", wall: hostWall.index, s: Math.round(at * 1000) / 1000, h: safeH, loadW: 0,
    at: { x: Math.round((hostWall.a.x + hostWall.u.x * at) * 1000) / 1000, z: Math.round((hostWall.a.z + hostWall.u.z * at) * 1000) / 1000 },
    reason,
  };
}

function originToElecPoint(
  origin: ResolvedOrigin,
  id: string,
  device: DeviceKind,
  cls: CircuitClass,
): ElecPoint {
  return {
    id,
    device,
    cls,
    roomId: origin.roomId,
    mount: origin.wallIndex !== undefined ? "wall" : "ceiling",
    wall: origin.wallIndex,
    s: origin.s,
    h: origin.h,
    loadW: 0,
    at: { x: origin.x, z: origin.z },
    reason: origin.reason,
  };
}

export function electricalPlan(input: PlanInput): ElectricalPlan {
  const { fp, placements, market, lookup, levels } = input;
  const autoInfer = input.autoInferOrigins !== false;
  const effectiveRegionCode = input.mepRegion ?? input.settings?.mepStandard;
  const standard = resolveMepStandard(effectiveRegionCode ?? market, input.homeName);
  const effectiveSettingsInput = effectiveRegionCode
    ? { ...input.settings, mepStandard: effectiveRegionCode } as ElectricSettings
    : input.settings;
  const totalLevels = Math.max(1, levels?.levels?.length ?? 1);
  const activeLevelIndex = levels?.activeLevelIndex ?? 0;
  const s = resolveElectric(effectiveSettingsInput, fp, effectiveRegionCode ?? market, totalLevels);
  const voltage = standard.nominalVoltageV;
  const idx = wallIndex(fp);
  const issues: ElecIssue[] = [];
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const roomName = (id: string) => roomById.get(id)?.name ?? tr(id, id, id, id);

  // 1. 起点解析：优先保留用户标注，缺省自动从户型几何智能推断（先定位强/弱电箱，再让墙面开关插座避让电箱包围盒）
  const resolved = resolveMepOrigins(fp, input.utilityPoints, levels, { shelterRoomId: s.shelterRoomId });
  const markedPanel = input.utilityPoints?.find((p) => p.kind === "panel");
  const markedNetwork = input.utilityPoints?.find((p) => p.kind === "network");
  const markedAcOutdoors = (input.utilityPoints ?? []).filter((p) => p.kind === "ac_outdoor");

  let panel: ElecPoint | undefined;
  let networkBox: ElecPoint | undefined;
  let acOutdoors: ElecPoint[];
  const inferredOrigins: ResolvedOrigin[] = [];

  if (autoInfer) {
    panel = resolved.panel ? originToElecPoint(resolved.panel, "panel", "panel", "lighting") : undefined;
    networkBox = resolved.network ? originToElecPoint(resolved.network, "network", "network_box", "data") : undefined;
    acOutdoors = resolved.acOutdoors.map((o, i) => originToElecPoint(o, `ac-out-${i + 1}`, "ac_outdoor", "ac"));
    if (resolved.panel?.inferred) inferredOrigins.push(resolved.panel);
    if (resolved.network?.inferred) inferredOrigins.push(resolved.network);
    for (const ac of resolved.acOutdoors) if (ac.inferred) inferredOrigins.push(ac);
  } else {
    panel = markedPanel
      ? snapMarkedPoint(fp, idx, markedPanel, "panel", "panel", "lighting", 1.6, tr("Existing electrical panel (marked by you)", "现有配电箱（你标的位置）", "現有配電箱（你標嘅位置）", "既存の分電盤（指定位置）"))
      : undefined;
    networkBox = markedNetwork
      ? snapMarkedPoint(fp, idx, markedNetwork, "network", "network_box", "data", 0.5, tr("Existing fibre / weak-current box (marked by you)", "现有光纤 / 弱电箱（你标的位置）", "現有光纖 / 弱電箱（你標嘅位置）", "既存の光回線・弱電ボックス（指定位置）"))
      : undefined;
    acOutdoors = markedAcOutdoors
      .map((pt, i) => snapMarkedPoint(fp, idx, pt, `ac-out-${i + 1}`, "ac_outdoor", "ac", 2.2, tr(`Outdoor AC unit #${i + 1} (marked by you)`, `空调外机 #${i + 1}（你标的位置）`, `冷氣室外機 #${i + 1}（你標嘅位置）`, `エアコン室外機 #${i + 1}（指定位置）`)))
      .filter((x): x is ElecPoint => !!x);
  }

  const reservedWallBoxes = [
    ...(panel ? [{ roomId: panel.roomId, wallIndex: panel.wall, s: panel.s, h: panel.h, widthM: MEP_WALL_BOX_SPECS.panel.widthM, heightM: MEP_WALL_BOX_SPECS.panel.heightM }] : []),
    ...(networkBox ? [{ roomId: networkBox.roomId, wallIndex: networkBox.wall, s: networkBox.s, h: networkBox.h, widthM: MEP_WALL_BOX_SPECS.network.widthM, heightM: MEP_WALL_BOX_SPECS.network.heightM }] : []),
  ];
  const { points: autoPoints, skipped, shower } = electricPoints(fp, placements, lookup, s, idx, input.petHome ?? undefined, reservedWallBoxes);
  const hiddenSet = new Set(s.hiddenAutoPointIds);
  const hiddenAutoPoints = autoPoints.filter((p) => hiddenSet.has(p.id));
  const points = applyElectricPointOverrides(fp, idx, autoPoints, s);

  // 0. 强弱电墙面竖槽 >= 300mm 自动错位避让
  enforceStrongWeakWallClearance(fp, idx, points, 0.3);

  const originsInferred = inferredOrigins.length > 0;
  if (originsInferred) {
    issues.push({
      level: "info",
      code: "inferred_origins",
      message: tr(
        "MEP origins (DB / NET / AC) were auto-inferred from floorplan geometry — click in Water & electrical to calibrate.",
        "已智能推断强弱电起点（强电箱/弱电箱/外机位），可随时在「水电走线」中点击拖拽校准。",
        "已智能推斷強弱電起點（強電箱／弱電箱），可隨時喺「水電走線」點擊校準。",
        "分電盤・弱電ボックス位置を間取りから自動推定しました。「給排水・電気」で位置調整できます。",
      ),
    });
  }

  if (!panel) issues.push({ level: "warn", code: "no_panel", message: tr(
    "Mark the existing electrical panel in Water & electrical to route the circuits. Points and circuits below are a draft without routes.",
    "在「水电走线」里标出现有配电箱后才能走线。下面的点位和回路先按草案列出，没有走线。",
    "喺「水電走線」標出現有配電箱先可以走線。下面嘅點位同回路暫時係草案，未有走線。",
    "「給排水・電気」で既存の分電盤を指定すると配線ルートを作成します。以下は経路なしの案です。",
  ) });
  if (panel && panel.roomId === s.shelterRoomId) issues.push({ level: "risk", code: "panel_in_shelter", message: tr(
    "The panel is marked inside the household shelter, where no routing is allowed. Check the panel position.",
    "配电箱标在防空房里，防空房不能走线。请核对配电箱位置。",
    "配電箱標咗喺防空房入面，防空房唔可以走線。請核對配電箱位置。",
    "分電盤がシェルター内に指定されています。シェルター内は配線できないため、位置を確認してください。",
  ) });

  // 2. 无线智能覆盖与吸顶 AP 推荐
  let wireless: WirelessCoverage | undefined;
  if (s.smartLevel === "wireless" || networkBox) {
    const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
    const wifiOrigin = networkBox?.at ?? panel?.at ?? (living ? roomInterior(living.polygon) : { x: 0, z: 0 });
    wireless = evaluateWireless(fp, idx, wifiOrigin, {
      ceilingH: s.ceilingH,
      shelterRoomId: s.shelterRoomId,
      placeAps: s.smartLevel === "wireless",
      protocol: s.protocol,
    });
    for (const ap of wireless.aps) {
      points.push({
        ...ap,
        roomName: fp.rooms.find((r) => r.id === ap.roomId)?.name,
        h: Math.round((s.ceilingH - CEILING_FIXTURE_DROP_M) * 1000) / 1000,
      });
    }
  }
  if (s.smartLevel === "wired") {
    issues.push({ level: "info", code: "wired_bus", message: tr(
      "Wired smart-home bus (KNX / RS485 / DALI) requires a dedicated integrator for bus topology, DIN-rail relays and low-voltage dimming. Switches below include deep boxes + neutral as baseline.",
      "有线全屋智能（KNX / RS485 / DALI）需专业系统集成商深化总线拓扑与强电箱 DIN 导轨模块。下方先按深底盒 + 零线预留基准输出。",
      "有線全屋智能（KNX / RS485 / DALI）需要系統集成商深化總線拓撲同強電箱 DIN 模組。下方先按深底盒 + 零線預留基準輸出。",
      "有線スマートホーム（KNX・DALI等）は専門業者によるバス設計が必要です。以下は深型ボックス・中性線ありの基準案です。",
    ) });
  }

  // 3. 强电回路：每个回路按工艺（水走顶电走地 / 全走顶 / 点对点大弯）分配独立 28mm 平行通道
  const origin = panel?.at ?? fp.rooms[0]?.polygon[0];
  const roomOrder = [...fp.rooms].sort((a, b) => {
    const da = Math.min(...a.polygon.map((p) => dist(p, origin ?? p)));
    const db = Math.min(...b.polygon.map((p) => dist(p, origin ?? p)));
    return da - db;
  }).map((r) => r.id);
  const drafts = groupCircuits(points.filter((p) => p.cls !== "data"), roomOrder, {
    acType: s.acType,
    rooms: fp.rooms,
    socketTopology: standard.socketTopology,
  });

  const totalFloorPower = drafts.filter((d) => d.cls !== "lighting").length;
  const totalLighting = drafts.filter((d) => d.cls === "lighting").length;
  const FLOOR_COLS_PER_ROW = 9;
  const POWER_BASE_INSET = 0.046;
  let floorLaneSeq = 0;
  let lightLaneSeq = 0;
  let ceilPowerLaneSeq = 0;
  const circuits: Circuit[] = drafts.map((draft, i) => {
    const id = `C${i + 1}`;
    for (const p of draft.points) p.circuitId = id;
    const loadW = draft.points.reduce((sum, p) => sum + p.loadW, 0);
    const rooms = [...new Set(draft.points.map((p) => p.roomId))];
    const servedAreaM2 = r1(rooms.reduce((sum, rid) => sum + (roomById.get(rid)?.area ?? 0), 0));
    const base = {
      id,
      cls: draft.cls,
      ...(draft.role ? { role: draft.role } : {}),
      ...(draft.label ? { label: draft.label } : {}),
      points: draft.points.map((p) => p.id),
      rooms,
      servedAreaM2,
    };
    const isLighting = draft.cls === "lighting";
    const isRingFinal = standard.socketTopology === "ring_final" && draft.cls === "general";
    const useFloorBand = (s.routingMode === "water_top_elec_floor" || s.routingMode === "point_to_point") && !isLighting;
    const laneIdx = isLighting ? lightLaneSeq++ : useFloorBand ? floorLaneSeq++ : ceilPowerLaneSeq++;
    const sizingOverrides = draft.minBreakerA || draft.minCableMm2
      ? { minBreakerA: draft.minBreakerA, minCableMm2: draft.minCableMm2 }
      : undefined;

    if (!panel || panel.roomId === s.shelterRoomId) {
      const sizing = sizeCircuit(draft.cls, loadW, voltage, 0, sizingOverrides);
      return {
        ...base,
        ...sizing,
        ...(isRingFinal ? { breakerA: standard.ringCircuitBreakerA ?? 32, baseCableMm2: 2.5, cableMm2: 2.5, rcd: true } : {}),
        topology: isRingFinal ? "ring_final" : "radial",
        ringClosed: false,
        lengthM: 0,
        conduitM: 0,
        chaseM: 0,
        laneIndex: laneIdx,
        farthestM: 0,
        bends: 0,
        elbowCount: 0,
        junctions: 0,
        unreached: base.points,
        segments: [],
      };
    }

    const colsPerRow = useFloorBand ? FLOOR_COLS_PER_ROW : isLighting ? 6 : 6;
    const col = laneIdx % colsPerRow;
    const row = Math.floor(laneIdx / colsPerRow);
    const insetM = (useFloorBand ? POWER_BASE_INSET : INSET) + col * LANE_PITCH;
    // Universal vertical ceiling strata across ALL 5 regions (GB/T 50786-2012 & GB/T 50106-2010: 电上水下 + 热上冷下):
    // - Lighting conduits (WL / PVC20-CE yellow): H - 0.06m (top ceiling cavity, strictly ABOVE lamps at H - 0.16m)
    // - Overhead power (WX / all_top): H - 0.105m - row * 28mm (below lighting, strictly ABOVE hot water at H - 0.22m)
    // - Floor power (WX / water_top_elec_floor): y = 0.018m (9 side-by-side red conduits in corridor arterial highway, cleanly BELOW UFH at y = 0.032m)
    // - Hot water RH: H - 0.22m | HVAC refrigerant: H - 0.28m | Cold water J: H - 0.34m | Weak-power star blue: floor 0.018m (>=150mm isolated) or H - 0.45m (all_top)
    const bandY = useFloorBand
      ? Math.round((0.018 + row * 0.024) * 1000) / 1000
      : isLighting
        ? Math.round(Math.min(s.ceilingH - 0.03, Math.max(s.ceilingH - 0.09, s.ceilingH - 0.06 - row * LANE_PITCH)) * 1000) / 1000
        : Math.round(Math.max(1.95, s.ceilingH - 0.18, s.ceilingH - 0.105 - row * LANE_PITCH) * 1000) / 1000;

    const net = buildNetwork(fp, idx, draft.points, {
      H: s.ceilingH,
      install: s.install,
      shelter: s.shelterRoomId,
      panel,
      bandY,
      insetM,
      laneCol: col,
      laneCount: isLighting ? totalLighting : Math.min(colsPerRow, totalFloorPower),
      passOffsetM: useFloorBand ? -0.1 : 0,
      routingMode: s.routingMode,
    });
    const root = net.deviceNode.get(panel.id)!;
    const terms = draft.points.map((p) => net.deviceNode.get(p.id)).filter((n): n is number => n !== undefined);

    if (isRingFinal && terms.length >= 1) {
      const ring = routeRingFinal(net, root, terms);
      const reachedIds = new Set([...ring.reached].map((n) => net.nodes[n].device));
      let segments = ring.edges.map(([a, b]) => ({ a: net.nodes[a].p, b: net.nodes[b].p }));
      const returnLegSegments = ring.returnEdges.map(([a, b]) => ({ a: net.nodes[a].p, b: net.nodes[b].p }));
      if (s.routingMode === "point_to_point") {
        segments = sweepHorizontalBends(segments, 0.16);
      }
      const lenM = r1(ring.lengthM);
      const chaseM = standard.wallChasingAllowed ? r1(ring.chaseM) : 0;
      // BS 7671 / EMSD CoP / SS 638 Ring Final: 32A MCB, 2.5mm² ring (parallel feed halves voltage drop vs radial)
      const baseSizing = sizeCircuit(draft.cls, loadW, voltage, ring.farthestM, sizingOverrides);
      const ringBreakerA = standard.ringCircuitBreakerA ?? 32;
      const ringCableMm2 = 2.5;
      const effLen = ring.ringClosed ? ring.lengthM / 4 : ring.farthestM;
      const ringDropV = Math.round(((2 * effLen * baseSizing.designA * COPPER_RHO) / ringCableMm2) * 100) / 100;
      const ringDropPct = Math.round(((ringDropV / voltage) * 100) * 100) / 100;
      return {
        ...base,
        ...baseSizing,
        breakerA: ringBreakerA,
        baseCableMm2: ringCableMm2,
        cableMm2: ringDropPct > DROP_LIMIT * 100 ? 4 : ringCableMm2,
        rcd: true,
        dropV: ringDropV,
        dropPct: ringDropPct,
        topology: "ring_final",
        ringClosed: ring.ringClosed,
        returnLegM: r1(ring.returnLegM),
        returnLegSegments,
        lengthM: lenM,
        conduitM: lenM,
        chaseM,
        laneIndex: laneIdx,
        farthestM: r1(ring.farthestM),
        bends: ring.bends,
        elbowCount: ring.bends,
        junctions: ring.junctions,
        unreached: draft.points.filter((p) => !reachedIds.has(p.id)).map((p) => p.id),
        segments,
      };
    }

    const tree = routeTree(net, root, terms);
    const reachedIds = new Set([...tree.reached].map((n) => net.nodes[n].device));
    let segments = tree.edges.map(([a, b]) => ({ a: net.nodes[a].p, b: net.nodes[b].p }));
    if (s.routingMode === "point_to_point") {
      segments = sweepHorizontalBends(segments, 0.16);
    }
    const lenM = r1(tree.lengthM);
    const chaseM = standard.wallChasingAllowed ? r1(tree.chaseM) : 0;
    return {
      ...base,
      ...sizeCircuit(draft.cls, loadW, voltage, tree.farthestM, sizingOverrides),
      topology: "radial",
      ringClosed: false,
      lengthM: lenM,
      conduitM: lenM,
      chaseM,
      laneIndex: laneIdx,
      farthestM: r1(tree.farthestM),
      bends: tree.bends,
      elbowCount: tree.bends,
      junctions: tree.junctions,
      unreached: draft.points.filter((p) => !reachedIds.has(p.id)).map((p) => p.id),
      segments,
    };
  });

  // 4. 弱电严格「国标星型拓扑」独立单管（每个网口/光纤/吸顶 AP 独立一根 Ø20 宝蓝管直通弱电箱，严禁多房串联；与强电红管保持 >=150mm 平行隔离带）
  const dataPts = points.filter((p) => p.cls === "data");
  let dataRoute: LowVoltageRoute | undefined;
  if (networkBox && dataPts.length && networkBox.roomId !== s.shelterRoomId) {
    const useDataFloorBand = s.routingMode === "water_top_elec_floor" || s.routingMode === "point_to_point";
    const strongUsedCols = Math.min(FLOOR_COLS_PER_ROW, Math.max(1, floorLaneSeq));
    const strongMaxInset = POWER_BASE_INSET + (strongUsedCols - 1) * LANE_PITCH;
    const dataFloorBaseInset = Math.min(0.43, strongMaxInset + 0.155);
    const DATA_COLS_PER_ROW = 5;

    const branches: LowVoltageBranch[] = [];
    const unreached: string[] = [];
    let totalLen = 0;
    let totalBends = 0;

    dataPts.forEach((pt, di) => {
      const dCol = di % DATA_COLS_PER_ROW;
      const dRow = Math.floor(di / DATA_COLS_PER_ROW);
      const insetM = useDataFloorBand
        ? Math.round((dataFloorBaseInset + dCol * LANE_PITCH) * 1000) / 1000
        : Math.round((INSET + dCol * LANE_PITCH) * 1000) / 1000;
      const bandY = useDataFloorBand
        ? Math.round((0.018 + dRow * 0.024) * 1000) / 1000
        : Math.round(Math.max(1.9, s.ceilingH - 0.45 - dRow * LANE_PITCH) * 1000) / 1000;

      const branchNet = buildNetwork(fp, idx, [pt], {
        H: s.ceilingH,
        install: s.install,
        shelter: s.shelterRoomId,
        panel: networkBox,
        bandY,
        insetM,
        laneCol: dCol,
        laneCount: Math.min(DATA_COLS_PER_ROW, dataPts.length),
        passOffsetM: useDataFloorBand ? 0.22 : 0,
        includeData: true,
        routingMode: s.routingMode,
      });
      const root = branchNet.deviceNode.get(networkBox.id)!;
      const term = branchNet.deviceNode.get(pt.id);
      if (term === undefined) {
        unreached.push(pt.id);
        return;
      }
      const tree = routeTree(branchNet, root, [term]);
      if (!tree.reached.has(term)) {
        unreached.push(pt.id);
        return;
      }
      let segments = tree.edges.map(([a, b]) => ({ a: branchNet.nodes[a].p, b: branchNet.nodes[b].p }));
      if (s.routingMode === "point_to_point") {
        segments = sweepHorizontalBends(segments, 0.16);
      }
      const bLen = r1(tree.lengthM);
      totalLen += tree.lengthM;
      totalBends += tree.bends;
      branches.push({
        id: `TD-${di + 1}`,
        pointId: pt.id,
        roomId: pt.roomId,
        device: pt.device,
        laneIndex: di,
        lengthM: bLen,
        bends: tree.bends,
        segments,
      });
    });

    dataRoute = {
      originId: networkBox.id,
      topology: "star",
      points: dataPts.map((p) => p.id),
      branches,
      lengthM: r1(totalLen),
      bends: totalBends,
      unreached,
      segments: branches.flatMap((b) => b.segments),
    };
  }

  // 5. 多联机（System 3/4）或风管机：冷媒管路由（从空调外机到各室内机，走顶 H - 0.28m，位于热水 RH H-0.22m 与冷水 J H-0.34m 之间，避开顶灯 H-0.16m）
  let refrigerant: RefrigerantRun | undefined;
  const acIndoor = points.filter((p) => p.device === "ac");
  if ((s.acType === "multi" || s.acType === "ducted") && acIndoor.length) {
    const refOrigin = acOutdoors[0] ?? acIndoor[0];
    const refNet = buildNetwork(fp, idx, acIndoor, {
      H: s.ceilingH,
      install: s.install,
      shelter: s.shelterRoomId,
      panel: acOutdoors[0] ? refOrigin : undefined,
      bandY: Math.max(1.98, Math.round((s.ceilingH - 0.28) * 1000) / 1000),
      insetM: INSET + LANE_PITCH * 3,
    });
    const root = refNet.deviceNode.get(refOrigin.id);
    if (root !== undefined) {
      const terms = acIndoor.map((p) => refNet.deviceNode.get(p.id)).filter((n): n is number => n !== undefined && n !== root);
      const tree = routeTree(refNet, root, terms);
      const reachedIds = new Set([...tree.reached].map((n) => refNet.nodes[n].device));
      refrigerant = {
        originId: refOrigin.id,
        marked: markedAcOutdoors.length > 0,
        indoorPoints: acIndoor.map((p) => p.id),
        lengthM: r1(tree.lengthM),
        unreached: acIndoor.filter((p) => p.id !== refOrigin.id && !reachedIds.has(p.id)).map((p) => p.id),
        segments: tree.edges.map(([a, b]) => ({ a: refNet.nodes[a].p, b: refNet.nodes[b].p })),
      };
    }
    if (s.acType === "ducted" && s.ceilingH < 2.75) {
      issues.push({ level: "warn", code: "ducted_ceiling", message: tr(
        `Ducted AC typically needs 280–320 mm ceiling drop. With ceiling height ${s.ceilingH} m, finished headroom may fall under 2.4 m; consider multi-split wall units instead.`,
        `风管机通常需要 280–320mm 吊顶空间，当前层高 ${s.ceilingH} m，吊顶后净高可能低于 2.4m，建议评估是否改用壁挂一拖多。`,
        `風管機一般要 280–320mm 假天花空間，目前樓底 ${s.ceilingH} m，造完假天花可能低過 2.4m，建議評估改用掛牆一拖多。`,
        `ダクト式エアコンは天井懐 280〜320mm が必要です。天井高 ${s.ceilingH} m では仕上がり高が 2.4m を下回る恐れがあります。`,
      ) });
    }
    if (!markedAcOutdoors.length && !autoInfer) {
      issues.push({ level: "info", code: "no_ac_outdoor", message: tr(
        "Mark the outdoor AC ledge in Water & electrical to measure exact refrigerant pipe runs from the condenser to each room.",
        "在「水电走线」里标出空调外机位后，可精确测算外机到各房间内机的冷媒管长度。",
        "喺「水電走線」標出冷氣室外機位，就可以準確計出外機到各房間內機嘅雪種喉長度。",
        "「給排水・電気」でエアコン室外機の位置を指定すると、各室内機までの冷媒管長を正確に算出できます。",
      ) });
    }
  }

  // 6. 强弱电交叉检测（过桥弯 + 300mm 锡箔纸屏蔽）与多楼层垂直主干立管
  const crossings = detectMepCrossings({ circuits, dataRoute });
  const risers = buildMultiLevelRisers(fp, resolved, levels);
  const powerDataBridgeCount = crossings.filter((c) => c.kind === "power_data_bridge").length;
  if (powerDataBridgeCount > 0) {
    issues.push({
      level: "info",
      code: "power_data_bridges",
      message: tr(
        `Detected ${powerDataBridgeCount} strong/weak-current crossing(s): added bridge bends + 300 mm aluminum-foil EMI shielding sleeves.`,
        `检测到 ${powerDataBridgeCount} 处强弱电交叉：已自动标记过桥弯 + 300mm 锡箔纸屏蔽段防电磁干扰。`,
        `偵測到 ${powerDataBridgeCount} 處強弱電交叉：已自動標記過橋彎 + 300mm 錫箔紙屏蔽段。`,
        `強弱電の交差 ${powerDataBridgeCount} 箇所を検出：ブリッジ曲げ＋300mmアルミ箔シールドを自動計上しました。`,
      ),
    });
  }

  // ---------- 检查 ----------
  const label = (c: Circuit) => CLASS_LABEL[c.cls];
  for (const c of circuits) {
    if (panel && c.unreached.length) issues.push({ level: "warn", code: "unreached", circuitId: c.id, message: tr(
      `${c.id} ${label(c).en}: ${c.unreached.length} point(s) have no route. Check the doors and structural wall clues around them.`,
      `${c.id} ${label(c)["zh-Hans"]}：${c.unreached.length} 个点位找不到走线，请核对附近的门位和承重墙线索。`,
      `${c.id} ${label(c)["zh-Hant"]}：${c.unreached.length} 個點位搵唔到走線，請核對附近嘅門位同承重牆線索。`,
      `${c.id} ${label(c).ja}：${c.unreached.length} 点の経路がありません。周囲のドアと構造壁の手がかりを確認してください。`,
    ) });
    if (c.cableMm2 !== c.baseCableMm2) issues.push({ level: "info", code: "upsized", circuitId: c.id, message: tr(
      `${c.id} ${label(c).en}: cable upsized from ${c.baseCableMm2} to ${c.cableMm2} mm² to keep the voltage drop under ${DROP_LIMIT * 100}%.`,
      `${c.id} ${label(c)["zh-Hans"]}：线径从 ${c.baseCableMm2} 加粗到 ${c.cableMm2} mm²，电压降控制在 ${DROP_LIMIT * 100}% 以内。`,
      `${c.id} ${label(c)["zh-Hant"]}：線徑由 ${c.baseCableMm2} 加粗到 ${c.cableMm2} mm²，電壓降控制喺 ${DROP_LIMIT * 100}% 以內。`,
      `${c.id} ${label(c).ja}：電圧降を${DROP_LIMIT * 100}%以内に抑えるため、${c.baseCableMm2} → ${c.cableMm2} mm² に太くしました。`,
    ) });
    if (c.dropPct > DROP_LIMIT * 100) issues.push({ level: "warn", code: "drop", circuitId: c.id, message: tr(
      `${c.id} ${label(c).en}: voltage drop ${c.dropPct}% is still over ${DROP_LIMIT * 100}% at ${c.cableMm2} mm². Move the panel closer or split the circuit.`,
      `${c.id} ${label(c)["zh-Hans"]}：用 ${c.cableMm2} mm² 电压降仍有 ${c.dropPct}%，超过 ${DROP_LIMIT * 100}%。考虑拆分回路或加分箱。`,
      `${c.id} ${label(c)["zh-Hant"]}：用 ${c.cableMm2} mm² 電壓降仍有 ${c.dropPct}%，超過 ${DROP_LIMIT * 100}%。考慮拆分迴路或者加分箱。`,
      `${c.id} ${label(c).ja}：${c.cableMm2} mm² でも電圧降が ${c.dropPct}% で ${DROP_LIMIT * 100}% を超えます。回路の分割や分電盤の追加を検討してください。`,
    ) });
  }
  const demandA = r1(circuits.reduce((sum, c) => sum + c.designA, 0) * SIMULTANEITY);
  if (s.panelWays !== undefined && circuits.length > s.panelWays) issues.push({ level: "warn", code: "ways", message: tr(
    `${circuits.length} circuits need ${circuits.length} breaker ways, but the panel has ${s.panelWays} spare. Plan a larger board or a sub-board.`,
    `${circuits.length} 个回路需要 ${circuits.length} 个开关位，配电箱只空出 ${s.panelWays} 个。需要换大一号的配电箱或加分箱。`,
    `${circuits.length} 個迴路要 ${circuits.length} 個掣位，配電箱得 ${s.panelWays} 個空位。要換大啲嘅配電箱或者加分箱。`,
    `${circuits.length} 回路にブレーカー ${circuits.length} 個が必要ですが、分電盤の空きは ${s.panelWays} 個です。大きい分電盤か子盤を検討してください。`,
  ) });
  if (s.mainA !== undefined) issues.push(demandA > s.mainA
    ? { level: "warn", code: "main", message: tr(
      `Estimated demand ${demandA} A is over the ${s.mainA} A main switch (sum of circuit currents × ${SIMULTANEITY}). Ask a licensed electrician about the supply capacity.`,
      `估算总需求 ${demandA} A，超过总开关 ${s.mainA} A（各回路设计电流之和 × ${SIMULTANEITY}）。请持牌电工核实入户容量。`,
      `估算總需求 ${demandA} A，超過總掣 ${s.mainA} A（各迴路設計電流之和 × ${SIMULTANEITY}）。請持牌電工核實入戶容量。`,
      `推定需要電流 ${demandA} A が主幹 ${s.mainA} A を超えます（各回路の設計電流の合計 × ${SIMULTANEITY}）。契約容量を電気工事士に確認してください。`,
    ) }
    : { level: "info", code: "main", message: tr(
      `Estimated demand ${demandA} A is within the ${s.mainA} A main switch.`,
      `估算总需求 ${demandA} A，在总开关 ${s.mainA} A 以内。`,
      `估算總需求 ${demandA} A，喺總掣 ${s.mainA} A 以內。`,
      `推定需要電流 ${demandA} A は主幹 ${s.mainA} A 以内です。`,
    ) });
  const neutralSwitches = points.filter((p) => p.neutral).length;
  if (neutralSwitches) issues.push({ level: "info", code: "neutral", message: tr(
    `${neutralSwitches} switch boxes get a neutral wire and deep boxes, so smart switches can be fitted later without re-chasing walls.`,
    `${neutralSwitches} 个开关盒带零线、用深盒，以后装智能开关不用重新开槽。`,
    `${neutralSwitches} 個掣盒有零線、用深盒，日後裝智能掣唔使再開坑。`,
    `スイッチボックス ${neutralSwitches} 箇所に中性線を通し深型ボックスにします。後からスマートスイッチを付けても壁を開け直す必要がありません。`,
  ) });
  if (s.shelterRoomId) issues.push({ level: "info", code: "shelter", message: tr(
    `${roomName(s.shelterRoomId).en} is the household shelter: no drilling, routing or new points inside it.`,
    `${roomName(s.shelterRoomId)["zh-Hans"]}是防空房：不钻孔、不走线、不新增点位。`,
    `${roomName(s.shelterRoomId)["zh-Hant"]}係防空房：唔鑽窿、唔走線、唔加點位。`,
    `${roomName(s.shelterRoomId).ja}はシェルターです。穴あけ・配線・新しい器具の追加はしません。`,
  ) });
  if (shower.length) issues.push({ level: "info", code: "shower", message: tr(
    "Shower positions are not marked, so the end of each bathroom farthest from the door is treated as the shower, with no low points there.",
    "淋浴位置没有标注：按每个浴室离门最远的一端假定，那一带不放低位点。",
    "淋浴位置未有標註：按每個浴室離門最遠嗰邊假定，嗰度唔放低位點。",
    "シャワー位置が未指定のため、各浴室のドアから最も遠い側をシャワーとみなし、低い位置に器具を置いていません。",
  ) });
  for (const sk of skipped) issues.push({ level: "info", code: "skipped", message: tr(
    `${DEVICE_LABEL[sk.device].en} in ${roomName(sk.roomId).en}: no free wall space found; place it on site.`,
    `${roomName(sk.roomId)["zh-Hans"]}的${DEVICE_LABEL[sk.device]["zh-Hans"]}：墙上找不到空位，请现场定位。`,
    `${roomName(sk.roomId)["zh-Hant"]}嘅${DEVICE_LABEL[sk.device]["zh-Hant"]}：牆上搵唔到空位，請現場定位。`,
    `${roomName(sk.roomId).ja}の${DEVICE_LABEL[sk.device].ja}：壁に空きがないため現場で位置を決めてください。`,
  ) });

  const dataPoints = dataPts.length;
  const apCount = wireless?.aps.length ?? 0;
  if (dataPoints && !dataRoute) {
    issues.push({ level: "info", code: "data", message: tr(
      `${dataPoints} network point(s) placed. Mark the fibre / weak-current box in Water & electrical to route independent Cat6 conduits.`,
      `已定位 ${dataPoints} 个弱电网口${apCount ? `（含 ${apCount} 个吸顶 AP）` : ""}；在「水电走线」里标出光纤/弱电箱后自动生成独立六类网线走线。`,
      `已定位 ${dataPoints} 個弱電網口${apCount ? `（含 ${apCount} 個吸頂 AP）` : ""}；喺「水電走線」標出光纖／弱電箱後會自動生成獨立六類網線走線。`,
      `LANポイント ${dataPoints} 箇所を配置しました。「給排水・電気」で光回線ボックスを指定すると独立したCat6配線経路を作成します。`,
    ) });
  } else if (dataRoute) {
    issues.push({ level: "info", code: "data_routed", message: tr(
      `Low-voltage network routed from fibre box to ${dataPoints} point(s) (${dataRoute.lengthM} m Cat6) along an independent ceiling band separated from power circuits.`,
      `弱电网线已从弱电箱独立路由至 ${dataPoints} 个点位（约 ${dataRoute.lengthM} m 六类线），顶带与强电分层错开防干扰。`,
      `弱電網線已由弱電箱獨立路由到 ${dataPoints} 個點位（約 ${dataRoute.lengthM} m 六類線），頂帶同強電分層錯開防干擾。`,
      `光回線ボックスから ${dataPoints} 箇所へ独立した弱電経路（Cat6 約 ${dataRoute.lengthM} m）を作成しました。`,
    ) });
    if (dataRoute.unreached.length) {
      issues.push({ level: "warn", code: "data_unreached", message: tr(
        `Low-voltage network: ${dataRoute.unreached.length} data point(s) could not be reached from the fibre box.`,
        `弱电走线：有 ${dataRoute.unreached.length} 个网口无法从弱电箱连通，请核对门位与承重墙线索。`,
        `弱電走線：有 ${dataRoute.unreached.length} 個網口無法由弱電箱連通，請核對門位同承重牆線索。`,
        `弱電配線：${dataRoute.unreached.length} 箇所が光回線ボックスから到達できません。`,
      ) });
    }
  }
  const clearances = checkStrongWeakClearance(points);
  if (clearances.length) {
    issues.push({ level: "info", code: "sw_clearance", message: tr(
      `${clearances.length} network point(s) sit within 300 mm of a power drop on the same wall (closest ${Math.min(...clearances.map((c) => c.gapMm))} mm). Keep conduits ≥ 300 mm apart or wrap crossings in shielding foil.`,
      `有 ${clearances.length} 处网口与同墙强电竖管间距不足 300mm（最近 ${Math.min(...clearances.map((c) => c.gapMm))} mm）。施工时请拉开 ≥ 300mm 间距，或交叉处包锡箔纸防电磁干扰。`,
      `有 ${clearances.length} 處網口同牆強電豎管間距唔夠 300mm（最近 ${Math.min(...clearances.map((c) => c.gapMm))} mm）。施工時請拉開 ≥ 300mm 或交叉處包錫紙防干擾。`,
      `${clearances.length} 箇所でLAN配管と強電縦配管が 300mm 未満に近接しています（最小 ${Math.min(...clearances.map((c) => c.gapMm))} mm）。300mm 以上離すか交差部をシールド処理してください。`,
    ) });
  }
  if (wireless) {
    const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
    const isDryEligible = (id: string) => {
      const r = roomById.get(id);
      return !!r && r.id !== s.shelterRoomId && r.kind !== "bathroom" && r.kind !== "balcony";
    };
    const weakDry = wireless.rooms.filter((r) => r.quality === "weak" && isDryEligible(r.roomId));
    const weakAux = wireless.rooms.filter((r) => r.quality === "weak" && !isDryEligible(r.roomId) && r.roomId !== s.shelterRoomId);
    if (weakDry.length) {
      issues.push({ level: "warn", code: "wifi_weak", message: tr(
        `Estimated Wi-Fi signal is weak (< -75 dBm) in ${weakDry.map((r) => roomName(r.roomId).en).join(", ")}.${s.smartLevel === "wireless" ? " Consider adding a wired Mesh node." : ' Switch Smart home to "Wireless + APs" to add ceiling APs.'}`,
        `估算无线信号较弱（< -75 dBm）的居室：${weakDry.map((r) => roomName(r.roomId)["zh-Hans"]).join("、")}。${s.smartLevel === "wireless" ? "建议增配回程 Mesh 节点。" : "可在需求单切到「无线智能 + AP覆盖」自动补吸顶 AP。"}`,
        `估算無線訊號較弱（< -75 dBm）嘅居室：${weakDry.map((r) => roomName(r.roomId)["zh-Hant"]).join("、")}。${s.smartLevel === "wireless" ? "建議加配 Mesh 節點。" : "可喺需求單轉做「無線智能 + AP覆蓋」自動加吸頂 AP。"}`,
        `${weakDry.map((r) => roomName(r.roomId).ja).join("・")} はWi-Fi電波が弱い予測（-75 dBm未満）です。${s.smartLevel === "wireless" ? "Meshノードの追加を検討してください。" : "「ワイヤレス＋AP」へ切り替えると天井APを追加します。"}`,
      ) });
    } else if (apCount) {
      issues.push({ level: "info", code: "wifi_ok", message: tr(
        `Added ${apCount} ceiling PoE AP(s) for full ${s.protocol.toUpperCase()} / 5 GHz coverage across all dry rooms.`,
        `已自动规划 ${apCount} 个吸顶 PoE AP，全屋干区 ${s.protocol.toUpperCase()} / 5GHz 信号均达标（≥ -65 dBm）。`,
        `已自動規劃 ${apCount} 個吸頂 PoE AP，全屋乾區 ${s.protocol.toUpperCase()} / 5GHz 訊號全部達標（≥ -65 dBm）。`,
        `天井PoE APを ${apCount} 台追加し、全居室で ${s.protocol.toUpperCase()}・5GHz が良好（-65 dBm以上）になりました。`,
      ) });
    }
    if (weakAux.length && s.smartLevel === "wireless") {
      issues.push({ level: "info", code: "wifi_aux_weak", message: tr(
        `Utility / wet zones (${weakAux.map((r) => roomName(r.roomId).en).join(", ")}) have weaker 5 GHz signal; add a weatherproof outdoor AP or Mesh node if needed.`,
        `厨卫/阳台等辅助空间（${weakAux.map((r) => roomName(r.roomId)["zh-Hans"]).join("、")}）5GHz 信号偏弱；如需覆盖可按需加防水面板 AP。`,
        `廚衛／露台等輔助空間（${weakAux.map((r) => roomName(r.roomId)["zh-Hant"]).join("、")}）5GHz 訊號偏弱；如有需要可加防水面板 AP。`,
        `浴室・バルコニー等（${weakAux.map((r) => roomName(r.roomId).ja).join("・")}）は5GHzが弱めです。必要に応じ防水AP等を検討してください。`,
      ) });
    }
  }

  // ---------- 区域水电规范校验 (Item #60: 5-Jurisdiction Adaptive MEP Standards) ----------
  const ringCircuits = circuits.filter((c) => c.topology === "ring_final");
  if (ringCircuits.length) {
    const maxArea = standard.ringCircuitMaxAreaM2 ?? 100;
    for (const rc of ringCircuits) {
      const area = rc.servedAreaM2 ?? 0;
      if (area > maxArea) {
        issues.push({
          level: "warn",
          code: "ring_area_exceeded",
          circuitId: rc.id,
          message: tr(
            `${rc.id} 13A Ring Final (${rc.breakerA}A MCB) serves ${area} m², exceeding the ${maxArea} m² floor-area limit (${standard.code}). Split into two Ring Final circuits.`,
            `${rc.id} 13A 环形最终电路（${rc.breakerA}A MCB）覆盖面积 ${area} ㎡，超过 ${maxArea} ㎡ 规范上限（${standard.code}），建议拆分为两组环形回路。`,
            `${rc.id} 13A 環形最終電路（${rc.breakerA}A MCB）覆蓋面積 ${area} ㎡，超過 ${maxArea} ㎡ 上限（${standard.code}），建議拆分為兩組環形迴路。`,
            `${rc.id} 13Aリング最終回路（${rc.breakerA}A MCB）の供給面積が ${area} m² で上限 ${maxArea} m² を超過（${standard.code}）。2回路に分割してください。`,
          ),
        });
      }
    }
    const closedCount = ringCircuits.filter((rc) => rc.ringClosed).length;
    issues.push({
      level: "info",
      code: "ring_final_active",
      message: tr(
        `${standard.region} 13A Ring Final active: ${closedCount}/${ringCircuits.length} general socket circuit(s) close the return leg back to DB (32A MCB · 2.5 mm² · ≤${maxArea} m² · ${standard.wireColors.en}).`,
        `已启用 ${standard.region} 13A 环形最终电路：${closedCount}/${ringCircuits.length} 组普插回路已闭环回配电箱（32A MCB · 2.5mm² · ≤${maxArea}㎡ · ${standard.wireColors["zh-Hans"]}）。`,
        `已啟用 ${standard.region} 13A 環形最終電路：${closedCount}/${ringCircuits.length} 組普插迴路已閉環回掣箱（32A MCB · 2.5mm² · ≤${maxArea}㎡）。`,
        `${standard.region} 13Aリング最終回路有効：${closedCount}/${ringCircuits.length} 回路が分電盤へ閉ループ帰還（32A MCB・2.5mm²・${maxArea}m²以下）。`,
      ),
    });
  }

  if (!standard.wallChasingAllowed) {
    issues.push({
      level: s.install === "concealed" ? "risk" : "warn",
      code: "sg_no_rc_wall_chasing",
      message: tr(
        `HDB Compliance (${standard.code}): chasing RC walls/slabs/plaster for conduits is STRICTLY PROHIBITED — use surface PVC trunking, false ceiling void, or route behind carpentry (EMA LEW required).`,
        `HDB 强制红线（${standard.code}）：严禁在 RC 结构墙/楼板/批荡层开槽埋电管！必须采用明装 PVC 线槽、吊顶内或定制柜背隐藏走线，并由 EMA 持牌电工 (LEW) 施工。`,
        `HDB 強制紅線（${standard.code}）：嚴禁在 RC 結構牆/樓板開坑埋電管！須明裝 PVC 線槽、假天花或櫃背隱藏，由 EMA 持牌電工 (LEW) 施工。`,
        `HDB厳格規定（${standard.code}）：RC壁・スラブへの溝掘削埋設は厳禁です。露出モール・天井裏・造作家具裏配線としEMA免許LEWが施工してください。`,
      ),
    });
  }

  if (standard.region === "HK") {
    issues.push({
      level: "info",
      code: "hk_emsd_wr1",
      message: tr(
        "Hong Kong EMSD CoP: fixed electrical installation requires Form WR1 issued by an EMSD-registered REW/REC (IEC Brown L / Blue N / Green-Yellow PE).",
        "香港 EMSD 规例：固定电力装置完工须由注册电业工程人员/承办商（REW/REC）签发 WR1 完工证明书，全屋执行 棕L/蓝N/黄绿PE 线色。",
        "香港 EMSD 規例：固定電力裝置完工須由註冊電業工程人員/承辦商（REW/REC）簽發 WR1 完工證明書。",
        "香港EMSD規程：固定電気工事はREW/RECによるWR1完工証明書の発行とIEC線色（茶L/青N/黄緑PE）が必須です。",
      ),
    });
  } else if (standard.region === "MO") {
    issues.push({
      level: "info",
      code: "mo_cem_guideline",
      message: tr(
        "Macau CEM Electrical Guidelines: 220V 50Hz BS 1363 13A outlets with IEC wire colors (Brown L / Blue N / Green-Yellow PE) & 30 mA RCCB by a Macau registered electrical contractor.",
        "澳门 CEM 澳电指引：220V 50Hz 英式 BS 1363 13A 插座，棕L/蓝N/黄绿PE 线色 + 30mA 漏电保护，由澳门注册电业承办商施工校验。",
        "澳門 CEM 澳電指引：220V 50Hz 英式 BS 1363 13A 蘇底，啡L/藍N/黃綠PE 線色 + 30mA 漏保，由澳門註冊電業承辦商施工。",
        "マカオCEM指針：220V 50Hz BS 1363 13A・IEC線色・30mA漏電遮断器を登録電気工事業者が施工してください。",
      ),
    });
  } else if (standard.region === "JP") {
    issues.push({
      level: "info",
      code: "jp_jeac_rosette",
      message: tr(
        "Japan JIS C 0303 / JEAC 8001: VVF 1.6mm/2.0mm (Black L / White N / Green E) in timber/ceiling cavities, ceiling lights terminated at 引掛シーリング (Rosette) at 100V (200V for IH/AC), wired by a licensed 第二種電気工事士.",
        "日本 JIS C 0303 / JEAC 8001：壁内/吊顶空腔走 VVF 扁线（黑L/白N/绿E），顶灯统一采用「引掛シーリング」引挂灯座（100V 东50Hz/西60Hz，IH/空调 200V），须由持证「第二種電気工事士」施工。",
        "日本 JIS C 0303 / JEAC 8001：空腔走 VVF（黑L/白N/綠E），頂燈採用「引掛シーリング」燈座（100V/200V），須由「第二種電気工事士」施工。",
        "JIS C 0303・JEAC 8001：壁内・天井懐VVF（黒L/白N/緑E）、天井照明は引掛シーリング（100V・IH/大型空調200V）、第二種電気工事士による施工が必須です。",
      ),
    });
  }

  // ---------- Item #160: 双控/三控映射 + 现代嵌入家电/燃气合规专检 ----------
  const switchControls = resolveSwitchControls(fp, points, s);
  const multiWayConduitM = r1(switchControls.reduce((sum, sc) => sum + sc.extraConduitM, 0));
  const multiWaySwitchPanels = switchControls.reduce((sum, sc) => sum + sc.extraSwitchPanels, 0);
  const applianceChecks = auditApplianceReserves({
    fp,
    points,
    placements,
    cabinets: input.cabinets,
    settings: s,
    lookup,
  });
  if (s.waterHeater === "gas") {
    issues.push({
      level: "info",
      code: "gb55009_gas_heater",
      message: tr(
        `Gas water heater active (GB 55009): exterior forced-exhaust flue required, never install inside enclosed bathroom, keep gas meter hatch ≥300×300 mm unobstructed${s.zeroColdWater ? "; zero-cold-water recirculation loop enabled" : ""}.`,
        `已启用燃气热水器（GB 55009 燃气规范）：强排烟管须直通室外（向下微倾防倒灌），严禁装在密闭卫生间内，燃气表预留 ≥300×300mm 检修口${s.zeroColdWater ? "；已联动零冷水回水管路" : ""}。`,
        `已啟用燃氣熱水爐（GB 55009）：強排煙道直通室外，嚴禁裝於密閉浴室並預留燃氣表檢修口${s.zeroColdWater ? "；已啟用零冷水回水" : ""}。`,
        `ガス給湯器有効：強制排気ダクトの屋外直結・密閉浴室への設置禁止・ガスメーター点検口確保が必要です${s.zeroColdWater ? "（即湯循環ループ有効）" : ""}。`,
      ),
    });
  }

  // ---------- 材料：一管一回路；电线按火、零、地三根算 ----------
  const wifi = computeWifiCoverage(
    fp,
    s,
    activeLevelIndex,
    totalLevels,
    input.utilityPoints,
    input.placements,
    input.lookup,
  );
  const cableM: Record<string, number> = {};
  for (const c of circuits) cableM[String(c.cableMm2)] = r1((cableM[String(c.cableMm2)] ?? 0) + c.lengthM * 3);
  if (multiWayConduitM > 0) {
    cableM["1.5"] = r1((cableM["1.5"] ?? 0) + multiWayConduitM * 2);
  }
  const baseConduitM = r1(circuits.reduce((sum, c) => sum + c.lengthM, 0));
  return {
    settings: s,
    standardRegion: standard.region,
    standard,
    voltage,
    panel,
    networkBox,
    acOutdoors,
    originsInferred,
    inferredOrigins,
    points,
    circuits,
    dataRoute,
    wireless,
    wifi,
    refrigerant,
    crossings,
    risers,
    switchControls,
    applianceChecks,
    hiddenAutoPoints,
    issues,
    totals: {
      circuits: circuits.length,
      demandA,
      conduitM: r1(baseConduitM + multiWayConduitM),
      chaseM: r1(circuits.reduce((sum, c) => sum + c.chaseM, 0)),
      cableM,
      cat6M: dataRoute?.lengthM ?? 0,
      refrigerantM: refrigerant?.lengthM ?? 0,
      boxes: points.filter((p) => p.mount === "wall").length + multiWaySwitchPanels,
      junctions: circuits.reduce((sum, c) => sum + c.junctions, 0),
      neutralSwitches,
      dataPoints,
      apCount,
      crossingCount: crossings.length,
      powerDataBridgeCount,
      manualPoints: points.filter((p) => p.source === "manual").length,
      multiWayConduitM,
      multiWaySwitchPanels,
    },
  };
}
