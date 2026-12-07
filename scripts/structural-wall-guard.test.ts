// Item #197 Unit Tests:
// 1. All core PRESETS & ESTATE_FLOORPLANS have coexisting interior load-bearing/shelter/counterweight walls + non-load-bearing partitions
// 2. checkWallDemolitionGuard 100% hard-blocks exterior, solid_fill shear, balcony counterweight, and SG HDB shelter walls with regional legal warnings
// 3. VLM stitchVisionFloorplan parses solid_fill/shelter/counterweight clues & snaps to walls; CV planFromRaster distinguishes solid black walls from hollow double-line partitions
// 4. Manual & AI demolish_partition_wall truly merges spaces & logs red demolition takeoff, while ignoring LLM is_load_bearing:false bypass attempts
// 5. PATCH /api/designs/[id] returns HTTP 400 on tampered wallEditFloorplan / renovation demolition of structural walls; moveEditableWall locks structural walls; CN renoQuote flags load-bearing hacking
// Run: npx tsx --test scripts/structural-wall-guard.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { PATCH as designPATCH } from "../src/app/api/designs/[id]/route";
import { runTool } from "../src/lib/agent/tools";
import { ESTATE_FLOORPLANS } from "../src/lib/home/estateLibrary";
import { PRESETS } from "../src/lib/home/presets";
import { planFromRaster } from "../src/lib/home/rasterPlan";
import { parseRenoText, reviewRenoQuote } from "../src/lib/home/renoQuote";
import { evaluateDemolition } from "../src/lib/home/renovation/demolition";
import { runRenovationTool } from "../src/lib/home/renovation/agentTools";
import * as store from "../src/lib/home/store";
import {
  checkWallDemolitionGuard,
  classifyFloorplanWall,
  getEffectiveWallClues,
} from "../src/lib/home/structuralGuard";
import { stitchVisionFloorplan } from "../src/lib/home/visionPlan";
import {
  extractEditableWalls,
  mergeRoomsAcrossWall,
  moveEditableWall,
  toManualImportedFloorplan,
} from "../src/lib/home/wallEdit";
import type { Design, Floorplan } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

test("1. All 7 main PRESETS and 18 flat ESTATE_FLOORPLANS contain both interior structural walls and mergeable partitions", () => {
  for (const fp of PRESETS) {
    const walls = extractEditableWalls(fp, { market: fp.market });
    const interiorBearing = walls.filter((w) => !w.isExterior && w.isLoadBearing);
    const mergeablePartitions = walls.filter((w) => w.canMerge);
    assert.ok(
      interiorBearing.length >= 1,
      `Preset ${fp.id} must have >=1 interior load-bearing/shelter/counterweight wall, got ${interiorBearing.length}`,
    );
    assert.ok(
      mergeablePartitions.length >= 1,
      `Preset ${fp.id} must have >=1 non-load-bearing mergeable partition wall, got ${mergeablePartitions.length}`,
    );
  }

  // Verify flat estate specs (non-villa)
  const flatEstates = ESTATE_FLOORPLANS.filter((e) => !e.buildingType);
  assert.ok(flatEstates.length >= 18, `Expected >=18 flat estate layouts, got ${flatEstates.length}`);
  for (const entry of flatEstates) {
    const walls = extractEditableWalls(entry.floorplan, { market: entry.market });
    const interiorBearing = walls.filter((w) => !w.isExterior && w.isLoadBearing);
    const mergeablePartitions = walls.filter((w) => w.canMerge);
    assert.ok(interiorBearing.length >= 1, `Estate ${entry.id} must have >=1 interior structural wall`);
    assert.ok(mergeablePartitions.length >= 1, `Estate ${entry.id} must have >=1 non-load-bearing partition`);
  }

  // Legacy saved plan without persisted wallClues auto-backfills from preset template
  const sg4 = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const legacySaved: Floorplan = { ...sg4, wallClues: undefined };
  const effective = getEffectiveWallClues(legacySaved);
  assert.ok(effective.length >= 2, "Legacy saved sg-hdb-4rm must auto-backfill effective wallClues");
});

test("2. checkWallDemolitionGuard hard-blocks exterior, shear, counterweight & HDB shelter walls with regional legal warnings", () => {
  const sg4 = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const cn89 = PRESETS.find((p) => p.id === "cn-89-3br")!;

  const sgWalls = extractEditableWalls(sg4, { market: "SG" });
  const exteriorWall = sgWalls.find((w) => w.isExterior)!;
  const shearWall = sgWalls.find((w) => !w.isExterior && w.structuralKind === "shear")!;
  const shelterWall = sgWalls.find((w) => w.structuralKind === "shelter")!;
  const partitionWall = sgWalls.find((w) => w.canMerge && w.roomIds.includes("living") && w.roomIds.includes("kitchen"))!;

  assert.ok(exteriorWall && shearWall && shelterWall && partitionWall);

  // Exterior wall blocked
  const gExt = checkWallDemolitionGuard(sg4, exteriorWall, { market: "SG" });
  assert.equal(gExt.allowed, false);
  assert.equal(gExt.blocked, true);
  assert.equal(gExt.kind, "exterior");
  assert.match(gExt.legalWarning!["zh-Hans"], /HDB|BCA/);

  // Solid-filled shear wall blocked
  const gShear = checkWallDemolitionGuard(sg4, shearWall, { market: "SG" });
  assert.equal(gShear.allowed, false);
  assert.equal(gShear.blocked, true);
  assert.equal(gShear.kind, "shear");

  // HDB Shelter wall blocked (both via clue AND via explicit electric.shelterRoomId)
  const gShelter = checkWallDemolitionGuard(sg4, shelterWall, { market: "SG" });
  assert.equal(gShelter.allowed, false);
  assert.equal(gShelter.blocked, true);
  assert.equal(gShelter.kind, "shelter");
  assert.match(gShelter.legalWarning!["zh-Hans"], /防空壕|Household Shelter/);

  // Explicit shelterRoomId protects ALL 4 walls of that room even if originally a partition!
  const gDynamicShelter = checkWallDemolitionGuard(sg4, partitionWall, { market: "SG", shelterRoomId: "kitchen" });
  assert.equal(gDynamicShelter.allowed, false);
  assert.equal(gDynamicShelter.kind, "shelter");

  // Non-load-bearing partition allowed
  const gPart = checkWallDemolitionGuard(sg4, partitionWall, { market: "SG" });
  assert.equal(gPart.allowed, true);
  assert.equal(gPart.blocked, false);
  assert.equal(gPart.kind, "partition");

  // CN Balcony counterweight wall blocked with 《住宅室内装饰装修管理办法》 warning
  const cnWalls = extractEditableWalls(cn89, { market: "CN" });
  const cwWall = cnWalls.find((w) => w.structuralKind === "counterweight")!;
  assert.ok(cwWall, "cn-89-3br must include a balcony counterweight wall");
  const gCw = checkWallDemolitionGuard(cn89, cwWall, { market: "CN" });
  assert.equal(gCw.allowed, false);
  assert.equal(gCw.blocked, true);
  assert.equal(gCw.kind, "counterweight");
  assert.match(gCw.legalWarning!["zh-Hans"], /配重墙|住宅室内装饰装修管理办法/);

  // HK & JP legal warnings
  const gHk = checkWallDemolitionGuard(sg4, shearWall, { market: "HK" });
  assert.match(gHk.legalWarning!["zh-Hans"], /屋宇署|建筑物条例/);
  const gJp = checkWallDemolitionGuard(sg4, shearWall, { market: "JP" });
  assert.match(gJp.legalWarning!.ja, /建築基準法|耐力壁/);
});

test("3. VLM stitchVisionFloorplan & CV planFromRaster distinguish solid black shear walls from hollow double-line partitions", () => {
  // 3A. VLM stitcher parses solid_fill + shelter + counterweight clues and snaps them cleanly onto shared walls
  const vlmPlan = stitchVisionFloorplan(
    {
      totalAreaM2: 88,
      areaKind: "net",
      rooms: [
        { kind: "living", zone: "indoor", label: "客厅", bbox: [100, 100, 500, 500] },
        { kind: "kitchen", zone: "indoor", label: "厨房", bbox: [500, 100, 900, 500] },
        { kind: "bedroom", zone: "indoor", label: "主卧", bbox: [100, 500, 500, 900] },
        { kind: "bedroom", zone: "indoor", label: "次卧", bbox: [500, 500, 900, 900] },
      ],
      doors: [
        { x: 500, z: 300, kind: "interior" },
        { x: 300, z: 500, kind: "interior" },
      ],
      wallClues: [
        // Slightly jittered VLM coordinates along the living<->master shear wall (z≈500, x=100..500)
        { a: { x: 105, z: 512 }, b: { x: 495, z: 508 }, reason: "solid_fill" },
        // Explicit shelter wall annotation along master<->bed2 (x≈500, z=500..900)
        { a: { x: 494, z: 505 }, b: { x: 506, z: 895 }, reason: "shelter" },
      ],
    },
    { aspect: 1, fallbackWidthMetres: 10, format: "png" },
  );

  assert.equal(vlmPlan.wallClues.length, 2);
  assert.ok(vlmPlan.wallClues.some((c) => c.reason === "solid_fill"));
  assert.ok(vlmPlan.wallClues.some((c) => c.reason === "shelter"));

  // Check classification on the stitched VLM plan: living<->kitchen remains non-load-bearing, living<->master is shear!
  const vlmWalls = extractEditableWalls(vlmPlan);
  const livingKitchen = vlmWalls.find((w) => w.roomIds.length === 2 && w.canMerge);
  const interiorShear = vlmWalls.find((w) => !w.isExterior && w.structuralKind === "shear");
  const interiorShelter = vlmWalls.find((w) => !w.isExterior && w.structuralKind === "shelter");
  assert.ok(livingKitchen, "VLM plan should keep non-clued interior wall as mergeable partition");
  assert.ok(interiorShear, "VLM solid_fill clue should snap to interior shear wall");
  assert.ok(interiorShelter, "VLM shelter clue should snap to interior shelter wall");

  // 3B. CV rasterPlan: synthetic architectural floorplan with:
  // - Solid thick black outer walls + ONE solid thick black interior shear wall (14px solid black ≈ 0.30m)
  // - ONE CAD hollow double-line interior partition wall (two 2px thin dark lines with 8px pure white hollow cavity!)
  const W = 460;
  const H = 360;
  const pixels = new Uint8Array(W * H).fill(255);
  const fillRect = (x0: number, y0: number, x1: number, y1: number, val = 0) => {
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
        pixels[y * W + x] = val;
      }
    }
  };
  // Outer thick solid black walls (14px thick): plan spans x=40..420 (380px -> ~9.5m -> 0.025m/px; 14px = 0.35m)
  fillRect(40, 40, 420, 53, 0); // top
  fillRect(40, 306, 420, 319, 0); // bottom
  fillRect(40, 40, 53, 319, 0); // left
  fillRect(407, 40, 420, 319, 0); // right
  // Interior SOLID BLACK shear wall (horizontal across middle: y=174..187, 14px solid black!)
  fillRect(40, 174, 420, 187, 0);
  // Interior HOLLOW DOUBLE-LINE partition wall (vertical in upper half: x=224..225 and x=234..235, 8px white cavity!)
  fillRect(224, 53, 225, 174, 0);
  fillRect(234, 53, 235, 174, 0);

  const cvPlan = planFromRaster({ pixels, width: W, height: H }, 9.5, "png");
  assert.ok(cvPlan.rooms.length >= 3, `Expected 3 rooms (top-left, top-right, bottom), got ${cvPlan.rooms.length}`);
  assert.ok(
    cvPlan.wallClues.some((c) => c.reason === "solid_fill"),
    "CV engine must detect solid black thick walls as reason='solid_fill'",
  );

  // The vertical hollow double-line partition between the two upper rooms (around midX ≈ 4.74m)
  // MUST NOT be marked as a solid_fill wallClue!
  const midX = (cvPlan.bounds.minX + cvPlan.bounds.maxX) / 2;
  const midZ = (cvPlan.bounds.minZ + cvPlan.bounds.maxZ) / 2;
  const hollowMisclassified = cvPlan.wallClues.filter(
    (c) =>
      Math.abs(c.a.x - c.b.x) < 0.15 &&
      Math.abs((c.a.x + c.b.x) / 2 - midX) < 0.6 &&
      Math.max(c.a.z, c.b.z) <= midZ + 0.4,
  );
  assert.equal(
    hollowMisclassified.length,
    0,
    "CV hollowDoubleLineMask must prevent hollow double-line partition wall from being misclassified as solid_fill!",
  );

  // Meanwhile the horizontal solid black shear wall in the middle (z ≈ midZ) MUST be emitted as solid_fill!
  const solidHorizontalShearClues = cvPlan.wallClues.filter(
    (c) =>
      c.reason === "solid_fill" &&
      Math.abs(c.a.z - c.b.z) < 0.15 &&
      Math.abs((c.a.z + c.b.z) / 2 - midZ) < 0.6,
  );
  assert.ok(
    solidHorizontalShearClues.length >= 1,
    "Horizontal solid black thick interior shear wall must be detected as reason='solid_fill'",
  );
});

test("4. AI get_floorplan + demolish_partition_wall & plan_wall_demolition merge partitions and block LLM bypass attempts", async () => {
  const design: Design = {
    id: "ai-wall-guard-1",
    createdAt: Date.now(),
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    placements: [],
    messages: [],
    notes: [],
  };
  const ctx = { design, zhihuCalls: 0 };

  // 4A. get_floorplan returns structured walls list with load-bearing metadata
  const fpRes = await runTool("get_floorplan", {}, ctx);
  assert.equal(fpRes.ok, true);
  const fpData = fpRes.data as {
    rooms: Array<{ room_id: string }>;
    walls: Array<{ wall_id: string; room_ids: string[]; is_load_bearing: boolean; kind: string; can_merge: boolean }>;
  };
  assert.ok(Array.isArray(fpData.walls) && fpData.walls.length > 5);
  const shearEntry = fpData.walls.find((w) => w.kind === "shear" && w.is_load_bearing);
  const shelterEntry = fpData.walls.find((w) => w.kind === "shelter" && w.is_load_bearing);
  const kitchenLivingWall = fpData.walls.find(
    (w) => w.can_merge && w.room_ids.includes("living") && w.room_ids.includes("kitchen"),
  );
  assert.ok(shearEntry && shelterEntry && kitchenLivingWall);

  // 4B. LLM tries to bypass guard by passing `is_load_bearing: false` on a shear wall -> MUST BE HARD BLOCKED!
  const bypassShear = await runTool(
    "demolish_partition_wall",
    { wall_id: shearEntry.wall_id, is_load_bearing: false },
    ctx,
  );
  assert.equal(bypassShear.ok, false);
  assert.equal((bypassShear.data as { blocked: boolean }).blocked, true);
  assert.equal((bypassShear.data as { code: string }).code, "LOAD_BEARING_BLOCKED");

  // 4C. LLM tries to demolish HDB shelter wall by room names -> MUST BE HARD BLOCKED!
  const bypassShelter = await runTool(
    "demolish_partition_wall",
    { room_a: "kitchen", room_b: "hall", is_load_bearing: false },
    ctx,
  );
  assert.equal(bypassShelter.ok, false);
  assert.equal((bypassShelter.data as { blocked: boolean }).blocked, true);

  // 4D. LLM tries `plan_wall_demolition` with `is_load_bearing: false` on the shear wall coordinates -> MUST BE HARD BLOCKED!
  const sg4 = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const sgShear = extractEditableWalls(sg4, { market: "SG" }).find((w) => w.id === shearEntry.wall_id)!;
  const bypassPlanTool = runRenovationTool(
    "plan_wall_demolition",
    {
      kind: "demolish",
      label: "Fake Non-Bearing Shear Wall",
      p1: sgShear.a,
      p2: sgShear.b,
      is_load_bearing: false,
    },
    { design },
  );
  assert.equal(bypassPlanTool.ok, false);
  assert.equal((bypassPlanTool.data as { blocked: boolean }).blocked, true);

  // Also verify evaluateDemolition hard-blocks structural walls even when isLoadBearing=false
  const evalSummary = evaluateDemolition(
    [
      {
        id: "w-tampered",
        p1: sgShear.a,
        p2: sgShear.b,
        thicknessMm: 120,
        heightM: 2.6,
        kind: "demolish",
        isLoadBearing: false,
        material: "brick",
      },
    ],
    { fp: sg4, marketCode: "SG" },
  );
  assert.equal(evalSummary.blockedLoadBearingCount, 1);
  assert.equal(evalSummary.validDemolishCount, 0);

  // 4E. Genuine non-load-bearing partition demolition (`living` <-> `kitchen`) SUCCEEDS and really merges rooms!
  const beforeRoomCount = sg4.rooms.length;
  const demoRes = await runTool(
    "demolish_partition_wall",
    { room_a: "living", room_b: "kitchen" },
    ctx,
  );
  assert.equal(demoRes.ok, true, JSON.stringify(demoRes.data));
  assert.equal(design.importedFloorplan?.rooms.length, beforeRoomCount - 1, "Room count must drop by 1 after real merge");
  assert.ok(
    design.renovation?.walls.some((w) => w.kind === "demolish" && !w.isLoadBearing),
    "Demolition takeoff record must be logged in design.renovation.walls",
  );
});

test("5. moveEditableWall locks structural walls, PATCH /api/designs/[id] returns 400 on bypass, and CN renoQuote flags承重墙/配重墙", async () => {
  const sg4 = PRESETS.find((p) => p.id === "sg-hdb-4rm")!;
  const sgWalls = extractEditableWalls(sg4, { market: "SG" });

  // 5A. moveEditableWall blocks exterior, shear, and shelter walls
  const extWall = sgWalls.find((w) => w.isExterior && w.moveAxis)!;
  const shearWall = sgWalls.find((w) => !w.isExterior && w.structuralKind === "shear" && w.moveAxis)!;
  const shelterWall = sgWalls.find((w) => w.structuralKind === "shelter" && w.moveAxis)!;
  const partitionWall = sgWalls.find((w) => w.canMerge && w.roomIds.includes("master") && w.roomIds.includes("bed2"))!;

  for (const lockedWall of [extWall, shearWall, shelterWall]) {
    const res = moveEditableWall(sg4, lockedWall.id, 0.3, { market: "SG" });
    assert.equal(res.ok, false, `${lockedWall.structuralKind} wall must not be movable`);
    assert.equal(res.blocked, true);
  }
  // Non-load-bearing interior partition still moves cleanly!
  const movedPart = moveEditableWall(sg4, partitionWall.id, 0.3, { market: "SG" });
  assert.equal(movedPart.ok, true, movedPart.error);

  // 5B. PATCH /api/designs/[id] rejects structural wall bypass with HTTP 400
  const { user } = createIsolatedJudgeUser();
  const cookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  const { design } = await store.createHome({
    name: "承重墙服务端硬拦截验收屋",
    market: "CN",
    lang: "zh-Hans",
    floorplanId: "cn-89-3br",
    userId: user.id,
  });

  const cn89 = PRESETS.find((p) => p.id === "cn-89-3br")!;
  const cnCwWall = extractEditableWalls(cn89, { market: "CN" }).find((w) => w.structuralKind === "counterweight")!;

  // Attempt 1: PATCH renovation with demolish on balcony counterweight wall (pretending isLoadBearing: false) -> 400!
  const badRenoRes = await designPATCH(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        renovation: {
          walls: [
            {
              id: "hack-cw-1",
              p1: cnCwWall.a,
              p2: cnCwWall.b,
              thicknessMm: 120,
              heightM: 2.6,
              kind: "demolish",
              isLoadBearing: false,
              material: "brick",
            },
          ],
          structural: [],
          floorBorders: [],
          magneticTracks: [],
        },
      }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(badRenoRes.status, 400, "PATCH renovation demolishing counterweight wall must return HTTP 400");
  const badRenoJson = (await badRenoRes.json()) as { blocked?: boolean; code?: string };
  assert.equal(badRenoJson.blocked, true);
  assert.equal(badRenoJson.code, "LOAD_BEARING_BLOCKED");

  // Attempt 2: Craft a forged wallEditFloorplan that strips wallClues & illegally merges living + balcony across counterweight wall -> 400!
  const forgedFp: Floorplan = { ...cn89, id: "forged-cn89", wallClues: [] };
  const tamperedMerge = mergeRoomsAcrossWall(forgedFp, cnCwWall.id);
  assert.equal(tamperedMerge.ok, true);
  const tamperedPayload = toManualImportedFloorplan(tamperedMerge.floorplan!);

  const badWallEditRes = await designPATCH(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ wallEditFloorplan: tamperedPayload }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(badWallEditRes.status, 400, "PATCH wallEditFloorplan bypassing counterweight lock must return HTTP 400");
  const badWallJson = (await badWallEditRes.json()) as { blocked?: boolean; code?: string };
  assert.equal(badWallJson.blocked, true);
  assert.equal(badWallJson.code, "LOAD_BEARING_BLOCKED");

  // 5C. CN Renovation Quote Audit flags 砸承重墙 / 拆阳台配重墙 / 扩承重门洞 with red-card risk
  const badQuoteText = `
    拆改工程：拆除客厅与阳台配重墙及砸承重墙扩大门洞 1项 ¥3800元
    客厅乳胶漆 180㎡ 45元/㎡ = ¥8100元
  `;
  const parsed = parseRenoText(badQuoteText, { market: "CN" });
  const review = reviewRenoQuote({ ...parsed, text: badQuoteText }, null, "CN", "CNY", cn89);
  const riskIssue = review.issues.find((i) => i.code === "cn_load_bearing_demolition");
  assert.ok(riskIssue, "CN renoQuote must detect load-bearing/counterweight demolition");
  assert.equal(riskIssue.level, "risk");
  assert.match(riskIssue.message["zh-Hans"], /住宅室内装饰装修管理办法|红牌/);

  // Double-check classifyFloorplanWall returns correct thickness (220/240mm vs 120mm)
  const clsCw = classifyFloorplanWall(cn89, cnCwWall, { market: "CN" });
  assert.ok(clsCw.thicknessMm >= 220);
  const cnPart = extractEditableWalls(cn89, { market: "CN" }).find((w) => w.canMerge)!;
  const clsPart = classifyFloorplanWall(cn89, cnPart, { market: "CN" });
  assert.equal(clsPart.thicknessMm, 120);
});
