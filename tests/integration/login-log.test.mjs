// Plan docs/plans/2026-12-15-staff-login-logs-client-activity-xl.md, M1: the login log.
// Staff sign-in successes and failures, client sign-in successes, truncation, fail-open writes, 13-month prune.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { hashPassword } from "better-auth/crypto";
import { createOTP } from "@better-auth/utils/otp";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { parseAuthConfig } from "../../src/server/auth/config.ts";
import { createAuthFoundation } from "../../src/server/auth/http.ts";
import { bootstrapFirstStaff } from "../../src/server/auth/bootstrap.ts";

let temporary, database, foundation, login;
const config = parseAuthConfig({ AUTH_ENABLED: "1", AUTH_SECRET: randomBytes(32).toString("hex"), AUTH_BASE_URL: "http://localhost:3000", AUTH_TRUSTED_IP_HEADER: "x-grmn-client-ip", NODE_ENV: "test" });
const password = randomBytes(24).toString("base64url");
const q = (sql, args = []) => database.pool.query(sql, args);
const events = async (where = "true", args = []) => (await q(`SELECT * FROM login_events WHERE ${where} ORDER BY occurred_at, id`, args)).rows;
async function signIn(email, pass, ip = "203.0.113.7") {
  return foundation.handleRequest(new Request(config.baseURL + "/api/auth/sign-in/email", {
    method: "POST",
    headers: { origin: config.baseURL, "content-type": "application/json", "x-grmn-client-ip": ip, "user-agent": "LoginLogTest/1.0" },
    body: JSON.stringify({ email, password: pass }),
  }));
}
async function addStaff(role, email) {
  const id = randomUUID();
  await q("INSERT INTO users(id,name,email) VALUES($1,'Synthetic staff',$2)", [id, email]);
  await q("INSERT INTO auth_accounts(id,user_id,account_id,provider_id,password) VALUES($1,$2,$2::uuid::text,'credential',$3)", [randomUUID(), id, await hashPassword(password)]);
  await q("INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE code=$2", [id, role]);
  return id;
}

before(async () => {
  temporary = await startTemporaryPostgres();
  database = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "5" }));
  const migration = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "1", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
  try { await migrate(migration.db, { migrationsFolder: "drizzle" }); } finally { await migration.close(); }
  foundation = createAuthFoundation({ database, config });
  await bootstrapFirstStaff(database, { name: "Synthetic root", email: "root@example.invalid", password: randomBytes(24).toString("base64url") });
  login = await import("../../src/server/auth/login-log.ts");
}, { timeout: 120000 });
after(async () => { try { await database?.close(); } finally { await temporary?.stop(); } }, { timeout: 45000 });

test("staff sign-in success is logged with user, ip and outcome success", async () => {
  const id = await addStaff("support", "support@example.invalid");
  assert.equal((await signIn("support@example.invalid", password)).status, 200);
  const [row] = await events("user_id=$1", [id]);
  assert.equal(row.outcome, "success");
  assert.equal(row.account_kind, "staff");
  assert.equal(row.email, "support@example.invalid");
  assert.equal(row.ip, "203.0.113.7");
  assert.equal(row.user_agent, "LoginLogTest/1.0");
  assert.equal(row.failure_reason, null);
});

test("wrong password logs a failure with the attempted email and a reason", async () => {
  const id = await addStaff("editor", "editor@example.invalid");
  const response = await signIn("editor@example.invalid", "x".repeat(20), "198.51.100.9");
  assert.notEqual(response.status, 200);
  const [row] = await events("user_id=$1", [id]);
  assert.equal(row.outcome, "failure");
  assert.equal(row.account_kind, "staff");
  assert.equal(row.email, "editor@example.invalid");
  assert.equal(row.ip, "198.51.100.9");
  assert.ok(row.failure_reason && row.failure_reason.length <= 80);
});

test("unknown email logs account_kind unknown with user_id null", async () => {
  assert.notEqual((await signIn("nobody@example.invalid", "y".repeat(20))).status, 200);
  const [row] = await events("email=$1", ["nobody@example.invalid"]);
  assert.equal(row.account_kind, "unknown");
  assert.equal(row.user_id, null);
  assert.equal(row.outcome, "failure");
});

test("a client phone sign-up is logged as account_kind client; a bare createSession call is not a sign-in", async () => {
  const phoneFoundation = createAuthFoundation({ database, config, testCode: "1234" }), jar = new Map(), phone = "+77001234567";
  const step = async (path, body) => {
    const headers = new Headers({ origin: config.baseURL, "content-type": "application/json", "x-grmn-client-ip": "203.0.113.31", "user-agent": "ClientTest/1.0", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") });
    const response = await phoneFoundation.handleRequest(new Request(config.baseURL + "/api/auth" + path, { method: "POST", headers, body: JSON.stringify(body) }));
    for (const cookie of response.headers.getSetCookie()) { const [pair] = cookie.split(";"), at = pair.indexOf("="); jar.set(pair.slice(0, at), pair.slice(at + 1)); }
    return { response, body: await response.clone().json().catch(() => null) };
  };
  const sent = await step("/grmn/phone/send", { phoneNumber: phone });
  assert.equal(sent.response.status, 200, JSON.stringify(sent.body));
  assert.equal((await step("/grmn/phone/verify", { phoneNumber: phone, challengeId: sent.body.challengeId, code: "1234" })).response.status, 200);
  const done = await step("/grmn/phone/complete", { name: "Synthetic Shopper", email: "new-client@example.invalid", phoneNumber: phone });
  assert.equal(done.response.status, 200, JSON.stringify(done.body));
  const [row] = await events("email=$1", ["new-client@example.invalid"]);
  assert.equal(row.account_kind, "client");
  assert.equal(row.outcome, "success");
  assert.equal(row.ip, "203.0.113.31");
  const bare = randomUUID();
  await q("INSERT INTO users(id,name,email) VALUES($1,'Bare','bare@example.invalid')", [bare]);
  await (await foundation.auth.$context).internalAdapter.createSession(bare);
  assert.equal((await events("user_id=$1", [bare])).length, 0);
});

test("a 5000-character email is truncated to 254 and recording does not throw", async () => {
  await login.recordLoginEvent(database.pool, { userId: null, email: "a".repeat(5000) + "@example.invalid", outcome: "failure", failureReason: "r".repeat(500), ip: "203.0.113.1", userAgent: "u".repeat(900) });
  const [row] = await events("email LIKE 'aaaa%'");
  assert.equal(row.email.length, 254);
  assert.equal(row.failure_reason.length, 80);
  assert.equal(row.user_agent.length, 300);
});

test("login-log write failure does not block sign-in", async (t) => {
  const quiet = t.mock.method(console, "error", () => {});
  const broken = { query: async () => { throw new Error("database is down"); } };
  await assert.doesNotReject(login.recordLoginEvent(broken, { userId: null, email: null, outcome: "failure", failureReason: null, ip: null, userAgent: null }));
  assert.ok(quiet.mock.callCount() >= 1, "the failure is written to the server log, not swallowed silently");
});

test("pruneLoginEvents removes rows older than 13 months and keeps newer ones", async () => {
  await q("INSERT INTO login_events(account_kind,outcome,email,occurred_at) VALUES('staff','success','old@example.invalid', now() - interval '14 months'), ('staff','success','recent@example.invalid', now() - interval '12 months')");
  const { deleted } = await login.pruneLoginEvents(database.pool);
  assert.ok(deleted >= 1);
  assert.equal((await events("email=$1", ["old@example.invalid"])).length, 0);
  assert.equal((await events("email=$1", ["recent@example.invalid"])).length, 1);
});

// Review finding (2026-12-15): with MFA the password step must not count as a sign-in; only the completed MFA step does.
function decodeBase32(value) {
  let bits = 0, buffer = 0; const bytes = [];
  for (const c of value.toUpperCase().replace(/=+$/, "")) { buffer = (buffer << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c); bits += 5; if (bits >= 8) { bits -= 8; bytes.push((buffer >> bits) & 255); } }
  return new Uint8Array(bytes);
}
async function call(jar, path, body, ip = "203.0.113.20") {
  const headers = new Headers({ origin: config.baseURL, "content-type": "application/json", "x-grmn-client-ip": ip, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") });
  const response = await foundation.handleRequest(new Request(config.baseURL + "/api/auth" + path, { method: "POST", headers, body: JSON.stringify(body) }));
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(";"), at = pair.indexOf("="), name = pair.slice(0, at), value = pair.slice(at + 1);
    if (!value || /Max-Age=0/i.test(cookie)) jar.delete(name); else jar.set(name, value);
  }
  return response;
}
test("MFA staff: password step logs nothing, a wrong code logs one failure, the right code logs exactly one success", async () => {
  const email = "mfa-flow@example.invalid", id = await addStaff("super_admin", email), enrol = new Map();
  assert.equal((await call(enrol, "/sign-in/email", { email, password })).status, 200);
  const enable = await call(enrol, "/two-factor/enable", { password });
  assert.equal(enable.status, 200);
  const secret = new URL((await enable.json()).totpURI).searchParams.get("secret");
  assert.equal((await call(enrol, "/two-factor/verify-totp", { code: await createOTP(decodeBase32(secret)).totp() })).status, 200);
  await q("DELETE FROM login_events WHERE user_id=$1", [id]);

  const jar = new Map();
  assert.equal((await call(jar, "/sign-in/email", { email, password }, "203.0.113.21")).status, 200);
  assert.equal((await events("user_id=$1", [id])).length, 0, "the password step alone is not a sign-in");
  assert.notEqual((await call(jar, "/two-factor/verify-totp", { code: "000000" }, "203.0.113.21")).status, 200);
  assert.deepEqual((await events("user_id=$1", [id])).map(r => r.outcome), ["failure"]);
  assert.equal((await call(jar, "/two-factor/verify-totp", { code: await createOTP(decodeBase32(secret)).totp() }, "203.0.113.21")).status, 200);
  assert.deepEqual((await events("user_id=$1", [id])).map(r => r.outcome), ["failure", "success"]);
  assert.equal((await events("user_id=$1 AND outcome='success'", [id]))[0].ip, "203.0.113.21");
});

test("only sign-in paths count as logins; enabling MFA does not, and a client's failed password is not stored", async () => {
  const email = "path-check@example.invalid", id = await addStaff("support", email), jar = new Map();
  assert.equal((await call(jar, "/sign-in/email", { email, password })).status, 200);
  const before = (await events("user_id=$1", [id])).length;
  assert.equal(before, 1);
  assert.equal((await call(jar, "/two-factor/enable", { password })).status, 200);
  assert.equal((await events("user_id=$1", [id])).length, before, "enabling MFA is not a sign-in");
  const client = randomUUID();
  await q("INSERT INTO users(id,name,email) VALUES($1,'Shopper','shopper-fail@example.invalid')", [client]);
  await signIn("shopper-fail@example.invalid", "z".repeat(20));
  assert.equal((await events("user_id=$1", [client])).length, 0, "failed attempts are stored for staff and unknown accounts only");
});

test("an email field that is not an email is not stored verbatim", async () => {
  await login.recordLoginEvent(database.pool, { userId: null, email: "hunter2 my password", outcome: "failure", failureReason: "INVALID_EMAIL", ip: null, userAgent: null });
  const rows = await events("failure_reason='INVALID_EMAIL' AND ip IS NULL");
  assert.equal(rows.at(-1).email, null);
});
