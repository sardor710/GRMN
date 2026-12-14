import "server-only";
import type { Pool } from "pg";
import { getDatabase } from "../db/client.ts";
import { isSystemSlug } from "../../lib/footer/schema.ts";

// Read layer for info pages (pages.kind='info'): the private-link preview (any status, latest saved version) and the
// public reads (published, inside the publication window only).
export interface InfoPageForPreview { id: string; title: string; body: string }
export interface PublicInfoPage {
  id: string; slug: string; title: string; body: string; seoTitle: string; seoDescription: string;
  noIndex: boolean; canonicalUrl: string; ogImage: string; indexedLocales: ("en" | "ru" | "kk")[]; updatedAt: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const overlay = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const localeOf = (locale: string): "ru" | "kk" | "" => (locale === "ru" || locale === "kk" ? locale : "");

/** The latest saved version of an info page (any status), in `locale` when a ru/kk translation exists, else English. Null when it does not exist. */
export async function getInfoPageForPreview(id: string, locale: string, pool: Pool = getDatabase().pool): Promise<InfoPageForPreview | null> {
  if (!UUID.test(id)) return null;
  const row = (await pool.query<{ id: string; title: string; body: string; translation: unknown }>(
    `SELECT p.id::text AS id, pv.title, pv.body,
            (SELECT t.content FROM page_version_translations t WHERE t.version_id=pv.id AND t.locale=$2) AS translation
       FROM pages p JOIN LATERAL (SELECT * FROM page_versions WHERE page_id=p.id ORDER BY version DESC LIMIT 1) pv ON true
      WHERE p.id=$1 AND p.kind='info'`, [id, localeOf(locale)])).rows[0];
  if (!row) return null;
  const own = overlay(row.translation);
  return { id: row.id, title: text(own.title).trim() || row.title, body: text(own.body).trim() || text(own.content).trim() || row.body };
}

const LIVE = `JOIN page_publications pub ON pub.page_id=p.id AND pub.published_at<=now() AND (pub.scheduled_until IS NULL OR pub.scheduled_until>now())
              JOIN page_versions pv ON pv.id=pub.version_id`;
interface PublicRow {
  id: string; slug: string; title: string; body: string; seo_title: string | null; seo_description: string | null; no_index: boolean;
  canonical_url: string | null; og_image_source: string | null; created_at: Date; ru: unknown; kk: unknown; published_at: Date;
}
const SELECT = `SELECT p.id::text AS id, p.slug, pv.title, pv.body, pv.seo_title, pv.seo_description, pv.no_index, pv.canonical_url, pv.og_image_source, pv.created_at, pub.published_at,
  (SELECT t.content FROM page_version_translations t WHERE t.version_id=pv.id AND t.locale='ru') AS ru,
  (SELECT t.content FROM page_version_translations t WHERE t.version_id=pv.id AND t.locale='kk') AS kk
  FROM pages p ${LIVE} WHERE p.kind='info' AND p.status='published' AND p.slug IS NOT NULL`;

const translated = (content: unknown): boolean => { const own = overlay(content); return text(own.title).trim() !== "" && text(own.body).trim() !== ""; };
function publicPage(row: PublicRow, locale: string): PublicInfoPage {
  const target = locale === "ru" || locale === "kk" ? overlay(row[locale]) : {};
  const indexedLocales: PublicInfoPage["indexedLocales"] = ["en"];
  if (translated(row.ru)) indexedLocales.push("ru");
  if (translated(row.kk)) indexedLocales.push("kk");
  const pick = (own: unknown, base: string | null) => text(own).trim() || (base ?? "");
  return {
    id: row.id, slug: row.slug, title: pick(target.title, row.title), body: pick(target.body, row.body),
    seoTitle: pick(target.seoTitle, row.seo_title), seoDescription: pick(target.seoDescription, row.seo_description),
    noIndex: row.no_index, canonicalUrl: row.canonical_url ?? "", ogImage: row.og_image_source ?? "", indexedLocales, updatedAt: row.created_at,
  };
}

/** A published, live info page by slug, localized (ru/kk overlay, English fallback). Draft, archived and unknown slugs give null. */
export async function readInfoPage(slug: string, locale: string, pool: Pool = getDatabase().pool): Promise<PublicInfoPage | null> {
  const row = (await pool.query<PublicRow>(`${SELECT} AND p.slug=$1`, [slug])).rows[0];
  return row ? publicPage(row, locale) : null;
}

/** Published, indexable info pages for the sitemap (noIndex pages, drafts, archived pages and private-link-only pages never appear). */
export async function listIndexableInfoPages(pool: Pool = getDatabase().pool): Promise<{ slug: string; updatedAt: Date; indexedLocales: PublicInfoPage["indexedLocales"] }[]> {
  const rows = (await pool.query<PublicRow>(`${SELECT} AND pv.no_index=false ORDER BY p.slug`)).rows.filter(row => !isSystemSlug(row.slug));
  return rows.map(row => { const page = publicPage(row, "en"); return { slug: page.slug, updatedAt: page.updatedAt, indexedLocales: page.indexedLocales }; });
}

/** Live published info pages by id (footer resolution). */
export async function getPublishedInfoPagesById(ids: readonly string[], pool: Pool = getDatabase().pool): Promise<Map<string, { slug: string }>> {
  const valid = ids.filter(id => UUID.test(id));
  if (!valid.length) return new Map();
  const rows = (await pool.query<{ id: string; slug: string }>(`SELECT p.id::text AS id, p.slug FROM pages p ${LIVE} WHERE p.kind='info' AND p.status='published' AND p.slug IS NOT NULL AND p.id=ANY($1::uuid[])`, [valid])).rows;
  return new Map(rows.map(row => [row.id, { slug: row.slug }]));
}

/**
 * The owner's text for a built-in page (/terms, /offer, …): the info page with that slug, when it is published and has
 * been saved by the owner (version > 1; the seeded copy is version 1 and never replaces the built-in text). Null keeps the built-in page.
 */
export async function readLegalOverride(slug: string, locale: string, pool: Pool = getDatabase().pool): Promise<PublicInfoPage | null> {
  if (!isSystemSlug(slug)) return null;
  const row = (await pool.query<PublicRow & { page_version: number }>(`${SELECT.replace("p.slug,", "p.slug, p.version AS page_version,")} AND p.slug=$1`, [slug])).rows[0];
  return row && row.page_version > 1 ? publicPage(row, locale) : null;
}
