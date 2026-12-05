// Authenticated, path-traversal-safe on-site inspection photo archive upload & deletion API.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { requireOwnerSession } from "@/lib/auth";
import { report } from "@/lib/home/budget";
import { RENO_PHASES, type RenoPhase } from "@/lib/home/checklists";
import {
  isSafeSitePhotoId,
  MAX_SITE_PHOTO_BYTES,
  MAX_SITE_PHOTOS_PER_DESIGN,
  sitePhotoUrl,
  type SiteInspectionPhoto,
} from "@/lib/home/constructionTracker";
import { isSafeDesignId } from "@/lib/home/customAssets";
import { detectRasterFormatFromBytes, rasterFormatToMime } from "@/lib/home/imageFormats";
import { extForPhotoMime, resolveSafeSitePhotoFile } from "@/lib/home/sitePhotosFs";
import { loadDesign, updateDesign } from "@/lib/home/store";
import { clientIp, limited, LIMITS } from "@/lib/rateLimit";
import { assertDesignAccess } from "@/lib/session";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  if (!isSafeDesignId(id)) return Response.json({ error: "not found" }, { status: 404 });

  const auth = requireOwnerSession(req, "请先登录后再上传现场验收留底照片。", {
    action: "site_photo_upload",
  });
  if (!auth.ok) return auth.response;

  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;

  const blocked = limited(
    [LIMITS.upload, `user:${auth.user.id}`],
    [LIMITS.upload, `ip:${clientIp(req)}`],
  );
  if (blocked) return blocked;

  const existing = await loadDesign(id);
  if (!existing) return Response.json({ error: "not found" }, { status: 404 });

  const curPhotos = existing.construction?.inspections?.photos ?? [];
  if (curPhotos.length >= MAX_SITE_PHOTOS_PER_DESIGN) {
    return Response.json(
      { error: `Maximum ${MAX_SITE_PHOTOS_PER_DESIGN} site inspection photos per design.` },
      { status: 422 },
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "Expected multipart/form-data upload." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "Missing photo file." }, { status: 400 });
  }
  if (file.size <= 0) {
    return Response.json({ error: "Uploaded photo is empty." }, { status: 400 });
  }
  if (file.size > MAX_SITE_PHOTO_BYTES) {
    return Response.json(
      { error: `Photo exceeds limit (${Math.round(MAX_SITE_PHOTO_BYTES / (1024 * 1024))} MB).` },
      { status: 413 },
    );
  }

  const rawPhase = String(form.get("phase") ?? "mep_rough_in").trim();
  const phase: RenoPhase = RENO_PHASES.includes(rawPhase as RenoPhase)
    ? (rawPhase as RenoPhase)
    : "mep_rough_in";
  const rawCaption = String(form.get("caption") ?? "").replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 180);
  const rawRoomId = String(form.get("roomId") ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);

  const buf = new Uint8Array(await file.arrayBuffer());
  const format = detectRasterFormatFromBytes(buf);
  if (!format) {
    return Response.json(
      { error: "Only verified JPG, JPEG, PNG, or WebP images are supported." },
      { status: 422 },
    );
  }

  const mime = rasterFormatToMime(format);
  const photoId = crypto.randomBytes(8).toString("hex");
  const photo: SiteInspectionPhoto = {
    id: photoId,
    phase,
    caption: rawCaption || file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "现场验收留底",
    ...(rawRoomId ? { roomId: rawRoomId } : {}),
    mime,
    bytes: buf.byteLength,
    createdAt: Date.now(),
  };

  try {
    const filePath = resolveSafeSitePhotoFile(id, photoId, format);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, buf);
  } catch (e) {
    return Response.json({ error: (e as Error).message || "Failed to store photo." }, { status: 500 });
  }

  const updated = await updateDesign(id, (d) => {
    const cur = d.construction ? structuredClone(d.construction) : {};
    const ins = cur.inspections ?? { checks: {}, photos: [] };
    ins.photos = [...(ins.photos ?? []), photo].slice(-MAX_SITE_PHOTOS_PER_DESIGN);
    cur.inspections = ins;
    d.construction = cur;
    return d;
  });

  if (!updated) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({
    photo,
    url: sitePhotoUrl(id, photo.id),
    design: updated,
    ...report(updated),
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  if (!isSafeDesignId(id)) return Response.json({ error: "not found" }, { status: 404 });

  const auth = requireOwnerSession(req, "请先登录后再删除现场验收照片。", {
    action: "site_photo_delete",
  });
  if (!auth.ok) return auth.response;

  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;

  const url = new URL(req.url);
  const photoId = url.searchParams.get("photoId") ?? "";
  if (!isSafeSitePhotoId(photoId)) {
    return Response.json({ error: "Invalid photoId." }, { status: 400 });
  }

  let removedPhoto: SiteInspectionPhoto | undefined;
  const updated = await updateDesign(id, (d) => {
    const photos = d.construction?.inspections?.photos ?? [];
    removedPhoto = photos.find((p) => p.id === photoId);
    if (!removedPhoto || !d.construction?.inspections) return d;
    d.construction.inspections.photos = photos.filter((p) => p.id !== photoId);
    return d;
  });

  if (!updated) return Response.json({ error: "not found" }, { status: 404 });
  if (removedPhoto) {
    const ext = extForPhotoMime(removedPhoto.mime);
    if (ext) {
      try {
        const filePath = resolveSafeSitePhotoFile(id, photoId, ext);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {}
    }
  }

  return Response.json({ design: updated, ...report(updated) });
}
