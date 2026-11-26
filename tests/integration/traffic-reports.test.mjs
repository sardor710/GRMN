// Owner 2026-11-25: Admin ▸ Traffic reports and Admin ▸ Campaign links. A "click" is a visit (its landing);
// campaigns add up to their format and platform. Days, hours and weekdays are Asia/Almaty (UTC+5).
import assert from "node:assert/strict";
import { before, after, beforeEach, test } from "node:test";
import { randomUUID } from "node:crypto";
import { startCatalogFixture } from "./catalog-helpers.mjs";
import { createTrafficReports } from "../../src/server/traffic/reports.ts";
import { createTrafficLinks } from "../../src/server/traffic/links.ts";

let f, reports, links, clock = new Date("2026-12-01T12:00:00Z");
const q = (sql, args = []) => f.q(sql, args);
const RANGE = { from: "2026-11-01", to: "2026-11-30" };
const rejectsWith = (promise, status) => assert.rejects(promise, error => { assert.equal(error.status, status, error.message); return true; });

/** Inserts n visits (one landing view each) at `at` for a source; returns the visit ids. */
async function seed(n, { platform = "Direct", medium = null, campaign = null, at = "2026-11-10T10:00:00Z", os = "Windows", deviceType = "desktop", visitor } = {}) {
  const ids = [];
  for (let i = 0; i < n; i++) {
    const id = randomUUID();
    await q(`INSERT INTO traffic_sessions(id,visitor_id,started_at,last_seen_at,platform,medium,campaign,landing_path,os,device_type)
             VALUES($1,$2,$3,$3,$4,$5,$6,'/',$7,$8)`, [id, visitor ?? randomUUID(), at, platform, medium, campaign, os, deviceType]);
    await q("INSERT INTO traffic_views(id,session_id,occurred_at,path) VALUES($1,$2,$3,'/')", [randomUUID(), id, at]);
    ids.push(id);
  }
  return ids;
}

before(async () => {
  f = await startCatalogFixture({ taxonomy: false });
  reports = createTrafficReports({ pool: f.database.pool, authorize: f.authorize, now: () => clock });
  links = createTrafficLinks({ pool: f.database.pool, authorize: f.authorize, origin: "https://garmin.test" });
}, { timeout: 180000 });
after(async () => { await f?.stop(); }, { timeout: 60000 });
beforeEach(async () => { await q("DELETE FROM traffic_sessions"); await q("DELETE FROM traffic_links"); });

test("campaigns add up to their format and platform; untagged clicks stay under the platform", async () => {
  await seed(200, { platform: "Instagram", medium: "story", campaign: "a" });
  await seed(300, { platform: "Instagram", medium: "post", campaign: "b" });
  await seed(50, { platform: "Instagram", medium: "referral" });
  await seed(20, { platform: "Google", medium: "organic" });
  const { platforms } = await reports.sources(f.admin, RANGE);
  assert.deepEqual(platforms.map(p => [p.platform, p.clicks]), [["Instagram", 550], ["Google", 20]]);
  const ig = platforms[0];
  assert.equal(ig.clicks, ig.mediums.reduce((sum, m) => sum + m.clicks, 0));
  for (const m of ig.mediums) assert.equal(m.clicks, m.campaigns.reduce((sum, c) => sum + c.clicks, 0));
  assert.deepEqual(ig.mediums.map(m => [m.medium, m.clicks]), [["post", 300], ["story", 200], ["referral", 50]]);
  assert.deepEqual(ig.mediums[2].campaigns, [{ campaign: null, clicks: 50 }]);
  assert.equal(ig.visitors, 550);
});

test("summary counts clicks, unique visitors and page views in the range only", async () => {
  const v = randomUUID();
  const [first] = await seed(2, { visitor: v });
  await q("INSERT INTO traffic_views(id,session_id,occurred_at,path) VALUES($1,$2,'2026-11-10T10:05:00Z','/c/x')", [randomUUID(), first]);
  await seed(1, { at: "2026-10-15T10:00:00Z" }); // outside
  const got = await reports.summary(f.admin, RANGE);
  assert.deepEqual({ clicks: got.clicks, visitors: got.visitors, pageViews: got.pageViews }, { clicks: 2, visitors: 1, pageViews: 3 });
});

test("buckets in Asia/Almaty: 23:30 UTC is 04:30 the next day", async () => {
  await seed(1, { at: "2026-11-24T23:30:00Z" });
  const { days } = await reports.timeline(f.admin, { from: "2026-11-24", to: "2026-11-26" });
  assert.deepEqual(days, [{ date: "2026-11-24", clicks: 0, pageViews: 0, visitors: 0 }, { date: "2026-11-25", clicks: 1, pageViews: 1, visitors: 1 }, { date: "2026-11-26", clicks: 0, pageViews: 0, visitors: 0 }]);
  const { cells } = await reports.heatmap(f.admin, RANGE);
  assert.deepEqual(cells, [{ weekday: 3, hour: 4, pageViews: 1 }]);
  // a visit at 20:00 UTC on Nov 30 is Dec 1 in Almaty and falls outside a range ending Nov 30
  await seed(1, { at: "2026-11-30T20:00:00Z" });
  assert.equal((await reports.summary(f.admin, RANGE)).clicks, 1);
});

test("product views merge across locales and keep deleted products by id", async () => {
  const product = (await q("INSERT INTO products(id,public_key,name) VALUES($1,$2,'fēnix 9 Pro') RETURNING id", [randomUUID(), "pk-" + randomUUID()])).rows[0].id;
  const gone = randomUUID();
  const [visit] = await seed(1);
  for (const path of [`/p/${product}`, `/ru/p/${product}`, `/kk/p/${product}`]) await q("INSERT INTO traffic_views(id,session_id,occurred_at,path,product_id) VALUES($1,$2,'2026-11-10T10:00:00Z',$3,$4)", [randomUUID(), visit, path, product]);
  await q("INSERT INTO traffic_views(id,session_id,occurred_at,path,product_id) VALUES($1,$2,'2026-11-10T10:00:00Z','/p/x',$3)", [randomUUID(), visit, gone]);
  const { products } = await reports.products(f.admin, RANGE);
  assert.deepEqual(products, [{ productId: product, name: "fēnix 9 Pro", views: 3, visitors: 1, previousViews: null }, { productId: gone, name: null, views: 1, visitors: 1, previousViews: null }]);
});

test("devices split clicks by OS and device type", async () => {
  await seed(3, { os: "iOS", deviceType: "mobile" });
  await seed(2, { os: "Android", deviceType: "mobile" });
  await seed(1, { os: "Windows", deviceType: "desktop" });
  const result = await reports.devices(f.admin, RANGE);
  assert.deepEqual(result.os, [{ os: "iOS", clicks: 3 }, { os: "Android", clicks: 2 }, { os: "Windows", clicks: 1 }]);
  assert.deepEqual(result.deviceTypes, [{ deviceType: "mobile", clicks: 5 }, { deviceType: "desktop", clicks: 1 }]);
});

test("ranges are validated and reports need orders:read", async () => {
  await rejectsWith(reports.summary(f.admin, { from: "2026-11-30", to: "2026-11-01" }), 400);
  await rejectsWith(reports.summary(f.admin, { from: "2025-01-01", to: "2026-11-30" }), 400);
  await rejectsWith(reports.summary(f.admin, { from: "2026-02-30", to: "2026-03-01" }), 400);
  await rejectsWith(reports.summary(f.admin, { ...RANGE, extra: "1" }), 400);
  await rejectsWith(reports.summary(f.catalogEditor.headers, RANGE), 403);
  await rejectsWith(reports.summary(new Headers(), RANGE), 401);
});

test("campaign links: built URL, clicks only for their own source, format and campaign", async () => {
  const link = await links.create(f.admin, { platform: "Instagram", medium: "story", campaign: "Fenix 9 December!", targetPath: "/p/abc" });
  assert.equal(link.campaign, "fenix-9-december");
  assert.equal(link.url, "https://garmin.test/p/abc?utm_source=instagram&utm_medium=story&utm_campaign=fenix-9-december");
  const other = await links.create(f.admin, { platform: "VK group", medium: "post", campaign: "x", targetPath: "/" });
  assert.equal(other.platform, "Vk-group");
  assert.match(other.url, /utm_source=vk-group&/);
  await seed(4, { platform: "Instagram", medium: "story", campaign: "fenix-9-december" });
  await seed(2, { platform: "Instagram", medium: "post", campaign: "fenix-9-december" });
  await seed(1, { platform: "Vk-group", medium: "post", campaign: "x" });
  const listed = (await links.list(f.admin, RANGE)).links;
  assert.deepEqual(listed.map(l => [l.campaign, l.clicks]).sort(), [["fenix-9-december", 4], ["x", 1]]);
  // creating the same link again returns it instead of failing
  assert.equal((await links.create(f.admin, { platform: "instagram", medium: "story", campaign: "fenix-9-december", targetPath: "/p/abc" })).id, link.id);
  await links.archive(f.admin, { id: link.id });
  assert.deepEqual((await links.list(f.admin, RANGE)).links.map(l => l.id), [other.id]);
});

test("campaign links refuse unsafe targets and need content:write to change", async () => {
  for (const targetPath of ["//evil.com", "https://evil.com/", "/admin/orders", "/api/t", "/\\evil", "p/abc", "/" + "x".repeat(600)]) {
    await rejectsWith(links.create(f.admin, { platform: "Instagram", medium: "story", campaign: "a", targetPath }), 400);
  }
  await rejectsWith(links.create(f.admin, { platform: "Instagram", medium: "story", campaign: "!!!", targetPath: "/" }), 400);
  await rejectsWith(links.create(f.admin, { platform: "Instagram", medium: "story", campaign: "a", targetPath: "/", extra: 1 }), 400);
  await rejectsWith(links.create(f.reader.headers, { platform: "Instagram", medium: "story", campaign: "a", targetPath: "/" }), 403);
  await rejectsWith(links.list(f.catalogEditor.headers, RANGE), 403);
});

// Final review 2026-11-25: one active link per (platform, format, campaign), so a link's clicks are its own.
test("a second link for the same platform, format and campaign is refused with 409", async () => {
  await links.create(f.admin, { platform: "Instagram", medium: "story", campaign: "dup", targetPath: "/p/a" });
  await rejectsWith(links.create(f.admin, { platform: "Instagram", medium: "story", campaign: "dup", targetPath: "/p/b" }), 409);
});

// ---- v2 (owner 2026-11-26): comparison with the previous period, visit quality, pages and audience.
/** One visit with explicit page views (paths) spread `gapSeconds` apart; returns the session id. */
async function visit({ at, paths = ["/"], visitor = randomUUID(), platform = "Direct", landing, locale = "en", browser = "Chrome", referrer = null, productIds = [], gapSeconds = 60 }) {
  const id = randomUUID(), start = new Date(at), last = new Date(start.getTime() + (paths.length - 1) * gapSeconds * 1000);
  await q(`INSERT INTO traffic_sessions(id,visitor_id,started_at,last_seen_at,platform,landing_path,os,device_type,locale,browser,referrer_host,views)
           VALUES($1,$2,$3,$4,$5,$6,'Windows','desktop',$7,$8,$9,$10)`, [id, visitor, start, last, platform, landing ?? paths[0], locale, browser, referrer, paths.length]);
  for (const [i, path] of paths.entries()) await q("INSERT INTO traffic_views(id,session_id,occurred_at,path,product_id,locale) VALUES($1,$2,$3,$4,$5,$6)", [randomUUID(), id, new Date(start.getTime() + i * gapSeconds * 1000), path, productIds[i] ?? null, locale]);
  return id;
}

test("v2 summary: previous period, new vs returning, visit length, pages per visit, single-page share", async () => {
  const loyal = randomUUID();
  await visit({ at: "2026-11-02T10:00:00Z", visitor: loyal });                                     // previous window (Nov 1-7)
  await visit({ at: "2026-11-03T10:00:00Z", paths: ["/", "/a"] });                                 // previous window
  await visit({ at: "2026-11-09T10:00:00Z", visitor: loyal, paths: ["/", "/a", "/b"], gapSeconds: 60 }); // returning, 120 s
  await visit({ at: "2026-11-10T10:00:00Z", paths: ["/"] });                                       // new, single page
  await visit({ at: "2026-11-11T10:00:00Z", paths: ["/", "/c"], gapSeconds: 30 });                 // new, 30 s
  const s = await reports.summary(f.admin, { from: "2026-11-08", to: "2026-11-14" });
  assert.equal(s.clicks, 3); assert.equal(s.visitors, 3); assert.equal(s.pageViews, 6);
  assert.equal(s.newVisitors, 2); assert.equal(s.returningVisitors, 1);
  assert.equal(s.avgVisitSeconds, 75); assert.equal(s.pagesPerVisit, 2); assert.ok(Math.abs(s.singlePageRate - 1 / 3) < 1e-9);
  assert.deepEqual(s.previousRange, { from: "2026-11-01", to: "2026-11-07" });
  assert.equal(s.trackingSince, "2026-11-02");
  assert.equal(s.previous, null, "the previous window starts before tracking began, so there is nothing fair to compare");
  const later = await reports.summary(f.admin, { from: "2026-11-09", to: "2026-11-11" });
  assert.deepEqual(later.previousRange, { from: "2026-11-06", to: "2026-11-08" });
  assert.equal(later.previous.clicks, 0, "a fully tracked previous window with no visits is a real zero");
  // Returning = came back: a visit that is not the visitor's first, even when both visits fall inside the range.
  const both = await reports.summary(f.admin, { from: "2026-11-01", to: "2026-11-30" });
  assert.equal(both.visitors, 4); assert.equal(both.returningVisitors, 1); assert.equal(both.newVisitors, 3);
  const empty = await reports.summary(f.admin, { from: "2026-10-01", to: "2026-10-07" });
  assert.equal(empty.clicks, 0); assert.equal(empty.avgVisitSeconds, null); assert.equal(empty.pagesPerVisit, null); assert.equal(empty.singlePageRate, null);
});

test("v2 Today compares with yesterday up to the same time of day (Almaty)", async () => {
  clock = new Date("2026-11-20T07:00:00Z"); // 12:00 in Almaty
  try {
    await visit({ at: "2026-11-15T05:00:00Z" });       // tracking starts
    await visit({ at: "2026-11-19T05:00:00Z" });       // yesterday 10:00 local: counted
    await visit({ at: "2026-11-19T09:00:00Z" });       // yesterday 14:00 local: after "now", not counted
    await visit({ at: "2026-11-20T04:00:00Z" });       // today 09:00 local
    const s = await reports.summary(f.admin, { from: "2026-11-20", to: "2026-11-20" });
    assert.equal(s.clicks, 1); assert.equal(s.previous.clicks, 1);
    const t = await reports.timeline(f.admin, { from: "2026-11-20", to: "2026-11-20" });
    assert.deepEqual(t.previous, [{ date: "2026-11-19", clicks: 1, pageViews: 1, visitors: 1 }]);
  } finally { clock = new Date("2026-12-01T12:00:00Z"); }
});

test("v2 timeline adds visitors and an aligned previous series; sources and products carry previous counts", async () => {
  const product = (await q("INSERT INTO products(id,public_key,name) VALUES($1,$2,'Compare Watch') RETURNING id", [randomUUID(), "pk-" + randomUUID()])).rows[0].id;
  await visit({ at: "2026-11-01T06:00:00Z", platform: "Instagram" });
  await visit({ at: "2026-11-05T06:00:00Z", platform: "Instagram" });
  await visit({ at: "2026-11-06T06:00:00Z", platform: "Google" });
  await visit({ at: "2026-11-09T06:00:00Z", platform: "Instagram", paths: ["/", "/x"], productIds: [null, product] });
  await visit({ at: "2026-11-06T07:00:00Z", platform: "Google", paths: ["/x", "/x"], productIds: [product, product] });
  const t = await reports.timeline(f.admin, { from: "2026-11-08", to: "2026-11-10" });
  assert.deepEqual(t.days.map(d => [d.date, d.clicks, d.pageViews, d.visitors]), [["2026-11-08", 0, 0, 0], ["2026-11-09", 1, 2, 1], ["2026-11-10", 0, 0, 0]]);
  assert.deepEqual(t.previous.map(d => [d.date, d.clicks]), [["2026-11-05", 1], ["2026-11-06", 2], ["2026-11-07", 0]]);
  const src = await reports.sources(f.admin, { from: "2026-11-08", to: "2026-11-10" });
  assert.deepEqual(src.platforms.map(p => [p.platform, p.clicks, p.previousClicks]), [["Instagram", 1, 1]]);
  const before = await reports.sources(f.admin, { from: "2026-10-30", to: "2026-11-01" });
  assert.equal(before.platforms[0].previousClicks, null, "no comparison before tracking began");
  const prod = await reports.products(f.admin, { from: "2026-11-08", to: "2026-11-10" });
  assert.deepEqual(prod.products.map(r => [r.name, r.views, r.previousViews]), [["Compare Watch", 1, 2]]);
});

test("v2 pages: landing pages with single-page share and most viewed pages with product names", async () => {
  const productId = (await q("INSERT INTO products(id,public_key,name) VALUES($1,$2,'Landing Watch') RETURNING id", [randomUUID(), "pk-" + randomUUID()])).rows[0].id;
  await visit({ at: "2026-11-10T06:00:00Z", paths: ["/en"] });
  await visit({ at: "2026-11-10T07:00:00Z", paths: ["/en", "/en/p/1"], productIds: [null, productId] });
  await visit({ at: "2026-11-10T08:00:00Z", paths: ["/en/p/1"], productIds: [productId] });
  const p = await reports.pages(f.admin, RANGE);
  assert.deepEqual(p.landing.map(r => [r.path, r.visits, r.singlePageRate, r.productName]), [["/en", 2, 0.5, null], ["/en/p/1", 1, 1, "Landing Watch"]]);
  assert.deepEqual(p.pages.map(r => [r.path, r.views, r.visitors]), [["/en", 2, 2], ["/en/p/1", 2, 2]]);
  assert.equal(p.pages.find(r => r.path === "/en/p/1").productName, "Landing Watch");
  assert.equal(p.pages.find(r => r.path === "/en").productName, null);
});

test("v2 audience: languages, browsers and referring sites", async () => {
  await visit({ at: "2026-11-10T06:00:00Z", locale: "ru", browser: "Safari", referrer: "instagram.com" });
  await visit({ at: "2026-11-10T07:00:00Z", locale: "ru", browser: "Chrome", referrer: "instagram.com" });
  await visit({ at: "2026-11-10T08:00:00Z", locale: "en", browser: "Chrome" });
  await visit({ at: "2026-11-10T09:00:00Z", locale: "en", browser: "Chrome", referrer: "l.instagram.com" });
  await visit({ at: "2026-11-10T10:00:00Z", locale: "en", browser: "Chrome", referrer: "www.google.com" });
  const a = await reports.audience(f.admin, RANGE);
  assert.deepEqual(a.languages, [{ locale: "en", clicks: 3 }, { locale: "ru", clicks: 2 }]);
  assert.deepEqual(a.browsers, [{ browser: "Chrome", clicks: 4 }, { browser: "Safari", clicks: 1 }]);
  assert.deepEqual(a.referrers, [{ host: "instagram.com", clicks: 3 }, { host: "google.com", clicks: 1 }], "l./www./m. prefixes fold into one site");
  await assert.rejects(reports.audience(new Headers(), RANGE));
  await assert.rejects(reports.pages(new Headers(), RANGE));
});
