// Older blog bodies (and translations typed before 2026-12-08) are plain text: one paragraph per line, shown as
// text on the article page. Opening one in CKEditor turns each non-empty line into an escaped <p>, so nothing
// is read as markup. HTML bodies (anything with a tag, the article page's own test) are returned unchanged.
const escapeText = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function textToBlogHtml(value: string): string {
  const text = String(value ?? "");
  if (/<[a-z][\s\S]*>/i.test(text)) return text;
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => `<p>${escapeText(line)}</p>`).join("");
}
