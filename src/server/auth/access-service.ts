import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { Permission, Principal } from "../context.ts";
import { AuthFailure } from "./config.ts";
import { allPermissions } from "./bootstrap.ts";

// Owner 2026-12-16 (Access Control): the main admin adds staff and edits roles. Guardrails live here, not in the UI:
// nobody grants a permission they do not hold; only a super_admin touches a super_admin; nobody changes their own
// role or status; system roles are locked; a role in use is not deleted; the last active super_admin stays.

export interface StaffUserDTO {
  id: string; name: string; email: string; status: "active" | "suspended" | "disabled";
  roleId: string; roleCode: string; roleName: string; createdAt: string; lastSignInAt: string | null;
}
export interface RoleDTO { id: string; code: string; name: string; description: string; isSystem: boolean; permissions: Permission[]; userCount: number }
export interface AccessService {
  /** `currentUserId` is the caller, so the screen can lock actions on their own row. */
  listUsers(headers: Headers): Promise<{ users: StaffUserDTO[]; currentUserId: string }>;
  /** `currentRoleIds` are the caller's own roles (a role you hold cannot be edited by you). */
  listRoles(headers: Headers): Promise<{ roles: RoleDTO[]; currentRoleIds: string[] }>;
  createUser(headers: Headers, raw: unknown): Promise<{ user: StaffUserDTO; password: string }>;
  updateUser(headers: Headers, id: string, raw: unknown): Promise<{ user: StaffUserDTO }>;
  resetPassword(headers: Headers, id: string): Promise<{ password: string }>;
  revokeSessions(headers: Headers, id: string): Promise<{ revoked: true }>;
  createRole(headers: Headers, raw: unknown): Promise<{ role: RoleDTO }>;
  updateRole(headers: Headers, id: string, raw: unknown): Promise<{ role: RoleDTO }>;
  deleteUser(headers: Headers, id: string): Promise<{ deleted: true }>;
  deleteRole(headers: Headers, id: string): Promise<{ deleted: true }>;
}
/** `write` marks a change: the real authorizer then also demands fresh MFA for staff:manage / roles:manage. */
export type AccessAuthorize = (headers: Headers, permission: Permission, write: boolean) => Promise<Principal>;

const permissionCode = z.enum(allPermissions);
const newUser = z.strictObject({ name: z.string().trim().min(1).max(200), email: z.string().trim().toLowerCase().pipe(z.email().max(254)), roleId: z.uuid() });
const userPatch = z.strictObject({ roleId: z.uuid().optional(), status: z.enum(["active", "disabled"]).optional() }).refine(v => v.roleId !== undefined || v.status !== undefined);
const newRole = z.strictObject({ name: z.string().trim().min(1).max(60), description: z.string().trim().max(300).default(""), permissions: z.array(permissionCode).max(allPermissions.length) });
const rolePatch = z.strictObject({ name: z.string().trim().min(1).max(60).optional(), description: z.string().trim().max(300).optional(), permissions: z.array(permissionCode).max(allPermissions.length).optional() })
  .refine(v => v.name !== undefined || v.description !== undefined || v.permissions !== undefined);

function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw new AuthFailure("INVALID_INPUT", 400, "Invalid or unknown input fields");
  return result.data;
}
const conflict = (message: string) => new AuthFailure("VERSION_CONFLICT", 409, message);
const forbidden = (message: string) => new AuthFailure("FORBIDDEN", 403, message);
const missing = (what: string) => new AuthFailure("NOT_FOUND", 404, `${what} was not found`);
const uniqueSorted = (codes: readonly Permission[]) => [...new Set(codes)].sort();
const covers = (held: readonly string[], needed: readonly string[]) => needed.every(code => held.includes(code));

function slugify(name: string) {
  let slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 34);
  if (!/^[a-z]/.test(slug)) slug = `r_${slug}`;
  return slug.length < 2 ? "role" : slug;
}

export function createAccessService({ pool, authorize }: { pool: Pool; authorize: AccessAuthorize }): AccessService {
  async function tx<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('grmn-access-control'))");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  }
  /** The caller's access as it stands now, read after the lock is taken (the permission check before it may be stale). */
  async function freshActor(client: PoolClient, actor: Principal): Promise<Principal> {
    const row = (await client.query<{ permissions: Permission[] }>(
      "SELECT ARRAY(SELECT DISTINCT p.code FROM permissions p JOIN role_permissions rp ON rp.permission_id=p.id JOIN user_roles ur ON ur.role_id=rp.role_id WHERE ur.user_id=u.id) AS permissions FROM users u WHERE u.id=$1 AND u.status='active'", [actor.userId])).rows[0];
    if (!row) throw new AuthFailure("UNAUTHENTICATED", 401, "Sign in is required");
    return { userId: actor.userId, permissions: row.permissions.filter(code => actor.permissions.includes(code)) };
  }
  const audit = (client: PoolClient, actor: string, action: string, targetType: "user" | "role", targetId: string, changes: Record<string, unknown>) =>
    client.query("INSERT INTO audit_events(id,actor_user_id,action,target_type,target_id,dedupe_key,redacted_changes) VALUES($1,$2,$3,$4,$5,$6,$7)", [randomUUID(), actor, action, targetType, targetId, `${action}:${randomUUID()}`, JSON.stringify(changes)]);
  const actorIsSuper = async (client: PoolClient | Pool, actorId: string) =>
    (await client.query("SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 AND r.code='super_admin'", [actorId])).rowCount === 1;

  async function loadRole(client: PoolClient | Pool, id: string): Promise<RoleDTO> {
    const row = (await client.query<{ id: string; code: string; name: string; description: string; is_system: boolean; permissions: Permission[]; user_count: number }>(
      "SELECT r.id,r.code,r.name,r.description,r.is_system,ARRAY(SELECT p.code FROM permissions p JOIN role_permissions rp ON rp.permission_id=p.id WHERE rp.role_id=r.id ORDER BY p.code) AS permissions,(SELECT count(*)::int FROM user_roles WHERE role_id=r.id) AS user_count FROM roles r WHERE r.id=$1", [id])).rows[0];
    if (!row) throw missing("Role");
    return { id: row.id, code: row.code, name: row.name, description: row.description, isSystem: row.is_system, permissions: row.permissions, userCount: row.user_count };
  }
  async function loadUser(client: PoolClient | Pool, id: string): Promise<StaffUserDTO> {
    const row = (await client.query<{ id: string; name: string; email: string; status: StaffUserDTO["status"]; created_at: Date; role_id: string; code: string; role_name: string; last: Date | null }>(
      "SELECT u.id,u.name,u.email,u.status,u.created_at,r.id AS role_id,r.code,r.name AS role_name,(SELECT max(occurred_at) FROM login_events le WHERE le.user_id=u.id AND le.outcome='success') AS last FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=$1 ORDER BY r.is_system DESC, r.code LIMIT 1", [id])).rows[0];
    if (!row) throw missing("Staff member");
    return { id: row.id, name: row.name, email: row.email, status: row.status, roleId: row.role_id, roleCode: row.code, roleName: row.role_name, createdAt: row.created_at.toISOString(), lastSignInAt: row.last ? row.last.toISOString() : null };
  }
  /** A role may be handed out only by someone who holds everything in it; super_admin only by a super_admin. */
  async function assertMayGrant(client: PoolClient, actor: Principal, role: RoleDTO) {
    await hideSuperRole(client, actor, role);
    if (!covers(actor.permissions, role.permissions)) throw forbidden("You cannot grant access you do not hold");
  }
  /** Owner 2026-12-16: the super_admin role and its people are invisible to everyone but a super admin (404, not 403). */
  async function hideSuperRole(client: PoolClient | Pool, actor: Principal, role: { code: string }) {
    if (role.code === "super_admin" && !(await actorIsSuper(client, actor.userId))) throw missing("Role");
  }
  /** Shared checks for acting on another staff member's account. */
  async function targetOf(client: PoolClient, actor: Principal, id: string) {
    if (id === actor.userId) throw conflict("You cannot change your own account here");
    if (!(await actorIsSuper(client, actor.userId)) && (await client.query("SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 AND r.code='super_admin'", [id])).rowCount) throw missing("Staff member");
    const user = await loadUser(client, id);
    // A person normally holds one role; if a database edit gave them more, the actor must cover every one.
    for (const row of (await client.query<{ role_id: string }>("SELECT role_id FROM user_roles WHERE user_id=$1", [id])).rows) await assertMayGrant(client, actor, await loadRole(client, row.role_id));
    return user;
  }
  async function activeSuperAdmins(client: PoolClient, excluding: string) {
    return (await client.query<{ n: number }>("SELECT count(*)::int AS n FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE r.code='super_admin' AND u.status='active' AND u.id<>$1", [excluding])).rows[0].n;
  }
  const newPassword = () => randomBytes(24).toString("base64url");
  async function readAny(headers: Headers, permissions: readonly Permission[]) {
    let last: unknown;
    for (const permission of permissions) {
      try { return await authorize(headers, permission, false); } catch (error) { if (!(error instanceof AuthFailure) || error.status !== 403) throw error; last = error; }
    }
    throw last;
  }

  return {
    async listUsers(headers) {
      const actor = await authorize(headers, "staff:manage", false);
      const hide = !(await actorIsSuper(pool, actor.userId));
      const ids = (await pool.query<{ id: string }>("SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id WHERE NOT ($1 AND EXISTS (SELECT 1 FROM user_roles x JOIN roles xr ON xr.id=x.role_id WHERE x.user_id=u.id AND xr.code='super_admin')) ORDER BY u.created_at, u.email", [hide])).rows;
      return { users: await Promise.all(ids.map(row => loadUser(pool, row.id))), currentUserId: actor.userId };
    },
    async listRoles(headers) {
      const actor = await readAny(headers, ["roles:manage", "staff:manage"]);
      const hide = !(await actorIsSuper(pool, actor.userId));
      const ids = (await pool.query<{ id: string }>("SELECT id FROM roles WHERE NOT ($1 AND code='super_admin') ORDER BY is_system DESC, created_at, code", [hide])).rows;
      const own = (await pool.query<{ role_id: string }>("SELECT role_id FROM user_roles WHERE user_id=$1", [actor.userId])).rows.map(row => row.role_id);
      return { roles: await Promise.all(ids.map(row => loadRole(pool, row.id))), currentRoleIds: own };
    },
    async createUser(headers, raw) {
      let actor = await authorize(headers, "staff:manage", true);
      const input = parse(newUser, raw);
      const password = newPassword(), hash = await hashPassword(password), id = randomUUID();
      const user = await tx(async client => {
        actor = await freshActor(client, actor);
        const role = await loadRole(client, input.roleId);
        await assertMayGrant(client, actor, role);
        try {
          await client.query("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [id, input.name, input.email]);
        } catch (error) {
          if ((error as { code?: string }).code === "23505") throw conflict("That email cannot be used for a staff account");
          throw error;
        }
        await client.query("INSERT INTO auth_accounts(id,user_id,account_id,provider_id,password) VALUES($1,$2,$2::uuid::text,'credential',$3)", [randomUUID(), id, hash]);
        await client.query("INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)", [id, role.id]);
        await audit(client, actor.userId, "access.user_created", "user", id, { role: role.code });
        return loadUser(client, id);
      });
      return { user, password };
    },
    async updateUser(headers, id, raw) {
      let actor = await authorize(headers, "staff:manage", true);
      const patch = parse(userPatch, raw);
      return tx(async client => {
        actor = await freshActor(client, actor);
        const before = await targetOf(client, actor, id);
        const leavingSuper = before.roleCode === "super_admin" && ((patch.status === "disabled") || (patch.roleId !== undefined && patch.roleId !== before.roleId));
        if (leavingSuper && await activeSuperAdmins(client, id) === 0) throw conflict("The last active super admin cannot be disabled or demoted");
        if (patch.roleId !== undefined && patch.roleId !== before.roleId) {
          const role = await loadRole(client, patch.roleId);
          await assertMayGrant(client, actor, role);
          await client.query("UPDATE user_roles SET role_id=$2 WHERE user_id=$1", [id, role.id]);
          await audit(client, actor.userId, "access.user_role_changed", "user", id, { from: before.roleCode, to: role.code });
        }
        if (patch.status === "active" && before.status === "suspended") throw conflict("A suspended account cannot be enabled here");
        if (patch.status !== undefined && patch.status !== before.status) {
          await client.query("UPDATE users SET status=$2, updated_at=now() WHERE id=$1", [id, patch.status]);
          if (patch.status === "disabled") await client.query("DELETE FROM auth_sessions WHERE user_id=$1", [id]);
          await audit(client, actor.userId, patch.status === "disabled" ? "access.user_disabled" : "access.user_enabled", "user", id, {});
        }
        return { user: await loadUser(client, id) };
      });
    },
    async resetPassword(headers, id) {
      let actor = await authorize(headers, "staff:manage", true);
      const password = newPassword(), hash = await hashPassword(password);
      await tx(async client => {
        actor = await freshActor(client, actor);
        await targetOf(client, actor, id);
        const updated = await client.query("UPDATE auth_accounts SET password=$2, updated_at=now() WHERE user_id=$1 AND provider_id='credential'", [id, hash]);
        if (updated.rowCount !== 1) throw conflict("This account has no password sign-in to reset");
        await client.query("DELETE FROM auth_sessions WHERE user_id=$1", [id]);
        await audit(client, actor.userId, "access.password_reset", "user", id, {});
      });
      return { password };
    },
    async revokeSessions(headers, id) {
      let actor = await authorize(headers, "staff:manage", true);
      await tx(async client => {
        actor = await freshActor(client, actor);
        await targetOf(client, actor, id);
        await client.query("DELETE FROM auth_sessions WHERE user_id=$1", [id]);
        await audit(client, actor.userId, "access.sessions_revoked", "user", id, {});
      });
      return { revoked: true };
    },
    async createRole(headers, raw) {
      let actor = await authorize(headers, "roles:manage", true);
      const input = parse(newRole, raw), permissions = uniqueSorted(input.permissions);
      return tx(async client => {
        actor = await freshActor(client, actor);
        if (!covers(actor.permissions, permissions)) throw forbidden("You cannot grant access you do not hold");
        if ((await client.query("SELECT 1 FROM roles WHERE lower(name)=lower($1)", [input.name])).rowCount) throw conflict("A role with that name already exists");
        const base = slugify(input.name);
        let code = base;
        for (let n = 2; (await client.query("SELECT 1 FROM roles WHERE code=$1", [code])).rowCount; n++) code = `${base.slice(0, 36)}_${n}`;
        const id = randomUUID();
        await client.query("INSERT INTO roles(id,code,name,description,is_system) VALUES($1,$2,$3,$4,false)", [id, code, input.name, input.description]);
        await client.query("INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code=ANY($2::text[])", [id, permissions]);
        await audit(client, actor.userId, "access.role_created", "role", id, { code, permissions });
        return { role: await loadRole(client, id) };
      });
    },
    async updateRole(headers, id, raw) {
      let actor = await authorize(headers, "roles:manage", true);
      const patch = parse(rolePatch, raw);
      return tx(async client => {
        actor = await freshActor(client, actor);
        const before = await loadRole(client, id);
        await hideSuperRole(client, actor, before);
        if (before.isSystem) throw conflict("System roles are locked");
        if ((await client.query("SELECT 1 FROM user_roles WHERE user_id=$1 AND role_id=$2", [actor.userId, id])).rowCount) throw conflict("You cannot edit your own role");
        const next = patch.permissions ? uniqueSorted(patch.permissions) : before.permissions;
        if (!covers(actor.permissions, before.permissions) || !covers(actor.permissions, next)) throw forbidden("You cannot edit a role with access you do not hold");
        // Adding access to a role that people already hold hands it to them: that also needs the right to manage people.
        if (before.userCount > 0 && next.some(code => !before.permissions.includes(code)) && !actor.permissions.includes("staff:manage")) throw forbidden("Adding access to a role in use also needs permission to manage staff");
        if (patch.name !== undefined && (await client.query("SELECT 1 FROM roles WHERE lower(name)=lower($1) AND id<>$2", [patch.name, id])).rowCount) throw conflict("A role with that name already exists");
        await client.query("UPDATE roles SET name=$2, description=$3 WHERE id=$1", [id, patch.name ?? before.name, patch.description ?? before.description]);
        if (patch.permissions) {
          await client.query("DELETE FROM role_permissions WHERE role_id=$1", [id]);
          await client.query("INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code=ANY($2::text[])", [id, next]);
        }
        await audit(client, actor.userId, "access.role_updated", "role", id, { added: next.filter(c => !before.permissions.includes(c)), removed: before.permissions.filter(c => !next.includes(c)) });
        return { role: await loadRole(client, id) };
      });
    },
    async deleteUser(headers, id) {
      let actor = await authorize(headers, "staff:delete", true);
      return tx(async client => {
        actor = await freshActor(client, actor);
        const before = await targetOf(client, actor, id);
        if (before.roleCode === "super_admin" && before.status === "active" && await activeSuperAdmins(client, id) === 0) throw conflict("The last active super admin cannot be deleted");
        await client.query("SAVEPOINT remove_user");
        try { await client.query("DELETE FROM users WHERE id=$1", [id]); }
        catch (error) {
          if (!["23503", "23001"].includes((error as { code?: string }).code ?? "")) throw error;
          await client.query("ROLLBACK TO SAVEPOINT remove_user");
          throw conflict("This person has recorded activity and cannot be deleted. Disable the account instead.");
        }
        await audit(client, actor.userId, "access.user_deleted", "user", id, { role: before.roleCode, email: before.email });
        return { deleted: true as const };
      });
    },
    async deleteRole(headers, id) {
      let actor = await authorize(headers, "roles:delete", true);
      return tx(async client => {
        actor = await freshActor(client, actor);
        const role = await loadRole(client, id);
        await hideSuperRole(client, actor, role);
        if (role.isSystem) throw conflict("System roles are locked");
        if (role.userCount > 0) throw conflict("Move its users to another role first");
        if (!covers(actor.permissions, role.permissions)) throw forbidden("You cannot delete a role with access you do not hold");
        await client.query("DELETE FROM roles WHERE id=$1", [id]);
        await audit(client, actor.userId, "access.role_deleted", "role", id, { code: role.code });
        return { deleted: true as const };
      });
    },
  };
}
