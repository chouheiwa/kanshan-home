// 匿名免费体验额度模块（SQLite anon_quotas 表 + homes 实时计数，按 kanshan_sid + 辅助 IP 封顶持久化追踪）。
// 正式登录用户不受匿名体验上限约束，走原有用户级限流；未登录匿名访客用完免费额度后返回 401 AUTH_REQUIRED，
// 前端自动唤起轻量 AuthModal，登录/注册认领当前房屋后原位续跑，绝不丢失草稿。
import { authRequiredResponse, resolveAuthSession, type AuthUser } from "./auth";
import { db, transaction } from "./db";
import { countAnonymousHomes } from "./home/store";
import { clientIp } from "./rateLimit";
import { sessionFrom, withSessionCookie } from "./session";

export const ANON_QUOTA_LIMITS = {
  homes: 1,       // 免费创建 1 套沙盒体验屋；第 2 套或多版本对比方案需登录
  chat: 3,        // 免费 3 轮真实 AI 设计师对话；第 4 轮起需登录
  render: 1,      // 免费 1 次 AI 渲染 / 局改 / 毛坯出图；第 2 次起需登录
  floorplan: 1,   // 免费 1 张自定义户型图 AI 识图；第 2 张起需登录
  quote_audit: 1, // 免费 1 次 AI 报价审核 / 货代核对 / 截图找同款；第 2 次起需登录
} as const;

/** 辅助 IP 级安全封顶（24 小时滚动窗口），防止通过轮换 Cookie 无限白嫖匿名免费额度。 */
export const ANON_QUOTA_IP_LIMITS: Record<AnonQuotaKey, number> = {
  homes: 6,
  chat: 18,
  render: 6,
  floorplan: 6,
  quote_audit: 6,
};

const IP_QUOTA_WINDOW_MS = 24 * 60 * 60_000;

export type AnonQuotaKey = keyof typeof ANON_QUOTA_LIMITS;

export type AnonQuotaItem = {
  used: number;
  limit: number;
  remaining: number;
};

export type AnonQuotasSnapshot = Record<AnonQuotaKey, AnonQuotaItem>;

const QUOTA_MESSAGES: Record<AnonQuotaKey, string> = {
  homes: "匿名体验已包含 1 套免费沙盒房屋，免费登录后即可创建多套房屋、多版本方案并云端永久同步。",
  chat: "已完成 3 轮免费 AI 设计师体验，登录即可解锁完整 AI 设计对话并云端保存方案。",
  render: "已完成 1 次免费 AI 渲染体验，登录即可继续生成高清效果图、局改与毛坯出图并云端存档。",
  floorplan: "已完成首张免费户型图 AI 识别，登录即可继续上传更多楼层或自定义图纸。",
  quote_audit: "已完成 1 次免费 AI 报价审核 / 找同款体验，登录即可不限次核对报价并保存记录。",
};

const ipQuotaSid = (ip: string) => `ip:${ip}`;

function ipQuotaLimitFor(key: AnonQuotaKey): number {
  const scaleRaw = Number(process.env.RATE_LIMIT_SCALE);
  const scale = Number.isFinite(scaleRaw) && scaleRaw >= 1 ? Math.min(20, scaleRaw) : 1;
  return Math.max(ANON_QUOTA_LIMITS[key], Math.round(ANON_QUOTA_IP_LIMITS[key] * scale));
}

export function getAnonQuotaUsed(sid: string | null | undefined, key: AnonQuotaKey): number {
  if (!sid) return 0;
  if (key === "homes") return countAnonymousHomes(sid);
  const row = db()
    .prepare("SELECT used FROM anon_quotas WHERE sid = ? AND quota_key = ?")
    .get(sid, key);
  return Number(row?.used ?? 0);
}

export function getAnonQuotasSnapshot(sid: string | null | undefined): AnonQuotasSnapshot {
  const mk = (key: AnonQuotaKey): AnonQuotaItem => {
    const limit = ANON_QUOTA_LIMITS[key];
    const used = getAnonQuotaUsed(sid, key);
    return { used, limit, remaining: Math.max(0, limit - used) };
  };
  return {
    homes: mk("homes"),
    chat: mk("chat"),
    render: mk("render"),
    floorplan: mk("floorplan"),
    quote_audit: mk("quote_audit"),
  };
}

export function checkAnonHomesQuota(sid: string): { ok: boolean; used: number; limit: number } {
  const limit = ANON_QUOTA_LIMITS.homes;
  const used = countAnonymousHomes(sid);
  return { ok: used < limit, used, limit };
}

function consumeIpQuotaInTx(
  ip: string,
  key: AnonQuotaKey,
  now: number,
): { ok: boolean; used: number; limit: number } {
  const conn = db();
  const limit = ipQuotaLimitFor(key);
  const ipKey = ipQuotaSid(ip);
  const row = conn
    .prepare("SELECT used, updated_at FROM anon_quotas WHERE sid = ? AND quota_key = ?")
    .get(ipKey, key) as { used?: number; updated_at?: number } | undefined;
  const prevUpdated = Number(row?.updated_at ?? 0);
  const current = row && now - prevUpdated < IP_QUOTA_WINDOW_MS ? Number(row.used ?? 0) : 0;
  if (current >= limit) {
    return { ok: false, used: current, limit };
  }
  const next = current + 1;
  conn
    .prepare(
      `INSERT INTO anon_quotas (sid, quota_key, used, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(sid, quota_key) DO UPDATE SET used = excluded.used, updated_at = excluded.updated_at`,
    )
    .run(ipKey, key, next, now);
  return { ok: true, used: next, limit };
}

export function consumeAnonQuota(
  sid: string,
  key: Exclude<AnonQuotaKey, "homes">,
  ip?: string | null,
): { ok: boolean; used: number; limit: number } {
  const limit = ANON_QUOTA_LIMITS[key];
  const now = Date.now();
  return transaction(db(), () => {
    const conn = db();
    const row = conn
      .prepare("SELECT used FROM anon_quotas WHERE sid = ? AND quota_key = ?")
      .get(sid, key);
    const current = Number(row?.used ?? 0);
    if (current >= limit) {
      return { ok: false, used: current, limit };
    }
    if (ip) {
      const ipCheck = consumeIpQuotaInTx(ip, key, now);
      if (!ipCheck.ok) {
        return { ok: false, used: limit, limit };
      }
    }
    const next = current + 1;
    conn
      .prepare(
        `INSERT INTO anon_quotas (sid, quota_key, used, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(sid, quota_key) DO UPDATE SET used = excluded.used, updated_at = excluded.updated_at`,
      )
      .run(sid, key, next, now);
    return { ok: true, used: next, limit };
  });
}

/**
 * 退回 1 次已扣减的匿名免费体验额度（当上游大模型/渲染/解析报错时调用，确保访客不会白白损失免费次数）。
 * 安全下限为 0，并同步退回对应辅助 IP 封顶计数。
 */
export function refundAnonQuota(
  sid: string | null | undefined,
  key: AnonQuotaKey,
  ip?: string | null,
): void {
  if (!sid && !ip) return;
  const now = Date.now();
  transaction(db(), () => {
    const conn = db();
    if (sid && key !== "homes") {
      conn
        .prepare(
          `UPDATE anon_quotas
           SET used = CASE WHEN used > 0 THEN used - 1 ELSE 0 END,
               updated_at = ?
           WHERE sid = ? AND quota_key = ?`,
        )
        .run(now, sid, key);
    }
    if (ip) {
      conn
        .prepare(
          `UPDATE anon_quotas
           SET used = CASE WHEN used > 0 THEN used - 1 ELSE 0 END,
               updated_at = ?
           WHERE sid = ? AND quota_key = ?`,
        )
        .run(now, ipQuotaSid(ip), key);
    }
  });
}

export type AnonQuotaCheckResult =
  | { ok: true; user: AuthUser | null; sess: { sid: string; isNew: boolean } | null; ip?: string }
  | { ok: false; response: Response };

/**
 * 统一匿名免费额度守卫：
 * - 已登录用户直接放行（不受匿名体验上限约束）；
 * - 未登录访客按 kanshan_sid + 辅助 IP 封顶检查或消耗对应免费额度；超限时返回 401 AUTH_REQUIRED（并种入 kanshan_sid Cookie）。
 */
export function enforceAnonQuota(
  req: Request,
  key: AnonQuotaKey,
  customMessage?: string,
): AnonQuotaCheckResult {
  const user = resolveAuthSession(req);
  if (user) {
    return { ok: true, user, sess: null };
  }
  const sess = sessionFrom(req);
  const ip = clientIp(req);
  let check: { ok: boolean; used: number; limit: number };
  if (key === "homes") {
    const sidCheck = checkAnonHomesQuota(sess.sid);
    if (!sidCheck.ok) {
      check = sidCheck;
    } else {
      const ipCheck = transaction(db(), () => consumeIpQuotaInTx(ip, "homes", Date.now()));
      check = ipCheck.ok ? sidCheck : { ok: false, used: sidCheck.limit, limit: sidCheck.limit };
    }
  } else {
    check = consumeAnonQuota(sess.sid, key, ip);
  }
  if (!check.ok) {
    const res = authRequiredResponse(customMessage ?? QUOTA_MESSAGES[key], {
      quotaKey: key,
      limit: check.limit,
      used: check.used,
    });
    return { ok: false, response: withSessionCookie(res, sess, req) };
  }
  return { ok: true, user: null, sess, ip };
}
