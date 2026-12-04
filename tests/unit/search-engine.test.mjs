// Smart search engine on real catalogue data: tests/fixtures/search-docs.json is generated from the public Google
// Merchant feeds of 2026-12-04 by scripts/search/fixture-from-feed.mjs (23 products, 347 variants). No network here.
import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import { buildSearchIndex, searchIndex } from "../../src/lib/search/engine.ts";

const docs = JSON.parse(fs.readFileSync(new URL("../fixtures/search-docs.json", import.meta.url), "utf8"));
const index = buildSearchIndex(docs);
const byCode = new Map(docs.map((d) => [d.productCode, d]));

const FENIX9PRO = "1953727";
const FENIX8 = "1228171";
const FR970 = "1462801";
const FR570 = "1463821";
const FR70 = "1941179";

const search = (q, locale = "en", limit = 8) => searchIndex(index, q, locale, limit);
const codes = (q, locale, limit) => search(q, locale, limit).hits.map((h) => h.productCode);
const variant = (code, sku) => byCode.get(code).variants.find((v) => v.sku === sku);
const hitFor = (q, code) => search(q).hits.find((h) => h.productCode === code);

test("fixture: the real feed of 2026-12-04, 23 products / 347 variants, bands are accessories", () => {
  assert.equal(docs.length, 23);
  assert.equal(docs.reduce((n, d) => n + d.variants.length, 0), 347);
  assert.equal(byCode.get(FENIX9PRO).names.en, "fēnix 9 Pro");
  assert.equal(byCode.get(FENIX9PRO).variants.length, 33);
  const bandVariants = docs.filter((d) => d.categories.some((c) => c.slug === "bands")).reduce((n, d) => n + d.variants.length, 0);
  assert.equal(bandVariants, 194);
  for (const d of docs.filter((d) => d.categories.some((c) => c.slug === "bands"))) assert.equal(d.kind, "accessory");
});

test("A1: every spelling, script and case of fēnix 9 Pro finds it first", () => {
  for (const q of ["fenix 9 pro", "fēnix 9 pro", "FENIX9 PRO", "феникс 9 про", "феникс 9 pro", "fenix 9 про"]) {
    assert.equal(codes(q)[0], FENIX9PRO, q);
  }
});

test("A2: one row per product; option words pick a variant, absent options do not disqualify", () => {
  for (const q of ["fenix 9 pro", "fenix 9 pro amoled solar", "fenix 9 pro 43mm", "fenix 9 pro 42mm"]) {
    assert.equal(codes(q, "en", 48).filter((c) => c === FENIX9PRO).length, 1, q);
    assert.equal(new Set(codes(q, "en", 48)).size, codes(q, "en", 48).length, `${q}: duplicate products`);
  }
  for (const q of ["fenix 9 pro 43mm", "fenix 9 pro 43 мм"]) {
    const hit = hitFor(q, FENIX9PRO);
    assert.ok(hit.sku, q);
    assert.ok(variant(FENIX9PRO, hit.sku).labels.includes("43 mm"), `${q}: ${hit.sku}`);
  }
  const solar = hitFor("fenix 9 pro amoled solar", FENIX9PRO);
  assert.ok(solar.sku, "amoled solar picks a variant");
  assert.ok(variant(FENIX9PRO, solar.sku).labels.includes("Solar"), solar.sku);
  assert.equal(hitFor("fenix 9 pro 42mm", FENIX9PRO).sku, null);
  assert.equal(hitFor("fenix 9 pro", FENIX9PRO).sku, null);

  const f8 = hitFor("fenix 8 51mm solar", FENIX8);
  assert.ok(f8?.sku);
  const labels = variant(FENIX8, f8.sku).labels;
  assert.ok(labels.includes("51 mm") && labels.includes("Solar"), labels.join(" | "));
});

test("A2: a picked variant brings its own price, image and availability", () => {
  const hit = hitFor("fenix 9 pro 43mm", FENIX9PRO);
  const v = variant(FENIX9PRO, hit.sku);
  assert.equal(hit.amountMinor, v.amountMinor);
  assert.equal(hit.compareAtMinor, v.compareAtMinor);
  assert.equal(hit.image, v.image);
  assert.equal(hit.available, v.available);
  assert.equal(hit.kind, "device");
});

test("A3: small typos still find the model", () => {
  assert.equal(codes("fenx 8")[0], FENIX8);
  assert.equal(codes("forrunner 970")[0], FR970);
});

test("A4 / numbers do not fuzz: watches before bands, model numbers exact", () => {
  const fenix = codes("fenix", "en", 48);
  const firstBand = fenix.findIndex((c) => byCode.get(c).kind === "accessory");
  for (const code of [FENIX9PRO, FENIX8]) {
    assert.ok(fenix.includes(code), code);
    if (firstBand >= 0) assert.ok(fenix.indexOf(code) < firstBand, `${code} after a band`);
  }
  const fenix9 = codes("fenix 9", "en", 48);
  assert.equal(fenix9[0], FENIX9PRO);
  assert.ok(!fenix9.includes(FENIX8));
  const fr970 = codes("forerunner 970", "en", 48);
  assert.equal(fr970[0], FR970);
  assert.ok(!fr970.includes(FR70) && !fr970.includes(FR570));
  assert.equal(codes("forerunner 70")[0], FR70);
  // "22" must not fold to "2" (Tacx FLUX 2) and "20" bands must not answer "22".
  const qf22 = codes("quickfit 22 black", "en", 48);
  assert.ok(qf22.length > 0);
  for (const c of qf22) assert.match(byCode.get(c).names.en, /22/, c);
});

test("as-you-type: a number typed last (no trailing space) may match as a prefix; otherwise numbers stay exact", () => {
  assert.equal(codes("forerunner 97")[0], FR970);
  assert.equal(codes("forerunner 7")[0], FR70);
  const fenix9 = codes("fenix 9", "en", 48);
  assert.equal(fenix9[0], FENIX9PRO);
  assert.ok(!fenix9.includes(FENIX8));
  assert.ok(!codes("forerunner 97 ", "en", 48).includes(FR970), "a trailing space ends the number");
  assert.ok(!codes("forerunner 97 gps", "en", 48).includes(FR970), "a following word ends the number");
  assert.ok(!codes("fenix 9 ", "en", 48).includes(FENIX8));
  assert.equal(codes("fenix 9 ")[0], FENIX9PRO);
});

test("garmin is optional, but alone it still matches", () => {
  assert.equal(codes("garmin fenix 9 pro")[0], FENIX9PRO);
  assert.ok(search("garmin").hits.length > 0);
});

test("locale: names come back in the requested language", () => {
  const ru = search("fenix", "ru", 5).hits;
  assert.ok(ru.length > 0);
  for (const h of ru) assert.equal(h.name, byCode.get(h.productCode).names.ru);
  // fēnix 9 Pro has a real Russian name, so the check above is not vacuous.
  assert.notEqual(byCode.get(FENIX9PRO).names.ru, byCode.get(FENIX9PRO).names.en);
  assert.ok(ru.some((h) => h.productCode === FENIX9PRO && /[а-я]/i.test(h.name)));
  const kk = search("феникс 9 про", "kk", 5).hits;
  assert.equal(kk[0].name, byCode.get(FENIX9PRO).names.kk);
});

test("completions for a prefix list fēnix model names (≤ 5, distinct)", () => {
  const { completions } = search("fen");
  assert.ok(completions.includes("fēnix 8"), completions.join(" | "));
  assert.ok(completions.includes("fēnix 9 Pro"), completions.join(" | "));
  assert.ok(completions.length <= 5);
  assert.equal(new Set(completions).size, completions.length);
  assert.equal(search("fen", "ru").completions.includes(byCode.get(FENIX9PRO).names.ru), true);
});

test("family: matches as a field and completes a prefix even when names fill the list (synthetic docs)", () => {
  const doc = (code, name, family, kind = "device") => ({
    productId: code,
    productCode: code,
    kind,
    names: { en: name, ru: name, kk: name },
    family,
    categories: [],
    words: { en: [], ru: [], kk: [] },
    variants: [{ sku: `${code}-1`, labels: [], amountMinor: 100, compareAtMinor: null, available: true, image: null }],
  });
  const idx = buildSearchIndex([
    doc("a1", "Alpha 1", "fēnix"),
    ...["Fenway", "Fenrir", "Fennel", "Fender", "Fenland", "Fenton"].map((n, i) => doc(`f${i}`, n, null)),
  ]);
  assert.deepEqual(searchIndex(idx, "fenix", "en", 8).hits.map((h) => h.productCode), ["a1"]);
  const { completions } = searchIndex(idx, "fen", "en", 8);
  assert.ok(completions.includes("fēnix"), completions.join(" | "));
  assert.ok(completions.length <= 5);
});

test("categories whose names match every query word (≤ 3, localized)", () => {
  assert.deepEqual(search("running").categories[0], { slug: "smartwatches-running", name: "Running" });
  assert.deepEqual(search("running", "ru").categories[0], { slug: "smartwatches-running", name: "Бег" });
  assert.ok(search("смарт часы").categories.some((c) => c.slug === "smartwatches"));
  assert.ok(search("bands").categories.length <= 3);
  assert.deepEqual(search("fenix 9 pro").categories, []);
});

test("SKU and product code typed exactly find their product (the SKU also picks the variant)", () => {
  const bySku = search("010-04335-15").hits[0];
  assert.equal(bySku.productCode, FENIX9PRO);
  assert.equal(bySku.sku, "010-04335-15");
  assert.equal(search("1228171").hits[0].productCode, FENIX8);
});

test("limit caps the hits and query echoes back", () => {
  assert.ok(search("bands", "en", 2).hits.length <= 2);
  assert.equal(search("fenix", "en", 8).query, "fenix");
});

test("T1.4: empty or garbage queries return valid empty-ish responses and never throw", () => {
  for (const q of ["", "   ", "!!!", "🙂", "a".repeat(500), "' OR 1=1 --", "\u0000​", "9".repeat(300)]) {
    const res = search(q);
    assert.ok(Array.isArray(res.hits) && Array.isArray(res.completions) && Array.isArray(res.categories), q);
    for (const h of res.hits) assert.ok(byCode.has(h.productCode), q);
  }
  for (const q of ["", "   ", "!!!", "🙂"]) assert.equal(search(q).hits.length, 0, JSON.stringify(q));
});

test("T1.4: 1,000 queries over 20× the fixture (~460 products / ~7,000 variants) average < 2 ms", () => {
  const big = [];
  for (let i = 0; i < 20; i++) {
    for (const d of docs) {
      big.push({ ...d, productId: `${d.productId}-${i}`, productCode: `${d.productCode}${i}`, variants: d.variants.map((v) => ({ ...v, sku: `${v.sku}-${i}` })) });
    }
  }
  const bigIndex = buildSearchIndex(big);
  const queries = ["fenix 9 pro 43mm", "феникс", "forrunner 970", "fen", "quickfit 22 black", "venu 4", "instinct crossover amoled", "garmin", "bands", "a"];
  for (const q of queries) searchIndex(bigIndex, q, "en", 8); // warm up
  const start = performance.now();
  for (let i = 0; i < 1000; i++) searchIndex(bigIndex, queries[i % queries.length], "en", 8);
  const avg = (performance.now() - start) / 1000;
  assert.ok(avg < 2, `average ${avg.toFixed(3)} ms`);
});
