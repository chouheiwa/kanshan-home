import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  countActiveMobileDrawerTools,
  formatMobileStagePill,
  listActiveMobileDrawerTools,
  MOBILE_BANNER_COPY,
  MOBILE_DOCK_COPY,
  MOBILE_STAGE_PILL_LABELS,
  type MobileDrawerToolState,
} from "../mobileStudioToolbar";
import { HOUSE_STAGES } from "../renovationStages";
import { LANGS } from "../types";

const BASE_STATE: MobileDrawerToolState = {
  viewport: "design",
  cutaway: false,
  showWifiHeatmap: false,
  showHvacOverlay: false,
  bookmarkBarOpen: false,
  freeLightPlaceActive: false,
  measureActive: false,
  brushActive: false,
  wallEditOpen: false,
};

test("countActiveMobileDrawerTools returns 0 when all drawer tools are inactive", () => {
  assert.equal(countActiveMobileDrawerTools(BASE_STATE), 0);
  assert.deepEqual(listActiveMobileDrawerTools(BASE_STATE), []);
});

test("countActiveMobileDrawerTools counts multiple active 3D analysis & edit tools accurately", () => {
  const active = listActiveMobileDrawerTools({
    ...BASE_STATE,
    cutaway: true,
    showWifiHeatmap: true,
    measureActive: true,
  });
  assert.deepEqual(active, ["cutaway", "wifi", "measure"]);
  assert.equal(active.length, 3);
  assert.equal(
    countActiveMobileDrawerTools({
      ...BASE_STATE,
      cutaway: true,
      showWifiHeatmap: true,
      showHvacOverlay: true,
      bookmarkBarOpen: true,
      freeLightPlaceActive: true,
      measureActive: true,
      brushActive: true,
    }),
    7,
  );
});

test("countActiveMobileDrawerTools gates cutaway to 3D design mode and wallEdit to 2D plan mode", () => {
  assert.deepEqual(
    listActiveMobileDrawerTools({ ...BASE_STATE, viewport: "plan", cutaway: true, wallEditOpen: true }),
    ["wallEdit"],
  );
  assert.deepEqual(
    listActiveMobileDrawerTools({ ...BASE_STATE, viewport: "design", cutaway: true, wallEditOpen: true }),
    ["cutaway"],
  );
});

test("formatMobileStagePill supports all 4 stages across all 4 locales concisely", () => {
  for (const stage of HOUSE_STAGES) {
    assert.ok(MOBILE_STAGE_PILL_LABELS[stage], `Missing pill label for stage ${stage}`);
    for (const lang of LANGS) {
      const label = formatMobileStagePill(stage, lang);
      assert.ok(label.length >= 3 && label.length <= 8, `Expected compact stage pill for ${stage}/${lang}, got "${label}"`);
      assert.match(label, /^[1-4]·/, `Stage pill "${label}" should start with stage index prefix`);
    }
  }
});

test("MOBILE_DOCK_COPY and MOBILE_BANNER_COPY provide complete 4-locale strings with zero third-party brand terms", () => {
  const forbidden = [/酷家乐/i, /coohom/i, /三维家/i, /居然之家/i, /齐家网/i, /土巴兔/i, /好好住/i];
  const dictionaries = [MOBILE_DOCK_COPY, MOBILE_BANNER_COPY] as const;

  for (const dict of dictionaries) {
    for (const [key, entry] of Object.entries(dict)) {
      for (const lang of LANGS) {
        const text = entry[lang];
        assert.equal(typeof text, "string", `Missing string for ${key}.${lang}`);
        assert.ok(text.trim().length > 0, `Empty string for ${key}.${lang}`);
        for (const rx of forbidden) {
          assert.ok(!rx.test(text), `Forbidden third-party brand word matched in ${key}.${lang}: "${text}"`);
        }
      }
    }
  }
});

test("Studio.tsx, MobileCanvasDock.tsx & globals.css enforce mobile (<768px) declutter without desktop regression", () => {
  const root = process.cwd();
  const studioSrc = fs.readFileSync(path.join(root, "src/components/home/Studio.tsx"), "utf8");
  const dockSrc = fs.readFileSync(path.join(root, "src/components/home/MobileCanvasDock.tsx"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");

  // Studio mounts mobile single-row capsule + root-level overlays + slim banner copy
  assert.ok(studioSrc.includes("<MobileCanvasCapsule"), "Studio.tsx must mount MobileCanvasCapsule");
  assert.ok(studioSrc.includes("<MobileCanvasOverlays"), "Studio.tsx must mount MobileCanvasOverlays");
  assert.ok(studioSrc.includes("demo-banner-copy-mobile"), "Studio.tsx must provide slim mobile read-only banner copy");
  // Desktop controls remain intact
  assert.ok(studioSrc.includes('data-testid="house-stage-switcher"'), "Desktop 4-stage switcher must remain intact");
  assert.ok(studioSrc.includes("stage-badge wb-canvas-controls"), "Desktop canvas controls must remain intact");

  // MobileCanvasDock provides all required testids for stage popover, tools sheet, badge & reset
  for (const testId of [
    "mobile-canvas-dock",
    "mobile-dock-stage-btn",
    "mobile-dock-xray-btn",
    "mobile-dock-daynight-btn",
    "mobile-dock-tools-btn",
    "mobile-dock-tools-badge",
    "mobile-stage-popover",
    "mobile-tools-sheet",
    "mobile-tools-reset-btn",
  ]) {
    assert.ok(dockSrc.includes(testId), `MobileCanvasDock.tsx missing data-testid="${testId}"`);
  }

  // CSS rules: desktop hides mobile dock; <768px hides desktop stacked controls and renders <=44px capsule & slim banner
  assert.ok(css.includes("@media (max-width: 767px)"), "globals.css must scope mobile declutter to <768px");
  assert.match(css, /\.wb-mobile-dock[\s\S]*max-height:\s*44px;/);
  assert.match(css, /\.house-stage-bar,\s*\n\s*\.wb-canvas-controls\s*\{\s*\n\s*display:\s*none\s*!important;/);
  assert.match(css, /\.wb-shell\.demo-active\s+\.wb-mobile-dock\s*\{\s*\n\s*display:\s*none\s*!important;/);
  assert.match(css, /\.wb-canvas-card\s+\.xray-craft-bar\s*\{[\s\S]*flex-wrap:\s*nowrap;[\s\S]*overflow-x:\s*auto;/);
});
