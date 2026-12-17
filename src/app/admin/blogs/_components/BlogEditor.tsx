"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, Smartphone, X } from "lucide-react";
import type { CMSBlog } from "@/lib/cms/types";
import { writeAdminRecord } from "@/lib/admin-collection";
import { cn } from "@/lib/utils";
import { Button, StatusBadge } from "@/components/admin/ui";
import { AutoTranslateButton } from "@/components/admin/AutoTranslateButton";
import { LocaleTabs, type ContentLocale } from "@/components/admin/LocaleTabs";
import { ShareLinkButton } from "@/components/admin/preview/ShareLinkButton";
import { EditorDialog } from "@/components/admin/product-editor/EditorDialog";
import { translationStatus } from "@/lib/cms/translation-input";
import { BLOG_SPEC } from "@/i18n/translate-record";
import { BlogBodyTab } from "./BlogBodyTab";
import { BlogGeneralTab } from "./BlogGeneralTab";
import { BlogPreviewPanel } from "./BlogPreviewPanel";
import { BlogSeoTab } from "./BlogSeoTab";
import {
  blankBlogForm, blogToForm, formToPayload, problemFromServerMessage, validateBlogForm, withTranslations,
  type BlogForm, type BlogStatusValue, type BlogTab,
} from "./blog-form";
import { useAdminErrorText } from "@/lib/admin/use-admin-error-text";

const TABS: BlogTab[] = ["general", "body", "seo"];
const REQUIRED_OVERLAY_FIELDS = ["title", "content"] as const;

interface BlogEditorProps {
  /** The post to edit; null starts a new post. */
  blog: CMSBlog | null;
  /** Category names already used by posts (suggestions for the combobox). */
  categories: string[];
  onClose: () => void;
  /** Called after every successful save so the list can reload. */
  onSaved: () => void;
}

/** Full-screen blog editor (plan M3): General / Body / SEO, EN-RU-KZ, private link, mobile preview, dirty guard. */
export function BlogEditor({ blog, categories, onClose, onSaved }: BlogEditorProps) {
  const t = useTranslations("blog");
  const errorText = useAdminErrorText();
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState<BlogForm>(() => (blog ? blogToForm(blog) : blankBlogForm()));
  const [initial, setInitial] = useState(() => JSON.stringify(form));
  const [saved, setSaved] = useState<{ id?: string; status: BlogStatusValue; slug: string; version?: number } | null>(
    blog ? { id: blog.id, status: blog.status === "published" ? "published" : "draft", slug: blog.slug, version: blog.version } : null,
  );
  const [tab, setTab] = useState<BlogTab>("general");
  const [locale, setLocale] = useState<ContentLocale>("en");
  const [generation, setGeneration] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [justSaved, setJustSaved] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);

  const dirty = JSON.stringify(form) !== initial;
  const isNew = saved?.id === undefined;
  const update = useCallback((change: (current: BlogForm) => BlogForm) => { setJustSaved(false); setForm(change); }, []);
  const replaced = useCallback(() => setGeneration((value) => value + 1), []);

  const requestClose = useCallback(() => {
    if (dirty && !window.confirm(t("shell.discardConfirm"))) return;
    onClose();
  }, [dirty, onClose, t]);

  // Scroll lock and initial focus, restored on close.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    rootRef.current?.focus();
    return () => { document.body.style.overflow = previous; };
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // The Share link / Mobile preview dialogs (and CKEditor popups) take Escape first.
      if (document.querySelectorAll('[role="dialog"]').length > 1) return;
      requestClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [requestClose]);

  const jumpTo = (target: BlogTab, field?: string, nextLocale?: ContentLocale) => {
    setTab(target);
    setLocale(nextLocale ?? "en");
    if (field) requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(field)?.focus()));
  };

  const save = async (status?: BlogStatusValue) => {
    const problem = validateBlogForm(form);
    if (problem) {
      setError(problem.params ? t(`validation.${problem.code}`, problem.params) : t(`validation.${problem.code}`));
      jumpTo(problem.tab, problem.field);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await writeAdminRecord(fetch, "blogs", formToPayload(form, status ?? form.status));
      const stored = response.blog as CMSBlog | undefined;
      if (!stored?.id) throw new Error(t("shell.noSavedPost"));
      const next = blogToForm(stored);
      // The server sanitizes the body: re-mount the editor only when what it stored differs from what was typed.
      if (next.content !== form.content || JSON.stringify(next.translations) !== JSON.stringify(form.translations)) setGeneration((value) => value + 1);
      setForm(next);
      setInitial(JSON.stringify(next));
      setSaved({ id: stored.id, status: next.status, slug: next.slug, version: stored.version });
      setJustSaved(true);
      setSavedCount((count) => count + 1);
      onSaved();
    } catch (failure) {
      const message = errorText(failure, t("shell.saveFailed"));
      setError(message);
      const where = problemFromServerMessage(message);
      if (where) jumpTo(where.tab, undefined, where.locale);
    } finally {
      setSaving(false);
    }
  };

  const translationRecord = () => ({
    title: form.title, excerpt: form.excerpt, content: form.content, category: form.category, readingTime: form.readingTime,
    seoTitle: form.seoTitle, seoDescription: form.seoDescription, translations: form.translations,
  });
  const localeStatus = useMemo(() => ({
    ru: translationStatus({ translations: form.translations }, "ru", BLOG_SPEC, REQUIRED_OVERLAY_FIELDS),
    kk: translationStatus({ translations: form.translations }, "kk", BLOG_SPEC, REQUIRED_OVERLAY_FIELDS),
  }), [form.translations]);

  const heading = form.title.trim() || (isNew ? t("shell.newPost") : t("shell.untitledPost"));
  const savedStatus = saved?.status ?? "draft";

  return (
    <div ref={rootRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex flex-col bg-[#f7f7f7] font-sans text-black outline-none">
      <header className="flex shrink-0 items-center gap-3 border-b border-[#d9d9d9] bg-white px-3 py-2.5 sm:px-5">
        <Button size="icon" variant="ghost" onClick={requestClose} aria-label={t("shell.closeEditor")} className="-ml-1"><X className="h-5 w-5" /></Button>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-[0.06em] text-[#666]">{isNew ? t("shell.newPost") : t("shell.editPost")}</p>
          <div className="flex min-w-0 items-center gap-2">
            <h2 id={titleId} className="g-heading truncate text-[22px] uppercase leading-tight tracking-[0.02em] sm:text-[26px]">{heading}</h2>
            <StatusBadge status={form.status} className="hidden sm:inline-flex" />
            {dirty && (
              <span className="hidden items-center gap-1.5 whitespace-nowrap text-[12px] text-[#8a6100] md:inline-flex" role="status">
                <span data-status-dot className="h-2 w-2 rounded-none bg-[#f0b800]" aria-hidden="true" /> {t("shell.unsavedChanges")}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setPreviewOpen(true)} aria-label={t("shell.mobilePreview")}>
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{t("shell.mobile")}</span>
          </Button>
          <span title={isNew ? t("shell.saveFirstForLink") : undefined}>
            <ShareLinkButton kind="blog" id={saved?.id ?? null} status={savedStatus} />
          </span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <nav aria-label={t("shell.sections")} className="shrink-0 border-b border-[#d9d9d9] bg-white lg:w-56 lg:border-b-0 lg:border-r">
          <ul className="flex overflow-x-auto lg:flex-col lg:overflow-visible lg:py-3" role="tablist" aria-orientation="horizontal">
            {TABS.map((item) => {
              const active = tab === item;
              return (
                <li key={item} className="shrink-0">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 whitespace-nowrap px-4 py-3 text-left text-[13px] font-semibold uppercase tracking-[0.04em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-black lg:py-2.5",
                      "border-b-4 lg:border-b-0 lg:border-l-4",
                      active ? "border-black bg-[#f7f7f7] text-black" : "border-transparent text-[#666] hover:text-black",
                    )}
                  >
                    {t(`shell.tabs.${item}`)}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="min-h-0 flex-1 overflow-y-auto" id="blog-editor-main">
          <div className={cn("mx-auto px-4 py-6 sm:px-6 lg:px-10 lg:py-8", tab === "body" ? "max-w-[1280px]" : "max-w-[1120px]")}>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <LocaleTabs value={locale} onChange={setLocale} status={localeStatus} />
              <AutoTranslateButton kind="blog" record={translationRecord} onTranslated={(translations) => { update((current) => withTranslations(current, translations)); replaced(); }} />
            </div>
            {tab === "general" && <BlogGeneralTab form={form} locale={locale} categories={categories} update={update} />}
            {tab === "body" && <BlogBodyTab form={form} locale={locale} generation={generation} onReplaced={replaced} update={update} />}
            {tab === "seo" && <BlogSeoTab form={form} locale={locale} update={update} />}
          </div>
        </main>
      </div>

      <footer className="shrink-0 border-t border-[#d9d9d9] bg-white px-3 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 text-[13px]" aria-live="polite">
            {error ? (
              <p role="alert" className="flex items-start gap-2 text-[#a30d28]"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{error}</span></p>
            ) : dirty ? (
              <p className="flex items-center gap-2 text-[#8a6100]"><span data-status-dot className="h-2 w-2 rounded-none bg-[#f0b800]" aria-hidden="true" /> {t("shell.unsavedChanges")}</p>
            ) : justSaved || !isNew ? (
              <p className="flex items-center gap-2 text-[#4d5900]"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> {saved?.version ? t("shell.savedVersion", { version: saved.version }) : t("shell.saved")}</p>
            ) : (
              <p className="text-[#666]">{t("shell.notSaved")}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" onClick={requestClose}>{dirty ? t("shell.cancel") : t("shell.close")}</Button>
            {form.status === "draft" && (
              <Button variant="outline" onClick={() => void save("published")} loading={saving} disabled={saving}>{t("shell.saveAndPublish")}</Button>
            )}
            <Button variant="primary" onClick={() => void save()} loading={saving} disabled={saving || (!dirty && !isNew)}>
              {saving ? t("shell.saving") : isNew ? t("shell.createPost") : t("shell.saveChanges")}
            </Button>
          </div>
        </div>
      </footer>

      <EditorDialog open={previewOpen} onClose={() => setPreviewOpen(false)} title={t("shell.mobilePreview")} subtitle={t("shell.previewSubtitle")}>
        <BlogPreviewPanel blogId={saved?.id ?? null} status={savedStatus} slug={saved?.slug ?? ""} savedCount={savedCount} />
      </EditorDialog>
    </div>
  );
}
