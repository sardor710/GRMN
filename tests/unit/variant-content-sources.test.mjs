// Migration 0045: a variant block is Custom (own override), Linked (content_sources → another variant) or Main.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseContentSources, resolveVariantBlocks } from "../../src/lib/catalog/variant-content.ts";
import { copyBlock, withCopiedBlock, withLinkedBlock, withMainBlock, cleanVariantContent } from "../../src/lib/cms/variant-content-edit.ts";

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", C = "33333333-3333-4333-8333-333333333333";
const main = { specs: [{ label: "Screen", value: "AMOLED" }], specGroups: [{ title: "General", items: [{ label: "Screen", value: "AMOLED" }] }], overviewHtml: "<p>main</p>", inTheBox: ["Watch"] };
const other = { specs: [{ label: "Screen", value: "LCD" }], specGroups: [], overviewHtml: "<p>other product</p>", inTheBox: ["Other watch"] };
const sources = new Map([
  [A, { own: { overviewHtml: "<p>A own</p>" }, product: main }],
  [B, { own: {}, product: other }],
  // C follows A for specs, but a link is never followed through the source.
  [C, { own: {}, product: other }],
]);
const lookup = (id) => sources.get(id);

test("no override and no link shows the main blocks", () => {
  const { content, origins } = resolveVariantBlocks(main, { id: "x" }, lookup);
  assert.deepEqual(content.inTheBox, ["Watch"]);
  assert.deepEqual(Object.values(origins).map((o) => o.kind), ["main", "main", "main"]);
});

test("custom wins over a link", () => {
  const { content, origins } = resolveVariantBlocks(main, { id: "x", content: { overviewHtml: "<p>mine</p>" }, sources: { overview: A } }, lookup);
  assert.equal(content.overviewHtml, "<p>mine</p>");
  assert.equal(origins.overview.kind, "custom");
});

test("linked takes the source's OWN override, else the source product's block", () => {
  const r = resolveVariantBlocks(main, { id: "x", sources: { overview: A, box: B } }, lookup);
  assert.equal(r.content.overviewHtml, "<p>A own</p>");
  assert.deepEqual(r.origins.overview, { kind: "linked", sourceId: A, explicit: true });
  assert.deepEqual(r.content.inTheBox, ["Other watch"]);
  assert.equal(r.origins.box.explicit, false);
  assert.deepEqual(r.content.specs, main.specs);
});

test("cross-product link on specs copies both flat specs and groups of the source product", () => {
  const r = resolveVariantBlocks(main, { id: "x", sources: { specs: B } }, lookup);
  assert.deepEqual(r.content.specs, other.specs);
  assert.deepEqual(r.content.specGroups, []);
});

test("a missing source, or a link to itself, falls back to main", () => {
  const r = resolveVariantBlocks(main, { id: "x", sources: { overview: "99999999-9999-4999-8999-999999999999", box: "x" } }, lookup);
  assert.equal(r.content.overviewHtml, "<p>main</p>");
  assert.deepEqual(r.origins.overview, { kind: "main", explicit: false, sourceId: "99999999-9999-4999-8999-999999999999", missing: true });
  assert.deepEqual(r.content.inTheBox, ["Watch"]);
});

test("no chaining: the lookup is asked only for the direct source", () => {
  const asked = [];
  resolveVariantBlocks(main, { id: "x", sources: { overview: A } }, (id) => { asked.push(id); return sources.get(id); });
  assert.deepEqual(asked, [A]);
});

test("parseContentSources keeps only known keys with uuid values", () => {
  assert.deepEqual(parseContentSources({ specs: A.toUpperCase(), overview: "nope", box: 3, extra: A }), { specs: A });
  assert.deepEqual(parseContentSources([A]), {});
  assert.deepEqual(parseContentSources(null), {});
});

test("copy and link helpers keep a block either custom or linked", () => {
  const copied = withCopiedBlock({}, { overview: A, box: B }, main, "overview");
  assert.equal(copied.content.overviewHtml, "<p>main</p>");
  assert.deepEqual(copied.sources, { box: B });
  const linked = withLinkedBlock(copied.content, copied.sources, "overview", C);
  assert.equal(linked.content.overviewHtml, undefined);
  assert.deepEqual(linked.sources, { box: B, overview: C });
  assert.deepEqual(withMainBlock(linked.content, linked.sources, "box"), { content: {}, sources: { overview: C } });
  // copyBlock deep-copies and tolerates partial input
  const spec = copyBlock({ specGroups: main.specGroups }, "specs");
  assert.deepEqual(spec.specs, []);
  spec.specGroups[0].items[0].value = "x";
  assert.equal(main.specGroups[0].items[0].value, "AMOLED");
  assert.deepEqual(copyBlock({}, "box"), { inTheBox: [] });
});

test("cleanVariantContent drops blank rows and rebuilds flat specs from groups", () => {
  const out = cleanVariantContent({ specGroups: [{ title: " G ", items: [{ label: " a ", value: "1" }, { label: "", value: "" }] }, { title: "empty", items: [] }], inTheBox: [" cable ", " "] });
  assert.deepEqual(out, { specGroups: [{ title: "G", items: [{ label: "a", value: "1" }] }], specs: [{ label: "a", value: "1" }], inTheBox: ["cable"] });
  assert.deepEqual(cleanVariantContent({}), {});
});
