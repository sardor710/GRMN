"use client";

import { useCallback, useMemo } from "react";
import type { ProductImage, ProductOption } from "@/lib/cms/types";
import { VariantsStep } from "../VariantsStep";
import type { VariantsUpdater } from "../VariantsTable";
import { defaultImageSrc } from "../editor-state";
import type { ProductEditorState } from "../useProductEditorState";

// Thin wrapper: the options/variants UI lives in VariantsStep (OptionsEditor + sync bar + VariantsTable).
export function VariantsTab({ editor, skuConflicts, focusSku }: { editor: ProductEditorState; skuConflicts: string[]; focusSku?: string | null }) {
  const { form, update } = editor;
  const base = useMemo(() => ({ sku: form.sku, price: form.price ?? 0, stock: form.stock }), [form.sku, form.price, form.stock]);
  const onOptions = useCallback((options: ProductOption[]) => update({ options }), [update]);
  const onVariants = useCallback((updater: VariantsUpdater) => update((previous) => ({ ...previous, variants: updater(previous.variants) })), [update]);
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
  return (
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
    />
  );
}
