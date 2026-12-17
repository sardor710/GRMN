import "server-only";
import type { Pool } from "pg";
import { z } from "zod";
import type { Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";
import { WINDOW, parseRange, type Range } from "./reports.ts";

// Owner 2026-12-15: Admin ▸ Clients ▸ Activity. For a range of whole local days: how many times each client signed in
// and which pages they opened while signed in. Everything done without a signed-in client (including views made
// before a visitor signed in) is one row, USER. Needs customers:read.

export const MAX_PAGE_ROWS = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalid = (): never => { throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown fields"); };
const pagesSchema = z.strictObject({ from: z.string(), to: z.string(), client: z.string().refine(v => v === "user" || UUID.test(v)) });

export interface ClientActivityRowDTO { userId: string; name: string; email: string; logins: number; pageViews: number; productViews: number; lastSeenAt: string | null }
export interface AnonymousRowDTO { visits: number; visitors: number; pageViews: number; productViews: number }
export interface ClientActivitySummaryDTO { range: Range; clients: ClientActivityRowDTO[]; anonymous: AnonymousRowDTO }
export interface PageVisitDTO { at: string; path: string; productName: string | null }
export interface ClientPagesDTO { client: string; pages: PageVisitDTO[]; truncated: boolean }

export function createClientActivityReports({ pool, authorize }: { pool: Pick<Pool, "query">; authorize: (headers: Headers) => Promise<Principal> }) {
  return {
    async summary(headers: Headers, input: unknown): Promise<ClientActivitySummaryDTO> {
      await authorize(headers);
      const range = parseRange(input), args = [range.from, range.to];
      const clients = (await pool.query<{ id: string; name: string; email: string; logins: number; page_views: number; product_views: number; last_seen: Date | null }>(
        `WITH v AS (
           SELECT user_id, count(*)::int AS page_views, count(product_id)::int AS product_views, max(occurred_at) AS last_seen
             FROM traffic_views WHERE user_id IS NOT NULL AND ${WINDOW("occurred_at")} GROUP BY user_id),
         l AS (
           SELECT user_id, count(*)::int AS logins, max(occurred_at) AS last_seen
             FROM login_events WHERE account_kind = 'client' AND outcome = 'success' AND user_id IS NOT NULL AND ${WINDOW("occurred_at")} GROUP BY user_id)
         SELECT u.id, u.name, u.email, COALESCE(l.logins, 0) AS logins, COALESCE(v.page_views, 0) AS page_views, COALESCE(v.product_views, 0) AS product_views,
                GREATEST(v.last_seen, l.last_seen) AS last_seen
           FROM users u
           JOIN (SELECT user_id FROM v UNION SELECT user_id FROM l) k ON k.user_id = u.id
           LEFT JOIN v ON v.user_id = u.id LEFT JOIN l ON l.user_id = u.id
          ORDER BY page_views DESC, logins DESC, u.name, u.id`, args)).rows;
      const anon = (await pool.query<{ visits: number; visitors: number; page_views: number; product_views: number }>(
        `SELECT count(DISTINCT v.session_id)::int AS visits, count(DISTINCT s.visitor_id)::int AS visitors, count(*)::int AS page_views, count(v.product_id)::int AS product_views
           FROM traffic_views v JOIN traffic_sessions s ON s.id = v.session_id WHERE v.user_id IS NULL AND ${WINDOW("v.occurred_at")}`, args)).rows[0];
      return {
        range,
        clients: clients.map(c => ({ userId: c.id, name: c.name, email: c.email, logins: c.logins, pageViews: c.page_views, productViews: c.product_views, lastSeenAt: c.last_seen?.toISOString() ?? null })),
        anonymous: { visits: anon.visits, visitors: anon.visitors, pageViews: anon.page_views, productViews: anon.product_views },
      };
    },

    /** The pages one client opened (client = their id), or everything opened without a signed-in client (client = "user"). */
    async pages(headers: Headers, input: unknown): Promise<ClientPagesDTO> {
      await authorize(headers);
      const parsed = pagesSchema.safeParse(input);
      if (!parsed.success) return invalid();
      const { from, to } = parseRange({ from: parsed.data.from, to: parsed.data.to }), client = parsed.data.client;
      const rows = (await pool.query<{ occurred_at: Date; path: string; name: string | null }>(
        `SELECT v.occurred_at, v.path, p.name FROM traffic_views v LEFT JOIN products p ON p.id = v.product_id
          WHERE ${WINDOW("v.occurred_at")} AND (CASE WHEN $3::text = 'user' THEN v.user_id IS NULL ELSE v.user_id = $3::uuid END)
          ORDER BY v.occurred_at DESC, v.id LIMIT ${MAX_PAGE_ROWS + 1}`, [from, to, client])).rows;
      return { client, truncated: rows.length > MAX_PAGE_ROWS, pages: rows.slice(0, MAX_PAGE_ROWS).map(r => ({ at: r.occurred_at.toISOString(), path: r.path, productName: r.name })) };
    },
  };
}
export type ClientActivityReports = ReturnType<typeof createClientActivityReports>;
