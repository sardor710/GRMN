// Plan docs/plans/2026-12-15-staff-login-logs-client-activity-xl.md, M2: the Logs page API is super_admin only.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { parseAuthConfig } from "../../src/server/auth/config.ts";
import { createAuthFoundation } from "../../src/server/auth/http.ts";
import { bootstrapFirstStaff } from "../../src/server/auth/bootstrap.ts";
import { requireSuperAdmin } from "../../src/server/auth/principal.ts";

let temporary, database, foundation, handle, headersBy = {}, ids = {};
const config = parseAuthConfig({ AUTH_ENABLED: "1", AUTH_SECRET: randomBytes(32).toString("hex"), AUTH_BASE_URL: "http://localhost:3000", AUTH_TRUSTED_IP_HEADER: "x-grmn-client-ip", NODE_ENV: "test" });
const q = (sql, args = []) => database.pool.query(sql, args);
const today = new Date().toISOString().slice(0, 10);
async function admitted(id) {
  await q("UPDATE users SET two_factor_enabled=true WHERE id=$1", [id]);
  await q("INSERT INTO auth_two_factors(id,user_id,secret,backup_codes,verified) VALUES($1,$2,'synthetic-proof-fixture','synthetic-proof-fixture',true)", [randomUUID(), id]);
  const session = await (await foundation.auth.$context).internalAdapter.createSession(id);
  await q("INSERT INTO staff_session_grants(session_id,user_id,method) VALUES($1,$2,'totp')", [session.id, id]);
  return new Headers({ cookie: `grmn-auth.session_token=${encodeURIComponent(session.token + "." + createHmac("sha256", config.secret).update(session.token).digest("base64"))}` });
}
async function addStaff(role, email, name) {
  const id = randomUUID();
  await q("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [id, name, email]);
  await q("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2", [id, role]);
  ids[role] = id; headersBy[role] = await admitted(id);
}
const get = (query, headers) => handle(new Request(`${config.baseURL}/api/admin/logs?${query}`, { headers: new Headers(headers ?? []) }));
const range = `from=${today}&to=${today}`;

before(async () => {
  temporary = await startTemporaryPostgres();
  database = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "5" }));
  const migration = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "1", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
  try { await migrate(migration.db, { migrationsFolder: "drizzle" }); } finally { await migration.close(); }
  foundation = createAuthFoundation({ database, config });
  const root = await bootstrapFirstStaff(database, { name: "Root Admin", email: "root@example.invalid", password: randomBytes(24).toString("base64url") });
  ids.super_admin = root.userId; headersBy.super_admin = await admitted(root.userId);
  for (const role of ["owner", "editor", "product_manager", "support"]) await addStaff(role, `${role}@example.invalid`, `Synthetic ${role}`);
  const { createLoginLogReports } = await import("../../src/server/logs/login-log-reports.ts");
  const { createLogsHandler } = await import("../../src/server/logs/runtime.ts");
  const reports = createLoginLogReports({ pool: database.pool, authorize: headers => requireSuperAdmin(foundation, headers) });
  handle = createLogsHandler({ reports, baseURL: config.baseURL });
  // Test sessions above each logged a success; start the log from a clean slate.
  await q("DELETE FROM login_events");
  // 60 staff successes for support, one failure for editor, one unknown, one client success (must not be listed).
  for (let i = 0; i < 60; i++) await q("INSERT INTO login_events(user_id,email,account_kind,outcome,ip,user_agent,occurred_at) VALUES($1,'support@example.invalid','staff','success','203.0.113.5','UA',now() - ($2 || ' seconds')::interval)", [ids.support, String(i + 10)]);
  await q("INSERT INTO login_events(user_id,email,account_kind,outcome,failure_reason,ip,user_agent) VALUES($1,'editor@example.invalid','staff','failure','INVALID_EMAIL_OR_PASSWORD','198.51.100.2','UA')", [ids.editor]);
  await q("INSERT INTO login_events(email,account_kind,outcome,failure_reason,ip) VALUES('ghost@example.invalid','unknown','failure','INVALID_EMAIL_OR_PASSWORD','192.0.2.44')");
  const client = randomUUID();
  await q("INSERT INTO users(id,name,email) VALUES($1,'Shopper','shopper@example.invalid')", [client]);
  await q("INSERT INTO login_events(user_id,email,account_kind,outcome,ip) VALUES($1,'shopper@example.invalid','client','success','203.0.113.77')", [client]);
}, { timeout: 120000 });
after(async () => { try { await database?.close(); } finally { await temporary?.stop(); } }, { timeout: 45000 });

test("logs API returns 401 signed out", async () => {
  assert.equal((await get(range)).status, 401);
});

for (const role of ["owner", "editor", "product_manager", "support"]) {
  test(`logs API returns 403 for ${role}`, async () => {
    assert.equal((await get(range, headersBy[role])).status, 403);
  });
}

test("logs API returns 200 for super_admin, rows hold name, email, roles, ip, user agent, outcome, newest first", async () => {
  const response = await get(range, headersBy.super_admin);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.pageSize, 50);
  assert.equal(body.total, 62);
  assert.equal(body.rows.length, 50);
  const times = body.rows.map(r => Date.parse(r.occurredAt));
  assert.deepEqual([...times].sort((a, b) => b - a), times);
  const failure = (await (await get(`${range}&outcome=failure`, headersBy.super_admin)).json()).rows.find(r => r.email === "editor@example.invalid");
  assert.deepEqual({ name: failure.name, roles: failure.roles, ip: failure.ip, userAgent: failure.userAgent, outcome: failure.outcome, failureReason: failure.failureReason },
    { name: "Synthetic editor", roles: ["editor"], ip: "198.51.100.2", userAgent: "UA", outcome: "failure", failureReason: "INVALID_EMAIL_OR_PASSWORD" });
});

test("client successes are not listed; unknown-account failures are", async () => {
  const rows = (await (await get(`${range}&page=2`, headersBy.super_admin)).json()).rows;
  const all = [...(await (await get(range, headersBy.super_admin)).json()).rows, ...rows];
  assert.ok(!all.some(r => r.email === "shopper@example.invalid"));
  const ghost = all.find(r => r.email === "ghost@example.invalid");
  assert.equal(ghost.userId, null);
  assert.equal(ghost.name, null);
});

test("account filter, outcome filter and date range narrow the rows; page 2 holds the rest", async () => {
  const byAccount = await (await get(`${range}&account=${ids.editor}`, headersBy.super_admin)).json();
  assert.equal(byAccount.total, 1);
  const failures = await (await get(`${range}&outcome=failure`, headersBy.super_admin)).json();
  assert.equal(failures.total, 2);
  const page2 = await (await get(`${range}&page=2`, headersBy.super_admin)).json();
  assert.equal(page2.rows.length, 12);
  const past = await (await get("from=2020-01-01&to=2020-01-02", headersBy.super_admin)).json();
  assert.deepEqual({ total: past.total, rows: past.rows }, { total: 0, rows: [] });
});

test("bad query params (unknown key, bad uuid, bad date, bad page) return 400", async () => {
  for (const bad of [`${range}&extra=1`, `${range}&account=nope`, "from=2026-13-40&to=2026-13-41", `${range}&page=0`, `${range}&outcome=maybe`, range + "&page=1&page=2", "from=" + today])
    assert.equal((await get(bad, headersBy.super_admin)).status, 400, bad);
});

test("a wrong MFA code is logged as a failure for that staff member", async () => {
  const password = randomBytes(24).toString("base64url"), id = randomUUID(), email = "mfa@example.invalid";
  await q("INSERT INTO users(id,name,email) VALUES($1,'Synthetic mfa',$2)", [id, email]);
  await q("INSERT INTO auth_accounts(id,user_id,account_id,provider_id,password) VALUES($1,$2,$2::uuid::text,'credential',$3)", [randomUUID(), id, await hashPassword(password)]);
  await q("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code='support'", [id]);
  const jar = new Map();
  const call = async (path, body, ip) => {
    const headers = new Headers({ origin: config.baseURL, "content-type": "application/json", "x-grmn-client-ip": ip, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") });
    const response = await foundation.handleRequest(new Request(config.baseURL + "/api/auth" + path, { method: "POST", headers, body: JSON.stringify(body) }));
    for (const cookie of response.headers.getSetCookie()) { const [pair] = cookie.split(";"), at = pair.indexOf("="); jar.set(pair.slice(0, at), pair.slice(at + 1)); }
    return response;
  };
  assert.equal((await call("/sign-in/email", { email, password }, "203.0.113.50")).status, 200);
  assert.equal((await call("/two-factor/enable", { password }, "203.0.113.50")).status, 200);
  const response = await call("/two-factor/verify-totp", { code: "000000" }, "203.0.113.51");
  assert.notEqual(response.status, 200);
  const [row] = (await q("SELECT * FROM login_events WHERE user_id=$1 AND outcome='failure'", [id])).rows;
  assert.ok(row, "the wrong code is logged");
  assert.equal(row.ip, "203.0.113.51");
  assert.equal(row.account_kind, "staff");
});
