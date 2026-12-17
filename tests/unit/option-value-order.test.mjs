// Owner 2026-12-17 (live bug 8): option values show in the order the admin wrote them (option_values.position),
// not in the order the variants happen to list them (default variant first, then by id).
import test from "node:test";
import assert from "node:assert/strict";
import { commerceVariantModel } from "../../src/lib/cms/commerce-variant-model.js";

const variant = (id, size, colour, extra = {}) => ({ id, sku: `sku-${id}`, name: id, availability: "available", options: { size, colour }, gallery: [], ...extra });
// The default variant (51 mm, yellow) comes first, as the storefront query orders `is_default DESC, id`.
const variants = [variant("a", "51", "yellow"), variant("b", "47", "white"), variant("c", "43", "black"), variant("d", "47", "yellow"), variant("e", "43", "white")];
const definitions = [
  { key: "colour", name: "Colour", display: "buttons", values: ["black", "white", "yellow"].map((label) => ({ label, swatchColor: null, swatchImage: null })) },
  { key: "size", name: "Size", display: "buttons", values: ["43", "47", "51"].map((label) => ({ label, swatchColor: null, swatchImage: null })) },
];

test("values render in position order: [43, 47, 51] and [black, white, yellow]", () => {
  const model = commerceVariantModel({ variants, selectedVariantId: "a", options: definitions });
  const byKey = Object.fromEntries(model.options.map((o) => [o.name, o.values.map((v) => v.label)]));
  assert.deepEqual(byKey.size, ["43", "47", "51"]);
  assert.deepEqual(byKey.colour, ["black", "white", "yellow"]);
});

test("options follow the stored option order", () => {
  const model = commerceVariantModel({ variants, selectedVariantId: "a", options: definitions });
  assert.deepEqual(model.options.map((o) => o.name), ["colour", "size"]);
});

test("a value or option the stored definition lacks follows the ordered ones", () => {
  const partial = [{ key: "size", name: "Size", display: "buttons", values: [{ label: "47" }, { label: "51" }] }];
  const model = commerceVariantModel({ variants, selectedVariantId: "a", options: partial });
  assert.deepEqual(model.options.map((o) => o.name), ["size", "colour"]);
  assert.deepEqual(model.options[0].values.map((v) => v.label), ["47", "51", "43"]);
});

test("without stored definitions the order the variants list them is kept", () => {
  const model = commerceVariantModel({ variants, selectedVariantId: "a" });
  assert.deepEqual(model.options.find((o) => o.name === "size").values.map((v) => v.label), ["51", "47", "43"]);
});
