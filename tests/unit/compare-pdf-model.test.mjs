// Plan 2026-12-01 (compare PDF) M1: the pure model behind the downloadable comparison PDF — only the compared
// columns (no empty slots), ₸ prices (never "$"), the link/QR URL back to the same comparison, diff-only rows.
import test from "node:test";
import assert from "node:assert/strict";
import { buildCompareRows, parseCompareItems } from "../../src/lib/compare/compare-items.ts";
import { buildPdfModel, pdfFileName, pdfOrientation } from "../../src/lib/compare/pdf/model.ts";

const SITE = "https://garmin.2well.cloud";
const NOW = new Date("2026-12-01T20:30:00Z"); // 02:30 on 2 Dec in Almaty (UTC+5)

function item(id, sku, extra = {}) {
  return {
    productId: id, sku, name: `Watch ${id}`, image: `/images/${id}.jpg`, price: { minor: "40000000" }, variants: [],
    content: { specs: [], specGroups: [] }, ...extra,
  };
}
const a = item("a", "A1", {
  variants: [{ sku: "A1", label: "47 mm" }, { sku: "A2", label: "51 mm" }],
  content: { specs: [], specGroups: [{ title: "General", items: [{ label: "Lens", value: "Sapphire" }, { label: "Weight", value: "73 g" }] }, { title: "Sensors", items: [{ label: "GPS", value: "Yes" }] }] },
});
const b = item("b", "B1", {
  price: { minor: "30000000" }, compareAt: { minor: "35000000" },
  content: { specs: [], specGroups: [{ title: "General", items: [{ label: "Lens", value: "Sapphire" }, { label: "Weight", value: "56 g" }] }, { title: "Sensors", items: [{ label: "GPS", value: "Yes" }] }] },
});
const rows = (items) => buildCompareRows(items.map((i) => i.content), "Specs");
const model = (items, opts = {}) => buildPdfModel({ items, groups: rows(items), locale: "en", onlyDifferences: false, now: NOW, siteUrl: SITE, ...opts });

test("orientation: up to 3 columns portrait, 4–5 landscape", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(pdfOrientation), ["portrait", "portrait", "portrait", "landscape", "landscape"]);
  assert.equal(model([a, b]).orientation, "portrait");
});

test("two products give exactly two columns and two values per row (no empty slots)", () => {
  const m = model([a, b]);
  assert.equal(m.columns.length, 2);
  for (const group of m.groups) for (const row of group.rows) assert.equal(row.values.length, 2);
});

test("only differences keeps differing rows and drops groups left empty", () => {
  const m = model([a, b], { onlyDifferences: true });
  assert.deepEqual(m.groups.map((g) => g.title), ["General"]);
  assert.deepEqual(m.groups[0].rows.map((r) => r.label), ["Weight"]);
});

test("link/QR URL is the absolute, localized compare URL with the same items (+diff, no search)", () => {
  assert.equal(model([a, b], { locale: "ru", onlyDifferences: true }).url, `${SITE}/ru/compare?item=a~A1&item=b~B1&diff=1`);
  assert.equal(model([a, b], { locale: "kk" }).url, `${SITE}/kz/compare?item=a~A1&item=b~B1`);
  assert.equal(model([a]).url, `${SITE}/en/compare?item=a~A1`);
});

test("prices are tenge in every locale, never dollars; a sale keeps the original", () => {
  for (const locale of ["en", "ru", "kk"]) {
    const m = model([a, b], { locale });
    const text = m.columns.map((c) => `${c.price} ${c.original ?? ""}`).join(" ");
    assert.ok(!text.includes("$"), text);
    assert.match(m.columns[0].price, locale === "en" ? /KZT/ : /₸/);
  }
  const [first, second] = model([a, b]).columns;
  assert.equal(first.original, null);
  assert.match(second.original ?? "", /350,000/);
  assert.match(second.price, /300,000/);
});

test("an unconverted legacy price shows no currency sign; a missing price shows a dash", () => {
  const m = model([item("u", "U1", { price: { major: "749.99" }, unconverted: true }), item("n", "N1", { price: null })]);
  assert.ok(!/[$₸]|KZT/.test(m.columns[0].price), m.columns[0].price);
  assert.equal(m.columns[1].price, "—");
});

test("variant label comes from the chosen SKU; null without variants", () => {
  const [first, second] = model([a, b]).columns;
  assert.equal(first.variantLabel, "47 mm");
  assert.equal(second.variantLabel, null);
});

test("prices-as-of date and file name use the Almaty calendar day", () => {
  const m = model([a, b]);
  assert.match(m.pricesAsOf, /2 December 2026/);
  assert.equal(pdfFileName(NOW), "garmin-compare-2026-12-02.pdf");
  assert.match(model([a], { locale: "ru" }).pricesAsOf, /2 декабря 2026/);
});

test("the query is parsed like the page: at most five items", () => {
  const refs = parseCompareItems("item=1&item=2&item=3&item=4&item=5&item=6");
  assert.equal(refs.length, 5);
});
