// Stage 4: Optional Local MCP (Model Context Protocol) JSON-RPC 2.0 Adapter.
// Zero-dependency pure TypeScript clean-room implementation inspired by pascalorg/editor (MIT) packages/mcp.
// Exposes kanshan-home's deterministic tools (TOOL_DEFS / runTool) and read-only design summary resources
// with explicit local design-ID scoping, SQLite optimistic concurrency (store.updateDesign), and safe error formatting.

import { report } from "../home/budget";
import { buildCabinetBom } from "../home/cabinet";
import { designFloorplan } from "../home/floorplan";
import { analyzeFloorplanUsage } from "../home/spatial";
import * as store from "../home/store";
import { planSummary } from "../home/summary";
import type { Design } from "../home/types";
import { unitsOf } from "../home/units";
import { TOOL_DEFS, runTool } from "./tools";

export const MCP_PROTOCOL_VERSION = "2024-11-05";
export const MCP_SERVER_INFO = {
  name: "kanshan-home",
  version: "0.1.0",
} as const;

export const JSONRPC_ERRORS = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export type JsonRpcId = string | number | null;

export type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
};

export type JsonRpcErrorObject = {
  code: number;
  message: string;
  data?: unknown;
};

export type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: JsonRpcErrorObject;
};

export type McpToolDescriptor = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type McpResourceDescriptor = {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
};

export type McpServerOptions = {
  /** Explicitly scoped local design ID (e.g. from --design or KANSHAN_DESIGN_ID). */
  designId?: string;
  /** Allow callers to override design_id per tool call (defaults to false when designId is pinned, true otherwise). */
  allowDesignIdOverride?: boolean;
  /** Optional room-ID scope restriction enforced by runTool. */
  rooms?: string[];
  /** When true, mutating tools are rejected with a safe error. */
  readOnly?: boolean;
  /** Optional allowlist of tool names. */
  allowedTools?: string[];
};

const READ_ONLY_TOOLS = new Set<string>([
  "get_floorplan",
  "search_catalog",
  "get_budget",
  "compare_plans",
  "fit_budget",
  "pool_estimate",
  "estate_insights",
  "find_similar",
  "match_set",
  "estimate_materials",
  "get_cabinet_bom",
  "audit_contract",
  "check_spatial_clearance",
  "auto_electrical",
  "auto_plumbing",
  "show_result",
]);

const DESIGN_ID_RE = /^[a-z0-9]{6,20}$/;
const RESOURCE_URI_RE = /^kanshan:\/\/design\/([a-z0-9]{6,20})\/(summary|spatial)$/;

class ToolRejectedSignal extends Error {
  readonly result: { ok: boolean; summary: string; data: unknown };
  constructor(result: { ok: boolean; summary: string; data: unknown }) {
    super(result.summary);
    this.result = result;
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function errResp(id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

function okResp(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function safeErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    // Strip file paths or multiline stack noise for safe external MCP responses
    return err.message.split("\n")[0].slice(0, 240);
  }
  return "Internal execution error.";
}

function buildDesignSummaryResource(d: Design) {
  const fp = d.awaitingFloorplan ? null : designFloorplan(d);
  const rep = report(d);
  const summary = planSummary(d);
  const cabinetBom = d.cabinets?.items?.length ? buildCabinetBom(d.cabinets, d.market) : null;
  const spatial = fp
    ? analyzeFloorplanUsage(fp, d.placements, {
        cabinets: d.cabinets,
        household: d.household,
        units: unitsOf(d),
        includeBathroomFixtures: true,
      })
    : null;

  return {
    designId: d.id,
    title: d.title ?? null,
    market: d.market,
    lang: d.lang,
    units: unitsOf(d),
    floorplan: fp
      ? {
          id: fp.id,
          name: fp.name.en,
          rooms: fp.rooms.map((r) => ({ id: r.id, kind: r.kind, name: r.name.en, areaM2: r.area })),
          doors: fp.doors.length,
        }
      : null,
    counts: {
      placements: d.placements.length,
      customCabinets: d.cabinets?.items?.length ?? 0,
      risks: summary.risks,
      warnings: summary.warns,
    },
    budget: {
      currency: rep.budget.currency,
      totalLocal: rep.budget.totalLocal,
      rangeLocal: [rep.budget.lowLocal, rep.budget.highLocal],
      cbm: rep.budget.cbm,
      freightMode: rep.budget.freightMode,
      savingPct: rep.budget.savingPct,
    },
    cabinets: cabinetBom
      ? {
          totalCabinets: cabinetBom.totalCabinets,
          totalSheets: cabinetBom.totalSheets,
          utilizationPct: cabinetBom.layout.overallUtilizationPct,
          factoryDirectCny: cabinetBom.cost.factoryDirectCny,
        }
      : null,
    spatial: spatial
      ? {
          passed: spatial.passed,
          accessibilityMode: spatial.accessibilityMode,
          requiredClearanceM: spatial.requiredClearanceM,
          minCorridorClearanceM: spatial.minCorridorClearanceM,
          doorSwingConflicts: spatial.doorSwingConflicts.length,
          unreachableTargets: spatial.unreachableTargets.length,
          angledWallRooms: spatial.angledWallRooms,
        }
      : null,
    compliance: rep.compliance.map((c) => ({
      level: c.level,
      kind: c.kind,
      itemId: c.itemId,
      message: c.message.en,
    })),
  };
}

function buildDesignSpatialResource(d: Design) {
  const fp = d.awaitingFloorplan ? null : designFloorplan(d);
  if (!fp) {
    return { designId: d.id, awaitingFloorplan: true, rooms: [] };
  }
  const spatial = analyzeFloorplanUsage(fp, d.placements, {
    cabinets: d.cabinets,
    household: d.household,
    units: unitsOf(d),
    includeBathroomFixtures: true,
  });
  return {
    designId: d.id,
    passed: spatial.passed,
    accessibilityMode: spatial.accessibilityMode,
    requiredClearanceM: spatial.requiredClearanceM,
    minCorridorClearanceM: spatial.minCorridorClearanceM,
    angledWallRooms: spatial.angledWallRooms,
    doorSwingConflicts: spatial.doorSwingConflicts.map((c) => ({
      doorId: c.doorId,
      roomId: c.roomId,
      obstacleId: c.obstacleId,
      source: c.obstacleSource,
      penetrationM: c.penetrationM,
      message: c.message.en,
    })),
    unreachableTargets: spatial.unreachableTargets.map((t) => ({
      roomId: t.roomId,
      targetId: t.targetId,
      kind: t.kind,
      label: t.label.en,
      bottleneckWidthM: t.bottleneckWidthM,
      requiredWidthM: t.requiredWidthM,
    })),
    rooms: spatial.rooms.map((r) => ({
      roomId: r.roomId,
      name: r.roomName.en,
      hasAngledWalls: r.hasAngledWalls,
      requiredClearanceM: r.requiredClearanceM,
      minCorridorClearanceM: r.minCorridorClearanceM,
      maxOpenDiameterM: r.maxOpenDiameterM,
      walkableAreaM2: r.walkableAreaM2,
      blockedAreaM2: r.blockedAreaM2,
      doorSwingAreaM2: r.doorSwingAreaM2,
      passed: r.passed,
      explain: r.explain.map((e) => e.en),
    })),
    explain: spatial.explain.map((e) => e.en),
  };
}

/**
 * Create a lightweight, stateful-free JSON-RPC 2.0 MCP server handler bound to local SQLite storage.
 */
export function createMcpServer(options: McpServerOptions = {}) {
  const pinnedDesignId = options.designId?.trim() || undefined;
  if (pinnedDesignId && !DESIGN_ID_RE.test(pinnedDesignId)) {
    throw new Error(`Invalid designId scope "${pinnedDesignId}". Expected 6-20 lowercase alphanumeric characters.`);
  }
  const allowOverride = options.allowDesignIdOverride ?? !pinnedDesignId;
  const readOnly = options.readOnly === true;
  const roomScope = options.rooms?.length ? options.rooms : undefined;
  const allowedSet = options.allowedTools?.length ? new Set(options.allowedTools) : null;

  const activeDefs = TOOL_DEFS.filter((t) => {
    const name = t.function.name;
    if (allowedSet && !allowedSet.has(name)) return false;
    if (readOnly && !READ_ONLY_TOOLS.has(name)) return false;
    return true;
  });
  const activeDefMap = new Map(activeDefs.map((t) => [t.function.name, t]));

  function listTools(): McpToolDescriptor[] {
    return activeDefs.map((def) => {
      const baseParams = (def.function.parameters ?? { type: "object", properties: {} }) as {
        type?: string;
        properties?: Record<string, unknown>;
        required?: string[];
      };
      const properties: Record<string, unknown> = { ...(baseParams.properties ?? {}) };
      const required = [...(baseParams.required ?? [])];

      if (allowOverride) {
        properties.design_id = {
          type: "string",
          description: pinnedDesignId
            ? `Optional local kanshan-home design ID (defaults to ${pinnedDesignId}).`
            : "Local kanshan-home design ID to operate on.",
        };
        if (!pinnedDesignId && !required.includes("design_id")) {
          required.unshift("design_id");
        }
      }

      return {
        name: def.function.name,
        description: def.function.description,
        inputSchema: {
          type: "object",
          properties,
          ...(required.length ? { required } : {}),
        },
      };
    });
  }

  function resolveScopedDesignId(rawArgs: Record<string, unknown>): { ok: true; designId: string } | { ok: false; message: string } {
    const requested = typeof rawArgs.design_id === "string" && rawArgs.design_id.trim() ? rawArgs.design_id.trim() : undefined;
    if (pinnedDesignId && !allowOverride) {
      if (requested && requested !== pinnedDesignId) {
        return {
          ok: false,
          message: `This MCP server is scoped strictly to design_id "${pinnedDesignId}"; cross-design access to "${requested}" is not allowed.`,
        };
      }
      return { ok: true, designId: pinnedDesignId };
    }
    const target = requested ?? pinnedDesignId;
    if (!target) {
      return { ok: false, message: "Missing required parameter: design_id (or start server with --design <id>)." };
    }
    if (!DESIGN_ID_RE.test(target)) {
      return { ok: false, message: `Invalid design_id "${target}".` };
    }
    return { ok: true, designId: target };
  }

  async function handleToolsCall(id: JsonRpcId, params: Record<string, unknown>): Promise<JsonRpcResponse> {
    const name = typeof params.name === "string" ? params.name : "";
    if (!name) return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, "Missing required param: name.");

    if (params.arguments !== undefined && !isPlainObject(params.arguments)) {
      return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, "Tool arguments must be a JSON object.");
    }

    if (!activeDefMap.has(name)) {
      if (readOnly && TOOL_DEFS.some((t) => t.function.name === name)) {
        return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, `Tool "${name}" is disabled in read-only MCP mode.`);
      }
      return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, `Unknown tool "${name}". Call tools/list to inspect available tools.`);
    }

    const rawArgs = (params.arguments as Record<string, unknown> | undefined) ?? {};
    const scoped = resolveScopedDesignId(rawArgs);
    if (!scoped.ok) {
      return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, scoped.message);
    }

    const { design_id: _ignored, ...toolArgs } = rawArgs;
    const isReadOnlyTool = READ_ONLY_TOOLS.has(name);

    try {
      let toolResult: { ok: boolean; summary: string; data: unknown };

      if (isReadOnlyTool) {
        const design = await store.loadDesign(scoped.designId);
        if (!design) {
          return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, `Design "${scoped.designId}" not found.`);
        }
        toolResult = await runTool(name, toolArgs, { design, zhihuCalls: 0, rooms: roomScope });
      } else {
        let captured: { ok: boolean; summary: string; data: unknown } | null = null;
        try {
          const updated = await store.updateDesign(
            scoped.designId,
            async (design) => {
              const res = await runTool(name, toolArgs, { design, zhihuCalls: 0, rooms: roomScope });
              captured = { ok: res.ok, summary: res.summary, data: res.data };
              if (!res.ok) {
                throw new ToolRejectedSignal(captured);
              }
              return design;
            },
            { merge: false },
          );
          if (!updated) {
            return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, `Design "${scoped.designId}" not found.`);
          }
        } catch (e) {
          if (e instanceof ToolRejectedSignal) {
            captured = e.result;
          } else {
            throw e;
          }
        }
        toolResult = captured ?? { ok: false, summary: "no result", data: { error: "Tool did not return a result." } };
      }

      const payload = {
        ok: toolResult.ok,
        design_id: scoped.designId,
        tool: name,
        summary: toolResult.summary,
        data: toolResult.data,
      };
      return okResp(id, {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        structuredContent: payload,
        isError: !toolResult.ok,
      });
    } catch (err) {
      return errResp(id, JSONRPC_ERRORS.INTERNAL_ERROR, safeErrorMessage(err));
    }
  }

  async function handleResourcesList(id: JsonRpcId): Promise<JsonRpcResponse> {
    try {
      const resources: McpResourceDescriptor[] = [];
      if (pinnedDesignId) {
        const exists = await store.loadDesign(pinnedDesignId);
        if (exists) {
          resources.push(
            {
              uri: `kanshan://design/${pinnedDesignId}/summary`,
              name: exists.title ? `${exists.title} — Design Summary` : `Design ${pinnedDesignId} Summary`,
              description: "Read-only summary of floor plan, furniture placements, landed budget, custom cabinets, spatial clearance, and pre-order compliance checks.",
              mimeType: "application/json",
            },
            {
              uri: `kanshan://design/${pinnedDesignId}/spatial`,
              name: exists.title ? `${exists.title} — Spatial Clearance Field` : `Design ${pinnedDesignId} Spatial Clearance`,
              description: "Read-only 2D spatial usage-field report (angled walls, door-swing collisions, and 60cm/90cm corridor reachability).",
              mimeType: "application/json",
            },
          );
        }
      } else {
        const all = (await store.listDesigns())
          .sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt))
          .slice(0, 20);
        for (const d of all) {
          resources.push({
            uri: `kanshan://design/${d.id}/summary`,
            name: d.title ? `${d.title} — Design Summary` : `Design ${d.id} Summary`,
            description: `Read-only design summary (${d.market}, ${d.placements.length} placements).`,
            mimeType: "application/json",
          });
        }
      }
      return okResp(id, { resources });
    } catch (err) {
      return errResp(id, JSONRPC_ERRORS.INTERNAL_ERROR, safeErrorMessage(err));
    }
  }

  async function handleResourcesRead(id: JsonRpcId, params: Record<string, unknown>): Promise<JsonRpcResponse> {
    const uri = typeof params.uri === "string" ? params.uri.trim() : "";
    const m = uri.match(RESOURCE_URI_RE);
    if (!m) {
      return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, `Unsupported resource URI "${uri}". Expected kanshan://design/<id>/(summary|spatial).`);
    }
    const [, designId, kind] = m;
    if (pinnedDesignId && !allowOverride && designId !== pinnedDesignId) {
      return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, `Resource access denied: server is scoped to design_id "${pinnedDesignId}".`);
    }
    try {
      const design = await store.loadDesign(designId);
      if (!design) {
        return errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, `Design "${designId}" not found.`);
      }
      const body = kind === "spatial" ? buildDesignSpatialResource(design) : buildDesignSummaryResource(design);
      return okResp(id, {
        contents: [
          {
            uri,
            mimeType: "application/json",
            text: JSON.stringify(body, null, 2),
          },
        ],
      });
    } catch (err) {
      return errResp(id, JSONRPC_ERRORS.INTERNAL_ERROR, safeErrorMessage(err));
    }
  }

  /** Handle a parsed JSON-RPC 2.0 request or notification. Returns null for notifications. */
  async function handleRequest(raw: unknown): Promise<JsonRpcResponse | null> {
    if (!isPlainObject(raw)) {
      return errResp(null, JSONRPC_ERRORS.INVALID_REQUEST, "JSON-RPC request must be a JSON object.");
    }
    const hasId = Object.hasOwn(raw, "id");
    const id: JsonRpcId = typeof raw.id === "string" || typeof raw.id === "number" || raw.id === null ? raw.id : null;
    if (raw.jsonrpc !== "2.0" || typeof raw.method !== "string" || !raw.method) {
      return errResp(id, JSONRPC_ERRORS.INVALID_REQUEST, 'Invalid JSON-RPC 2.0 request (requires jsonrpc:"2.0" and non-empty method).');
    }
    const method = raw.method;
    const params = isPlainObject(raw.params) ? raw.params : {};
    if (raw.params !== undefined && !isPlainObject(raw.params)) {
      return hasId ? errResp(id, JSONRPC_ERRORS.INVALID_PARAMS, "params must be an object.") : null;
    }

    // Notifications (no id)
    if (method === "notifications/initialized" || method === "initialized" || method === "notifications/cancelled") {
      return hasId ? okResp(id, {}) : null;
    }
    if (!hasId && method.startsWith("notifications/")) {
      return null;
    }

    switch (method) {
      case "initialize": {
        const clientVersion = typeof params.protocolVersion === "string" ? params.protocolVersion : MCP_PROTOCOL_VERSION;
        const supported = clientVersion === "2025-03-26" || clientVersion === "2024-11-05" ? clientVersion : MCP_PROTOCOL_VERSION;
        return okResp(id, {
          protocolVersion: supported,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: MCP_SERVER_INFO,
          instructions: pinnedDesignId
            ? `kanshan-home local deterministic interior-design engine scoped to design "${pinnedDesignId}"${readOnly ? " (read-only mode)" : ""}.`
            : `kanshan-home local deterministic interior-design engine${readOnly ? " (read-only mode)" : ""}. Pass design_id to tools or inspect resources/list.`,
        });
      }
      case "ping":
        return okResp(id, {});
      case "tools/list":
        return okResp(id, { tools: listTools() });
      case "tools/call":
        return handleToolsCall(id, params);
      case "resources/list":
        return handleResourcesList(id);
      case "resources/read":
        return handleResourcesRead(id, params);
      default:
        return hasId ? errResp(id, JSONRPC_ERRORS.METHOD_NOT_FOUND, `Method not found: ${method}`) : null;
    }
  }

  /** Parse and process a single newline-delimited JSON-RPC line from stdio. */
  async function handleLine(line: string): Promise<string | null> {
    const trimmed = line.trim();
    if (!trimmed) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return JSON.stringify(errResp(null, JSONRPC_ERRORS.PARSE_ERROR, "Parse error: invalid JSON."));
    }
    const response = await handleRequest(parsed);
    return response ? JSON.stringify(response) : null;
  }

  return {
    listTools,
    handleRequest,
    handleLine,
  };
}
