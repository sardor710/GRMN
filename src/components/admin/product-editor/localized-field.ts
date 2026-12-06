// M4 T4.3: the product editor's EN | RU | KZ switch. One path-based helper reads and writes a text in any of the
// three languages: EN is the base field of the form, RU/KK live in `form.translations[locale]`, shaped like
// PRODUCT_SPEC (src/i18n/translate-record.js). Paths are overlay paths, e.g. ["name"], ["inTheBox", 2],
// ["specGroups", 0, "items", 3, "value"], ["variantTitles", <variant id>], ["variants", <id>, "content", "overviewHtml"].
// Pure (no React, no DOM): unit tested in tests/unit/localized-field.test.mjs.
import type { ProductOption, ProductVariant, SpecGroup } from "../../../lib/cms/types.ts";
import { getOverlayString, setOverlayValue, type OverlayLocale, type OverlayPath } from "../../../lib/cms/translation-edit.ts";
import type { InTheBoxItem } from "./editor-state.ts";

export type ContentLocale = "en" | OverlayLocale;
export const CONTENT_LOCALES: readonly ContentLocale[] = ["en", "ru", "kk"];
export const OVERLAY_LOCALES: readonly OverlayLocale[] = ["ru", "kk"];
/** ru/kk overlays as the editor GET returns them and the save sends them. */
export type ProductTranslations = Partial<Record<OverlayLocale, Record<string, unknown>>>;
export type { OverlayPath };

/** The parts of the editor form that hold translatable text. */
export interface LocalizedState {
  name: string;
  description: string;
  overviewHtml: string;
  seoTitle: string;
  seoDescription: string;
  priceSuffix: string;
  specGroups: SpecGroup[];
  inTheBox: InTheBoxItem[];
  variants: ProductVariant[];
  options: ProductOption[];
  translations: ProductTranslations;
}

export interface LocalizedValue {
  /** The text in this language ("" when not translated yet). */
  value: string;
  /** RU/KK: the English text, shown as the placeholder. EN: "". */
  fallback: string;
  /** RU/KK: English has text but this language has none. */
  missing: boolean;
}

/** The editor windows that have the language switch. */
export type TranslationWindow = "general" | "overview" | "specs" | "box" | "variants" | "seo";

type Node = Record<string | number, unknown>;
const isObject = (value: unknown): value is Node => value !== null && typeof value === "object";
const blank = (value: string) => value.trim() === "";

function readPath(root: unknown, path: OverlayPath): unknown {
  let node = root;
  for (const key of path) {
    if (!isObject(node)) return undefined;
    node = node[key];
  }
  return node;
}

/** Immutable write of any value at `path`; missing containers are created (arrays for numeric keys). */
function writePath(root: unknown, path: OverlayPath, value: unknown): unknown {
  if (!path.length) return value;
  const [head, ...rest] = path;
  const copy: Node = Array.isArray(root) ? ([...root] as unknown as Node) : isObject(root) ? { ...root } : typeof head === "number" ? ([] as unknown as Node) : {};
  if (Array.isArray(copy) && typeof head === "number") while (copy.length < head) copy.push(rest.length ? {} : "");
  copy[head] = writePath(copy[head], rest, value);
  return copy;
}

const findVariant = (state: LocalizedState, id: string | number) => state.variants.find((variant) => variant.id === id);

// ---- English (the base form) ----------------------------------------------------------------------------

function englishValue(state: LocalizedState, path: OverlayPath): string {
  const [head, key, ...rest] = path;
  let value: unknown;
  if (head === "inTheBox") value = state.inTheBox[Number(key)]?.label;
  else if (head === "variantTitles") value = findVariant(state, key)?.title;
  else if (head === "variants") value = readPath(findVariant(state, key)?.[rest[0] as "content"], rest.slice(1));
  else value = readPath(state, path);
  return typeof value === "string" ? value : "";
}

function setEnglish<S extends LocalizedState>(state: S, path: OverlayPath, value: string): S {
  const [head, key, ...rest] = path;
  if (head === "inTheBox") {
    const index = Number(key);
    return { ...state, inTheBox: state.inTheBox.map((item, i) => (i === index ? { ...item, label: value } : item)) };
  }
  if (head === "variantTitles") return { ...state, variants: state.variants.map((variant) => (variant.id === key ? { ...variant, title: value } : variant)) };
  if (head === "variants" && rest[0] === "content") {
    return { ...state, variants: state.variants.map((variant) => (variant.id === key ? { ...variant, content: writePath(variant.content ?? {}, rest.slice(1), value) as ProductVariant["content"] } : variant)) };
  }
  return writePath(state, path, value) as S;
}

// ---- RU / KK (the overlay) ------------------------------------------------------------------------------

/** Flat index of a grouped spec row: the server stores `specs` as the groups' rows in order. */
const flatSpecIndex = (groups: readonly SpecGroup[], group: number, row: number) =>
  groups.slice(0, group).reduce((total, item) => total + item.items.length, 0) + row;

const isLegacySpecPath = (path: OverlayPath) => path[0] === "specGroups" && path[2] === "items" && typeof path[1] === "number" && typeof path[3] === "number";

function overlayValue(state: LocalizedState, locale: OverlayLocale, path: OverlayPath): string {
  const value = getOverlayString(state.translations, locale, path);
  if (value || !isLegacySpecPath(path) || Array.isArray(state.translations[locale]?.specGroups)) return value;
  // An overlay written for the old flat `specs` list (the English was a flat list, or the document editor).
  return getOverlayString(state.translations, locale, ["specs", flatSpecIndex(state.specGroups, path[1] as number, path[3] as number), ...path.slice(4)]);
}

/**
 * Overlays that only have the flat `specs` list get a `specGroups` copy laid out like the English groups (by flat
 * index), so the editor and the save work on groups. An existing grouped overlay is left as it is.
 */
export function adoptLegacySpecOverlay(translations: ProductTranslations, specGroups: readonly SpecGroup[]): ProductTranslations {
  let out = translations;
  for (const locale of OVERLAY_LOCALES) {
    const overlay = translations[locale];
    if (!overlay || !Array.isArray(overlay.specs) || !specGroups.length) continue;
    // Review 2026-12-06: the editor saves grouped specs only, so the old flat list is dropped once it has been laid
    // out as groups (otherwise it would drift out of line with the English rows after a delete or move).
    if (Array.isArray(overlay.specGroups) || !overlay.specs.length) { const { specs: _stale, ...rest } = overlay; void _stale; out = { ...out, [locale]: rest }; continue; }
    const flat = overlay.specs as unknown[];
    const groups = specGroups.map((group, g) => ({
      items: group.items.map((_, i) => {
        const row = flat[flatSpecIndex(specGroups, g, i)];
        const item: Record<string, string> = {};
        for (const field of ["label", "value"]) if (isObject(row) && typeof row[field] === "string" && !blank(row[field] as string)) item[field] = row[field] as string;
        return item;
      }),
    }));
    const { specs: _flat, ...rest } = overlay; void _flat;
    out = { ...out, [locale]: { ...rest, specGroups: groups } };
  }
  return out;
}

/** Removes the leaf at `path` (an array slot becomes "" and trailing blanks are trimmed); containers stay. */
function clearPath(root: unknown, path: OverlayPath): unknown {
  if (!isObject(root) || !path.length) return root;
  const [head, ...rest] = path;
  if (!(head in root)) return root;
  if (rest.length) return writePath(root, [head], clearPath(root[head], rest));
  if (Array.isArray(root)) {
    const copy = [...root];
    copy[head as number] = "";
    while (copy.length && copy[copy.length - 1] === "") copy.pop();
    return copy;
  }
  const copy = { ...root };
  delete copy[head];
  return copy;
}

// ---- Public API ---------------------------------------------------------------------------------------

export function getLocalizedField(state: LocalizedState, locale: ContentLocale, path: OverlayPath): LocalizedValue {
  const english = englishValue(state, path);
  if (locale === "en") return { value: english, fallback: "", missing: false };
  const value = overlayValue(state, locale, path);
  return { value, fallback: english, missing: blank(value) && !blank(english) };
}

/**
 * EN writes the base field. RU/KK write only `translations[locale][...path]` — never English copies into other
 * slots (they stay blank, which the storefront reads as "use English"). A blank RU/KK value removes the key.
 */
export function setLocalizedField<S extends LocalizedState>(state: S, locale: ContentLocale, path: OverlayPath, value: string): S {
  if (locale === "en") return setEnglish(state, path, value);
  const translations = path[0] === "specGroups" ? adoptLegacySpecOverlay(state.translations, state.specGroups) : state.translations;
  if (blank(value)) return { ...state, translations: { ...translations, [locale]: clearPath(translations[locale] ?? {}, path) as Record<string, unknown> } };
  return { ...state, translations: setOverlayValue(translations, locale, path, value) };
}

function updateList(translations: ProductTranslations, path: OverlayPath, change: (list: unknown[]) => unknown[] | null): ProductTranslations {
  let out = translations;
  for (const locale of OVERLAY_LOCALES) {
    const overlay = translations[locale];
    const list = readPath(overlay, path);
    if (!Array.isArray(list)) continue;
    const next = change(list);
    if (next) out = { ...out, [locale]: writePath(overlay, path, next) as Record<string, unknown> };
  }
  return out;
}

/** An English row at `index` of the list at `path` was deleted: every locale's overlay drops the same row. */
export function removeOverlayRow(translations: ProductTranslations, path: OverlayPath, index: number): ProductTranslations {
  return updateList(translations, path, (list) => (index < list.length ? list.filter((_, i) => i !== index) : null));
}

const emptyRow = (row: unknown) => row === "" || row === undefined || (isObject(row) && !Array.isArray(row) && Object.keys(row).length === 0);

/** An English row moved from `from` to `to`: every locale's overlay moves the same row, so translations stay aligned. */
export function moveOverlayRow(translations: ProductTranslations, path: OverlayPath, from: number, to: number): ProductTranslations {
  if (from === to) return translations;
  return updateList(translations, path, (list) => {
    const filler = list.some((row) => typeof row === "string") ? "" : {};
    const copy = [...list];
    while (copy.length <= Math.max(from, to)) copy.push(filler);
    const [row] = copy.splice(from, 1);
    copy.splice(to, 0, row);
    while (copy.length && emptyRow(copy[copy.length - 1])) copy.pop();
    return copy;
  });
}

/** Drops the overlay of a whole list (its English was replaced wholesale, e.g. a "Replace all specs" paste). */
export function clearOverlayList(translations: ProductTranslations, keys: readonly string[]): ProductTranslations {
  let out = translations;
  for (const locale of OVERLAY_LOCALES) {
    const overlay = translations[locale];
    if (!overlay || !keys.some((key) => key in overlay)) continue;
    const copy = { ...overlay };
    for (const key of keys) delete copy[key];
    out = { ...out, [locale]: copy };
  }
  return out;
}

/**
 * The overlays as the save sends them: rows the save drops from English (blank spec rows, groups left empty, blank
 * in-the-box items — see cleanSpecGroups / buildCommand) are dropped from every locale too, so RU/KK stay aligned.
 */
export function savedTranslations(state: LocalizedState): ProductTranslations {
  let out = state.translations;
  const keptGroups: number[] = [];
  state.specGroups.forEach((group, g) => {
    const dropped = group.items.map((item, i) => (blank(item.label) && blank(item.value) ? i : -1)).filter((i) => i >= 0);
    if (dropped.length === group.items.length) return;
    keptGroups.push(g);
    for (const i of dropped.reverse()) out = removeOverlayRow(out, ["specGroups", g, "items"], i);
  });
  for (let g = state.specGroups.length - 1; g >= 0; g--) if (!keptGroups.includes(g)) out = removeOverlayRow(out, ["specGroups"], g);
  for (let i = state.inTheBox.length - 1; i >= 0; i--) if (blank(state.inTheBox[i].label)) out = removeOverlayRow(out, ["inTheBox"], i);
  return withFlatSpecs(out, state.specGroups);
}

/**
 * Review 2026-12-06 (advisor round-trip on production data): the storefront still reads the flat localized `specs`
 * (SEO text, variant selection, the specs table of products without groups), and the save rebuilds English `specs`
 * as the groups' rows in order. So every RU/KK overlay gets its flat `specs` rebuilt from its `specGroups`, row for
 * row with the English flat list (blank English rows dropped, as the save drops them).
 */
function withFlatSpecs(translations: ProductTranslations, specGroups: readonly SpecGroup[]): ProductTranslations {
  const kept = specGroups.map((group) => group.items.map((item, i) => (blank(item.label) && blank(item.value) ? -1 : i)).filter((i) => i >= 0)).filter((rows) => rows.length);
  let out = translations;
  for (const locale of OVERLAY_LOCALES) {
    const overlay = out[locale];
    if (!overlay) continue;
    const groups = Array.isArray(overlay.specGroups) ? (overlay.specGroups as unknown[]) : null;
    const flat: Record<string, string>[] = [];
    if (groups) kept.forEach((rows, g) => rows.forEach((_, position) => {
      const item = isObject(groups[g]) && Array.isArray((groups[g] as Record<string, unknown>).items) ? ((groups[g] as Record<string, unknown>).items as unknown[])[position] : undefined;
      const row: Record<string, string> = {};
      for (const field of ["label", "value"]) if (isObject(item) && typeof item[field] === "string" && !blank(item[field] as string)) row[field] = item[field] as string;
      flat.push(row);
    }));
    const { specs: _old, ...rest } = overlay; void _old;
    out = { ...out, [locale]: flat.some((row) => Object.keys(row).length) ? { ...rest, specs: flat } : rest };
  }
  return out;
}

/** The record POST /api/admin/translate (kind "product") expects: the document editor's shape plus overlays so far. */
export function toTranslatableRecord(state: LocalizedState): Record<string, unknown> {
  return {
    name: state.name,
    description: state.description,
    overviewHtml: state.overviewHtml,
    seoTitle: state.seoTitle,
    seoDescription: state.seoDescription,
    priceSuffix: state.priceSuffix,
    inTheBox: state.inTheBox.map((item) => item.label),
    specGroups: state.specGroups,
    variants: state.variants.map((variant) => ({ id: variant.id, title: variant.title, ...(variant.content ? { content: variant.content } : {}) })),
    options: state.options,
    translations: state.translations,
  };
}

const ERROR_TABS: Record<string, TranslationWindow> = {
  // i18n-ignore: field name → editor tab code, not interface text
  name: "general", description: "general", priceSuffix: "general",
  overviewHtml: "overview", specGroups: "specs", specs: "specs", features: "specs", inTheBox: "box",
  variants: "variants", variantTitles: "variants", optionNames: "variants", valueLabels: "variants",
  seoTitle: "seo", seoDescription: "seo",
};

/** "…translations.kk.name is longer than 300 characters" → the language and the editor tab that holds the field. */
export function translationErrorTarget(message: string): { locale: OverlayLocale; tab: TranslationWindow } | null {
  const match = /translations\.(ru|kk)\.(\w+)/.exec(message);
  if (!match) return null;
  return { locale: match[1] as OverlayLocale, tab: ERROR_TABS[match[2]] ?? "general" };
}

function specPaths(prefix: OverlayPath, specGroups: readonly SpecGroup[] | undefined, specs: readonly { label: string; value: string }[] | undefined): OverlayPath[] {
  if (specGroups?.length) {
    return specGroups.flatMap((group, g) => [[...prefix, "specGroups", g, "title"], ...group.items.flatMap((_, i) => [[...prefix, "specGroups", g, "items", i, "label"], [...prefix, "specGroups", g, "items", i, "value"]])]);
  }
  return (specs ?? []).flatMap((_, i) => [[...prefix, "specs", i, "label"], [...prefix, "specs", i, "value"]]);
}

/** Every overlay path a window shows (for the "missing" dot on the language switch). */
export function windowPaths(state: LocalizedState, window: TranslationWindow): OverlayPath[] {
  switch (window) {
    case "general": return [["name"], ["description"]];
    case "overview": return [["overviewHtml"]];
    case "seo": return [["seoTitle"], ["seoDescription"]];
    case "box": return state.inTheBox.map((_, i) => ["inTheBox", i]);
    case "specs": return specPaths([], state.specGroups, undefined);
    case "variants": return state.variants.flatMap((variant) => {
      const content = variant.content, prefix = ["variants", variant.id, "content"];
      return [
        ["variantTitles", variant.id],
        ...(content ? specPaths(prefix, content.specGroups, content.specs) : []),
        ...(typeof content?.overviewHtml === "string" ? [[...prefix, "overviewHtml"]] : []),
        ...(content?.inTheBox ?? []).map((_, i) => [...prefix, "inTheBox", i]),
      ];
    });
  }
}

/** Whether `locale` has untranslated text in a window (EN never does). */
export function windowMissing(state: LocalizedState, locale: ContentLocale, window: TranslationWindow): boolean {
  if (locale === "en") return false;
  return windowPaths(state, window).some((path) => getLocalizedField(state, locale, path).missing);
}

/** The ru/kk objects of a GET payload's `translations` (anything else is ignored). */
export function translationsFromPayload(value: unknown): ProductTranslations {
  if (!isObject(value) || Array.isArray(value)) return {};
  const out: ProductTranslations = {};
  for (const locale of OVERLAY_LOCALES) {
    const overlay = value[locale];
    if (isObject(overlay) && !Array.isArray(overlay)) out[locale] = overlay as Record<string, unknown>;
  }
  return out;
}

/** The row index a one-row deletion removed (`next` is `previous` minus one row), or -1. */
export function removedIndex(previous: readonly unknown[], next: readonly unknown[]): number {
  if (next.length !== previous.length - 1) return -1;
  const index = previous.findIndex((row, i) => i >= next.length || JSON.stringify(row) !== JSON.stringify(next[i]));
  return index < 0 ? previous.length - 1 : index;
}

/**
 * A variant's own content changed in EN (VariantContentEditor emits whole lists): a deleted in-the-box item, spec
 * row or spec group is deleted from every locale's overlay of that variant too.
 */
export function alignVariantContentOverlay(translations: ProductTranslations, variantId: string, previous: VariantContentLike | undefined, next: VariantContentLike | undefined): ProductTranslations {
  if (!previous || !next) return translations;
  const prefix = ["variants", variantId, "content"];
  let out = translations;
  for (const key of ["inTheBox", "specs", "specGroups"] as const) {
    const before = previous[key], after = next[key];
    if (!Array.isArray(before) || !Array.isArray(after)) continue;
    const index = removedIndex(before, after);
    if (index >= 0) { out = removeOverlayRow(out, [...prefix, key], index); continue; }
    if (key !== "specGroups" || before.length !== after.length) continue;
    (before as SpecGroup[]).forEach((group, g) => {
      const row = removedIndex(group.items, (after as SpecGroup[])[g].items);
      if (row >= 0) out = removeOverlayRow(out, [...prefix, "specGroups", g, "items"], row);
    });
  }
  return out;
}
type VariantContentLike = NonNullable<ProductVariant["content"]>;
