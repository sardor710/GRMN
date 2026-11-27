// Owner 2026-11-27 (plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md, T6.1/T6.3/T6.4): Admin ▸ Discounts
// ▸ Automatic discounts (campaigns on price_adjustment_rules with a code), the target picker's data (all categories of all
// kinds, products with their SKUs) and the Report (sales per campaign / promo code from order adjustments).
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { startCatalogFixture } from "./catalog-helpers.mjs";
import { createCampaignsAdmin } from "../../src/server/pricing/campaigns-admin.ts";
import { listDiscountTargets } from "../../src/server/pricing/discount-targets.ts";
import { discountReport } from "../../src/server/pricing/discount-report.ts";

let f, campaigns, serial = 0;
const q = (sql, args = []) => f.q(sql, args);
const pool = () => f.database.pool;
async function product(name, skus = 1) {
  // With several SKUs, each gets its own value of one "size" option (variants are added as drafts, then activated).
  const id = randomUUID(), n = ++serial, variants = [], option = randomUUID();
  await q("INSERT INTO products(id,public_key,name,status) VALUES($1,$2,$3,'published')", [id, "ca-fixture-" + n, name]);
  if (skus > 1) await q("INSERT INTO product_options(id,product_id,key,name) VALUES($1,$2,'size','Size')", [option, id]);
  for (let i = 0; i < skus; i++) {
    const variant = randomUUID(); variants.push(variant);
    await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,$3,$4,$5,$6)", [variant, id, `CA-SKU-${n}-${i}`, "S" + i, i === 0, skus > 1 ? "draft" : "active"]);
    if (skus > 1) {
      const value = randomUUID();
      await q("INSERT INTO option_values(id,product_id,option_id,key,label) VALUES($1,$2,$3,$4,$5)", [value, id, option, "s" + i, "S" + i]);
      await q("INSERT INTO variant_option_values(variant_id,product_id,option_id,option_value_id) VALUES($1,$2,$3,$4)", [variant, id, option, value]);
      await q("UPDATE product_variants SET status='active' WHERE id=$1", [variant]);
    }
  }
  return { id, variants };
}
const campaign = extra => ({ name: "Black Friday", code: "bf10", type: "percentage", value: 10, scope: "all", categoryIds: [], productIds: [], variantIds: [], status: "active", ...extra });

before(async () => {
  f = await startCatalogFixture({ taxonomy: true });
  campaigns = createCampaignsAdmin({ pool: pool(), authorize: f.authorize });
}, { timeout: 120000 });
after(async () => { await f?.stop(); }, { timeout: 45000 });

test("T6.1: a campaign saved in the admin is an active rule with its code and targets", async () => {
  const p = await product("Campaign fēnix", 3);
  const saved = await campaigns.save(f.admin, campaign({ code: "BF10", scope: "products", productIds: [p.id], variantIds: [] }));
  assert.equal(saved.code, "BF10"); assert.equal(saved.version, 1); assert.equal(saved.scope, "products"); assert.deepEqual(saved.productIds, [p.id]);
  const row = (await q("SELECT code,kind,percentage_bps,scope,status,stackable FROM price_adjustment_rules WHERE id=$1", [saved.id])).rows[0];
  assert.deepEqual(row, { code: "bf10", kind: "percentage", percentage_bps: 1000, scope: "variants", status: "active", stackable: false });
  const fixed = await campaigns.save(f.admin, campaign({ name: "Minus 20k", code: "MINUS20K", type: "fixed", value: 20000, scope: "categories",
    categoryIds: [(await q("SELECT id FROM categories WHERE kind='accessory' LIMIT 1")).rows[0].id] }));
  assert.equal((await q("SELECT fixed_minor::text AS f FROM price_adjustment_rules WHERE id=$1", [fixed.id])).rows[0].f, "2000000");
  assert.deepEqual((await campaigns.list(f.admin)).map(c => c.code).sort(), ["BF10", "MINUS20K"]);
});

test("T6.1: versioned edits, duplicate codes (also against promo codes), bad values and archive", async () => {
  const saved = await campaigns.save(f.admin, campaign({ name: "Edit me", code: "EDITC" }));
  const edited = await campaigns.save(f.admin, { ...campaign({ name: "Edited", code: "EDITC", value: 15, status: "disabled" }), id: saved.id, version: 1 });
  assert.equal(edited.version, 2); assert.equal(edited.status, "disabled");
  await assert.rejects(campaigns.save(f.admin, { ...campaign({ code: "EDITC" }), id: saved.id, version: 1 }), e => e.code === "VERSION_CONFLICT");
  await assert.rejects(campaigns.save(f.admin, campaign({ name: "Dup", code: "EDITC" })), e => e.status === 409);
  await q("INSERT INTO promotions(id,code,name,kind,percentage_bps) VALUES($1,'promo-taken','Taken','percentage',500)", [randomUUID()]);
  await assert.rejects(campaigns.save(f.admin, campaign({ name: "Clash", code: "PROMO-TAKEN" })), e => e.status === 409 && /promo code/i.test(e.message));
  for (const bad of [campaign({ code: "B1", value: 0 }), campaign({ code: "B2", value: 101 }), campaign({ code: "bad code" }), campaign({ code: "B3", name: " " }), campaign({ code: "B4", scope: "categories", categoryIds: [] })])
    await assert.rejects(campaigns.save(f.admin, bad), e => e.status === 400, bad.code);
  await campaigns.remove(f.admin, saved.id);
  assert.equal((await q("SELECT status FROM price_adjustment_rules WHERE id=$1", [saved.id])).rows[0].status, "archived");
  assert.equal((await campaigns.list(f.admin)).some(c => c.id === saved.id), false);
  await assert.rejects(campaigns.save(f.reader.headers, campaign({ code: "NOPE" })), e => e.status === 403);
});

test("T6.3: targets list every category kind and products with their SKUs", async () => {
  const p = await product("Targets watch", 2);
  const targets = await listDiscountTargets(pool(), f.authorize, f.admin);
  const kinds = new Set(targets.categories.map(c => c.kind));
  assert.deepEqual([...kinds].sort(), ["accessory", "catalog", "group"]);
  assert.ok(targets.categories.some(c => c.kind === "accessory" && /sensor/i.test(c.name)), "Sensors are listed");
  const listed = targets.products.find(x => x.id === p.id);
  assert.deepEqual(listed.variants.map(v => v.id).sort(), [...p.variants].sort());
  assert.ok(listed.variants.every(v => typeof v.sku === "string" && typeof v.name === "string"));
});

// One sealed order with one line and its discount adjustment.
async function orderWith({ code, type, amount, quantity = 1, totalMinor = "100000", mode = "live", status = "confirmed", daysAgo = 1 }) {
  const id = randomUUID(), item = randomUUID(), p = await product("Report item " + serial), client = await pool().connect();
  try {
    await client.query("BEGIN");
    await client.query(`INSERT INTO orders(id,contact_name,data_quality,total_minor,payment_mode,payment_status,order_status,placed_at)
      VALUES($1,'Report buyer','legacy_incomplete',$2,$3,'paid',$4,clock_timestamp()-make_interval(days=>$5))`, [id, totalMinor, mode, status, daysAgo]);
    await client.query(`INSERT INTO order_items(id,order_id,product_id,variant_id,name,quantity,unit_price_minor,discount_minor,tax_minor,total_minor) VALUES($1,$2,$3,$4,'Line',$5,$6,0,0,$7)`,
      [item, id, p.id, p.variants[0], quantity, String(BigInt(totalMinor) / BigInt(quantity)), totalMinor]);
    await client.query("INSERT INTO order_adjustments(id,order_id,order_item_id,kind,code,label,amount_minor,source_snapshot) VALUES($1,$2,$3,'discount',$4,$5,$6,$7)",
      [randomUUID(), id, item, code, type === "campaign" ? "Campaign X" : "Promo code " + code, amount, JSON.stringify(type === "campaign" ? { type } : { code })]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

test("T6.4: the report sums adjustments per code, drops cancelled orders and can show real payments only", async () => {
  await orderWith({ code: "SPRING5", type: "campaign", amount: "5000", quantity: 2, totalMinor: "190000" });
  await orderWith({ code: "SPRING5", type: "campaign", amount: "2500", totalMinor: "47500", mode: "demo" });
  await orderWith({ code: "SPRING5", type: "campaign", amount: "1000", totalMinor: "19000", mode: "sandbox" }); // public demo purchase
  await orderWith({ code: "save20k", type: "code", amount: "20000", totalMinor: "80000" }); // promo codes are stored lowercase
  await orderWith({ code: "SPRING5", type: "campaign", amount: "9999", status: "cancelled" });
  const all = await discountReport(pool(), f.authorize, f.admin, {});
  assert.deepEqual(all.rows.map(r => [r.code, r.type, r.orders, r.items, r.revenueMinor, r.discountMinor]),
    [["SPRING5", "campaign", 3, 4, "256500", "8500"], ["SAVE20K", "code", 1, 1, "80000", "20000"]]);
  const real = await discountReport(pool(), f.authorize, f.admin, { realOnly: true });
  assert.deepEqual(real.rows.map(r => [r.code, r.orders, r.discountMinor]), [["SPRING5", 1, "5000"], ["SAVE20K", 1, "20000"]]);
  const none = await discountReport(pool(), f.authorize, f.admin, { from: new Date(Date.now() + 86400000).toISOString() });
  assert.deepEqual(none.rows, []);
  await assert.rejects(discountReport(pool(), f.authorize, new Headers(), {}), e => e.status === 401);
});

// Final review I3: a restricted code's customer names and phones are customer data. Staff with catalog access but without
// customers:read (the editor role) see only the ids, never names or phone numbers.
test("I3: promo-code customer names and phones are hidden without customers:read", async () => {
  const { createPromotionsAdmin } = await import("../../src/server/pricing/promotions-admin.ts");
  const promos = createPromotionsAdmin({ pool: pool(), authorize: f.authorize }), buyer = randomUUID();
  await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'Private Buyer','i3@example.invalid','+77015559999',true)", [buyer]);
  const saved = await promos.save(f.admin, { code: "I3CODE", description: "I3", type: "percentage", value: 10, applyType: "all", customerIds: [buyer], groupIds: [], status: "active" });
  assert.deepEqual(saved.customers, [{ userId: buyer, name: "Private Buyer", phone: "+77015559999" }]);
  const asEditor = (await promos.list(f.catalogEditor.headers)).find(d => d.id === saved.id);
  assert.deepEqual(asEditor.customerIds, [buyer]);
  assert.deepEqual(asEditor.customers, []);
  assert.equal(JSON.stringify(asEditor).includes("+77015559999"), false);
});
