// Pure helpers for the full-screen blog editor: form state, legacy body conversion, reading-time estimate,
// slug derivation, payload mapping and validation (which tab holds the first problem). No React, no DOM.
import { plainTextToHtml } from "../../../../lib/rich-text/html.ts";

export type BlogTab = "general" | "body" | "seo";
export type BlogLocale = "en" | "ru" | "kk";
export type BlogOverlayLocale = "ru" | "kk";
export type BlogStatusValue = "draft" | "published";

/** The translatable fields of one RU/KZ overlay (same names as the stored `translations.<locale>`). */
export interface BlogOverlay {
  title?: string;
  excerpt?: string;
  content?: string;
  category?: string;
  readingTime?: string;
  seoTitle?: string;
  seoDescription?: string;
}
export type BlogOverlayField = keyof BlogOverlay;
export type BlogOverlays = Partial<Record<BlogOverlayLocale, BlogOverlay>>;

/** The blog record as the admin API returns it (only what the editor reads). */
export interface BlogRecordLike {
  id?: string;
  version?: number;
  slug?: string;
  title?: string;
  excerpt?: string;
  content?: string;
  coverImage?: string;
  category?: string;
  readingTime?: string;
  author?: string;
  status?: string;
  publishedAt?: string;
  seoTitle?: string;
  seoDescription?: string;
  focusKeywords?: string[];
  canonicalUrl?: string;
  noIndex?: boolean;
  ogImage?: string;
  translations?: BlogOverlays;
}

export interface BlogForm {
  id?: string;
  version?: number;
  slug: string;
  /** True once the editor typed in the URL field: the slug no longer follows the title. */
  slugTouched: boolean;
  title: string;
  excerpt: string;
  /** Body as editor HTML (legacy plain text is converted on load). */
  content: string;
  coverImage: string;
  category: string;
  readingTime: string;
  /** True while the reading time is computed from the body; false once overridden by hand. */
  readingTimeAuto: boolean;
  author: string;
  status: BlogStatusValue;
  publishedAt: string;
  seoTitle: string;
  seoDescription: string;
  focusKeywords: string[];
  canonicalUrl: string;
  noIndex: boolean;
  ogImage: string;
  translations: BlogOverlays;
}

export const OVERLAY_LOCALES: readonly BlogOverlayLocale[] = ["ru", "kk"];
export const EXCERPT_LIMIT = 1000;
export const DEFAULT_AUTHOR = "Garmin Editorial Team";
const WORDS_PER_MINUTE = 200;
const SLUG_PATTERN = /^[\p{L}\p{N}_-]*$/u;

/** Visible text of an HTML fragment (tags dropped, entities for nbsp/amp decoded, whitespace collapsed). */
export function textOfHtml(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function wordCount(html: string): number {
  const text = textOfHtml(html);
  return text ? text.split(" ").length : 0;
}

/** True when the body holds text or media (an image-only or table-only article is still an article). */
export function hasBodyContent(html: string): boolean {
  return textOfHtml(html) !== "" || /<(img|iframe|oembed|table|hr)[\s/>]/i.test(html);
}

/** Whole minutes to read `html` at 200 words per minute; never below 1. */
export function estimateReadingMinutes(html: string): number {
  return Math.max(1, Math.ceil(wordCount(html) / WORDS_PER_MINUTE));
}

/** The stored reading-time label. English keeps the original "5 min read" format the storefront shows. */
export function formatReadingTime(minutes: number, locale: BlogLocale = "en"): string {
  if (locale === "ru") return `${minutes} мин чтения`;
  if (locale === "kk") return `${minutes} мин оқу`;
  return `${minutes} min read`;
}

/** Public URL slug from a title: lower case, letters/digits/_/- only (Unicode kept), no edge dashes. */
export function slugFromTitle(title: string): string {
  return title.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "");
}

/** Slug typed by hand: same alphabet as the server (`/^[\p{L}\p{N}_-]*$/u`). */
export function sanitizeSlugInput(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-");
}

function legacyBody(value: unknown): string {
  return typeof value === "string" ? plainTextToHtml(value) : "";
}

function overlaysFromRecord(source: BlogOverlays | undefined): BlogOverlays {
  const result: BlogOverlays = {};
  for (const locale of OVERLAY_LOCALES) {
    const overlay = source?.[locale];
    if (!overlay || typeof overlay !== "object") continue;
    const next: BlogOverlay = {};
    for (const [key, value] of Object.entries(overlay)) {
      if (typeof value !== "string") continue;
      next[key as BlogOverlayField] = key === "content" ? legacyBody(value) : value;
    }
    result[locale] = next;
  }
  return result;
}

export function blankBlogForm(): BlogForm {
  return {
    slug: "", slugTouched: false, title: "", excerpt: "", content: "", coverImage: "", category: "",
    readingTime: formatReadingTime(1), readingTimeAuto: true, author: DEFAULT_AUTHOR, status: "draft", publishedAt: "",
    seoTitle: "", seoDescription: "", focusKeywords: [], canonicalUrl: "", noIndex: false, ogImage: "", translations: {},
  };
}

/** Form state for a stored post. Plain-text / markdown bodies become `<p>` paragraphs (one per line) so nothing is lost. */
export function blogToForm(blog: BlogRecordLike): BlogForm {
  const content = legacyBody(blog.content);
  const readingTime = blog.readingTime ?? "";
  return {
    id: blog.id,
    version: blog.version,
    slug: blog.slug ?? "",
    slugTouched: true,
    title: blog.title ?? "",
    excerpt: blog.excerpt ?? "",
    content,
    coverImage: blog.coverImage ?? "",
    category: blog.category ?? "",
    readingTime,
    // A stored label that differs from the estimate was typed by hand: keep it.
    readingTimeAuto: readingTime === "" || readingTime === formatReadingTime(estimateReadingMinutes(content)),
    author: blog.author ?? "",
    status: blog.status === "published" ? "published" : "draft",
    publishedAt: blog.publishedAt ?? "",
    seoTitle: blog.seoTitle ?? "",
    seoDescription: blog.seoDescription ?? "",
    focusKeywords: blog.focusKeywords ?? [],
    canonicalUrl: blog.canonicalUrl ?? "",
    noIndex: blog.noIndex === true,
    ogImage: blog.ogImage ?? "",
    translations: overlaysFromRecord(blog.translations),
  };
}

/** Sets the body and, while the reading time is automatic, refreshes it from the new text. */
export function withContent(form: BlogForm, content: string): BlogForm {
  return {
    ...form,
    content,
    ...(form.readingTimeAuto ? { readingTime: formatReadingTime(estimateReadingMinutes(content)) } : {}),
  };
}

/** Sets the title and, until the URL was edited by hand, a new post's slug follows it. */
export function withTitle(form: BlogForm, title: string): BlogForm {
  const follows = !form.slugTouched && form.id === undefined;
  return { ...form, title, ...(follows ? { slug: slugFromTitle(title) } : {}) };
}

export function overlayValue(form: BlogForm, locale: BlogOverlayLocale, field: BlogOverlayField): string {
  return form.translations[locale]?.[field] ?? "";
}

export function withOverlay(form: BlogForm, locale: BlogOverlayLocale, field: BlogOverlayField, value: string): BlogForm {
  return { ...form, translations: { ...form.translations, [locale]: { ...form.translations[locale], [field]: value } } };
}

/** One overlay without its blank values and blank bodies (an empty field falls back to English on the storefront). */
export function cleanOverlay(overlay: BlogOverlay | undefined): BlogOverlay {
  const result: BlogOverlay = {};
  for (const [key, value] of Object.entries(overlay ?? {})) {
    if (typeof value !== "string") continue;
    const empty = key === "content" ? !hasBodyContent(value) : value.trim() === "";
    if (!empty) result[key as BlogOverlayField] = value;
  }
  return result;
}

/** Body for POST /api/admin/blogs (the unchanged contract). Both locales are always sent so a cleared overlay is cleared. */
export function formToPayload(form: BlogForm, status: BlogStatusValue = form.status): Record<string, unknown> {
  return {
    ...(form.id ? { id: form.id, ...(form.version === undefined ? {} : { version: form.version }) } : {}),
    slug: form.slug.trim() || slugFromTitle(form.title),
    title: form.title.trim(),
    excerpt: form.excerpt.trim(),
    content: form.content,
    coverImage: form.coverImage.trim(),
    category: form.category.trim(),
    readingTime: form.readingTime.trim(),
    author: form.author.trim(),
    status,
    seoTitle: form.seoTitle,
    seoDescription: form.seoDescription,
    focusKeywords: form.focusKeywords,
    canonicalUrl: form.canonicalUrl.trim(),
    noIndex: form.noIndex,
    ogImage: form.ogImage.trim(),
    translations: { ru: cleanOverlay(form.translations.ru), kk: cleanOverlay(form.translations.kk) },
  };
}

export type BlogProblemCode = "title" | "slug" | "excerpt" | "excerptLong" | "body";

export interface BlogProblem {
  tab: BlogTab;
  /** Key under `blog.validation` in the admin messages; the screen shows the translated text. */
  code: BlogProblemCode;
  params?: { limit: number };
  /** Id of the control to focus after jumping to the tab. */
  field: string;
  /** English text, for logs and tests. */
  message: string;
}

/** First problem that would stop the save, in tab order (General, Body, SEO); null when the post can be saved. */
export function validateBlogForm(form: BlogForm): BlogProblem | null {
  if (!form.title.trim()) return { tab: "general", field: "blog-title", code: "title", message: "Add a title." };
  const slug = form.slug.trim() || slugFromTitle(form.title);
  if (!slug || !SLUG_PATTERN.test(slug) || slug.length > 200) {
    return { tab: "general", field: "blog-slug", code: "slug", message: "The URL may use letters, digits, - and _ only (up to 200 characters)." };
  }
  if (!form.excerpt.trim()) return { tab: "general", field: "blog-excerpt", code: "excerpt", message: "Add a short excerpt for cards and social previews." };
  if (form.excerpt.length > EXCERPT_LIMIT) return { tab: "general", field: "blog-excerpt", code: "excerptLong", params: { limit: EXCERPT_LIMIT }, message: `The excerpt is longer than ${EXCERPT_LIMIT} characters.` };
  if (!hasBodyContent(form.content)) return { tab: "body", field: "blog-body", code: "body", message: "Write the article body." };
  return null;
}

/** Tab (and locale) that holds the field named by a server validation message such as "translations.ru.title: ...". */
export function problemFromServerMessage(message: string): { tab: BlogTab; locale?: BlogOverlayLocale } | null {
  const match = /^translations\.(ru|kk)\.?(\w+)?/.exec(message);
  if (!match) return null;
  const locale = match[1] as BlogOverlayLocale;
  const field = match[2];
  if (field === "content") return { tab: "body", locale };
  if (field === "seoTitle" || field === "seoDescription") return { tab: "seo", locale };
  return { tab: "general", locale };
}

/** Overlays after an Auto-translate round: plain-text results become paragraphs, like on load. */
export function withTranslations(form: BlogForm, translations: unknown): BlogForm {
  if (!translations || typeof translations !== "object") return form;
  return { ...form, translations: overlaysFromRecord(translations as BlogOverlays) };
}
