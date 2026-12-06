// POST /api/factory/auth/register：新佛山/大湾区合作工厂入驻注册（同步创建工厂组织 + 首位 owner 厂长账号并签发登录 Cookie）
import { createAuthSession, withAuthCookie } from "@/lib/auth";
import { permissionsForRole, registerFactoryOrganization } from "@/lib/factoryAuth";
import { object } from "@/lib/home/importPlan";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export async function POST(req: Request) {
  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 16 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json(
      { error: "提交内容无效。", code: "INVALID_REQUEST" },
      { status: e instanceof BodyTooLarge ? 413 : 400 },
    );
  }

  const factoryName = typeof body.factoryName === "string" ? body.factoryName : "";
  const city = typeof body.city === "string" ? body.city : undefined;
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  const displayName = typeof body.displayName === "string" ? body.displayName : undefined;
  const catalogKey = typeof body.catalogKey === "string" ? body.catalogKey : undefined;
  const catalogKeys = Array.isArray(body.catalogKeys) ? body.catalogKeys.map(String) : undefined;
  const specialties = Array.isArray(body.specialties) ? body.specialties.map(String) : undefined;
  const supportedPorts = Array.isArray(body.supportedPorts) ? body.supportedPorts.map(String) : undefined;
  const leadDays = body.leadDays !== undefined ? Number(body.leadDays) : undefined;
  const moqCny = body.moqCny !== undefined ? Number(body.moqCny) : undefined;
  const remember = body.remember !== false;

  const created = registerFactoryOrganization({
    factoryName,
    city,
    specialties,
    supportedPorts,
    leadDays,
    moqCny,
    username,
    password,
    displayName,
    catalogKey,
    catalogKeys,
  });
  if (!created.ok) {
    return Response.json({ error: created.error, code: created.code }, { status: created.status });
  }

  const { token } = createAuthSession(created.user.id, remember);
  const res = Response.json(
    {
      user: created.user,
      factory: created.factory,
      member: {
        id: created.memberId,
        role: "owner",
        title: "厂长 / 创始人",
        status: "active",
      },
      permissions: permissionsForRole("owner"),
    },
    { status: 201 },
  );
  return withAuthCookie(res, token, remember, req);
}
