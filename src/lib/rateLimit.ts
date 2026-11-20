// 接口限流：固定窗口计数，存在 SQLite（rate_limits 表），多进程共用。
// 只拦会花钱或花资源的接口（大模型、知乎、渲染、建数据）。RATE_LIMIT=0 关闭（回归测试用）。
import { db, transaction } from "./db";

export type Limit = { name: string; limit: number; windowMs: number };

export const LIMITS = {
  chat: { name: "chat", limit: 30, windowMs: 10 * 60_000 }, // 每个方案
  chatIp: { name: "chat-ip", limit: 60, windowMs: 10 * 60_000 },
  llm: { name: "llm", limit: 30, windowMs: 10 * 60_000 }, // 报价解析、找同款、户型识别等单次模型调用
  zhihu: { name: "zhihu", limit: 30, windowMs: 10 * 60_000 },
  render: { name: "render", limit: 20, windowMs: 10 * 60_000 },
  create: { name: "create", limit: 30, windowMs: 60 * 60_000 },
  factory: { name: "factory", limit: 10, windowMs: 60 * 60_000 }, // 每个回价 token
  feedback: { name: "feedback", limit: 30, windowMs: 10 * 60_000 }, // 每个分享 token
} satisfies Record<string, Limit>;

/** 客户端标识：反向代理传来的第一个 IP；本机直连没有这个头时归为 local */
export function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "local";
}

/** 计一次；超限返回需要等待的秒数，没超返回 0 */
export function hit(l: Limit, subject: string, now = Date.now()): number {
  if (process.env.RATE_LIMIT === "0") return 0;
  const key = `${l.name}:${subject}`;
  return transaction(db(), () => {
    const row = db().prepare("SELECT window_start, count FROM rate_limits WHERE key = ?").get(key);
    const start = row ? Number(row.window_start) : 0;
    if (!row || now - start >= l.windowMs) {
      db().prepare("INSERT OR REPLACE INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)").run(key, now);
      return 0;
    }
    const count = Number(row.count);
    if (count >= l.limit) return Math.ceil((start + l.windowMs - now) / 1000);
    db().prepare("UPDATE rate_limits SET count = ? WHERE key = ?").run(count + 1, key);
    return 0;
  });
}

/** 多个限额依次检查，任一超限就返回 429 响应；都没超返回 null */
export function limited(...checks: [Limit, string][]): Response | null {
  for (const [l, subject] of checks) {
    const wait = hit(l, subject);
    if (wait > 0)
      return Response.json({ error: `Too many requests. Try again in ${wait} s.` }, { status: 429, headers: { "Retry-After": String(wait) } });
  }
  return null;
}
