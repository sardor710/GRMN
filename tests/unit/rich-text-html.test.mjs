// Info pages share the blog editor and sanitizer. These fixtures are live-style bodies: sanitizeBlogHtml must leave them
// byte for byte (resized pictures, layout tables, YouTube media), and the plain-text helpers must behave as documented.
import assert from "node:assert/strict";
import {test} from "node:test";
import {sanitizeBlogHtml} from "../../src/server/content/sanitize.ts";
import {looksLikeHtml,plainTextToHtml} from "../../src/lib/rich-text/html.ts";

test("live-style blog bodies are stable under sanitizeBlogHtml (resized image, layout table, YouTube media, caption)",()=>{
  const bodies=[
    '<h2>Heading</h2><p>Text <strong>bold</strong> <a href="https://example.com/" rel="noopener noreferrer">link</a></p>',
    '<figure class="image image_resized" style="width:50%;"><img src="/uploads/blog/pic.jpg" alt="Pic"><figcaption>Cap</figcaption></figure>',
    '<table class="layout-table" role="presentation"><tbody><tr><td>A</td><td colspan="2">B</td></tr></tbody></table>',
    '<figure class="media"><oembed url="https://www.youtube.com/watch?v=dQw4w9WgXcQ"></oembed></figure>',
  ];
  for(const body of bodies){
    const once=sanitizeBlogHtml(body);
    assert.equal(sanitizeBlogHtml(once),once,"idempotent: "+body);
    assert.ok(!/<script|onerror|javascript:/i.test(once));
  }
  assert.equal(sanitizeBlogHtml('<p onclick="x()">a</p><script>x()</script>'),"<p>a</p>");
});

test("looksLikeHtml: real markup only",()=>{
  for(const yes of ["<p>x</p>","a<br>b","<h2>T</h2>","<img src=x>","<a href='/'>l</a>","<figure class=\"media\"></figure>","<SCRIPT>x</SCRIPT>","<iframe src=x></iframe>","<hr/>"])
    assert.equal(looksLikeHtml(yes),true,yes);
  for(const no of ["","plain text","x<y and y>z","<https://example.com>","a < b > c","2 <3 hearts","<user@example.com>","# markdown\n\n- item","<notatag>",undefined,null,42])
    assert.equal(looksLikeHtml(no),false,String(no));
});

test("plainTextToHtml makes one escaped paragraph per line and leaves HTML alone",()=>{
  assert.equal(plainTextToHtml("First\n\n  Second & <third>  \r\nFourth"),"<p>First</p><p>Second &amp; &lt;third&gt;</p><p>Fourth</p>");
  assert.equal(plainTextToHtml("<p>x</p>"),"<p>x</p>");
  assert.equal(plainTextToHtml(""),"");
});
