// Owner 2026-11-27: standard e-commerce roles (store manager, order manager, marketing, accountant) and one account
// per role on a store that already has staff. ops:staff-setup only creates the initial staff, so ops:staff-add adds
// accounts later: generated passwords, exactly one role each, an audit row, and an account whose e-mail already exists
// is left untouched (skipped). Breaks caught: unknown roles, duplicate logins, a re-run creating duplicates or
// resetting a password, new roles missing their permissions, and the old roles' permissions changing.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { verifyPassword } from "better-auth/crypto";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";

let temporary, handle;
const q = (sql, values = []) => handle.pool.query(sql, values);
const perms = async role => (await q("SELECT p.code FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id WHERE r.code=$1 ORDER BY 1", [role])).rows.map(r => r.code);
before(async () => {
  temporary = await startTemporaryPostgres();
  handle = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "2" }));
  await migrate(handle.db, { migrationsFolder: "drizzle" });
  const { setupStaff } = await import("../../scripts/ops/staff-setup.ts");
  await setupStaff(handle, { emailDomain: "store.example", accounts: [
    { role: "super_admin", name: "Store administrator", login: "admin" },
    { role: "support", name: "Customer support", login: "support" },
  ] });
}, { timeout: 120000 });
after(async () => { try { await handle?.close(); } finally { await temporary?.stop(); } }, { timeout: 45000 });

test("migration 0035 allows the four new role codes", async () => {
  for (const code of ["store_manager", "order_manager", "marketing", "accountant"])
    assert.equal((await q("SELECT count(*)::int AS n FROM roles WHERE code=$1", [code])).rows[0].n, 1, code);
  await assert.rejects(q("INSERT INTO roles(id,code) VALUES(gen_random_uuid(),'Bad Code!')"), /roles_code_valid/);
});

test("invalid configurations are refused before anything is written", async () => {
  const { addStaff } = await import("../../scripts/ops/staff-add.ts");
  const ok = { role: "marketing", name: "Marketing", login: "marketing" };
  for (const input of [
    { emailDomain: "store.example", accounts: [{ ...ok, role: "root" }] },
    { emailDomain: "store.example", accounts: [ok, ok] },
    { emailDomain: "not a domain", accounts: [ok] },
    { emailDomain: "store.example", accounts: [] },
    { emailDomain: "store.example", accounts: [ok], extra: 1 },
  ]) await assert.rejects(addStaff(handle, input), /Invalid staff configuration/);
  assert.equal((await q("SELECT count(*)::int AS n FROM users")).rows[0].n, 2);
});

test("adds one account per new role, skips existing e-mails, and gives each role its permissions", async () => {
  const { addStaff } = await import("../../scripts/ops/staff-add.ts");
  const before = (await q("SELECT a.password FROM auth_accounts a JOIN users u ON u.id=a.user_id WHERE u.email='support@store.example'")).rows[0].password;
  const supportPerms = await perms("support");
  const config = { emailDomain: "store.example", accounts: [
    { role: "store_manager", name: "Store manager", login: "manager" },
    { role: "order_manager", name: "Order manager", login: "orders" },
    { role: "marketing", name: "Marketing", login: "marketing" },
    { role: "accountant", name: "Accountant", login: "finance" },
    { role: "editor", name: "Content editor", login: "content" },
    { role: "support", name: "Customer support", login: "support" },
  ] };
  const result = await addStaff(handle, config);
  assert.deepEqual(result.created.map(a => [a.role, a.email]), [["store_manager", "manager@store.example"], ["order_manager", "orders@store.example"], ["marketing", "marketing@store.example"], ["accountant", "finance@store.example"], ["editor", "content@store.example"]]);
  assert.deepEqual(result.skipped, ["support@store.example"]);
  assert.equal(new Set(result.created.map(a => a.password)).size, 5);
  for (const account of result.created) {
    assert.match(account.password, /^[A-Za-z0-9_-]{24,}$/);
    const row = (await q("SELECT a.password,ARRAY(SELECT r.code FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=u.id) AS roles FROM users u JOIN auth_accounts a ON a.user_id=u.id AND a.provider_id='credential' WHERE u.email=$1", [account.email])).rows[0];
    assert.deepEqual(row.roles, [account.role]);
    assert.equal(await verifyPassword({ hash: row.password, password: account.password }), true);
  }
  assert.equal((await q("SELECT a.password FROM auth_accounts a JOIN users u ON u.id=a.user_id WHERE u.email='support@store.example'")).rows[0].password, before, "an existing account keeps its password");
  assert.deepEqual(await perms("support"), supportPerms);
  assert.deepEqual(await perms("store_manager"), ["catalog:read", "catalog:write", "content:write", "customers:read", "customers:write", "discounts:write", "exports:create", "inventory:write", "orders:fulfill", "orders:read", "payments:confirm", "payments:refund", "traffic:read"]);
  assert.deepEqual(await perms("order_manager"), ["catalog:read", "inventory:write", "orders:fulfill", "orders:read", "traffic:read"]);
  assert.deepEqual(await perms("marketing"), ["catalog:read", "catalog:write", "content:write", "customers:read", "customers:write", "discounts:write", "orders:read", "traffic:read"]);
  assert.deepEqual(await perms("accountant"), ["customers:read", "exports:create", "orders:read", "payments:confirm", "payments:refund", "traffic:read"]);
  assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action='staff.created'")).rows[0].n, 5);
  const again = await addStaff(handle, config);
  assert.equal(again.created.length, 0); assert.equal(again.skipped.length, 6);
  assert.equal((await q("SELECT count(*)::int AS n FROM users")).rows[0].n, 7);
});
