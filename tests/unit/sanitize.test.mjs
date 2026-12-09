// Task 18A review fixes: the rich-text sanitizer balances tags, stays linear on hostile input,
// rejects backslash links, and the plain-text helper drops all markup.
import assert from "node:assert/strict";
import {test} from "node:test";
import {sanitizeRichText,plainText} from "../../src/server/content/sanitize.ts";

test("review I1: unbalanced tags are closed or dropped, and links never nest",()=>{
  assert.equal(sanitizeRichText('<p>Hi <a href="https://x.example">Read more'),'<p>Hi <a href="https://x.example" rel="noopener noreferrer">Read more</a></p>');
  assert.equal(sanitizeRichText("</strong>text</p>"),"text");
  assert.equal(sanitizeRichText('<a href="/a">one <a href="/b">two</a></a>'),'<a href="/a" rel="noopener noreferrer">one two</a>');
  assert.equal(sanitizeRichText("<ul><li>x</ul>"),"<ul><li>x</li></ul>");
});

test("review I2: hostile input is sanitized in linear time",()=>{
  const started=performance.now();
  sanitizeRichText("<a".repeat(25000));
  sanitizeRichText("<a href=\"".repeat(10000));
  assert.ok(performance.now()-started<500,"sanitizing took "+(performance.now()-started)+" ms");
});

test("backslash and protocol-relative links are dropped",()=>{
  assert.equal(sanitizeRichText('<a href="/\\evil.com">x</a>'),"<a>x</a>");
  assert.equal(sanitizeRichText('<a href="//evil.com">x</a>'),"<a>x</a>");
});

test("plainText strips every tag and decodes nothing into markup",()=>{
  assert.equal(plainText("<b>Short</b><script>x()</script> a < b"),"Short a < b");
});

test("Task 18B: CSV cells neutralise formulas, including padded and full-width triggers",async()=>{
  const {csvCell}=await import("../../src/server/reports/exports.ts");
  for(const value of ["=1+1","+1","-1","@SUM(A1)","\tx","\rx","\nx"," =1+1","\u00a0=1","＝1","＋1","－1","＠x"])assert.ok(csvCell(value).startsWith("\"'"),JSON.stringify(value)+" -> "+csvCell(value));
  assert.equal(csvCell('He said "hi"'),'"He said ""hi"""');
  assert.equal(csvCell(42),'"42"');
});

// 2026-12-08 (owner): blog bodies are written in CKEditor (text, headings, lists, links, quotes, tables, pictures,
// YouTube). sanitizeBlogHtml keeps exactly that and drops everything else.
test("sanitizeBlogHtml keeps CKEditor formatting, pictures, tables and YouTube media blocks", async () => {
  const { sanitizeBlogHtml } = await import("../../src/server/content/sanitize.ts");
  const html = [
    '<h2>Title</h2><h3>Sub</h3><h4>Small</h4>',
    '<p>Some <strong>bold</strong>, <i>italic</i>, <u>under</u>, <s>strike</s> and <a href="https://garmin.com/x">a link</a>.</p>',
    '<ul><li>one</li></ul><ol><li>two</li></ol><blockquote><p>quote</p></blockquote><hr>',
    '<figure class="image"><img src="/uploads/blog/a.jpg" alt="A run"><figcaption>Caption</figcaption></figure>',
    '<figure class="image image-style-side"><img src="https://res.garmin.com/x.jpg" alt=""></figure>',
    '<figure class="table"><table><thead><tr><th>H</th></tr></thead><tbody><tr><td colspan="2">C</td></tr></tbody></table></figure>',
    '<figure class="media"><oembed url="https://www.youtube.com/watch?v=dQw4w9WgXcQ"></oembed></figure>',
  ].join("");
  assert.equal(sanitizeBlogHtml(html), [
    '<h2>Title</h2><h3>Sub</h3><h4>Small</h4>',
    '<p>Some <strong>bold</strong>, <i>italic</i>, <u>under</u>, <s>strike</s> and <a href="https://garmin.com/x" rel="noopener noreferrer">a link</a>.</p>',
    '<ul><li>one</li></ul><ol><li>two</li></ol><blockquote><p>quote</p></blockquote><hr>',
    '<figure class="image"><img src="/uploads/blog/a.jpg" alt="A run"><figcaption>Caption</figcaption></figure>',
    '<figure class="image image-style-side"><img src="https://res.garmin.com/x.jpg" alt=""></figure>',
    '<figure class="table"><table><thead><tr><th>H</th></tr></thead><tbody><tr><td colspan="2">C</td></tr></tbody></table></figure>',
    '<figure class="media"><oembed url="https://www.youtube.com/watch?v=dQw4w9WgXcQ"></oembed></figure>',
  ].join(""));
  assert.equal(sanitizeBlogHtml(sanitizeBlogHtml(html)), sanitizeBlogHtml(html), "idempotent");
});

test("sanitizeBlogHtml drops scripts, handlers, javascript: and data: URLs, iframes, styles, classes and non-YouTube embeds", async () => {
  const { sanitizeBlogHtml } = await import("../../src/server/content/sanitize.ts");
  assert.equal(sanitizeBlogHtml('<p onclick="x()" style="color:red" class="evil">a<script>alert(1)</script></p>'), "<p>a</p>");
  assert.equal(sanitizeBlogHtml('<img src="x" onerror="alert(1)">'), "", "an image without an allowed source is dropped");
  assert.equal(sanitizeBlogHtml('<img src="javascript:alert(1)"><img src="data:image/png;base64,AAA"><img src="http://plain.example/x.jpg">'), "");
  assert.equal(sanitizeBlogHtml('<a href="javascript:alert(1)">x</a>'), "<a>x</a>");
  assert.equal(sanitizeBlogHtml('<iframe src="https://www.youtube.com/embed/x"></iframe><p>ok</p>'), "<p>ok</p>");
  assert.equal(sanitizeBlogHtml('<figure class="media"><oembed url="https://vimeo.com/1"></oembed></figure>'), '<figure class="media"></figure>');
  assert.equal(sanitizeBlogHtml('<figure class="media"><oembed url="https://www.youtube.com/watch?v=dQw4w9WgXcQ" onload="x()"></oembed></figure>'), '<figure class="media"><oembed url="https://www.youtube.com/watch?v=dQw4w9WgXcQ"></oembed></figure>');
  assert.equal(sanitizeBlogHtml('<td colspan="x">a</td><th rowspan="999">b</th>'), "<td>a</td><th>b</th>");
  assert.equal(sanitizeBlogHtml(`<img src="/uploads/blog/a.jpg" alt='Tom &amp; "Jerry"'>`), '<img src="/uploads/blog/a.jpg" alt="Tom &amp; &quot;Jerry&quot;">');
  assert.equal(sanitizeBlogHtml('<img src="//evil.example/x.jpg"><img src="/uploads/../etc/x.jpg">'), "");
});

test("sanitizeBlogHtml: Word / Google Docs paste keeps text and structure only", async () => {
  const { sanitizeBlogHtml } = await import("../../src/server/content/sanitize.ts");
  const pasted = '<p class="MsoNormal" style="margin:0"><span style="font-family:Calibri"><b>Hello</b> world<o:p></o:p></span></p><meta charset="utf-8"><b id="docs-internal-guid-1" style="font-weight:normal"><span>Docs</span></b>';
  assert.equal(sanitizeBlogHtml(pasted), "<p><b>Hello</b> world</p><b>Docs</b>");
});

test("sanitizeBlogHtml stays linear on hostile input", async () => {
  const { sanitizeBlogHtml } = await import("../../src/server/content/sanitize.ts");
  const started = performance.now();
  sanitizeBlogHtml("<img src=\"".repeat(20000));
  sanitizeBlogHtml("<figure class=\"".repeat(20000));
  assert.ok(performance.now() - started < 500);
});

test("sanitizeBlogHtml keeps a link's query string intact across saves (entities decoded once)",async()=>{
  const { sanitizeBlogHtml } = await import("../../src/server/content/sanitize.ts");
  const once=sanitizeBlogHtml('<p><a href="https://example.com/?a=1&amp;b=2">x</a></p>');
  assert.equal(once,'<p><a href="https://example.com/?a=1&amp;b=2" rel="noopener noreferrer">x</a></p>');
  assert.equal(sanitizeBlogHtml(once),once);
  assert.equal(sanitizeBlogHtml('<a href="javascript&#58;alert(1)">x</a>'),"<a>x</a>");
});

// Owner 2026-12-09: blog pictures are resizable in CKEditor (ImageResize, percentage width on the image figure).
test("sanitizeBlogHtml keeps an editor-resized picture's percentage width and nothing else", async () => {
  const { sanitizeBlogHtml } = await import("../../src/server/content/sanitize.ts");
  const pic = (style, cls = "image image_resized") => `<figure class="${cls}" style="${style}"><img src="/uploads/blog/a.jpg" alt="A"></figure>`;
  const once = sanitizeBlogHtml(pic("width:42.53%;"));
  assert.equal(once, '<figure class="image image_resized" style="width:42.53%"><img src="/uploads/blog/a.jpg" alt="A"></figure>');
  assert.equal(sanitizeBlogHtml(once), once, "idempotent");
  assert.equal(sanitizeBlogHtml(pic("width:50&#37;;background:url(x)")), '<figure class="image image_resized" style="width:50%"><img src="/uploads/blog/a.jpg" alt="A"></figure>');
  for (const style of ["width:150%", "width:300px", "width:calc(50%)", "height:50%", "width:50&quot; onload=&quot;x"]) {
    assert.equal(sanitizeBlogHtml(pic(style)), '<figure class="image"><img src="/uploads/blog/a.jpg" alt="A"></figure>', style);
  }
  assert.equal(sanitizeBlogHtml(pic("width:50%", "media image_resized")), '<figure class="media"><img src="/uploads/blog/a.jpg" alt="A"></figure>');
  assert.ok(!sanitizeBlogHtml('<p style="width:50%">x</p>').includes("style"));
});
