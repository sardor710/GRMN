import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { MarqSubNav } from "@/components/marq/MarqSubNav";
import { Marq2Hero } from "@/components/marq/Marq2Hero";
import { MarqTextIntro } from "@/components/marq/MarqTextIntro";
import { MarqFireDamascusMerged } from "@/components/marq/MarqFireDamascusMerged";
import { MarqLifestyleCarousel } from "@/components/marq/MarqLifestyleCarousel";
import { MarqQuality } from "@/components/marq/MarqQuality";
import { MarqDesign } from "@/components/marq/MarqDesign";
import { MarqMaterials } from "@/components/marq/MarqMaterials";
import { MarqFeatureCallouts } from "@/components/marq/MarqFeatureCallouts";
import { MarqBands } from "@/components/marq/MarqBands";
import { MarqLegacy } from "@/components/marq/MarqLegacy";
import { MarqProductCarousel } from "@/components/marq/MarqProductCarousel";
import { MarqSignup } from "@/components/marq/MarqSignup";
import { MarqScrollVideo } from "@/components/marq/MarqScrollVideo";
import { getTranslations } from "next-intl/server";
import { ScopedMessages } from "@/i18n/ScopedMessages";
import { initPageLocale } from "@/i18n/page-locale";
import { ROUTE_LOCALES, localizedSeo } from "@/i18n/seo";

export async function generateMetadata({ params }: PageProps<"/[lang]/minisite/marq2">): Promise<Metadata> {
  const locale = await initPageLocale(params);
  const t = await getTranslations({ locale, namespace: "Marq" });
  return {
    title: t("meta.title"),
    description: t("meta.description"),
    ...localizedSeo({ path: "/minisite/marq2", locale, indexedLocales: ROUTE_LOCALES["minisite:marq2"] }),
  };
}

export default async function Marq2MinisitePage({ params }: PageProps<"/[lang]/minisite/marq2">) {
  const locale = await initPageLocale(params);
  const t = await getTranslations({ locale, namespace: "Marq" });
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />
      <main className="flex-1 bg-black">
        <ScopedMessages namespaces={["Marq"]}>
          <MarqSubNav />
          <Marq2Hero />
          <MarqTextIntro />
          <MarqFireDamascusMerged />
          <MarqLifestyleCarousel />
          <MarqQuality />
          <MarqDesign />
          <MarqScrollVideo
            src="/marq/video/damascus.mp4"
            title={t("video.title")}
            subtitle={t("video.subtitle")}
            ctaLabel={t("video.watchNow")}
            ctaHref="https://youtu.be/ZpPMtWS7WQ0?si=e7RPT4ZBJzVWvHb9"
          />
          <MarqMaterials />
          <MarqFeatureCallouts />
          <MarqBands />
          <MarqLegacy />
          <MarqProductCarousel />
          <MarqSignup />
        </ScopedMessages>
      </main>
      <SiteFooter />
    </div>
  );
}
