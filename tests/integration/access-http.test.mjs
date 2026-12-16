// Plan docs/plans/2026-12-16-access-control-roles-users-xl.md, M2: Access API authorization, per role, with real sessions.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { parseAuthConfig } from "../../src/server/auth/config.ts";
import { createAuthFoundation } from "../../src/server/auth/http.ts";
import { bootstrapFirstStaff } from "../../src/server/auth/bootstrap.ts";
import { requirePermission, requireStaffPrincipal } from "../../src/server/auth/principal.ts";
import { createAccessService } from "../../src/server/auth/access-service.ts";
import { createAccessHandler } from "../../src/server/auth/access-runtime.ts";

let temporary, database, foundation, handle, headersBy = {};
const config = parseAuthConfig({ AUTH_ENABLED: "1", AUTH_SECRET: randomBytes(32).toString("hex"), AUTH_BASE_URL: "http://localhost:3000", AUTH_TRUSTED_IP_HEADER: "x-grmn-client-ip", NODE_ENV: "test" });
const q = (sql, args = []) => database.pool.query(sql, args);
async function admitted(id, { mfa = true, verifiedAt = null } = {}) {
  await q("UPDATE users SET two_factor_enabled=true WHERE id=$1", [id]);
  await q("INSERT INTO auth_two_factors(id,user_id,secret,backup_codes,verified) VALUES($1,$2,'synthetic-proof-fixture','synthetic-proof-fixture',true)", [randomUUID(), id]);
  const session = await (await foundation.auth.$context).internalAdapter.createSession(id);
  if (mfa) await q("INSERT INTO staff_session_grants(session_id,user_id,method,verified_at) VALUES($1,$2,'totp',COALESCE($3::timestamptz, now()))", [session.id, id, verifiedAt]);
  return new Headers({ cookie: `grmn-auth.session_token=${encodeURIComponent(session.token + "." + createHmac("sha256", config.secret).update(session.token).digest("base64"))}` });
}
async function addStaff(role) {
  const id = randomUUID();
  await q("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [id, `Synthetic ${role}`, `${role}@example.invalid`]);
  await q("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2", [id, role]);
  headersBy[role] = await admitted(id);
}
const call = (path, { method = "GET", headers, body } = {}) => {
  const merged = new Headers(headers ?? []);
  if (method !== "GET") { merged.set("origin", config.baseURL); merged.set("content-type", "application/json"); }
  return handle(new Request(`${config.baseURL}/api/admin/access?area=${path}`, { method, headers: merged, body: body ? JSON.stringify(body) : undefined }));
};

before(async () => {
  temporary = await startTemporaryPostgres();
  database = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "5" }));
  const migration = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "1", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
  try { await migrate(migration.db, { migrationsFolder: "drizzle" }); } finally { await migration.close(); }
  foundation = createAuthFoundation({ database, config });
  const root = await bootstrapFirstStaff(database, { name: "Root Admin", email: "root@example.invalid", password: randomBytes(24).toString("base64url") });
  headersBy.super_admin = await admitted(root.userId);
  for (const role of ["owner", "editor", "product_manager", "support"]) await addStaff(role);
  const authorize = async (headers, permission, write) => {
    const staff = await requireStaffPrincipal(foundation, headers);
    if (write) return requirePermission(foundation, headers, permission);
    if (!staff.permissions.includes(permission)) { const { AuthFailure } = await import("../../src/server/auth/config.ts"); throw new AuthFailure("FORBIDDEN", 403, "Permission is required"); }
    return staff;
  };
  handle = createAccessHandler({ service: createAccessService({ pool: database.pool, authorize }), baseURL: config.baseURL });
});
after(async () => { await database?.close(); await temporary?.stop(); });

test("signed out is 401 on every route", async () => {
  for (const path of ["users", "roles"]) assert.equal((await call(path)).status, 401);
  assert.equal((await call("users", { method: "POST", body: { action: "create" } })).status, 401);
});

test("staff roles without staff:manage / roles:manage get 403 on reads and writes", async () => {
  for (const role of ["editor", "product_manager", "support"]) {
    assert.equal((await call("users", { headers: headersBy[role] })).status, 403, `${role} users`);
    assert.equal((await call("roles", { headers: headersBy[role] })).status, 403, `${role} roles`);
    assert.equal((await call("roles", { method: "POST", headers: headersBy[role], body: { name: "X", permissions: [] } })).status, 403, `${role} create role`);
  }
});

test("super_admin and owner can read users and roles", async () => {
  for (const role of ["super_admin", "owner"]) {
    const users = await call("users", { headers: headersBy[role] });
    assert.equal(users.status, 200);
    const list = (await users.json()).users;
    assert.ok(list.length >= 4);
    assert.equal(list.some(u => u.roleCode === "super_admin"), role === "super_admin", "only a super admin sees super admins");
    const roles = await call("roles", { headers: headersBy[role] });
    assert.equal(roles.status, 200);
    const codes = (await roles.json()).roles;
    assert.ok(codes.some(r => r.code === "owner" && r.isSystem));
    assert.equal(codes.some(r => r.code === "super_admin"), role === "super_admin");
  }
});

test("create, update, reset, revoke and delete work end to end for a super_admin", async () => {
  const h = headersBy.super_admin;
  const roleRes = await call("roles", { method: "POST", headers: h, body: { name: "Catalog Manager", description: "Products and stock", permissions: ["catalog:read", "catalog:write", "inventory:write"] } });
  assert.equal(roleRes.status, 201); const { role } = await roleRes.json();
  const created = await call("users", { method: "POST", headers: h, body: { action: "create", name: "Cara", email: "cara@example.invalid", roleId: role.id } });
  assert.equal(created.status, 201); const { user, password } = await created.json(); assert.ok(password.length >= 16);
  assert.equal((await call("users", { method: "PATCH", headers: h, body: { id: user.id, status: "disabled" } })).status, 200);
  assert.equal((await call("users", { method: "POST", headers: h, body: { action: "reset-password", id: user.id } })).status, 200);
  assert.equal((await call("users", { method: "POST", headers: h, body: { action: "revoke-sessions", id: user.id } })).status, 200);
  assert.equal((await call(`roles&id=${role.id}`, { method: "DELETE", headers: h })).status, 409, "role still has a user");
  assert.equal((await call("roles", { method: "PATCH", headers: h, body: { id: role.id, permissions: ["catalog:read"] } })).status, 200);
});

test("bad input is 400, a cross-origin write is 403, unknown methods are 405", async () => {
  const h = headersBy.super_admin;
  assert.equal((await call("users", { method: "POST", headers: h, body: { action: "create", name: "", email: "x", roleId: "nope", extra: 1 } })).status, 400);
  assert.equal((await call("users", { method: "POST", headers: h, body: { action: "explode" } })).status, 400);
  const cross = await handle(new Request(`${config.baseURL}/api/admin/access?area=roles`, { method: "POST", headers: new Headers({ ...Object.fromEntries(h), origin: "https://evil.example", "content-type": "application/json" }), body: "{}" }));
  assert.equal(cross.status, 403);
  assert.equal((await call("users", { method: "DELETE", headers: h })).status, 405);
});

test("a staff session without MFA is refused; an MFA grant older than 15 minutes can read but not write", async () => {
  const id = (await q("SELECT id FROM users WHERE email='root@example.invalid'")).rows[0].id;
  const none = await admitted(id, { mfa: false });
  assert.equal((await call("users", { headers: none })).status, 403);
  const old = await admitted(id, { verifiedAt: new Date(Date.now() - 20 * 60000).toISOString() });
  assert.equal((await call("users", { headers: old })).status, 200);
  assert.equal((await call("roles", { method: "POST", headers: old, body: { name: "Late Role", permissions: [] } })).status, 403);
});
