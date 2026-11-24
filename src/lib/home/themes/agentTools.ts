// Stage 7: Standalone deterministic agent tool definitions & handlers for Whole-Home Style Themes & Budget Sandbox.
// Ready to register into src/lib/agent/tools.ts during unified Phase II merge (zero conflicts in this branch).
import type { ToolDef } from "../../agent/llm";
import { chatArtifact } from "../conversation";
import { designFloorplan } from "../floorplan";
import type { ChatArtifact, Design } from "../types";
import { applyStyleTheme, compareStyleThemes } from "./apply";
import { optimizeForBudget } from "./budgetSandbox";
import { STYLE_THEMES } from "./presets";
import { BUDGET_TIERS, STYLE_THEME_IDS, type BudgetTier, type StyleThemeId } from "./types";

export type ThemeToolContext = {
  design: Design;
  scope?: string[];
};

export type ThemeToolResult = {
  ok: boolean;
  summary: string;
  data: unknown;
  artifact?: ChatArtifact;
};

export const THEME_TOOL_NAMES = [
  "apply_style_theme",
  "compare_style_themes",
  "optimize_budget_sandbox",
] as const;
export type ThemeToolName = (typeof THEME_TOOL_NAMES)[number];

export function isThemeTool(name: string): name is ThemeToolName {
  return (THEME_TOOL_NAMES as readonly string[]).includes(name);
}

export const THEME_TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "apply_style_theme",
      description: `Apply a curated one-click whole-home style theme (${STYLE_THEMES.map((t) => `${t.id}: ${t.name.en}`).join("; ")}). Coordinates wall/floor finishes, per-room tiling specs, custom cabinet finishes, furniture style swaps, and ceiling/lighting mood metadata, returning updated cost breakdown & comparison across all 5 themes.`,
      parameters: {
        type: "object",
        properties: {
          theme_id: { type: "string", enum: [...STYLE_THEME_IDS], description: "Style theme identifier" },
          ensure_cabinets: {
            type: "boolean",
            description: "If true and no custom cabinets exist yet, auto-generate theme-matched custom cabinets (default false)",
          },
        },
        required: ["theme_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "compare_style_themes",
      description:
        "Non-destructively compare all 5 curated whole-home style themes (cream_wood, modern_minimal, japandi_wabi, light_french, senior_practical) side-by-side with hard-decor, tiling, custom cabinet, and furniture landed cost totals and deltas vs the current design.",
      parameters: {
        type: "object",
        properties: {
          ensure_cabinets: {
            type: "boolean",
            description: "If true, include room-matched custom cabinets in the comparison even if none are configured yet",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "optimize_budget_sandbox",
      description:
        "Run the deterministic Budget Slider Sandbox optimizer to balance tile grade/size, custom cabinet board & hardware tier, ceiling/wall finish, and furniture variants against either a tier preset (economy / standard / premium) or an exact target total in local market currency, returning itemized trade-off explanations.",
      parameters: {
        type: "object",
        properties: {
          tier: { type: "string", enum: [...BUDGET_TIERS], description: "Budget tier preset (ignored if target_budget is set)" },
          target_budget: { type: "number", description: "Exact target whole-home budget in local market currency" },
          market: { type: "string", description: "Optional market code override (SG/MY/AU/JP/HK/US/AE)" },
          apply: { type: "boolean", description: "If true (default), apply the optimized finishes, tiling, cabinets and furniture to the current design" },
        },
      },
    },
  },
];

export function runThemeTool(
  name: ThemeToolName,
  args: Record<string, unknown>,
  ctx: ThemeToolContext,
): ThemeToolResult {
  const d = ctx.design;
  if (d.awaitingFloorplan) {
    return {
      ok: false,
      summary: "needs a floor plan",
      data: { error: "Upload or select a floor plan before applying themes or running the budget sandbox." },
    };
  }

  const fp = designFloorplan(d);

  if (name === "compare_style_themes") {
    const ensureCabinets = args.ensure_cabinets === true;
    const comparison = compareStyleThemes(d, { ensureCabinets, fp });
    const currency = comparison[0]?.cost.currency ?? "SGD";
    const cheapest = [...comparison].sort((a, b) => a.cost.totalLocal - b.cost.totalLocal)[0];
    return {
      ok: true,
      summary: `5 themes compared · lowest ${cheapest.themeId} (${currency} ${Math.round(cheapest.cost.totalLocal).toLocaleString("en")})`,
      data: {
        currency,
        themes: comparison.map((item) => ({
          theme_id: item.themeId,
          name: item.name.en,
          total_local: item.cost.totalLocal,
          delta_vs_current_local: item.deltaVsCurrentLocal,
          delta_pct: item.deltaPct,
          breakdown: {
            hard_decor: item.cost.hardDecorLocal,
            tiling: item.cost.tilingLocal,
            cabinets: item.cost.cabinetsLocal,
            furniture: item.cost.furnitureLocal,
          },
          ceiling_style: item.ceilingStyle,
          lighting_mood: item.lightingMood,
          color_temp_k: item.colorTempK,
          swapped_furniture: item.swappedFurnitureCount,
        })),
      },
    };
  }

  if (name === "apply_style_theme") {
    const rawId = typeof args.theme_id === "string" ? args.theme_id : "";
    if (!(STYLE_THEME_IDS as readonly string[]).includes(rawId)) {
      return {
        ok: false,
        summary: "unknown style theme",
        data: { error: `Unknown theme_id "${rawId}". Choose one of: ${STYLE_THEME_IDS.join(", ")}.` },
      };
    }
    const ensureCabinets = args.ensure_cabinets === true;
    const res = applyStyleTheme(d, rawId as StyleThemeId, { ensureCabinets, fp });
    // Mutate ctx.design in place cleanly (matching tools.ts convention)
    d.finishes = res.design.finishes;
    d.tiling = res.design.tiling;
    if (res.design.cabinets) d.cabinets = res.design.cabinets;
    if (res.design.ceilingWall) d.ceilingWall = res.design.ceilingWall;
    if (res.design.lighting) d.lighting = res.design.lighting;
    d.placements = res.design.placements;
    d.themeMeta = res.design.themeMeta;

    return {
      ok: true,
      summary: `${res.theme.name.en} · ${res.cost.currency} ${Math.round(res.cost.totalLocal).toLocaleString("en")}`,
      artifact: chatArtifact(d, "design"),
      data: {
        theme_id: res.theme.id,
        theme_name: res.theme.name.en,
        ceiling_style: res.theme.ceilingStyle,
        lighting_mood: res.theme.lightingMood,
        color_temp_k: res.theme.colorTempK,
        swapped_furniture_count: res.swappedFurniture.length,
        cost: res.cost,
        explain: res.explain.map((e) => e.en),
        comparison: res.comparison.map((c) => ({
          theme_id: c.themeId,
          total_local: c.cost.totalLocal,
          delta_vs_current_local: c.deltaVsCurrentLocal,
        })),
      },
    };
  }

  // optimize_budget_sandbox
  const numTarget =
    typeof args.target_budget === "number" && Number.isFinite(args.target_budget) && args.target_budget > 0
      ? args.target_budget
      : undefined;
  const tierArg =
    typeof args.tier === "string" && (BUDGET_TIERS as readonly string[]).includes(args.tier)
      ? (args.tier as BudgetTier)
      : "standard";
  const marketArg = typeof args.market === "string" ? args.market : d.market;
  const shouldApply = args.apply !== false;

  const res = optimizeForBudget(d, numTarget ?? tierArg, marketArg, fp);
  if (shouldApply) {
    d.tiling = res.design.tiling;
    if (res.design.cabinets) d.cabinets = res.design.cabinets;
    d.placements = res.design.placements;
    d.themeMeta = res.design.themeMeta;
  }

  return {
    ok: true,
    summary: `${res.tier} · ${res.currency} ${Math.round(res.optimizedTotalLocal).toLocaleString("en")} (${res.reachedTarget ? "within target" : "at floor"})`,
    artifact: shouldApply ? chatArtifact(d, "design") : undefined,
    data: {
      applied: shouldApply,
      tier: res.tier,
      currency: res.currency,
      target_budget_local: res.targetBudgetLocal,
      original_total_local: res.originalTotalLocal,
      optimized_total_local: res.optimizedTotalLocal,
      delta_local: res.deltaLocal,
      reached_target: res.reachedTarget,
      feasible_range_local: [res.minPossibleLocal, res.maxPossibleLocal],
      breakdown: res.breakdown,
      tradeoffs: res.tradeoffs.map((t) => ({
        category: t.category,
        action: t.action,
        after: t.afterLabel.en,
        delta_local: t.deltaLocal,
        reason: t.reason.en,
      })),
      explain: res.explain.map((e) => e.en),
    },
  };
}
