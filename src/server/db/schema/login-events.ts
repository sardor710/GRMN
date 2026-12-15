import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./identity.ts";

// Owner 2026-12-15 (plan docs/plans/2026-12-15-staff-login-logs-client-activity-xl.md): one row per sign-in.
// - Staff: every success and every failed attempt (wrong password, wrong MFA code).
// - Clients: successful sign-ins only.
// - account_kind 'unknown' is a failed attempt on an email that has no account.
// The IP address lives here and nowhere in the traffic tables. Pruned after 13 months by the worker.
export const loginEvents = pgTable("login_events", {
  id: uuid("id").primaryKey().$defaultFn(randomUUID),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
  email: text("email"),
  accountKind: text("account_kind", { enum: ["staff", "client", "unknown"] }).notNull(),
  outcome: text("outcome", { enum: ["success", "failure"] }).notNull(),
  failureReason: text("failure_reason"),
  ip: text("ip"),
  userAgent: text("user_agent"),
}, t => [
  index("login_events_occurred_idx").on(t.occurredAt),
  index("login_events_user_occurred_idx").on(t.userId, t.occurredAt),
  check("login_events_valid", sql`${t.accountKind} IN ('staff','client','unknown') AND ${t.outcome} IN ('success','failure')
    AND (${t.email} IS NULL OR char_length(${t.email}) <= 254) AND (${t.failureReason} IS NULL OR char_length(${t.failureReason}) <= 80)
    AND (${t.ip} IS NULL OR char_length(${t.ip}) <= 45) AND (${t.userAgent} IS NULL OR char_length(${t.userAgent}) <= 300)`),
]);
