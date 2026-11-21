import test from "node:test";
import assert from "node:assert/strict";
import { suggestFixes, applyFixToPlacements, issueKey } from "../src/lib/home/fixes";
import { report } from "../src/lib/home/budget";
import { loadFloorplan } from "../src/lib/home/floorplan";
import type { Design } from "../src/lib/home/types";

function baseDesign(overrides: Partial<Design> = {}): Design {
  return {
    id: "fixtest1",
    createdAt: Date.now(),
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    placements: [],
    messages: [],
    notes: [],
    ...overrides,
  };
}

test("suggestFixes recommends certified lamp for SG Safety Mark issue and applies cleanly", () => {
  const fp = loadFloorplan("sg-hdb-4rm")!;
  const d = baseDesign({
    placements: [{ uid: "p1", itemId: "LMP-FLR-PAPER", roomId: "living", x: 1.0, z: 0.6, rot: 0 }],
  });
  const issues = report(d).compliance;
  const elec = issues.find((i) => i.kind === "electric");
  assert.ok(elec, "paper lamp should trigger electric issue in SG");
  const fixes = suggestFixes(d, issues);
  const fix = fixes[issueKey(elec)];
  assert.ok(fix, "should suggest a certified replacement lamp");
  assert.equal(fix.toItemId, "LMP-FLR-WASHI");
  assert.ok(fix.deltaLocal > 0, "upgrade delta should be positive");

  const applied = applyFixToPlacements(fp, d.placements, fix.uid, fix.toItemId);
  assert.equal(applied.ok, true);
  if (applied.ok) {
    const afterIssues = report({ ...d, placements: applied.placements }).compliance;
    assert.ok(!afterIssues.some((i) => i.kind === "electric" && /Safety Mark/.test(i.message.en)));
  }
});

test("suggestFixes recommends scratch-resistant sofa for cat household", () => {
  const fp = loadFloorplan("sg-hdb-4rm")!;
  const d = baseDesign({
    household: { cats: 1, members: [{ id: "m1", age: "adult" }, { id: "m2", age: "adult" }] },
    placements: [{ uid: "s1", itemId: "SOF-JP-3", roomId: "living", x: 2.2, z: 0.55, rot: 0 }],
  });
  const issues = report(d).compliance;
  const catIssue = issues.find((i) => i.kind === "household" && /cat|scratch|claw/i.test(i.message.en));
  assert.ok(catIssue, "linen sofa should trigger cat scratch warning");
  const fixes = suggestFixes(d, issues);
  const fix = fixes[issueKey(catIssue)];
  assert.ok(fix, "should suggest scratch-resistant sofa");
  assert.equal(fix.toItemId, "SOF-HI-3");

  const applied = applyFixToPlacements(fp, d.placements, fix.uid, fix.toItemId);
  assert.equal(applied.ok, true);
});

test("suggestFixes recommends raised bed for senior member", () => {
  const d = baseDesign({
    household: { members: [{ id: "m1", age: "senior", roomId: "master" }] },
    placements: [{ uid: "b1", itemId: "BED-Q-OAK", roomId: "master", x: 2.0, z: 6.2, rot: 0 }],
  });
  const issues = report(d).compliance;
  const bedIssue = issues.find((i) => i.kind === "household" && /bed|sleeping height/i.test(i.message.en));
  assert.ok(bedIssue, "low oak bed should trigger senior bed height warning");
  const fixes = suggestFixes(d, issues);
  const fix = fixes[issueKey(bedIssue)];
  assert.ok(fix, "should suggest raised bed");
  assert.equal(fix.toItemId, "BED-Q-HI");
});

test("applyFixToPlacements rejects unknown placement or item", () => {
  const fp = loadFloorplan("sg-hdb-4rm")!;
  const res = applyFixToPlacements(fp, [], "missing", "SOF-HI-3");
  assert.equal(res.ok, false);
});
