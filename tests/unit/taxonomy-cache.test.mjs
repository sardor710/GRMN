// Final review 2026-11-22: a series or charger type created in Admin ▸ Categories must show in the product editor's
// dropdowns without waiting out a cache — Categories writes invalidate the shared tree, and the fetch revalidates.
import assert from "node:assert/strict";
import test from "node:test";

test("the shared category tree refetches after invalidation and always revalidates with the server", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({ categories: [{ key: `k${calls.length}` }] }) }; };
  const { loadTaxonomy, invalidateTaxonomy } = await import("../../src/components/admin/catalog/taxonomy-cache.ts");
  const first = await loadTaxonomy();
  assert.equal((await loadTaxonomy())[0].key, first[0].key, "a second read in the same page reuses the tree");
  assert.equal(calls.length, 1);
  invalidateTaxonomy();
  assert.equal((await loadTaxonomy())[0].key, "k2", "after a Categories write the next read fetches again");
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.init?.cache === "no-cache"), "the browser revalidates (ETag) instead of using a 5-minute copy");
});

// Category picker sync (2026-12-17): the product editor and Admin ▸ Categories read the same Categories tree.
const treeBody = (n) => ({ epoch: `e${n}`, menu: [{ key: `m${n}` }], accessories: [], series: [], targets: [] });
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("loadCategoryTree fetches once for concurrent calls and serves the cached tree afterwards", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return reply(200, treeBody(calls.length)); };
  const { loadCategoryTree, cachedCategoryTree, invalidateTaxonomy } = await import("../../src/components/admin/catalog/taxonomy-cache.ts");
  invalidateTaxonomy();
  assert.equal(cachedCategoryTree(), null);
  const [a, b] = await Promise.all([loadCategoryTree(), loadCategoryTree()]);
  assert.equal(calls.length, 1, "two concurrent calls share one request");
  assert.equal(a, b);
  assert.equal(calls[0].url, "/api/admin/catalog/categories");
  assert.equal(calls[0].init?.cache, "no-store");
  assert.equal(await loadCategoryTree(), a, "a later read reuses the cached tree");
  assert.equal(cachedCategoryTree(), a);
  assert.equal(calls.length, 1);
  assert.equal((await loadCategoryTree(true)).epoch, "e2", "force refetches");
  assert.equal(calls.length, 2);
});

test("invalidateTaxonomy clears both the flat taxonomy and the Categories tree", async () => {
  let n = 0;
  globalThis.fetch = async (url) => { n += 1; return String(url).endsWith("/categories") ? reply(200, treeBody(n)) : reply(200, { categories: [{ key: `k${n}` }] }); };
  const { loadCategoryTree, loadTaxonomy, cachedCategoryTree, cachedTaxonomy, invalidateTaxonomy } = await import("../../src/components/admin/catalog/taxonomy-cache.ts");
  invalidateTaxonomy();
  await loadCategoryTree();
  await loadTaxonomy();
  assert.ok(cachedCategoryTree() && cachedTaxonomy());
  invalidateTaxonomy();
  assert.equal(cachedCategoryTree(), null);
  assert.equal(cachedTaxonomy(), null);
  const before = n;
  await loadCategoryTree();
  assert.equal(n, before + 1, "the next read fetches again");
});

test("loadCategoryTree reports 501, other HTTP failures and malformed bodies as TaxonomyLoadError", async () => {
  const { loadCategoryTree, invalidateTaxonomy, TaxonomyLoadError } = await import("../../src/components/admin/catalog/taxonomy-cache.ts");
  const cases = [
    [reply(501, {}), "postgres", 501],
    [reply(500, {}), "http", 500],
    [reply(200, { epoch: "x" }), "invalid", undefined],
  ];
  for (const [response, reason, status] of cases) {
    invalidateTaxonomy();
    globalThis.fetch = async () => response;
    await assert.rejects(loadCategoryTree(), (error) => error instanceof TaxonomyLoadError && error.reason === reason && error.status === status);
    // A failure is not cached and does not leave a stuck in-flight promise.
    globalThis.fetch = async () => reply(200, treeBody(9));
    assert.equal((await loadCategoryTree()).epoch, "e9");
  }
});
