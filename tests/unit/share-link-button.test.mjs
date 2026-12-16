// ShareLinkButton (src/components/admin/preview/): header button that opens the private-link panel.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const source = readFileSync("src/components/admin/preview/ShareLinkButton.tsx", "utf8");

test("exports ShareLinkButton, labelled 'Share link', wrapping PreviewLinkPanel with kind/id/status/lang", () => {
  assert.match(source, /export function ShareLinkButton\(/);
  assert.match(source, /aria-label=\{t\("share\.label"\)\}/);
  assert.equal(JSON.parse(readFileSync("messages/admin/en/preview.json", "utf8")).share.label, "Share link");
  assert.match(source, /<PreviewLinkPanel kind=\{kind\} id=\{id\} status=\{status\} lang=\{lang\} \/>/);
});

test("is wired into the product editor header and the blog editor", () => {
  assert.match(readFileSync("src/components/admin/product-editor/ProductEditor.tsx", "utf8"), /<ShareLinkButton kind="product" id=\{editor\.productKey\} status=\{savedStatus\} \/>/);
  assert.match(readFileSync("src/app/admin/blogs/_components/BlogEditor.tsx", "utf8"), /<ShareLinkButton kind="blog"/);
});
