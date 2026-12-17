// M4b (owner 2026-12-17): the default variant owns the default content. When a save switches the default variant, its
// Specs / In the box / Overview are folded into the product-level blocks (followDefaultVariant) so the stored default
// content follows, exactly as the editor already did before sending. Applied to the editor's own result it changes nothing.
// Pure: catalog-write loads the stored rows and applies the result.
import { followDefaultVariant, parseContentSources, parseVariantContent, type ContentBlock, type DefaultContentVariant, type FollowedDefault, type ProductContentDTO, type SourceVariantContent, type VariantContent, type VariantContentSources } from "../../lib/catalog/variant-content.ts";
import type { ProductSpecItem, SpecGroup } from "../../lib/cms/types.ts";

export interface StoredVariantContent { id: string; sku?: string; content_overrides: unknown; content_sources: unknown }
/** A saved in-the-box row: plain label or label with a photo. */
export type BoxItem = string | { label: string; image?: string | undefined };
/** `rowId` = the stored variant row this sent variant is (matched by id, derived id or SKU like the save does); absent for a variant created by this save. */
export interface SentVariant { rowId?: string; isDefault: boolean; content?: VariantContent; contentSources?: VariantContentSources }

export interface DefaultFollowInput {
  /** Stored default variant's row id (before this save); a switch is a different row flagged default now (a SKU rename keeps the row). */
  storedDefaultId: string | undefined;
  sent: readonly SentVariant[];
  stored: readonly StoredVariantContent[];
  /** What a sent variant without `content` means ("inherit" resets it, "keep" leaves the stored override). */
  omittedContent: "inherit" | "keep";
  /** Product-level blocks as they will be saved. */
  product: { specGroups: readonly SpecGroup[]; specs: readonly ProductSpecItem[]; overviewHtml: string; inTheBox: readonly BoxItem[] };
}
export interface DefaultFollowResult {
  followed: FollowedDefault<DefaultContentVariant & { id: string }>;
  specGroups: SpecGroup[]; specs: ProductSpecItem[]; overviewHtml: string; inTheBox: BoxItem[];
  /** Per stored row id: the content and links to save. */
  variants: Map<string, { content: VariantContent; contentSources: VariantContentSources }>;
  defaultId: string;
}

const label = (item: BoxItem) => (typeof item === "string" ? item : item.label);

/** Null when the default did not change or the new default adds no content. */
export function followDefaultOnSave(input: DefaultFollowInput): DefaultFollowResult | null {
  const sentDefault = input.sent.find((variant) => variant.isDefault) ?? input.sent[0];
  if (!sentDefault?.rowId || !input.storedDefaultId || sentDefault.rowId === input.storedDefaultId) return null;
  const byId = new Map(input.stored.map((row) => [row.id, row]));
  const list = input.sent.flatMap((variant) => {
    const row = variant.rowId ? byId.get(variant.rowId) : undefined;
    if (!row) return []; // a variant created by this save has no id yet and nothing to inherit
    const content = variant.content ?? (input.omittedContent === "inherit" ? {} : parseVariantContent(row.content_overrides));
    const sources = variant.contentSources ?? parseContentSources(row.content_sources);
    return [{ id: row.id, isDefault: variant === sentDefault, content, sources }];
  });
  const defaultRow = byId.get(sentDefault.rowId);
  if (!defaultRow) return null;
  const product: ProductContentDTO = {
    specs: input.product.specGroups.length ? input.product.specGroups.flatMap((group) => group.items) : [...input.product.specs],
    specGroups: [...input.product.specGroups],
    overviewHtml: input.product.overviewHtml,
    inTheBox: input.product.inTheBox.map(label),
  };
  // Link sources inside this product only (another product's variant cannot be read here): such a link counts as main.
  const lookup = (id: string): SourceVariantContent | undefined => { const found = list.find((variant) => variant.id === id); return found ? { own: found.content, product } : undefined; };
  const followed = followDefaultVariant(product, list, lookup);
  if (!followed.moved.length && !followed.cleared.length) return null;
  const photos = new Map(input.product.inTheBox.flatMap((item) => (typeof item !== "string" && item.image ? [[item.label, item.image] as const] : [])));
  const moved = (block: ContentBlock) => followed.moved.includes(block);
  return {
    followed,
    specGroups: moved("specs") ? (followed.product.specGroups ?? []) : [...input.product.specGroups],
    specs: moved("specs") ? followed.product.specs : [...input.product.specs],
    overviewHtml: moved("overview") ? followed.product.overviewHtml ?? "" : input.product.overviewHtml,
    inTheBox: moved("box") ? followed.product.inTheBox.map((text) => (photos.has(text) ? { label: text, image: photos.get(text) } : text)) : [...input.product.inTheBox],
    variants: new Map(followed.variants.map((variant) => [variant.id, { content: variant.content ?? {}, contentSources: variant.sources ?? {} }])),
    defaultId: defaultRow.id,
  };
}
