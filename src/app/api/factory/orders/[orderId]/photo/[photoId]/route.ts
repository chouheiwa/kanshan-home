// GET /api/factory/orders/[orderId]/photo/[photoId]：受控流式读取脱敏车间质检/包装实拍图
// 支持 ?thumb=1 返回 320px WebP 缩略图、Readable.toWeb 流式响应 + private immutable 长缓存
// 仅允许：本厂认证成员 OR 拥有该订单关联方案读取权限的业主 OR 官方示范屋演示单（严格跨厂与跨业主隔离）
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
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
  const orderDir = path.resolve(root, "factory-orders", orderId);
  const url = new URL(req.url);
  const wantThumb = url.searchParams.get("thumb") === "1";

  let targetFile = path.resolve(orderDir, photoId);
  let targetExt = photoId.split(".").pop() ?? "webp";

  if (wantThumb) {
    const stem = photoId.replace(/\.(jpg|png|webp)$/, "");
    const candidateThumb = path.resolve(orderDir, `${stem}-thumb.webp`);
    if (candidateThumb.startsWith(root + path.sep)) {
      try {
        await fs.promises.access(candidateThumb, fs.constants.R_OK);
        targetFile = candidateThumb;
        targetExt = "webp";
      } catch {
        // 旧版未生成缩略图的照片平滑回退原图
      }
    }
  }

  if (!targetFile.startsWith(root + path.sep)) {
    return Response.json({ error: "照片不存在。" }, { status: 404 });
  }

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(targetFile);
    if (!stat.isFile()) return Response.json({ error: "照片不存在。" }, { status: 404 });
  } catch {
    return Response.json({ error: "照片不存在。" }, { status: 404 });
  }

  const webStream = Readable.toWeb(fs.createReadStream(targetFile)) as ReadableStream<Uint8Array>;
  return new Response(webStream, {
    status: 200,
    headers: {
      "Content-Type": MIME_MAP[targetExt] ?? "application/octet-stream",
      "Content-Length": String(stat.size),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
