// The variant switcher / "Import from…" state helpers and the contentSources part of the product command.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProductCommand } from "../../src/server/cms/product-command.ts";
import { blankForm, buildCommand } from "../../src/components/admin/product-editor/editor-state.ts";
import {
  applyImport, blockState, contentCounts, importOverwrites, importSourceFromForm, linkBlocker, makeCustom, resetToMain, shownContent, variantBlockBadges, activeTarget,
} from "../../src/components/admin/product-editor/variant-content-state.ts";

const V1 = "11111111-1111-4111-8111-111111111111", V2 = "22222222-2222-4222-8222-222222222222";
const variant = (id, extra = {}) => ({ id, sku: `S-${id.slice(0, 2)}`, title: id.slice(0, 2), selections: {}, price: 1, stock: 0, status: "active", isDefault: false, imageIds: [], ...extra });
const form = (variants = [variant(V1), variant(V2)]) => ({
  ...blankForm(), name: "P", sku: "P-1", price: 1,
  specGroups: [{ title: "G", items: [{ label: "Screen", value: "AMOLED" }] }], overviewHtml: "<p>main</p>", inTheBox: [{ label: "Watch", image: "/a.jpg" }], variants,
});

test("main shows the product blocks; custom and linked are shown per block", () => {
  const f = form([variant(V1, { content: { overviewHtml: "<p>own</p>" }, contentSources: { box: V2 }, linkedContent: { box: { sourceId: V2, sku: "S", title: "t", productKey: "k", productName: "n", content: { inTheBox: ["Linked"] } } } }), variant(V2)]);
  const shown = shownContent(f, V1);
  assert.equal(shown.overviewHtml, "<p>own</p>");
  assert.deepEqual(shown.inTheBox, ["Linked"]);
  assert.deepEqual(shown.specs, [{ label: "Screen", value: "AMOLED" }]);
  assert.deepEqual(shownContent(f, null).inTheBox, ["Watch"]);
  assert.deepEqual(variantBlockBadges(f.variants[0]).map((b) => `${b.block}:${b.kind}`), ["overview:custom", "box:linked"]);
  assert.deepEqual(contentCounts(f, V1), { rows: 1, box: 1 });
});

test("a link whose source is gone shows main and is flagged missing", () => {
  const v = variant(V1, { contentSources: { specs: V2 }, linkedContent: { specs: { sourceId: V2, sku: "", title: "", productKey: "", productName: "", missing: true } } });
  assert.deepEqual(blockState(v, "specs").missing, true);
  assert.equal(shownContent(form([v]), V1).specGroups[0].title, "G");
});

test("make custom copies what is shown; use main clears override and link but keeps explicit empty objects", () => {
  const f = makeCustom(form(), V1, "overview");
  assert.equal(f.variants[0].content.overviewHtml, "<p>main</p>");
  const back = resetToMain(f, V1, "overview");
  assert.deepEqual(back.variants[0].content, {});
  assert.deepEqual(back.variants[0].contentSources, {});
  assert.equal(makeCustom(form(), V1, "box", "blank").variants[0].content.inTheBox.length, 0);
});

test("import: copy becomes custom, link follows (never both), main can only be copied into", () => {
  const f = form();
  const src = { content: { specs: [], specGroups: [], overviewHtml: "<p>src</p>", inTheBox: ["X"] }, variant: { id: V2, sku: "S-22", title: "22", productKey: "k", productName: "Other" } };
  const linked = applyImport(f, V1, src, ["overview"], "link");
  assert.deepEqual(linked.variants[0].contentSources, { overview: V2 });
  assert.equal(linked.variants[0].linkedContent.overview.content.overviewHtml, "<p>src</p>");
  assert.equal(blockState(linked.variants[0], "overview").kind, "linked");
  const copied = applyImport(linked, V1, src, ["overview", "box"], "copy");
  assert.deepEqual(copied.variants[0].contentSources, {});
  assert.equal(copied.variants[0].content.overviewHtml, "<p>src</p>");
  assert.deepEqual(copied.variants[0].content.inTheBox, ["X"]);
  assert.equal(applyImport(f, null, src, ["overview"], "link"), f);
  const intoMain = applyImport(f, null, { ...src, inTheBoxItems: [{ label: "Z", image: "/z.jpg" }] }, ["box", "overview", "specs"], "copy");
  assert.deepEqual(intoMain.inTheBox, [{ label: "Z", image: "/z.jpg" }]);
  assert.equal(intoMain.overviewHtml, "<p>src</p>");
  assert.deepEqual(intoMain.specGroups, []);
  assert.deepEqual(importOverwrites(copied, V1, ["overview", "specs"]), ["overview"]);
  assert.deepEqual(importOverwrites(f, null, ["overview", "specs", "box"]), ["overview", "specs", "box"]);
});

test("link blockers: itself, main model source, unsaved variant", () => {
  const f = form([variant(V1), variant("local-1")]);
  const own = importSourceFromForm(f, "k", "P", V1);
  assert.match(linkBlocker(f, V1, own), /itself/);
  assert.match(linkBlocker(f, V1, importSourceFromForm(f, "k", "P", null)), /main model/);
  assert.match(linkBlocker(f, V1, importSourceFromForm(f, "k", "P", "local-1")), /not saved/);
  assert.equal(linkBlocker(f, V1, { ...own, variant: { ...own.variant, id: V2 } }), null);
  assert.equal(activeTarget(f, "gone"), null);
});

test("buildCommand sends content and contentSources as objects (so clearing works) and cleans blank rows", () => {
  const f = form([variant(V1, { content: { inTheBox: ["a", " "] }, contentSources: {} })]);
  const command = buildCommand({}, f, true);
  assert.deepEqual(command.variants[0].content, { inTheBox: ["a"] });
  assert.deepEqual(command.variants[0].contentSources, {});
});

test("product command: contentSources validated, linked echoes accepted, unknown blocks refused", () => {
  const base = { name: "P", sku: "A", price: "1", status: "draft", options: [{ id: "o", key: "k", name: "K", display: "buttons", values: [{ id: "v", key: "v", label: "V" }] }] };
  const v = (extra) => ({ id: V1, sku: "A-1", title: "t", selections: { o: "v" }, price: "1", status: "draft", ...extra });
  const ok = (extra) => parseProductCommand({ ...base, variants: [v(extra)] });
  const r = ok({ contentSources: { specs: V2.toUpperCase(), box: V2 }, linkedContent: { specs: {} }, linkedByCount: 2 });
  assert.ok(r.ok, r.ok ? "" : r.message);
  assert.deepEqual(r.command.variants[0].contentSources, { specs: V2, box: V2 });
  assert.equal(ok({ contentSources: {} }).ok, true);
  assert.equal(ok({ contentSources: { specs: "not-a-uuid" } }).ok, false);
  assert.equal(ok({ contentSources: { overviewHtml: V2 } }).ok, false);
});
