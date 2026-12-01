import { createAuthSession, isJudgeUser, registerUser, resolveAuthSession, withAuthCookie } from "@/lib/auth";
import { object } from "@/lib/home/importPlan";
import { claimAnonymousHomesForUser, migrateJudgeHomesToUser } from "@/lib/home/store";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { readBody } from "@/lib/requestBody";
import { readSessionId } from "@/lib/session";

export async function POST(req: Request) {
  const blocked = limited([LIMITS.auth, clientKey(req)]);
  if (blocked) return blocked;
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  const displayName = typeof body.displayName === "string" ? body.displayName : undefined;
  const remember = body.remember === true;

  const prevUser = resolveAuthSession(req);
  const res = registerUser(username, password, displayName);
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: res.status });
  }
  const sid = readSessionId(req);
  const anonClaimed = sid ? claimAnonymousHomesForUser(sid, res.user.id) : 0;
  const migratedHomesCount =
    prevUser && isJudgeUser(prevUser) && prevUser.id !== res.user.id
      ? migrateJudgeHomesToUser(prevUser.id, res.user.id)
      : 0;
  const claimedHomesCount = anonClaimed + migratedHomesCount;
  const { token } = createAuthSession(res.user.id, remember);
  return withAuthCookie(
    Response.json({ user: res.user, factory: null, claimedHomesCount, migratedHomesCount }, { status: 201 }),
    token,
    remember,
    req,
  );
}
