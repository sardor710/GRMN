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

const MARQ = "1962389";
const VENU4 = "1613801";
const VENUX1 = "1510465";
const INSTINCT = "1800201";
const VIVOACTIVE6 = "1555457";
const FORERUNNERS = [FR970, FR570, FR70, "886785"];
const hasLabel = (code, sku, re) => variant(code, sku).labels.some((l) => re.test(l));

test("fix 1: a size typed without mm steers the variant and never hides the product", () => {
  const f43 = hitFor("fenix 9 pro 43", FENIX9PRO);
  assert.ok(f43?.sku, "fenix 9 pro 43");
  assert.ok(variant(FENIX9PRO, f43.sku).labels.includes("43 mm"), f43.sku);
  assert.equal(codes("fenix 9 pro 4")[0], FENIX9PRO);
  assert.equal(codes("fenix 9 pro 47")[0], FENIX9PRO);
  assert.equal(codes("fenix 9 pro 43m")[0], FENIX9PRO);
  assert.ok(variant(FENIX9PRO, hitFor("fenix 9 pro 43m", FENIX9PRO).sku).labels.includes("43 mm"));
  const f8 = hitFor("fenix 8 51", FENIX8);
  assert.equal(codes("fenix 8 51")[0], FENIX8);
  assert.ok(variant(FENIX8, f8.sku).labels.includes("51 mm"), f8.sku);
  const fr970 = codes("forerunner 970", "en", 48);
  assert.equal(fr970[0], FR970);
  assert.ok(!fr970.includes(FR70));
});

test("fix 2: a category query ranks that category's products first (no device boost)", () => {
  for (const q of ["bands", "band"]) {
    const top3 = search(q).hits.slice(0, 3);
    assert.ok(top3.some((h) => h.kind === "accessory"), `${q}: ${top3.map((h) => h.name).join(" | ")}`);
  }
  const fenix = codes("fenix", "en", 48);
  const firstBand = fenix.findIndex((c) => byCode.get(c).kind === "accessory");
  if (firstBand >= 0) for (const c of [FENIX9PRO, FENIX8]) assert.ok(fenix.indexOf(c) < firstBand);
});

test("fix 3: no typo fan-out from an existing word; fuzzy label matches do not pick variants", () => {
  for (const h of search("marq", "en", 48).hits) if (h.productCode !== MARQ) assert.equal(h.sku, null, `${h.name} ${h.sku}`);
  const dark = search("dark", "en", 48).hits;
  assert.ok(dark.length > 0);
  assert.notEqual(dark[0].productCode, MARQ);
  for (const h of dark) {
    if (byCode.get(h.productCode).variants.some((v) => v.labels.some((l) => /\bdark\b/i.test(l)))) {
      assert.ok(h.sku && hasLabel(h.productCode, h.sku, /\bdark\b/i), `${h.name} ${h.sku}`);
    }
  }
});

test("fix 4: Cyrillic кв meets Latin qu", () => {
  assert.match(byCode.get(codes("квик фит 22")[0]).names.en, /QuickFit 22/);
  assert.match(byCode.get(codes("quickfit 22")[0]).names.en, /QuickFit 22/);
});

test("regression probes (real data)", () => {
  const first = [
    ["форераннер 970", FR970],
    ["венү 4", VENU4],
    ["вену 4", VENU4],
    ["инстинкт", INSTINCT],
    ["вену х1", VENUX1],
    ["vivo active 6", VIVOACTIVE6],
  ];
  for (const [q, code] of first) assert.equal(codes(q)[0], code, q);
  for (const q of ["fen", "фен"]) {
    const top = codes(q).slice(0, 2);
    assert.deepEqual([...top].sort(), [FENIX8, FENIX9PRO].sort(), q);
  }
  for (const q of ["forer", "форе"]) {
    const top = codes(q).slice(0, 4);
    assert.deepEqual([...top].sort(), [...FORERUNNERS].sort(), q);
  }
  assert.match(byCode.get(codes("квикфит 22")[0]).names.en, /QuickFit 22/);
  const pro = hitFor("fenix 8 pro", FENIX8);
  assert.ok(pro?.sku && variant(FENIX8, pro.sku).labels.includes("Pro"), pro?.sku);
  const inreach = hitFor("fenix 9 pro inreach", FENIX9PRO);
  assert.ok(inreach?.sku && variant(FENIX9PRO, inreach.sku).labels.includes("inReach Connectivity"), inreach?.sku);
  for (const q of ["fenix 7", "edge 1050"]) assert.equal(search(q).hits.length, 0, q);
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

test("T1.4: 1,000 queries over 20× the fixture (~460 products / ~7,000 variants) average < 5 ms (2 ms budget, 5 ms ceiling against CI load)", () => {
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
  assert.ok(avg < 5, `average ${avg.toFixed(3)} ms`);
});

// Final review C1: AI search words (admin "Search words", generated per product) must not switch typo tolerance off for
// other products, nor stop option words from picking a variant when the words repeat them.
const SIBLING_WORDS = {
  [FENIX9PRO]: {
    en: ["fenix 9 pro", "fenix9pro", "fenx", "phoenix", "fenix 9 pro 43 mm", "amoled", "solar", "smartwatch", "gps watch"],
    ru: ["феникс 9 про", "умные часы", "часы для бега", "ремешок"],
    kk: ["феникс", "смарт сағат"],
  },
  [FENIX8]: { en: ["fenix 8", "fenix8", "fenics", "feniks", "amoled", "solar", "fenix 8 pro", "smartwatch"], ru: ["феникс 8", "смарт часы"], kk: ["феникс 8"] },
  [FR970]: { en: ["forerunner 970", "fr970", "fr 970", "forrunner", "foreruner", "running watch"], ru: ["форераннер 970", "часы для бега"], kk: ["форераннер"] },
};
const wordsDocs = docs.map((d) => (SIBLING_WORDS[d.productCode] ? { ...d, words: SIBLING_WORDS[d.productCode] } : d));
const wordsIndex = buildSearchIndex(wordsDocs);
const wsearch = (q, locale = "en", limit = 8) => searchIndex(wordsIndex, q, locale, limit);
const wcodes = (q, locale, limit) => wsearch(q, locale, limit).hits.map((h) => h.productCode);
const whit = (q, code) => wsearch(q, "en", 48).hits.find((h) => h.productCode === code);

test("C1a: one product's misspelt search word does not switch typo matching off for the others", () => {
  assert.equal(wcodes("fenx 8")[0], FENIX8);
  assert.equal(wcodes("forrunner 265")[0], "886785");
  assert.equal(wcodes("forrunner 570")[0], FR570);
  assert.equal(wcodes("forrunner 70")[0], FR70);
  assert.equal(wcodes("forrunner 970")[0], FR970);
  // A real name word still does not fan out to its typo neighbours.
  for (const h of wsearch("marq", "en", 48).hits) if (h.productCode !== MARQ) assert.equal(h.sku, null, `${h.name} ${h.sku}`);
});

test("C1b: option words pick the variant even when the product's search words repeat them", () => {
  const f43 = whit("fenix 9 pro 43mm", FENIX9PRO);
  assert.ok(f43?.sku && variant(FENIX9PRO, f43.sku).labels.includes("43 mm"), f43?.sku);
  for (const [q, label] of [["fenix 8 solar", "Solar"], ["fenix 8 amoled", "AMOLED"], ["fenix 8 pro", "Pro"]]) {
    const hit = whit(q, FENIX8);
    assert.ok(hit?.sku && variant(FENIX8, hit.sku).labels.includes(label), `${q}: ${hit?.sku}`);
  }
  const solar = whit("fenix 9 pro amoled solar", FENIX9PRO);
  assert.ok(solar?.sku && variant(FENIX9PRO, solar.sku).labels.includes("Solar"), solar?.sku);
  // A word of the product's name never steers ("Pro" is also a label on 4 of fēnix 9 Pro's 33 variants).
  assert.equal(whit("fenix 9 pro", FENIX9PRO).sku, null);
  assert.equal(whit("fenix 9 pro 42mm", FENIX9PRO).sku, null);
  assert.equal(hitFor("fenix 9 pro", FENIX9PRO).sku, null);
});

test("C1: A1–A4 still hold with search words in the index", () => {
  for (const q of ["fenix 9 pro", "fēnix 9 pro", "FENIX9 PRO", "феникс 9 про", "феникс 9 pro", "fenix 9 про"]) assert.equal(wcodes(q)[0], FENIX9PRO, q);
  assert.equal(wcodes("fenix 9", "en", 48)[0], FENIX9PRO);
  assert.ok(!wcodes("fenix 9", "en", 48).includes(FENIX8));
  const fr970 = wcodes("forerunner 970", "en", 48);
  assert.equal(fr970[0], FR970);
  assert.ok(!fr970.includes(FR70) && !fr970.includes(FR570));
});

// Final review I2: work per query is bounded — only the first 8 query words count, and typo matching is off past 5.
test("I2: only the first 8 query words count (extra words cannot sink a match)", () => {
  const q = "fenix 9 pro 43mm solar dark gray inreach qzxw vbnm jkqz xwvb qjzx wqkv";
  assert.ok(q.length <= 100);
  const hit = searchIndex(index, q, "en", 8).hits.find((h) => h.productCode === FENIX9PRO);
  assert.ok(hit, "fēnix 9 Pro found from its first 8 words");
});

test("I2: typo matching is off for queries of more than 5 words", () => {
  // 4 of 6 words needed: "pro solar dark" are exact, "fenx" would be the 4th only as a typo.
  assert.ok(!codes("fenx pro solar dark qzxw vbnm", "en", 48).includes(FENIX9PRO));
  assert.ok(codes("fenx pro solar dark qzxw", "en", 48).includes(FENIX9PRO), "5 words keep typo matching");
});

test("I2: a 100-character, 14-junk-word query over 20× the fixture (with a large search-word vocabulary) averages < 5 ms", () => {
  // Seeded pseudo-random search words: a realistic, large vocabulary is what made typo matching expensive.
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const word = (alphabet, min, span) => Array.from({ length: min + Math.floor(rnd() * span) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
  const latinPool = Array.from({ length: 5000 }, () => word("abcdefghijklmnoprstuvz", 4, 6));
  const cyrPool = Array.from({ length: 5000 }, () => word("абвгдежзиклмнопрстуфхцчшя", 5, 5));
  const pick = (pool) => pool[Math.floor(rnd() * pool.length)];
  const big = [];
  for (let i = 0; i < 20; i++) {
    for (const d of docs) {
      const words = { en: Array.from({ length: 25 }, () => `${pick(latinPool)} ${pick(latinPool)}`), ru: Array.from({ length: 25 }, () => `${pick(cyrPool)} ${pick(cyrPool)}`), kk: [] };
      big.push({ ...d, productId: `${d.productId}-${i}`, productCode: `${d.productCode}${i}`, words, variants: d.variants.map((v) => ({ ...v, sku: `${v.sku}-${i}` })) });
    }
  }
  const bigIndex = buildSearchIndex(big);
  const q = "abcdefg hijklmn opqrst uvwxyz bcdefg hijklm nopqrs tuvwxy zabcde fghijk lmnopq rstuvw xyzabc defghi";
  assert.equal(q.split(" ").length, 14);
  assert.ok(q.length >= 99 && q.length <= 100, String(q.length));
  for (let i = 0; i < 20; i++) searchIndex(bigIndex, q, "en", 8);
  const start = performance.now();
  for (let i = 0; i < 200; i++) searchIndex(bigIndex, q, "en", 8);
  const avg = (performance.now() - start) / 200;
  assert.ok(avg < 5, `average ${avg.toFixed(3)} ms`);
});

test("m1: a one-letter query word never picks a variant and never matches a category", () => {
  for (const q of ["v", "w"]) for (const h of search(q, "en", 48).hits) assert.equal(h.sku, null, `${q}: ${h.name} ${h.sku}`);
  for (const q of ["f", "s"]) assert.deepEqual(search(q).categories, [], q);
  assert.deepEqual(search("running").categories[0], { slug: "smartwatches-running", name: "Running" });
  // A bare size typed one digit at a time still steers ("fenix 9 pro 4" is covered above).
  assert.ok(variant(FENIX9PRO, hitFor("fenix 9 pro 43", FENIX9PRO).sku).labels.includes("43 mm"));
});

test("m2: shopping words are optional; two words typed apart meet a joined name", () => {
  for (const q of ["феникс купить", "fenix цена", "купить fenix 9 pro", "fenix price", "buy fenix", "fenix cost", "феникс стоимость", "феникс сатып алу", "феникс баға"]) {
    assert.ok([FENIX9PRO, FENIX8].includes(codes(q)[0]), `${q}: ${codes(q)[0]}`);
  }
  assert.equal(codes("купить fenix 9 pro")[0], FENIX9PRO);
  for (const q of ["quick fit 22", "квик фит 22", "квик фит", "quick fi"]) assert.match(byCode.get(codes(q)[0]).names.en, /QuickFit/, q);
  assert.match(byCode.get(codes("quick fit 22")[0]).names.en, /QuickFit 22/);
  assert.equal(codes("instinct crossover")[0], INSTINCT);
  assert.equal(codes("vivo active 6")[0], VIVOACTIVE6);
});

test("m5: a single word must match a product field, not only an option label by a typo", () => {
  assert.ok(!codes("tactix", "en", 48).includes(INSTINCT), codes("tactix", "en", 48).join(","));
  assert.ok(codes("tactical", "en", 48).includes(INSTINCT));
  assert.ok(search("dark", "en", 48).hits.length > 0);
  assert.ok(search("bands").hits.length > 0);
});

// Staging repair (real DB copy, real AI words): display names carry ®/™, families are set, and the AI put band /
// strap / charger words on watches. This copy reproduces that shape (words reconstructed from the staging report).
const LILY = "1196650";
const QF22 = "553030";
const QF22STRAPS = "610842";
const FR265 = "886785";
const STAGING = {
  [FENIX9PRO]: { name: "fēnix® 9 Pro", family: "fēnix 9", words: { en: ["fenix 9 pro", "running watch", "smartwatch"], ru: ["феникс 9 про", "часы для бега", "умные часы"], kk: ["феникс", "жүгіруге арналған сағат"] } },
  [FENIX8]: { name: "fēnix® 8", family: "fēnix 8", words: { en: ["fenix 8", "running watch", "smartwatch"], ru: ["феникс 8", "часы для бега", "умные часы"], kk: ["феникс 8"] } },
  [FR970]: { name: "Forerunner® 970", family: "Forerunner 970", words: { en: ["fr970", "running watch"], ru: ["форераннер 970", "часы для бега"], kk: ["жүгіруге арналған сағат"] } },
  [INSTINCT]: { name: "Instinct® Crossover AMOLED", family: "Instinct Crossover", words: { en: ["instinct"], ru: ["инстинкт"], kk: [] } },
  [LILY]: { name: "Lily® 2 Active", family: null, words: { en: ["lily 2 active", "watch band", "strap", "silicone band", "smartwatch"], ru: ["лили 2 актив", "ремешок", "силиконовый ремешок", "зарядка", "умные часы"], kk: ["лили", "сағат бауы", "зарядтағыш", "смарт сағат"] } },
  [MARQ]: { name: "MARQ® Adventurer (Gen 3)", family: "MARQ Adventurer (Gen 3)", words: { en: ["marq", "strap", "luxury watch"], ru: ["марк", "ремешок", "умные часы"], kk: ["сағат бауы"] } },
  [VENUX1]: { name: "Venu® X1", family: null, words: { en: ["venu x1", "strap"], ru: ["вену х1", "ремешок", "умные часы"], kk: ["сағат бауы"] } },
  [VIVOACTIVE6]: { name: "vívoactive® 6", family: null, words: { en: ["vivoactive 6", "strap"], ru: ["вивоактив 6", "ремешок"], kk: ["сағат бауы"] } },
  [FR265]: { name: "Forerunner® 265", family: "Forerunner 265", words: { en: ["fr265", "strap", "running watch"], ru: ["форераннер 265", "ремешок", "часы для бега"], kk: ["сағат бауы"] } },
  [QF22]: { name: "QuickFit® 22 Watch Bands", family: "QuickFit 22 Watch Bands", words: { en: ["quickfit 22", "watch band", "strap", "garmin band"], ru: ["ремешок для часов", "ремешок гармин", "сменный ремешок"], kk: ["сағат бауы", "білезік"] } },
  "552261": { name: "QuickFit® 20 Watch Bands", family: "QuickFit 20 Watch Bands", words: { en: ["quickfit 20", "watch band", "strap"], ru: ["ремешок для часов"], kk: ["сағат бауы"] } },
  "552881": { name: "Quick Release Bands (20 mm)", family: null, words: { en: ["quick release", "watch band", "garmin band"], ru: ["ремешок гармин"], kk: ["сағат бауы"] } },
  [QF22STRAPS]: { name: "QuickFit® 22 Watch Straps", family: "QuickFit 22 Watch Straps", words: { en: ["marq strap"], ru: ["ремешок марк"], kk: ["сағат бауы"] } },
};
const stagingDocs = docs.map((d) => {
  const s = STAGING[d.productCode];
  return s ? { ...d, names: { en: s.name, ru: s.name, kk: s.name }, family: s.family, words: s.words } : d;
});
const stagingIndex = buildSearchIndex(stagingDocs);
const skind = (code) => byCode.get(code).kind;
const ssearch = (q, locale = "en", limit = 8) => searchIndex(stagingIndex, q, locale, limit);

test("staging S1: a strap query finds straps, not watches whose AI words mention straps", () => {
  for (const [q, locale] of [["ремешок", "ru"], ["strap", "en"], ["сағат бауы", "kk"]]) {
    const hits = ssearch(q, locale).hits;
    assert.equal(hits[0]?.kind, "accessory", `${q}: ${hits.map((h) => h.name).join(" | ")}`);
  }
  for (const [q, locale] of [["bands", "en"], ["band", "en"], ["ремешки", "ru"]]) {
    const hits = ssearch(q, locale).hits;
    assert.equal(hits[0]?.kind, "accessory", `${q}: ${hits.map((h) => h.name).join(" | ")}`);
  }
  // No accessory word in the query: watches keep the device boost even when they match only through search words,
  // although band names say "Watch Bands" (review of the staging repair: "watch" listed bands first).
  for (const [q, locale] of [["watch", "en"], ["garmin watch", "en"], ["smartwatch", "en"], ["часы", "ru"], ["garmin", "en"]]) {
    const hits = ssearch(q, locale).hits;
    assert.equal(hits[0]?.kind, "device", `${q}: ${hits.map((h) => h.name).join(" | ")}`);
  }
  // Device-first still holds where devices match by name.
  const fenix = ssearch("fenix", "en", 48).hits;
  assert.equal(fenix[0].kind, "device");
  assert.equal(fenix[1].kind, "device");
  const run = ssearch("часы для бега", "ru").hits;
  assert.ok(run.length > 0);
  for (const h of run) assert.equal(skind(h.productCode), "device", h.name);
  // Label-only option queries keep their order (the boost is off only when every match is a search word).
  assert.deepEqual(ssearch("solar", "en", 8).hits.map((h) => h.productCode), search("solar", "en", 8).hits.map((h) => h.productCode));
});

test("staging S2: completions never repeat a name that differs only by ®/™ or spacing; series families stay", () => {
  const norm = (s) => s.toLowerCase().replace(/[®™©\s]/gu, "").normalize("NFD").replace(/\p{M}/gu, "");
  for (const [q, locale] of [["fenix", "en"], ["феникс", "ru"], ["forerunner 97", "en"], ["quick fit 22", "en"], ["fenix 9", "en"], ["marq", "en"], ["инстинкт", "ru"]]) {
    const { completions } = ssearch(q, locale);
    assert.equal(new Set(completions.map(norm)).size, completions.length, `${q}: ${completions.join(" | ")}`);
    assert.ok(completions.length <= 5);
  }
  const fenix = ssearch("fenix").completions;
  assert.ok(fenix.includes("fēnix® 8") && fenix.includes("fēnix® 9 Pro"), fenix.join(" | "));
  assert.ok(!fenix.includes("fēnix 8"), "the family equal to a name is dropped, the name wins");
  assert.ok(fenix.includes("fēnix 9"), "a series family that is only a prefix of a name stays");
  assert.deepEqual(ssearch("forerunner 97").completions, ["Forerunner® 970"]);
});
