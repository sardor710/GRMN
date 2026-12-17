// M7 (acceptance A2): customer-facing source must not grow new hard-coded English. The scan (scripts/i18n/scan-hardcoded-english.mjs)
// reads .ts/.tsx under src/components, src/app/[lang], src/lib and src/hooks (admin, traffic, analytics and seo code excluded) and
// reports JSX text, text attributes (placeholder, aria-label, title, alt, label ...), label/title/text/description/message properties,
// alert/confirm/setError-style calls and `new Error("...")`. Fix a hit by moving the text to messages/{en,ru,kk}.json
// (useTranslations / getTranslations). Only genuinely technical or brand text goes into the allow-list file, with a reason.
import assert from "node:assert/strict";
import test from "node:test";
import { isAllowed, loadAllowList, scanRepo, scanSource } from "../../scripts/i18n/scan-hardcoded-english.mjs";

test("no new hard-coded English in customer-facing source", () => {
  const hits = scanRepo();
  const report = hits.map(hit => `${hit.file}:${hit.line} [${hit.via}] ${hit.text}`).join("\n");
  assert.deepEqual(hits, [], `Hard-coded English found. Use next-intl, or allow-list it with a reason in tests/unit/fixtures/hardcoded-english-allowlist.json:\n${report}`);
});

test("every allow-list entry has a reason and still matches something (no stale entries)", () => {
  const allow = loadAllowList();
  const raw = scanRepo({ useAllowList: false });
  for (const entry of allow) {
    assert.ok(entry.reason && entry.reason.trim().length > 8, `allow-list entry for ${entry.file} needs a reason`);
    assert.ok(entry.text !== undefined || entry.pattern !== undefined, `allow-list entry for ${entry.file} needs text or pattern`);
    assert.ok(raw.some(hit => isAllowed(hit, [entry])), `stale allow-list entry (nothing matches it any more): ${entry.file} ${entry.text ?? entry.pattern}`);
  }
});

test("the scanner flags the usual ways English gets hard-coded, and ignores identifiers and translated text", () => {
  const find = source => scanSource("src/components/Demo.tsx", source).map(hit => `${hit.via}:${hit.text}`);
  assert.deepEqual(find('export const A = () => <p>Add to cart</p>;'), ["jsx-text:Add to cart"]);
  assert.deepEqual(find('export const A = () => <input placeholder="Your email" aria-label="Email address" />;'), ["attr:placeholder:Your email", "attr:aria-label:Email address"]);
  assert.deepEqual(find('export const A = () => <b>{ok ? "Saved" : "Not saved yet"}</b>;'), ["jsx-expr:Saved", "jsx-expr:Not saved yet"]);
  assert.deepEqual(find('export const rows = [{ label: "Delivery options" }];'), ["prop:label:Delivery options"]);
  assert.deepEqual(find('setError("Something went wrong");'), ["call:setError:Something went wrong"]);
  assert.deepEqual(find('export const A = () => <p className="mt-4 text-sm" data-ga="hero-cta">{t("title")}</p>;'), []);
  assert.deepEqual(find('export const A = () => <p>{"Привет, мир"}</p>;'), []);
  assert.deepEqual(find('export const A = () => <span>©</span>;'), []);
});
