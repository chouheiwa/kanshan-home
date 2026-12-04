import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AUTH_COOKIE, resolveAuthToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Convenience shortcut route: require auth then redirect /new -> /homes/new. */
export default async function NewHomeRedirectPage() {
  const cookieStore = await cookies();
  const user = resolveAuthToken(cookieStore.get(AUTH_COOKIE)?.value);
  if (!user) {
    redirect("/login?next=/homes/new&reason=auth_required");
  }
  redirect("/homes/new");
}
