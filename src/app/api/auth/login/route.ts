import { authenticateUser, createAuthSession, withAuthCookie } from "@/lib/auth";
import { ensureDemoFactoryAccounts, resolveFactorySessionFromUser } from "@/lib/factoryAuth";
import { object } from "@/lib/home/importPlan";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { readBody } from "@/lib/requestBody";

export async function POST(req: Request) {
  const blocked = limited([LIMITS.auth, clientKey(req)]);
  if (blocked) return blocked;
  ensureDemoFactoryAccounts();
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid request.", code: "INVALID_REQUEST" }, { status: 400 });
  }
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  const remember = body.remember === true;
  if (!username.trim() || !password) {
    return Response.json(
      { error: "Please enter your username and password.", code: "MISSING_CREDENTIALS" },
      { status: 400 },
    );
  }
  const user = authenticateUser(username, password);
  if (!user) {
    return Response.json(
      { error: "Invalid username or password.", code: "INVALID_CREDENTIALS" },
      { status: 401 },
    );
  }
  const factorySession = resolveFactorySessionFromUser(user);
  // 2C 业主端彻底收敛为知乎 OAuth；账号密码登录严格仅限活跃的佛山合作工厂（2B）成员
  if (!factorySession) {
    return Response.json(
      {
        error: "业主端请使用知乎账号登录；账号密码登录仅限佛山合作工厂（2B）",
        code: "OWNER_PASSWORD_LOGIN_DISABLED",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const { token } = createAuthSession(user.id, remember);
  return withAuthCookie(
    Response.json({
      user,
      factory: {
        id: factorySession.factory.id,
        name: factorySession.factory.name,
        role: factorySession.member.role,
      },
      claimedHomesCount: 0,
      migratedHomesCount: 0,
    }),
    token,
    remember,
    req,
  );
}
