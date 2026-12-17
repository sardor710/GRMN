"use client";

import { canEditSeo, runSeoBatch, saveSeoMetadata } from "@/lib/admin-seo-actions";
import type { SeoTask } from "@/lib/admin-seo-actions";
import { useState, useMemo } from "react";
import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import {
  Search,
  Sparkles,
  Globe,
  FileCode,
  Shield,
  Layers,
  ArrowUpRight,
  RefreshCw,
  Check,
} from "lucide-react";
import {useAdminCollection} from "@/hooks/useAdminCollection";
import {AdminPageControls} from "@/components/admin/AdminPageControls";
import { AdminModal } from "@/components/admin/AdminModal";
import { SEOEditor } from "@/components/admin/SEOEditor";
import {
  getSiteSEOAudit,
  generateProductSEOMeta,
  generateBlogSEOMeta,
} from "@/lib/seo/analyzer";
import type { CMSProduct, CMSBlog } from "@/lib/cms/types";
import { productPath } from "@/lib/catalog/product-url";
import { LocaleTabs, type ContentLocale } from "@/components/admin/LocaleTabs";
import { TranslationField } from "@/components/admin/TranslationField";
import { translationStatus } from "@/lib/cms/translation-input";
import { getOverlayString, setOverlayValue } from "@/lib/cms/translation-edit";

/** The quick editor translates only the SEO pair; the RU/KK dot counts those two fields. */
const SEO_FIELDS = ["seoTitle", "seoDescription"] as const;
import { Button } from "@/components/admin/ui";
import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";

/** Code samples on the sitemap / robots / structured-data tabs: technical text, shown as is in every admin language. */
const SITEMAP_SAMPLE = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://www.garmin.com/</loc>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>https://www.garmin.com/p/1228429</loc>
    <changefreq>daily</changefreq>
    <priority>0.95</priority>
  </url>
</urlset>`;
const ROBOTS_SAMPLE = `User-agent: *
Allow: /
Disallow: /admin/
Disallow: /admin
Disallow: /api/admin/
Disallow: /api/admin
Disallow: /cart
Disallow: /account

User-agent: Googlebot
Allow: /
Disallow: /admin/
Disallow: /api/admin/

Sitemap: https://www.garmin.com/sitemap.xml`;
const PRODUCT_SCHEMA_SAMPLE = `{
  "@context": "https://schema.org/",
  "@type": "Product",
  "name": "fēnix® 8",
  "image": ["https://www.garmin.com/..."],
  "sku": "GRM-1228429",
  "brand": { "@type": "Brand", "name": "Garmin" },
  "offers": {
    "@type": "Offer",
    "priceCurrency": "USD",
    "price": 799.99,
    "availability": "https://schema.org/InStock"
  },
  "aggregateRating": {
    "@type": "AggregateRating",
    "ratingValue": "4.9",
    "reviewCount": "128"
  }
}`;
const ARTICLE_SCHEMA_SAMPLE = `{
  "@context": "https://schema.org",
  "@type": "Article",
  "headline": "How to Train for a Triathlon",
  "author": { "@type": "Person", "name": "Garmin Editorial" },
  "publisher": { "@type": "Organization", "name": "Garmin" },
  "datePublished": "2026-08-14T00:00:00.000Z"
}`;
const blogPath = (slug: string) => `/blog/${slug}`;

export default function AdminSEOPage({permissions}: {permissions: readonly string[]}) {
  const t = useTranslations("seo");
  const errorText = useAdminErrorText();
  const tc = useTranslations("common");
  const format = useAdminFormat();
  const productPage=useAdminCollection<CMSProduct>("products");
  const blogPage=useAdminCollection<CMSBlog>("blogs");
  const products=productPage.items, blogs=blogPage.items, loading=productPage.loading||blogPage.loading;
  const fetchData=()=>{productPage.reload();blogPage.reload();};
  // ru/kk SEO overlays are stored by the legacy JSON CMS only.
  // Task 24: ru/kk SEO overlays are stored on both backends (PostgreSQL: product/page_version_translations).
  const translatable = true;
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "product" | "blog" | "needs_work">("all");
  const [activeTab, setActiveTab] = useState<"audit" | "sitemap" | "robots" | "schema">("audit");
  const [bulkOptimizing, setBulkOptimizing] = useState(false);
  const [successToast, setSuccessToast] = useState("");
  const [actionError,setActionError] = useState("");

  // Edit Modal State
  const [editingItem, setEditingItem] = useState<{
    type: "product" | "blog";
    data: CMSProduct | CMSBlog;
  } | null>(null);
  const [seoLocale, setSeoLocale] = useState<ContentLocale>("en");
  const [seoSaveError, setSeoSaveError] = useState("");

  const openSeoEditor = (item: { type: "product" | "blog"; data: CMSProduct | CMSBlog }) => {
    setSeoLocale("en");
    setSeoSaveError("");
    setEditingItem(item);
  };


  // Current-page Audit Report
  const auditReport = useMemo(() => {
    return getSiteSEOAudit(products, blogs);
  }, [products, blogs]);

  // Filtered pages list
  const filteredPages = useMemo(() => {
    return auditReport.pages.filter((page) => {
      const matchesSearch =
        page.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        page.url.toLowerCase().includes(searchTerm.toLowerCase());

      if (!matchesSearch) return false;

      if (typeFilter === "product") return page.type === "product";
      if (typeFilter === "blog") return page.type === "blog";
      if (typeFilter === "needs_work") return page.status === "needs_work" || page.status === "critical";
      return true;
    });
  }, [auditReport.pages, searchTerm, typeFilter]);

  const handleBulkOptimize = async () => {
    setBulkOptimizing(true); setActionError(""); setSuccessToast("");
    try {
      const tasks: SeoTask[] = [];
      for (const prod of products) if (!prod.seoTitle || !prod.seoDescription || !prod.focusKeywords?.length) {
        const gen=generateProductSEOMeta(prod);
        tasks.push({type:"product",id:prod.id,version:prod.version,updates:{seoTitle:prod.seoTitle||gen.seoTitle,seoDescription:prod.seoDescription||gen.seoDescription,focusKeywords:prod.focusKeywords?.length?prod.focusKeywords:gen.focusKeywords}});
      }
      for (const blog of blogs) if (!blog.seoTitle || !blog.seoDescription || !blog.focusKeywords?.length) {
        const gen=generateBlogSEOMeta(blog);
        tasks.push({type:"blog",id:blog.id,version:blog.version,updates:{seoTitle:blog.seoTitle||gen.seoTitle,seoDescription:blog.seoDescription||gen.seoDescription,focusKeywords:blog.focusKeywords?.length?blog.focusKeywords:gen.focusKeywords}});
      }
      const result=await runSeoBatch(tasks,permissions,task=>saveSeoMetadata(fetch,task.type,task.id,task.updates,task.version));
      await fetchData();
      setSuccessToast(t("toast.batchSaved", { products: result.products, blogs: result.blogs }));
      if(result.failed||result.skipped)setActionError(t("errors.batchPartial", { failed: result.failed, skipped: result.skipped }));
    } catch {setActionError(t("errors.batchFailed"));}
    finally {setBulkOptimizing(false);}
  };
  const handleSaveEditedSEO = async (updates: {
    seoTitle:string;seoDescription:string;focusKeywords:string[];canonicalUrl?:string;noIndex?:boolean;ogImage?:string;
  }) => {
    if(!editingItem)return;
    setActionError("");setSuccessToast("");setSeoSaveError("");
    if(!canEditSeo(editingItem.type,permissions)){setActionError(t("errors.forbidden"));return;}
    try {
      // editingItem.data carries `translations` (RU/KK SEO edits); the legacy API merges them per locale.
      const translations = translatable && editingItem.data.translations ? { translations: editingItem.data.translations } : {};
      await saveSeoMetadata(fetch,editingItem.type,editingItem.data.id,{...updates,...translations},editingItem.data.version);
      setEditingItem(null);
      await fetchData();
      setSuccessToast(t("toast.saved"));
    }catch(failure){setSeoSaveError(errorText(failure, t("errors.saveFailed")));}
  };

  const scoreBadgeColor =
    auditReport.overallScore >= 85
      ? "text-black bg-garmin-badge-lime/25 border-garmin-badge-lime"
      : auditReport.overallScore >= 70
      ? "text-garmin-blue bg-muted border-garmin-control"
      : "text-black bg-garmin-badge-gold/20 border-garmin-badge-gold";

  return (
    <div className="space-y-6">
      <p className="text-sm">{t("pagesNote")}</p>
      <p className="text-sm font-semibold">{t("pages.products")}</p><AdminPageControls page={productPage} />
      <p className="text-sm font-semibold">{t("pages.articles")}</p><AdminPageControls page={blogPage} />
      {actionError && <p role="alert" className="border border-garmin-error bg-white p-3 text-sm text-garmin-error">{actionError}</p>}
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="g-heading g-h2 text-black">SEO</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {t("intro")}
          </p>
        </div>

        <Button variant="primary" size="md"
          type="button"
          onClick={handleBulkOptimize}
          disabled={bulkOptimizing || (!canEditSeo("product",permissions) && !canEditSeo("blog",permissions))}
        >
          {bulkOptimizing ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          <span>{t("optimize")}</span>
        </Button>
      </div>

      {/* Toast Notification */}
      {successToast && (
        <div className="p-3.5 bg-garmin-badge-lime/25 border border-garmin-badge-lime text-black text-xs font-semibold flex items-center gap-2 rounded-none">
          <Check className="h-4 w-4 text-black" />
          <span>{successToast}</span>
        </div>
      )}

      {/* Top Metrics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Overall SEO Health Score */}
        <div className="p-4 border border-border bg-white rounded-none flex items-center gap-4">
          <div className={`flex flex-col items-center justify-center h-14 w-14 border rounded-none ${scoreBadgeColor}`}>
            <span className="text-xl font-bold leading-none tabular-nums">{auditReport.overallScore}</span>
            <span className="text-xs font-semibold opacity-80">{t("metrics.grade", { grade: auditReport.grade })}</span>
          </div>
          <div>
            <span className="text-xs text-muted-foreground font-semibold block">
              {t("metrics.score")}
            </span>
            <span className="text-xs font-semibold text-black mt-0.5 block">
              {auditReport.overallScore >= 80 ? t("metrics.scoreHigh") : t("metrics.scoreLow")}
            </span>
          </div>
        </div>

        {/* Total Indexed Pages */}
        <div className="p-4 border border-border bg-white rounded-none">
          <span className="text-xs text-muted-foreground font-semibold block">
            {t("metrics.pages")}
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold leading-[30px] tabular-nums text-black">{format.number(auditReport.stats.totalPages)}</span>
            <span className="text-xs text-muted-foreground">{t("metrics.activeUrls", { count: auditReport.stats.totalPages })}</span>
          </div>
        </div>

        {/* Fully Optimized Pages */}
        <div className="p-4 border border-border bg-white rounded-none">
          <span className="text-xs text-muted-foreground font-semibold block">
            {t("metrics.optimized")}
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="mt-1 text-2xl font-bold leading-[30px] tabular-nums text-black">
              {auditReport.stats.excellent + auditReport.stats.good}
            </span>
            <span className="text-xs text-muted-foreground">{t("metrics.scoreAtLeast", { score: 70 })}</span>
          </div>
        </div>

        {/* Pages Needing Work */}
        <div className="p-4 border border-border bg-white rounded-none">
          <span className="text-xs text-muted-foreground font-semibold block">
            {t("metrics.attention")}
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="mt-1 text-2xl font-bold leading-[30px] tabular-nums text-black">
              {auditReport.stats.needsWork + auditReport.stats.critical}
            </span>
            <span className="text-xs text-muted-foreground">{t("metrics.pagesUnit", { count: auditReport.stats.needsWork + auditReport.stats.critical })}</span>
          </div>
        </div>

        {/* Missing Descriptions */}
        <div className="p-4 border border-border bg-white rounded-none">
          <span className="text-xs text-muted-foreground font-semibold block">
            {t("metrics.missingKeywords")}
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold leading-[30px] tabular-nums text-black">
              {auditReport.stats.missingKeywords}
            </span>
            <span className="text-xs text-muted-foreground">{t("metrics.unassigned")}</span>
          </div>
        </div>
      </div>

      {/* Main Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-border pb-3 flex-wrap">
        <button
          type="button"
          onClick={() => setActiveTab("audit")}
          className={`px-4 py-2 text-xs font-semibold flex items-center gap-2 transition-colors rounded-none ${
            activeTab === "audit"
              ? "bg-black text-white"
              : "bg-white text-neutral-600 hover:text-black border border-border"
          }`}
        >
          <Layers className="h-3.5 w-3.5" /> {t("tabs.audit")}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("sitemap")}
          className={`px-4 py-2 text-xs font-semibold flex items-center gap-2 transition-colors rounded-none ${
            activeTab === "sitemap"
              ? "bg-black text-white"
              : "bg-white text-neutral-600 hover:text-black border border-border"
          }`}
        >
          <FileCode className="h-3.5 w-3.5" /> {t("tabs.sitemap")}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("robots")}
          className={`px-4 py-2 text-xs font-semibold flex items-center gap-2 transition-colors rounded-none ${
            activeTab === "robots"
              ? "bg-black text-white"
              : "bg-white text-neutral-600 hover:text-black border border-border"
          }`}
        >
          <Shield className="h-3.5 w-3.5" /> {t("tabs.robots")}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("schema")}
          className={`px-4 py-2 text-xs font-semibold flex items-center gap-2 transition-colors rounded-none ${
            activeTab === "schema"
              ? "bg-black text-white"
              : "bg-white text-neutral-600 hover:text-black border border-border"
          }`}
        >
          <Globe className="h-3.5 w-3.5" /> {t("tabs.schema")}
        </button>
      </div>

      {/* TAB 1: AUDIT TABLE */}
      {activeTab === "audit" && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 p-4 border border-border bg-white rounded-none">
            {/* Search Input */}
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t("searchPlaceholder")} aria-label={t("searchPlaceholder")}
                className="w-full bg-white border border-border focus:border-black rounded-none pl-9 pr-3 py-2 text-sm text-black focus:outline-none placeholder-neutral-400"
              />
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setTypeFilter("all")}
                className={`px-3 py-1.5 rounded-none text-xs font-semibold transition-colors ${
                  typeFilter === "all"
                    ? "bg-black text-white"
                    : "bg-white border border-border text-neutral-600 hover:text-black"
                }`}
              >
                {t("filter.all", { count: format.number(auditReport.pages.length) })}
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter("product")}
                className={`px-3 py-1.5 rounded-none text-xs font-semibold transition-colors ${
                  typeFilter === "product"
                    ? "bg-black text-white"
                    : "bg-white border border-border text-neutral-600 hover:text-black"
                }`}
              >
                {t("filter.products", { count: format.number(products.length) })}
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter("blog")}
                className={`px-3 py-1.5 rounded-none text-xs font-semibold transition-colors ${
                  typeFilter === "blog"
                    ? "bg-black text-white"
                    : "bg-white border border-border text-neutral-600 hover:text-black"
                }`}
              >
                {t("filter.blogs", { count: format.number(blogs.length) })}
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter("needs_work")}
                className={`px-3 py-1.5 rounded-none text-xs font-semibold transition-colors ${
                  typeFilter === "needs_work"
                    ? "bg-garmin-badge-gold/20 text-black border border-garmin-badge-gold"
                    : "bg-white border border-border text-black hover:border-black"
                }`}
              >
                {t("filter.needsWork", { count: format.number(auditReport.stats.needsWork + auditReport.stats.critical) })}
              </button>
            </div>
          </div>

          {/* Audit Data Table */}
          <div className="border border-border bg-white rounded-none overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted text-black uppercase tracking-[-0.2px] font-bold text-xs">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">{t("table.page")}</th>
                  <th className="py-3.5 px-4 font-semibold">{t("table.type")}</th>
                  <th className="py-3.5 px-4 font-semibold">{t("table.url")}</th>
                  <th className="py-3.5 px-4 font-semibold">{t("table.health")}</th>
                  <th className="py-3.5 px-4 font-semibold">{t("table.snippet")}</th>
                  <th className="py-3.5 px-4 font-semibold text-right">{t("table.actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-black">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-muted-foreground">
                      <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-garmin-blue" />
                      {t("loading")}
                    </td>
                  </tr>
                ) : filteredPages.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-muted-foreground">
                      {t("empty")}
                    </td>
                  </tr>
                ) : (
                  filteredPages.map((page) => {
                    const pillColor =
                      page.score >= 85
                        ? "text-black bg-garmin-badge-lime/25 border-garmin-badge-lime"
                        : page.score >= 70
                        ? "text-garmin-blue bg-muted border-garmin-control"
                        : page.score >= 50
                        ? "text-black bg-garmin-badge-gold/20 border-garmin-badge-gold"
                        : "text-garmin-error bg-white border-garmin-error";

                    return (
                      <tr key={`${page.type}-${page.id}`} className="hover:bg-neutral-50/80 transition-colors">
                        {/* Title & Name */}
                        <td className="py-3.5 px-4">
                          <span className="font-semibold text-black block truncate max-w-[240px]">
                            {page.title}
                          </span>
                          <span className="text-xs text-muted-foreground truncate block max-w-[240px]">
                            {page.seoTitle || t("row.noTitle")}
                          </span>
                        </td>

                        {/* Type */}
                        <td className="py-3.5 px-4">
                          <span className="px-2 py-0.5 rounded-none text-xs font-semibold capitalize bg-neutral-100 border border-border text-neutral-700">
                            {t(`type.${page.type}`)}
                          </span>
                        </td>

                        {/* URL */}
                        <td className="py-3.5 px-4 tabular-nums text-xs text-neutral-600">
                          <a
                            href={page.url}
                            target="_blank"
                            rel="noreferrer"
                            className="hover:text-garmin-blue flex items-center gap-1 group"
                          >
                            <span className="truncate max-w-[140px]">{page.url}</span>
                            <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                          </a>
                        </td>

                        {/* SEO Health Score */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-0.5 text-xs font-semibold rounded-none border ${pillColor}`}>
                              {page.score}/100
                            </span>
                            {page.issuesCount > 0 && (
                              <span className="text-xs text-black">
                                {t("row.tips", { count: page.issuesCount })}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Google Snippet Preview */}
                        <td className="py-3.5 px-4 max-w-[260px]">
                          <p className="text-xs text-neutral-600 line-clamp-2 leading-relaxed">
                            {page.seoDescription || (
                              <span className="text-black italic">{t("row.noDescription")}</span>
                            )}
                          </p>
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-4 text-right">
                          <Button variant="outline" size="sm"
                            type="button"
                            disabled={!canEditSeo(page.type==="product"?"product":"blog",permissions)}
                            onClick={() => {
                              if (!canEditSeo(page.type==="product"?"product":"blog",permissions)) return;
                              if (page.type === "product") {
                                const prod = products.find((p) => p.id === page.id);
                                if (prod) openSeoEditor({ type: "product", data: prod });
                              } else {
                                const blog = blogs.find((b) => b.id === page.id);
                                if (blog) openSeoEditor({ type: "blog", data: blog });
                              }
                            }}
                          >
                            <span>{t("row.edit")}</span>
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: SITEMAP INSPECTOR */}
      {activeTab === "sitemap" && (
        <div className="space-y-4 p-6 border border-border bg-white rounded-none">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="g-heading g-h4 text-black">{t("sitemap.title")}</h3>
              <p className="text-sm text-muted-foreground mt-1">
                {t.rich("sitemap.intro", { code: (chunks) => <code className="bg-neutral-100 px-1 py-0.5 text-xs text-black">{chunks}</code> })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="g-btn g-btn--secondary">
                <span>{t("sitemap.viewXml")}</span>
              </a>
              {/* Owner 2026-11-23: Google Merchant Center product feeds, one item per variant (add the URL in Merchant Center ▸ Feeds). */}
              {(["en", "ru", "kz"] as const).map((file) => (
                <a key={file} href={`/feeds/google/${file}.xml`} target="_blank" rel="noreferrer" className="g-btn g-btn--secondary">
                  <span>{t("sitemap.merchantFeed", { language: file.toUpperCase() })}</span>
                </a>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-none bg-neutral-50 border border-border tabular-nums text-xs text-black space-y-2 overflow-x-auto">
            <pre className="leading-relaxed">{`<!-- ${t("sitemap.sampleComment")} -->\n${SITEMAP_SAMPLE}`}</pre>
          </div>
        </div>
      )}

      {/* TAB 3: ROBOTS.TXT INSPECTOR */}
      {activeTab === "robots" && (
        <div className="space-y-4 p-6 border border-border bg-white rounded-none">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="g-heading g-h4 text-black">{t("robots.title")}</h3>
              <p className="text-sm text-muted-foreground mt-1">
                {t.rich("robots.intro", { code: (chunks) => <code className="bg-neutral-100 px-1 py-0.5 text-xs text-black">{chunks}</code> })}
              </p>
            </div>
            <a
              href="/robots.txt"
              target="_blank"
              rel="noreferrer"
              className="g-btn g-btn--secondary"
            >
              <span>{t("robots.view")}</span>
            </a>
          </div>

          <pre className="p-4 rounded-none bg-neutral-50 border border-border tabular-nums text-xs text-black leading-relaxed overflow-x-auto">
{ROBOTS_SAMPLE}
          </pre>
        </div>
      )}

      {/* TAB 4: SCHEMA VALIDATOR */}
      {activeTab === "schema" && (
        <div className="space-y-4 p-6 border border-border bg-white rounded-none">
          <div>
            <h3 className="g-heading g-h4 text-black">{t("schema.title")}</h3>
            <p className="text-sm text-muted-foreground mt-1">
              {t("schema.intro")}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="p-4 rounded-none bg-neutral-50 border border-border">
              <span className="font-semibold text-xs text-garmin-blue block mb-2">
                {t("schema.product")}
              </span>
              <pre className="tabular-nums text-xs text-black overflow-x-auto leading-relaxed">
{PRODUCT_SCHEMA_SAMPLE}
              </pre>
            </div>

            <div className="p-4 rounded-none bg-neutral-50 border border-border">
              <span className="font-semibold text-xs text-garmin-blue block mb-2">
                {t("schema.article")}
              </span>
              <pre className="tabular-nums text-xs text-black overflow-x-auto leading-relaxed">
{ARTICLE_SCHEMA_SAMPLE}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* QUICK EDIT SEO MODAL */}
      {editingItem && (
        <AdminModal
          isOpen={true}
          onClose={() => setEditingItem(null)}
          title={t("modal.title", { name: editingItem.type === "product" ? (editingItem.data as CMSProduct).name : (editingItem.data as CMSBlog).title })}
          maxWidth="4xl"
        >
          <div className="space-y-6">
            {translatable && <LocaleTabs
              value={seoLocale}
              onChange={setSeoLocale}
              status={{
                ru: translationStatus(editingItem.data, "ru", SEO_FIELDS),
                kk: translationStatus(editingItem.data, "kk", SEO_FIELDS),
              }}
            />}
            {seoLocale !== "en" ? (
              <div className="space-y-4">
                <TranslationField
                  label={t("modal.seoTitle")}
                  field="seoTitle"
                  value={getOverlayString(editingItem.data.translations, seoLocale, ["seoTitle"])}
                  source={editingItem.data.seoTitle}
                  onChange={(v) =>
                    setEditingItem({
                      type: editingItem.type,
                      data: {
                        ...editingItem.data,
                        translations: setOverlayValue(editingItem.data.translations, seoLocale, ["seoTitle"], v),
                      },
                    })
                  }
                />
                <TranslationField
                  label={t("modal.seoDescription")}
                  field="seoDescription"
                  multiline
                  rows={3}
                  value={getOverlayString(editingItem.data.translations, seoLocale, ["seoDescription"])}
                  source={editingItem.data.seoDescription}
                  onChange={(v) =>
                    setEditingItem({
                      type: editingItem.type,
                      data: {
                        ...editingItem.data,
                        translations: setOverlayValue(editingItem.data.translations, seoLocale, ["seoDescription"], v),
                      },
                    })
                  }
                />
                <p className="text-xs text-muted-foreground">
                  {t("modal.sharedNote")}
                </p>
              </div>
            ) : (
            <SEOEditor
              type={editingItem.type}
              nameOrTitle={
                editingItem.type === "product"
                  ? (editingItem.data as CMSProduct).name
                  : (editingItem.data as CMSBlog).title
              }
              defaultDescription={
                editingItem.type === "product"
                  ? (editingItem.data as CMSProduct).description
                  : (editingItem.data as CMSBlog).excerpt
              }
              urlPath={
                editingItem.type === "product"
                  ? productPath((editingItem.data as CMSProduct).productCode ?? editingItem.data.id)
                  : blogPath((editingItem.data as CMSBlog).slug)
              }
              image={
                editingItem.type === "product"
                  ? (editingItem.data as CMSProduct).image
                  : (editingItem.data as CMSBlog).coverImage
              }
              category={editingItem.data.category}
              specs={
                editingItem.type === "product"
                  ? (editingItem.data as CMSProduct).specs
                  : undefined
              }
              seoTitle={editingItem.data.seoTitle || ""}
              seoDescription={editingItem.data.seoDescription || ""}
              focusKeywords={editingItem.data.focusKeywords || []}
              canonicalUrl={editingItem.data.canonicalUrl}
              noIndex={editingItem.data.noIndex}
              ogImage={editingItem.data.ogImage}
              onChange={(updates) => {
                setEditingItem({
                  type: editingItem.type,
                  data: {
                    ...editingItem.data,
                    ...updates,
                  },
                });
              }}
            />
            )}

            {seoSaveError && (
              <p role="alert" className="border border-garmin-error bg-white px-3 py-2 text-xs text-garmin-error">
                {seoSaveError}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-neutral-200">
              <Button variant="outline" size="md"
                type="button"
                onClick={() => setEditingItem(null)}
              >
                {tc("actions.cancel")}
              </Button>
              <Button variant="primary" size="md"
                type="button"
                onClick={() =>
                  handleSaveEditedSEO({
                    seoTitle: editingItem.data.seoTitle || "",
                    seoDescription: editingItem.data.seoDescription || "",
                    focusKeywords: editingItem.data.focusKeywords || [],
                    canonicalUrl: editingItem.data.canonicalUrl,
                    noIndex: editingItem.data.noIndex,
                    ogImage: editingItem.data.ogImage,
                  })
                }
              >
                {t("modal.save")}
              </Button>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}
