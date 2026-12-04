// Showroom Full Furnishing & Wet-Zone Fixtures Test Suite (Item #106)
// Verifies bathroom fixtures (vanity+LED mirror, toilet, glass shower), kitchen appliances,
// soft furnishings, balcony furniture, starter, auto_furnish, and demo showroom have ZERO empty rooms
// and ZERO 3D clipping across floorplan presets & style themes.
// Run: KANSHAN_DB=:memory: npx tsx --test scripts/showroom-furnishing.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { runTool } from "../src/lib/agent/tools";
import { POST as starterPost } from "../src/app/api/homes/[id]/starter/route";
import { CATALOG, findItem } from "../src/lib/home/catalog";
import { enrichDesignForDemo } from "../src/lib/home/demoScript";
import { designFloorplan, loadFloorplan } from "../src/lib/home/floorplan";
import { autoPlace, validate } from "../src/lib/home/layout";
import { PRESETS } from "../src/lib/home/presets";
import { analyzeFloorplanUsage } from "../src/lib/home/spatial";
import * as store from "../src/lib/home/store";
import { applyStyleTheme } from "../src/lib/home/themes/apply";
import { STYLE_THEME_IDS } from "../src/lib/home/themes/types";
import { LANGS, type Placement } from "../src/lib/home/types";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

const NEW_SHOWROOM_IDS = [
  "BTH-VAN-80",
  "BTH-VAN-65",
  "BTH-WC-01",
  "BTH-WC-SLIM",
  "BTH-SHW-90",
  "BTH-SHW-80",
  "APP-FRIDGE-2D",
  "APP-FRIDGE-SLIM",
  "KIT-PREP-120",
  "KIT-COOK-160",
  "PLT-OLIVE-150",
  "RUG-BED-12x18",
  "OUT-CHR-RAT",
  "OUT-CHR-FOLD",
  "OUT-TBL-RD",
  "OUT-PLT-BOX",
] as const;

test("All new showroom & wet-zone catalog entries have valid dimensions, RMB prices, cbm, and 4-language names", () => {
  for (const id of NEW_SHOWROOM_IDS) {
    const it = findItem(id);
    assert.ok(it, `Missing catalog item ${id}`);
    assert.ok(it.w > 0 && it.w <= 3.5, `${id} invalid width ${it.w}`);
    assert.ok(it.d > 0 && it.d <= 3.5, `${id} invalid depth ${it.d}`);
    assert.ok(it.h > 0 && it.h <= 2.5, `${id} invalid height ${it.h}`);
    assert.ok(it.priceCny >= 100 && it.priceCny <= 20000, `${id} invalid RMB price ${it.priceCny}`);
    assert.ok(it.cbm > 0 && it.cbm <= 3, `${id} invalid cbm ${it.cbm}`);
    assert.ok(it.styles.length >= 3, `${id} must support multiple styles`);
    for (const lang of LANGS) {
      assert.ok(it.name[lang]?.trim().length > 0, `${id} missing ${lang} name`);
    }
  }
  assert.ok(CATALOG.length >= 80, `Expected expanded catalog >= 80 items, got ${CATALOG.length}`);
});

test("Bathroom fixtures (shower, floating LED vanity, toilet) fit inside EVERY bathroom across ALL built-in presets with zero overlap", () => {
  for (const fp of PRESETS) {
    const baths = fp.rooms.filter((r) => r.kind === "bathroom");
    assert.ok(baths.length >= 1, `${fp.id} should have at least one bathroom`);
    for (const bath of baths) {
      const placements: Placement[] = [];
      let seq = 1;
      const placePair = (primary: string, fallback: string) => {
        const p =
          autoPlace(fp, placements, `b${seq}`, primary, bath.id) ??
          autoPlace(fp, placements, `b${seq}`, fallback, bath.id);
        seq++;
        if (p) placements.push(p);
        return p;
      };

      const shw = placePair("BTH-SHW-90", "BTH-SHW-80");
      const van = placePair("BTH-VAN-80", "BTH-VAN-65");
      const wc = placePair("BTH-WC-01", "BTH-WC-SLIM");

      assert.ok(shw, `${fp.id}/${bath.id} failed to place shower enclosure`);
      assert.ok(van, `${fp.id}/${bath.id} failed to place floating vanity + LED mirror`);
      assert.ok(wc, `${fp.id}/${bath.id} failed to place ceramic toilet`);

      for (const p of placements) {
        const others = placements.filter((q) => q.uid !== p.uid);
        const chk = validate(fp, others, p);
        assert.equal(chk.ok, true, `${fp.id}/${bath.id} ${p.itemId} failed validate: ${chk.ok ? "" : chk.reason}`);
      }

      const usage = analyzeFloorplanUsage(fp, placements);
      assert.equal(
        usage.obstacleOverlaps.length,
        0,
        `${fp.id}/${bath.id} reported overlaps: ${usage.obstacleOverlaps.map((o) => o.message.en).join("; ")}`,
      );
    }
  }
});

test("auto_furnish populates ALL room types (living, bedrooms, kitchen, bathrooms, balcony) with zero clipping", async () => {
  for (const floorplanId of ["sg-hdb-4rm", "cn-89-3br", "jp-2ldk"] as const) {
    const { design } = await store.createHome({
      name: `auto-showroom-${floorplanId}`,
      market: floorplanId.startsWith("cn") ? "CN" : floorplanId.startsWith("jp") ? "JP" : "SG",
      lang: "zh-Hans",
      floorplanId,
    });
    const fp = loadFloorplan(floorplanId);
    const ctx = { design: structuredClone(design), zhihuCalls: 2 };
    const res = await runTool("auto_furnish", {}, ctx);
    assert.equal(res.ok, true, `${floorplanId} auto_furnish failed`);

    // Every living, bedroom, kitchen, bathroom, and balcony room must have >= 1 placed item!
    for (const room of fp.rooms) {
      if (["living", "bedroom", "kitchen", "bathroom", "balcony"].includes(room.kind)) {
        const count = ctx.design.placements.filter((p) => p.roomId === room.id).length;
        assert.ok(count >= 1, `${floorplanId}: room ${room.id} (${room.kind}) must NOT be empty after auto_furnish`);
      }
      if (room.kind === "bathroom") {
        const cats = new Set(ctx.design.placements.filter((p) => p.roomId === room.id).map((p) => findItem(p.itemId)?.category));
        assert.ok(cats.has("shower_enclosure"), `${floorplanId}/${room.id} missing shower_enclosure`);
        assert.ok(cats.has("bath_vanity"), `${floorplanId}/${room.id} missing bath_vanity`);
        assert.ok(cats.has("toilet"), `${floorplanId}/${room.id} missing toilet`);
      }
      if (room.kind === "kitchen") {
        const cats = new Set(ctx.design.placements.filter((p) => p.roomId === room.id).map((p) => findItem(p.itemId)?.category));
        assert.ok(cats.has("fridge"), `${floorplanId}/${room.id} missing fridge`);
      }
    }

    // Zero overlaps raw, Demo-enriched, and across style themes
    for (const p of ctx.design.placements) {
      const others = ctx.design.placements.filter((q) => q.uid !== p.uid);
      const chk = validate(fp, others, p);
      assert.equal(chk.ok, true, `${floorplanId} raw ${p.itemId} invalid: ${chk.ok ? "" : chk.reason}`);
    }
    const enriched = enrichDesignForDemo(fp, ctx.design);
    const usage = analyzeFloorplanUsage(fp, enriched.placements, { cabinets: enriched.cabinets });
    assert.equal(
      usage.obstacleOverlaps.length,
      0,
      `${floorplanId} demo-enriched overlaps: ${usage.obstacleOverlaps.map((o) => o.message.en).join("; ")}`,
    );

    for (const themeId of STYLE_THEME_IDS) {
      const themed = applyStyleTheme(enriched, themeId, { ensureCabinets: true, includeComparison: false, fp });
      const tUsage = analyzeFloorplanUsage(fp, themed.design.placements, { cabinets: themed.design.cabinets });
      assert.equal(
        tUsage.obstacleOverlaps.length,
        0,
        `${floorplanId} theme=${themeId} overlaps: ${tUsage.obstacleOverlaps.map((o) => o.message.en).join("; ")}`,
      );
    }
  }
});

test("Starter API populates bathrooms, kitchen, living, master, and balcony with zero clipping", async () => {
  const { user } = createIsolatedJudgeUser();
  const cookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  const { home } = await store.createHome({
    name: "starter-full-showroom",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: user.id,
  });
  const res = await starterPost(
    new Request("http://localhost/x", {
      method: "POST",
      headers: { cookie },
      body: JSON.stringify({ style: "japandi", occupants: "family", lang: "zh-Hans" }),
    }),
    { params: Promise.resolve({ id: home.id }) },
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  const design = body.design;
  const fp = designFloorplan(design);

  for (const roomId of ["living", "master", "bed2", "bed3", "kitchen", "bath", "bath2", "yard"]) {
    const items = design.placements.filter((p: Placement) => p.roomId === roomId);
    assert.ok(items.length >= 1, `Starter family sg-hdb-4rm room ${roomId} must not be empty`);
  }
  for (const bathId of ["bath", "bath2"]) {
    const cats = new Set(
      design.placements
        .filter((p: Placement) => p.roomId === bathId)
        .map((p: Placement) => findItem(p.itemId)?.category),
    );
    assert.ok(cats.has("shower_enclosure") && cats.has("bath_vanity") && cats.has("toilet"), `Starter ${bathId} missing core fixtures`);
  }

  const enriched = enrichDesignForDemo(fp, design);
  const usage = analyzeFloorplanUsage(fp, enriched.placements, { cabinets: enriched.cabinets });
  assert.equal(
    usage.obstacleOverlaps.length,
    0,
    `Starter enriched overlaps: ${usage.obstacleOverlaps.map((o) => o.message.en).join("; ")}`,
  );
});
