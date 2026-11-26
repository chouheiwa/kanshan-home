// Comprehensive Verification Suite for Item #60: 5-Jurisdiction Adaptive MEP Standards Engine
// Covers: CN (GB/T 50786 / GB/T 50106 / JGJ 242), HK (EMSD CoP WR1 / WSD GA 2.0),
// MO (CEM / DSSCU Admin Reg 8/2025), SG (SS 638 / SS 636 / HDB / PUB / EMA),
// JP (JIS C 0303 / JEAC 8001 / さや管ヘッダー工法 / 引掛シーリング), plus US/AU fallbacks.
// Run: npx tsx --test scripts/mep-regional-standards.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { CATALOG, findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { autoPlace } from "../src/lib/home/layout";
import { findMarket, MARKETS } from "../src/lib/home/markets";
import {
  MEP_REGIONAL_STANDARDS,
  PRIMARY_MEP_REGIONS,
  resolveMepStandard,
} from "../src/lib/home/mep/standards";
import { exportConstructionPackPdf } from "../src/lib/home/plan2d/sheetPack";
import { plumbingPlan } from "../src/lib/home/plumbing/plan";
import { PRESETS } from "../src/lib/home/presets";
import { checkRules } from "../src/lib/home/rules";
import { LANGS, type MepRegionCode, type Placement } from "../src/lib/home/types";

const hdb = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
const lookup = (id: string) => findItem(id) ?? CATALOG.find((c) => c.id === id);

function furnishSample(): Placement[] {
  const out: Placement[] = [];
  const put = (uid: string, itemId: string, roomId: string, near?: string, facing?: string) => {
    const p = autoPlace(hdb, out, uid, itemId, roomId, near, facing);
    if (p) out.push(p);
  };
  put("sofa", "SOF-JP-3", "living");
  put("tv", "CAB-TV-OAK", "living", undefined, "sofa");
  put("bed", "BED-Q-OAK", "master");
  put("desk", "DSK-LIFT", "bed2");
  return out;
}

test("1. Markets & Regional MEP Standards Registry cover all 5 featured jurisdictions (CN/HK/MO/SG/JP) + US/AU cleanly", () => {
  // All 5 primary jurisdictions (including CN & MO) are selectable in MARKETS
  for (const code of PRIMARY_MEP_REGIONS) {
    const m = findMarket(code);
    assert.ok(m, `MARKETS must include selectable region ${code}`);
    assert.ok(MARKETS.some((x) => x.code === code));
    for (const lang of LANGS) {
      assert.ok(m.name[lang].length > 0, `market ${code} name in ${lang}`);
    }
  }
  assert.equal(findMarket("MO")?.currency, "MOP");
  assert.equal(findMarket("MO")?.voltage, "220V");
  assert.match(findMarket("MO")!.plug, /BS 1363|Type G/i);

  // Registry integrity across all 7 entries (CN, HK, MO, SG, JP, US, AU)
  const allCodes: MepRegionCode[] = ["CN", "HK", "MO", "SG", "JP", "US", "AU"];
  for (const code of allCodes) {
    const std = resolveMepStandard(code);
    assert.equal(std.region, code);
    assert.equal(MEP_REGIONAL_STANDARDS[code], std);
    assert.ok(std.code.length > 5 && std.pdfCode.length > 5);
    assert.ok(std.nominalVoltageV >= 100 && std.nominalVoltageV <= 240);
    assert.ok(std.wireSwatches.length === 3);
    assert.ok(std.mandatoryComplianceChecks.length >= 1);
    for (const lang of LANGS) {
      assert.ok(std.label[lang].length > 0);
      assert.ok(std.plugStandard[lang].length > 0);
      assert.ok(std.wireColors[lang].length > 0);
      assert.ok(std.ceilingLightConnector[lang].length > 0);
      assert.ok(std.plumbingSystem[lang].length > 0);
      assert.ok(std.mandatoryLicensing[lang].length > 0);
    }
  }

  // Exact citation & heuristic resolution checks
  assert.match(resolveMepStandard("CN").code, /GB\/T 50786-2012/);
  assert.match(resolveMepStandard("CN").code, /GB\/T 50106-2010/);
  assert.match(resolveMepStandard("HK").code, /EMSD CoP.*WR1.*WSD GA 2\.0/);
  assert.match(resolveMepStandard("MO").code, /CEM.*DSSCU.*8\/2025/);
  assert.match(resolveMepStandard("SG").code, /SS 638.*SS 636/);
  assert.match(resolveMepStandard("JP").code, /JIS C 0303.*JEAC 8001.*さや管ヘッダー工法/);

  // Home-name hint fallback when country is omitted
  assert.equal(resolveMepStandard(undefined, "澳门氹仔海景公馆").region, "MO");
  assert.equal(resolveMepStandard(undefined, "香港太古城三房").region, "HK");
  assert.equal(resolveMepStandard(undefined, "Tokyo Shibuya Ikkodate").region, "JP");
  assert.equal(resolveMepStandard(undefined, "Tengah BTO 4-Room").region, "SG");
});

test("2. HK & SG 13A Ring Final Circuit explicitly closes return leg back to DB (32A MCB, <=100m2) & SG prohibits RC wall chasing", () => {
  const placements = furnishSample();

  for (const region of ["HK", "SG"] as const) {
    const elec = electricalPlan({
      fp: hdb,
      placements,
      utilityPoints: [],
      market: region,
      lookup,
    });
    assert.equal(elec.standardRegion, region);
    assert.equal(elec.standard.socketTopology, "ring_final");

    const generalCircuits = elec.circuits.filter((c) => c.cls === "general");
    assert.ok(generalCircuits.length >= 1, `${region}: has general 13A socket circuits`);

    for (const c of generalCircuits) {
      assert.equal(c.topology, "ring_final", `${region} ${c.id}: tagged ring_final`);
      assert.equal(c.ringClosed, true, `${region} ${c.id}: Ring Final loop explicitly closed back to DB`);
      assert.equal(c.breakerA, 32, `${region} ${c.id}: 32A MCB breaker`);
      assert.equal(c.rcd, true, `${region} ${c.id}: 30mA RCD protected`);
      assert.ok((c.returnLegM ?? 0) > 0, `${region} ${c.id}: positive return leg length (${c.returnLegM}m)`);
      assert.ok(c.returnLegSegments && c.returnLegSegments.length >= 1, `${region} ${c.id}: returnLegSegments present`);

      // Verify return leg actually terminates back at the DB panel position
      const lastSeg = c.returnLegSegments[c.returnLegSegments.length - 1];
      const distToDb = Math.hypot(lastSeg.b.x - elec.panel!.at.x, lastSeg.b.z - elec.panel!.at.z);
      assert.ok(distToDb < 0.05, `${region} ${c.id}: return leg ends directly at DB (${distToDb.toFixed(3)}m)`);

      // Verify HK/SG <= 100m² area check tracked
      assert.ok(typeof c.servedAreaM2 === "number" && c.servedAreaM2 > 0 && c.servedAreaM2 <= 100);
    }

    assert.ok(elec.issues.some((i) => i.code === "ring_final_active"), `${region}: surfaces ring_final_active info`);
  }

  // SG strictly prohibits RC wall chasing -> wallChasingAllowed === false, defaults to trunking + all_top, zero chaseM
  const sgStd = resolveMepStandard("SG");
  assert.equal(sgStd.wallChasingAllowed, false);
  const sgElec = electricalPlan({ fp: hdb, placements, utilityPoints: [], market: "SG", lookup });
  assert.equal(sgElec.settings.install, "trunking");
  assert.equal(sgElec.settings.routingMode, "all_top");
  assert.equal(sgElec.totals.chaseM, 0, "SG HDB must never count RC wall chasing");
  assert.ok(sgElec.issues.some((i) => i.code === "sg_no_rc_wall_chasing"), "SG emits HDB no-chasing compliance rule");

  // Concealed install on SG escalates to risk level
  const sgConcealed = electricalPlan({
    fp: hdb,
    placements,
    utilityPoints: [],
    market: "SG",
    settings: { smartLevel: "ready", waterHeater: "storage", kitchen: ["hob"], laundry: ["washer"], install: "concealed" },
    lookup,
  });
  assert.ok(sgConcealed.issues.some((i) => i.code === "sg_no_rc_wall_chasing" && i.level === "risk"));

  // SG plumbing surfaces PUB SS 636 600x600mm access hatch requirement
  const sgPlumb = plumbingPlan({ fp: hdb, utilityPoints: [], market: "SG" });
  assert.ok(sgPlumb.issues.some((i) => i.code === "sg_pub_hatch" && /600×600|600x600/.test(i.message["zh-Hans"])));
});

test("3. JP Header Plumbing (さや管ヘッダー工法) uses star-topology manifold runs with ZERO mid-wall tees & 100V VVF + 引掛シーリング", () => {
  const placements = furnishSample();
  const jpElec = electricalPlan({ fp: hdb, placements, utilityPoints: [], market: "JP", lookup });
  const jpPlumb = plumbingPlan({ fp: hdb, utilityPoints: [], market: "JP" });

  // Electrical: 100V VVF + 引掛シーリング + radial topology
  assert.equal(jpElec.standardRegion, "JP");
  assert.equal(jpElec.voltage, 100);
  assert.equal(jpElec.standard.socketTopology, "radial");
  assert.match(jpElec.standard.ceilingLightConnector["zh-Hans"], /引掛シーリング/);
  assert.match(jpElec.standard.wireColors["zh-Hans"], /VVF.*黑.*白.*绿/);
  assert.ok(jpElec.issues.some((i) => i.code === "jp_jeac_rosette"));

  // Plumbing: さや管ヘッダー工法 star-topology from central Header Box with ZERO intermediate branch tees!
  assert.equal(jpPlumb.standardRegion, "JP");
  assert.ok(jpPlumb.headerBox, "JP plumbing exposes central Header Box (冷热分水器)");
  const coldRun = jpPlumb.runs.find((r) => r.system === "cold")!;
  const hotRun = jpPlumb.runs.find((r) => r.system === "hot")!;
  assert.ok(coldRun && hotRun, "JP generates both cold & hot star header runs");

  for (const run of [coldRun, hotRun]) {
    assert.equal(run.topology, "jp_header_star", `${run.id}: uses jp_header_star topology`);
    assert.equal(run.tees, 0, `${run.id}: ZERO mid-wall tee joints in さや管ヘッダー工法`);
    assert.ok(run.headerBranches && run.headerBranches.length >= 2, `${run.id}: dedicated branch per fixture (${run.headerBranches?.length})`);
    assert.equal(run.headerBranches.length, run.fixtures.length - run.unreached.length, `${run.id}: 1-to-1 branch per reached fixture`);

    // Every single branch must originate directly at the Header Box
    for (const br of run.headerBranches) {
      assert.ok(br.segments.length >= 1 && br.lengthM > 0, `${run.id} -> ${br.fixtureId}: positive run`);
      const start = br.segments[0].a;
      const distFromHeader = Math.hypot(start.x - jpPlumb.headerBox!.at.x, start.z - jpPlumb.headerBox!.at.z);
      assert.ok(distFromHeader < 0.05, `${run.id} -> ${br.fixtureId}: starts directly at Header Box (${distFromHeader.toFixed(3)}m)`);
    }
  }
  assert.ok(jpPlumb.issues.some((i) => i.code === "jp_header_star"));
});

test("4. HK (WR1 / WSD GA 2.0), MO (CEM / DSSCU Admin Reg 8/2025) & all 5 regions wire cleanly into rules.ts without duplicates", () => {
  const placements = furnishSample();
  for (const region of PRIMARY_MEP_REGIONS) {
    const issues = checkRules({ placements, market: region, floorplanId: hdb.id });
    const keys = issues.map((i) => `${i.itemId}|${i.message.en}`);
    assert.equal(new Set(keys).size, keys.length, `${region}: checkRules has zero duplicate issues`);
    for (const iss of issues) {
      for (const lang of LANGS) assert.ok(iss.message[lang].length > 0, `${region} ${iss.itemId} has ${lang}`);
    }
  }

  const hkRules = checkRules({ placements, market: "HK", floorplanId: hdb.id });
  assert.ok(hkRules.some((i) => /WR1/i.test(i.message.en) && /EMSD/i.test(i.message.en)), "HK rules include EMSD WR1");
  assert.ok(hkRules.some((i) => /WSD GA 2\.0/i.test(i.message.en)), "HK rules include WSD GA 2.0");

  const moRules = checkRules({ placements, market: "MO", floorplanId: hdb.id });
  assert.ok(moRules.some((i) => /CEM/i.test(i.message.en) && /BS 1363/i.test(i.message.en)), "MO rules include CEM BS 1363");
  assert.ok(moRules.some((i) => /DSSCU/i.test(i.message.en) && /8\/2025/.test(i.message.en)), "MO rules include DSSCU Admin Reg 8/2025");

  const sgRules = checkRules({ placements, market: "SG", floorplanId: hdb.id });
  assert.ok(sgRules.some((i) => /HDB.*RC/i.test(i.message.en) && /trunking/i.test(i.message.en)), "SG rules include HDB no RC chasing");
  assert.ok(sgRules.some((i) => /PUB SS 636/i.test(i.message.en) && /600×600|600x600/.test(i.message.en)), "SG rules include PUB 600x600 hatch");

  const jpRules = checkRules({ placements, market: "JP", floorplanId: hdb.id });
  assert.ok(jpRules.some((i) => /さや管ヘッダー工法|Header Plumbing/i.test(i.message.en)), "JP rules include Header Plumbing");
  assert.ok(jpRules.some((i) => /第二種電気工事士/.test(i.message["zh-Hans"])), "JP rules include Class-2 electrician license");
});

test("5. Universal Physics Invariants hold 100% across ALL 5 regions (电上水下, 热上冷下 hotY > coldY, ceiling lighting conduitY > lampY dropping strictly downward)", async () => {
  const placements = furnishSample();

  for (const region of PRIMARY_MEP_REGIONS) {
    const elec = electricalPlan({ fp: hdb, placements, utilityPoints: [], market: region, lookup });
    const plumb = plumbingPlan({ fp: hdb, utilityPoints: [], market: region });
    const H = elec.settings.ceilingH;

    // Invariant A: Ceiling lighting conduits ALWAYS run strictly ABOVE lamp fixtures (conduitY > lampY) and drop downward
    const ceilingLights = elec.points.filter((p) => p.mount === "ceiling" && p.device === "light");
    assert.ok(ceilingLights.length >= 4, `${region}: has ceiling lights`);
    const lightCircuits = elec.circuits.filter((c) => c.cls === "lighting");
    assert.ok(lightCircuits.length >= 1, `${region}: has lighting circuits`);

    const lightHorizYs = lightCircuits.flatMap((c) =>
      c.segments
        .filter((s) => Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) > 0.05 && Math.abs(s.a.y - s.b.y) < 0.01)
        .map((s) => s.a.y),
    );
    assert.ok(lightHorizYs.length > 0, `${region}: has horizontal ceiling lighting conduits`);
    const minLightConduitY = Math.min(...lightHorizYs);
    const maxLampY = Math.max(...ceilingLights.map((p) => p.h));
    assert.ok(
      minLightConduitY > maxLampY + 0.03,
      `${region}: lighting conduitY (${minLightConduitY.toFixed(3)}m) MUST be strictly ABOVE lampY (${maxLampY.toFixed(3)}m)`,
    );

    // Every ceiling light must have a vertical drop segment coming DOWN from above (topY > lamp.h)
    const allLightSegs = lightCircuits.flatMap((c) => c.segments);
    for (const lamp of ceilingLights) {
      const dropSeg = allLightSegs.find((s) => {
        const nearA = Math.hypot(s.a.x - lamp.at.x, s.a.z - lamp.at.z) < 0.02;
        const nearB = Math.hypot(s.b.x - lamp.at.x, s.b.z - lamp.at.z) < 0.02;
        const hiY = Math.max(s.a.y, s.b.y);
        const loY = Math.min(s.a.y, s.b.y);
        return nearA && nearB && hiY > lamp.h + 0.03 && Math.abs(loY - lamp.h) < 0.015;
      });
      assert.ok(dropSeg, `${region}: ceiling light ${lamp.id} at y=${lamp.h}m must have downward drop from conduit above`);
    }

    // Invariant B: Ceiling piping ALWAYS obeys 热上冷下 (hotY > coldY)
    const hotRuns = plumb.runs.filter((r) => r.system === "hot");
    const coldRuns = plumb.runs.filter((r) => r.system === "cold");
    assert.ok(hotRuns.length >= 1 && coldRuns.length >= 1, `${region}: has hot & cold runs`);

    const horizYs = (runs: typeof hotRuns) =>
      runs.flatMap((r) =>
        r.segments
          .filter((s) => Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) > 0.05 && Math.abs(s.a.y - s.b.y) < 0.01 && s.a.y > H - 0.8)
          .map((s) => s.a.y),
      );
    const hotYs = horizYs(hotRuns);
    const coldYs = horizYs(coldRuns);
    assert.ok(hotYs.length > 0 && coldYs.length > 0, `${region}: has overhead hot & cold horizontal pipes`);

    const minHotY = Math.min(...hotYs);
    const maxHotY = Math.max(...hotYs);
    const maxColdY = Math.max(...coldYs);
    assert.ok(
      minHotY > maxColdY + 0.06,
      `${region}: 热上冷下 violated — minHotY (${minHotY.toFixed(3)}m) must be > maxColdY (${maxColdY.toFixed(3)}m)`,
    );

    // Invariant C: Ceiling piping ALWAYS obeys 电上水下 (overhead powerY > maxHotY > maxColdY)
    const overheadPowerYs = elec.circuits.flatMap((c) =>
      c.segments
        .filter((s) => Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) > 0.05 && Math.abs(s.a.y - s.b.y) < 0.01 && s.a.y > H - 0.8)
        .map((s) => s.a.y),
    );
    assert.ok(overheadPowerYs.length > 0, `${region}: has overhead power conduits`);
    const minOverheadPowerY = Math.min(...overheadPowerYs);
    assert.ok(
      minOverheadPowerY > maxHotY + 0.01,
      `${region}: 电上水下 violated — minOverheadPowerY (${minOverheadPowerY.toFixed(3)}m) must be > maxHotY (${maxHotY.toFixed(3)}m)`,
    );
  }

  // Sheet 05 PDF builds cleanly for HK (Ring Final), SG (No RC Chasing), MO (CEM/DSSCU) & JP (Header Star)
  for (const region of ["HK", "MO", "SG", "JP"] as const) {
    const pdfBytes = await exportConstructionPackPdf({
      fp: hdb,
      market: region,
      lang: "zh-Hans",
      placements,
      lookup,
    });
    assert.ok(pdfBytes.byteLength > 10_000, `${region} Sheet 05 PDF valid (${pdfBytes.byteLength} bytes)`);
    assert.equal(Buffer.from(pdfBytes.slice(0, 5)).toString("ascii"), "%PDF-");
  }
});
