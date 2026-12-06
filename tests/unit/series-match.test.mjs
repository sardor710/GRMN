// Owner 2026-12-06 (plan M4): Series type-ahead matching.
import assert from "node:assert/strict";
import test from "node:test";
import { matchSeries, normalizeSeries } from "../../src/lib/series-match.ts";

const SERIES = [{ key: "marq", name: "MARQ" }, { key: "fenix", name: "fēnix" }, { key: "forerunner", name: "Forerunner" }, { key: "venu", name: "Venu" }];

test("series: marq suggests MARQ and is an exact match", () => {
  assert.deepEqual(matchSeries("marq", SERIES), { matches: [SERIES[0]], exact: SERIES[0] });
});
test("series: accents and case never create a duplicate", () => {
  assert.equal(matchSeries("Fenix", SERIES).exact, SERIES[1]);
  assert.equal(matchSeries("  FĒNIX ", SERIES).exact, SERIES[1]);
});
test("series: partial text suggests without an exact match; starts-with first", () => {
  assert.deepEqual(matchSeries("for", SERIES), { matches: [SERIES[2]], exact: null });
  assert.deepEqual(matchSeries("nu", SERIES).matches, [SERIES[3]]);
  assert.deepEqual(matchSeries("e", SERIES).matches.map(s => s.key), ["fenix", "forerunner", "venu"]);
});
test("series: empty query lists all; unknown name has no match", () => {
  assert.deepEqual(matchSeries("", SERIES), { matches: SERIES, exact: null });
  assert.deepEqual(matchSeries("Instinct", SERIES), { matches: [], exact: null });
  assert.equal(normalizeSeries("  Approach   S70 "), "approach s70");
});
