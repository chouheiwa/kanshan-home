import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import NewHome from "@/components/home/NewHome";
import { LangProvider } from "@/components/home/ui";
import { AUTH_COOKIE, isFactoryOnlyUser, resolveAuthToken } from "@/lib/auth";
import { isValidLang } from "@/lib/i18nLang";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const cookieStore = await cookies();
  const user = resolveAuthToken(cookieStore.get(AUTH_COOKIE)?.value);
  // Strict 2B/2C isolation: pure Foshan factory accounts must switch to a Zhihu homeowner account.
  // Unauthenticated guests are allowed to preview & select floorplans here; actual creation/import
  // triggers in-place contextual Zhihu OAuth login and remains 401-protected on all backend APIs.
  if (user && isFactoryOnlyUser(user)) {
    redirect("/login?tab=owner&reason=factory_needs_zhihu");
  }
  const sp = await searchParams;
  return isValidLang(sp.lang) ? (
    <LangProvider initialLang={sp.lang}>
      <NewHome />
    </LangProvider>
  ) : (
    <NewHome />
  );
}
