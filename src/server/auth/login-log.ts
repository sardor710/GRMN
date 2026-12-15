import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

// Owner 2026-12-15 (plan docs/plans/2026-12-15-staff-login-logs-client-activity-xl.md): the sign-in log.
// Written from Better Auth hooks (factory.ts): a session created = success; a failed password or MFA step = failure.
// Logging must never block a sign-in: a failed write goes to the server log and the sign-in carries on.

export interface LoginEventInput {
  userId: string | null;
  email: string | null;
  outcome: "success" | "failure";
  failureReason: string | null;
  ip: string | null;
  userAgent: string | null;
}

const cut = (value: string | null, max: number) => (value === null ? null : value.slice(0, max) || null);
// People paste passwords into the email box: anything that is not shaped like an email is not stored.
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const emailOf = (value: string | null) => (value !== null && EMAIL_SHAPE.test(value.trim()) ? cut(value.trim(), 254) : null);

/**
 * Records one sign-in event. account_kind is derived here: `staff` when the account has a role, `client` when it
 * exists without one, `unknown` when no account matches (a failed attempt on an unregistered email). When only the
 * email is known (failed password), the account is found by that email; when only the user is known (success), the
 * email is read from the account. Failed attempts on a client's account are not recorded.
 */
export async function recordLoginEvent(pool: Pick<Pool, "query">, input: LoginEventInput): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO login_events(id, user_id, email, account_kind, outcome, failure_reason, ip, user_agent)
       SELECT $1, u.id, COALESCE($3::text, u.email),
              CASE WHEN u.id IS NULL THEN 'unknown'
                   WHEN EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id = u.id) THEN 'staff' ELSE 'client' END,
              $4, $5, $6, $7
         FROM (SELECT 1) one
         LEFT JOIN users u ON u.id = COALESCE($2::uuid, (SELECT id FROM users WHERE email = lower(btrim($3::text))))
        -- A failed attempt is kept for staff and unregistered emails only; a client's failed password is not stored.
        WHERE u.id IS NULL OR $4 = 'success' OR EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id = u.id)`,
      [randomUUID(), input.userId, emailOf(input.email), input.outcome, cut(input.failureReason, 80), cut(input.ip, 45), cut(input.userAgent, 300)]);
  } catch (error) {
    console.error("login-log: could not record a sign-in event", error);
  }
}

/** Worker: deletes sign-in events older than the retention period (13 months, like traffic). */
export async function pruneLoginEvents(pool: Pick<Pool, "query">, { olderThanMonths = 13 }: { olderThanMonths?: number } = {}): Promise<{ deleted: number }> {
  const result = await pool.query("DELETE FROM login_events WHERE occurred_at < now() - ($1::int * interval '1 month')", [olderThanMonths]);
  return { deleted: result.rowCount ?? 0 };
}
