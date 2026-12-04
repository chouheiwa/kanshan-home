import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Studio, { type StudioInitialData } from "@/components/home/Studio";
import { report } from "@/lib/home/budget";
import { CATALOG } from "@/lib/home/catalog";
import { estateImportedPlan } from "@/lib/home/estateStore";
import { listFloorplans, loadFloorplan } from "@/lib/home/floorplan";
import { MARKETS } from "@/lib/home/markets";
import { homeDesigns, loadHome } from "@/lib/home/store";
import { homeSummary } from "@/lib/home/summary";
import { listJobs } from "@/lib/home/aiRender/store"; // Stage 10
import { classifyHomePageAccess } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ plan?: string; demo?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const requestedPlan = sp.plan;
  const fpList = listFloorplans().map((f) => ({
    id: f.id,
    name: f.name,
    blurb: f.blurb,
    market: f.market,
    area: Math.round(f.rooms.reduce((s, r) => s + r.area, 0)),
    bedrooms: f.rooms.filter((r) => r.kind === "bedroom").length,
  }));

  const hdrs = await headers();
  const access = await classifyHomePageAccess(
    new Request("http://localhost", { headers: { cookie: hdrs.get("cookie") ?? "" } }),
    id,
  );
  if (access === "login_required") {
    const qs = new URLSearchParams();
    if (requestedPlan) qs.set("plan", requestedPlan);
    if (sp.demo) qs.set("demo", sp.demo);
    const currentPath = `/h/${id}${qs.toString() ? `?${qs.toString()}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(currentPath)}&reason=auth_required`);
  }
  if (access === "missing") {
    const initial: StudioInitialData = { missing: true, fpList, catalog: CATALOG, markets: MARKETS };
    return <Studio homeId={id} initial={initial} />;
  }

  const home = await loadHome(id);
  if (!home) {
    const initial: StudioInitialData = { missing: true, fpList, catalog: CATALOG, markets: MARKETS };
    return <Studio homeId={id} initial={initial} />;
  }

  const plans = await homeDesigns(home.id);
  const summary = homeSummary(home, plans);
  if (!plans.length) {
    const initial: StudioInitialData = { fpList, catalog: CATALOG, markets: MARKETS, home: summary };
    return <Studio homeId={id} initial={initial} />;
  }

  const active =
    (requestedPlan ? plans.find((p) => p.id === requestedPlan) : undefined) ??
    [...plans].sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt))[0];
  const state = { design: active, ...report(active) };
  const presetFloorplan =
    !active.awaitingFloorplan && !active.importedFloorplan
      ? (active.floorplanId ? estateImportedPlan(active.floorplanId) : undefined) ?? loadFloorplan(active.floorplanId)
      : null;
  const renders = listJobs(active.id)
    .filter((x) => x.status === "done" && x.quality !== "panorama")
    .slice(0, 3)
    .map(({ id: jobId, status, quality, roomId }) => ({ id: jobId, status, quality, roomId }));

  const initial: StudioInitialData = {
    fpList,
    catalog: CATALOG,
    markets: MARKETS,
    home: summary,
    state,
    presetFloorplan,
    renders,
  };
  return <Studio homeId={id} initial={initial} />;
}
