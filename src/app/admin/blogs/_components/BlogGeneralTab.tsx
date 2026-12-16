"use client";

import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/lib/admin/format";
import { useStatusLabel } from "@/components/admin/ui";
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

const BLOG_PATH = "/blog/";

export function BlogGeneralTab({ form, locale, categories, update }: GeneralTabProps) {
  const t = useTranslations("blog");
  const fmt = useAdminFormat();
  if (locale !== "en") return <TranslatedGeneral form={form} locale={locale} update={update} />;
  const published = form.status === "published" && form.id && !Number.isNaN(new Date(form.publishedAt).getTime()) ? fmt.dateTime(form.publishedAt) : "";
  const urlLocked = form.id !== undefined;
  const excerptLeft = EXCERPT_LIMIT - form.excerpt.length;
  return (
    <div className="space-y-8">
      <Section title={t("general.sections.article")} id="blog-article">
        <div className="space-y-5">
          <Field label={t("general.labels.title")} htmlFor="blog-title" required>
            <input id="blog-title" className={inputClass} value={form.title} maxLength={300} placeholder={t("general.titlePlaceholder")} onChange={(event) => update((current) => withTitle(current, event.target.value))} />
          </Field>
          <Field
            label={t("general.labels.url")}
            htmlFor="blog-slug"
            hint={urlLocked ? t("general.urlLocked") : t("general.urlAuto")}
          >
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-[13px] text-[#666]">{BLOG_PATH}</span>
              <input
                id="blog-slug"
                className={`${inputClass} tabular-nums`}
                value={form.slug}
                maxLength={200}
                disabled={urlLocked}
                placeholder={t("general.slugPlaceholder")}
                onChange={(event) => update((current) => ({ ...current, slug: sanitizeSlugInput(event.target.value), slugTouched: true }))}
              />
            </div>
            <p className="mt-1 break-all text-[12px] text-[#666]">{t("general.publicAddress")} <span className="font-semibold text-black">{BLOG_PATH}{form.slug || "…"}</span></p>
          </Field>
          <Field
            label={t("general.labels.excerpt")}
            htmlFor="blog-excerpt"
            required
            hint={<span className={excerptLeft < 0 ? "font-semibold text-[#a30d28]" : undefined}>{t("general.excerptCount", { count: form.excerpt.length, limit: EXCERPT_LIMIT })}</span>}
          >
            <textarea id="blog-excerpt" rows={3} className={`${inputClass} h-auto py-2`} value={form.excerpt} onChange={(event) => update((current) => ({ ...current, excerpt: event.target.value }))} placeholder={t("general.excerptPlaceholder")} />
          </Field>
        </div>
      </Section>

      <Section title={t("general.sections.publishing")} id="blog-publishing">
        <div className="grid gap-5 md:grid-cols-2">
          <fieldset>
            <legend className="mb-1 block text-[12px] font-bold text-black">{t("general.labels.status")}</legend>
            <div className="flex flex-wrap gap-4 text-[13px]">
              {(["draft", "published"] as const).map((value) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" name="blog-status" className="accent-black" checked={form.status === value} onChange={() => update((current) => ({ ...current, status: value }))} />
                  {value === "draft" ? t("general.draftHidden") : t("general.published")}
                </label>
              ))}
            </div>
            <p className="mt-1 text-[12px] text-[#666]">{t("general.draftNote")}</p>
          </fieldset>
          <Field label={t("general.labels.publishedOn")} hint={t("general.publishedOnHint")}>
            <p className="flex h-10 items-center border border-[#e5e5e5] bg-[#f7f7f7] px-3 text-[13px] text-[#4d4d4d]">{published || t("general.notPublishedYet")}</p>
          </Field>
          <CategoryCombobox value={form.category} suggestions={categories} onChange={(category) => update((current) => ({ ...current, category }))} />
          <Field label={t("general.labels.author")} htmlFor="blog-author">
            <input id="blog-author" className={inputClass} value={form.author} maxLength={200} onChange={(event) => update((current) => ({ ...current, author: event.target.value }))} />
          </Field>
          <Field
            label={t("general.labels.readingTime")}
            htmlFor="blog-reading-time"
            className="md:col-span-2"
            hint={form.readingTimeAuto ? t("general.readingEstimated", { minutes: estimateReadingMinutes(form.content) }) : t("general.readingManual")}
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
                  {t("general.useEstimate")}
                </button>
              )}
            </div>
          </Field>
        </div>
      </Section>

      <Section title={t("general.sections.cover")} id="blog-cover">
        <BlogCoverField value={form.coverImage} placeholder={t("general.coverPlaceholder")} onChange={(coverImage) => update((current) => ({ ...current, coverImage }))} />
      </Section>
    </div>
  );
}

function TranslatedGeneral({ form, locale, update }: { form: BlogForm; locale: BlogOverlayLocale; update: GeneralTabProps["update"] }) {
  const t = useTranslations("blog");
  const statusLabel = useStatusLabel();
  const set = (field: "title" | "excerpt" | "category" | "readingTime") => (value: string) => update((current) => withOverlay(current, locale, field, value));
  return (
    <div className="space-y-5">
      <div className="space-y-2 border border-dashed border-[#d9d9d9] bg-white p-3">
        <SharedAcrossLanguages />
        <dl className="grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-4">
          <div><dt className="font-semibold text-[#666]">{t("general.labels.url")}</dt><dd className="mt-1 break-all tabular-nums">{BLOG_PATH}{form.slug || "—"}</dd></div>
          <div><dt className="font-semibold text-[#666]">{t("general.labels.author")}</dt><dd className="mt-1">{form.author || "—"}</dd></div>
          <div><dt className="font-semibold text-[#666]">{t("general.labels.status")}</dt><dd className="mt-1">{statusLabel(form.status)}</dd></div>
          <div><dt className="font-semibold text-[#666]">{t("general.labels.cover")}</dt><dd className="mt-1 truncate tabular-nums">{form.coverImage || "—"}</dd></div>
        </dl>
      </div>
      <TranslationField label={t("general.labels.title")} field="title" value={overlayValue(form, locale, "title")} source={form.title} onChange={set("title")} />
      <TranslationField label={t("general.labels.excerpt")} field="excerpt" multiline rows={3} value={overlayValue(form, locale, "excerpt")} source={form.excerpt} onChange={set("excerpt")} />
      <div className="grid gap-5 md:grid-cols-2">
        <TranslationField label={t("general.labels.category")} field="category" value={overlayValue(form, locale, "category")} source={form.category} onChange={set("category")} />
        <div>
          <TranslationField label={t("general.labels.readingTime")} field="readingTime" value={overlayValue(form, locale, "readingTime")} source={form.readingTime} onChange={set("readingTime")} />
          <button
            type="button"
            className="mt-1 text-[12px] underline hover:text-black"
            onClick={() => set("readingTime")(formatReadingTime(estimateReadingMinutes(overlayValue(form, locale, "content") || form.content), locale))}
          >
            {t("general.useEstimate")}
          </button>
        </div>
      </div>
    </div>
  );
}
