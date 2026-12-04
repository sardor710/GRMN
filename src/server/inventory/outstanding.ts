// 0037 (plan 2026-12-04 F4/F5): units sold before stock existed — pre-order and request order lines that no staff
// allocation has served yet. Shown availability subtracts them ("incoming stock serves pre-orders first"), and the
// pre-order limit counts the pre-order ones. A line is served once an inventory_allocations row exists for it
// (order_items is snapshot-guarded, so no column on it changes after sealing). Cancelled, closed and refunded orders
// owe nothing.
export type UnstockedSupply = "preorder" | "request";

/** SQL expression (int) of outstanding units for the variant id expression `variant` (e.g. "v.id"). */
export function outstandingSQL(variant: string, supplies: readonly UnstockedSupply[] = ["preorder", "request"]): string {
  const kinds = supplies.map(kind => `'${kind}'`).join(",");
  return `(SELECT COALESCE(sum(oi.quantity),0)::int FROM order_items oi JOIN orders o ON o.id=oi.order_id
 WHERE oi.variant_id=${variant} AND oi.supply IN (${kinds}) AND o.order_status NOT IN ('cancelled','closed') AND o.payment_status<>'refunded'
 AND NOT EXISTS(SELECT 1 FROM inventory_allocations ia WHERE ia.order_item_id=oi.id))`;
}

/**
 * LATERAL subquery `balance` for variant `v` (the alias must be `v`): `known` (balance rows at live locations),
 * `free` (on hand − reserved − outstanding pre-order/request units, never below 0) and `preorder_used`.
 * Shared by the catalog, cart and quote so they all see the same sellable stock.
 */
export const BALANCE_LATERAL = `CROSS JOIN LATERAL (SELECT stock.known,GREATEST(stock.raw_free-owed.units,0)::int AS free,owed.preorder_units AS preorder_used
 FROM (SELECT count(*)::int AS known,COALESCE(sum(ib.on_hand-ib.reserved),0)::int AS raw_free FROM inventory_balances ib JOIN stock_locations sl ON sl.id=ib.location_id AND sl.archived_at IS NULL WHERE ib.variant_id=v.id) stock
 CROSS JOIN LATERAL (SELECT ${outstandingSQL("v.id")} AS units,${outstandingSQL("v.id", ["preorder"])} AS preorder_units) owed) balance`;

/** Sellable state of one variant (plan F4/F5). Request-only wins; stock next; then pre-order. */
export type SellState = "available" | "preorder" | "preorder_full" | "request" | "out_of_stock" | "unavailable";
/** `zeroPrice`: the active price is 0 — never for sale unless request-only (request models carry a hidden 0 price). */
export interface SellFacts { requestOnly: boolean; preorderEnabled: boolean; preorderLimit: number | null; preorderUsed: number; known: number; free: number; zeroPrice?: boolean }
export function sellState(facts: SellFacts): SellState {
  if (facts.requestOnly) return "request";
  if (facts.zeroPrice) return "unavailable";
  if (facts.free > 0) return "available";
  if (facts.preorderEnabled) return preorderRemaining(facts) > 0 ? "preorder" : "preorder_full";
  return facts.known === 0 ? "unavailable" : "out_of_stock";
}
/** Pre-order units still open (Infinity without a limit; never negative when the limit was lowered). */
export function preorderRemaining(facts: Pick<SellFacts, "preorderLimit" | "preorderUsed">): number {
  return facts.preorderLimit === null ? Number.POSITIVE_INFINITY : Math.max(facts.preorderLimit - facts.preorderUsed, 0);
}
/** The same rule in SQL over `v`, its active price `pr` and `balance` (BALANCE_LATERAL). */
export const SELL_STATE_SQL = `(CASE WHEN v.request_only THEN 'request' WHEN pr.amount_minor=0 THEN 'unavailable' WHEN balance.free>0 THEN 'available'
 WHEN v.preorder_enabled AND (v.preorder_limit IS NULL OR balance.preorder_used<v.preorder_limit) THEN 'preorder'
 WHEN v.preorder_enabled THEN 'preorder_full' WHEN balance.known=0 THEN 'unavailable' ELSE 'out_of_stock' END)`;
