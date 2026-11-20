// 只读分享页：/s/<token>。和导出页同一套内容，但不显示方案 id、询价单和编辑入口。
import { notFound } from "next/navigation";
import { loadDesign, resolveShareToken } from "@/lib/home/store";
import ExportView from "@/components/home/ExportView";

export const dynamic = "force-dynamic";

export default async function SharePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ lang?: string }> }) {
  const token = (await params).token;
  const id = resolveShareToken(token);
  const d = id ? await loadDesign(id) : null;
  if (!d || d.awaitingFloorplan) notFound();
  return <ExportView d={d} langParam={(await searchParams).lang} mode="share" shareToken={token} />;
}
