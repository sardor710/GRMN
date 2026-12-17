// The Overview / Specs / In the Box a version shows in the editor preview (M5, owner 2026-12-17). Pure: no React, no DOM.
// Per block: Custom (the version's own override) > Linked (another version's text) > the model's main block; a block with
// nothing in it falls back to the main one, so a tab is never blank. Built from the UNSAVED form state, in the editor's language.
import type { ProductVariant, SpecGroup } from "../../../lib/cms/types.ts";
import {
  BLOCK_KEYS, CONTENT_BLOCKS, localizeVariantOverride, resolveDefaultContent,
  type ProductContentDTO, type SourceVariantContent, type VariantContent,
} from "../../../lib/catalog/variant-content.ts";
import { PRODUCT_SPEC, localizeRecord } from "../../../i18n/translate-record.ts";
import type { Locale } from "../../../i18n/config.ts";

/** One In the box line of the preview (the catalog editor's shape: a label and an optional photo). */
export interface PreviewBoxItem { label: string; image?: string }
export interface PreviewContent { overviewHtml: string; specGroups: SpecGroup[]; inTheBox: PreviewBoxItem[] }
/** The slice of the preview product the content needs: the MODEL's main blocks, all versions and the translation overlays. */
export interface PreviewContentInput {
  overviewHtml?: string;
  specGroups?: SpecGroup[];
  inTheBox?: PreviewBoxItem[];
  variants: ProductVariant[];
  /** Editor overlays: `{ ru|kk: { overviewHtml, specGroups, inTheBox, variants: { <id>: { content } } } }`. Read defensively. */
  translations?: unknown;
}
/** The selected version: its id, the version itself, or none (the model's main blocks). */
export type PreviewVariantRef = ProductVariant | string | null | undefined;

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
const flat = (groups: readonly SpecGroup[]) => groups.flatMap((group) => group.items.map((item) => ({ label: item.label, value: item.value })));
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((line, index) => line === b[index]);

/** `product` as the resolver's main block, in `locale` (a missing translation keeps the English row). */
function mainBlocks(input: PreviewContentInput, locale: Locale): ProductContentDTO {
  const english: ProductContentDTO = {
    overviewHtml: input.overviewHtml ?? "",
    specGroups: input.specGroups ?? [],
    specs: flat(input.specGroups ?? []),
    inTheBox: (input.inTheBox ?? []).map((item) => item.label),
  };
  const overlay = locale === "en" ? undefined : record(record(input.translations)?.[locale]);
  if (!overlay) return english;
  const local = localizeRecord({ ...english, translations: { [locale]: overlay } }, locale, PRODUCT_SPEC);
  return { overviewHtml: local.overviewHtml, specGroups: local.specGroups, specs: local.specs, inTheBox: local.inTheBox };
}

/**
 * What the preview's Overview, Specs and In the Box tabs show for the selected version, in `locale`.
 * `variant` may be the id or the version itself; the live copy in `product.variants` is used (so unsaved edits show), and
 * an unknown or absent version gives the main blocks. Linked blocks read the source from `product.variants` first (live,
 * unsaved) and else from the admin read's `linkedContent` snapshot (a source in another model; English only).
 */
export function previewContentFor(product: PreviewContentInput, variant: PreviewVariantRef, locale: Locale = "en"): PreviewContent {
  const main = mainBlocks(product, locale);
  const id = typeof variant === "string" ? variant : variant?.id;
  const selected = id ? product.variants.find((candidate) => candidate.id === id) : undefined;
  const overlays = record(record(record(product.translations)?.[locale])?.variants);
  const ownOf = (v: ProductVariant): VariantContent =>
    localizeVariantOverride(v.content ?? {}, record(overlays?.[v.id])?.content, locale);

  // A source from another model is only known through the selected version's linkedContent snapshot.
  const snapshots = new Map<string, VariantContent>();
  for (const block of CONTENT_BLOCKS) {
    const sourceId = selected?.contentSources?.[block], info = selected?.linkedContent?.[block];
    if (!sourceId || !info?.content || product.variants.some((v) => v.id === sourceId)) continue;
    const own = snapshots.get(sourceId) ?? {};
    for (const key of BLOCK_KEYS[block]) if (info.content[key] !== undefined) Object.assign(own, { [key]: info.content[key] });
    snapshots.set(sourceId, own);
  }
  const lookup = (sourceId: string): SourceVariantContent | undefined => {
    const live = product.variants.find((v) => v.id === sourceId);
    if (live) return { own: ownOf(live), product: main };
    const snapshot = snapshots.get(sourceId);
    return snapshot ? { own: snapshot, product: main } : undefined;
  };

  // A list of one: resolveDefaultContent resolves Custom > Linked > main for it and refills blocks it leaves empty from main.
  const shown = resolveDefaultContent(main, selected ? [{ id: selected.id, content: ownOf(selected), sources: selected.contentSources }] : [], lookup);
  const groups = shown.specGroups.length ? shown.specGroups : shown.specs.length ? [{ title: "General", items: shown.specs }] : []; // i18n-ignore: a spec group title (data), like groupsOf
  const mainItems = (product.inTheBox ?? []).map((item, index) => ({ ...item, label: main.inTheBox[index] ?? item.label }));
  return {
    overviewHtml: shown.overviewHtml,
    specGroups: groups.map((group) => ({ title: group.title, items: group.items.map((item) => ({ label: item.label, value: item.value })) })),
    // The model's own box keeps its photos; a version's own box is plain lines.
    inTheBox: sameList(shown.inTheBox, main.inTheBox) ? mainItems : shown.inTheBox.map((label) => ({ label })),
  };
}

