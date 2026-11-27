import "server-only";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";

// Owner 2026-11-27 (plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md, M4): customer groups. An automatic
// group's members are worked out live from orders, so a group is never out of date: counted orders are real payments
// (payment_mode 'live'; 'demo' and the public demo purchase 'sandbox' never count), paid or partly refunded, and not cancelled. Every rule that is set must be met (AND).
// Manual members (customer_group_members) belong to any group, automatic or manual, until they are removed.

type Queryable = Pick<Pool | PoolClient, "query">;
const UUID = z.uuid();
export const groupRulesSchema = z.strictObject({
  minSpentMinor: z.string().regex(/^(0|[1-9][0-9]{0,17})$/, "Total spent must be a whole number of tiyn").optional(),
  minItems: z.number().int().min(1).max(100000).optional(),
  productIds: z.array(UUID).max(500).optional(),
  variantIds: z.array(UUID).max(2000).optional(),
  periodDays: z.number().int().min(1).max(3650).optional(),
});
export type GroupRules = z.infer<typeof groupRulesSchema>;
export function parseGroupRules(raw: unknown): GroupRules {
  const parsed = groupRulesSchema.safeParse(raw ?? {});
  if (!parsed.success) throw Object.assign(new Error(parsed.error.issues[0]?.message ?? "Invalid group rules"), { issues: parsed.error.issues });
  return parsed.data;
}

/** Counted orders for automatic groups (owner 2026-11-27, Q1): real payments only — 'live'; 'demo' and 'sandbox' (the public demo purchase, D03a) never count. */
export const COUNTED_ORDER = "o.payment_mode='live' AND o.payment_status IN ('paid','partially_refunded') AND o.order_status<>'cancelled'";

// Users matching an automatic group's rules ($1 = rules jsonb). A group without any rule matches nobody (an empty
// automatic group would otherwise contain every customer).
const RULE_MEMBERS_SQL = `SELECT o.user_id FROM orders o JOIN order_items i ON i.order_id=o.id,
   LATERAL (SELECT $1::jsonb AS r) x
 WHERE o.user_id IS NOT NULL AND ${COUNTED_ORDER}
   AND (x.r ? 'minSpentMinor' OR x.r ? 'minItems' OR x.r ? 'productIds' OR x.r ? 'variantIds')
   AND (NOT x.r ? 'periodDays' OR o.placed_at >= clock_timestamp() - make_interval(days => (x.r->>'periodDays')::int))
 GROUP BY o.user_id, x.r
 HAVING (NOT x.r ? 'minSpentMinor' OR sum(i.total_minor) >= (x.r->>'minSpentMinor')::numeric)
   AND (NOT x.r ? 'minItems' OR sum(i.quantity) >= (x.r->>'minItems')::int)
   AND ((NOT x.r ? 'productIds' AND NOT x.r ? 'variantIds') OR bool_or(
     i.product_id::text IN (SELECT jsonb_array_elements_text(COALESCE(x.r->'productIds','[]'::jsonb)))
     OR i.variant_id::text IN (SELECT jsonb_array_elements_text(COALESCE(x.r->'variantIds','[]'::jsonb)))))`;

export interface GroupMember { userId: string; name: string; phone: string | null; source: "rule" | "manual" }

/** Members of one group: rule members (automatic groups only) and manual members; manual wins when both apply. */
export async function listGroupMembers(db: Queryable, groupId: string): Promise<GroupMember[]> {
  const group = (await db.query<{ kind: string; rules: GroupRules }>("SELECT kind,rules FROM customer_groups WHERE id=$1", [groupId])).rows[0];
  if (!group) return [];
  const ruleIds = group.kind === "auto" ? (await db.query<{ user_id: string }>(RULE_MEMBERS_SQL, [JSON.stringify(group.rules ?? {})])).rows.map(r => r.user_id) : [];
  const rows = (await db.query<{ id: string; name: string; phone: string | null; manual: boolean }>(
    `SELECT u.id,u.name,u.phone_number AS phone,EXISTS(SELECT 1 FROM customer_group_members m WHERE m.group_id=$1 AND m.user_id=u.id) AS manual
     FROM users u WHERE u.id IN (SELECT user_id FROM customer_group_members WHERE group_id=$1) OR u.id=ANY($2::uuid[]) ORDER BY u.name,u.id`,
    [groupId, ruleIds])).rows;
  return rows.map(r => ({ userId: r.id, name: r.name, phone: r.phone, source: r.manual ? "manual" : "rule" }));
}

/** True when the user is in the group (manual member, or matches an automatic group's rules). */
export async function isInGroup(db: Queryable, groupId: string, userId: string): Promise<boolean> {
  if ((await db.query("SELECT 1 FROM customer_group_members WHERE group_id=$1 AND user_id=$2", [groupId, userId])).rowCount) return true;
  const group = (await db.query<{ kind: string; rules: GroupRules; archived: boolean }>("SELECT kind,rules,archived FROM customer_groups WHERE id=$1", [groupId])).rows[0];
  if (!group || group.kind !== "auto") return false;
  return Boolean((await db.query(`SELECT 1 FROM (${RULE_MEMBERS_SQL}) m WHERE m.user_id=$2`, [JSON.stringify(group.rules ?? {}), userId])).rowCount);
}

/** A restricted promo code's audience: the customers linked directly, plus the members of its linked (not archived) groups. */
export async function isPromotionCustomer(db: Queryable, promotionId: string, userId: string): Promise<boolean> {
  if ((await db.query("SELECT 1 FROM promotion_customers WHERE promotion_id=$1 AND user_id=$2", [promotionId, userId])).rowCount) return true;
  const groups = (await db.query<{ group_id: string }>(
    "SELECT x.group_id FROM promotion_customer_groups x JOIN customer_groups g ON g.id=x.group_id WHERE x.promotion_id=$1 AND NOT g.archived ORDER BY x.group_id", [promotionId])).rows;
  for (const { group_id } of groups) if (await isInGroup(db, group_id, userId)) return true;
  return false;
}

/** Number of members per group, for the list screen. */
export async function countGroupMembers(db: Queryable, groupId: string): Promise<number> {
  return (await listGroupMembers(db, groupId)).length;
}
