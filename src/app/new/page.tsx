import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AUTH_COOKIE, isFactoryOnlyUser, resolveAuthToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Convenience shortcut route: keep 2B factory isolation and redirect /new -> /homes/new. */
export default async function NewHomeRedirectPage() {
  const cookieStore = await cookies();
  const user = resolveAuthToken(cookieStore.get(AUTH_COOKIE)?.value);
  if (user && isFactoryOnlyUser(user)) {
    redirect("/login?tab=owner&reason=factory_needs_zhihu");
  }
  redirect("/homes/new");
}
