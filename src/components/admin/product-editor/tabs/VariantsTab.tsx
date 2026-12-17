"use client";

import { useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";
import type { ProductImage, ProductOption } from "@/lib/cms/types";
import { VariantsStep } from "../VariantsStep";
import type { VariantsUpdater } from "../VariantsTable";
import { dropImagesOfRemovedVariants } from "../variants-state";
import { defaultImageSrc } from "../editor-state";
import { followDefaultInForm } from "../variant-content-state";
import type { EditorTab, ProductEditorState } from "../useProductEditorState";
import { useVariantSelling } from "../useVariantSelling";
import { TranslationBar, type LocaleProps } from "../TranslationBar";
import { VariantTexts } from "../VariantTexts";

// Thin wrapper: the options/variants UI lives in VariantsStep (OptionsEditor + sync bar + VariantsTable).
export function VariantsTab({ editor, skuConflicts, focusSku, locale, onLocale, onOpenTab }: { editor: ProductEditorState; skuConflicts: string[]; focusSku?: string | null; onOpenTab?: (tab: EditorTab) => void } & LocaleProps) {
  const t = useTranslations("products");
  const { form, update } = editor;
  // Owner 2026-12-06: pre-order / ETA / limit / request-only live in the variant rows; reloaded after each product save.
  const selling = useVariantSelling(typeof editor.base.id === "string" ? editor.base.id : undefined, editor.base.version);
  const base = useMemo(() => ({ sku: form.sku, price: form.price ?? 0, stock: form.stock }), [form.sku, form.price, form.stock]);
  const onOptions = useCallback((options: ProductOption[]) => update({ options }), [update]);
  // A new default variant makes its Specs, In the box and Overview the main model's (owner 2026-12-17).
  // Deleted SKUs take their photos with them (item 7): the save would otherwise keep those photos as product photos.
  const onVariants = useCallback((updater: VariantsUpdater) => update((previous) => {
    const variants = updater(previous.variants);
    return followDefaultInForm(previous, { ...previous, variants, images: dropImagesOfRemovedVariants(previous.images, previous.variants, variants, previous.defaultImageId) });
  }), [update]);
  // Photos uploaded from a variant's photo panel: added to the product gallery and to that variant in one update
  // (functional, so uploads that finish together never overwrite each other).
  const onAddImages = useCallback((images: ProductImage[], assignToVariantId: string) => {
    if (!images.length) return;
    update((previous) => {
      const gallery = [...previous.images, ...images];
      const defaultImageId = previous.defaultImageId && gallery.some((image) => image.id === previous.defaultImageId) ? previous.defaultImageId : gallery[0].id;
      const added = images.map((image) => image.id);
      return {
        ...previous,
        images: gallery,
        defaultImageId,
        image: defaultImageSrc(gallery, defaultImageId) || previous.image,
        variants: previous.variants.map((variant) => (variant.id === assignToVariantId ? { ...variant, imageIds: [...variant.imageIds, ...added.filter((id) => !variant.imageIds.includes(id))] } : variant)),
      };
    });
  }, [update]);
  if (locale !== "en") {
    return (
      <div>
        <TranslationBar editor={editor} window="variants" locale={locale} onLocale={onLocale} />
        {form.variants.length ? <VariantTexts editor={editor} locale={locale} /> : <p className="text-[13px] text-[#666]">{t("variants.texts.noVariants")}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-8">
    <div>
    <TranslationBar editor={editor} window="variants" locale={locale} onLocale={onLocale} className={form.variants.length ? undefined : "hidden"} />
    <VariantsStep
      options={form.options}
      variants={form.variants}
      images={form.images}
      base={base}
      conflicts={skuConflicts}
      focusSku={focusSku}
      onOptions={onOptions}
      onVariants={onVariants}
      onAddImages={onAddImages}
      selling={selling}
    />
    </div>
    <VariantTexts editor={editor} locale={locale} onOpenTab={onOpenTab} />
    </div>
  );
}
