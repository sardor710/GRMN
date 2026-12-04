import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";

// Migration 0037 (plan 2026-12-04 stock file / delivery / pre-order / request): additive columns + purchase_requests.
let temporary, database;
const q = (sql, args = []) => database.pool.query(sql, args);
const rejects = (sql, args, name) => assert.rejects(q(sql, args), error => String(error.constraint ?? error.message).includes(name));

before(async () => {
  temporary = await startTemporaryPostgres();
  database = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "3" }));
  const migration = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "1", DATABASE_CONNECT_TIMEOUT_MS: "10000", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
  try { await migrate(migration.db, { migrationsFolder: "drizzle" }); } finally { await migration.close(); }
}, { timeout: 120000 });
after(async () => { try { await database?.close(); } finally { await temporary?.stop(); } }, { timeout: 45000 });

async function productWithVariant() {
  const productId = randomUUID(), variantId = randomUUID();
  await q("INSERT INTO products(id,public_key,name) VALUES($1,$2,'Synthetic 0037')", [productId, "syn-0037-" + productId.slice(0, 8)]);
  await q("INSERT INTO product_variants(id,product_id,sku) VALUES($1,$2,$3)", [variantId, productId, "SYN-0037-" + variantId.slice(0, 8)]);
  return { productId, variantId };
}

test("0037 defaults keep today's behaviour", async () => {
  const { productId, variantId } = await productWithVariant();
  const p = (await q("SELECT delivery_mode,delivery_fee_minor FROM products WHERE id=$1", [productId])).rows[0];
  assert.deepEqual(p, { delivery_mode: "free", delivery_fee_minor: null });
  const v = (await q("SELECT preorder_enabled,preorder_limit,request_only FROM product_variants WHERE id=$1", [variantId])).rows[0];
  assert.deepEqual(v, { preorder_enabled: false, preorder_limit: null, request_only: false });
  const col = (await q("SELECT column_default FROM information_schema.columns WHERE table_name='order_items' AND column_name='supply'")).rows[0];
  assert.match(col.column_default, /stock/);
  assert.equal((await q("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='cart_items' AND column_name='offer_id'")).rows[0].n, 1);
});

test("0037 delivery checks", async () => {
  const { productId } = await productWithVariant();
  await q("UPDATE products SET delivery_mode='fixed',delivery_fee_minor=300000 WHERE id=$1", [productId]);
  await rejects("UPDATE products SET delivery_mode='fixed',delivery_fee_minor=0 WHERE id=$1", [productId], "products_delivery_valid");
  await rejects("UPDATE products SET delivery_mode='free',delivery_fee_minor=100 WHERE id=$1", [productId], "products_delivery_valid");
  await rejects("UPDATE products SET delivery_mode='express' WHERE id=$1", [productId], "products_delivery_valid");
});

test("0037 variant pre-order checks", async () => {
  const { variantId } = await productWithVariant();
  await q("UPDATE product_variants SET preorder_enabled=true,preorder_limit=10 WHERE id=$1", [variantId]);
  await rejects("UPDATE product_variants SET preorder_limit=-1 WHERE id=$1", [variantId], "product_variants_preorder_valid");
});

test("0037 purchase_requests shape", async () => {
  const { productId, variantId } = await productWithVariant();
  const id = randomUUID();
  await q("INSERT INTO purchase_requests(id,product_id,variant_id,contact_name,contact_phone) VALUES($1,$2,$3,'Синтетик','+77010000000')", [id, productId, variantId]);
  const row = (await q("SELECT status,version FROM purchase_requests WHERE id=$1", [id])).rows[0];
  assert.deepEqual(row, { status: "new", version: 1 });
  await rejects("INSERT INTO purchase_requests(id,product_id,variant_id,contact_name,contact_phone) VALUES($1,$2,$3,'X','8701')", [randomUUID(), productId, variantId], "purchase_requests_contact_valid");
  await rejects("UPDATE purchase_requests SET status='offered' WHERE id=$1", [id], "purchase_requests_offer_valid");
  await q("UPDATE purchase_requests SET status='offered',offer_unit_price_minor=5000000,offer_quantity=1,offer_delivery_text='10-14 days',offer_token_hash=$2,offer_expires_at=now()+interval '72 hours' WHERE id=$1", [id, "a".repeat(64)]);
  await rejects("UPDATE purchase_requests SET offer_quantity=0 WHERE id=$1", [id], "purchase_requests_offer_valid");
});

test("0037 order_items supply check", async () => {
  const def = (await q("SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname='order_items_supply_valid'")).rows[0];
  assert.match(def.d, /preorder/); assert.match(def.d, /request/);
});
