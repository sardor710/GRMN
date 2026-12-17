"use client";

import { AutoTranslateButton } from "@/components/admin/AutoTranslateButton";
import { useState } from "react";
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

/** RU/KK tab is "complete" once title and body are translated (storefront indexing rule). */
const BLOG_REQUIRED_FIELDS = ["title", "content"] as const;
import { Button, Select } from "@/components/admin/ui";
import { BlogPreviewPanel } from "./BlogPreviewPanel";

export default function AdminBlogsPage() {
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
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if(!confirm(collection.backend==="postgres"?"Archive this record?":"Permanently delete this record? This cannot be undone.")) return;
    try {
      const item=blogs.find(item=>item.id===id); if(!item) return;
      await archiveAdminRecord(fetch,"blogs",item);
      fetchBlogs();
    } catch(error) { collection.setError(error instanceof Error ? error.message : "Change failed"); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError("");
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
      const message = err instanceof Error ? err.message : "Change failed";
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
      <p className="text-xs font-semibold">Browse category choices</p><AdminPageControls page={categoryPage} />
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="g-heading g-h2 text-black">Blog</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Articles on the storefront blog.
          </p>
        </div>

        <Button variant="primary" size="md"
          type="button"
          onClick={handleOpenAdd}
        >
          <span>Write New Article</span>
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
            placeholder="Search article titles or categories..."
            className="h-10 w-full border border-border bg-white pl-9 pr-3 text-sm text-black placeholder-neutral-400 focus:border-black focus:outline-none rounded-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground">Category:</span>
          <Select wrapperClassName="inline-flex"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All Categories</option>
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
                <th className="py-3.5 px-4 font-semibold">Article Details</th>
                <th className="py-3.5 px-4 font-semibold">Category</th>
                <th className="py-3.5 px-4 font-semibold">Author</th>
                <th className="py-3.5 px-4 font-semibold">Read Time</th>
                <th className="py-3.5 px-4 font-semibold">Status</th>
                <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-black">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    Loading articles...
                  </td>
                </tr>
              ) : filteredBlogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    No articles found matching your query.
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
                          <p className="text-xs text-muted-foreground line-clamp-1 tabular-nums">/blog/{b.slug}</p>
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
                        {b.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <a
                          href={`/blog/${b.slug}`}
                          target="_blank"
                          rel="noreferrer"
                          className="p-2 text-muted-foreground hover:text-black transition-colors rounded-none"
                          title="View on Store"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(b)}
                          className="p-2 text-muted-foreground hover:text-black hover:bg-neutral-100 transition-colors rounded-none"
                          title="Edit Article"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(b.id)}
                          className="p-2 text-muted-foreground hover:text-garmin-error hover:bg-white transition-colors rounded-none"
                          title="Delete Article"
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
        title={editingBlog ? "Edit Article" : "Write Editorial Story"}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {collection.error&&<div role="alert" className="border border-garmin-error bg-white p-3 text-sm text-garmin-error">{collection.error}<button type="button" className="ml-3 underline" onClick={()=>{setIsModalOpen(false);collection.reload();}}>Reload records</button></div>}
          {translatable && <LocaleTabs
            value={contentLocale}
            onChange={setContentLocale}
            status={{
              ru: translationStatus(formData, "ru", BLOG_SPEC, BLOG_REQUIRED_FIELDS),
              kk: translationStatus(formData, "kk", BLOG_SPEC, BLOG_REQUIRED_FIELDS),
            }}
          />}
          <AutoTranslateButton kind="blog" record={() => formData} onTranslated={(translations) => setFormData((prev) => ({ ...prev, translations: translations as typeof prev.translations }))} />

          {contentLocale !== "en" ? (
            <BlogTranslationFields
              key={contentLocale}
              locale={contentLocale}
              blog={formData}
              onChange={(translations) => setFormData((prev) => ({ ...prev, translations }))}
            />
          ) : (
          <>
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              Article Title *
            </label>
            <input
              type="text"
              required
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="e.g. How to Train for Your First Marathon with Garmin"
              className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                URL Slug
              </label>
              <input
                type="text"
                value={formData.slug}
                onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                placeholder="train-for-first-marathon"
                className="h-10 w-full border border-border bg-white px-3 text-sm tabular-nums text-garmin-blue focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Category
              </label>
              <input
                type="text"
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                placeholder="Running & Fitness"
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Cover Image URL
              </label>
              <input
                type="text"
                value={formData.coverImage}
                onChange={(e) => setFormData({ ...formData, coverImage: e.target.value })}
                placeholder="/images/blog/triathlon.jpg"
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none tabular-nums rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Reading Time
              </label>
              <input
                type="text"
                value={formData.readingTime}
                onChange={(e) => setFormData({ ...formData, readingTime: e.target.value })}
                placeholder="5 min read"
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Author Name
              </label>
              <input
                type="text"
                value={formData.author}
                onChange={(e) => setFormData({ ...formData, author: e.target.value })}
                placeholder="Garmin Editorial Team"
                className="h-10 w-full border border-border bg-white px-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              Summary / Excerpt *
            </label>
            <textarea
              rows={2}
              required
              value={formData.excerpt}
              onChange={(e) => setFormData({ ...formData, excerpt: e.target.value })}
              placeholder="Short teaser paragraph for cards and social previews..."
              className="w-full border border-border bg-white p-3 text-sm text-black focus:border-black focus:outline-none rounded-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1">
              Full Article Body (Markdown) *
            </label>
            <textarea
              rows={6}
              required
              value={formData.content}
              onChange={(e) => setFormData({ ...formData, content: e.target.value })}
              placeholder="Write the full story, training insights, and heart rate pacing methods..."
              className="w-full border border-border bg-white p-3 text-sm text-black focus:border-black focus:outline-none rounded-none tabular-nums"
            />
          </div>

          {/* Search & Social SEO Suite */}
          <div className="pt-4 border-t border-border space-y-3">
            <h4 className="font-sans text-sm font-bold text-black">
              Search and sharing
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
                onChange={(e) => setFormData({ ...formData, status: e.target.value as BlogStatus })}
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </Select>
            </div>

            <div className="flex gap-3">
              <Button variant="outline" size="md"
                type="button"
                onClick={() => setIsModalOpen(false)}
              >
                Cancel
              </Button>
              <Button variant="primary" size="md"
                type="submit"
              >
                {editingBlog ? "Save Article" : "Publish Article"}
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
}

/** RU/KK tab: translatable article text; slug, cover, author and status are shared. */
function BlogTranslationFields({ locale, blog, onChange }: BlogTranslationFieldsProps) {
  const get = (field: keyof BlogTranslatable) => getOverlayString(blog.translations, locale, [field]);
  const set = (field: keyof BlogTranslatable) => (value: string) =>
    onChange(setOverlayValue(blog.translations, locale, [field], value));
  return (
    <div className="space-y-4">
      <section className="space-y-2 border border-dashed border-border bg-neutral-50 p-3">
        <SharedAcrossLanguages />
        <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div>
            <dt className="font-semibold text-muted-foreground">Slug</dt>
            <dd className="mt-1 tabular-nums text-black">/blog/{blog.slug || "—"}</dd>
          </div>
          <div>
            <dt className="font-semibold text-muted-foreground">Cover image</dt>
            <dd className="mt-1 truncate tabular-nums text-black">{blog.coverImage || "—"}</dd>
          </div>
          <div>
            <dt className="font-semibold text-muted-foreground">Author</dt>
            <dd className="mt-1 text-black">{blog.author || "—"}</dd>
          </div>
          <div>
            <dt className="font-semibold text-muted-foreground">Status</dt>
            <dd className="mt-1 text-black">{blog.status}</dd>
          </div>
        </dl>
      </section>
      <TranslationField label="Article title" field="title" value={get("title")} source={blog.title} onChange={set("title")} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TranslationField label="Category" field="category" value={get("category")} source={blog.category} onChange={set("category")} />
        <TranslationField
          label="Reading time"
          field="readingTime"
          value={get("readingTime")}
          source={blog.readingTime}
          onChange={set("readingTime")}
        />
      </div>
      <TranslationField
        label="Summary / excerpt"
        field="excerpt"
        multiline
        rows={2}
        value={get("excerpt")}
        source={blog.excerpt}
        onChange={set("excerpt")}
      />
      <TranslationField
        label="Full article body (markdown, shown as plain text)"
        field="content"
        multiline
        rows={8}
        mono
        value={get("content")}
        source={blog.content}
        onChange={set("content")}
      />
      <TranslationField label="SEO title" field="seoTitle" value={get("seoTitle")} source={blog.seoTitle} onChange={set("seoTitle")} />
      <TranslationField
        label="SEO description"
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
