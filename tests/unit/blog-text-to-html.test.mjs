// 2026-12-08: older plain-text blog bodies open in CKEditor as escaped paragraphs; HTML bodies are unchanged.
import assert from "node:assert/strict";
import { test } from "node:test";
import { textToBlogHtml } from "../../src/components/admin/blog-editor/text-to-html.ts";

test("plain text becomes one escaped paragraph per non-empty line", () => {
  assert.equal(textToBlogHtml("First line\r\n\n  Distance < 5 km & pace > 3  \n"), "<p>First line</p><p>Distance &lt; 5 km &amp; pace &gt; 3</p>");
  assert.equal(textToBlogHtml(""), "");
});

test("HTML bodies are returned unchanged", () => {
  const html = '<h2>Run</h2><figure class="image"><img src="/uploads/blog/a.jpg"></figure>';
  assert.equal(textToBlogHtml(html), html);
});
