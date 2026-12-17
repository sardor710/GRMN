import type { Metadata } from "next";
import "./garmin-pay.css";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { GarminPayClient } from "@/components/garmin-pay/GarminPayClient";
import { getTranslations } from "next-intl/server";
import { initPageLocale } from "@/i18n/page-locale";
import { ScopedMessages } from "@/i18n/ScopedMessages";
import { ROUTE_LOCALES, localizedSeo } from "@/i18n/seo";

export async function generateMetadata({ params }: PageProps<"/[lang]/minisite/garmin-pay">): Promise<Metadata> {
  const locale = await initPageLocale(params);
  const t = await getTranslations({ locale, namespace: "GarminPay" });
  return {
    title: t("minisiteTitle"),
    description: t("minisiteDescription"),
    ...localizedSeo({ path: "/minisite/garmin-pay", locale, indexedLocales: ROUTE_LOCALES["minisite:garmin-pay"] }),
  };
}

export default async function GarminPayMinisitePage({ params }: PageProps<"/[lang]/minisite/garmin-pay">) {
  await initPageLocale(params);
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />
      <main className="gp-root flex-1 bg-white">
        <ScopedMessages namespaces={["GarminPay"]}>
          <GarminPayClient />
        </ScopedMessages>
      </main>
      <SiteFooter />
    </div>
  );
}
