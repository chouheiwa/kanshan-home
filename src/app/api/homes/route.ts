import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { createHome, homeDesignsBatch, listHomes, updateHome } from "@/lib/home/store";
import { saveFloorplanSourceImage } from "@/lib/home/floorplanImageFs";
import { homeSummary } from "@/lib/home/summary";
import { findMarket } from "@/lib/home/markets";
import { listFloorplans } from "@/lib/home/floorplan";
import { object, validateImportedPlan } from "@/lib/home/importPlan";
import { mergeAccess } from "@/lib/home/access";
import { validDate } from "@/lib/home/timeline";
import { CLIMATE_ZONES, LANGS, RENOVATION_STATUSES, type ClimateZone, type ImportedFloorplan, type Lang, type RenovationStatus } from "@/lib/home/types";
import { estateProject, suggestedMoveIn } from "@/lib/home/estates";
import { estateLayout, findEstate } from "@/lib/home/estateStore";
import { isUnits } from "@/lib/home/units";
import { normNorth } from "@/lib/home/north";
import { hasHousehold, mergeHousehold } from "@/lib/home/household";
import { isFactoryOnlyUser, requireOwnerSession, resolveAuthSession } from "@/lib/auth";
import { findVillaTemplate, mergeLevelsSettings, type LevelsSettings } from "@/lib/home/levels";
import { readSessionId, sandboxEnabled } from "@/lib/session";

/** 我的房屋：每间屋连同方案摘要。已登录 C 端业主返回自己名下与官方示范屋；未登录访客或纯 2B 工厂账号仅返回官方只读示范屋（isDemo = 1）。 */
export async function GET(req: Request) {
  const sandbox = sandboxEnabled();
  const authUser = resolveAuthSession(req);
  const homes = await listHomes(
    authUser && !isFactoryOnlyUser(authUser)
      ? { userId: authUser.id, includeDemo: true, includeUnowned: false }
      : { demoOnly: true },
  );
  const byHome = await homeDesignsBatch(homes.map((h) => h.id));
  const out = homes.map((h) => homeSummary(h, byHome.get(h.id) ?? []));
  out.sort((a, b) => (a.isDemo ? 1 : 0) - (b.isDemo ? 1 : 0) || b.updatedAt - a.updatedAt);
  return Response.json({ homes: out, sandbox }, { headers: { "Cache-Control": "no-store" } });
}

/** 新增房屋（同时建第一个方案）：{ name, market, lang, floorplanId | importedFloorplan, access } */
export async function POST(req: Request) {
  const auth = requireOwnerSession(req, "请先登录后再创建房屋与设计方案。", { action: "create_home" });
  if (!auth.ok) return auth.response;
  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 6 * 1024 * 1024)).toString("utf8")));
  } catch (error) {
    return error instanceof BodyTooLarge
      ? Response.json({ error: "Home payload is too large." }, { status: 413 })
      : Response.json({ error: "Invalid home data." }, { status: 400 });
  }
  const { name = "", market = "SG", lang = "en", floorplanId = null, title } = input;
  if (typeof name !== "string" || typeof market !== "string" || !findMarket(market) || !LANGS.includes(lang as Lang))
    return Response.json({ error: "bad name, market or lang" }, { status: 400 });
  let importedFloorplan: ImportedFloorplan | undefined;
  try {
    if (input.importedFloorplan !== undefined) {
      importedFloorplan = validateImportedPlan(input.importedFloorplan);
      importedFloorplan.recognition = {
        ...(importedFloorplan.recognition ?? { engine: "manual", confidence: "high" }),
        fromUpload: true,
      };
    }
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 422 });
  }
  const access = input.access && typeof input.access === "object" ? mergeAccess(undefined, object(input.access)) : undefined;
  const household = input.household && typeof input.household === "object" ? mergeHousehold(undefined, object(input.household)) : undefined;
  const renovationStatus =
    typeof input.renovationStatus === "string" && (RENOVATION_STATUSES as readonly string[]).includes(input.renovationStatus)
      ? (input.renovationStatus as RenovationStatus)
      : undefined;
  const climateZone =
    typeof input.climateZone === "string" && (CLIMATE_ZONES as readonly string[]).includes(input.climateZone)
      ? (input.climateZone as ClimateZone)
      : undefined;
  let project = typeof input.project === "string" ? input.project.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 80) || undefined : undefined;
  // 选了楼盘：目的地、户型必须和楼盘一致；项目名用楼盘名（拼柜分组），没填入住日就按拿钥匙日推一个
  const estate = typeof input.estateId === "string" ? findEstate(input.estateId) : undefined;
  if (input.estateId !== undefined && input.estateId !== null && !estate) return Response.json({ error: "unknown estate" }, { status: 400 });
  if (estate) {
    if (market.toUpperCase() !== estate.market) return Response.json({ error: "The estate is in another market." }, { status: 400 });
    const layout = typeof floorplanId === "string" ? estateLayout(estate, floorplanId) : undefined;
    if (!importedFloorplan && !layout) return Response.json({ error: "Pick one of the estate's flat types." }, { status: 400 });
    // 楼盘里导入的真实户型：直接把户型带进房屋
    if (layout?.importedFloorplan) importedFloorplan = layout.importedFloorplan;
    project = estateProject(estate);
  }
  // Villa Stage A: optional multi-story villa template or custom per-floor initialLevels
  const rawVillaId = typeof input.villaTemplateId === "string" && input.villaTemplateId.trim() ? input.villaTemplateId.trim() : undefined;
  const matchedVilla = rawVillaId
    ? findVillaTemplate(rawVillaId)
    : typeof floorplanId === "string"
      ? findVillaTemplate(floorplanId)
      : undefined;
  if (rawVillaId && !matchedVilla) {
    return Response.json({ error: "unknown villa template" }, { status: 400 });
  }
  const effectiveFloorplanId = importedFloorplan
    ? null
    : ((floorplanId as string | null) ?? matchedVilla?.id ?? null);

  let initialLevels: LevelsSettings | undefined;
  if (input.initialLevels && typeof input.initialLevels === "object" && !Array.isArray(input.initialLevels)) {
    initialLevels = mergeLevelsSettings(undefined, input.initialLevels, importedFloorplan);
  }

  // 没选楼盘（或选的是内置示意户型）：户型 id 必须是内置的
  if (!importedFloorplan && effectiveFloorplanId !== null && (typeof effectiveFloorplanId !== "string" || !listFloorplans().some((f) => f.id === effectiveFloorplanId)))
    return Response.json({ error: "unknown floor plan" }, { status: 400 });
  const ownerSid = readSessionId(req) ?? undefined;
  const created = await createHome({
    name: name.slice(0, 60), market: market.toUpperCase(), lang: lang as Lang,
    floorplanId: effectiveFloorplanId, importedFloorplan, access,
    title: typeof title === "string" ? title.slice(0, 60) : undefined,
    moveIn: validDate(input.moveIn) ? input.moveIn : estate ? suggestedMoveIn(estate) : undefined, project, estateId: estate?.id,
    units: isUnits(input.units) ? input.units : undefined,
    north: normNorth(input.north),
    household: household && hasHousehold(household) ? household : undefined,
    renovationStatus,
    climateZone,
    ownerSid,
    userId: auth.user.id,
    ...(matchedVilla && !initialLevels ? { villaTemplateId: matchedVilla.id } : {}),
    ...(initialLevels ? { initialLevels } : {}),
  });

  // Optionally persist compressed original floorplan underlay image (< 350KB) linked to the newly created home
  if (importedFloorplan && typeof input.floorplanSourceImageDataUrl === "string" && input.floorplanSourceImageDataUrl.startsWith("data:image/")) {
    try {
      const savedAsset = await saveFloorplanSourceImage(created.home.id, input.floorplanSourceImageDataUrl);
      if (savedAsset) {
        const updatedHome = await updateHome(created.home.id, (h) => {
          if (h.importedFloorplan) {
            h.importedFloorplan = {
              ...h.importedFloorplan,
              recognition: {
                ...(h.importedFloorplan.recognition ?? { engine: "manual", confidence: "high" }),
                sourceImageAsset: savedAsset,
              },
            };
          }
          return h;
        });
        if (updatedHome) {
          created.home = updatedHome;
          if (created.design.importedFloorplan) {
            created.design.importedFloorplan = updatedHome.importedFloorplan;
          }
        }
      }
    } catch {
      // Never block home creation if underlay persistence fails
    }
  }

  return Response.json(created);
}
