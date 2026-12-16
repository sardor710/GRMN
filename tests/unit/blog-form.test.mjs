// Pure helpers of the full-screen blog editor (src/app/admin/blogs/_components/blog-form.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  blankBlogForm, blogToForm, estimateReadingMinutes, formatReadingTime, formToPayload, hasBodyContent,
  problemFromServerMessage, slugFromTitle, validateBlogForm, withContent, withOverlay, withTitle, withTranslations, wordCount,
} from "../../src/app/admin/blogs/_components/blog-form.ts";

const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const valid = (patch = {}) => ({ ...blankBlogForm(), title: "Hello", excerpt: "Teaser", content: "<p>Body</p>", ...patch });

test("reading time: 200 words per minute, rounded up, at least one minute", () => {
  assert.equal(estimateReadingMinutes(""), 1);
  assert.equal(estimateReadingMinutes(`<p>${words(200)}</p>`), 1);
  assert.equal(estimateReadingMinutes(`<p>${words(201)}</p>`), 2);
  assert.equal(estimateReadingMinutes(`<h2>A</h2><p>${words(999)}</p>`), 5);
  assert.equal(formatReadingTime(5), "5 min read");
  assert.equal(formatReadingTime(3, "ru"), "3 мин чтения");
  assert.equal(wordCount("<p>one&nbsp;two</p><p>three</p>"), 3);
});

test("reading time follows the body until it is typed by hand", () => {
  let form = withContent(valid(), `<p>${words(450)}</p>`);
  assert.equal(form.readingTime, "3 min read");
  form = { ...form, readingTime: "Quick read", readingTimeAuto: false };
  assert.equal(withContent(form, `<p>${words(900)}</p>`).readingTime, "Quick read");
});

test("a stored reading time that differs from the estimate loads as manual", () => {
  assert.equal(blogToForm({ content: "<p>short</p>", readingTime: "1 min read" }).readingTimeAuto, true);
  assert.equal(blogToForm({ content: "<p>short</p>", readingTime: "12 minutes" }).readingTimeAuto, false);
});

test("slug derivation keeps Unicode letters and trims dashes; a new post follows the title until the URL is edited", () => {
  assert.equal(slugFromTitle("Қазақша жаттығу"), "қазақша-жаттығу");
  assert.equal(slugFromTitle("  Meet the new fēnix 8!  "), "meet-the-new-fēnix-8");
  let form = withTitle(blankBlogForm(), "My First Post");
  assert.equal(form.slug, "my-first-post");
  form = { ...form, slug: "custom", slugTouched: true };
  assert.equal(withTitle(form, "Other").slug, "custom");
  assert.equal(withTitle(blogToForm({ id: "1", slug: "kept", title: "T" }), "New title").slug, "kept");
});

test("legacy plain-text bodies become paragraphs without losing text; HTML is untouched", () => {
  const form = blogToForm({ content: "First line\n\nSecond x < y & z line\n  third  ", translations: { ru: { content: "Привет\nмир", title: "Т" } } });
  assert.equal(form.content, "<p>First line</p><p>Second x &lt; y &amp; z line</p><p>third</p>");
  assert.equal(form.translations.ru.content, "<p>Привет</p><p>мир</p>");
  assert.equal(form.translations.ru.title, "Т");
  const html = "<h2>Title</h2><figure class=\"table\"><table><tr><td>1</td></tr></table></figure>";
  assert.equal(blogToForm({ content: html }).content, html);
});

test("payload keeps the API contract: ids only for saved posts, trimmed fields, cleaned overlays, both locales sent", () => {
  const fresh = formToPayload(valid({ title: " Hello ", slug: "" }));
  assert.equal("id" in fresh, false);
  assert.equal(fresh.slug, "hello");
  assert.equal(fresh.title, "Hello");
  assert.equal(fresh.status, "draft");
  assert.deepEqual(fresh.translations, { ru: {}, kk: {} });
  let form = blogToForm({ id: "abc", version: 4, slug: "s", title: "T", excerpt: "E", content: "<p>B</p>", status: "published" });
  form = withOverlay(withOverlay(withOverlay(form, "ru", "title", "Заголовок"), "ru", "excerpt", "   "), "kk", "content", "<p></p>");
  const payload = formToPayload(form);
  assert.equal(payload.id, "abc");
  assert.equal(payload.version, 4);
  assert.equal(payload.status, "published");
  assert.deepEqual(payload.translations, { ru: { title: "Заголовок" }, kk: {} });
  assert.equal(formToPayload(form, "draft").status, "draft");
  assert.deepEqual(Object.keys(payload).filter((key) => !["id", "version", "slug", "title", "excerpt", "content", "coverImage", "category", "readingTime", "author", "status", "seoTitle", "seoDescription", "focusKeywords", "canonicalUrl", "noIndex", "ogImage", "translations"].includes(key)), []);
});

test("validation jumps to the tab of the first problem", () => {
  assert.deepEqual(validateBlogForm(valid({ title: " " }))?.tab, "general");
  assert.equal(validateBlogForm(valid({ title: " " }))?.field, "blog-title");
  assert.equal(validateBlogForm(valid({ slug: "bad slug!" }))?.field, "blog-slug");
  assert.equal(validateBlogForm(valid({ excerpt: "" }))?.field, "blog-excerpt");
  assert.equal(validateBlogForm(valid({ excerpt: "x".repeat(1001) }))?.tab, "general");
  assert.deepEqual([validateBlogForm(valid({ content: "<p> </p>" }))?.tab, validateBlogForm(valid({ content: "<p></p>" }))?.field], ["body", "blog-body"]);
  assert.deepEqual([validateBlogForm(valid({ title: " " }))?.code, validateBlogForm(valid({ excerpt: "x".repeat(1001) }))?.code, validateBlogForm(valid({ content: "<p></p>" }))?.code], ["title", "excerptLong", "body"]);
  assert.equal(validateBlogForm(valid()), null);
  assert.equal(validateBlogForm(valid({ content: '<figure class="image"><img src="/uploads/blog/a.jpg"></figure>' })), null);
  assert.equal(hasBodyContent("<p>&nbsp;</p>"), false);
});

test("server translation errors name the tab and locale to open", () => {
  assert.deepEqual(problemFromServerMessage("translations.ru.title is longer than 300 characters"), { tab: "general", locale: "ru" });
  assert.deepEqual(problemFromServerMessage("translations.kk.content: bad"), { tab: "body", locale: "kk" });
  assert.deepEqual(problemFromServerMessage("translations.ru.seoTitle: bad"), { tab: "seo", locale: "ru" });
  assert.equal(problemFromServerMessage("This record changed. Reload before saving."), null);
});

test("auto-translate results replace the overlays and plain text becomes paragraphs", () => {
  const form = withTranslations(valid(), { ru: { title: "Т", content: "Строка 1\nСтрока 2" }, kk: { title: "К" } });
  assert.equal(form.translations.ru.content, "<p>Строка 1</p><p>Строка 2</p>");
  assert.equal(form.translations.kk.title, "К");
  assert.equal(withTranslations(valid(), null).translations && Object.keys(valid().translations).length, 0);
});
