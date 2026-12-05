import HomesPage from "@/components/home/HomesPage";
import { LangProvider } from "@/components/home/ui";
import { computeOfficialHeroKpis } from "@/lib/home/heroKpis";
import { isValidLang } from "@/lib/i18nLang";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const sp = await searchParams;
  const heroKpis = computeOfficialHeroKpis();
  if (isValidLang(sp.lang)) {
    return (
      <LangProvider initialLang={sp.lang}>
        <HomesPage heroKpis={heroKpis} />
      </LangProvider>
    );
  }
  return <HomesPage heroKpis={heroKpis} />;
}
