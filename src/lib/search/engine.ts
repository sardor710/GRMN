// Smart search engine: an in-memory index over `SearchDoc`s and a spelling-tolerant, script-agnostic matcher.
// Pure TypeScript: no database, no React. Every query and index token goes normalize → latin → key, so the same
// algorithm serves English, Russian and Kazakh input. One hit per product; option words pick the variant.
import type { SearchDoc, SearchHit, SearchLocale, SearchResponse } from "../../contracts/search.ts";
import { INTENT, STOP, editDistance, key, latin, normalize } from "./normalize.ts";

const MAX_QUERY_CHARS = 100;
const MAX_COMPLETIONS = 5;
const MAX_CATEGORIES = 3;
/** Bounded work per query: only the first 8 words count, and typo matching is off for more than 5. */
const MAX_QUERY_TOKENS = 8;
const MAX_TYPO_TOKENS = 5;

// Field bits and weights.
const NAME = 1;
const FAMILY = 2;
const WORDS = 4;
const CATEGORY = 8;
const LABEL = 16;
const PRODUCT_FIELDS = NAME | FAMILY | WORDS;
const FIELD_WEIGHTS: [number, number][] = [
  [NAME, 3],
  [FAMILY, 2],
  [WORDS, 2],
  [CATEGORY, 1],
  [LABEL, 1],
];

const EXACT = 1;
const PREFIX = 0.8;
const TYPO = 0.6;

const STOP_KEYS = new Set([...STOP].map((w) => key(latin(w))));
const INTENT_KEYS = new Set([...INTENT].map((w) => key(latin(w))));
const KK_BUY = [key(latin("сатып")), key(latin("алу"))];
/**
 * Accessory words (stems: "bands", "ремешки", "бауы" start with one). A query with one wants an accessory, so the
 * device boost is off for it; search words put such terms on watches too (staging: "ремешок" listed only watches).
 */
const ACCESSORY_STEMS = ["band", "strap", "bracelet", "charger", "cable", "case", "ремеш", "браслет", "заряд", "бау", "білезік", "зарядтағыш"].map((w) =>
  key(latin(w)),
);
const isAccessoryWord = (k: string) => ACCESSORY_STEMS.some((stem) => k.startsWith(stem));
const DIGITS = /\d/;
const NUMBER = /^\d+$/;

type TokenKind = "word" | "model" | "detail";
interface QueryToken {
  key: string;
  kind: TokenKind;
  stop: boolean;
}

/** Keys of a text, with a unit "mm" bound to the number before it ("43 мм" → "43mm"). */
function keysOf(text: string): string[] {
  const out: string[] = [];
  for (const token of normalize(text)) {
    const k = key(latin(token));
    if (!k) continue;
    if (k === "mm" && out.length && NUMBER.test(out[out.length - 1])) out[out.length - 1] += "mm";
    else out.push(k);
  }
  return out;
}

const compact = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

interface IndexedVariant {
  labelIds: number[];
}

interface IndexedProduct {
  doc: SearchDoc;
  /** Name keys per locale, stop words dropped, for the "query is a prefix of the name" bonus. */
  nameKeys: string[][];
  variants: IndexedVariant[];
  /** Available first, then cheapest. */
  defaultVariant: number;
  /** Lower-cased family keys joined, for family completions. */
  familyKey: string | null;
  categorySlugs: Set<string>;
  /** Every variant label key of the product. */
  labelIds: Set<number>;
}

interface IndexedCategory {
  slug: string;
  names: Record<SearchLocale, string>;
  ids: Set<number>;
  /** Every product in it is an accessory (bands, straps). */
  accessory: boolean;
}

export interface SearchIndex {
  products: IndexedProduct[];
  vocab: string[];
  vocabIds: Map<string, number>;
  vocabHasDigit: boolean[];
  /** Per vocab id: the key occurs in a name, family, category or label somewhere (not only in admin search words). */
  vocabInCatalog: boolean[];
  /** Per vocab id: product indexes and the field bits where the key occurs. */
  postings: { products: number[]; masks: number[] }[];
  categories: IndexedCategory[];
  skus: Map<string, [number, number]>;
  /** Every variant SKU, compact, for partial part-number matching (middle block = the group after the first dash). */
  skuList: { compact: string; middle: string; p: number; vi: number }[];
  codes: Map<string, number>;
}

function pickDefault(doc: SearchDoc): number {
  let best = -1;
  doc.variants.forEach((v, i) => {
    if (best < 0) best = i;
    const b = doc.variants[best];
    if ((v.available && !b.available) || (v.available === b.available && v.amountMinor < b.amountMinor)) best = i;
  });
  return best;
}

export function buildSearchIndex(docs: SearchDoc[]): SearchIndex {
  const vocab: string[] = [];
  const vocabIds = new Map<string, number>();
  const vocabHasDigit: boolean[] = [];
  const vocabInCatalog: boolean[] = [];
  const postings: { products: number[]; masks: number[] }[] = [];
  const idOf = (k: string): number => {
    let id = vocabIds.get(k);
    if (id === undefined) {
      id = vocab.length;
      vocab.push(k);
      vocabIds.set(k, id);
      vocabHasDigit.push(DIGITS.test(k));
      vocabInCatalog.push(false);
      postings.push({ products: [], masks: [] });
    }
    return id;
  };
  const categories = new Map<string, IndexedCategory>();
  const skus = new Map<string, [number, number]>();
  const skuList: SearchIndex["skuList"] = [];
  const codes = new Map<string, number>();
  const locales: SearchLocale[] = ["en", "ru", "kk"];

  const products = docs.map((doc, p): IndexedProduct => {
    const masks = new Map<number, number>();
    const add = (text: string | null | undefined, bit: number): number[] => {
      if (!text) return [];
      return keysOf(text).map((k) => {
        const id = idOf(k);
        masks.set(id, (masks.get(id) ?? 0) | bit);
        if (bit !== WORDS) vocabInCatalog[id] = true;
        return id;
      });
    };
    for (const locale of locales) add(doc.names[locale], NAME);
    add(doc.family, FAMILY);
    for (const locale of locales) for (const w of doc.words[locale] ?? []) add(w, WORDS);
    for (const cat of doc.categories) {
      const ids = locales.flatMap((locale) => add(cat.names[locale], CATEGORY));
      const known = categories.get(cat.slug);
      if (known) {
        for (const id of ids) known.ids.add(id);
        known.accessory &&= doc.kind === "accessory";
      } else categories.set(cat.slug, { slug: cat.slug, names: cat.names, ids: new Set(ids), accessory: doc.kind === "accessory" });
    }
    const variants = doc.variants.map((v, vi): IndexedVariant => {
      const c = compact(v.sku);
      skus.set(c, [p, vi]);
      skuList.push({ compact: c, middle: compact(v.sku.split(/[-\s]+/u)[1] ?? ""), p, vi });
      return { labelIds: [...new Set(v.labels.flatMap((l) => add(l, LABEL)))] };
    });
    for (const [id, mask] of masks) {
      postings[id].products.push(p);
      postings[id].masks.push(mask);
    }
    codes.set(compact(doc.productCode), p);
    return {
      doc,
      nameKeys: locales.map((locale) => keysOf(doc.names[locale] ?? "").filter((k) => !STOP_KEYS.has(k))),
      variants,
      defaultVariant: pickDefault(doc),
      familyKey: doc.family ? keysOf(doc.family).join("") : null,
      categorySlugs: new Set(doc.categories.map((c) => c.slug)),
      labelIds: new Set(variants.flatMap((v) => v.labelIds)),
    };
  });

  return { products, vocab, vocabIds, vocabHasDigit, vocabInCatalog, postings, categories: [...categories.values()], skus, skuList, codes };
}

function queryTokens(query: string, typing: boolean): QueryToken[] {
  const keys = keysOf(query);
  // "43m" while still typing is a partial "43mm".
  if (typing && keys.length >= 2 && keys[keys.length - 1] === "m" && NUMBER.test(keys[keys.length - 2])) {
    keys.pop();
    keys[keys.length - 1] += "mm";
  }
  const tokens: QueryToken[] = keys.map((k, i) => ({
    key: k,
    kind: NUMBER.test(k) ? "model" : /^\d+mm$/.test(k) ? "detail" : "word",
    stop: STOP_KEYS.has(k) || INTENT_KEYS.has(k) || (k === KK_BUY[1] && keys[i - 1] === KK_BUY[0]),
  }));
  // Stop and shopping words are optional, unless they are all there is.
  return tokens.every((t) => t.stop) ? tokens.map((t) => ({ ...t, stop: false })) : tokens.filter((t) => !t.stop);
}

/**
 * Match value of one query token against every vocabulary key: vocab id → 1 / 0.8 / 0.6.
 * `typing` marks the last token of a query without trailing whitespace: a model number there may match as a prefix
 * ("forerunner 97" → 970); everywhere else numbers match only exactly.
 */
function matchVocab(index: SearchIndex, token: QueryToken, isLast: boolean, typing: boolean, fuzzy: boolean): Map<number, number> {
  const out = new Map<number, number>();
  const q = token.key;
  const exact = index.vocabIds.get(q);
  if (exact !== undefined) out.set(exact, EXACT);
  if (token.kind === "model" && typing) {
    index.vocab.forEach((v, id) => {
      if (id !== exact && v.length > q.length && NUMBER.test(v) && v.startsWith(q)) out.set(id, PREFIX);
    });
  }
  if (token.kind !== "word") return out; // numbers only match exactly (or as the typed prefix above)
  const prefixOk = isLast || q.length >= 3;
  // A word that exists as typed in the catalogue (name, family, category, label) does not fan out to its typo neighbours
  // ("marq" must not become "dark"). A key known only from search words does: one product's AI misspelling ("fenx",
  // "forrunner") must not switch typo matching off for every other product.
  const typoOk = fuzzy && (exact === undefined || !index.vocabInCatalog[exact]) && q.length >= 4 && !DIGITS.test(q);
  if (!prefixOk && !typoOk) return out;
  const { vocab, vocabHasDigit } = index;
  for (let id = 0; id < vocab.length; id++) {
    if (id === exact) continue;
    const v = vocab[id];
    if (prefixOk && v.length > q.length && v.startsWith(q)) {
      out.set(id, PREFIX);
      continue;
    }
    if (!typoOk || vocabHasDigit[id]) continue;
    const max = Math.max(q.length, v.length) >= 8 ? 2 : 1;
    if (Math.abs(v.length - q.length) > max || v.length < 4) continue;
    if (editDistance(q, v, max) <= max) out.set(id, TYPO);
  }
  return out;
}

/**
 * Size labels ("43 mm" → "43mm") a bare number may stand for: the same number, or its prefix while still typing.
 * Used only when the number is not a model number of the product ("fenix 9 pro 43").
 */
function matchSizes(index: SearchIndex, token: QueryToken, typing: boolean): Map<number, number> {
  const out = new Map<number, number>();
  if (token.kind !== "model") return out;
  index.vocab.forEach((v, id) => {
    const size = /^(\d+)mm$/.exec(v);
    if (!size) return;
    if (size[1] === token.key) out.set(id, EXACT);
    else if (typing && size[1].startsWith(token.key)) out.set(id, PREFIX);
  });
  return out;
}

/** True when the query keys, in order, start the name keys (the last query key may be a prefix). */
function isNamePrefix(tokens: QueryToken[], nameKeys: string[], typing: boolean): boolean {
  if (!tokens.length || tokens.length > nameKeys.length) return false;
  return tokens.every((t, i) =>
    i === tokens.length - 1 && (t.kind === "word" || (t.kind === "model" && typing)) ? nameKeys[i].startsWith(t.key) : nameKeys[i] === t.key,
  );
}

/** True when the token's exact or prefix label matches cover some, but not all, of the product's variants. */
function steers(product: IndexedProduct, m: Map<number, number>): boolean {
  let some = false;
  let all = true;
  for (const v of product.variants) {
    if (v.labelIds.some((id) => (m.get(id) ?? 0) >= PREFIX)) some = true;
    else all = false;
  }
  return some && !all;
}

/** Part-number match ranks: the whole number, its start, its middle block (`03014` of `010-03014-02`), any other part. */
const SKU_EXACT = 3;
const SKU_PREFIX = 2;
const SKU_MIDDLE = 1;
const SKU_PART = 0;
/** A compact query shorter than this never looks at SKUs ("03" must not match every part number). */
const MIN_SKU_QUERY = 4;

interface SkuHit {
  variant: number;
  rank: number;
}

const MIN_SPACED_SKU_QUERY = 5;

/**
 * Variants whose compact SKU contains the compact query, best one per product (highest rank, then available, then
 * cheaper, then first). Only for queries with a digit; the scan is a plain substring test over the in-memory list.
 */
function skuMatches(index: SearchIndex, typed: string): Map<number, SkuHit> {
  const out = new Map<number, SkuHit>();
  if (typed.length < MIN_SKU_QUERY || !DIGITS.test(typed)) return out;
  for (const entry of index.skuList) {
    if (!entry.compact.includes(typed)) continue;
    const rank = entry.compact === typed ? SKU_EXACT : entry.compact.startsWith(typed) ? SKU_PREFIX : entry.middle === typed ? SKU_MIDDLE : SKU_PART;
    const known = out.get(entry.p);
    if (known) {
      const a = index.products[entry.p].doc.variants[entry.vi];
      const b = index.products[entry.p].doc.variants[known.variant];
      const better = rank > known.rank || (rank === known.rank && ((a.available && !b.available) || (a.available === b.available && a.amountMinor < b.amountMinor)));
      if (!better) continue;
    }
    out.set(entry.p, { variant: entry.vi, rank });
  }
  return out;
}

const empty = (query: string): SearchResponse => ({ query, hits: [], completions: [], categories: [] });

export function searchIndex(index: SearchIndex, query: string, locale: SearchLocale, limit: number): SearchResponse {
  const raw = (query ?? "").slice(0, MAX_QUERY_CHARS);
  const text = raw.trim();
  // Still typing the last token: the query does not end with whitespace.
  const allTokens = queryTokens(text, !/\s$/u.test(raw));
  const tokens = allTokens.slice(0, MAX_QUERY_TOKENS);
  // A word cut off by the cap is not the one being typed.
  const typing = !/\s$/u.test(raw) && allTokens.length === tokens.length;
  const max = Math.max(0, Math.floor(limit));
  if (!tokens.length || !max) return empty(text);

  const fuzzy = tokens.length <= MAX_TYPO_TOKENS;
  const matches = tokens.map((t, i) => matchVocab(index, t, i === tokens.length - 1, typing && i === tokens.length - 1, fuzzy));
  const sizes = tokens.map((t, i) => matchSizes(index, t, typing && i === tokens.length - 1));
  const n = tokens.length;
  const needed = Math.ceil(0.6 * n);

  // Two query words typed apart may be one word of the catalogue ("quick fit" → QuickFit, "квик фит"): the joined key
  // counts as an exact match of both.
  for (let i = 0; i + 1 < tokens.length; i++) {
    if (tokens[i].kind !== "word" || tokens[i + 1].kind !== "word") continue;
    const glued = key(tokens[i].key + tokens[i + 1].key);
    const joined = index.vocabIds.get(glued);
    if (joined !== undefined) {
      matches[i].set(joined, EXACT);
      matches[i + 1].set(joined, EXACT);
    } else if (typing && i + 2 === tokens.length && glued.length >= 4) {
      // Still typing the second word ("quick fi").
      index.vocab.forEach((v, id) => {
        if (v.length > glued.length && v.startsWith(glued)) {
          matches[i].set(id, Math.max(matches[i].get(id) ?? 0, PREFIX));
          matches[i + 1].set(id, Math.max(matches[i + 1].get(id) ?? 0, PREFIX));
        }
      });
    }
  }

  // Categories whose names match every query token (one-letter tokens aside: "f" names no category). Their products
  // are boosted and the device boost is off.
  const categoryMatches = matches.filter((_, qi) => tokens[qi].key.length >= 2);
  const matchedCategories = categoryMatches.length
    ? index.categories.filter((cat) => categoryMatches.every((m) => [...cat.ids].some((id) => m.has(id))))
    : [];
  const categoryQuery = matchedCategories.length > 0;
  const accessoryIntent = tokens.some((t) => t.kind === "word" && isAccessoryWord(t.key)) || matchedCategories.some((c) => c.accessory);
  const matchedSlugs = new Set(matchedCategories.map((c) => c.slug));

  // Per product and query token: best weighted value, and which fields matched.
  const best = new Map<number, Float64Array>();
  const fields = new Map<number, Int32Array>();
  // Products matched through a catalogue field (name, family, category, or a label exactly / as a prefix), not only
  // through search words. An option label reached by a typo does not count.
  const catalogHit = new Set<number>();
  matches.forEach((m, qi) => {
    for (const [id, value] of m) {
      const post = index.postings[id];
      for (let k = 0; k < post.products.length; k++) {
        const p = post.products[k];
        const mask = post.masks[k];
        // A one-word query needs more than an option label reached by a typo ("tactix" is not "Tactical").
        if (n === 1 && value < PREFIX && mask === LABEL) continue;
        let b = best.get(p);
        let f = fields.get(p);
        if (!b || !f) {
          b = new Float64Array(n);
          f = new Int32Array(n);
          best.set(p, b);
          fields.set(p, f);
        }
        f[qi] |= mask;
        if (mask & ~WORDS & (value < PREFIX ? ~LABEL : ~0)) catalogHit.add(p);
        for (const [bit, weight] of FIELD_WEIGHTS) if (mask & bit && weight * value > b[qi]) b[qi] = weight * value;
      }
    }
  });

  // SKU or product code typed exactly.
  const typed = compact(text);
  // Words with spaces ("43 47") are a product search; only a long digit run with spaces ("010 03014") counts as a part number.
  const skuHits = /\s/u.test(text) && (typed.length < MIN_SPACED_SKU_QUERY || !/^[0-9\s-]+$/u.test(text)) ? new Map<number, SkuHit>() : skuMatches(index, typed);
  const codeHit = typed.length >= 4 ? index.codes.get(typed) : undefined;

  const scored: { p: number; score: number; sku: string | null; variant: number; name: string; wordsOnlyAccessory: boolean }[] = [];
  const consider = (p: number) => {
    const product = index.products[p];
    const doc = product.doc;
    const b = best.get(p) ?? new Float64Array(n);
    const f = fields.get(p) ?? new Int32Array(n);
    const partHit = skuHits.get(p);
    const exactSku = partHit ? partHit.variant : -1;
    const exactCode = codeHit === p;
    // Per query token: the label keys that may pick a variant (exact or prefix only, never a typo).
    const pick: (Map<number, number> | null)[] = new Array(n).fill(null);
    let sizeScore = 0;
    let matched = 0;
    for (let qi = 0; qi < n; qi++) {
      if (tokens[qi].kind === "model" && !(f[qi] & PRODUCT_FIELDS)) {
        // Not this product's model number: maybe a size typed without "mm" ("fenix 9 pro 43").
        let value = 0;
        for (const [id, v] of sizes[qi]) if (v > value && product.labelIds.has(id)) value = v;
        if (!value) {
          if (exactSku < 0 && !exactCode) return;
          continue;
        }
        pick[qi] = sizes[qi];
        sizeScore += value;
        matched++;
        continue;
      }
      if (f[qi]) matched++;
      // An option word steers the variant pick unless it is a word of the product's name or family ("Pro" of fēnix 9
      // Pro). Search words and category names that repeat it do not stop it ("fenix 8 solar" with "solar" in words).
      // One-letter tokens never steer ("v" is not a choice of colour).
      if (f[qi] & LABEL && !(f[qi] & (NAME | FAMILY)) && tokens[qi].key.length >= 2 && steers(product, matches[qi])) pick[qi] = matches[qi];
    }
    if (exactSku < 0 && !exactCode && matched < needed) return;

    let variant = product.defaultVariant;
    let sku: string | null = null;
    if (exactSku >= 0) {
      variant = exactSku;
      sku = doc.variants[exactSku].sku;
    } else {
      // Option-word tokens (and sizes typed without "mm") steer the variant pick.
      const labelOnly: Map<number, number>[] = pick.filter((m): m is Map<number, number> => m !== null);
      if (labelOnly.length) {
        let bestCount = 0;
        product.variants.forEach((v, vi) => {
          let count = 0;
          for (const m of labelOnly) if (v.labelIds.some((id) => (m.get(id) ?? 0) >= PREFIX)) count++;
          if (!count) return;
          const cur = doc.variants[vi];
          const prev = bestCount ? doc.variants[variant] : null;
          if (
            count > bestCount ||
            (prev && count === bestCount && ((cur.available && !prev.available) || (cur.available === prev.available && cur.amountMinor < prev.amountMinor)))
          ) {
            bestCount = count;
            variant = vi;
          }
        });
        if (bestCount > 0) sku = doc.variants[variant].sku;
        else variant = product.defaultVariant;
      }
    }

    let score = sizeScore;
    for (let qi = 0; qi < n; qi++) score += b[qi];
    // A query with an accessory word gives devices no boost, and on a tie an accessory matched only through search
    // words comes first. Without one, devices keep the boost even for search-word matches ("watch" lists watches, not
    // "… Watch Bands").
    const wordsOnly = exactSku < 0 && !exactCode && !sizeScore && !catalogHit.has(p);
    if (product.nameKeys.some((keys) => isNamePrefix(tokens, keys, typing))) score += 2;
    if (categoryQuery) {
      if ([...product.categorySlugs].some((slug) => matchedSlugs.has(slug))) score += 2;
    } else if (doc.kind === "device" && !accessoryIntent) score += 1.5;
    if (doc.variants.some((v) => v.available)) score += 0.5;
    if (partHit) score += 10 + partHit.rank;
    else if (exactCode) score += 10;
    scored.push({ p, score, sku, variant, name: doc.names[locale] ?? doc.names.en, wordsOnlyAccessory: accessoryIntent && wordsOnly && doc.kind === "accessory" });
  };
  for (const p of best.keys()) consider(p);
  for (const p of skuHits.keys()) if (!best.has(p)) consider(p);
  if (codeHit !== undefined && !best.has(codeHit) && !skuHits.has(codeHit)) consider(codeHit);

  scored.sort((a, b) => b.score - a.score || Number(b.wordsOnlyAccessory) - Number(a.wordsOnlyAccessory) || a.name.localeCompare(b.name));

  const hits: SearchHit[] = scored.slice(0, max).map(({ p, sku, variant, name }) => {
    const doc = index.products[p].doc;
    const v = doc.variants[variant];
    return {
      productCode: doc.productCode,
      sku,
      name,
      image: v?.image ?? null,
      amountMinor: v?.amountMinor ?? 0,
      compareAtMinor: v?.compareAtMinor ?? null,
      available: v?.available ?? false,
      kind: doc.kind,
    };
  });

  // Hit names first, but families whose key starts with the query keep up to two of the five slots. Entries that
  // differ only by ®/™, case, diacritics or spacing are one completion: the product's own name wins, and a family
  // equal to a listed name gives its slot back ("fēnix 8" under "fēnix® 8"; "fēnix 9" beside "fēnix® 9 Pro" stays).
  const queryKey = tokens.map((t) => t.key).join("");
  const norm = (text: string) => keysOf(text).join("");
  const families: { text: string; key: string }[] = [];
  for (const product of index.products) {
    if (families.length >= 2) break;
    const family = product.doc.family;
    if (family && product.familyKey?.startsWith(queryKey) && !families.some((f) => f.key === norm(family))) families.push({ text: family, key: norm(family) });
  }
  const completions: string[] = [];
  const seen = new Set<string>();
  for (const { name } of scored) {
    if (completions.length >= MAX_COMPLETIONS - families.length) break;
    const k = norm(name);
    if (seen.has(k)) continue;
    seen.add(k);
    completions.push(name);
    const dup = families.findIndex((f) => f.key === k);
    if (dup >= 0) families.splice(dup, 1);
  }
  completions.push(...families.map((f) => f.text));

  const categories = matchedCategories.slice(0, MAX_CATEGORIES).map((cat) => ({ slug: cat.slug, name: cat.names[locale] ?? cat.names.en }));

  return { query: text, hits, completions, categories };
}
