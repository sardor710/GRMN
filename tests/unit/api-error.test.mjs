// M7: the storefront shows server errors in the page language. The API sends a stable code plus an English message.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createTranslator } from "use-intl/core";
import { apiErrorKey, apiErrorText } from "../../src/lib/api-error.ts";

const load = locale => JSON.parse(readFileSync(new URL(`../../messages/${locale}.json`, import.meta.url), "utf8"));
const translatorFor = locale => {
  const t = createTranslator({ locale, messages: load(locale), namespace: "ApiErrors" });
  return (key, values) => t(key, values);
};
const err = (code, message) => ({ code, message });

test("ambiguous codes are told apart by their message; unique codes map by code alone", () => {
  assert.deepEqual(apiErrorKey(err("SHIPPING_UNAVAILABLE", "We do not deliver to this address yet")), { key: "shippingUnavailable" });
  assert.deepEqual(apiErrorKey(err("INVALID_INPUT", "Invalid phone number")), { key: "invalidPhone" });
  assert.deepEqual(apiErrorKey(err("INVALID_INPUT", "Choose a region of Kazakhstan")), { key: "regionRequired" });
  assert.deepEqual(apiErrorKey(err("VERSION_CONFLICT", "This phone or email already has an account; sign in instead")), { key: "accountExists" });
  assert.deepEqual(apiErrorKey(err("VERSION_CONFLICT", "Your cart changed; reload and try again")), { key: "versionConflict" });
  assert.deepEqual(apiErrorKey(err("UNAUTHENTICATED", "Invalid or expired verification")), { key: "verificationInvalid" });
  assert.deepEqual(apiErrorKey(err("UNAUTHENTICATED", "Sign in is required")), { key: "signInRequired" });
  assert.deepEqual(apiErrorKey(err("CART_LIMIT", "A cart holds at most 100 products")), { key: "cartLimit", values: { max: 100 } });
  assert.deepEqual(apiErrorKey(err("TOO_MANY_DEMO_ORDERS", "This is a demo store: you can place at most 5 demo orders a day. Please try again tomorrow.")), { key: "tooManyDemoOrders", values: { limit: 5 } });
  assert.equal(apiErrorKey(err("SOMETHING_NEW", "Brand new")), null);
  assert.equal(apiErrorKey({ message: "no code" }), null);
});

test("English keeps the server text; ru and kk use the catalog, and unmapped errors keep the server text", () => {
  const error = err("SHIPPING_UNAVAILABLE", "We do not deliver to this address yet");
  assert.equal(apiErrorText(error, "en", translatorFor("en"), "x"), "We do not deliver to this address yet");
  assert.equal(apiErrorText(error, "ru", translatorFor("ru"), "x"), "Мы пока не доставляем по этому адресу.");
  assert.equal(apiErrorText(error, "kk", translatorFor("kk"), "x"), "Біз бұл мекенжайға әзірге жеткізбейміз.");
  assert.equal(apiErrorText(err("SOMETHING_NEW", "Brand new"), "ru", translatorFor("ru"), "x"), "Brand new");
  assert.equal(apiErrorText(new Error(""), "ru", translatorFor("ru"), "fallback"), "fallback");
  assert.match(apiErrorText(err("CART_LIMIT", "A cart holds at most 100 products"), "ru", translatorFor("ru"), "x"), /100 товаров/);
  assert.match(apiErrorText(err("INVALID_INPUT", "Some zod text"), "kk", translatorFor("kk"), "x"), /дұрыс емес/);
});

test("every key the mapper can return exists in all three catalogs", () => {
  const source = readFileSync(new URL("../../src/lib/api-error.ts", import.meta.url), "utf8");
  const keys = [...new Set([...source.matchAll(/key: "(\w+)"/g), ...source.matchAll(/: "(\w+)"[,}]/g)].map(match => match[1]))];
  for (const locale of ["en", "ru", "kk"]) {
    const catalog = load(locale).ApiErrors;
    for (const key of keys) if (/^[a-z][A-Za-z]+$/.test(key) && key !== "code") { if (!(key in catalog) && !["count", "max", "limit"].includes(key)) assert.fail(`${locale}: ApiErrors.${key} missing`); }
  }
});
