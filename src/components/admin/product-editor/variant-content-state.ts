// Pure helpers for the variant switcher of the Overview / Specs / In the box tabs and for "Import from…".
// No React, no DOM: unit tested (tests/unit/variant-content-state.test.mjs).
//
// Per block a variant is one of: Main (no override key, no link: shows the product's block), Custom (an override key
// in `variant.content`), Linked (`variant.contentSources[block]` names another variant; `variant.linkedContent[block]`
// carries that source's text for display). Custom wins over a link. `content` and `contentSources` are always
// written as objects (possibly empty): omitting them on save means "keep what is stored", which could not clear a block.
import type { LinkedBlockInfo, ProductVariant, SpecGroup } from "../../../lib/cms/types.ts";
import { BLOCK_KEYS, CONTENT_BLOCKS, defaultOf, followDefaultVariant, ownsBlock, type ContentBlock, type SourceVariantContent, type VariantContent, type VariantContentSources } from "../../../lib/catalog/variant-content.ts";
import { cleanVariantContent, copyBlock, followDefaultTranslations, withCopiedBlock, withLinkedBlock, withMainBlock } from "../../../lib/cms/variant-content-edit.ts";
import { formFromPayload, type EditorForm, type InTheBoxItem, type RawPayload } from "./editor-state.ts";

export type { ContentBlock };
export type ShownContent = Required<VariantContent>;
export type BlockKind = "main" | "custom" | "linked";
export interface BlockState { kind: BlockKind; link?: LinkedBlockInfo; /** The linked source is gone: the main block is shown. */ missing?: boolean }
export const BLOCK_LABELS: Record<ContentBlock, string> = { specs: "Specs", overview: "Overview", box: "In the box" };

const flat = (groups: readonly SpecGroup[]) => groups.flatMap((group) => group.items.map((item) => ({ label: item.label, value: item.value })));
const cloneGroups = (groups: readonly SpecGroup[]): SpecGroup[] => groups.map((group) => ({ title: group.title, items: group.items.map((item) => ({ label: item.label, value: item.value })) }));

/** The main model's blocks of the form, in the variant content shape (In the box as plain labels). */
export function mainContent(form: Pick<EditorForm, "specGroups" | "overviewHtml" | "inTheBox">): ShownContent {
  return { specs: flat(form.specGroups), specGroups: cloneGroups(form.specGroups), overviewHtml: form.overviewHtml, inTheBox: form.inTheBox.map((item) => item.label) };
}

export function findVariant(form: Pick<EditorForm, "variants">, id: string | null): ProductVariant | null {
  return id ? form.variants.find((variant) => variant.id === id) ?? null : null;
}

/** The selection actually in effect: a removed or unknown variant falls back to the main model. */
export function activeTarget(form: Pick<EditorForm, "variants">, id: string | null): string | null {
  return findVariant(form, id) ? id : null;
}

export function blockState(variant: ProductVariant, block: ContentBlock): BlockState {
  if (ownsBlock(variant.content, block)) return { kind: "custom" };
  const sourceId = variant.contentSources?.[block];
  if (!sourceId) return { kind: "main" };
  const link = variant.linkedContent?.[block];
  if (!link || link.missing || !link.content) return { kind: "main", missing: true, ...(link ? { link } : {}) };
  return { kind: "linked", link };
}

/** What the variant shows for every block, as the storefront would (Custom > Linked > main). */
export function shownContent(form: Pick<EditorForm, "specGroups" | "overviewHtml" | "inTheBox" | "variants">, variantId: string | null): ShownContent {
  const main = mainContent(form);
  const variant = findVariant(form, variantId);
  if (!variant) return main;
  const out: ShownContent = { ...main };
  for (const block of CONTENT_BLOCKS) {
    const state = blockState(variant, block);
    const from = state.kind === "custom" ? variant.content : state.kind === "linked" ? state.link?.content : undefined;
    if (!from) continue;
    for (const key of BLOCK_KEYS[block]) if (from[key] !== undefined) Object.assign(out, { [key]: from[key] });
  }
  return out;
}

/** Specs of a content object as editable groups (a flat-only list becomes one "General" group, like the product's). */
export function groupsOf(content: VariantContent | ShownContent): SpecGroup[] {
  if (content.specGroups?.length) return cloneGroups(content.specGroups);
  const rows = (content.specs ?? []).map((item) => ({ label: item.label, value: item.value }));
  // i18n-ignore: a stored spec group title (data), not interface text.
  return rows.length ? [{ title: "General", items: rows }] : [];
}

/** The groups written back as a variant's Specs override (the flat list is rebuilt from them). */
export function specsOverride(groups: readonly SpecGroup[]): Pick<VariantContent, "specs" | "specGroups"> {
  return { specs: flat(groups), specGroups: cloneGroups(groups) };
}

const patchVariant = (form: EditorForm, id: string, change: (variant: ProductVariant) => ProductVariant): EditorForm =>
  ({ ...form, variants: form.variants.map((variant) => (variant.id === id ? change(variant) : variant)) });

const withBlocks = (variant: ProductVariant, next: { content: VariantContent; sources: VariantContentSources }, dropInfo: ContentBlock[] = []): ProductVariant => {
  const linkedContent = { ...(variant.linkedContent ?? {}) };
  for (const block of dropInfo) delete linkedContent[block];
  for (const block of CONTENT_BLOCKS) if (!next.sources[block]) delete linkedContent[block];
  return { ...variant, content: next.content, contentSources: next.sources, linkedContent };
};

/** Edits a Custom block of a variant (no-op unless the variant owns it). */
export function editVariantBlock(form: EditorForm, variantId: string, patch: VariantContent): EditorForm {
  return patchVariant(form, variantId, (variant) => ({ ...variant, content: { ...(variant.content ?? {}), ...patch } }));
}

/** Makes the block Custom: a deep copy of what the variant shows now, or an empty block. */
export function makeCustom(form: EditorForm, variantId: string, block: ContentBlock, start: "shown" | "blank" = "shown"): EditorForm {
  const variant = findVariant(form, variantId);
  if (!variant) return form;
  const from = start === "blank" ? {} : shownContent(form, variantId);
  return patchVariant(form, variantId, (current) => withBlocks(current, withCopiedBlock(current.content ?? {}, current.contentSources ?? {}, from, block), [block]));
}

/** Back to the main model for the block: no override, no link. */
export function resetToMain(form: EditorForm, variantId: string, block: ContentBlock): EditorForm {
  return patchVariant(form, variantId, (current) => withBlocks(current, withMainBlock(current.content ?? {}, current.contentSources ?? {}, block), [block]));
}

/** A block of the main model has text worth a confirmation before it is replaced. */
export function mainBlockHasContent(form: Pick<EditorForm, "specGroups" | "overviewHtml" | "inTheBox">, block: ContentBlock): boolean {
  if (block === "specs") return form.specGroups.some((group) => group.items.some((item) => item.label.trim() || item.value.trim()));
  if (block === "overview") return form.overviewHtml.trim().length > 0;
  return form.inTheBox.some((item) => item.label.trim());
}

export const blockHasContent = (content: VariantContent | ShownContent, block: ContentBlock): boolean => {
  if (block === "specs") return groupsOf(content).some((group) => group.items.some((item) => item.label.trim() || item.value.trim()));
  if (block === "overview") return (content.overviewHtml ?? "").trim().length > 0;
  return (content.inTheBox ?? []).some((item) => item.trim());
};

/** Where an import comes from: the blocks as that variant (or main model) shows them, plus what Link needs. */
export interface ImportSource {
  content: ShownContent;
  /** Main-model sources keep their in-the-box photos when copied into another main model. */
  inTheBoxItems?: InTheBoxItem[];
  /** Present for a variant: the id a link points at. A main model cannot be linked (a link names a variant). */
  variant?: { id: string; sku: string; title: string; productKey: string; productName: string };
}

/** The import source for `variantId` (null = main model) of a loaded product payload. */
export function importSourceFromPayload(payload: RawPayload, variantId: string | null, makeId?: (prefix: string) => string): ImportSource {
  return importSourceFromForm(formFromPayload(payload, makeId), String(payload.id ?? ""), String(payload.name ?? ""), variantId);
}

export function importSourceFromForm(form: EditorForm, productKey: string, productName: string, variantId: string | null): ImportSource {
  const variant = findVariant(form, variantId);
  const content = shownContent(form, variant ? variant.id : null);
  if (!variant) return { content, inTheBoxItems: form.inTheBox.map((item) => ({ ...item })) };
  return { content, variant: { id: variant.id, sku: variant.sku, title: variant.title, productKey, productName } };
}

export type ImportMode = "copy" | "link";

/** Blocks of the target that already hold text a copy or link would replace. */
export function importOverwrites(form: EditorForm, targetId: string | null, blocks: readonly ContentBlock[]): ContentBlock[] {
  const variant = findVariant(form, targetId);
  if (!variant) return blocks.filter((block) => mainBlockHasContent(form, block));
  return blocks.filter((block) => {
    const state = blockState(variant, block);
    return state.kind === "custom" || state.kind === "linked";
  });
}

/** Why Link is unavailable: the key under `products.importDialog.blocker` in the admin messages. */
export type LinkBlockerCode = "mainTarget" | "mainSource" | "self" | "unsaved";

/** Why Link is unavailable for this target and source, or null when it is allowed. */
export function linkBlockerCode(form: Pick<EditorForm, "variants">, targetId: string | null, source: ImportSource): LinkBlockerCode | null {
  if (!findVariant(form, targetId)) return "mainTarget";
  if (!source.variant) return "mainSource";
  if (source.variant.id === targetId) return "self";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(source.variant.id)) return "unsaved";
  return null;
}

// i18n-ignore: English text for logs and tests; the editor shows `products.importDialog.blocker.<code>` instead.
const LINK_BLOCKER_TEXT: Record<LinkBlockerCode, string> = {
  mainTarget: "The main model can only be copied into, not linked.",
  mainSource: "A link follows one variant; the main model of a product cannot be linked. Pick one of its variants or copy.",
  self: "A variant cannot follow itself.",
  unsaved: "This variant is not saved yet. Save the product first, then link to it.",
};

/** The English text of {@link linkBlockerCode}, or null when Link is allowed. */
export function linkBlocker(form: Pick<EditorForm, "variants">, targetId: string | null, source: ImportSource): string | null {
  const code = linkBlockerCode(form, targetId, source);
  return code ? LINK_BLOCKER_TEXT[code] : null;
}

/** Applies an import of `blocks` into the target. Copy makes the blocks Custom (a deep copy); Link makes them follow the source variant. */
export function applyImport(form: EditorForm, targetId: string | null, source: ImportSource, blocks: readonly ContentBlock[], mode: ImportMode): EditorForm {
  const target = findVariant(form, targetId);
  if (!target) {
    if (mode === "link") return form;
    let next = form;
    for (const block of blocks) {
      if (block === "specs") next = { ...next, specGroups: groupsOf(source.content) };
      else if (block === "overview") next = { ...next, overviewHtml: source.content.overviewHtml };
      else next = { ...next, inTheBox: source.inTheBoxItems ? source.inTheBoxItems.map((item) => ({ ...item })) : source.content.inTheBox.map((label) => ({ label })) };
    }
    return next;
  }
  if (mode === "link" && linkBlockerCode(form, targetId, source)) return form;
  const info = source.variant;
  return patchVariant(form, target.id, (current) => {
    let content = current.content ?? {}, sources = current.contentSources ?? {};
    const linkedContent: ProductVariant["linkedContent"] = { ...(current.linkedContent ?? {}) };
    for (const block of blocks) {
      if (mode === "copy" || !info) ({ content, sources } = withCopiedBlock(content, sources, source.content, block));
      else {
        ({ content, sources } = withLinkedBlock(content, sources, block, info.id));
        linkedContent[block] = { sourceId: info.id, sku: info.sku, title: info.title, productKey: info.productKey, productName: info.productName, content: copyBlock(source.content, block) };
      }
    }
    return withBlocks({ ...current, linkedContent }, { content, sources });
  });
}

/** Short block summary for the Variants table: which blocks the variant overrides or follows. */
export interface BlockBadge { block: ContentBlock; kind: "custom" | "linked"; missing?: boolean }
export function variantBlockBadges(variant: ProductVariant): BlockBadge[] {
  return CONTENT_BLOCKS.flatMap((block): BlockBadge[] => {
    if (ownsBlock(variant.content, block)) return [{ block, kind: "custom" }];
    const sourceId = variant.contentSources?.[block];
    if (!sourceId) return [];
    const link = variant.linkedContent?.[block];
    return [{ block, kind: "linked", ...(!link || link.missing ? { missing: true } : {}) }];
  });
}

/** Row and item counts for the tab labels, following the selected target. */
export function contentCounts(form: Pick<EditorForm, "specGroups" | "overviewHtml" | "inTheBox" | "variants">, targetId: string | null): { rows: number; box: number } {
  const shown = shownContent(form, targetId);
  return { rows: groupsOf(shown).reduce((total, group) => total + group.items.length, 0), box: shown.inTheBox.length };
}

export { cleanVariantContent };

/** Where a link source's text comes from in the editor: a variant of this form, else the echo another variant carries for it. */
function sourceLookup(form: Pick<EditorForm, "specGroups" | "overviewHtml" | "inTheBox" | "variants">) {
  const product = mainContent(form);
  return (sourceId: string): SourceVariantContent | undefined => {
    const local = form.variants.find((variant) => variant.id === sourceId);
    if (local) return { own: local.content ?? {}, product };
    const own: VariantContent = {};
    let found = false;
    for (const variant of form.variants) for (const block of CONTENT_BLOCKS) {
      const link = variant.linkedContent?.[block];
      if (link?.sourceId !== sourceId || link.missing || !link.content) continue;
      Object.assign(own, link.content);
      found = true;
    }
    return found ? { own, product } : undefined;
  };
}

/**
 * The default model owns the default content: when the default variant changed between `before` and `after`, the new
 * default's Specs / In the box / Overview become the main model's (a block it leaves empty keeps the old one), the
 * variants that showed the old text keep it as their own, and the new default inherits. `after` is returned as is when
 * the default did not change. Pure: the Variants tab runs it on every variants edit (star, delete, archive).
 */
export function followDefaultInForm(before: EditorForm, after: EditorForm): EditorForm {
  const was = defaultOf(before.variants)?.id, now = defaultOf(after.variants)?.id;
  if (!was || !now || was === now) return after;
  const product = mainContent(before);
  const lookup = sourceLookup({ ...before, variants: after.variants });
  const followed = followDefaultVariant(product, after.variants.map((variant) => ({ ...variant, sources: variant.contentSources })), lookup);
  if (!followed.moved.length && !followed.cleared.length) return after;
  const byId = new Map(followed.variants.map((variant) => [variant.id, variant]));
  const variants = after.variants.map((variant) => {
    const next = byId.get(variant.id);
    if (!next) return variant;
    return withBlocks(variant, { content: next.content ?? {}, sources: next.sources ?? variant.contentSources ?? {} }, variant.id === now ? [...followed.moved, ...followed.cleared] : []);
  });
  const out: EditorForm = { ...after, variants };
  if (followed.moved.includes("specs")) out.specGroups = groupsOf(followed.product);
  if (followed.moved.includes("overview")) out.overviewHtml = followed.product.overviewHtml ?? "";
  if (followed.moved.includes("box")) {
    // Keep a photo when the new text still lists an item of that name.
    const photos = new Map(before.inTheBox.filter((item) => item.image).map((item) => [item.label, item.image]));
    out.inTheBox = followed.product.inTheBox.map((label) => (photos.has(label) ? { label, image: photos.get(label) } : { label }));
  }
  // The ru/kk overlays follow the same move (the new default's translation replaces the product's; frozen variants keep the old one).
  out.translations = followDefaultTranslations(after.translations, before.translations, { moved: followed.moved, changed: followed.changed, frozen: followed.frozen, defaultId: now });
  return out;
}
