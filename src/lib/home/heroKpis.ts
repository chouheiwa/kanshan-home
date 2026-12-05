// Deterministic server-side computation of the 4 official homepage Hero KPIs
// directly from the official 3D demo showroom (sg-hdb-4rm Turn 5), AC+PoE 5GHz Wi-Fi
// heatmap solver, built-in 5-region MEP standard registry, and deterministic budget engine.
import { buildConversationalDemoBundle } from "./demoScript";
import { PRIMARY_MEP_REGIONS } from "./mep/standards";
import { computeWifiCoverage } from "./mep/wifiHeatmap";
import { PRESETS } from "./presets";
import type { Design } from "./types";

export type HeroKpiStats = {
  /** Official dual-bath Turn-5 demo showroom verified zero-clip furnishings + custom cabinets */
  furnishingCount: number;
  /** Official demo showroom AC+PoE AP 5GHz fast-coverage percentage */
  wifi5gCoveragePct: number;
  /** Built-in regional MEP & policy compliance standards count */
  regionStandardCount: number;
  /** Deterministic Foshan factory-direct landed savings % vs local retail midpoint on official demo */
  foshanSavingPct: number;
};

let cachedHeroKpis: HeroKpiStats | null = null;

/**
 * Computes the 4 homepage Hero KPI numbers deterministically from real engine modules.
 * Memoized in-process after first call (inputs are immutable preset/engine constants).
 */
export function computeOfficialHeroKpis(): HeroKpiStats {
  if (cachedHeroKpis) return cachedHeroKpis;

  const fp = PRESETS.find((p) => p.id === "sg-hdb-4rm") ?? PRESETS[0];
  const baseDesign: Design = {
    id: "official-hero-kpi-demo",
    homeId: "official-hero-kpi-home",
    title: "Official Demo Showroom",
    floorplanId: fp.id,
    market: "SG",
    lang: "zh-Hans",
    finishes: { wallColor: "#efe9de", wallpaper: "plain", floor: "oak" },
    placements: [],
    notes: [],
    messages: [],
    createdAt: 0,
    updatedAt: 0,
  };

  const bundle = buildConversationalDemoBundle(fp, baseDesign);
  const turn5 = bundle.turn5Design;
  const finalMetrics = bundle.metricsByTurn[5];

  const furnishingCount =
    turn5.placements.length + (turn5.cabinets?.items.length ?? 0);
  const wifi = computeWifiCoverage(
    fp,
    { ...turn5.electric, wifiTopology: "ac_poe_ap" },
    0,
    1,
    turn5.utilityPoints,
  );
  const wifi5gCoveragePct = Math.max(0, Math.min(100, Math.round(wifi.overallCoveragePct)));
  const regionStandardCount = PRIMARY_MEP_REGIONS.length;
  const foshanSavingPct = Math.max(0, Math.round(finalMetrics.savingPct));

  cachedHeroKpis = {
    furnishingCount,
    wifi5gCoveragePct,
    regionStandardCount,
    foshanSavingPct,
  };
  return cachedHeroKpis;
}
