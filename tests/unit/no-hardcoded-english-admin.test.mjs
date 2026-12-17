// M7 (acceptance A2, admin panel): staff who work in Russian or Kazakh must not meet English that the screens could have
// translated. The admin pass of scripts/i18n/scan-hardcoded-english.mjs (`--admin`) reads src/components/admin,
// src/app/admin, src/lib/admin, the admin hooks and the admin-facing client libraries, and reports JSX text, text
// attributes, label/title/message/hint properties, alert/confirm/setError calls and `new *Error("...")`.
// Fix a hit by moving the text to messages/admin/{en,ru,kk}/<section>.json (useTranslations), or, for an Error the admin's
// own client code throws, by giving it a code (AdminClientError -> common.clientErrors.<code>). English that sits next to a
// code or key the screen already translates, brands and data samples go into the admin allow-list with a reason.
// Text carrying the older `i18n-ignore` marker (checked by scripts/check-admin-i18n.mjs) is honoured; --raw lists it.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { isAllowed, loadAllowList, scanRepo, scanSource } from "../../scripts/i18n/scan-hardcoded-english.mjs";

test("no new hard-coded English in the admin panel", () => {
  const hits = scanRepo({ admin: true });
  const report = hits.map(hit => `${hit.file}:${hit.line} [${hit.via}] ${hit.text}`).join("\n");
  assert.deepEqual(hits, [], `Hard-coded English found in the admin. Use next-intl, or allow-list it with a reason in tests/unit/fixtures/hardcoded-english-admin-allowlist.json:\n${report}`);
});

test("every admin allow-list entry has a reason and still matches something (no stale entries)", () => {
  const allow = loadAllowList({ admin: true });
  const raw = scanRepo({ useAllowList: false, admin: true });
  for (const entry of allow) {
    assert.ok(entry.reason && entry.reason.trim().length > 8, `admin allow-list entry for ${entry.file} needs a reason`);
    assert.ok(entry.text !== undefined || entry.pattern !== undefined, `admin allow-list entry for ${entry.file} needs text or pattern`);
    assert.ok(raw.some(hit => isAllowed(hit, [entry])), `stale admin allow-list entry: ${entry.file} ${entry.text ?? entry.pattern}`);
  }
});

test("the admin scan sees the shapes the storefront scan ignores, and the storefront scan stays blind to the admin trees", () => {
  const find = (source, file = "src/components/admin/Demo.tsx") => scanSource(file, source, { admin: true }).filter(hit => !hit.marked).map(hit => `${hit.via}:${hit.text}`);
  assert.deepEqual(find('throw new Error("The product could not be loaded.");'), ["new-Error:The product could not be loaded."]);
  assert.deepEqual(find('throw new PreviewLinkError("network", "The link request failed. Try again.");'), ["new-Error:The link request failed. Try again."]);
  assert.deepEqual(find('throw Error("Invalid list response");'), ["Error:Invalid list response"]);
  assert.deepEqual(find('throw new AdminClientError("saveFailed", "The change could not be saved.");'), []);
  assert.deepEqual(find('export const A = () => <button title="Archive item">{t("save")}</button>;'), ["attr:title:Archive item"]);
  assert.deepEqual(find('export const rows = [{ label: "Pre-orders" }]; // i18n-ignore'), []);
  assert.deepEqual(scanSource("src/components/admin/Demo.tsx", 'throw Error("Invalid list response");').map(hit => hit.text), []);
});

test("every AdminClientError code has a message in en, ru and kk, and nothing else", () => {
  const source = fs.readFileSync(new URL("../../src/lib/admin/client-error.ts", import.meta.url), "utf8");
  const union = /export type AdminClientErrorCode =([^;]+);/.exec(source)?.[1] ?? "";
  const codes = [...union.matchAll(/"(\w+)"/g)].map(match => match[1]).sort();
  assert.ok(codes.length > 10, "AdminClientErrorCode union not found");
  for (const locale of ["en", "ru", "kk"]) {
    const catalog = JSON.parse(fs.readFileSync(new URL(`../../messages/admin/${locale}/common.json`, import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(catalog.clientErrors ?? {}).sort(), codes, `${locale}: common.clientErrors must hold exactly the AdminClientError codes`);
  }
  // Every code the libraries throw is declared.
  const used = new Set();
  for (const file of ["src/lib/admin-collection.ts", "src/lib/dashboard-access.ts", "src/lib/admin-seo-actions.ts", "src/components/admin/product-editor/upload.ts", "src/hooks/useAdminCollection.ts", "src/hooks/useCatalogList.ts"]) {
    for (const match of fs.readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").matchAll(/new AdminClientError\(\s*"(\w+)"/g)) used.add(match[1]);
  }
  for (const code of used) assert.ok(codes.includes(code), `AdminClientError code "${code}" is not declared in the union`);
});

test("adminErrorText shows the admin-language line for an AdminClientError and keeps any other message as sent", async () => {
  const { AdminClientError, adminErrorText } = await import("../../src/lib/admin/client-error.ts");
  const t = (key, values) => `<${key}${values?.status !== undefined ? `:${values.status}` : ""}>`;
  assert.equal(adminErrorText(new AdminClientError("uploadFailed", "Upload failed (HTTP 500).", { status: 500 }), t), "<uploadFailed:500>");
  assert.equal(adminErrorText(new Error("translations.ru.title: is longer than 200 characters"), t), "translations.ru.title: is longer than 200 characters");
  assert.equal(adminErrorText("boom", t, "fallback"), "fallback");
  assert.ok(new AdminClientError("saveFailed", "x") instanceof Error);
});
