// Task 2.1 (owner 2026-11-19): per-variant Specs (and grouped specs), Overview and In the box,
// inherit-with-override. A key present in a variant's `content` means "Own" (even when empty: an own,
// empty In the box shows nothing); an absent key inherits the product's block.
import type { ProductSpecItem, SpecGroup } from "../cms/types";
import { localizeRecord, type FieldSpec } from "../../i18n/translate-record.ts";
import type { Locale } from "../../contracts/commerce";

export type Spec = ProductSpecItem;
export type { SpecGroup };
export interface VariantContent { specs?: Spec[]; specGroups?: SpecGroup[]; overviewHtml?: string; inTheBox?: string[] }
/** The product-level blocks a variant inherits from (already localized when used for ru/kk). */
export interface ProductContentDTO { specs: Spec[]; specGroups?: SpecGroup[]; overviewHtml?: string; inTheBox: string[] }
export const VARIANT_CONTENT_KEYS = ["specs", "specGroups", "overviewHtml", "inTheBox"] as const;

const copySpecs = (rows: readonly Spec[]): Spec[] => rows.map(r => ({ label: r.label, value: r.value }));
const copyGroups = (rows: readonly SpecGroup[]): SpecGroup[] => rows.map(g => ({ title: g.title, items: copySpecs(g.items) }));

/** The content a variant shows: each owned block replaces the product's, the rest is inherited. */
export function effectiveVariantContent(product: ProductContentDTO, variant: { content?: VariantContent }): Required<VariantContent> {
  const own = variant.content ?? {};
  return {
    specs: copySpecs(own.specs ?? product.specs),
    specGroups: copyGroups(own.specGroups ?? product.specGroups ?? []),
    overviewHtml: own.overviewHtml ?? product.overviewHtml ?? "",
    inTheBox: [...(own.inTheBox ?? product.inTheBox)],
  };
}

// ---- Content blocks and sources (Migration 0045) -------------------------------------------------------------
/** The three editable blocks. Specs covers both the flat list and the grouped specs. */
export type ContentBlock = "specs" | "overview" | "box";
export const CONTENT_BLOCKS: readonly ContentBlock[] = ["specs", "overview", "box"];
/** The VariantContent keys each block owns. */
export const BLOCK_KEYS: Record<ContentBlock, (keyof VariantContent)[]> = {
  specs: ["specs", "specGroups"],
  overview: ["overviewHtml"],
  box: ["inTheBox"],
};
/** product_variants.content_sources: block → source variant id. */
export type VariantContentSources = Partial<Record<ContentBlock, string>>;

/** True when the variant owns (Custom) the block: any of its keys is present in the override. */
export function ownsBlock(content: VariantContent | undefined, block: ContentBlock): boolean {
  return Boolean(content) && BLOCK_KEYS[block].some((key) => content?.[key] !== undefined);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isVariantId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** Reads stored content_sources defensively: unknown keys and non-uuid values are dropped. */
export function parseContentSources(value: unknown): VariantContentSources {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>, out: VariantContentSources = {};
  for (const block of CONTENT_BLOCKS) if (isVariantId(raw[block])) out[block] = (raw[block] as string).toLowerCase();
  return out;
}

/** A source variant as the resolver needs it: its OWN override and its parent product's blocks (localized by the caller). */
export interface SourceVariantContent { own: VariantContent; product: ProductContentDTO }
/** Where a block of a variant comes from. `explicit` = the text was written for a variant (Custom, or a source's own override). */
export interface BlockOrigin { kind: "main" | "custom" | "linked"; sourceId?: string; missing?: boolean; explicit: boolean }
export interface ResolvedVariantBlocks { content: Required<VariantContent>; origins: Record<ContentBlock, BlockOrigin> }

/**
 * Per block: Custom (own override key present) > Linked (content_sources[block] names an existing variant: that variant's OWN
 * override for the block, else ITS PRODUCT's block) > main (the parent product's block). A link is never followed through the
 * source's own links (no chaining), so cycles cannot exist; a link to a missing variant (or to the variant itself) falls back to main.
 */
export function resolveVariantBlocks(
  product: ProductContentDTO,
  variant: { id?: string; content?: VariantContent; sources?: VariantContentSources },
  lookup: (variantId: string) => SourceVariantContent | undefined,
): ResolvedVariantBlocks {
  const own = variant.content ?? {};
  const content = effectiveVariantContent(product, { content: own });
  const origins = {} as Record<ContentBlock, BlockOrigin>;
  for (const block of CONTENT_BLOCKS) {
    if (ownsBlock(own, block)) { origins[block] = { kind: "custom", explicit: true }; continue; }
    const sourceId = variant.sources?.[block];
    const source = sourceId && sourceId !== variant.id ? lookup(sourceId) : undefined;
    if (!sourceId || !source) { origins[block] = { kind: "main", explicit: false, ...(sourceId ? { sourceId, missing: true } : {}) }; continue; }
    const from = effectiveVariantContent(source.product, { content: source.own });
    const picked = Object.fromEntries(BLOCK_KEYS[block].map((key) => [key, from[key]]));
    Object.assign(content, picked);
    origins[block] = { kind: "linked", sourceId, explicit: ownsBlock(source.own, block) };
  }
  return { content, origins };
}

/** Same merge rules as the product overlay (blank or missing rows fall back to the English row). */
export const VARIANT_CONTENT_SPEC: FieldSpec = Object.freeze({
  scalars: ["overviewHtml"],
  stringLists: ["inTheBox"],
  lists: { specs: { scalars: ["label", "value"] }, specGroups: { scalars: ["title"], lists: { items: { scalars: ["label", "value"] } } } },
});

/**
 * Localizes an English override with its translated override (Task 2.2 stores it at
 * product_translations.content.variants[<editor variant id>].content). Only blocks the variant owns in
 * English are kept: a translation never makes a block "Own", and an owned block without a translation
 * stays the English override (not the product's translation).
 */
export function localizeVariantOverride(english: VariantContent, translated: unknown, locale: Locale): VariantContent {
  if (locale === "en" || translated === null || typeof translated !== "object" || Array.isArray(translated)) return english;
  const local = localizeRecord({ ...english, translations: { [locale]: translated } }, locale, VARIANT_CONTENT_SPEC);
  const out: VariantContent = {};
  if (english.specs !== undefined) out.specs = local.specs;
  if (english.specGroups !== undefined) out.specGroups = local.specGroups;
  if (english.overviewHtml !== undefined) out.overviewHtml = local.overviewHtml;
  if (english.inTheBox !== undefined) out.inTheBox = local.inTheBox;
  return out;
}

/** Reads a stored override (jsonb) defensively: malformed blocks are treated as absent (inherit). */
export function parseVariantContent(value: unknown): VariantContent {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>, out: VariantContent = {};
  const spec = (v: unknown): Spec | null => { const r = v as Record<string, unknown> | null; return r && typeof r.label === "string" && typeof r.value === "string" ? { label: r.label, value: r.value } : null; };
  if (Array.isArray(raw.specs)) out.specs = raw.specs.map(spec).filter((s): s is Spec => s !== null);
  if (Array.isArray(raw.specGroups)) out.specGroups = raw.specGroups.flatMap(g => { const r = g as Record<string, unknown> | null; return r && typeof r.title === "string" ? [{ title: r.title, items: (Array.isArray(r.items) ? r.items : []).map(spec).filter((s): s is Spec => s !== null) }] : []; });
  if (typeof raw.overviewHtml === "string") out.overviewHtml = raw.overviewHtml;
  if (Array.isArray(raw.inTheBox)) out.inTheBox = raw.inTheBox.filter((s): s is string => typeof s === "string");
  return out;
}

/** Owner 2026-11-23: a variant page's own SEO text per language (product_variants.seo), read defensively. */
export type VariantSeo = Partial<Record<"en" | "ru" | "kk", { title?: string; description?: string }>>;
export function parseVariantSeo(value: unknown): VariantSeo {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const out: VariantSeo = {};
  for (const locale of ["en", "ru", "kk"] as const) {
    const text = (value as Record<string, unknown>)[locale];
    if (!text || typeof text !== "object" || Array.isArray(text)) continue;
    const { title, description } = text as Record<string, unknown>;
    const entry = { ...(typeof title === "string" && title.trim() ? { title: title.trim() } : {}), ...(typeof description === "string" && description.trim() ? { description: description.trim() } : {}) };
    if (Object.keys(entry).length) out[locale] = entry;
  }
  return out;
}

// ---- The default variant owns the default content (M4b, owner 2026-12-17) -------------------------------------
/** What the default resolver needs of a variant. `sources` is the variant's content_sources. */
export interface DefaultContentVariant { id?: string; isDefault?: boolean; content?: VariantContent; sources?: VariantContentSources }
type SourceLookup = (variantId: string) => SourceVariantContent | undefined;
const noSource: SourceLookup = () => undefined;

const hasText = (value: string | undefined) => (value ?? "").trim().length > 0;
/** A block with nothing to show: every spec row, line or the overview is blank. (An "own, empty" block is empty here, so it never blanks the default.) */
export function isBlockEmpty(content: VariantContent | ProductContentDTO, block: ContentBlock): boolean {
  if (block === "overview") return !hasText(content.overviewHtml);
  if (block === "box") return !(content.inTheBox ?? []).some(hasText);
  // The grouped list is what the editors write (the flat list mirrors it); a flat-only block counts by its flat rows.
  const rows = content.specGroups?.length ? content.specGroups.flatMap((group) => group.items) : (content.specs ?? []);
  return !rows.some((row) => hasText(row.label) || hasText(row.value));
}

/** The default variant of a list: the flagged one, else the first. */
export const defaultOf = <V extends { isDefault?: boolean }>(variants: readonly V[]): V | undefined => variants.find((variant) => variant.isDefault) ?? variants[0];

/**
 * The content the product shows by default: the default variant's resolved blocks (own > linked > product), but a block
 * the default leaves empty keeps the product's, so switching the default to a variant without content never blanks the page.
 * Pure: `product` is the product-level (main) content, `variants` all of the product's variants, `lookup` finds link sources.
 */
export function resolveDefaultContent(product: ProductContentDTO, variants: readonly DefaultContentVariant[], lookup: SourceLookup = noSource): Required<VariantContent> {
  const main = effectiveVariantContent(product, {});
  const def = defaultOf(variants);
  if (!def) return main;
  const resolved = resolveVariantBlocks(product, def, lookup).content;
  const out: Required<VariantContent> = { ...resolved };
  for (const block of CONTENT_BLOCKS) if (isBlockEmpty(resolved, block)) Object.assign(out, Object.fromEntries(BLOCK_KEYS[block].map((key) => [key, main[key]])));
  return out;
}

const blockText = (content: VariantContent | ProductContentDTO, block: ContentBlock) => JSON.stringify(BLOCK_KEYS[block].map((key) => content[key] ?? (key === "overviewHtml" ? "" : [])));

export interface FollowedDefault<V> {
  product: ProductContentDTO;
  variants: V[];
  /** Blocks whose text came from the default variant (its own override or link was folded into the product). */
  moved: ContentBlock[];
  /** The subset of `moved` whose text differs from the product's former text. */
  changed: ContentBlock[];
  /** Variants that inherited a changed block and got it as their own copy, so they keep showing the same text. */
  frozen: { id: string; block: ContentBlock }[];
  /** Blocks the default owned but left empty: the override was dropped so the default inherits the product's text (never a blank page). */
  cleared: ContentBlock[];
}

/**
 * Makes the default variant's content the product's: for every block the default owns or links (and that has text), the
 * text moves into the product block and the default's override and link are dropped (it inherits the very same text).
 * Variants that inherited the product's old text get it as their own copy first, so only the default page changes.
 * Idempotent: applied again to its own result it changes nothing. Call it where the default is switched.
 */
export function followDefaultVariant<V extends DefaultContentVariant & { id: string }>(product: ProductContentDTO, variants: readonly V[], lookup: SourceLookup = noSource): FollowedDefault<V> {
  const def = defaultOf(variants);
  const none: FollowedDefault<V> = { product, variants: [...variants], moved: [], changed: [], frozen: [], cleared: [] };
  if (!def) return none;
  const resolved = resolveVariantBlocks(product, def, lookup);
  const next = resolveDefaultContent(product, variants, lookup);
  const moved = CONTENT_BLOCKS.filter((block) => resolved.origins[block].kind !== "main" && !isBlockEmpty(resolved.content, block));
  // An own block with nothing in it would blank the default page (and the preview shows the product's text): inherit instead.
  const cleared = CONTENT_BLOCKS.filter((block) => !moved.includes(block) && ownsBlock(def.content, block) && isBlockEmpty(def.content ?? {}, block));
  if (!moved.length && !cleared.length) return none;
  const changed = moved.filter((block) => blockText(next, block) !== blockText(product, block));
  const nextProduct: ProductContentDTO = { ...product };
  for (const block of moved) Object.assign(nextProduct, Object.fromEntries(BLOCK_KEYS[block].map((key) => [key, next[key]])));
  const old = effectiveVariantContent(product, {});
  const frozen: FollowedDefault<V>["frozen"] = [];
  const out = variants.map((variant): V => {
    if (variant === def) {
      const content = { ...(variant.content ?? {}) }, sources = { ...(variant.sources ?? {}) };
      for (const block of [...moved, ...cleared]) { for (const key of BLOCK_KEYS[block]) delete content[key]; if (moved.includes(block)) delete sources[block]; }
      return { ...variant, content, sources };
    }
    const origins = resolveVariantBlocks(product, variant, lookup).origins;
    const lost = changed.filter((block) => origins[block].kind === "main");
    if (!lost.length) return variant;
    const content: VariantContent = { ...(variant.content ?? {}) };
    for (const block of lost) {
      Object.assign(content, Object.fromEntries(BLOCK_KEYS[block].map((key) => [key, structuredClone(old[key])])));
      frozen.push({ id: variant.id, block });
    }
    return { ...variant, content };
  });
  return { product: nextProduct, variants: out, moved, changed, frozen, cleared };
}
