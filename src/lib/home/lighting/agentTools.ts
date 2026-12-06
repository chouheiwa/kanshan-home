// Stage 6: Standalone deterministic agent tool definitions & handlers for Lighting Simulation & Sun Study.
// Ready to plug cleanly into src/lib/agent/tools.ts during Wave 1 integration (zero conflicts in this branch).
import type { ToolDef } from "../../agent/llm";
import { findItem } from "../catalog";
import { chatArtifact } from "../conversation";
import { electricalPlan } from "../electric/plan";
import { designFloorplan } from "../floorplan";
import { normNorth } from "../north";
import type { ChatArtifact, Design } from "../types";
import { fmtRoomLen, unitsOf } from "../units";
import { analyzeLighting } from "./illuminance";
import {
  addCustomLight,
  buildLightingCutoutBom,
  createCustomLight,
  generateNoMainLightPlan,
  generateWallWashArray,
} from "./customLights";
import { LIGHTING_PRESETS, defaultLightingSettings, mergeLightingSettings } from "./presets";
import { runSunStudy } from "./sunPath";
import {
  CUSTOM_LIGHT_BEAM_ANGLES,
  CUSTOM_LIGHT_KINDS,
  LIGHTING_MOODS,
  SEASONS,
  type CustomLightBeamAngle,
  type CustomLightKind,
  type LightingMood,
  type Season,
} from "./types";

export type LightingToolContext = {
  design: Design;
  scope?: string[];
};

export type LightingToolResult = {
  ok: boolean;
  summary: string;
  data: unknown;
  artifact?: ChatArtifact;
};

export const LIGHTING_TOOL_NAMES = [
  "set_lighting_mood",
  "simulate_lighting",
  "sun_study",
  "configure_room_lighting",
] as const;
export type LightingToolName = (typeof LIGHTING_TOOL_NAMES)[number];

export function isLightingTool(name: string): name is LightingToolName {
  return (LIGHTING_TOOL_NAMES as readonly string[]).includes(name);
}

export const LIGHTING_TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "set_lighting_mood",
      description: `Apply a one-click lighting mood (${LIGHTING_MOODS.join(", ")}), optional season/hour sun-study slider, 3D Lux heatmap toggle, elderly +30% Lux boost, or per-room Kelvin/dimmer/extra recessed fixture override. Saves to design.lighting and returns the updated illuminance health check.`,
      parameters: {
        type: "object",
        properties: {
          mood: { type: "string", enum: LIGHTING_MOODS },
          season: { type: "string", enum: SEASONS },
          hour: { type: "number", description: "Local solar hour 6..20 (e.g. 9, 12, 16.5)" },
          show_heatmap: { type: "boolean", description: "Toggle 3D floor illuminance heatmap overlay" },
          elderly_boost: { type: "boolean", description: "Enable or disable +30% elderly Lux standard" },
          room_id: { type: "string", description: "Optional room_id for a per-room override" },
          kelvin: { type: "number", description: "Optional room color temperature override (2700–6500K)" },
          dimmer: { type: "number", description: "Optional room dimmer multiplier (0.1–1.5)" },
          extra_fixtures: { type: "number", description: "Optional extra recessed downlights (0–8) to add to room_id" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "simulate_lighting",
      description:
        "Run the deterministic residential Lux illuminance health check across all rooms (combining electrical lighting points, lamp furniture, daylight, wall reflectance, and +30% elderly standard when seniors live at home). Flags dark corners, UGR glare risks, Kelvin mismatches, and returns actionable fixture suggestions.",
      parameters: {
        type: "object",
        properties: {
          mood: { type: "string", enum: LIGHTING_MOODS, description: "Optional mood to preview without overwriting saved mood" },
          season: { type: "string", enum: SEASONS },
          hour: { type: "number", description: "Local solar hour 6..20" },
          elderly_boost: { type: "boolean" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "sun_study",
      description:
        "Run the year-round solar path & window sunlight penetration simulator using the home's market latitude (SG/MY/AU/JP/HK/US/AE) and compass north bearing. Reports solar altitude/azimuth, 3D sun vector, per-room sunlight penetration depth, daily direct-sun hours, and afternoon west-sun heat/glare warnings.",
      parameters: {
        type: "object",
        properties: {
          season: { type: "string", enum: SEASONS, description: "equinox, summer (June solstice), or winter (Dec solstice)" },
          hour: { type: "number", description: "Local solar hour 6..20 (default current lighting hour or 15)" },
          north_deg: { type: "number", description: "Optional compass north angle (0–359° clockwise from top of plan) to preview" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "configure_room_lighting",
      description:
        "Configure architectural ceiling lighting for a room or the whole home: apply a one-click no-main-light plan (一键无主灯), generate an evenly spaced 300mm wall-wash IES spotlight array (2–5 spots), add a specific fixture (downlight/spotlight/linear/pendant/wall_sconce/yuba), or switch Day/Night lights-on atmosphere. Persists to design.lighting and returns the carpenter cutout aperture (55/75mm) & procurement BOM.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["no_main_light_plan", "wall_wash_array", "add_light", "clear_room"],
            description: "Lighting layout operation to perform (default no_main_light_plan)",
          },
          room_id: {
            type: "string",
            description: "Target room_id from get_floorplan, or 'all' for whole-home no-main-light plan",
          },
          night_mode: {
            type: "boolean",
            description: "Optional Day natural light (false) vs Night lights-on IES wall-wash mode (true)",
          },
          count: {
            type: "number",
            description: "Number of wall-wash spotlights (2–5) when action='wall_wash_array'",
          },
          light_kind: {
            type: "string",
            enum: CUSTOM_LIGHT_KINDS,
            description: "Fixture type when action='add_light'",
          },
          kelvin: {
            type: "number",
            description: "Color temperature in Kelvin (2700 / 3000 / 3500 / 4000 / 5000)",
          },
          beam_angle_deg: {
            type: "number",
            enum: CUSTOM_LIGHT_BEAM_ANGLES,
            description: "Beam angle in degrees (15 / 24 / 36 / 60)",
          },
        },
      },
    },
  },
];

export function runLightingTool(
  name: LightingToolName,
  args: Record<string, unknown>,
  ctx: LightingToolContext,
): LightingToolResult {
  const d = ctx.design;
  const fp = d.awaitingFloorplan ? null : designFloorplan(d);
  if (!fp) {
    return {
      ok: false,
      summary: "needs a floor plan",
      data: { error: "Upload or select a floor plan first before simulating lighting or sun path." },
    };
  }

  const units = unitsOf(d);
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  const num = (k: string) => (typeof args[k] === "number" && Number.isFinite(args[k]) ? (args[k] as number) : undefined);
  const bool = (k: string) => (typeof args[k] === "boolean" ? (args[k] as boolean) : undefined);

  const buildElec = () =>
    electricalPlan({
      fp,
      placements: d.placements,
      utilityPoints: d.utilityPoints,
      settings: d.electric,
      market: d.market,
      lookup: findItem,
    });

  if (name === "set_lighting_mood") {
    const roomId = str("room_id");
    if (roomId && !fp.rooms.some((r) => r.id === roomId)) {
      return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${roomId}. Use get_floorplan.` } };
    }
    if (roomId && ctx.scope?.length && !ctx.scope.includes(roomId)) {
      return {
        ok: false,
        summary: "outside selected rooms",
        data: { error: `Room ${roomId} is outside the selected rooms (${ctx.scope.join(", ")}).` },
      };
    }

    const patch: Record<string, unknown> = {};
    const moodArg = str("mood");
    if (moodArg && LIGHTING_MOODS.includes(moodArg as LightingMood)) {
      patch.mood = moodArg;
      if (num("hour") === undefined && !d.lighting) {
        patch.hour = LIGHTING_PRESETS[moodArg as LightingMood].recommendedHour;
      }
    }
    const seasonArg = str("season");
    if (seasonArg && SEASONS.includes(seasonArg as Season)) patch.season = seasonArg;
    if (num("hour") !== undefined) patch.hour = num("hour");
    if (bool("show_heatmap") !== undefined) patch.showHeatmap = bool("show_heatmap");
    if (bool("elderly_boost") !== undefined) patch.elderlyBoost = bool("elderly_boost");

    if (roomId && (num("kelvin") !== undefined || num("dimmer") !== undefined || num("extra_fixtures") !== undefined)) {
      patch.roomOverrides = {
        [roomId]: {
          ...(num("kelvin") !== undefined ? { kelvin: num("kelvin") } : {}),
          ...(num("dimmer") !== undefined ? { dimmer: num("dimmer") } : {}),
          ...(num("extra_fixtures") !== undefined ? { extraFixtures: num("extra_fixtures") } : {}),
        },
      };
    }

    const next = mergeLightingSettings(d.lighting ?? defaultLightingSettings(d.household), patch, fp);
    d.lighting = next;

    const analysis = analyzeLighting({
      fp,
      market: d.market,
      settings: next,
      northDeg: d.north,
      household: d.household,
      finishes: d.finishes,
      placements: d.placements,
      lookup: findItem,
      elecPlan: buildElec(),
      ceilingH: d.electric?.ceilingH,
      units,
    });

    return {
      ok: true,
      summary: `${analysis.preset.name.en} (${analysis.preset.kelvin}K) · ${analysis.passCount}/${analysis.rooms.length} pass`,
      artifact: chatArtifact(d, "lighting"),
      data: {
        saved: next,
        overall_score: analysis.overallScore,
        elderly_boost_active: analysis.elderlyActive,
        pass_rooms: analysis.passCount,
        dim_rooms: analysis.dimCount,
        glare_rooms: analysis.glareCount,
        total_watts: analysis.totalLightingWatts,
        total_lumens: analysis.totalLightingLumens,
        kelvin_consistent: analysis.kelvinConsistent,
        explain: analysis.explain.en,
        rooms: analysis.rooms.map((r) => ({
          room_id: r.roomId,
          name: r.roomName.en,
          avg_lux: r.avgLux,
          target_lux: [r.targetMinLux, r.targetMaxLux],
          uniformity: r.uniformityRatio,
          kelvin: r.kelvin,
          status: r.status,
          has_dark_corners: r.hasDarkCorners,
          ugr_risk: r.ugrRisk,
          suggestions: r.suggestions.map((s) => s.en),
        })),
      },
    };
  }

  if (name === "simulate_lighting") {
    const base = d.lighting ?? defaultLightingSettings(d.household);
    const preview = mergeLightingSettings(
      base,
      {
        ...(str("mood") ? { mood: str("mood") } : {}),
        ...(str("season") ? { season: str("season") } : {}),
        ...(num("hour") !== undefined ? { hour: num("hour") } : {}),
        ...(bool("elderly_boost") !== undefined ? { elderlyBoost: bool("elderly_boost") } : {}),
      },
      fp,
    );

    const analysis = analyzeLighting({
      fp,
      market: d.market,
      settings: preview,
      northDeg: d.north,
      household: d.household,
      finishes: d.finishes,
      placements: d.placements,
      lookup: findItem,
      elecPlan: buildElec(),
      ceilingH: d.electric?.ceilingH,
      units,
    });

    return {
      ok: true,
      summary: `${analysis.passCount}/${analysis.rooms.length} rooms pass · score ${analysis.overallScore}/100`,
      artifact: chatArtifact(d, "lighting"),
      data: {
        mood: analysis.preset.id,
        kelvin: analysis.preset.kelvin,
        elderly_boost_active: analysis.elderlyActive,
        overall_score: analysis.overallScore,
        kelvin_consistent: analysis.kelvinConsistent,
        kelvin_spread_k: analysis.kelvinSpreadK,
        total_watts: analysis.totalLightingWatts,
        total_lumens: analysis.totalLightingLumens,
        explain: analysis.explain.en,
        issues: analysis.issues.map((i) => ({ level: i.level, room_id: i.roomId ?? null, code: i.code, message: i.message.en })),
        rooms: analysis.rooms.map((r) => ({
          room_id: r.roomId,
          name: r.roomName.en,
          avg_lux: r.avgLux,
          min_lux: r.minLux,
          max_lux: r.maxLux,
          target_lux: [r.targetMinLux, r.targetMaxLux],
          uniformity: r.uniformityRatio,
          artificial_lux: r.artificialAvgLux,
          daylight_lux: r.daylightAvgLux,
          kelvin: r.kelvin,
          status: r.status,
          has_dark_corners: r.hasDarkCorners,
          has_glare_risk: r.hasGlareRisk,
          ugr_risk: r.ugrRisk,
          fixture_count: r.fixtureCount,
          suggestions: r.suggestions.map((s) => s.en),
          explain: r.explain.en,
        })),
      },
    };
  }

  if (name === "configure_room_lighting") {
    const action = str("action") ?? "no_main_light_plan";
    const roomIdArg = str("room_id");
    const targetRoom =
      roomIdArg && roomIdArg !== "all"
        ? fp.rooms.find((r) => r.id === roomIdArg)
        : fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];

    if (roomIdArg && roomIdArg !== "all" && !targetRoom) {
      return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${roomIdArg}. Use get_floorplan.` } };
    }
    if (roomIdArg && roomIdArg !== "all" && ctx.scope?.length && !ctx.scope.includes(roomIdArg)) {
      return {
        ok: false,
        summary: "outside selected rooms",
        data: { error: `Room ${roomIdArg} is outside the selected rooms (${ctx.scope.join(", ")}).` },
      };
    }

    const base = d.lighting ?? defaultLightingSettings(d.household);
    let nextLights = [...(base.customLights ?? [])];
    const kelvin = num("kelvin");
    const beamRaw = num("beam_angle_deg");
    const beamAngleDeg =
      beamRaw !== undefined && (CUSTOM_LIGHT_BEAM_ANGLES as readonly number[]).includes(beamRaw)
        ? (beamRaw as CustomLightBeamAngle)
        : 24;

    if (action === "clear_room") {
      nextLights = roomIdArg === "all" ? [] : nextLights.filter((l) => l.roomId !== targetRoom?.id);
    } else if (action === "wall_wash_array" && targetRoom) {
      const cnt = Math.max(2, Math.min(5, Math.round(num("count") ?? 3))) as 2 | 3 | 4 | 5;
      const spots = generateWallWashArray(fp, targetRoom.id, cnt, {
        kelvin: kelvin ?? 3000,
        beamAngleDeg,
      });
      nextLights = [
        ...nextLights.filter((l) => !(l.roomId === targetRoom.id && l.kind === "spotlight")),
        ...spots,
      ];
    } else if (action === "add_light" && targetRoom) {
      const kindArg = str("light_kind");
      const kind: CustomLightKind = CUSTOM_LIGHT_KINDS.includes(kindArg as CustomLightKind)
        ? (kindArg as CustomLightKind)
        : "spotlight";
      const xs = targetRoom.polygon.map((p) => p.x);
      const zs = targetRoom.polygon.map((p) => p.z);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
      const created = createCustomLight(kind, targetRoom.id, { x: cx, z: cz }, {
        ...(kelvin !== undefined ? { kelvin } : {}),
        beamAngleDeg,
      });
      nextLights = addCustomLight(nextLights, created);
    } else {
      // no_main_light_plan
      const scopeId = roomIdArg === "all" || !roomIdArg ? "all" : targetRoom!.id;
      const generated = generateNoMainLightPlan(fp, scopeId, {
        ...(kelvin !== undefined ? { kelvin } : {}),
      });
      nextLights =
        scopeId === "all"
          ? generated
          : [...nextLights.filter((l) => l.roomId !== scopeId), ...generated];
    }

    const nightMode = bool("night_mode") ?? base.nightMode ?? true;
    const next = mergeLightingSettings(
      base,
      {
        nightMode,
        ...(nightMode && base.mood === "daylight" ? { mood: "warm_home", hour: 20 } : {}),
        customLights: nextLights,
      },
      fp,
    );
    d.lighting = next;
    const cutoutBom = buildLightingCutoutBom(next.customLights, fp);

    return {
      ok: true,
      summary: `${cutoutBom.totalFixtures} fixtures (${cutoutBom.totalCutoutHoles} cutouts · ¥${cutoutBom.estimatedTotalCny}) · ${next.nightMode ? "Night ON" : "Day"}`,
      artifact: chatArtifact(d, "lighting"),
      data: {
        night_mode: Boolean(next.nightMode),
        total_fixtures: cutoutBom.totalFixtures,
        total_cutout_holes: cutoutBom.totalCutoutHoles,
        total_linear_meters: cutoutBom.totalLinearMeters,
        total_watts: cutoutBom.totalWatts,
        estimated_total_cny: cutoutBom.estimatedTotalCny,
        cutout_items: cutoutBom.items.map((it) => ({
          kind: it.kind,
          label: it.label["zh-Hans"],
          cutout: it.cutoutLabel["zh-Hans"],
          kelvin: it.kelvin,
          beam_angle_deg: it.beamAngleDeg,
          cri: it.cri,
          qty: it.qty,
          subtotal_cny: it.subtotalCny,
        })),
        by_room: cutoutBom.byRoom.map((r) => ({
          room_id: r.roomId,
          room_name: r.roomName["zh-Hans"],
          count: r.count,
          cutout_summary: r.cutoutSummary,
          watts: r.watts,
        })),
      },
    };
  }

  // sun_study
  const seasonArg = str("season");
  const season: Season =
    seasonArg && SEASONS.includes(seasonArg as Season)
      ? (seasonArg as Season)
      : d.lighting?.season ?? "equinox";
  const hour = num("hour") !== undefined ? Math.max(6, Math.min(20, num("hour")!)) : d.lighting?.hour ?? 15;
  const northDeg = num("north_deg") !== undefined ? normNorth(num("north_deg")) : d.north;

  const study = runSunStudy({
    fp,
    market: d.market,
    season,
    hour,
    northDeg,
    ceilingH: d.electric?.ceilingH,
    units,
  });

  return {
    ok: true,
    summary: `${study.marketProfile.code} ${season} ${hour}:00 · alt ${study.sun.altitudeDeg}° · ${study.westSunAlertRooms.length} west-sun alert(s)`,
    artifact: chatArtifact(d, "lighting"),
    data: {
      market: study.marketProfile.code,
      latitude: study.marketProfile.latitude,
      climate: study.marketProfile.climate,
      north_set: study.northSet,
      north_deg: study.sun.northDeg,
      season: study.sun.season,
      hour: study.sun.hour,
      altitude_deg: study.sun.altitudeDeg,
      azimuth_deg: study.sun.azimuthDeg,
      is_daylight: study.sun.isDaylight,
      sun_vector_3d: study.sun.sunVector3D,
      avg_daily_sun_hours: study.avgDailySunHours,
      west_sun_alert_rooms: study.westSunAlertRooms,
      summary: study.summary.en,
      rooms: study.rooms.map((r) => ({
        room_id: r.roomId,
        name: r.roomName.en,
        has_window: r.hasWindow,
        facing: r.windowHit?.facingCardinal ?? null,
        facing_deg: r.windowHit?.facingCompassDeg ?? null,
        receiving_direct_sun: r.windowHit?.receivingDirectSun ?? false,
        penetration_m: r.windowHit?.penetrationDepthM ?? 0,
        penetration_display: fmtRoomLen(r.windowHit?.penetrationDepthM ?? 0, units),
        max_penetration_m: r.maxPenetrationM,
        daily_direct_sun_hours: r.dailyDirectSunHours,
        afternoon_west_sun_hours: r.afternoonWestSunHours,
        west_sun_severity: r.westSunSeverity,
        west_sun_warning: r.westSunWarning?.en ?? null,
        daylight_score: r.daylightScore,
        explain: r.explain.en,
      })),
    },
  };
}
