// POST /api/auth/register — 2C 业主端已禁用账号密码注册（仅保留知乎 OAuth 与一键评委沙盒；2B 工厂请走 POST /api/factory/auth/register）
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";

export async function POST(req: Request) {
  const blocked = limited([LIMITS.auth, clientKey(req)]);
  if (blocked) return blocked;
  return Response.json(
    {
      error: "业主端仅支持知乎登录或一键独立体验沙盒，不支持独立账号密码注册；佛山工厂入驻请使用 2B 工厂注册入口",
      code: "OWNER_PASSWORD_REGISTER_DISABLED",
    },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
