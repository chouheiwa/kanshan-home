import { createAuthSession, registerUser, withAuthCookie } from "@/lib/auth";
import { object } from "@/lib/home/importPlan";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { readBody } from "@/lib/requestBody";

export async function POST(req: Request) {
  const blocked = limited([LIMITS.create, clientKey(req)]);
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

  const res = registerUser(username, password, displayName);
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: res.status });
  }
  const { token } = createAuthSession(res.user.id, remember);
  return withAuthCookie(Response.json({ user: res.user }, { status: 201 }), token, remember, req);
}
