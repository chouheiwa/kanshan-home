// GET /api/factory/orders/[orderId]/photo/[photoId]：受控读取脱敏车间质检/包装实拍图
// 仅允许：本厂认证成员 OR 拥有该订单关联方案读取权限的业主 OR 官方示范屋演示单（严格跨厂与跨业主隔离）
import fs from "node:fs";
import path from "node:path";
import { resolveAuthSession } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  DEMO_RESETTABLE_ORDER_IDS,
  ensureDemoFactoryAccountsOnce,
  resolveFactorySessionFromUser,
} from "@/lib/factoryAuth";
import { sitePhotosRootDir } from "@/lib/home/sitePhotosFs";
import { assertDesignAccess } from "@/lib/session";

const SAFE_ORDER_RE = /^[A-Za-z0-9_-]{3,64}$/;
const SAFE_PHOTO_RE = /^qc_[a-f0-9]{12}\.(jpg|png|webp)$/;

const MIME_MAP: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function GET(req: Request, ctx: { params: Promise<{ orderId: string; photoId: string }> }) {
  const { orderId, photoId } = await ctx.params;
  if (!SAFE_ORDER_RE.test(orderId) || !SAFE_PHOTO_RE.test(photoId)) {
    return Response.json({ error: "无效的图片标识。" }, { status: 400 });
  }

  ensureDemoFactoryAccountsOnce();
  const row = db()
    .prepare("SELECT id, factory_id, design_id FROM factory_orders WHERE id = ?")
    .get(orderId) as { id?: string; factory_id?: string; design_id?: string | null } | undefined;
  if (!row?.id) {
    return Response.json({ error: "订单不存在。" }, { status: 404 });
  }

  let authorized = DEMO_RESETTABLE_ORDER_IDS.has(orderId);
  if (!authorized) {
    const user = resolveAuthSession(req);
    const facSession = resolveFactorySessionFromUser(user);
    if (facSession && facSession.factory.id === String(row.factory_id)) {
      authorized = true;
    } else if (row.design_id) {
      const denied = await assertDesignAccess(req, String(row.design_id), "read");
      if (!denied) authorized = true;
    }
  }

  if (!authorized) {
    return Response.json({ error: "无权查看该订单的车间质检照片。" }, { status: 403 });
  }

  const root = sitePhotosRootDir();
  const absFile = path.resolve(root, "factory-orders", orderId, photoId);
  if (!absFile.startsWith(root + path.sep) || !fs.existsSync(absFile)) {
    return Response.json({ error: "照片不存在。" }, { status: 404 });
  }

  const ext = photoId.split(".").pop() ?? "jpg";
  const bytes = fs.readFileSync(absFile);
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": MIME_MAP[ext] ?? "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
