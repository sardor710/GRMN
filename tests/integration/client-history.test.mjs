// Owner 2026-12-06 (plan docs/plans/2026-12-06-preorder-eta-clients-categories-xl.md, M5): Admin ▸ Clients shows one
// client's birthday, every order and every purchased model with its serial numbers; the Clients search finds a client
// by a serial number however it is typed.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { startCatalogFixture } from "./catalog-helpers.mjs";
import { createClientHistoryAdmin } from "../../src/server/customers/history.ts";

let f, history, serial = 0;
const q = (sql, args = []) => f.q(sql, args);

async function client(name, birthDate = null) {
  const user = randomUUID(), profile = randomUUID(), n = ++serial;
  const phone = "+7705200" + String(n).padStart(4, "0");
  await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,$2,$3,$4,true)", [user, name, `history-${n}@example.invalid`, phone]);
  await q("INSERT INTO customer_profiles(id,user_id,name,email,entered_phone,normalized_phone,profile_state,birth_date) VALUES($1,$2,$3,$4,$5,$5,'complete',$6::date)", [profile, user, name, `history-${n}@example.invalid`, phone, birthDate]);
  return { user, profile };
}
async function product(name) {
  const id = randomUUID(), variant = randomUUID(), n = ++serial;
  await q("INSERT INTO products(id,public_key,name,status) VALUES($1,$2,$3,'published')", [id, "history-fixture-" + n, name]);
  await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,$3,'Base',true,'active')", [variant, id, "HIST-SKU-" + n]);
  return { id, variant, sku: "HIST-SKU-" + n };
}
/** One order with one line; with `serials`, a packed shipment holding them (fixture rows written without the packing flow). */
async function order(userId, item, { supply = "stock", serials = [], daysAgo = 1 } = {}) {
  const id = randomUUID(), line = randomUUID(), db = await f.database.pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(`INSERT INTO orders(id,user_id,contact_name,data_quality,total_minor,payment_mode,payment_status,order_status,placed_at)
      VALUES($1,$2,'History buyer','legacy_incomplete',$4,'live','paid','confirmed',clock_timestamp()-make_interval(days=>$3))`, [id, userId, daysAgo, Math.max(serials.length, 1) * 100000]);
    await db.query(`INSERT INTO order_items(id,order_id,product_id,variant_id,name,sku,quantity,unit_price_minor,discount_minor,tax_minor,total_minor,supply)
      VALUES($1,$2,$3,$4,'History model',$5,$6,100000,0,0,$6::int*100000,$7)`, [line, id, item.id, item.variant, item.sku, Math.max(serials.length, 1), supply]);
    await db.query("COMMIT");
    if (serials.length) {
      // Fixture shortcut: skip the allocation/packing triggers and foreign keys for these synthetic rows only.
      await db.query("BEGIN"); await db.query("SET LOCAL session_replication_role = replica");
      const shipment = randomUUID(), shipmentItem = randomUUID();
      await db.query("INSERT INTO shipments(id,order_id) VALUES($1,$2)", [shipment, id]);
      await db.query("INSERT INTO shipment_items(id,shipment_id,order_id,order_item_id,allocation_id,quantity) VALUES($1,$2,$3,$4,$5,$6)", [shipmentItem, shipment, id, line, randomUUID(), serials.length]);
      for (const [index, value] of serials.entries()) await db.query("INSERT INTO order_unit_serials(id,order_id,order_item_id,shipment_item_id,unit_index,serial) VALUES($1,$2,$3,$4,$5,$6)", [randomUUID(), id, line, shipmentItem, index + 1, value]);
      await db.query("COMMIT");
    }
  } catch (error) { await db.query("ROLLBACK"); throw error; } finally { db.release(); }
  return id;
}

before(async () => {
  f = await startCatalogFixture({ taxonomy: false });
  history = createClientHistoryAdmin({ pool: f.database.pool, authorize: f.authorize });
}, { timeout: 120000 });
after(async () => { await f?.stop(); }, { timeout: 45000 });

test("history: details, every order newest first, purchased models with serials; other clients' orders absent", async () => {
  const anna = await client("Anna History", "1990-04-12"), other = await client("Other History");
  const watch = await product("fēnix 9 history"), band = await product("Band history");
  const packed = await order(anna.user, watch, { serials: ["AB12C", "ZX99"], daysAgo: 5 });
  const preorder = await order(anna.user, band, { supply: "preorder", daysAgo: 1 });
  await order(other.user, watch, { serials: ["OTHER1"] });
  const dto = await history.get(f.admin, anna.profile);
  assert.equal(dto.client.name, "Anna History");
  assert.equal(dto.client.birthDate, "1990-04-12");
  assert.deepEqual(dto.orders.map(o => o.id), [preorder, packed]);
  assert.equal(dto.orders[1].total.amountMinor, "200000");
  assert.equal(dto.models.length, 2);
  const watchRow = dto.models.find(m => m.orderId === packed);
  assert.deepEqual([watchRow.sku, watchRow.quantity, watchRow.serials], [watch.sku, 2, ["AB12C", "ZX99"]]);
  assert.equal(dto.models.find(m => m.orderId === preorder).supply, "preorder");
  assert.ok(!JSON.stringify(dto).includes("OTHER1"));
});

test("history: permissions and bad ids", async () => {
  const c = await client("Guarded History");
  await assert.rejects(history.get(f.catalogEditor.headers, c.profile), error => error.status === 403);
  assert.equal((await history.get(f.reader.headers, c.profile)).client.name, "Guarded History", "support (customers:read + orders:read) may read");
  await assert.rejects(history.get(f.admin, "not-a-uuid"), error => error.status === 400);
  await assert.rejects(history.get(f.admin, randomUUID()), error => error.status === 404);
});

test("clients search finds a client by serial number however it is typed", async () => {
  const c = await client("Serial Search History"), watch = await product("Forerunner history");
  await order(c.user, watch, { serials: ["QW7781K"] });
  for (const typed of ["QW7781K", "qw 7781k", " qw7781K "]) {
    const page = await f.cms.list("clients", f.admin, { search: typed });
    assert.ok(page.items.some(row => row.name === "Serial Search History"), `found by "${typed}"`);
  }
  const none = await f.cms.list("clients", f.admin, { search: "NOPE-0000" });
  assert.ok(!none.items.some(row => row.name === "Serial Search History"));
});
