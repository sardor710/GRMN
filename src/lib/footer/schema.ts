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
/** PUT body: the whole config the editor saw (`version`) plus the new columns; null resets to the built-in footer. */
export const footerSaveSchema = z.strictObject({ version: z.number().int().min(0).max(2147483646), columns: footerColumnsSchema.nullable() });

export type FooterItem = z.infer<typeof footerItemSchema>;
export type FooterColumn = z.infer<typeof footerColumnSchema>;
export interface FooterConfig { version: number; columns: FooterColumn[] | null }

/** Parses the stored JSON; anything malformed means "no config" (the built-in footer). */
export function parseStoredFooter(raw: unknown): FooterConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { version: 0, columns: null };
  const value = raw as Record<string, unknown>;
  const version = typeof value.version === "number" && Number.isInteger(value.version) && value.version >= 0 ? value.version : 0;
  if (value.columns === null || value.columns === undefined) return { version, columns: null };
  const columns = footerColumnsSchema.safeParse(value.columns);
  return { version, columns: columns.success ? columns.data : null };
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
        if (page) items.push({ id: item.id, label, href: `/info/${encodeURIComponent(page.slug)}`, external: false });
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

/** Drops page items that point at `pageId` (used when an info page is deleted). Returns whether anything changed. */
export function removePageItems(columns: FooterColumn[], pageId: string): { columns: FooterColumn[]; removed: number } {
  let removed = 0;
  const next = columns.map(column => ({ ...column, items: column.items.filter(item => { const hit = item.type === "page" && item.pageId === pageId; if (hit) removed++; return !hit; }) }));
  return { columns: next, removed };
}
