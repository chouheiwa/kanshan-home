// Server-only privacy-isolated file path helper for site inspection photo evidence.
import path from "node:path";
import { isSafeDesignId } from "./customAssets";
import { isSafeSitePhotoId } from "./constructionTracker";
import type { RasterPlanFormat } from "./imageFormats";

export function sitePhotosRootDir(): string {
  return path.resolve(process.env.KANSHAN_UPLOADS_DIR || path.join(process.cwd(), "data/uploads"));
}

export function extForPhotoMime(mime: string): RasterPlanFormat | null {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return null;
}

export function resolveSafeSitePhotoFile(
  designId: string,
  photoId: string,
  ext: RasterPlanFormat,
): string {
  if (!isSafeDesignId(designId) || !isSafeSitePhotoId(photoId)) {
    throw new Error("Invalid site photo identifier.");
  }
  const root = sitePhotosRootDir();
  const rel = path.join(designId, "site-photos", `${photoId}.${ext}`);
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(root + path.sep)) {
    throw new Error("Path traversal blocked.");
  }
  return abs;
}
