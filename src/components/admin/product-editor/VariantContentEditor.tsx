"use client";

import { useTranslations } from "next-intl";
import type { ProductVariant } from "@/lib/cms/types";
import type { ProductContentDTO, VariantContent } from "@/lib/catalog/variant-content";
import {
  BLOCK_KEYS,
  copyProductBlock,
  ownsBlock,
  unchangedFromProduct,
  withoutBlock,
  type ContentBlock,
} from "@/lib/cms/variant-content-edit";
import { InTheBoxEditor, OverviewHtmlEditor, SpecsBlockEditor } from "./ContentBlockEditors";
import type { LocalizedValue, OverlayPath } from "./localized-field";

// Task 2.3: per-variant Specs (incl. grouped specs), Overview and In the box (inherit with override,
// Task 2.1). Each block is "Same as product" (no key in variant.content) or "Own" (key present, even
// when empty). Own deep-copies the product's current block; Same as product removes the keys.

/** Translation mode never reads the main model's blocks: the pages that only translate pass this. */
export const NO_PRODUCT_CONTENT: ProductContentDTO = { specs: [], specGroups: [], overviewHtml: "", inTheBox: [] };

const BLOCKS: { id: ContentBlock }[] = [{ id: "specs" }, { id: "overview" }, { id: "box" }];
const BLOCK_FIELD = { specs: "fields.specs", overview: "fields.overview", box: "fields.inTheBox" } as const;

/** The blocks a variant owns (for the variants table), in display order. */
export function ownedBlocks(content: VariantContent | undefined): ContentBlock[] {
  return BLOCKS.filter((b) => ownsBlock(content, b.id)).map((b) => b.id);
}

/** Interface name of a content block in the admin language: Specs, Overview, In the box. */
export function useBlockLabel(): (block: ContentBlock) => string {
  const t = useTranslations("products");
  return (block) => t(BLOCK_FIELD[block]);
}

/** M4: RU/KZ mode. Paths are overlay paths (["variants", <id>, "content", …]); EN text is the placeholder. */
export interface VariantContentTranslation {
  locale: "ru" | "kk";
  get: (path: OverlayPath) => LocalizedValue;
  set: (path: OverlayPath, value: string) => void;
}

interface VariantContentEditorProps {
  variant: ProductVariant;
  product: ProductContentDTO;
  /** `content` is `undefined` when the variant inherits every block; `removed` lists keys switched back to Same as product. */
  onChange: (content: VariantContent | undefined, removed?: (keyof VariantContent)[]) => void;
  /** When set, the variant's own blocks are shown for translation: texts only, no Own/Same switch, no rows added or removed. */
  translation?: VariantContentTranslation;
  /** Only these blocks (the Specs / In the box pages show their own block); default all three. */
  blocks?: ContentBlock[];
}

const inputClass = "h-8 w-full min-w-0 border border-border bg-white px-2.5 text-xs text-black placeholder:text-neutral-400 focus:border-black focus:outline-none rounded-none";

function LocalizedInput({ translation, path, label, className = "", multiline = false }: { translation: VariantContentTranslation; path: OverlayPath; label: string; className?: string; multiline?: boolean }) {
  const field = translation.get(path);
  const props = {
    "aria-label": label,
    lang: translation.locale,
    value: field.value,
    placeholder: field.fallback,
    onChange: (event: { target: { value: string } }) => translation.set(path, event.target.value),
  };
  const tint = field.missing ? " bg-[#fffbea]" : "";
  return multiline
    ? <textarea {...props} rows={5} className={`${inputClass} h-auto py-2 font-mono${tint} ${className}`} />
    : <input type="text" {...props} className={`${inputClass}${tint} ${className}`} />;
}

/** The variant's own blocks in RU/KZ: the same rows as English, texts only. */
function VariantContentTranslationView({ variant, translation, blocks }: { variant: ProductVariant; translation: VariantContentTranslation; blocks?: ContentBlock[] }) {
  const t = useTranslations("products");
  const blockLabel = useBlockLabel();
  const content = variant.content ?? {};
  const prefix = ["variants", variant.id, "content"];
  return (
    <div className="space-y-3" data-variant-content={variant.id} data-variant-locale={translation.locale}>
      {BLOCKS.filter((block) => !blocks || blocks.includes(block.id)).map((block) => {
        const own = ownsBlock(content, block.id);
        return (
          <section key={block.id} data-block={block.id} className="border border-border bg-white p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="font-sans text-xs font-semibold text-black">{blockLabel(block.id)}</h5>
              <span className="text-xs text-muted-foreground">{own ? t("variants.content.own") : t("variants.content.sameAsProduct")}</span>
            </div>
            {!own && <p className="text-xs text-muted-foreground">{t("variants.content.usesProductBlock", { block: blockLabel(block.id) })}</p>}
            {own && block.id === "specs" && (content.specGroups?.length ? (
              content.specGroups.map((group, g) => (
                <div key={g} className="space-y-1.5 border border-border p-2">
                  <LocalizedInput translation={translation} path={[...prefix, "specGroups", g, "title"]} label={t("variants.content.groupTitle", { group: g + 1 })} className="font-semibold" />
                  {group.items.map((_, i) => (
                    <div key={i} className="flex gap-2">
                      <LocalizedInput translation={translation} path={[...prefix, "specGroups", g, "items", i, "label"]} label={t("variants.content.groupSpecLabel", { group: g + 1, row: i + 1 })} className="w-1/3 font-medium" />
                      <LocalizedInput translation={translation} path={[...prefix, "specGroups", g, "items", i, "value"]} label={t("variants.content.groupSpecValue", { group: g + 1, row: i + 1 })} className="flex-1" />
                    </div>
                  ))}
                </div>
              ))
            ) : (content.specs ?? []).length ? (
              (content.specs ?? []).map((_, i) => (
                <div key={i} className="flex gap-2">
                  <LocalizedInput translation={translation} path={[...prefix, "specs", i, "label"]} label={t("variants.content.specLabel", { row: i + 1 })} className="w-1/3 font-medium" />
                  <LocalizedInput translation={translation} path={[...prefix, "specs", i, "value"]} label={t("variants.content.specValue", { row: i + 1 })} className="flex-1" />
                </div>
              ))
            ) : <p className="text-xs text-muted-foreground">{t("variants.content.noRows")}</p>)}
            {own && block.id === "overview" && (
              <LocalizedInput translation={translation} path={[...prefix, "overviewHtml"]} label={t("variants.content.overviewFor", { name: variant.title })} multiline />
            )}
            {own && block.id === "box" && ((content.inTheBox ?? []).length ? (content.inTheBox ?? []).map((_, i) => (
              <LocalizedInput key={i} translation={translation} path={[...prefix, "inTheBox", i]} label={t("variants.content.boxItem", { row: i + 1 })} />
            )) : <p className="text-xs text-muted-foreground">{t("variants.content.noItems")}</p>)}
          </section>
        );
      })}
    </div>
  );
}

export function VariantContentEditor({ variant, product, onChange, translation, blocks }: VariantContentEditorProps) {
  if (translation) return <VariantContentTranslationView variant={variant} translation={translation} blocks={blocks} />;
  return <VariantContentEnglish variant={variant} product={product} onChange={onChange} />;
}

function VariantContentEnglish({ variant, product, onChange }: VariantContentEditorProps) {
  const t = useTranslations("products");
  const blockLabel = useBlockLabel();
  const content = variant.content ?? {};
  const emit = (next: VariantContent, removed?: (keyof VariantContent)[]) =>
    onChange(Object.keys(next).length ? next : undefined, removed);

  const setOwn = (block: ContentBlock, own: boolean) => {
    if (own === ownsBlock(content, block)) return;
    if (own) {
      emit({ ...content, ...copyProductBlock(product, block) });
      return;
    }
    if (
      !unchangedFromProduct(product, content, block) &&
      !window.confirm(t("variants.content.confirmRemove", { name: variant.title, block: blockLabel(block) }))
    ) {
      return;
    }
    emit(withoutBlock(content, block), BLOCK_KEYS[block]);
  };

  const inheritedSummary = (block: ContentBlock): string => {
    if (block === "specs") {
      const groups = product.specGroups ?? [];
      return groups.length
        ? t("variants.content.usesSpecsGroups", { sections: groups.length, rows: groups.reduce((n, g) => n + g.items.length, 0) })
        : t("variants.content.usesSpecs", { rows: product.specs.length });
    }
    if (block === "overview") return product.overviewHtml ? t("variants.content.usesOverview") : t("variants.content.noOverview");
    return t("variants.content.usesList", { items: product.inTheBox.length });
  };

  return (
    <div className="space-y-3" data-variant-content={variant.id}>
      {BLOCKS.map((block) => {
        const own = ownsBlock(content, block.id);
        const groupLabel = t("variants.content.blockFor", { block: blockLabel(block.id), name: variant.title });
        return (
          <section key={block.id} data-block={block.id} className="border border-border bg-white p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="font-sans text-xs font-semibold text-black">{blockLabel(block.id)}</h5>
              <div role="group" aria-label={groupLabel} className="inline-flex border border-border">
                {[
                  { value: false, label: t("variants.content.sameAsProduct") },
                  { value: true, label: t("variants.content.own") },
                ].map((choice) => {
                  const checked = own === choice.value;
                  return (
                    <button
                      key={choice.label}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => setOwn(block.id, choice.value)}
                      className={`px-2.5 py-1 text-xs font-semibold transition-colors ${
                        checked ? "bg-black text-white" : "bg-white text-neutral-600 hover:text-black"
                      }`}
                    >
                      {choice.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {!own && <p className="text-xs text-muted-foreground">{inheritedSummary(block.id)}</p>}

            {own && block.id === "specs" && (
              <SpecsBlockEditor
                specs={content.specs ?? []}
                specGroups={content.specGroups ?? []}
                onChange={(next) => emit({ ...content, ...next })}
                hint={t("variants.content.specsFor", { name: variant.title })}
              />
            )}

            {own && block.id === "overview" && (
              <OverviewHtmlEditor
                id={`variant-overview-${variant.id}`}
                label={t("variants.content.overviewHtml")}
                value={content.overviewHtml ?? ""}
                onChange={(overviewHtml) => emit({ ...content, overviewHtml })}
              />
            )}

            {own && block.id === "box" && (
              <InTheBoxEditor items={content.inTheBox ?? []} onChange={(inTheBox) => emit({ ...content, inTheBox })} />
            )}
          </section>
        );
      })}
    </div>
  );
}
