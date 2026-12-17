// Owner 2026-12-17 (live bug 1): the delivery fee is a Settings field next to "Free shipping from".
// Shipping policies are immutable once active, so saving a fee records a new policy version
// (same zones and bands, new amount) and activates it; the previous version stays untouched.
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {randomUUID} from "node:crypto";
import {migrate} from "drizzle-orm/node-postgres/migrator";
import {startTemporaryPostgres} from "../../scripts/db/temporary-postgres.mjs";
import {createDatabase} from "../../src/server/db/client.ts";
import {parseServerEnv} from "../../src/server/config/env.ts";

let temporary,database,settings,staffId,serial=0;
const q=(sql,args=[])=>database.pool.query(sql,args);
const admin=new Headers({"x-test-role":"settings"});
async function authorize(headers){if(!headers.get("x-test-role"))throw Object.assign(new Error("Sign in is required"),{status:401});return{userId:staffId,permissions:["settings:write"]};}
async function rejectsWith(promise,status,code){await assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(code)assert.equal(error.code,code,error.message);return true;});}

// An active shipping policy whose bands are `amounts` (one zone per amount).
async function activePolicy(amounts){
  const n=++serial,policy=randomUUID();
  await q("INSERT INTO shipping_policy_versions(id,version) VALUES($1,$2)",[policy,await nextVersion()]);
  for(const [i,amount] of amounts.entries()){
    const zone=randomUUID();
    await q("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,$2,'Zone',$3::jsonb,true)",[zone,`zone-${n}-${i}`,JSON.stringify([i===0?"KZ":"UZ"])]);
    await q("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',$4)",[randomUUID(),policy,zone,amount]);
  }
  await q("UPDATE store_settings SET active_shipping_policy_id=$1,version=version+1 WHERE id=1",[policy]);
  return policy;
}
const nextVersion=async()=>(await q("SELECT COALESCE(max(version),0)+1 AS v FROM shipping_policy_versions")).rows[0].v;
const bands=async policy=>(await q("SELECT zone_id,key,amount_minor::text AS amount FROM shipping_rates WHERE policy_id=$1 ORDER BY zone_id",[policy])).rows;

before(async()=>{
  temporary=await startTemporaryPostgres();
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"4",DATABASE_CONNECT_TIMEOUT_MS:"10000"}));
  staffId=randomUUID();await q("INSERT INTO users(id,name,email) VALUES($1,'Settings operator','settings-fee@example.invalid')",[staffId]);
  const tax=randomUUID();
  await q("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,1,'exclusive',1200,'KZ')",[tax]);
  await q("INSERT INTO store_settings(id,active_tax_configuration_id) VALUES(1,$1)",[tax]);
  settings=(await import("../../src/server/settings/service.ts")).createSettingsService({pool:database.pool,authorize});
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

test("saving a delivery fee activates a new policy version with the same bands at the new amount",async()=>{
  const before=await activePolicy([150000]);
  const current=await settings.get(admin);
  assert.equal(current.deliveryFeeMinor,"150000");
  const saved=await settings.update(admin,{expectedVersion:current.version,deliveryFeeMinor:"250000"});
  assert.equal(saved.deliveryFeeMinor,"250000");
  assert.notEqual(saved.activeShippingPolicyId,before,"a sealed policy is never edited in place");
  assert.deepEqual((await bands(saved.activeShippingPolicyId)).map(b=>b.amount),["250000"]);
  assert.deepEqual((await bands(before)).map(b=>b.amount),["150000"],"the previous version keeps its amount");
  assert.equal(saved.version,current.version+1);
});

test("saving the unchanged fee, or no fee, does not create a policy version",async()=>{
  const current=await settings.get(admin);
  const same=await settings.update(admin,{expectedVersion:current.version,deliveryFeeMinor:current.deliveryFeeMinor});
  assert.equal(same.activeShippingPolicyId,current.activeShippingPolicyId);
  const other=await settings.update(admin,{expectedVersion:same.version,storeName:"Garmin KZ"});
  assert.equal(other.activeShippingPolicyId,current.activeShippingPolicyId);
  const {count}=(await q("SELECT count(*)::int AS count FROM shipping_policy_versions")).rows[0];
  assert.equal(count,2);
});

test("only the Kazakhstan delivery band takes the fee; other zones keep their amounts",async()=>{
  const policy=await activePolicy([150000,300000]);
  const current=await settings.get(admin);
  assert.equal(current.activeShippingPolicyId,policy);assert.equal(current.deliveryFeeMinor,"150000");
  const saved=await settings.update(admin,{expectedVersion:current.version,deliveryFeeMinor:"0"});
  const rows=(await q("SELECT z.countries->>0 AS country,r.amount_minor::text AS amount FROM shipping_rates r JOIN shipping_zones z ON z.id=r.zone_id WHERE r.policy_id=$1 ORDER BY country",[saved.activeShippingPolicyId])).rows;
  assert.deepEqual(rows,[{country:"KZ",amount:"0"},{country:"UZ",amount:"300000"}]);
  assert.equal(saved.deliveryFeeMinor,"0");
});

test("invalid fees are refused and change nothing",async()=>{
  const current=await settings.get(admin);
  for(const bad of ["-5","12.5","abc","","9999999999999999"])
    await rejectsWith(settings.update(admin,{expectedVersion:current.version,deliveryFeeMinor:bad}),400,"INVALID_INPUT");
  assert.equal((await settings.get(admin)).version,current.version);
});

test("a policy without a Kazakhstan delivery band cannot take a fee",async()=>{
  const policy=randomUUID(),zone=randomUUID();
  await q("INSERT INTO shipping_policy_versions(id,version) VALUES($1,$2)",[policy,await nextVersion()]);
  await q("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,$2,'Zone','[\"UZ\"]'::jsonb,true)",[zone,"zone-only-uz"]);
  await q("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',100000)",[randomUUID(),policy,zone]);
  await q("UPDATE store_settings SET active_shipping_policy_id=$1,version=version+1 WHERE id=1",[policy]);
  const current=await settings.get(admin);
  await rejectsWith(settings.update(admin,{expectedVersion:current.version,deliveryFeeMinor:"100"}),409,"INVALID_SETTINGS");
});

test("several different Kazakhstan delivery fees are refused, not flattened to one amount",async()=>{
  const policy=randomUUID(),n=++serial;
  await q("INSERT INTO shipping_policy_versions(id,version) VALUES($1,$2)",[policy,await nextVersion()]);
  for(const [key,amount] of [["standard",150000],["express",300000]]){
    const zone=randomUUID();
    await q("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,$2,'Zone','[\"KZ\"]'::jsonb,true)",[zone,`zone-multi-${n}-${key}`]);
    await q("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,$4,$5)",[randomUUID(),policy,zone,key,amount]);
  }
  await q("UPDATE store_settings SET active_shipping_policy_id=$1,version=version+1 WHERE id=1",[policy]);
  const current=await settings.get(admin);
  await rejectsWith(settings.update(admin,{expectedVersion:current.version,deliveryFeeMinor:"160000"}),409,"INVALID_SETTINGS");
  assert.deepEqual((await bands(policy)).map(b=>b.amount).sort(),["150000","300000"]);
  assert.equal((await settings.get(admin)).activeShippingPolicyId,policy);
});
