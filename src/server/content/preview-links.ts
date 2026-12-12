import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { Permission, Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";

// Private links (M1, 0043 + 0044). One live token per product, blog post or info page, in ANY status (draft, published,
// archived); 256 random bits, stored in preview_links.
// - Admin ids: a product is addressed by the id the admin editor uses (products.public_key, the CMS DTO id, not the
//   uuid products.id); a blog post by pages.id (kind 'blog'); an info page by pages.id (kind 'info'). resolve() returns those same admin-facing ids.
// - ensure/regenerate/revoke need the permission that edits the resource (catalog:write for products, content:write for blogs and pages).
// - resolve is public: the token is the credential. It returns a target while the link is not revoked, whatever the target's status.
export type PreviewKind = "product" | "blog" | "page";
export type PreviewTarget = { kind: PreviewKind; id: string };
export type PreviewLink = { token: string; path: string };
type Authorize = (headers: Headers, permission: Permission) => Promise<Principal>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (code: string, status: number, message: string): never => { throw new AuthFailure(code, status, message); };
const targetInput = z.strictObject({ kind: z.enum(["product", "blog", "page"]), id: z.string().trim().min(1).max(128) });
const PERMISSION: Record<PreviewKind, Permission> = { product: "catalog:write", blog: "content:write", page: "content:write" };
const linkOf = (token: string): PreviewLink => ({ token, path: `/preview/${token}` });
const newToken = () => randomBytes(32).toString("base64url");

interface Resolved { column: "product_id" | "page_id"; rowId: string }

async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { broken = true; }
    throw error;
  } finally { client.release(broken); }
}
/** Locks the target row (serializes concurrent ensure/regenerate). 404 when it does not exist, whatever its status. */
async function lockTarget(client: PoolClient, target: PreviewTarget): Promise<Resolved> {
  if (target.kind === "product") {
    const row = (await client.query<{ id: string }>("SELECT id FROM products WHERE public_key=$1 FOR UPDATE", [target.id])).rows[0];
    return row ? { column: "product_id", rowId: row.id } : fail("NOT_FOUND", 404, "Not found");
  }
  if (!UUID.test(target.id)) fail("NOT_FOUND", 404, "Not found");
  const row = (await client.query<{ id: string }>("SELECT id FROM pages WHERE id=$1 AND kind=$2 FOR UPDATE", [target.id, target.kind === "blog" ? "blog" : "info"])).rows[0];
  return row ? { column: "page_id", rowId: row.id } : fail("NOT_FOUND", 404, "Not found");
}

export function createPreviewLinkService(deps: { pool: Pool; authorize: Authorize }) {
  const { pool, authorize } = deps;
  async function guard(headers: Headers, raw: unknown) {
    const parsed = targetInput.safeParse(raw);
    if (!parsed.success) fail("INVALID_INPUT", 400, "Invalid or unknown fields");
    const target = parsed.data as PreviewTarget;
    return { target, principal: await authorize(headers, PERMISSION[target.kind]) };
  }
  const liveToken = async (client: PoolClient, t: Resolved) =>
    (await client.query<{ token: string }>(`SELECT token FROM preview_links WHERE ${t.column}=$1 AND revoked_at IS NULL`, [t.rowId])).rows[0]?.token;
  const insert = async (client: PoolClient, t: Resolved, userId: string) => {
    const token = newToken();
    await client.query(`INSERT INTO preview_links(id,${t.column},token,created_by) VALUES($1,$2,$3,$4)`, [randomUUID(), t.rowId, token, userId]);
    return token;
  };
  return {
    async ensure(headers: Headers, raw: PreviewTarget): Promise<PreviewLink> {
      const { target, principal } = await guard(headers, raw);
      return transaction(pool, async client => {
        const t = await lockTarget(client, target);
        return linkOf(await liveToken(client, t) ?? await insert(client, t, principal.userId));
      });
    },
    async regenerate(headers: Headers, raw: PreviewTarget): Promise<PreviewLink> {
      const { target, principal } = await guard(headers, raw);
      return transaction(pool, async client => {
        const t = await lockTarget(client, target);
        await client.query(`UPDATE preview_links SET revoked_at=now() WHERE ${t.column}=$1 AND revoked_at IS NULL`, [t.rowId]);
        return linkOf(await insert(client, t, principal.userId));
      });
    },
    async revoke(headers: Headers, raw: PreviewTarget): Promise<void> {
      const { target } = await guard(headers, raw);
      await transaction(pool, async client => {
        const t = await lockTarget(client, target);
        await client.query(`UPDATE preview_links SET revoked_at=now() WHERE ${t.column}=$1 AND revoked_at IS NULL`, [t.rowId]);
      });
    },
    /** Public, no auth. Null for anything that is not a live link. The target's status does not matter. */
    async resolve(token: string): Promise<PreviewTarget | null> {
      if (typeof token !== "string" || token.length < 1 || token.length > 100) return null;
      const row = (await pool.query<{ kind: PreviewKind; id: string }>(
        `SELECT 'product' AS kind, p.public_key AS id FROM preview_links l JOIN products p ON p.id=l.product_id WHERE l.token=$1 AND l.revoked_at IS NULL
         UNION ALL
         SELECT CASE g.kind WHEN 'blog' THEN 'blog' ELSE 'page' END, g.id::text FROM preview_links l JOIN pages g ON g.id=l.page_id WHERE l.token=$1 AND l.revoked_at IS NULL AND g.kind IN ('blog','info')`, [token])).rows[0];
      return row ? { kind: row.kind, id: row.id } : null;
    },
  };
}
