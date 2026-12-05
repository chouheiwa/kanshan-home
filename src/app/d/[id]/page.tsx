// 方案导出页（业主）：/d/<方案id>。分享给别人用页面上的「复制分享链接」，那是只读链接 /s/<token>。
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AUTH_COOKIE, isFactoryOnlyUser, resolveAuthToken } from "@/lib/auth";
import { loadDesign } from "@/lib/home/store";
import { classifyDesignPageAccess } from "@/lib/session";
import ExportView from "@/components/home/ExportView";

export const dynamic = "force-dynamic";

export default async function ExportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const currentPath = `/d/${id}${sp.lang ? `?lang=${encodeURIComponent(sp.lang)}` : ""}`;
  const cookieStore = await cookies();
  const user = resolveAuthToken(cookieStore.get(AUTH_COOKIE)?.value);
  if (!user) {
    redirect(`/login?next=${encodeURIComponent(currentPath)}&reason=auth_required`);
  }
  if (isFactoryOnlyUser(user)) {
    redirect(`/login?tab=owner&reason=factory_needs_zhihu`);
  }
  const hdrs = await headers();
  const access = await classifyDesignPageAccess(
    new Request("http://localhost", { headers: { cookie: hdrs.get("cookie") ?? "" } }),
    id,
  );
  if (access === "login_required") {
    redirect(`/login?next=${encodeURIComponent(currentPath)}&reason=private`);
  }
  if (access === "missing") notFound();
  const d = await loadDesign(id);
  if (!d || d.awaitingFloorplan) notFound();
  return <ExportView d={d} langParam={sp.lang} mode="owner" />;
}
