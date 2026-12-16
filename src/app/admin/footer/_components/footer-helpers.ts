import { FOOTER_MAX_COLUMNS, FOOTER_MAX_ITEMS, FOOTER_MAX_LEGAL, footerSaveSchema } from "@/lib/footer/schema";
import { FooterRequestError, type FooterColumn, type FooterDraft, type FooterItem, type FooterText, type InfoPageListItem } from "./footer-api";

/** The footer translator (`useTranslations("footer")`), passed to the helpers that word messages for staff. */
export type Tr = ((key: string, values?: Record<string, string | number>) => string) & { has: (key: string) => boolean };

/** Text of a failed request in the admin language: the server's own message, else a fixed one by code or HTTP status. */
export function errorText(error: unknown, t: Tr, fallbackKey: string): string {
  if (error instanceof FooterRequestError) {
    if (error.code === "VERSION_CONFLICT") return t("versionConflict");
    return error.message || t("httpFailed", { status: error.status });
  }
  return t(fallbackKey);
}

export { FOOTER_MAX_COLUMNS, FOOTER_MAX_ITEMS, FOOTER_MAX_LEGAL };

/** Which list an entry lives in: a column (by id) or the bottom row. */
export type EntryRef = { scope: "column"; columnId: string; itemId: string } | { scope: "legal"; itemId: string };
export const refKey = (ref: EntryRef): string => (ref.scope === "column" ? `c:${ref.columnId}:${ref.itemId}` : `l:${ref.itemId}`);

export const uid = (prefix: string): string => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Built-in storefront pages that can be copied into an editable info page, keyed by their address. */
const BUILTIN_PAGES: Record<string, string> = {
  "/terms": "terms", "/privacy": "privacy", "/offer": "offer", "/payment": "payment",
  "/about": "about", "/contact": "contact", "/shipping-returns": "shipping-returns",
};
export function builtinSlugOf(item: FooterItem): string | null {
  if (item.type !== "link") return null;
  const path = item.href.trim().split(/[?#]/)[0].replace(/\/+$/, "");
  return BUILTIN_PAGES[path] ?? null;
}

export function findEntry(draft: FooterDraft, ref: EntryRef): FooterItem | undefined {
  if (ref.scope === "legal") return draft.legal.find((i) => i.id === ref.itemId);
  return draft.columns.find((c) => c.id === ref.columnId)?.items.find((i) => i.id === ref.itemId);
}
export function updateEntry(draft: FooterDraft, ref: EntryRef, fn: (item: FooterItem) => FooterItem): FooterDraft {
  if (ref.scope === "legal") return { ...draft, legal: draft.legal.map((i) => (i.id === ref.itemId ? fn(i) : i)) };
  return { ...draft, columns: draft.columns.map((c) => (c.id === ref.columnId ? { ...c, items: c.items.map((i) => (i.id === ref.itemId ? fn(i) : i)) } : c)) };
}
export function removeEntry(draft: FooterDraft, ref: EntryRef): FooterDraft {
  if (ref.scope === "legal") return { ...draft, legal: draft.legal.filter((i) => i.id !== ref.itemId) };
  return { ...draft, columns: draft.columns.map((c) => (c.id === ref.columnId ? { ...c, items: c.items.filter((i) => i.id !== ref.itemId) } : c)) };
}

export const newItem = (): FooterItem => ({ id: uid("i"), type: "link", label: { en: "" }, href: "/" });

/** What an entry does, as a short muted tag. */
export function entryTag(item: FooterItem, pages: ReadonlyMap<string, InfoPageListItem>, t: Tr): string {
  if (item.type === "link") return item.href || t("tag.noAddress");
  if (item.type === "text") return t("tag.textOnly");
  const page = pages.get(item.pageId);
  if (!item.pageId) return t("tag.pageNotChosen");
  if (!page) return t("tag.pageMissing");
  return t(page.status !== "published" ? "tag.pageDraft" : "tag.page", { title: page.title });
}

/** The first schema problem in plain words (in the admin language), or null when the draft can be saved. */
export function firstProblem(draft: FooterDraft, version: number, t: Tr): string | null {
  const parsed = footerSaveSchema.safeParse({ version, columns: draft.columns, legal: draft.legal, copyright: draft.copyright, showPayments: draft.showPayments });
  if (parsed.success) return null;
  const issue = parsed.error.issues[0];
  const [head, a, b, c] = issue.path;
  const labelMissing = issue.message.includes("required") || issue.message.includes("English");
  const what = issue.message.includes("must start with") ? t("problem.hrefInvalid") : issue.message.startsWith("Duplicate") ? t("problem.duplicateId") : lower(issue.message);
  if (head === "columns" && typeof a === "number") {
    const column = a + 1;
    if (b === "title") return t("problem.columnTitle", { column });
    if (b === "items" && typeof c === "number") return labelMissing ? t("problem.columnItemLabel", { column, item: c + 1 }) : t("problem.columnItem", { column, item: c + 1, issue: what });
    return t("problem.column", { column, issue: what });
  }
  if (head === "legal" && typeof a === "number") return labelMissing ? t("problem.legalLabel", { item: a + 1 }) : t("problem.legal", { item: a + 1, issue: what });
  if (head === "copyright") return t("problem.copyright");
  return issue.message;
}
const lower = (m: string): string => `${m.charAt(0).toLowerCase()}${m.slice(1)}${m.endsWith(".") ? "" : "."}`;

export const emptyColumn = (): FooterColumn => ({ id: uid("c"), title: { en: "" }, items: [] });
export const sameText = (a: FooterText, b: FooterText): boolean => JSON.stringify(a) === JSON.stringify(b);
