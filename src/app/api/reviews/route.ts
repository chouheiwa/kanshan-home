// GET 列出審閱；POST 上傳報價單圖片（或貼文字），SSE 推送進度
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import fs from "node:fs/promises";
import path from "node:path";
import { listReviews, newId, reviewDir, saveReview } from "@/lib/store";
import { reviewQuote } from "@/lib/review";
import type { ReviewEvent } from "@/lib/types";

export const maxDuration = 300;

export async function GET() {
  if (process.env.ENABLE_LEGACY_QUOTE !== "1") return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ reviews: await listReviews() });
}

const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/heic": "heic", "image/webp": "webp" };

export async function POST(req: Request) {
  if (process.env.ENABLE_LEGACY_QUOTE !== "1") return Response.json({ error: "not found" }, { status: 404 });
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  const form = await req.formData();
  const file = form.get("file");
  const text = String(form.get("text") ?? "");
  const id = newId();
  let image: string | undefined;

  if (file instanceof File && file.size > 0) {
    const ext = IMAGE_TYPES[file.type];
    if (!ext) return Response.json({ error: "只支持 PNG / JPG / HEIC / WebP 圖片" }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return Response.json({ error: "圖片太大（上限 15MB）" }, { status: 400 });
    await fs.mkdir(reviewDir(id), { recursive: true });
    image = `quote.${ext}`;
    await fs.writeFile(path.join(reviewDir(id), image), Buffer.from(await file.arrayBuffer()));
  } else if (text.trim().length < 20) {
    return Response.json({ error: "請上傳報價單照片，或者貼上報價單文字" }, { status: 400 });
  }

  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream({
    async start(controller) {
      const write = (chunk: string) => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(chunk));
        } catch {
          open = false;
        }
      };
      const send = (e: ReviewEvent) => write(`data: ${JSON.stringify(e)}\n\n`);
      const ping = setInterval(() => write(": keep-alive\n\n"), 10_000);
      try {
        const result = await reviewQuote(
          { imagePath: image ? path.join(reviewDir(id), image) : undefined, text },
          (message) => send({ type: "step", message }),
        );
        await saveReview({ id, createdAt: Date.now(), image, ...result });
        send({ type: "done", id });
      } catch (e) {
        send({ type: "error", message: (e as Error).message });
      } finally {
        clearInterval(ping);
        if (open) {
          open = false;
          try {
            controller.close();
          } catch {}
        }
      }
    },
    cancel() {
      open = false;
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
}
