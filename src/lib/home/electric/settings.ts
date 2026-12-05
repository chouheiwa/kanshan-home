// 电路设计的需求单：默认值、校验、合并，以及计算用到的示意参数。
// 数值都是示意（演示计算流程用），施工前须由当地持牌电工按当地规范核实。
import { object } from "../importPlan";
import { findMarket } from "../markets";
import { mergeHeatingSettings } from "../heating/layout";
import { ERV_MODES, type ErvMode, type HvacSettings } from "../hvac/types";
import {
  MANUAL_POINT_KINDS,
  SWITCH_CONTROL_MODES,
  type ManualMepPoint,
  type ManualPointKind,
  type MultiWaySwitchGroup,
  type PointOverride,
  type SwitchControlMode,
} from "./manualTypes";
import { resolveMepStandard } from "../mep/standards";
import {
  AC_TYPES, INSTALL_METHODS, KITCHEN_APPLIANCES, LAUNDRY_APPLIANCES, MEP_REGION_CODES, ROUTING_MODES, SMART_LEVELS, SMART_PROTOCOLS, WATER_HEATERS, WIFI_TOPOLOGIES,
  type ElectricSettings, type Floorplan, type KitchenAppliance, type LaundryAppliance, type MepRegionCode, type RoutingMode, type WifiTopology,
} from "../types";

export const DEFAULT_CEILING_H = 2.6;
export const DEFAULT_FLOOR_RAISE_MM = 80;
export const DEFAULT_ROUTING_MODE: RoutingMode = "water_top_elec_floor";

/** 按户型面积与楼层数自动推荐默认全屋组网拓扑（小户型 <65㎡ 单主路由 / 常规三房 65–134㎡ 有线 Mesh / 大平层≥135㎡或多层别墅 AC+PoE AP） */
export function defaultWifiTopology(fp?: Floorplan, totalLevels = 1): WifiTopology {
  if (totalLevels > 1) return "ac_poe_ap";
  if (!fp) return "wired_mesh";
  const area = fp.rooms.reduce((sum, r) => sum + (Number.isFinite(r.area) ? r.area : 0), 0);
  if (area >= 135) return "ac_poe_ap";
  if (area > 0 && area < 65) return "single_router";
  return "wired_mesh";
}

/** 按房屋所在司法辖区自动匹配合规水电默认工艺（新加坡默认明线槽/全走顶，日本默认吊顶空腔，中国大陆默认水走顶电走地） */
export function defaultElectric(market: string, mepStandard?: MepRegionCode): ElectricSettings {
  const std = resolveMepStandard(mepStandard ?? market);
  return {
    smartLevel: "ready",
    waterHeater: "storage",
    kitchen: ["hob"],
    laundry: ["washer"],
    install: std.defaultInstall,
    routingMode: std.defaultRoutingMode,
    acType: "split",
    protocol: "wifi",
  };
}

/** 缺省的空调房间：全部卧室和客厅 */
export function defaultAcRooms(fp: Floorplan): string[] {
  return fp.rooms.filter((r) => r.kind === "bedroom" || r.kind === "living").map((r) => r.id);
}

export type ResolvedElectric = ElectricSettings & {
  acRooms: string[];
  ceilingH: number;
  acType: (typeof AC_TYPES)[number];
  protocol: (typeof SMART_PROTOCOLS)[number];
  routingMode: RoutingMode;
  wifiTopology: WifiTopology;
  floorRaiseMm: number;
  zeroColdWater: boolean;
  manualPoints: ManualMepPoint[];
  pointOverrides: Record<string, PointOverride>;
  hiddenAutoPointIds: string[];
  switchGroups?: MultiWaySwitchGroup[];
  hvac: Required<Pick<HvacSettings, "ervMode">> & HvacSettings;
};

/** 计算时用的完整设置：补默认值、丢掉户型里已经不存在的房间 */
export function resolveElectric(settings: ElectricSettings | undefined, fp: Floorplan, market: string, totalLevels = 1): ResolvedElectric {
  const defaults = defaultElectric(market, settings?.mepStandard);
  const s = { ...defaults, ...settings };
  const ids = new Set(fp.rooms.map((r) => r.id));
  const shelterRoomId = s.shelterRoomId && ids.has(s.shelterRoomId) ? s.shelterRoomId : undefined;
  const manualPoints = (s.manualPoints ?? []).filter((p) => ids.has(p.roomId) && p.roomId !== shelterRoomId);
  const switchGroups = s.switchGroups
    ? s.switchGroups.filter((g) => ids.has(g.roomId))
    : undefined;
  const hvacBase = s.hvac ?? {};
  const ervHostRoomId = hvacBase.ervHostRoomId && ids.has(hvacBase.ervHostRoomId) ? hvacBase.ervHostRoomId : undefined;
  return {
    ...s,
    acRooms: (s.acRooms ?? defaultAcRooms(fp)).filter((id) => ids.has(id) && id !== shelterRoomId),
    ceilingH: s.ceilingH ?? DEFAULT_CEILING_H,
    acType: s.acType ?? "split",
    protocol: s.protocol ?? "wifi",
    routingMode: s.routingMode ?? defaults.routingMode ?? DEFAULT_ROUTING_MODE,
    wifiTopology: s.wifiTopology ?? defaultWifiTopology(fp, totalLevels),
    floorRaiseMm: s.floorRaiseMm ?? DEFAULT_FLOOR_RAISE_MM,
    shelterRoomId,
    zeroColdWater: Boolean(s.zeroColdWater && s.waterHeater === "gas"),
    manualPoints,
    pointOverrides: s.pointOverrides ?? {},
    hiddenAutoPointIds: s.hiddenAutoPointIds ?? [],
    ...(switchGroups ? { switchGroups } : {}),
    hvac: {
      ...hvacBase,
      ervMode: hvacBase.ervMode ?? "none",
      ...(ervHostRoomId ? { ervHostRoomId } : {}),
    },
  };
}

const pick = <T extends string>(list: readonly T[], value: unknown, field: string): T => {
  const found = list.find((v) => v === value);
  if (!found) throw new Error(`Unknown ${field}. Use one of: ${list.join(", ")}.`);
  return found;
};

const pickAll = <T extends string>(list: readonly T[], value: unknown, field: string): T[] => {
  if (!Array.isArray(value)) throw new Error(`${field} must be a list.`);
  return [...new Set(value.map((v) => pick(list, v, field)))];
};

const range = (value: unknown, min: number, max: number, field: string, integer = false): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value)))
    throw new Error(`${field} must be ${integer ? "a whole number" : "a number"} from ${min} to ${max}.`);
  return integer ? value : Math.round(value * 100) / 100;
};

/** 把一份（部分）输入合并到现有设置上并校验。null / "" 表示清掉可选字段。 */
export function mergeElectric(base: ElectricSettings | undefined, input: unknown, fp: Floorplan, market: string): ElectricSettings {
  const raw = object(input);
  const out: ElectricSettings = { ...defaultElectric(market), ...base };
  const cleared = (k: string) => raw[k] === null || raw[k] === "";
  const roomIds = new Set(fp.rooms.map((r) => r.id));
  if (raw.smartLevel !== undefined) out.smartLevel = pick(SMART_LEVELS, raw.smartLevel, "smartLevel");
  if (raw.waterHeater !== undefined) out.waterHeater = pick(WATER_HEATERS, raw.waterHeater, "waterHeater");
  if (raw.kitchen !== undefined) out.kitchen = pickAll<KitchenAppliance>(KITCHEN_APPLIANCES, raw.kitchen, "kitchen");
  if (raw.laundry !== undefined) out.laundry = pickAll<LaundryAppliance>(LAUNDRY_APPLIANCES, raw.laundry, "laundry");
  if (raw.install !== undefined) out.install = pick(INSTALL_METHODS, raw.install, "install");
  if (raw.routingMode !== undefined) out.routingMode = pick(ROUTING_MODES, raw.routingMode, "routingMode");
  if (raw.wifiTopology !== undefined) {
    if (cleared("wifiTopology")) delete out.wifiTopology;
    else out.wifiTopology = pick(WIFI_TOPOLOGIES, raw.wifiTopology, "wifiTopology");
  }
  if (raw.mepStandard !== undefined) {
    if (cleared("mepStandard")) delete out.mepStandard;
    else out.mepStandard = pick(MEP_REGION_CODES, raw.mepStandard, "mepStandard");
  }
  if (raw.acType !== undefined) out.acType = pick(AC_TYPES, raw.acType, "acType");
  if (raw.protocol !== undefined) out.protocol = pick(SMART_PROTOCOLS, raw.protocol, "protocol");
  if (raw.acRooms !== undefined) {
    if (cleared("acRooms")) delete out.acRooms;
    else {
      if (!Array.isArray(raw.acRooms) || raw.acRooms.some((id) => typeof id !== "string" || !roomIds.has(id))) throw new Error("acRooms must list room ids from the floor plan.");
      out.acRooms = [...new Set(raw.acRooms as string[])];
    }
  }
  for (const [key, min, max, integer] of [["ceilingH", 2.2, 4, false], ["floorRaiseMm", 20, 250, true], ["panelWays", 1, 60, true], ["mainA", 10, 200, true]] as const) {
    if (raw[key] === undefined) continue;
    if (cleared(key)) delete out[key];
    else out[key] = range(raw[key], min, max, key, integer);
  }
  if (raw.shelterRoomId !== undefined) {
    if (cleared("shelterRoomId")) delete out.shelterRoomId;
    else if (typeof raw.shelterRoomId === "string" && roomIds.has(raw.shelterRoomId)) out.shelterRoomId = raw.shelterRoomId;
    else throw new Error("shelterRoomId must be a room id from the floor plan.");
  }
  // Stage 2: optional underfloor heating settings stored alongside MEP brief
  if (raw.heating !== undefined) {
    if (cleared("heating")) delete out.heating;
    else out.heating = mergeHeatingSettings(out.heating, raw.heating, fp);
  }
  // Item #160: zero-cold-water recirculation loop (paired with gas water heater)
  if (raw.zeroColdWater !== undefined) {
    if (cleared("zeroColdWater") || raw.zeroColdWater === false) delete out.zeroColdWater;
    else if (typeof raw.zeroColdWater === "boolean") out.zeroColdWater = raw.zeroColdWater;
    else throw new Error("zeroColdWater must be a boolean.");
  }
  // Item #160: manual MEP points (max 120 points)
  if (raw.manualPoints !== undefined) {
    if (cleared("manualPoints")) delete out.manualPoints;
    else {
      if (!Array.isArray(raw.manualPoints)) throw new Error("manualPoints must be a list.");
      const seenIds = new Set<string>();
      const cleaned: ManualMepPoint[] = [];
      for (const entry of raw.manualPoints.slice(0, 120)) {
        const item = object(entry);
        const id = typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 48) : `mp_${cleaned.length + 1}`;
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        const roomId = typeof item.roomId === "string" ? item.roomId : "";
        if (!roomIds.has(roomId)) throw new Error(`manualPoints[${id}].roomId must be a valid room id.`);
        const kind = pick<ManualPointKind>(MANUAL_POINT_KINDS, item.kind, "manualPoints.kind");
        const heightMm = range(item.heightMm, 50, 3600, "manualPoints.heightMm", true);
        const offsetCm = range(item.offsetCm ?? 60, 0, 1500, "manualPoints.offsetCm", false);
        const wallIndex = item.wallIndex !== undefined && item.wallIndex !== null
          ? range(item.wallIndex, 0, 64, "manualPoints.wallIndex", true)
          : undefined;
        const label = typeof item.label === "string" && item.label.trim() ? item.label.trim().slice(0, 48) : undefined;
        const note = typeof item.note === "string" && item.note.trim() ? item.note.trim().slice(0, 140) : undefined;
        cleaned.push({
          id,
          roomId,
          kind,
          offsetCm: Math.round(offsetCm),
          heightMm,
          ...(wallIndex !== undefined ? { wallIndex } : {}),
          ...(label ? { label } : {}),
          ...(note ? { note } : {}),
        });
      }
      out.manualPoints = cleaned;
    }
  }
  // Item #160: per-point height / offset / label / note overrides
  if (raw.pointOverrides !== undefined) {
    if (cleared("pointOverrides")) delete out.pointOverrides;
    else {
      const ovObj = object(raw.pointOverrides);
      const nextOv: Record<string, PointOverride> = {};
      for (const [pid, rawVal] of Object.entries(ovObj).slice(0, 200)) {
        if (!pid.trim() || rawVal === null) continue;
        const item = object(rawVal);
        const entry: PointOverride = {};
        if (item.heightMm !== undefined && item.heightMm !== null) {
          entry.heightMm = range(item.heightMm, 50, 3600, `pointOverrides[${pid}].heightMm`, true);
        }
        if (item.offsetCm !== undefined && item.offsetCm !== null) {
          entry.offsetCm = Math.round(range(item.offsetCm, 0, 1500, `pointOverrides[${pid}].offsetCm`, false));
        }
        if (item.wallIndex !== undefined && item.wallIndex !== null) {
          entry.wallIndex = range(item.wallIndex, 0, 64, `pointOverrides[${pid}].wallIndex`, true);
        }
        if (typeof item.label === "string" && item.label.trim()) {
          entry.label = item.label.trim().slice(0, 48);
        }
        if (typeof item.note === "string" && item.note.trim()) {
          entry.note = item.note.trim().slice(0, 140);
        }
        if (Object.keys(entry).length > 0) nextOv[pid.trim().slice(0, 48)] = entry;
      }
      out.pointOverrides = nextOv;
    }
  }
  // Item #160: hidden/deleted auto point IDs
  if (raw.hiddenAutoPointIds !== undefined) {
    if (cleared("hiddenAutoPointIds")) delete out.hiddenAutoPointIds;
    else {
      if (!Array.isArray(raw.hiddenAutoPointIds)) throw new Error("hiddenAutoPointIds must be a list.");
      out.hiddenAutoPointIds = [
        ...new Set(
          raw.hiddenAutoPointIds
            .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
            .map((v) => v.trim().slice(0, 48)),
        ),
      ].slice(0, 200);
    }
  }
  // Item #160: dual-way / three-way switch control groups
  if (raw.switchGroups !== undefined) {
    if (cleared("switchGroups")) delete out.switchGroups;
    else {
      if (!Array.isArray(raw.switchGroups)) throw new Error("switchGroups must be a list.");
      const groups: MultiWaySwitchGroup[] = [];
      const seen = new Set<string>();
      for (const entry of raw.switchGroups.slice(0, 40)) {
        const g = object(entry);
        const id = typeof g.id === "string" && g.id.trim() ? g.id.trim().slice(0, 48) : `swg_${groups.length + 1}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const roomId = typeof g.roomId === "string" ? g.roomId : "";
        if (!roomIds.has(roomId)) throw new Error(`switchGroups[${id}].roomId must be a valid room id.`);
        const mode = pick<SwitchControlMode>(SWITCH_CONTROL_MODES, g.mode ?? "two_way", "switchGroups.mode");
        const name = typeof g.name === "string" && g.name.trim() ? g.name.trim().slice(0, 60) : `${mode === "three_way" ? "三控" : "双控"}组 ${groups.length + 1}`;
        const switchPointIds = Array.isArray(g.switchPointIds)
          ? [...new Set(g.switchPointIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim().slice(0, 48)))].slice(0, 4)
          : [];
        const lightPointIds = Array.isArray(g.lightPointIds)
          ? [...new Set(g.lightPointIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim().slice(0, 48)))].slice(0, 8)
          : [];
        groups.push({
          id,
          roomId,
          name,
          mode,
          switchPointIds,
          lightPointIds,
          ...(g.autoGenerated === true ? { autoGenerated: true } : {}),
        });
      }
      out.switchGroups = groups;
    }
  }
  // Item #160: central AC & whole-home ERV fresh-air settings
  if (raw.hvac !== undefined) {
    if (cleared("hvac")) delete out.hvac;
    else {
      const hRaw = object(raw.hvac);
      const nextHvac: HvacSettings = { ...(out.hvac ?? {}) };
      if (hRaw.ervMode !== undefined) nextHvac.ervMode = pick<ErvMode>(ERV_MODES, hRaw.ervMode, "hvac.ervMode");
      if (hRaw.ervAirflowM3h !== undefined) {
        if (hRaw.ervAirflowM3h === null || hRaw.ervAirflowM3h === "") delete nextHvac.ervAirflowM3h;
        else nextHvac.ervAirflowM3h = range(hRaw.ervAirflowM3h, 100, 800, "hvac.ervAirflowM3h", true);
      }
      if (hRaw.ervHostRoomId !== undefined) {
        if (hRaw.ervHostRoomId === null || hRaw.ervHostRoomId === "") delete nextHvac.ervHostRoomId;
        else if (typeof hRaw.ervHostRoomId === "string" && roomIds.has(hRaw.ervHostRoomId)) nextHvac.ervHostRoomId = hRaw.ervHostRoomId;
        else throw new Error("hvac.ervHostRoomId must be a valid room id.");
      }
      if (hRaw.ceilingDropMm !== undefined) {
        if (hRaw.ceilingDropMm === null || hRaw.ceilingDropMm === "") delete nextHvac.ceilingDropMm;
        else nextHvac.ceilingDropMm = range(hRaw.ceilingDropMm, 180, 550, "hvac.ceilingDropMm", true);
      }
      out.hvac = nextHvac;
    }
  }
  return out;
}

/** 市场电压（"230V" → 230）；未知市场按 230V */
export function marketVoltage(market: string): number {
  const v = Number.parseInt(findMarket(market)?.voltage ?? "", 10);
  return Number.isFinite(v) && v > 0 ? v : 230;
}

// ---------- 示意计算参数 ----------
/** 共用回路的装箱上限（点数只数有负荷的点）和同时使用系数 */
export const SHARED_LIMITS = {
  lighting: { maxPoints: 8, maxW: 1200, diversity: 1 },
  general: { maxPoints: 8, maxW: 3000, diversity: 0.5 },
  kitchen: { maxPoints: 6, maxW: 3600, diversity: 0.6 },
  bathroom: { maxPoints: 4, maxW: 2000, diversity: 0.8 },
  laundry: { maxPoints: 3, maxW: 3600, diversity: 0.8 },
} as const;

/** 各类回路断路器的下限（安） */
export const MIN_BREAKER: Record<string, number> = { lighting: 10, general: 20, kitchen: 20, bathroom: 16, laundry: 20, ac: 16, water_heater: 20, hob: 32, oven: 20 };
export const BREAKERS = [6, 10, 16, 20, 25, 32, 40, 50, 63];
/** 断路器 → 最小线径（mm²），示意 */
export const CABLE_FOR_BREAKER: [number, number][] = [[10, 1.5], [20, 2.5], [25, 4], [32, 6], [40, 10], [50, 16], [63, 16]];
export const CABLES = [1.5, 2.5, 4, 6, 10, 16, 25];
export const COPPER_RHO = 0.0175; // Ω·mm²/m
export const DROP_LIMIT = 0.03; // 电压降上限 3%
export const SIMULTANEITY = 0.6; // 入户总需求：各回路设计电流之和 × 同时使用系数
