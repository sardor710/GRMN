import type { Metadata } from "next";
import "./fenix-8.css";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { Fenix8Client } from "@/components/fenix-8/Fenix8Client";
import { getTranslations } from "next-intl/server";
import { ScopedMessages } from "@/i18n/ScopedMessages";
import { initPageLocale } from "@/i18n/page-locale";
import { ROUTE_LOCALES, localizedSeo } from "@/i18n/seo";

export async function generateMetadata({ params }: PageProps<"/[lang]/minisite/fenix-8">): Promise<Metadata> {
  const locale = await initPageLocale(params);
  const t = await getTranslations({ locale, namespace: "Fenix8" });
  return {
    title: t("meta.title"),
    description: t("meta.description"),
    ...localizedSeo({ path: "/minisite/fenix-8", locale, indexedLocales: ROUTE_LOCALES["minisite:fenix-8"] }),
  };
}

export default async function Fenix8Page({ params }: PageProps<"/[lang]/minisite/fenix-8">) {
  await initPageLocale(params);
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />
      <main className="f8-root flex-1 bg-black">
        <ScopedMessages namespaces={["Fenix8"]}>
          <Fenix8Client />
        </ScopedMessages>
      </main>
      <SiteFooter />
    </div>
  );
}
