// Owner 2026-12-17 (item 7): in RU / KZ the Specs, Overview and In the box pages translate the selected version's own
// block; a version that shows the main model's or a linked text says where to translate it. Component fixture, no DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import { componentFixture, nodes, nodeText } from "../helpers/component-fixture.mjs";
import * as contentState from "../../src/components/admin/product-editor/variant-content-state.ts";

const FILE = "src/components/admin/product-editor/TranslationScope.tsx";
const variant = (id, content, extra = {}) => ({ id, sku: id, title: id, selections: {}, price: 1, stock: 1, status: "active", isDefault: false, imageIds: [], content, ...extra });
const SOLAR = variant("solar", { specGroups: [{ title: "Display", items: [{ label: "Screen", value: "Solar" }] }], specs: [{ label: "Screen", value: "Solar" }] });
const PLAIN = variant("plain", undefined);
const LINKED = variant("linked", undefined, { contentSources: { specs: { variantId: "elsewhere" } }, linkedContent: { specs: { sku: "010-1", title: "Other", productName: "Other", content: {} } } });

function render(target, block = "specs") {
  const fixture = componentFixture(FILE, { modules: { "./VariantSwitcher": { VariantSwitcher: "switcher" }, "./variant-content-state": contentState } });
  const calls = [];
  const editor = { form: { variants: [SOLAR, PLAIN, LINKED], options: [] }, contentTarget: target, setContentTarget() {} };
  const tree = fixture.render({ editor, block, children: (v) => { calls.push(v?.id ?? "main"); return { type: "editor", props: { children: v?.id ?? "main" } }; } });
  return { tree, calls };
}

test("a version with its own block is translated on the page", () => {
  const { calls, tree } = render("solar");
  assert.deepEqual(calls, ["solar"]);
  assert.ok(nodes(tree).some((n) => n.type === "switcher"), "the version switcher is shown");
});

test("the main model is translated when no version is selected", () => {
  assert.deepEqual(render(null).calls, ["main"]);
});

test("a version showing the main or a linked text points to where it is translated", () => {
  const main = render("plain");
  assert.deepEqual(main.calls, []);
  assert.ok(nodes(main.tree).some((n) => n.props?.["data-translate-elsewhere"] === "main"), nodeText(main.tree));
  const linked = render("linked");
  assert.deepEqual(linked.calls, []);
  assert.ok(nodes(linked.tree).some((n) => n.props?.["data-translate-elsewhere"] === "linked"), nodeText(linked.tree));
});
