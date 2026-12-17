// Task 2.3: pure editor helpers for per-variant content (inherit with override, Task 2.1). A key in
// `variant.content` means the variant owns that block ("Own"); no key means "Same as product".
import { BLOCK_KEYS, ownsBlock, type ContentBlock, type ProductContentDTO, type VariantContent, type VariantContentSources } from "../catalog/variant-content.ts";
import type { ProductSpecItem, SpecGroup } from "./types";

export { BLOCK_KEYS, ownsBlock };
export type { ContentBlock };

const copySpecs = (rows: readonly ProductSpecItem[]): ProductSpecItem[] => rows.map((r) => ({ label: r.label, value: r.value }));
const copyGroups = (groups: readonly SpecGroup[]): SpecGroup[] => groups.map((g) => ({ title: g.title, items: copySpecs(g.items) }));

/**
 * The product's block deep-copied as a new override. Specs copies both the flat list and the groups
 * (an empty specGroups is kept as an own, empty list so later product groups never hide this variant's specs).
 */
export function copyProductBlock(product: ProductContentDTO, block: ContentBlock): VariantContent {
  if (block === "specs") return { specs: copySpecs(product.specs), specGroups: copyGroups(product.specGroups ?? []) };
  if (block === "overview") return { overviewHtml: product.overviewHtml ?? "" };
  return { inTheBox: [...product.inTheBox] };
}

/** Generalized: deep-copies `block` out of ANY content (a product, a variant's effective or own content) as a new override. Missing keys become empty. */
export function copyBlock(from: Partial<ProductContentDTO> | VariantContent, block: ContentBlock): VariantContent {
  return copyProductBlock({ specs: from.specs ?? [], specGroups: from.specGroups ?? [], overviewHtml: from.overviewHtml ?? "", inTheBox: from.inTheBox ?? [] }, block);
}

/** Makes `block` Custom with a deep copy of `from`'s block; the link for that block is dropped (custom wins). */
export function withCopiedBlock(content: VariantContent, sources: VariantContentSources, from: Partial<ProductContentDTO> | VariantContent, block: ContentBlock): { content: VariantContent; sources: VariantContentSources } {
  return { content: { ...withoutBlock(content, block), ...copyBlock(from, block) }, sources: withoutSource(sources, block) };
}

export function withSource(sources: VariantContentSources, block: ContentBlock, sourceId: string): VariantContentSources {
  return { ...sources, [block]: sourceId };
}

export function withoutSource(sources: VariantContentSources, block: ContentBlock): VariantContentSources {
  const next = { ...sources };
  delete next[block];
  return next;
}

/** Links `block` to a source variant: the block stops being Custom (its override keys are removed). */
export function withLinkedBlock(content: VariantContent, sources: VariantContentSources, block: ContentBlock, sourceId: string): { content: VariantContent; sources: VariantContentSources } {
  return { content: withoutBlock(content, block), sources: withSource(sources, block, sourceId) };
}

/** Back to the main model for `block`: no override keys and no link. */
export function withMainBlock(content: VariantContent, sources: VariantContentSources, block: ContentBlock): { content: VariantContent; sources: VariantContentSources } {
  return { content: withoutBlock(content, block), sources: withoutSource(sources, block) };
}

export function withoutBlock(content: VariantContent, block: ContentBlock): VariantContent {
  const next = { ...content };
  for (const key of BLOCK_KEYS[block]) delete next[key];
  return next;
}

/** True while an owned block still equals the product's (switching back would lose nothing). */
export function unchangedFromProduct(product: ProductContentDTO, content: VariantContent, block: ContentBlock): boolean {
  const copy = copyProductBlock(product, block);
  return (Object.keys(copy) as (keyof VariantContent)[]).every((key) => JSON.stringify(content[key]) === JSON.stringify(copy[key]));
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Removes a variant's translated block (translations.<locale>.variants[<variant id>].content.<key>) when
 * the English override is removed, pruning objects left empty. Returns the input when nothing changes.
 */
export function dropVariantTranslation<T extends object>(translations: T, variantId: string, keys: readonly (keyof VariantContent)[]): T {
  let changed = false;
  const next: Record<string, unknown> = { ...(translations as Record<string, unknown>) };
  for (const [locale, overlay] of Object.entries(next)) {
    if (!isRecord(overlay) || !isRecord(overlay.variants)) continue;
    const entry = overlay.variants[variantId];
    if (!isRecord(entry) || !isRecord(entry.content) || !keys.some((key) => key in (entry.content as object))) continue;
    changed = true;
    const content = { ...entry.content };
    for (const key of keys) delete content[key];
    const variantEntry: Record<string, unknown> = { ...entry, content };
    if (!Object.keys(content).length) delete variantEntry.content;
    const variants: Record<string, unknown> = { ...overlay.variants, [variantId]: variantEntry };
    if (!Object.keys(variantEntry).length) delete variants[variantId];
    const localeOverlay: Record<string, unknown> = { ...overlay, variants };
    if (!Object.keys(variants).length) delete localeOverlay.variants;
    next[locale] = localeOverlay;
  }
  return changed ? (next as T) : translations;
}

/** Trims every variant's Custom blocks before save (blank rows and groups dropped, flat specs rebuilt from the groups). */
export function cleanVariantContent(content: VariantContent): VariantContent {
  const out: VariantContent = { ...content };
  if (content.specGroups !== undefined) {
    const groups = content.specGroups
      .map((group) => ({ title: group.title.trim(), items: group.items.map((item) => ({ label: item.label.trim(), value: item.value.trim() })).filter((item) => item.label || item.value) }))
      .filter((group) => group.items.length > 0);
    out.specGroups = groups;
    out.specs = groups.flatMap((group) => group.items);
  } else if (content.specs !== undefined) out.specs = content.specs.map((item) => ({ label: item.label.trim(), value: item.value.trim() })).filter((item) => item.label || item.value);
  if (content.inTheBox !== undefined) out.inTheBox = content.inTheBox.map((item) => item.trim()).filter(Boolean);
  return out;
}

/**
 * The translated side of `followDefaultVariant` (ru/kk overlays, keyed like product_translations.content): per locale,
 * a block whose text moved into the product takes the new default's translation (or loses the product's stale one when
 * its English text changed), and every frozen variant keeps the old product translation as its own.
 * `previous` is the overlays before the save pruned variant entries (the new default's translation is read from it).
 */
export function followDefaultTranslations<T extends Record<string, unknown>>(
  translations: T,
  previous: Record<string, unknown>,
  change: { moved: readonly ContentBlock[]; changed?: readonly ContentBlock[]; frozen: readonly { id: string; block: ContentBlock }[]; defaultId: string },
): T {
  const changed = change.changed ?? change.moved;
  const out: Record<string, unknown> = { ...translations };
  for (const [locale, overlayValue] of Object.entries(translations)) {
    if (!isRecord(overlayValue)) continue;
    const before = isRecord(previous[locale]) ? (previous[locale] as Record<string, unknown>) : overlayValue;
    const overlay: Record<string, unknown> = { ...overlayValue };
    const variants: Record<string, unknown> = isRecord(overlay.variants) ? { ...overlay.variants } : {};
    // Frozen variants first: they take the product's translation as it was.
    for (const { id, block } of change.frozen) {
      const kept = Object.fromEntries(BLOCK_KEYS[block].filter((key) => before[key] !== undefined).map((key) => [key, before[key]]));
      if (!Object.keys(kept).length) continue;
      const entry = isRecord(variants[id]) ? (variants[id] as Record<string, unknown>) : {};
      variants[id] = { ...entry, content: { ...(isRecord(entry.content) ? entry.content : {}), ...kept } };
    }
    const beforeVariants = isRecord(before.variants) ? (before.variants as Record<string, unknown>) : {};
    const own = isRecord(beforeVariants[change.defaultId]) && isRecord((beforeVariants[change.defaultId] as Record<string, unknown>).content) ? ((beforeVariants[change.defaultId] as Record<string, unknown>).content as Record<string, unknown>) : {};
    for (const block of change.moved) {
      const translated = BLOCK_KEYS[block].filter((key) => own[key] !== undefined);
      if (translated.length) {
        for (const key of BLOCK_KEYS[block]) delete overlay[key];
        for (const key of translated) overlay[key] = own[key];
      } else if (changed.includes(block)) for (const key of BLOCK_KEYS[block]) delete overlay[key];
    }
    const defaultEntry = variants[change.defaultId];
    if (isRecord(defaultEntry)) {
      const rest = { ...(isRecord(defaultEntry.content) ? defaultEntry.content : {}) };
      for (const block of change.moved) for (const key of BLOCK_KEYS[block]) delete rest[key];
      const entry: Record<string, unknown> = { ...defaultEntry, content: rest };
      if (!Object.keys(rest).length) delete entry.content;
      if (Object.keys(entry).length) variants[change.defaultId] = entry; else delete variants[change.defaultId];
    }
    if (Object.keys(variants).length) overlay.variants = variants; else delete overlay.variants;
    out[locale] = overlay;
  }
  return out as T;
}
