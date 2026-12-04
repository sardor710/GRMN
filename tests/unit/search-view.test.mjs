// M5: a search hit becomes the Product the catalogue card renders; a variant hit links to the variant.
import assert from "node:assert/strict";
import test from "node:test";
import { searchHitHref, searchHitToProduct } from "../../src/lib/search/view.ts";

const hit = (over = {}) => ({
  productCode: "fenix-9-pro", sku: null, name: "fēnix 9 Pro", image: "/img/a.jpg",
  amountMinor: 135000000, compareAtMinor: null, available: true, kind: "device", ...over,
});

test("maps a hit to a Product", () => {
  const p = searchHitToProduct(hit(), "en");
  assert.equal(p.id, "fenix-9-pro");
  assert.equal(p.productCode, "fenix-9-pro");
  assert.equal(p.name, "fēnix 9 Pro");
  assert.equal(p.image, "/img/a.jpg");
  assert.equal(p.price, "1350000.00");
  assert.equal(p.compareAt, undefined);
  assert.equal(p.currency, "KZT");
  assert.equal(p.availability, "available");
  assert.equal(p.purchasable, true);
  assert.equal(p.family, "");
  assert.equal(p.description, "");
  assert.deepEqual(p.activities, []);
  assert.equal(p.level, "Unknown");
  assert.equal(p.caseSize, "Unknown");
});

test("missing image, compare-at price and out of stock", () => {
  const p = searchHitToProduct(hit({ image: null, compareAtMinor: 150000050, available: false }), "ru");
  assert.equal(p.image, "");
  assert.equal(p.compareAt, "1500000.50");
  assert.equal(p.availability, "out_of_stock");
  assert.equal(p.purchasable, false);
});

test("href: product page, or the variant when the query picked options", () => {
  assert.equal(searchHitHref(hit()), "/p/fenix-9-pro");
  assert.equal(searchHitHref(hit({ sku: "010-02635-01" })), "/p/fenix-9-pro/010-02635-01");
});
