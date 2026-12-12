// M0: article HTML sanitizer (blog bodies and info pages), looksLikeHtml,.
import assert from "node:assert/strict";
import {test} from "node:test";
import {sanitizeArticleHtml,sanitizeRichText} from "../../src/server/content/sanitize.ts";
import {looksLikeHtml,plainTextToHtml} from "../../src/lib/rich-text/html.ts";

const ID="dQw4w9WgXcQ";

test("keeps basic formatting and the new article elements",()=>{
  const html='<h2>T</h2><p>a <strong>b</strong> <s>c</s> x<sub>2</sub> y<sup>3</sup></p><hr><ul><li>1</li></ul>';
  assert.equal(sanitizeArticleHtml(html),html.replace("<hr>","<hr>"));
});

test("images: https and /uploads only, numeric size, alt escaped, lazy loading added",()=>{
  assert.equal(sanitizeArticleHtml('<img src="/uploads/blog/a.webp" alt="A &amp; B" width="640" height="360">'),'<img src="/uploads/blog/a.webp" alt="A &amp; B" width="640" height="360" loading="lazy">');
  assert.equal(sanitizeArticleHtml('<img src="https://cdn.example.com/a.png?x=1&amp;y=2" alt="x" width="12px" onerror="x()" style="a:b">'),'<img src="https://cdn.example.com/a.png?x=1&amp;y=2" alt="x" loading="lazy">');
  for(const src of ["javascript:alert(1)","data:image/png;base64,AAAA","http://x.example/a.png","//evil.example/a.png","/etc/passwd","/uploads/../secret.png","jav&#x61;script:alert(1)","  "])
    assert.equal(sanitizeArticleHtml(`<img src="${src}">`),"",src);
  assert.equal(sanitizeArticleHtml('<img alt="no src">'),"");
});

test("figure, figcaption and table markup from CKEditor survive; classes are filtered",()=>{
  const html='<figure class="image"><img src="/uploads/a.png" alt="" loading="lazy"><figcaption>Cap</figcaption></figure>';
  assert.equal(sanitizeArticleHtml(html.replace(' loading="lazy"',"")),html);
  assert.equal(sanitizeArticleHtml('<figure class="image evil ov-x" style="width:5px">x</figure>'),'<figure class="image">x</figure>');
  const table='<figure class="table"><table><thead><tr><th>A</th></tr></thead><tbody><tr><td colspan="2" rowspan="3">1</td></tr></tbody></table></figure>';
  assert.equal(sanitizeArticleHtml(table.replace('rowspan="3"','rowspan="3" onclick="x()"')),table);
  assert.equal(sanitizeArticleHtml('<td colspan="999999" style="x">1</td>'),"<td>1</td>");
});

test("YouTube iframes keep only the embed URL; other iframes and content are dropped",()=>{
  const player=`<iframe src="https://www.youtube-nocookie.com/embed/${ID}" title="YouTube video" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  assert.equal(sanitizeArticleHtml(`<iframe src="https://www.youtube.com/embed/${ID}?autoplay=1" onload="x()" style="a:b" width="9"></iframe>`),player);
  assert.equal(sanitizeArticleHtml(`<iframe src="https://www.youtube-nocookie.com/embed/${ID}"></iframe>`),player);
  for(const src of ["https://evil.example/embed/"+ID,"https://www.youtube.com.evil.example/embed/"+ID,"https://youtube.com/embed/"+ID,"javascript:alert(1)","https://www.youtube.com/watch?v="+ID,"//www.youtube.com/embed/"+ID,"https://www.youtube.com/embed/short"])
    assert.equal(sanitizeArticleHtml(`<p>a</p><iframe src="${src}">hidden <b>text</b></iframe><p>b</p>`),"<p>a</p><p>b</p>",src);
  assert.equal(sanitizeArticleHtml('<iframe srcdoc="<script>x()</script>"></iframe>after'),"after");
});

test("CKEditor media embed (figure.media > oembed) becomes a YouTube player or is dropped",()=>{
  const player=`<iframe src="https://www.youtube-nocookie.com/embed/${ID}" title="YouTube video" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  assert.equal(sanitizeArticleHtml(`<figure class="media"><oembed url="https://www.youtube.com/watch?v=${ID}"></oembed></figure>`),`<figure class="media">${player}</figure>`);
  assert.equal(sanitizeArticleHtml(`<figure class="media"><oembed url="https://youtu.be/${ID}"></oembed></figure>`),`<figure class="media">${player}</figure>`);
  assert.equal(sanitizeArticleHtml('<figure class="media"><oembed url="https://vimeo.com/1"></oembed></figure>'),'<figure class="media"></figure>');
  assert.equal(sanitizeArticleHtml('<oembed url="javascript:alert(1)"></oembed>'),"");
});

test("XSS: scripts, handlers, styles, javascript: links and forms are stripped",()=>{
  assert.equal(sanitizeArticleHtml('<p onclick="x()" style="color:red" class="a">hi</p><script>alert(1)</script>'),"<p>hi</p>");
  assert.equal(sanitizeArticleHtml('<a href="javascript:alert(1)">x</a>'),"<a>x</a>");
  assert.equal(sanitizeArticleHtml('<a href="&#106;avascript:alert(1)">x</a>'),"<a>x</a>");
  assert.equal(sanitizeArticleHtml('<a href="https://x.example/?a=1&amp;b=2" onmouseover="x()" target="_blank">x</a>'),'<a href="https://x.example/?a=1&amp;b=2" rel="noopener noreferrer">x</a>');
  assert.equal(sanitizeArticleHtml('<svg onload=alert(1)><circle/></svg><style>*{}</style><form action="/x"><input></form>ok'),"ok");
  assert.equal(sanitizeArticleHtml('<img src=x onerror=alert(1)>'),"");
  assert.equal(sanitizeArticleHtml('<!-- <script> --><p>a</p>'),"<p>a</p>");
  // A `>` inside an attribute ends the tag early; what follows is escaped text, never markup.
  assert.equal(sanitizeArticleHtml('<a href="/a" title="&quot;><script>x()</script>">x</a>'),'<a href="/a" rel="noopener noreferrer">&quot;&gt;x</a>'.replace("&quot;",'"'));
  assert.equal(sanitizeArticleHtml('<img src="https://x.example/a&quot; onerror=&quot;x()">'),'');
  assert.equal(sanitizeArticleHtml('<img src="/uploads/a.png" alt="&quot; onerror=&quot;x()&quot;">'),'<img src="/uploads/a.png" alt="&quot; onerror=&quot;x()&quot;" loading="lazy">');
});

test("balanced output, linear time on hostile input, idempotent",()=>{
  assert.equal(sanitizeArticleHtml("<figure><table><tr><td>x"),"<figure><table><tr><td>x</td></tr></table></figure>");
  assert.equal(sanitizeArticleHtml("</td>text</figure>"),"text");
  const started=performance.now();
  sanitizeArticleHtml("<img ".repeat(25000));
  sanitizeArticleHtml("<iframe src=\"".repeat(10000));
  sanitizeArticleHtml("<table><tr><td>".repeat(10000));
  assert.ok(performance.now()-started<1500,"took "+(performance.now()-started)+" ms");
  const once=sanitizeArticleHtml('<p>a < b &amp; c</p><figure class="image"><img src="/uploads/a.png" alt="x"></figure><iframe src="https://www.youtube.com/embed/'+ID+'"></iframe>');
  assert.equal(sanitizeArticleHtml(once),once);
});

test("sanitizeRichText is unchanged: still drops images, tables and iframes",()=>{
  assert.equal(sanitizeRichText('<p>a</p><img src="/uploads/a.png"><table><tr><td>x</td></tr></table>'),"<p>a</p>x");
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
