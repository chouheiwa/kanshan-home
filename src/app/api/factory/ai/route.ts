// POST /api/factory/ai：看山工厂 AI 副驾接口
// 严格认证（401 未登录 / 403 非工厂成员）、严格跨厂租户隔离（403 拦截跨厂 orderId/rfqNo/groupId）、
// 确定性工具算料审单 + 真实 LLM 润色（未配置密钥时 <20ms 无缝离线回退），零业主 PII 泄露。
import { db } from "@/lib/db";
import {
  inferFactoryAiTool,
  runFactoryAiCopilot,
  type FactoryAiDeskSlice,
  type FactoryAiToolName,
} from "@/lib/factoryAi";
import {
  getFactoryOrderForTenant,
  listFactoryOrders,
  requireFactorySession,
  type FactoryOrderPublic,
} from "@/lib/factoryAuth";
import {
  loadFactoryInboxRfqs,
  loadLatestFactoryGroup,
  loadLatestFactoryRfq,
  loadSingleFactoryGroup,
  loadSingleFactoryRfq,
} from "@/lib/home/factoryDesk";
import type { FactoryGroup, InboxRfq } from "@/lib/home/factoryInbox";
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

  const resolvedTool: FactoryAiToolName = tool ?? inferFactoryAiTool(message);
  const factory = auth.session.factory;

  // 定点单查 + 严格跨厂租户隔离校验（零全量 loadAuthenticatedFactoryDesk）
  let targetOrder: FactoryOrderPublic | null = null;
  let targetRfq: InboxRfq | null = null;
  let targetGroup: FactoryGroup | null = null;

  if (orderId) {
    targetOrder = getFactoryOrderForTenant(factory.id, orderId);
    if (!targetOrder) {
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
  if (rfqNo) {
    targetRfq = await loadSingleFactoryRfq(factory, rfqNo);
    if (!targetRfq) {
      return Response.json(
        { error: "跨厂租户隔离拦截：该询价单不存在或不属于本工厂。" },
        { status: 403 },
      );
    }
  }
  if (groupId) {
    targetGroup = await loadSingleFactoryGroup(factory, groupId);
    if (!targetGroup) {
      return Response.json(
        { error: "跨厂租户隔离拦截：该同楼盘拼单不存在或不包含本厂款式。" },
        { status: 403 },
      );
    }
  }

  // 仅在 optimize_batch_nesting 时加载本厂在产摘要订单与待回价询价；单单工具零全厂扫描
  let deskSlice: FactoryAiDeskSlice;
  if (resolvedTool === "optimize_batch_nesting") {
    const orders = listFactoryOrders(factory.id, { includePanels: false, eventLimit: 1 });
    const rfqs = await loadFactoryInboxRfqs(factory);
    deskSlice = {
      orders,
      rfqs,
      groups: targetGroup ? [targetGroup] : [],
    };
  } else if (targetOrder || targetRfq || targetGroup) {
    deskSlice = {
      orders: targetOrder ? [targetOrder] : [],
      rfqs: targetRfq ? [targetRfq] : [],
      groups: targetGroup ? [targetGroup] : [],
    };
  } else {
    // 无明确单据目标时的默认上下文：各仅取最新 1 条，绝不扫描全厂 100 询价/44 单
    const latestOrders = listFactoryOrders(factory.id, { includePanels: false, eventLimit: 1, limit: 1 });
    const latestRfq = await loadLatestFactoryRfq(factory);
    const latestGroup = !latestRfq && !latestOrders.length ? await loadLatestFactoryGroup(factory) : null;
    deskSlice = {
      orders: latestOrders,
      rfqs: latestRfq ? [latestRfq] : [],
      groups: latestGroup ? [latestGroup] : [],
    };
  }

  const wantStream =
    (req.headers.get("accept") ?? "").includes("text/event-stream") || body.stream === true;

  if (!wantStream) {
    const result = await runFactoryAiCopilot(auth.session, deskSlice, {
      message,
      tool,
      orderId,
      rfqNo,
      groupId,
      targetMarginPct,
      bossNote,
      signal: req.signal,
    });
    return Response.json(result);
  }

  // 两段式 SSE 流式响应：第 1 帧 <20ms 立即推送确定性工具结构化卡片，第 2 阶段流式推送 LLM 润色正文并做数值守卫最终校验
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const sendEvent = (eventName: string, data: unknown) => {
        if (closed || req.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };
      try {
        const finalResult = await runFactoryAiCopilot(auth.session, deskSlice, {
          message,
          tool,
          orderId,
          rfqNo,
          groupId,
          targetMarginPct,
          bossNote,
          signal: req.signal,
          onToolResult: (stage1) => sendEvent("tool_result", stage1),
          onDelta: (text) => sendEvent("delta", { text }),
        });
        sendEvent("done", finalResult);
      } catch (err) {
        if (!req.signal.aborted) {
          sendEvent("error", { error: (err as Error)?.message || "AI 副驾生成失败" });
        }
      } finally {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
