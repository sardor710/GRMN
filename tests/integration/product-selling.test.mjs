import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { parseAuthConfig } from "../../src/server/auth/config.ts";
import { createAuthFoundation } from "../../src/server/auth/http.ts";
import { bootstrapFirstStaff } from "../../src/server/auth/bootstrap.ts";
import { requirePermission, requireStaffPrincipal } from "../../src/server/auth/principal.ts";

// Owner 2026-12-04 (plan F2/F4/F5): the product editor's Selling panel — delivery line and variant pre-order/request.
const FUTURE = "2099-08-10", FUTURE2 = "2099-09-01";
let temporary, database, runtime, admin, service, http;
const baseURL = "http://localhost:3000";
const config = parseAuthConfig({ AUTH_ENABLED: "1", AUTH_SECRET: randomBytes(32).toString("hex"), AUTH_BASE_URL: baseURL, NODE_ENV: "test" });
const q = (sql, args = []) => database.pool.query(sql, args);
async function admitted(id) {
  await q("UPDATE users SET two_factor_enabled=true WHERE id=$1", [id]);
  await q("INSERT INTO auth_two_factors(id,user_id,secret,backup_codes,verified) VALUES($1,$2,'synthetic-proof-fixture','synthetic-proof-fixture',true)", [randomUUID(), id]);
  const session = await (await runtime.auth.$context).internalAdapter.createSession(id);
  await q("INSERT INTO staff_session_grants(session_id,user_id,method) VALUES($1,$2,'totp')", [session.id, id]);
  const signature = createHmac("sha256", config.secret).update(session.token).digest("base64");
  return new Headers({ cookie: `grmn-auth.session_token=${encodeURIComponent(session.token + "." + signature)}` });
}
async function product(variants = 2) {
  const id = randomUUID(), option = randomUUID(), ids = [];
  await q("INSERT INTO products(id,public_key,name,status) VALUES($1,$2,'Selling fixture','published')", [id, "selling-" + id.slice(0, 8)]);
  if (variants > 1) await q("INSERT INTO product_options(id,product_id,key,name) VALUES($1,$2,'size','Size')", [option, id]);
  for (let i = 0; i < variants; i++) {
    const v = randomUUID(); ids.push(v);
    await q("INSERT INTO product_variants(id,product_id,sku,is_default,status) VALUES($1,$2,$3,$4,'draft')", [v, id, "SELL-" + v.slice(0, 8), i === 0]);
    if (variants > 1) { const value = randomUUID(); await q("INSERT INTO option_values(id,product_id,option_id,key,label) VALUES($1,$2,$3,$4,$5)", [value, id, option, "s" + i, "S" + i]); await q("INSERT INTO variant_option_values(variant_id,product_id,option_id,option_value_id) VALUES($1,$2,$3,$4)", [v, id, option, value]); }
  }
  return { id, variants: ids };
}
const refused = (promise, code) => assert.rejects(promise, error => error.code === code || error.status === 400 && code === "INVALID_INPUT");

before(async () => {
  temporary = await startTemporaryPostgres();
  database = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "5" }));
  const migration = createDatabase(parseServerEnv({ DATABASE_URL: temporary.url, DATABASE_POOL_MAX: "1", DATABASE_CONNECT_TIMEOUT_MS: "10000", DATABASE_STATEMENT_TIMEOUT_MS: "60000" }));
  try { await migrate(migration.db, { migrationsFolder: "drizzle" }); } finally { await migration.close(); }
  runtime = createAuthFoundation({ database, config });
  const bootstrap = await bootstrapFirstStaff(database, { name: "Synthetic selling operator", email: "selling@example.invalid", password: randomBytes(24).toString("base64url") });
  admin = await admitted(bootstrap.userId);
  const { createSellingService } = await import("../../src/server/catalog/selling.ts");
  const { createSellingHTTP } = await import("../../src/server/catalog/selling-http.ts");
  service = createSellingService({ pool: database.pool, authorize: async (headers, permission) => { await requireStaffPrincipal(runtime, headers); return requirePermission(runtime, headers, permission); } });
  http = createSellingHTTP({ service, baseURL });
}, { timeout: 120000 });
after(async () => { try { await database?.close(); } finally { await temporary?.stop(); } }, { timeout: 45000 });

test("delivery: fixed fee saved and audited, free clears it, bad input refused", async () => {
  const p = await product(1);
  assert.deepEqual((await service.get(admin, p.id)).delivery, { mode: "free", feeMinor: null });
  assert.deepEqual((await service.setDelivery(admin, { productId: p.id, mode: "fixed", feeMinor: "300000" })).delivery, { mode: "fixed", feeMinor: "300000" });
  assert.equal((await q("SELECT count(*)::int AS n FROM audit_events WHERE action='catalog.delivery' AND target_id=$1", [p.id])).rows[0].n, 1);
  assert.deepEqual((await service.setDelivery(admin, { productId: p.id, mode: "free", feeMinor: null })).delivery, { mode: "free", feeMinor: null });
  await refused(service.setDelivery(admin, { productId: p.id, mode: "fixed", feeMinor: null }), "INVALID_INPUT");
  await refused(service.setDelivery(admin, { productId: p.id, mode: "free", feeMinor: "100" }), "INVALID_INPUT");
  await refused(service.setDelivery(admin, { productId: p.id, mode: "fixed", feeMinor: "0" }), "INVALID_INPUT");
  await refused(service.setDelivery(admin, { productId: randomUUID(), mode: "free", feeMinor: null }), "NOT_FOUND");
});

test("variants: pre-order and request-only set per variant, limit cleared with null, foreign variant refused", async () => {
  const p = await product(2), other = await product(1);
  let dto = await service.setVariants(admin, { productId: p.id, variantIds: [p.variants[0]], preorderEnabled: true, preorderLimit: 10, preorderEta: FUTURE });
  const first = dto.variants.find(v => v.id === p.variants[0]), second = dto.variants.find(v => v.id === p.variants[1]);
  assert.deepEqual([first.preorderEnabled, first.preorderLimit, first.requestOnly, first.preorderOutstanding], [true, 10, false, 0]);
  assert.deepEqual([second.preorderEnabled, second.preorderLimit], [false, null]);
  dto = await service.setVariants(admin, { productId: p.id, variantIds: p.variants, requestOnly: true });
  assert.ok(dto.variants.every(v => v.requestOnly));
  assert.equal(dto.variants.find(v => v.id === p.variants[0]).preorderLimit, 10, "untouched fields keep their value");
  dto = await service.setVariants(admin, { productId: p.id, variantIds: [p.variants[0]], preorderLimit: null });
  assert.equal(dto.variants.find(v => v.id === p.variants[0]).preorderLimit, null);
  await refused(service.setVariants(admin, { productId: p.id, variantIds: [other.variants[0]], requestOnly: true }), "NOT_FOUND");
  await refused(service.setVariants(admin, { productId: p.id, variantIds: [p.variants[0]] }), "INVALID_INPUT");
});

test("http: GET and POST through the handler; cross-origin POST refused", async () => {
  const p = await product(1);
  const get = await http(new Request(`${baseURL}/api/admin/products/selling?productId=${p.id}`, { headers: admin }));
  assert.equal(get.status, 200);
  const headers = new Headers(admin); headers.set("origin", baseURL); headers.set("content-type", "application/json");
  const post = await http(new Request(`${baseURL}/api/admin/products/selling`, { method: "POST", headers, body: JSON.stringify({ action: "delivery", productId: p.id, mode: "fixed", feeMinor: "50000" }) }));
  assert.equal(post.status, 200); assert.equal((await post.json()).delivery.feeMinor, "50000");
  headers.set("origin", "http://evil.invalid");
  const evil = await http(new Request(`${baseURL}/api/admin/products/selling`, { method: "POST", headers, body: JSON.stringify({ action: "delivery", productId: p.id, mode: "free", feeMinor: null }) }));
  assert.equal(evil.status, 403);
  const anon = await http(new Request(`${baseURL}/api/admin/products/selling?productId=${p.id}`));
  assert.equal(anon.status, 401);
});

// Owner 2026-12-06 (0038): pre-order ETA. Rules apply only to what a command sets.
test("eta: stored and read back; pre-order on needs an ETA; past dates refused; older rows still editable", async () => {
  const p = await product(2);
  let dto = await service.setVariants(admin, { productId: p.id, variantIds: [p.variants[0]], preorderEta: FUTURE });
  assert.equal(dto.variants.find(v => v.id === p.variants[0]).preorderEta, FUTURE);
  assert.equal(dto.variants.find(v => v.id === p.variants[1]).preorderEta, null);
  await refused(service.setVariants(admin, { productId: p.id, variantIds: [p.variants[1]], preorderEnabled: true }), "INVALID_INPUT");
  // bulk on where one variant lacks an ETA and none is sent: nothing changes
  await refused(service.setVariants(admin, { productId: p.id, variantIds: p.variants, preorderEnabled: true }), "INVALID_INPUT");
  assert.equal((await q("SELECT count(*)::int AS n FROM product_variants WHERE product_id=$1 AND preorder_enabled", [p.id])).rows[0].n, 0);
  // bulk on with one shared ETA sets every row
  dto = await service.setVariants(admin, { productId: p.id, variantIds: p.variants, preorderEnabled: true, preorderEta: FUTURE2 });
  assert.ok(dto.variants.every(v => v.preorderEnabled && v.preorderEta === FUTURE2));
  await refused(service.setVariants(admin, { productId: p.id, variantIds: [p.variants[0]], preorderEta: "2020-01-01" }), "INVALID_INPUT");
  await refused(service.setVariants(admin, { productId: p.id, variantIds: [p.variants[0]], preorderEta: "2027-02-31" }), "INVALID_INPUT");
  await refused(service.setVariants(admin, { productId: p.id, variantIds: [p.variants[0]], preorderEnabled: true, preorderEta: null }), "INVALID_INPUT");
  // review 2026-12-06: a stored ETA that has passed does not allow turning pre-order on; clearing the ETA of an
  // enabled variant is refused
  await q("UPDATE product_variants SET preorder_enabled=false,preorder_eta='2020-01-01' WHERE id=$1", [p.variants[0]]);
  await refused(service.setVariants(admin, { productId: p.id, variantIds: [p.variants[0]], preorderEnabled: true }), "INVALID_INPUT");
  await refused(service.setVariants(admin, { productId: p.id, variantIds: [p.variants[1]], preorderEta: null }), "INVALID_INPUT");
  dto = await service.setVariants(admin, { productId: p.id, variantIds: [p.variants[0]], preorderEta: null });
  assert.equal(dto.variants.find(v => v.id === p.variants[0]).preorderEta, null, "clearing is fine while pre-order is off");
  // a live pre-order variant from before 0038 (no ETA) still takes limit / request-only / off edits
  await q("UPDATE product_variants SET preorder_eta=NULL WHERE id=$1", [p.variants[1]]);
  dto = await service.setVariants(admin, { productId: p.id, variantIds: [p.variants[1]], preorderLimit: 4 });
  assert.equal(dto.variants.find(v => v.id === p.variants[1]).preorderLimit, 4);
  dto = await service.setVariants(admin, { productId: p.id, variantIds: [p.variants[1]], preorderEnabled: false });
  assert.equal(dto.variants.find(v => v.id === p.variants[1]).preorderEnabled, false);
});

// Fix 2026-12-05: the product editor identifies a product by its public key (live keys differ from products.id);
// the Selling panel must load and save by that key, and still by id.
test("selling: works by the editor's public key as well as by id", async () => {
  const p = await product(2);
  const key = (await q("SELECT public_key FROM products WHERE id=$1", [p.id])).rows[0].public_key;
  assert.notEqual(key, p.id);
  assert.deepEqual((await service.get(admin, key)).delivery, { mode: "free", feeMinor: null });
  const dto = await service.setDelivery(admin, { productId: key, mode: "fixed", feeMinor: "1500000" });
  assert.equal(dto.productId, key);
  assert.deepEqual((await q("SELECT delivery_mode, delivery_fee_minor::text AS fee FROM products WHERE id=$1", [p.id])).rows[0], { delivery_mode: "fixed", fee: "1500000" });
  const variants = await service.setVariants(admin, { productId: key, variantIds: [p.variants[1]], preorderEnabled: true, preorderLimit: 3, preorderEta: FUTURE });
  assert.equal(variants.variants.find(v => v.id === p.variants[1]).preorderLimit, 3);
  assert.equal((await service.get(admin, p.id)).delivery.feeMinor, "1500000");
  const response = await http(new Request(`${baseURL}/api/admin/products/selling?productId=${encodeURIComponent(key)}`, { headers: admin }));
  assert.equal(response.status, 200);
  await refused(service.get(admin, "no-such-product-key"), "NOT_FOUND");
  await refused(service.setDelivery(admin, { productId: "no-such-product-key", mode: "free", feeMinor: null }), "NOT_FOUND");
});
