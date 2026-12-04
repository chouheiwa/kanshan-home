// S3 双边实时履约同步 & 路演文档资产回归测试：
// 1. 佛山工厂通过 POST /api/factory/orders/[orderId]/stage 推进工序后，
//    业主端 GET /api/designs/[id]/factory-progress 立即反映最新 stage、stageIndex、stageLabel 与车间审计 events；
// 2. 同楼盘拼单组（group_id）关联单自动回显；全新未关联用户方案返回空 orders[]；
// 3. 严格零 PII / 零内部账号凭据 / 零同行报价泄露；
// 4. SANDBOX_MODE=1 下只读示范屋可正常 GET，他人私有方案严格 404 隔离；
// 5. S3 路演图文文档（MD / 可打印 HTML / 180 秒视频脚本）与本地高分辨率截图资产全部存在且非空。
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { db } from "../src/lib/db";
import { DEMO_FACTORY_PASS, ensureDemoFactoryAccounts } from "../src/lib/factoryAuth";
import * as store from "../src/lib/home/store";

import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { POST as orderStagePOST } from "../src/app/api/factory/orders/[orderId]/stage/route";
import { GET as factoryProgressGET } from "../src/app/api/designs/[id]/factory-progress/route";

async function signInCookie(username: string, password = DEMO_FACTORY_PASS): Promise<string> {
  const res = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    }),
  );
  assert.equal(res.status, 200, `login failed for ${username}`);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

test("Bilateral live sync: advancing stage in /api/factory/orders/[orderId]/stage immediately reflects in /api/designs/[id]/factory-progress with zero PII/credential leakage", async () => {
  ensureDemoFactoryAccounts();
  const prodCookie = await signInCookie("foshan_prod");

  // 创建一个含敏感业主名的测试房屋与方案，关联到 ord_muyu_sg_01
  const { user: ownerUser } = createIsolatedJudgeUser();
  const ownerCookie = `${AUTH_COOKIE}=${createAuthSession(ownerUser.id).token}`;
  const secretOwnerName = "绝密业主陈太_13800138000_chen@example.com";
  const secretSid = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa1234";
  const { design } = await store.createHome({
    name: secretOwnerName,
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    ownerSid: secretSid,
    userId: ownerUser.id,
  });

  db().prepare("UPDATE factory_orders SET design_id = ? WHERE id = ?").run(design.id, "ord_muyu_sg_01");

  // 初始进度读取：应为 cutting (stageIndex = 1, totalStages = 6)
  const beforeRes = await factoryProgressGET(
    new Request(`http://localhost/api/designs/${design.id}/factory-progress`, { headers: { cookie: ownerCookie } }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(beforeRes.status, 200);
  const before = await beforeRes.json();
  assert.equal(before.orders.length, 1);
  assert.equal(before.orders[0].orderId, "ord_muyu_sg_01");
  assert.equal(before.orders[0].stage, "cutting");
  assert.equal(before.orders[0].stageLabel, "开料下料");
  assert.equal(before.orders[0].stageIndex, 1);
  assert.equal(before.orders[0].totalStages, 6);
  assert.equal(before.orders[0].factoryName, "佛山南海·木语整屋定制厂");
  assert.equal(before.orders[0].factoryCity, "佛山南海");
  assert.ok(before.orders[0].cutlistSummary.utilizationPct > 80);

  // 佛山拆单员推进工序：cutting -> edge_banding
  const note = "已完成主卧衣柜侧板 1.0mm PUR 激光封边并校验排孔尺寸";
  const stageRes = await orderStagePOST(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/stage", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: prodCookie },
      body: JSON.stringify({ stage: "edge_banding", note }),
    }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(stageRes.status, 200);

  // 业主端立即拉取 /api/designs/[id]/factory-progress
  const afterRes = await factoryProgressGET(
    new Request(`http://localhost/api/designs/${design.id}/factory-progress`, { headers: { cookie: ownerCookie } }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(afterRes.status, 200);
  const after = await afterRes.json();
  assert.equal(after.orders.length, 1);
  const ord = after.orders[0];
  assert.equal(ord.stage, "edge_banding");
  assert.equal(ord.stageLabel, "封边打孔");
  assert.equal(ord.stageIndex, 2);
  assert.equal(ord.totalStages, 6);
  assert.ok(Array.isArray(ord.events) && ord.events.length >= 3);
  assert.equal(ord.events[0].actorName, "拆单排产·黄师傅");
  assert.equal(ord.events[0].actorRole, "production");
  assert.equal(ord.events[0].fromStage, "cutting");
  assert.equal(ord.events[0].toStage, "edge_banding");
  assert.equal(ord.events[0].note, note);

  // 严格隐私与凭据防泄露校验
  const rawJson = JSON.stringify(after);
  for (const forbidden of [
    "foshan_boss",
    "foshan_quote",
    "foshan_prod",
    "foshan_b_boss",
    "password_hash",
    "actorUserId",
    "actor_user_id",
    "u_foshan_",
    secretOwnerName,
    "13800138000",
    "chen@example.com",
    secretSid,
    "顺德乐从·匠心板式工厂",
    "ord_jiangxin_au_01",
  ]) {
    assert.ok(!rawJson.includes(forbidden), `factory-progress payload must not leak "${forbidden}"`);
  }
});

test("Group-linked order resolution, brand-new empty state, and SANDBOX_MODE read-only demo vs private isolation", async () => {
  ensureDemoFactoryAccounts();

  // 1. 全新未关联任何订单的普通用户方案 -> 返回空数组，触发引导空状态
  const { user: freshUser } = createIsolatedJudgeUser();
  const freshCookie = `${AUTH_COOKIE}=${createAuthSession(freshUser.id).token}`;
  const fresh = await store.createHome({
    name: "全新普通用户屋",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    userId: freshUser.id,
  });
  const freshRes = await factoryProgressGET(
    new Request(`http://localhost/api/designs/${fresh.design.id}/factory-progress`, { headers: { cookie: freshCookie } }),
    { params: Promise.resolve({ id: fresh.design.id }) },
  );
  assert.equal(freshRes.status, 200);
  const freshJson = await freshRes.json();
  assert.deepEqual(freshJson.orders, []);

  // 2. 同楼盘拼单组（group_id）关联单：无直接 design_id 时自动通过 group_members / group_orders 匹配
  const { user: grpUser } = createIsolatedJudgeUser();
  const grpCookie = `${AUTH_COOKIE}=${createAuthSession(grpUser.id).token}`;
  const grpHome = await store.createHome({
    name: "登加拼单测试户",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    estateId: "sg-tengah-a",
    userId: grpUser.id,
  });
  const grp = store.createGroup("sg-tengah-a", grpHome.home.id, grpHome.design.id, "2027-01-15", "2026-11-25");
  db().prepare("UPDATE factory_orders SET group_id = ? WHERE id = ?").run(grp.id, "ord_muyu_grp_02");

  const grpRes = await factoryProgressGET(
    new Request(`http://localhost/api/designs/${grpHome.design.id}/factory-progress`, { headers: { cookie: grpCookie } }),
    { params: Promise.resolve({ id: grpHome.design.id }) },
  );
  assert.equal(grpRes.status, 200);
  const grpJson = await grpRes.json();
  assert.equal(grpJson.orders.length, 1);
  assert.equal(grpJson.orders[0].orderId, "ord_muyu_grp_02");
  assert.equal(grpJson.orders[0].rfqNo, "GRP-TENGAH-3H");

  // 3. SANDBOX_MODE=1 下：官方只读示范屋（?demo=1）可正常 GET 并展示实时佛山进度；他人私有屋返回 404
  const demo = await store.createHome({
    name: "官方只读示范屋",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-hdb-4rm",
    isDemo: true,
  });
  const prevSandbox = process.env.SANDBOX_MODE;
  process.env.SANDBOX_MODE = "1";
  try {
    const demoRes = await factoryProgressGET(
      new Request(`http://localhost/api/designs/${demo.design.id}/factory-progress`),
      { params: Promise.resolve({ id: demo.design.id }) },
    );
    assert.equal(demoRes.status, 200);
    const demoJson = await demoRes.json();
    assert.ok(demoJson.orders.length >= 1, "official demo home should showcase live Foshan factory order");

    const strangerRes = await factoryProgressGET(
      new Request(`http://localhost/api/designs/${fresh.design.id}/factory-progress`, {
        headers: { cookie: "kanshan_sid=cccccccccccccccccccccccc9999" },
      }),
      { params: Promise.resolve({ id: fresh.design.id }) },
    );
    assert.equal(strangerRes.status, 404, "sandbox mode must isolate private designs");
  } finally {
    if (prevSandbox === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prevSandbox;
  }
});

test("S3 Pitch Markdown, Print-Ready HTML, 180s Video Storyboard, and local repo screenshots all exist", () => {
  const root = process.cwd();
  const requiredDocs = [
    "docs/HACKATHON_S3_PITCH.md",
    "docs/HACKATHON_S3_PITCH.html",
    "docs/HACKATHON_S3_VIDEO_SCRIPT.md",
  ];
  for (const rel of requiredDocs) {
    const full = path.join(root, rel);
    assert.ok(fs.existsSync(full), `missing required doc: ${rel}`);
    const content = fs.readFileSync(full, "utf8");
    assert.ok(content.length > 2000, `doc ${rel} should be substantive`);
  }

  const md = fs.readFileSync(path.join(root, "docs/HACKATHON_S3_PITCH.md"), "utf8");
  assert.ok(md.includes("```mermaid"), "pitch MD must include Mermaid architecture diagram");
  assert.ok(md.includes("./assets/s3/s3-02-factory-orders.png"), "pitch MD must embed local factory screenshot");
  assert.ok(md.includes("40%") && md.includes("25%") && md.includes("10%"), "pitch MD must map S3 rubric weights");

  const html = fs.readFileSync(path.join(root, "docs/HACKATHON_S3_PITCH.html"), "utf8");
  assert.ok(html.includes("@media print"), "pitch HTML must include print-ready CSS");
  assert.ok(html.includes("<svg"), "pitch HTML must include inline SVG architecture diagram");
  assert.ok(html.includes("./assets/s3/clip-fix-01-topdown.png"), "pitch HTML must embed local 3D screenshot");

  const video = fs.readFileSync(path.join(root, "docs/HACKATHON_S3_VIDEO_SCRIPT.md"), "utf8");
  assert.ok(video.includes("0:00") && video.includes("3:00"), "video script must cover 0:00 to 3:00 (180s)");

  const requiredShots = [
    "docs/assets/s3/s3-01-login-factory.png",
    "docs/assets/s3/s3-02-factory-orders.png",
    "docs/assets/s3/s3-03-factory-members.png",
    "docs/assets/s3/s3-05-demo-bilateral.png",
    "docs/assets/s3/s3-06-zhihu-trust.png",
    "docs/assets/s3/s3-07-real-anchors.png",
    "docs/assets/s3/s3-08-trusted-ai-chat.png",
    "docs/assets/s3/clip-fix-01-topdown.png",
  ];
  for (const rel of requiredShots) {
    const full = path.join(root, rel);
    assert.ok(fs.existsSync(full), `missing screenshot asset: ${rel}`);
    assert.ok(fs.statSync(full).size > 20_000, `screenshot ${rel} looks empty or corrupted`);
  }
});
