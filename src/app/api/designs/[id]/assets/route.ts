// Stage 9: Custom Showroom Texture & .glb 3D Model Upload API (privacy-isolated per design).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { report } from "@/lib/home/budget";
import {
  MAX_ASSETS_PER_DESIGN,
  MAX_GLB_BYTES,
  MAX_TEXTURE_BYTES,
  customAssetUrl,
  customModelItemId,
  extForMime,
  isSafeAssetId,
  isSafeDesignId,
  safeAssetRelativePath,
  sanitizeAssetName,
  validateGlbUpload,
  validateTextureUpload,
  type CustomAsset,
  type CustomGlbAsset,
  type CustomTextureAsset,
} from "@/lib/home/customAssets";
import { authRequiredResponse, resolveAuthSession } from "@/lib/auth";
import { designFloorplan } from "@/lib/home/floorplan";
import { roomInterior } from "@/lib/home/geometry";
import { countUserCustomAssets, loadDesign, updateDesign } from "@/lib/home/store";
import { LIMITS, clientIp, limited } from "@/lib/rateLimit";
import { assertDesignAccess } from "@/lib/session";

const MAX_ASSETS_PER_ACCOUNT = 50;
const MAX_TOTAL_BYTES_PER_ACCOUNT = 100 * 1024 * 1024; // 100 MB per account

export function uploadsRootDir(): string {
  return path.resolve(process.env.KANSHAN_UPLOADS_DIR || path.join(process.cwd(), "data/uploads"));
}

export function resolveSafeAssetFile(designId: string, assetId: string, ext: string): string {
  const root = uploadsRootDir();
  const rel = safeAssetRelativePath(designId, assetId, ext);
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(root + path.sep)) {
    throw new Error("Path traversal blocked.");
  }
  return abs;
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  if (!isSafeDesignId(id)) return Response.json({ error: "not found" }, { status: 404 });
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const design = await loadDesign(id);
  if (!design) return Response.json({ error: "not found" }, { status: 404 });
  const assets = design.customAssets ?? { items: [] };
  return Response.json({
    customAssets: assets,
    urls: Object.fromEntries(assets.items.map((a) => [a.id, customAssetUrl(id, a.id)])),
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  if (!isSafeDesignId(id)) return Response.json({ error: "not found" }, { status: 404 });
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;

  const authUser = resolveAuthSession(req);
  if (!authUser) {
    return authRequiredResponse("请先登录后再上传自定义贴图或 .glb 3D 模型。", {
      action: "asset_upload",
    });
  }
  const blocked = limited([LIMITS.upload, `user:${authUser.id}`], [LIMITS.upload, `ip:${clientIp(req)}`]);
  if (blocked) return blocked;

  const existing = await loadDesign(id);
  if (!existing) return Response.json({ error: "not found" }, { status: 404 });
  if ((existing.customAssets?.items?.length ?? 0) >= MAX_ASSETS_PER_DESIGN) {
    return Response.json({ error: `Maximum ${MAX_ASSETS_PER_DESIGN} custom assets per design.` }, { status: 422 });
  }
  const accountUsage = countUserCustomAssets(authUser.id);
  if (accountUsage.count >= MAX_ASSETS_PER_ACCOUNT) {
    return Response.json({ error: `Maximum ${MAX_ASSETS_PER_ACCOUNT} custom assets per account.` }, { status: 422 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "Expected multipart/form-data upload." }, { status: 400 });
  }

  const kind = String(form.get("kind") ?? "").trim();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "Missing uploaded file." }, { status: 400 });
  }

  const maxBytes = kind === "glb" ? MAX_GLB_BYTES : MAX_TEXTURE_BYTES;
  if (file.size <= 0) {
    return Response.json({ error: "Uploaded file is empty." }, { status: 400 });
  }
  if (file.size > maxBytes) {
    return Response.json(
      { error: `File exceeds limit (${Math.round(maxBytes / (1024 * 1024))} MB).` },
      { status: 413 },
    );
  }
  if (accountUsage.totalBytes + file.size > MAX_TOTAL_BYTES_PER_ACCOUNT) {
    return Response.json(
      { error: "Account custom asset storage quota exceeded (max 100 MB)." },
      { status: 413 },
    );
  }

  const buf = new Uint8Array(await file.arrayBuffer());
  const assetId = crypto.randomBytes(8).toString("hex");
  const createdAt = Date.now();

  let asset: CustomAsset;
  let ext: string;

  if (kind === "texture") {
    const widthMm = Number(form.get("widthMm") ?? 800);
    const heightMm = Number(form.get("heightMm") ?? 800);
    const surface = String(form.get("surface") ?? "floor") === "wall" ? "wall" : "floor";
    const check = validateTextureUpload(buf, file.type || "", widthMm, heightMm);
    if (!check.ok) return Response.json({ error: check.error }, { status: 422 });
    const resolvedExt = extForMime(check.mime);
    if (!resolvedExt) return Response.json({ error: "Unsupported image format." }, { status: 422 });
    ext = resolvedExt;
    const rawRoughness = form.get("roughness");
    const roughness = rawRoughness !== null && Number.isFinite(Number(rawRoughness))
      ? Math.max(0.08, Math.min(1, Number(rawRoughness)))
      : undefined;
    asset = {
      id: assetId,
      kind: "texture",
      name: sanitizeAssetName(form.get("name") || file.name.replace(/\.[^.]+$/, ""), "Showroom texture"),
      mime: check.mime,
      bytes: buf.byteLength,
      widthMm: check.widthMm,
      heightMm: check.heightMm,
      surface,
      ...(roughness !== undefined ? { roughness } : {}),
      createdAt,
    } satisfies CustomTextureAsset;
  } else if (kind === "glb") {
    const w = Number(form.get("w") ?? 1);
    const d = Number(form.get("d") ?? 1);
    const h = Number(form.get("h") ?? 1);
    const check = validateGlbUpload(buf, { w, d, h });
    if (!check.ok) return Response.json({ error: check.error }, { status: 422 });
    ext = "glb";
    asset = {
      id: assetId,
      kind: "glb",
      name: sanitizeAssetName(form.get("name") || file.name.replace(/\.[^.]+$/, ""), "Custom 3D model"),
      mime: "model/gltf-binary",
      bytes: buf.byteLength,
      w: check.w,
      d: check.d,
      h: check.h,
      createdAt,
    } satisfies CustomGlbAsset;
  } else {
    return Response.json({ error: 'Invalid asset kind (expected "texture" or "glb").' }, { status: 400 });
  }

  let filePath: string;
  try {
    filePath = resolveSafeAssetFile(id, assetId, ext);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, buf);
  } catch (e) {
    return Response.json({ error: (e as Error).message || "Failed to store asset." }, { status: 500 });
  }

  const applyRoomId = String(form.get("applyRoomId") ?? "").trim();
  const autoPlaceGlb = String(form.get("autoPlace") ?? "") === "1";

  const updated = await updateDesign(id, (d) => {
    const cur = d.customAssets ? structuredClone(d.customAssets) : { items: [] };
    cur.items = [...cur.items, asset].slice(-MAX_ASSETS_PER_DESIGN);

    if (asset.kind === "texture" && applyRoomId) {
      const fp = d.awaitingFloorplan ? null : designFloorplan(d);
      const validRoom = applyRoomId === "*" || !!fp?.rooms.some((r) => r.id === applyRoomId);
      if (validRoom) {
        if (asset.surface === "floor" && applyRoomId !== "*") {
          cur.roomFloors = { ...(cur.roomFloors ?? {}), [applyRoomId]: { assetId: asset.id, widthMm: asset.widthMm, heightMm: asset.heightMm } };
        } else if (asset.surface === "wall") {
          cur.roomWalls = { ...(cur.roomWalls ?? {}), [applyRoomId]: { assetId: asset.id, widthMm: asset.widthMm, heightMm: asset.heightMm } };
        }
      }
    }

    d.customAssets = cur;

    if (asset.kind === "glb" && autoPlaceGlb && !d.awaitingFloorplan) {
      const fp = designFloorplan(d);
      const targetRoom =
        (applyRoomId ? fp.rooms.find((r) => r.id === applyRoomId) : undefined) ??
        fp.rooms.find((r) => r.kind === "living") ??
        fp.rooms[0];
      if (targetRoom) {
        const pt = roomInterior(targetRoom.polygon);
        const uid = `cg${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
        d.placements = [
          ...d.placements,
          {
            uid,
            itemId: customModelItemId(asset.id),
            roomId: targetRoom.id,
            x: Math.round(pt.x * 100) / 100,
            z: Math.round(pt.z * 100) / 100,
            rot: 0,
          },
        ];
      }
    }
    return d;
  });

  if (!updated) {
    try { fs.unlinkSync(filePath); } catch {}
    return Response.json({ error: "not found" }, { status: 404 });
  }

  return Response.json(
    {
      asset,
      url: customAssetUrl(id, asset.id),
      design: updated,
      ...report(updated),
    },
    { status: 201 },
  );
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!resolveAuthSession(req)) {
    return authRequiredResponse("请先登录后再删除自定义素材。", { action: "delete_asset" });
  }
  const id = (await ctx.params).id;
  if (!isSafeDesignId(id)) return Response.json({ error: "not found" }, { status: 404 });
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;

  const url = new URL(req.url);
  const assetId = url.searchParams.get("assetId") ?? "";
  if (!isSafeAssetId(assetId)) {
    return Response.json({ error: "Invalid assetId." }, { status: 400 });
  }

  let removed: CustomAsset | undefined;
  const updated = await updateDesign(id, (d) => {
    const cur = d.customAssets;
    if (!cur) return d;
    removed = cur.items.find((a) => a.id === assetId);
    if (!removed) return d;
    cur.items = cur.items.filter((a) => a.id !== assetId);
    if (cur.roomFloors) {
      for (const [roomId, b] of Object.entries(cur.roomFloors)) {
        if (b.assetId === assetId) delete cur.roomFloors[roomId];
      }
      if (!Object.keys(cur.roomFloors).length) delete cur.roomFloors;
    }
    if (cur.roomWalls) {
      for (const [roomId, b] of Object.entries(cur.roomWalls)) {
        if (b.assetId === assetId) delete cur.roomWalls[roomId];
      }
      if (!Object.keys(cur.roomWalls).length) delete cur.roomWalls;
    }
    const modelItemId = customModelItemId(assetId);
    d.placements = d.placements.filter((p) => p.itemId !== modelItemId);
    return d;
  });

  if (!updated) return Response.json({ error: "not found" }, { status: 404 });
  if (!removed) return Response.json({ error: "Asset not found." }, { status: 404 });

  const ext = extForMime(removed.mime);
  if (ext) {
    try {
      const filePath = resolveSafeAssetFile(id, assetId, ext);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
  }

  return Response.json({ ok: true, design: updated, ...report(updated) });
}
