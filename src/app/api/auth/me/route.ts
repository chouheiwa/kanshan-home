import { resolveAuthSession } from "@/lib/auth";
import { resolveFactorySessionFromUser } from "@/lib/factoryAuth";

export async function GET(req: Request) {
  const user = resolveAuthSession(req);
  const factorySession = user ? resolveFactorySessionFromUser(user) : null;
  return Response.json(
    {
      user,
      factory: factorySession
        ? { id: factorySession.factory.id, name: factorySession.factory.name, role: factorySession.member.role }
        : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
