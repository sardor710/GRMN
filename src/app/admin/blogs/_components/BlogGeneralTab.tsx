"use client";

import { SharedAcrossLanguages } from "@/components/admin/LocaleTabs";
import { TranslationField } from "@/components/admin/TranslationField";
import { Field, Section } from "@/components/admin/product-editor/Field";
import { inputClass } from "@/components/admin/product-editor/shared";
import { CategoryCombobox } from "./CategoryCombobox";
import { BlogCoverField } from "@/components/admin/blog-editor/BlogCoverField";
import {
  EXCERPT_LIMIT, estimateReadingMinutes, formatReadingTime, overlayValue, sanitizeSlugInput, withOverlay, withTitle,
  type BlogForm, type BlogLocale, type BlogOverlayLocale,
} from "./blog-form";

interface GeneralTabProps {
  form: BlogForm;
  locale: BlogLocale;
  categories: string[];
  update: (change: (form: BlogForm) => BlogForm) => void;
}

const formatPublished = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
};

export function BlogGeneralTab({ form, locale, categories, update }: GeneralTabProps) {
  if (locale !== "en") return <TranslatedGeneral form={form} locale={locale} update={update} />;
  const published = form.status === "published" && form.id ? formatPublished(form.publishedAt) : "";
  const urlLocked = form.id !== undefined;
  const excerptLeft = EXCERPT_LIMIT - form.excerpt.length;
  return (
    <div className="space-y-8">
      <Section title="Article" id="blog-article">
        <div className="space-y-5">
          <Field label="Title" htmlFor="blog-title" required>
            <input id="blog-title" className={inputClass} value={form.title} maxLength={300} placeholder="e.g. How to train for your first marathon with Garmin" onChange={(event) => update((current) => withTitle(current, event.target.value))} />
          </Field>
          <Field
            label="URL"
            htmlFor="blog-slug"
            hint={urlLocked ? "The URL of a saved article cannot change." : "Built from the title until you edit it."}
          >
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-[13px] text-[#666]">/blog/</span>
              <input
                id="blog-slug"
                className={`${inputClass} tabular-nums`}
                value={form.slug}
                maxLength={200}
                disabled={urlLocked}
                placeholder="made-from-the-title"
                onChange={(event) => update((current) => ({ ...current, slug: sanitizeSlugInput(event.target.value), slugTouched: true }))}
              />
            </div>
            <p className="mt-1 break-all text-[12px] text-[#666]">Public address: <span className="font-semibold text-black">/blog/{form.slug || "…"}</span></p>
          </Field>
          <Field
            label="Excerpt"
            htmlFor="blog-excerpt"
            required
            hint={<span className={excerptLeft < 0 ? "font-semibold text-[#a30d28]" : undefined}>{form.excerpt.length} / {EXCERPT_LIMIT} characters. Shown on blog cards and in social previews.</span>}
          >
            <textarea id="blog-excerpt" rows={3} className={`${inputClass} h-auto py-2`} value={form.excerpt} onChange={(event) => update((current) => ({ ...current, excerpt: event.target.value }))} placeholder="Short teaser paragraph…" />
          </Field>
        </div>
      </Section>

      <Section title="Publishing" id="blog-publishing">
        <div className="grid gap-5 md:grid-cols-2">
          <fieldset>
            <legend className="mb-1 block text-[12px] font-bold text-black">Status</legend>
            <div className="flex flex-wrap gap-4 text-[13px]">
              {(["draft", "published"] as const).map((value) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" name="blog-status" className="accent-black" checked={form.status === value} onChange={() => update((current) => ({ ...current, status: value }))} />
                  {value === "draft" ? "Draft (hidden)" : "Published"}
                </label>
              ))}
            </div>
            <p className="mt-1 text-[12px] text-[#666]">Drafts are not on the storefront; use the Share link to show one to the team.</p>
          </fieldset>
          <Field label="Published on" hint="Set by the server the first time the article goes live.">
            <p className="flex h-10 items-center border border-[#e5e5e5] bg-[#f7f7f7] px-3 text-[13px] text-[#4d4d4d]">{published || "Not published yet"}</p>
          </Field>
          <CategoryCombobox value={form.category} suggestions={categories} onChange={(category) => update((current) => ({ ...current, category }))} />
          <Field label="Author" htmlFor="blog-author">
            <input id="blog-author" className={inputClass} value={form.author} maxLength={200} onChange={(event) => update((current) => ({ ...current, author: event.target.value }))} />
          </Field>
          <Field
            label="Reading time"
            htmlFor="blog-reading-time"
            className="md:col-span-2"
            hint={form.readingTimeAuto ? `Estimated from the body (${estimateReadingMinutes(form.content)} min at 200 words per minute).` : "Typed by hand."}
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="blog-reading-time"
                className={`${inputClass} max-w-[220px]`}
                value={form.readingTime}
                maxLength={60}
                onChange={(event) => update((current) => ({ ...current, readingTime: event.target.value, readingTimeAuto: false }))}
              />
              {!form.readingTimeAuto && (
                <button
                  type="button"
                  className="text-[12px] underline hover:text-black"
                  onClick={() => update((current) => ({ ...current, readingTimeAuto: true, readingTime: formatReadingTime(estimateReadingMinutes(current.content)) }))}
                >
                  Use the estimate
                </button>
              )}
            </div>
          </Field>
        </div>
      </Section>

      <Section title="Cover" id="blog-cover">
        <BlogCoverField value={form.coverImage} placeholder="/images/blog/triathlon.jpg" onChange={(coverImage) => update((current) => ({ ...current, coverImage }))} />
      </Section>
    </div>
  );
}

function TranslatedGeneral({ form, locale, update }: { form: BlogForm; locale: BlogOverlayLocale; update: GeneralTabProps["update"] }) {
  const set = (field: "title" | "excerpt" | "category" | "readingTime") => (value: string) => update((current) => withOverlay(current, locale, field, value));
  return (
    <div className="space-y-5">
      <div className="space-y-2 border border-dashed border-[#d9d9d9] bg-white p-3">
        <SharedAcrossLanguages />
        <dl className="grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-4">
          <div><dt className="font-semibold text-[#666]">URL</dt><dd className="mt-1 break-all tabular-nums">/blog/{form.slug || "—"}</dd></div>
          <div><dt className="font-semibold text-[#666]">Author</dt><dd className="mt-1">{form.author || "—"}</dd></div>
          <div><dt className="font-semibold text-[#666]">Status</dt><dd className="mt-1">{form.status}</dd></div>
          <div><dt className="font-semibold text-[#666]">Cover</dt><dd className="mt-1 truncate tabular-nums">{form.coverImage || "—"}</dd></div>
        </dl>
      </div>
      <TranslationField label="Title" field="title" value={overlayValue(form, locale, "title")} source={form.title} onChange={set("title")} />
      <TranslationField label="Excerpt" field="excerpt" multiline rows={3} value={overlayValue(form, locale, "excerpt")} source={form.excerpt} onChange={set("excerpt")} />
      <div className="grid gap-5 md:grid-cols-2">
        <TranslationField label="Category" field="category" value={overlayValue(form, locale, "category")} source={form.category} onChange={set("category")} />
        <div>
          <TranslationField label="Reading time" field="readingTime" value={overlayValue(form, locale, "readingTime")} source={form.readingTime} onChange={set("readingTime")} />
          <button
            type="button"
            className="mt-1 text-[12px] underline hover:text-black"
            onClick={() => set("readingTime")(formatReadingTime(estimateReadingMinutes(overlayValue(form, locale, "content") || form.content), locale))}
          >
            Use the estimate
          </button>
        </div>
      </div>
    </div>
  );
}
