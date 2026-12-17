// M5 (2026-12-17): the editor preview's Overview / Specs / In the Box follow the SELECTED version, not the model's main blocks.
// previewContentFor(product, variant, locale) is pure: Custom (own override) > Linked (another version) > main; an empty block never blanks a tab.
import assert from "node:assert/strict";
import { test } from "node:test";
import { previewContentFor } from "../../src/components/admin/product-editor/preview-content.ts";

const AMOLED = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", SOLAR = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", MICRO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", PLAIN = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const variant = (id, extra = {}) => ({ id, sku: id.slice(0, 4), title: id.slice(0, 4), selections: {}, price: 1, stock: 1, status: "active", isDefault: false, imageIds: [], ...extra });
const group = (value) => [{ title: "Display", items: [{ label: "Screen", value }] }];
const solarOwn = { overviewHtml: "<p>solar</p>", specs: [{ label: "Screen", value: "Solar" }], specGroups: group("Solar"), inTheBox: ["Watch", "Solar cable"] };
const product = (variants, extra = {}) => ({
  overviewHtml: "<p>amoled</p>", specGroups: group("AMOLED"), inTheBox: [{ label: "Watch", image: "/w.jpg" }, { label: "Cable" }],
  variants, ...extra,
});
const base = () => [
  variant(AMOLED, { isDefault: true }),
  variant(SOLAR, { content: solarOwn }),
  variant(MICRO, { content: { overviewHtml: "<p>micro</p>", specGroups: group("MicroLED"), inTheBox: ["Watch", "Micro charger"] } }),
  variant(PLAIN),
];

test("a version with its own blocks shows them in all three tabs", () => {
  const p = product(base());
  const solar = previewContentFor(p, SOLAR);
  assert.equal(solar.overviewHtml, "<p>solar</p>");
  assert.equal(solar.specGroups[0].items[0].value, "Solar");
  assert.deepEqual(solar.inTheBox.map((i) => i.label), ["Watch", "Solar cable"]);
  const micro = previewContentFor(p, p.variants[2]);
  assert.equal(micro.overviewHtml, "<p>micro</p>");
  assert.equal(micro.specGroups[0].items[0].value, "MicroLED");
  assert.deepEqual(micro.inTheBox.map((i) => i.label), ["Watch", "Micro charger"]);
});

test("the default version and a version without content show the main blocks (photos of the main box kept)", () => {
  const p = product(base());
  for (const v of [AMOLED, PLAIN, null, undefined]) {
    const c = previewContentFor(p, v);
    assert.equal(c.overviewHtml, "<p>amoled</p>");
    assert.equal(c.specGroups[0].items[0].value, "AMOLED");
    assert.deepEqual(c.inTheBox, [{ label: "Watch", image: "/w.jpg" }, { label: "Cable" }]);
  }
});

test("the default version's own content is the default content", () => {
  const p = product([variant(AMOLED, { isDefault: true, content: { overviewHtml: "<p>default own</p>" } }), variant(SOLAR)]);
  assert.equal(previewContentFor(p, AMOLED).overviewHtml, "<p>default own</p>");
  assert.equal(previewContentFor(p, SOLAR).overviewHtml, "<p>amoled</p>");
});

test("a Linked block shows the source version's text (live form state, contentSources key)", () => {
  const variants = base();
  variants[3] = variant(PLAIN, { contentSources: { overview: SOLAR, box: MICRO } });
  const c = previewContentFor(product(variants), PLAIN);
  assert.equal(c.overviewHtml, "<p>solar</p>");
  assert.deepEqual(c.inTheBox.map((i) => i.label), ["Watch", "Micro charger"]);
  assert.equal(c.specGroups[0].items[0].value, "AMOLED", "unlinked block stays main");
});

test("a Linked block whose source is not in this form uses the admin read's linkedContent snapshot", () => {
  const ext = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const v = variant(PLAIN, { contentSources: { specs: ext }, linkedContent: { specs: { sourceId: ext, sku: "X", title: "x", productKey: "k", productName: "n", content: { specs: [{ label: "Screen", value: "Other" }], specGroups: group("Other") } } } });
  assert.equal(previewContentFor(product([variant(AMOLED, { isDefault: true }), v]), PLAIN).specGroups[0].items[0].value, "Other");
});

test("an edited (unsaved) source text shows in the linked version", () => {
  const variants = base();
  variants[3] = variant(PLAIN, { contentSources: { overview: SOLAR } });
  variants[1] = variant(SOLAR, { content: { ...solarOwn, overviewHtml: "<p>solar edited</p>" } });
  assert.equal(previewContentFor(product(variants), PLAIN).overviewHtml, "<p>solar edited</p>");
});

test("an empty or absent block falls back to the main blocks, never blank", () => {
  const variants = base();
  variants[1] = variant(SOLAR, { content: { overviewHtml: "  ", specGroups: [], inTheBox: [""] } });
  const c = previewContentFor(product(variants), SOLAR);
  assert.equal(c.overviewHtml, "<p>amoled</p>");
  assert.equal(c.specGroups[0].items[0].value, "AMOLED");
  assert.deepEqual(c.inTheBox.map((i) => i.label), ["Watch", "Cable"]);
});

test("an unknown variant id falls back to main; legacy products without blocks give empty content", () => {
  assert.equal(previewContentFor(product(base()), "nope").overviewHtml, "<p>amoled</p>");
  assert.deepEqual(previewContentFor({ variants: [] }, null), { overviewHtml: "", specGroups: [], inTheBox: [] });
});

test("ru: the selected version's translated text is used; main and a missing translation fall back", () => {
  const translations = { ru: {
    overviewHtml: "<p>amoled ru</p>", specGroups: [{ title: "Дисплей", items: [{ label: "Экран", value: "AMOLED ru" }] }], inTheBox: ["Часы", "Кабель"],
    variants: { [SOLAR]: { content: { overviewHtml: "<p>solar ru</p>", specGroups: [{ title: "Дисплей", items: [{ label: "Экран", value: "Solar ru" }] }] } } },
  } };
  const p = product(base(), { translations });
  const solar = previewContentFor(p, SOLAR, "ru");
  assert.equal(solar.overviewHtml, "<p>solar ru</p>");
  assert.equal(solar.specGroups[0].items[0].value, "Solar ru");
  assert.deepEqual(solar.inTheBox.map((i) => i.label), ["Watch", "Solar cable"], "no translation for the box: the English own block");
  const main = previewContentFor(p, PLAIN, "ru");
  assert.equal(main.overviewHtml, "<p>amoled ru</p>");
  assert.deepEqual(main.inTheBox, [{ label: "Часы", image: "/w.jpg" }, { label: "Кабель" }]);
  assert.equal(previewContentFor(p, SOLAR, "kk").overviewHtml, "<p>solar</p>", "no kk overlay: English");
});

test("inputs are not mutated", () => {
  const p = product(base());
  const before = structuredClone(p);
  previewContentFor(p, SOLAR);
  assert.deepEqual(p, before);
});
