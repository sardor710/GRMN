"use client";

import { AutoTranslateButton } from "@/components/admin/AutoTranslateButton";
import { useState } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import {
  Search,
  Trash2,
  Edit,
  ExternalLink,
} from "lucide-react";
import type { CMSBlog, BlogStatus } from "@/lib/cms/types";
import { useAdminCollection } from "@/hooks/useAdminCollection";
import { AdminPageControls } from "@/components/admin/AdminPageControls";
import { writeAdminRecord, archiveAdminRecord } from "@/lib/admin-collection";
import type { BlogTranslatable, Translations } from "@/lib/cms/types";
import { AdminModal } from "@/components/admin/AdminModal";
import { SEOEditor } from "@/components/admin/SEOEditor";
import { LocaleTabs, SharedAcrossLanguages, type ContentLocale } from "@/components/admin/LocaleTabs";
import { TranslationField } from "@/components/admin/TranslationField";
import { translationStatus } from "@/lib/cms/translation-input";
import { getOverlayString, setOverlayValue } from "@/lib/cms/translation-edit";
import { BLOG_SPEC } from "@/i18n/translate-record";
import { BlogBodyField } from "@/components/admin/blog-editor/BlogBodyField";
import { BlogCoverField } from "@/components/admin/blog-editor/BlogCoverField";

/** RU/KK tab is "complete" once title and body are translated (storefront indexing rule). */
const BLOG_REQUIRED_FIELDS = ["title", "content"] as const;
import { BlogPreviewPanel } from "./BlogPreviewPanel";
/** Storefront article path and the default cover: technical values, shown as they are in every admin language. */
const blogPath = (slug: string) => `/blog/${slug}`;
const DEFAULT_COVER = "/images/blog/triathlon.jpg";
import { Button, Select, useStatusLabel } from "@/components/admin/ui";

export default function AdminBlogsPage() {
  const t = useTranslations("blog");
  const tc = useTranslations("common");
  const statusLabel = useStatusLabel();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const collection = useAdminCollection<CMSBlog>("blogs", {search, category:categoryFilter});
  const {items:blogs, loading} = collection;
  // Task 24: ru/kk translations are stored on both backends (PostgreSQL: page_version_translations).
  const translatable = true;
  const fetchBlogs = () => {collection.reload();categoryPage.reload();};
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBlog, setEditingBlog] = useState<CMSBlog | null>(null);
  const [contentLocale, setContentLocale] = useState<ContentLocale>("en");
  const [saveError, setSaveError] = useState("");
  // Remount keys for the CKEditor bodies: a new modal session or an auto-translation loads fresh content.
  const [session, setSession] = useState(0);
  const [translatedAt, setTranslatedAt] = useState(0);
  const [savedCount, setSavedCount] = useState(0);

  // Form State
  const [formData, setFormData] = useState({
    title: "",
    slug: "",
    excerpt: "",
    content: "",
    coverImage: "/images/blog/triathlon.jpg",
    category: "Smartwatches",
    readingTime: "5 min read",
    author: "Garmin Editorial Team",
    status: "published" as BlogStatus,
    seoTitle: "",
    seoDescription: "",
    focusKeywords: [] as string[],
    canonicalUrl: "",
    noIndex: false,
    ogImage: "",
    translations: {} as Translations<BlogTranslatable>,
  });


  const handleOpenAdd = () => {
    setEditingBlog(null);
    setFormData({
      title: "",
      slug: "",
      excerpt: "",
      content: "",
      coverImage: "/images/blog/triathlon.jpg",
      category: "Fitness & Training",
      readingTime: "4 min read",
      author: "Garmin Team",
      status: "published",
      seoTitle: "",
      seoDescription: "",
      focusKeywords: [],
      canonicalUrl: "",
      noIndex: false,
      ogImage: "",
      translations: {},
    });
    setContentLocale("en");
    setSaveError("");
    setSession((n) => n + 1);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (b: CMSBlog) => {
    setEditingBlog(b);
    setFormData({
      title: b.title,
      slug: b.slug,
      excerpt: b.excerpt,
      content: b.content,
      coverImage: b.coverImage,
      category: b.category,
      readingTime: b.readingTime,
      author: b.author,
      status: b.status,
      seoTitle: b.seoTitle || "",
      seoDescription: b.seoDescription || "",
      focusKeywords: b.focusKeywords || [],
      canonicalUrl: b.canonicalUrl || "",
      noIndex: b.noIndex || false,
      ogImage: b.ogImage || "",
      translations: b.translations || {},
    });
    setContentLocale("en");
    setSaveError("");
    setSession((n) => n + 1);
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if(!confirm(collection.backend==="postgres"?t("confirm.archive"):t("confirm.delete"))) return;
    try {
      const item=blogs.find(item=>item.id===id); if(!item) return;
      await archiveAdminRecord(fetch,"blogs",item);
      fetchBlogs();
    } catch(error) { collection.setError(error instanceof Error ? error.message : t("changeFailed")); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError("");
    // The body is a CKEditor field (no native `required`): an article needs some text, a picture or a video.
    if (!/<(img|oembed)\b/i.test(formData.content) && !formData.content.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim()) {
      setContentLocale("en");
      setSaveError(t("editor.bodyRequired"));
      return;
    }
    try {
      // ru/kk overlays are stored by the legacy JSON CMS only (the PostgreSQL service rejects them).
      const { translations, ...base } = formData;
      const payload = {
        ...(editingBlog ? { id: editingBlog.id, ...(editingBlog.version===undefined?{}:{version:editingBlog.version}) } : {}),
        ...base,
        ...(translatable ? { translations } : {}),
        slug: formData.slug || formData.title.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-|-$/g,""),
      };

      await writeAdminRecord(fetch,"blogs",payload);
      setSavedCount((count) => count + 1);
      setIsModalOpen(false);
      fetchBlogs();
    } catch (err) {
      const message = err instanceof Error ? err.message : t("changeFailed");
      const badLocale = /^translations\.(ru|kk)\b/.exec(message)?.[1] as "ru" | "kk" | undefined;
      if (badLocale) { setContentLocale(badLocale); setSaveError(message); return; }
      collection.setError(message);
    }
  };

  const categoryPage=useAdminCollection<{id:string;category:string}>("blogs/categories");
  const filteredBlogs = blogs;

  const categories=Array.from(new Set([...categoryPage.items.map(item=>item.category),...(categoryFilter==="all"?[]:[categoryFilter])]));

  return (
    <div className="space-y-6">
      <AdminPageControls page={collection} />
      <p className="text-xs font-semibold">{t("browseCategories")}</p><AdminPageControls page={categoryPage} />
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="g-heading g-h2 text-black">{t("title")}</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {t("intro")}
          </p>
        </div>

        <Button variant="primary" size="md"
          type="button"
          onClick={handleOpenAdd}
        >
          <span>{t("add")}</span>
        </Button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 border border-border bg-white p-4 sm:flex-row sm:items-center sm:justify-between rounded-none">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("searchPlaceholder")} aria-label={t("searchPlaceholder")}
            className="h-10 w-full border border-border bg-white pl-9 pr-3 text-sm text-black placeholder-neutral-400 focus:border-black focus:outline-none rounded-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground">{t("filter.category")}</span>
          <Select wrapperClassName="inline-flex"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">{t("filter.all")}</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* Articles Table */}
      <div className="border border-border bg-white rounded-none overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-muted text-black text-xs font-bold uppercase tracking-[-0.2px]">
                <th className="py-3.5 px-4 font-semibold">{t("table.article")}</th>
                <th className="py-3.5 px-4 font-semibold">{t("table.category")}</th>
                <th className="py-3.5 px-4 font-semibold">{t("table.author")}</th>
                <th className="py-3.5 px-4 font-semibold">{t("table.readTime")}</th>
                <th className="py-3.5 px-4 font-semibold">{t("table.status")}</th>
                <th className="py-3.5 px-4 font-semibold text-right">{t("table.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-black">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    {t("loading")}
                  </td>
                </tr>
              ) : filteredBlogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    {t("empty")}
                  </td>
                </tr>
              ) : (
                filteredBlogs.map((b) => (
                  <tr key={b.id} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-16 relative bg-neutral-100 border border-border shrink-0 overflow-hidden rounded-none">
                          <Image
                            src={b.coverImage || "/images/blog/triathlon.jpg"}
                            alt={b.title}
                            fill
                            className="object-cover"
                          />
                        </div>
                        <div>
                          <p className="font-semibold text-black line-clamp-1">{b.title}</p>
                          <p className="text-xs text-muted-foreground line-clamp-1 tabular-nums">{blogPath(b.slug)}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="text-xs font-semibold capitalize px-2 py-0.5 bg-neutral-100 text-neutral-700 border border-border rounded-none">
                        {b.category}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-neutral-700 text-xs font-medium">{b.author}</td>
                    <td className="py-3.5 px-4 text-muted-foreground text-xs tabular-nums">{b.readingTime}</td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-none ${
                          b.status === "published"
                            ? "bg-garmin-badge-lime/25 text-black border border-garmin-badge-lime"
                            : "bg-neutral-100 text-neutral-600 border border-border"
                        }`}
                      >
                        {statusLabel(b.status)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <a
                          href={`/blog/${b.slug}`}
                          target="_blank"
                          rel="noreferrer"
                          className="p-2 text-muted-foreground hover:text-black transition-colors rounded-none"
                          title={t("row.view")} aria-label={t("row.view")}
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(b)}
                          className="p-2 text-muted-foreground hover:text-black hover:bg-neutral-100 transition-colors rounded-none"
                          title={t("row.edit")} aria-label={t("row.edit")}
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(b.id)}
                          className="p-2 text-muted-foreground hover:text-garmin-error hover:bg-white transition-colors rounded-none"
                          title={t("row.delete")} aria-label={t("row.delete")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Blog Modal */}
      <AdminModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        maxWidth="3xl"
        title={editingBlog ? t("modal.editTitle") : t("modal.createTitle")}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {collection.error&&<div role="alert" className="border border-garmin-error bg-white p-3 text-sm text-garmin-error">{collection.error}<button type="button" className="ml-3 underline" onClick={()=>{setIsModalOpen(false);collection.reload();}}>{t("reload")}</button></div>}
          {translatable && <LocaleTabs
            value={contentLocale}
            onChange={setContentLocale}
            status={{
              ru: translationStatus(formData, "ru", BLOG_SPEC, BLOG_REQUIRED_FIELDS),
              kk: translationStatus(formData, "kk", BLOG_SPEC, BLOG_REQUIRED_FIELDS),
            }}
          />}
          <AutoTranslateButton kind="blog" record={() => formData} onTranslated={(translations) => { setFormData((prev) => ({ ...prev, translations: translations as typeof prev.translations })); setTranslatedAt((n) => n + 1); }} />

          {contentLocale !== "en" ? (
            <BlogTranslationFields
              key={`${contentLocale}-${session}-${translatedAt}`}
              editorKey={`${session}-${translatedAt}`}
              locale={contentLocale}
              blog={formData}
              onChange={(translations) => setFormData((prev) => ({ ...prev, translations }))}
            />
          ) : (
          <>
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              {t("fields.titleRequired")}
            </label>
            <input
              type="text"
              required
              value={formData.title}
              onChange={(e) => { const value = e.target.value; setFormData((prev) => ({ ...prev, title: value })); }}
              placeholder={t("placeholders.title")}
              className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("fields.slug")}
              </label>
              <input
                type="text"
                value={formData.slug}
                onChange={(e) => { const value = e.target.value; setFormData((prev) => ({ ...prev, slug: value })); }}
                placeholder={t("placeholders.slug")}
                className="h-10 w-full border border-border bg-white px-3 text-sm tabular-nums text-garmin-blue focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("fields.category")}
              </label>
              <input
                type="text"
                value={formData.category}
                onChange={(e) => { const value = e.target.value; setFormData((prev) => ({ ...prev, category: value })); }}
                placeholder={t("placeholders.category")}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
          </div>

          <BlogCoverField value={formData.coverImage} placeholder={DEFAULT_COVER} onChange={(coverImage) => setFormData((prev) => ({ ...prev, coverImage }))} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("fields.readingTime")}
              </label>
              <input
                type="text"
                value={formData.readingTime}
                onChange={(e) => { const value = e.target.value; setFormData((prev) => ({ ...prev, readingTime: value })); }}
                placeholder={t("placeholders.readingTime")}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                {t("fields.author")}
              </label>
              <input
                type="text"
                value={formData.author}
                onChange={(e) => { const value = e.target.value; setFormData((prev) => ({ ...prev, author: value })); }}
                placeholder={t("placeholders.author")}
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              {t("fields.excerptRequired")}
            </label>
            <textarea
              rows={2}
              required
              value={formData.excerpt}
              onChange={(e) => { const value = e.target.value; setFormData((prev) => ({ ...prev, excerpt: value })); }}
              placeholder={t("placeholders.excerpt")}
              className="w-full border border-border bg-white p-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <BlogBodyField id={`en-${session}-${translatedAt}`} label={t("fields.contentRequired")} value={formData.content} onChange={(content) => setFormData((prev) => ({ ...prev, content }))} />

          {/* Search & Social SEO Suite */}
          <div className="pt-4 border-t border-border space-y-3">
            <h4 className="font-sans text-sm font-bold text-black">
              {t("seoHeading")}
            </h4>
            <SEOEditor
              type="blog"
              nameOrTitle={formData.title}
              defaultDescription={formData.excerpt}
              urlPath={`/blog/${formData.slug || "article"}`}
              image={formData.coverImage}
              category={formData.category}
              seoTitle={formData.seoTitle}
              seoDescription={formData.seoDescription}
              focusKeywords={formData.focusKeywords}
              canonicalUrl={formData.canonicalUrl}
              noIndex={formData.noIndex}
              ogImage={formData.ogImage}
              onChange={(updates) => {
                setFormData((prev) => ({
                  ...prev,
                  ...updates,
                }));
              }}
            />
          </div>
          </>
          )}

          {editingBlog ? (
            <BlogPreviewPanel blogId={editingBlog.id} status={editingBlog.status} slug={editingBlog.slug} savedCount={savedCount} />
          ) : (
            <BlogPreviewPanel blogId={null} status="draft" slug="" savedCount={savedCount} />
          )}

          {saveError && (
            <p role="alert" className="border border-garmin-error bg-white px-3 py-2 text-xs text-garmin-error">
              {saveError}
            </p>
          )}

          <div className="flex justify-between items-center pt-4 border-t border-border">
            <div>
              <Select wrapperClassName="inline-flex"
                value={formData.status}
                onChange={(e) => { const value = e.target.value as BlogStatus; setFormData((prev) => ({ ...prev, status: value })); }}
              >
                <option value="published">{statusLabel("published")}</option>
                <option value="draft">{statusLabel("draft")}</option>
              </Select>
            </div>

            <div className="flex gap-3">
              <Button variant="outline" size="md"
                type="button"
                onClick={() => setIsModalOpen(false)}
              >
                {tc("actions.cancel")}
              </Button>
              <Button variant="primary" size="md"
                type="submit"
              >
                {editingBlog ? t("modal.save") : t("modal.publish")}
              </Button>
            </div>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}

type BlogTranslations = Translations<BlogTranslatable>;

interface BlogTranslationFieldsProps {
  locale: "ru" | "kk";
  blog: {
    title: string;
    slug: string;
    excerpt: string;
    content: string;
    coverImage: string;
    category: string;
    readingTime: string;
    author: string;
    status: BlogStatus;
    seoTitle: string;
    seoDescription: string;
    translations: BlogTranslations;
  };
  onChange: (next: BlogTranslations) => void;
  /** Remount key for the body editor (modal session + auto-translation). */
  editorKey: string;
}

/** RU/KK tab: translatable article text; slug, cover, author and status are shared. */
function BlogTranslationFields({ locale, blog, onChange, editorKey }: BlogTranslationFieldsProps) {
  const t = useTranslations("blog");
  const statusLabel = useStatusLabel();
  const get = (field: keyof BlogTranslatable) => getOverlayString(blog.translations, locale, [field]);
  const set = (field: keyof BlogTranslatable) => (value: string) =>
    onChange(setOverlayValue(blog.translations, locale, [field], value));
  return (
    <div className="space-y-4">
      <section className="space-y-2 border border-dashed border-border bg-neutral-50 p-3">
        <SharedAcrossLanguages />
        <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div>
            <dt className="font-semibold text-muted-foreground">{t("shared.slug")}</dt>
            <dd className="mt-1 tabular-nums text-black">{blogPath(blog.slug || "—")}</dd>
          </div>
          <div>
            <dt className="font-semibold text-muted-foreground">{t("shared.coverImage")}</dt>
            <dd className="mt-1 truncate tabular-nums text-black">{blog.coverImage || "—"}</dd>
          </div>
          <div>
            <dt className="font-semibold text-muted-foreground">{t("shared.author")}</dt>
            <dd className="mt-1 text-black">{blog.author || "—"}</dd>
          </div>
          <div>
            <dt className="font-semibold text-muted-foreground">{t("shared.status")}</dt>
            <dd className="mt-1 text-black">{statusLabel(blog.status)}</dd>
          </div>
        </dl>
      </section>
      <TranslationField label={t("translation.title")} field="title" value={get("title")} source={blog.title} onChange={set("title")} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TranslationField label={t("translation.category")} field="category" value={get("category")} source={blog.category} onChange={set("category")} />
        <TranslationField
          label={t("translation.readingTime")}
          field="readingTime"
          value={get("readingTime")}
          source={blog.readingTime}
          onChange={set("readingTime")}
        />
      </div>
      <TranslationField
        label={t("translation.excerpt")}
        field="excerpt"
        multiline
        rows={2}
        value={get("excerpt")}
        source={blog.excerpt}
        onChange={set("excerpt")}
      />
      <BlogBodyField id={`${locale}-${editorKey}`} label={t("translation.content")} value={get("content")} onChange={set("content")} />
      <TranslationField label={t("translation.seoTitle")} field="seoTitle" value={get("seoTitle")} source={blog.seoTitle} onChange={set("seoTitle")} />
      <TranslationField
        label={t("translation.seoDescription")}
        field="seoDescription"
        multiline
        rows={2}
        value={get("seoDescription")}
        source={blog.seoDescription}
        onChange={set("seoDescription")}
      />
    </div>
  );
}
