// Private link: /{lang}/preview/{token} shows a product, blog post or info page exactly as the storefront would render
// it, in ANY status (draft, published, archived), for whoever holds the token. Unknown and revoked tokens are a plain
// 404. The page counts no view, carries no structured data and is kept out of search engines (robots metadata here;
// no-store / X-Robots-Tag / no-referrer headers in next.config.ts; Disallow in robots.ts). The token path is never
// listed in sitemap, feeds or lists.
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { decodeRouteParam } from "@/lib/route-params";
import { getProductDetailPreview } from "@/lib/products";
import { resolvePreviewLink } from "@/server/content/runtime";
import { getCMSService } from "@/server/cms/runtime";
import { getInfoPageForPreview } from "@/server/cms/info-pages-read";
import { initPageLocale } from "@/i18n/page-locale";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { ProductPageBody } from "../../p/[code]/product-page";
import { ArticleView } from "../../blog/[slug]/article-view";
import { InfoArticle } from "@/components/footer/InfoArticle";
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

  if (target.kind === "page") {
    const page = await getInfoPageForPreview(target.id, locale);
    if (!page) notFound();
    return (
      <div className="flex min-h-screen flex-col bg-white">
        <SiteHeader />
        <main className="flex-1">
          <InfoArticle title={page.title} body={page.body} />
        </main>
        <SiteFooter />
      </div>
    );
  }

  const rawBlog = await getCMSService().previewContent("blog", target.id);
  if (!rawBlog) notFound();
  return <ArticleView locale={locale} slug={rawBlog.slug} rawBlog={rawBlog} preview />;
}
