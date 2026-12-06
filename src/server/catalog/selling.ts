import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { AuthFailure } from "../auth/config.ts";
import { outstandingSQL } from "../inventory/outstanding.ts";
import { almatyToday, weeksUntil } from "../../lib/preorder-eta.ts";

// Owner 2026-12-04 (plan F2/F4/F5): how a product sells — its delivery line (free / fixed fee per unit) and, per
// variant, pre-order (tick + limit) and request-only. Saved on change from the product editor's "Selling" panel,
// outside the product's versioned save (like the serial setting), with an audit event per change.
export interface VariantSellingDTO {
  id: string; sku: string; name: string | null; status: string;
  preorderEnabled: boolean; preorderLimit: number | null; requestOnly: boolean;
  /** 0038: expected pre-order shipment date (YYYY-MM-DD) or null. */
  preorderEta: string | null;
  /** Pre-order units sold and not yet served from stock. */
  preorderOutstanding: number;
}
export interface ProductSellingDTO { productId: string; delivery: { mode: "free" | "fixed"; feeMinor: string | null }; variants: VariantSellingDTO[] }

type Authorize = (headers: Headers, permission: "catalog:read" | "catalog:write") => Promise<{ userId: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalid = (message = "Invalid or unknown fields"): never => { throw new AuthFailure("INVALID_INPUT", 400, message); };
const notFound = (): never => { throw new AuthFailure("NOT_FOUND", 404, "Not found"); };
/** Largest fixed fee accepted: 10 000 000 ₸ in minor units (tiyn). */
export const MAX_DELIVERY_FEE_MINOR = BigInt(1_000_000_000);

/** The product as the editor names it: its public key (or, for older callers, its id). */
const productKey = z.string().trim().min(1).max(200);
const deliveryInput = z.strictObject({
  productId: productKey,
  mode: z.enum(["free", "fixed"]),
  feeMinor: z.string().regex(/^[1-9][0-9]{0,11}$/).nullable(),
}).refine(value => (value.mode === "free") === (value.feeMinor === null), "A fixed fee needs an amount; free delivery has none");
const variantsInput = z.strictObject({
  productId: productKey,
  variantIds: z.array(z.string().regex(UUID)).min(1).max(500),
  preorderEnabled: z.boolean().optional(),
  preorderLimit: z.number().int().min(0).max(100000).nullable().optional(),
  requestOnly: z.boolean().optional(),
  /** 0038: ISO date (YYYY-MM-DD) after today in Almaty, or null to clear. */
  preorderEta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
}).refine(value => value.preorderEnabled !== undefined || value.preorderLimit !== undefined || value.requestOnly !== undefined || value.preorderEta !== undefined, "Nothing to change");
const NEED_ETA = "Set the ETA (DD.MM.YY) to turn pre-order on";

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  return result.success ? result.data : invalid(result.error.issues[0]?.message);
}

async function inTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query("BEGIN"); const value = await work(client); await client.query("COMMIT"); return value; }
  catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

/** Internal products.id for a public key or id; 404 when neither matches. Fix 2026-12-05: the editor sends the public key. */
async function resolveProductId(db: Pick<Pool, "query">, key: string): Promise<string> {
  const trimmed = key.trim();
  if (!trimmed || trimmed.length > 200) invalid();
  const row = (await db.query<{ id: string }>("SELECT id FROM products WHERE public_key=$1 OR id=$2::uuid ORDER BY public_key=$1 DESC LIMIT 1", [trimmed, UUID.test(trimmed) ? trimmed : null])).rows[0];
  return row ? row.id : notFound();
}

export async function readProductSelling(db: Pick<Pool, "query">, key: string): Promise<ProductSellingDTO> {
  const productId = await resolveProductId(db, key);
  const product = (await db.query<{ mode: "free" | "fixed"; fee: string | null }>("SELECT delivery_mode AS mode,delivery_fee_minor::text AS fee FROM products WHERE id=$1", [productId])).rows[0] ?? notFound();
  const variants = (await db.query<{ id: string; sku: string; name: string | null; status: string; preorder_enabled: boolean; preorder_limit: number | null; request_only: boolean; preorder_eta: string | null; outstanding: number }>(
    `SELECT v.id,v.sku,v.name,v.status,v.preorder_enabled,v.preorder_limit,v.request_only,to_char(v.preorder_eta,'YYYY-MM-DD') AS preorder_eta,${outstandingSQL("v.id", ["preorder"])} AS outstanding
     FROM product_variants v WHERE v.product_id=$1 AND v.status<>'archived' ORDER BY v.is_default DESC,v.sku`, [productId])).rows;
  return {
    productId: key.trim(), delivery: { mode: product!.mode, feeMinor: product!.fee },
    variants: variants.map(row => ({ id: row.id, sku: row.sku, name: row.name, status: row.status, preorderEnabled: row.preorder_enabled, preorderLimit: row.preorder_limit, requestOnly: row.request_only, preorderEta: row.preorder_eta, preorderOutstanding: row.outstanding })),
  };
}

export function createSellingService({ pool, authorize }: { pool: Pool; authorize: Authorize }) {
  const audit = (client: PoolClient, actor: string, action: string, productId: string, changes: Record<string, unknown>) =>
    client.query("INSERT INTO audit_events(id,actor_user_id,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,$2,$3,'product',$4,$5,$6)",
      [randomUUID(), actor, action, productId.toLowerCase(), `${action}:${randomUUID()}`, JSON.stringify(changes)]);
  return {
    async get(headers: Headers, productId: string): Promise<ProductSellingDTO> {
      await authorize(headers, "catalog:read");
      return readProductSelling(pool, productId);
    },
    async setDelivery(headers: Headers, input: unknown): Promise<ProductSellingDTO> {
      const principal = await authorize(headers, "catalog:write");
      const command = parse(deliveryInput, input);
      if (command.feeMinor !== null && BigInt(command.feeMinor) > MAX_DELIVERY_FEE_MINOR) invalid("The delivery fee is too large");
      await inTransaction(pool, async client => {
        const productId = await resolveProductId(client, command.productId);
        const updated = await client.query("UPDATE products SET delivery_mode=$2,delivery_fee_minor=$3::bigint,updated_at=now() WHERE id=$1", [productId, command.mode, command.feeMinor]);
        if (!updated.rowCount) notFound();
        await audit(client, principal.userId, "catalog.delivery", productId, { mode: command.mode, feeMinor: command.feeMinor });
      });
      return readProductSelling(pool, command.productId);
    },
    async setVariants(headers: Headers, input: unknown): Promise<ProductSellingDTO> {
      const principal = await authorize(headers, "catalog:write");
      const command = parse(variantsInput, input);
      await inTransaction(pool, async client => {
        const productId = await resolveProductId(client, command.productId);
        const owned = (await client.query<{ n: number }>("SELECT count(*)::int AS n FROM product_variants WHERE product_id=$1 AND id=ANY($2::uuid[]) AND status<>'archived'", [productId, command.variantIds])).rows[0].n;
        if (owned !== new Set(command.variantIds.map(id => id.toLowerCase())).size) notFound();
        // 0038: the ETA rules apply only to what this command sets. A date must be after today (Almaty); turning
        // pre-order on needs an ETA (sent now or stored). Limit / request-only / off edits on older pre-order
        // variants without an ETA still save.
        if (command.preorderEta !== undefined && command.preorderEta !== null) {
          if (!weeksUntil(command.preorderEta, almatyToday())) invalid("The ETA must be a real date after today (DD.MM.YY)");
        }
        // Turning pre-order on without a new date: every targeted variant needs a stored ETA after today.
        if (command.preorderEnabled === true && command.preorderEta === undefined) {
          const missing = (await client.query<{ n: number }>("SELECT count(*)::int AS n FROM product_variants WHERE product_id=$1 AND id=ANY($2::uuid[]) AND (preorder_eta IS NULL OR preorder_eta<=$3::date)", [productId, command.variantIds, almatyToday()])).rows[0].n;
          if (missing) invalid(NEED_ETA);
        }
        // Clearing the ETA is allowed only where pre-order ends up off.
        if (command.preorderEta === null && command.preorderEnabled !== false) {
          const enabled = (await client.query<{ n: number }>("SELECT count(*)::int AS n FROM product_variants WHERE product_id=$1 AND id=ANY($2::uuid[]) AND preorder_enabled", [productId, command.variantIds])).rows[0].n;
          if (enabled || command.preorderEnabled === true) invalid("An ETA is needed while pre-order is on; turn pre-order off first");
        }
        await client.query(`UPDATE product_variants SET
            preorder_eta=CASE WHEN $7::boolean THEN $8::date ELSE preorder_eta END,
            preorder_enabled=COALESCE($3::boolean,preorder_enabled),
            preorder_limit=CASE WHEN $4::boolean THEN $5::integer ELSE preorder_limit END,
            request_only=COALESCE($6::boolean,request_only),updated_at=now()
          WHERE product_id=$1 AND id=ANY($2::uuid[])`,
          [productId, command.variantIds, command.preorderEnabled ?? null, command.preorderLimit !== undefined, command.preorderLimit ?? null, command.requestOnly ?? null, command.preorderEta !== undefined, command.preorderEta ?? null]);
        // Request models have no public price: a variant without an active price gets a hidden 0 price so the catalog
        // lists it; a 0 price is never for sale unless the variant is request-only (sellState).
        if (command.requestOnly === true) await client.query(
          `INSERT INTO prices(id,variant_id,amount_minor) SELECT gen_random_uuid(),v.id,0 FROM product_variants v
           WHERE v.product_id=$1 AND v.id=ANY($2::uuid[]) AND NOT EXISTS(SELECT 1 FROM prices p WHERE p.variant_id=v.id AND p.is_active AND p.currency='KZT' AND p.market='default')`,
          [productId, command.variantIds]);
        await audit(client, principal.userId, "catalog.variant_selling", productId, { variantIds: command.variantIds, preorderEnabled: command.preorderEnabled, preorderLimit: command.preorderLimit, requestOnly: command.requestOnly, preorderEta: command.preorderEta });
      });
      return readProductSelling(pool, command.productId);
    },
  };
}
export type SellingService = ReturnType<typeof createSellingService>;
