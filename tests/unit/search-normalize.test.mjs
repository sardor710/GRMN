// Smart search normaliser: tokens, Cyrillic/Kazakh → Latin transliteration and the phonetic key fold that lets
// "феникс" meet "fenix" and "форераннер" come within one edit of "forerunner".
import assert from "node:assert/strict";
import { test } from "node:test";
import { normalize, latin, key, editDistance, STOP } from "../../src/lib/search/normalize.ts";

const keys = (text) => normalize(text).map((t) => key(latin(t)));

test("Russian spelling of fēnix folds to the same key as the English one", () => {
  assert.equal(key(latin("феникс")), key("fenix"));
  assert.equal(key(latin("фēникс")), key("fenix"));
  assert.equal(key("fenix"), "feniks");
});

test("форераннер is within one edit of forerunner; инстинкт equals instinct", () => {
  assert.ok(editDistance(key(latin("форераннер")), key("forerunner")) <= 1);
  assert.equal(key(latin("инстинкт")), key("instinct"));
});

test("normalize splits case, diacritics, letter/digit boundaries and folds the unit мм", () => {
  assert.deepEqual(normalize("fenix9"), ["fenix", "9"]);
  assert.deepEqual(normalize("43mm"), ["43", "mm"]);
  assert.deepEqual(keys("FĒNIX9 Pro 43мм"), ["feniks", "9", "pro", "43", "mm"]);
  assert.deepEqual(keys("43 мм"), ["43", "mm"]);
});

test("Kazakh letters transliterate (қ→k, ұ→u and the rest)", () => {
  assert.equal(latin("құс"), "kus");
  assert.equal(latin("әғқңөұүһі"), "agknouuhi");
  assert.deepEqual(keys("Смарт-сағат"), ["smart", "sagat"]);
});

test("the rest of the Cyrillic table", () => {
  assert.equal(latin("хцчшщюяёеэыйьъ"), "htschshschyuyaeeeyy");
});

test("phonetic fold: x, c, q, w, ph, y, ee and doubled letters", () => {
  assert.equal(key("xqcw"), "kskv");
  assert.equal(key("phyee"), "fi");
  assert.equal(key("phone"), "fone");
  assert.equal(key("forerunner"), "foreruner");
  assert.equal(key("mm"), "mm");
});

test("qu folds to kv so Latin quick meets Cyrillic квик", () => {
  assert.equal(key("quickfit"), "kvikfit");
  assert.equal(key(latin("квикфит")), key("quickfit"));
});

test("numbers are never folded: doubled digits stay (22 is not 2, 1100 is not 10)", () => {
  assert.equal(key("22"), "22");
  assert.equal(key("1100"), "1100");
  assert.deepEqual(keys("QuickFit 22"), ["kvikfit", "22"]);
});

test("empty and punctuation-only input gives no tokens", () => {
  assert.deepEqual(normalize(""), []);
  assert.deepEqual(normalize("   "), []);
  assert.deepEqual(normalize("!!! --- ,,, ..."), []);
  assert.deepEqual(normalize("🙂"), []);
});

test("garmin and гармин are stop words", () => {
  assert.ok(STOP.has("garmin"));
  assert.ok(STOP.has("гармин"));
});

test("editDistance counts a transposition as one edit", () => {
  assert.equal(editDistance("fenks", "feniks"), 1);
  assert.equal(editDistance("abcd", "abdc"), 1);
  assert.equal(editDistance("", "abc"), 3);
});
