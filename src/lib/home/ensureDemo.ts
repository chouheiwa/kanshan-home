// Idempotent lazy initializer for the official read-only 3D showcase demo home.
// Ensures unauthenticated L3 homepage tours ("Watch 5-Turn AI Walkthrough" / "Explore 3D Demo")
// never fall back to a login wall even on a fresh, unseeded database.
import { runTool } from "@/lib/agent/tools";
import { buildDemoAirQualitySettings } from "@/lib/home/airQuality";
import { SAMPLE_ESTATES, estateProject, suggestedMoveIn } from "@/lib/home/estates";
import { roomInterior } from "@/lib/home/geometry";
import { PRESETS } from "@/lib/home/presets";
import { createHome, homeDesigns, listHomes, saveDesign } from "@/lib/home/store";
import { homeSummary, type HomeSummary } from "@/lib/home/summary";
import type { ElectricSettings, Floorplan, UtilityPoint } from "@/lib/home/types";

function buildDemoMepOrigins(fp: Floorplan): UtilityPoint[] {
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen") ?? fp.rooms[0];
  const baths = fp.rooms.filter((r) => r.kind === "bathroom");
  const livC = roomInterior(living.polygon);
  const kitC = roomInterior(kitchen.polygon);
  const livMinX = Math.min(...living.polygon.map((p) => p.x));
  const livMaxZ = Math.max(...living.polygon.map((p) => p.z));
  const kitMaxX = Math.max(...kitchen.polygon.map((p) => p.x));
  return [
    { kind: "panel", x: Math.round((livMinX + 0.35) * 100) / 100, z: Math.round((livMaxZ - 0.35) * 100) / 100 },
    { kind: "network", x: Math.round((livC.x - 0.3) * 100) / 100, z: Math.round((livMaxZ - 0.35) * 100) / 100 },
    { kind: "supply", x: Math.round(kitC.x * 100) / 100, z: Math.round(kitC.z * 100) / 100 },
    { kind: "stack", x: Math.round((kitMaxX - 0.25) * 100) / 100, z: Math.round(kitC.z * 100) / 100 },
    ...baths.map((b) => {
      const bc = roomInterior(b.polygon);
      return { kind: "stack" as const, x: Math.round(bc.x * 100) / 100, z: Math.round(bc.z * 100) / 100 };
    }),
    { kind: "ac_outdoor", x: Math.round((kitMaxX - 0.2) * 100) / 100, z: Math.round((kitC.z - 0.3) * 100) / 100 },
  ];
}

const DEFAULT_DEMO_ELECTRIC: ElectricSettings = {
  smartLevel: "wireless",
  protocol: "zigbee",
  acType: "multi",
  waterHeater: "storage",
  kitchen: ["hob", "oven", "dishwasher", "purifier"],
  laundry: ["washer", "dryer"],
  install: "trunking",
  ceilingH: 2.6,
  floorRaiseMm: 80,
};

let inflightEnsure: Promise<HomeSummary> | null = null;

async function ensureOfficialDemoHomeInner(): Promise<HomeSummary> {
  const existing = await listHomes({ demoOnly: true });
  if (existing.length > 0) {
    const first = existing[0];
    const plans = await homeDesigns(first.id);
    return homeSummary(first, plans);
  }

  const fp4 = PRESETS.find((p) => p.id === "sg-hdb-4rm") ?? PRESETS[0];
  const tengah = SAMPLE_ESTATES.find((e) => e.id === "sg-tengah-a");
  const created = await createHome({
    name: "示范 · 登加 BTO 四房式（日系原木 · 水电透视）",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: fp4.id,
    ...(tengah
      ? {
          estateId: tengah.id,
          project: estateProject(tengah),
          moveIn: suggestedMoveIn(tengah),
        }
      : {}),
    title: "日系原木 · 无线智能 + 一拖多",
    isDemo: true,
  });

  const ctx = { design: created.design, zhihuCalls: 2 };
  await runTool("set_finishes", { wallColor: "#efe9de", wallpaper: "plain", floor: "oak" }, ctx);
  await runTool("set_household", { members: [{ age: "adult", room_id: "master" }, { age: "adult", room_id: "master" }], cats: 1 }, ctx);
  const sofa = (await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, ctx)).data as { uid?: string } | undefined;
  if (sofa?.uid) {
    await runTool(
      "place_items",
      {
        items: [
          { item_id: "RUG-WOOL-2x3", room_id: "living", near_uid: sofa.uid },
          { item_id: "TBL-COF-WAL", room_id: "living", near_uid: sofa.uid },
          { item_id: "CAB-TV-OAK", room_id: "living", facing_uid: sofa.uid, ref: "tv" },
          { item_id: "LMP-FLR-PAPER", room_id: "living", near_uid: sofa.uid },
          { item_id: "TBL-DIN-4", room_id: "living", ref: "din" },
          { item_id: "CHR-DIN-WD", room_id: "living", qty: 4, near_uid: "$din" },
        ],
      },
      ctx,
    );
  }
  const bed = (await runTool("place_item", { item_id: "BED-Q-OAK", room_id: "master" }, ctx)).data as { uid?: string } | undefined;
  if (bed?.uid) {
    await runTool(
      "place_items",
      {
        items: [
          { item_id: "NS-OAK", room_id: "master", qty: 2, near_uid: bed.uid },
          { item_id: "WDR-2D-OAK", room_id: "master" },
        ],
      },
      ctx,
    );
  }
  ctx.design.utilityPoints = buildDemoMepOrigins(fp4);
  ctx.design.electric = DEFAULT_DEMO_ELECTRIC;
  ctx.design.airQuality = buildDemoAirQualitySettings(fp4);
  await saveDesign(ctx.design);

  const plans = await homeDesigns(created.home.id);
  return homeSummary(created.home, plans);
}

/**
 * Return an existing official read-only demo home (`isDemo=true`), or idempotently
 * bootstrap one on demand when the database has not been seeded yet.
 */
export async function ensureOfficialDemoHome(): Promise<HomeSummary> {
  if (!inflightEnsure) {
    inflightEnsure = ensureOfficialDemoHomeInner().finally(() => {
      inflightEnsure = null;
    });
  }
  return inflightEnsure;
}
