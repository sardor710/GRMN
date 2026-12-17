// M7 (acceptance A2): en, ru and kk carry the same keys, no value is empty, and every translation uses the same ICU
// placeholder names as English (plural arguments also have the categories ru and kk need). Storefront and admin.
import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { checkCatalogs, scanMessage } from "../../src/i18n/messages-check.js";

const root = new URL("../../messages/", import.meta.url);
const read = url => JSON.parse(readFileSync(url, "utf8"));
const LOCALES = ["ru", "kk"];

function leaves(node, prefix = "", out = {}) {
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) leaves(value, path, out); else out[path] = value;
  }
  return out;
}

function assertParity(label, en, other, locale) {
  const result = checkCatalogs(en, other, locale);
  assert.deepEqual(result.missing, [], `${label} ${locale}: keys missing or empty`);
  assert.deepEqual(result.extra, [], `${label} ${locale}: keys that English does not have`);
  assert.deepEqual(result.badPlural, [], `${label} ${locale}: placeholders differ from English, a plural lacks a category, or the message does not parse`);
}

test("storefront catalogs: same keys, no empty values, same placeholders", () => {
  const en = read(new URL("en.json", root));
  for (const locale of LOCALES) assertParity("messages", en, read(new URL(`${locale}.json`, root)), locale);
});

test("storefront English messages parse as ICU and have no empty value", () => {
  const values = leaves(read(new URL("en.json", root)));
  for (const [key, value] of Object.entries(values)) {
    assert.equal(typeof value, "string", `${key} is not a string`);
    assert.ok(value.trim(), `${key} is empty`);
    assert.ok(scanMessage(value), `${key} is not valid ICU: ${value}`);
  }
});

test("admin catalogs: every namespace file exists in all three locales with the same keys and placeholders", () => {
  const namespaces = readdirSync(new URL("admin/en/", root)).filter(name => name.endsWith(".json")).sort();
  assert.ok(namespaces.length > 0);
  for (const locale of LOCALES) {
    assert.deepEqual(readdirSync(new URL(`admin/${locale}/`, root)).filter(name => name.endsWith(".json")).sort(), namespaces, `admin ${locale}: namespace files differ from English`);
  }
  for (const name of namespaces) {
    const en = read(new URL(`admin/en/${name}`, root));
    for (const locale of LOCALES) assertParity(`admin/${name}`, en, read(new URL(`admin/${locale}/${name}`, root)), locale);
  }
});

// Product and programme names that are the same in every language.
const BRAND_NAMES = new Set(["Footer.links.navionicsChartInstaller", "Header.links.garminMarathonSeries"]);

test("a translation is not just the English text (apart from brand names and short technical tokens)", () => {
  const en = leaves(read(new URL("en.json", root)));
  const sample = Object.entries(en).filter(([key, value]) => !BRAND_NAMES.has(key) && typeof value === "string" && /[A-Za-z]{4,}\s+[A-Za-z]{3,}\s+[A-Za-z]{3,}/.test(value));
  for (const locale of LOCALES) {
    const other = leaves(read(new URL(`${locale}.json`, root)));
    const same = sample.filter(([key, value]) => other[key] === value).map(([key]) => key);
    assert.deepEqual(same, [], `${locale}: sentences still identical to English`);
  }
});
