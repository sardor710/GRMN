// Task 18A. A small allowlist sanitizer for editor rich text (blog body). It keeps basic formatting
// and safe links and drops everything else: scripts, styles, embedded media and frames with their
// content, every attribute except a safe `href`, event handlers, comments and unsafe URLs.
// Text outside tags is kept; a stray `<` is escaped. Tags are balanced (review I1): a close tag with
// no matching open tag is dropped, anything left open is closed at the end, and links never nest.
// Every scan stops at the next `<` or `>`, so the work stays linear in the input (review I2).
import { LAYOUT_TABLE_CLASS, RESIZED_IMAGE_CLASS, resizedImageWidth } from "../../lib/overview/allowlist.ts";

const ALLOWED = new Set(["p", "br", "strong", "em", "b", "i", "u", "ul", "ol", "li", "a", "h2", "h3", "h4", "blockquote", "code", "pre"]);
const VOID = new Set(["br"]);
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|noscript|template|svg|math|textarea|select)\b[\s\S]*?(<\/\1\s*>|$)/gi;
const SAFE_HREF = /^(https?:\/\/[^\s"'<>\\]+|\/(?![/\\])[^\s"'<>\\]*|#[^\s"'<>\\]*|mailto:[^\s"'<>\\]+)$/i;

function attribute(attributes: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attributes);
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
}
const escapeAttribute = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

export function sanitizeRichText(input: string): string {
  const cleaned = input.replace(/<!--[\s\S]*?(-->|$)/g, "").replace(DROP_WITH_CONTENT, "");
  const open: string[] = [];
  let out = "";
  for (const token of cleaned.match(/<\/?[A-Za-z][^<>]*>|<|>|[^<>]+/g) ?? []) {
    if (token === "<") { out += "&lt;"; continue; }
    if (token === ">") { out += "&gt;"; continue; }
    if (!token.startsWith("<")) { out += token; continue; }
    const tag = /^<(\/?)([A-Za-z][A-Za-z0-9]*)([^<>]*?)\/?>$/.exec(token);
    if (!tag) continue;
    const [, closing, rawName, attributes] = tag, name = rawName.toLowerCase();
    if (!ALLOWED.has(name)) continue;
    if (VOID.has(name)) { if (!closing) out += `<${name}>`; continue; }
    if (closing) {
      const at = open.lastIndexOf(name);
      if (at < 0) continue;
      while (open.length > at) out += `</${open.pop()}>`;
      continue;
    }
    if (name === "a") {
      if (open.includes("a")) continue;
      const href = attribute(attributes, "href")?.trim();
      out += href && SAFE_HREF.test(href) ? `<a href="${escapeAttribute(href)}" rel="noopener noreferrer">` : "<a>";
    } else out += `<${name}>`;
    open.push(name);
  }
  while (open.length) out += `</${open.pop()}>`;
  return out;
}

// 2026-12-08 (owner): blog bodies are written in CKEditor 5. The same tokenizer as sanitizeRichText (linear,
// balanced), with what the editor produces for text, headings, lists, links, quotes, tables, pictures and
// YouTube media blocks. Pictures: /uploads/… or https only (CKEditor uploads go to /uploads/blog). Media: YouTube
// only, kept as the editor's <figure class="media"><oembed url> block, which the article page turns into a
// click-to-play poster. Attribute values are decoded once and re-escaped, so the result is idempotent.
const BLOG_TAGS = new Set([...ALLOWED, "h2", "h3", "h4", "s", "hr", "figure", "figcaption", "img", "oembed", "table", "thead", "tbody", "tr", "th", "td"]);
const BLOG_VOID = new Set(["br", "hr", "img"]);
const FIGURE_CLASSES = new Set([RESIZED_IMAGE_CLASS, "image", "image-style-side", "image-style-align-left", "image-style-align-right", "image-style-align-center", "image-style-block-align-left", "image-style-block-align-right", "media", "table"]);
const BLOG_IMAGE_SRC = /^(https:\/\/[^\s"'<>\\]+|\/uploads\/(?!.*\.\.)[^\s"'<>\\?#]+)$/i;
const YOUTUBE_URL = /^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?v=|shorts\/|embed\/)|youtu\.be\/)[A-Za-z0-9_-]{11}([?&#][^\s"'<>\\]*)?$/;
const decodeEntities = (value: string) => value
  .replace(/&#(\d{1,7});/g, (_, code: string) => { const n = Number(code); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ""; })
  .replace(/&#x([0-9a-f]{1,6});/gi, (_, code: string) => { const n = parseInt(code, 16); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ""; })
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const blogAttribute = (value: string) => decodeEntities(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function blogOpenTag(name: string, attributes: string): string | null {
  const get = (key: string) => { const value = attribute(attributes, key); return value === null ? null : decodeEntities(value).trim(); };
  if (name === "img") {
    const src = get("src");
    if (!src || !BLOG_IMAGE_SRC.test(src)) return null;
    const alt = get("alt");
    return `<img src="${blogAttribute(src)}"${alt !== null ? ` alt="${blogAttribute(alt)}"` : ""}>`;
  }
  if (name === "figure") {
    const classes = [...new Set((get("class") ?? "").split(/\s+/).filter(token => FIGURE_CLASSES.has(token)))];
    // An editor-resized picture (owner 2026-12-09): an image figure keeps image_resized + its percentage width,
    // rebuilt from the parsed number; any other figure, or one without a valid width, loses both.
    const width = classes.includes("image") ? resizedImageWidth(get("style")) : null;
    const kept = [...classes.filter(token => token !== RESIZED_IMAGE_CLASS), ...(width ? [RESIZED_IMAGE_CLASS] : [])];
    return `<figure${kept.length ? ` class="${kept.join(" ")}"` : ""}${width ? ` style="${width}"` : ""}>`;
  }
  if (name === "oembed") {
    const url = get("url");
    return url && YOUTUBE_URL.test(url) ? `<oembed url="${blogAttribute(url)}">` : null;
  }
  if (name === "table") {
    // Owner 2026-12-10: a CKEditor layout table (a grid for pictures and text, no borders) keeps its class and role.
    const layout = (get("class") ?? "").split(/\s+/).includes(LAYOUT_TABLE_CLASS);
    return layout ? `<table class="${LAYOUT_TABLE_CLASS}" role="presentation">` : "<table>";
  }
  if (name === "td" || name === "th") {
    const span = (key: string) => { const value = get(key); return value && /^([1-9]|1[0-9]|20)$/.test(value) ? ` ${key}="${value}"` : ""; };
    return `<${name}${span("colspan")}${span("rowspan")}>`;
  }
  return `<${name}>`;
}

/** Sanitized blog body HTML (CKEditor output). Used on save (base and translations) and again when rendering. */
export function sanitizeBlogHtml(input: string): string {
  const cleaned = String(input ?? "").replace(/<!--[\s\S]*?(-->|$)/g, "").replace(DROP_WITH_CONTENT, "");
  const open: string[] = [];
  let out = "";
  for (const token of cleaned.match(/<\/?[A-Za-z][^<>]*>|<|>|[^<>]+/g) ?? []) {
    if (token === "<") { out += "&lt;"; continue; }
    if (token === ">") { out += "&gt;"; continue; }
    if (!token.startsWith("<")) { out += token; continue; }
    const tag = /^<(\/?)([A-Za-z][A-Za-z0-9]*)([^<>]*?)\/?>$/.exec(token);
    if (!tag) continue;
    const [, closing, rawName, attributes] = tag, name = rawName.toLowerCase();
    if (!BLOG_TAGS.has(name)) continue;
    if (BLOG_VOID.has(name)) { if (!closing) { const html = blogOpenTag(name, attributes); if (html) out += html; } continue; }
    if (closing) {
      const at = open.lastIndexOf(name);
      if (at < 0) continue;
      while (open.length > at) out += `</${open.pop()}>`;
      continue;
    }
    if (name === "a") {
      if (open.includes("a")) continue;
      // Decoded once and re-escaped (like img/oembed), so `&amp;` in a query string stays one `&` across saves.
      const raw = attribute(attributes, "href"), href = raw === null ? null : decodeEntities(raw).trim();
      out += href && SAFE_HREF.test(href) ? `<a href="${blogAttribute(href)}" rel="noopener noreferrer">` : "<a>";
      open.push(name);
      continue;
    }
    const html = blogOpenTag(name, attributes);
    if (!html) continue;
    out += html;
    open.push(name);
  }
  while (open.length) out += `</${open.pop()}>`;
  return out;
}

/** Plain text for fields shown as text (excerpts, meta descriptions): every tag is removed. */
export function plainText(input: string): string {
  return input.replace(/<!--[\s\S]*?(-->|$)/g, "").replace(DROP_WITH_CONTENT, "").replace(/<\/?[A-Za-z][^<>]*>/g, "").replace(/\s+/g, " ").trim();
}
