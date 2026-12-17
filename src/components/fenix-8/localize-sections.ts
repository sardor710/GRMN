// The fēnix 8 minisite body is static HTML (sections.ts). For ru and kk its visible text nodes and
// alt/title attributes are swapped for the translations in `Fenix8.sections.<section>.<index>`,
// where <index> counts the translatable texts of that section in document order.
// English keeps the markup untouched (messages/en.json holds the same texts, guarded by a unit test).

const TEXT_OR_ATTR = /(>)([^<>]+)(?=<)|(\s(?:alt|title)=")([^"]+)(?=")/g;
const ENTITY = /&[#\w]+;/g;
const UNITS = /\b(?:mm|g|GB|ATM|AMOLED|MIP|GNSS|GPS|ECG|HRV|LED|AFib|REM|SOS)\b/gi;

/** True when the text holds a real word (not only numbers, units, entities, ids or symbols). */
export function isTranslatableText(raw: string): boolean {
  const text = raw.replace(ENTITY, " ").replace(/\s+/g, " ").trim();
  if (/^[a-z0-9]+(-[a-z0-9]+)+$/.test(text) || /^(sub-nav|health-|message-app$)/.test(text)) return false;
  if (/[\u3400-\u9fff]/.test(text)) return true;
  return /[A-Za-z]{3,}/.test(text.replace(UNITS, " ").replace(/\d+(\.\d+)?\s*(days|hours)\b/g, " "));
}

/** The translatable texts of one section's HTML, whitespace collapsed, in document order. */
export function sectionTexts(html: string): string[] {
  const out: string[] = [];
  html.replace(TEXT_OR_ATTR, (match, _a, text: string | undefined, _b, attr: string | undefined) => {
    const value = text ?? attr ?? "";
    if (isTranslatableText(value)) out.push(value.replace(/\s+/g, " ").trim());
    return match;
  });
  return out;
}

/** Replaces each translatable text with `translate(index)`, keeping the surrounding whitespace. */
export function localizeSectionHtml(html: string, translate: (index: number) => string | null): string {
  let index = 0;
  return html.replace(TEXT_OR_ATTR, (match, gt: string | undefined, text: string | undefined, attrOpen: string | undefined, attr: string | undefined) => {
    const value = text ?? attr ?? "";
    if (!isTranslatableText(value)) return match;
    const translated = translate(index++);
    if (translated === null) return match;
    if (gt !== undefined) {
      const lead = /^\s*/.exec(value)?.[0] ?? "";
      const trail = /\s*$/.exec(value)?.[0] ?? "";
      return `>${lead}${translated}${trail}`;
    }
    return `${attrOpen}${translated}`;
  });
}
