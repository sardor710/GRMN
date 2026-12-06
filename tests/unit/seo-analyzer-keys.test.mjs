// Plan 2026-12-06 M8: every SEO analyzer message and suggestion has a key that exists in the admin seo catalogs
// (en/ru/kk), with the same ICU parameters as the English text.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync(new URL("../../src/lib/seo/analyzer.ts", import.meta.url), "utf8");
const keys = [...source.matchAll(/messageKey: '([^']+)'|suggestionKeys\.push\('([^']+)'\)|: \['([a-z]+\.suggestion\.allGood)'\]/g)].map(m => m[1] ?? m[2] ?? m[3]);
const catalogs = Object.fromEntries(["en", "ru", "kk"].map(locale => [locale, JSON.parse(fs.readFileSync(new URL(`../../messages/admin/${locale}/seo.json`, import.meta.url), "utf8")).analyzer]));
const at = (tree, key) => key.split(".").reduce((node, part) => node?.[part], tree);
const params = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(",");

test("analyzer message keys exist in en/ru/kk with the same parameters", () => {
  assert.ok(keys.length >= 40, `found ${keys.length} keys`);
  for (const key of keys) {
    const en = at(catalogs.en, key);
    assert.equal(typeof en, "string", `en ${key}`);
    for (const locale of ["ru", "kk"]) {
      const text = at(catalogs[locale], key);
      assert.equal(typeof text, "string", `${locale} ${key}`);
      assert.equal(params(text), params(en), `${locale} ${key} parameters`);
    }
  }
});
