// Stage 3: Main orchestrator & public exports for the C-end Parametric Custom Cabinet Studio & 2D Cutlist Engine.
import { computeCabinetCost } from "./costing";
import { decomposeCabinet } from "./geometry";
import { optimizeCutlist } from "./optimizer";
import type { CabinetBom, CabinetSettings, HardwareItem, HardwareKind } from "./types";

export * from "./types";
export * from "./clearance";
export * from "./presets";
export * from "./geometry";
export * from "./advanced"; // Stage 11
export * from "../cabinetCustom"; // Item #169
export * from "./optimizer";
export * from "./costing";
export * from "./export";
// Note: import agent tools directly from "./agentTools" on the server to keep this barrel 100% browser-safe.

/**
 * Compute the complete deterministic custom-cabinet BOM:
 * parametric panel decompositions, 2D sheet nesting layout, aggregated hardware BOM,
 * transparent projection-vs-expanded-vs-factory costing, and flat-pack shipping volume/weight.
 */
export function buildCabinetBom(settings: CabinetSettings, marketCode = "SG"): CabinetBom {
  const decompositions = settings.items.map((spec) => decomposeCabinet(spec));
  const allPanels = decompositions.flatMap((d) => d.panels);
  const layout = optimizeCutlist(allPanels, {
    boardFormatId: settings.boardFormatId,
    kerfMm: settings.kerfMm,
    minOffcutMm: settings.minOffcutMm,
  });
  const cost = computeCabinetCost(decompositions, layout, marketCode);

  // Aggregate hardware across all cabinets by (kind, tier)
  const hwMap = new Map<string, HardwareItem>();
  for (const dec of decompositions) {
    for (const h of dec.hardware) {
      const key = `${h.kind}|${h.tier}`;
      const prev = hwMap.get(key);
      if (prev) {
        prev.qty += h.qty;
        prev.totalCny = Math.round((prev.totalCny + h.totalCny) * 100) / 100;
      } else {
        hwMap.set(key, { ...h });
      }
    }
  }
  const kindOrder: HardwareKind[] = [
    "hinge_soft_close",
    "corner_hinge_165",
    "door_straightener",
    "drawer_slide_pair",
    "trouser_rack",
    "corner_carousel",
    "sliding_track_set",
    "alu_glass_m2",
    "gola_profile_m",
    "push_opener",
    "sensor_led_strip",
    "led_driver",
    "hanging_rod",
    "handle",
    "shelf_pin",
    "cam_connector",
    "adjustable_foot",
    "anti_tip_bracket",
  ];
  const hardwareSummary = [...hwMap.values()].sort(
    (a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind),
  );

  const totalPanels = allPanels.reduce((s, p) => s + p.qty, 0);
  const totalEdgeBandingM = Math.round(decompositions.reduce((s, d) => s + d.edgeBandingM, 0) * 100) / 100;

  return {
    settings,
    decompositions,
    layout,
    cost,
    totalCabinets: settings.items.length,
    totalPanels,
    totalSheets: layout.totalSheets,
    totalEdgeBandingM,
    hardwareSummary,
    flatPackCbm: cost.flatPackCbm,
    flatPackWeightKg: cost.flatPackWeightKg,
  };
}
