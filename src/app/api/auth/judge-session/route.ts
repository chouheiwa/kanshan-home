// POST /api/auth/judge-session
// 已按产品要求默认关闭（返回 HTTP 403 JUDGE_PASSWORDLESS_DISABLED），所有 2C 用户与评委均须使用知乎 OAuth 登录。
// 仅当本地 E2E 测试环境显式设置 ALLOW_E2E_JUDGE_SESSION=1 时开放隔离沙盒会话签发（生产环境严禁开启）。
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  createAuthSession,
  createIsolatedJudgeUser,
  isFactoryOnlyUser,
  isJudgeUser,
  resolveAuthSession,
  withAuthCookie,
} from "@/lib/auth";
import { createJudgeDemoFactoryOrder, ensureDemoFactoryAccounts } from "@/lib/factoryAuth";
import {
  claimAnonymousHomesForUser,
  cloneHome,
  createHome,
  listHomes,
  maybeCleanupStaleJudgeAccounts,
  updateDesign,
  updateHome,
} from "@/lib/home/store";
import type { Placement } from "@/lib/home/types";
import { runTool } from "@/lib/agent/tools";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { readBody } from "@/lib/requestBody";
import { readSessionId } from "@/lib/session";

const FALLBACK_SG_PLACEMENTS: Placement[] = [
  { uid: "j_sof_1", itemId: "SOF-JP-3", roomId: "living", x: 1.8, z: 1.1, rot: 0 },
  { uid: "j_cof_1", itemId: "TBL-COF-OAK", roomId: "living", x: 1.8, z: 2.1, rot: 0 },
  { uid: "j_tv_1", itemId: "CAB-TV-OAK", roomId: "living", x: 1.8, z: 3.2, rot: 0 },
  { uid: "j_din_1", itemId: "TBL-DIN-4", roomId: "living", x: 4.0, z: 1.6, rot: 0 },
  { uid: "j_bed_1", itemId: "BED-Q-OAK", roomId: "master", x: 2.0, z: 1.8, rot: 0 },
  { uid: "j_ns_1", itemId: "NS-OAK", roomId: "master", x: 0.7, z: 1.0, rot: 0 },
  { uid: "j_wdr_1", itemId: "WDR-2D-OAK", roomId: "master", x: 3.4, z: 0.9, rot: 0 },
];

export async function POST(req: Request) {
  if (process.env.ALLOW_E2E_JUDGE_SESSION !== "1") {
    return NextResponse.json(
      { error: "已关闭评委免密通道，请使用知乎账号登录。", code: "JUDGE_PASSWORDLESS_DISABLED" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const blocked = limited([LIMITS.judge, clientKey(req)]);
  if (blocked) return blocked;

  try {
    maybeCleanupStaleJudgeAccounts(24);
  } catch {
    // Best-effort background cleanup must never block judge session creation
  }

  let body: Record<string, unknown> = {};
  try {
    const raw = await readBody(req, 4096);
    if (raw.length > 0) {
      const parsed = JSON.parse(raw.toString("utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    }
  } catch {
    // Allow empty/non-JSON body for 1-click button compatibility
  }

  ensureDemoFactoryAccounts();

  const existingUser = resolveAuthSession(req);
  const forceNewJudge = body.forceNewJudge === true;
  const preserveOfficialSession = Boolean(
    existingUser && !isJudgeUser(existingUser) && !isFactoryOnlyUser(existingUser) && !forceNewJudge,
  );

  const allocated = preserveOfficialSession
    ? { user: existingUser!, suffix: crypto.randomBytes(4).toString("hex") }
    : createIsolatedJudgeUser();
  const { user, suffix } = allocated;
  const tag = suffix.toUpperCase();
  const today = new Date().toISOString().slice(0, 10);

  // 优先克隆已预热的 SG 登加四房示范屋；若新库尚未运行 seed-showcase，则即时创建一套完整的登加四房样本屋
  const allHomes = await listHomes();
  const requestedHomeId = typeof body.homeId === "string" ? body.homeId : "";
  const demoSource =
    (requestedHomeId ? allHomes.find((h) => h.id === requestedHomeId && h.isDemo) : undefined) ??
    allHomes.find((h) => h.isDemo && h.market === "SG" && h.estateId === "sg-tengah-a") ??
    allHomes.find((h) => h.isDemo && h.market === "SG") ??
    allHomes.find((h) => h.isDemo);

  let homeId: string;
  let designId: string;

  if (demoSource) {
    const cloned = await cloneHome(demoSource.id, undefined, user.id);
    if (!cloned) {
      return Response.json({ error: "无法克隆示范屋，请稍后重试。" }, { status: 500 });
    }
    const baseName = (demoSource.name || "登加 BTO 四房式").replace(/^示范\s*·\s*/, "").slice(0, 42);
    await updateHome(cloned.home.id, (h) => ({
      ...h,
      name: preserveOfficialSession ? `${baseName}（AI 实测）` : `${baseName}（评委 ${tag}）`,
      userId: user.id,
    }));
    await updateDesign(cloned.design.id, (d) => ({
      ...d,
      messages: [],
      order: { deposit: today, production: today },
    }));
    homeId = cloned.home.id;
    designId = cloned.design.id;
  } else {
    const created = await createHome({
      name: preserveOfficialSession ? "登加 BTO 四房式（AI 实测）" : `登加 BTO 四房式（评委 ${tag}）`,
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId: "sg-tengah-a",
      project: "Tengah BTO",
      title: preserveOfficialSession ? "日系原木 · 真实 AI 体验方案" : "日系原木 · 评委独立体验方案",
      userId: user.id,
    });
    const autoCtx = { design: structuredClone(created.design), zhihuCalls: 2 };
    await runTool("auto_furnish", {}, autoCtx);
    const placements = autoCtx.design.placements.length ? autoCtx.design.placements : structuredClone(FALLBACK_SG_PLACEMENTS);
    await updateDesign(created.design.id, (d) => ({
      ...d,
      placements,
      messages: [],
      order: { deposit: today, production: today },
    }));
    homeId = created.home.id;
    designId = created.design.id;
  }

  const { orderId } = createJudgeDemoFactoryOrder(designId, suffix);

  // 认领当前浏览器已编辑的匿名体验屋，避免在 AuthModal 内一键评委登录后原位续跑 404
  const sid = readSessionId(req);
  const claimedHomesCount = sid ? claimAnonymousHomesForUser(sid, user.id) : 0;

  const payload = Response.json(
    {
      ok: true,
      preservedSession: preserveOfficialSession,
      claimedHomesCount,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
      },
      homeId,
      designId,
      orderId,
    },
    {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    },
  );

  if (preserveOfficialSession) {
    return payload;
  }

  const { token } = createAuthSession(user.id, true);
  return withAuthCookie(payload, token, true, req);
}
