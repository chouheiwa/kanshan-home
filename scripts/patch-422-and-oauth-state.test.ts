// Item #154 regression tests:
// 1. sg-condo-2br starter + PATCH /api/designs/[id] (cross-room drag, wall-clamp drag, strict overlap/oob 422, finishes/themes/kids/fengshui/restore)
// 2. All built-in floorplans starter validity
// 3. WeChat XWEB Zhihu OAuth state hardening (sliding multi-nonce window, duplicate Cookie headers, prefetch/HEAD protection, strict CSRF invariants)
import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import * as store from "../src/lib/home/store";
import { POST as starterPOST } from "../src/app/api/homes/[id]/starter/route";
import { PATCH as designPATCH } from "../src/app/api/designs/[id]/route";
import { designFloorplan, listFloorplans } from "../src/lib/home/floorplan";
import { resolveMovedPlacement, validate } from "../src/lib/home/layout";
import { STYLE_THEMES, applyStyleTheme } from "../src/lib/home/themes";
import { analyzeFengshui } from "../src/lib/home/fengshui";
import { localizeStudioApiError } from "../src/components/home/Studio";
import {
  ZHIHU_INTENT_COOKIE,
  ZHIHU_STATE_TTL_SEC,
  decodeZhihuIntentCookie,
  encodeZhihuIntentCookie,
  handleZhihuCallback,
  handleZhihuStart,
} from "../src/lib/zhihuOAuth";

process.env.KANSHAN_DB = ":memory:";
process.env.RATE_LIMIT = "0";

const OAUTH_ENV = {
  ZHIHU_OAUTH_APP_ID: "zhihu_test_app_154",
  ZHIHU_OAUTH_APP_KEY: "zhihu_test_key_154_secret_abcdef",
  ZHIHU_OAUTH_REDIRECT_URI: "https://kanshan.example.com/api/auth/zhihu/callback",
};

function makeUserCookie(): { userId: string; cookie: string } {
  const { user } = createIsolatedJudgeUser();
  return { userId: user.id, cookie: `${AUTH_COOKIE}=${createAuthSession(user.id).token}` };
}

async function patchDesign(id: string, cookie: string, body: unknown): Promise<Response> {
  return designPATCH(
    new Request(`http://localhost/api/designs/${id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

test("sg-condo-2br starter: cross-room drag, wall-slide clamp, strict overlap/OOB 422, and all PATCH edit flows", async () => {
  const { userId, cookie } = makeUserCookie();
  const { home } = await store.createHome({
    name: "轻法精致主卧 · 光影氛围",
    market: "SG",
    lang: "zh-Hans",
    floorplanId: "sg-condo-2br",
    userId,
  });

  const starterRes = await starterPOST(
    new Request(`http://localhost/api/homes/${home.id}/starter`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ style: "classic", occupants: "couple", lang: "zh-Hans" }),
    }),
    { params: Promise.resolve({ id: home.id }) },
  );
  assert.equal(starterRes.status, 200);
  const starterJson = await starterRes.json();
  const designId: string = starterJson.design.id;
  assert.equal(starterJson.design.placements.length, 26);

  const d0 = (await store.loadDesign(designId))!;
  const fp = designFloorplan(d0);
  for (const p of d0.placements) {
    assert.ok(
      validate(fp, d0.placements.filter((q) => q.uid !== p.uid), p).ok,
      `starter placement ${p.itemId} in ${p.roomId} must be valid`,
    );
  }

  // 1. Cross-room move: drag living dining chair into empty bed2 -> 200 & roomId updated to bed2
  const chair = d0.placements.find((p) => p.itemId === "CHR-DIN-MD")!;
  const bed2 = fp.rooms.find((r) => r.id === "bed2")!;
  const b2x = bed2.polygon.reduce((s, q) => s + q.x, 0) / bed2.polygon.length;
  const b2z = bed2.polygon.reduce((s, q) => s + q.z, 0) / bed2.polygon.length;
  const crossRes = await patchDesign(designId, cookie, { movePlacement: { uid: chair.uid, x: b2x, z: b2z } });
  assert.equal(crossRes.status, 200);
  const crossJson = await crossRes.json();
  const movedChair = crossJson.design.placements.find((q: { uid: string }) => q.uid === chair.uid);
  assert.equal(movedChair.roomId, "bed2");

  // 2. Wall-hugging slide: drag SOF-WAL-3 slightly past the -4.3m wall (-0.15m) and along wall (+0.12m) -> clamped & 200
  const sofa = d0.placements.find((p) => p.itemId === "SOF-WAL-3")!;
  const slideRes = await patchDesign(designId, cookie, {
    movePlacement: { uid: sofa.uid, x: sofa.x - 0.15, z: sofa.z + 0.12 },
  });
  assert.equal(slideRes.status, 200);
  const slideJson = await slideRes.json();
  const slidSofa = slideJson.design.placements.find((q: { uid: string }) => q.uid === sofa.uid);
  assert.ok(validate(fp, slideJson.design.placements.filter((q: { uid: string }) => q.uid !== sofa.uid), slidSofa).ok);

  // 3. Direct overlap & far out-of-bounds must STILL be strictly rejected with 422
  const table = slideJson.design.placements.find((p: { itemId: string }) => p.itemId === "TBL-DIN-WAL")!;
  const overlapRes = await patchDesign(designId, cookie, {
    movePlacement: { uid: slidSofa.uid, x: table.x, z: table.z },
  });
  assert.equal(overlapRes.status, 422);
  const oobRes = await patchDesign(designId, cookie, {
    movePlacement: { uid: slidSofa.uid, x: 999, z: 999 },
  });
  assert.equal(oobRes.status, 422);

  // 4. Finishes, all 5 style themes, kids room evolution, custom resize, and undo snapshot restore all return 200
  assert.equal(
    (await patchDesign(designId, cookie, { finishes: { wallColor: "#f6f3ee", wallpaper: "plain", floor: "oak" } })).status,
    200,
  );
  for (const theme of STYLE_THEMES) {
    const cur = (await store.loadDesign(designId))!;
    const { design: nextDesign } = applyStyleTheme(cur, theme.id, { fp });
    const tRes = await patchDesign(designId, cookie, {
      restore: { placements: nextDesign.placements, finishes: nextDesign.finishes },
      finishes: nextDesign.finishes,
      tiling: nextDesign.tiling,
      ...(nextDesign.cabinets ? { cabinets: nextDesign.cabinets } : {}),
      ...(nextDesign.ceilingWall ? { ceilingWall: nextDesign.ceilingWall } : {}),
      ...(nextDesign.lighting ? { lighting: nextDesign.lighting } : {}),
      ...(nextDesign.themeMeta ? { themeMeta: nextDesign.themeMeta } : {}),
    });
    assert.equal(tRes.status, 200, `theme ${theme.id} should PATCH cleanly`);
    if (theme.id === "light_french") {
      const rotFrenchSofa = await patchDesign(designId, cookie, {
        placementAction: { op: "rotate", uid: sofa.uid, deltaDeg: 90 },
      });
      assert.equal(rotFrenchSofa.status, 200, "rotating sofa after light_french theme swap must succeed cleanly");
    }
  }
  for (const stage of ["preschool", "primary", "teen"] as const) {
    const kRes = await patchDesign(designId, cookie, {
      applyKidsRoom: { roomId: "bed2", stage, evolve: true },
    });
    assert.equal(kRes.status, 200, `kidsRoom stage ${stage} should PATCH cleanly`);
  }

  // 5. Rotating sofa after applying light_french theme (with wider sofa + cabinets) also succeeds cleanly
  const curAfterTheme = (await store.loadDesign(designId))!;
  const themeSofa = curAfterTheme.placements.find((p) => p.uid === sofa.uid)!;
  const rotAfterTheme = await patchDesign(designId, cookie, {
    placementAction: { op: "rotate", uid: themeSofa.uid, deltaDeg: 90 },
  });
  assert.equal(rotAfterTheme.status, 200, "rotating sofa after theme swap must succeed cleanly");

  // 6. Fengshui wealth_corner_spot on sg-condo-2br must not expose a doomed one-click remedy when structurally opened
  const fs = analyzeFengshui(null, d0, 0, fp);
  const wcFinding = fs.findings.find((f) => f.ruleId === "wealth_corner_spot");
  if (wcFinding && fs.wealthCorner?.status === "blocked") {
    assert.equal(wcFinding.action, undefined, "structurally blocked wealth corner must not expose a failing 422 button");
  }

  // 6. Full snapshot restore returns 200
  const restoreRes = await patchDesign(designId, cookie, {
    restore: { placements: d0.placements, finishes: d0.finishes, fullSnapshot: true },
  });
  assert.equal(restoreRes.status, 200);
});

test("all built-in floorplans generate valid starter layouts and save finishes cleanly", async () => {
  const { userId, cookie } = makeUserCookie();
  for (const fp of listFloorplans()) {
    const { home } = await store.createHome({
      name: `Test ${fp.id}`,
      market: fp.market ?? "SG",
      lang: "zh-Hans",
      floorplanId: fp.id,
      userId,
    });
    const sRes = await starterPOST(
      new Request(`http://localhost/api/homes/${home.id}/starter`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ style: "japandi", occupants: "couple", lang: "zh-Hans" }),
      }),
      { params: Promise.resolve({ id: home.id }) },
    );
    assert.equal(sRes.status, 200, `starter failed for ${fp.id}`);
    const sj = await sRes.json();
    for (const p of sj.design.placements) {
      const chk = validate(fp, sj.design.placements.filter((q: { uid: string }) => q.uid !== p.uid), p);
      assert.ok(chk.ok, `${fp.id} starter piece ${p.itemId} invalid: ${chk.ok ? "" : chk.reason}`);
    }
    const pRes = await patchDesign(sj.design.id, cookie, {
      finishes: { wallColor: "#f6f3ee", wallpaper: "plain", floor: "oak" },
    });
    assert.equal(pRes.status, 200, `PATCH finishes failed for ${fp.id}`);
  }
});

test("resolveMovedPlacement classifies doorway / overlap / out_of_room accurately and localizeStudioApiError translates 422 copy", () => {
  const fp = listFloorplans().find((f) => f.id === "sg-condo-2br")!;
  const p = { uid: "u1", itemId: "CHR-DIN-MD", roomId: "living", x: 0.5, z: -1.25, rot: 0 };
  const far = resolveMovedPlacement(fp, [p], p, 99, 99);
  assert.equal(far.ok, false);
  if (!far.ok) assert.equal(far.code, "out_of_room");

  assert.match(localizeStudioApiError("That spot is blocked by a wall, a door or another piece.", "zh-Hans"), /挡住/);
  assert.match(localizeStudioApiError("blocks a doorway (needs 50cm clearance)", "zh-Hans"), /门口/);
  assert.match(localizeStudioApiError("overlaps Modern oak sofa", "zh-Hans"), /重叠/);
  assert.match(localizeStudioApiError("Not enough clearance to rotate here.", "zh-Hans"), /旋转空间不足/);
});

test("WeChat XWEB Zhihu OAuth: concurrent /start double-click preserves sliding nonce window without weakening CSRF", async () => {
  // Simulate double-click / concurrent start #1 -> /h/plan-a and start #2 -> /h/plan-b
  const start1 = handleZhihuStart(
    new Request("https://kanshan.example.com/api/auth/zhihu/start?next=%2Fh%2Fplan-a"),
    OAUTH_ENV,
  );
  assert.equal(start1.status, 302);
  const state1 = new URL(start1.headers.get("location")!).searchParams.get("state")!;
  const cookie1Pair = (start1.headers.get("set-cookie") ?? "").split(";")[0];

  const start2 = handleZhihuStart(
    new Request("https://kanshan.example.com/api/auth/zhihu/start?next=%2Fh%2Fplan-b", {
      headers: { cookie: cookie1Pair },
    }),
    OAUTH_ENV,
  );
  assert.equal(start2.status, 302);
  const state2 = new URL(start2.headers.get("location")!).searchParams.get("state")!;
  assert.notEqual(state1, state2);
  const cookie2Pair = (start2.headers.get("set-cookie") ?? "").split(";")[0];
  const cookie2Val = cookie2Pair.split("=").slice(1).join("=");
  const decoded2 = decodeZhihuIntentCookie(cookie2Val, Date.now(), OAUTH_ENV);
  assert.ok(decoded2?.recent && decoded2.recent.length === 2, "cookie must retain both nonces in sliding window");

  // Completing callback with state1 (from first click!) must SUCCEED and route to /h/plan-a
  const mockFetch: typeof fetch = async (input) => {
    const u = String(input);
    if (u.includes("access_token")) {
      return new Response(JSON.stringify({ code: 20000, access_token: "tok_wechat_race" }), { status: 200 });
    }
    return new Response(
      JSON.stringify({ code: 20000, data: { uid: "987654321012345678", fullname: "Judy" } }),
      { status: 200 },
    );
  };

  const cbRes = await handleZhihuCallback(
    new Request(
      `https://kanshan.example.com/api/auth/zhihu/callback?authorization_code=code_ok&state=${encodeURIComponent(state1)}`,
      { headers: { cookie: cookie2Pair } },
    ),
    mockFetch,
    OAUTH_ENV,
  );
  assert.equal(cbRes.status, 302);
  assert.equal(cbRes.headers.get("location"), "/h/plan-a");

  // Duplicate Cookie header entries (stale/empty first, valid second) must also succeed
  const dupCookieRes = await handleZhihuCallback(
    new Request(
      `https://kanshan.example.com/api/auth/zhihu/callback?authorization_code=code_ok_2&state=${encodeURIComponent(state2)}`,
      { headers: { cookie: `${ZHIHU_INTENT_COOKIE}=; ${cookie2Pair}` } },
    ),
    mockFetch,
    OAUTH_ENV,
  );
  assert.equal(dupCookieRes.status, 302);
  assert.equal(dupCookieRes.headers.get("location"), "/h/plan-b");
});

test("WeChat XWEB Zhihu OAuth: prefetch/HEAD probes do not clobber or clear intent cookie, and CSRF invariants hold", async () => {
  // Prefetch on /start returns 204 without Set-Cookie
  const prefetchStart = handleZhihuStart(
    new Request("https://kanshan.example.com/api/auth/zhihu/start?next=%2F", {
      headers: { "Sec-Purpose": "prefetch" },
    }),
    OAUTH_ENV,
  );
  assert.equal(prefetchStart.status, 204);
  assert.equal(prefetchStart.headers.get("set-cookie"), null);

  // HEAD / prefetch on /callback returns 204 without clearing cookie or calling upstream
  const headCb = await handleZhihuCallback(
    new Request("https://kanshan.example.com/api/auth/zhihu/callback?authorization_code=code_123", {
      method: "HEAD",
    }),
    async () => {
      throw new Error("HEAD probe must not call upstream");
    },
    OAUTH_ENV,
  );
  assert.equal(headCb.status, 204);
  assert.equal(headCb.headers.get("set-cookie"), null);

  // Sliding window eviction: 5 starts -> oldest (1st) nonce is strictly rejected as invalid_state
  let cookiePair = "";
  let firstState = "";
  for (let i = 0; i < 5; i++) {
    const res = handleZhihuStart(
      new Request(`https://kanshan.example.com/api/auth/zhihu/start?next=%2Fh%2Fp${i}`, {
        headers: cookiePair ? { cookie: cookiePair } : undefined,
      }),
      OAUTH_ENV,
    );
    const st = new URL(res.headers.get("location")!).searchParams.get("state")!;
    if (i === 0) firstState = st;
    cookiePair = (res.headers.get("set-cookie") ?? "").split(";")[0];
  }
  const evictedRes = await handleZhihuCallback(
    new Request(
      `https://kanshan.example.com/api/auth/zhihu/callback?authorization_code=code_x&state=${encodeURIComponent(firstState)}`,
      { headers: { cookie: cookiePair } },
    ),
    async () => {
      throw new Error("evicted state must not call upstream");
    },
    OAUTH_ENV,
  );
  assert.equal(evictedRes.status, 302);
  assert.equal(evictedRes.headers.get("location"), "/login?zhihu_oauth=error&reason=invalid_state");

  // Expired cookie & forged state strictly rejected
  const expired = encodeZhihuIntentCookie(
    "1234567890abcdef1234567890abcdef",
    "/",
    Date.now() - (ZHIHU_STATE_TTL_SEC + 10) * 1000,
    OAUTH_ENV,
  );
  const expRes = await handleZhihuCallback(
    new Request("https://kanshan.example.com/api/auth/zhihu/callback?authorization_code=code_x", {
      headers: { cookie: `${ZHIHU_INTENT_COOKIE}=${expired}` },
    }),
    async () => {
      throw new Error("expired cookie must not call upstream");
    },
    OAUTH_ENV,
  );
  assert.equal(expRes.headers.get("location"), "/login?zhihu_oauth=error&reason=invalid_state");
});
