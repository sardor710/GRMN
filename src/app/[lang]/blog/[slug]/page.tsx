import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPost } from "@/lib/blog";
import { decodeRouteParam } from "@/lib/route-params";
import { cmsBackend, readBlog, readBlogsPage } from "@/server/cms/source";
import { ArticleView } from "./article-view";
import { getMetaTranslations, initPageLocale } from "@/i18n/page-locale";
import { localizedSeo } from "@/i18n/seo";
import { localizeBlog, resolveSeoText, translatedLocales } from "@/i18n/translate-record";

// Rendered per request so an admin edit (content, translations, noindex) shows up together with
// the force-dynamic sitemap, without a redeploy.
export const dynamic = "force-dynamic";

export async function generateStaticParams() {
  return (await readBlogsPage({limit:100})).items.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: PageProps<"/[lang]/blog/[slug]">): Promise<Metadata> {
  const locale = await initPageLocale(params);
  const tm = await getMetaTranslations(params);
  const slug = decodeRouteParam((await params).slug);
  // The CMS record is the source of truth (legacy JSON or PostgreSQL); translations overlay it.
  const rawBlog = await readBlog(slug);
  const cmsBlog = rawBlog ? localizeBlog(rawBlog, locale) : undefined;
  const post = cmsBackend()==="legacy"&&cmsBlog ? getPost(slug) : undefined;

  if (!post && !cmsBlog) {
    return { title: tm("blogFallbackTitle") };
  }

  const title =
    resolveSeoText(rawBlog, locale, ["seoTitle", "title"]) ||
    (post ? tm("blogPostTitle", { title: post.title }) : tm("blogShortTitle"));
  const description =
    resolveSeoText(rawBlog, locale, ["seoDescription", "excerpt"]) ||
    cmsBlog?.excerpt ||
    post?.excerpt ||
    tm("blogPostDescription");
  const image = cmsBlog?.ogImage || cmsBlog?.coverImage || post?.image || "/images/blog/triathlon.jpg";
  const seo = localizedSeo({
    path: `/blog/${slug}`,
    locale,
    indexedLocales: translatedLocales(rawBlog ?? {}, ["title", "content"]),
    canonicalOverride: cmsBlog?.canonicalUrl || undefined,
    noIndex: cmsBlog?.noIndex,
  });

  return {
    title,
    description,
    keywords: cmsBlog?.focusKeywords?.join(", "),
    alternates: seo.alternates,
    robots: seo.robots,
    openGraph: {
      title,
      description,
      ...seo.openGraph,
      siteName: "Garmin",
      type: "article",
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: post?.title || title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

export default async function ArticlePage({ params }: PageProps<"/[lang]/blog/[slug]">) {
  const locale = await initPageLocale(params);
  const slug = decodeRouteParam((await params).slug);
  const rawBlog = await readBlog(slug);
  // A changed URL is redirected by the proxy (redirects table) before this page runs.
  if (!rawBlog) notFound();
  return <ArticleView locale={locale} slug={slug} rawBlog={rawBlog} />;
}
