// 佛山认证 B2B 工厂端全栈回归测试：
// 覆盖 Migration v14、工厂入驻注册、演示账号登录、三角色精确 RBAC 矩阵、成员增删改与最后一位管理员保护、
// 跨厂租户隔离、零业主 PII 泄露、RFQ/拼单报价、6 阶段排产履约 + 审计日志 + 方案里程碑镜像、以及旧 /f/[token] 彻底移除。
process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createAuthSession, registerUser } from "../src/lib/auth";
import { db, SCHEMA_VERSION } from "../src/lib/db";
import { DEMO_FACTORY_PASS, ensureDemoFactoryAccounts } from "../src/lib/factoryAuth";
import { buildRfqs, snapshotRfq } from "../src/lib/home/rfq";
import * as store from "../src/lib/home/store";

import { POST as loginPOST } from "../src/app/api/auth/login/route";
import { GET as authMeGET } from "../src/app/api/auth/me/route";
import { POST as factoryRegisterPOST } from "../src/app/api/factory/auth/register/route";
import { GET as factoryMeGET } from "../src/app/api/factory/me/route";
import { GET as factoryDeskGET } from "../src/app/api/factory/desk/route";
import { GET as membersGET, POST as membersPOST } from "../src/app/api/factory/members/route";
import { PATCH as memberPATCH, DELETE as memberDELETE } from "../src/app/api/factory/members/[memberId]/route";
import { PATCH as profilePATCH } from "../src/app/api/factory/profile/route";
import { POST as groupQuotePOST } from "../src/app/api/factory/group-quotes/route";
import { POST as rfqQuotePOST } from "../src/app/api/factory/rfq/[rfqNo]/quote/route";
import { POST as orderStagePOST } from "../src/app/api/factory/orders/[orderId]/stage/route";
import { GET as orderCutlistGET } from "../src/app/api/factory/orders/[orderId]/cutlist/route";

const mkPlacement = (uid: string, itemId: string, roomId = "living") => ({ uid, itemId, roomId, x: 0, z: 0, rot: 0 });

async function signInCookie(username: string, password = DEMO_FACTORY_PASS): Promise<string> {
  const res = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    }),
  );
  assert.equal(res.status, 200, `login failed for ${username}`);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  assert.ok(cookie.startsWith("kanshan_auth="), "must set kanshan_auth cookie");
  return cookie;
}

test("Migration v14 schema + users.zhihu_uid/auth_provider + Secure cookie logic + legacy /f/[token] removed", async () => {
  const conn = db();
  assert.equal(Number(conn.prepare("PRAGMA user_version").get()?.user_version), SCHEMA_VERSION);
  assert.ok(SCHEMA_VERSION >= 14);

  const userCols = new Set(conn.prepare("PRAGMA table_info(users)").all().map((r) => String(r.name)));
  assert.ok(userCols.has("zhihu_uid"), "users.zhihu_uid column must exist for Zhihu OAuth worker");
  assert.ok(userCols.has("auth_provider"), "users.auth_provider column must exist");

  for (const tbl of ["factories", "factory_members", "factory_orders", "factory_order_events"]) {
    const row = conn.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(tbl);
    assert.ok(row, `table ${tbl} must exist`);
  }

  // 验证 legacy 无认证路由文件已彻底删除
  assert.equal(fs.existsSync(path.join(process.cwd(), "src/app/f")), false);
  assert.equal(fs.existsSync(path.join(process.cwd(), "src/app/api/factory/[token]")), false);
  assert.equal(fs.existsSync(path.join(process.cwd(), "src/app/dev/factories")), false);

  // 验证 production + HTTPS 时加 Secure，HTTP localhost 时不加 Secure
  const prevEnv = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  try {
    ensureDemoFactoryAccounts();
    const httpRes = await loginPOST(
      new Request("http://localhost:3001/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "foshan_boss", password: DEMO_FACTORY_PASS }),
      }),
    );
    assert.equal(httpRes.status, 200);
    assert.ok(!(httpRes.headers.get("set-cookie") ?? "").includes("Secure"), "HTTP localhost must not set Secure");

    const httpsRes = await loginPOST(
      new Request("https://kanshan.example.com/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-proto": "https" },
        body: JSON.stringify({ username: "foshan_boss", password: DEMO_FACTORY_PASS }),
      }),
    );
    assert.equal(httpsRes.status, 200);
    assert.match(httpsRes.headers.get("set-cookie") ?? "", /;\s*Secure/i, "HTTPS production must set Secure");
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
  }
});

test("Factory registration creates org + owner + signs in and returns exact /api/factory/me permissions", async () => {
  const res = await factoryRegisterPOST(
    new Request("http://localhost/api/factory/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        factoryName: "佛山禅城·岭南精工定制厂",
        city: "佛山禅城",
        username: "lingnan_owner",
        password: "Password2026!",
        displayName: "周厂长",
        leadDays: 16,
        moqCny: 12000,
        supportedPorts: ["SG", "MY", "AU"],
      }),
    }),
  );
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.factory.name, "佛山禅城·岭南精工定制厂");
  assert.equal(body.member.role, "owner");
  assert.equal(body.permissions.canManageMembers, true);

  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  const meRes = await factoryMeGET(new Request("http://localhost/api/factory/me", { headers: { cookie } }));
  assert.equal(meRes.status, 200);
  const me = await meRes.json();
  assert.equal(me.factory.id, body.factory.id);
  assert.equal(me.user.username, "lingnan_owner");

  // /api/auth/me 也同步返回工厂摘要
  const authMeRes = await authMeGET(new Request("http://localhost/api/auth/me", { headers: { cookie } }));
  const authMe = await authMeRes.json();
  assert.equal(authMe.factory?.id, body.factory.id);

  // 普通业主无法通过密码登录 /api/auth/login（返回 403），且已登录的普通 2C 业主访问 /api/factory/me 返回 403；未登录返回 401
  const unauthMe = await factoryMeGET(new Request("http://localhost/api/factory/me"));
  assert.equal(unauthMe.status, 401);
  const blockedAdminLogin = await loginPOST(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "123456" }),
    }),
  );
  assert.equal(blockedAdminLogin.status, 403);
  const plainOwner = registerUser("plain_c_owner_fp", "Password2026!");
  assert.equal(plainOwner.ok, true);
  const ownerCookie = `kanshan_auth=${createAuthSession(plainOwner.ok ? plainOwner.user.id : "", false).token}`;
  const ownerMe = await factoryMeGET(new Request("http://localhost/api/factory/me", { headers: { cookie: ownerCookie } }));
  assert.equal(ownerMe.status, 403);
});

test("3-Role RBAC exact allow/403 matrix + member CRUD + last-owner guard + disabled member revocation", async () => {
  ensureDemoFactoryAccounts();
  const bossCookie = await signInCookie("foshan_boss");
  const quoteCookie = await signInCookie("foshan_quote");
  const prodCookie = await signInCookie("foshan_prod");

  // 准备一条木林工厂的真实询价单和一条拼单
  const h1 = await store.createHome({ name: "绝密业主林女士_电话13912345678", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", estateId: "sg-tengah-a", ownerSid: "secret_sid_99999999999999999999" });
  const h2 = await store.createHome({ name: "绝密邻居王先生_邮箱test@example.com", market: "SG", lang: "en", floorplanId: "sg-hdb-4rm", estateId: "sg-tengah-a" });
  const d1 = (await store.updateDesign(h1.design.id, (d) => ({ ...d, placements: [mkPlacement("p1", "TBL-COF-OAK"), mkPlacement("p2", "BED-Q-OAK")] })))!;
  await store.updateDesign(h2.design.id, (d) => ({ ...d, placements: [mkPlacement("p3", "TBL-COF-OAK")] }));
  const rfq = buildRfqs(d1).find((r) => r.factory === "Shunde Mulin Furniture")!;
  store.rfqToken(d1.id, rfq.no, snapshotRfq(rfq, "SG"));
  const grp = store.createGroup("sg-tengah-a", h1.home.id, d1.id, "2026-12-30", "2026-11-25");
  store.joinGroup(grp.id, h2.home.id, h2.design.id);

  // 把 ord_muyu_sg_01 关联到 d1.id，测试排产推进自动镜像到方案 order tracker 且不泄露 designId
  db().prepare("UPDATE factory_orders SET design_id = ? WHERE id = ?").run(d1.id, "ord_muyu_sg_01");

  // 1. /api/factory/me 权限标志精确校验
  const bossMe = await (await factoryMeGET(new Request("http://localhost/api/factory/me", { headers: { cookie: bossCookie } }))).json();
  const quoteMe = await (await factoryMeGET(new Request("http://localhost/api/factory/me", { headers: { cookie: quoteCookie } }))).json();
  const prodMe = await (await factoryMeGET(new Request("http://localhost/api/factory/me", { headers: { cookie: prodCookie } }))).json();
  assert.deepEqual(bossMe.permissions, { canManageMembers: true, canEditProfile: true, canQuote: true, canManageProduction: true, canDownloadCutlist: true });
  assert.deepEqual(quoteMe.permissions, { canManageMembers: false, canEditProfile: false, canQuote: true, canManageProduction: false, canDownloadCutlist: true });
  assert.deepEqual(prodMe.permissions, { canManageMembers: false, canEditProfile: false, canQuote: false, canManageProduction: true, canDownloadCutlist: true });

  // 2. estimator：允许报价 & 拼单报价 & 下载开料单；403 拒绝成员管理、档案编辑、排产推进
  assert.equal((await membersGET(new Request("http://localhost/api/factory/members", { headers: { cookie: quoteCookie } }))).status, 403);
  assert.equal((await profilePATCH(new Request("http://localhost/api/factory/profile", { method: "PATCH", headers: { "Content-Type": "application/json", cookie: quoteCookie }, body: JSON.stringify({ leadDays: 15 }) }))).status, 403);
  assert.equal(
    (await orderStagePOST(
      new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/stage", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: quoteCookie },
        body: JSON.stringify({ stage: "edge_banding", note: "越权尝试" }),
      }),
      { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
    )).status,
    403,
  );
  const estRfqRes = await rfqQuotePOST(
    new Request(`http://localhost/api/factory/rfq/${encodeURIComponent(rfq.no)}/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: quoteCookie },
      body: JSON.stringify({
        lines: rfq.lines.map((l) => ({ itemId: l.item.id, unitCny: l.target })),
        taxMode: "ex_tax",
        leadDays: 18,
        saveTemplate: true,
      }),
    }),
    { params: Promise.resolve({ rfqNo: rfq.no }) },
  );
  assert.equal(estRfqRes.status, 200);

  const estGroupRes = await groupQuotePOST(
    new Request("http://localhost/api/factory/group-quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: quoteCookie },
      body: JSON.stringify({
        groupId: grp.id,
        lines: [{ itemId: "TBL-COF-OAK", baseUnitCny: 950 }],
        tiers: [{ minHouseholds: 2, discountPct: 6 }],
      }),
    }),
  );
  assert.equal(estGroupRes.status, 200);

  // 3. production：允许排产推进 + 审计日志 + 下载开料单；403 拒绝报价、拼单报价、成员管理、档案编辑
  assert.equal((await membersGET(new Request("http://localhost/api/factory/members", { headers: { cookie: prodCookie } }))).status, 403);
  assert.equal((await profilePATCH(new Request("http://localhost/api/factory/profile", { method: "PATCH", headers: { "Content-Type": "application/json", cookie: prodCookie }, body: JSON.stringify({ leadDays: 15 }) }))).status, 403);
  assert.equal(
    (await rfqQuotePOST(
      new Request(`http://localhost/api/factory/rfq/${encodeURIComponent(rfq.no)}/quote`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: prodCookie },
        body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 900 }] }),
      }),
      { params: Promise.resolve({ rfqNo: rfq.no }) },
    )).status,
    403,
  );
  assert.equal(
    (await groupQuotePOST(
      new Request("http://localhost/api/factory/group-quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: prodCookie },
        body: JSON.stringify({ groupId: grp.id, lines: [{ itemId: "TBL-COF-OAK", baseUnitCny: 950 }], tiers: [{ minHouseholds: 2, discountPct: 6 }] }),
      }),
    )).status,
    403,
  );

  const stageRes = await orderStagePOST(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/stage", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: prodCookie },
      body: JSON.stringify({ stage: "qc_passed", note: "黄师傅完成全检，封边与孔位全合格" }),
    }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(stageRes.status, 200);
  const stageJson = await stageRes.json();
  assert.equal(stageJson.order.stage, "qc_passed");
  assert.equal(stageJson.event.actorRole, "production");
  assert.ok(stageJson.event.note.includes("黄师傅完成全检"));
  assert.equal("designId" in stageJson.order, false, "order API response must never include designId");

  // 业主方案 order tracker 同步镜像了 qc 里程碑日期
  const updatedDesign = (await store.loadDesign(d1.id))!;
  assert.ok(updatedDesign.order?.qc, "linked design order tracker must receive mirrored qc milestone date");

  // 下载脱敏开料单 CSV（带 UTF-8 BOM 字节 0xEF 0xBB 0xBF，零 PII）
  const cutRes = await orderCutlistGET(
    new Request("http://localhost/api/factory/orders/ord_muyu_sg_01/cutlist", { headers: { cookie: prodCookie } }),
    { params: Promise.resolve({ orderId: "ord_muyu_sg_01" }) },
  );
  assert.equal(cutRes.status, 200);
  const csvBuf = new Uint8Array(await cutRes.arrayBuffer());
  assert.deepEqual([...csvBuf.slice(0, 3)], [0xef, 0xbb, 0xbf], "cutlist CSV must start with UTF-8 BOM bytes");
  const csvText = new TextDecoder("utf-8").decode(csvBuf);
  assert.ok(csvText.includes("ord_muyu_sg_01") && csvText.includes("WDR-SIDE-L"));
  for (const pii of [d1.id, h1.home.id, "林女士", "13912345678", "test@example.com", "secret_sid_99999999999999999999"]) {
    assert.ok(!csvText.includes(pii), `cutlist CSV leaked PII: ${pii}`);
  }

  // 4. 演示工厂只读防篡改保护（fac_foshan_muyu 成员增删改与档案修改均返回 403）
  const demoListRes = await membersGET(new Request("http://localhost/api/factory/members", { headers: { cookie: bossCookie } }));
  assert.equal(demoListRes.status, 200);
  const { members: demoMembers } = await demoListRes.json();
  const demoBossMember = demoMembers.find((m: { username: string }) => m.username === "foshan_boss");
  assert.ok(demoBossMember);
  assert.equal(
    (await membersPOST(
      new Request("http://localhost/api/factory/members", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: bossCookie },
        body: JSON.stringify({ username: "demo_blocked_user", role: "estimator", password: "NewMember2026!" }),
      }),
    )).status,
    403,
  );
  assert.equal(
    (await memberPATCH(
      new Request(`http://localhost/api/factory/members/${demoBossMember.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: bossCookie },
        body: JSON.stringify({ status: "disabled" }),
      }),
      { params: Promise.resolve({ memberId: demoBossMember.id }) },
    )).status,
    403,
  );
  assert.equal(
    (await memberDELETE(
      new Request(`http://localhost/api/factory/members/${demoBossMember.id}`, { method: "DELETE", headers: { cookie: bossCookie } }),
      { params: Promise.resolve({ memberId: demoBossMember.id }) },
    )).status,
    403,
  );
  assert.equal(
    (await profilePATCH(
      new Request("http://localhost/api/factory/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: bossCookie },
        body: JSON.stringify({ name: "被篡改厂名" }),
      }),
    )).status,
    403,
  );

  // 5. 新建独立非演示工厂 owner：完整成员增/改角色/停用/移除 + 最后一位 owner 保护（409）+ 工厂档案更新
  const customRegRes = await factoryRegisterPOST(
    new Request("http://localhost/api/factory/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        factoryName: "佛山高明·臻品实木工坊",
        city: "佛山高明",
        username: "gaoming_owner",
        password: "Password2026!",
        displayName: "吴厂长",
      }),
    }),
  );
  assert.equal(customRegRes.status, 201);
  const customBossCookie = (customRegRes.headers.get("set-cookie") ?? "").split(";")[0];

  const listRes = await membersGET(new Request("http://localhost/api/factory/members", { headers: { cookie: customBossCookie } }));
  assert.equal(listRes.status, 200);
  const { members: initialMembers } = await listRes.json();
  const bossMember = initialMembers.find((m: { username: string }) => m.username === "gaoming_owner");
  assert.ok(bossMember);

  // 禁止停用、降权或删除最后一位在职 owner（409）
  assert.equal(
    (await memberPATCH(
      new Request(`http://localhost/api/factory/members/${bossMember.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: customBossCookie },
        body: JSON.stringify({ status: "disabled" }),
      }),
      { params: Promise.resolve({ memberId: bossMember.id }) },
    )).status,
    409,
  );
  assert.equal(
    (await memberPATCH(
      new Request(`http://localhost/api/factory/members/${bossMember.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: customBossCookie },
        body: JSON.stringify({ role: "estimator" }),
      }),
      { params: Promise.resolve({ memberId: bossMember.id }) },
    )).status,
    409,
  );
  assert.equal(
    (await memberDELETE(
      new Request(`http://localhost/api/factory/members/${bossMember.id}`, { method: "DELETE", headers: { cookie: customBossCookie } }),
      { params: Promise.resolve({ memberId: bossMember.id }) },
    )).status,
    409,
  );

  // 新增成员 -> 登录验证 -> 改为 production -> 停用后立即 403 -> 删除
  const addRes = await membersPOST(
    new Request("http://localhost/api/factory/members", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: customBossCookie },
      body: JSON.stringify({ username: "muyu_qc_new", displayName: "质检员·李工", role: "estimator", password: "NewMember2026!" }),
    }),
  );
  assert.equal(addRes.status, 201);
  const added = await addRes.json();
  assert.equal(added.initialCredentials.username, "muyu_qc_new");
  const newCookie = await signInCookie("muyu_qc_new", "NewMember2026!");
  assert.equal((await factoryMeGET(new Request("http://localhost/api/factory/me", { headers: { cookie: newCookie } }))).status, 200);

  const patchRole = await memberPATCH(
    new Request(`http://localhost/api/factory/members/${added.member.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: customBossCookie },
      body: JSON.stringify({ role: "production", status: "disabled" }),
    }),
    { params: Promise.resolve({ memberId: added.member.id }) },
  );
  assert.equal(patchRole.status, 200);
  // 停用后会话立即失去工厂访问权限
  assert.equal((await factoryMeGET(new Request("http://localhost/api/factory/me", { headers: { cookie: newCookie } }))).status, 403);

  assert.equal(
    (await memberDELETE(
      new Request(`http://localhost/api/factory/members/${added.member.id}`, { method: "DELETE", headers: { cookie: customBossCookie } }),
      { params: Promise.resolve({ memberId: added.member.id }) },
    )).status,
    200,
  );

  // 工厂档案编辑
  const profRes = await profilePATCH(
    new Request("http://localhost/api/factory/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: customBossCookie },
      body: JSON.stringify({ leadDays: 16, moqCny: 12000, supportedPorts: ["SG", "AU", "US"] }),
    }),
  );
  assert.equal(profRes.status, 200);
  const profJson = await profRes.json();
  assert.equal(profJson.factory.leadDays, 16);
  assert.equal(profJson.factory.moqCny, 12000);
});

test("Strict cross-factory tenant isolation: Factory A cannot read/mutate Factory B's members, orders, cutlists or RFQs", async () => {
  ensureDemoFactoryAccounts();
  const facACookie = await signInCookie("foshan_boss");
  const facBCookie = await signInCookie("foshan_b_boss");

  // 工厂 A 看不到工厂 B 的订单，反之亦然
  const deskA = await (await factoryDeskGET(new Request("http://localhost/api/factory/desk", { headers: { cookie: facACookie } }))).json();
  const deskB = await (await factoryDeskGET(new Request("http://localhost/api/factory/desk", { headers: { cookie: facBCookie } }))).json();
  assert.ok(deskA.desk.orders.some((o: { id: string }) => o.id === "ord_muyu_sg_01"));
  assert.ok(!deskA.desk.orders.some((o: { id: string }) => o.id === "ord_jiangxin_au_01"));
  assert.ok(deskB.desk.orders.some((o: { id: string }) => o.id === "ord_jiangxin_au_01"));
  assert.ok(!deskB.desk.orders.some((o: { id: string }) => o.id === "ord_muyu_sg_01"));

  // 工厂 A 尝试读取/修改工厂 B 的成员 -> 404
  const membersB = (await (await membersGET(new Request("http://localhost/api/factory/members", { headers: { cookie: facBCookie } }))).json()).members;
  const bMemberId = membersB[0].id as string;
  assert.equal(
    (await memberPATCH(
      new Request(`http://localhost/api/factory/members/${bMemberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: facACookie },
        body: JSON.stringify({ title: "越权篡改" }),
      }),
      { params: Promise.resolve({ memberId: bMemberId }) },
    )).status,
    404,
  );
  assert.equal(
    (await memberDELETE(
      new Request(`http://localhost/api/factory/members/${bMemberId}`, { method: "DELETE", headers: { cookie: facACookie } }),
      { params: Promise.resolve({ memberId: bMemberId }) },
    )).status,
    404,
  );

  // 工厂 A 尝试推进工厂 B 的订单或下载工厂 B 的开料单 -> 404
  assert.equal(
    (await orderStagePOST(
      new Request("http://localhost/api/factory/orders/ord_jiangxin_au_01/stage", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: facACookie },
        body: JSON.stringify({ stage: "shipped", note: "跨厂越权" }),
      }),
      { params: Promise.resolve({ orderId: "ord_jiangxin_au_01" }) },
    )).status,
    404,
  );
  assert.equal(
    (await orderCutlistGET(
      new Request("http://localhost/api/factory/orders/ord_jiangxin_au_01/cutlist", { headers: { cookie: facACookie } }),
      { params: Promise.resolve({ orderId: "ord_jiangxin_au_01" }) },
    )).status,
    404,
  );

  // 工厂 B 尝试给属于工厂 A 的询价单报价 -> 404/403
  const { design } = await store.createHome({ name: "隔离询价测", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" });
  const d = (await store.updateDesign(design.id, (x) => ({ ...x, placements: [mkPlacement("x1", "TBL-COF-OAK")] })))!;
  const mulinRfq = buildRfqs(d).find((r) => r.factory === "Shunde Mulin Furniture")!;
  store.rfqToken(d.id, mulinRfq.no, snapshotRfq(mulinRfq, "SG"));

  const crossRfqRes = await rfqQuotePOST(
    new Request(`http://localhost/api/factory/rfq/${encodeURIComponent(mulinRfq.no)}/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: facBCookie },
      body: JSON.stringify({ lines: [{ itemId: "TBL-COF-OAK", unitCny: 800 }] }),
    }),
    { params: Promise.resolve({ rfqNo: mulinRfq.no }) },
  );
  assert.ok(crossRfqRes.status === 403 || crossRfqRes.status === 404, `expected 403/404, got ${crossRfqRes.status}`);
});
