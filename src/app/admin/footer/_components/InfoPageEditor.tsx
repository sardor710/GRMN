"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button, StatusBadge } from "@/components/admin/ui";
import { LocaleTabs, type ContentLocale } from "@/components/admin/LocaleTabs";
import { AutoTranslateButton } from "@/components/admin/AutoTranslateButton";
import { SEOEditor } from "@/components/admin/SEOEditor";
import { ShareLinkButton } from "@/components/admin/preview/ShareLinkButton";
import { BlogBodyField } from "@/components/admin/blog-editor/BlogBodyField";
import { plainTextToHtml } from "@/lib/rich-text/html";
import { isSystemSlug } from "@/lib/footer/schema";
import { footerApi, type InfoPage, type InfoPageSave, type PageTranslation } from "./footer-api";

// Full-screen info page editor (plan M2): General / Body / SEO, EN-RU-KZ, Share link, dirty guard.
type Tab = "general" | "body" | "seo";
interface Form {
  id?: string; version?: number; status: "draft" | "published"; slug: string; title: string; body: string;
  seoTitle: string; seoDescription: string; noIndex: boolean; canonicalUrl: string; ogImage: string;
  ru: PageTranslation; kk: PageTranslation;
}
const input = "h-10 w-full border-2 border-[#d9d9d9] bg-white px-3 text-[14px] text-black focus:border-black focus:outline-none";
const label = "mb-1 block text-[12px] font-medium uppercase tracking-[0.06em] text-[#4d4d4d]";
const blank = (title: string, slug: string): Form => ({ status: "draft", slug, title, body: "", seoTitle: "", seoDescription: "", noIndex: false, canonicalUrl: "", ogImage: "", ru: {}, kk: {} });
const fromPage = (page: InfoPage): Form => ({
  id: page.id, version: page.version, status: page.status === "published" ? "published" : "draft", slug: page.slug, title: page.title, body: plainTextToHtml(page.body),
  seoTitle: page.seoTitle, seoDescription: page.seoDescription, noIndex: page.noIndex, canonicalUrl: page.canonicalUrl, ogImage: page.ogImage,
  ru: page.translations.ru ?? {}, kk: page.translations.kk ?? {},
});
const textOf = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

/** Prefill for a new page: today's built-in legal text copied into the editor. */
export type PageDraft = { title: string; slug: string; body: string; ru: PageTranslation; kk: PageTranslation };
const fromDraft = (draft: PageDraft): Form => ({ ...blank(draft.title, draft.slug), body: draft.body, ru: draft.ru, kk: draft.kk });

export function InfoPageEditor({ pageId, preset, draft, onClose, onSaved }: {
  pageId: string | null; preset?: { title: string; slug: string }; draft?: PageDraft;
  onClose: () => void; onSaved: (page: InfoPage) => void;
}) {
  const titleId = useId();
  const [form, setForm] = useState<Form | null>(pageId ? null : draft ? fromDraft(draft) : blank(preset?.title ?? "", preset?.slug ?? ""));
  const [initial, setInitial] = useState<string>(() => JSON.stringify(pageId ? null : draft ? fromDraft(draft) : blank(preset?.title ?? "", preset?.slug ?? "")));
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<Tab>("general");
  const [locale, setLocale] = useState<ContentLocale>("en");
  const [bodyKey, setBodyKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const system = form !== null && isSystemSlug(form.slug);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!pageId) return;
    let live = true;
    footerApi.page(pageId).then(
      (page) => { if (!live) return; const next = fromPage(page); setForm(next); setInitial(JSON.stringify(next)); },
      (e: unknown) => { if (live) setLoadError(e instanceof Error ? e.message : "The page could not be loaded."); },
    );
    return () => { live = false; };
  }, [pageId]);

  const dirty = form !== null && JSON.stringify(form) !== initial;
  const confirmLeave = () => !dirty || window.confirm("Discard your unsaved changes to this page?");
  const requestClose = () => { if (confirmLeave()) onClose(); };

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // The Share link dialog (and any other stacked dialog) takes Escape first.
      if (document.querySelector('[role="dialog"][aria-label="Share link"]')) return;
      if (dirty && !window.confirm("Discard your unsaved changes to this page?")) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dirty, onClose]);

  const set = (patch: Partial<Form>) => setForm((current) => (current ? { ...current, ...patch } : current));
  const setTr = (which: "ru" | "kk", patch: PageTranslation) => setForm((current) => (current ? { ...current, [which]: { ...current[which], ...patch } } : current));
  const shown: PageTranslation = useMemo(() => (!form ? {} : locale === "en" ? { title: form.title, body: form.body } : form[locale]), [form, locale]);

  const save = async (status?: "draft" | "published") => {
    if (!form) return;
    setSaving(true); setError("");
    try {
      const target = status ?? form.status;
      const clean = (t: PageTranslation): PageTranslation => Object.fromEntries(Object.entries(t).filter(([, v]) => typeof v === "string" && v.trim() !== "")) as PageTranslation;
      const payload: InfoPageSave = {
        ...(form.id ? { id: form.id, version: form.version } : {}), title: form.title.trim(), slug: form.slug.trim(), status: target, body: form.body,
        seoTitle: form.seoTitle, seoDescription: form.seoDescription, noIndex: form.noIndex, canonicalUrl: form.canonicalUrl, ogImage: form.ogImage,
        translations: { ru: clean(form.ru), kk: clean(form.kk) },
      };
      const page = await footerApi.savePage(payload);
      const next = fromPage(page);
      setForm(next); setInitial(JSON.stringify(next)); setBodyKey((k) => k + 1);
      onSaved(page);
    } catch (e) { setError(e instanceof Error ? e.message : "The page could not be saved."); }
    finally { setSaving(false); }
  };

  const translatable = () => ({
    title: form?.title ?? "", content: form?.body ?? "", seoTitle: form?.seoTitle ?? "", seoDescription: form?.seoDescription ?? "",
    translations: Object.fromEntries((["ru", "kk"] as const).map((l) => [l, { title: form?.[l].title ?? "", content: form?.[l].body ?? "", seoTitle: form?.[l].seoTitle ?? "", seoDescription: form?.[l].seoDescription ?? "" }])),
  });
  const applyTranslations = (translations: Record<string, unknown>) => {
    setForm((current) => {
      if (!current) return current;
      const next = { ...current };
      for (const l of ["ru", "kk"] as const) {
        const t = translations[l] as Record<string, string> | undefined;
        if (!t) continue;
        next[l] = { title: t.title ?? current[l].title, body: t.content ?? current[l].body, seoTitle: t.seoTitle ?? current[l].seoTitle, seoDescription: t.seoDescription ?? current[l].seoDescription };
      }
      return next;
    });
    setBodyKey((k) => k + 1);
  };

  const tabs: [Tab, string][] = [["general", "General"], ["body", "Body"], ["seo", "SEO"]];
  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex flex-col bg-[#f7f7f7] font-sans text-black">
      <header className="flex flex-wrap items-center gap-3 border-b-2 border-black bg-white px-4 py-3">
        <h2 id={titleId} className="g-heading min-w-0 flex-1 truncate text-[20px] uppercase tracking-[0.02em]">{form?.title || "New page"}</h2>
        {form && <StatusBadge status={form.id ? form.status : "draft"} />}
        {dirty && <span className="text-[12px] font-medium uppercase text-[#a36b00]">Unsaved changes</span>}
        {form?.id && <ShareLinkButton kind="page" id={form.id} status={form.status} />}
        <button type="button" onClick={requestClose} aria-label="Close editor" className="p-1 text-[#4d4d4d] hover:text-black"><X className="h-5 w-5" aria-hidden="true" /></button>
      </header>
      <div role="tablist" aria-label="Page sections" className="flex gap-0 border-b border-[#d9d9d9] bg-white px-4">
        {tabs.map(([id, text]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-[13px] font-medium uppercase tracking-[0.06em] ${tab === id ? "border-black text-black" : "border-transparent text-[#595959] hover:text-black"}`}>{text}</button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
        {loadError ? <p role="alert" className="text-[14px] text-[#a30d28]">{loadError}</p>
          : !form ? <p className="flex items-center gap-2 text-[14px]" aria-busy="true"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the page…</p>
          : (
            <div className="mx-auto max-w-[960px] space-y-6">
              {(tab === "general" || tab === "body") && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <LocaleTabs value={locale} onChange={setLocale} status={{ ru: form.ru.title && form.ru.body ? "complete" : form.ru.title || form.ru.body ? "partial" : "empty", kk: form.kk.title && form.kk.body ? "complete" : form.kk.title || form.kk.body ? "partial" : "empty" }} />
                  <AutoTranslateButton kind="blog" record={translatable} onTranslated={applyTranslations} />
                </div>
              )}

              {tab === "general" && (
                <section className="space-y-5 border-2 border-black bg-white p-5">
                  <div>
                    <label htmlFor="ip-title" className={label}>Title ({locale.toUpperCase()}){locale === "en" && " *"}</label>
                    <input id="ip-title" className={input} value={shown.title ?? ""} maxLength={200} onChange={(e) => locale === "en" ? set({ title: e.target.value }) : setTr(locale, { title: e.target.value })} />
                    {locale !== "en" && <p className="mt-1 text-[12px] text-[#595959]">Empty falls back to English: {form.title || "—"}</p>}
                  </div>
                  <div>
                    <label htmlFor="ip-slug" className={label}>URL</label>
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] text-[#595959]">{system ? "/" : "/info/"}</span>
                      <input id="ip-slug" className={input} value={form.slug} maxLength={120} disabled={system || (form.id !== undefined && form.status === "published")}
                        placeholder="made from the title" onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-") })} />
                    </div>
                    <p className="mt-1 text-[12px] text-[#595959]">{system ? "This is a built-in page of the store; its URL cannot change." : form.id && form.status === "published" ? "The URL of a published page cannot change." : "Leave empty to build it from the title."}</p>
                  </div>
                  <fieldset>
                    <legend className={label}>Status</legend>
                    <div className="flex gap-4 text-[14px]">
                      {(["draft", "published"] as const).map((s) => (
                        <label key={s} className="flex items-center gap-2"><input type="radio" name="ip-status" checked={form.status === s} onChange={() => set({ status: s })} className="accent-black" /> {s === "draft" ? (system ? "Draft (original text is shown)" : "Draft (hidden)") : (system ? "Published (your text replaces the original)" : "Published")}</label>
                      ))}
                    </div>
                    <p className="mt-1 text-[12px] text-[#595959]">{system ? `The store page /${form.slug} keeps its original text until you publish your version here. Set it back to Draft to return to the original.` : "A footer link to a draft page stays hidden on the storefront until the page is published."}</p>
                  </fieldset>
                </section>
              )}

              {tab === "body" && (
                <section className="space-y-3">
                  {locale !== "en" && (
                    <Button size="sm" variant="outline" onClick={() => { setTr(locale, { body: form.body }); setBodyKey((k) => k + 1); }}>Copy from English</Button>
                  )}
                  <BlogBodyField
                    id={`${form.id ?? "new"}-${locale}-${bodyKey}`}
                    label={locale === "en" ? "Page body" : `Page body (${locale === "kk" ? "KZ" : "RU"})`}
                    value={locale === "en" ? form.body : form[locale].body ?? ""}
                    onChange={(html) => locale === "en" ? set({ body: html }) : setTr(locale, { body: html })}
                  />
                </section>
              )}

              {tab === "seo" && (
                <section className="border-2 border-black bg-white p-5">
                  <SEOEditor
                    type="blog" nameOrTitle={form.title} defaultDescription={textOf(form.body).slice(0, 300)} urlPath={system ? `/${form.slug}` : `/info/${form.slug || "page"}`}
                    image={form.ogImage} seoTitle={form.seoTitle} seoDescription={form.seoDescription} focusKeywords={[]} canonicalUrl={form.canonicalUrl}
                    noIndex={form.noIndex} ogImage={form.ogImage}
                    onChange={(u) => set({ seoTitle: u.seoTitle, seoDescription: u.seoDescription, canonicalUrl: u.canonicalUrl ?? "", noIndex: u.noIndex ?? false, ogImage: u.ogImage ?? "" })}
                  />
                </section>
              )}
            </div>
          )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t-2 border-black bg-white px-4 py-3">
        <p role={error ? "alert" : "status"} className={`text-[13px] ${error ? "text-[#a30d28]" : "text-[#595959]"}`}>{error || (dirty ? "You have unsaved changes." : "All changes saved.")}</p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={requestClose}>{dirty ? "Cancel" : "Close"}</Button>
          <Button variant="outline" onClick={() => save("draft")} loading={saving} disabled={!form || !form.title.trim()}>Save as draft</Button>
          <Button variant="primary" onClick={() => save("published")} loading={saving} disabled={!form || !form.title.trim() || !textOf(form.body)}>{form?.status === "published" && form.id ? "Save & keep published" : "Publish"}</Button>
        </div>
      </footer>
    </div>
  );
}
