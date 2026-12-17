// Live bug 3 (owner 2026-12-17): a product with several case-size versions is listed under EVERY size filter any
// of its versions matches, once in the unfiltered list; with a size filter the card shows the matching version.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cardVariantFor, computeFacets, emptySelection, matchesSelection, sortProducts } from "../../src/lib/catalog-facets.ts";
import { factFromRow } from "../../src/server/catalog/category-page.ts";
import { productCardHref } from "../../src/lib/catalog/product-url.ts";
import { catalogCardView } from "../../src/lib/public-catalog.ts";

const variant = (sku, caseSize, extra = {}) => ({ id: `id-${sku}`, sku, amountMinor: "10000000", available: true, caseSize, ...extra });
const product = (key, variants, extra = {}) => ({ key, name: key, featured: false, createdKey: "2026-01-01T00:00:00.000000Z", series: [], activities: [], level: null, variants, ...extra });
const select = (...caseSizes) => ({ ...emptySelection(), caseSizes });
const listed = (products, selection) => products.filter(p => matchesSelection(p, selection)).map(p => p.key);

const watch = product("watch", [variant("W-43", "Small", { amountMinor: "30000000" }), variant("W-51", "Large", { amountMinor: "40000000" })]);
const noSize = product("plain", [variant("P-1", null)]);
const single = product("single", [variant("S-47", "Medium")]);
const all = [watch, noSize, single];

test("a Small+Large product is listed once under Small, once under Large, once with no filter", () => {
  assert.deepEqual(listed(all, select("Small")), ["watch"]);
  assert.deepEqual(listed(all, select("Large")), ["watch"]);
  assert.deepEqual(listed(all, select("Small", "Large")), ["watch"], "two matching sizes still list the product once");
  assert.deepEqual(listed(all, emptySelection()), ["watch", "plain", "single"]);
  assert.deepEqual(listed(all, select("Medium")), ["single"]);
});

test("a product without size information appears only in the unfiltered list", () => {
  for (const size of ["Youth", "Small", "Medium", "Large"]) assert.ok(!listed(all, select(size)).includes("plain"), size);
  assert.ok(listed(all, emptySelection()).includes("plain"));
});

test("size facet counts products, not variants", () => {
  const twoLarge = product("two-large", [variant("L-51", "Large"), variant("L-55", "Large"), variant("L-43", "Small")]);
  const counts = Object.fromEntries(computeFacets([watch, twoLarge, noSize], emptySelection()).find(f => f.key === "caseSizes").options.map(o => [o.value, o.count]));
  assert.deepEqual(counts, { Small: 2, Large: 2 });
});

test("the card shows the matching version under a size filter, the default version otherwise", () => {
  assert.equal(cardVariantFor(watch, select("Large")).sku, "W-51");
  assert.equal(cardVariantFor(watch, select("Small")).sku, "W-43");
  assert.equal(cardVariantFor(watch, emptySelection()).sku, "W-43", "no filter: the card is unchanged (an available variant, then the cheapest)");
  assert.equal(cardVariantFor(noSize, select("Large")).sku, "P-1", "no match: falls back to the default offer");
});

test("with several sizes selected the card shows the first matching version in entered order, preferring an available one", () => {
  const three = product("three", [
    variant("T-47", "Medium", { entered: 1 }), variant("T-51", "Large", { entered: 0 }), variant("T-43", "Small", { entered: 2 }),
  ]);
  assert.equal(cardVariantFor(three, select("Small", "Large")).sku, "T-51", "Large was entered before Small");
  const soldOutFirst = product("sold", [variant("A-51", "Large", { entered: 0, available: false }), variant("A-55", "Large", { entered: 1 })]);
  assert.equal(cardVariantFor(soldOutFirst, select("Large")).sku, "A-55", "an available matching version wins");
  const allOut = product("out", [variant("O-51", "Large", { entered: 0, available: false }), variant("O-55", "Large", { entered: 1, available: false })]);
  assert.equal(cardVariantFor(allOut, select("Large")).sku, "O-51", "all sold out: still listed, first entered");
  assert.deepEqual(listed([allOut], select("Large")), ["out"]);
});

test("the card version also satisfies the other variant filters (price, in stock)", () => {
  const p = product("p", [variant("X-43", "Small", { amountMinor: "5000000" }), variant("X-44", "Small", { amountMinor: "30000000", available: false }), variant("X-51", "Large", { amountMinor: "30000000" })]);
  assert.equal(cardVariantFor(p, { ...select("Small"), prices: ["250000-500000"] }).sku, "X-44");
  assert.equal(cardVariantFor(p, { ...select("Small", "Large"), inStock: true }).sku, "X-43");
});

test("price sort orders by the version the card shows", () => {
  const cheapSmall = product("cheap-small", [variant("C-43", "Small", { amountMinor: "1000000" }), variant("C-51", "Large", { amountMinor: "90000000" })]);
  const mid = product("mid", [variant("M-51", "Large", { amountMinor: "50000000" })]);
  assert.deepEqual(sortProducts([cheapSmall, mid], "price-asc").map(p => p.key), ["cheap-small", "mid"]);
  assert.deepEqual(sortProducts([cheapSmall, mid], "price-asc", select("Large")).map(p => p.key), ["mid", "cheap-small"], "under Large the card of cheap-small costs 900,000");
});

test("the card link carries the version path when a version is chosen, the product path otherwise", () => {
  assert.equal(productCardHref({ productCode: "1228429", id: "x" }), "/p/1228429");
  assert.equal(productCardHref({ productCode: "1228429", id: "x", variantSku: "010-02906-21" }), "/p/1228429/010-02906-21");
  assert.equal(productCardHref({ id: "legacy", variantSku: "A B" }), "/p/legacy/A%20B");
});

test("the card DTO's version reaches the card view", () => {
  const dto = { publicKey: "k", productCode: "1", name: "n", description: "", image: null, badge: null, availability: "available", variantSku: "W-51", price: { selling: { amountMinor: "100", currency: "KZT" }, baseCurrency: "KZT" } };
  assert.equal(catalogCardView(dto).variantSku, "W-51");
  assert.equal(catalogCardView({ ...dto, variantSku: undefined }).variantSku, undefined);
});

test("facts rows keep each version's id, sku and entered position (default first)", () => {
  const fact = factFromRow({ id: "1", public_key: "k", name: "n", is_featured: false, created_key: "", family: null, activity_keys: null, series: null, search_match: true, sku_rank: -1, level: null, case_size: "Medium", variants: [
    { id: "a", sku: "S-1", amount: "1", available: true, sizes: ["43 mm"], pos: 1 },
    { id: "b", sku: "S-2", amount: "2", available: false, sizes: ["51 mm"], pos: 0 },
    { id: "c", sku: "S-3", amount: "3", available: true, sizes: [], pos: null },
  ] }).variants;
  assert.deepEqual(fact.map(v => [v.id, v.sku, v.caseSize, v.entered]), [["a", "S-1", "Small", 1], ["b", "S-2", "Large", 0], ["c", "S-3", "Medium", undefined]]);
});
