"use client";

import { SEOEditor } from "@/components/admin/SEOEditor";
import { TranslationField } from "@/components/admin/TranslationField";
import { Section } from "@/components/admin/product-editor/Field";
import { overlayValue, textOfHtml, withOverlay, type BlogForm, type BlogLocale } from "./blog-form";

interface SeoTabProps {
  form: BlogForm;
  locale: BlogLocale;
  update: (change: (form: BlogForm) => BlogForm) => void;
}

/** Search and sharing: the shared SEOEditor (English) plus the RU/KZ SEO title and description. */
export function BlogSeoTab({ form, locale, update }: SeoTabProps) {
  if (locale !== "en") {
    return (
      <Section title={`Search and sharing (${locale === "kk" ? "KZ" : "RU"})`} id="blog-seo-heading" description="Empty falls back to the English values.">
        <div className="space-y-5">
          <TranslationField label="SEO title" field="seoTitle" value={overlayValue(form, locale, "seoTitle")} source={form.seoTitle || form.title} onChange={(value) => update((current) => withOverlay(current, locale, "seoTitle", value))} />
          <TranslationField label="SEO description" field="seoDescription" multiline rows={3} value={overlayValue(form, locale, "seoDescription")} source={form.seoDescription || form.excerpt} onChange={(value) => update((current) => withOverlay(current, locale, "seoDescription", value))} />
        </div>
      </Section>
    );
  }
  return (
    <Section title="Search and sharing" id="blog-seo-heading">
      <SEOEditor
        type="blog"
        nameOrTitle={form.title}
        defaultDescription={form.excerpt || textOfHtml(form.content).slice(0, 300)}
        urlPath={`/blog/${form.slug || "article"}`}
        image={form.coverImage}
        category={form.category}
        seoTitle={form.seoTitle}
        seoDescription={form.seoDescription}
        focusKeywords={form.focusKeywords}
        canonicalUrl={form.canonicalUrl}
        noIndex={form.noIndex}
        ogImage={form.ogImage}
        onChange={(updates) => update((current) => ({
          ...current,
          seoTitle: updates.seoTitle,
          seoDescription: updates.seoDescription,
          focusKeywords: updates.focusKeywords,
          canonicalUrl: updates.canonicalUrl ?? "",
          noIndex: updates.noIndex ?? false,
          ogImage: updates.ogImage ?? "",
        }))}
      />
    </Section>
  );
}
