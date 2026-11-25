// Automated 2D OBB & 3D AABB Clipping Regression Suite
// Verifies ZERO furniture-vs-furniture, cabinet-vs-furniture, cabinet-vs-cabinet, and floating-console clipping
// across all seeded factory demos, showcase homes, starter styles, presets, estate floorplans, style themes,
// Demo Mode enrichment, and interactive cabinet/furniture mutations.
// Run: npx tsx --test scripts/clipping-regression.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { runTool } from "../src/lib/agent/tools";
import { placeCabinetOnBestWall, suggestCabinetsForFloorplan } from "../src/lib/home/cabinet/presets";
import { runCabinetTool } from "../src/lib/home/cabinet/agentTools";
import type { CabinetSettings, CabinetSpec } from "../src/lib/home/cabinet/types";
import { findItem } from "../src/lib/home/catalog";
import { computeFeatureWall } from "../src/lib/home/ceilingWall/featureWall";
import { enrichDesignForDemo } from "../src/lib/home/demoScript";
import { ESTATE_FLOORPLANS } from "../src/lib/home/estateLibrary";
import { applyFixToPlacements } from "../src/lib/home/fixes";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { autoPlace, validate } from "../src/lib/home/layout";
import { PRESETS } from "../src/lib/home/presets";
import { analyzeFloorplanUsage, makeOrientedBox, obbAabb, obbOverlaps, type OrientedBox } from "../src/lib/home/spatial";
import { STARTER_STYLES, starterOps, type Occupants } from "../src/lib/home/starter";
import * as store from "../src/lib/home/store";
import { applyStyleTheme } from "../src/lib/home/themes/apply";
import { optimizeForBudget } from "../src/lib/home/themes/budgetSandbox";
import { STYLE_THEME_IDS } from "../src/lib/home/themes/types";
import type { Design, Floorplan, Placement } from "../src/lib/home/types";
import { makeVariant } from "../src/lib/home/variants";

process.env.KANSHAN_DB = ":memory:";

type Box3D = {
  id: string;
  label: string;
  kind: "furniture" | "cabinet" | "console";
  roomId: string;
  obb: OrientedBox;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
};

function boxes3DClip(a: Box3D, b: Box3D, eps = 0.01): boolean {
  // Check vertical (Y) interval overlap first
  if (a.maxY <= b.minY + eps || b.maxY <= a.minY + eps) return false;
  // Fast 2D AABB rejection
  if (a.maxX <= b.minX + eps || b.maxX <= a.minX + eps) return false;
  if (a.maxZ <= b.minZ + eps || b.maxZ <= a.minZ + eps) return false;
  // Exact 2D OBB Separating Axis Theorem check
  return obbOverlaps(a.obb, b.obb, eps);
}

function collectSceneBoxes3D(fp: Floorplan, design: Design): Box3D[] {
  const boxes: Box3D[] = [];

  for (const p of design.placements) {
    const it = findItem(p.itemId);
    if (!it || it.shape === "rug") continue;
    const obb = makeOrientedBox(p.x, p.z, it.w, it.d, p.rot);
    const aabb = obbAabb(obb);
    boxes.push({
      id: `furn:${p.uid}`,
      label: `${p.itemId}(${p.roomId})`,
      kind: "furniture",
      roomId: p.roomId,
      obb,
      minX: aabb.minX,
      maxX: aabb.maxX,
      minY: 0,
      maxY: it.h,
      minZ: aabb.minZ,
      maxZ: aabb.maxZ,
    });
  }

  for (const cab of design.cabinets?.items ?? []) {
    if (!cab.worldPos) continue;
    const w = cab.widthMm / 1000;
    const d = cab.depthMm / 1000;
    const h = cab.heightMm / 1000;
    const elev = cab.worldPos.elevationM ?? (cab.kind === "kitchen_wall" ? 1.48 : 0);
    const obb = makeOrientedBox(cab.worldPos.x, cab.worldPos.z, w, d, cab.worldPos.rot);
    const aabb = obbAabb(obb);
    boxes.push({
      id: `cab:${cab.id}`,
      label: `${cab.kind}:${cab.id}(${cab.roomId ?? "?"})`,
      kind: "cabinet",
      roomId: cab.roomId ?? "",
      obb,
      minX: aabb.minX,
      maxX: aabb.maxX,
      minY: elev,
      maxY: elev + h,
      minZ: aabb.minZ,
      maxZ: aabb.maxZ,
    });
  }

  for (const fwCfg of design.ceilingWall?.featureWalls ?? []) {
    const fw = computeFeatureWall({
      fp,
      config: fwCfg,
      usableHeightM: design.ceilingWall?.ceilingHeightM ?? 2.6,
      placements: design.placements,
      lookup: findItem,
    });
    if (!fw?.floatingConsole) continue;
    const fc = fw.floatingConsole;
    const midS = (fc.s0 + fc.s1) / 2;
    const depthOff = 0.064 + 0.012 + fc.depthM / 2;
    const cx = fw.wallA.x + fw.wallU.x * midS + fw.inward.x * depthOff;
    const cz = fw.wallA.z + fw.wallU.z * midS + fw.inward.z * depthOff;
    const rot = Math.round((((Math.atan2(fw.inward.x, fw.inward.z) * 180) / Math.PI) % 360 + 360) % 360);
    const obb = makeOrientedBox(cx, cz, fc.widthM, fc.depthM, rot);
    const aabb = obbAabb(obb);
    boxes.push({
      id: `fw:${fwCfg.id}`,
      label: `floatingConsole:${fwCfg.id}(${fwCfg.roomId})`,
      kind: "console",
      roomId: fwCfg.roomId,
      obb,
      minX: aabb.minX,
      maxX: aabb.maxX,
      minY: fc.elevationM,
      maxY: fc.elevationM + fc.heightM,
      minZ: aabb.minZ,
      maxZ: aabb.maxZ,
    });
  }

  return boxes;
}

function assertZero3DClipping(fp: Floorplan, design: Design, contextLabel: string) {
  const boxes = collectSceneBoxes3D(fp, design);
  const collisions: string[] = [];

  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.roomId && b.roomId && a.roomId !== b.roomId) continue;
      if (boxes3DClip(a, b, 0.01)) {
        collisions.push(`${a.label} <-> ${b.label}`);
      }
    }
  }

  assert.equal(
    collisions.length,
    0,
    `${contextLabel}: found ${collisions.length} 3D clipping collision(s): ${collisions.join("; ")}`,
  );

  // Also cross-check against the spatial usage-field kernel
  const usage = analyzeFloorplanUsage(fp, design.placements, {
    cabinets: design.cabinets,
    household: design.household,
  });
  assert.equal(
    usage.obstacleOverlaps.length,
    0,
    `${contextLabel}: spatial usageField reported overlaps: ${usage.obstacleOverlaps.map((o) => o.message.en).join("; ")}`,
  );
}

type PlaceOp = { item: string; near?: "sofa" | "bed" | "table" | "desk"; facing?: "sofa" };

async function buildRoomSpecDesign(
  floorplanId: string,
  roomsSpec: Record<string, PlaceOp[]>,
  opts: { market?: string; household?: Design["household"] } = {},
): Promise<{ fp: Floorplan; design: Design }> {
  const { design } = await store.createHome({
    name: `test-${floorplanId}`,
    market: opts.market ?? "SG",
    lang: "zh-Hans",
    floorplanId,
    household: opts.household,
  });
  const fp = loadFloorplan(design.floorplanId);
  const ctx = { design: structuredClone(design), zhihuCalls: 2 };
  const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
  const roomFor: Record<string, string | undefined> = {
    living: fp.rooms.find((r) => r.kind === "living")?.id,
    bedroom: bedrooms[0]?.id,
    bedroom2: bedrooms[1]?.id ?? bedrooms[0]?.id,
  };
  for (const [key, ops] of Object.entries(roomsSpec)) {
    const room = roomFor[key];
    if (!room) continue;
    const anchors: Partial<Record<"sofa" | "bed" | "table" | "desk", string>> = {};
    for (const op of ops) {
      const args: Record<string, unknown> = { item_id: op.item, room_id: room };
      if (op.near && anchors[op.near]) args.near_uid = anchors[op.near];
      if (op.facing && anchors[op.facing]) args.facing_uid = anchors[op.facing];
      const r = await runTool("place_item", args, ctx);
      assert.equal(r.ok, true, `Failed to place ${op.item} in ${room} (${floorplanId}): ${r.summary}`);
      const uid = (r.data as { uid?: string }).uid;
      if (uid) {
        if (op.item.startsWith("SOF-")) anchors.sofa ??= uid;
        if (op.item.startsWith("BED-")) anchors.bed ??= uid;
        if (op.item.startsWith("TBL-DIN-")) anchors.table ??= uid;
        if (op.item.startsWith("DSK-")) anchors.desk ??= uid;
      }
    }
  }
  return { fp, design: ctx.design };
}

test("Factory demo [三代同堂 · 登加四房] has zero 3D clipping, TV wall faces sofa, and dining zone is cleanly separated", async () => {
  const { fp, design } = await buildRoomSpecDesign(
    "sg-hdb-4rm",
    {
      living: [
        { item: "SOF-HI-3" },
        { item: "TBL-COF-OAK", near: "sofa" },
        { item: "CHR-ARM-HI", near: "sofa" },
        { item: "TBL-DIN-4" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
        { item: "CHR-DIN-WD", near: "table" },
      ],
      bedroom: [{ item: "BED-Q-HI" }, { item: "NS-OAK", near: "bed" }, { item: "WDR-2D-OAK" }],
      bedroom2: [{ item: "BED-S-90" }, { item: "DSK-KID" }],
    },
    {
      market: "SG",
      household: {
        members: [
          { id: "m1", age: "senior" },
          { id: "m2", age: "senior", mobility: "walker" },
          { id: "m3", age: "adult" },
          { id: "m4", age: "adult" },
          { id: "m5", age: "child" },
        ],
        cats: 1,
      },
    },
  );

  // Raw design & Demo Mode enriched design (adds custom cabinets + ceiling/feature walls)
  assertZero3DClipping(fp, design, "三代同堂 raw");
  const enriched = enrichDesignForDemo(fp, design);
  assertZero3DClipping(fp, enriched, "三代同堂 demo-enriched");

  // Door-swing conflicts must also be 0
  const usage = analyzeFloorplanUsage(fp, enriched.placements, {
    cabinets: enriched.cabinets,
    household: enriched.household,
  });
  assert.equal(
    usage.doorSwingConflicts.length,
    0,
    `Expected 0 door-swing conflicts, got: ${usage.doorSwingConflicts.map((d) => d.message.en).join("; ")}`,
  );

  // Architectural check 1: TV wall cabinet MUST face the sofa (opposite wall), NEVER overlap sofa wall
  const sofa = enriched.placements.find((p) => p.itemId === "SOF-HI-3")!;
  const tvWall = enriched.cabinets?.items.find((c) => c.kind === "tv_wall")!;
  assert.ok(tvWall?.worldPos, "living room has a positioned custom TV wall");
  const sofaRad = (sofa.rot * Math.PI) / 180;
  const tvRad = (tvWall.worldPos.rot * Math.PI) / 180;
  const facingDot = Math.sin(sofaRad) * Math.sin(tvRad) + Math.cos(sofaRad) * Math.cos(tvRad);
  assert.ok(facingDot < -0.5, `TV wall (rot=${tvWall.worldPos.rot}) must face sofa (rot=${sofa.rot}), dot=${facingDot}`);

  // Architectural check 2: Coffee table and dining table cleanly separated (>= 1.5m center-to-center)
  const cof = enriched.placements.find((p) => p.itemId === "TBL-COF-OAK")!;
  const din = enriched.placements.find((p) => p.itemId === "TBL-DIN-4")!;
  const tableDist = Math.hypot(din.x - cof.x, din.z - cof.z);
  assert.ok(tableDist >= 2.0, `Coffee table and dining table must be cleanly separated, got ${tableDist.toFixed(2)}m`);

  // Architectural check 3: All 4 dining chairs are clustered around the dining table
  const chairs = enriched.placements.filter((p) => p.itemId === "CHR-DIN-WD");
  assert.equal(chairs.length, 4);
  for (const ch of chairs) {
    const d = Math.hypot(ch.x - din.x, ch.z - din.z);
    assert.ok(d <= 1.2, `Dining chair at (${ch.x},${ch.z}) should sit beside dining table (${din.x},${din.z}), dist=${d.toFixed(2)}m`);
  }

  // Architectural check 4: All 5 style themes applied with ensureCabinets:true have zero 3D clipping
  for (const themeId of STYLE_THEME_IDS) {
    const res = applyStyleTheme(design, themeId, { ensureCabinets: true, includeComparison: false, fp });
    assertZero3DClipping(fp, res.design, `三代同堂 theme=${themeId}`);
    const resEnriched = applyStyleTheme(enriched, themeId, { ensureCabinets: true, includeComparison: false, fp });
    assertZero3DClipping(fp, resEnriched.design, `三代同堂 enriched theme=${themeId}`);
  }
});

test("All remaining factory demo & showcase homes have zero 3D clipping (raw, demo-enriched, and all 5 style themes)", async () => {
  const cases: { label: string; floorplanId: string; market: string; rooms: Record<string, PlaceOp[]> }[] = [
    {
      label: "年轻夫妇 · 登加四房",
      floorplanId: "sg-hdb-4rm",
      market: "SG",
      rooms: {
        living: [
          { item: "SOF-JP-3" },
          { item: "TBL-COF-OAK", near: "sofa" },
          { item: "CAB-TV-OAK", facing: "sofa" },
          { item: "LMP-FLR-PAPER", near: "sofa" },
        ],
        bedroom: [{ item: "BED-Q-OAK" }, { item: "NS-OAK", near: "bed" }, { item: "NS-OAK", near: "bed" }, { item: "WDR-2D-OAK" }],
      },
    },
    {
      label: "现代风 · 登加五房",
      floorplanId: "sg-hdb-5rm",
      market: "SG",
      rooms: {
        living: [
          { item: "SOF-MD-L" },
          { item: "TBL-COF-STN", near: "sofa" },
          { item: "CAB-TV-WHT", facing: "sofa" },
        ],
        bedroom: [{ item: "BED-K-UPH" }, { item: "NS-WHT", near: "bed" }, { item: "NS-WHT", near: "bed" }, { item: "WDR-SL-WHT" }],
      },
    },
    {
      label: "有娃家庭 · 美国",
      floorplanId: "sg-condo-2br",
      market: "US",
      rooms: {
        living: [
          { item: "SOF-JP-3" },
          { item: "TBL-DIN-4" },
          { item: "CHR-DIN-WD", near: "table" },
          { item: "CHR-DIN-WD", near: "table" },
        ],
        bedroom: [{ item: "BED-Q-OAK" }, { item: "WDR-2D-OAK" }, { item: "CRIB-WD" }],
      },
    },
    {
      label: "赶入住 · 澳洲",
      floorplanId: "sg-condo-2br",
      market: "AU",
      rooms: {
        living: [{ item: "SOF-JP-3" }, { item: "TBL-COF-OAK", near: "sofa" }],
        bedroom: [{ item: "BED-Q-OAK" }, { item: "NS-OAK", near: "bed" }, { item: "NS-OAK", near: "bed" }],
      },
    },
    {
      label: "示范屋 1 · 日系原木",
      floorplanId: "sg-hdb-4rm",
      market: "SG",
      rooms: {
        living: [
          { item: "SOF-JP-3" },
          { item: "RUG-WOOL-2x3", near: "sofa" },
          { item: "TBL-COF-WAL", near: "sofa" },
          { item: "CAB-TV-OAK", facing: "sofa" },
          { item: "LMP-FLR-PAPER", near: "sofa" },
          { item: "CHR-ARM-MC", near: "sofa" },
          { item: "TBL-DIN-4" },
          { item: "CHR-DIN-WD", near: "table" },
          { item: "CHR-DIN-WD", near: "table" },
          { item: "CHR-DIN-WD", near: "table" },
          { item: "CHR-DIN-WD", near: "table" },
          { item: "SHF-OAK-5" },
        ],
        bedroom: [{ item: "BED-Q-OAK" }, { item: "NS-OAK", near: "bed" }, { item: "NS-OAK", near: "bed" }, { item: "WDR-2D-OAK" }],
        bedroom2: [{ item: "DSK-OAK-12" }, { item: "CHR-OFF", near: "desk" }],
      },
    },
    {
      label: "示范屋 2 · 现代简约",
      floorplanId: "sg-hdb-4rm",
      market: "SG",
      rooms: {
        living: [
          { item: "SOF-MD-L" },
          { item: "RUG-WOOL-2x3", near: "sofa" },
          { item: "TBL-COF-STN", near: "sofa" },
          { item: "CAB-TV-WAL", facing: "sofa" },
          { item: "TBL-DIN-WAL" },
          { item: "CHR-DIN-MD", near: "table" },
          { item: "CHR-DIN-MD", near: "table" },
          { item: "CHR-DIN-MD", near: "table" },
          { item: "CHR-DIN-MD", near: "table" },
        ],
        bedroom: [{ item: "BED-K-UPH" }, { item: "NS-WHT", near: "bed" }, { item: "NS-WHT", near: "bed" }, { item: "WDR-SL-WHT" }],
        bedroom2: [{ item: "BED-S-90" }, { item: "DSK-LIFT" }, { item: "CHR-OFF", near: "desk" }],
      },
    },
  ];

  for (const c of cases) {
    const { fp, design } = await buildRoomSpecDesign(c.floorplanId, c.rooms, { market: c.market });
    assertZero3DClipping(fp, design, `${c.label} raw`);
    const enriched = enrichDesignForDemo(fp, design);
    assertZero3DClipping(fp, enriched, `${c.label} demo-enriched`);
    for (const themeId of STYLE_THEME_IDS) {
      const themed = applyStyleTheme(design, themeId, { ensureCabinets: true, includeComparison: false, fp });
      assertZero3DClipping(fp, themed.design, `${c.label} theme=${themeId}`);
    }
  }
});

test("All 5 starter styles x 3 occupant profiles across all 5 built-in floorplan presets have zero 3D clipping", async () => {
  const occupantsList: Occupants[] = ["solo", "couple", "family"];
  for (const fp of PRESETS) {
    const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
    const roomFor: Record<string, string | undefined> = {
      living: fp.rooms.find((r) => r.kind === "living")?.id ?? fp.rooms[0]?.id,
      master: bedrooms[0]?.id,
      bed2: bedrooms[1]?.id,
    };
    for (const style of STARTER_STYLES) {
      for (const occ of occupantsList) {
        const d: Design = {
          id: `starter-${fp.id}-${style.id}-${occ}`,
          createdAt: 0,
          market: fp.market ?? "SG",
          lang: "zh-Hans",
          floorplanId: fp.id,
          placements: [],
          messages: [],
          notes: [],
        };
        const nearUid: Record<string, string> = {};
        let seq = 1;
        for (const op of starterOps(style, occ)) {
          const roomId = roomFor[op.room];
          if (!roomId) continue;
          const p = autoPlace(
            fp,
            d.placements,
            `u${seq++}`,
            op.item,
            roomId,
            op.near ? nearUid[op.near] : undefined,
            op.facing ? nearUid[op.facing] : undefined,
          );
          if (!p) continue;
          d.placements.push(p);
          if (op.item.startsWith("SOF-")) nearUid.sofa = p.uid;
          if (op.item.startsWith("BED-")) nearUid.bed = p.uid;
          if (op.item.startsWith("TBL-DIN-")) nearUid.table = p.uid;
          if (op.item.startsWith("DSK-")) nearUid.desk = p.uid;
        }
        const enriched = enrichDesignForDemo(fp, d);
        assertZero3DClipping(fp, enriched, `starter ${fp.id}/${style.id}/${occ}`);
      }
    }
  }
});

test("All 18 Estate Floorplan Library layouts with furnished living/bedrooms + auto-cabinets have zero 3D clipping", () => {
  assert.ok(ESTATE_FLOORPLANS.length >= 18);
  for (const entry of ESTATE_FLOORPLANS) {
    const fp = entry.floorplan;
    const living = fp.rooms.find((r) => r.kind === "living");
    const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
    const placements: Placement[] = [];
    let seq = 1;

    if (living) {
      const sofa = autoPlace(fp, placements, `e${seq++}`, "SOF-JP-3", living.id);
      if (sofa) {
        placements.push(sofa);
        const cof = autoPlace(fp, placements, `e${seq++}`, "TBL-COF-OAK", living.id, sofa.uid);
        if (cof) placements.push(cof);
      }
      const din = autoPlace(fp, placements, `e${seq++}`, "TBL-DIN-4", living.id);
      if (din) {
        placements.push(din);
        for (let i = 0; i < 4; i++) {
          const ch = autoPlace(fp, placements, `e${seq++}`, "CHR-DIN-WD", living.id, din.uid);
          if (ch) placements.push(ch);
        }
      }
    }
    if (bedrooms[0]) {
      const bed = autoPlace(fp, placements, `e${seq++}`, "BED-Q-OAK", bedrooms[0].id);
      if (bed) {
        placements.push(bed);
        const ns = autoPlace(fp, placements, `e${seq++}`, "NS-OAK", bedrooms[0].id, bed.uid);
        if (ns) placements.push(ns);
      }
    }

    const cabinets = suggestCabinetsForFloorplan(fp, 2.6, { placements });
    const design: Design = {
      id: `est-${entry.id}`,
      createdAt: 0,
      market: entry.market,
      lang: "zh-Hans",
      floorplanId: fp.id,
      importedFloorplan: { ...fp, format: "dxf", wallClues: [] },
      placements,
      cabinets,
      messages: [],
      notes: [],
    };
    const enriched = enrichDesignForDemo(fp, design);
    assertZero3DClipping(fp, enriched, `estate ${entry.id}`);
  }
});

test("Interactive cabinet additions, budget sandbox, variants, fixes & replacements preserve zero 3D clipping", async () => {
  const { fp, design } = await buildRoomSpecDesign("sg-hdb-4rm", {
    living: [
      { item: "SOF-HI-3" },
      { item: "TBL-COF-OAK", near: "sofa" },
      { item: "TBL-DIN-4" },
      { item: "CHR-DIN-WD", near: "table" },
      { item: "CHR-DIN-WD", near: "table" },
    ],
    bedroom: [{ item: "BED-Q-OAK" }, { item: "NS-OAK", near: "bed" }],
    bedroom2: [{ item: "BED-S-90" }],
  });

  // 1. auto_cabinets tool
  const autoRes = runCabinetTool("auto_cabinets", { reset: true }, { design });
  assert.equal(autoRes.ok, true);
  assertZero3DClipping(fp, design, "after auto_cabinets");

  // 2. add_cabinet tool into living room (entryway shoe cabinet)
  const addRes = runCabinetTool(
    "add_cabinet",
    { preset_id: "entryway_shoe_1400", room_id: "living" },
    { design },
  );
  assert.equal(addRes.ok, true);
  assertZero3DClipping(fp, design, "after add_cabinet entryway");

  // 3. Budget sandbox across all tiers
  for (const tier of ["economy", "standard", "premium"] as const) {
    const opt = optimizeForBudget(design, tier, "SG", fp);
    assertZero3DClipping(fp, opt.design, `budgetSandbox tier=${tier}`);
  }

  // 4. makeVariant (save / premium) respects existing custom cabinets
  for (const mode of ["save", "premium"] as const) {
    const v = makeVariant(design, mode);
    assertZero3DClipping(fp, { ...design, placements: v.placements }, `makeVariant mode=${mode}`);
  }

  // 5. applyFixToPlacements respects existing custom cabinets
  const bed = design.placements.find((p) => p.itemId === "BED-Q-OAK")!;
  const fixRes = applyFixToPlacements(fp, design.placements, bed.uid, "BED-K-UPH", design.cabinets);
  assert.equal(fixRes.ok, true);
  if (fixRes.ok) {
    assertZero3DClipping(fp, { ...design, placements: fixRes.placements }, "after applyFixToPlacements");
  }

  // 6. placeCabinetOnBestWall never returns an overlapping cabinet even in a crowded room
  const bed2 = fp.rooms.find((r) => r.id === "bed2")!;
  const extraWardrobe = placeCabinetOnBestWall(bed2, fp, {
    kind: "wardrobe",
    depthMm: 600,
    maxWidthMm: 2000,
    placements: design.placements,
    existingCabinets: design.cabinets?.items,
  });
  if (extraWardrobe) {
    const extraCab: CabinetSpec = {
      ...(design.cabinets!.items[0]),
      id: "cab-extra",
      roomId: "bed2",
      widthMm: extraWardrobe.widthMm,
      depthMm: 600,
      worldPos: extraWardrobe.worldPos,
    };
    const withExtra: CabinetSettings = {
      ...design.cabinets!,
      items: [...design.cabinets!.items, extraCab],
    };
    assertZero3DClipping(fp, { ...design, cabinets: withExtra }, "after extra placeCabinetOnBestWall");
  }

  // 7. validate() rejects placing a sofa directly on top of a custom TV wall
  const tvWall = design.cabinets!.items.find((c) => c.kind === "tv_wall")!;
  assert.ok(tvWall?.worldPos);
  const badSofa: Placement = {
    uid: "bad-sofa",
    itemId: "SOF-JP-3",
    roomId: "living",
    x: tvWall.worldPos.x,
    z: tvWall.worldPos.z,
    rot: tvWall.worldPos.rot,
  };
  const check = validate(fp, design.placements, badSofa, { cabinets: design.cabinets });
  assert.equal(check.ok, false, "validate() must reject furniture overlapping a custom cabinet");
});
