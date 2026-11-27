// POST /api/auth/judge-session
// 评委一键生成完全隔离的独立体验账号（judge_<8-hex>）：
// 1. 创建随机强密码账号并种入 HttpOnly kanshan_auth 会话 Cookie；
// 2. 自动克隆官方新加坡登加 HDB 示范屋到该评委名下（独立 user_id、独立对话与限额）；
// 3. 在佛山木语厂为该方案生成专属演示排产单（ord_judge_<8-hex>，初始阶段 cutting），多评委并发零冲突。
import { createAuthSession, createIsolatedJudgeUser, withAuthCookie } from "@/lib/auth";
import { createJudgeDemoFactoryOrder, ensureDemoFactoryAccounts } from "@/lib/factoryAuth";
import { cloneHome, createHome, listHomes, updateDesign, updateHome } from "@/lib/home/store";
import type { Placement } from "@/lib/home/types";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";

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
  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;

  ensureDemoFactoryAccounts();
  const { user, suffix } = createIsolatedJudgeUser();
  const tag = suffix.toUpperCase();
  const today = new Date().toISOString().slice(0, 10);

  // 优先克隆已预热的 SG 登加四房示范屋；若新库尚未运行 seed-showcase，则即时创建一套完整的登加四房样本屋
  const allHomes = await listHomes();
  const demoSource =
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
      name: `${baseName}（评委 ${tag}）`,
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
      name: `登加 BTO 四房式（评委 ${tag}）`,
      market: "SG",
      lang: "zh-Hans",
      floorplanId: "sg-hdb-4rm",
      estateId: "sg-tengah-a",
      project: "Tengah BTO",
      title: "日系原木 · 评委独立体验方案",
      userId: user.id,
      initialPlacements: structuredClone(FALLBACK_SG_PLACEMENTS),
    });
    await updateDesign(created.design.id, (d) => ({
      ...d,
      messages: [],
      order: { deposit: today, production: today },
    }));
    homeId = created.home.id;
    designId = created.design.id;
  }

  const { orderId } = createJudgeDemoFactoryOrder(designId, suffix);
  const { token } = createAuthSession(user.id, true);

  return withAuthCookie(
    Response.json(
      {
        ok: true,
        user: {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
        },
        homeId,
        designId,
        orderId,
      },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      },
    ),
    token,
    true,
    req,
  );
}
