"use client";

// Client for /api/admin/footer and /api/admin/info-pages (src/server/cms/footer-http.ts).
import type { FooterColumn, FooterConfig } from "@/lib/footer/schema";

export type { FooterColumn, FooterConfig, FooterItem } from "@/lib/footer/schema";
export type PageStatus = "draft" | "published" | "archived";
export interface PageTranslation { title?: string; body?: string; seoTitle?: string; seoDescription?: string }
export interface InfoPage {
  id: string; version: number; title: string; slug: string; status: PageStatus; body: string; seoTitle: string; seoDescription: string;
  noIndex: boolean; canonicalUrl: string; ogImage: string; translations: { ru?: PageTranslation; kk?: PageTranslation }; createdAt: string; updatedAt: string;
}
export interface InfoPageListItem { id: string; version: number; title: string; slug: string; status: PageStatus; updatedAt: string; inFooter: number }
export type InfoPageSave = Omit<InfoPage, "id" | "version" | "status" | "createdAt" | "updatedAt"> & { id?: string; version?: number; status: "draft" | "published" };

export class FooterRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message); }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { ...init, cache: "no-store", headers: { "content-type": "application/json" } });
  const body = await response.json().catch(() => null) as (T & { error?: { code?: string; message?: string } }) | null;
  if (!response.ok || !body) throw new FooterRequestError(body?.error?.message ?? `The request failed (HTTP ${response.status}).`, response.status, body?.error?.code ?? "ERROR");
  return body;
}

export const footerApi = {
  load: async () => { const body = await call<{ config: FooterConfig; builtin: FooterColumn[] }>("/api/admin/footer"); return { config: body.config, builtin: body.builtin }; },
  save: async (version: number, columns: FooterColumn[] | null) => (await call<{ config: FooterConfig }>("/api/admin/footer", { method: "PUT", body: JSON.stringify({ version, columns }) })).config,
  pages: async () => (await call<{ items: InfoPageListItem[] }>("/api/admin/info-pages")).items,
  page: async (id: string) => (await call<{ page: InfoPage }>(`/api/admin/info-pages?id=${encodeURIComponent(id)}`)).page,
  savePage: async (page: InfoPageSave) => (await call<{ page: InfoPage }>("/api/admin/info-pages", { method: page.id ? "PATCH" : "POST", body: JSON.stringify(page) })).page,
  removePage: (id: string, version: number) => call<{ success: true; footer: FooterConfig | null }>(`/api/admin/info-pages?id=${encodeURIComponent(id)}&version=${version}`, { method: "DELETE" }),
};
