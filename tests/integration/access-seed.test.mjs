// Plan docs/plans/2026-12-16-access-control-roles-users-xl.md, M4: the five role-distinct staff accounts.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, after, test } from "node:test";
import { randomBytes } from "node:crypto";
import { verifyPassword } from "better-auth/crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { bootstrapFirstStaff } from "../../src/server/auth/bootstrap.ts";
import { seedAccess } from "../../scripts/ops/access-seed.ts";

let temporary, database, config;
const q = (sql, args = []) => database.pool.query(sql, args);

before(async () => {
  temporary = await startTemporaryPostgres();
  database = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "3" }));
  const migration = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "1", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
  try { await migrate(migration.db, { migrationsFolder: "drizzle" }); } finally { await migration.close(); }
  await bootstrapFirstStaff(database, { name: "Root", email: "root@example.invalid", password: randomBytes(24).toString("base64url") });
  config = JSON.parse(await readFile("deploy/access-seed.json", "utf8"));
});
after(async () => { await database?.close(); await temporary?.stop(); });

test("creates five roles and five accounts with five different roles, each password verifies", async () => {
  const result = await seedAccess(database, config);
  assert.equal(result.accounts.length, 5);
  assert.deepEqual(result.accounts.map(a => a.email), ["catalog@garmin.kz", "content@garmin.kz", "fulfillment@garmin.kz", "helpdesk@garmin.kz", "marketing@garmin.kz"]);
  assert.equal(new Set(result.accounts.map(a => a.roleCode)).size, 5);
  assert.equal(new Set(result.accounts.map(a => a.password)).size, 5);
  for (const account of result.accounts) {
    const stored = (await q("SELECT a.password FROM users u JOIN auth_accounts a ON a.user_id=u.id AND a.provider_id='credential' WHERE u.email=$1", [account.email])).rows[0].password;
    assert.equal(await verifyPassword({ hash: stored, password: account.password }), true, account.email);
    assert.ok(account.password.length >= 16);
  }
  const perms = async code => (await q("SELECT p.code FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id WHERE r.code=$1 ORDER BY 1", [code])).rows.map(r => r.code);
  assert.deepEqual(await perms("marketing_seo_analyst"), ["catalog:read", "orders:read", "traffic:read"]);
  assert.deepEqual(await perms("fulfillment_lead"), ["customers:read", "orders:fulfill", "orders:read"]);
  assert.equal((await q("SELECT count(*)::int n FROM audit_events WHERE action='access.seeded'")).rows[0].n, 10, "5 roles + 5 accounts");
  assert.equal((await q("SELECT count(*)::int n FROM roles WHERE is_system")).rows[0].n, 2);
});

test("running it again creates nothing and never resets edited roles", async () => {
  await q("DELETE FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE code='support_agent') AND permission_id=(SELECT id FROM permissions WHERE code='customers:write')");
  const again = await seedAccess(database, config);
  assert.equal(again.accounts.length, 0);
  assert.deepEqual(again.skipped.sort(), ["catalog@garmin.kz", "content@garmin.kz", "fulfillment@garmin.kz", "helpdesk@garmin.kz", "marketing@garmin.kz"]);
  assert.equal((await q("SELECT count(*)::int n FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id WHERE r.code='support_agent' AND p.code='customers:write'")).rows[0].n, 0);
  assert.equal((await q("SELECT count(*)::int n FROM users")).rows[0].n, 6);
});

test("an unknown permission or a role that is not defined aborts before anything is written", async () => {
  const before = (await q("SELECT count(*)::int n FROM users")).rows[0].n;
  await assert.rejects(seedAccess(database, { ...config, roles: [{ name: "Bad", description: "", permissions: ["not:real"] }], accounts: [{ role: "Bad", name: "Bad", login: "bad" }] }), /Invalid access configuration/);
  await assert.rejects(seedAccess(database, { ...config, accounts: [{ role: "Nobody", name: "X", login: "x" }] }), /Invalid access configuration/);
  assert.equal((await q("SELECT count(*)::int n FROM users")).rows[0].n, before);
});

test("a configured role that collides with a system role or an existing role name is refused or reused, never duplicated", async () => {
  await assert.rejects(seedAccess(database, { emailDomain: "garmin.kz", roles: [{ name: "Owner", description: "", permissions: ["catalog:read"] }], accounts: [{ role: "Owner", name: "X", login: "ownerx" }] }), /collides with a system role/);
  await q("UPDATE roles SET code='renamed_support', name='Support Agent' WHERE code='support_agent'");
  const rolesBefore = (await q("SELECT count(*)::int n FROM roles")).rows[0].n;
  const result = await seedAccess(database, { emailDomain: "garmin.kz", roles: [{ name: "Support Agent", description: "", permissions: ["orders:read"] }], accounts: [{ role: "Support Agent", name: "Second helpdesk", login: "helpdesk2" }] });
  assert.equal((await q("SELECT count(*)::int n FROM roles")).rows[0].n, rolesBefore, "no second role with the same display name");
  assert.equal(result.accounts[0].roleCode, "renamed_support");
  assert.equal((await q("SELECT r.code FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.email='helpdesk2@garmin.kz'")).rows[0].code, "renamed_support");
});
