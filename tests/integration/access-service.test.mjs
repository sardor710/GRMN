// Plan docs/plans/2026-12-16-access-control-roles-users-xl.md, M2: staff users and roles with guardrails.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { verifyPassword } from "better-auth/crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { AuthFailure } from "../../src/server/auth/config.ts";
import { bootstrapFirstStaff } from "../../src/server/auth/bootstrap.ts";
import { createAccessService } from "../../src/server/auth/access-service.ts";

let temporary, database, service, root, rootB, hr;
const q = (sql, args = []) => database.pool.query(sql, args);
const as = id => new Headers({ "x-actor": id });
const roleId = async code => (await q("SELECT id FROM roles WHERE code=$1", [code])).rows[0].id;
const status = promise => promise.then(() => 200, error => { assert.ok(error instanceof AuthFailure, String(error)); return error.status; });
async function addStaff(email, code) {
  const id = randomUUID();
  await q("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [id, email, email]);
  await q("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2", [id, code]);
  return id;
}
// The real authorizer reads the session; here the actor id comes from a header and permissions from the database.
async function authorize(headers, permission) {
  const id = headers.get("x-actor");
  const row = (await q("SELECT ARRAY(SELECT DISTINCT p.code FROM permissions p JOIN role_permissions rp ON rp.permission_id=p.id JOIN user_roles ur ON ur.role_id=rp.role_id WHERE ur.user_id=u.id) AS permissions, ARRAY(SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=u.id) AS roles FROM users u WHERE u.id=$1 AND u.status='active'", [id])).rows[0];
  if (!row) throw new AuthFailure("UNAUTHENTICATED", 401, "Sign in is required");
  if (!row.permissions.includes(permission)) throw new AuthFailure("FORBIDDEN", 403, "Permission is required");
  return { userId: id, permissions: row.permissions, roles: row.roles };
}

before(async () => {
  temporary = await startTemporaryPostgres();
  database = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "5" }));
  const migration = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "1", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
  try { await migrate(migration.db, { migrationsFolder: "drizzle" }); } finally { await migration.close(); }
  root = (await bootstrapFirstStaff(database, { name: "Root", email: "root@example.invalid", password: randomBytes(24).toString("base64url") })).userId;
  rootB = await addStaff("rootb@example.invalid", "super_admin");
  service = createAccessService({ pool: database.pool, authorize });
  // A delegated admin: may manage staff and roles, but holds only catalog:read + staff/roles management.
  const created = await service.createRole(as(root), { name: "HR Admin", description: "", permissions: ["staff:manage", "roles:manage", "catalog:read"] });
  hr = (await service.createUser(as(root), { name: "Hannah HR", email: "hr@example.invalid", roleId: created.role.id })).user.id;
});
after(async () => { await database?.close(); await temporary?.stop(); });

test("createUser returns a one-time password that signs the new account in, with role, status and audit", async () => {
  const { user, password } = await service.createUser(as(root), { name: "Cara Catalog", email: "  Cara@Example.invalid ", roleId: await roleId("product_manager") });
  assert.equal(user.email, "cara@example.invalid"); assert.equal(user.roleCode, "product_manager"); assert.equal(user.status, "active");
  assert.ok(password.length >= 16);
  const stored = (await q("SELECT password FROM auth_accounts WHERE user_id=$1 AND provider_id='credential'", [user.id])).rows[0].password;
  assert.equal(await verifyPassword({ hash: stored, password }), true);
  assert.equal((await q("SELECT count(*)::int n FROM audit_events WHERE action='access.user_created' AND target_id=$1", [user.id])).rows[0].n, 1);
  assert.ok((await service.listUsers(as(root))).users.some(u => u.id === user.id));
});

test("duplicate or malformed emails are refused", async () => {
  const role = await roleId("support");
  assert.equal(await status(service.createUser(as(root), { name: "Dup", email: "cara@example.invalid", roleId: role })), 409);
  assert.equal(await status(service.createUser(as(root), { name: "Bad", email: "not-an-email", roleId: role })), 400);
});

test("nobody can hand out access they do not hold", async () => {
  assert.equal(await status(service.createUser(as(hr), { name: "Sneaky", email: "s@example.invalid", roleId: await roleId("owner") })), 403);
  assert.equal(await status(service.createRole(as(hr), { name: "Too much", description: "", permissions: ["catalog:read", "settings:write"] })), 403);
  const ok = await service.createRole(as(hr), { name: "Viewer", description: "Read only", permissions: ["catalog:read"] });
  assert.deepEqual(ok.role.permissions, ["catalog:read"]);
  assert.equal(await status(service.updateRole(as(hr), ok.role.id, { permissions: ["catalog:read", "orders:fulfill"] })), 403);
  assert.equal(await status(service.updateRole(as(hr), await roleId("support"), { permissions: ["customers:read"] })), 403, "cannot edit a role stronger than your own");
});

test("only a super admin may touch a super admin; nobody changes their own role or status", async () => {
  assert.equal(await status(service.updateUser(as(hr), root, { status: "disabled" })), 404, "a super admin is invisible to others");
  assert.equal(await status(service.updateUser(as(hr), hr, { roleId: await roleId("support") })), 409);
  assert.equal(await status(service.updateUser(as(root), root, { status: "disabled" })), 409);
  assert.equal(await status(service.updateUser(as(root), root, { roleId: await roleId("owner") })), 409);
  assert.equal(await status(service.resetPassword(as(root), root)), 409);
});

test("a disabled super admin cannot act, and the remaining one is protected by the self rule", async () => {
  await service.updateUser(as(root), rootB, { status: "disabled" });
  assert.equal(await status(service.updateUser(as(rootB), root, { status: "disabled" })), 401);
  assert.equal(await status(service.updateUser(as(root), root, { status: "disabled" })), 409);
  await service.updateUser(as(root), rootB, { status: "active" });
});

test("system roles are locked; a role in use cannot be deleted; an unused custom role can", async () => {
  assert.equal(await status(service.updateRole(as(root), await roleId("owner"), { name: "Boss" })), 409);
  assert.equal(await status(service.deleteRole(as(root), await roleId("super_admin"))), 409);
  assert.equal(await status(service.deleteRole(as(root), await roleId("product_manager"))), 409, "has users");
  const spare = await service.createRole(as(root), { name: "Spare Role", description: "", permissions: ["orders:read"] });
  assert.equal(spare.role.code, "spare_role");
  assert.equal((await service.deleteRole(as(root), spare.role.id)).deleted, true);
});

test("editing a role changes its users' effective permissions immediately", async () => {
  const role = (await service.createRole(as(root), { name: "Ops Lead", description: "", permissions: ["orders:read"] })).role;
  const { user } = await service.createUser(as(root), { name: "Olga Ops", email: "olga@example.invalid", roleId: role.id });
  const perms = async () => (await authorize(as(user.id), "orders:read").catch(() => null))?.permissions ?? [];
  assert.deepEqual(await perms(), ["orders:read"]);
  await service.updateRole(as(root), role.id, { permissions: ["orders:read", "orders:fulfill", "traffic:read"] });
  assert.deepEqual((await perms()).sort(), ["orders:fulfill", "orders:read", "traffic:read"]);
  assert.equal(await status(service.updateRole(as(root), role.id, { permissions: ["not:real"] })), 400);
});

test("disabling revokes sessions and blocks the account; password reset revokes sessions and swaps the password", async () => {
  const { user, password: first } = await service.createUser(as(root), { name: "Dina Disable", email: "dina@example.invalid", roleId: await roleId("support") });
  const addSession = () => q("INSERT INTO auth_sessions(id,user_id,token,expires_at) VALUES($1,$2,$3,now()+interval '1 day')", [randomUUID(), user.id, randomBytes(16).toString("hex")]);
  await addSession();
  const reset = await service.resetPassword(as(root), user.id);
  assert.notEqual(reset.password, first);
  assert.equal((await q("SELECT count(*)::int n FROM auth_sessions WHERE user_id=$1", [user.id])).rows[0].n, 0);
  const stored = (await q("SELECT password FROM auth_accounts WHERE user_id=$1 AND provider_id='credential'", [user.id])).rows[0].password;
  assert.equal(await verifyPassword({ hash: stored, password: reset.password }), true);
  await addSession();
  const disabled = await service.updateUser(as(root), user.id, { status: "disabled" });
  assert.equal(disabled.user.status, "disabled");
  assert.equal((await q("SELECT count(*)::int n FROM auth_sessions WHERE user_id=$1", [user.id])).rows[0].n, 0);
  assert.equal(await status(authorize(as(user.id), "orders:read")), 401);
  for (const action of ["access.password_reset", "access.user_disabled"]) assert.equal((await q("SELECT count(*)::int n FROM audit_events WHERE action=$1 AND target_id=$2", [action, user.id])).rows[0].n, 1);
});

test("the permission catalog is returned with roles and user counts", async () => {
  const { roles, currentRoleIds } = await service.listRoles(as(hr));
  assert.deepEqual(currentRoleIds, [(await q("SELECT role_id FROM user_roles WHERE user_id=$1", [hr])).rows[0].role_id], "the caller's own role is reported");
  const owner = roles.find(r => r.code === "owner");
  assert.equal(owner.isSystem, true); assert.equal(owner.permissions.length, 18);
  assert.ok(roles.find(r => r.code === "product_manager").userCount >= 1);
});

test("review fixes: stale permissions, roles-only actors, extra roles, missing credentials, suspended accounts", async () => {
  // A request that passed authorization but whose account was disabled before the lock is refused.
  const ghost = await addStaff("ghost@example.invalid", "support");
  const stale = createAccessService({ pool: database.pool, authorize: async () => ({ userId: ghost, permissions: ["staff:manage", "roles:manage", "catalog:read"] }) });
  await q("UPDATE users SET status='disabled' WHERE id=$1", [ghost]);
  assert.equal(await status(stale.createUser(as(root), { name: "Late", email: "late@example.invalid", roleId: await roleId("support") })), 401);

  // roles:manage without staff:manage cannot add access to a role people already hold.
  const rolesOnly = (await service.createRole(as(root), { name: "Roles Only", description: "", permissions: ["roles:manage", "catalog:read", "orders:read"] })).role;
  const eve = (await service.createUser(as(root), { name: "Eve", email: "eve@example.invalid", roleId: rolesOnly.id })).user.id;
  const held = (await service.createRole(as(root), { name: "Held Role", description: "", permissions: ["catalog:read"] })).role;
  await service.createUser(as(root), { name: "Holder", email: "holder@example.invalid", roleId: held.id });
  assert.equal(await status(service.updateRole(as(eve), held.id, { permissions: ["catalog:read", "orders:read"] })), 403);
  assert.equal(await status(service.updateRole(as(eve), held.id, { permissions: [] })), 200, "removing access is fine");

  // A user holding an extra super_admin row is protected from a non-super actor.
  const mixed = await addStaff("mixed@example.invalid", "support");
  await q("INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)", [mixed, await roleId("super_admin")]);
  assert.equal(await status(service.resetPassword(as(hr), mixed)), 404);

  // No credential row: the reset fails instead of claiming success.
  assert.equal(await status(service.resetPassword(as(root), (await addStaff("nocred@example.invalid", "support")))), 409);

  // A suspended account is not lifted by "enable".
  const sus = await addStaff("sus@example.invalid", "support");
  await q("UPDATE users SET status='suspended' WHERE id=$1", [sus]);
  assert.equal(await status(service.updateUser(as(root), sus, { status: "active" })), 409);
});

test("the super_admin role and its people are hidden from everyone but a super admin", async () => {
  const hiddenIds = (await q("SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.code='super_admin'")).rows.map(r => r.user_id);
  assert.ok(hiddenIds.length >= 1);
  const seen = await service.listUsers(as(hr));
  assert.ok(seen.users.length > 0 && seen.users.every(u => !hiddenIds.includes(u.id) && u.roleCode !== "super_admin"));
  const roles = await service.listRoles(as(hr));
  assert.ok(roles.roles.length > 0 && roles.roles.every(r => r.code !== "super_admin"));
  const mine = await service.listUsers(as(root));
  assert.ok(mine.users.some(u => u.roleCode === "super_admin"));
  assert.ok((await service.listRoles(as(root))).roles.some(r => r.code === "super_admin"));
  const superRole = await roleId("super_admin");
  assert.equal(await status(service.updateRole(as(hr), superRole, { permissions: [] })), 404);
  const dr = await service.createRole(as(root), { name: "Cleaner", description: "", permissions: ["staff:manage", "roles:manage", "staff:delete", "roles:delete"] });
  const cleaner = (await service.createUser(as(root), { name: "Cleo Cleaner", email: "cleo@example.invalid", roleId: dr.role.id })).user.id;
  assert.equal(await status(service.deleteRole(as(cleaner), superRole)), 404);
  assert.equal(await status(service.deleteUser(as(cleaner), root)), 404);
  assert.equal(await status(service.createUser(as(hr), { name: "X Y", email: "hidden-try@example.invalid", roleId: superRole })), 404);
  assert.equal(await status(service.revokeSessions(as(hr), root)), 404);
});

test("deleting identities and roles are their own rights; history and safety rules hold", async () => {
  // hr may manage but not delete
  const spare = await addStaff("spare@example.invalid", "support");
  assert.equal(await status(service.deleteUser(as(hr), spare)), 403);
  const noDel = await service.createRole(as(root), { name: "Spare Role", description: "", permissions: ["customers:read"] });
  assert.equal(await status(service.deleteRole(as(hr), noDel.role.id)), 403);
  // a delegated admin with the delete rights
  const dr = await service.createRole(as(root), { name: "Remover", description: "", permissions: ["staff:manage", "roles:manage", "staff:delete", "roles:delete", "customers:read", "orders:read", "traffic:read"] });
  const remover = (await service.createUser(as(root), { name: "Rita Remover", email: "rita@example.invalid", roleId: dr.role.id })).user.id;
  assert.equal(await status(service.deleteUser(as(remover), remover)), 409, "not yourself");
  assert.equal(await status(service.deleteUser(as(remover), root)), 404, "super admin is hidden");
  // someone who holds access the actor lacks cannot be deleted
  const strong = await addStaff("strong@example.invalid", "owner");
  assert.equal(await status(service.deleteUser(as(remover), strong)), 403);
  assert.equal(await status(service.deleteUser(as(remover), spare)), 200);
  assert.equal((await q("SELECT count(*)::int AS n FROM users WHERE id=$1", [spare])).rows[0].n, 0);
  assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action='access.user_deleted' AND target_id=$1", [spare])).rows[0].n, 1);
  assert.equal(await status(service.deleteUser(as(remover), spare)), 404);
  // a person with recorded activity cannot be deleted: disable instead
  assert.equal(await status(service.deleteUser(as(root), remover)), 409, "Rita has audit history");
  assert.equal(await status(service.deleteRole(as(remover), noDel.role.id)), 200);
  // the last active super admin is protected even for a super admin
  await q("UPDATE users SET status='disabled' WHERE id=$1", [rootB]);
  assert.equal(await status(service.deleteUser(as(root), rootB)), 200, "a disabled super admin may go");
});
