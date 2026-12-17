"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { ProductVariant } from "@/lib/cms/types";
import { VariantSwitcher } from "./VariantSwitcher";
import { activeTarget, blockState, findVariant, type BlockState, type ContentBlock } from "./variant-content-state";
import type { ProductEditorState } from "./useProductEditorState";

/**
 * RU / KZ (owner 2026-12-17: every version's texts are edited on the Specs, Overview and In the box pages, not on the
 * Variants page): the same version switcher. The main model and a version's own (Custom) block are translated here; a
 * version that shows the main model's or a linked text says where that text is translated.
 */
export function TranslationScope({ editor, block, children }: { editor: ProductEditorState; block: ContentBlock; children: (variant: ProductVariant | null) => ReactNode }) {
  const t = useTranslations("products");
  const { form, contentTarget, setContentTarget } = editor;
  const targetId = activeTarget(form, contentTarget);
  const variant = findVariant(form, targetId);
  const state: BlockState = variant ? blockState(variant, block) : { kind: "main" };
  const note = (item: ProductVariant) => {
    const kind = blockState(item, block);
    return kind.kind === "custom" ? t("contentScope.note.custom") : kind.kind === "linked" ? t("contentScope.note.linked") : "";
  };
  return (
    <div className="space-y-4">
      {form.variants.length > 0 && (
        <div className="border border-[#d9d9d9] bg-white p-3">
          <VariantSwitcher options={form.options} variants={form.variants} value={targetId} onChange={setContentTarget} note={note} />
        </div>
      )}
      {!variant || state.kind === "custom" ? children(variant) : (
        <p className="border border-dashed border-[#bfbfbf] bg-[#fafafa] p-4 text-[13px] text-[#333]" data-translate-elsewhere={state.kind}>
          {t(state.kind === "linked" ? "contentScope.translateLinked" : "contentScope.translateMain", { block: t(`contentScope.blockLower.${block}`) })}
        </p>
      )}
    </div>
  );
}
