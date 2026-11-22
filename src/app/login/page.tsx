import { cookies } from "next/headers";
import LoginPage from "@/components/home/LoginPage";
import { AUTH_COOKIE, ensureDefaultAdmin, resolveAuthToken, safeNextPath } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  ensureDefaultAdmin();
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE)?.value;
  const user = resolveAuthToken(token);
  const nextPath = safeNextPath((await searchParams).next);
  return <LoginPage initialUser={user} nextPath={nextPath} />;
}
