// Smart search M3 (plan 2026-12-04): the search index loader, the per-process store and GET /api/search.
// T3.1 loadSearchDocs reads published products with an offer (names, ru/kk names, categories, variants with
// option labels incl. the ru/kk valueLabels overlay, image, search words) and classifies device/accessory with the
// serial rule. T3.2 the store (globalThis.__grmnSearchIndex): build once, stale-while-revalidate, invalidated by
// admin saves, 503 SEARCH_WARMING before the first good build, last good index on later failures.
// T3.3 the public handler: validation, empty/garbage queries, rate limit, headers.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { startCatalogFixture, deviceCommand, simpleCommand, nextSerial } from "./catalog-helpers.mjs";

let fx, device, accessory, draft, loadSearchDocs, store;

/** 2 options × 2 values, all active and stocked. */
function twoByTwo(n) {
  const base = deviceCommand(n);
  return {
    ...base,
    name: `Synthetic Forerunner 97${n % 10} Watch`, family: "Forerunner", searchWords: { en: ["runwatch"], ru: ["бегочасы"] },
    options: [
      { ...base.options[0], values: base.options[0].values.slice(0, 2) },
      base.options[1],
    ],
    variants: [
      { id: "a", sku: `S3-${n}-43-B`, title: "43 mm Black", selections: { size: "s43", color: "black" }, price: "349995", stock: 4, status: "active", isDefault: true },
      { id: "b", sku: `S3-${n}-43-G`, title: "43 mm Gray", selections: { size: "s43", color: "gray" }, price: "349995", originalPrice: "399995", stock: 1, status: "active" },
      { id: "c", sku: `S3-${n}-47-B`, title: "47 mm Black", selections: { size: "s47", color: "black" }, price: "379995", stock: 2, status: "active" },
      { id: "d", sku: `S3-${n}-47-G`, title: "47 mm Gray", selections: { size: "s47", color: "gray" }, price: "379995", stock: 0, status: "active" },
    ],
  };
}

before(async () => {
  fx = await startCatalogFixture();
  ({ loadSearchDocs } = await import("../../src/server/search/index-load.ts"));
  store = await import("../../src/server/search/index-store.ts");
  device = await fx.catalog.saveProduct(fx.admin, twoByTwo(970));
  accessory = await fx.catalog.saveProduct(fx.admin, simpleCommand(nextSerial(), { name: "Synthetic QuickFit 22 band" }));
  await fx.q("UPDATE products SET serial_policy='none' WHERE public_key=$1", [accessory.id]);
  draft = await fx.catalog.saveProduct(fx.admin, simpleCommand(nextSerial(), { name: "Synthetic draft gadget", status: "draft" }));
  // RU overlay: product name and one option value label, keyed by the stored editor value id.
  const row = (await fx.q("SELECT id,legacy_content->'options' AS options FROM products WHERE public_key=$1", [device.id])).rows[0];
  const size = row.options.find(o => o.key === "case-size"), v43 = size.values.find(v => v.label === "43 mm");
  await fx.q("INSERT INTO product_translations(product_id,locale,content) VALUES($1,'ru',$2)", [row.id, JSON.stringify({ name: "Синтетик Форераннер 970", valueLabels: { [v43.id]: "43 мм" } })]);
}, { timeout: 180000 });
after(async () => { await fx?.stop(); }, { timeout: 45000 });

const docFor = (docs, publicKeyName) => docs.find(d => d.names.en === publicKeyName);

test("T3.1 loadSearchDocs: published products with offers only, kind from the serial rule", async () => {
  const docs = await loadSearchDocs(fx.database.pool);
  assert.equal(docs.length, 2, "device + accessory; the draft is excluded");
  assert.ok(!docs.some(d => d.names.en === "Synthetic draft gadget"));
  const dev = docFor(docs, device.name), acc = docFor(docs, "Synthetic QuickFit 22 band");
  assert.equal(dev.kind, "device");
  assert.equal(acc.kind, "accessory");
  assert.equal(dev.family, "Forerunner");
  assert.match(dev.productCode, /^\d+$/);
  assert.equal(dev.names.ru, "Синтетик Форераннер 970");
  assert.equal(dev.names.kk, device.name, "a missing translation falls back to English");
  assert.deepEqual(dev.words, { en: ["runwatch"], ru: ["бегочасы"], kk: [] });
  assert.deepEqual(acc.words, { en: [], ru: [], kk: [] });
  void draft;
});

test("T3.1 variants: labels incl. the ru overlay, amounts as numbers, compare-at, availability", async () => {
  const dev = docFor(await loadSearchDocs(fx.database.pool), device.name);
  assert.equal(dev.variants.length, 4);
  const v43g = dev.variants.find(v => v.sku.endsWith("43-G"));
  assert.ok(v43g.labels.includes("43 mm") && v43g.labels.includes("Gray"), JSON.stringify(v43g.labels));
  assert.ok(v43g.labels.includes("43 мм"), "the ru valueLabels overlay is indexed too");
  assert.equal(v43g.amountMinor, 34999500);
  assert.equal(v43g.compareAtMinor, 39999500);
  assert.equal(typeof v43g.available, "boolean");
  const v47g = dev.variants.find(v => v.sku.endsWith("47-G"));
  assert.equal(v47g.available, false);
  assert.equal(v47g.compareAtMinor, null);
  assert.ok(!v47g.labels.includes("43 мм"));
});

test("T3.1 categories: non-archived categories with ru/kk names (English fallback)", async () => {
  const cat = (await fx.q("SELECT id,key,slug,name FROM categories WHERE slug IS NOT NULL AND NOT archived ORDER BY key LIMIT 1")).rows[0];
  const archived = (await fx.q("SELECT id FROM categories WHERE slug IS NOT NULL AND id<>$1 ORDER BY key LIMIT 1", [cat.id])).rows[0];
  const product = (await fx.q("SELECT id FROM products WHERE public_key=$1", [accessory.id])).rows[0];
  await fx.q("INSERT INTO product_categories(product_id,category_id) VALUES($1,$2),($1,$3)", [product.id, cat.id, archived.id]);
  await fx.q("UPDATE categories SET archived=true WHERE id=$1", [archived.id]);
  await fx.q("INSERT INTO category_translations(category_id,locale,name) VALUES($1,'ru','Категория') ON CONFLICT (category_id,locale) DO UPDATE SET name=excluded.name", [cat.id]);
  try {
    const acc = docFor(await loadSearchDocs(fx.database.pool), "Synthetic QuickFit 22 band");
    assert.deepEqual(acc.categories, [{ slug: cat.slug, names: { en: cat.name, ru: "Категория", kk: cat.name } }]);
  } finally {
    await fx.q("DELETE FROM product_categories WHERE product_id=$1", [product.id]);
    await fx.q("UPDATE categories SET archived=false WHERE id=$1", [archived.id]);
  }
});

test("T3.1 prices: with an active automatic campaign, hits carry the card's selling and struck price", async () => {
  const row = (await fx.q("SELECT id FROM products WHERE public_key=$1", [device.id])).rows[0];
  const rule = "00000000-0000-4000-8000-00000000c0de";
  await fx.q("INSERT INTO price_adjustment_rules(id,name,kind,percentage_bps,scope,status) VALUES($1,'Search campaign','percentage',1000,'variants','active')", [rule]);
  await fx.q("INSERT INTO price_adjustment_variants(rule_id,variant_id) SELECT $1,id FROM product_variants WHERE product_id=$2", [rule, row.id]);
  try {
    const { createCatalogService } = await import("../../src/server/catalog/service.ts");
    const cards = (await createCatalogService({ pool: fx.database.pool }).listProducts({ market: "default", locale: "en", displayCurrency: "KZT" }, { limit: 50 })).items;
    const card = cards.find(c => c.publicKey === device.id);
    assert.ok(card.price.campaign, "the card shows the campaign");
    const { searchIndex, buildSearchIndex } = await import("../../src/lib/search/engine.ts");
    const docs = await loadSearchDocs(fx.database.pool);
    const hit = searchIndex(buildSearchIndex(docs), "forerunner", "en", 8).hits.find(h => h.name === device.name);
    assert.equal(hit.sku, null, "default variant, as the card");
    assert.equal(hit.amountMinor, Number(card.price.selling.amountMinor));
    assert.equal(hit.compareAtMinor, Number(card.price.compareAt.amountMinor));
    // Every variant: 10 % off the base, struck at max(base, stored compare-at).
    const dev = docFor(docs, device.name);
    const v43g = dev.variants.find(v => v.sku.endsWith("43-G"));
    assert.equal(v43g.amountMinor, 34999500 - 3499950);
    assert.equal(v43g.compareAtMinor, 39999500);
    const v47b = dev.variants.find(v => v.sku.endsWith("47-B"));
    assert.equal(v47b.amountMinor, 37999500 - 3799950);
    assert.equal(v47b.compareAtMinor, 37999500);
  } finally {
    await fx.q("UPDATE price_adjustment_rules SET status='archived' WHERE id=$1", [rule]);
  }
  const after = docFor(await loadSearchDocs(fx.database.pool), device.name).variants.find(v => v.sku.endsWith("47-B"));
  assert.equal(after.amountMinor, 37999500);
  assert.equal(after.compareAtMinor, null);
});

// ---------------------------------------------------------------- T3.2 store

const names = async (q) => {
  const { searchIndex } = await import("../../src/lib/search/engine.ts");
  return searchIndex(await store.getSearchIndex(), q, "en", 8).hits.map(h => h.name);
};

test("T3.2 store: first call builds; an admin unpublish is gone on the next search (invalidate)", async () => {
  store.resetSearchIndexForTests({ loader: () => loadSearchDocs(fx.database.pool) });
  assert.deepEqual(await names("quickfit"), ["Synthetic QuickFit 22 band"]);
  const loaded = await fx.catalog.getProduct(fx.admin, accessory.id);
  await fx.catalog.saveProduct(fx.admin, { ...loaded, status: "draft" });
  assert.deepEqual(await names("quickfit"), [], "unpublished product disappears right after the save");
  const again = await fx.catalog.getProduct(fx.admin, accessory.id);
  await fx.catalog.saveProduct(fx.admin, { ...again, status: "published", name: "Synthetic QuickFit 26 strap" });
  assert.deepEqual(await names("quickfit"), ["Synthetic QuickFit 26 strap"], "renamed on the next search");
});

test("T3.2 store: cached between calls, single-flight, background refresh after 60 s", async () => {
  let clock = 1_000_000, calls = 0, release;
  const docs = await loadSearchDocs(fx.database.pool);
  store.resetSearchIndexForTests({ now: () => clock, loader: async () => { calls++; if (calls > 1) await new Promise(r => { release = r; }); return docs; } });
  const [a, b] = await Promise.all([store.getSearchIndex(), store.getSearchIndex()]);
  assert.equal(a, b);
  assert.equal(calls, 1);
  clock += 59_000;
  assert.equal(await store.getSearchIndex(), a);
  assert.equal(calls, 1, "fresh within 60 s");
  clock += 2_000;
  assert.equal(await store.getSearchIndex(), a, "stale-while-revalidate: the old index is returned at once");
  assert.equal(await store.getSearchIndex(), a);
  assert.equal(calls, 2, "one background rebuild");
  release();
  await new Promise(r => setTimeout(r, 10));
  assert.notEqual(await store.getSearchIndex(), a, "the rebuilt index replaces it");
  assert.equal(calls, 2);
});

test("T3.2 store: an invalidate during a build is not lost when that build finishes", async () => {
  let calls = 0, release;
  const docs = await loadSearchDocs(fx.database.pool);
  store.resetSearchIndexForTests({ loader: async () => { calls++; if (calls === 2) await new Promise(r => { release = r; }); return docs; } });
  const first = await store.getSearchIndex();
  store.invalidateSearchIndex();
  const pending = store.getSearchIndex(); // build 2 (blocked) started before the next save
  await new Promise(r => setTimeout(r, 5));
  store.invalidateSearchIndex(); // a save commits while build 2 is in flight
  const later = store.getSearchIndex();
  release();
  const [p, l] = await Promise.all([pending, later]);
  assert.notEqual(p, first);
  assert.notEqual(l, first);
  assert.equal(calls, 3, "a newer build follows the save that landed mid-build");
  assert.equal(await store.getSearchIndex(), l, "the older build finishing last does not replace the newer index");
  assert.equal(calls, 3);
});

test("T3.2 store: a loader that throws on the first build → 503 SEARCH_WARMING", async () => {
  const errors = [], original = console.error;
  console.error = (...args) => errors.push(args.join(" "));
  try {
    store.resetSearchIndexForTests({ loader: async () => { throw new Error("connection refused postgres://secret@db"); } });
    await assert.rejects(store.getSearchIndex(), e => e.code === "SEARCH_WARMING" && e.status === 503);
    assert.ok(!errors.join("\n").includes("secret"), "driver details are never logged");
  } finally { console.error = original; }
});

test("T3.2 store: a loader that throws after a good build → the old results are still served, logged once per minute", async () => {
  let clock = 5_000_000, fail = false;
  const docs = await loadSearchDocs(fx.database.pool), errors = [], original = console.error;
  console.error = (...args) => errors.push(args.join(" "));
  try {
    store.resetSearchIndexForTests({ now: () => clock, loader: async () => { if (fail) throw new Error("db down"); return docs; } });
    const good = await names("forerunner");
    assert.ok(good.length >= 1);
    fail = true;
    store.invalidateSearchIndex();
    assert.deepEqual(await names("forerunner"), good, "invalidate + failing rebuild: last good index");
    for (let i = 0; i < 3; i++) { clock += 2_000; assert.deepEqual(await names("forerunner"), good); await new Promise(r => setTimeout(r, 5)); }
    assert.equal(errors.length, 1, `logged once per minute, got ${errors.length}`);
    clock += 61_000;
    assert.deepEqual(await names("forerunner"), good, "still failing a minute later: last good index");
    await new Promise(r => setTimeout(r, 10));
    assert.equal(errors.length, 2, "logged again after a minute");
    fail = false;
    clock += 61_000;
    await store.getSearchIndex();
    await new Promise(r => setTimeout(r, 10));
    assert.ok((await names("forerunner")).length >= 1, "recovers once the loader works again");
  } finally { console.error = original; }
});

test("T3.2 store: the default loader reads through getDatabase() (no loader injected)", async () => {
  const { closeDatabase } = await import("../../src/server/db/client.ts");
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = fx.temporary.url;
  try {
    store.resetSearchIndexForTests();
    assert.ok((await names("forerunner")).includes(device.name));
  } finally {
    await closeDatabase();
    if (previous === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previous;
  }
});

// ---------------------------------------------------------------- T3.3 API

const ENV = { AUTH_TRUSTED_IP_HEADER: "x-grmn-client-ip" };
async function api() {
  const { createSearchHandler } = await import("../../src/server/search/runtime.ts");
  store.resetSearchIndexForTests({ loader: () => loadSearchDocs(fx.database.pool) });
  return createSearchHandler({ env: ENV, getIndex: store.getSearchIndex });
}
let ip = 0;
const get = (handler, query, address = `10.0.0.${++ip % 250}`) => handler(new Request(`http://localhost:3000/api/search?${query}`, { headers: { "x-grmn-client-ip": address } }));

test("T3.3 API: q=fenix → the fēnix device (diacritics folded through the API)", async () => {
  const fenix = await fx.catalog.saveProduct(fx.admin, deviceCommand(nextSerial()));
  const handler = await api();
  for (const q of ["fenix", "f%C4%93nix", "FENIX"]) {
    const res = await get(handler, `q=${q}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.hits[0]?.name, fenix.name, `q=${q}`);
    assert.equal(body.hits[0].kind, "device");
    assert.equal(typeof body.hits[0].amountMinor, "number");
  }
});

test("T3.3 API: q=forerunner → hits, headers, completions never from search words", async () => {
  const handler = await api();
  const res = await get(handler, "q=forerunner&lang=en");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=30");
  assert.match(res.headers.get("server-timing") ?? "", /^search;dur=\d+(\.\d+)?$/);
  const body = await res.json();
  assert.equal(body.hits[0].name, device.name);
  assert.equal(body.hits[0].kind, "device");
  assert.ok(Array.isArray(body.completions) && Array.isArray(body.categories));

  const byWord = await (await get(handler, "q=runwatch")).json();
  assert.equal(byWord.hits[0].name, device.name, "found by its search word");
  assert.ok(!byWord.completions.some(c => /runwatch/i.test(c)), "search words never become completions");
  const ru = await (await get(handler, "q=" + encodeURIComponent("форераннер") + "&lang=ru")).json();
  assert.equal(ru.hits[0].name, "Синтетик Форераннер 970");
});

test("T3.3 API: the raw query reaches the engine untrimmed (a trailing space ends a number)", async () => {
  const handler = await api();
  const typing = await (await get(handler, "q=" + encodeURIComponent("forerunner 97"))).json();
  assert.equal(typing.hits[0]?.name, device.name, "97 still typing prefix-matches 970");
  const done = await (await get(handler, "q=" + encodeURIComponent("forerunner 97 "))).json();
  assert.ok(!done.hits.some(h => h.name === device.name), "97 followed by a space does not match 970");
});

test("T3.3 API: empty and garbage queries → 200 empty; 500 characters → 200", async () => {
  const handler = await api();
  for (const q of ["", "   ", "!!!", "%F0%9F%98%80%F0%9F%A4%96", encodeURIComponent("'; DROP TABLE products; --"), encodeURIComponent("\u0000‮")]) {
    const res = await get(handler, `q=${q}`);
    assert.equal(res.status, 200, `q=${q}`);
    const body = await res.json();
    assert.deepEqual(body.hits, [], `q=${q}`);
  }
  const { GET, runtime } = await import("../../src/app/api/search/route.ts");
  assert.equal(runtime, "nodejs");
  const routed = await GET(new Request("http://localhost:3000/api/search?q=%20&lang=kk"));
  assert.equal(routed.status, 200, "the route module serves the shared handler");
  assert.match(routed.headers.get("server-timing") ?? "", /^search;dur=/);
  const none = await get(handler, "lang=ru");
  assert.equal(none.status, 200);
  assert.deepEqual(await none.json(), { query: "", hits: [], completions: [], categories: [] });
  const long = await get(handler, "q=" + "forerunner ".repeat(46).slice(0, 500));
  assert.equal(long.status, 200);
  assert.ok((await long.json()).query.length <= 100);
});

test("T3.3 API: empty q answers 200 even while the index is warming", async () => {
  const { createSearchHandler } = await import("../../src/server/search/runtime.ts");
  store.resetSearchIndexForTests({ loader: async () => { throw new Error("down"); } });
  const original = console.error; console.error = () => {};
  try {
    const handler = createSearchHandler({ env: ENV, getIndex: store.getSearchIndex });
    assert.equal((await get(handler, "q=")).status, 200);
    const warming = await get(handler, "q=fenix");
    assert.equal(warming.status, 503);
    assert.equal((await warming.json()).error.code, "SEARCH_WARMING");
    assert.ok(warming.headers.get("retry-after"));
    assert.notEqual(warming.headers.get("cache-control"), "public, max-age=30");
  } finally { console.error = original; }
});

test("T3.3 API: lang=xx and bad limits → 400; limit caps the hits", async () => {
  const handler = await api();
  for (const query of ["q=fenix&lang=xx", "q=fenix&limit=0", "q=fenix&limit=49", "q=fenix&limit=abc", "q=fenix&limit=2.5"]) {
    const res = await get(handler, query);
    assert.equal(res.status, 400, query);
    assert.equal((await res.json()).error.code, "INVALID_INPUT");
  }
  const one = await (await get(handler, "q=synthetic&limit=1")).json();
  assert.equal(one.hits.length, 1);
  const all = await (await get(handler, "q=synthetic")).json();
  assert.ok(all.hits.length >= 2 && all.hits.length <= 6);
});

test("T3.3 API: the 121st request in a minute from one address → 429", async () => {
  const { createSearchHandler } = await import("../../src/server/search/runtime.ts");
  let clock = 10_000_000;
  store.resetSearchIndexForTests({ loader: () => loadSearchDocs(fx.database.pool) });
  const handler = createSearchHandler({ env: ENV, getIndex: store.getSearchIndex, now: () => clock });
  for (let i = 0; i < 120; i++) assert.equal((await get(handler, "q=fenix", "192.0.2.7")).status, 200, `request ${i + 1}`);
  const limited = await get(handler, "q=fenix", "192.0.2.7");
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error.code, "RATE_LIMITED");
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  assert.equal((await get(handler, "q=fenix", "192.0.2.8")).status, 200, "other addresses are unaffected");
  clock += 60_000;
  assert.equal((await get(handler, "q=fenix", "192.0.2.7")).status, 200, "a new window");
});
