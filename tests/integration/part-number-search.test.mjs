// Live bug 4: searching a part number finds the model in any usual format, with no syntax error for any input.
// Covers the storefront listing, the category page and the admin product / SKU lists on a real PostgreSQL.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { startCatalogFixture, simpleCommand, nextSerial } from "./catalog-helpers.mjs";
import { createCatalogService } from "../../src/server/catalog/service.ts";
import { listProducts as adminProducts, listSkus as adminSkus } from "../../src/server/cms/catalog-read.ts";

let f, api, exact, others, unrelated, mine, ranked;
before(async () => {
  f = await startCatalogFixture(); api = createCatalogService({ pool: f.database.pool });
  const n = nextSerial(), save = (tag, sku, name) => f.catalog.saveProduct(f.admin, simpleCommand(`${n}-${tag}`, { sku, name, categories: [{ key: "wearables-smartwatches", primary: true }] }));
  exact = await save("a", "010-03014-02", `Alpha model ${n}`);
  others = [await save("b", "010-03014-00", `Bravo model ${n}`), await save("c", "010-03014-10", `Charlie model ${n}`), await save("d", "010-03014-11", `Delta model ${n}`)];
  unrelated = await save("e", "010-99999-02", `Echo model ${n}`);
  // One product per rank: exact 3, prefix 2, middle block 1, other substring 0 (created in reverse so the order is not an accident).
  const sub = await save("r0", "01-777-12345", `Zulu model ${n}`), middle = await save("r1", "ZZ-77712345-9", `Yankee model ${n}`);
  const prefix = await save("r2", "777-12345-01", `Xray model ${n}`), whole = await save("r3", "777-12345", `Whiskey model ${n}`);
  ranked = [whole.id, prefix.id, middle.id, sub.id];
  mine = [exact.id, ...others.map(p => p.id), unrelated.id, ...ranked];
}, { timeout: 180000 });
after(async () => { await f?.stop(); }, { timeout: 60000 });

const query = extra => ({ market: "default", locale: "en", displayCurrency: "KZT", ...extra });
const listing = async search => (await api.listProducts(query({ search }), { limit: 100 })).items.map(card => card.publicKey).filter(key => mine.includes(key));
const category = async search => (await api.getCategoryPage("wearables-smartwatches", { pageSize: 100, explicit: true, search })).items.map(card => card.publicKey).filter(key => mine.includes(key));
const adminKeys = async search => (await adminProducts(f.database.pool, { search, limit: 100, status: "all" })).items.map(row => row.id).filter(key => mine.includes(key));
const adminSkuList = async search => (await adminSkus(f.database.pool, { search, limit: 100, status: "all" })).items.map(row => row.sku);
const four = () => [exact.id, ...others.map(p => p.id)].sort();

for (const [label, run] of [["storefront listing", listing], ["category page", category]]) {
  test(`${label}: the middle five digits find all four models`, async () => {
    for (const term of ["03014", " 03014 ", "030-14", "03 014"]) assert.deepEqual([...await run(term)].sort(), four(), term);
  });

  test(`${label}: a full or partial number puts the exact model first`, async () => {
    for (const term of ["010-03014-02", "0100301402", "010 03014 02", "03014-02", "0301402"]) {
      const found = await run(term);
      assert.equal(found[0], exact.id, term);
      assert.deepEqual(found, [exact.id], `${term}: only the one model contains this number`);
    }
  });

  test(`${label}: the last digits and the first group find the right models`, async () => {
    assert.deepEqual(await run("01402"), [exact.id]);
    assert.deepEqual([...await run("010-03014")].sort(), four());
  });

  test(`${label}: a too-short number does not match every SKU, and nothing errors`, async () => {
    assert.deepEqual(await run("03"), []);
    assert.deepEqual(await run("010"), [], "three digits is below the SKU minimum");
    for (const term of ["%", "_", "\\", "'", "\"", "(", ")", "-", "%_\\'\")(", "'; DROP TABLE products;--", "😀", "часы", "a".repeat(200), "0".repeat(150)]) {
      const found = await run(term);
      assert.ok(Array.isArray(found), term);
    }
    assert.deepEqual(await run("%"), [], "% is not a wildcard");
  });
}

test("storefront listing: a name search still works next to the part-number search", async () => {
  assert.deepEqual(await listing("Charlie model"), [others[1].id]);
});

test("storefront listing: paging with a part-number search keeps rank order and loses nothing", async () => {
  const seen = []; let cursor;
  do {
    const page = await api.listProducts(query({ search: "03014-02" }), { limit: 1, cursor });
    seen.push(...page.items.map(card => card.publicKey)); cursor = page.nextCursor;
  } while (cursor);
  assert.deepEqual(seen.filter(key => mine.includes(key)), [exact.id]);
  const all = []; cursor = undefined;
  do {
    const page = await api.listProducts(query({ search: "03014" }), { limit: 2, cursor });
    all.push(...page.items.map(card => card.publicKey)); cursor = page.nextCursor;
  } while (cursor);
  assert.deepEqual(all.filter(key => mine.includes(key)).sort(), four());
  assert.equal(new Set(all).size, all.length, "no product twice");
});

for (const [label, run] of [["storefront listing", listing], ["category page", category]]) {
  test(`${label}: exact SKU, then prefix, then middle block, then any other substring`, async () => {
    for (const term of ["777-12345", "77712345", "777 12345"]) assert.deepEqual(await run(term), ranked, term);
  });
}

test("admin product and SKU lists: every format finds the model, every nasty input is safe", async () => {
  for (const term of ["010-03014-02", "0100301402", "03014-02", "010 03014 02"]) {
    assert.ok((await adminKeys(term)).includes(exact.id), `products ${term}`);
    assert.ok((await adminSkuList(term)).includes("010-03014-02"), `skus ${term}`);
  }
  assert.deepEqual([...await adminKeys("03014")].sort(), four());
  assert.deepEqual((await adminSkuList("03014")).filter(sku => sku.startsWith("010-03014")).sort(), ["010-03014-00", "010-03014-02", "010-03014-10", "010-03014-11"]);
  assert.ok(!(await adminKeys("0301402")).includes(unrelated.id));
  for (const term of ["%", "_", "\\", "'", "\"", "(", ")", "-", "😀", "x".repeat(200)]) {
    await adminKeys(term); await adminSkuList(term);
  }
});
