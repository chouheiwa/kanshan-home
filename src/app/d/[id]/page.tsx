// 方案导出页（业主）：/d/<方案id>。分享给别人用页面上的「复制分享链接」，那是只读链接 /s/<token>。
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { loadDesign } from "@/lib/home/store";
import { classifyDesignPageAccess } from "@/lib/session";
import ExportView from "@/components/home/ExportView";

export const dynamic = "force-dynamic";

export default async function ExportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const hdrs = await headers();
  const access = await classifyDesignPageAccess(
    new Request("http://localhost", { headers: { cookie: hdrs.get("cookie") ?? "" } }),
    id,
  );
  if (access === "login_required") {
    const currentPath = `/d/${id}${sp.lang ? `?lang=${encodeURIComponent(sp.lang)}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(currentPath)}&reason=private`);
  }
  if (access === "missing") notFound();
  const d = await loadDesign(id);
  if (!d || d.awaitingFloorplan) notFound();
  return <ExportView d={d} langParam={sp.lang} mode="owner" />;
}
