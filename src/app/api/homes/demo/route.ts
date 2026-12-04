// GET /api/homes/demo — 返回官方只读示范屋（若新库尚未预热，按需幂等初始化 1 套 isDemo=true 只读示范屋）
import { ensureOfficialDemoHome } from "@/lib/home/ensureDemo";
import { clientKey, limited, type Limit } from "@/lib/rateLimit";

const DEMO_INIT_LIMIT: Limit = { name: "demo-init", limit: 60, windowMs: 10 * 60_000 };

export async function GET(req: Request) {
  const blocked = limited([DEMO_INIT_LIMIT, clientKey(req)]);
  if (blocked) return blocked;
  const home = await ensureOfficialDemoHome();
  return Response.json({ home }, { headers: { "Cache-Control": "no-store" } });
}
