// 3D 拖拽（movePlacement）和撤销（restore）接口测试：摆放引擎校验、非法位置拒绝、快照恢复。
// 运行：npx tsx --test scripts/drag.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import * as store from "../src/lib/home/store";
import { runTool } from "../src/lib/agent/tools";
import { PATCH } from "../src/app/api/designs/[id]/route";
import { designFloorplan } from "../src/lib/home/floorplan";
import { validate } from "../src/lib/home/layout";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

let testUserId = "";
let testCookie = "";
function ensureAuth() {
  if (!testCookie) {
    const { user } = createIsolatedJudgeUser();
    testUserId = user.id;
    testCookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  }
}

const call = (id: string, body: unknown) => {
  ensureAuth();
  return PATCH(new Request("http://localhost/x", { method: "PATCH", headers: { cookie: testCookie }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
};

async function setup() {
  ensureAuth();
  const { design } = await store.createHome({ name: "拖拽屋", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", userId: testUserId });
  const c = { design, zhihuCalls: 2 };
  const sofa = (await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c)).data as { uid: string };
  await runTool("place_item", { item_id: "CAB-TV-OAK", room_id: "living", facing_uid: sofa.uid }, c);
  await store.saveDesign(design);
  return (await store.loadDesign(design.id))!;
}

test("拖拽：合法位置更新成功，仍通过摆放校验", async () => {
  const d = await setup();
  const p = d.placements[0];
  const fp = designFloorplan(d);
  // 找一个合法的新位置：沿房间中心小幅移动
  const room = fp.rooms.find((r) => r.id === p.roomId)!;
  const cx = room.polygon.reduce((s, q) => s + q.x, 0) / room.polygon.length;
  const cz = room.polygon.reduce((s, q) => s + q.z, 0) / room.polygon.length;
  let target: { x: number; z: number } | null = null;
  for (const [dx, dz] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3], [0.5, 0.5]]) {
    const cand = { ...p, x: p.x + dx, z: p.z + dz };
    if (validate(fp, d.placements.filter((q) => q.uid !== p.uid), cand).ok) { target = { x: cand.x, z: cand.z }; break; }
  }
  assert.ok(target, "no valid nearby spot found");
  const r = await call(d.id, { movePlacement: { uid: p.uid, x: target.x, z: target.z } });
  assert.equal(r.status, 200);
  const j = await r.json();
  const moved = j.design.placements.find((q: { uid: string }) => q.uid === p.uid);
  assert.equal(moved.x, Math.round(target.x * 100) / 100);
  assert.ok(validate(fp, j.design.placements.filter((q: { uid: string }) => q.uid !== p.uid), moved).ok);
  void cx; void cz;
});

test("拖拽：墙外 / 重叠位置被拒绝（422），方案不变", async () => {
  const d = await setup();
  const p = d.placements[0];
  const r = await call(d.id, { movePlacement: { uid: p.uid, x: 999, z: 999 } });
  assert.equal(r.status, 422);
  const after = (await store.loadDesign(d.id))!;
  assert.deepEqual(after.placements.find((q) => q.uid === p.uid), p);
  // 移到另一件家具正中央 → 重叠拒绝
  const other = d.placements[1];
  const r2 = await call(d.id, { movePlacement: { uid: p.uid, x: other.x, z: other.z } });
  assert.equal(r2.status, 422);
});

test("撤销：restore 恢复快照；非法快照条目被过滤", async () => {
  const d = await setup();
  const snapshot = { placements: d.placements, finishes: d.finishes };
  const p = d.placements[0];
  const fp = designFloorplan(d);
  let moved = false;
  for (const [dx, dz] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) {
    const cand = { ...p, x: p.x + dx, z: p.z + dz };
    if (validate(fp, d.placements.filter((q) => q.uid !== p.uid), cand).ok) {
      const r = await call(d.id, { movePlacement: { uid: p.uid, x: cand.x, z: cand.z } });
      assert.equal(r.status, 200);
      moved = true;
      break;
    }
  }
  assert.ok(moved);
  const r = await call(d.id, { restore: { ...snapshot, placements: [...snapshot.placements, { uid: "bogus", itemId: "NOPE", roomId: "living", x: 0, z: 0, rot: 0 }] } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.design.placements.length, snapshot.placements.length);
  assert.deepEqual(j.design.placements.map((q: { uid: string }) => q.uid).sort(), snapshot.placements.map((q) => q.uid).sort());
});

test("非法输入：未知 uid、非数字坐标、坏快照", async () => {
  const d = await setup();
  assert.equal((await call(d.id, { movePlacement: { uid: "nope", x: 0, z: 0 } })).status, 422);
  assert.equal((await call(d.id, { movePlacement: { uid: d.placements[0].uid, x: "a", z: 0 } })).status, 422);
  assert.equal((await call(d.id, { restore: { placements: "nope" } })).status, 422);
});