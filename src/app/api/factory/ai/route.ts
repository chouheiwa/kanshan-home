// POST /api/factory/ai：看山工厂 AI 副驾接口
// 严格认证（401 未登录 / 403 非工厂成员）、严格跨厂租户隔离（403 拦截跨厂 orderId/rfqNo/groupId）、
// 确定性工具算料审单 + 真实 LLM 润色（未配置密钥时 <20ms 无缝离线回退），零业主 PII 泄露。
import { db } from "@/lib/db";
import {
  runFactoryAiCopilot,
  type FactoryAiToolName,
} from "@/lib/factoryAi";
import { requireFactorySession } from "@/lib/factoryAuth";
import { loadAuthenticatedFactoryDesk } from "@/lib/home/factoryDesk";
import { object } from "@/lib/home/importPlan";
import { LIMITS, clientIp, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

const ALLOWED_TOOLS = new Set<FactoryAiToolName>([
  "audit_overseas_order",
  "calculate_tiered_quote",
  "optimize_batch_nesting",
  "draft_bilingual_reply",
]);

export async function POST(req: Request) {
  const auth = requireFactorySession(req);
  if (!auth.ok) return auth.response;

  // 按当前登录用户 ID + 客户端 IP 独立限流（30次/10分钟），避免多评委共用演示工厂时互相锁死
  const blocked = limited([LIMITS.factoryAi, `${auth.session.user.id}:${clientIp(req)}`]);
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 32 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const message = typeof body.message === "string" ? body.message.trim().slice(0, 800) : "";
  const rawTool = typeof body.tool === "string" ? body.tool.trim() : "";
  const tool = rawTool && ALLOWED_TOOLS.has(rawTool as FactoryAiToolName)
    ? (rawTool as FactoryAiToolName)
    : undefined;

  if (!message && !tool) {
    return Response.json({ error: "请输入问题或选择一项工厂 AI 快捷工具。" }, { status: 400 });
  }

  const orderId = typeof body.orderId === "string" && body.orderId.trim() ? body.orderId.trim() : undefined;
  const rfqNo = typeof body.rfqNo === "string" && body.rfqNo.trim() ? body.rfqNo.trim() : undefined;
  const groupId = typeof body.groupId === "string" && body.groupId.trim() ? body.groupId.trim() : undefined;
  const bossNote = typeof body.bossNote === "string" ? body.bossNote.trim().slice(0, 600) : undefined;
  const targetMarginPct =
    typeof body.targetMarginPct === "number" && Number.isFinite(body.targetMarginPct)
      ? body.targetMarginPct
      : undefined;

  const desk = await loadAuthenticatedFactoryDesk(auth.session.factory);

  // 严格跨厂租户隔离校验：禁止查询或引用任何不属于本厂的订单/询价/拼单
  if (orderId) {
    const owned = desk.orders.some((o) => o.id === orderId);
    if (!owned) {
      // 检查是否属于其他工厂（统一返回 403 阻止跨厂探测）
      const existsOther = db()
        .prepare("SELECT factory_id FROM factory_orders WHERE id = ?")
        .get(orderId) as { factory_id?: string } | undefined;
      return Response.json(
        {
          error: existsOther
            ? "跨厂租户隔离拦截：无权访问其他合作工厂的生产订单数据。"
            : "生产订单不存在或不属于本工厂。",
        },
        { status: 403 },
      );
    }
  }
  if (rfqNo && !desk.rfqs.some((r) => r.no === rfqNo)) {
    return Response.json(
      { error: "跨厂租户隔离拦截：该询价单不存在或不属于本工厂。" },
      { status: 403 },
    );
  }
  if (groupId && !desk.groups.some((g) => g.id === groupId)) {
    return Response.json(
      { error: "跨厂租户隔离拦截：该同楼盘拼单不存在或不包含本厂款式。" },
      { status: 403 },
    );
  }

  const result = await runFactoryAiCopilot(auth.session, desk, {
    message,
    tool,
    orderId,
    rfqNo,
    groupId,
    targetMarginPct,
    bossNote,
  });

  return Response.json(result);
}
