// Owner 2026-12-09: the product page heading shows the selected version ("fēnix 8 Pro – MicroLED") when it names the model.
import assert from "node:assert/strict";
import { test } from "node:test";
import { productHeading } from "../../src/lib/catalog/variant-selection.ts";

test("a version value that is a fuller form of the model name becomes the heading", () => {
  assert.equal(productHeading("fēnix® 8", { modelName: "fēnix® 8 Pro", options: { version: "fēnix 8 Pro – MicroLED", "case-size": "51 mm" } }), "fēnix 8 Pro – MicroLED");
  assert.equal(productHeading("fēnix® 8", { modelName: "fēnix® 8", options: { version: "fēnix 8 – Solar" } }), "fēnix 8 – Solar");
  assert.equal(productHeading("fēnix® 8", { options: { version: "fēnix 8 – AMOLED" } }), "fēnix 8 – AMOLED", "no display name: compared with the product name");
});

test("short or unrelated version values keep the display name or product name", () => {
  assert.equal(productHeading("fēnix® 9 Pro", { modelName: "fēnix® 9 Pro", options: { version: "Pro - Solar" } }), "fēnix® 9 Pro");
  assert.equal(productHeading("Edge® 1060", { options: { version: "Edge® 1060" } }), "Edge® 1060", "same name is not fuller");
  assert.equal(productHeading("fēnix® 8", { modelName: "fēnix® E", options: { version: "fēnix E" } }), "fēnix® E");
  assert.equal(productHeading("Montana® 710", { modelName: "Montana® 760i", options: { "inreach-technology": "Yes" } }), "Montana® 760i");
  assert.equal(productHeading("Venu® 4", { options: { "model-color": "Silver with Silver Gray Silicone Band" } }), "Venu® 4");
  assert.equal(productHeading("Venu® 4"), "Venu® 4");
});
