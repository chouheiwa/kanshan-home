// /factory：认证版佛山合作工厂工作台（B2B 多角色 RBAC + 租户隔离 + 多单排产履约）
import type { Metadata } from "next";
import { cookies } from "next/headers";
import FactoryPortal from "@/components/home/FactoryPortal";
import { LangProvider } from "@/components/home/langContext";
import "./factory.css";
import { AUTH_COOKIE, ensureDefaultAdmin, resolveAuthToken } from "@/lib/auth";
import {
  ensureDemoFactoryAccountsOnce,
  listFactoryMembers,
  resolveFactorySessionFromUser,
} from "@/lib/factoryAuth";
import { loadAuthenticatedFactoryDesk } from "@/lib/home/factoryDesk";
import { resolveServerLang } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "佛山合作工厂工作台 · 看山家装：AI 3D全屋设计与佛山直采",
  robots: { index: false, follow: false },
};

export default async function FactoryPortalPage({
  searchParams,
}: {
  searchParams?: Promise<{ lang?: string }>;
}) {
  ensureDefaultAdmin();
  ensureDemoFactoryAccountsOnce();
  const sp = searchParams ? await searchParams : undefined;
  const initialLang = await resolveServerLang(sp?.lang, "zh-Hans");
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE)?.value;
  const user = resolveAuthToken(token);
  const session = resolveFactorySessionFromUser(user);

  if (!session) {
    return (
      <LangProvider initialLang={initialLang}>
        <FactoryPortal
          initialSession={null}
          initialDesk={null}
          initialMembers={[]}
          signedInUser={user}
        />
      </LangProvider>
    );
  }

  const desk = await loadAuthenticatedFactoryDesk(session.factory, undefined, {
    includePanels: false,
    eventLimit: 3,
  });
  const members = session.permissions.canManageMembers ? listFactoryMembers(session.factory.id) : [];

  return (
    <LangProvider initialLang={initialLang}>
      <FactoryPortal
        initialSession={session}
        initialDesk={desk}
        initialMembers={members}
        signedInUser={user}
      />
    </LangProvider>
  );
}
