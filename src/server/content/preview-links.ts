import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { Permission, Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";

// Draft preview links (M1). One live token per draft product or blog post, 256 random bits, stored in preview_links (0043).
// - Admin ids: a product is addressed by the id the admin editor uses (products.public_key, the CMS DTO id, not the
//   uuid products.id); a blog post by pages.id (kind 'blog'). resolve() returns those same admin-facing ids.
// - ensure/regenerate/revoke need the permission that edits the resource (catalog:write for products, content:write for blogs).
// - resolve is public: the token is the credential. It returns a target only while the link is not revoked and the target is still a draft.
export type PreviewKind = "product" | "blog";
export type PreviewTarget = { kind: PreviewKind; id: string };
export type PreviewLink = { token: string; path: string };
type Authorize = (headers: Headers, permission: Permission) => Promise<Principal>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (code: string, status: number, message: string): never => { throw new AuthFailure(code, status, message); };
const targetInput = z.strictObject({ kind: z.enum(["product", "blog"]), id: z.string().trim().min(1).max(128) });
const PERMISSION: Record<PreviewKind, Permission> = { product: "catalog:write", blog: "content:write" };
const linkOf = (token: string): PreviewLink => ({ token, path: `/preview/${token}` });
const newToken = () => randomBytes(32).toString("base64url");

interface Resolved { column: "product_id" | "page_id"; rowId: string; draft: boolean }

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
/** Locks the target row (serializes concurrent ensure/regenerate) and says whether it is still a draft. */
async function lockTarget(client: PoolClient, target: PreviewTarget): Promise<Resolved> {
  if (target.kind === "product") {
    const row = (await client.query<{ id: string; status: string }>("SELECT id,status FROM products WHERE public_key=$1 FOR UPDATE", [target.id])).rows[0];
    return row ? { column: "product_id", rowId: row.id, draft: row.status === "draft" } : fail("NOT_FOUND", 404, "Not found");
  }
  if (!UUID.test(target.id)) fail("NOT_FOUND", 404, "Not found");
  const row = (await client.query<{ id: string; status: string }>("SELECT id,status FROM pages WHERE id=$1 AND kind='blog' FOR UPDATE", [target.id])).rows[0];
  return row ? { column: "page_id", rowId: row.id, draft: row.status === "draft" } : fail("NOT_FOUND", 404, "Not found");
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
    async ensure(headers: Headers, raw: PreviewTarget): Promise<PreviewLink | null> {
      const { target, principal } = await guard(headers, raw);
      return transaction(pool, async client => {
        const t = await lockTarget(client, target);
        if (!t.draft) return null;
        return linkOf(await liveToken(client, t) ?? await insert(client, t, principal.userId));
      });
    },
    async regenerate(headers: Headers, raw: PreviewTarget): Promise<PreviewLink> {
      const { target, principal } = await guard(headers, raw);
      return transaction(pool, async client => {
        const t = await lockTarget(client, target);
        if (!t.draft) fail("CONFLICT", 409, "Only a draft can have a preview link");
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
    /** Public, no auth. Null for anything that is not a live link to a draft. */
    async resolve(token: string): Promise<PreviewTarget | null> {
      if (typeof token !== "string" || token.length < 1 || token.length > 100) return null;
      const row = (await pool.query<{ kind: PreviewKind; id: string }>(
        `SELECT 'product' AS kind, p.public_key AS id FROM preview_links l JOIN products p ON p.id=l.product_id WHERE l.token=$1 AND l.revoked_at IS NULL AND p.status='draft'
         UNION ALL
         SELECT 'blog', g.id::text FROM preview_links l JOIN pages g ON g.id=l.page_id WHERE l.token=$1 AND l.revoked_at IS NULL AND g.status='draft' AND g.kind='blog'`, [token])).rows[0];
      return row ? { kind: row.kind, id: row.id } : null;
    },
  };
}
