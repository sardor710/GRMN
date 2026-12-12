// Draft preview (preview links, M2): /{lang}/preview/{token} shows an unpublished product or blog post exactly as the
// storefront would render it, for whoever holds the token. Unknown, revoked, regenerated and already published links
// are a plain 404. The page counts no view, carries no structured data and is kept out of search engines
// (robots metadata here; no-store / X-Robots-Tag / no-referrer headers in next.config.ts; Disallow in robots.ts).
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { decodeRouteParam } from "@/lib/route-params";
import { getProductDetailPreview } from "@/lib/products";
import { resolvePreviewLink } from "@/server/content/runtime";
import { getCMSService } from "@/server/cms/runtime";
import { initPageLocale } from "@/i18n/page-locale";
import { ProductPageBody } from "../../p/[code]/product-page";
import { ArticleView } from "../../blog/[slug]/article-view";
import { productPath } from "@/lib/catalog/product-url";

// Never cached: the token decides, per request, whether anything is shown.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Preview", robots: { index: false, follow: false } };
}

export default async function PreviewPage({ params }: { params: Promise<{ lang: string; token: string }> }) {
  const locale = await initPageLocale(params);
  const token = decodeRouteParam((await params).token);
  const target = await resolvePreviewLink(token);
  if (!target) notFound();

  if (target.kind === "product") {
    const detail = await getProductDetailPreview(target.id, locale);
    if (!detail) notFound();
    return <ProductPageBody locale={locale} detail={detail} path={productPath(detail.productCode ?? detail.id)} preview />;
  }

  const rawBlog = await getCMSService().previewContent("blog", target.id);
  if (!rawBlog) notFound();
  return <ArticleView locale={locale} slug={rawBlog.slug} rawBlog={rawBlog} preview />;
}
