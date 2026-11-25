import { authenticateUser, createAuthSession, withAuthCookie } from "@/lib/auth";
import { ensureDemoFactoryAccounts, resolveFactorySessionFromUser } from "@/lib/factoryAuth";
import { object } from "@/lib/home/importPlan";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { readBody } from "@/lib/requestBody";

export async function POST(req: Request) {
  const blocked = limited([LIMITS.create, clientKey(req)]);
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
  if (!username.trim() || !password) {
    return Response.json({ error: "Please enter your username and password." }, { status: 400 });
  }
  const user = authenticateUser(username, password);
  if (!user) {
    return Response.json({ error: "Invalid username or password." }, { status: 401 });
  }
  const factorySession = resolveFactorySessionFromUser(user);
  const { token } = createAuthSession(user.id, remember);
  return withAuthCookie(
    Response.json({
      user,
      factory: factorySession
        ? { id: factorySession.factory.id, name: factorySession.factory.name, role: factorySession.member.role }
        : null,
    }),
    token,
    remember,
    req,
  );
}
