// Background auto-translate (migration 0046): the worker translates the saved product into RU/KZ,
// fills only empty fields, stores straight into product_translations and bumps the product version.
// (header adapted from content-translations.test.mjs)
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { existsSync } from "node:fs";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { startTemporaryPostgres } from "../../scripts/db/temporary-postgres.mjs";
import { createDatabase } from "../../src/server/db/client.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { parseAuthConfig } from "../../src/server/auth/config.ts";
import { createAuthFoundation } from "../../src/server/auth/http.ts";
import { bootstrapFirstStaff } from "../../src/server/auth/bootstrap.ts";
import { requirePermission, requireStaffPrincipal } from "../../src/server/auth/principal.ts";

let temporary, database, runtime, admin;
const config = parseAuthConfig({ AUTH_ENABLED:"1", AUTH_SECRET:randomBytes(32).toString("hex"), AUTH_BASE_URL:"http://localhost:3000", NODE_ENV:"test" });
const q = (sql,args=[]) => database.pool.query(sql,args);
async function admitted(id) {
  await q("UPDATE users SET two_factor_enabled=true WHERE id=$1",[id]);
  await q("INSERT INTO auth_two_factors(id,user_id,secret,backup_codes,verified) VALUES($1,$2,'synthetic-proof-fixture','synthetic-proof-fixture',true)",[randomUUID(),id]);
  const session=await (await runtime.auth.$context).internalAdapter.createSession(id);
  await q("INSERT INTO staff_session_grants(session_id,user_id,method) VALUES($1,$2,'totp')",[session.id,id]);
  const signature=createHmac("sha256",config.secret).update(session.token).digest("base64");
  return new Headers({cookie:`grmn-auth.session_token=${encodeURIComponent(session.token+"."+signature)}`});
}
const authorize = async (headers,permission) => { await requireStaffPrincipal(runtime,headers);return requirePermission(runtime,headers,permission); };
async function service(pool=database.pool) {
  assert.ok(existsSync(new URL("../../src/server/cms/service.ts",import.meta.url)),"Task08 requires a persisted guarded CMS service");
  return (await import("../../src/server/cms/service.ts")).createCMSService({pool,authorize});
}
let serial=0;
const product = extra => ({name:"Synthetic Құрылғы",sku:`SYN-CMS-${++serial}`,price:"1234.56",status:"published",description:"Synthetic description",image:"/images/products/synthetic.jpg",specs:[{label:"Screen",value:"AMOLED"}],...extra});
const home = {heroBanners:[],carousels:[],promoTiles:[],storyTiles:[],categoryTiles:[]};
before(async()=>{
  const started=Date.now(),trace=stage=>{if(process.env.CMS_TEST_SETUP_TRACE==="1")console.log("Synthetic setup:",stage,Date.now()-started);};trace("postgres start");
  temporary=await startTemporaryPostgres();database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"5"}));
  trace("migration start");const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}trace("migration complete");runtime=createAuthFoundation({database,config});
  trace("staff bootstrap");const bootstrap=await bootstrapFirstStaff(database,{name:"Synthetic CMS operator",email:"cms@example.invalid",password:randomBytes(24).toString("base64url")});
  trace("staff bootstrap complete");admin=await admitted(bootstrap.userId);trace("admin admitted");
  trace("setup complete");
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

const translationRows = async productKey => (await q("SELECT t.locale,t.content FROM product_translations t JOIN products p ON p.id=t.product_id WHERE p.public_key=$1 ORDER BY t.locale",[productKey])).rows;
const fake = { async complete({ locale, segments }) { return Object.fromEntries(Object.entries(segments).map(([key, text]) => [key, `[${locale}] ${text}`])); } };
const jobs = () => import("../../src/server/i18n/translation-jobs.ts");

test("a queued product translation fills only empty RU/KZ fields, bumps the version, and finishes",async()=>{
  const cms=await service(), { queueProductTranslation, runProductTranslation, productTranslationStatus, fillMissing }=await jobs();
  const saved=await cms.save("products",admin,product({name:"Background Watch",description:"Tracks your runs",translations:{ru:{name:"Своё имя"}}}));
  const productId=(await q("SELECT id FROM products WHERE public_key=$1",[saved.id])).rows[0].id;
  const userId=(await q("SELECT id FROM users LIMIT 1")).rows[0].id;
  const queued=await queueProductTranslation(database.pool,{productId,userId});
  assert.equal(queued.status,"queued");
  // A second press while one is active returns the same job and queues nothing new.
  assert.equal((await queueProductTranslation(database.pool,{productId,userId})).id,queued.id);
  assert.equal((await q("SELECT count(*)::int AS n FROM job_runs WHERE kind='translations.product'")).rows[0].n,1);
  const before=(await q("SELECT version FROM products WHERE id=$1",[productId])).rows[0].version;
  assert.equal(await runProductTranslation(database.pool,queued.id,new AbortController().signal,fake),true);
  const status=await productTranslationStatus(database.pool,productId);
  assert.equal(status.status,"done"); assert.ok(status.filled>0); assert.equal(status.remaining,0);
  const rows=Object.fromEntries((await translationRows(saved.id)).map(r=>[r.locale,r.content]));
  assert.equal(rows.ru.name,"Своё имя","staff-typed text is never replaced");
  assert.equal(rows.ru.description,"[ru] Tracks your runs"); assert.equal(rows.kk.name,"[kk] Background Watch");
  assert.ok((await q("SELECT version FROM products WHERE id=$1",[productId])).rows[0].version>before,"an editor open on the older state must reload");
  // Run again: nothing is left to fill, nothing changes, the job still ends as done.
  const again=await queueProductTranslation(database.pool,{productId,userId});
  assert.notEqual(again.id,queued.id);
  const stable=(await q("SELECT version FROM products WHERE id=$1",[productId])).rows[0].version;
  assert.equal(await runProductTranslation(database.pool,again.id,new AbortController().signal,fake),true);
  assert.equal((await productTranslationStatus(database.pool,productId)).status,"done");
  assert.equal((await q("SELECT version FROM products WHERE id=$1",[productId])).rows[0].version,stable);
  assert.deepEqual(fillMissing({a:"x",b:"",c:["1"]},{a:"y",b:"z",c:["2","3"],d:"w"}),{a:"x",b:"z",c:["1","3"],d:"w"});
});

test("without a configured model the job fails with a readable reason and changes nothing",async()=>{
  const cms=await service(), { queueProductTranslation, runProductTranslation, productTranslationStatus }=await jobs();
  const saved=await cms.save("products",admin,product());
  const productId=(await q("SELECT id FROM products WHERE public_key=$1",[saved.id])).rows[0].id;
  const userId=(await q("SELECT id FROM users LIMIT 1")).rows[0].id;
  const queued=await queueProductTranslation(database.pool,{productId,userId});
  await runProductTranslation(database.pool,queued.id,new AbortController().signal,null);
  const status=await productTranslationStatus(database.pool,productId);
  assert.equal(status.status,"failed"); assert.match(status.error,/not configured/);
  assert.deepEqual(await translationRows(saved.id),[]);
  // A failed job does not block the next press.
  assert.notEqual((await queueProductTranslation(database.pool,{productId,userId})).id,queued.id);
});
