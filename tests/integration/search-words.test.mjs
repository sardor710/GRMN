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
  const rest = { ...loaded }; delete rest.searchWords;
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

// POST /api/admin/search-words: same origin, staff with catalog:write, body ≤ 16 KB; a stub chat is injected.
const BASE = "http://localhost:3000";
const body = { name: "fēnix 9 Pro", family: "fēnix", categories: ["Smartwatches"], options: ["43 mm", "AMOLED"] };
function call(handler, { headers = new Headers(), origin = BASE, payload = body, raw } = {}) {
  const sent = new Headers(headers);
  sent.set("content-type", "application/json");
  if (origin) sent.set("origin", origin);
  return handler(new Request(`${BASE}/api/admin/search-words`, { method: "POST", headers: sent, body: raw ?? JSON.stringify(payload) }));
}
async function handlerWith(generator) {
  const { createSearchWordsHandler } = await import("../../src/server/search/generate-runtime.ts");
  return createSearchWordsHandler({ runtime: fx.runtime, baseURL: BASE, generator });
}
const stub = answer => { const calls = []; return { calls, model: "stub/model", chat: async messages => { calls.push(messages); if (answer instanceof Error) throw answer; return answer; } }; };
const goodAnswer = JSON.stringify({ en: ["fenix", "smartwatch"], ru: ["феникс", "часы для бега"], kk: ["феникс", "жүгіруге арналған сағат"] });

test("search-words endpoint: unauthenticated 401/403, staff without catalog:write 403, wrong origin 403; the model is never called", async () => {
  const generator = stub(goodAnswer), handler = await handlerWith(generator);
  const anonymous = await call(handler);
  assert.ok([401, 403].includes(anonymous.status), String(anonymous.status));
  assert.equal((await call(handler, { headers: fx.reader.headers })).status, 403);
  assert.equal((await call(handler, { headers: fx.admin, origin: "https://evil.example" })).status, 403);
  assert.equal((await call(handler, { headers: fx.admin, origin: null })).status, 403);
  assert.equal(generator.calls.length, 0);
});

test("search-words endpoint: staff with catalog:write get three lists and the model name", async () => {
  const generator = stub("```json\n" + goodAnswer + "\n```"), handler = await handlerWith(generator);
  for (const headers of [fx.admin, fx.catalogEditor.headers]) {
    const response = await call(handler, { headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { en: ["fenix", "smartwatch"], ru: ["феникс", "часы для бега"], kk: ["феникс", "жүгіруге арналған сағат"], model: "stub/model" });
  }
  assert.match(JSON.parse(generator.calls[0][1].content).name, /fēnix 9 Pro/);
});

test("search-words endpoint: bad body 400, over 16 KB 413, no key 503, unparsable 502, daily limit 429 passed through", async () => {
  const ok = await handlerWith(stub(goodAnswer));
  assert.equal((await call(ok, { headers: fx.admin, payload: { family: "x" } })).status, 400);
  assert.equal((await call(ok, { headers: fx.admin, payload: { ...body, extra: 1 } })).status, 400);
  assert.equal((await call(ok, { headers: fx.admin, raw: JSON.stringify({ ...body, options: Array.from({ length: 200 }, (_, i) => `option value ${i} ${"x".repeat(80)}`) }) })).status, 413);
  const missing = await call(await handlerWith(null), { headers: fx.admin });
  assert.equal(missing.status, 503); assert.equal((await missing.json()).error.code, "DEPENDENCY_UNAVAILABLE");
  const garbage = await call(await handlerWith(stub("I cannot help with that")), { headers: fx.admin });
  assert.equal(garbage.status, 502); assert.equal((await garbage.json()).error.code, "SEARCH_WORDS_UNPARSABLE");
  const limited = await call(await handlerWith(stub(new Error("Translation service daily limit reached (resets 2026-12-05 00:00 UTC): add credits on openrouter.ai to raise it"))), { headers: fx.admin });
  assert.equal(limited.status, 429);
  const limitedBody = await limited.json();
  assert.equal(limitedBody.error.code, "RATE_LIMITED"); assert.match(limitedBody.error.message, /daily limit reached \(resets 2026-12-05 00:00 UTC\)/);
  const down = await call(await handlerWith(stub(new Error("Translation service answered 500"))), { headers: fx.admin });
  assert.equal(down.status, 503);
});
