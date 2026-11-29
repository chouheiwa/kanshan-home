import { getAnonQuotasSnapshot } from "@/lib/anonQuota";
import { isJudgeUser, resolveAuthSession } from "@/lib/auth";
import { resolveFactorySessionFromUser } from "@/lib/factoryAuth";
import { sessionFrom, withSessionCookie } from "@/lib/session";

export async function GET(req: Request) {
  const user = resolveAuthSession(req);
  const factorySession = user ? resolveFactorySessionFromUser(user) : null;
  const sess = user ? null : sessionFrom(req);
  const res = Response.json(
    {
      user,
      isJudge: isJudgeUser(user),
      factory: factorySession
        ? { id: factorySession.factory.id, name: factorySession.factory.name, role: factorySession.member.role }
        : null,
      quotas: user ? null : getAnonQuotasSnapshot(sess?.sid),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
  return sess ? withSessionCookie(res, sess, req) : res;
}
