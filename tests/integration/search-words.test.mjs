// Smart search M2 (owner 2026-12-04): per-product admin "Search words" in EN/RU/KZ. Migration 0036 adds
// products.search_words (jsonb object, default {}); the admin save trims, drops empties and dedupes them
// case-insensitively (at most 30 per language, each at most 40 characters); the editor load returns them.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { startCatalogFixture, deviceCommand, nextSerial } from "./catalog-helpers.mjs";

let fx;
before(async () => { fx = await startCatalogFixture(); });
after(async () => { await fx?.stop(); });

test("migration 0036 adds products.search_words: jsonb, NOT NULL, default {} and object-only", async () => {
  const column = (await fx.q("SELECT data_type,is_nullable,column_default FROM information_schema.columns WHERE table_name='products' AND column_name='search_words'")).rows[0];
  assert.ok(column, "the column exists");
  assert.equal(column.data_type, "jsonb");
  assert.equal(column.is_nullable, "NO");
  assert.match(column.column_default, /'\{\}'::jsonb/);
  const saved = await fx.catalog.saveProduct(fx.admin, deviceCommand(nextSerial()));
  assert.deepEqual((await fx.q("SELECT search_words FROM products WHERE public_key=$1", [saved.id])).rows[0].search_words, {});
  await assert.rejects(fx.q("UPDATE products SET search_words='[]'::jsonb WHERE public_key=$1", [saved.id]), /products_search_words_object/);
});

test("save normalises search words; load returns them; omitted keeps them; legacy_content never carries them", async () => {
  const created = await fx.catalog.saveProduct(fx.admin, deviceCommand(nextSerial(), { searchWords: { en: ["Fenix", " fenix ", "феникс", "  "], ru: ["феникс"], kk: [" ", ""] } }));
  assert.deepEqual(created.searchWords, { en: ["Fenix", "феникс"], ru: ["феникс"] });
  const loaded = await fx.catalog.getProduct(fx.admin, created.id);
  assert.deepEqual(loaded.searchWords, { en: ["Fenix", "феникс"], ru: ["феникс"] });
  const row = (await fx.q("SELECT search_words,legacy_content FROM products WHERE public_key=$1", [created.id])).rows[0];
  assert.deepEqual(row.search_words, { en: ["Fenix", "феникс"], ru: ["феникс"] });
  assert.equal("searchWords" in row.legacy_content, false);

  // An update that omits searchWords keeps the stored words.
  const { searchWords: _omitted, ...rest } = loaded;
  const renamed = await fx.catalog.saveProduct(fx.admin, { ...rest, name: `${loaded.name} renamed` });
  assert.deepEqual(renamed.searchWords, { en: ["Fenix", "феникс"], ru: ["феникс"] });
  // Echoing back exactly what was loaded keeps them too.
  const echoed = await fx.catalog.saveProduct(fx.admin, { ...renamed });
  assert.deepEqual(echoed.searchWords, { en: ["Fenix", "феникс"], ru: ["феникс"] });
  // Empty lists clear them back to {}.
  const cleared = await fx.catalog.saveProduct(fx.admin, { ...echoed, searchWords: { en: [], ru: [" "] } });
  assert.deepEqual(cleared.searchWords, {});
  assert.deepEqual((await fx.q("SELECT search_words FROM products WHERE public_key=$1", [created.id])).rows[0].search_words, {});
});

test("caps: 31 words in one language or a word over 40 characters is a 400", async () => {
  const words = Array.from({ length: 31 }, (_, i) => `word${i}`);
  await assert.rejects(fx.catalog.saveProduct(fx.admin, deviceCommand(nextSerial(), { searchWords: { en: words } })), e => e.status === 400 && /30/.test(e.message));
  await assert.rejects(fx.catalog.saveProduct(fx.admin, deviceCommand(nextSerial(), { searchWords: { ru: ["x".repeat(41)] } })), e => e.status === 400 && /40/.test(e.message));
  // 30 distinct words after dedupe are fine (duplicates do not count).
  const ok = await fx.catalog.saveProduct(fx.admin, deviceCommand(nextSerial(), { searchWords: { en: [...words.slice(0, 30), "WORD0", "word1"] } }));
  assert.equal(ok.searchWords.en.length, 30);
  await assert.rejects(fx.catalog.saveProduct(fx.admin, deviceCommand(nextSerial(), { searchWords: { de: ["x"] } })), e => e.status === 400);
});
