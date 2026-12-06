// Pure deterministic bridge between Design MEP/HVAC plans and custom-cabinet RFQ / CNC cutlists.
// Zero homeowner PII: computes only cabinet-local millimeter cutout coordinates and ceiling/hatch clearance warnings.
import { findItem } from "../catalog";
import { electricalPlan } from "../electric/plan";
import { findEstateFloorplan } from "../estateLibrary";
import { computeHvacPlan } from "../hvac";
import { findVillaTemplate } from "../levels";
import { findMarket } from "../markets";
import { plumbingPlan } from "../plumbing/plan";
import { PRESETS } from "../presets";
import type { Design, Floorplan } from "../types";
import {
  collectCabinetMepPoints,
  findCabinetMepCutouts,
  type CabinetMepCutoutHit,
} from "./export";

export type CabinetCutoutSpec = {
  label: string;
  offsetLeftMm: number;
  elevationBottomMm: number;
  elevationFloorMm: number;
  widthMm: number;
  heightMm: number;
  trade: "electric" | "plumbing" | "gas" | "combo";
  kind: string;
};

export type DesignCabinetMepSummary = {
  byCabinetId: Map<string, CabinetMepCutoutHit[]>;
  cutoutSpecsByCabinetId: Map<string, CabinetCutoutSpec[]>;
  hvacWarningsByCabinetId: Map<string, string[]>;
  globalHvacWarnings: string[];
  totalCutouts: number;
  hasGasCutout: boolean;
  hasRobotDockCutout: boolean;
  hasHvacHatchConflict: boolean;
};

function resolveDesignFloorplan(d: Design): Floorplan | undefined {
  if (d.awaitingFloorplan) return undefined;
  if (d.importedFloorplan) return d.importedFloorplan;
  if (!d.floorplanId) return undefined;
  return (
    findVillaTemplate(d.floorplanId)?.baseFloorplan ??
    PRESETS.find((p) => p.id === d.floorplanId) ??
    findEstateFloorplan(d.floorplanId)
  );
}

function defaultCutoutBoxMm(kind: string, trade: CabinetCutoutSpec["trade"]): { widthMm: number; heightMm: number } {
  if (kind === "robot_dock" || kind === "robot_vacuum_dock") return { widthMm: 220, heightMm: 160 };
  if (kind === "gas_valve") return { widthMm: 180, heightMm: 180 };
  if (kind === "sink" || kind === "basin" || kind === "water_cold_hot") return { widthMm: 180, heightMm: 120 };
  if (kind === "tv") return { widthMm: 240, heightMm: 95 };
  if (trade === "plumbing") return { widthMm: 120, heightMm: 120 };
  return { widthMm: 90, heightMm: 90 };
}

function classifyTrade(hit: CabinetMepCutoutHit): CabinetCutoutSpec["trade"] {
  const k = hit.point.kind;
  if (k === "gas_valve") return "gas";
  if (k === "robot_dock" || k === "robot_vacuum_dock") return "combo";
  if (
    hit.point.trade === "plumbing" ||
    ["sink", "dishwasher", "purifier", "disposer", "basin", "toilet", "shower", "water_cold_hot", "drain_floor"].includes(k)
  ) {
    return "plumbing";
  }
  return "electric";
}

export function computeDesignCabinetMepSummary(d: Design): DesignCabinetMepSummary {
  const byCabinetId = new Map<string, CabinetMepCutoutHit[]>();
  const cutoutSpecsByCabinetId = new Map<string, CabinetCutoutSpec[]>();
  const hvacWarningsByCabinetId = new Map<string, string[]>();
  const globalHvacWarnings: string[] = [];

  const items = d.cabinets?.items ?? [];
  if (!items.length) {
    return {
      byCabinetId,
      cutoutSpecsByCabinetId,
      hvacWarningsByCabinetId,
      globalHvacWarnings,
      totalCutouts: 0,
      hasGasCutout: false,
      hasRobotDockCutout: false,
      hasHvacHatchConflict: false,
    };
  }

  const fp = resolveDesignFloorplan(d);
  const market = findMarket(d.market);
  if (!fp || !market) {
    return {
      byCabinetId,
      cutoutSpecsByCabinetId,
      hvacWarningsByCabinetId,
      globalHvacWarnings,
      totalCutouts: 0,
      hasGasCutout: false,
      hasRobotDockCutout: false,
      hasHvacHatchConflict: false,
    };
  }

  let mepPoints: ReturnType<typeof collectCabinetMepPoints> = [];
  let hasGasCutout = false;
  let hasRobotDockCutout = false;
  let totalCutouts = 0;

  try {
    const elec = electricalPlan({
      fp,
      placements: d.placements,
      utilityPoints: d.utilityPoints,
      settings: d.electric,
      market: d.market,
      lookup: findItem,
      levels: d.levels,
      cabinets: d.cabinets,
      petHome: d.petHome,
    });
    const plumb = plumbingPlan({
      fp,
      utilityPoints: d.utilityPoints,
      settings: d.electric,
      market: d.market,
      levels: d.levels,
      placements: d.placements,
      lookup: findItem,
      cabinets: d.cabinets,
    });
    mepPoints = collectCabinetMepPoints(elec, plumb);
  } catch {
    mepPoints = [];
  }

  for (const spec of items) {
    const rawHits = findCabinetMepCutouts(spec, mepPoints);
    // Deduplicate same coordinate/kind hits (e.g. dual electric + plumbing point for robot_dock or gas_valve)
    const seen = new Set<string>();
    const hits: CabinetMepCutoutHit[] = [];
    for (const h of rawHits) {
      const k = `${h.point.kind}|${Math.round(h.offsetFromLeftMm / 20)}|${Math.round(h.elevationFromFloorMm / 20)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      hits.push(h);
    }
    if (hits.length > 0) {
      byCabinetId.set(spec.id, hits);
      const specs: CabinetCutoutSpec[] = hits.map((h) => {
        const trade = classifyTrade(h);
        if (trade === "gas") hasGasCutout = true;
        if (trade === "combo") hasRobotDockCutout = true;
        const box = defaultCutoutBoxMm(h.point.kind, trade);
        const label = h.noteZh.replace(/^背板水电开孔\s*/, "").split(" 离地")[0] || h.point.label || h.point.kind;
        return {
          label,
          offsetLeftMm: h.offsetFromLeftMm,
          elevationBottomMm: h.elevationFromCabinetBottomMm,
          elevationFloorMm: h.elevationFromFloorMm,
          widthMm: box.widthMm,
          heightMm: box.heightMm,
          trade,
          kind: h.point.kind,
        };
      });
      cutoutSpecsByCabinetId.set(spec.id, specs);
      totalCutouts += specs.length;
    }
  }

  let hasHvacHatchConflict = false;
  try {
    const hvac = computeHvacPlan({
      fp,
      market: d.market,
      settings: d.electric,
      placements: d.placements,
      cabinets: d.cabinets,
      ceilingWall: d.ceilingWall,
      household: d.household,
      lookup: findItem,
    });
    const ceilingH = (d.electric?.ceilingH ?? 2.6) * 1000;
    const dropMm = d.electric?.hvac?.ceilingDropMm ?? 300;
    const clearH = Math.round(ceilingH - dropMm);

    for (const u of hvac.acUnits) {
      const roomName = u.roomName["zh-Hans"] || u.roomName.en;
      if (u.accessHatch.blocked) {
        hasHvacHatchConflict = true;
        const msg = `${roomName}中央空调 350×350mm 检修口避让：吊顶净高约 ${Math.round(ceilingH - u.effectiveDropMm)}mm，通顶柜顶封板须退让检修口或改下挂高度`;
        globalHvacWarnings.push(msg);
        for (const cab of items.filter((c) => c.roomId === u.roomId)) {
          const list = hvacWarningsByCabinetId.get(cab.id) ?? [];
          list.push(`避让空调检修口(350×350mm · 净高${Math.round(ceilingH - u.effectiveDropMm)}mm)`);
          hvacWarningsByCabinetId.set(cab.id, list);
        }
      } else {
        for (const cab of items.filter((c) => c.roomId === u.roomId)) {
          const topMm = Math.round((cab.worldPos?.elevationM ?? 0) * 1000) + cab.heightMm;
          if (topMm > ceilingH - u.effectiveDropMm - 10) {
            hasHvacHatchConflict = true;
            const list = hvacWarningsByCabinetId.get(cab.id) ?? [];
            list.push(`暖通吊顶净高避让：柜顶 ${topMm}mm > 吊顶底 ${Math.round(ceilingH - u.effectiveDropMm)}mm，需现场复尺收口或避让空调回风/检修口`);
            hvacWarningsByCabinetId.set(cab.id, list);
          }
        }
      }
    }

    if (d.electric?.hvac?.ceilingDropMm && !globalHvacWarnings.length) {
      for (const cab of items) {
        const topMm = Math.round((cab.worldPos?.elevationM ?? 0) * 1000) + cab.heightMm;
        if (topMm > clearH) {
          hasHvacHatchConflict = true;
          const list = hvacWarningsByCabinetId.get(cab.id) ?? [];
          list.push(`暖通吊顶净高预警：柜顶 ${topMm}mm 超出吊顶净高 ${clearH}mm（吊顶下挂 ${dropMm}mm）`);
          hvacWarningsByCabinetId.set(cab.id, list);
        }
      }
    }

    for (const col of hvac.collisions) {
      if (col.code === "ac_hatch_blocked" || col.code === "ac_return_blocked") {
        hasHvacHatchConflict = true;
        const msg = `${col.roomName["zh-Hans"]}：${col.title["zh-Hans"]}`;
        if (!globalHvacWarnings.includes(msg)) globalHvacWarnings.push(msg);
      }
    }
  } catch {
    // non-fatal when design has no HVAC configuration
  }

  return {
    byCabinetId,
    cutoutSpecsByCabinetId,
    hvacWarningsByCabinetId,
    globalHvacWarnings,
    totalCutouts,
    hasGasCutout,
    hasRobotDockCutout,
    hasHvacHatchConflict,
  };
}
