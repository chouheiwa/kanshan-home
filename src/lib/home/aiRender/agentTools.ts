// Stage 10: Self-contained deterministic agent tool definitions & handlers for
// Geometry-Constrained AI 10-Second Photoreal Render & Raw-Room Virtual Staging.
// Ready for 2-line registration in src/lib/agent/tools.ts during unified Phase III merge:
//   import { AI_RENDER_TOOL_DEFS, isAiRenderTool, runAiRenderTool } from "../home/aiRender/agentTools";
//   (append ...AI_RENDER_TOOL_DEFS to TOOL_DEFS and add: if (isAiRenderTool(name)) return runAiRenderTool(name, args, { design: d, scope: scope ?? undefined });)
import type { ToolDef } from "../../agent/llm";
import { chatArtifact } from "../conversation";
import { designFloorplan } from "../floorplan";
import type { ChatArtifact, Design, Room } from "../types";
import { buildArchitecturalPrompt, buildVirtualStagingPrompt, buildVirtualStagingSummary, isAiRenderStyle } from "./prompts";
import { AI_RENDER_STYLES, type AiRenderStyle } from "./types";

export type AiRenderToolContext = {
  design: Design;
  scope?: string[];
};

export type AiRenderToolResult = {
  ok: boolean;
  summary: string;
  data: unknown;
  artifact?: ChatArtifact;
};

export const AI_RENDER_TOOL_NAMES = ["generate_ai_render", "virtual_stage_room"] as const;
export type AiRenderToolName = (typeof AI_RENDER_TOOL_NAMES)[number];

export function isAiRenderTool(name: string): name is AiRenderToolName {
  return (AI_RENDER_TOOL_NAMES as readonly string[]).includes(name);
}

const ROOM_KINDS: readonly Room["kind"][] = ["living", "bedroom", "kitchen", "bathroom", "balcony", "other"];

export const AI_RENDER_TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "generate_ai_render",
      description:
        "Prepare a geometry-constrained 10-second AI photorealistic render brief and architectural prompt for a specific room in the current design, pulling exact room dimensions, finishes, tiling, cabinets, lighting, and furniture so the rendered view stays faithful to the floorplan.",
      parameters: {
        type: "object",
        properties: {
          room_id: {
            type: "string",
            description: "Target room_id from get_floorplan (defaults to the living room or first room)",
          },
          style: {
            type: "string",
            enum: AI_RENDER_STYLES,
            description: "Photorealistic rendering style preset",
          },
          prompt_override: {
            type: "string",
            description: "Optional user direction for local mask redraw or atmospheric nuance",
          },
          local_inpaint: {
            type: "boolean",
            description: "True if preparing a local brush-mask redraw prompt",
          },
        },
        required: ["style"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "virtual_stage_room",
      description:
        "Prepare a raw/empty room photo virtual staging prompt and matched material & budget range estimate for renovating an unfinished room into one of the 6 curated architectural styles.",
      parameters: {
        type: "object",
        properties: {
          room_kind: {
            type: "string",
            enum: ROOM_KINDS,
            description: "Room type of the uploaded raw photo",
          },
          style: {
            type: "string",
            enum: AI_RENDER_STYLES,
            description: "Target renovation style preset",
          },
          room_area_m2: {
            type: "number",
            description: "Approximate floor area in square metres (4–120)",
          },
          custom_prompt: {
            type: "string",
            description: "Optional homeowner preference (e.g., curved sofa, walnut TV wall)",
          },
        },
        required: ["room_kind", "style"],
      },
    },
  },
];

export function runAiRenderTool(
  name: AiRenderToolName,
  args: Record<string, unknown>,
  ctx: AiRenderToolContext,
): AiRenderToolResult {
  const d = ctx.design;
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  const num = (k: string) => (typeof args[k] === "number" && Number.isFinite(args[k]) ? (args[k] as number) : undefined);
  const bool = (k: string) => (typeof args[k] === "boolean" ? (args[k] as boolean) : undefined);

  const rawStyle = str("style");
  const style: AiRenderStyle = isAiRenderStyle(rawStyle) ? rawStyle : "cream_wood";

  if (name === "generate_ai_render") {
    const fp = d.awaitingFloorplan ? null : designFloorplan(d);
    if (!fp) {
      return {
        ok: false,
        summary: "needs a floor plan",
        data: { error: "Upload or pick a floor plan before generating a room AI render." },
      };
    }

    const roomId = str("room_id");
    if (roomId && !fp.rooms.some((r) => r.id === roomId)) {
      return {
        ok: false,
        summary: "unknown room",
        data: { error: `Unknown room_id "${roomId}". Use get_floorplan to inspect room IDs.` },
      };
    }
    if (roomId && ctx.scope?.length && !ctx.scope.includes(roomId)) {
      return {
        ok: false,
        summary: "outside selected rooms",
        data: { error: `Room "${roomId}" is outside the selected rooms (${ctx.scope.join(", ")}).` },
      };
    }

    const bundle = buildArchitecturalPrompt(d, fp, {
      roomId,
      style,
      promptOverride: str("prompt_override"),
      hasMask: bool("local_inpaint") ?? false,
    });

    return {
      ok: true,
      summary: `${bundle.stylePreset.label.en} · ${bundle.roomNameEn} (${bundle.roomDimsM.areaM2}m²)`,
      artifact: chatArtifact(d, "design", bundle.roomId),
      data: {
        style,
        style_label: bundle.stylePreset.label.en,
        room_id: bundle.roomId,
        room_name: bundle.roomNameEn,
        room_dims_m: bundle.roomDimsM,
        furniture_count: bundle.furnitureCount,
        materials_used: bundle.materialsUsed,
        prompt: bundle.prompt,
        negative_prompt: bundle.negativePrompt,
        render_endpoint: `/api/designs/${d.id}/ai-render`,
        mode_available: process.env.AI_RENDER_API_KEY?.trim() ? "cloud_ai" : "studio_preview",
      },
    };
  }

  // virtual_stage_room
  const rawKind = str("room_kind");
  const roomKind: Room["kind"] = ROOM_KINDS.includes(rawKind as Room["kind"]) ? (rawKind as Room["kind"]) : "living";
  const areaM2 = num("room_area_m2");
  const built = buildVirtualStagingPrompt({
    roomKind,
    style,
    roomAreaM2: areaM2,
    customPrompt: str("custom_prompt"),
  });
  const summary = buildVirtualStagingSummary({
    roomKind,
    style,
    roomAreaM2: areaM2,
    marketCode: d.market,
  });

  return {
    ok: true,
    summary: `${built.stylePreset.label.en} ${roomKind} · ${summary.currency} ${summary.estimatedLowLocal.toLocaleString("en")}–${summary.estimatedHighLocal.toLocaleString("en")}`,
    artifact: chatArtifact(d, "design"),
    data: {
      room_kind: roomKind,
      style,
      style_label: built.stylePreset.label.en,
      area_m2: summary.areaM2,
      prompt: built.prompt,
      negative_prompt: built.negativePrompt,
      estimated_low_cny: summary.estimatedLowCny,
      estimated_high_cny: summary.estimatedHighCny,
      estimated_low_local: summary.estimatedLowLocal,
      estimated_high_local: summary.estimatedHighLocal,
      currency: summary.currency,
      materials: summary.materials.map((m) => ({
        category: m.category.en,
        spec: m.spec.en,
        est_cny: m.estCny,
        est_local: m.estLocal,
      })),
      render_endpoint: `/api/designs/${d.id}/ai-render`,
    },
  };
}
