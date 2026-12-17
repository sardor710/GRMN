import { notFound, permanentRedirect } from "next/navigation";
import { isSystemSlug } from "@/lib/footer/schema";
import { localizeHref } from "@/i18n/routing";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { decodeRouteParam } from "@/lib/route-params";
import { cmsBackend } from "@/server/cms/source";
import { getDatabase } from "@/server/db/client";
import { readInfoPage, type PublicInfoPage } from "@/server/cms/info-pages-read";
import { initPageLocale } from "@/i18n/page-locale";
import { localizedSeo } from "@/i18n/seo";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { InfoArticle } from "@/components/footer/InfoArticle";

// Info pages written in Admin ▸ Footer (plan M2). Rendered per request so a publish, unpublish or noindex change is
// live at once; only published pages exist here (drafts are reachable by their private link only).
export const dynamic = "force-dynamic";

async function load(slug: string, locale: string): Promise<PublicInfoPage | null> {
  if (cmsBackend() !== "postgres") return null;
  return readInfoPage(slug, locale, getDatabase().pool);
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string; slug: string }> }): Promise<Metadata> {
  const locale = await initPageLocale(params);
  const page = await load(decodeRouteParam((await params).slug), locale);
  if (!page) return { title: (await getTranslations({ locale, namespace: "NotFound" }))("heading"), robots: { index: false, follow: false } };
  const title = page.seoTitle || page.title;
  const description = page.seoDescription || undefined;
  const seo = localizedSeo({ path: `/info/${page.slug}`, locale, indexedLocales: page.indexedLocales, canonicalOverride: page.canonicalUrl || undefined, noIndex: page.noIndex });
  return {
    title, description, alternates: seo.alternates, robots: seo.robots,
    openGraph: { title, description, ...seo.openGraph, siteName: "Garmin", type: "article", ...(page.ogImage ? { images: [{ url: page.ogImage, width: 1200, height: 630, alt: title }] } : {}) },
  };
}

export default async function InfoPage({ params }: { params: Promise<{ lang: string; slug: string }> }) {
  const locale = await initPageLocale(params);
  const slug = decodeRouteParam((await params).slug);
  // Built-in pages live at /<slug> (the footer links there); this address would only duplicate them.
  if (isSystemSlug(slug)) permanentRedirect(localizeHref(`/${slug}`, locale));
  const page = await load(slug, locale);
  if (!page) notFound();
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <SiteHeader />
      <main className="flex-1"><InfoArticle title={page.title} body={page.body} /></main>
      <SiteFooter />
    </div>
  );
}
