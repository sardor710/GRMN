"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import type { ProductVariant } from "@/lib/cms/types";
import type { ProductContentDTO, VariantContent } from "@/lib/catalog/variant-content";
import { cn } from "@/lib/utils";
import { Section } from "./Field";
import { smallInputClass } from "./shared";
import { alignVariantContentOverlay, getLocalizedField, windowPaths, type ContentLocale } from "./localized-field";
import { missingClass, useLocalizedFields } from "./TranslationBar";
import { ownedBlocks, useBlockLabel, VariantContentEditor } from "./VariantContentEditor";
import { blockState, type ContentBlock } from "./variant-content-state";
import type { EditorTab, ProductEditorState } from "./useProductEditorState";
import { Button } from "@/components/admin/ui";

// M4 (owner 2026-12-06): the Variants window's texts in EN / RU / KZ — each variant's name (cart, orders) and the
// blocks it owns (Specs, Overview, In the box; VariantContentEditor). EN also switches a block between "Same as
// product" and "Own"; RU/KZ only translate the texts of owned blocks.
// Owner 2026-12-17: in EN the blocks are edited on the Specs / Overview / In the box pages (version selector there); this
// window only links to them. RU/KZ keep the translation fields here (those pages edit the main text of a language only).
const BLOCK_TABS: { block: ContentBlock; tab: EditorTab }[] = [{ block: "specs", tab: "specs" }, { block: "overview", tab: "overview" }, { block: "box", tab: "box" }];

export function VariantTexts({ editor, locale, onOpenTab }: { editor: ProductEditorState; locale: ContentLocale; onOpenTab?: (tab: EditorTab) => void }) {
  const t = useTranslations("products");
  const blockLabel = useBlockLabel();
  const { form, update } = editor;
  const { get, set } = useLocalizedFields(editor, locale);
  const product = useMemo<ProductContentDTO>(() => ({
    specs: form.specGroups.flatMap((group) => group.items),
    specGroups: form.specGroups,
    overviewHtml: form.overviewHtml,
    inTheBox: form.inTheBox.map((item) => item.label),
  }), [form.specGroups, form.overviewHtml, form.inTheBox]);
  if (!form.variants.length) return null;
  const translation = locale === "en" ? undefined : { locale, get, set };

  const setContent = (variant: ProductVariant, content: VariantContent | undefined) =>
    update((previous) => ({
      ...previous,
      variants: previous.variants.map((item) => (item.id === variant.id ? withContent(item, content) : item)),
      translations: alignVariantContentOverlay(previous.translations, variant.id, previous.variants.find((item) => item.id === variant.id)?.content, content),
    }));

  return (
    <Section
      id="variant-texts"
      title={t("variants.texts.title")}
      description={locale === "en" ? t("variants.texts.descEn") : t("variants.texts.descTranslate")}
    >
      <ul className="divide-y divide-[#e5e5e5] border border-[#d9d9d9] bg-white">
        {form.variants.map((variant) => {
          const title = get(["variantTitles", variant.id]);
          const gaps = locale !== "en" && windowPaths({ ...form, variants: [variant] }, "variants").some((path) => getLocalizedField(form, locale, path).missing);
          const owned = ownedBlocks(variant.content).map(blockLabel);
          return (
            <li key={variant.id}>
              <details className="group" data-variant-texts={variant.id}>
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-[#fafafa] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-black">
                  <span className="text-[#666] transition-transform group-open:rotate-90" aria-hidden="true">›</span>
                  <span className="font-mono text-[12px]">{variant.sku || "—"}</span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{title.value || title.fallback || t("variants.texts.untitled")}</span>
                  {owned.length > 0 && <span className="text-[12px] text-[#666]">{t("variants.legacy.own", { blocks: owned.join(", ") })}</span>}
                  {gaps && <span className="inline-flex items-center gap-1 text-[12px] text-[#8a5a00]"><span className="h-1.5 w-1.5 rounded-full bg-[#d97a00]" aria-hidden="true" /> {t("variants.texts.notTranslated")}</span>}
                </summary>
                <div className="space-y-3 border-t border-dashed border-[#e5e5e5] bg-[#fafafa] px-3 py-3">
                  <label className="block max-w-xl text-[12px] font-bold text-black">
                    {t("variants.table.variantName")} <span className="font-normal text-[#666]">{t("variants.table.variantNameNote")}</span>
                    <input
                      lang={locale}
                      value={title.value}
                      placeholder={title.fallback}
                      onChange={(event) => set(["variantTitles", variant.id], event.target.value)}
                      className={cn(smallInputClass, "mt-1 font-normal", missingClass(title))}
                    />
                  </label>
                  {locale === "en" && onOpenTab ? (
                    <div className="space-y-1.5" data-variant-content-links={variant.id}>
                      <p className="text-[12px] font-bold text-black">{t("variants.texts.contentOnPages")}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        {BLOCK_TABS.map(({ block, tab }) => {
                          const state = blockState(variant, block).kind;
                          const name = blockLabel(block);
                          return (
                            <Button key={block} size="sm" variant="outline" aria-label={t("variants.texts.openBlock", { block: name })} onClick={() => { editor.setContentTarget(variant.id); onOpenTab(tab); }}>
                              {name}
                              {state !== "main" && <span className="font-normal text-[#666]"> · {t(state === "custom" ? "contentScope.note.custom" : "contentScope.note.linked")}</span>}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <VariantContentEditor variant={variant} product={product} translation={translation} onChange={(content) => setContent(variant, content)} />
                  )}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** The catalog save keeps a variant's stored blocks when `content` is absent, so "Same as product" everywhere sends `{}`. */
function withContent(variant: ProductVariant, content: VariantContent | undefined): ProductVariant {
  return { ...variant, content: content ?? {} };
}
