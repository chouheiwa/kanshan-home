// GET/POST /api/factory/members：仅限厂长/管理员（owner）查看、新增本厂成员并生成初始登录凭证
import {
  createFactoryMember,
  isFactoryRole,
  listFactoryMembers,
  requireFactorySession,
} from "@/lib/factoryAuth";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export async function GET(req: Request) {
  const auth = requireFactorySession(req, "canManageMembers");
  if (!auth.ok) return auth.response;
  const members = listFactoryMembers(auth.session.factory.id);
  return Response.json({ members }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const auth = requireFactorySession(req, "canManageMembers");
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 16 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : undefined;
  const displayName = typeof body.displayName === "string" ? body.displayName : undefined;
  const title = typeof body.title === "string" ? body.title : undefined;
  if (!isFactoryRole(body.role)) {
    return Response.json({ error: "请选择有效的成员角色（owner / estimator / production）。" }, { status: 400 });
  }

  const res = createFactoryMember(auth.session.factory.id, {
    username,
    password,
    displayName,
    role: body.role,
    title,
  });
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: res.status });
  }
  return Response.json(
    {
      member: res.member,
      initialCredentials: res.initialCredentials,
    },
    { status: 201 },
  );
}
