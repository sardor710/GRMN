import "server-only";
import type { Pool } from "pg";
import type { Permission, Principal } from "../context.ts";

// Admin ▸ Discounts ▸ Report (owner 2026-11-27, plan T6.4): sales per campaign and promo code, from the discount
// adjustments every discounted order line carries. Cancelled orders are left out. By default all other orders count
// (demo purchases included, owner Q1); realOnly keeps real payments (payment_mode 'live'; 'sandbox' is the demo purchase). Codes are compared in upper case
// (promo-code adjustments store the code lowercase, campaign adjustments uppercase).

export interface DiscountReportRow { code: string; name: string; type: "campaign" | "code"; orders: number; items: number; revenueMinor: string; discountMinor: string }
type Authorize = (headers: Headers, permission: Permission) => Promise<Principal>;

export async function discountReport(pool: Pick<Pool, "query">, authorize: Authorize, headers: Headers, filter: { from?: string; to?: string; realOnly?: boolean }): Promise<{ rows: DiscountReportRow[] }> {
  await authorize(headers, "catalog:read");
  const day = (value: string | undefined) => { if (!value) return null; const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toISOString() : null; };
  const rows = (await pool.query<{ code: string; type: "campaign" | "code"; orders: number; items: string; revenue: string; discount: string; name: string | null }>(
    `WITH lines AS (
       SELECT upper(a.code) AS code,CASE WHEN a.source_snapshot->>'type'='campaign' THEN 'campaign' ELSE 'code' END AS type,
         a.order_id,a.amount_minor,i.quantity,i.total_minor
       FROM order_adjustments a JOIN orders o ON o.id=a.order_id JOIN order_items i ON i.id=a.order_item_id
       WHERE a.kind='discount' AND a.code IS NOT NULL AND o.order_status<>'cancelled'
         AND ($1::timestamptz IS NULL OR o.placed_at>=$1) AND ($2::timestamptz IS NULL OR o.placed_at<$2)
         AND (NOT $3::boolean OR o.payment_mode='live'))
     SELECT l.code,l.type,count(DISTINCT l.order_id)::int AS orders,sum(l.quantity)::text AS items,sum(l.total_minor)::text AS revenue,sum(l.amount_minor)::text AS discount,
       CASE WHEN l.type='campaign' THEN (SELECT r.name FROM price_adjustment_rules r WHERE upper(r.code)=l.code LIMIT 1)
            ELSE (SELECT p.name FROM promotions p WHERE upper(p.code)=l.code LIMIT 1) END AS name
     FROM lines l GROUP BY l.code,l.type ORDER BY sum(l.quantity) DESC,l.code`,
    [day(filter.from), day(filter.to), filter.realOnly === true])).rows;
  return { rows: rows.map(r => ({ code: r.code, name: r.name ?? r.code, type: r.type, orders: r.orders, items: Number(r.items), revenueMinor: r.revenue, discountMinor: r.discount })) };
}
