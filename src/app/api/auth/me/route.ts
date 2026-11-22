import { resolveAuthSession } from "@/lib/auth";

export async function GET(req: Request) {
  const user = resolveAuthSession(req);
  return Response.json({ user }, { headers: { "Cache-Control": "no-store" } });
}
