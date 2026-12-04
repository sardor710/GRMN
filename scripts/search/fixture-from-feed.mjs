#!/usr/bin/env node
// Usage: node scripts/search/fixture-from-feed.mjs <en.xml> <ru.xml> <kz.xml> [--any-count]
// Builds tests/fixtures/search-docs.json (SearchDoc[], src/contracts/search.ts) from the public Google Merchant feeds
// https://garmin.2well.cloud/feeds/google/{en,ru,kz}.xml, so the search engine tests run on real catalogue names.
// The XML is downloaded by hand; tests only read the JSON (no network at test time).
//
// Mapping:
//  - item_group_id → productCode (and productId); g:id → variant sku.
//  - en product name: the variant titles' part before the first " – ", reduced to the longest run of words shared by
//    every variant of the group ("Garmin fēnix 9 Pro Smartwatch" / "fēnix 9 Pro" → "fēnix 9 Pro").
//  - ru/kz titles have no " – ": each title is cut where its size or colour starts and the most frequent cut wins
//    (ties: shortest). A product missing from the ru/kz feed keeps the en name and categories.
//  - variant labels: g:size and g:color (en, ru, kz) plus the en title parts after " – ", split on ", " / " – " / " - ".
//  - g:product_type → one category per level ("Smartwatches > Adventure" → smartwatches, smartwatches-adventure).
//  - kind = accessory when the en product_type mentions Bands, Straps or Bracelets, else device.
//  - family = null and words empty: the feed has neither (the fixture tests the engine without AI words).
//  - amountMinor = sale_price (or price) × 100; compareAtMinor = price × 100 when a sale price is lower.
import fs from "node:fs";
import path from "node:path";

const EXPECTED_PRODUCTS = 23;
const EXPECTED_VARIANTS = 347;

const args = process.argv.slice(2);
const anyCount = args.includes("--any-count");
const [enPath, ruPath, kzPath] = args.filter((a) => !a.startsWith("--"));
if (!enPath || !ruPath || !kzPath) {
  console.error("Usage: node scripts/search/fixture-from-feed.mjs <en.xml> <ru.xml> <kz.xml> [--any-count]");
  process.exit(1);
}

const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&")
    .trim();

function parseFeed(file) {
  const xml = fs.readFileSync(file, "utf8");
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, body]) => {
    const tag = (name) => {
      const m = body.match(new RegExp(`<g:${name}>([\\s\\S]*?)</g:${name}>`));
      return m ? decode(m[1]) : null;
    };
    return {
      id: tag("id"),
      group: tag("item_group_id"),
      title: tag("title") ?? "",
      size: tag("size"),
      color: tag("color"),
      type: tag("product_type"),
      availability: tag("availability"),
      price: tag("price"),
      salePrice: tag("sale_price"),
      image: tag("image_link"),
    };
  });
}

/** "(010-11251-9P)" style SKU parentheticals add noise ("9" would look like a model number). */
const stripSkus = (s) => s.replace(/\s*\((?:\d{3}-[0-9A-Z]{4,5}-[0-9A-Z]{2,3})\)/g, "").trim();
const tidy = (s) => s.replace(/[\s,–\-]+$/u, "").replace(/^[\s,–\-]+/u, "").trim();
const minor = (price) => (price ? Math.round(Number.parseFloat(price) * 100) : null);
const slugify = (s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function longestCommonRun(names) {
  const lists = names.map((n) => n.split(/\s+/).filter(Boolean));
  const [first, ...rest] = lists;
  let best = [];
  for (let i = 0; i < first.length; i++) {
    for (let j = first.length; j > i + best.length; j--) {
      const run = first.slice(i, j).join(" ");
      if (rest.every((l) => ` ${l.join(" ")} `.includes(` ${run} `))) {
        best = first.slice(i, j);
        break;
      }
    }
  }
  return tidy(best.join(" "));
}

function mostFrequent(values) {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))[0][0];
}

/** ru/kz title → product name: cut where the size or (a leading part of) the colour starts. */
function cutLocalTitle(item) {
  const title = stripSkus(item.title);
  let cut = title.length;
  if (item.size) {
    const i = title.indexOf(item.size);
    if (i > 0) cut = Math.min(cut, i);
  }
  if (item.color) {
    const words = item.color.split(/\s+/);
    for (let n = words.length; n >= 1; n--) {
      const i = title.indexOf(words.slice(0, n).join(" "));
      if (i > 0) {
        cut = Math.min(cut, i);
        break;
      }
    }
  }
  return tidy(title.slice(0, cut)) || tidy(title);
}

const enItems = parseFeed(enPath);
const local = { ru: new Map(parseFeed(ruPath).map((i) => [i.id, i])), kk: new Map(parseFeed(kzPath).map((i) => [i.id, i])) };

const groups = new Map();
for (const item of enItems) {
  if (!item.group || !item.id) throw new Error(`Item without id/item_group_id: ${item.title}`);
  if (!groups.has(item.group)) groups.set(item.group, []);
  groups.get(item.group).push(item);
}

function categoriesFor(enType, localTypes) {
  if (!enType) return [];
  const en = enType.split(" > ").map((s) => s.trim());
  const levels = Object.fromEntries(
    Object.entries(localTypes).map(([loc, t]) => {
      const parts = t ? t.split(" > ").map((s) => s.trim()) : [];
      return [loc, parts.length === en.length ? parts : en];
    }),
  );
  return en.map((name, i) => ({
    slug: en.slice(0, i + 1).map(slugify).join("-"),
    names: { en: name, ru: levels.ru[i], kk: levels.kk[i] },
  }));
}

const docs = [...groups.entries()].map(([code, items]) => {
  const enName = longestCommonRun(items.map((i) => stripSkus(i.title).split(" – ")[0])) || mostFrequent(items.map((i) => tidy(i.title.split(" – ")[0])));
  const names = { en: enName, ru: enName, kk: enName };
  const localTypes = { ru: null, kk: null };
  for (const loc of ["ru", "kk"]) {
    const present = items.map((i) => local[loc].get(i.id)).filter(Boolean);
    if (present.length) {
      names[loc] = mostFrequent(present.map(cutLocalTitle));
      localTypes[loc] = present[0].type;
    }
  }
  const enType = items[0].type;
  const variants = items
    .map((item) => {
      const labels = new Set();
      const add = (v) => {
        const t = v && tidy(stripSkus(v));
        if (t) labels.add(t);
      };
      add(item.size);
      add(item.color);
      const suffix = item.title.includes(" – ") ? item.title.slice(item.title.indexOf(" – ") + 3) : "";
      for (const part of stripSkus(suffix).split(/,\s*| – | - /)) add(part);
      for (const loc of ["ru", "kk"]) {
        const li = local[loc].get(item.id);
        if (li) {
          add(li.size);
          add(li.color);
        }
      }
      const price = minor(item.price);
      const sale = minor(item.salePrice);
      const onSale = sale !== null && price !== null && sale < price;
      return {
        sku: item.id,
        labels: [...labels],
        amountMinor: onSale ? sale : (price ?? 0),
        compareAtMinor: onSale ? price : null,
        available: item.availability === "in_stock",
        image: item.image || null,
      };
    })
    .sort((a, b) => a.sku.localeCompare(b.sku));
  return {
    productId: code,
    productCode: code,
    kind: /Bands|Straps|Bracelets/.test(enType ?? "") ? "accessory" : "device",
    names,
    family: null,
    categories: categoriesFor(enType, localTypes),
    words: { en: [], ru: [], kk: [] },
    variants,
  };
});
docs.sort((a, b) => a.productCode.localeCompare(b.productCode));

const variantCount = docs.reduce((n, d) => n + d.variants.length, 0);
console.log(`${docs.length} products, ${variantCount} variants`);
if (!anyCount && (docs.length !== EXPECTED_PRODUCTS || variantCount !== EXPECTED_VARIANTS)) {
  throw new Error(`Expected ${EXPECTED_PRODUCTS} products / ${EXPECTED_VARIANTS} variants (feed of 2026-12-04); pass --any-count to accept a newer feed`);
}

const out = path.resolve(import.meta.dirname, "../../tests/fixtures/search-docs.json");
fs.writeFileSync(out, `${JSON.stringify(docs, null, 2)}\n`);
console.log(`Wrote ${path.relative(process.cwd(), out)}`);
