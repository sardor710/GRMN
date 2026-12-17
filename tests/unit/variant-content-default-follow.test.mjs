// M4b (2026-12-17): the default model's Specs, In the box and Overview live in the product-level blocks, so changing the
// default variant from A to B makes B's content the default content. Empty fields of B fall back to the product's, and
// every other variant keeps showing exactly what it showed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { followDefaultVariant, resolveDefaultContent, resolveVariantBlocks } from "../../src/lib/catalog/variant-content.ts";
import { blankForm } from "../../src/components/admin/product-editor/editor-state.ts";
import { followDefaultInForm, shownContent } from "../../src/components/admin/product-editor/variant-content-state.ts";
import { followDefaultTranslations } from "../../src/lib/cms/variant-content-edit.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const product = {
  specs: [{ label: "Screen", value: "MIP" }],
  specGroups: [{ title: "Display", items: [{ label: "Screen", value: "MIP" }] }],
  overviewHtml: "<p>product</p>",
  inTheBox: ["Watch", "Cable"],
};
const bContent = {
  specs: [{ label: "Screen", value: "AMOLED" }],
  specGroups: [{ title: "Display", items: [{ label: "Screen", value: "AMOLED" }] }],
  overviewHtml: "<p>amoled</p>",
  inTheBox: ["Watch", "Cable", "Strap"],
};
const v = (id, extra = {}) => ({ id, isDefault: false, ...extra });
const shown = (p, variant, variants) => resolveVariantBlocks(p, variant, (id) => {
  const s = variants.find((x) => x.id === id);
  return s ? { own: s.content ?? {}, product: p } : undefined;
}).content;

test("the default's own content wins over the product's", () => {
  const out = resolveDefaultContent(product, [v(A), v(B, { isDefault: true, content: bContent })]);
  assert.deepEqual(out.overviewHtml, "<p>amoled</p>");
  assert.deepEqual(out.inTheBox, bContent.inTheBox);
  assert.deepEqual(out.specGroups, bContent.specGroups);
  assert.deepEqual(out.specs, bContent.specs);
});

test("a default with no content, empty arrays or a blank overview falls back to the product, block by block", () => {
  for (const content of [undefined, {}, { specs: [], specGroups: [], overviewHtml: "  ", inTheBox: [] }, { inTheBox: [" "], specGroups: [{ title: "", items: [{ label: " ", value: "" }] }] }]) {
    const out = resolveDefaultContent(product, [v(A), v(B, { isDefault: true, ...(content ? { content } : {}) })]);
    assert.deepEqual(out, { specs: product.specs, specGroups: product.specGroups, overviewHtml: product.overviewHtml, inTheBox: product.inTheBox });
  }
  const partial = resolveDefaultContent(product, [v(B, { isDefault: true, content: { inTheBox: ["Only"] } })]);
  assert.deepEqual(partial.inTheBox, ["Only"]);
  assert.equal(partial.overviewHtml, "<p>product</p>");
  assert.deepEqual(partial.specGroups, product.specGroups);
});

test("a default that follows another variant's block takes that block; no default flag means the first variant", () => {
  const source = v(C, { content: { overviewHtml: "<p>c</p>" } });
  const out = resolveDefaultContent(product, [v(B, { isDefault: true, sources: { overview: C } }), source], (id) => (id === C ? { own: source.content, product } : undefined));
  assert.equal(out.overviewHtml, "<p>c</p>");
  assert.equal(resolveDefaultContent(product, [v(B, { content: bContent })]).overviewHtml, "<p>amoled</p>");
  assert.deepEqual(resolveDefaultContent(product, []).inTheBox, product.inTheBox);
});

test("changing the default A -> B: B's content becomes the product's; A and C keep showing what they showed", () => {
  const variants = [v(A, { isDefault: false }), v(B, { isDefault: true, content: bContent }), v(C, { content: { inTheBox: ["Own box"] } })];
  const before = Object.fromEntries(variants.map((x) => [x.id, shown(product, x, variants)]));
  const lookup = (id) => { const s = variants.find((x) => x.id === id); return s ? { own: s.content ?? {}, product } : undefined; };
  const out = followDefaultVariant(product, variants, lookup);
  assert.equal(out.product.overviewHtml, "<p>amoled</p>");
  assert.deepEqual(out.product.inTheBox, bContent.inTheBox);
  assert.deepEqual(out.product.specGroups, bContent.specGroups);
  assert.deepEqual(out.product.specs, bContent.specs);
  assert.deepEqual(out.moved.sort(), ["box", "overview", "specs"]);
  // The new default now inherits (its text lives in the product blocks); the others are untouched in what they show.
  const next = out.variants;
  assert.deepEqual(next.find((x) => x.id === B).content, {});
  for (const x of next) assert.deepEqual(shown(out.product, x, next), before[x.id], `variant ${x.id} must look the same`);
  assert.deepEqual(next.find((x) => x.id === A).content.overviewHtml, "<p>product</p>");
  assert.deepEqual(next.find((x) => x.id === C).content.inTheBox, ["Own box"]);
  assert.ok(out.frozen.some((f) => f.id === A && f.block === "overview"));
  assert.ok(!out.frozen.some((f) => f.id === C && f.block === "box"));
});

test("changing the default to a variant with empty content does not blank the product", () => {
  const variants = [v(A), v(B, { isDefault: true, content: { specs: [], specGroups: [], inTheBox: [], overviewHtml: "" } })];
  const out = followDefaultVariant(product, variants, () => undefined);
  assert.deepEqual(out.product, { ...product });
  assert.deepEqual(out.moved, []);
  assert.deepEqual(out.frozen, []);
  // B's own, empty blocks would blank its page (the product page is the default page): they are dropped so B inherits.
  assert.deepEqual(out.cleared.sort(), ["box", "overview", "specs"]);
  assert.deepEqual(out.variants.find((x) => x.id === B).content, {});
  assert.deepEqual(resolveDefaultContent(out.product, out.variants), { specs: product.specs, specGroups: product.specGroups, overviewHtml: product.overviewHtml, inTheBox: product.inTheBox });
});

test("following twice equals following once (the editor and the server both apply it)", () => {
  const variants = [v(A), v(B, { isDefault: true, content: bContent }), v(C, { sources: { box: B } })];
  const lookup = (id) => { const s = variants.find((x) => x.id === id); return s ? { own: s.content ?? {}, product } : undefined; };
  const once = followDefaultVariant(product, variants, lookup);
  const lookup2 = (id) => { const s = once.variants.find((x) => x.id === id); return s ? { own: s.content ?? {}, product: once.product } : undefined; };
  const twice = followDefaultVariant(once.product, once.variants, lookup2);
  assert.deepEqual(twice.product, once.product);
  assert.deepEqual(twice.variants, once.variants);
  assert.deepEqual(twice.moved, []);
  assert.deepEqual(twice.frozen, []);
});

test("translations follow: the new default's translated block replaces the product's, frozen variants keep the old text", () => {
  const translations = {
    ru: { overviewHtml: "<p>старый</p>", variants: { [B]: { content: { overviewHtml: "<p>амолед</p>" } } } },
    kk: { name: "Х" },
  };
  const out = followDefaultTranslations(translations, translations, { moved: ["overview"], frozen: [{ id: A, block: "overview" }], defaultId: B });
  assert.equal(out.ru.overviewHtml, "<p>амолед</p>");
  assert.deepEqual(out.ru.variants, { [A]: { content: { overviewHtml: "<p>старый</p>" } } });
  assert.deepEqual(out.kk, { name: "Х" });
  // A block with no translation for the new default drops the product's stale one (it falls back to the English text).
  const bare = followDefaultTranslations({ ru: { inTheBox: ["Часы"] } }, { ru: { inTheBox: ["Часы"] } }, { moved: ["box"], frozen: [], defaultId: B });
  assert.equal("inTheBox" in bare.ru, false);
});

test("editor: making B the default moves B's text into the main model and keeps every other variant's page", () => {
  const variant = (id, extra = {}) => ({ id, sku: `S-${id.slice(0, 2)}`, title: id.slice(0, 2), selections: {}, price: 1, stock: 0, status: "active", isDefault: false, imageIds: [], ...extra });
  const form = {
    ...blankForm(), name: "P", sku: "P", price: 1, specGroups: product.specGroups, overviewHtml: product.overviewHtml,
    inTheBox: [{ label: "Watch", image: "/w.jpg" }, { label: "Cable" }],
    variants: [variant(A, { isDefault: true }), variant(B, { content: bContent }), variant(C)],
  };
  const after = { ...form, variants: form.variants.map((x) => ({ ...x, isDefault: x.id === B })) };
  const out = followDefaultInForm(form, after);
  assert.equal(out.overviewHtml, "<p>amoled</p>");
  assert.deepEqual(out.inTheBox, [{ label: "Watch", image: "/w.jpg" }, { label: "Cable" }, { label: "Strap" }]);
  assert.equal(out.specGroups[0].items[0].value, "AMOLED");
  for (const id of [A, B, C]) assert.deepEqual(shownContent(out, id), shownContent(after, id), `variant ${id} shows the same text`);
  assert.deepEqual(out.variants.find((x) => x.id === B).content, {});
  assert.equal(out.variants.find((x) => x.id === A).content.overviewHtml, "<p>product</p>");
  // Nothing changes while the default stays.
  assert.equal(followDefaultInForm(form, { ...form }).overviewHtml, "<p>product</p>");
  // An empty new default leaves the product alone.
  const bare = { ...form, variants: form.variants.map((x) => ({ ...x, isDefault: x.id === C })) };
  assert.equal(followDefaultInForm(form, bare), bare);
});

test("editor: the ru overlay follows the new default, and a variant that froze the old text keeps its translation", () => {
  const variant = (id, extra = {}) => ({ id, sku: `S-${id.slice(0, 2)}`, title: id.slice(0, 2), selections: {}, price: 1, stock: 0, status: "active", isDefault: false, imageIds: [], ...extra });
  const form = {
    ...blankForm(), name: "P", sku: "P", price: 1, specGroups: product.specGroups, overviewHtml: product.overviewHtml,
    inTheBox: [{ label: "Watch" }],
    translations: { ru: { overviewHtml: "<p>старый</p>", variants: { [B]: { content: { overviewHtml: "<p>амолед</p>" } } } } },
    variants: [variant(A, { isDefault: true }), variant(B, { content: { overviewHtml: "<p>amoled</p>" } })],
  };
  const after = { ...form, variants: form.variants.map((x) => ({ ...x, isDefault: x.id === B })) };
  const out = followDefaultInForm(form, after);
  assert.equal(out.translations.ru.overviewHtml, "<p>амолед</p>");
  assert.deepEqual(out.translations.ru.variants, { [A]: { content: { overviewHtml: "<p>старый</p>" } } });
});
