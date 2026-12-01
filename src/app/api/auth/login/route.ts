import { authenticateUser, createAuthSession, isJudgeUser, resolveAuthSession, withAuthCookie } from "@/lib/auth";
import { ensureDemoFactoryAccounts, resolveFactorySessionFromUser } from "@/lib/factoryAuth";
import { object } from "@/lib/home/importPlan";
import { claimAnonymousHomesForUser, migrateJudgeHomesToUser } from "@/lib/home/store";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { readBody } from "@/lib/requestBody";
import { readSessionId } from "@/lib/session";

export async function POST(req: Request) {
  const blocked = limited([LIMITS.auth, clientKey(req)]);
  if (blocked) return blocked;
  ensureDemoFactoryAccounts();
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  const remember = body.remember === true;
  const requireFactory = body.requireFactory === true;
  if (!username.trim() || !password) {
    return Response.json({ error: "Please enter your username and password." }, { status: 400 });
  }
  const user = authenticateUser(username, password);
  if (!user) {
    return Response.json({ error: "Invalid username or password." }, { status: 401 });
  }
  const factorySession = resolveFactorySessionFromUser(user);
  // 工厂 Tab 登录误登普通业主号：直接返回 403，绝不签发 kanshan_auth Cookie、不认领匿名房
  if (requireFactory && !factorySession) {
    return Response.json(
      {
        error: "该账号未绑定合作工厂，请使用工厂账号登录或切换至「新厂入驻注册」。",
        code: "NOT_FACTORY_MEMBER",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const prevUser = resolveAuthSession(req);
  const sid = readSessionId(req);
  const anonClaimed = sid ? claimAnonymousHomesForUser(sid, user.id) : 0;
  const migratedHomesCount =
    prevUser && isJudgeUser(prevUser) && prevUser.id !== user.id
      ? migrateJudgeHomesToUser(prevUser.id, user.id)
      : 0;
  const claimedHomesCount = anonClaimed + migratedHomesCount;
  const { token } = createAuthSession(user.id, remember);
  return withAuthCookie(
    Response.json({
      user,
      factory: factorySession
        ? { id: factorySession.factory.id, name: factorySession.factory.name, role: factorySession.member.role }
        : null,
      claimedHomesCount,
      migratedHomesCount,
    }),
    token,
    remember,
    req,
  );
}
