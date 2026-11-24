// Stage 2 verification suite: 14 indoor material calculators, underfloor heating & priced MEP BOM,
// full-trade quote & contract risk audit, 7-phase on-site checklists, elderly/child & appliance rules,
// 3D parametric wall openings/cutaway, and AI agent tools.
// Run: npx tsx --test scripts/stage2-mep-audit.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { findItem } from "../src/lib/home/catalog";
import {
  CALCULATOR_IDS,
  estimateWholeHomeMaterials,
  extractFloorplanMetrics,
  runCalculator,
} from "../src/lib/home/calculators";
import { auditRenovationContract, SAMPLE_CONTRACT_TEXT } from "../src/lib/home/contractAudit";
import { phasedRenovationChecklists, RENO_PHASES } from "../src/lib/home/checklists";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { buildWallOpenings, WALL_H } from "../src/lib/home/geometry";
import { heatingPlan, isHeatingRecommended } from "../src/lib/home/heating";
import { autoPlace } from "../src/lib/home/layout";
import { MARKETS } from "../src/lib/home/markets";
import { buildMepBom, mepBomToCsv } from "../src/lib/home/mepBom";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { PRESETS } from "../src/lib/home/presets";
import {
  classify,
  parseRenoText,
  reviewRenoQuote,
  SAMPLE_FULL_TRADE_QUOTE,
} from "../src/lib/home/renoQuote";
import { checkRules } from "../src/lib/home/rules";
import { buildTimeline } from "../src/lib/home/timeline";
import { runTool } from "../src/lib/agent/tools";
import { LANGS, type Design, type Placement } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";
process.env.LLM_API_KEY = "";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;

function makeFurnishedPlacements(): Placement[] {
  const out: Placement[] = [];
  const put = (uid: string, itemId: string, roomId: string, near?: string, facing?: string) => {
    const p = autoPlace(hdb, out, uid, itemId, roomId, near, facing);
    assert.ok(p, `expected ${itemId} to place in ${roomId}`);
    out.push(p);
  };
  put("sofa", "SOF-JP-3", "living");
  put("tv", "CAB-TV-OAK", "living", undefined, "sofa");
  put("bed", "BED-Q-OAK", "master");
  put("ns", "NS-OAK", "master", "bed");
  return out;
}

test("1. Floorplan auto-read metrics deduct doors & windows and compute wet-zone waterproofing", () => {
  const m = extractFloorplanMetrics(hdb, { ceilingH: 2.6, showerWallH: 1.8 });
  assert.equal(m.rooms.length, hdb.rooms.length);
  assert.ok(m.totalFloorAreaM2 > 60, `floor area ${m.totalFloorAreaM2}`);
  assert.ok(m.totalOpeningAreaM2 > 5, `expected doors + windows deducted, got ${m.totalOpeningAreaM2}`);
  assert.ok(m.totalNetWallAreaM2 < m.totalGrossWallAreaM2);
  assert.ok(m.totalWaterproofAreaM2 > 15, `expected wet-zone waterproofing area > 15 m², got ${m.totalWaterproofAreaM2}`);
  assert.ok(m.bathroomCount >= 1 && m.kitchenCount >= 1);
  const bath = m.rooms.find((r) => r.kind === "bathroom")!;
  assert.equal(bath.isWetZone, true);
  assert.ok(bath.waterproofWallM2 > bath.waterproofFloorM2, "1.8m shower wall area should exceed bathroom floor area");
});

test("2. All 14 indoor material calculators run deterministically in metric, imperial, and all 7 markets (+ CN)", () => {
  assert.equal(CALCULATOR_IDS.length, 14);
  for (const id of CALCULATOR_IDS) {
    const metric = runCalculator(id, { fp: hdb, market: "SG", units: "metric", baseCostLocal: 25000 });
    const imperial = runCalculator(id, { fp: hdb, market: "US", units: "imperial", baseCostLocal: 25000 });
    assert.equal(metric.id, id);
    assert.equal(metric.currency, "SGD");
    assert.equal(imperial.currency, "USD");
    assert.ok(metric.materials.length > 0, `${id} should return material lines`);
    assert.ok(metric.costRange.low > 0 && metric.costRange.high >= metric.costRange.low, `${id} cost range`);
    assert.ok(metric.explain.length > 0, `${id} explain`);
    for (const lang of LANGS) {
      assert.ok(metric.label[lang].length > 0, `${id} label in ${lang}`);
      assert.ok(metric.explain[0][lang].length > 0, `${id} explain in ${lang}`);
    }
    if (id !== "markup_contingency") {
      assert.match(metric.basisAreaDisplay, /m²/);
      assert.match(imperial.basisAreaDisplay, /sq ft/);
    }
  }

  // Verify 7 markets + CN produce distinct currencies and positive estimates
  for (const code of [...MARKETS.map((m) => m.code), "CN"]) {
    const est = estimateWholeHomeMaterials({ fp: hdb, market: code });
    assert.equal(est.market, code);
    assert.ok(est.subtotalLow > 0 && est.grandTotalHigh > est.subtotalHigh);
    assert.ok(est.explain.length >= 2);
  }
});

test("3. Underfloor heating layout: climate defaults, spiral & serpentine patterns, multi-loop split & hydraulic balance", () => {
  // Tropical markets default OFF without disturbing SG/MY defaults
  assert.equal(isHeatingRecommended("SG"), false);
  assert.equal(isHeatingRecommended("MY"), false);
  assert.equal(isHeatingRecommended("US"), true);
  assert.equal(isHeatingRecommended("JP"), true);
  assert.equal(isHeatingRecommended("AU"), true);
  assert.equal(isHeatingRecommended("CN"), true);

  const sgDefault = heatingPlan({ fp: hdb, market: "SG" });
  assert.equal(sgDefault.enabled, false);
  assert.equal(sgDefault.recommendedForMarket, false);
  assert.equal(sgDefault.loops.length, 0);

  // Enabled spiral hydronic plan for cold climate (JP)
  const jpSpiral = heatingPlan({
    fp: hdb,
    market: "JP",
    settings: { enabled: true, system: "hydronic", pattern: "spiral", spacingMm: 200 },
    utilityPoints: [{ kind: "supply", x: hdb.rooms[0].polygon[0].x + 0.5, z: hdb.rooms[0].polygon[0].z + 0.5 }],
  });
  assert.equal(jpSpiral.enabled, true);
  assert.equal(jpSpiral.recommendedForMarket, true);
  assert.ok(jpSpiral.manifold, "manifold placed");
  assert.ok(jpSpiral.loops.length >= 4, `expected ≥ 4 loops, got ${jpSpiral.loops.length}`);
  assert.ok(jpSpiral.totals.pipeLengthM > 150, `pipe length ${jpSpiral.totals.pipeLengthM}`);
  assert.ok(jpSpiral.totals.totalHeatLoadW > 2000, `heat load ${jpSpiral.totals.totalHeatLoadW}`);
  assert.ok(jpSpiral.totals.insulationM2 > jpSpiral.totals.heatedAreaM2);
  assert.ok(jpSpiral.totals.screedM3 > 1);
  // Every loop generates 2D segments for SVG & 3D X-ray visualization
  for (const loop of jpSpiral.loops) {
    assert.ok(loop.segments.length > 0, `loop ${loop.id} has segments`);
    assert.ok(loop.pipeLengthM > 0 && loop.heatLoadW > 0);
  }

  // Serpentine electric mat variant
  const usSerp = heatingPlan({
    fp: hdb,
    market: "US",
    settings: { enabled: true, system: "electric_mat", pattern: "serpentine", spacingMm: 150 },
  });
  assert.equal(usSerp.system, "electric_mat");
  assert.equal(usSerp.pattern, "serpentine");
  assert.equal(usSerp.totals.screedM3, 0);
  assert.ok(usSerp.loops.length >= 4);
  assert.ok(usSerp.loops.every((l) => l.segments.length > 0));
});

test("4. Unified priced MEP BOM combines Electrical + Plumbing + Heating with CSV export", () => {
  const placements = makeFurnishedPlacements();
  const utilityPoints = [
    { kind: "panel" as const, x: hdb.doors[0].x + 0.8, z: hdb.doors[0].z + 0.3 },
    { kind: "supply" as const, x: hdb.rooms.find((r) => r.kind === "kitchen")!.polygon[0].x + 0.4, z: hdb.rooms.find((r) => r.kind === "kitchen")!.polygon[0].z + 0.4 },
    { kind: "stack" as const, x: hdb.rooms.find((r) => r.kind === "bathroom")!.polygon[0].x + 0.3, z: hdb.rooms.find((r) => r.kind === "bathroom")!.polygon[0].z + 0.3 },
  ];
  const elec = electricalPlan({ fp: hdb, placements, utilityPoints, market: "JP", lookup: findItem });
  const plumb = plumbingPlan({ fp: hdb, utilityPoints, market: "JP" });
  const heat = heatingPlan({ fp: hdb, market: "JP", settings: { enabled: true, system: "hydronic", pattern: "spiral" }, utilityPoints });
  const bom = buildMepBom({ electrical: elec, plumbing: plumb, heating: heat, market: "JP", units: "metric" });

  assert.equal(bom.currency, "JPY");
  assert.ok(bom.subtotals.electrical[0] > 0);
  assert.ok(bom.subtotals.plumbing[0] > 0);
  assert.ok(bom.subtotals.heating[0] > 0);
  assert.equal(bom.totalLow, bom.subtotals.electrical[0] + bom.subtotals.plumbing[0] + bom.subtotals.heating[0]);
  assert.equal(bom.totalHigh, bom.subtotals.electrical[1] + bom.subtotals.plumbing[1] + bom.subtotals.heating[1]);

  const csvZh = mepBomToCsv(bom, "zh-Hans");
  assert.match(csvZh, /^Trade,Code,Item/);
  assert.match(csvZh, /electrical,/);
  assert.match(csvZh, /plumbing,/);
  assert.match(csvZh, /heating,/);
  assert.match(csvZh, /TOTAL,/);
});

test("5. Full-trade quote audit classifies new trades and detects management fee, provisional, missing waterproofing/haulage & MEP overcharge", () => {
  assert.equal(classify("Wet-zone waterproofing 2 coats 240 sqft"), "waterproofing");
  assert.equal(classify("Interior emulsion painting & skim coat 3200 sqft"), "painting");
  assert.equal(classify("False ceiling gypsum L-box 900 sqft"), "ceiling");
  assert.equal(classify("Demolition of kitchen partition walls 1 lot"), "demolition");
  assert.equal(classify("PPR cold & hot water plumbing repiping 1 lot"), "plumbing");
  assert.equal(classify("Underfloor heating PEX-a loops 600 sqft"), "heating");
  assert.equal(classify("Project management & supervision fee 1 lot"), "management");
  assert.equal(classify("Wall binder & floor binder 1 lot"), "addon");
  // Backward compatibility check: electrical wall chasing stays "other"
  assert.equal(classify("Hacking of wall for new socket"), "other");

  const parsed = parseRenoText(SAMPLE_FULL_TRADE_QUOTE);
  assert.equal(parsed.lines.length, 8);
  const mepBom = buildMepBom({
    plumbing: plumbingPlan({
      fp: hdb,
      utilityPoints: [
        { kind: "supply", x: hdb.rooms.find((r) => r.kind === "kitchen")!.polygon[0].x + 0.4, z: hdb.rooms.find((r) => r.kind === "kitchen")!.polygon[0].z + 0.4 },
        { kind: "stack", x: hdb.rooms.find((r) => r.kind === "bathroom")!.polygon[0].x + 0.3, z: hdb.rooms.find((r) => r.kind === "bathroom")!.polygon[0].z + 0.3 },
      ],
      market: "SG",
    }),
    market: "SG",
  });
  const rev = reviewRenoQuote({ ...parsed, text: SAMPLE_FULL_TRADE_QUOTE }, null, "SG", "SGD", hdb, null, mepBom);
  const codes = new Set(rev.issues.map((i) => i.code));
  assert.ok(codes.has("mgmt_fee_high"), `expected mgmt_fee_high (>15%), got ${[...codes].join(",")}`);
  assert.ok(codes.has("vague_provisional"), "expected vague_provisional for 'actual site measurement'");
  assert.ok(codes.has("missing_waterproofing"), "expected missing_waterproofing when bathroom wall tiling lacks waterproofing");
  assert.ok(codes.has("missing_haulage"), "expected missing_haulage when demolition omits debris disposal");
  assert.ok(codes.has("binder_check"), "expected binder_check for wall/floor binder");
  assert.ok(codes.has("over_finish_area"), "expected over_finish_area for oversized painting/ceiling");
  assert.ok(codes.has("mep_plumbing_high"), "expected mep_plumbing_high against MEP BOM");
});

test("6. Renovation contract risk audit catches risky traps and scores well-protected contracts high", () => {
  const risky = auditRenovationContract(SAMPLE_CONTRACT_TEXT, { market: "SG", currency: "SGD" });
  assert.equal(risky.riskLevel, "high");
  assert.ok(risky.score < 40, `risky score should be < 40, got ${risky.score}`);
  assert.equal(risky.extracted.upfrontPct, 55);
  assert.equal(risky.extracted.allowsEquivalentSub, true);
  const ids = new Set(risky.checks.map((c) => c.id));
  assert.ok(ids.has("payment_upfront_high"));
  assert.ok(ids.has("payment_retention_risk"));
  assert.ok(ids.has("vo_missing"));
  assert.ok(ids.has("warranty_missing"));
  assert.ok(ids.has("materials_equivalent_risk"));
  assert.ok(ids.has("delay_missing"));

  const cleanContract = `
    Home Renovation Contract
    1. Payment: 30% deposit upon signing, 30% after MEP & waterproofing, 30% after tiling, 10% final retention upon handover acceptance.
    2. Variations: Non-owner variation cap 5%; written approval required before any extra work.
    3. Warranty: 2 year general workmanship warranty; 5 year waterproofing & concealed plumbing warranty.
    4. Materials: Exact brand and model locked in the attached itemized quotation and drawings (ENF eco-grade).
    5. Delay: Contractor pays 0.1% per day delay liquidated damages after completion date.
    6. Subcontracting: No subcontracting without written consent.
  `;
  const clean = auditRenovationContract(cleanContract, { market: "SG", currency: "SGD" });
  assert.equal(clean.riskLevel, "low");
  assert.equal(clean.score, 100);
  assert.equal(clean.extracted.upfrontPct, 30);
  assert.equal(clean.extracted.finalRetentionPct, 10);
  assert.equal(clean.extracted.variationCapPct, 5);
  assert.equal(clean.extracted.warrantyYears, 2);
  assert.equal(clean.extracted.waterproofWarrantyYears, 5);
});

test("7. Phased on-site renovation inspection checklists cover all 7 phases tied to timeline.ts in 4 languages", () => {
  const tl = buildTimeline({ leadDays: 25, market: "SG" }, "2027-06-01", "2027-01-10");
  const phases = phasedRenovationChecklists(
    { market: "SG", moveIn: "2027-06-01", electric: { smartLevel: "ready", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "trunking", heating: { enabled: true } } },
    hdb,
    { timeline: tl },
  );
  assert.deepEqual(phases.map((p) => p.phase), [...RENO_PHASES]);
  // Target dates strictly ascend toward move-in date
  for (let i = 1; i < phases.length; i++) {
    assert.ok(phases[i].targetDate! > phases[i - 1].targetDate!, `phase ${i} date should be after phase ${i - 1}`);
  }
  assert.ok(phases.at(-1)!.targetDate! < "2027-06-01");
  // Heating pressure test dynamically injected into Phase 2
  const mep = phases.find((p) => p.phase === "mep_rough_in")!;
  assert.ok(mep.items.some((i) => i.id === "mep_heating_test"));
  // Waterproofing phase references wet room IDs and 4 languages
  const wp = phases.find((p) => p.phase === "waterproofing")!;
  assert.ok(wp.items[0].rooms && wp.items[0].rooms.length >= 2);
  for (const p of phases) {
    for (const lang of LANGS) {
      assert.ok(p.title[lang].length > 0);
      for (const item of p.items) assert.ok(item.text[lang].length > 0);
    }
  }
});

test("8. Enhanced rules.ts deterministic elderly/child safety & embedded-appliance ventilation clearances", () => {
  const placements = makeFurnishedPlacements();
  const issues = checkRules({
    placements,
    market: "SG",
    floorplanId: "sg-hdb-4rm",
    household: {
      members: [
        { id: "m1", age: "senior" },
        { id: "m2", age: "child" },
      ],
    },
    electric: { kitchen: ["hob", "oven"] },
  });
  const enMsgs = issues.map((i) => i.message.en);
  assert.ok(enMsgs.some((m) => /R10–R11.*grab bars/i.test(m)), "expected elderly bathroom anti-slip & grab-bar rule");
  assert.ok(enMsgs.some((m) => /window opening restrictors.*10 cm/i.test(m)), "expected child window restrictor & shuttered socket rule");
  assert.ok(enMsgs.some((m) => /45–50 mm rear ventilation/i.test(m)), "expected embedded oven ventilation clearance rule");
  assert.ok(enMsgs.some((m) => /300 mm landing space.*650–750 mm/i.test(m)), "expected cooktop & fridge dissipation clearance rule");
  for (const iss of issues) {
    for (const lang of LANGS) assert.ok(iss.message[lang].length > 0);
  }
});

test("9. 3D parametric wall openings cut real door & window apertures and clamp cleanly in Low-Wall Cutaway mode", () => {
  const fullWalls = buildWallOpenings(hdb, WALL_H);
  const cutawayWalls = buildWallOpenings(hdb, WALL_H, undefined, 1.08);
  assert.equal(fullWalls.length, cutawayWalls.length);

  const withDoor = fullWalls.filter((w) => w.openings.some((o) => o.kind === "door"));
  const withWindow = fullWalls.filter((w) => w.openings.some((o) => o.kind === "window"));
  assert.ok(withDoor.length > 0, "expected door cutouts");
  assert.ok(withWindow.length > 0, "expected exterior window cutouts");
  // Every window wall in full-height mode has sill wall (y0=0) + lintel wall (y0 >= 2.0)
  for (const w of withWindow) {
    assert.ok(w.panels.some((p) => p.y0 === 0 && p.h < 1), "window wall should have under-window sill panel");
    assert.ok(w.panels.some((p) => p.y0 > 2.0), "full-height window wall should have over-window lintel");
  }
  // Cutaway mode clamps every wall panel height strictly to <= 1.08m (no lintels floating above cut plane)
  for (const w of cutawayWalls) {
    for (const p of w.panels) {
      assert.ok(p.y0 + p.h <= 1.0801, `cutaway panel top ${p.y0 + p.h} should be <= 1.08`);
    }
  }
});

test("10. AI Agent tools: estimate_materials, auto_heating & audit_contract work end-to-end via runTool", async () => {
  const d: Design = {
    id: "stage2test01",
    createdAt: 0,
    market: "US",
    lang: "en",
    floorplanId: "sg-hdb-4rm",
    placements: makeFurnishedPlacements(),
    messages: [],
    notes: [],
  };
  const ctx = { design: d, zhihuCalls: 0 };

  const mat = await runTool("estimate_materials", { calculators: ["paint", "waterproofing", "kitchen_remodel"], tier: "mid" }, ctx);
  assert.equal(mat.ok, true);
  const matData = mat.data as { currency: string; calculators: unknown[]; grand_total_range: [number, number] };
  assert.equal(matData.currency, "USD");
  assert.equal(matData.calculators.length, 3);
  assert.ok(matData.grand_total_range[0] > 0);

  const heat = await runTool("auto_heating", { enabled: true, system: "hydronic", pattern: "spiral", spacing_mm: 200 }, ctx);
  assert.equal(heat.ok, true);
  assert.equal(heat.artifact?.kind, "heating");
  assert.equal(ctx.design.electric?.heating?.enabled, true);
  const heatData = heat.data as { loops: unknown[]; mep_bom: { currency: string; total_range: [number, number] } };
  assert.ok(heatData.loops.length >= 4);
  assert.equal(heatData.mep_bom.currency, "USD");
  assert.ok(heatData.mep_bom.total_range[0] > 0);

  const audit = await runTool("audit_contract", { text: SAMPLE_CONTRACT_TEXT }, ctx);
  assert.equal(audit.ok, true);
  const auditData = audit.data as { score: number; risk_level: string; checks: unknown[] };
  assert.equal(auditData.risk_level, "high");
  assert.ok(auditData.score < 40);
  assert.ok(auditData.checks.length >= 6);
});
