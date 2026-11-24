import assert from "node:assert/strict";
import test from "node:test";
import { findItem } from "../src/lib/home/catalog";
import { PRESETS } from "../src/lib/home/presets";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { wallElevation } from "../src/lib/home/electric/elevation";
import { wallIndex } from "../src/lib/home/electric/walls";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { validateUtilityPoints } from "../src/lib/home/utilities";
import { runTool } from "../src/lib/agent/tools";
import type { Design, Pt, UtilityPoint } from "../src/lib/home/types";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
const centre = (poly: Pt[]): Pt => ({
  x: poly.reduce((s, p) => s + p.x, 0) / poly.length,
  z: poly.reduce((s, p) => s + p.z, 0) / poly.length,
});

const living = hdb.rooms.find((r) => r.kind === "living")!;
const kitchen = hdb.rooms.find((r) => r.kind === "kitchen")!;

test("low-voltage network box routes independent Cat6 conduits while keeping data points off power circuits", () => {
  const pts: UtilityPoint[] = [
    { kind: "panel", ...centre(living.polygon) },
    { kind: "network", ...centre(living.polygon) },
  ];
  const validated = validateUtilityPoints(pts, hdb);
  const plan = electricalPlan({
    fp: hdb,
    placements: [],
    utilityPoints: validated,
    settings: { smartLevel: "wireless", protocol: "zigbee", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "trunking" },
    market: "SG",
    lookup: findItem,
  });

  assert.ok(plan.networkBox, "network box snapped");
  assert.ok(plan.wireless, "wireless coverage computed");
  assert.ok(plan.dataRoute && plan.dataRoute.lengthM > 0, "Cat6 route computed");
  assert.equal(plan.dataRoute.unreached.length, 0, "all data/AP points reached from network box");
  assert.ok(plan.totals.cat6M > 0);
  // 兼容不变式：弱电网口/AP 绝不占用强电回路
  for (const p of plan.points) {
    if (p.cls === "data") assert.equal(p.circuitId, undefined);
  }
  // 弱电走线高度与强电顶带（H - 0.1）保持 ≥ 350mm 分层分离
  const dataY = plan.dataRoute.segments.map((s) => Math.max(s.a.y, s.b.y));
  assert.ok(dataY.some((y) => Math.abs(y - (plan.settings.ceilingH - 0.45)) < 0.05));
  // 已经是 wireless 档位时，不应对阳台/厨卫发自相矛盾的“请切到无线智能”告警
  assert.ok(!plan.issues.some((i) => i.code === "wifi_weak" && i.message.en.includes('Switch Smart home')));
});

test("multi-split and ducted AC combine into one outdoor circuit and route refrigerant trunk", () => {
  const pts: UtilityPoint[] = [
    { kind: "panel", ...centre(living.polygon) },
    { kind: "ac_outdoor", ...centre(kitchen.polygon) },
  ];
  const multi = electricalPlan({
    fp: hdb,
    placements: [],
    utilityPoints: pts,
    settings: { smartLevel: "ready", acType: "multi", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "trunking" },
    market: "SG",
    lookup: findItem,
  });
  const acCircuits = multi.circuits.filter((c) => c.cls === "ac");
  assert.equal(acCircuits.length, 1, "System 3/4 multi-split uses 1 combined outdoor AC circuit");
  assert.ok(multi.refrigerant && multi.refrigerant.marked && multi.refrigerant.lengthM > 0, "refrigerant trunk routed from outdoor ledge");
  assert.ok(multi.totals.refrigerantM > 0);

  const ducted = electricalPlan({
    fp: hdb,
    placements: [],
    utilityPoints: pts,
    settings: { smartLevel: "ready", acType: "ducted", ceilingH: 2.6, waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "ceilingVoid" },
    market: "SG",
    lookup: findItem,
  });
  assert.ok(ducted.issues.some((i) => i.code === "ducted_ceiling"), "warns when ceiling height < 2.75m for ducted AC");
  assert.ok(ducted.points.some((p) => p.device === "thermostat"), "places wall thermostats for ducted AC");
});

test("wallElevation returns unfolded geometry with openings, electrical and plumbing points", () => {
  const pts: UtilityPoint[] = [
    { kind: "panel", ...centre(living.polygon) },
    { kind: "supply", ...centre(kitchen.polygon) },
    { kind: "stack", ...centre(kitchen.polygon) },
  ];
  const elec = electricalPlan({ fp: hdb, placements: [], utilityPoints: pts, market: "SG", lookup: findItem });
  const plumb = plumbingPlan({ fp: hdb, utilityPoints: pts, market: "SG" });
  const idx = wallIndex(hdb);
  const kitchenWalls = idx.byRoom.get(kitchen.id)!;
  const elevations = kitchenWalls.map((w) => wallElevation({ fp: hdb, placements: [], lookup: findItem, elecPlan: elec, plumbPlan: plumb, roomId: kitchen.id, wallIdx: w.index }));
  assert.ok(elevations.every((e) => e !== null && e.len > 0 && e.ceilingH === elec.settings.ceilingH));
  assert.ok(elevations.some((e) => e!.electric.length > 0), "at least one kitchen wall carries electrical points");
  assert.ok(elevations.some((e) => e!.plumbing.length > 0), "at least one kitchen wall carries plumbing points");
});

test("set_electric_brief + auto_electrical support ac_type multi and smart_level wireless", async () => {
  const d: Design = {
    id: "mep23", createdAt: 0, market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", placements: [], messages: [], notes: [],
    utilityPoints: [
      { kind: "panel", ...centre(living.polygon) },
      { kind: "network", ...centre(living.polygon) },
      { kind: "ac_outdoor", ...centre(kitchen.polygon) },
    ],
  };
  const ctx = { design: d, zhihuCalls: 0 };
  const brief = await runTool("set_electric_brief", { smart_level: "wireless", protocol: "matter", ac_type: "multi", floor_raise_mm: 90 }, ctx);
  assert.equal(brief.ok, true);
  assert.equal(d.electric?.acType, "multi");
  assert.equal(d.electric?.protocol, "matter");
  assert.equal(d.electric?.floorRaiseMm, 90);

  const res = await runTool("auto_electrical", {}, ctx);
  assert.equal(res.ok, true);
  const data = res.data as { network_route: { cat6_m: number } | null; wireless_coverage: { rooms: unknown[] } | null; refrigerant_pipe: { length_m: number } | null };
  assert.ok(data.network_route && data.network_route.cat6_m > 0);
  assert.ok(data.wireless_coverage && data.wireless_coverage.rooms.length === hdb.rooms.length);
  assert.ok(data.refrigerant_pipe && data.refrigerant_pipe.length_m > 0);
});

test("ac_outdoor can be placed on an exterior ledge up to 0.85m outside walls and snaps to nearest wall", () => {
  const maxX = Math.max(...kitchen.polygon.map((p) => p.x));
  const kitC = centre(kitchen.polygon);
  const outsideAc: UtilityPoint[] = [
    { kind: "panel", ...centre(living.polygon) },
    { kind: "ac_outdoor", x: Math.round((maxX + 0.4) * 100) / 100, z: kitC.z },
  ];
  const validated = validateUtilityPoints(outsideAc, hdb);
  assert.equal(validated.length, 2);
  const plan = electricalPlan({
    fp: hdb,
    placements: [],
    utilityPoints: validated,
    settings: { smartLevel: "ready", acType: "multi", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "trunking" },
    market: "SG",
    lookup: findItem,
  });
  assert.equal(plan.acOutdoors.length, 1);
  assert.ok(plan.refrigerant && plan.refrigerant.marked && plan.refrigerant.lengthM > 0);
});
