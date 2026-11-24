process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

import test from "node:test";
import assert from "node:assert/strict";
import { cloneHome, createHome, listHomes, loadDesign, saveDesign } from "../src/lib/home/store";
import { GET as getHomes, POST as postHome } from "../src/app/api/homes/route";
import { GET as getHome, PATCH as patchHome, DELETE as deleteHomeRoute } from "../src/app/api/homes/[id]/route";
import { POST as postClone } from "../src/app/api/homes/[id]/clone/route";
import { PATCH as patchDesign, DELETE as deleteDesignRoute } from "../src/app/api/designs/[id]/route";
import { POST as postChat } from "../src/app/api/designs/[id]/chat/route";

test("SANDBOX_MODE=1 isolates visitors by anonymous cookie and exposes official demo homes", async () => {
  const prev = process.env.SANDBOX_MODE;
  process.env.SANDBOX_MODE = "1";
  try {
    // 1. 种入一套官方示范屋
    const demo = await createHome({ name: "Official Demo Flat", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm", isDemo: true });
    const d0 = (await loadDesign(demo.design.id))!;
    d0.placements = [{ uid: "p1", itemId: "SOF-JP-3", roomId: "living", x: 2.0, z: 0.5, rot: 0 }];
    await saveDesign(d0);

    // 2. 访客 A 首次访问 GET /api/homes → 拿 cookie，只看到官方示范屋
    const rA1 = await getHomes(new Request("http://localhost/api/homes"));
    const cookieA = rA1.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.match(cookieA, /^kanshan_sid=[a-f0-9]{32}$/);
    const jA1 = (await rA1.json()) as { homes: { id: string; isDemo?: boolean }[]; sandbox: boolean };
    assert.equal(jA1.sandbox, true);
    assert.ok(jA1.homes.some((h) => h.id === demo.home.id && h.isDemo));

    // 3. 访客 A 创建自己的房屋
    const rCreateA = await postHome(new Request("http://localhost/api/homes", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({ name: "Visitor A Flat", market: "SG", lang: "zh-Hans", floorplanId: "sg-hdb-4rm" }),
    }));
    const createdA = (await rCreateA.json()) as { home: { id: string } };

    // 4. 访客 B 访问 → 看不到访客 A 的房屋，但能看到官方示范屋
    const rB = await getHomes(new Request("http://localhost/api/homes"));
    const cookieB = rB.headers.get("set-cookie")?.split(";")[0] ?? "";
    assert.notEqual(cookieA, cookieB);
    const jB = (await rB.json()) as { homes: { id: string }[] };
    assert.ok(!jB.homes.some((h) => h.id === createdA.home.id), "Visitor B must not see Visitor A's home");
    assert.ok(jB.homes.some((h) => h.id === demo.home.id), "Visitor B should see demo home");

    // 5. 访客 B 一键克隆示范屋 → 拥有独立副本且保留摆放，isDemo=false
    const rClone = await postClone(new Request(`http://localhost/api/homes/${demo.home.id}/clone`, {
      method: "POST",
      headers: { Cookie: cookieB },
    }), { params: Promise.resolve({ id: demo.home.id }) });
    assert.equal(rClone.status, 200);
    const cloned = (await rClone.json()) as { home: { id: string; isDemo?: boolean }; design: { id: string; placements: unknown[] } };
    assert.notEqual(cloned.home.id, demo.home.id);
    assert.equal(cloned.home.isDemo, undefined);
    assert.equal(cloned.design.placements.length, 1);

    // 6. 访客 A 仍看不到访客 B 克隆出的副本
    const jA2 = (await (await getHomes(new Request("http://localhost/api/homes", { headers: { Cookie: cookieA } }))).json()) as { homes: { id: string }[] };
    assert.ok(jA2.homes.some((h) => h.id === createdA.home.id));
    assert.ok(!jA2.homes.some((h) => h.id === cloned.home.id));

    // 7. 权限隔离（P0-1）：官方示范屋只读（PATCH/DELETE/chat 返回 403），他人私有房屋读写/删/克隆全部返回 404
    const demoPatch = await patchHome(new Request(`http://localhost/api/homes/${demo.home.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json", Cookie: cookieB }, body: JSON.stringify({ name: "Hacked" }),
    }), { params: Promise.resolve({ id: demo.home.id }) });
    assert.equal(demoPatch.status, 403, "demo home PATCH must be rejected");

    const demoDel = await deleteHomeRoute(new Request(`http://localhost/api/homes/${demo.home.id}`, {
      method: "DELETE", headers: { Cookie: cookieB },
    }), { params: Promise.resolve({ id: demo.home.id }) });
    assert.equal(demoDel.status, 403, "demo home DELETE must be rejected");

    const demoChat = await postChat(new Request(`http://localhost/api/designs/${demo.design.id}/chat`, {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookieB }, body: JSON.stringify({ message: "hi" }),
    }), { params: Promise.resolve({ id: demo.design.id }) });
    assert.equal(demoChat.status, 403, "demo design chat must be rejected");

    const demoDesignPatch = await patchDesign(new Request(`http://localhost/api/designs/${demo.design.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json", Cookie: cookieB }, body: JSON.stringify({ title: "x" }),
    }), { params: Promise.resolve({ id: demo.design.id }) });
    assert.equal(demoDesignPatch.status, 403, "demo design PATCH must be rejected");

    const crossRead = await getHome(new Request(`http://localhost/api/homes/${createdA.home.id}`, {
      headers: { Cookie: cookieB },
    }), { params: Promise.resolve({ id: createdA.home.id }) });
    assert.equal(crossRead.status, 404, "Visitor B cannot read Visitor A's home");

    const crossDel = await deleteHomeRoute(new Request(`http://localhost/api/homes/${createdA.home.id}`, {
      method: "DELETE", headers: { Cookie: cookieB },
    }), { params: Promise.resolve({ id: createdA.home.id }) });
    assert.equal(crossDel.status, 404, "Visitor B cannot delete Visitor A's home");

    const crossClone = await postClone(new Request(`http://localhost/api/homes/${createdA.home.id}/clone`, {
      method: "POST", headers: { Cookie: cookieB },
    }), { params: Promise.resolve({ id: createdA.home.id }) });
    assert.equal(crossClone.status, 404, "Visitor B cannot clone Visitor A's private home");

    const crossDesignDel = await deleteDesignRoute(new Request(`http://localhost/api/designs/${cloned.design.id}`, {
      method: "DELETE", headers: { Cookie: cookieA },
    }), { params: Promise.resolve({ id: cloned.design.id }) });
    assert.equal(crossDesignDel.status, 404, "Visitor A cannot delete Visitor B's cloned design");
  } finally {
    if (prev === undefined) delete process.env.SANDBOX_MODE;
    else process.env.SANDBOX_MODE = prev;
  }
});

test("cloneHome returns null for unknown id and listHomes without filter returns all homes", async () => {
  assert.equal(await cloneHome("nonexistent1"), null);
  const all = await listHomes();
  assert.ok(all.length >= 2);
});
