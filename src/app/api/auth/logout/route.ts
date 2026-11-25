import { authTokenFromCookieHeader, deleteAuthSession, withoutAuthCookie } from "@/lib/auth";

export async function POST(req: Request) {
  deleteAuthSession(authTokenFromCookieHeader(req.headers.get("cookie")));
  return withoutAuthCookie(Response.json({ ok: true }), req);
}
