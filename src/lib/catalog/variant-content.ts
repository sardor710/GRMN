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
