// Item #165 Unit Tests: 3D Pet-Friendly Home Engine (Powered ⚡ / Unpowered dual mode + MEP linkage + 6-point 3D fly-to audit)
// Run: npx tsx --test scripts/pet-friendly-home.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { runTool, selectToolsForTurn } from "../src/lib/agent/tools";
import { findItem } from "../src/lib/home/catalog";
import { buildMepHandoverSheet } from "../src/lib/home/electric/handover";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { validate } from "../src/lib/home/layout";
import { detectMepFurnitureConflicts } from "../src/lib/home/mep/conflicts";
import {
  MIN_LITTER_TO_FEED_DISTANCE_M,
  PET_AUDIT_CHECK_IDS,
  PET_ITEM_IDS,
  applyPetFriendlyLayout,
  auditPetFriendlyHome,
  defaultPetHomeSettings,
  inferHasKids,
  mergePetHomeSettings,
  recommendedLitterBoxCount,
  type PetHomeSettings,
} from "../src/lib/home/petHome";
import { PRESETS } from "../src/lib/home/presets";
import type { Design, Placement } from "../src/lib/home/types";

const fp = PRESETS.find((p) => p.id === "cn-3br-110") ?? PRESETS.find((p) => p.id === "sg-hdb-4rm")!;

test("All 7 pet catalog items exist with exact specs and strict powered vs unpowered electric flags", () => {
  for (const id of PET_ITEM_IDS) {
    const it = findItem(id);
    assert.ok(it, `Missing catalog item ${id}`);
    assert.ok(it.name.en && it.name["zh-Hans"] && it.name["zh-Hant"] && it.name.ja, `${id} missing 4-lang names`);
    assert.ok(it.priceCny > 0 && it.cbm > 0, `${id} missing pricing/cbm`);
  }
  assert.ok(findItem("PET-LITTER-AUTO")?.electric, "PET-LITTER-AUTO must be electric");
  assert.ok(findItem("PET-WATER-AUTO")?.electric, "PET-WATER-AUTO must be electric");
  assert.ok(findItem("PET-FEEDER-AUTO")?.electric, "PET-FEEDER-AUTO must be electric");
  assert.equal(findItem("PET-LITTER-BASIC")?.electric, undefined, "PET-LITTER-BASIC must be unpowered");
  assert.equal(findItem("PET-BOWL-BASIC")?.electric, undefined, "PET-BOWL-BASIC must be unpowered");
  assert.equal(findItem("PET-CAT-TREE")?.electric, undefined, "PET-CAT-TREE must be unpowered");
  assert.equal(findItem("PET-BED-COZY")?.electric, undefined, "PET-BED-COZY must be unpowered");
});

test("Powered smart mode auto-places zero-collision 3D items >=1.5m apart and generates MEP pet outlets + handover rows", () => {
  const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
  const kidsRoomId = bedrooms[1]?.id ?? bedrooms[0]?.id ?? fp.rooms[0].id;
  const settings: PetHomeSettings = {
    enabled: true,
    petType: "cat",
    petCount: 2,
    hasKids: true,
    litterBox: { enabled: true, powered: true, location: "balcony" },
    waterFountain: { enabled: true, powered: true },
    autoFeeder: { enabled: true, powered: true },
    catTreeOrWallRun: true,
    petDryerOrPurifier: true,
    pawWashStation: false,
  };

  assert.equal(recommendedLitterBoxCount(settings), 3, "2 cats -> N+1 = 3 litter boxes");

  const laid = applyPetFriendlyLayout({
    fp,
    placements: [],
    settings,
    kidsRoom: { enabled: true, roomId: kidsRoomId, stage: "preschool", styleOverride: "inherit", kidsTheme: "sage_cream" },
  });

  assert.equal(laid.ok, true);
  assert.ok(laid.placed.some((p) => p.itemId === "PET-LITTER-AUTO"), "Should place auto litter box");
  assert.ok(laid.placed.some((p) => p.itemId === "PET-WATER-AUTO"), "Should place auto water fountain");
  assert.ok(laid.placed.some((p) => p.itemId === "PET-FEEDER-AUTO"), "Should place auto feeder");
  assert.ok(laid.placed.some((p) => p.itemId === "PET-CAT-TREE"), "Should place cat tree");

  // Litter box strictly avoids kids room & all bedrooms
  const litter = laid.placed.find((p) => p.itemId === "PET-LITTER-AUTO")!;
  const litterRoom = fp.rooms.find((r) => r.id === litter.roomId)!;
  assert.notEqual(litter.roomId, kidsRoomId, "Litter box must not be placed in kids room");
  assert.notEqual(litterRoom.kind, "bedroom", "Litter box must not be placed in a bedroom");

  // Strict >= 1.5m separation
  assert.ok(
    laid.litterToFeedDistanceM !== null && laid.litterToFeedDistanceM >= MIN_LITTER_TO_FEED_DISTANCE_M,
    `Expected >= 1.5m separation, got ${laid.litterToFeedDistanceM}`,
  );

  // Zero-collision validation for every placed pet item
  for (const p of laid.placed) {
    const others = laid.placements.filter((x) => x.uid !== p.uid);
    const chk = validate(fp, others, p);
    assert.equal(chk.ok, true, `Placement ${p.itemId} failed validate(): ${!chk.ok ? chk.reason : ""}`);
  }

  // MEP electrical engine generates dedicated pet sockets
  const elec = electricalPlan({
    fp,
    placements: laid.placements,
    market: "CN",
    lookup: findItem,
    petHome: settings,
  });

  const litterSockets = elec.points.filter((pt) => pt.device === "pet_litter_socket");
  const feedSockets = elec.points.filter((pt) => pt.device === "pet_feed_socket");
  const dryerSockets = elec.points.filter((pt) => pt.device === "pet_dryer_socket");
  assert.equal(litterSockets.length, 1, "Expected 1 auto litter box splash socket");
  assert.equal(Math.round(litterSockets[0].h * 1000), 350, "Auto litter socket must be at 350mm");
  assert.ok(feedSockets.length >= 1, "Expected >=1 water/feeder anti-chew socket");
  assert.equal(Math.round(feedSockets[0].h * 1000), 300, "Pet feed/water socket must be at 300mm");
  assert.equal(dryerSockets.length, 1, "Expected 1 pet dryer/purifier socket when petDryerOrPurifier=true");

  // Handover sheet includes pet outlet rows with heights & anti-chew notes
  const handover = buildMepHandoverSheet({ fp, electrical: elec, lang: "zh-Hans" });
  const petHandoverRows = handover.rows.filter((r) => r.label.includes("猫砂盆") || r.label.includes("饮水") || r.label.includes("烘干"));
  assert.ok(petHandoverRows.length >= 3, `Expected >=3 pet rows in handover sheet, got ${petHandoverRows.length}`);
  assert.ok(petHandoverRows.some((r) => r.heightMm === 350 && r.constructionNote.includes("防咬")));

  // Zero false self-blocking conflicts on pet outlets
  const conflicts = detectMepFurnitureConflicts(fp, laid.placements, null, elec);
  const petConflicts = conflicts.filter((c) => c.device.startsWith("pet_"));
  assert.equal(petConflicts.length, 0, "Pet outlets must not be falsely flagged as blocked by their own pet appliances");
});

test("Switching to unpowered mode swaps to manual items and removes ALL pet sockets (zero redundant outlets)", () => {
  const unpowered: PetHomeSettings = {
    enabled: true,
    petType: "cat",
    petCount: 1,
    hasKids: false,
    litterBox: { enabled: true, powered: false, location: "balcony" },
    waterFountain: { enabled: true, powered: false },
    autoFeeder: { enabled: true, powered: false },
    catTreeOrWallRun: true,
    petDryerOrPurifier: false,
    pawWashStation: false,
  };

  const laid = applyPetFriendlyLayout({ fp, placements: [], settings: unpowered });
  assert.equal(laid.ok, true);
  assert.ok(laid.placed.some((p) => p.itemId === "PET-LITTER-BASIC"), "Should place unpowered classic litter box");
  assert.ok(laid.placed.some((p) => p.itemId === "PET-BOWL-BASIC"), "Should place unpowered elevated ceramic bowls");
  assert.ok(!laid.placed.some((p) => p.itemId === "PET-LITTER-AUTO"), "Must not place powered litter box");
  assert.ok(!laid.placed.some((p) => p.itemId === "PET-WATER-AUTO"), "Must not place powered fountain");
  assert.ok(!laid.placed.some((p) => p.itemId === "PET-FEEDER-AUTO"), "Must not place powered feeder");

  const elec = electricalPlan({
    fp,
    placements: laid.placements,
    market: "CN",
    lookup: findItem,
    petHome: unpowered,
  });
  const petSockets = elec.points.filter((pt) => pt.device.startsWith("pet_"));
  assert.equal(petSockets.length, 0, "Unpowered mode must generate ZERO pet sockets");

  const audit = auditPetFriendlyHome({ fp, placements: laid.placements, settings: unpowered, electrical: elec });
  assert.equal(audit.checks.length, 6);
  const powerChk = audit.checks.find((c) => c.id === "power_cord_safety")!;
  assert.equal(powerChk.status, "pass");
  assert.match(powerChk.summary["zh-Hans"], /无需额外留电|零咬线触电风险/);
});

test("Mixed mode (powered water fountain + unpowered litter box) generates only feed socket and zero litter socket", () => {
  const mixed: PetHomeSettings = {
    enabled: true,
    petType: "cat",
    petCount: 1,
    hasKids: false,
    litterBox: { enabled: true, powered: false, location: "balcony" },
    waterFountain: { enabled: true, powered: true },
    autoFeeder: { enabled: true, powered: false },
    catTreeOrWallRun: false,
    petDryerOrPurifier: false,
    pawWashStation: false,
  };
  const laid = applyPetFriendlyLayout({ fp, placements: [], settings: mixed });
  const elec = electricalPlan({ fp, placements: laid.placements, market: "CN", lookup: findItem, petHome: mixed });
  assert.equal(elec.points.filter((pt) => pt.device === "pet_litter_socket").length, 0);
  assert.equal(elec.points.filter((pt) => pt.device === "pet_feed_socket").length, 1);
  assert.equal(elec.points.filter((pt) => pt.device === "pet_dryer_socket").length, 0);
});

test("Litter-to-feed distance < 1.5m triggers risk alert; >= 1.5m passes cleanly", () => {
  const living = fp.rooms.find((r) => r.kind === "living")!;
  const xs = living.polygon.map((p) => p.x);
  const zs = living.polygon.map((p) => p.z);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;

  const closePlacements: Placement[] = [
    { uid: "p-lit", itemId: "PET-LITTER-AUTO", roomId: living.id, x: cx, z: cz, rot: 0 },
    { uid: "p-wat", itemId: "PET-WATER-AUTO", roomId: living.id, x: cx + 0.6, z: cz, rot: 0 },
  ];
  const settings = defaultPetHomeSettings({ fp });
  settings.enabled = true;

  const badReport = auditPetFriendlyHome({ fp, placements: closePlacements, settings });
  const sepBad = badReport.checks.find((c) => c.id === "zone_separation")!;
  assert.equal(sepBad.status, "risk", "0.6m spacing must trigger risk");
  assert.equal(sepBad.canAutoFix, true);
  assert.ok(badReport.litterToFeedDistanceM !== null && badReport.litterToFeedDistanceM < 1.5);

  const fixed = applyPetFriendlyLayout({ fp, placements: closePlacements, settings });
  const goodReport = auditPetFriendlyHome({ fp, placements: fixed.placements, settings });
  const sepGood = goodReport.checks.find((c) => c.id === "zone_separation")!;
  assert.equal(sepGood.status, "pass", "Auto-laid spacing must pass >= 1.5m");
  assert.ok(goodReport.litterToFeedDistanceM !== null && goodReport.litterToFeedDistanceM >= 1.5);
});

test("Kid+Pet coexistence check alerts when litter box is in kids room and all 6 checks return valid 3D focus coords", () => {
  assert.equal(inferHasKids({ household: { members: [{ id: "m1", age: "infant" }] } }), true);
  assert.equal(inferHasKids({ household: { members: [{ id: "m1", age: "adult" }] } }), false);

  const kidsRoomObj = fp.rooms.find((r) => r.kind === "bedroom")!;
  const xs = kidsRoomObj.polygon.map((p) => p.x);
  const zs = kidsRoomObj.polygon.map((p) => p.z);
  const kx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const kz = (Math.min(...zs) + Math.max(...zs)) / 2;

  const badPlacements: Placement[] = [
    { uid: "p-lit-bad", itemId: "PET-LITTER-BASIC", roomId: kidsRoomObj.id, x: kx, z: kz, rot: 0 },
  ];
  const settings = mergePetHomeSettings(undefined, { enabled: true, hasKids: true, petType: "cat", petCount: 2 }, { fp });
  const report = auditPetFriendlyHome({
    fp,
    placements: badPlacements,
    settings,
    kidsRoom: { enabled: true, roomId: kidsRoomObj.id, stage: "preschool", styleOverride: "inherit", kidsTheme: "sage_cream" },
  });

  assert.deepEqual(
    report.checks.map((c) => c.id),
    [...PET_AUDIT_CHECK_IDS],
    "Audit must always emit all 6 ordered checks",
  );
  for (const c of report.checks) {
    assert.ok(Number.isFinite(c.focus3D.x) && Number.isFinite(c.focus3D.y) && Number.isFinite(c.focus3D.z), `Invalid focus3D for ${c.id}`);
    assert.ok(c.focus3D.distance > 0 && c.focus3D.radius > 0, `Invalid camera distance/radius for ${c.id}`);
  }
  const kidCheck = report.checks.find((c) => c.id === "kid_pet_coexistence")!;
  assert.equal(kidCheck.status, "risk", "Litter box inside kids room must trigger coexistence risk");
  assert.equal(kidCheck.canAutoFix, true);
});

test("AI tools configure_pet_friendly_home & audit_pet_friendly_home toggle powered vs unpowered MEP outlets cleanly", async () => {
  const selected = selectToolsForTurn("我家有两只猫，要用自动猫砂盆和自动饮水机，帮我规划好位置和水电插座");
  const names = selected.map((t) => t.function.name);
  assert.ok(names.includes("configure_pet_friendly_home"), "Pet query must expose configure_pet_friendly_home");
  assert.ok(names.includes("audit_pet_friendly_home"), "Pet query must expose audit_pet_friendly_home");

  const design: Design = {
    id: "test-pet-ai",
    createdAt: Date.now(),
    market: "CN",
    lang: "zh-Hans",
    floorplanId: fp.id,
    placements: [],
    messages: [],
    notes: [],
  };

  // 1. Powered smart setup via AI tool
  const res1 = await runTool(
    "configure_pet_friendly_home",
    {
      pet_type: "cat",
      pet_count: 2,
      has_kids: true,
      litter_enabled: true,
      litter_powered: true,
      water_enabled: true,
      water_powered: true,
      feeder_enabled: true,
      feeder_powered: true,
      cat_tree: true,
    },
    { design, zhihuCalls: 0 },
  );
  assert.equal(res1.ok, true);
  const data1 = res1.data as { pet_mep_outlets: unknown[]; litter_to_feed_distance_m: number };
  assert.ok(data1.pet_mep_outlets.length >= 2, "Powered AI config must generate >=2 pet MEP outlets");
  assert.ok(data1.litter_to_feed_distance_m >= 1.5);

  // 2. Switch to unpowered via AI tool -> redundant outlets removed!
  const res2 = await runTool(
    "configure_pet_friendly_home",
    {
      litter_powered: false,
      water_powered: false,
      feeder_powered: false,
      pet_dryer_or_purifier: false,
    },
    { design, zhihuCalls: 0 },
  );
  assert.equal(res2.ok, true);
  const data2 = res2.data as { pet_mep_outlets: unknown[] };
  assert.equal(data2.pet_mep_outlets.length, 0, "Switching to unpowered via AI tool must eliminate all pet MEP outlets");

  // 3. Audit AI tool returns 6 checks
  const res3 = await runTool("audit_pet_friendly_home", {}, { design, zhihuCalls: 0 });
  assert.equal(res3.ok, true);
  const data3 = res3.data as { checks: unknown[]; powered_pet_socket_count: number };
  assert.equal(data3.checks.length, 6);
  assert.equal(data3.powered_pet_socket_count, 0);
});
