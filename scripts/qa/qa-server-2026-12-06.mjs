// Local QA server for plan 2026-12-06: temporary PostgreSQL + `next dev --webpack`, seeded with a 3-variant watch,
// a customer with orders/serials, and a staff session. Writes qa.json and keeps running until killed.
// Run from the repository root: node --conditions=react-server scripts/qa/qa-server-2026-12-06.mjs <qa.json> <port>
// Also seeds a product sold as one item (no variants) and a customer session cookie (account, cart, checkout).
import fs from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { startTemporaryPostgres } from "../db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { parseAuthConfig } from "../../src/server/auth/config.ts";
import { createAuthFoundation } from "../../src/server/auth/http.ts";
import { bootstrapFirstStaff } from "../../src/server/auth/bootstrap.ts";
import { requireStaffPrincipal, requirePermission } from "../../src/server/auth/principal.ts";
import { createCMSService } from "../../src/server/cms/service.ts";
import { loadTaxonomy } from "../../src/server/catalog/taxonomy-load.ts";

const out = process.argv[2], port = Number(process.argv[3] ?? 3219), origin = `http://localhost:${port}`;
const temporary = await startTemporaryPostgres();
const database = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url }));
const migration = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "1", DATABASE_CONNECT_TIMEOUT_MS: "10000", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
try { await migrate(migration.db, { migrationsFolder: "drizzle" }); } finally { await migration.close(); }
await loadTaxonomy(database.pool, { assignProducts: false });
const q = (sql, args = []) => database.pool.query(sql, args);
const secret = randomBytes(32).toString("hex");
const runtime = createAuthFoundation({ database, config: parseAuthConfig({ AUTH_ENABLED: "1", AUTH_SECRET: secret, AUTH_BASE_URL: origin, NODE_ENV: "test" }) });
const staff = await bootstrapFirstStaff(database, { name: "QA operator", email: "qa@example.invalid", password: randomBytes(24).toString("base64url") });
await q("UPDATE users SET two_factor_enabled=true WHERE id=$1", [staff.userId]);
await q("INSERT INTO auth_two_factors(id,user_id,secret,backup_codes,verified) VALUES($1,$2,'synthetic-proof-fixture','synthetic-proof-fixture',true)", [randomUUID(), staff.userId]);
const session = await (await runtime.auth.$context).internalAdapter.createSession(staff.userId);
await q("INSERT INTO staff_session_grants(session_id,user_id,method) VALUES($1,$2,'totp')", [session.id, staff.userId]);
const staffCookie = encodeURIComponent(session.token + "." + createHmac("sha256", secret).update(session.token).digest("base64"));
const headers = new Headers({ cookie: `grmn-auth.session_token=${staffCookie}` });
const cms = createCMSService({ pool: database.pool, authorize: async (h, p) => { await requireStaffPrincipal(runtime, h); return requirePermission(runtime, h, p); } });

// A watch with three sizes: 43 mm in stock, 47 mm pre-order (ETA ~8 weeks), 51 mm request only.
const saved = await cms.save("products", headers, { name: "QA fēnix 9 Pro", sku: "QA-FENIX-43", price: "450000", status: "published", family: "fenix", image: "/images/products/1228429.jpg", activities: [], level: "Entry", caseSize: "Medium" });
const product = (await q("SELECT id,public_key,product_code FROM products WHERE id::text=$1 OR public_key=$1 LIMIT 1", [saved.id])).rows[0];
const base = (await q("SELECT id FROM product_variants WHERE product_id=$1 AND is_default", [product.id])).rows[0].id;
const option = randomUUID();
await q("UPDATE product_variants SET status='draft' WHERE id=$1", [base]);
await q("INSERT INTO product_options(id,product_id,key,name) VALUES($1,$2,'case-size','Case size')", [option, product.id]);
const value = async (label) => { const id = randomUUID(); await q("INSERT INTO option_values(id,product_id,option_id,key,label) VALUES($1,$2,$3,$4,$5)", [id, product.id, option, label.replace(/\W/g, ""), label]); return id; };
await q("INSERT INTO variant_option_values(variant_id,product_id,option_id,option_value_id) VALUES($1,$2,$3,$4)", [base, product.id, option, await value("43 mm")]);
await q("UPDATE product_variants SET status='active' WHERE id=$1", [base]);
const main = (await q("SELECT id FROM stock_locations WHERE key='main'")).rows[0]?.id ?? (await q("INSERT INTO stock_locations(id,key,name) VALUES($1,'main','Main') RETURNING id", [randomUUID()])).rows[0].id;
const variants = { "43": base };
for (const [size, sku] of [["47 mm", "QA-FENIX-47"], ["51 mm", "QA-FENIX-51"]]) {
  const id = randomUUID();
  await q("INSERT INTO product_variants(id,product_id,sku,name,status,is_default) VALUES($1,$2,$3,$4,'draft',false)", [id, product.id, sku, size]);
  await q("INSERT INTO variant_option_values(variant_id,product_id,option_id,option_value_id) VALUES($1,$2,$3,$4)", [id, product.id, option, await value(size)]);
  await q("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,$3)", [randomUUID(), id, size === "47 mm" ? 48000000 : 52000000]);
  await q("UPDATE product_variants SET status='active' WHERE id=$1", [id]);
  variants[size.slice(0, 2)] = id;
}
for (const id of Object.values(variants)) await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [id, main]);
await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,5,0,'opening','qa-open-43','synthetic:qa')", [randomUUID(), base, main]);
const eta = new Date(Date.now() + 8 * 7 * 86400000).toISOString().slice(0, 10);
await q("UPDATE product_variants SET preorder_enabled=true,preorder_eta=$2 WHERE id=$1", [variants["47"], eta]);
await q("UPDATE product_variants SET request_only=true WHERE id=$1", [variants["51"]]);
await q("INSERT INTO product_categories(product_id,category_id,is_primary) SELECT $1,c.id,true FROM categories c WHERE c.key='wearables-smartwatches' ON CONFLICT DO NOTHING", [product.id]);

// A customer with a birthday, one packed order with serials and one pre-order.
const user = randomUUID(), profile = randomUUID();
await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'Aigerim QA','aigerim@example.invalid','+77015550101',true)", [user]);
await q("INSERT INTO customer_profiles(id,user_id,name,email,entered_phone,normalized_phone,profile_state,birth_date,gender) VALUES($1,$2,'Aigerim QA','aigerim@example.invalid','+77015550101','+77015550101','complete','1992-03-08','female')", [profile, user]);
async function order(variant, name, sku, supply, serials, daysAgo, etaDate = null) {
  const id = randomUUID(), line = randomUUID(), db = await database.pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(`INSERT INTO orders(id,user_id,profile_id,contact_name,contact_email,data_quality,total_minor,payment_mode,payment_status,order_status,placed_at)
      VALUES($1,$2,$3,'Aigerim QA','aigerim@example.invalid','legacy_incomplete',$4,'live','paid','confirmed',clock_timestamp()-make_interval(days=>$5))`, [id, user, profile, Math.max(serials.length, 1) * 45000000, daysAgo]);
    await db.query(`INSERT INTO order_items(id,order_id,product_id,variant_id,name,sku,options,quantity,unit_price_minor,discount_minor,tax_minor,total_minor,supply,preorder_eta)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,45000000,0,0,$8::int*45000000,$9,$10)`, [line, id, product.id, variant, name, sku, JSON.stringify({ variant: sku.endsWith("47") ? "47 mm" : "43 mm" }), Math.max(serials.length, 1), supply, etaDate]);
    await db.query("COMMIT");
    if (serials.length) {
      await db.query("BEGIN"); await db.query("SET LOCAL session_replication_role = replica");
      const shipment = randomUUID(), item = randomUUID();
      await db.query("INSERT INTO shipments(id,order_id) VALUES($1,$2)", [shipment, id]);
      await db.query("INSERT INTO shipment_items(id,shipment_id,order_id,order_item_id,allocation_id,quantity) VALUES($1,$2,$3,$4,$5,$6)", [item, shipment, id, line, randomUUID(), serials.length]);
      for (const [index, serial] of serials.entries()) await db.query("INSERT INTO order_unit_serials(id,order_id,order_item_id,shipment_item_id,unit_index,serial) VALUES($1,$2,$3,$4,$5,$6)", [randomUUID(), id, line, item, index + 1, serial]);
      await db.query("COMMIT");
    }
  } catch (error) { await db.query("ROLLBACK"); throw error; } finally { db.release(); }
  return id;
}
// The customer's own browser session (no staff grant): account pages, cart and checkout.
const customerSession = await (await runtime.auth.$context).internalAdapter.createSession(user);
const customerCookie = encodeURIComponent(customerSession.token + "." + createHmac("sha256", secret).update(customerSession.token).digest("base64"));
// A product sold as one item (no variants): its pre-order controls stay in General ▸ Selling.
const simple = await cms.save("products", headers, { name: "QA Instinct Simple", sku: "QA-INSTINCT", price: "150000", status: "published", family: "instinct", image: "/images/products/1228429.jpg", activities: [], level: "Entry", caseSize: "Medium" });
const simpleRow = (await q("SELECT id,public_key,product_code FROM products WHERE id::text=$1 OR public_key=$1 LIMIT 1", [simple.id])).rows[0];
const orders = { packed: await order(base, "QA fēnix 9 Pro", "QA-FENIX-43", "stock", ["5HX001234", "5HX001235"], 20), preorder: await order(variants["47"], "QA fēnix 9 Pro", "QA-FENIX-47", "preorder", [], 2, eta) };

const log = fs.openSync(out.replace(/\.json$/, ".log"), "w");
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "localhost", "--port", String(port)], { stdio: ["ignore", log, log],
  // A long QA run compiles every admin route in webpack dev; the default heap runs out (next-server OOM, 2026-12-07).
  env: { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=6144`.trim(), CMS_BACKEND: "postgres", AUTH_ENABLED: "1", AUTH_SECRET: secret, AUTH_BASE_URL: origin, DATABASE_URL: temporary.url, DATABASE_CONNECT_TIMEOUT_MS: "10000", NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1", AUTH_TEST_OTP_CODE: "1234", DEMO_PURCHASES: "1" } });
fs.writeFileSync(out, JSON.stringify({ origin, staffCookie, customerCookie, simple: { key: simpleRow.public_key, code: simpleRow.product_code }, databaseUrl: temporary.url, product: { id: product.id, key: product.public_key, code: product.product_code }, variants, eta, profile, user, orders }, null, 2));
console.log("QA ready", origin);
const stop = async () => { app.kill("SIGTERM"); await database.close().catch(() => {}); await temporary.stop().catch(() => {}); process.exit(0); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
app.on("exit", code => { console.log("next exited", code); void stop(); });
