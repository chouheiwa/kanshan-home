// Stage 11: Main orchestrator & browser-safe barrel exports for Non-Standard Renovation
// (Wall Demolition/Reconstruction, Structural Elements, Floor Borders & Magnetic Track Lighting).
import { tr } from "../electric/labels";
import { findMarket, MARKETS } from "../markets";
import type { Floorplan, I18n, WallClue } from "../types";
import { evaluateDecorAdvanced } from "./decorAdvanced";
import { evaluateDemolition } from "./demolition";
import { evaluateStructuralElements } from "./structural";
import type { RenovationBom, RenovationSettings } from "./types";

export * from "./types";
export * from "./demolition";
export * from "./structural";
export * from "./decorAdvanced";
// Note: import agent tools directly from "./agentTools" on the server to keep this barrel 100% browser-safe.

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Compute the complete deterministic Renovation BOM:
 * - Red/Blue wall demolition & reconstruction (enforcing Load-Bearing Safety Lock)
 * - Structural columns, flues, pipe shafts, arched doorways & recessed wall niches
 * - Floor border lines / medallions / hex-wood transitions & recessed magnetic-track lighting
 */
export function buildRenovationBom(
  settings: RenovationSettings,
  fp?: Floorplan & { wallClues?: WallClue[] },
  marketCode = "SG",
  shelterRoomId?: string,
): RenovationBom {
  const market = findMarket(marketCode) ?? MARKETS[0];
  const demolition = evaluateDemolition(settings.walls, { fp, marketCode: market.code, shelterRoomId });
  const structural = evaluateStructuralElements(settings.structural, { fp, marketCode: market.code });
  const decor = evaluateDecorAdvanced(settings.floorBorders, settings.magneticTracks, { fp, marketCode: market.code });

  const totalCostCny = r2(demolition.totalCostCny + structural.totalCostCny + decor.totalCostCny);
  const totalLowLocal = r2(demolition.lowLocal + structural.lowLocal + decor.lowLocal);
  const totalHighLocal = r2(demolition.highLocal + structural.highLocal + decor.highLocal);

  const safetyBlockedCount = demolition.blockedLoadBearingCount;
  const warningsCount = demolition.issues.filter((i) => i.level === "warn").length;

  const explain: I18n[] = [
    ...demolition.explain,
    ...structural.explain,
    ...decor.explain,
  ];
  if (totalCostCny > 0) {
    explain.push(
      tr(
        `Combined non-standard renovation estimate (${market.name.en}): ${market.currency} ${Math.round(totalLowLocal).toLocaleString("en")}–${Math.round(totalHighLocal).toLocaleString("en")} (base ¥${Math.round(totalCostCny).toLocaleString("en")}).`,
        `拆改与非标造型合计参考（${market.name["zh-Hans"]}）：${market.currency} ${Math.round(totalLowLocal).toLocaleString("en")}–${Math.round(totalHighLocal).toLocaleString("en")}（基准 ¥${Math.round(totalCostCny).toLocaleString("en")}）。`,
        `拆改與非標造型合計參考（${market.name["zh-Hant"]}）：${market.currency} ${Math.round(totalLowLocal).toLocaleString("en")}–${Math.round(totalHighLocal).toLocaleString("en")}（基準 ¥${Math.round(totalCostCny).toLocaleString("en")}）。`,
        `解体・造作・特殊内装 合計目安（${market.name.ja}）：${market.currency} ${Math.round(totalLowLocal).toLocaleString("en")}〜${Math.round(totalHighLocal).toLocaleString("en")}。`,
      ),
    );
  }

  return {
    settings,
    market: market.code,
    currency: market.currency,
    demolition,
    structural,
    decor,
    totalCostCny,
    totalLowLocal,
    totalHighLocal,
    safetyBlockedCount,
    warningsCount,
    explain,
  };
}
