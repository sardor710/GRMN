// Plan 2026-12-06 M2: the admin panel has its own language (cookie GRMN_ADMIN_LOCALE, en/ru/kk, default en) and its
// own message files, one per section per locale (messages/admin/{en,ru,kk}/<section>.json). Breaks caught: a junk
// cookie crashing the admin or picking a storefront default, a key added in English but forgotten in ru/kk, a stale
// ru/kk key whose English source was removed, a section file nobody registered, ICU plural forms missing for ru/kk.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";
import { ADMIN_LOCALES, ADMIN_LOCALE_COOKIE, resolveAdminLocale, adminLocaleCookie } from "../../src/i18n/admin.ts";

const ROOT = new URL("../../messages/admin/", import.meta.url).pathname;
const SECTIONS = ["common", "products", "orders", "clients", "staff", "homepage", "banners", "blog", "seo", "dashboard", "traffic", "discounts", "settings", "categories", "access", "logs", "footer", "preview"];

const readSection = (locale, section) => JSON.parse(fs.readFileSync(path.join(ROOT, locale, `${section}.json`), "utf8"));
function leaves(tree, prefix = "") {
  const out = new Map();
  for (const [key, value] of Object.entries(tree)) {
    const id = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") for (const [k, v] of leaves(value, id)) out.set(k, v);
    else out.set(id, value);
  }
  return out;
}

test("resolveAdminLocale falls back to en", () => {
  for (const junk of [undefined, "", "xx", "RU", "Kk", " ru", "kz", "en-US", "ru;", "null"]) assert.equal(resolveAdminLocale(junk), "en", String(junk));
  assert.equal(resolveAdminLocale("en"), "en");
  assert.equal(resolveAdminLocale("ru"), "ru");
  assert.equal(resolveAdminLocale("kk"), "kk");
  assert.deepEqual([...ADMIN_LOCALES], ["en", "ru", "kk"]);
  assert.equal(ADMIN_LOCALE_COOKIE, "GRMN_ADMIN_LOCALE");
});

test("the admin cookie is separate from the storefront one and lasts a year", () => {
  assert.notEqual(ADMIN_LOCALE_COOKIE, "NEXT_LOCALE");
  assert.equal(adminLocaleCookie("ru"), "GRMN_ADMIN_LOCALE=ru; Path=/; Max-Age=31536000; SameSite=Lax");
  assert.equal(adminLocaleCookie("bogus"), "GRMN_ADMIN_LOCALE=en; Path=/; Max-Age=31536000; SameSite=Lax");
});

test("every section has a file per locale and the index registers each section", async () => {
  for (const locale of ADMIN_LOCALES) for (const section of SECTIONS) assert.ok(fs.existsSync(path.join(ROOT, locale, `${section}.json`)), `${locale}/${section}.json`);
  for (const locale of ADMIN_LOCALES) {
    const extra = fs.readdirSync(path.join(ROOT, locale)).filter(file => !SECTIONS.includes(file.replace(/\.json$/, "")));
    assert.deepEqual(extra, [], `unregistered files in ${locale}`);
  }
  const { ADMIN_SECTIONS, adminCatalogs } = await import("../../messages/admin/index.ts");
  assert.deepEqual([...ADMIN_SECTIONS], SECTIONS);
  for (const locale of ADMIN_LOCALES) for (const section of SECTIONS) assert.deepEqual(adminCatalogs[locale][section], readSection(locale, section), `${locale}.${section}`);
});

test("every en key exists in ru and kk", () => {
  for (const section of SECTIONS) {
    const en = leaves(readSection("en", section));
    for (const locale of ["ru", "kk"]) {
      const other = leaves(readSection(locale, section));
      const missing = [...en.keys()].filter(key => !other.has(key) || typeof other.get(key) !== "string" || other.get(key).trim() === "");
      assert.deepEqual(missing, [], `${locale}/${section}.json is missing`);
    }
  }
});

test("ru/kk have no key missing from en", () => {
  for (const section of SECTIONS) {
    const en = leaves(readSection("en", section));
    for (const locale of ["ru", "kk"]) {
      const stale = [...leaves(readSection(locale, section)).keys()].filter(key => !en.has(key));
      assert.deepEqual(stale, [], `${locale}/${section}.json has keys English does not`);
    }
  }
});

// Each message parses as ICU, keeps the English placeholders, and plurals carry the forms the language needs.
const PLURAL_FORMS = { en: ["one", "other"], ru: ["one", "few", "many", "other"], kk: ["one", "other"] };
function walk(elements, visit) {
  for (const element of elements) {
    visit(element);
    if (element.type === TYPE.plural || element.type === TYPE.select) for (const option of Object.values(element.options)) walk(option.value, visit);
    if (element.type === TYPE.tag) walk(element.children, visit);
  }
}
function argumentsOf(message) {
  const names = new Set();
  walk(parse(message), element => { if ("value" in element && element.type !== TYPE.literal && element.type !== TYPE.pound) names.add(element.value); });
  return names;
}
test("messages are valid ICU, keep their placeholders and use the plural forms of each language", () => {
  for (const section of SECTIONS) {
    const en = leaves(readSection("en", section));
    for (const locale of ADMIN_LOCALES) {
      for (const [key, message] of leaves(readSection(locale, section))) {
        const id = `${locale}/${section}:${key}`;
        let ast;
        assert.doesNotThrow(() => { ast = parse(message); }, id);
        if (locale !== "en" && en.has(key)) assert.deepEqual([...argumentsOf(message)].sort(), [...argumentsOf(en.get(key))].sort(), `${id} placeholders`);
        walk(ast, element => {
          if (element.type !== TYPE.plural || element.pluralType === "ordinal") return;
          const forms = Object.keys(element.options).filter(form => !form.startsWith("="));
          for (const form of PLURAL_FORMS[locale]) assert.ok(forms.includes(form), `${id} needs plural form "${form}"`);
        });
      }
    }
  }
});

// T2.5: the checker sees English in JSX text, rendered literals (both ternary branches), label-like attributes,
// confirm/alert and en-US formatting; brand/technical words, `code` and i18n-ignore lines pass. M2's files stay clean.
test("check-admin-i18n flags hard-coded English and keeps the common scope at zero", async () => {
  const { checkSource, hasEnglish, scopeOf } = await import("../../scripts/check-admin-i18n.mjs");
  const source = [
    'export function X({ busy }) {',
    '  confirm("Delete this product?");',
    '  const nav = [{ label: "Orders", href: "/admin/orders" }, { label: "SEO" }];',
    '  const n = (5).toLocaleString("en-US");',
    '  return <div title="Edit item" aria-label={t("ok")}>',
    '    Hello there',
    '    {busy ? "Saving…" : t("save")}',
    '    <span>SKU · KZT · ₸ · GA4</span>',
    '    <span>{t("x")} — {"EN"}</span>',
    '    {/* i18n-ignore */}',
    '    <b>Ignored</b>',
    '  </div>;',
    '}',
  ].join("\n");
  const kinds = checkSource("x.tsx", source).map(f => `${f.line}:${f.kind}`);
  assert.deepEqual(kinds, ["2:confirm", "3:prop:label", "4:en-US", "5:attr:title", "6:jsx-text", "7:jsx-string"]);
  assert.equal(hasEnglish("SKU / URL / ID"), false);
  assert.equal(hasEnglish("Тауар `sku-code`"), false);
  assert.equal(scopeOf("src/components/admin/ui/Button.tsx"), "common");
  assert.equal(scopeOf("src/app/admin/products/page.tsx"), "products");
  const files = ["src/app/admin/layout.tsx", "src/app/admin/login/page.tsx", "src/components/admin/AdminSidebar.tsx", "src/components/admin/AdminHeader.tsx", "src/components/admin/AdminLanguageSwitch.tsx", "src/components/admin/LocaleTabs.tsx", "src/components/admin/AutoTranslateButton.tsx", "src/components/admin/ui/StatusBadge.tsx"];
  for (const file of files) assert.deepEqual(checkSource(file, fs.readFileSync(file, "utf8")), [], file);
});
