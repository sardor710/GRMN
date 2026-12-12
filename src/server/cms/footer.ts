import "server-only";
import type { Pool, PoolClient } from "pg";
import { AuthFailure } from "../auth/config.ts";
import type { Permission, Principal } from "../context.ts";
import { footerSaveSchema, parseStoredFooter, resolveFooterColumns, type FooterConfig, type FooterLocale, type ResolvedFooterColumn } from "../../lib/footer/schema.ts";
import { getPublishedInfoPagesById } from "./info-pages-read.ts";

// Footer builder (plan M2). The config is JSON at store_settings.presentation_config.footer, like the mega menu:
//   { version, columns | null }   columns null = built-in footer. A reset keeps the version stamp so an editor that
// is open on an older version still gets VERSION_CONFLICT instead of silently overwriting.
const KEY = "footer";
const fail = (code: string, status: number, message: string): never => { throw new AuthFailure(code, status, message); };
const MISSING = () => fail("SETTINGS_MISSING", 409, "Store settings have not been saved yet: save Admin ▸ Settings once, then try again");

export async function readFooterConfig(db: Pool | PoolClient): Promise<FooterConfig> {
  const row = (await db.query<{ config: unknown }>(`SELECT presentation_config->'${KEY}' AS config FROM store_settings WHERE id=1`)).rows[0];
  return parseStoredFooter(row?.config);
}

/** Writes the stored footer inside the caller's transaction (row must be locked FOR UPDATE by the caller). */
export async function writeFooterConfig(client: PoolClient, config: FooterConfig): Promise<void> {
  await client.query("UPDATE store_settings SET presentation_config=presentation_config||jsonb_build_object($1::text,$2::jsonb) WHERE id=1", [KEY, JSON.stringify(config)]);
}
/** Locks store_settings and returns the stored footer (SETTINGS_MISSING when the row does not exist). */
export async function lockFooterConfig(client: PoolClient): Promise<FooterConfig> {
  const row = (await client.query<{ config: unknown }>(`SELECT presentation_config->'${KEY}' AS config FROM store_settings WHERE id=1 FOR UPDATE`)).rows[0] ?? MISSING();
  return parseStoredFooter(row.config);
}

interface Options { pool: Pool; authorize: (headers: Headers, permission: Permission) => Promise<Principal> }

export function createFooterService({ pool, authorize }: Options) {
  return {
    /** Admin read. Needs content:write. */
    async get(headers: Headers): Promise<FooterConfig> {
      await authorize(headers, "content:write");
      return readFooterConfig(pool);
    },
    /** Replace the whole footer (columns) or reset to the built-in one (columns null). Optimistic: `version` must match. */
    async save(headers: Headers, raw: unknown): Promise<FooterConfig> {
      const principal = await authorize(headers, "content:write");
      const parsed = footerSaveSchema.safeParse(raw);
      if (!parsed.success) return fail("INVALID_INPUT", 400, parsed.error.issues[0]?.message || "Invalid footer");
      const input = parsed.data;
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("BEGIN");
        const current = await lockFooterConfig(client);
        if (current.version !== input.version) fail("VERSION_CONFLICT", 409, "The footer changed; reload before saving");
        if (input.columns) {
          const ids = [...new Set(input.columns.flatMap(column => column.items.flatMap(item => item.type === "page" ? [item.pageId] : [])))];
          if (ids.length) {
            const found = (await client.query<{ id: string }>("SELECT id::text AS id FROM pages WHERE kind='info' AND status<>'archived' AND id=ANY($1::uuid[])", [ids])).rows.length;
            if (found !== ids.length) fail("INVALID_INPUT", 400, "A page in the footer does not exist (it may have been deleted)");
          }
        }
        const next: FooterConfig = { version: current.version + 1, columns: input.columns };
        await writeFooterConfig(client, next);
        await client.query("INSERT INTO audit_events(id,actor_user_id,action,target_type,legacy_target_label,dedupe_key,redacted_changes) VALUES(gen_random_uuid(),$1,'footer.saved','settings','footer',gen_random_uuid()::text,$2)",
          [principal.userId, JSON.stringify({ beforeVersion: current.version, version: next.version, columns: input.columns?.length ?? null })]);
        await client.query("COMMIT");
        return next;
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { broken = true; }
        throw error;
      } finally { client.release(broken); }
    },
  };
}

/**
 * The footer the storefront renders for `locale`: null = the built-in footer (no config, or the database is
 * unavailable); otherwise columns with page items resolved to /info/<slug>, unpublished or missing pages hidden and
 * empty columns dropped.
 */
export async function resolveFooterForStorefront(locale: FooterLocale, pool: Pool): Promise<ResolvedFooterColumn[] | null> {
  const config = await readFooterConfig(pool);
  if (config.columns === null) return null;
  const ids = [...new Set(config.columns.flatMap(column => column.items.flatMap(item => item.type === "page" ? [item.pageId] : [])))];
  return resolveFooterColumns(config, await getPublishedInfoPagesById(ids, pool), locale);
}
