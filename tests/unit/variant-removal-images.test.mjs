// M4b (item 7, 2026-12-17): deleting a SKU variant must not leave its photos in the product gallery. The save turns every
// photo no live variant claims into a product-level photo, so the editor drops the photos only the deleted variants held.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dropImagesOfRemovedVariants, removeVariants } from "../../src/components/admin/product-editor/variants-state.ts";

const img = (id) => ({ id, src: `/images/${id}.jpg`, alt: id });
const variant = (id, imageIds = [], extra = {}) => ({ id, sku: `SKU-${id}`, title: id, selections: {}, price: 1, stock: 0, status: "active", isDefault: false, imageIds, ...extra });

test("photos only a deleted variant held are dropped; shared, product-level and default photos stay", () => {
  const images = [img("main"), img("own"), img("shared"), img("dflt"), img("keep-own")];
  const before = [variant("A", ["keep-own", "shared"], { isDefault: true }), variant("X", ["own", "shared", "dflt"]), variant("Y", [])];
  const after = removeVariants(before, new Set(["X"]));
  const kept = dropImagesOfRemovedVariants(images, before, after, "dflt");
  assert.deepEqual(kept.map((i) => i.id), ["main", "shared", "dflt", "keep-own"]);
});

test("nothing is dropped while no variant was removed, and the same array comes back", () => {
  const images = [img("a"), img("b")], variants = [variant("A", ["a"]), variant("B", ["b"])];
  assert.equal(dropImagesOfRemovedVariants(images, variants, variants.map((v) => ({ ...v, price: 2 })), null), images);
});

test("deleting several unavailable SKUs drops all of their photos", () => {
  const images = [img("p1"), img("x1"), img("x2"), img("y1")];
  const before = [variant("A", ["p1"], { isDefault: true }), variant("X", ["x1", "x2"]), variant("Y", ["y1"])];
  const after = removeVariants(before, new Set(["X", "Y"]));
  assert.deepEqual(dropImagesOfRemovedVariants(images, before, after, null).map((i) => i.id), ["p1"]);
});

test("turning the product into a single product (no variants left) keeps every photo", () => {
  const images = [img("p1"), img("x1")];
  const before = [variant("A", ["p1"], { isDefault: true }), variant("X", ["x1"])];
  assert.equal(dropImagesOfRemovedVariants(images, before, [], null), images);
});
