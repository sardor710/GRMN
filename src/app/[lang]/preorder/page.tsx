import type { Metadata } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { PreorderCheckout } from "@/components/PreorderCheckout";
import { ROUTE_LOCALES, localizedSeo } from "@/i18n/seo";
import { getMetaTranslations, initPageLocale } from "@/i18n/page-locale";

// 0039 (owner 2026-12-06): Pre-order goes straight here — checkout of the one-product pre-order cart; the regular
// cart is not shown or changed.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[lang]/preorder">): Promise<Metadata> {
  const locale = await initPageLocale(params);
  const t = await getMetaTranslations(params);
  return {
    title: t("preorderTitle"),
    // Private page: noindex,follow and no hreflang (ROUTE_LOCALES.preorder is empty).
    ...localizedSeo({ path: "/preorder", locale, indexedLocales: ROUTE_LOCALES.preorder }),
  };
}

export default async function PreorderPage({ params }: PageProps<"/[lang]/preorder">) {
  await initPageLocale(params);
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />
      <main className="flex-1">
        <PreorderCheckout />
      </main>
      <SiteFooter />
    </div>
  );
}
