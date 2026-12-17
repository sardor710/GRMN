// M5: the editor preview (ProductPreviewModal) renders Overview / Specs / In the Box of the SELECTED version. Component fixture (no DOM):
// nested function components are expanded by hand so their hooks run in a stable order, and the selection is changed through the real option buttons.
import assert from "node:assert/strict";
import { test } from "node:test";
import { componentFixture, nodes, nodeText } from "../helpers/component-fixture.mjs";
import * as previewContent from "../../src/components/admin/product-editor/preview-content.ts";
import * as productVariants from "../../src/lib/cms/product-variants.ts";

const FILE = "src/components/admin/product-editor/ProductPreviewModal.tsx";
const AMOLED = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", SOLAR = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", MICRO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const group = (value) => [{ title: "Display", items: [{ label: "Screen", value }] }];
const variant = (id, sku, value, extra = {}) => ({ id, sku, title: value, selections: { display: value }, price: 100, stock: 1, status: "active", isDefault: false, imageIds: [], ...extra });
const product = (variants, extra = {}) => ({
  name: "fenix 8", sku: "010-02905-11", family: "fenix", description: "", price: 100, stock: 1, image: "", images: [], defaultImageId: "",
  options: [{ id: "display", name: "Display", display: "buttons", values: ["AMOLED", "Solar", "MicroLED"].map((label) => ({ id: label, label })) }],
  overviewHtml: "<p>amoled</p>", specGroups: group("AMOLED"), inTheBox: [{ label: "AMOLED box" }], variants, ...extra,
});
const variants = () => [
  variant(AMOLED, "010-02905-11", "AMOLED", { isDefault: true }),
  variant(SOLAR, "010-02906-21", "Solar", { content: { overviewHtml: "<p>solar</p>", specGroups: group("Solar"), specs: [{ label: "Screen", value: "Solar" }], inTheBox: ["Solar box"] } }),
  variant(MICRO, "010-03380-01", "MicroLED", { content: { overviewHtml: "<p>micro</p>", specGroups: group("MicroLED"), specs: [{ label: "Screen", value: "MicroLED" }], inTheBox: ["Micro box"] } }),
];

function mount(props) {
  const fixture = componentFixture(FILE, { modules: {
    "lucide-react": { ChevronLeft: "svg", ChevronRight: "svg" },
    "@/components/GarminBadge": { GarminBadge: "badge" },
    "@/components/product/OverviewContent": { OverviewContent: "overview" },
    "@/lib/admin/preview-html": { previewSafeHtml: (html) => html },
    "@/lib/cms/product-variants": productVariants,
    "./EditorDialog": { EditorDialog: "dialog" },
    "./preview-content": previewContent,
    "./shared": { galleryFor: () => [], secondaryButtonClass: "" },
  } });
  // Expands every function component (depth first, fixed order) so useState hooks keep their slots across renders.
  const expand = (tree) => {
    if (Array.isArray(tree)) return tree.map(expand);
    if (!tree || typeof tree !== "object") return tree;
    if (typeof tree.type === "function") return expand(tree.type(tree.props));
    return { ...tree, props: { ...tree.props, children: expand(tree.props?.children) } };
  };
  const render = () => expand(fixture.render({ open: true, onClose() {}, product: props.product, initialLocale: props.initialLocale }));
  const tab = (name) => nodes(render()).find((n) => n.props?.role === "tab" && nodeText(n).trim() === name);
  const pick = (label) => nodes(render()).find((n) => n.props?.role === "radio" && nodeText(n).trim() === label).props.onClick();
  const panel = () => nodes(render()).find((n) => n.props?.role === "tabpanel");
  return { render, tab, pick, panel };
}

test("selecting another version changes Overview, Specs and In the Box together with the part number", () => {
  const m = mount({ product: product(variants()) });
  assert.match(nodeText(m.render()), /010-02905-11/);
  assert.equal(nodes(m.panel()).find((n) => n.type === "overview").props.html, "<p>amoled</p>");
  m.tab("Specs").props.onClick();
  assert.match(nodeText(m.panel()), /AMOLED/);
  m.tab("In the Box").props.onClick();
  assert.match(nodeText(m.panel()), /AMOLED box/);

  m.pick("Solar");
  assert.match(nodeText(m.render()), /010-02906-21/);
  assert.match(nodeText(m.panel()), /Solar box/, "the open In the Box tab follows");
  assert.doesNotMatch(nodeText(m.panel()), /AMOLED box/);
  m.tab("Specs").props.onClick();
  assert.match(nodeText(m.panel()), /Solar/);
  assert.doesNotMatch(nodeText(m.panel()), /AMOLED/);
  m.tab("Overview").props.onClick();
  assert.equal(nodes(m.panel()).find((n) => n.type === "overview").props.html, "<p>solar</p>");

  m.pick("MicroLED");
  assert.match(nodeText(m.render()), /010-03380-01/);
  assert.equal(nodes(m.panel()).find((n) => n.type === "overview").props.html, "<p>micro</p>");
  m.tab("Specs").props.onClick();
  assert.match(nodeText(m.panel()), /MicroLED/);
  m.tab("In the Box").props.onClick();
  assert.match(nodeText(m.panel()), /Micro box/);

  m.pick("AMOLED");
  assert.match(nodeText(m.panel()), /AMOLED box/, "back to the default shows the main blocks");
});

test("an unsaved edit of a version's Specs shows in the preview; a version without content shows the main blocks", () => {
  const v = variants();
  v[1] = { ...v[1], content: { ...v[1].content, specGroups: group("Solar edited") } };
  v.push(variant("dddddddd-dddd-4ddd-8ddd-dddddddddddd", "010-NEW", "Plain"));
  const m = mount({ product: product(v, { options: [{ id: "display", name: "Display", display: "buttons", values: ["AMOLED", "Solar", "MicroLED", "Plain"].map((label) => ({ id: label, label })) }] }) });
  m.pick("Solar");
  m.tab("Specs").props.onClick();
  assert.match(nodeText(m.panel()), /Solar edited/);
  m.pick("Plain");
  assert.match(nodeText(m.panel()), /AMOLED/);
});
