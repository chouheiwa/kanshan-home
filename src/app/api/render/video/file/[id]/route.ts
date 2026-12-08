// GET & HEAD /api/render/video/file/[id]:
// Streams persisted MiniMax-H3 MP4 files from `render-video-cache/` with full HTTP Byte Range (206) support
// for smooth Chrome / Safari / iOS mobile `<video>` playback and seeking.
import fs from "node:fs";
import { Readable } from "node:stream";
import { isValidVideoCacheKey, parseHttpRange, readCachedVideoStat } from "@/lib/home/aiVideoRender";

export const runtime = "nodejs";

function buildDisposition(id: string, req: Request): string {
  try {
    const dl = new URL(req.url).searchParams.get("download");
    const filename = `kanshan-minimax-h3-${id.slice(0, 12)}.mp4`;
    return dl === "1" || dl === "true" ? `attachment; filename="${filename}"` : `inline; filename="${filename}"`;
  } catch {
    return `inline; filename="kanshan-minimax-h3.mp4"`;
  }
}

async function handleVideoFile(req: Request, id: string, headOnly: boolean): Promise<Response> {
  if (!isValidVideoCacheKey(id)) {
    return Response.json({ error: "Invalid video cache id." }, { status: 400 });
  }

  const stat = readCachedVideoStat(id);
  if (!stat) {
    return Response.json({ error: "Video not found." }, { status: 404 });
  }

  const disposition = buildDisposition(id, req);
  const rangeHeader = req.headers.get("range");

  if (rangeHeader) {
    const parsed = parseHttpRange(rangeHeader, stat.size);
    if (parsed && !parsed.ok) {
      return new Response(null, {
        status: 416,
        headers: {
          "Content-Range": `bytes */${stat.size}`,
          "Accept-Ranges": "bytes",
        },
      });
    }
    if (parsed && parsed.ok) {
      const headers = new Headers({
        "Content-Type": "video/mp4",
        "Content-Range": `bytes ${parsed.start}-${parsed.end}/${parsed.totalSize}`,
        "Content-Length": String(parsed.chunkSize),
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=86400, immutable",
        "Content-Disposition": disposition,
      });
      if (headOnly) {
        return new Response(null, { status: 206, headers });
      }
      const stream = fs.createReadStream(stat.filePath, { start: parsed.start, end: parsed.end });
      return new Response(Readable.toWeb(stream) as ReadableStream, { status: 206, headers });
    }
  }

  const headers = new Headers({
    "Content-Type": "video/mp4",
    "Content-Length": String(stat.size),
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=86400, immutable",
    "Content-Disposition": disposition,
  });
  if (headOnly) {
    return new Response(null, { status: 200, headers });
  }
  const stream = fs.createReadStream(stat.filePath);
  return new Response(Readable.toWeb(stream) as ReadableStream, { status: 200, headers });
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handleVideoFile(req, id, false);
}

export async function HEAD(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handleVideoFile(req, id, true);
}
