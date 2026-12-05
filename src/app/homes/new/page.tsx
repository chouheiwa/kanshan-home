import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import NewHome from "@/components/home/NewHome";
import { AUTH_COOKIE, isFactoryOnlyUser, resolveAuthToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Page() {
  const cookieStore = await cookies();
  const user = resolveAuthToken(cookieStore.get(AUTH_COOKIE)?.value);
  if (!user) {
    redirect("/login?next=/homes/new&reason=auth_required");
  }
  if (isFactoryOnlyUser(user)) {
    redirect("/login?tab=owner&reason=factory_needs_zhihu");
  }
  return <NewHome />;
}
