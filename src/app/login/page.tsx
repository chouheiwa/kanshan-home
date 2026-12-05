import type { Metadata } from "next";
import { cookies } from "next/headers";
import LoginPage from "@/components/home/LoginPage";
import { AUTH_COOKIE, ensureDefaultAdmin, resolveAccountScope, resolveAuthToken, safeNextPath } from "@/lib/auth";
import { ensureDemoFactoryAccounts, resolveFactorySessionFromUser } from "@/lib/factoryAuth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "登录 · 看山家装：AI 3D全屋设计与佛山直采",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; tab?: string; zhihu_oauth?: string; error?: string; reason?: string }>;
}) {
  ensureDefaultAdmin();
  ensureDemoFactoryAccounts();
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE)?.value;
  const user = resolveAuthToken(token);
  const accountScope = resolveAccountScope(user);
  const factorySession = resolveFactorySessionFromUser(user);
  const sp = await searchParams;
  const nextPath = safeNextPath(sp.next);
  const initialTab = sp.tab === "factory" ? "factory" : "owner";
  return (
    <LoginPage
      initialUser={user}
      initialAccountScope={accountScope}
      initialFactory={
        factorySession
          ? { id: factorySession.factory.id, name: factorySession.factory.name, role: factorySession.member.role }
          : null
      }
      initialTab={initialTab}
      nextPath={nextPath}
      initialZhihuOAuth={sp.zhihu_oauth}
      initialErrorParam={sp.error}
      initialReason={sp.reason}
    />
  );
}
