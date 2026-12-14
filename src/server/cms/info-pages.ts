import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AuthFailure } from "../auth/config.ts";
import type { Permission, Principal } from "../context.ts";
import { CONTENT_INVALIDATE_KIND } from "../content/events.ts";
import { sanitizeBlogHtml, plainText } from "../content/sanitize.ts";
import { plainTextToHtml } from "../../lib/rich-text/html.ts";
import { appendOutboxEvent } from "../operations/outbox.ts";
import { SYSTEM_PAGE_SLUGS, isSystemSlug, removePageItems, removePageLegal, type FooterConfig } from "../../lib/footer/schema.ts";
import { legalPageDraft } from "./footer-builtin.ts";
import { lockFooterConfig, writeFooterConfig } from "./footer.ts";

// Info pages (plan M2): pages.kind='info', rich HTML body, SEO, ru/kk translations. Every save writes a new immutable
// page_versions row (like blogs) with its own page_publications pointer when published. Permission: content:write
// (read too). Deleting a page = archive: status 'archived', the publication and the slug are released, and every
// footer item that pointed at it is removed in the same transaction (the footer version moves, so open footer
// editors reload). Public reads live in info-pages-read.ts (published only).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[\p{L}\p{N}_-]{1,120}$/u;
export const INFO_BODY_MAX = 400_000;
const fail = (code: string, status: number, message: string): never => { throw new AuthFailure(code, status, message); };
const overlayText = z.string().max(INFO_BODY_MAX);
const translation = z.strictObject({ title: z.string().trim().max(200).optional(), body: overlayText.optional(), seoTitle: z.string().trim().max(200).optional(), seoDescription: z.string().trim().max(500).optional() });
const url = z.string().trim().max(1000).regex(/^(https?:\/\/[^\s<>"\\]+|\/(?![/\\])[^\s<>"\\]*)?$/, "Must be an https:// address or a /path");
export const infoPageInput = z.strictObject({
  id: z.string().regex(UUID).optional(), version: z.number().int().min(1).max(2147483646).optional(),
  title: z.string().trim().min(1).max(200), slug: z.string().trim().max(120).optional(), status: z.enum(["draft", "published"]),
  body: overlayText, seoTitle: z.string().trim().max(200).optional(), seoDescription: z.string().trim().max(500).optional(),
  noIndex: z.boolean().optional(), canonicalUrl: url.optional(), ogImage: url.optional(),
  translations: z.strictObject({ ru: translation.optional(), kk: translation.optional() }).optional(),
});

export interface InfoPageDTO {
  id: string; version: number; title: string; slug: string; status: "draft" | "published" | "archived"; body: string;
  seoTitle: string; seoDescription: string; noIndex: boolean; canonicalUrl: string; ogImage: string;
  translations: { ru?: Record<string, string>; kk?: Record<string, string> }; createdAt: string; updatedAt: string;
}
export type InfoPageListItem = Pick<InfoPageDTO, "id" | "version" | "title" | "slug" | "status" | "updatedAt"> & { inFooter: number; system: boolean };

const slugify = (title: string): string => title.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
/** Body to stored HTML: plain text becomes paragraphs, HTML goes through the blog sanitizer (same editor and rules as blog bodies). */
const cleanBody = (value: string): string => sanitizeBlogHtml(plainTextToHtml(value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim())).trim();
function cleanTranslation(value: z.infer<typeof translation> | undefined): Record<string, string> | undefined {
  if (!value) return undefined;
  const out: Record<string, string> = {};
  if (value.title?.trim()) out.title = plainText(value.title);
  if (value.body?.trim()) out.body = cleanBody(value.body);
  if (value.seoTitle?.trim()) out.seoTitle = plainText(value.seoTitle);
  if (value.seoDescription?.trim()) out.seoDescription = plainText(value.seoDescription);
  return Object.keys(out).length ? out : undefined;
}

const SELECT = `SELECT p.id::text AS id, p.slug, p.status, p.version, p.created_at, pv.title, pv.body, pv.seo_title, pv.seo_description, pv.no_index, pv.canonical_url, pv.og_image_source, pv.created_at AS updated_at,
  (SELECT jsonb_object_agg(t.locale,t.content) FROM page_version_translations t WHERE t.version_id=pv.id) AS translations
  FROM pages p JOIN LATERAL (SELECT * FROM page_versions WHERE page_id=p.id ORDER BY version DESC LIMIT 1) pv ON true WHERE p.kind='info'`;
interface Row { id: string; slug: string | null; status: InfoPageDTO["status"]; version: number; created_at: Date; title: string; body: string; seo_title: string | null; seo_description: string | null; no_index: boolean; canonical_url: string | null; og_image_source: string | null; updated_at: Date; translations: unknown }
function dto(row: Row): InfoPageDTO {
  const translations: InfoPageDTO["translations"] = {};
  const stored = row.translations && typeof row.translations === "object" ? row.translations as Record<string, unknown> : {};
  for (const locale of ["ru", "kk"] as const) {
    const value = stored[locale];
    if (value && typeof value === "object") translations[locale] = Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  }
  return { id: row.id, version: row.version, title: row.title, slug: row.slug ?? "", status: row.status, body: row.body, seoTitle: row.seo_title ?? "", seoDescription: row.seo_description ?? "",
    noIndex: row.no_index, canonicalUrl: row.canonical_url ?? "", ogImage: row.og_image_source ?? "", translations, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString() };
}

interface Options { pool: Pool; authorize: (headers: Headers, permission: Permission) => Promise<Principal> }

export function createInfoPageService({ pool, authorize }: Options) {
  async function tx<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    let broken = false;
    try { await client.query("BEGIN"); const result = await work(client); await client.query("COMMIT"); return result; }
    catch (error) { try { await client.query("ROLLBACK"); } catch { broken = true; } throw error; }
    finally { client.release(broken); }
  }
  async function audit(client: PoolClient, actor: string, action: string, pageId: string, changes: Record<string, unknown>) {
    await client.query("INSERT INTO audit_events(id,actor_user_id,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,$2,$3,'page',$4,$5,$6)", [randomUUID(), actor, action, pageId, `info:${randomUUID()}`, JSON.stringify(changes)]);
  }
  async function uniqueSlug(client: PoolClient, base: string, exceptId?: string): Promise<string> {
    const taken = new Set((await client.query<{ slug: string }>("SELECT slug FROM pages WHERE kind='info' AND slug IS NOT NULL AND (slug=$1 OR slug LIKE $2) AND ($3::uuid IS NULL OR id<>$3)", [base, `${base}-%`, exceptId ?? null])).rows.map(row => row.slug));
    for (let n = 1; ; n++) { const candidate = n === 1 ? base : `${base}-${n}`; if (!taken.has(candidate)) return candidate; }
  }

  /**
   * Makes sure every built-in page (/terms, /offer, …) has an info page with its current text as a DRAFT, in en/ru/kk,
   * so the owner can open and edit it in Admin ▸ Footer ▸ Pages. A draft changes nothing on the storefront; once the
   * owner saves and publishes it, /<slug> shows that text (src/server/cms/info-pages-read.ts readLegalOverride).
   */
  async function ensureSystemPages(userId: string): Promise<void> {
    const have = new Set((await pool.query<{ slug: string }>("SELECT slug FROM pages WHERE kind='info' AND slug=ANY($1::text[])", [SYSTEM_PAGE_SLUGS])).rows.map(row => row.slug));
    const missing = SYSTEM_PAGE_SLUGS.filter(slug => !have.has(slug));
    if (!missing.length) return;
    await tx(async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('info-system-pages'))");
      for (const slug of missing) {
        if ((await client.query("SELECT 1 FROM pages WHERE kind='info' AND slug=$1", [slug])).rowCount) continue;
        const draft = legalPageDraft(slug);
        if (!draft) continue;
        const id = randomUUID(), versionId = randomUUID();
        await client.query("INSERT INTO pages(id,key,kind,slug,status,version) VALUES($1,$3,'info',$2,'draft',1)", [id, slug, id]);
        await client.query("INSERT INTO page_versions(id,page_id,page_kind,version,title,summary,body,author_user_id) VALUES($1,$2,'info',1,$3,'',$4,$5)", [versionId, id, plainText(draft.title), cleanBody(draft.body), userId]);
        for (const locale of ["ru", "kk"] as const) {
          const t = draft.translations[locale];
          await client.query("INSERT INTO page_version_translations(version_id,locale,content) VALUES($1,$2,$3)", [versionId, locale, JSON.stringify({ title: plainText(t.title), body: cleanBody(t.body) })]);
        }
        await audit(client, userId, "info.seeded", id, { slug });
      }
    });
  }

  return {
    /** Non-archived pages, newest first, with how many footer items point at each. */
    async list(headers: Headers): Promise<{ items: InfoPageListItem[] }> {
      const principal = await authorize(headers, "content:write");
      await ensureSystemPages(principal.userId);
      const rows = (await pool.query<Row>(`${SELECT} AND p.status<>'archived' ORDER BY pv.created_at DESC, p.id LIMIT 500`)).rows;
      const footer = (await pool.query<{ config: unknown }>("SELECT presentation_config->'footer' AS config FROM store_settings WHERE id=1")).rows[0]?.config as { columns?: { items?: { type?: string; pageId?: string }[] }[] | null; legal?: { type?: string; pageId?: string }[] } | undefined;
      const counts = new Map<string, number>();
      for (const item of [...(footer?.columns ?? []).flatMap(column => column.items ?? []), ...(footer?.legal ?? [])]) if (item.type === "page" && item.pageId) counts.set(item.pageId, (counts.get(item.pageId) ?? 0) + 1);
      return { items: rows.map(row => { const d = dto(row); return { id: d.id, version: d.version, title: d.title, slug: d.slug, status: d.status, updatedAt: d.updatedAt, inFooter: counts.get(d.id) ?? 0, system: isSystemSlug(d.slug) }; }) };
    },

    async get(headers: Headers, id: unknown): Promise<InfoPageDTO> {
      await authorize(headers, "content:write");
      if (typeof id !== "string" || !UUID.test(id)) return fail("NOT_FOUND", 404, "Not found");
      const row = (await pool.query<Row>(`${SELECT} AND p.id=$1`, [id])).rows[0] ?? fail("NOT_FOUND", 404, "Not found");
      return dto(row);
    },

    /** Create (no id) or update (id + version). Writes a new version; published pages get a fresh publication pointer, drafts lose theirs. */
    async save(headers: Headers, raw: unknown): Promise<InfoPageDTO> {
      const principal = await authorize(headers, "content:write");
      const parsed = infoPageInput.safeParse(raw);
      if (!parsed.success) return fail("INVALID_INPUT", 400, parsed.error.issues[0]?.message || "Invalid or unknown fields");
      const input = parsed.data;
      if (input.slug && !SLUG.test(input.slug)) fail("INVALID_INPUT", 400, "The URL may contain letters, digits, - and _ only");
      const body = cleanBody(input.body);
      if (input.status === "published" && !body) fail("INVALID_INPUT", 400, "A published page needs a body");
      return tx(async client => {
        const old = input.id ? (await client.query<{ id: string; slug: string | null; status: string; version: number }>("SELECT id::text AS id,slug,status,version FROM pages WHERE id=$1 AND kind='info' FOR UPDATE", [input.id])).rows[0] : undefined;
        if (input.id && !old) fail("NOT_FOUND", 404, "Page was not found");
        if (old && old.status === "archived") fail("CONFLICT", 409, "A deleted page cannot be edited");
        if (old ? input.version !== old.version : input.version !== undefined) fail("VERSION_CONFLICT", 409, "The page changed; reload before saving");
        const id = old?.id ?? randomUUID(), version = (old?.version ?? 0) + 1, versionId = randomUUID();
        let slug = old?.slug ?? null;
        if (!old) slug = await uniqueSlug(client, input.slug || slugify(input.title) || "page");
        else if (input.slug && input.slug !== old.slug && old.slug && isSystemSlug(old.slug)) fail("CONFLICT", 409, "The URL of a built-in page cannot change");
        else if (input.slug && input.slug !== old.slug) {
          // The URL is public once published; changing it would break links, so only a never-published draft may move.
          const everLive = old.status === "published" || (await client.query("SELECT 1 FROM page_publications WHERE page_id=$1", [id])).rowCount;
          if (everLive) fail("CONFLICT", 409, "The URL of a published page cannot change");
          slug = await uniqueSlug(client, input.slug, id);
        }
        if (old) await client.query("UPDATE pages SET version=$2, slug=$3 WHERE id=$1", [id, version, slug]);
        else await client.query("INSERT INTO pages(id,key,kind,slug) VALUES($1,$2,'info',$3)", [id, id, slug]);
        await client.query("INSERT INTO page_versions(id,page_id,page_kind,version,title,summary,body,seo_title,seo_description,canonical_url,no_index,og_image_source,author_user_id) VALUES($1,$2,'info',$3,$4,'',$5,$6,$7,$8,$9,$10,$11)",
          [versionId, id, version, plainText(input.title), body, input.seoTitle ? plainText(input.seoTitle) : null, input.seoDescription ? plainText(input.seoDescription) : null, input.canonicalUrl || null, input.noIndex ?? false, input.ogImage || null, principal.userId]);
        for (const locale of ["ru", "kk"] as const) {
          const content = cleanTranslation(input.translations?.[locale]);
          if (content) await client.query("INSERT INTO page_version_translations(version_id,locale,content) VALUES($1,$2,$3)", [versionId, locale, JSON.stringify(content)]);
        }
        if (input.status === "published") {
          await client.query("INSERT INTO page_publications(page_id,version_id) VALUES($1,$2) ON CONFLICT(page_id) DO UPDATE SET version_id=excluded.version_id, published_at=LEAST(page_publications.published_at,now()), scheduled_until=NULL", [id, versionId]);
        } else await client.query("DELETE FROM page_publications WHERE page_id=$1", [id]);
        await client.query("UPDATE pages SET status=$2 WHERE id=$1", [id, input.status]);
        const topic = input.status === "published" ? "content.published" : old?.status === "published" ? "content.unpublished" : null;
        if (topic) await appendOutboxEvent(client, { topic, dedupeKey: `${topic}:${id}:${version}`, aggregate: { type: "page", id }, payload: { pageId: id, kind: "info", slug, versionId }, consumers: [CONTENT_INVALIDATE_KIND] });
        await audit(client, principal.userId, "info.saved", id, { beforeVersion: old?.version ?? 0, version, status: input.status });
        return dto((await client.query<Row>(`${SELECT} AND p.id=$1`, [id])).rows[0]);
      });
    },

    /**
     * Delete = archive. Releases the URL, unpublishes, and removes every footer item that opens this page (the
     * footer version moves when something was removed). Returns the new footer when it changed.
     */
    async remove(headers: Headers, id: unknown, expected: unknown): Promise<{ success: true; footer: FooterConfig | null }> {
      const principal = await authorize(headers, "content:write");
      if (typeof id !== "string" || !UUID.test(id) || typeof expected !== "number" || !Number.isInteger(expected) || expected < 1) return fail("INVALID_INPUT", 400, "Invalid or unknown fields");
      return tx(async client => {
        const page = (await client.query<{ slug: string | null; status: string; version: number }>("SELECT slug,status,version FROM pages WHERE id=$1 AND kind='info' FOR UPDATE", [id])).rows[0] ?? fail("NOT_FOUND", 404, "Page was not found");
        if (page.status === "archived") fail("NOT_FOUND", 404, "Page was not found");
        if (page.slug && isSystemSlug(page.slug)) fail("CONFLICT", 409, "A built-in page cannot be deleted; keep it as a draft to show the original text");
        if (page.version !== expected) fail("VERSION_CONFLICT", 409, "The page changed; reload before deleting");
        await client.query("UPDATE pages SET status='archived', slug=NULL, version=version+1 WHERE id=$1", [id]);
        await client.query("DELETE FROM page_publications WHERE page_id=$1", [id]);
        await client.query("UPDATE preview_links SET revoked_at=now() WHERE page_id=$1 AND revoked_at IS NULL", [id]);
        if (page.status === "published") await appendOutboxEvent(client, { topic: "content.unpublished", dedupeKey: `content.unpublished:${id}:${page.version + 1}`, aggregate: { type: "page", id }, payload: { pageId: id, kind: "info", slug: page.slug }, consumers: [CONTENT_INVALIDATE_KIND] });
        let footer: FooterConfig | null = null;
        const hasSettings = (await client.query("SELECT 1 FROM store_settings WHERE id=1")).rowCount;
        if (hasSettings) {
          const current = await lockFooterConfig(client);
          const cols = current.columns ? removePageItems(current.columns, id) : null;
          const legal = current.legal ? removePageLegal(current.legal, id) : null;
          if ((cols?.removed ?? 0) + (legal?.removed ?? 0) > 0) {
            footer = { ...current, version: current.version + 1, columns: cols?.columns ?? current.columns, ...(legal ? { legal: legal.legal } : {}) };
            await writeFooterConfig(client, footer);
          }
        }
        await audit(client, principal.userId, "info.deleted", id, { version: page.version + 1, footerItemsRemoved: footer !== null });
        return { success: true as const, footer };
      });
    },
  };
}
export type InfoPageService = ReturnType<typeof createInfoPageService>;
