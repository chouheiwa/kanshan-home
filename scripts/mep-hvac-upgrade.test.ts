// Item #160: Unit tests for manual MEP point editing, height/offset overrides, dual/three-way switch mapping,
// gas water heater (GB 55009 + zero-cold-water recirculation), modern built-in appliance audits,
// worker handover height sheet, 3D Central AC multi-split hatch collision detection, whole-home ERV routing & AI tools.
import assert from "node:assert/strict";
import test from "node:test";
import { findItem } from "../src/lib/home/catalog";
import { buildHandoverPrintHtml, buildMepHandoverSheet } from "../src/lib/home/electric/handover";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { mergeElectric } from "../src/lib/home/electric/settings";
import { listFloorplans } from "../src/lib/home/floorplan";
import { computeHvacPlan, recommendErvAirflow, sizeCentralAcUnit } from "../src/lib/home/hvac";
import { detectMepFurnitureConflicts } from "../src/lib/home/mep/conflicts";
import { buildMepBom } from "../src/lib/home/mepBom";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { runTool } from "../src/lib/agent/tools";
import type { CabinetSettings } from "../src/lib/home/cabinet/types";
import type { Design, ElectricSettings } from "../src/lib/home/types";

const fp = listFloorplans()[0]!;
const livingRoom = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0]!;
const bedroom = fp.rooms.find((r) => r.kind === "bedroom") ?? fp.rooms[0]!;
const kitchen = fp.rooms.find((r) => r.kind === "kitchen") ?? fp.rooms[0]!;
const balcony = fp.rooms.find((r) => r.kind === "balcony") ?? livingRoom;

test("1. Manual MEP point CRUD, height/offset overrides, auto-point hiding & strict mergeElectric validation", () => {
  const basePlan = electricalPlan({ fp, placements: [], market: "CN", lookup: findItem });
  const targetAuto = basePlan.points.find((p) => p.mount === "wall" && p.device === "socket");
  assert.ok(targetAuto, "should have at least one auto wall socket");

  const merged = mergeElectric(
    undefined,
    {
      manualPoints: [
        {
          id: "mp_fridge_side",
          roomId: kitchen.id,
          kind: "socket_switched",
          label: "零嵌冰箱侧面内凹插座",
          offsetCm: 95,
          heightMm: 1150,
          note: "内凹86底盒避开冰箱背板",
        },
        {
          id: "mp_robot_balcony",
          roomId: balcony.id,
          kind: "robot_vacuum_dock",
          label: "扫地机上下水基站",
          offsetCm: 110,
          heightMm: 300,
        },
        {
          id: "mp_extra_water",
          roomId: balcony.id,
          kind: "water_cold_hot",
          offsetCm: 70,
          heightMm: 500,
        },
      ],
      pointOverrides: {
        [targetAuto.id]: { heightMm: 650, offsetCm: 120, label: "床头加高五孔" },
      },
      hiddenAutoPointIds: [],
    },
    fp,
    "CN",
  );

  const elec = electricalPlan({ fp, placements: [], settings: merged, market: "CN", lookup: findItem });
  const plumb = plumbingPlan({ fp, settings: merged, market: "CN" });

  // Manual electric & combo points appear at exact height (m)
  const fridgeSide = elec.points.find((p) => p.id === "mp_fridge_side");
  assert.ok(fridgeSide, "manual switched socket should be added");
  assert.equal(Math.round(fridgeSide.h * 1000), 1150);
  assert.equal(fridgeSide.source, "manual");
  assert.equal(fridgeSide.customLabel, "零嵌冰箱侧面内凹插座");

  // Robot vacuum dock creates BOTH electrical 220V point AND plumbing cold+DN50 drain!
  const robotElec = elec.points.find((p) => p.id === "mp_robot_balcony");
  const robotPlumb = plumb.fixtures.find((f) => f.manualPointId === "mp_robot_balcony");
  assert.ok(robotElec && robotElec.device === "robot_dock", "robot dock electrical point created");
  assert.ok(robotPlumb && robotPlumb.systems.includes("cold") && robotPlumb.systems.includes("drain"), "robot dock plumbing cold+drain created");

  // Overridden auto point updates height & label
  const movedAuto = elec.points.find((p) => p.id === targetAuto.id);
  assert.ok(movedAuto, "overridden auto point should still exist");
  assert.equal(Math.round(movedAuto.h * 1000), 650);
  assert.equal(movedAuto.overridden, true);
  assert.equal(movedAuto.customLabel, "床头加高五孔");

  // Hiding auto point removes it from active points & tracks it in hiddenAutoPoints
  const hiddenSettings = mergeElectric(merged, { hiddenAutoPointIds: [targetAuto.id] }, fp, "CN");
  const elecHidden = electricalPlan({ fp, placements: [], settings: hiddenSettings, market: "CN", lookup: findItem });
  assert.equal(elecHidden.points.some((p) => p.id === targetAuto.id), false);
  assert.equal(elecHidden.hiddenAutoPoints.some((p) => p.id === targetAuto.id), true);

  // Out-of-range height validation throws cleanly
  assert.throws(
    () =>
      mergeElectric(
        undefined,
        { manualPoints: [{ id: "bad_h", roomId: livingRoom.id, kind: "socket_5hole", offsetCm: 50, heightMm: 9999 }] },
        fp,
        "CN",
      ),
    /heightMm/,
  );
});

test("2. Dual-way & three-way lighting switch control presets, custom groups & conduit/panel BOM accounting", () => {
  const base = electricalPlan({ fp, placements: [], market: "CN", lookup: findItem });
  assert.ok(base.switchControls.length >= 1, "should auto-generate at least one default dual/three-way switch preset");
  assert.ok(base.totals.multiWayConduitM > 0, "auto dual-control adds traveler conduit length");
  assert.ok(base.totals.multiWaySwitchPanels >= 1, "auto dual-control adds extra switch panels");
  assert.ok(base.switchControls[0]!.links.length >= 2, "resolved switch control includes 3D switch-pair & light links");

  // Custom 3-way group
  const roomWallPts = base.points.filter((p) => p.roomId === bedroom.id && p.mount === "wall");
  const roomLights = base.points.filter((p) => p.roomId === bedroom.id && p.device === "light");
  if (roomWallPts.length >= 2 && roomLights.length >= 1) {
    const custom = mergeElectric(
      undefined,
      {
        switchGroups: [
          {
            id: "swg_custom_1",
            roomId: bedroom.id,
            name: "主卧自定义三控",
            mode: "three_way",
            switchPointIds: roomWallPts.slice(0, Math.min(3, roomWallPts.length)).map((p) => p.id),
            lightPointIds: roomLights.map((l) => l.id),
          },
        ],
      },
      fp,
      "CN",
    );
    const customPlan = electricalPlan({ fp, placements: [], settings: custom, market: "CN", lookup: findItem });
    assert.equal(customPlan.switchControls.length, 1);
    assert.equal(customPlan.switchControls[0]!.name, "主卧自定义三控");
  }
});

test("3. Gas water heater (GB 55009 + zero-cold-water loop), kitchen flue check valve (2350mm) & built-in appliance offset audit", () => {
  const gasSettings = mergeElectric(
    undefined,
    {
      waterHeater: "gas",
      zeroColdWater: true,
      kitchen: ["hob", "oven", "dishwasher", "purifier"],
    },
    fp,
    "CN",
  );

  const elec = electricalPlan({ fp, placements: [], settings: gasSettings, market: "CN", lookup: findItem });
  const plumb = plumbingPlan({ fp, settings: gasSettings, market: "CN" });

  // Gas water heater placed in kitchen (never bathroom), GB 55009 issue present
  const gasHeaterFx = plumb.fixtures.find((f) => f.kind === "gas_heater");
  assert.ok(gasHeaterFx, "gas_heater plumbing fixture should be created");
  assert.notEqual(fp.rooms.find((r) => r.id === gasHeaterFx.roomId)?.kind, "bathroom", "GB 55009: gas heater must NOT be in bathroom");
  assert.equal(Math.round(gasHeaterFx.h * 1000), 1450);

  // Zero-cold-water recirculation loop P-RECIRC and exposed gas line P-GAS generated
  const recircRun = plumb.runs.find((r) => r.system === "recirc");
  const gasRun = plumb.runs.find((r) => r.system === "gas");
  assert.ok(recircRun && recircRun.lengthM > 0, "P-RECIRC zero-cold-water return pipe should be routed");
  assert.ok(gasRun && gasRun.lengthM > 0 && gasRun.chaseM === 0, "P-GAS exposed gas pipe should have 0 wall chasing");
  assert.ok(plumb.totals.recircPipeM > 0 && plumb.totals.gasPipeM > 0);

  // Flue check valve at 2350mm & smart toilet IP44 socket at 400mm
  const fluePt = elec.points.find((p) => p.device === "flue_valve");
  assert.ok(fluePt, "kitchen flue check valve should be generated");
  assert.ok(Math.round(fluePt.h * 1000) <= 2450 && Math.round(fluePt.h * 1000) >= 2200);

  const smartToiletPt = elec.points.find((p) => p.device === "smart_toilet");
  assert.ok(smartToiletPt && Math.round(smartToiletPt.h * 1000) === 400, "smart toilet IP44 socket at 400mm");

  // Built-in appliance reserve checks include all modern items
  const codes = new Set(elec.applianceChecks.map((c) => c.code));
  assert.ok(codes.has("zero_builtin_fridge"), "includes zero-built-in fridge check");
  assert.ok(codes.has("embedded_dishwasher"), "includes embedded dishwasher offset check");
  assert.ok(codes.has("embedded_oven"), "includes embedded oven 16A offset check");
  assert.ok(codes.has("robot_vacuum_dock"), "includes robot vacuum dock check");
  assert.ok(codes.has("smart_toilet"), "includes smart toilet check");
  assert.ok(codes.has("flue_check_valve"), "includes kitchen flue check valve check");
  assert.ok(codes.has("gas_water_heater") && codes.has("zero_cold_water"), "includes GB 55009 gas heater & zero-cold-water checks");

  // Missing robot dock is flagged warn with quickAddKind
  const dockCheck = elec.applianceChecks.find((c) => c.code === "robot_vacuum_dock");
  assert.equal(dockCheck?.status, "warn");
  assert.equal(dockCheck?.quickAddKind, "robot_vacuum_dock");
});

test("4. Room-by-room MEP Height Handover Sheet: grouping, codes, mm heights, CSV & printable HTML", () => {
  const settings = mergeElectric(
    undefined,
    {
      waterHeater: "gas",
      zeroColdWater: true,
      manualPoints: [
        { id: "mp_handover_1", roomId: livingRoom.id, kind: "network_rj45", label: "电视墙双网口", offsetCm: 140, heightMm: 1100 },
      ],
    },
    fp,
    "CN",
  );
  const elec = electricalPlan({ fp, placements: [], settings, market: "CN", lookup: findItem });
  const plumb = plumbingPlan({ fp, settings, market: "CN" });
  const conflicts = detectMepFurnitureConflicts(fp, [], null, elec, plumb, findItem);
  const sheet = buildMepHandoverSheet({ fp, electrical: elec, plumbing: plumb, conflicts, lang: "zh-Hans" });

  assert.ok(sheet.rooms.length >= 3, "grouped into multiple rooms");
  assert.equal(sheet.summary.totalPoints, sheet.rows.length);
  assert.ok(sheet.summary.manualPoints >= 1);
  assert.ok(sheet.rows.some((r) => r.label === "电视墙双网口" && r.heightMm === 1100));
  assert.ok(sheet.csv.includes("点位编号,所属房间,功能名称") && sheet.csv.includes("1100"));

  const html = buildHandoverPrintHtml(sheet, "看山测试户型", "zh-Hans");
  assert.ok(html.includes("分房间水电点位高度交底表") && html.includes("1100 mm"));
});

test("5. Central AC multi-split 3D indoor sizing, 350x350 inspection hatch occlusion by tall cabinet & ceiling drop checks", () => {
  // Verify realistic tonnage & chassis sizing
  const livingSpec = sizeCentralAcUnit(28, "living");
  assert.equal(livingSpec.hp, 3.0);
  assert.equal(livingSpec.widthMm, 1400);
  const bedSpec = sizeCentralAcUnit(11, "bedroom");
  assert.equal(bedSpec.hp, 1.0);
  assert.equal(bedSpec.widthMm, 800);

  const acSettings: ElectricSettings = mergeElectric(
    undefined,
    {
      acType: "multi",
      ceilingH: 2.65,
      hvac: { ervMode: "none", ceilingDropMm: 240 }, // intentionally too tight (< 280mm) to trigger ceiling drop warning
    },
    fp,
    "CN",
  );
  const baseHvac = computeHvacPlan({ fp, market: "CN", settings: acSettings });
  assert.equal(baseHvac.isCentralAc, true);
  assert.ok(baseHvac.acUnits.length >= 2, "multi-split creates indoor units for living & bedrooms");
  assert.ok(baseHvac.collisions.some((c) => c.code === "ac_ceiling_drop_short"), "flags insufficient ceiling drop (<280mm)");
  assert.ok(baseHvac.totals.condensatePipeM > 0, "routes sloped condensate drain piping");

  // Place a full-height custom wardrobe directly underneath the first AC unit's 350x350 inspection hatch!
  const targetUnit = baseHvac.acUnits[0]!;
  const blockingCabinets: CabinetSettings = {
    items: [
      {
        id: "cab_block_hatch",
        roomId: targetUnit.roomId,
        kind: "wardrobe",
        name: "通顶衣柜",
        widthMm: 1200,
        depthMm: 600,
        heightMm: 2550,
        toeKickMm: 80,
        carcassThicknessMm: 18,
        backThicknessMm: 9,
        doorThicknessMm: 18,
        material: "enf_particle",
        doorStyle: "flat_matte",
        hardwareTier: "domestic_dtc",
        grainDirection: "vertical",
        carcassColor: "#EAE4DA",
        doorColor: "#EAE4DA",
        zones: [],
        worldPos: {
          x: targetUnit.accessHatch.center.x,
          z: targetUnit.accessHatch.center.z,
          rot: 0,
          elevationM: 0,
        },
      },
    ],
  };

  const clashHvac = computeHvacPlan({ fp, market: "CN", settings: acSettings, cabinets: blockingCabinets });
  const checkedUnit = clashHvac.acUnits.find((u) => u.roomId === targetUnit.roomId)!;
  assert.equal(checkedUnit.accessHatch.blocked, true, "tall wardrobe directly under hatch must be flagged as blocked");
  assert.ok(
    clashHvac.collisions.some((c) => c.code === "ac_hatch_blocked" && c.severity === "risk"),
    "emits risk collision for blocked 350x350 AC inspection hatch",
  );
});

test("6. Whole-home ERV airflow recommendation (250/350/500 m³/h), supply/return duct routing, beam-crossing nodes & BOM", () => {
  assert.equal(recommendErvAirflow(70, 2.7, 3, "ceiling_supply_return"), 250);
  assert.equal(recommendErvAirflow(130, 2.8, 4, "ceiling_supply_return"), 350);
  assert.equal(recommendErvAirflow(200, 3.0, 6, "ceiling_supply_return"), 500);
  assert.equal(recommendErvAirflow(60, 2.6, 2, "wall_mounted"), 150);

  const ervSettings = mergeElectric(
    undefined,
    {
      acType: "multi",
      waterHeater: "gas",
      zeroColdWater: true,
      hvac: { ervMode: "ceiling_supply_return", ceilingDropMm: 300 },
    },
    fp,
    "CN",
  );

  const hvac = computeHvacPlan({
    fp,
    market: "CN",
    settings: ervSettings,
    household: { people: 4 },
  });

  assert.equal(hvac.erv.enabled, true);
  assert.ok([250, 350, 500].includes(hvac.erv.airflowM3h), "airflow matches standard 250/350/500 tier");
  assert.ok(hvac.erv.host, "selects ERV ceiling host room");
  assert.ok(hvac.erv.supplySegments.length >= 2, "routes blue supply ducts to living/bedrooms");
  assert.ok(hvac.erv.returnSegments.length >= 1, "routes warm-orange return ducts");
  assert.ok(hvac.erv.beamCrossings.length >= 1, "detects beam-crossing / over-beam adapter nodes across room walls");
  assert.ok(hvac.totals.ervDuctM > 0 && hvac.totals.ervGrilles >= 2);

  // Floor-supply flat-duct mode places supply ducts at floor screed layer (y ~ 0.045m)
  const floorErv = computeHvacPlan({
    fp,
    market: "CN",
    settings: mergeElectric(undefined, { hvac: { ervMode: "floor_supply_ceiling_return" } }, fp, "CN"),
  });
  assert.ok(floorErv.erv.supplySegments.some((seg) => seg.flat === true && seg.b.y < 0.1));

  // Verify ERV host, ducts, grilles, beam adapters & gas/recirc appear in unified MEP BOM
  const elec = electricalPlan({ fp, placements: [], settings: ervSettings, market: "CN", lookup: findItem });
  const plumb = plumbingPlan({ fp, settings: ervSettings, market: "CN" });
  const bom = buildMepBom({ electrical: elec, plumbing: plumb, hvac, market: "CN" });
  const codes = new Set(bom.lines.map((l) => l.code));
  assert.ok(codes.has("ERV-HOST"), "BOM includes ERV host");
  assert.ok(codes.has("ERV-DUCT"), "BOM includes ERV ducts");
  assert.ok(codes.has("ERV-GRILLE"), "BOM includes ERV grilles");
  assert.ok(codes.has("ERV-BEAM"), "BOM includes ERV beam adapters");
  assert.ok(codes.has("PL-GAS-HEATER"), "BOM includes gas water heater");
  assert.ok(codes.has("PL-RECIRC"), "BOM includes zero-cold-water recirculation pipe");
  // Preserve subtotals invariant
  assert.equal(bom.totalLow, bom.subtotals.electrical[0] + bom.subtotals.plumbing[0] + bom.subtotals.heating[0]);
  assert.equal(bom.totalHigh, bom.subtotals.electrical[1] + bom.subtotals.plumbing[1] + bom.subtotals.heating[1]);
});

test("7. AI tools: configure_hvac_erv & audit_mep_hvac_conflicts run cleanly end-to-end", async () => {
  const design: Design = {
    id: "test-mep-160",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    floorplanId: fp.id,
    placements: [],
    messages: [],
    notes: [],
  };
  const ctx = { design, zhihuCalls: 0 };

  const res1 = await runTool(
    "configure_hvac_erv",
    {
      ac_type: "multi",
      erv_mode: "ceiling_supply_return",
      water_heater: "gas",
      zero_cold_water: true,
      ceiling_drop_mm: 300,
    },
    ctx,
  );
  assert.equal(res1.ok, true);
  assert.equal(design.electric?.acType, "multi");
  assert.equal(design.electric?.waterHeater, "gas");
  assert.equal(design.electric?.zeroColdWater, true);
  assert.equal(design.electric?.hvac?.ervMode, "ceiling_supply_return");

  const res2 = await runTool("audit_mep_hvac_conflicts", {}, ctx);
  assert.equal(res2.ok, true);
  const data = res2.data as Record<string, unknown>;
  assert.ok(Array.isArray(data.appliance_reserves));
  assert.ok(Array.isArray(data.hvac_collisions));
  assert.ok(data.handover_summary);
});
