// Plan docs/plans/2026-12-15-staff-login-logs-client-activity-xl.md, M3: page views credited to the signed-in client,
// and the Client activity report (logins and pages per client for a range; everyone else under USER).
import assert from "node:assert/strict";
import { before, after, beforeEach, test } from "node:test";
import { randomUUID } from "node:crypto";
import { startCatalogFixture } from "./catalog-helpers.mjs";
import { AuthFailure } from "../../src/server/auth/config.ts";
import { createTrafficCollector, visitorOf } from "../../src/server/traffic/collect.ts";
import { createClientActivityReports } from "../../src/server/traffic/client-activity.ts";
import { createClientActivityHandler } from "../../src/server/traffic/client-activity-runtime.ts";

const BASE = "https://garmin.test";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
let f, collector, reports, handle, allow = true;
const q = (sql, args = []) => f.q(sql, args);
const beacon = (path, extra = {}) => JSON.stringify({ v: 1, url: BASE + path, referrer: "", ...extra });
// The collector is told who is signed in by a header, so these tests do not need real cookies.
const asVisitor = who => new Headers({ "user-agent": CHROME, ...(who ? { "x-test-who": who } : {}) });
const day = "2026-03-10", range = `from=${day}&to=${day}`;
async function client(name) {
  const id = randomUUID();
  await q("INSERT INTO users(id,name,email) VALUES($1,$2,$3)", [id, name, `${name.toLowerCase().replace(/\W+/g, "")}-${id.slice(0, 4)}@example.invalid`]);
  return id;
}
/** Seeds one visit with views at the given instants (user_id null = anonymous). */
async function seedVisit(views, visitor = randomUUID()) {
  const sid = randomUUID();
  await q("INSERT INTO traffic_sessions(id,visitor_id,platform,landing_path,os,device_type) VALUES($1,$2,'Direct','/','Windows','desktop')", [sid, visitor]);
  for (const v of views) await q("INSERT INTO traffic_views(id,session_id,path,product_id,user_id,occurred_at) VALUES($1,$2,$3,$4,$5,$6::timestamptz)", [randomUUID(), sid, v.path ?? "/", v.productId ?? null, v.userId ?? null, v.at]);
  return sid;
}
const login = (userId, at, kind = "client") => q("INSERT INTO login_events(user_id,email,account_kind,outcome,occurred_at) VALUES($1,'x@example.invalid',$2,'success',$3::timestamptz)", [userId, kind, at]);
const summary = async (query = range) => (await (await handle(new Request(`${BASE}/api/admin/client-activity?view=summary&${query}`))).json());
const pages = async (client, query = range) => handle(new Request(`${BASE}/api/admin/client-activity?view=pages&${query}&client=${client}`));

before(async () => {
  f = await startCatalogFixture({ taxonomy: false });
  collector = createTrafficCollector({
    pool: f.database.pool, ownHost: "garmin.test",
    resolveVisitor: async headers => { const who = headers.get("x-test-who"); return who === "staff" ? { staff: true, userId: null } : { staff: false, userId: who }; },
  });
  reports = createClientActivityReports({ pool: f.database.pool, authorize: async () => { if (!allow) throw new AuthFailure("FORBIDDEN", 403, "Permission is required"); return { userId: "u", permissions: ["customers:read"] }; } });
  handle = createClientActivityHandler({ reports, baseURL: BASE });
}, { timeout: 180000 });
after(async () => { await f?.stop(); }, { timeout: 60000 });
beforeEach(async () => { allow = true; await q("DELETE FROM traffic_sessions"); await q("DELETE FROM login_events"); });

test("view while signed in as a client is stored with that user_id", async () => {
  const id = await client("Aida");
  await collector.collect(asVisitor(id), beacon("/ru/p/abc"), {});
  assert.equal((await q("SELECT user_id FROM traffic_views")).rows[0].user_id, id);
});

test("view while anonymous stores user_id null", async () => {
  await collector.collect(asVisitor(), beacon("/"), {});
  assert.equal((await q("SELECT user_id FROM traffic_views")).rows[0].user_id, null);
});

test("an earlier anonymous view in the same visit is not reassigned after sign-in", async () => {
  const id = await client("Bolat");
  const first = await collector.collect(asVisitor(), beacon("/"), {});
  await collector.collect(asVisitor(id), beacon("/c/watches", { referrer: BASE + "/" }), first.setCookies);
  const rows = (await q("SELECT path, user_id FROM traffic_views ORDER BY occurred_at")).rows;
  assert.deepEqual(rows.map(r => [r.path, r.user_id]), [["/", null], ["/c/watches", id]]);
  assert.equal((await q("SELECT count(*)::int AS n FROM traffic_sessions")).rows[0].n, 1);
});

test("staff views are still not stored, and no IP column exists on traffic rows", async () => {
  const result = await collector.collect(asVisitor("staff"), beacon("/"), {});
  assert.equal(result.stored, false);
  const columns = (await q("SELECT column_name FROM information_schema.columns WHERE table_name IN ('traffic_views','traffic_sessions')")).rows.map(r => r.column_name);
  assert.ok(!columns.some(c => /(^|_)ip(_|$)/.test(c)), columns.join(","));
});

test("visitorOf maps a session identity: staff never carry a client id, clients do, nobody is anonymous", () => {
  assert.deepEqual(visitorOf(null), { staff: false, userId: null });
  assert.deepEqual(visitorOf({ id: "c1", staff: false }), { staff: false, userId: "c1" });
  assert.deepEqual(visitorOf({ id: "s1", staff: true }), { staff: true, userId: null });
});

test("summary counts logins and page views per client for the range", async () => {
  const a = await client("Aida"), b = await client("Bolat");
  const product = (await q("INSERT INTO products(id,public_key,name) VALUES($1,$2,'Venu 4') RETURNING id", [randomUUID(), "pk-" + randomUUID()])).rows[0].id;
  await seedVisit([{ userId: a, at: `${day}T10:00:00+05` }, { userId: a, path: `/p/${product}`, productId: product, at: `${day}T10:05:00+05` }, { userId: a, at: `${day}T10:06:00+05` }]);
  await seedVisit([{ userId: b, at: `${day}T11:00:00+05` }]);
  await login(a, `${day}T09:59:00+05`); await login(a, `${day}T15:00:00+05`); await login(b, `${day}T10:59:00+05`);
  const { clients } = await summary();
  const [first, second] = clients;
  assert.deepEqual({ name: first.name, logins: first.logins, pageViews: first.pageViews, productViews: first.productViews }, { name: "Aida", logins: 2, pageViews: 3, productViews: 1 });
  assert.deepEqual({ name: second.name, logins: second.logins, pageViews: second.pageViews }, { name: "Bolat", logins: 1, pageViews: 1 });
  assert.equal(new Date(first.lastSeenAt).toISOString(), new Date(`${day}T15:00:00+05:00`).toISOString());
});

test("a client with logins and no views is listed; a staff login is not", async () => {
  const a = await client("Dana"), s = await client("Staffer");
  await login(a, `${day}T12:00:00+05`); await login(s, `${day}T12:00:00+05`, "staff");
  const { clients } = await summary();
  assert.deepEqual(clients.map(c => [c.name, c.logins, c.pageViews]), [["Dana", 1, 0]]);
});

test("USER row counts anonymous visits, visitors and page views", async () => {
  const shared = randomUUID();
  await seedVisit([{ at: `${day}T10:00:00+05` }, { at: `${day}T10:01:00+05` }], shared);
  await seedVisit([{ at: `${day}T13:00:00+05`, productId: null }], shared);
  await seedVisit([{ at: `${day}T14:00:00+05` }]);
  const { anonymous } = await summary();
  assert.deepEqual(anonymous, { visits: 3, visitors: 2, pageViews: 4, productViews: 0 });
});

test("a deleted client's views move under USER and the totals still add up", async () => {
  const gone = await client("Gone"), kept = await client("Kept");
  await seedVisit([{ userId: gone, at: `${day}T10:00:00+05` }, { userId: kept, at: `${day}T10:01:00+05` }, { at: `${day}T10:02:00+05` }]);
  await q("DELETE FROM users WHERE id=$1", [gone]);
  const { clients, anonymous } = await summary();
  assert.deepEqual(clients.map(c => c.name), ["Kept"]);
  assert.equal(anonymous.pageViews + clients.reduce((n, c) => n + c.pageViews, 0), 3);
});

test("range uses whole Asia/Almaty days, to inclusive", async () => {
  const a = await client("Edge");
  await seedVisit([
    { userId: a, path: "/in-start", at: "2026-03-10T00:00:00+05" }, { userId: a, path: "/in-end", at: "2026-03-10T23:59:59+05" },
    { userId: a, path: "/before", at: "2026-03-09T23:59:59+05" }, { userId: a, path: "/after", at: "2026-03-11T00:00:00+05" },
  ]);
  assert.equal((await summary()).clients[0].pageViews, 2);
  assert.equal((await summary("from=2026-03-09&to=2026-03-11")).clients[0].pageViews, 4);
});

test("empty range returns zeros and the USER row", async () => {
  assert.deepEqual(await summary("from=2020-01-01&to=2020-01-02"), { range: { from: "2020-01-01", to: "2020-01-02" }, clients: [], anonymous: { visits: 0, visitors: 0, pageViews: 0, productViews: 0 } });
});

test("pages view returns newest first, marks product pages, caps at 500", async () => {
  const a = await client("Pager");
  const product = (await q("INSERT INTO products(id,public_key,name) VALUES($1,$2,'Fenix 9') RETURNING id", [randomUUID(), "pk-" + randomUUID()])).rows[0].id;
  await seedVisit([{ userId: a, path: "/", at: `${day}T10:00:00+05` }, { userId: a, path: `/p/${product}`, productId: product, at: `${day}T10:30:00+05` }]);
  const body = await (await pages(a)).json();
  assert.deepEqual(body.pages.map(p => [p.path, p.productName]), [[`/p/${product}`, "Fenix 9"], ["/", null]]);
  assert.equal(body.truncated, false);
  await q("INSERT INTO traffic_views(id,session_id,path,user_id,occurred_at) SELECT gen_random_uuid(), (SELECT id FROM traffic_sessions LIMIT 1), '/bulk', $1, $2::timestamptz + (g || ' seconds')::interval FROM generate_series(1,600) g", [a, `${day}T12:00:00+05`]);
  const big = await (await pages(a)).json();
  assert.equal(big.pages.length, 500);
  assert.equal(big.truncated, true);
});

test("pages view for USER lists anonymous views only", async () => {
  const a = await client("Mix");
  await seedVisit([{ userId: a, path: "/mine", at: `${day}T10:00:00+05` }, { path: "/anon", at: `${day}T10:01:00+05` }]);
  const body = await (await pages("user")).json();
  assert.deepEqual(body.pages.map(p => p.path), ["/anon"]);
});

test("route: 403 without customers:read, 400 on bad client param or unknown view", async () => {
  allow = false;
  assert.equal((await handle(new Request(`${BASE}/api/admin/client-activity?view=summary&${range}`))).status, 403);
  allow = true;
  assert.equal((await pages("not-a-uuid")).status, 400);
  assert.equal((await handle(new Request(`${BASE}/api/admin/client-activity?view=other&${range}`))).status, 400);
  assert.equal((await handle(new Request(`${BASE}/api/admin/client-activity?view=summary&${range}&extra=1`))).status, 400);
  assert.equal((await handle(new Request(`${BASE}/api/admin/client-activity?view=summary&${range}`, { method: "POST" }))).status, 405);
});
