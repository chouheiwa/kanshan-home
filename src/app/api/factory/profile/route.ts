// PATCH /api/factory/profile：仅限本厂 owner 更新工厂档案（名称、所在城市、标准交期、起订金额、主营工艺与支持出口口岸）
import { requireFactorySession, updateFactoryProfile } from "@/lib/factoryAuth";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export async function PATCH(req: Request) {
  const auth = requireFactorySession(req, "canEditProfile");
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 16 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const res = updateFactoryProfile(auth.session.factory.id, {
    name: typeof body.name === "string" ? body.name : undefined,
    city: typeof body.city === "string" ? body.city : undefined,
    leadDays: body.leadDays !== undefined ? Number(body.leadDays) : undefined,
    moqCny: body.moqCny !== undefined ? Number(body.moqCny) : undefined,
    specialties: Array.isArray(body.specialties) ? body.specialties.map(String) : undefined,
    certifications: Array.isArray(body.certifications) ? body.certifications.map(String) : undefined,
    supportedPorts: Array.isArray(body.supportedPorts) ? body.supportedPorts.map(String) : undefined,
    catalogKeys: Array.isArray(body.catalogKeys) ? body.catalogKeys.map(String) : undefined,
  });
  if (!res.ok) return Response.json({ error: res.error }, { status: res.status });
  return Response.json({ factory: res.factory });
}
