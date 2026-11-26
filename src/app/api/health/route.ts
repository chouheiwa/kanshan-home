// 轻量健康检查端点：供 Docker HEALTHCHECK、云托管探针与 Nginx 上游检测使用。
// 严格不返回任何密钥、环境变量原文、数据库路径或用户 PII。
import { db, SCHEMA_VERSION } from "@/lib/db";
import { sandboxEnabled } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const conn = db();
    const homesRow = conn.prepare("SELECT COUNT(*) AS n FROM homes").get();
    const demoHomesRow = conn.prepare("SELECT COUNT(*) AS n FROM homes WHERE is_demo = 1").get();
    const factoriesRow = conn.prepare("SELECT COUNT(*) AS n FROM factories").get();
    const versionRow = conn.prepare("PRAGMA user_version").get();

    const schemaVersion = Number(versionRow?.user_version ?? SCHEMA_VERSION);
    const homes = Number(homesRow?.n ?? 0);
    const demoHomes = Number(demoHomesRow?.n ?? 0);
    const factories = Number(factoriesRow?.n ?? 0);

    return Response.json(
      {
        ok: true,
        status: "healthy",
        schemaVersion,
        counts: { homes, demoHomes, factories },
        uptimeSec: Math.floor(process.uptime()),
        sandboxMode: sandboxEnabled(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      {
        ok: false,
        status: "unhealthy",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
