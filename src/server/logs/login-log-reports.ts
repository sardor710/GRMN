import "server-only";
import type { Pool } from "pg";
import { z } from "zod";
import type { Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";
import { WINDOW, parseRange } from "../traffic/reports.ts";

// Owner 2026-12-15: Admin ▸ Logs. Staff sign-ins (and failed attempts on unregistered emails) with IP addresses,
// for the super_admin role only. Client sign-ins are not listed here: they feed Client activity.

export const LOG_PAGE_SIZE = 50 as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const querySchema = z.strictObject({
  from: z.string(), to: z.string(),
  account: z.string().regex(UUID).optional(),
  outcome: z.enum(["success", "failure"]).optional(),
  page: z.string().regex(/^[1-9][0-9]{0,3}$/).optional(),
});

export interface LoginLogRowDTO {
  id: string; occurredAt: string; userId: string | null; name: string | null; email: string | null; roles: string[];
  outcome: "success" | "failure"; failureReason: string | null; ip: string | null; userAgent: string | null;
}
export interface LogAccountDTO { id: string; name: string; email: string }
export interface LoginLogPageDTO { rows: LoginLogRowDTO[]; total: number; page: number; pageSize: typeof LOG_PAGE_SIZE; /** Every staff account, for the account filter. */ accounts: LogAccountDTO[] }

export function createLoginLogReports({ pool, authorize }: { pool: Pick<Pool, "query">; authorize: (headers: Headers) => Promise<Principal> }) {
  return {
    async list(headers: Headers, input: unknown): Promise<LoginLogPageDTO> {
      await authorize(headers);
      const parsed = querySchema.safeParse(input);
      if (!parsed.success) throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown fields");
      const { from, to } = parseRange({ from: parsed.data.from, to: parsed.data.to });
      const page = Number(parsed.data.page ?? "1");
      const args = [from, to, parsed.data.account ?? null, parsed.data.outcome ?? null];
      const where = `e.account_kind IN ('staff','unknown') AND ${WINDOW("e.occurred_at")} AND ($3::uuid IS NULL OR e.user_id = $3::uuid) AND ($4::text IS NULL OR e.outcome = $4::text)`;
      const total = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM login_events e WHERE ${where}`, args)).rows[0].n;
      const rows = (await pool.query<{ id: string; occurred_at: Date; user_id: string | null; name: string | null; email: string | null; roles: string[]; outcome: "success" | "failure"; failure_reason: string | null; ip: string | null; user_agent: string | null }>(
        `SELECT e.id, e.occurred_at, e.user_id, u.name, COALESCE(e.email, u.email) AS email,
                ARRAY(SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = e.user_id ORDER BY r.code) AS roles,
                e.outcome, e.failure_reason, e.ip, e.user_agent
           FROM login_events e LEFT JOIN users u ON u.id = e.user_id
          WHERE ${where} ORDER BY e.occurred_at DESC, e.id LIMIT ${LOG_PAGE_SIZE} OFFSET $5`, [...args, (page - 1) * LOG_PAGE_SIZE])).rows;
      const accounts = (await pool.query<LogAccountDTO>("SELECT u.id, u.name, u.email FROM users u WHERE EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id) ORDER BY u.name, u.email")).rows;
      return {
        total, page, pageSize: LOG_PAGE_SIZE, accounts,
        rows: rows.map(r => ({ id: r.id, occurredAt: r.occurred_at.toISOString(), userId: r.user_id, name: r.name, email: r.email, roles: r.roles, outcome: r.outcome, failureReason: r.failure_reason, ip: r.ip, userAgent: r.user_agent })),
      };
    },
  };
}
export type LoginLogReports = ReturnType<typeof createLoginLogReports>;
