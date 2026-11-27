import "server-only";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { Permission, Principal } from "../context.ts";
import { AuthFailure } from "../auth/config.ts";
import { groupRulesSchema, listGroupMembers, type GroupMember, type GroupRules } from "./groups.ts";

// Admin ▸ Clients ▸ Groups (owner 2026-11-27, plan M4). Groups are customer data: customers:read to view, customers:write
// to change. A group is archived, never deleted (promo codes and history may point at it); a group linked to an active,
// unarchived promo code cannot be archived until the code is changed.

export interface CustomerGroupDTO { id: string; name: string; kind: "manual" | "auto"; rules: GroupRules; memberCount: number; version: number; createdAt: string }
export interface CustomerSearchDTO { userId: string; name: string; phone: string | null }
interface Options { pool: Pool; authorize: (headers: Headers, permission: Permission) => Promise<Principal> }

const fail = (code: string, status: number, message: string): never => { throw new AuthFailure(code, status, message); };
const input = z.strictObject({
  id: z.uuid().optional(), version: z.number().int().positive().optional(),
  name: z.string().trim().min(1, "Give the group a name").max(120), kind: z.enum(["manual", "auto"]),
  rules: groupRulesSchema.default({}),
  memberCount: z.number().optional(), createdAt: z.string().optional(),
});

export function createCustomerGroupsAdmin({ pool, authorize }: Options) {
  async function tx<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try { await client.query("BEGIN"); const result = await run(client); await client.query("COMMIT"); return result; }
    catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
    finally { client.release(); }
  }
  const audit = (client: PoolClient, principal: Principal, action: string, id: string, fields: Record<string, unknown>) =>
    client.query("INSERT INTO audit_events(id,actor_user_id,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,$2,$3,'customer_group',$4,$5,$6)", [randomUUID(), principal.userId, action, id, randomUUID(), JSON.stringify(fields)]);
  async function dto(db: Pick<Pool | PoolClient, "query">, row: Record<string, unknown>): Promise<CustomerGroupDTO> {
    return { id: String(row.id), name: String(row.name), kind: row.kind === "auto" ? "auto" : "manual", rules: (row.rules ?? {}) as GroupRules,
      memberCount: (await listGroupMembers(db, String(row.id))).length, version: Number(row.version), createdAt: (row.created_at as Date).toISOString() };
  }
  const uuid = (id: string) => z.uuid().safeParse(id).success ? id : fail("INVALID_INPUT", 400, "Invalid group id");

  return {
    async list(headers: Headers): Promise<CustomerGroupDTO[]> {
      await authorize(headers, "customers:read");
      const rows = (await pool.query("SELECT * FROM customer_groups WHERE NOT archived ORDER BY lower(name),id")).rows;
      return Promise.all(rows.map(row => dto(pool, row)));
    },
    async get(headers: Headers, id: string): Promise<{ group: CustomerGroupDTO; members: GroupMember[] }> {
      await authorize(headers, "customers:read");
      const row = (await pool.query("SELECT * FROM customer_groups WHERE id=$1", [uuid(id)])).rows[0] ?? fail("NOT_FOUND", 404, "Group was not found");
      return { group: await dto(pool, row), members: await listGroupMembers(pool, id) };
    },
    /** Customers (accounts without a staff role) by name or phone, at most 20. */
    async search(headers: Headers, text: string): Promise<CustomerSearchDTO[]> {
      await authorize(headers, "customers:read");
      const term = text.trim().slice(0, 80);
      if (term.length < 2) return [];
      const digits = term.replace(/\D/g, "");
      const rows = (await pool.query<{ id: string; name: string; phone: string | null }>(
        `SELECT u.id,u.name,u.phone_number AS phone FROM users u
         WHERE NOT EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id)
           AND (u.name ILIKE '%'||$1||'%' OR ($2<>'' AND regexp_replace(COALESCE(u.phone_number,''),'\\D','','g') LIKE '%'||$2||'%'))
         ORDER BY u.name,u.id LIMIT 20`, [term.replace(/[%_\\]/g, m => "\\" + m), digits.length >= 3 ? digits : ""])).rows;
      return rows.map(r => ({ userId: r.id, name: r.name, phone: r.phone }));
    },
    async save(headers: Headers, raw: unknown): Promise<CustomerGroupDTO> {
      const principal = await authorize(headers, "customers:write");
      const parsed = input.safeParse(raw);
      if (!parsed.success) return fail("INVALID_INPUT", 400, parsed.error.issues.map(i => `${i.path.join(".") || "input"}: ${i.message}`).slice(0, 3).join("; "));
      const d = parsed.data;
      const rules = d.kind === "auto" ? d.rules : {};
      if (d.kind === "auto" && !rules.minSpentMinor && !rules.minItems && !rules.productIds?.length && !rules.variantIds?.length)
        return fail("INVALID_INPUT", 400, "An automatic group needs at least one rule: total spent, items bought or products bought");
      return tx(async client => {
        const old = d.id ? (await client.query("SELECT * FROM customer_groups WHERE id=$1 FOR UPDATE", [d.id])).rows[0] : undefined;
        if (d.id && !old) return fail("NOT_FOUND", 404, "Group was not found");
        if (old && d.version !== Number(old.version)) return fail("VERSION_CONFLICT", 409, "This group changed; reload before saving");
        const id = old?.id ?? randomUUID();
        if (old) await client.query("UPDATE customer_groups SET name=$2,kind=$3,rules=$4,version=version+1 WHERE id=$1", [id, d.name, d.kind, JSON.stringify(rules)]);
        else await client.query("INSERT INTO customer_groups(id,name,kind,rules) VALUES($1,$2,$3,$4)", [id, d.name, d.kind, JSON.stringify(rules)]);
        await audit(client, principal, old ? "customer_group.updated" : "customer_group.created", id, { name: d.name, kind: d.kind });
        return dto(client, (await client.query("SELECT * FROM customer_groups WHERE id=$1", [id])).rows[0]);
      });
    },
    /** Adds or removes manual members. Removing a rule member is a no-op: they leave when they stop matching. */
    async members(headers: Headers, id: string, action: "add" | "remove", userIds: unknown): Promise<{ members: GroupMember[] }> {
      const principal = await authorize(headers, "customers:write");
      const ids = z.array(z.uuid()).min(1).max(200).safeParse(userIds);
      if (!ids.success) return fail("INVALID_INPUT", 400, "Choose at least one customer");
      return tx(async client => {
        const group = (await client.query("SELECT id,archived FROM customer_groups WHERE id=$1 FOR UPDATE", [uuid(id)])).rows[0] ?? fail("NOT_FOUND", 404, "Group was not found");
        if (group.archived) fail("CONFLICT", 409, "This group is archived");
        if (action === "add") {
          const found = (await client.query<{ id: string }>("SELECT id FROM users WHERE id=ANY($1::uuid[])", [ids.data])).rows.map(r => r.id);
          if (found.length !== new Set(ids.data).size) fail("INVALID_INPUT", 400, "Unknown customer");
          for (const userId of found) await client.query("INSERT INTO customer_group_members(group_id,user_id,added_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [id, userId, principal.userId]);
        } else await client.query("DELETE FROM customer_group_members WHERE group_id=$1 AND user_id=ANY($2::uuid[])", [id, ids.data]);
        await audit(client, principal, action === "add" ? "customer_group.members_added" : "customer_group.members_removed", id, { count: ids.data.length });
        return { members: await listGroupMembers(client, id) };
      });
    },
    async archive(headers: Headers, id: string): Promise<{ archived: true }> {
      const principal = await authorize(headers, "customers:write");
      return tx(async client => {
        const group = (await client.query("SELECT id,name FROM customer_groups WHERE id=$1 FOR UPDATE", [uuid(id)])).rows[0] ?? fail("NOT_FOUND", 404, "Group was not found");
        const codes = (await client.query<{ code: string }>(
          "SELECT p.code FROM promotion_customer_groups x JOIN promotions p ON p.id=x.promotion_id WHERE x.group_id=$1 AND p.status='active' ORDER BY p.code", [id])).rows.map(r => r.code.toUpperCase());
        if (codes.length) fail("IN_USE", 409, `This group is used by active promo codes: ${codes.join(", ")}. Change those codes first.`);
        await client.query("UPDATE customer_groups SET archived=true,version=version+1 WHERE id=$1", [id]);
        await audit(client, principal, "customer_group.archived", id, { name: group.name });
        return { archived: true as const };
      });
    },
  };
}
