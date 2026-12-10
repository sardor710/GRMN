// Owner 2026-12-10 (editor plugin pack): what the new CKEditor plugins write survives the overview sanitizer, and
// nothing else rides along with it.
import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeOverviewHtml } from "../../src/lib/import/garmin-parse.js";
import { filterInlineStyle } from "../../src/lib/overview/allowlist.ts";

test("alignment, indent, Style classes, text styles, code and language spans are kept", () => {
  const html = '<p class="ov-text-center ov-indent-2">a</p><h2 class="ov-style-accent ov-text-right">h</h2>'
    + '<p><u>u</u><s>s</s><sub>b</sub><sup>p</sup><code>c</code><span lang="kk" dir="ltr">k</span></p>'
    + '<p class="ov-style-note">n</p><blockquote class="ov-style-card"><p>q</p></blockquote>'
    + '<pre><code class="language-javascript">const a = 1 &lt; 2;</code></pre>'
    + '<p><span class="ov-style-marker">m</span></p>';
  assert.equal(sanitizeOverviewHtml(html), html);
});

test("table properties, column widths, caption and alignment are kept", () => {
  const html = '<figure class="table table-style-align-left" style="width:80%;height:200px">'
    + '<table class="ck-table-resized ov-style-striped" style="background-color:#fafafa;border:2px solid hsl(0, 0%, 60%)">'
    + '<colgroup><col style="width:30%" /><col style="width:70%" /></colgroup>'
    + '<tbody><tr><td style="background-color:hsl(120, 75%, 60%);border-color:red;border-style:dashed;height:40px;padding:10px;text-align:center;vertical-align:middle">a</td><td>b</td></tr></tbody>'
    + '</table><figcaption>Cap</figcaption></figure>';
  assert.equal(sanitizeOverviewHtml(html), html);
});

test("unsafe or unknown styles, classes and languages are dropped", () => {
  const out = sanitizeOverviewHtml(
    '<p class="ov-text-middle evil" style="color:red">p</p>'
    + '<figure class="table" style="position:fixed;width:50%;background:url(https://evil.example/x.png)"><table style="width:expression(alert(1));background-color:#fff;z-index:9"><tbody><tr>'
    + '<td style="background-image:url(x);padding:var(--x);color:red;width:10px" onclick="alert(1)">a</td></tr></tbody></table></figure>'
    + '<span lang="xx" dir="up">t</span><code class="language-python evil">c</code><figure class="image" style="height:100px"><img src="/uploads/a.png"></figure>',
  );
  assert.doesNotMatch(out, /evil|ov-text-middle|position|url\(|expression|z-index|var\(|onclick|color:red|lang=|dir=|language-python|height:100px/, out);
  assert.match(out, /<figure class="table" style="width:50%">/);
  assert.match(out, /<table style="background-color:#fff">/);
  assert.match(out, /<td style="width:10px">a<\/td>/);
});

test("a product link written by the @ mention is a relative link", () => {
  assert.equal(sanitizeOverviewHtml('<p>See <a href="/p/1941179">Forerunner 170</a></p>'),
    '<p>See <a href="/p/1941179" rel="noopener noreferrer" target="_blank">Forerunner 170</a></p>');
});

test("filterInlineStyle rebuilds only allowed declarations", () => {
  assert.equal(filterInlineStyle("WIDTH: 30%; color:red; width:", ["width"]), "width:30%;");
  assert.equal(filterInlineStyle("width:/*x*/1px", ["width"]), null);
  assert.equal(filterInlineStyle(42, ["width"]), null);
});
