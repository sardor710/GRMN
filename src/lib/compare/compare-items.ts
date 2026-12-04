// Task C-a (plan 2026-11-21 §3): Garmin-style product comparison, pure helpers shared by the compare page
// (server) and the compare tool (client). The URL is the source of truth: `item=<productId>~<variantSku>`
// repeated, at most five, `~<sku>` optional; old `selected=<id>` links keep working.
import type { ProductSpecItem } from "../cms/types";

export const COMPARE_MAX_ITEMS = 5;
export const COMPARE_ITEM_PARAM = "item";
/** The old compare link parameter (`/compare?selected=<id>&selected=<id>`), read but never written. */
export const COMPARE_LEGACY_PARAM = "selected";
/**
 * Separates the product id from the variant SKU inside one `item` value. The value is split at the FIRST `~`, so
 * product ids must not contain `~` (catalogue public keys never do); a SKU may.
 */
export const COMPARE_SKU_SEPARATOR = "~";
/** Longest product id or SKU accepted from a URL; longer values are dropped. */
export const COMPARE_VALUE_MAX_LENGTH = 200;

/** One compare column as requested: a product and, optionally, the variant (size) to show. */
export interface CompareItemRef { productId: string; sku?: string }

/** A query string (with or without `?`), URLSearchParams, or a Next.js page `searchParams` record. */
export type CompareQuery = string | URLSearchParams | Readonly<Record<string, string | readonly string[] | undefined>>;

const clean = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= COMPARE_VALUE_MAX_LENGTH ? text : null;
};

/** A valid ref (trimmed), or null when the product id or SKU is empty, over-long or not a string. */
function toRef(productId: unknown, sku: unknown): CompareItemRef | null {
  const id = clean(productId);
  if (!id) return null;
  if (sku === undefined || sku === null || (typeof sku === "string" && !sku.trim())) return { productId: id };
  const variant = clean(sku);
  return variant ? { productId: id, sku: variant } : null;
}

/** Drops invalid refs and exact duplicates (same product and SKU) and keeps the first five. */
function normalizeRefs(refs: Iterable<CompareItemRef | null>): CompareItemRef[] {
  const seen = new Set<string>(), out: CompareItemRef[] = [];
  for (const ref of refs) {
    if (!ref) continue;
    // SKUs match case-insensitively (as on the product page), so `a~F8` and `a~f8` are one column.
    const key = `${ref.productId}\u0000${(ref.sku ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
    if (out.length === COMPARE_MAX_ITEMS) break;
  }
  return out;
}

function toSearchParams(query: unknown): URLSearchParams {
  if (query instanceof URLSearchParams) return query;
  if (typeof query === "string") {
    try { return new URLSearchParams(query.startsWith("?") ? query.slice(1) : query); } catch { return new URLSearchParams(); }
  }
  const params = new URLSearchParams();
  if (query === null || typeof query !== "object") return params;
  const record = query as Record<string, unknown>;
  // `item` values come before the old `selected` ones.
  for (const name of [COMPARE_ITEM_PARAM, COMPARE_LEGACY_PARAM]) {
    const raw = record[name];
    for (const value of Array.isArray(raw) ? raw : [raw]) if (typeof value === "string") params.append(name, value);
  }
  return params;
}

/**
 * The compare columns a URL asks for: repeated `item=<productId>~<sku>` (the SKU part optional), then the old
 * repeated `selected=<productId>`. Values are trimmed; empty or over-long ones are dropped, exact duplicates are
 * removed (the same product with another SKU is a separate column), and at most five are kept. Never throws.
 */
export function parseCompareItems(query: CompareQuery | null | undefined): CompareItemRef[] {
  const params = toSearchParams(query);
  const refs: (CompareItemRef | null)[] = [];
  for (const value of params.getAll(COMPARE_ITEM_PARAM)) {
    const at = value.indexOf(COMPARE_SKU_SEPARATOR);
    refs.push(at < 0 ? toRef(value, undefined) : toRef(value.slice(0, at), value.slice(at + 1)));
  }
  for (const value of params.getAll(COMPARE_LEGACY_PARAM)) refs.push(toRef(value, undefined));
  return normalizeRefs(refs);
}

/** `item=<productId>~<sku>` parameters for the given columns (cleaned like `parseCompareItems`); round-trips with it. */
export function serializeCompareItems(items: readonly CompareItemRef[]): URLSearchParams {
  const params = new URLSearchParams();
  for (const ref of normalizeRefs(items.map((item) => toRef(item?.productId, item?.sku)))) {
    params.append(COMPARE_ITEM_PARAM, ref.sku ? `${ref.productId}${COMPARE_SKU_SEPARATOR}${ref.sku}` : ref.productId);
  }
  return params;
}

/** The same parameters as a query string (no leading `?`) that keeps `~` readable instead of `%7E`. */
export function compareQueryString(items: readonly CompareItemRef[]): string {
  return serializeCompareItems(items).toString().replace(/%7E/gi, COMPARE_SKU_SEPARATOR);
}

/** The compare page path, without the locale prefix (localise it with `@/i18n/navigation` or `localizeHref`). */
export const COMPARE_PATH = "/compare";
/** "Show only differences" in the URL: `diff=1`. */
export const COMPARE_DIFF_PARAM = "diff";
/** The compare page's product search (the "+" tile): `q=<text>`. */
export const COMPARE_SEARCH_PARAM = "q";

export interface CompareHrefOptions {
  /** Adds `diff=1`. */
  onlyDifferences?: boolean;
  /** Adds `q=<text>` (trimmed; blank is left out). */
  search?: string;
}

/** The query (no leading `?`) for these columns plus the page's own options; "" when there is nothing to say. */
export function compareSearch(items: readonly CompareItemRef[], options: CompareHrefOptions = {}): string {
  const parts = [compareQueryString(items)];
  if (options.onlyDifferences) parts.push(`${COMPARE_DIFF_PARAM}=1`);
  const search = options.search?.trim();
  if (search) parts.push(new URLSearchParams({ [COMPARE_SEARCH_PARAM]: search }).toString());
  return parts.filter(Boolean).join("&");
}

/**
 * The compare page link for these columns, e.g. `/compare?item=fenix-8~F8-47&item=venu-4` (no locale prefix).
 * For the catalogue compare bar and the product page's "Add to comparison" (task C-c).
 */
export function compareHref(items: readonly CompareItemRef[], options: CompareHrefOptions = {}): string {
  const search = compareSearch(items, options);
  return search ? `${COMPARE_PATH}?${search}` : COMPARE_PATH;
}

/**
 * The key two spec labels (or group titles) are matched by: case-insensitive, whitespace collapsed, ™ ® ©
 * removed and trailing colons dropped ("Garmin Pay™:" and "GARMIN PAY" match).
 */
export function normalizeSpecLabel(label: string): string {
  return String(label ?? "")
    .replace(/[™®©]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[:：]+$/, "")
    .trim()
    .toLowerCase();
}

/**
 * A spec label as the compare table reads it. `key` is the same row's English label (RU/KZ only): translations
 * overlay the English specs row by row, and a row without a translation falls back to its English label, so
 * matching on the English label keeps "Водозащита" and an untranslated "Water rating" in one row.
 */
export interface CompareSpecItem extends ProductSpecItem { key?: string }
export interface CompareSpecGroup { title: string; key?: string; items: readonly CompareSpecItem[] }
/** One column's spec content: grouped specs, or flat `specs` when the product has no groups. */
export interface CompareColumnContent { specs?: readonly CompareSpecItem[]; specGroups?: readonly CompareSpecGroup[] }
/** One spec row: the first-seen label, and each column's value (`null` when that column lacks the spec). */
export interface CompareRow { key: string; label: string; values: (string | null)[] }
/** One collapsible spec group (first-seen title) and its rows. */
export interface CompareGroup { key: string; title: string; rows: CompareRow[] }

/**
 * The comparison table: the union of groups in first-seen order across columns (matched by normalised title),
 * and inside each group the union of rows in first-seen order (matched by normalised label). A column without a
 * spec, or with a blank value, gets `null`. A column with only flat `specs` contributes them under a group titled
 * `fallbackTitle` (the page passes its translated "Specs"). A label repeated inside one group is a separate row,
 * matched across columns by occurrence (the second "Weight" lines up with the other column's second "Weight").
 * Rows blank in every column, and groups left empty, are dropped.
 */
/** True when `label` is a real translation of its English `key` (not the English fallback, not an English page). */
const isTranslated = (label: string, key: string | undefined) => key !== undefined && normalizeSpecLabel(label) !== normalizeSpecLabel(key);

/**
 * `local` (a RU/KZ column's specs) with each group title and label tagged with the English text at the same
 * position in `english` (the same product and variant read in English). A block whose shape differs (other
 * group or row count) is left untagged and matches by its own text, as before.
 */
export function withEnglishKeys<T extends CompareColumnContent>(local: T, english: CompareColumnContent | null | undefined): T {
  if (!english) return local;
  const tagItems = (items: readonly CompareSpecItem[], en: readonly CompareSpecItem[] | undefined) =>
    en && en.length === items.length ? items.map((item, i) => ({ ...item, key: en[i]!.label })) : items;
  const specs = local.specs ? tagItems(local.specs, english.specs) : local.specs;
  const enGroups = english.specGroups;
  const specGroups = local.specGroups && enGroups && enGroups.length === local.specGroups.length
    ? local.specGroups.map((group, i) => ({ ...group, key: enGroups[i]!.title, items: tagItems(group.items, enGroups[i]!.items) }))
    : local.specGroups;
  return { ...local, ...(specs ? { specs } : {}), ...(specGroups ? { specGroups } : {}) };
}

export function buildCompareRows(columns: readonly CompareColumnContent[], fallbackTitle: string): CompareGroup[] {
  const groups: CompareGroup[] = [];
  const groupByKey = new Map<string, CompareGroup>();
  const rowByKey = new Map<string, CompareRow>();
  // Groups and rows whose shown text is already a translation (never replaced by a later column's).
  const translatedTitles = new Set<CompareGroup>();
  const translatedRows = new Set<CompareRow>();
  const width = columns.length;
  columns.forEach((column, index) => {
    const grouped = column?.specGroups?.length ? column.specGroups : null;
    const source: readonly CompareSpecGroup[] = grouped ?? (column?.specs?.length ? [{ title: fallbackTitle, items: [...column.specs] }] : []);
    // How often this column has used each row key so far: a repeated label is its own row (`weight#2`).
    const occurrences = new Map<string, number>();
    for (const group of source) {
      const groupKey = normalizeSpecLabel(group.key ?? group.title);
      let target = groupByKey.get(groupKey);
      if (!target) {
        target = { key: groupKey, title: group.title, rows: [] };
        groupByKey.set(groupKey, target);
        groups.push(target);
      } else if (isTranslated(group.title, group.key) && !translatedTitles.has(target)) {
        // The first column showed the English fallback; a later column has the translation: show that.
        target.title = group.title;
      }
      if (isTranslated(group.title, group.key)) translatedTitles.add(target);
      for (const item of group.items ?? []) {
        const baseKey = `${groupKey}::${normalizeSpecLabel(item.key ?? item.label)}`;
        const occurrence = (occurrences.get(baseKey) ?? 0) + 1;
        occurrences.set(baseKey, occurrence);
        const rowKey = occurrence === 1 ? baseKey : `${baseKey}#${occurrence}`;
        let row = rowByKey.get(rowKey);
        if (!row) {
          row = { key: rowKey, label: item.label, values: Array.from({ length: width }, () => null) };
          rowByKey.set(rowKey, row);
          target.rows.push(row);
        } else if (isTranslated(item.label, item.key) && !translatedRows.has(row)) {
          row.label = item.label;
        }
        if (isTranslated(item.label, item.key)) translatedRows.add(row);
        row.values[index] = typeof item.value === "string" && item.value.trim() ? item.value : null;
      }
    }
  });
  // A row blank in every column (and a group left without rows) shows nothing but dashes: drop it.
  return groups
    .map((group) => ({ ...group, rows: group.rows.filter((row) => row.values.some((value) => value !== null)) }))
    .filter((group) => group.rows.length > 0);
}

const sameText = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * Garmin's "Show only differences": a row is kept unless every column has a value and all values are equal
 * after trimming and collapsing whitespace. A row where some column is blank counts as different.
 */
export function isDifferentRow(row: Pick<CompareRow, "values">): boolean {
  const values = row.values;
  if (values.some((value) => value === null || !sameText(value))) return true;
  const first = sameText(values[0] ?? "");
  return values.some((value) => sameText(value ?? "") !== first);
}

/** Longest "+" tile search text read from the URL. */
export const COMPARE_SEARCH_MAX_LENGTH = 100;

/** The "+" tile search text of a URL: trimmed and cut to COMPARE_SEARCH_MAX_LENGTH; "" when absent. */
export function readCompareSearch(query: CompareQuery | null | undefined): string {
  let raw: unknown;
  if (query instanceof URLSearchParams) raw = query.get(COMPARE_SEARCH_PARAM);
  else if (typeof query === "string") raw = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query).get(COMPARE_SEARCH_PARAM);
  else if (query && typeof query === "object") raw = query[COMPARE_SEARCH_PARAM];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value.trim().slice(0, COMPARE_SEARCH_MAX_LENGTH) : "";
}

/**
 * What the server renders for a URL, as one comparable string: the parsed columns and the search text ("Show only
 * differences" is client-side state and left out). The page passes it with its props; the tool compares it with
 * the live address to notice a stale render.
 */
export function renderedQuery(query: CompareQuery | null | undefined): string {
  return compareSearch(parseCompareItems(query), { search: readCompareSearch(query) });
}

/** Catalogue compare mode in the URL, like garmin.com: `compare=1` (task C-c). */
export const CATALOGUE_COMPARE_PARAM = "compare";
/** The catalogue compare bar's product search: `compareSearch=<text>` (kept apart from the catalogue's own `search`). */
export const CATALOGUE_COMPARE_SEARCH_PARAM = "compareSearch";

/** The compare bar search text of a catalogue URL: trimmed and cut to COMPARE_SEARCH_MAX_LENGTH; "" when absent. */
export function readCatalogueCompareSearch(query: Readonly<Record<string, string | readonly string[] | undefined>> | null | undefined): string {
  const raw = query?.[CATALOGUE_COMPARE_SEARCH_PARAM];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value.trim().slice(0, COMPARE_SEARCH_MAX_LENGTH) : "";
}
