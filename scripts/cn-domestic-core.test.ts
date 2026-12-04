// Item #66: Mainland China (CN) Domestic Home Renovation Core Tests
// Verifies:
// 1. All 7 CN apartment layouts in estateLibrary.ts resolve to market: "CN" (bug fix!)
// 2. CN demolition labor multiplier is 1.0 (not 2.0 fallback)
// 3. CN budget has 0 export origin fees, 0 marine insurance, 0 duty, 0 foreign tax, 0% FX spread,
//    0 plugSwap warnings, domestic LTL vs 4.2m/6.8m truck recommendation, clean budgetExplain & pool framing
// 4. CN rules fire 毛坯/精装微改/二手老房 + 南方回南天/北方供暖 + 物业备案/GB 55009 燃气/阳台配重墙/GB/T 39600 ENF/GB 50325
//    with ZERO ISPM-15 / fumigation / sea-freight / GST leaks
// 5. CN regulatory anchors (4 real GB/MOHURD anchors, LCL sea-freight anchor hidden for CN & intact for SG)
// 6. CN RFQ, Timeline, Checklists, Advisory & Share Article branch cleanly for domestic China
// 7. villa-cn-courtyard-3f (B1+1F+2F · 255m² · CN) has 0 2D/3D collisions on every floor + GB/T 50786 MEP
// 8. POST /api/homes persists renovationStatus & climateZone across store reloads
// 9. Overseas markets (SG/JP/HK/MO/US/AU) remain 100% intact with zero regressions
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { POST as createHomeApi } from "../src/app/api/homes/route";
import { advisoriesForMarket, ADVISORIES } from "../src/lib/home/advisory";
import { anchorsForMarket } from "../src/lib/home/anchors";
import { CERT_KEYS, checkCompliance, computeBudget, recommendVillaContainer, report } from "../src/lib/home/budget";
import { explainBudget, explainRange } from "../src/lib/home/budgetExplain";
import { buildCabinetBom } from "../src/lib/home/cabinet";
import { findItem } from "../src/lib/home/catalog";
import { arrivalChecklist, phasedRenovationChecklists, photoRequest, qcChecklist, swatchRequest } from "../src/lib/home/checklists";
import { ESTATE_FLOORPLANS } from "../src/lib/home/estateLibrary";
import { SAMPLE_ESTATES } from "../src/lib/home/estates";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { obbOverlapsPolygon, validate } from "../src/lib/home/layout";
import {
  buildInitialVillaDesign,
  checkVerticalRiserAlignment,
  computeStairGeometry,
  filterCabinetsForLevel,
  filterPlacementsForLevel,
  findVillaTemplate,
  getBlockedFloorPolygonsForLevel,
  resolveLevelFloorplan,
  summarizeMultiLevel,
} from "../src/lib/home/levels";
import { findMarket, isDomesticMarket } from "../src/lib/home/markets";
import { resolveMepStandard } from "../src/lib/home/mep/standards";
import { poolEstimate } from "../src/lib/home/pool";
import { PRESETS } from "../src/lib/home/presets";
import { evaluateDemolition, MARKET_RENO_LABOR_MULT } from "../src/lib/home/renovation/demolition";
import { buildRfqs } from "../src/lib/home/rfq";
import { checkRules } from "../src/lib/home/rules";
import { shareArticle } from "../src/lib/home/share";
import { cabinetFloorObb, makeOrientedBox, obbInsidePolygon, obbOverlaps } from "../src/lib/home/spatial/usageField";
import * as store from "../src/lib/home/store";
import { buildTimeline, orderReminder, stepLabel, timelineSummary } from "../src/lib/home/timeline";
import type { Design, Placement } from "../src/lib/home/types";

test("1. isDomesticMarket() & CN market parameters + all 7 CN estateLibrary layouts fixed to market: CN", () => {
  assert.equal(isDomesticMarket("CN"), true);
  assert.equal(isDomesticMarket("cn"), true);
  assert.equal(isDomesticMarket(" CN "), true);
  assert.equal(isDomesticMarket("SG"), false);
  assert.equal(isDomesticMarket("HK"), false);
  assert.equal(isDomesticMarket("MO"), false);
  assert.equal(isDomesticMarket(undefined), false);

  const cn = findMarket("CN")!;
  assert.equal(cn.currency, "CNY");
  assert.equal(cn.perCny, 1);
  assert.equal(cn.dutyFurniture, 0);
  assert.equal(cn.dutyLighting, 0);
  assert.equal(cn.salesTax, 0);
  assert.equal(cn.clearDays, 0);
  assert.equal(cn.shipDays, "3-6");
  assert.equal(cn.shipPerCbmCny, 180);
  assert.equal(cn.fcl20Cny, 2600);
  assert.equal(cn.fcl40Cny, 4200);

  const cnLayoutIds = [
    "est-cn-89-3br",
    "est-cn-105-3br2b",
    "est-cn-118-3br2b",
    "est-cn-143-4br-wide",
    "est-cn-168-4br3b",
    "est-cn-62-loft",
    "est-cn-78-2br",
  ];
  for (const id of cnLayoutIds) {
    const entry = ESTATE_FLOORPLANS.find((e) => e.id === id);
    assert.ok(entry, `Missing CN estate layout ${id}`);
    assert.equal(entry.region, "CN", `${id} region should be CN`);
    assert.equal(entry.market, "CN", `${id} market MUST be CN (not HK)`);
    assert.equal(entry.floorplan.market, "CN", `${id} floorplan.market MUST be CN`);
  }

  // HK layouts remain HK!
  assert.equal(ESTATE_FLOORPLANS.find((e) => e.id === "est-hk-46-2br")?.market, "HK");
  assert.equal(ESTATE_FLOORPLANS.find((e) => e.id === "est-hk-68-3br")?.market, "HK");
});

test("2. CN demolition labor multiplier is 1.0 (not 2.0 fallback)", () => {
  assert.equal(MARKET_RENO_LABOR_MULT.CN, 1.0);
  const demo = evaluateDemolition(
    [
      {
        id: "w1",
        roomId: "kitchen",
        label: "Non-bearing kitchen wall",
        p1: { x: 0, z: 0 },
        p2: { x: 2.5, z: 0 },
        thicknessMm: 120,
        heightM: 2.6,
        kind: "demolish",
        isLoadBearing: false,
        material: "brick",
      },
    ],
    { marketCode: "CN" },
  );
  assert.equal(demo.currency, "CNY");
  // With mult 1.0 and perCny 1.0, lowLocal = 0.85 * totalCostCny and highLocal = 1.15 * totalCostCny
  assert.ok(Math.abs(demo.lowLocal - demo.totalCostCny * 0.85) < 0.05, `CN lowLocal=${demo.lowLocal}, base=${demo.totalCostCny}`);
  assert.ok(Math.abs(demo.highLocal - demo.totalCostCny * 1.15) < 0.05, `CN highLocal=${demo.highLocal}, base=${demo.totalCostCny}`);
});

test("3. CN domestic costing: 0 origin/insurance/duty/tax/FX spread, 0 plugSwap, domestic trucks & pool", () => {
  assert.deepEqual(CERT_KEYS.CN, ["CCC", "3C"]);

  const placements: Placement[] = [
    { uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 },
    { uid: "p2", itemId: "BED-Q-OAK", roomId: "master", x: 1, z: 1, rot: 0 },
    { uid: "p3", itemId: "LMP-FLR-PAPER", roomId: "living", x: -1, z: 0, rot: 0 }, // has CCC cert + plugSwap: true
    { uid: "p4", itemId: "LMP-TBL-MUSH", roomId: "master", x: 1.5, z: 1, rot: 0 }, // only CE -> should warn 3C, NOT plugSwap
  ];

  const b = computeBudget(placements, "CN");
  assert.equal(b.market, "CN");
  assert.equal(b.currency, "CNY");
  assert.equal(b.originCny, 0, "CN origin export customs/trucking must be 0");
  assert.equal(b.insuranceCny, 0, "CN marine insurance must be 0");
  assert.equal(b.dutyCny, 0, "CN import duty must be 0");
  assert.equal(b.taxCny, 0, "CN foreign sales tax must be 0");
  assert.equal(b.totalCny, b.totalLocal, "CNY -> CNY exact");
  assert.ok(b.shippingCny > 0, "CN domestic logistics > 0");
  assert.ok(b.assemblyCny > 0, "CN on-site assembly > 0");
  assert.equal(
    Math.round((b.goodsCny + b.shippingCny + b.assemblyCny) * 100) / 100,
    b.totalCny,
    "CN total = goods + domestic logistics + assembly",
  );

  // Zero FX spread check: when all items are quoted, lowLocal and highLocal reflect ONLY freight spread (-20%/+30%)
  const quoted = computeBudget(
    [{ uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 }],
    "CN",
    [{ rfqNo: "RFQ-1", factory: "F1", createdAt: 1, source: "form", accepted: true, lines: [{ itemId: "SOF-JP-3", unitCny: 3000 }] }],
  );
  assert.equal(quoted.lowLocal, Math.round((quoted.totalCny - quoted.shippingCny * 0.2) * 100) / 100);
  assert.equal(quoted.highLocal, Math.round((quoted.totalCny + quoted.shippingCny * 0.3) * 100) / 100);

  // Electric compliance: 0 plugSwap warnings for CN, LMP-FLR-PAPER has 0 warnings, LMP-TBL-MUSH warns 3C only
  const elecIssues = checkCompliance(placements, "CN");
  assert.ok(!elecIssues.some((i) => /插头|plug/i.test(i.message["zh-Hans"] + i.message.en)), "CN must never warn plugSwap");
  assert.ok(!elecIssues.some((i) => i.itemId === "LMP-FLR-PAPER"), "CCC-certified lamp should pass in CN");
  assert.ok(elecIssues.some((i) => i.itemId === "LMP-TBL-MUSH" && /CCC|3C/.test(i.message["zh-Hans"])), "non-3C lamp should request CCC/3C");

  // Domestic container/truck recommendations
  const cn = findMarket("CN")!;
  const recLtl = recommendVillaContainer(6, cn, { levelCount: 2 });
  assert.equal(recLtl.recommendedLabel, "国内专线零担");
  assert.ok(recLtl.summary["zh-Hans"].includes("国内专线零担"));
  assert.ok(!/20GP|40HQ|海运/.test(recLtl.summary["zh-Hans"]));

  const rec42 = recommendVillaContainer(16, cn, { levelCount: 3 });
  assert.equal(rec42.recommendedLabel, "4.2m 厢式专车");
  assert.equal(rec42.options.gp20.capacityCbm, 18);
  assert.ok(rec42.savingVsLclPct > 0);

  const rec68 = recommendVillaContainer(26, cn, { levelCount: 3 });
  assert.equal(rec68.recommendedLabel, "6.8m 专车直发");
  assert.equal(rec68.options.hq40.capacityCbm, 38);
  assert.ok(rec68.savingVsLclPct > 0);

  // Cabinet costing also yields 0 origin/duty/tax/insurance in CN
  const cabBom = buildCabinetBom(
    {
      items: [
        {
          id: "c1",
          kind: "wardrobe",
          name: "主卧衣柜",
          widthMm: 2400,
          heightMm: 2400,
          depthMm: 600,
          material: "enf_particle",
          doorStyle: "flat_matte",
          hardwareTier: "domestic_dtc",
          backThicknessMm: 9,
          toeKickMm: 80,
          carcassThicknessMm: 18,
          doorThicknessMm: 18,
          grainDirection: "vertical",
          doorColor: "#eae4da",
          carcassColor: "#ffffff",
          zones: [{ id: "z1", kind: "hanging_long", widthRatio: 1 }, { id: "z2", kind: "shelves", widthRatio: 1 }],
        },
      ],
    },
    "CN",
  );
  assert.ok(cabBom.cost.explain.some((e) => e["zh-Hans"].includes("0 出口报关与关税")));

  // Budget explain & range explain
  const rows = explainBudget(b, cn, "zh-Hans");
  const allHow = rows.map((r) => r.how).join("\n");
  assert.match(allHow, /工厂出厂价/);
  assert.match(allHow, /国内专线物流与入户/);
  assert.match(allHow, /上门安装调试/);
  assert.match(allHow, /0 出口报关与关税/);
  assert.ok(!/海运|清关|集货仓/.test(allHow), "CN budgetExplain must not leak overseas shipping terms");
  assert.match(explainRange(b, cn, "zh-Hans").range, /0% 汇损/);

  // Pool estimate domestic framing
  const pool = poolEstimate("杭州未来科技城", "CN", 8, [9, 11]);
  assert.equal(pool.domestic, true);
  assert.equal(pool.label?.["zh-Hans"], "同小区/同城工厂团购拼车");
  assert.ok(pool.vehicleLabel?.["zh-Hans"].includes("6.8m"));
  assert.ok(pool.savingCny > 0);
  assert.ok((pool.batchDiscountPct ?? 0) >= 5);
});

test("4. CN domain rules, regulatory anchors, RFQ, timeline, checklists, advisory & share article have zero overseas leaks", () => {
  const placements: Placement[] = [
    { uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 },
    { uid: "p2", itemId: "LMP-FLR-ARC", roomId: "living", x: 1, z: 0, rot: 0 }, // brass + marble (fragile) + electric
    { uid: "p3", itemId: "CHR-DIN-RAT", roomId: "living", x: -1, z: 0, rot: 0 }, // rattan fiber
    { uid: "p4", itemId: "BED-Q-OAK", roomId: "master", x: 0, z: 2, rot: 0 },
  ];

  // Rough + South Humid
  const issuesRoughSouth = checkRules({
    placements,
    market: "CN",
    floorplanId: "est-cn-143-4br-wide",
    renovationStatus: "rough",
    climateZone: "south_humid",
  });
  const textRoughSouth = issuesRoughSouth.map((i) => `${i.message["zh-Hans"]} ${i.message.en}`).join("\n");
  assert.match(textRoughSouth, /毛坯房/);
  assert.match(textRoughSouth, /48 小时/);
  assert.match(textRoughSouth, /南方梅雨回南天/);
  assert.match(textRoughSouth, /1\.0mm PUR/);
  assert.match(textRoughSouth, /物业/);
  assert.match(textRoughSouth, /GB 55009/);
  assert.match(textRoughSouth, /配重墙/);
  assert.match(textRoughSouth, /GB\/T 39600/);
  assert.match(textRoughSouth, /GB 50325/);
  assert.ok(!/ISPM-15|熏蒸|fumigation|GST|海运|装柜/i.test(textRoughSouth), "CN rules must have ZERO overseas ISPM-15/fumigation/GST/sea-freight leaks");

  // Resale + North Dry
  const issuesResaleNorth = checkRules({
    placements,
    market: "CN",
    floorplanId: "est-cn-78-2br",
    renovationStatus: "resale",
    climateZone: "north_dry",
  });
  const textResaleNorth = issuesResaleNorth.map((i) => i.message["zh-Hans"]).join("\n");
  assert.match(textResaleNorth, /二手老房/);
  assert.match(textResaleNorth, /铝线/);
  assert.match(textResaleNorth, /北方集中供暖/);
  assert.match(textResaleNorth, /8%–10%/);
  assert.match(textResaleNorth, /地暖/);

  // Semi-fitted
  const issuesSemi = checkRules({
    placements,
    market: "CN",
    floorplanId: "est-cn-105-3br2b",
    renovationStatus: "semi_fitted",
    climateZone: "temperate",
  });
  assert.ok(issuesSemi.some((i) => i.itemId === "CN-RENO-SEMIFITTED" && /成品保护/.test(i.message["zh-Hans"])));

  // Anchors: CN gets 4 real CN regulatory anchors + Foshan CNC, and NO LCL sea-freight anchor
  const cnAnchors = anchorsForMarket("CN");
  const cnCodes = new Set(cnAnchors.verified.map((a) => a.code));
  assert.ok(cnCodes.has("GB/T 39600-2021 ENF"));
  assert.ok(cnCodes.has("GB 50325-2020"));
  assert.ok(cnCodes.has("GB 55009-2021"));
  assert.ok(cnCodes.has("建设部令第110号"));
  assert.ok(cnCodes.has("FOSHAN-1220x2440"));
  assert.ok(!cnCodes.has("LCL-CBM-RULE"), "CN must not include cross-border LCL sea-freight anchor");
  assert.ok(!cnCodes.has("IRAS-GST-9%"), "CN must not include Singapore GST anchor");

  // SG anchors remain 100% intact
  const sgAnchors = anchorsForMarket("SG");
  const sgCodes = new Set(sgAnchors.verified.map((a) => a.code));
  assert.ok(sgCodes.has("LCL-CBM-RULE"));
  assert.ok(sgCodes.has("IRAS-GST-9%"));
  assert.ok(!sgCodes.has("GB 55009-2021"));

  // RFQ, Timeline, Checklists, Advisory, Share Article for CN
  const cnDesign: Design = {
    id: "cn_domestic_test_01",
    createdAt: 1700000000000,
    market: "CN",
    lang: "zh-Hans",
    floorplanId: "est-cn-143-4br-wide",
    renovationStatus: "rough",
    climateZone: "north_dry",
    placements,
    messages: [],
    notes: [],
  };

  const rfqs = buildRfqs(cnDesign);
  assert.ok(rfqs.length >= 1);
  const allRfqText = rfqs.map((r) => r.text).join("\n");
  assert.match(allRfqText, /国内防撞打包/);
  assert.match(allRfqText, /专线物流/);
  assert.match(allRfqText, /上门复尺/);
  assert.match(allRfqText, /质保/);
  assert.ok(!/ISPM-15|IPPC|集货仓|海外业主/i.test(allRfqText), "CN RFQ must have zero ISPM-15 / export warehouse leaks");

  const tl = buildTimeline({ leadDays: 20, market: "CN" }, "2027-06-01", "2027-01-01");
  assert.equal(tl.market, "CN");
  assert.equal(stepLabel("rfq", "zh-Hans", "CN"), "询价复尺（最晚）");
  assert.equal(stepLabel("depart", "zh-Hans", "CN"), "专线发运");
  assert.equal(stepLabel("deliver", "zh-Hans", "CN"), "上门安装验收");
  assert.equal(stepLabel("movein", "zh-Hans", "CN"), "环保通风入住");
  assert.match(timelineSummary(tl, "zh-Hans"), /询价复尺/);
  const rem = orderReminder({ rfq_sent: "2027-01-02", quoted: "2027-01-05", deposit: "2027-01-06", production: "2027-01-26", qc: "2027-01-28", warehouse: "2027-01-29", shipped: "2027-01-30" }, tl, "zh-Hans", "杭州新家");
  assert.ok(rem && !/GST|清关/.test(rem.text), `CN reminder must not mention GST/customs: ${rem?.text}`);

  const photos = photoRequest(cnDesign).map((p) => p.text).join("\n");
  assert.ok(!/ISPM-15/.test(photos));
  assert.match(photos, /3C/);
  assert.match(photos, /8%–10%/);

  const swatches = swatchRequest(cnDesign).map((s) => s.text).join("\n");
  assert.match(swatches, /顺丰到付/);

  const qc = qcChecklist(cnDesign).flatMap((s) => s.items.flatMap((i) => i.checks)).join("\n");
  assert.ok(!/熏蒸/.test(qc));
  assert.match(qc, /3C/);

  const arrival = arrivalChecklist(cnDesign, "zh-Hans").join("\n");
  assert.match(arrival, /GB 50325/);
  assert.ok(!/组屋|货代/.test(arrival));

  const phased = phasedRenovationChecklists(cnDesign, loadFloorplan("est-cn-143-4br-wide"));
  const phasedText = phased.flatMap((p) => p.items.map((i) => i.text["zh-Hans"])).join("\n");
  assert.match(phasedText, /物业装修登记备案/);
  assert.match(phasedText, /GB 55009/);
  assert.match(phasedText, /GB 50325/);

  const cnAdv = advisoriesForMarket("CN");
  assert.equal(cnAdv.length, 7);
  assert.equal(cnAdv.find((a) => a.id === "carpentry")?.verdict, "import");
  assert.equal(advisoriesForMarket("SG"), ADVISORIES);

  const article = shareArticle(cnDesign, "zh-Hans");
  assert.match(article.body, /国内专线物流/);
  assert.ok(!/出口报关：|海运（|船期/.test(article.body), "CN share article must not leak sea freight");
});

test("5. villa-cn-courtyard-3f (B1+1F+2F · 255m²) has 0 2D/3D collisions on every floor + CN estates/presets valid", () => {
  const tpl = findVillaTemplate("villa-cn-courtyard-3f");
  assert.ok(tpl, "villa-cn-courtyard-3f must exist");
  assert.equal(tpl.country, "CN");
  assert.equal(tpl.market, "CN");
  assert.equal(tpl.region, "CN");
  assert.equal(tpl.totalAreaM2, 255);
  assert.equal(tpl.levels.levels.length, 3);
  assert.deepEqual(
    tpl.levels.levels.map((l) => l.levelIndex),
    [-1, 0, 1],
  );

  // GB/T 50786 MEP standard resolves for CN villa
  const mepStd = resolveMepStandard(tpl.market);
  assert.equal(mepStd.region, "CN");
  assert.match(mepStd.code, /GB\/T 50786/);

  const built = buildInitialVillaDesign("villa-cn-courtyard-3f");
  assert.ok(built);
  const { floorplan, levels, placements, cabinets } = built;

  // Vertical riser alignment & stair validation pass
  const riser = checkVerticalRiserAlignment(floorplan, levels);
  assert.equal(riser.aligned, true, `CN villa riser alignment failed: ${JSON.stringify(riser.issues)}`);
  const summary = summarizeMultiLevel(floorplan, levels);
  assert.equal(summary.levelCount, 3);
  for (const lvl of levels.levels) {
    if (lvl.stairSpec) {
      const sg = computeStairGeometry(lvl.stairSpec, { ceilingHeightM: lvl.ceilingHeightM });
      assert.equal(sg.validation.passed, true, `CN villa L${lvl.levelIndex} stair invalid: ${JSON.stringify(sg.validation.issues)}`);
    }
  }

  // ZERO 2D/3D collisions on every floor (B1, 1F, 2F)
  for (const lvl of levels.levels) {
    const lvlFp = resolveLevelFloorplan(floorplan, levels, lvl.levelIndex);
    const lvlPlacements = filterPlacementsForLevel(placements, lvl.levelIndex);
    const lvlCabinets = filterCabinetsForLevel(cabinets, lvl.levelIndex);
    const blocked = getBlockedFloorPolygonsForLevel(levels, lvl.levelIndex);

    for (const p of lvlPlacements) {
      const others = lvlPlacements.filter((x) => x.uid !== p.uid);
      const check = validate(lvlFp, others, p, {
        levelIndex: lvl.levelIndex,
        levels,
        blockedPolygons: blocked,
        checkDoorSwing: true,
      });
      assert.equal(check.ok, true, `CN villa L${lvl.levelIndex} placement ${p.itemId} collision: ${JSON.stringify(check)}`);
    }

    const floorCabs = lvlCabinets.filter((c) => (c.worldPos?.elevationM ?? 0) < 1.2);
    for (const cab of floorCabs) {
      const room = lvlFp.rooms.find((r) => r.id === cab.roomId);
      assert.ok(room, `CN villa L${lvl.levelIndex} cabinet ${cab.id} missing room`);
      const cabObb = cabinetFloorObb(cab);
      assert.ok(cabObb, `CN villa L${lvl.levelIndex} cabinet ${cab.id} missing worldPos`);
      assert.equal(obbInsidePolygon(cabObb, room.polygon, 0.005), true, `CN villa L${lvl.levelIndex} cabinet ${cab.id} outside room`);
      for (const bp of blocked) {
        assert.equal(obbOverlapsPolygon(cabObb, bp, 0.01), false, `CN villa L${lvl.levelIndex} cabinet ${cab.id} overlaps blocked void/stair`);
      }
      for (const p of lvlPlacements) {
        const it = findItem(p.itemId)!;
        const pObb = makeOrientedBox(p.x, p.z, it.w, it.d, p.rot);
        assert.equal(obbOverlaps(cabObb, pObb, 0.01), false, `CN villa L${lvl.levelIndex} cabinet ${cab.id} overlaps ${p.itemId}`);
      }
    }
  }

  // CN Villa budget & truck recommendation
  const { budget } = report({
    placements,
    market: "CN",
    floorplanId: tpl.id,
    cabinets,
    levels,
    renovationStatus: "rough",
    climateZone: "south_humid",
  });
  assert.equal(budget.originCny, 0);
  assert.equal(budget.dutyCny, 0);
  assert.equal(budget.taxCny, 0);
  assert.equal(budget.insuranceCny, 0);
  assert.ok(budget.containerRecommendation);
  assert.match(budget.containerRecommendation!.recommendedLabel, /国内专线零担|4\.2m 厢式专车|6\.8m 专车/);

  // CN Estates & Presets valid
  const cnEstates = SAMPLE_ESTATES.filter((e) => e.market === "CN");
  assert.ok(cnEstates.length >= 3, "Expected >= 3 CN community estates");
  for (const e of cnEstates) {
    for (const l of e.layouts) {
      assert.equal(loadFloorplan(l.floorplanId).id, l.floorplanId);
    }
  }
  assert.ok(PRESETS.some((p) => p.id === "cn-89-3br" && p.market === "CN"));
  assert.ok(PRESETS.some((p) => p.id === "cn-143-4br" && p.market === "CN"));
});

test("6. POST /api/homes persists renovationStatus & climateZone cleanly + overseas SG/JP/HK/MO regression check", async () => {
  const { user } = createIsolatedJudgeUser();
  const cookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  const res = await createHomeApi(
    new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        name: "杭州未来科技城 143㎡ 精装微改",
        market: "CN",
        lang: "zh-Hans",
        floorplanId: "est-cn-143-4br-wide",
        renovationStatus: "semi_fitted",
        climateZone: "south_humid",
      }),
    }),
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as { home: { id: string; market: string; renovationStatus?: string; climateZone?: string }; design: Design };
  assert.equal(body.home.market, "CN");
  assert.equal(body.home.renovationStatus, "semi_fitted");
  assert.equal(body.home.climateZone, "south_humid");
  assert.equal(body.design.renovationStatus, "semi_fitted");
  assert.equal(body.design.climateZone, "south_humid");

  const reloaded = await store.loadDesign(body.design.id);
  assert.equal(reloaded?.renovationStatus, "semi_fitted");
  assert.equal(reloaded?.climateZone, "south_humid");

  // Overseas markets intact: SG still charges 9% GST, origin, insurance, plugSwap; JP/HK/MO unchanged
  const sgBudget = computeBudget([{ uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 0, z: 0, rot: 0 }], "SG");
  assert.ok(sgBudget.originCny > 0);
  assert.ok(sgBudget.insuranceCny > 0);
  assert.ok(sgBudget.taxCny > 0);
  const sgElec = checkCompliance([{ uid: "p2", itemId: "LMP-FLR-PAPER", roomId: "living", x: 0, z: 0, rot: 0 }], "SG");
  assert.ok(sgElec.some((i) => /Type G/.test(i.message.en)), "SG must still emit plugSwap warning");

  for (const code of ["SG", "JP", "HK", "MO", "US", "AU"]) {
    const m = findMarket(code);
    assert.ok(m, `Overseas market ${code} must exist`);
    assert.equal(isDomesticMarket(code), false);
  }
});
