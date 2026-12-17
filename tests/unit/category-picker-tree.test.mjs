// Plan 2026-12-17 (category picker sync), M1: the product-editor picker is built from the same tree as the
// Admin ▸ Categories page, so the two cannot show different structures.
import assert from "node:assert/strict";
import test from "node:test";
import { buildCategoryPickerTree, filterPickerTree, pickerPath } from "../../src/lib/admin/category-picker-tree.ts";

const text = en => ({ en, ru: en, kk: en });
const adminNode = (key, name, extra = {}) => ({
  key, slug: key, kind: "catalog", name: { en: name, ru: null, kk: null }, parentKey: null, position: 0,
  navVisible: true, serialPolicy: null, productCount: 0, childCount: 0, ...extra,
});
const tax = (key, name, extra = {}) => ({ key, name, kind: "catalog", slug: key, parentKey: null, position: 0, navVisible: true, ...extra });
const link = (id, category, state = "shown", extra = {}) => ({
  id, href: `/${id}`, external: false, label: text(id), customLabel: false, hidden: false,
  category: category ? { key: category, state, name: text(category) } : null, ...extra,
});

function fixture() {
  const running = adminNode("running", "Running", { parentKey: "smartwatches", productCount: 3, position: 1 });
  const multisport = adminNode("multisport", "Multisport", { parentKey: "smartwatches", productCount: 2, position: 2 });
  const smartwatches = adminNode("smartwatches", "Smartwatches", {
    menuHref: null, placements: [{ ...running, href: null, label: null }, { ...multisport, href: null, label: null }],
    layout: { groups: [] }, customized: true,
    groups: [
      // stored out of order on purpose: column 2 first
      { id: "g-acc", column: 2, products: false, heading: text("Accessories"), hidden: false, links: [
        link("l-bands", "bands"), link("l-custom", null), link("l-hidden", "ghost", "hidden"), link("l-removed", "gone", "removed"), link("l-run", "running"),
      ] },
      { id: "g-prod", column: 1, products: true, heading: null, hidden: false, links: [] },
      { id: "g-hid", column: 3, products: false, heading: text("Soon"), hidden: true, links: [link("l-run2", "running")] },
    ],
    others: [adminNode("battery", "Battery packs", { parentKey: "smartwatches", navVisible: false })],
  });
  const outdoor = adminNode("outdoor", "Outdoor", { menuHref: null, placements: [], layout: { groups: [] }, customized: false, groups: [], others: [] });
  const bands = adminNode("bands", "Bands", { kind: "accessory", productCount: 7 });
  const quickfit = adminNode("quickfit-20", "QuickFit 20 mm", { kind: "group", parentKey: "bands" });
  return {
    epoch: "1", targets: [],
    menu: [smartwatches, outdoor],
    accessories: [{ ...bands, children: [quickfit] }],
    series: [adminNode("series-9", "Series 9", { kind: "group" }), adminNode("series-8", "Series 8", { kind: "group" })],
  };
}
const taxonomy = () => [
  tax("smartwatches", "Smartwatches"), tax("running", "Running", { parentKey: "smartwatches" }), tax("multisport", "Multisport", { parentKey: "smartwatches" }),
  tax("battery", "Battery packs", { parentKey: "smartwatches", navVisible: false }), tax("outdoor", "Outdoor"),
  tax("bands", "Bands", { kind: "accessory" }), tax("quickfit-20", "QuickFit 20 mm", { kind: "group", parentKey: "bands" }),
  tax("series-9", "Series 9", { kind: "group" }), tax("series-8", "Series 8", { kind: "group" }),
  tax("ghost", "Ghost", { navVisible: false }),
  tax("stray", "Stray category"),
];
const build = () => buildCategoryPickerTree(fixture(), taxonomy());
const keys = nodes => nodes.map(n => n.key);

test("a) top items and headings keep the Categories page order and naming", () => {
  const picker = build();
  assert.deepEqual(keys(picker.menu.map(m => m.node)), ["smartwatches", "outdoor"]);
  const headings = picker.menu[0].headings;
  assert.deepEqual(headings.map(h => h.id), ["g-prod", "g-acc", "g-hid"], "sorted by column");
  assert.deepEqual(headings.map(h => h.title), [null, "Accessories", "Soon"], "title is the English heading, null when it has none");
  assert.deepEqual(headings.map(h => h.products), [true, false, false]);
  assert.deepEqual(headings.map(h => h.hidden), [false, false, true]);
});

test("b) the Products heading lists the item's placements and never an accessory", () => {
  const products = build().menu[0].headings.find(h => h.products);
  assert.deepEqual(keys(products.nodes), ["running", "multisport"]);
  assert.ok(!build().menu.some(m => m.headings.filter(h => h.products).some(h => keys(h.nodes).includes("bands"))));
});

test("c) a link with a custom href and no category is not selectable", () => {
  const nodes = build().menu[0].headings.find(h => h.id === "g-acc").nodes;
  assert.equal(nodes.length, 3);
  assert.ok(!nodes.some(n => n.key === "l-custom" || n.name === "l-custom"));
});

test("d) a hidden category is kept with hidden: true, a removed one is dropped", () => {
  const nodes = build().menu[0].headings.find(h => h.id === "g-acc").nodes;
  assert.equal(nodes.find(n => n.key === "ghost").hidden, true);
  assert.equal(nodes.find(n => n.key === "bands").hidden, false);
  assert.ok(!nodes.some(n => n.key === "gone"));
});

test("e) a category under two headings appears under both with the same key", () => {
  const [prod, acc, hid] = build().menu[0].headings;
  assert.ok(keys(prod.nodes).includes("running") && keys(acc.nodes).includes("running") && keys(hid.nodes).includes("running"));
  assert.equal(build().menu[0].headings[1].nodes.find(n => n.key === "running").name, "Running");
});

test("f) the Accessories section lists categories with their types", () => {
  const { accessories } = build();
  assert.equal(accessories.length, 1);
  assert.equal(accessories[0].node.key, "bands");
  assert.equal(accessories[0].node.productCount, 7);
  assert.deepEqual(accessories[0].types.map(t => t.name), ["QuickFit 20 mm"]);
  assert.ok(!keys(build().menu[0].headings[0].nodes).includes("quickfit-20"));
});

test("g) a taxonomy category that appears nowhere lands in other", () => {
  const picker = build();
  assert.deepEqual(keys(picker.other), ["stray"]);
  assert.deepEqual(keys(picker.series), ["series-9", "series-8"], "series keep the page order");
  assert.deepEqual(keys(picker.menu[0].more), ["battery"]);
  assert.equal(picker.menu[0].more[0].hidden, true);
});

test("the top item itself is selectable with its own key, and carries its state", () => {
  assert.equal(build().menu[0].node.hidden, false);
  assert.equal(build().menu[0].node.name, "Smartwatches");
});

test("h) pickerPath gives the first place a key appears", () => {
  const picker = build();
  assert.deepEqual(pickerPath(picker, "bands"), ["Accessories", "Bands"], "an accessory is found in its own section before a heading link");
  assert.deepEqual(pickerPath(picker, "running"), ["Smartwatches", "Products", "Running"]);
  assert.deepEqual(pickerPath(picker, "smartwatches"), ["Smartwatches"]);
  assert.deepEqual(pickerPath(picker, "quickfit-20"), ["Accessories", "Bands", "QuickFit 20 mm"]);
  assert.deepEqual(pickerPath(picker, "battery"), ["Smartwatches", "More categories", "Battery packs"]);
  assert.deepEqual(pickerPath(picker, "series-9"), ["Series", "Series 9"]);
  assert.deepEqual(pickerPath(picker, "stray"), ["Not in the menu", "Stray category"]);
  assert.equal(pickerPath(picker, "nope"), null);
});

test("i) filterPickerTree keeps ancestors of matches and returns the keys to expand", () => {
  const { tree, expanded, matches } = filterPickerTree(build(), "run");
  assert.deepEqual(tree.menu.map(m => m.node.key), ["smartwatches"]);
  const headingIds = tree.menu[0].headings.map(h => h.id);
  assert.deepEqual(headingIds, ["g-prod", "g-acc", "g-hid"]);
  assert.deepEqual(keys(tree.menu[0].headings[0].nodes), ["running"]);
  assert.deepEqual(tree.accessories, []);
  assert.deepEqual(tree.series, []);
  assert.deepEqual(tree.other, []);
  assert.equal(matches, 3);
  assert.ok(expanded.has("smartwatches") && expanded.has("g-prod") && expanded.has("g-acc"));
  assert.ok(!expanded.has("outdoor"));
});

test("filterPickerTree: accessory match keeps its category, empty query is unchanged, no match is empty", () => {
  const picker = build();
  assert.equal(filterPickerTree(picker, "  ").tree, picker);
  const q = filterPickerTree(picker, "quickfit");
  assert.deepEqual(q.tree.accessories.map(a => [a.node.key, keys(a.types)]), [["bands", ["quickfit-20"]]]);
  assert.ok(q.expanded.has("bands"));
  const none = filterPickerTree(picker, "zzz");
  assert.equal(none.matches, 0);
  assert.deepEqual([none.tree.menu, none.tree.accessories, none.tree.series, none.tree.other], [[], [], [], []]);
});

test("edge: an empty tree builds an empty picker", () => {
  const picker = buildCategoryPickerTree({ epoch: "0", menu: [], accessories: [], series: [], targets: [] }, []);
  assert.deepEqual(picker, { menu: [], accessories: [], series: [], other: [] });
  assert.equal(pickerPath(picker, "x"), null);
});

test("edge: a link whose category is missing from the taxonomy is kept from the tree's own data", () => {
  const tree = fixture();
  const nodes = buildCategoryPickerTree(tree, taxonomy().filter(n => n.key !== "ghost")).menu[0].headings.find(h => h.id === "g-acc").nodes;
  assert.equal(nodes.find(n => n.key === "ghost").hidden, true);
  assert.equal(nodes.find(n => n.key === "ghost").name, "ghost");
});

test("edge: 200 categories build in one pass without scanning the taxonomy per node", () => {
  const tree = fixture();
  const many = Array.from({ length: 200 }, (_, i) => tax(`c${i}`, `Category ${i}`));
  tree.menu[0].groups[0].links = many.map((n, i) => link(`l${i}`, n.key));
  let reads = 0;
  const counted = new Proxy([...taxonomy(), ...many], { get(target, prop, receiver) { if (prop === Symbol.iterator) reads++; return Reflect.get(target, prop, receiver); } });
  const picker = buildCategoryPickerTree(tree, counted);
  assert.equal(picker.menu[0].headings.find(h => h.id === "g-acc").nodes.length, 200);
  assert.ok(reads <= 3, `taxonomy iterated ${reads} times`);
  assert.deepEqual(keys(picker.other), ["ghost", "stray"], "only categories no longer linked remain; the 200 listed ones are not repeated");
});

test("the watch-series folder is not offered as a category", () => {
  const picker = buildCategoryPickerTree(fixture(), [...taxonomy(), { key: "watch-series", name: "Watch series", kind: "group", parentKey: null, position: 99, navVisible: false }]);
  assert.ok(!keys(picker.other).includes("watch-series"));
});
