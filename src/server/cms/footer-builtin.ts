import "server-only";
import en from "../../../messages/en.json" with { type: "json" };
import ru from "../../../messages/ru.json" with { type: "json" };
import kk from "../../../messages/kk.json" with { type: "json" };
import { footerColumns } from "../../lib/content.ts";
import type { FooterColumn, FooterItem, FooterText } from "../../lib/footer/schema.ts";
import { LEGAL_SLUGS, SELLER, getLegalPage, type LegalBlock, type LegalLocale, type LegalSlug } from "../../lib/legal/index.ts";

// The footer the storefront shows when nothing is configured (src/lib/content.ts footerColumns + the Footer.* messages),
// in the editor's own shape, so Admin ▸ Footer starts from what is live instead of an empty page. An entry without an
// address (Support Center, Order Support, …) is plain text there, so it becomes a "text" item; the rest are links.
type Messages = { Footer: { columns: Record<string, string>; links: Record<string, string>; legal: Record<string, string>; copyright: string }; Legal: Record<string, string> };
const catalogs = { en: en as Messages, ru: ru as Messages, kk: kk as Messages };
const last = (key: string) => key.slice(key.lastIndexOf(".") + 1);
const text = (kind: "columns" | "links", key: string) => ({
  en: catalogs.en.Footer[kind][last(key)] ?? last(key),
  ru: catalogs.ru.Footer[kind][last(key)] || undefined,
  kk: catalogs.kk.Footer[kind][last(key)] || undefined,
});

export function builtinFooterColumns(): FooterColumn[] {
  return footerColumns.map(column => ({
    id: column.id,
    title: text("columns", column.headingKey),
    items: column.links.map(link => {
      const id = last(link.labelKey), label = text("links", link.labelKey);
      return link.href ? { id, type: "link" as const, label, href: link.href } : { id, type: "text" as const, label };
    }),
  }));
}

/** The built-in bottom row: the legal links, the © line. */
export function builtinFooterBottom(): { legal: FooterItem[]; copyright: FooterText } {
  const label = (key: string): FooterText => ({ en: catalogs.en.Footer.legal[key] ?? key, ru: catalogs.ru.Footer.legal[key] || undefined, kk: catalogs.kk.Footer.legal[key] || undefined });
  return {
    legal: [
      { id: "termsOfUse", type: "link", label: label("termsOfUse"), href: "/terms" },
      { id: "privacy", type: "link", label: label("privacy"), href: "/privacy" },
      { id: "publicOffer", type: "link", label: label("publicOffer"), href: "/offer" },
      { id: "payment", type: "link", label: label("payment"), href: "/payment" },
    ],
    copyright: { en: catalogs.en.Footer.copyright, ru: catalogs.ru.Footer.copyright || undefined, kk: catalogs.kk.Footer.copyright || undefined },
  };
}

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function blockHtml(block: LegalBlock, locale: LegalLocale): string {
  switch (block.kind) {
    case "p": return `<p>${esc(block.text)}</p>`;
    case "list": { const tag = block.ordered ? "ol" : "ul"; return `<${tag}>${block.items.map(item => `<li>${esc(item)}</li>`).join("")}</${tag}>`; }
    case "contacts": {
      const t = catalogs[locale].Legal;
      const rows: [string, string][] = [[t.company, SELLER.legalName[locale]], ...(block.bin ? [[t.bin, SELLER.bin] as [string, string]] : []),
        [t.officeAddress, SELLER.office.address[locale]], [t.hours, SELLER.office.hours[locale]], [t.phone, SELLER.phones.join(", ")], [t.email, SELLER.email]];
      return `<ul>${rows.map(([name, value]) => `<li><strong>${esc(name)}:</strong> ${esc(value)}</li>`).join("")}</ul>`;
    }
    case "cards": return "<p>VISA, Mastercard</p>";
  }
}

export interface LegalDraft { slug: LegalSlug; title: string; body: string; translations: { ru: { title: string; body: string }; kk: { title: string; body: string } } }

/** The current built-in text of a legal page as editable HTML (EN body + RU/KZ), to start an info page from it. */
export function legalPageDraft(slug: string): LegalDraft | null {
  const known = LEGAL_SLUGS.find(candidate => candidate === slug);
  if (!known) return null;
  const html = (locale: LegalLocale) => {
    const page = getLegalPage(known, locale);
    return { title: page.title, body: page.sections.map(section => `${section.heading ? `<h2>${esc(section.heading)}</h2>` : ""}${section.blocks.map(block => blockHtml(block, locale)).join("")}`).join("") };
  };
  const en = html("en");
  return { slug: known, title: en.title, body: en.body, translations: { ru: html("ru"), kk: html("kk") } };
}
