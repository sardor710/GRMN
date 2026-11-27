// Owner 2026-11-27 (plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md, M4): customer groups in Admin ▸ Clients.
// Automatic groups match paid, real (not demo), not cancelled/refunded orders by total spent, items bought, products bought
// and an optional period; any group also takes manual members, who stay until removed. Promo codes restricted to customers
// accept a direct customer link or membership of a linked group.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { startCatalogFixture } from "./catalog-helpers.mjs";
import { listGroupMembers, isPromotionCustomer } from "../../src/server/customers/groups.ts";
import { createCustomerGroupsAdmin } from "../../src/server/customers/groups-admin.ts";

let f, admin, serial = 0, fenix, band;
const q = (sql, args = []) => f.q(sql, args);
async function customer(name) {
  const id = randomUUID(), n = ++serial;
  await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,$2,$3,$4,true)", [id, name, `group-${n}@example.invalid`, "+7705100" + String(n).padStart(4, "0")]);
  return id;
}
async function product(name) {
  const id = randomUUID(), variant = randomUUID(), n = ++serial;
  await q("INSERT INTO products(id,public_key,name,status) VALUES($1,$2,$3,'published')", [id, "group-fixture-" + n, name]);
  await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,$3,'Base',true,'active')", [variant, id, "GROUP-SKU-" + n]);
  return { id, variant };
}
// One order with one line. mode/payment/status default to a real paid order.
async function order(userId, { item, quantity = 1, totalMinor, mode = "live", payment = "paid", status = "confirmed", daysAgo = 1 }) {
  // Lines go in the same transaction: the order snapshot is sealed at commit.
  const id = randomUUID(), client = await f.database.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`INSERT INTO orders(id,user_id,contact_name,data_quality,total_minor,payment_mode,payment_status,order_status,placed_at)
      VALUES($1,$2,'Group buyer','legacy_incomplete',$3,$4,$5,$6,clock_timestamp()-make_interval(days=>$7))`, [id, userId, totalMinor, mode, payment, status, daysAgo]);
    await client.query(`INSERT INTO order_items(id,order_id,product_id,variant_id,name,quantity,unit_price_minor,discount_minor,tax_minor,total_minor)
      VALUES($1,$2,$3,$4,'Line',$5,$6,0,0,$7)`, [randomUUID(), id, item.id, item.variant, quantity, String(BigInt(totalMinor) / BigInt(quantity)), totalMinor]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return id;
}
async function group(name, kind, rules = {}) {
  const id = randomUUID();
  await q("INSERT INTO customer_groups(id,name,kind,rules) VALUES($1,$2,$3,$4)", [id, name, kind, JSON.stringify(rules)]);
  return id;
}
const memberIds = async groupId => (await listGroupMembers(f.database.pool, groupId)).map(m => m.userId).sort();

before(async () => {
  f = await startCatalogFixture({ taxonomy: false });
  admin = createCustomerGroupsAdmin({ pool: f.database.pool, authorize: f.authorize });
  fenix = await product("fēnix 9 fixture"); band = await product("Band fixture");
}, { timeout: 120000 });
after(async () => { await f?.stop(); }, { timeout: 45000 });

test("auto group by total spent", async () => {
  const a = await customer("Spender A"), b = await customer("Spender B");
  await order(a, { item: fenix, totalMinor: "60000000" });
  await order(b, { item: fenix, totalMinor: "10000000" });
  const g = await group("Big spenders", "auto", { minSpentMinor: "50000000" });
  assert.deepEqual(await memberIds(g), [a]);
});

test("demo, cancelled and refunded orders do not count", async () => {
  const demo = await customer("Demo"), cancelled = await customer("Cancelled"), refunded = await customer("Refunded"), sandbox = await customer("Sandbox");
  await order(demo, { item: band, totalMinor: "90000000", mode: "demo" });
  // "sandbox" is the public demo purchase (D03a, no money taken): it never counts either.
  await order(sandbox, { item: band, totalMinor: "90000000", mode: "sandbox" });
  await order(cancelled, { item: band, totalMinor: "90000000", status: "cancelled" });
  await order(refunded, { item: band, totalMinor: "90000000", payment: "refunded" });
  const g = await group("Over 800k", "auto", { minSpentMinor: "80000000" });
  assert.deepEqual(await memberIds(g), []);
});

test("items and product rules", async () => {
  const one = await customer("One fenix"), three = await customer("Three fenix"), bands = await customer("Three bands");
  await order(one, { item: fenix, totalMinor: "40000000" });
  await order(three, { item: fenix, quantity: 3, totalMinor: "120000000" });
  await order(bands, { item: band, quantity: 3, totalMinor: "3000000" });
  const g = await group("fenix x3", "auto", { minItems: 3, productIds: [fenix.id] });
  assert.deepEqual(await memberIds(g), [three]);
  const bySku = await group("band sku", "auto", { variantIds: [band.variant] });
  assert.deepEqual(await memberIds(bySku), [bands]);
});

test("period limits counted orders", async () => {
  const old = await customer("Old buyer"), recent = await customer("Recent buyer");
  const item = await product("Period fixture");
  await order(old, { item, totalMinor: "1000000", daysAgo: 40 });
  await order(recent, { item, totalMinor: "1000000", daysAgo: 5 });
  const g = await group("Last 30 days", "auto", { productIds: [item.id], periodDays: 30 });
  assert.deepEqual(await memberIds(g), [recent]);
});

test("a manual member stays in an auto group without matching and is listed as manual", async () => {
  const item = await product("Manual fixture"), buyer = await customer("Rule member"), friend = await customer("Manual friend");
  await order(buyer, { item, totalMinor: "1000000" });
  const g = await group("Buyers + friends", "auto", { productIds: [item.id] });
  await q("INSERT INTO customer_group_members(group_id,user_id) VALUES($1,$2)", [g, friend]);
  const members = await listGroupMembers(f.database.pool, g);
  assert.deepEqual(members.map(m => [m.userId, m.source]).sort(), [[buyer, "rule"], [friend, "manual"]].sort());
});

test("isPromotionCustomer: direct link, group link, otherwise false", async () => {
  const direct = await customer("Direct"), viaGroup = await customer("Via group"), other = await customer("Other");
  const promotion = randomUUID(), g = await group("VIP", "manual");
  await q("INSERT INTO promotions(id,code,name,kind,percentage_bps,customer_restricted) VALUES($1,'vip-test','VIP','percentage',1000,true)", [promotion]);
  await q("INSERT INTO promotion_customers(promotion_id,user_id) VALUES($1,$2)", [promotion, direct]);
  await q("INSERT INTO customer_group_members(group_id,user_id) VALUES($1,$2)", [g, viaGroup]);
  await q("INSERT INTO promotion_customer_groups(promotion_id,group_id) VALUES($1,$2)", [promotion, g]);
  const pool = f.database.pool;
  assert.equal(await isPromotionCustomer(pool, promotion, direct), true);
  assert.equal(await isPromotionCustomer(pool, promotion, viaGroup), true);
  assert.equal(await isPromotionCustomer(pool, promotion, other), false);
});

test("admin: save, version conflict, add and remove manual members, search, archive", async () => {
  const saved = await admin.save(f.admin, { name: "Wholesale", kind: "manual", rules: {} });
  assert.equal(saved.name, "Wholesale"); assert.equal(saved.version, 1); assert.equal(saved.memberCount, 0);
  const updated = await admin.save(f.admin, { id: saved.id, version: 1, name: "Wholesale KZ", kind: "manual", rules: {} });
  assert.equal(updated.version, 2);
  await assert.rejects(admin.save(f.admin, { id: saved.id, version: 1, name: "Stale", kind: "manual", rules: {} }), e => e.code === "VERSION_CONFLICT");
  await assert.rejects(admin.save(f.admin, { name: "Bad", kind: "auto", rules: { minSpentMinor: "-5" } }), e => e.code === "INVALID_INPUT");
  const person = await customer("Searchable Aigerim");
  const found = await admin.search(f.admin, "aigerim");
  assert.equal(found.some(c => c.userId === person), true);
  await admin.members(f.admin, saved.id, "add", [person]);
  assert.equal((await admin.get(f.admin, saved.id)).members.length, 1);
  await admin.members(f.admin, saved.id, "remove", [person]);
  assert.equal((await admin.get(f.admin, saved.id)).members.length, 0);
  await admin.archive(f.admin, saved.id);
  assert.equal((await admin.list(f.admin)).some(g => g.id === saved.id), false);
  // support staff read customers (customers:read) but cannot change groups (customers:write).
  assert.ok(Array.isArray(await admin.list(f.reader.headers)));
  await assert.rejects(admin.save(f.reader.headers, { name: "Nope", kind: "manual", rules: {} }), e => e.status === 403);
});

test("admin: a group used by an active promo code cannot be archived", async () => {
  const g = await admin.save(f.admin, { name: "In use", kind: "manual", rules: {} }), promotion = randomUUID();
  await q("INSERT INTO promotions(id,code,name,kind,percentage_bps,status,customer_restricted) VALUES($1,'inuse10','In use','percentage',1000,'active',true)", [promotion]);
  await q("INSERT INTO promotion_customer_groups(promotion_id,group_id) VALUES($1,$2)", [promotion, g.id]);
  await assert.rejects(admin.archive(f.admin, g.id), e => e.code === "IN_USE" && /INUSE10/.test(e.message));
});
