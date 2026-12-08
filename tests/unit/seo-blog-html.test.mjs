// 2026-12-08: blog bodies are CKEditor HTML; the SEO checks count visible words and never put tags in a description.
import assert from "node:assert/strict";
import test from "node:test";
import { analyzeBlogSEO, blogText, generateBlogSEOMeta } from "../../src/lib/seo/analyzer.ts";

test("blogText keeps only the visible text of an HTML body", () => {
  assert.equal(blogText('<h2>Run</h2><p>Go <strong>fast</strong> &amp; far</p><figure class="image"><img src="/uploads/blog/a.jpg" alt="x"></figure>'), "Run Go fast & far");
  assert.equal(blogText("Plain text body"), "Plain text body");
});

test("the word count and the generated description ignore tags and attributes", () => {
  const content = '<p>One two three</p><figure class="media"><oembed url="https://www.youtube.com/watch?v=dQw4w9WgXcQ"></oembed></figure>';
  const report = analyzeBlogSEO({ title: "T", content });
  const depth = report.checks.find(check => /words/.test(check.message ?? ""));
  assert.match(depth.message, /\(3 words\)/);
  const meta = generateBlogSEOMeta({ title: "T", content });
  assert.doesNotMatch(meta.seoDescription, /<|oembed|youtube/);
  assert.match(meta.seoDescription, /^One two three/);
});
