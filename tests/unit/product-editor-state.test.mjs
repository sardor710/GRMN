import test from "node:test";
import assert from "node:assert/strict";
import {
  applyImportedDraft,
  blankForm,
  buildCommand,
  cleanSpecGroups,
  describeSaveError,
  formFromPayload,
  formSignature,
  moneyValue,
  normalizeInTheBox,
  validateForm,
} from "../../src/components/admin/product-editor/editor-state.ts";
import { buildTaxonomyTree, categoryPath, filterTaxonomyTree, normalizeCategories, setPrimaryCategory, taxonomyIndex, toggleCategory } from "../../src/lib/admin/taxonomy-tree.ts";
import { taxonomySeed } from "../../src/server/catalog/taxonomy-seed.ts";

const taxonomy = taxonomySeed.map(({ key, name, kind, parentKey }, position) => ({ key, name, kind, slug: key, parentKey, position, navVisible: true }));

// What GET /api/admin/catalog/products/:key returns for a simple product (trimmed to what matters).
const simplePayload = () => ({
  id: "smoke-band", version: 3, name: "QuickFit 22 band", sku: "010-12345-00", price: 24995, description: "Silicone band",
  image: "/uploads/band.jpg", family: "QuickFit", category: "", subCategory: "", activities: [], stock: 7, stockBaseline: 7,
  stockReserved: 1, stockAvailable: 6, stockTracked: true, stockManaged: true, status: "published", isFeatured: false,
  specs: [{ label: "Width", value: "22 mm" }], inTheBox: ["Band", { label: "Pins", image: "/uploads/pins.jpg" }, "  "],
  features: [{ title: "Keep me", body: "untouched" }], compatibleAccessories: [], images: [{ id: "img-1", src: "/uploads/band.jpg", alt: "", source: "upload" }],
  defaultImageId: "img-1", options: [], variants: [], categories: [{ key: "bands", primary: true }], primaryCategory: { key: "bands", name: "Bands" },
  relations: { related: ["fenix-8"], upsell: ["marq"] },
  compatibility: { devices: [{ productKey: "fenix-8", optionValueKeys: ["51mm"], variantSkus: [] }], accessories: [], compatibleDevices: [{ x: 1 }], compatibleAccessories: [] },
  currency: "KZT", createdAt: "2026-11-21T00:00:00.000000Z", updatedAt: "2026-11-21T00:00:00.000000Z", thumbnail: "/uploads/band.jpg",
  seoTitle: "", seoDescription: "", focusKeywords: [], canonicalUrl: "", noIndex: false, ogImage: "",
});

test("a blank product has no presets: no specs, no in-the-box, no categories, no activities", () => {
  const form = blankForm();
  assert.deepEqual([form.specGroups, form.inTheBox, form.categories, form.activities, form.related], [[], [], [], [], []]);
  assert.equal(form.status, "draft");
  assert.equal(form.sku, "");
});

test("in-the-box loads old strings and {label,image} objects, dropping blanks", () => {
  assert.deepEqual(normalizeInTheBox(["Watch", " ", { label: "Cable", image: "/uploads/c.jpg" }, { label: "" }, 4]), [{ label: "Watch" }, { label: "Cable", image: "/uploads/c.jpg" }]);
  assert.deepEqual(normalizeInTheBox(undefined), []);
});

test("a legacy flat spec list becomes one editable group; empty rows/groups are dropped on save", () => {
  const form = formFromPayload(simplePayload());
  assert.deepEqual(form.specGroups, [{ title: "General", items: [{ label: "Width", value: "22 mm" }] }]);
  assert.deepEqual(cleanSpecGroups([{ title: " A ", items: [{ label: " x ", value: " 1 " }, { label: "", value: "" }] }, { title: "Empty", items: [{ label: " ", value: "" }] }]), [{ title: "A", items: [{ label: "x", value: "1" }] }]);
});

test("save body = GET payload + edits: untouched fields round-trip, simple stock carries its baseline", () => {
  const base = simplePayload();
  const form = { ...formFromPayload(base), name: "QuickFit 22 band (black)", stock: 12, related: ["fenix-8", "forerunner-970"] };
  const command = buildCommand(base, form, false);
  assert.equal(command.id, undefined, "the URL carries the key");
  assert.equal(command.version, 3);
  assert.equal(command.name, "QuickFit 22 band (black)");
  assert.equal(command.stock, 12);
  assert.equal(command.stockBaseline, 7);
  assert.deepEqual(command.features, base.features);
  assert.deepEqual(command.compatibility, base.compatibility);
  assert.deepEqual(command.relations, { related: ["fenix-8", "forerunner-970"], upsell: ["marq"] });
  assert.deepEqual(command.inTheBox, ["Band", { label: "Pins", image: "/uploads/pins.jpg" }]);
  assert.deepEqual(command.categories, [{ key: "bands", primary: true }]);
  assert.deepEqual(command.specs, [{ label: "Width", value: "22 mm" }]);
});

test("variant products never send product-level stock; new products omit id, version and baseline", () => {
  const base = { ...simplePayload(), variants: [{ id: "v1", sku: "A-1", title: "Black", selections: {}, price: 100, stock: 3, stockBaseline: 3, status: "active", isDefault: true, imageIds: [] }] };
  const command = buildCommand(base, formFromPayload(base), false);
  assert.equal("stock" in command, false);
  assert.equal("stockBaseline" in command, false);
  assert.equal(command.variants[0].stockBaseline, 3, "per-variant baselines round-trip");
  const created = buildCommand({}, { ...blankForm(), name: "New", sku: "N-1", price: 1500.5, stock: 4 }, true);
  assert.equal("id" in created || "version" in created || "stockBaseline" in created || "originalPrice" in created, false);
  assert.equal(created.stock, 4);
  assert.equal(created.price, 1500.5);
});

test("clearing the compare-at price on an existing product sends null; money keeps two decimals", () => {
  const base = { ...simplePayload(), originalPrice: 29995 };
  const command = buildCommand(base, { ...formFromPayload(base), originalPrice: null }, false);
  assert.equal(command.originalPrice, null);
  assert.equal(moneyValue(19.999), 20);
  assert.equal(moneyValue(-1), undefined);
  assert.equal(moneyValue(null), undefined);
});

// M9.3 review finding 4: a variant with no active price round-trips as null, never as 0 KZT.
test("a variant without a price round-trips null; 2026-12-08: an active one without a price saves too (hidden until priced)", () => {
  const variant = (extra) => ({ id: "v1", sku: "A-1", title: "Black", selections: {}, price: null, stock: 0, stockBaseline: 0, status: "draft", isDefault: true, imageIds: [], ...extra });
  const base = { ...simplePayload(), price: null, variants: [variant(), variant({ id: "v2", sku: "A-2", price: 100, status: "active", isDefault: false })] };
  const form = formFromPayload(base);
  assert.equal(form.variants[0].price, null);
  assert.equal(form.price, null);
  const command = buildCommand(base, form, false);
  assert.equal(command.variants[0].price, null, "no 0 KZT invented for the unpriced draft variant");
  assert.equal(command.variants[1].price, 100);
  assert.equal(validateForm(form), null, "a draft variant may lack a price");
  const active = { ...form, variants: [{ ...form.variants[0], status: "active" }, form.variants[1]] };
  assert.equal(validateForm(active), null, "an active variant may wait for its price");
  assert.equal(buildCommand(base, active, false).variants[0].price, null);
});

test("2026-12-08: a simple product without a price is valid and sends price null (never omitted, never 0)", () => {
  const form = { ...blankForm(), name: "X", sku: "S" };
  assert.equal(validateForm(form), null);
  const created = buildCommand({}, form, true);
  assert.ok("price" in created && created.price === null, JSON.stringify(created.price));
  assert.match(validateForm({ ...form, price: -1 })?.message ?? "", /price/);
});

test("validation points at the tab to fix", () => {
  assert.equal(validateForm(blankForm()).tab, "general");
  assert.match(validateForm({ ...blankForm(), name: "X" }).message, /SKU/);
  assert.equal(validateForm({ ...blankForm(), name: "X", sku: "S" }), null, "2026-12-08: no price needed");
  assert.equal(validateForm({ ...blankForm(), name: "X", sku: "S", price: 0 }), null);
  assert.equal(validateForm({ ...blankForm(), name: "X", variants: [{ id: "v", sku: " ", title: "", selections: {}, price: 1, stock: 0, status: "active", isDefault: true, imageIds: [] }] }).tab, "variants");
  assert.equal(validateForm({ ...blankForm(), name: "X", sku: "S", price: 1, inTheBox: [{ label: " " }] }).tab, "box");
});

test("garmin.com import stays a draft, brings no in-the-box presets and preselects breadcrumb categories", () => {
  const draft = { name: "fēnix 9", sku: "010-03000-00", price: 500000, status: "published", category: "Wearables", subCategory: "Adventure", family: "fēnix 9", inTheBox: [] };
  const form = applyImportedDraft(blankForm(), draft, taxonomy);
  assert.equal(form.status, "draft");
  assert.deepEqual(form.inTheBox, []);
  assert.equal(form.categories.filter((category) => category.primary).length, 1);
  assert.equal(form.categories.find((category) => category.primary).key, "outdoor-recreation/adventure-smartwatches");
  assert.ok(form.categories.some((category) => category.key === "watch-series/fenix"), "the family adds its watch-series group");
  const unmatched = applyImportedDraft(blankForm(), { ...draft, category: "Nowhere", subCategory: "Nothing", family: "Unknown" }, taxonomy);
  assert.deepEqual(unmatched.categories, []);
});

test("save errors map to actionable messages", () => {
  assert.equal(describeSaveError(409, { error: { code: "STOCK_CONFLICT", message: "x" } }).kind, "stock");
  assert.equal(describeSaveError(409, { error: { code: "VERSION_CONFLICT" } }).reloadable, true);
  const sku = describeSaveError(409, { error: { code: "SKU_CONFLICT", message: "SKU in use", conflicts: ["A-1"] }, code: "SKU_CONFLICT", conflicts: ["A-1"] });
  assert.deepEqual([sku.kind, sku.conflicts, sku.reloadable], ["sku", ["A-1"], false]);
  assert.match(describeSaveError(400, { error: { code: "INVALID_INPUT", message: "categories: Mark exactly one category as primary" } }).message, /primary/);
  assert.equal(describeSaveError(0, null).kind, "network");
});

test("unsaved-change signature changes with edits only", () => {
  const form = formFromPayload(simplePayload());
  assert.equal(formSignature(form), formSignature(formFromPayload(simplePayload())));
  assert.notEqual(formSignature(form), formSignature({ ...form, name: "Other" }));
});

test("category list helpers keep exactly one primary", () => {
  let list = toggleCategory([], "bands");
  list = toggleCategory(list, "quickfit-22");
  assert.deepEqual(list, [{ key: "bands", primary: true }, { key: "quickfit-22", primary: false }]);
  list = setPrimaryCategory(list, "quickfit-22");
  assert.deepEqual(list.map((item) => item.primary), [false, true]);
  list = toggleCategory(list, "quickfit-22");
  assert.deepEqual(list, [{ key: "bands", primary: true }]);
  assert.deepEqual(normalizeCategories([{ key: "a", primary: true }, { key: "A", primary: false }, { key: "b", primary: true }]), [{ key: "a", primary: true }, { key: "b", primary: false }]);
});

test("taxonomy tree: three sections, search keeps ancestors, paths read parent › child", () => {
  const tree = buildTaxonomyTree(taxonomy);
  assert.ok(tree.catalog.length > 0 && tree.accessory.length > 0 && tree.group.length > 0);
  const filtered = filterTaxonomyTree(tree.catalog, "running");
  assert.ok(filtered.matches >= 1);
  assert.ok(filtered.expanded.size >= 1, "parents of matches are expanded");
  const index = taxonomyIndex(taxonomy);
  assert.match(categoryPath(index, "sports-fitness/running-smartwatches"), / › /);
  assert.equal(filterTaxonomyTree(tree.group, "fenix").roots.length, 1, "diacritics are ignored (fēnix)");
});

// Owner 2026-11-22: the General tab picks one Series from Admin ▸ Categories ▸ Series; it is stored as a category
// under watch-series, and the model name stays in the family field.
test("withSeries: replaces the previous series, keeps other categories and the primary, and clears with null", async () => {
  const { withSeries } = await import("../../src/components/admin/product-editor/editor-state.ts");
  const seriesKeys = ["watch-series/fenix", "watch-series/forerunner"];
  const start = [{ key: "outdoor-recreation/adventure-smartwatches", primary: true }, { key: "watch-series/fenix", primary: false }];
  assert.deepEqual(withSeries(start, "watch-series/forerunner", seriesKeys), [{ key: "outdoor-recreation/adventure-smartwatches", primary: true }, { key: "watch-series/forerunner", primary: false }]);
  assert.deepEqual(withSeries(start, null, seriesKeys), [{ key: "outdoor-recreation/adventure-smartwatches", primary: true }]);
  assert.deepEqual(withSeries([], "watch-series/fenix", seriesKeys), [{ key: "watch-series/fenix", primary: true }], "the only category is primary");
  assert.deepEqual(withSeries([{ key: "watch-series/fenix", primary: true }], "watch-series/forerunner", seriesKeys), [{ key: "watch-series/forerunner", primary: true }], "a primary series hands primary to its replacement");
});

test("owner 2026-11-23: the product code round-trips, blank is left out (assigned on save), non-digits are rejected", () => {
  const form = formFromPayload({ ...simplePayload(), productCode: "1953727" });
  assert.equal(form.productCode, "1953727");
  assert.equal(buildCommand({ productCode: "1953727" }, form, false).productCode, "1953727");
  assert.equal("productCode" in buildCommand({ productCode: "1953727" }, { ...form, productCode: " " }, false), false);
  assert.match(validateForm({ ...form, productCode: "12a" })?.message ?? "", /1 to 12 digits/);
  assert.equal(describeSaveError(409, { error: { code: "PRODUCT_CODE_CONFLICT", message: "Product code 1 is already used by another product" } }).reloadable, false);
});

test("smart search M2: search words load as comma text per language and save as cleaned lists", () => {
  const base = { ...simplePayload(), searchWords: { en: ["fenix", "smartwatch"], kk: ["феникс"] } };
  const form = formFromPayload(base);
  assert.deepEqual(form.searchWords, { en: "fenix, smartwatch", ru: "", kk: "феникс" });
  assert.deepEqual(blankForm().searchWords, { en: "", ru: "", kk: "" });
  const edited = { ...form, searchWords: { en: "fenix, Fenix\nfēnix 9 pro, ", ru: " феникс ,часы для бега", kk: "  " } };
  assert.deepEqual(buildCommand(base, edited, false).searchWords, { en: ["fenix", "fēnix 9 pro"], ru: ["феникс", "часы для бега"] });
  assert.deepEqual(buildCommand(base, { ...form, searchWords: { en: "", ru: "", kk: "" } }, false).searchWords, {});
  assert.notEqual(formSignature(edited), formSignature(form), "editing words makes the form dirty");
  // A payload without the field (an older server) loads as empty text.
  assert.deepEqual(formFromPayload(simplePayload()).searchWords, { en: "", ru: "", kk: "" });
});

test("smart search M2: Generate fills only empty languages unless replacing all; the request carries name, family, categories and option labels", async () => {
  const { applyGeneratedSearchWords, searchWordsRequest } = await import("../../src/components/admin/product-editor/editor-state.ts");
  const current = { en: "my word", ru: "  ", kk: "" };
  const generated = { en: ["fenix"], ru: ["феникс", "часы"], kk: [] };
  assert.deepEqual(applyGeneratedSearchWords(current, generated, false), { en: "my word", ru: "феникс, часы", kk: "" });
  assert.deepEqual(applyGeneratedSearchWords(current, generated, true), { en: "fenix", ru: "феникс, часы", kk: "" });
  const form = { ...blankForm(), name: " fēnix 9 Pro ", family: "fēnix", categories: [{ key: "watches", primary: true }, { key: "gone", primary: false }],
    options: [{ id: "o1", name: "Size", values: [{ id: "a", label: "43 mm" }, { id: "b", label: "47 mm" }] }, { id: "o2", name: "Display", values: [{ id: "c", label: "AMOLED" }, { id: "d", label: "43 mm" }] }] };
  assert.deepEqual(searchWordsRequest(form, new Map([["watches", "Smartwatches"]])), { name: "fēnix 9 Pro", family: "fēnix", categories: ["Smartwatches"], options: ["43 mm", "47 mm", "AMOLED"] });
});

test("2026-12-08: re-importing over a priced product keeps prices of matching SKUs (imports carry none)", () => {
  const priced = { ...blankForm(), name: "Old", sku: "GARMIN-1", price: 5000, variants: [
    { id: "a", sku: "010-1", title: "A", selections: {}, price: 300000, originalPrice: 350000, stock: 2, status: "active", isDefault: true, imageIds: [] },
  ] };
  const draft = { name: "New", sku: "GARMIN-1", price: null, variants: [
    { id: "var-010-1", sku: "010-1", title: "A", selections: {}, price: null, stock: 0, status: "active", isDefault: true, imageIds: [] },
    { id: "var-010-2", sku: "010-2", title: "B", selections: {}, price: null, stock: 0, status: "active", isDefault: false, imageIds: [] },
  ] };
  const form = applyImportedDraft(priced, draft, null);
  assert.deepEqual(form.variants.map(v => [v.sku, v.price, v.originalPrice ?? null]), [["010-1", 300000, 350000], ["010-2", null, null]]);
  assert.equal(form.price, 5000, "a simple-product price already set is kept too");
});

// Review 2026-12-08: imports carry no price; re-importing a simple product keeps its price and compare-at.
test("re-import of a simple product keeps the price and compare-at", () => {
  const form = { ...blankForm(), price: 250000, originalPrice: 300000 };
  const next = applyImportedDraft(form, { name: "Imported", price: null, originalPrice: null }, null);
  assert.equal(next.price, 250000);
  assert.equal(next.originalPrice, 300000);
});
