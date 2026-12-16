// Plan docs/plans/2026-12-16-access-control-roles-users-xl.md, M1: migration 0049 keeps existing access and opens roles to custom codes.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, after, test } from "node:test";
import { randomBytes } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { bootstrapFirstStaff, allPermissions } from "../../src/server/auth/bootstrap.ts";

let temporary, database;
const q = (sql, args = []) => database.pool.query(sql, args);
const OLD = ["catalog:read", "catalog:write", "inventory:write", "content:write", "customers:read", "customers:write", "orders:read", "orders:fulfill", "payments:refund", "payments:confirm", "staff:manage", "settings:write", "exports:create"];
const OLD_GRANTS = {
  super_admin: OLD, owner: OLD,
  product_manager: ["catalog:read", "catalog:write", "inventory:write"],
  editor: ["catalog:read", "content:write"],
  support: ["customers:read", "orders:read"],
};
const effective = async () => Object.fromEntries((await q("SELECT r.code, ARRAY_AGG(p.code ORDER BY p.code) AS perms FROM roles r JOIN role_permissions rp ON rp.role_id=r.id JOIN permissions p ON p.id=rp.permission_id GROUP BY r.code")).rows.map(r => [r.code, r.perms]));

before(async () => {
  temporary = await startTemporaryPostgres();
  database = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "3" }));
  const migration = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "1", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
  try { await migrate(migration.db, { migrationsFolder: "drizzle" }); } finally { await migration.close(); }
});
after(async () => { await database?.close(); await temporary?.stop(); });

test("catalog has 18 permissions including the new codes", () => {
  assert.equal(allPermissions.length, 18);
  for (const code of ["traffic:read", "discounts:write", "roles:manage", "staff:delete", "roles:delete"]) assert.ok(allPermissions.includes(code), code);
});

test("a fresh bootstrap gives owner and super_admin every permission and marks them as system roles", async () => {
  await bootstrapFirstStaff(database, { name: "Root", email: "root@example.invalid", password: randomBytes(24).toString("base64url") });
  const grants = await effective();
  assert.deepEqual(grants.super_admin, [...allPermissions].sort());
  assert.deepEqual(grants.owner, [...allPermissions].sort());
  const system = (await q("SELECT code FROM roles WHERE is_system ORDER BY code")).rows.map(r => r.code);
  assert.deepEqual(system, ["owner", "super_admin"]);
  assert.ok((await q("SELECT name FROM roles WHERE code='support'")).rows[0].name.length > 0);
});

test("custom role codes are allowed, malformed ones are not", async () => {
  await q("INSERT INTO roles(id,code,name) VALUES(gen_random_uuid(),'catalog_manager','Catalog Manager')");
  await assert.rejects(() => q("INSERT INTO roles(id,code,name) VALUES(gen_random_uuid(),'Bad Code!','x')"), /roles_code_valid/);
});

test("0049 on an old-shaped database keeps every role's access and only adds what the old guards allowed", async () => {
  await q("DELETE FROM user_roles"); await q("DELETE FROM role_permissions"); await q("DELETE FROM roles"); await q("DELETE FROM permissions");
  for (const code of OLD) await q("INSERT INTO permissions(id,code) VALUES(gen_random_uuid(),$1)", [code]);
  for (const [role, perms] of Object.entries(OLD_GRANTS)) {
    await q("INSERT INTO roles(id,code,name) VALUES(gen_random_uuid(),$1,$1)", [role]);
    for (const perm of perms) await q("INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r,permissions p WHERE r.code=$1 AND p.code=$2", [role, perm]);
  }
  // Live shape: the old five-code CHECK is still in place, a staff user holds a role, and one role was written with an empty name.
  await q("ALTER TABLE roles DROP CONSTRAINT roles_code_valid");
  await q("ALTER TABLE roles ADD CONSTRAINT roles_code_valid CHECK (code IN ('super_admin','owner','editor','product_manager','support','store_manager','order_manager','marketing','accountant'))");
  await q("UPDATE roles SET name='' WHERE code='support'");
  const staffId = (await q("INSERT INTO users(id,name,email) VALUES(gen_random_uuid(),'Old Staff','old@example.invalid') RETURNING id")).rows[0].id;
  await q("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='support'", [staffId]);
  await assert.rejects(() => q("INSERT INTO roles(id,code,name) VALUES(gen_random_uuid(),'custom_one','x')"), /roles_code_valid/);
  for (const file of ["drizzle/0049_access-control.sql", "drizzle/0050_access-delete-rights.sql"]) {
    const sql = await readFile(file, "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) if (statement.trim()) await q(statement);
  }
  const after = await effective();
  const expected = {
    super_admin: [...allPermissions].sort(), owner: [...allPermissions].sort(),
    product_manager: ["catalog:read", "catalog:write", "discounts:write", "inventory:write"],
    editor: ["catalog:read", "content:write"],
    support: ["customers:read", "orders:read", "traffic:read"],
  };
  assert.deepEqual(after, Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, [...v].sort()])));
  assert.deepEqual((await q("SELECT code FROM roles WHERE is_system ORDER BY code")).rows.map(r => r.code), ["owner", "super_admin"]);
  assert.equal((await q("SELECT count(*)::int n FROM user_roles WHERE user_id=$1", [staffId])).rows[0].n, 1, "existing assignments survive");
  assert.equal((await q("SELECT name FROM roles WHERE code='support'")).rows[0].name, "Support", "empty names are backfilled");
  await q("INSERT INTO roles(id,code,name) VALUES(gen_random_uuid(),'custom_one','Custom One')");
});
