// Privacy-isolated streaming route for a home's persisted original floorplan underlay image.
import { isSafeDesignId } from "@/lib/home/customAssets";
import { readFloorplanSourceImage } from "@/lib/home/floorplanImageFs";
import { loadDesign } from "@/lib/home/store";
import { assertDesignAccess } from "@/lib/session";

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!isSafeDesignId(id)) {
    return Response.json({ error: "not found" }, { status: 404 });
  }
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;

  const design = await loadDesign(id);
  const homeId = design?.homeId;
  const asset = design?.importedFloorplan?.recognition?.sourceImageAsset;
  if (!homeId || !asset) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const bytes = readFloorplanSourceImage(homeId, asset);
  if (!bytes) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": asset.mime,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
