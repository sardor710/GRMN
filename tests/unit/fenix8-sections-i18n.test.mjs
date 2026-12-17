// The fēnix 8 minisite body is static HTML; ru and kk swap its texts by index (localize-sections.ts).
// These checks keep the English catalog in step with the markup and the translations complete.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { sections } from "../../src/components/fenix-8/sections.ts";
import { localizeSectionHtml, sectionTexts } from "../../src/components/fenix-8/localize-sections.ts";

const load = locale => JSON.parse(readFileSync(new URL(`../../messages/${locale}.json`, import.meta.url), "utf8")).Fenix8.sections;

test("every translatable text of every section has an en, ru and kk message, and en equals the markup", () => {
  const catalogs = { en: load("en"), ru: load("ru"), kk: load("kk") };
  for (const [id, html] of Object.entries(sections)) {
    sectionTexts(html).forEach((text, index) => {
      assert.equal(catalogs.en[id]?.[index], text, `en ${id}.${index}`);
      for (const locale of ["ru", "kk"]) assert.ok(catalogs[locale][id]?.[index], `${locale} ${id}.${index}`);
    });
  }
});

test("localizeSectionHtml keeps markup and surrounding whitespace, and swaps texts in order", () => {
  const html = '<div><h2>\n  Spec \n</h2><img alt="Sapphire Crystal" data-ga-title="sub-nav x"><p>Smartwatch mode</p></div>';
  const out = localizeSectionHtml(html, index => `T${index}`);
  assert.equal(out, '<div><h2>\n  T0 \n</h2><img alt="T1" data-ga-title="sub-nav x"><p>T2</p></div>');
  assert.equal(localizeSectionHtml(html, () => null), html, "a missing translation keeps the English text");
});
