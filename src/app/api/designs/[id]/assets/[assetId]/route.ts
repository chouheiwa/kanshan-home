// Stage 9: Privacy-isolated binary streaming route for uploaded custom textures and .glb models.
import fs from "node:fs";
import { extForMime, isSafeAssetId, isSafeDesignId } from "@/lib/home/customAssets";
import { loadDesign } from "@/lib/home/store";
import { assertDesignAccess } from "@/lib/session";
import { resolveSafeAssetFile } from "../route";

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string; assetId: string }> },
) {
  const { id, assetId } = await ctx.params;
  if (!isSafeDesignId(id) || !isSafeAssetId(assetId)) {
    return Response.json({ error: "not found" }, { status: 404 });
  }
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;

  const design = await loadDesign(id);
  const asset = design?.customAssets?.items?.find((a) => a.id === assetId);
  if (!asset) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const ext = extForMime(asset.mime);
  if (!ext) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  let filePath: string;
  try {
    filePath = resolveSafeAssetFile(id, assetId, ext);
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
      "Content-Type": asset.mime,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
