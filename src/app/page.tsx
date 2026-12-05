import HomesPage from "@/components/home/HomesPage";
import { LangProvider } from "@/components/home/ui";
import { isValidLang } from "@/lib/i18nLang";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const sp = await searchParams;
  if (isValidLang(sp.lang)) {
    return (
      <LangProvider initialLang={sp.lang}>
        <HomesPage />
      </LangProvider>
    );
  }
  return <HomesPage />;
}
