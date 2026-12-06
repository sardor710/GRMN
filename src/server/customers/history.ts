import "server-only";
import type { Pool } from "pg";
import { AuthFailure } from "../auth/config.ts";
import type { Permission } from "../context.ts";
import type { Money } from "../../contracts/commerce.ts";

// Owner 2026-12-06 (plan docs/plans/2026-12-06-preorder-eta-clients-categories-xl.md, M5): one client's details,
// every order and every purchased model with its serial numbers, so staff can trace a serial back to a customer.
// Read-only; needs customers:read and orders:read.

export interface ClientHistoryDTO {
  client: { id: string; name: string; phone: string | null; email: string | null; birthDate: string | null; gender: string | null; createdAt: string };
  orders: { id: string; number: string; placedAt: string; status: string; paymentStatus: string; fulfillmentStatus: string; total: Money; itemCount: number }[];
  models: { orderId: string; orderNumber: string; orderedAt: string; productName: string; sku: string | null; variantName: string | null; quantity: number; serials: string[]; supply: string }[];
  /** 0040 (owner 2026-12-06): devices the client added to My devices by hand ("Added by you"; read-only for staff). */
  manualDevices: { id: string; name: string; serial: string; purchasedOn: string | null; addedAt: string }[];
}

type Authorize = (headers: Headers, permission: Permission) => Promise<unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money = (amountMinor: string): Money => ({ amountMinor, currency: "KZT" });

/** Orders that belong to the profile: linked to the profile itself or to its user account. */
const OWNED = "(o.profile_id=$1 OR (p.user_id IS NOT NULL AND o.user_id=p.user_id))";

export async function readClientHistory(pool: Pick<Pool, "query">, profileId: string): Promise<ClientHistoryDTO> {
  if (!UUID.test(profileId)) throw new AuthFailure("INVALID_INPUT", 400, "Invalid client");
  const profile = (await pool.query<{ id: string; name: string | null; phone: string | null; email: string | null; birth_date: string | null; gender: string | null; created_at: Date }>(
    "SELECT id,name,entered_phone AS phone,email,to_char(birth_date,'YYYY-MM-DD') AS birth_date,gender,created_at FROM customer_profiles WHERE id=$1", [profileId])).rows[0];
  if (!profile) throw new AuthFailure("NOT_FOUND", 404, "Not found");
  const orders = (await pool.query<{ id: string; order_number: string; shown_at: Date; order_status: string; payment_status: string; fulfillment_status: string; total_minor: string; items: number }>(
    `SELECT o.id,o.order_number,COALESCE(o.placed_at,o.created_at) AS shown_at,o.order_status,o.payment_status,o.fulfillment_status,o.total_minor::text AS total_minor,
       COALESCE((SELECT sum(i.quantity) FROM order_items i WHERE i.order_id=o.id),0)::int AS items
     FROM orders o JOIN customer_profiles p ON p.id=$1 WHERE ${OWNED}
     ORDER BY COALESCE(o.placed_at,o.created_at) DESC,o.id LIMIT 500`, [profileId])).rows;
  // Serials of packed units; cancelled packs and units returned to stock (received/inspected/closed) are left out.
  const models = (await pool.query<{ order_id: string; order_number: string; shown_at: Date; name: string; sku: string | null; options: Record<string, unknown> | null; quantity: number; supply: string; serials: string[] }>(
    `SELECT o.id AS order_id,o.order_number,COALESCE(o.placed_at,o.created_at) AS shown_at,oi.name,oi.sku,oi.options,oi.quantity,oi.supply,
       COALESCE((SELECT json_agg(u.serial ORDER BY u.shipment_item_id,u.unit_index) FROM order_unit_serials u
         JOIN shipment_items si ON si.id=u.shipment_item_id JOIN shipments s ON s.id=si.shipment_id AND s.status<>'cancelled'
         LEFT JOIN return_items ri ON ri.id=u.return_item_id LEFT JOIN returns r ON r.id=ri.return_id
         WHERE u.order_item_id=oi.id AND COALESCE(r.status,'') NOT IN ('received','inspected','closed')),'[]') AS serials
     FROM orders o JOIN customer_profiles p ON p.id=$1 JOIN order_items oi ON oi.order_id=o.id WHERE ${OWNED}
     ORDER BY COALESCE(o.placed_at,o.created_at) DESC,o.id,oi.id LIMIT 2000`, [profileId])).rows;
  const manual = (await pool.query<{ id: string; name: string; serial: string; purchased_on: string | null; created_at: Date }>(
    `SELECT d.id,d.name,d.serial,to_char(d.purchased_on,'YYYY-MM-DD') AS purchased_on,d.created_at FROM customer_devices d JOIN customer_profiles p ON p.id=$1 AND p.user_id IS NOT NULL AND d.user_id=p.user_id
     ORDER BY d.created_at DESC,d.id LIMIT 200`, [profileId])).rows;
  return {
    manualDevices: manual.map(row => ({ id: row.id, name: row.name, serial: row.serial, purchasedOn: row.purchased_on, addedAt: row.created_at.toISOString() })),
    client: { id: profile.id, name: profile.name ?? "", phone: profile.phone, email: profile.email, birthDate: profile.birth_date, gender: profile.gender, createdAt: profile.created_at.toISOString() },
    orders: orders.map(row => ({ id: row.id, number: row.order_number, placedAt: row.shown_at.toISOString(), status: row.order_status, paymentStatus: row.payment_status, fulfillmentStatus: row.fulfillment_status, total: money(row.total_minor), itemCount: row.items })),
    models: models.map(row => {
      const variant = row.options && typeof row.options.variant === "string" && row.options.variant !== "Base" ? row.options.variant : null;
      return { orderId: row.order_id, orderNumber: row.order_number, orderedAt: row.shown_at.toISOString(), productName: row.name, sku: row.sku, variantName: variant, quantity: row.quantity, serials: row.serials, supply: row.supply };
    }),
  };
}

export function createClientHistoryAdmin({ pool, authorize }: { pool: Pool; authorize: Authorize }) {
  return {
    async get(headers: Headers, profileId: string): Promise<ClientHistoryDTO> {
      await authorize(headers, "customers:read");
      await authorize(headers, "orders:read");
      return readClientHistory(pool, profileId);
    },
  };
}
