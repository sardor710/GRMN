// Owner 2026-12-10: CKEditor HTML block, picture alignment and layout tables — what the sanitizers keep and drop.
import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeOverviewHtml } from "../../src/lib/import/garmin-parse.js";
import { sanitizeBlogHtml } from "../../src/server/content/sanitize.ts";
import { isAllowedOverviewFrameSrc } from "../../src/lib/overview/allowlist.ts";

test("overview keeps picture alignment classes and layout tables", () => {
  const html = '<figure class="image image-style-align-left image_resized" style="width:40%;"><img src="/uploads/a.jpg" alt="a"></figure>'
    + '<table class="layout-table" role="presentation"><tbody><tr><td><p>x</p></td><td><p>y</p></td></tr></tbody></table>';
  const out = sanitizeOverviewHtml(html);
  assert.match(out, /<figure class="image image-style-align-left image_resized" style="width:40%">/);
  assert.match(out, /<table class="layout-table" role="presentation">/);
  assert.doesNotMatch(sanitizeOverviewHtml('<table class="x" role="button"><tr><td>a</td></tr></table>'), /class=|role=/);
});

test("overview HTML block keeps safe inline styles and drops dangerous ones", () => {
  const out = sanitizeOverviewHtml('<div class="raw-html-embed"><div style="display:flex;gap:16px;background-color:#000;color:#fff;position:fixed;z-index:9;background:url(https://evil.example/x.png)"><p style="font-size:24px;text-align:center">Hi</p></div></div>');
  assert.match(out, /<div class="raw-html-embed">/);
  assert.match(out, /display:flex/);
  assert.match(out, /gap:16px/);
  assert.match(out, /background-color:#000/);
  assert.match(out, /font-size:24px/);
  assert.doesNotMatch(out, /position|z-index|url\(|evil/);
});

test("overview HTML block drops scripts, handlers, foreign frames and foreign pictures", () => {
  const out = sanitizeOverviewHtml('<div class="raw-html-embed"><script>alert(1)</script><img src="https://evil.example/a.jpg" onerror="alert(1)">'
    + '<iframe src="https://evil.example/x"></iframe><a href="javascript:alert(1)" onclick="x()">l</a><style>body{display:none}</style>'
    + '<div style="width:expression(alert(1))">e</div></div>');
  assert.doesNotMatch(out, /script|alert|evil|onerror|onclick|javascript|<style|expression/);
});

test("overview HTML block keeps frames from video and map sites", () => {
  const yt = sanitizeOverviewHtml('<div class="raw-html-embed"><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" width="560" height="315" allowfullscreen onload="x()"></iframe></div>');
  assert.match(yt, /<iframe src="https:\/\/www\.youtube\.com\/embed\/dQw4w9WgXcQ" width="560" height="315" allowfullscreen(="")? loading="lazy"><\/iframe>/);
  assert.ok(isAllowedOverviewFrameSrc("https://yandex.kz/map-widget/v1/?um=constructor%3Aabc"));
  assert.ok(isAllowedOverviewFrameSrc("https://www.google.com/maps/embed?pb=1"));
  for (const bad of ["http://www.youtube.com/embed/x", "https://www.youtube.com/watch?v=x", "https://evil.example/embed/", "https://www.youtube.com.evil.example/embed/x", "https://user@www.youtube.com/embed/x", "javascript:alert(1)"]) {
    assert.equal(isAllowedOverviewFrameSrc(bad), false, bad);
  }
});

test("overview sanitizing is stable across saves", () => {
  const once = sanitizeOverviewHtml('<div class="raw-html-embed"><section style="padding:24px;border-radius:8px"><h2>T</h2><iframe src="https://player.vimeo.com/video/1"></iframe></section></div><figure class="image image-style-align-right"><img src="/uploads/b.jpg" alt=""></figure>');
  assert.equal(sanitizeOverviewHtml(once), once);
});

test("blog keeps layout tables and picture alignment, still no styles or frames", () => {
  const out = sanitizeBlogHtml('<table class="layout-table" role="presentation" style="color:red"><tbody><tr><td>a</td></tr></tbody></table><table class="other"><tr><td>b</td></tr></table>'
    + '<figure class="image image-style-align-right"><img src="/uploads/c.jpg" alt=""></figure><iframe src="https://www.youtube.com/embed/x"></iframe>');
  assert.match(out, /<table class="layout-table" role="presentation"><tbody>/);
  assert.match(out, /<table><tr><td>b/);
  assert.match(out, /<figure class="image image-style-align-right">/);
  assert.doesNotMatch(out, /style=|iframe/);
});

test("embed rules apply inside an HTML block only; text cannot pose as a block", () => {
  const out = sanitizeOverviewHtml('<p style="color:red">outside</p><iframe src="https://www.youtube.com/embed/x"></iframe>'
    + '<div class="raw-html-embed"><div><div style="color:#fff">nested</div></div></div><p>grmn-embed-00000000-0000-0000-0000-000000000000-0.</p>');
  assert.match(out, /<p>outside<\/p>/);
  assert.doesNotMatch(out.split('<div class="raw-html-embed">')[0], /iframe|style=/);
  assert.match(out, /<div class="raw-html-embed"><div><div style="color:#fff">nested<\/div><\/div><\/div>/);
  assert.match(out, /<p>grmn-embed-0{8}-/);
  assert.equal(sanitizeOverviewHtml('<div class="raw-html-embed">a &lt;b&gt; &amp; c</div>'), '<div class="raw-html-embed">a &lt;b&gt; &amp; c</div>');
});

test("several HTML blocks, and a block inside a block, are each cleaned once", () => {
  const out = sanitizeOverviewHtml('<div class="raw-html-embed"><p style="color:#111">one</p></div><p>between</p>'
    + '<div class="raw-html-embed"><div class="raw-html-embed"><p style="color:#222">inner</p></div><script>x()</script></div>');
  assert.equal(out, '<div class="raw-html-embed"><p style="color:#111">one</p></div><p>between</p><div class="raw-html-embed"><div class="raw-html-embed"><p style="color:#222">inner</p></div></div>');
});
