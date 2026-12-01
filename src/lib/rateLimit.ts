// 接口限流：固定窗口计数，存在 SQLite（rate_limits 表），多进程共用。
// 只拦会花钱或花资源的接口（大模型、知乎、渲染、建数据）。RATE_LIMIT=0 关闭（回归测试用）。
// 支持 RATE_LIMIT_SCALE（例如路演时设 5）放宽上限；沙盒模式优先按匿名会话 Cookie 限流，避免场馆共用 NAT 导致全场共享一个桶。
import { db, transaction } from "./db";
import { readSessionId, sandboxEnabled } from "./session";

export type Limit = { name: string; limit: number; windowMs: number };

export const LIMITS = {
  chat: { name: "chat", limit: 30, windowMs: 10 * 60_000 }, // 每个方案
  chatIp: { name: "chat-ip", limit: 60, windowMs: 10 * 60_000 },
  llm: { name: "llm", limit: 30, windowMs: 10 * 60_000 }, // 报价解析、找同款、户型识别等单次模型调用
  zhihu: { name: "zhihu", limit: 30, windowMs: 10 * 60_000 },
  render: { name: "render", limit: 20, windowMs: 10 * 60_000 },
  auth: { name: "auth", limit: 60, windowMs: 60 * 60_000 }, // 登录与注册（兼容路演场馆共用 NAT）
  judge: { name: "judge", limit: 80, windowMs: 60 * 60_000 }, // 评委一键隔离沙盒（兼容多评委 NAT 并发）
  create: { name: "create", limit: 40, windowMs: 60 * 60_000 }, // 新建房屋等数据创建
  upload: { name: "upload", limit: 20, windowMs: 60 * 60_000 }, // 自定义贴图 / GLB 3D 模型磁盘上传
  factory: { name: "factory", limit: 10, windowMs: 60 * 60_000 }, // 每个回价 token
  factoryAi: { name: "factory-ai", limit: 30, windowMs: 10 * 60_000 }, // 工厂 AI 副驾（按用户+IP独立限流）
  feedback: { name: "feedback", limit: 30, windowMs: 10 * 60_000 }, // 每个分享 token
} satisfies Record<string, Limit>;

const MAX_WINDOW_MS = Math.max(...Object.values(LIMITS).map((l) => l.windowMs));
let hitCount = 0;

function limitScale(): number {
  const n = Number(process.env.RATE_LIMIT_SCALE);
  return Number.isFinite(n) && n >= 1 ? Math.min(20, n) : 1;
}

/** 提取客户端真实 IP：
 * - 设 TRUST_PROXY=0 时忽略代理头，统一返回 "local"；
 * - 优先取 Nginx 设置的 x-real-ip（客户端不可伪造）；
 * - 否则取 x-forwarded-for 最右端非空 IP（反向代理追加的真实源 IP，防止客户端伪造最左端绕过限流）。
 */
export function clientIp(req: Request): string {
  if (process.env.TRUST_PROXY === "0") return "local";
  const xReal = req.headers.get("x-real-ip")?.trim() || "";
  let raw = xReal;
  if (!raw) {
    const xff = req.headers.get("x-forwarded-for");
    if (xff) {
      const parts = xff
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      raw = parts.length > 0 ? parts[parts.length - 1] : "";
    }
  }
  const clean = raw.replace(/[^0-9a-fA-F:.\-]/g, "").slice(0, 64);
  return clean || "local";
}

/** 客户端标识：
 * 1) 沙盒模式（SANDBOX_MODE=1 / PUBLIC_ISOLATION=1）下若带合法会话 Cookie，返回 `sid:<sid>|ip:<ip>`，
 *    由 hit()/limited() 同时检查会话桶与 IP 桶，既防止场馆共用 NAT 单人互相挤占，也防止轮换 Cookie 绕过限流；
 * 2) 否则返回真实客户端 IP。
 */
export function clientKey(req: Request): string {
  const ip = clientIp(req);
  if (sandboxEnabled()) {
    const sid = readSessionId(req);
    if (sid) return `sid:${sid}|ip:${ip}`;
  }
  return ip;
}

function hitSingle(l: Limit, subject: string, now = Date.now()): number {
  const maxAllowed = Math.max(1, Math.round(l.limit * limitScale()));
  const key = `${l.name}:${subject}`;
  return transaction(db(), () => {
    const conn = db();
    if (++hitCount % 100 === 0) conn.prepare("DELETE FROM rate_limits WHERE window_start < ?").run(now - MAX_WINDOW_MS * 2);
    const row = conn.prepare("SELECT window_start, count FROM rate_limits WHERE key = ?").get(key);
    const start = row ? Number(row.window_start) : 0;
    if (!row || now - start >= l.windowMs) {
      conn.prepare("INSERT OR REPLACE INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)").run(key, now);
      return 0;
    }
    const count = Number(row.count);
    if (count >= maxAllowed) return Math.ceil((start + l.windowMs - now) / 1000);
    conn.prepare("UPDATE rate_limits SET count = ? WHERE key = ?").run(count + 1, key);
    return 0;
  });
}

/** 计一次；超限返回需要等待的秒数，没超返回 0。
 * 沙盒模式下若 subject 为 `sid:<sid>|ip:<ip>`，同时校验会话桶与 IP 桶，阻止轮换 Cookie 绕过限流。
 */
export function hit(l: Limit, subject: string, now = Date.now()): number {
  if (process.env.RATE_LIMIT === "0") return 0;
  const dual = /^sid:([^|]+)\|ip:(.+)$/.exec(subject);
  if (dual) {
    const [, sid, ip] = dual;
    const sidWait = hitSingle(l, `sid:${sid}`, now);
    if (sidWait > 0) return sidWait;
    const ipLimit: Limit = {
      name: `${l.name}-ip`,
      limit: Math.max(l.limit + 1, Math.round(l.limit * 2)),
      windowMs: l.windowMs,
    };
    return hitSingle(ipLimit, `ip:${ip}`, now);
  }
  return hitSingle(l, subject, now);
}

/** 多个限额依次检查，任一超限就返回 429 响应；都没超返回 null */
export function limited(...checks: [Limit, string][]): Response | null {
  for (const [l, subject] of checks) {
    const wait = hit(l, subject);
    if (wait > 0)
      return Response.json(
        { error: `请求过于频繁，请稍候 ${wait} 秒后再试`, retryAfter: wait },
        { status: 429, headers: { "Retry-After": String(wait) } },
      );
  }
  return null;
}
