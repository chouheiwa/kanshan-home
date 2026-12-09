// Server-only persisted storage helper for compressed original floorplan underlay images.
// Stores <= 1280px, <= 350KB JPEG files per home under data/uploads/homes/<homeId>/ so the
// main SQLite JSON stays compact while Studio 2D & WallEditCanvas can stream the underlay.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { detectRasterFormatFromBytes } from "./imageFormats";
import { sitePhotosRootDir } from "./sitePhotosFs";
import type { FloorplanSourceImageAsset } from "./types";

const MAX_DECODED_INPUT_BYTES = 6 * 1024 * 1024;
const MAX_STORED_BYTES = 350 * 1024;
const SAFE_HOME_ID = /^[a-z0-9]{6,24}$/;
const SAFE_ASSET_ID = /^[a-zA-Z0-9_-]{6,48}$/;

function extForMime(mime: FloorplanSourceImageAsset["mime"]): "jpg" | "png" | "webp" {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

export function resolveSafeFloorplanImageFile(
  homeId: string,
  assetId: string,
  ext: "jpg" | "png" | "webp",
): string {
  if (!SAFE_HOME_ID.test(homeId) || !SAFE_ASSET_ID.test(assetId)) {
    throw new Error("Invalid floorplan underlay identifier.");
  }
  const root = sitePhotosRootDir();
  const abs = path.resolve(root, "homes", homeId, `floorplan-${assetId}.${ext}`);
  if (!abs.startsWith(root + path.sep)) {
    throw new Error("Path traversal blocked.");
  }
  return abs;
}

export async function saveFloorplanSourceImage(
  homeId: string,
  dataUrl: string,
): Promise<FloorplanSourceImageAsset | null> {
  if (!SAFE_HOME_ID.test(homeId) || typeof dataUrl !== "string") return null;
  const trimmed = dataUrl.trim();
  const match = trimmed.match(/^data:image\/(jpeg|jpg|pjpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;

  const rawBuf = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (!rawBuf.length || rawBuf.length > MAX_DECODED_INPUT_BYTES) return null;
  if (!detectRasterFormatFromBytes(rawBuf)) return null;

  const base = sharp(rawBuf, { limitInputPixels: 40_000_000 })
    .rotate()
    .flatten({ background: "#ffffff" });

  let { data, info } = await base
    .clone()
    .resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  if (data.byteLength > MAX_STORED_BYTES) {
    ({ data, info } = await base
      .clone()
      .resize(1024, 1024, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 70, mozjpeg: true })
      .toBuffer({ resolveWithObject: true }));
  }

  if (data.byteLength > MAX_STORED_BYTES) {
    ({ data, info } = await base
      .clone()
      .resize(860, 860, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 62, mozjpeg: true })
      .toBuffer({ resolveWithObject: true }));
  }

  const assetId = `fp_${crypto.randomBytes(6).toString("hex")}`;
  const filePath = resolveSafeFloorplanImageFile(homeId, assetId, "jpg");
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, data);

  return {
    id: assetId,
    mime: "image/jpeg",
    width: info.width,
    height: info.height,
  };
}

export function readFloorplanSourceImage(
  homeId: string,
  asset: FloorplanSourceImageAsset,
): Buffer | null {
  try {
    const filePath = resolveSafeFloorplanImageFile(homeId, asset.id, extForMime(asset.mime));
    if (!fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath);
  } catch {
    return null;
  }
}
