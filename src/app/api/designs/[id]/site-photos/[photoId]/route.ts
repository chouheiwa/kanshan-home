// Authenticated, path-traversal-safe binary streaming route for site inspection photo evidence.
import fs from "node:fs";
import { isSafeSitePhotoId } from "@/lib/home/constructionTracker";
import { isSafeDesignId } from "@/lib/home/customAssets";
import { extForPhotoMime, resolveSafeSitePhotoFile } from "@/lib/home/sitePhotosFs";
import { loadDesign } from "@/lib/home/store";
import { assertDesignAccess } from "@/lib/session";

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string; photoId: string }> },
) {
  const { id, photoId } = await ctx.params;
  if (!isSafeDesignId(id) || !isSafeSitePhotoId(photoId)) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;

  const design = await loadDesign(id);
  const photo = design?.construction?.inspections?.photos?.find((p) => p.id === photoId);
  if (!photo) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const ext = extForPhotoMime(photo.mime);
  if (!ext) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  let filePath: string;
  try {
    filePath = resolveSafeSitePhotoFile(id, photoId, ext);
  } catch {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  if (!fs.existsSync(filePath)) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const bytes = fs.readFileSync(filePath);
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": photo.mime,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
