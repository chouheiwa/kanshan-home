// 和智能体对话：SSE 推送工具调用、设计更新和最终回复
import { enforceAnonQuota, refundAnonQuota } from "@/lib/anonQuota";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign, updateDesign } from "@/lib/home/store";
import { runAgent } from "@/lib/agent/agent";
import { readBody, BodyTooLarge } from "@/lib/requestBody";
import { report } from "@/lib/home/budget";
import { assertDesignAccess, withSessionCookie } from "@/lib/session";
import type { AgentEvent } from "@/lib/home/types";

export const maxDuration = 300;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.chat, id], [LIMITS.chatIp, clientKey(req)]);
  if (blocked) return blocked;
  const design = await loadDesign(id);
  if (!design) return Response.json({ error: "not found" }, { status: 404 });
  let message: string;
  let rooms: string[] | undefined;
  try {
    const body = JSON.parse((await readBody(req, 32 * 1024)).toString("utf8"));
    if (typeof body?.message !== "string" || !body.message.trim() || body.message.length > 8000) throw new Error();
    message = body.message.trim();
    // 只改选中的房间：房间 id 由 runAgent 按户型再核对一次
    if (Array.isArray(body.rooms)) rooms = body.rooms.filter((r: unknown): r is string => typeof r === "string" && r.length <= 80).slice(0, 30);
  } catch (e) {
    return Response.json({ error: "Send a message of 1 to 8000 characters." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  // L2 匿名免费体验额度：匿名访客赠送 3 轮 AI 设计师对话，第 4 轮起返回 401 AUTH_REQUIRED
  const quota = enforceAnonQuota(req, "chat");
  if (!quota.ok) return quota.response;

  const enc = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort(), { once: true });
  let open = true;
  const stream = new ReadableStream({
    async start(controller) {
      const write = (chunk: string) => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(chunk));
        } catch {
          open = false;
        }
      };
      let streamedText = false;
      // 每次设计变化都带上最新预算和检查结果，侧栏实时跟着变
      const send = (e: AgentEvent) => {
        if (e.type === "delta" || e.type === "text") streamedText = true;
        write(`data: ${JSON.stringify(e.type === "design" ? { ...e, ...report(e.design) } : e)}\n\n`);
      };
      const ping = setInterval(() => write(": keep-alive\n\n"), 10_000);
      try {
        // 智能体回合可能几分钟：用合并模式，期间别的修改（拖家具、工厂回价）照常写入，结束时只合并这一轮改过的字段
        const next = await updateDesign(id, (current) => runAgent(current, message.trim(), send, { rooms, signal: abort.signal }), { merge: true });
        if (!next) throw new Error("Design no longer exists.");
        send({ type: "design", design: next });
        send({ type: "done" });
      } catch (e) {
        if (quota.sess && !streamedText) {
          refundAnonQuota(quota.sess.sid, "chat", quota.ip);
        }
        if (!abort.signal.aborted) send({ type: "error", message: (e as Error).message });
      } finally {
        clearInterval(ping);
        if (open) {
          open = false;
          try {
            controller.close();
          } catch {}
        }
      }
    },
    cancel() {
      open = false;
      abort.abort();
    },
  });
  const sseRes = new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
  return quota.sess ? withSessionCookie(sseRes, quota.sess, req) : sseRes;
}
