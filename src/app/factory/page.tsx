// /factory：认证版佛山合作工厂工作台（B2B 多角色 RBAC + 租户隔离 + 多单排产履约）
import type { Metadata } from "next";
import { cookies } from "next/headers";
import FactoryPortal from "@/components/home/FactoryPortal";
import { AUTH_COOKIE, ensureDefaultAdmin, resolveAuthToken } from "@/lib/auth";
import {
  ensureDemoFactoryAccounts,
  listFactoryMembers,
  resolveFactorySessionFromUser,
} from "@/lib/factoryAuth";
import { loadAuthenticatedFactoryDesk } from "@/lib/home/factoryDesk";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "佛山合作工厂工作台 · 看山家装：AI 3D全屋设计与佛山直采",
  robots: { index: false, follow: false },
};

export default async function FactoryPortalPage() {
  ensureDefaultAdmin();
  ensureDemoFactoryAccounts();
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE)?.value;
  const user = resolveAuthToken(token);
  const session = resolveFactorySessionFromUser(user);

  if (!session) {
    return (
      <FactoryPortal
        initialSession={null}
        initialDesk={null}
        initialMembers={[]}
        signedInUser={user}
      />
    );
  }

  const desk = await loadAuthenticatedFactoryDesk(session.factory);
  const members = session.permissions.canManageMembers ? listFactoryMembers(session.factory.id) : [];

  return (
    <FactoryPortal
      initialSession={session}
      initialDesk={desk}
      initialMembers={members}
      signedInUser={user}
    />
  );
}
