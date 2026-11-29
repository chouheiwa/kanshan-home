// 社群画廊测试：自愿分享、需先有效果图、匿名聚合（无名字 / 方案 id）、取消分享即下架。
// 运行：npx tsx --test scripts/gallery.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as store from "../src/lib/home/store";
import { runTool } from "../src/lib/agent/tools";
import { PATCH } from "../src/app/api/designs/[id]/route";
import { AUTH_COOKIE, createAuthSession, registerUser } from "../src/lib/auth";
import { galleryEntries } from "../src/lib/home/communityStore";
import { SAMPLE_ESTATES } from "../src/lib/home/estates";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";
const RENDERS = fs.mkdtempSync(path.join(os.tmpdir(), "kanshan-renders-"));
process.env.KANSHAN_RENDERS = RENDERS;

let ownerCookie = "";
let ownerUserId = "";
function ensureOwner() {
  if (!ownerCookie) {
    const reg = registerUser("gallery_owner", "pass1234", "Gallery Owner");
    assert.ok(reg.ok);
    ownerUserId = reg.user.id;
    ownerCookie = `${AUTH_COOKIE}=${createAuthSession(reg.user.id).token}`;
  }
  return { cookie: ownerCookie, userId: ownerUserId };
}

const call = (id: string, body: unknown, authed = true) =>
  PATCH(
    new Request("http://localhost/x", {
      method: "PATCH",
      headers: authed ? { cookie: ensureOwner().cookie } : undefined,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

async function setup() {
  const { userId } = ensureOwner();
  const { home, design } = await store.createHome({ name: "画廊屋", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", userId });
  const c = { design, zhihuCalls: 2 };
  await runTool("place_item", { item_id: "SOF-JP-3", room_id: "living" }, c);
  await store.saveDesign(design);
  await store.updateHome(home.id, (h) => ({ ...h, estateId: SAMPLE_ESTATES[0].id }));
  return { home, design: (await store.loadDesign(design.id))! };
}

function fakeRender(designId: string, jobId: string) {
  fs.writeFileSync(path.join(RENDERS, `${jobId}.png`), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(RENDERS, `${jobId}.meta.json`), JSON.stringify({ id: jobId, designId, roomId: "living", quality: "preview", status: "done", createdAt: Date.now(), etaSec: 15 }));
}

test("没有效果图不能分享；有了才能分享；取消即下架", async () => {
  const { design } = await setup();
  assert.equal((await call(design.id, { gallery: true })).status, 422);
  fakeRender(design.id, "galtest01");
  const r = await call(design.id, { gallery: true });
  assert.equal(r.status, 200);
  const d = (await store.loadDesign(design.id))!;
  assert.ok(d.gallery?.sharedAt);
  await call(design.id, { gallery: false });
  assert.equal((await store.loadDesign(design.id))!.gallery, undefined);
});

test("聚合只含自愿分享的方案；预算取整；不泄露名字和方案 id", async () => {
  const a = await setup();
  const b = await setup();
  fakeRender(a.design.id, "galtest02");
  fakeRender(b.design.id, "galtest03");
  await call(a.design.id, { gallery: true });
  const members = [
    { home: a.home, plan: (await store.loadDesign(a.design.id))! },
    { home: b.home, plan: (await store.loadDesign(b.design.id))! },
  ];
  const entries = galleryEntries(members, SAMPLE_ESTATES[0]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].jobId, "galtest02");
  assert.equal(entries[0].budgetRounded % 500, 0);
  const json = JSON.stringify(entries);
  assert.ok(!json.includes(a.design.id));
  assert.ok(!json.includes(a.home.id));
  assert.ok(!json.includes("画廊屋"));
});