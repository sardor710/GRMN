// Live bug 4: part numbers are found by any usual format (full, no dashes, middle five digits, last digits).
import assert from "node:assert/strict";
import test from "node:test";
import { normalizePartQuery, skuMatch, skuRank } from "../../src/lib/search/part-number.ts";

test("every usual part-number format normalises to the same compact digits", () => {
  const lengths = { "010-03014-02": 10, "0100301402": 10, " 010 03014 02 ": 10, "03014-02": 7, "03014": 5 };
  for (const [input, length] of Object.entries(lengths)) {
    const out = normalizePartQuery(input);
    assert.equal(out.compact.length, length, input);
    assert.equal(out.digits, out.compact, input);
    assert.equal(out.usable, true, input);
  }
  assert.equal(normalizePartQuery("010-03014-02").compact, "0100301402");
});

test("too-short and punctuation-only input is not usable", () => {
  assert.equal(normalizePartQuery("03").usable, false);
  const nasty = normalizePartQuery("%_\\'\")(");
  assert.equal(nasty.compact, "");
  assert.equal(nasty.usable, false);
  assert.equal(normalizePartQuery("-").usable, false);
  assert.equal(normalizePartQuery("").usable, false);
});

test("letters are kept lower-case, digits are separated, long input is capped at 200 characters", () => {
  const out = normalizePartQuery("A-12 b3");
  assert.equal(out.compact, "a12b3");
  assert.equal(out.digits, "123");
  assert.equal(normalizePartQuery("1".repeat(500)).compact.length, 200);
  assert.equal(normalizePartQuery("часы fēnix").usable, false); // words, not a part number
  assert.equal(normalizePartQuery("fenix8").usable, true);
});

test("the SQL fragments use only the bound parameter", () => {
  const match = skuMatch("$3", "v.sku"), rank = skuRank("$3", "v.sku");
  assert.match(match, /position\(\$3::text in regexp_replace\(lower\(v\.sku\),'\[\^a-z0-9\]','','g'\)\) > 0/);
  assert.doesNotMatch(match, /LIKE/i);
  assert.match(rank, /THEN 3/);
  assert.match(rank, /THEN 2/);
  assert.match(rank, /THEN 1/);
  assert.match(rank, /ELSE 0/);
});

test("spaced words are not a part number; a spaced run of digits is", () => {
  assert.equal(normalizePartQuery("43 47").usable, false);
  assert.equal(normalizePartQuery("fenix 8").usable, false);
  assert.equal(normalizePartQuery("010 03014").usable, true);
  assert.equal(normalizePartQuery("03 014").usable, true);
  assert.equal(normalizePartQuery("03014").usable, true);
});
