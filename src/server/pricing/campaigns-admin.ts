import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { Permission, Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";

// Admin ▸ Discounts ▸ Automatic discounts (owner 2026-11-27, plan T6.1): campaigns on price_adjustment_rules. While a
// campaign is active its price shows on product pages and is charged at checkout; each order records the campaign code
// (order_adjustments), so the Report can compare campaigns. Campaigns never stack (stackable is always false) and their
// codes never equal a promo code. Rules are commerce history: "delete" archives. Scope "products" stores whole products
// in price_adjustment_products and single SKUs in price_adjustment_variants (rule scope 'variants').

export interface CampaignDTO {
  id: string; version: number; name: string; code: string; type: "percentage" | "fixed"; value: number;
  scope: "all" | "categories" | "products"; categoryIds: string[]; productIds: string[]; variantIds: string[];
  startDate?: string; expiresAt?: string; status: "active" | "disabled" | "expired"; usageCount: number; createdAt: string;
}
interface Options { pool: Pool; authorize: (headers: Headers, permission: Permission) => Promise<Principal> }

const fail = (code: string, status: number, message: string): never => { throw new AuthFailure(code, status, message); };
const major = z.union([z.number(), z.string()]).transform((value, ctx) => {
  const text = typeof value === "number" ? String(value) : value.trim();
  if (!/^(0|[1-9][0-9]{0,13})(\.[0-9]{1,2})?$/.test(text)) { ctx.addIssue({ code: "custom", message: "Use an exact amount with at most two decimals" }); return z.NEVER; }
  return text;
});
const minor = (text: string) => { const [whole, cents = ""] = text.split("."); return (BigInt(whole) * BigInt(100) + BigInt(cents.padEnd(2, "0"))).toString(); };
const input = z.strictObject({
  id: z.uuid().optional(), version: z.number().int().positive().optional(),
  name: z.string().trim().min(1, "Give the campaign a name").max(120),
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,64}$/, "Codes use letters, digits, - and _ (2–64 characters)"),
  type: z.enum(["percentage", "fixed"]), value: major,
  scope: z.enum(["all", "categories", "products"]).default("all"),
  categoryIds: z.array(z.uuid()).max(200).default([]), productIds: z.array(z.uuid()).max(500).default([]), variantIds: z.array(z.uuid()).max(2000).default([]),
  startDate: z.string().max(40).optional(), expiresAt: z.string().max(40).optional(),
  status: z.enum(["active", "disabled", "expired"]).default("active"),
  usageCount: z.number().optional(), createdAt: z.string().optional(),
});
const STATUS_TO_DB = { active: "active", disabled: "draft", expired: "draft" } as const;
const STATUS_FROM_DB: Record<string, CampaignDTO["status"]> = { active: "active", draft: "disabled", archived: "expired" };
const date = (value: string | undefined, field: string): string | null => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : fail("INVALID_INPUT", 400, `${field} is not a valid date`);
};

const SELECT = `SELECT r.*,r.fixed_minor::text AS fixed,
  (SELECT count(DISTINCT a.order_id)::int FROM order_adjustments a WHERE a.kind='discount' AND r.code IS NOT NULL AND upper(a.code)=upper(r.code)) AS used,
  COALESCE((SELECT array_agg(x.category_id::text ORDER BY x.category_id) FROM price_adjustment_categories x WHERE x.rule_id=r.id),'{}') AS category_ids,
  COALESCE((SELECT array_agg(x.product_id::text ORDER BY x.product_id) FROM price_adjustment_products x WHERE x.rule_id=r.id),'{}') AS product_ids,
  COALESCE((SELECT array_agg(x.variant_id::text ORDER BY x.variant_id) FROM price_adjustment_variants x WHERE x.rule_id=r.id),'{}') AS variant_ids
  FROM price_adjustment_rules r`;
function dto(row: Record<string, unknown>): CampaignDTO {
  const ends = row.ends_at instanceof Date ? row.ends_at : null, status = STATUS_FROM_DB[String(row.status)] ?? "disabled";
  return {
    id: String(row.id), version: Number(row.version), name: String(row.name), code: String(row.code ?? "").toUpperCase(),
    type: row.kind === "fixed" ? "fixed" : "percentage", value: row.kind === "fixed" ? Number(row.fixed) / 100 : Number(row.percentage_bps) / 100,
    scope: row.scope === "categories" ? "categories" : row.scope === "variants" ? "products" : "all",
    categoryIds: (row.category_ids as string[]) ?? [], productIds: (row.product_ids as string[]) ?? [], variantIds: (row.variant_ids as string[]) ?? [],
    ...(row.starts_at instanceof Date ? { startDate: row.starts_at.toISOString() } : {}), ...(ends ? { expiresAt: ends.toISOString() } : {}),
    status: ends && ends.getTime() <= Date.now() ? "expired" : status, usageCount: Number(row.used), createdAt: (row.created_at as Date).toISOString(),
  };
}

export function createCampaignsAdmin({ pool, authorize }: Options) {
  async function tx<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try { await client.query("BEGIN"); const result = await run(client); await client.query("COMMIT"); return result; }
    catch (error) { await client.query("ROLLBACK").catch(() => {}); if ((error as { code?: string }).code === "23505") return fail("CONFLICT", 409, "This campaign code already exists"); throw error; }
    finally { client.release(); }
  }
  const audit = (client: PoolClient, principal: Principal, action: string, id: string, fields: Record<string, unknown>) =>
    client.query("INSERT INTO audit_events(id,actor_user_id,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,$2,$3,'price_adjustment_rule',$4,$5,$6)", [randomUUID(), principal.userId, action, id, randomUUID(), JSON.stringify(fields)]);
  return {
    async list(headers: Headers): Promise<CampaignDTO[]> {
      await authorize(headers, "catalog:read");
      return (await pool.query(`${SELECT} WHERE r.status<>'archived' ORDER BY r.created_at DESC,r.id`)).rows.map(dto);
    },
    async save(headers: Headers, raw: unknown): Promise<CampaignDTO> {
      const principal = await authorize(headers, "discounts:write");
      const parsed = input.safeParse(raw);
      if (!parsed.success) return fail("INVALID_INPUT", 400, parsed.error.issues.map(i => `${i.path.join(".") || "input"}: ${i.message}`).slice(0, 3).join("; "));
      const d = parsed.data, code = d.code.toLowerCase();
      if (d.type === "percentage" && !(Number(d.value) > 0 && Number(d.value) <= 100)) return fail("INVALID_INPUT", 400, "A percentage discount must be more than 0 and at most 100");
      if (d.type === "fixed" && !(Number(d.value) > 0)) return fail("INVALID_INPUT", 400, "A fixed discount must be more than 0 KZT");
      if (d.scope === "categories" && !d.categoryIds.length) return fail("INVALID_INPUT", 400, "Choose at least one category");
      if (d.scope === "products" && !d.productIds.length && !d.variantIds.length) return fail("INVALID_INPUT", 400, "Choose at least one product or SKU");
      let starts = date(d.startDate, "Start date"), ends = date(d.expiresAt, "End date");
      if (d.status === "expired") { const now = new Date().toISOString(); if (!ends || ends > now) ends = now; if (starts && starts >= ends) starts = null; }
      else if (starts && ends && ends <= starts) return fail("INVALID_INPUT", 400, "The end date must be after the start date");
      return tx(async client => {
        const old = d.id ? (await client.query("SELECT * FROM price_adjustment_rules WHERE id=$1 FOR UPDATE", [d.id])).rows[0] : undefined;
        if (d.id && !old) return fail("NOT_FOUND", 404, "Campaign was not found");
        if (old && d.version !== Number(old.version)) return fail("VERSION_CONFLICT", 409, "This campaign changed; reload before saving");
        if ((await client.query("SELECT 1 FROM promotions WHERE code=$1", [code])).rowCount) return fail("CONFLICT", 409, "A promo code already uses this code; choose another so the report can tell them apart");
        const id = old?.id ?? randomUUID(), scope = d.scope === "products" ? "variants" : d.scope;
        const values = [id, d.name, code, d.type, d.type === "fixed" ? minor(d.value) : null, d.type === "percentage" ? Math.round(Number(d.value) * 100) : null, scope, STATUS_TO_DB[d.status], starts, ends];
        if (old) await client.query("UPDATE price_adjustment_rules SET name=$2,code=$3,kind=$4,fixed_minor=$5,percentage_bps=$6,scope=$7,status=$8,stackable=false,starts_at=$9,ends_at=$10,version=version+1 WHERE id=$1", values);
        else await client.query("INSERT INTO price_adjustment_rules(id,name,code,kind,fixed_minor,percentage_bps,scope,status,stackable,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,false,$9,$10)", values);
        for (const table of ["price_adjustment_categories", "price_adjustment_products", "price_adjustment_variants"]) await client.query(`DELETE FROM ${table} WHERE rule_id=$1`, [id]);
        if (d.scope === "categories") {
          const ids = [...new Set(d.categoryIds)], found = (await client.query<{ id: string }>("SELECT id::text FROM categories WHERE id=ANY($1::uuid[])", [ids])).rows;
          if (found.length !== ids.length) return fail("INVALID_INPUT", 400, "Unknown category; reload the list and pick again");
          for (const c of found) await client.query("INSERT INTO price_adjustment_categories(rule_id,category_id) VALUES($1,$2)", [id, c.id]);
        }
        if (d.scope === "products") {
          const productIds = [...new Set(d.productIds)], variantIds = [...new Set(d.variantIds)];
          const products = (await client.query<{ id: string }>("SELECT id::text FROM products WHERE id=ANY($1::uuid[])", [productIds])).rows;
          const variants = (await client.query<{ id: string }>("SELECT id::text FROM product_variants WHERE id=ANY($1::uuid[]) AND status<>'archived'", [variantIds])).rows;
          if (products.length !== productIds.length || variants.length !== variantIds.length) return fail("INVALID_INPUT", 400, "Unknown product or SKU; reload the list and pick again");
          for (const p of products) await client.query("INSERT INTO price_adjustment_products(rule_id,product_id) VALUES($1,$2)", [id, p.id]);
          for (const v of variants) await client.query("INSERT INTO price_adjustment_variants(rule_id,variant_id) VALUES($1,$2)", [id, v.id]);
        }
        await audit(client, principal, old ? "campaign.updated" : "campaign.created", id, { code, status: STATUS_TO_DB[d.status] });
        return dto((await client.query(`${SELECT} WHERE r.id=$1`, [id])).rows[0]);
      });
    },
    /** "Delete" archives: the campaign stops at once and stays in the report. */
    async remove(headers: Headers, id: string): Promise<{ deleted: true }> {
      const principal = await authorize(headers, "discounts:write");
      if (!z.uuid().safeParse(id).success) return fail("INVALID_INPUT", 400, "Invalid campaign id");
      return tx(async client => {
        const row = (await client.query("SELECT id,code,status FROM price_adjustment_rules WHERE id=$1 FOR UPDATE", [id])).rows[0] ?? fail("NOT_FOUND", 404, "Campaign was not found");
        if (row.status !== "archived") await client.query("UPDATE price_adjustment_rules SET status='archived',version=version+1 WHERE id=$1", [id]);
        await audit(client, principal, "campaign.deleted", id, { code: row.code });
        return { deleted: true as const };
      });
    },
  };
}
