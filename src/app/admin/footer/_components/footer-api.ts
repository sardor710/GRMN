"use client";

// Client for /api/admin/footer and /api/admin/info-pages (src/server/cms/footer-http.ts).
import type { FooterColumn, FooterConfig, FooterItem, FooterText } from "@/lib/footer/schema";

export type { FooterColumn, FooterConfig, FooterItem, FooterText } from "@/lib/footer/schema";
/** What the storefront shows while nothing is saved: the columns, the legal row and the © line. */
export interface FooterBuiltin { columns: FooterColumn[]; legal: FooterItem[]; copyright: FooterText }
/** The whole editable footer. */
export interface FooterDraft { columns: FooterColumn[]; legal: FooterItem[]; copyright: FooterText; showPayments: boolean }
export interface LegalDraft { slug: string; title: string; body: string; translations: { ru: { title: string; body: string }; kk: { title: string; body: string } } }
export type PageStatus = "draft" | "published" | "archived";
export interface PageTranslation { title?: string; body?: string; seoTitle?: string; seoDescription?: string }
export interface InfoPage {
  id: string; version: number; title: string; slug: string; status: PageStatus; body: string; seoTitle: string; seoDescription: string;
  noIndex: boolean; canonicalUrl: string; ogImage: string; translations: { ru?: PageTranslation; kk?: PageTranslation }; createdAt: string; updatedAt: string;
}
export interface InfoPageListItem { id: string; version: number; title: string; slug: string; status: PageStatus; updatedAt: string; inFooter: number; system: boolean }
export type InfoPageSave = Omit<InfoPage, "id" | "version" | "status" | "createdAt" | "updatedAt"> & { id?: string; version?: number; status: "draft" | "published" };

export class FooterRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message); }
}

// An empty message means the server sent none; the screen words it in the admin language (errorText).
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { ...init, cache: "no-store", headers: { "content-type": "application/json" } });
  const body = await response.json().catch(() => null) as (T & { error?: { code?: string; message?: string } }) | null;
  if (!response.ok || !body) throw new FooterRequestError(body?.error?.message ?? "", response.status, body?.error?.code ?? "ERROR");
  return body;
}

export const footerApi = {
  load: async () => { const body = await call<{ config: FooterConfig; builtin: FooterBuiltin }>("/api/admin/footer"); return { config: body.config, builtin: body.builtin }; },
  /** columns null = reset the columns to the built-in ones; legal/copyright null = the built-in bottom row. */
  save: async (version: number, body: { columns: FooterColumn[] | null; legal?: FooterItem[] | null; copyright?: FooterText | null; showPayments?: boolean }) =>
    (await call<{ config: FooterConfig }>("/api/admin/footer", { method: "PUT", body: JSON.stringify({ version, ...body }) })).config,
  /** The built-in text of a legal page (terms, privacy, offer, payment, …) as editable HTML. */
  legalDraft: async (slug: string) => (await call<{ draft: LegalDraft }>(`/api/admin/footer?legalDraft=${encodeURIComponent(slug)}`)).draft,
  pages: async () => (await call<{ items: InfoPageListItem[] }>("/api/admin/info-pages")).items,
  page: async (id: string) => (await call<{ page: InfoPage }>(`/api/admin/info-pages?id=${encodeURIComponent(id)}`)).page,
  savePage: async (page: InfoPageSave) => (await call<{ page: InfoPage }>("/api/admin/info-pages", { method: page.id ? "PATCH" : "POST", body: JSON.stringify(page) })).page,
  removePage: (id: string, version: number) => call<{ success: true; footer: FooterConfig | null }>(`/api/admin/info-pages?id=${encodeURIComponent(id)}&version=${version}`, { method: "DELETE" }),
};
