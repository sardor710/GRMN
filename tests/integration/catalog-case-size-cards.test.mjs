// Live bug 3 (owner 2026-12-17): under a size filter a category page lists a multi-size product once and its card
// shows the matching version (photo-bearing offer, price, SKU for the link); the unfiltered card is unchanged.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { startCatalogFixture, deviceCommand, simpleCommand, nextSerial } from "./catalog-helpers.mjs";
import { createCatalogService } from "../../src/server/catalog/service.ts";

let f, api;
before(async () => { f = await startCatalogFixture(); api = createCatalogService({ pool: f.database.pool }); }, { timeout: 180000 });
after(async () => { await f?.stop(); }, { timeout: 60000 });

const golf = "sports-fitness/golf-gps-devices-smartwatches";
const page = (input = {}) => api.getCategoryPage(golf, { pageSize: 100, explicit: true, ...input });
const cardOf = (result, id) => result.items.filter(card => card.publicKey === id);
const major = card => card.price.selling.amountMinor;

test("a 43/47/51 mm product is listed once under each size and once unfiltered; the card shows that version", async () => {
  const n = nextSerial();
  // 43 mm 349,995 (stock 4, default), 47 mm 379,995 (2), 51 mm Black 399,995 (0), 51 mm Gray 399,995 (7).
  const fenix = await f.catalog.saveProduct(f.admin, deviceCommand(n, { categories: [{ key: golf, primary: true }] }));
  const plain = await f.catalog.saveProduct(f.admin, simpleCommand(n, { name: `No size ${n}`, categories: [{ key: golf, primary: true }] }));

  const none = await page();
  assert.equal(cardOf(none, fenix.id).length, 1, "unfiltered: exactly once");
  assert.equal(cardOf(none, fenix.id)[0].variantSku, undefined, "unfiltered card is unchanged: default offer, product link");
  assert.equal(cardOf(none, plain.id).length, 1);

  for (const [size, sku, minor] of [["Small", `DEV-${n}-43-B`, "349995"], ["Medium", `DEV-${n}-47-B`, "379995"], ["Large", `DEV-${n}-51-G`, "399995"]]) {
    const result = await page({ filters: { caseSizes: [size] } });
    const cards = cardOf(result, fenix.id);
    assert.equal(cards.length, 1, `${size}: once`);
    assert.equal(cards[0].variantSku, sku, `${size}: the matching version (an in-stock one)`);
    assert.equal(cards[0].availability, "available");
    assert.equal(BigInt(major(cards[0])) / 100n, BigInt(minor), `${size}: that version's price`);
    assert.equal(cardOf(result, plain.id).length, 0, `${size}: a product with no size information is not listed`);
    assert.equal(result.total, result.items.length);
  }

  const two = await page({ filters: { caseSizes: ["Small", "Large"] } });
  assert.equal(cardOf(two, fenix.id).length, 1, "two matching sizes: still once");
  assert.equal(cardOf(two, fenix.id)[0].variantSku, `DEV-${n}-43-B`, "the first entered size wins (43 mm was entered first)");
  assert.deepEqual(Object.fromEntries(two.facets.find(x => x.key === "caseSizes").options.map(o => [o.value, o.count])).Large, 1, "the facet counts the product once per size");
});

test("pagination under a size filter lists every product once (page size 1)", async () => {
  const a = await f.catalog.saveProduct(f.admin, deviceCommand(nextSerial(), { name: "Pager A", categories: [{ key: golf, primary: true }] }));
  const b = await f.catalog.saveProduct(f.admin, deviceCommand(nextSerial(), { name: "Pager B", categories: [{ key: golf, primary: true }] }));
  const first = await page({ filters: { caseSizes: ["Large"] }, pageSize: 1, sort: "name-asc" });
  const seen = [];
  for (let p = 1; p <= first.pageCount; p++) seen.push(...(await page({ filters: { caseSizes: ["Large"] }, pageSize: 1, sort: "name-asc", page: p })).items.map(c => c.publicKey));
  assert.equal(new Set(seen).size, seen.length, "no product twice across pages");
  assert.ok(seen.includes(a.id) && seen.includes(b.id));
  assert.equal(seen.length, first.total);
});
