"use client";

import { SEOEditor } from "@/components/admin/SEOEditor";
import { useTaxonomy } from "@/components/admin/catalog/useTaxonomy";
import { defaultImageSrc } from "../editor-state";
import type { ProductEditorState } from "../useProductEditorState";
import { VariantSeoPanel } from "../VariantSeoPanel";
import { productPath } from "@/lib/catalog/product-url";
import { cn } from "@/lib/utils";
import { Field, Section } from "../Field";
import { inputClass } from "../shared";
import { TranslationBar, missingClass, useLocalizedFields, type LocaleProps } from "../TranslationBar";

const textareaClass = cn(inputClass, "h-auto min-h-[72px] py-2 leading-relaxed");

/** RU/KZ search engine title and description of the product page; empty = the storefront builds them from the translated name. */
function SeoTranslation({ editor, locale }: { editor: ProductEditorState; locale: "ru" | "kk" }) {
  const { get, set } = useLocalizedFields(editor, locale);
  const title = get(["seoTitle"]), description = get(["seoDescription"]);
  return (
    <Section id="seo-translation" title="Search engine text" description="Shown by Google for this language. Leave empty to use the English text (shown in grey) or, when that is empty too, the generated text.">
      <div className="grid gap-4">
        <Field label={`SEO title (${title.value.length}/60)`} htmlFor="seo-title-localized">
          <input id="seo-title-localized" lang={locale} value={title.value} maxLength={300} onChange={(event) => set(["seoTitle"], event.target.value)} placeholder={title.fallback || "Generated from the product name"} className={cn(inputClass, missingClass(title))} />
        </Field>
        <Field label={`Meta description (${description.value.length}/160)`} htmlFor="seo-description-localized">
          <textarea id="seo-description-localized" lang={locale} value={description.value} maxLength={1000} onChange={(event) => set(["seoDescription"], event.target.value)} placeholder={description.fallback || "Generated from the short description"} className={cn(textareaClass, missingClass(description))} />
        </Field>
      </div>
    </Section>
  );
}

export function SeoTab({ editor, locale, onLocale }: { editor: ProductEditorState } & LocaleProps) {
  const { form, update, productKey } = editor;
  const { nodes } = useTaxonomy();
  const primary = form.categories.find((category) => category.primary);
  const categoryName = primary ? nodes?.find((node) => node.key === primary.key)?.name ?? "" : "";
  return (
    <div>
    <TranslationBar editor={editor} window="seo" locale={locale} onLocale={onLocale} structural={false} />
    <div className="space-y-8">
    {locale !== "en" ? <SeoTranslation editor={editor} locale={locale} /> : (
    <SEOEditor
      type="product"
      nameOrTitle={form.name}
      defaultDescription={form.description}
      urlPath={form.productCode.trim() ? productPath(form.productCode.trim()) : productKey ? productPath(productKey) : "/p/new-product"}
      image={defaultImageSrc(form.images, form.defaultImageId) || form.image}
      category={categoryName}
      specs={form.specGroups.flatMap((group) => group.items)}
      seoTitle={form.seoTitle}
      seoDescription={form.seoDescription}
      focusKeywords={form.focusKeywords}
      canonicalUrl={form.canonicalUrl}
      noIndex={form.noIndex}
      ogImage={form.ogImage}
      onChange={(updates) => update((previous) => ({ ...previous, ...updates, canonicalUrl: updates.canonicalUrl ?? "", noIndex: updates.noIndex ?? false, ogImage: updates.ogImage ?? "" }))}
    />
    )}
    <VariantSeoPanel editor={editor} />
    </div>
    </div>
  );
}
