"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import {
  Search,
  Trash2,
  Edit,
  ExternalLink,
} from "lucide-react";
import type { CMSBlog } from "@/lib/cms/types";
import { useAdminCollection } from "@/hooks/useAdminCollection";
import { AdminPageControls } from "@/components/admin/AdminPageControls";
import { archiveAdminRecord } from "@/lib/admin-collection";
import { Button, Select, useStatusLabel } from "@/components/admin/ui";
import { BlogEditor } from "./BlogEditor";
import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";

/** Storefront article path: a technical value, shown as it is in every admin language. */
const blogPath = (slug: string) => `/blog/${slug}`;

export default function AdminBlogsPage() {
  const t = useTranslations("blog");
  const errorText = useAdminErrorText();
  const statusLabel = useStatusLabel();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const collection = useAdminCollection<CMSBlog>("blogs", {search, category:categoryFilter});
  const {items:blogs, loading} = collection;
  const fetchBlogs = () => {collection.reload();categoryPage.reload();};
  // The full-screen editor: a post to edit, "new" for a blank one, or closed.
  const [editing, setEditing] = useState<CMSBlog | "new" | null>(null);

  const handleDelete = async (id: string) => {
    if(!confirm(collection.backend==="postgres"?t("confirm.archive"):t("confirm.delete"))) return;
    try {
      const item=blogs.find(item=>item.id===id); if(!item) return;
      await archiveAdminRecord(fetch,"blogs",item);
      fetchBlogs();
    } catch(error) { collection.setError(errorText(error, t("changeFailed"))); }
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
          onClick={() => setEditing("new")}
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
                          onClick={() => setEditing(b)}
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

      {editing !== null && (
        <BlogEditor
          key={editing === "new" ? "new" : editing.id}
          blog={editing === "new" ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={fetchBlogs}
        />
      )}
    </div>
  );
}
