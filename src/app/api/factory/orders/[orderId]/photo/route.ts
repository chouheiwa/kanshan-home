// POST /api/factory/orders/[orderId]/photo：车间质检/包装实拍照片上传
// 使用 sharp 异步压缩为 WebP 主图（最长边 ≤1600px, q=82）+ 320px 缩略图（-thumb.webp），全程异步落盘无主线程阻塞
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { assertFactoryOrderOwnership, requireFactorySession } from "@/lib/factoryAuth";
import { sitePhotosRootDir } from "@/lib/home/sitePhotosFs";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const SAFE_ID_RE = /^[A-Za-z0-9_-]{3,64}$/;

function detectImageType(buf: Buffer): { mime: string; ext: "jpg" | "png" | "webp" } | null {
  if (buf.length < 12) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: "image/png", ext: "png" };
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  // WebP (RIFF....WEBP)
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

async function compressWorkshopPhoto(
  buf: Buffer,
  fallback: { mime: string; ext: "jpg" | "png" | "webp" },
): Promise<{ mainBuf: Buffer; thumbBuf: Buffer | null; mime: string; ext: "jpg" | "png" | "webp" }> {
  try {
    const [mainBuf, thumbBuf] = await Promise.all([
      sharp(buf)
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer(),
      sharp(buf)
        .rotate()
        .resize({ width: 320, height: 320, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 75 })
        .toBuffer(),
    ]);
    return { mainBuf, thumbBuf, mime: "image/webp", ext: "webp" };
  } catch {
    return { mainBuf: buf, thumbBuf: null, mime: fallback.mime, ext: fallback.ext };
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ orderId: string }> }) {
  const auth = requireFactorySession(req, "canManageProduction");
  if (!auth.ok) return auth.response;

  const blocked = limited([LIMITS.factory, auth.session.factory.id], [LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;

  const { orderId } = await ctx.params;
  if (!SAFE_ID_RE.test(orderId)) {
    return Response.json({ error: "无效的订单编号。" }, { status: 400 });
  }
  if (!assertFactoryOrderOwnership(auth.session.factory.id, orderId)) {
    return Response.json({ error: "生产订单不存在或不属于本工厂。" }, { status: 404 });
  }

  let buf: Buffer;
  const contentType = req.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("photo") ?? form.get("file");
      if (!(file instanceof File)) {
        return Response.json({ error: "请选择需要上传的车间质检图片文件。" }, { status: 400 });
      }
      if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) {
        return Response.json({ error: "图片大小须在 1B – 4MB 之间。" }, { status: 413 });
      }
      buf = Buffer.from(await file.arrayBuffer());
    } else if (contentType.includes("application/json")) {
      const rawText = await req.text();
      if (rawText.length > MAX_PHOTO_BYTES * 1.5) {
        return Response.json({ error: "图片数据超出 4MB 限制。" }, { status: 413 });
      }
      const parsed = JSON.parse(rawText) as { dataUrl?: unknown };
      const dataUrl = typeof parsed.dataUrl === "string" ? parsed.dataUrl.trim() : "";
      const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!m) {
        return Response.json({ error: "仅支持 PNG / JPEG / WebP 图片格式。" }, { status: 400 });
      }
      buf = Buffer.from(m[2], "base64");
      if (buf.length <= 0 || buf.length > MAX_PHOTO_BYTES) {
        return Response.json({ error: "图片大小须在 1B – 4MB 之间。" }, { status: 413 });
      }
    } else {
      return Response.json({ error: "请使用 multipart/form-data 或 JSON dataUrl 上传图片。" }, { status: 415 });
    }
  } catch {
    return Response.json({ error: "读取上传图片失败。" }, { status: 400 });
  }

  const detected = detectImageType(buf);
  if (!detected) {
    return Response.json({ error: "文件内容不是有效的 PNG / JPEG / WebP 图片。" }, { status: 400 });
  }

  const compressed = await compressWorkshopPhoto(buf, detected);
  const stem = `qc_${crypto.randomBytes(6).toString("hex")}`;
  const photoId = `${stem}.${compressed.ext}`;
  const thumbFile = `${stem}-thumb.webp`;
  const root = sitePhotosRootDir();
  const dir = path.resolve(root, "factory-orders", orderId);
  const absFile = path.resolve(dir, photoId);
  const absThumb = path.resolve(dir, thumbFile);
  if (!absFile.startsWith(root + path.sep) || !absThumb.startsWith(root + path.sep)) {
    return Response.json({ error: "非法文件路径。" }, { status: 400 });
  }

  await fs.promises.mkdir(dir, { recursive: true });
  await Promise.all([
    fs.promises.writeFile(absFile, compressed.mainBuf),
    ...(compressed.thumbBuf ? [fs.promises.writeFile(absThumb, compressed.thumbBuf)] : []),
  ]);

  const photoUrl = `/api/factory/orders/${encodeURIComponent(orderId)}/photo/${encodeURIComponent(photoId)}`;
  return Response.json(
    {
      ok: true,
      photoId,
      mime: compressed.mime,
      bytes: compressed.mainBuf.length,
      ...(compressed.thumbBuf ? { thumbBytes: compressed.thumbBuf.length } : {}),
      originalBytes: buf.length,
      photoUrl,
      thumbUrl: `${photoUrl}?thumb=1`,
    },
    { status: 201 },
  );
}
