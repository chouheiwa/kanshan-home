import assert from "node:assert/strict";
import test from "node:test";
import {
  BUILD_ANIM_SPEC,
  consumePendingBuildAnim,
  evaluateBuildAnim,
  evaluateRoomFloorReveal,
  evaluateWallExtrude,
  interpolateBuildCamera,
  markPendingBuildAnim,
} from "../src/lib/home/buildAnim";

test("2D->3D build animation state machine progresses monotonically across scan -> extrude -> camera -> done", () => {
  const s0 = evaluateBuildAnim(0);
  assert.equal(s0.phase, "scan");
  assert.equal(s0.done, false);
  assert.equal(s0.scanActive, true);
  assert.equal(s0.cameraTilt, 0);

  const sMidScan = evaluateBuildAnim(0.35);
  assert.equal(sMidScan.phase, "scan");
  assert.ok(sMidScan.scanProgress > 0.4 && sMidScan.scanProgress < 0.7);
  assert.ok(sMidScan.blueprintGridOpacity > 0.2);

  const sExtrude = evaluateBuildAnim(0.95);
  assert.equal(sExtrude.phase, "extrude");
  assert.equal(sExtrude.cameraTilt, 0);

  const sCamera = evaluateBuildAnim(1.8);
  assert.equal(sCamera.phase, "camera");
  assert.ok(sCamera.cameraTilt > 0.3 && sCamera.cameraTilt < 0.8);
  assert.equal(sCamera.openingReveal, 1);

  const sDone = evaluateBuildAnim(BUILD_ANIM_SPEC.totalSec);
  assert.equal(sDone.phase, "done");
  assert.equal(sDone.done, true);
  assert.equal(sDone.progress, 1);
  assert.equal(sDone.cameraTilt, 1);
  assert.equal(sDone.blueprintGridOpacity, 0);
  assert.equal(sDone.scanActive, false);
});

test("evaluateRoomFloorReveal & evaluateWallExtrude animate smoothly with stagger and glowing top ridge", () => {
  // Room floors reveal in staggered wave across Stage 1 (0 -> 0.65s)
  const rFirst = evaluateRoomFloorReveal(0.2, 0, 4);
  const rLast = evaluateRoomFloorReveal(0.2, 3, 4);
  assert.ok(rFirst > rLast, "earlier room should reveal ahead of later room");
  assert.equal(evaluateRoomFloorReveal(0.7, 3, 4), 1);

  // Walls stay grounded at minScaleY (0.02) before extrudeStartSec (0.55s)
  const pre = evaluateWallExtrude(0.4, 0, 8);
  assert.equal(pre.scaleY, BUILD_ANIM_SPEC.wallMinScaleY);
  assert.equal(pre.glowOpacity, 0);

  // Mid-extrusion: staggered rise + active glowing Zhihu-blue ridge
  const midFirst = evaluateWallExtrude(0.95, 0, 8);
  const midLast = evaluateWallExtrude(0.95, 7, 8);
  assert.ok(midFirst.scaleY > midLast.scaleY, "first wall rises slightly ahead of last wall");
  assert.ok(midFirst.scaleY > 0.3 && midFirst.scaleY < 1);
  assert.ok(midFirst.glowOpacity > 0.2, "rising wall carries glowing blue top ridge");

  // Complete by extrudeEndSec (1.65s): exact scaleY=1, glow cleanly off
  const post = evaluateWallExtrude(1.65, 7, 8);
  assert.equal(post.scaleY, 1);
  assert.equal(post.glowOpacity, 0);
});

test("interpolateBuildCamera smoothly transitions from near-top-down 2D to classic 45° 3D bird's-eye", () => {
  const target = { x: 4, y: 0, z: 3 };
  const topPos = { x: 4.4, y: 16.2, z: 4.4 };
  const birdPos = { x: 10.2, y: 9.2, z: 11.8 };

  const start = interpolateBuildCamera(0, topPos, birdPos, target);
  assert.ok(Math.abs(start.x - topPos.x) < 1e-4);
  assert.ok(Math.abs(start.y - topPos.y) < 1e-4);
  assert.ok(Math.abs(start.z - topPos.z) < 1e-4);

  const mid = interpolateBuildCamera(0.5, topPos, birdPos, target);
  assert.ok(mid.y < topPos.y && mid.y > birdPos.y, "mid-arc height lies smoothly between top and bird's-eye");

  const end = interpolateBuildCamera(1, topPos, birdPos, target);
  assert.ok(Math.abs(end.x - birdPos.x) < 1e-4);
  assert.ok(Math.abs(end.y - birdPos.y) < 1e-4);
  assert.ok(Math.abs(end.z - birdPos.z) < 1e-4);
});

test("one-shot buildAnim handoff consumes query param & sessionStorage without replaying on reload", () => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };

  // Query param ?plan=d1&buildAnim=1 -> plays once and strips buildAnim
  markPendingBuildAnim("d1", storage);
  const first = consumePendingBuildAnim("d1", "?plan=d1&buildAnim=1", storage);
  assert.equal(first.shouldPlay, true);
  assert.equal(first.cleanedSearch, "?plan=d1");

  // Simulated page refresh with cleaned URL -> does NOT replay
  const reload = consumePendingBuildAnim("d1", first.cleanedSearch ?? "", storage);
  assert.equal(reload.shouldPlay, false);
  assert.equal(reload.cleanedSearch, null);

  // SessionStorage-only trigger also plays once then clears
  markPendingBuildAnim("d2", storage);
  assert.equal(consumePendingBuildAnim("d2", "?plan=d2", storage).shouldPlay, true);
  assert.equal(consumePendingBuildAnim("d2", "?plan=d2", storage).shouldPlay, false);
});
