import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";

// Owner 2026-11-22 (admin bin delete): a product or SKU that was never ordered and never in a checkout may be deleted
// for good, manual stock history included. Orders and checkout history (reservations, consumption, returns) are
// immutable, so anything that has them is refused and the owner archives it instead. Migration 0027 opens the ledger
// only inside a transaction that set grmn.catalog_purge, and only for manual movements and unreserved balances.

export type PurgeSubject = "product" | "SKU";

const MANUAL_REASONS = ["opening", "receive", "adjust"];
const refuse = (message: string): never => { throw new AuthFailure("CONFLICT", 409, message); };

/** Why these variants (or the product) cannot be erased: they were ordered or were in a checkout; null = erasable. */
export async function purgeBlocker(client: PoolClient, variantIds: string[], subject: PurgeSubject, productId?: string): Promise<string | null> {
  const name = subject === "product" ? "This product" : "This SKU";
  const ordered = await client.query("SELECT 1 FROM order_items WHERE variant_id=ANY($1::uuid[]) OR product_id=$2::uuid LIMIT 1", [variantIds, productId ?? null]);
  if (ordered.rowCount) return `${name} has orders, so it cannot be deleted; archive it instead`;
  const checkout = await client.query(
    "SELECT 1 FROM reservation_lines WHERE variant_id=ANY($1::uuid[]) UNION ALL SELECT 1 FROM stock_movements WHERE variant_id=ANY($1::uuid[]) AND reason<>ALL($2::text[]) LIMIT 1",
    [variantIds, MANUAL_REASONS]);
  if (checkout.rowCount) return `${name} was in a checkout, so it cannot be deleted; archive it instead`;
  return null;
}

/** Refuses (409 CONFLICT) when any of these variants, or the product, was ordered or was in a checkout. */
export async function assertPurgeable(client: PoolClient, variantIds: string[], subject: PurgeSubject, productId?: string): Promise<void> {
  const blocker = await purgeBlocker(client, variantIds, subject, productId);
  if (blocker) refuse(blocker);
}

/**
 * Owner 2026-12-09: deleting a product that was ordered or in a checkout. Orders, reservations and the stock ledger
 * are immutable, so the product and variant rows stay for them (orders keep their own name/SKU/price copy), but:
 * unreserved stock at every location leaves through an audited `adjust` movement, the SKUs get a
 * `~deleted-<id>` suffix and the product a fresh code so a new product can use both, and the product is archived and
 * marked deleted (0042), which hides it from the admin as archiving already hides it from the shop. The caller has
 * locked the product row and removed its catalog data (photos, prices, translations, links).
 */
export async function retireProduct(client: PoolClient, principal: Principal, productId: string, variantIds: string[]): Promise<void> {
  if (variantIds.length) {
    // Unreserved stock at every location leaves through one audited `adjust` movement per balance (the ledger trigger
    // applies it); what is still reserved stays until its checkout finishes.
    await client.query(
      `INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference,actor_user_id,occurred_at)
       SELECT gen_random_uuid(),ib.variant_id,ib.location_id,ib.reserved-ib.on_hand,0,'adjust','product-deleted:'||ib.variant_id||':'||ib.location_id||':v'||ib.version,$2,$3,clock_timestamp()
       FROM inventory_balances ib WHERE ib.variant_id=ANY($1::uuid[]) AND ib.on_hand>ib.reserved`,
      [variantIds, `product deleted (${productId})`, principal.userId]);
    await client.query(
      "UPDATE product_variants SET sku=sku||'~deleted-'||left(id::text,8),status='archived',version=version+1,updated_at=clock_timestamp() WHERE product_id=$1 AND sku NOT LIKE '%~deleted-%'",
      [productId]);
  }
  await client.query(
    "UPDATE products SET status='archived',deleted_at=clock_timestamp(),product_code=nextval('product_code_seq')::text,version=version+1,updated_at=clock_timestamp() WHERE id=$1",
    [productId]);
}

/** Deletes the variants' manual stock movements and balances through the 0027 door; audits what was purged. */
export async function purgeVariantStock(client: PoolClient, principal: Principal, target: { type: string; id: string }, variantIds: string[]): Promise<{ movements: number; units: number }> {
  if (!variantIds.length) return { movements: 0, units: 0 };
  await client.query("SELECT set_config('grmn.catalog_purge','1',true)");
  const deleted = (await client.query<{ delta: number }>("DELETE FROM stock_movements WHERE variant_id=ANY($1::uuid[]) RETURNING delta_on_hand AS delta", [variantIds])).rows;
  await client.query("DELETE FROM inventory_balances WHERE variant_id=ANY($1::uuid[])", [variantIds]);
  await client.query("SELECT set_config('grmn.catalog_purge','',true)");
  const result = { movements: deleted.length, units: deleted.reduce((sum, row) => sum + Number(row.delta), 0) };
  if (result.movements > 0) {
    await client.query(
      "INSERT INTO audit_events(id,actor_user_id,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,$2,'catalog.stock_purged',$3,$4,$5,$6)",
      [randomUUID(), principal.userId, target.type, target.id, randomUUID(), JSON.stringify({ variants: variantIds.length, ...result })]);
  }
  return result;
}

/** Removes the shopper and promotion rows that point at these variants (cart lines, promotion and price-adjustment links). */
export async function deleteVariantReferences(client: PoolClient, variantIds: string[]): Promise<void> {
  if (!variantIds.length) return;
  for (const table of ["cart_items", "promotion_variants", "price_adjustment_variants"])
    await client.query(`DELETE FROM ${table} WHERE variant_id=ANY($1::uuid[])`, [variantIds]);
}
