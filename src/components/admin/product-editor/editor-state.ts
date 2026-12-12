// Pure editor-state helpers for the PostgreSQL product editor (plan M3.2). No React, no DOM, so they are
// unit tested directly (tests/unit/product-editor-state.test.mjs).
//
// Contract with the admin catalog API: GET /api/admin/catalog/products/:key returns the full payload; the
// save sends back exactly what GET returned (`base`) with the edited fields laid over it. Fields the editor
// does not touch (compatibility, upsell relations, features, read-only echoes) round-trip unchanged.
import type { CMSProduct, ProductImage, ProductOption, ProductSource, ProductStatus, ProductVariant, SpecGroup } from "../../../lib/cms/types.ts";
import { matchBreadcrumbCategories } from "../../../lib/admin/category-breadcrumb.ts";
import type { TaxonomyNode } from "../../../contracts/admin-catalog.ts";
import { normalizeCategories, type CategoryRef } from "../../../lib/admin/taxonomy-tree.ts";
import { SEARCH_WORD_LOCALES, joinSearchWords, searchWordsFromStored, splitSearchWords, type SearchWordLocale, type SearchWords } from "../../../lib/catalog/search-words.ts";
import { cleanVariantContent } from "../../../lib/cms/variant-content-edit.ts";
import { compatibilityCommand, compatibilityFromPayload, emptyCompatibility, type CompatibilityForm } from "./compatibility-state.ts";
import { adoptLegacySpecOverlay, removeOverlayRow, savedTranslations, translationsFromPayload, type ProductTranslations } from "./localized-field.ts";

export type RawPayload = Record<string, unknown>;
export interface InTheBoxItem { label: string; image?: string }
type Level = CMSProduct["level"];
type CaseSize = CMSProduct["caseSize"];

export interface EditorForm {
  name: string;
  /** Owner 2026-11-23: public URL key /p/{productCode}; blank on a new product = assigned on save. */
  productCode: string;
  sku: string;
  /** Simple products only; null = not entered yet. */
  price: number | null;
  originalPrice: number | null;
  priceSuffix: string;
  /** Simple products only: on-hand quantity at the main location. */
  stock: number;
  description: string;
  badge: string;
  family: string;
  activities: string[];
  level: Level;
  caseSize: CaseSize;
  status: ProductStatus;
  isFeatured: boolean;
  image: string;
  images: ProductImage[];
  defaultImageId: string;
  options: ProductOption[];
  variants: ProductVariant[];
  overviewHtml: string;
  specGroups: SpecGroup[];
  inTheBox: InTheBoxItem[];
  categories: CategoryRef[];
  related: string[];
  /** Accessory ↔ device links (compatibility-state.ts); an untouched side is sent back as GET returned it. */
  compatibility: CompatibilityForm;
  source?: ProductSource;
  seoTitle: string;
  seoDescription: string;
  focusKeywords: string[];
  canonicalUrl: string;
  noIndex: boolean;
  ogImage: string;
  /** Smart search M2: search words per language as typed (comma or new-line separated); cleaned into lists on save. */
  searchWords: Record<SearchWordLocale, string>;
  /** M4: ru/kk overlays (PRODUCT_SPEC shape) edited through the EN | RU | KZ switch; sent back on save. */
  translations: ProductTranslations;
}

const str = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const arr = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
const LEVELS: Level[] = ["Entry", "Advanced", "Premium", "Youth"];
const SIZES: CaseSize[] = ["Small", "Medium", "Large"];
const STATUSES: ProductStatus[] = ["published", "draft", "archived"];

/** A brand-new product: nothing preset (no fake specs, no in-the-box items, no categories, no activities). */
export function blankForm(): EditorForm {
  return {
    name: "", sku: "", price: null, originalPrice: null, priceSuffix: "", stock: 0, description: "", badge: "NONE", family: "",
    activities: [], level: "Premium", caseSize: "Medium", status: "draft", isFeatured: false, image: "", images: [], defaultImageId: "",
    options: [], variants: [], overviewHtml: "", specGroups: [], inTheBox: [], categories: [], related: [], compatibility: emptyCompatibility(),
    productCode: "", seoTitle: "", seoDescription: "", focusKeywords: [], canonicalUrl: "", noIndex: false, ogImage: "",
    searchWords: { en: "", ru: "", kk: "" },
    translations: {},
  };
}

/** Old string items and {label, image?} objects both load; blanks are dropped. */
export function normalizeInTheBox(value: unknown): InTheBoxItem[] {
  return arr<unknown>(value).flatMap((item): InTheBoxItem[] => {
    if (typeof item === "string") return item.trim() ? [{ label: item.trim() }] : [];
    if (item && typeof item === "object" && typeof (item as InTheBoxItem).label === "string") {
      const { label, image } = item as InTheBoxItem;
      if (!label.trim()) return [];
      return [image ? { label: label.trim(), image } : { label: label.trim() }];
    }
    return [];
  });
}

/** Overlay rows of in-the-box items that normalizeInTheBox drops (blank labels) are dropped too, keeping RU/KZ aligned. */
function alignInTheBoxOverlay(translations: ProductTranslations, raw: unknown): ProductTranslations {
  const rows = arr<unknown>(raw);
  let out = translations;
  for (let index = rows.length - 1; index >= 0; index--) if (!normalizeInTheBox([rows[index]]).length) out = removeOverlayRow(out, ["inTheBox"], index);
  return out;
}

/** Grouped specs; a legacy flat list becomes one "General" group so it is editable the same way. */
export function specGroupsFrom(payload: RawPayload): SpecGroup[] {
  const groups = arr<SpecGroup>(payload.specGroups).filter(group => group && typeof group === "object" && Array.isArray(group.items));
  if (groups.length) return groups.map(group => ({ title: str(group.title), items: group.items.map(item => ({ label: str(item.label), value: str(item.value) })) }));
  const flat = arr<{ label?: unknown; value?: unknown }>(payload.specs).map(item => ({ label: str(item?.label), value: str(item?.value) })).filter(item => item.label || item.value);
  // i18n-ignore: stored spec-group title (product data in the EN base), not interface text
  return flat.length ? [{ title: "General", items: flat }] : [];
}

export const defaultImageSrc = (images: ProductImage[], defaultImageId: string): string =>
  (images.find(image => image.id === defaultImageId) ?? images[0])?.src ?? "";

/** GET payload → editable form. */
export function formFromPayload(payload: RawPayload, makeId: (prefix: string) => string = prefix => `${prefix}-legacy`): EditorForm {
  const blank = blankForm();
  const legacyImage = str(payload.image);
  let images = arr<ProductImage>(payload.images);
  if (!images.length && legacyImage) images = [{ id: makeId("img"), src: legacyImage, alt: str(payload.name), source: "url" }];
  const defaultImageId = images.some(image => image.id === payload.defaultImageId) ? str(payload.defaultImageId) : images[0]?.id ?? "";
  const relations = (payload.relations && typeof payload.relations === "object" ? payload.relations : {}) as { related?: unknown };
  const specGroups = specGroupsFrom(payload);
  return {
    ...blank,
    name: str(payload.name),
    productCode: str(payload.productCode),
    sku: str(payload.sku),
    price: num(payload.price),
    originalPrice: num(payload.originalPrice),
    priceSuffix: str(payload.priceSuffix),
    stock: num(payload.stock) ?? 0,
    description: str(payload.description),
    badge: str(payload.badge, "NONE") || "NONE",
    family: str(payload.family),
    activities: arr<string>(payload.activities).filter(item => typeof item === "string"),
    level: LEVELS.find(level => level === payload.level) ?? blank.level,
    caseSize: SIZES.find(size => size === payload.caseSize) ?? blank.caseSize,
    status: STATUSES.find(status => status === payload.status) ?? "draft",
    isFeatured: payload.isFeatured === true,
    image: legacyImage || defaultImageSrc(images, defaultImageId),
    images,
    defaultImageId,
    options: arr<ProductOption>(payload.options),
    variants: arr<ProductVariant>(payload.variants),
    overviewHtml: str(payload.overviewHtml),
    specGroups,
    inTheBox: normalizeInTheBox(payload.inTheBox),
    categories: normalizeCategories(arr<CategoryRef>(payload.categories).filter(item => item && typeof item.key === "string")),
    related: arr<string>(relations.related).filter(item => typeof item === "string"),
    compatibility: compatibilityFromPayload(payload),
    ...(payload.source && typeof payload.source === "object" ? { source: payload.source as ProductSource } : {}),
    seoTitle: str(payload.seoTitle),
    seoDescription: str(payload.seoDescription),
    focusKeywords: arr<string>(payload.focusKeywords),
    canonicalUrl: str(payload.canonicalUrl),
    noIndex: payload.noIndex === true,
    ogImage: str(payload.ogImage),
    searchWords: searchWordsText(searchWordsFromStored(payload.searchWords ?? {})),
    // A flat legacy `specs` overlay is laid out as the groups the editor shows, so a save keeps every row.
    translations: alignInTheBoxOverlay(adoptLegacySpecOverlay(translationsFromPayload(payload.translations), specGroups), payload.inTheBox),
  };
}

/** Stored lists → the editor's text per language. */
export function searchWordsText(words: SearchWords): Record<SearchWordLocale, string> {
  return { en: joinSearchWords(words.en), ru: joinSearchWords(words.ru), kk: joinSearchWords(words.kk) };
}

/** AI words into the form: only empty languages by default; `replaceAll` (Shift+Generate) replaces every language it got words for. */
export function applyGeneratedSearchWords(current: Record<SearchWordLocale, string>, generated: Partial<Record<SearchWordLocale, string[]>>, replaceAll: boolean): Record<SearchWordLocale, string> {
  const next = { ...current };
  for (const locale of SEARCH_WORD_LOCALES) {
    const words = generated[locale] ?? [];
    if (words.length && (replaceAll || !current[locale].trim())) next[locale] = joinSearchWords(words);
  }
  return next;
}

/** The Generate request body: name, family, category names and unique option value labels (bounded like the endpoint). */
export function searchWordsRequest(form: EditorForm, categoryNames: ReadonlyMap<string, string>): { name: string; family: string; categories: string[]; options: string[] } {
  const clip = (text: string) => text.trim().slice(0, 100);
  const categories = form.categories.map(category => categoryNames.get(category.key)).filter((name): name is string => Boolean(name)).map(clip).slice(0, 20);
  const options = [...new Set(form.options.flatMap(option => option.values.map(value => clip(value.label))).filter(Boolean))].slice(0, 100);
  return { name: form.name.trim().slice(0, 200), family: clip(form.family), categories, options };
}

/** The editor's text per language → lists for the save (an empty language is left out; the server enforces the caps). */
export function searchWordsCommand(text: Record<SearchWordLocale, string>): SearchWords {
  const out: SearchWords = {};
  for (const locale of SEARCH_WORD_LOCALES) {
    const words = splitSearchWords(text[locale] ?? "");
    if (words.length) out[locale] = words;
  }
  return out;
}

/** Trims labels/values, drops empty rows and groups that end up empty. */
export function cleanSpecGroups(groups: SpecGroup[]): SpecGroup[] {
  return groups
    .map(group => ({ title: group.title.trim(), items: group.items.map(item => ({ label: item.label.trim(), value: item.value.trim() })).filter(item => item.label || item.value) }))
    .filter(group => group.items.length > 0);
}

/** Validation the server would reject anyway, reported with the tab to open. */
/** M6: `code` (+ `values`) names the message for the admin language; `message` stays the English text. */
export type FormErrorCode = "name" | "sku" | "price" | "productCode" | "variantSku" | "variantPrice" | "primaryCategory" | "boxName";
export function validateForm(form: EditorForm): { tab: "general" | "variants" | "media" | "box"; code: FormErrorCode; values?: Record<string, string>; message: string } | null {
  if (!form.name.trim()) return { tab: "general", code: "name", message: "Give the product a name." };
  if (!form.variants.length) {
    if (!form.sku.trim()) return { tab: "general", code: "sku", message: "A product without variants needs a SKU." };
    // 2026-12-08 (owner): no price (or 0) is allowed; the storefront hides the product until it is priced.
    if (form.price !== null && form.price < 0) return { tab: "general", code: "price", message: "A product without variants needs a price." };
  }
  if (form.productCode.trim() && !/^[0-9]{1,12}$/.test(form.productCode.trim())) return { tab: "general", code: "productCode", message: "The product code is 1 to 12 digits." };
  if (form.variants.some(variant => !variant.sku.trim())) return { tab: "variants", code: "variantSku", message: "Every variant needs a SKU." };
  // A variant may have no price (null round-trips as null, never 0 KZT); 2026-12-08 (owner): active ones too —
  // the storefront only offers variants with a price.
  if (form.categories.length && form.categories.filter(category => category.primary).length !== 1) return { tab: "general", code: "primaryCategory", message: "Mark exactly one category as primary." };
  if (form.inTheBox.some(item => !item.label.trim())) return { tab: "box", code: "boxName", message: "Every in-the-box item needs a name (or delete the empty row)." };
  return null;
}

const KZT_MONEY = /^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$/;
/** Exact KZT for the API (at most two decimals), or undefined when not a valid amount. */
export function moneyValue(value: number | null | undefined): number | undefined {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return undefined;
  const rounded = Math.round(value * 100) / 100;
  return KZT_MONEY.test(String(rounded)) ? rounded : undefined;
}

/**
 * Form + what GET returned → the POST/PUT body. New products omit `id`; updates carry `version`.
 * Variant products never send product-level stock; simple products send stock with the loaded baseline,
 * so a concurrent sale or restock becomes a 409 STOCK_CONFLICT instead of being overwritten.
 */
export function buildCommand(base: RawPayload, form: EditorForm, isNew: boolean): RawPayload {
  const specGroups = cleanSpecGroups(form.specGroups);
  const command: RawPayload = { ...base };
  delete command.id;
  if (isNew) delete command.version;
  const relations = (base.relations && typeof base.relations === "object" ? base.relations : {}) as RawPayload;
  const hasVariants = form.variants.length > 0;
  Object.assign(command, {
    name: form.name.trim(),
    sku: form.sku.trim(),
    priceSuffix: form.priceSuffix,
    description: form.description,
    badge: form.badge,
    family: form.family.trim(),
    activities: form.activities,
    level: form.level,
    caseSize: form.caseSize,
    status: form.status,
    isFeatured: form.isFeatured,
    image: defaultImageSrc(form.images, form.defaultImageId) || form.image,
    images: form.images,
    defaultImageId: form.defaultImageId,
    options: form.options,
    variants: form.variants.map(variant => (variant.content ? { ...variant, content: cleanVariantContent(variant.content) } : variant)),
    overviewHtml: form.overviewHtml,
    specGroups,
    specs: specGroups.flatMap(group => group.items),
    // Items without a photo stay plain strings (what older storefront code expects).
    inTheBox: form.inTheBox.filter(item => item.label.trim()).map(item => (item.image ? { label: item.label.trim(), image: item.image } : item.label.trim())),
    categories: normalizeCategories(form.categories),
    relations: { ...relations, related: [...new Set(form.related)] },
    seoTitle: form.seoTitle,
    seoDescription: form.seoDescription,
    focusKeywords: form.focusKeywords,
    canonicalUrl: form.canonicalUrl,
    noIndex: form.noIndex,
    ogImage: form.ogImage,
    searchWords: searchWordsCommand(form.searchWords),
  });
  // The form's overlays replace the copy GET returned (a sent locale replaces the stored one; `ru: {}` clears it).
  if (Object.keys(form.translations).length || base.translations !== undefined) command.translations = savedTranslations(form);
  else delete command.translations;
  if (form.productCode.trim()) command.productCode = form.productCode.trim(); else delete command.productCode;
  const compatibility = compatibilityCommand(base, form.compatibility);
  if (compatibility) command.compatibility = compatibility; else delete command.compatibility;
  if (form.source) command.source = form.source; else delete command.source;
  if (!form.defaultImageId) delete command.defaultImageId;
  const price = moneyValue(form.price);
  if (price !== undefined) command.price = price;
  // A simple product without a price says so (null); omitting it would be refused on create.
  else if (form.price === null && !hasVariants) command.price = null;
  else delete command.price;
  const compareAt = moneyValue(form.originalPrice);
  if (compareAt !== undefined) command.originalPrice = compareAt;
  else if (isNew) delete command.originalPrice;
  else command.originalPrice = null;
  if (hasVariants) {
    delete command.stock;
    delete command.stockBaseline;
  } else {
    command.stock = Math.max(0, Math.trunc(form.stock || 0));
    if (isNew || typeof base.stockBaseline !== "number") delete command.stockBaseline;
  }
  return command;
}

/** Imported garmin.com draft → form (always a draft). Categories come from the breadcrumb when they match. */
export function applyImportedDraft(form: EditorForm, draft: Partial<CMSProduct>, taxonomy: readonly TaxonomyNode[] | null): EditorForm {
  const images = draft.images ?? [];
  const defaultImageId = images.some(image => image.id === draft.defaultImageId) ? str(draft.defaultImageId) : images[0]?.id ?? "";
  let categories: CategoryRef[] = [];
  if (taxonomy?.length) {
    const match = matchBreadcrumbCategories(taxonomy, { category: draft.category, subCategory: draft.subCategory, family: draft.family });
    categories = normalizeCategories(match.keys.map(key => ({ key, primary: key === match.primaryKey })));
  }
  return {
    ...form,
    name: draft.name ?? form.name,
    sku: draft.sku ?? form.sku,
    price: num(draft.price) ?? form.price,
    // Imports carry no price (2026-12-08): keep the compare-at with the kept price, like variants do.
    originalPrice: num(draft.price) === null ? form.originalPrice : num(draft.originalPrice),
    priceSuffix: draft.priceSuffix ?? "",
    description: draft.description ?? "",
    badge: draft.badge || "NONE",
    family: draft.family ?? form.family,
    activities: draft.activities ?? [],
    level: draft.level ?? form.level,
    caseSize: draft.caseSize ?? form.caseSize,
    stock: num(draft.stock) ?? form.stock,
    // Imported products start as drafts until someone reviews prices and stock.
    status: "draft",
    image: defaultImageSrc(images, defaultImageId) || str(draft.image),
    images,
    defaultImageId,
    options: draft.options ?? [],
    // 2026-12-08: imports carry no price; a re-import keeps the prices staff already set on matching SKUs.
    variants: (draft.variants ?? []).map(variant => {
      if (variant.price !== null && variant.price !== undefined) return variant;
      const same = form.variants.find(old => old.sku.trim().toLowerCase() === variant.sku.trim().toLowerCase());
      return same && same.price !== null ? { ...variant, price: same.price, ...(same.originalPrice != null ? { originalPrice: same.originalPrice } : {}) } : variant;
    }),
    overviewHtml: draft.overviewHtml ?? "",
    specGroups: specGroupsFrom(draft as RawPayload),
    inTheBox: normalizeInTheBox(draft.inTheBox),
    categories,
    ...(draft.source ? { source: draft.source } : {}),
    seoTitle: draft.seoTitle ?? "",
    seoDescription: draft.seoDescription ?? "",
    focusKeywords: draft.focusKeywords ?? [],
    canonicalUrl: draft.canonicalUrl ?? "",
    ogImage: draft.ogImage ?? "",
    // Every text was replaced by the import: the old RU/KZ texts no longer match it (an emptied locale is cleared on save).
    translations: Object.fromEntries(Object.keys(form.translations).map((locale) => [locale, {}])),
  };
}

export type SaveErrorKind = "version" | "stock" | "sku" | "invalid" | "auth" | "notFound" | "network" | "other";
/**
 * M6: `code` names the message for the admin language (products.editor.saveError.<code>) and `values` fills it;
 * `server` is a server message shown as sent. `message` stays the English text (tests and translationErrorTarget).
 */
export type SaveErrorCode = "stock" | "skuList" | "skuServer" | "sku" | "productCodeServer" | "productCode" | "version" | "invalidServer" | "invalid" | "authExpired" | "authRole" | "notFound" | "network" | "server" | "http";
export interface SaveError { kind: SaveErrorKind; message: string; conflicts: string[]; reloadable: boolean; code?: SaveErrorCode; values?: Record<string, string> }

/** Maps an API error body to a message a content manager can act on. */
export function describeSaveError(status: number, body: unknown): SaveError {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const error = record.error && typeof record.error === "object" ? (record.error as Record<string, unknown>) : {};
  const code = str(error.code) || str(record.code);
  const serverMessage = str(error.message) || (typeof record.error === "string" ? record.error : "");
  const conflicts = arr<string>(error.conflicts ?? record.conflicts).filter(item => typeof item === "string");
  if (status === 409 && code === "STOCK_CONFLICT")
    return { kind: "stock", code: "stock", conflicts, reloadable: true, message: "Stock changed while you were editing (an order or a restock). Nothing was saved. Reload to see the current stock, then enter your change again." };
  if (status === 409 && code === "SKU_CONFLICT")
    return { kind: "sku", code: conflicts.length ? "skuList" : serverMessage ? "skuServer" : "sku", values: { skus: conflicts.join(", "), server: serverMessage }, conflicts, reloadable: false, message: conflicts.length ? `These SKUs already belong to another product: ${conflicts.join(", ")}. Change them and save again.` : serverMessage || "A SKU already belongs to another product." };
  if (status === 409 && code === "PRODUCT_CODE_CONFLICT")
    return { kind: "invalid", code: serverMessage ? "productCodeServer" : "productCode", values: { server: serverMessage }, conflicts, reloadable: false, message: `${serverMessage || "This product code is already used by another product."} Choose another code (General tab) and save again.` };
  if (status === 409)
    return { kind: "version", code: "version", conflicts, reloadable: true, message: "Someone else saved this product after you opened it. Nothing was saved. Reload to get their version, then redo your change." };
  if (status === 400) return { kind: "invalid", code: serverMessage ? "invalidServer" : "invalid", values: { server: serverMessage }, conflicts, reloadable: false, message: serverMessage ? `Check the form: ${serverMessage}` : "Some fields are not valid." };
  if (status === 401) return { kind: "auth", code: "authExpired", conflicts, reloadable: false, message: "Your admin session expired. Sign in again in another tab, then save." };
  if (status === 403) return { kind: "auth", code: "authRole", conflicts, reloadable: false, message: "Your role cannot change products or stock." };
  if (status === 404) return { kind: "notFound", code: "notFound", conflicts, reloadable: false, message: "This product no longer exists." };
  if (status === 0) return { kind: "network", code: "network", conflicts, reloadable: false, message: "Network error: the product was not saved. Check the connection and try again." };
  return { kind: "other", code: serverMessage ? "server" : "http", values: { server: serverMessage, status: String(status) }, conflicts, reloadable: false, message: serverMessage || `Save failed (HTTP ${status}).` };
}

/**
 * Whether the editor must (re)load `key`. After a create, the save response already is the stored payload
 * and becomes the base: the key change it causes must not refetch, or edits typed meanwhile would be wiped.
 */
export const shouldLoadProduct = (key: string | null, adoptedKey: string | null): boolean => key !== null && key !== adoptedKey;

/** Stable string for unsaved-change detection. */
export const formSignature = (form: EditorForm): string => JSON.stringify(form);

/**
 * Owner 2026-11-22: the General tab's Series dropdown (Admin ▸ Categories ▸ Series). A product has at most one
 * series, stored as a category under watch-series; picking another replaces it, null removes it. The series is
 * primary only when it is the product's only category (or replaces a primary series).
 */
export function withSeries(categories: CategoryRef[], seriesKey: string | null, seriesKeys: readonly string[]): CategoryRef[] {
  const previous = categories.find(category => seriesKeys.includes(category.key));
  const rest = categories.filter(category => !seriesKeys.includes(category.key));
  if (!seriesKey) return rest;
  const primary = previous?.primary === true || !rest.some(category => category.primary);
  return [...rest, { key: seriesKey, primary }];
}
