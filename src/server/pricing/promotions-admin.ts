import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { Permission, Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";

// Owner 2026-11-19: discounts and promotions are managed from the admin on PostgreSQL. The Discounts
// screen keeps its legacy shape (code, type, value, minSpend, limits, applyType, targetSkus, dates,
// isStackable, status); this maps it onto the promotions tables that quotes and checkout already
// apply (codes are stored lowercase: customers' codes are lowercased before lookup). Scope "skus"
// links promotion_variants by SKU text; 0034 (owner 2026-11-27) adds "categories" (category ids, subcategories included at
// price time), "products" (whole products + single SKUs from the grouped picker) and the chosen customers/groups restriction. Promotions are commerce history and can never be
// deleted (promotions_no_delete), so "delete" archives the code: checkout refuses it and the list
// hides it. "Expired" means the end date has passed; choosing it ends the code now.

export interface DiscountDTO {
  id: string; version: number; code: string; description: string; type: "percentage" | "fixed"; value: number;
  minSpend: number; usageLimit?: number; perCustomerLimit?: number; usageCount: number; applyType: "all" | "categories" | "products" | "skus";
  targetCategories: string[]; targetSkus: string[]; startDate?: string; expiresAt?: string; isStackable: boolean;
  /** 0034: whole products (later SKUs included) and single SKUs; category ids; chosen customers and groups. */
  productIds: string[]; variantIds: string[]; customerIds: string[]; groupIds: string[];
  customers: { userId: string; name: string; phone: string | null }[]; groups: { id: string; name: string }[];
  status: "active" | "disabled" | "expired"; createdAt: string;
}
interface Options { pool: Pool; authorize: (headers: Headers, permission: Permission) => Promise<Principal> }

const fail = (code: string, status: number, message: string): never => { throw new AuthFailure(code, status, message); };
const major = z.union([z.number(), z.string()]).transform((value, ctx) => {
  const text = typeof value === "number" ? String(value) : value.trim();
  if (!/^(0|[1-9][0-9]{0,13})(\.[0-9]{1,2})?$/.test(text)) { ctx.addIssue({ code: "custom", message: "Use an exact amount with at most two decimals" }); return z.NEVER; }
  return text;
});
const minor = (text: string) => { const [whole, cents = ""] = text.split("."); return (BigInt(whole) * BigInt(100) + BigInt(cents.padEnd(2, "0"))).toString(); };
const optionalCount = z.union([z.number().int().positive(), z.literal(0), z.null()]).optional().transform(value => value ? value : null);
const input = z.object({
  id: z.uuid().optional(), version: z.number().int().positive().optional(),
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,64}$/, "Codes use letters, digits, - and _ (2–64 characters)"),
  description: z.string().trim().max(500).optional(), type: z.enum(["percentage", "fixed"]).default("percentage"), value: major,
  minSpend: major.optional(), usageLimit: optionalCount, perCustomerLimit: optionalCount,
  applyType: z.enum(["all", "categories", "products", "skus"]).default("all"), targetCategories: z.array(z.string().max(200)).max(200).optional(), targetSkus: z.array(z.string().trim().min(1).max(128)).max(500).optional(),
  productIds: z.array(z.uuid()).max(500).optional(), variantIds: z.array(z.uuid()).max(2000).optional(),
  customerIds: z.array(z.uuid()).max(2000).optional(), groupIds: z.array(z.uuid()).max(100).optional(),
  customers: z.array(z.unknown()).optional(), groups: z.array(z.unknown()).optional(),
  startDate: z.string().max(40).optional(), expiresAt: z.string().max(40).optional(), isStackable: z.boolean().optional(),
  status: z.enum(["active", "disabled", "expired"]).default("active"),
  usageCount: z.number().optional(), createdAt: z.string().optional(),
}).strict();
const STATUS_TO_DB = { active: "active", disabled: "draft", expired: "draft" } as const;
const STATUS_FROM_DB: Record<string, DiscountDTO["status"]> = { active: "active", draft: "disabled", archived: "expired" };
const date = (value: string | undefined, field: string): string | null => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : fail("INVALID_INPUT", 400, `${field} is not a valid date`);
};

const SELECT = `SELECT p.*,p.fixed_minor::text AS fixed,p.minimum_spend_minor::text AS minimum,
  (p.legacy_used_count+(SELECT count(*) FROM promotion_redemptions r WHERE r.promotion_id=p.id AND r.status='used'))::int AS used,
  COALESCE((SELECT array_agg(v.sku ORDER BY v.sku) FROM promotion_variants x JOIN product_variants v ON v.id=x.variant_id WHERE x.promotion_id=p.id),'{}') AS skus,
  COALESCE((SELECT array_agg(x.variant_id::text ORDER BY x.variant_id) FROM promotion_variants x WHERE x.promotion_id=p.id),'{}') AS variant_ids,
  COALESCE((SELECT array_agg(x.product_id::text ORDER BY x.product_id) FROM promotion_products x WHERE x.promotion_id=p.id),'{}') AS product_ids,
  COALESCE((SELECT array_agg(x.category_id::text ORDER BY x.category_id) FROM promotion_categories x WHERE x.promotion_id=p.id),'{}') AS category_ids,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('userId',u.id,'name',u.name,'phone',u.phone_number) ORDER BY u.name,u.id) FROM promotion_customers x JOIN users u ON u.id=x.user_id WHERE x.promotion_id=p.id),'[]') AS customers,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.id,'name',g.name) ORDER BY g.name,g.id) FROM promotion_customer_groups x JOIN customer_groups g ON g.id=x.group_id WHERE x.promotion_id=p.id),'[]') AS groups
  FROM promotions p`;
function dto(row: Record<string, unknown>): DiscountDTO {
  const ends = row.ends_at instanceof Date ? row.ends_at : null, status = STATUS_FROM_DB[String(row.status)] ?? "disabled";
  return {
    id: String(row.id), version: Number(row.version), code: String(row.code).toUpperCase(), description: String(row.name ?? ""),
    type: row.kind === "fixed" ? "fixed" : "percentage",
    value: row.kind === "fixed" ? Number(row.fixed) / 100 : Number(row.percentage_bps) / 100,
    minSpend: Number(row.minimum) / 100, ...(row.usage_limit ? { usageLimit: Number(row.usage_limit) } : {}), ...(row.per_customer_limit ? { perCustomerLimit: Number(row.per_customer_limit) } : {}),
    usageCount: Number(row.used),
    // "products" = whole products and/or SKUs picked in the grouped picker; codes saved before 0034 with SKUs only stay "skus".
    applyType: row.scope === "categories" ? "categories" : row.scope === "variants" ? ((row.product_ids as string[]).length ? "products" : "skus") : "all",
    targetCategories: (row.category_ids as string[]) ?? [], targetSkus: (row.skus as string[]) ?? [],
    productIds: (row.product_ids as string[]) ?? [], variantIds: (row.variant_ids as string[]) ?? [],
    customers: (row.customers as DiscountDTO["customers"]) ?? [], groups: (row.groups as DiscountDTO["groups"]) ?? [],
    customerIds: ((row.customers as DiscountDTO["customers"]) ?? []).map(c => c.userId), groupIds: ((row.groups as DiscountDTO["groups"]) ?? []).map(g => g.id),
    ...(row.starts_at instanceof Date ? { startDate: row.starts_at.toISOString() } : {}), ...(ends ? { expiresAt: ends.toISOString() } : {}),
    isStackable: row.stackable === true,
    // An active code past its end date is shown as expired (checkout already refuses it).
    status: ends && ends.getTime() <= Date.now() ? "expired" : status,
    createdAt: (row.created_at as Date).toISOString(),
  };
}

// Final review I3: names and phones of a restricted code's customers are customer data; staff without customers:read
// (e.g. catalog editors) get the ids only.
function visible(discount: DiscountDTO, principal: Principal): DiscountDTO {
  return principal.permissions.includes("customers:read") ? discount : { ...discount, customers: [] };
}

export function createPromotionsAdmin({ pool, authorize }: Options) {
  async function tx<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try { await client.query("BEGIN"); const result = await run(client); await client.query("COMMIT"); return result; }
    catch (error) { await client.query("ROLLBACK").catch(() => {}); if ((error as { code?: string }).code === "23505") return fail("CONFLICT", 409, "This code already exists"); throw error; }
    finally { client.release(); }
  }
  const audit = (client: PoolClient, principal: Principal, action: string, id: string, fields: Record<string, unknown>) =>
    client.query("INSERT INTO audit_events(id,actor_user_id,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,$2,$3,'promotion',$4,$5,$6)", [randomUUID(), principal.userId, action, id, randomUUID(), JSON.stringify(fields)]);
  return {
    async list(headers: Headers): Promise<DiscountDTO[]> {
      const principal = await authorize(headers, "catalog:read");
      return (await pool.query(`${SELECT} WHERE p.status<>'archived' ORDER BY p.created_at DESC,p.id`)).rows.map(row => visible(dto(row), principal));
    },
    async save(headers: Headers, raw: unknown): Promise<DiscountDTO> {
      const principal = await authorize(headers, "discounts:write");
      const parsed = input.safeParse(raw);
      if (!parsed.success) return fail("INVALID_INPUT", 400, parsed.error.issues.map(i => `${i.path.join(".") || "input"}: ${i.message}`).slice(0, 3).join("; "));
      const d = parsed.data;
      const categoryIds = [...new Set(d.targetCategories ?? [])];
      if (d.applyType === "categories" && !categoryIds.length) return fail("INVALID_INPUT", 400, "Choose at least one category");
      if (d.applyType === "categories" && categoryIds.some(id => !z.uuid().safeParse(id).success)) return fail("INVALID_INPUT", 400, "Unknown category; pick categories from the list");
      if (d.applyType === "products" && !d.productIds?.length && !d.variantIds?.length) return fail("INVALID_INPUT", 400, "Choose at least one product or SKU");
      if (d.type === "percentage" && !(Number(d.value) > 0 && Number(d.value) <= 100)) return fail("INVALID_INPUT", 400, "A percentage discount must be more than 0 and at most 100");
      if (d.type === "fixed" && !(Number(d.value) > 0)) return fail("INVALID_INPUT", 400, "A fixed discount must be more than 0 KZT");
      let starts = date(d.startDate, "Start date"), ends = date(d.expiresAt, "Expiry date");
      if (d.status === "expired") { const now = new Date().toISOString(); if (!ends || ends > now) ends = now; if (starts && starts >= ends) starts = null; }
      else if (starts && ends && ends <= starts) return fail("INVALID_INPUT", 400, "The expiry date must be after the start date");
      if (d.applyType === "skus" && !d.targetSkus?.length) return fail("INVALID_INPUT", 400, "Choose at least one SKU for a SKU-based discount");
      return tx(async client => {
        const old = d.id ? (await client.query("SELECT * FROM promotions WHERE id=$1 FOR UPDATE", [d.id])).rows[0] : undefined;
        if (d.id && !old) return fail("NOT_FOUND", 404, "Discount was not found");
        if (old && d.version !== Number(old.version)) return fail("VERSION_CONFLICT", 409, "This discount changed; reload before saving");
        const id = old?.id ?? randomUUID();
        if ((await client.query("SELECT 1 FROM price_adjustment_rules WHERE code=$1", [d.code.toLowerCase()])).rowCount)
          return fail("CONFLICT", 409, "An automatic discount campaign already uses this code; choose another so the report can tell them apart");
        const customerIds = [...new Set(d.customerIds ?? [])], groupIds = [...new Set(d.groupIds ?? [])];
        const scope = d.applyType === "skus" || d.applyType === "products" ? "variants" : d.applyType === "categories" ? "categories" : "all";
        const values = [id, d.code.toLowerCase(), d.description || d.code.toUpperCase(), d.type, d.type === "fixed" ? minor(d.value) : null, d.type === "percentage" ? Math.round(Number(d.value) * 100) : null,
          d.minSpend ? minor(d.minSpend) : "0", scope, STATUS_TO_DB[d.status], d.isStackable ?? false, starts, ends, d.usageLimit, d.perCustomerLimit, customerIds.length + groupIds.length > 0];
        if (old) await client.query(`UPDATE promotions SET code=$2,name=$3,kind=$4,fixed_minor=$5,percentage_bps=$6,minimum_spend_minor=$7,scope=$8,status=$9,stackable=$10,starts_at=$11,ends_at=$12,usage_limit=$13,per_customer_limit=$14,customer_restricted=$15,version=version+1 WHERE id=$1`, values);
        else await client.query(`INSERT INTO promotions(id,code,name,kind,fixed_minor,percentage_bps,minimum_spend_minor,scope,status,stackable,starts_at,ends_at,usage_limit,per_customer_limit,customer_restricted) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`, values);
        for (const table of ["promotion_variants", "promotion_products", "promotion_categories", "promotion_customers", "promotion_customer_groups"]) await client.query(`DELETE FROM ${table} WHERE promotion_id=$1`, [id]);
        if (d.applyType === "categories") {
          const found = (await client.query<{ id: string }>("SELECT id::text FROM categories WHERE id=ANY($1::uuid[])", [categoryIds])).rows.map(r => r.id);
          if (found.length !== categoryIds.length) return fail("INVALID_INPUT", 400, "Unknown category; reload the list and pick again");
          for (const categoryId of found) await client.query("INSERT INTO promotion_categories(promotion_id,category_id) VALUES($1,$2)", [id, categoryId]);
        }
        if (d.applyType === "products") {
          const productIds = [...new Set(d.productIds ?? [])], variantIds = [...new Set(d.variantIds ?? [])];
          const products = (await client.query<{ id: string }>("SELECT id::text FROM products WHERE id=ANY($1::uuid[])", [productIds])).rows;
          const variants = (await client.query<{ id: string }>("SELECT id::text FROM product_variants WHERE id=ANY($1::uuid[]) AND status<>'archived'", [variantIds])).rows;
          if (products.length !== productIds.length || variants.length !== variantIds.length) return fail("INVALID_INPUT", 400, "Unknown product or SKU; reload the list and pick again");
          for (const product of products) await client.query("INSERT INTO promotion_products(promotion_id,product_id) VALUES($1,$2)", [id, product.id]);
          for (const variant of variants) await client.query("INSERT INTO promotion_variants(promotion_id,variant_id) VALUES($1,$2)", [id, variant.id]);
        }
        if (customerIds.length) {
          const found = (await client.query<{ id: string }>("SELECT id::text FROM users WHERE id=ANY($1::uuid[])", [customerIds])).rows;
          if (found.length !== customerIds.length) return fail("INVALID_INPUT", 400, "Unknown customer");
          for (const user of found) await client.query("INSERT INTO promotion_customers(promotion_id,user_id) VALUES($1,$2)", [id, user.id]);
        }
        if (groupIds.length) {
          const found = (await client.query<{ id: string }>("SELECT id::text FROM customer_groups WHERE id=ANY($1::uuid[]) AND NOT archived", [groupIds])).rows;
          if (found.length !== groupIds.length) return fail("INVALID_INPUT", 400, "Unknown or archived customer group");
          for (const group of found) await client.query("INSERT INTO promotion_customer_groups(promotion_id,group_id) VALUES($1,$2)", [id, group.id]);
        }
        if (d.applyType === "skus") {
          const wanted = [...new Set(d.targetSkus!.map(s => s.toLowerCase()))];
          const found = (await client.query<{ id: string; sku: string }>("SELECT id,lower(sku) AS sku FROM product_variants WHERE lower(sku)=ANY($1::text[]) AND status<>'archived'", [wanted])).rows;
          const missing = d.targetSkus!.filter(s => !found.some(f => f.sku === s.toLowerCase()));
          if (missing.length) return fail("INVALID_INPUT", 400, `Unknown SKU: ${missing.slice(0, 5).join(", ")}`);
          for (const variant of found) await client.query("INSERT INTO promotion_variants(promotion_id,variant_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [id, variant.id]);
        }
        await audit(client, principal, old ? "promotion.updated" : "promotion.created", id, { code: d.code.toLowerCase(), status: STATUS_TO_DB[d.status] });
        return visible(dto((await client.query(`${SELECT} WHERE p.id=$1`, [id])).rows[0]), principal);
      });
    },
    /** "Delete": promotions cannot be deleted (commerce history), so the code is archived and hidden. */
    async remove(headers: Headers, id: string): Promise<{ deleted: true; usedBefore: boolean }> {
      const principal = await authorize(headers, "discounts:write");
      if (!z.uuid().safeParse(id).success) return fail("INVALID_INPUT", 400, "Invalid discount id");
      return tx(async client => {
        const row = (await client.query("SELECT id,code,status FROM promotions WHERE id=$1 FOR UPDATE", [id])).rows[0] ?? fail("NOT_FOUND", 404, "Discount was not found");
        const usedBefore = Boolean((await client.query("SELECT 1 FROM promotion_redemptions WHERE promotion_id=$1 LIMIT 1", [id])).rowCount);
        if (row.status !== "archived") await client.query("UPDATE promotions SET status='archived',version=version+1 WHERE id=$1", [id]);
        await audit(client, principal, "promotion.deleted", id, { code: row.code, usedBefore });
        return { deleted: true as const, usedBefore };
      });
    },
  };
}
