// Local QA server for plan 2026-12-08 (import without rate, stock file prices, blog editor): temporary PostgreSQL +
// `next dev --webpack`, a staff session, one priced and one unpriced published product, uploads in a temp folder.
// Run from the repository root: node --conditions=react-server scripts/qa/qa-server-2026-12-08.mjs <qa.json> <port>
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

const out = process.argv[2], port = Number(process.argv[3] ?? 3228), origin = `http://localhost:${port}`;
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

const common = { family: "fenix", image: "/images/products/1228429.jpg", activities: [], level: "Entry", caseSize: "Medium" };
const priced = await cms.save("products", headers, { ...common, name: "QA Forerunner Priced", sku: "QA-PRICED", price: "250000", status: "published" });
// Saved and published without a price (owner 2026-12-08): stays hidden from the shop until priced.
const unpriced = await cms.save("products", headers, { ...common, name: "QA Venu Unpriced", sku: "QA-UNPRICED", price: null, status: "published" });
const row = async (saved) => (await q("SELECT id,public_key,product_code FROM products WHERE id::text=$1 OR public_key=$1 LIMIT 1", [saved.id])).rows[0];
const pricedRow = await row(priced), unpricedRow = await row(unpriced);
await q("INSERT INTO product_categories(product_id,category_id,is_primary) SELECT p,c.id,true FROM unnest($1::uuid[]) p, categories c WHERE c.key='wearables-smartwatches' ON CONFLICT DO NOTHING", [[pricedRow.id, unpricedRow.id]]);
const uploads = fs.mkdtempSync(path.join(os.tmpdir(), "grmn-qa-uploads-"));

const log = fs.openSync(out.replace(/\.json$/, ".log"), "w");
// QA_IMAGE=grmn:<commit> runs the production build (the release image, `node server.js`) on the host network
// instead of `next dev`, so QA sees exactly what would be deployed.
const image = process.env.QA_IMAGE;
if (image) fs.chmodSync(uploads, 0o777);
const appEnv = { CMS_BACKEND: "postgres", AUTH_ENABLED: "1", AUTH_SECRET: secret, AUTH_BASE_URL: origin, DATABASE_URL: temporary.url, DATABASE_CONNECT_TIMEOUT_MS: "10000", NEXT_TELEMETRY_DISABLED: "1", UPLOAD_DIR: image ? "/qa-uploads" : uploads, STAFF_MFA_REQUIRED: "1" };
const container = `grmn-qa-${port}`;
const app = image
  ? spawn("docker", ["run", "--rm", "--name", container, "--network", "host", "-v", `${uploads}:/qa-uploads`, "-e", `PORT=${port}`, "-e", "HOSTNAME=localhost", ...Object.entries(appEnv).flatMap(([key, value]) => ["-e", `${key}=${value}`]), image], { stdio: ["ignore", log, log] })
  : spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "localhost", "--port", String(port)], { stdio: ["ignore", log, log],
      env: { ...process.env, ...appEnv, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=6144`.trim(), NODE_ENV: "development" } });
fs.writeFileSync(out, JSON.stringify({ origin, staffCookie, databaseUrl: temporary.url, uploads, priced: { key: pricedRow.public_key, code: pricedRow.product_code }, unpriced: { key: unpricedRow.public_key, code: unpricedRow.product_code } }, null, 2));
console.log("QA ready", origin);
const stop = async () => { if (image) spawn("docker", ["stop", container], { stdio: "ignore" }); app.kill("SIGTERM"); await database.close().catch(() => {}); await temporary.stop().catch(() => {}); fs.rmSync(uploads, { recursive: true, force: true }); process.exit(0); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
app.on("exit", code => { console.log("next exited", code); void stop(); });
