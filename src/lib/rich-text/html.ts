// Pure helpers shared by the rich-text editor (client), the blog/info sanitizer and the storefront renderer.

const HTML_TAG = /<\/?(?:p|br|hr|h[1-6]|ul|ol|li|a|strong|em|b|i|u|s|sub|sup|blockquote|code|pre|img|figure|figcaption|table|thead|tbody|tfoot|tr|th|td|div|span|section|iframe|oembed|script|style|object|embed|svg|math|form|input|button|link|meta)(?=[\s/>])/i;

/**
 * True when `text` contains real HTML markup (a known tag), as opposed to plain text or markdown.
 * `x<y`, `<https://example.com>` and `a < b > c` are plain text.
 */
export function looksLikeHtml(text: unknown): boolean {
  return typeof text === "string" && HTML_TAG.test(text);
}

const escapeText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Legacy plain-text body to editor HTML: one `<p>` per non-blank line (the storefront's paragraph rule).
 * HTML input is returned unchanged.
 */
export function plainTextToHtml(text: string): string {
  if (looksLikeHtml(text)) return text;
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeText(line)}</p>`)
    .join("");
}
