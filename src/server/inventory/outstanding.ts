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
