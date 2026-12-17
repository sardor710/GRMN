// Part-number search in the smart-search engine (live bug 4): `03014` must find every product with that block.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSearchIndex, searchIndex } from "../../src/lib/search/engine.ts";

const doc = (code, name, skus) => ({
  productId: code,
  productCode: code,
  kind: "device",
  names: { en: name, ru: name, kk: name },
  family: null,
  categories: [],
  words: { en: [], ru: [], kk: [] },
  variants: skus.map((sku, i) => ({ sku, labels: [], amountMinor: 100 + i, compareAtMinor: null, available: true, image: null })),
});
const index = buildSearchIndex([
  doc("A", "Alpha Watch", ["010-03014-02", "010-03014-00"]),
  doc("B", "Bravo Watch", ["010-03014-10"]),
  doc("C", "Charlie Watch", ["010-50301-40"]),
  doc("D", "Delta Watch", ["03014-99"]),
  doc("E", "Echo Watch", ["010-99999-01"]),
  doc("F", "Foxtrot 03 Watch", ["010-11111-03"]),
]);
const run = (q, limit = 8) => searchIndex(index, q, "en", limit);
const codes = (q) => run(q).hits.map((h) => h.productCode);

test("03014 finds exactly the four products that contain it, each with its matching SKU", () => {
  const hits = run("03014").hits;
  assert.deepEqual(hits.map((h) => h.productCode).sort(), ["A", "B", "C", "D"]);
  const sku = Object.fromEntries(hits.map((h) => [h.productCode, h.sku]));
  assert.equal(sku.B, "010-03014-10");
  assert.equal(sku.C, "010-50301-40");
  assert.ok(["010-03014-02", "010-03014-00"].includes(sku.A));
});

test("every common format finds the full-number product first", () => {
  for (const q of ["010-03014-02", "0100301402", "010 03014 02", " 010-03014-02 ", "010.03014.02", "010/03014/02"]) {
    const [first, ...rest] = run(q).hits;
    assert.equal(first.productCode, "A", q);
    assert.equal(first.sku, "010-03014-02", q);
    assert.equal(rest.length, 0, `${q}: ${rest.map((h) => h.productCode)}`);
  }
});

test("partial formats: 03014-02, last five digits, any inner part", () => {
  assert.equal(codes("03014-02")[0], "A");
  assert.equal(run("03014-02").hits[0].sku, "010-03014-02");
  assert.deepEqual(codes("01402"), ["A"]);
  assert.deepEqual(codes("1402"), ["A"]);
  assert.deepEqual(codes("0301 4").sort(), ["A", "B", "C", "D"]);
});

test("ranking: exact number, then prefix, then middle block, then any other part", () => {
  const idx = buildSearchIndex([
    doc("part", "P Watch", ["010-50301-40"]),
    doc("mid", "M Watch", ["010-03014-10"]),
    doc("pre", "R Watch", ["03014-99"]),
    doc("exact", "X Watch", ["03014"]),
  ]);
  assert.deepEqual(searchIndex(idx, "03014", "en", 8).hits.map((h) => h.productCode), ["exact", "pre", "mid", "part"]);
});

test("queries under 4 compact characters never match SKUs", () => {
  // "03" is only the word in Foxtrot's name, not a part of every SKU.
  assert.deepEqual(codes("03"), ["F"]);
  assert.deepEqual(codes("0-3"), []);
  assert.deepEqual(codes("010"), []);
});

test("words keep working: a name query is unaffected by the part-number scan", () => {
  assert.deepEqual(codes("alpha"), ["A"]);
  assert.deepEqual(codes("foxtrot 03"), ["F"]);
});

test("nasty input never throws", () => {
  for (const q of ["%", "_", "\\", "'", '"', "(", ")", "-", "--", "%_\\'\")(", "0".repeat(200), "😀😀😀😀😀", "поиск", "поиск 03014", "03014%", "'; DROP TABLE x;--", "\u0000", "   "]) {
    assert.doesNotThrow(() => run(q), q);
    assert.ok(Array.isArray(run(q).hits), q);
  }
});
