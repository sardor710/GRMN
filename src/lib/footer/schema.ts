// Footer builder config (plan M2). Pure, no DB, no server-only: shared by the admin editor (client), the HTTP
// adapter and the storefront resolver. Stored at store_settings.presentation_config.footer:
//   { version: n, columns: FooterColumn[] | null }   columns null = the built-in footer (src/lib/content.ts)
// An item opens a link (`/path` or https://…), an info page (pages.kind='info') by id, or is plain text (no link, like
// the built-in "Support Center").
import { z } from "zod";

export type FooterLocale = "en" | "ru" | "kk";
export const FOOTER_LOCALES: readonly FooterLocale[] = ["en", "ru", "kk"];
export type FooterText = { en: string; ru?: string; kk?: string };

export const FOOTER_MAX_COLUMNS = 6;
export const FOOTER_MAX_ITEMS = 20;
export const FOOTER_MAX_LEGAL = 10;
/**
 * Built-in storefront pages (src/lib/legal). Each has an info page with the same slug in Admin ▸ Footer ▸ Pages: while
 * that page is published and saved by the owner, /<slug> shows it instead of the built-in text.
 */
export const SYSTEM_PAGE_SLUGS: readonly string[] = ["terms", "privacy", "offer", "payment", "about", "contact", "shipping-returns"];
export const isSystemSlug = (slug: string): boolean => SYSTEM_PAGE_SLUGS.includes(slug);
/** Same rule as MENU_HREF in src/server/catalog/menu-layout.ts: an internal /path or an https/http address. */
export const FOOTER_HREF = /^(\/(?![/\\])[^\s<>"\\]*|https?:\/\/[^\s<>"/\\]+[^\s<>"\\]*)$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);
const text = z.string().trim().max(120);
const footerText = z.strictObject({ en: text.min(1, "The English title is required"), ru: text.optional(), kk: text.optional() });

export const footerItemSchema = z.discriminatedUnion("type", [
  z.strictObject({ id, type: z.literal("link"), label: footerText, href: z.string().trim().max(500).regex(FOOTER_HREF, "A link must start with / or https://") }),
  z.strictObject({ id, type: z.literal("page"), label: footerText, pageId: z.string().regex(UUID) }),
  z.strictObject({ id, type: z.literal("text"), label: footerText }),
]);
export const footerColumnSchema = z.strictObject({ id, title: footerText, items: z.array(footerItemSchema).max(FOOTER_MAX_ITEMS) });
export const footerColumnsSchema = z.array(footerColumnSchema).max(FOOTER_MAX_COLUMNS).superRefine((columns, ctx) => {
  const ids = new Set<string>();
  columns.forEach((column, index) => {
    if (ids.has(column.id)) ctx.addIssue({ code: "custom", message: "Duplicate column id", path: [index, "id"] });
    ids.add(column.id);
    const items = new Set<string>();
    column.items.forEach((item, at) => {
      if (items.has(item.id)) ctx.addIssue({ code: "custom", message: "Duplicate item id", path: [index, "items", at, "id"] });
      items.add(item.id);
    });
  });
});
export const footerLegalSchema = z.array(footerItemSchema).max(FOOTER_MAX_LEGAL).superRefine((items, ctx) => {
  const ids = new Set<string>();
  items.forEach((item, index) => { if (ids.has(item.id)) ctx.addIssue({ code: "custom", message: "Duplicate item id", path: [index, "id"] }); ids.add(item.id); });
});
const copyrightText = z.strictObject({ en: z.string().trim().min(1, "The copyright line is required").max(200), ru: z.string().trim().max(200).optional(), kk: z.string().trim().max(200).optional() });
/**
 * PUT body: the whole config the editor saw (`version`) plus the new columns; null resets the columns to the built-in
 * footer. The bottom row is optional and absent/null means "built-in": `legal` (the Terms / Privacy / Offer links),
 * `copyright` (the © line) and `showPayments` (the VISA / Mastercard row, shown unless false).
 */
export const footerSaveSchema = z.strictObject({
  version: z.number().int().min(0).max(2147483646),
  columns: footerColumnsSchema.nullable(),
  legal: footerLegalSchema.nullish(),
  copyright: copyrightText.nullish(),
  showPayments: z.boolean().optional(),
});

export type FooterItem = z.infer<typeof footerItemSchema>;
export type FooterColumn = z.infer<typeof footerColumnSchema>;
/** The bottom row fields are only present when the owner changed them; absent = the built-in row. */
export interface FooterConfig { version: number; columns: FooterColumn[] | null; legal?: FooterItem[]; copyright?: FooterText; showPayments?: boolean }
export type FooterExtras = Pick<FooterConfig, "legal" | "copyright" | "showPayments">;

/** Drops null / default extras so an untouched footer stays {version, columns}. */
export function cleanExtras(input: { legal?: FooterItem[] | null; copyright?: FooterText | null; showPayments?: boolean }): FooterExtras {
  const out: FooterExtras = {};
  if (input.legal) out.legal = input.legal;
  if (input.copyright) out.copyright = input.copyright;
  if (input.showPayments === false) out.showPayments = false;
  return out;
}

/** Parses the stored JSON; anything malformed means "no config" (the built-in footer). */
export function parseStoredFooter(raw: unknown): FooterConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { version: 0, columns: null };
  const value = raw as Record<string, unknown>;
  const version = typeof value.version === "number" && Number.isInteger(value.version) && value.version >= 0 ? value.version : 0;
  const legal = footerLegalSchema.safeParse(value.legal), copyright = copyrightText.safeParse(value.copyright);
  const extras = cleanExtras({ legal: legal.success ? legal.data : null, copyright: copyright.success ? copyright.data : null, showPayments: value.showPayments === false ? false : undefined });
  if (value.columns === null || value.columns === undefined) return { version, columns: null, ...extras };
  const columns = footerColumnsSchema.safeParse(value.columns);
  return { version, columns: columns.success ? columns.data : null, ...extras };
}

/** Every info page id the config points at (columns and the bottom row). */
export function pageIdsOf(config: Pick<FooterConfig, "columns" | "legal">): string[] {
  const ids = new Set<string>();
  for (const item of [...(config.columns ?? []).flatMap(column => column.items), ...(config.legal ?? [])]) if (item.type === "page") ids.add(item.pageId);
  return [...ids];
}

// ---- storefront resolution ---------------------------------------------------------------------------------

export interface PublishedPageRef { slug: string }
/** href "" = plain text (no link). */
export interface ResolvedFooterItem { id: string; label: string; href: string; external: boolean }
export interface ResolvedFooterColumn { id: string; title: string; items: ResolvedFooterItem[] }

const pick = (text: FooterText, locale: FooterLocale): string => (locale === "en" ? text.en : text[locale]?.trim() || text.en);

/**
 * The columns the storefront renders. null = built-in footer. Page items point at /info/<slug> and are dropped
 * when the page is missing or not published (`pages` holds only live published pages, keyed by id); columns left
 * without items are dropped. Link hrefs are re-validated so a hand-edited row can never emit javascript:.
 */
export function resolveFooterColumns(config: FooterConfig, pages: ReadonlyMap<string, PublishedPageRef>, locale: FooterLocale): ResolvedFooterColumn[] | null {
  if (config.columns === null) return null;
  const columns: ResolvedFooterColumn[] = [];
  for (const column of config.columns) {
    const items: ResolvedFooterItem[] = [];
    for (const item of column.items) {
      const label = pick(item.label, locale);
      if (item.type === "page") {
        const page = pages.get(item.pageId);
        if (page) items.push({ id: item.id, label, href: isSystemSlug(page.slug) ? `/${page.slug}` : `/info/${encodeURIComponent(page.slug)}`, external: false });
      } else if (item.type === "text") {
        items.push({ id: item.id, label, href: "", external: false });
      } else if (FOOTER_HREF.test(item.href)) {
        items.push({ id: item.id, label, href: item.href, external: !item.href.startsWith("/") });
      }
    }
    if (items.length) columns.push({ id: column.id, title: pick(column.title, locale), items });
  }
  return columns;
}

export interface ResolvedFooterBottom { legal: ResolvedFooterItem[] | null; copyright: string | null; showPayments: boolean }

/** The bottom row for `locale`: null fields mean "keep the built-in one". Same page/link rules as the columns. */
export function resolveFooterBottom(config: FooterConfig, pages: ReadonlyMap<string, PublishedPageRef>, locale: FooterLocale): ResolvedFooterBottom {
  const legal = config.legal
    ? resolveFooterColumns({ version: config.version, columns: [{ id: "legal", title: { en: "legal" }, items: config.legal }] }, pages, locale)?.[0]?.items ?? []
    : null;
  return { legal, copyright: config.copyright ? pick(config.copyright, locale) : null, showPayments: config.showPayments !== false };
}

/** Drops page items that point at `pageId` (used when an info page is deleted). Returns whether anything changed. */
export function removePageItems(columns: FooterColumn[], pageId: string): { columns: FooterColumn[]; removed: number } {
  let removed = 0;
  const next = columns.map(column => ({ ...column, items: column.items.filter(item => { const hit = item.type === "page" && item.pageId === pageId; if (hit) removed++; return !hit; }) }));
  return { columns: next, removed };
}

/** Same for the bottom row. */
export function removePageLegal(legal: FooterItem[], pageId: string): { legal: FooterItem[]; removed: number } {
  const next = legal.filter(item => !(item.type === "page" && item.pageId === pageId));
  return { legal: next, removed: legal.length - next.length };
}
