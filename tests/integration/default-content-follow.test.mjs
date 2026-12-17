// M4b (2026-12-17): saving a new default variant folds its Specs / In the box / Overview into the product-level blocks.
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
const cmsService = async () => (await import("../../src/server/cms/service.ts")).createCMSService({pool:database.pool,authorize});
const catalog = async () => (await import("../../src/server/catalog/service.ts")).createCatalogService({pool:database.pool});

before(async()=>{
  temporary=await startTemporaryPostgres();database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"5"}));
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  runtime=createAuthFoundation({database,config});
  const bootstrap=await bootstrapFirstStaff(database,{name:"Synthetic default follow operator",email:"default-follow@example.invalid",password:randomBytes(24).toString("base64url")});
  admin=await admitted(bootstrap.userId);
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

const size={id:"opt-size",key:"case-size",name:"Case size",display:"buttons",values:[{id:"val-47",key:"47mm",label:"47 mm"},{id:"val-51",key:"51mm",label:"51 mm"}]};
function watch(prefix,defaultIndex,own={}){
  const variant=(i,value)=>({id:`var-${i}`,sku:`${prefix}-${i}`,title:value==="val-47"?"47 mm":"51 mm",selections:{"opt-size":value},price:100000+i*10000,stock:0,status:"active",isDefault:i===defaultIndex,imageIds:[],...(own[i]?{content:own[i]}:{})});
  return {name:`Follow watch ${prefix}`,sku:`${prefix}-0`,price:"100000",status:"published",description:"Multisport watch",image:"/images/products/synthetic.jpg",
    specs:[{label:"Screen",value:"MIP"}],inTheBox:[{label:"Watch"},{label:"Cable"}],overviewHtml:"<p>product overview</p>",specGroups:[{title:"General",items:[{label:"Screen",value:"MIP"}]}],
    options:[size],variants:[variant(0,"val-47"),variant(1,"val-51")],images:[]};
}
const storedId=async(publicKey,sku)=>(await q("SELECT v.id::text AS id FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.public_key=$1 AND v.sku=$2",[publicKey,sku])).rows[0].id;
const overrides=async(publicKey,sku)=>(await q("SELECT v.content_overrides FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.public_key=$1 AND v.sku=$2",[publicKey,sku])).rows[0].content_overrides;
const product=async key=>(await q("SELECT in_the_box,specs,legacy_content FROM products WHERE public_key=$1",[key])).rows[0];
const resave=async(cms,saved,prefix,defaultIndex,own)=>{
  const ids=[await storedId(saved.id,`${prefix}-0`),await storedId(saved.id,`${prefix}-1`)],doc=watch(prefix,defaultIndex,own);
  doc.variants=doc.variants.map((v,i)=>({...v,id:ids[i]}));
  // A client that does not fold: it sends the old product-level blocks next to the new default flag.
  return cms.save("products",admin,{...doc,id:saved.id,version:saved.version});
};
const AMOLED={specs:[{label:"Screen",value:"AMOLED"}],specGroups:[{title:"General",items:[{label:"Screen",value:"AMOLED"}]}],overviewHtml:"<p>amoled overview</p>",inTheBox:["Watch","Cable","Strap"]};

test("switching the default folds the new default's content into the product, the old default keeps its page",async()=>{
  const cms=await cmsService(),saved=await cms.save("products",admin,watch("DF-A",0,{1:AMOLED}));
  await resave(cms,saved,"DF-A",1,{1:AMOLED});
  const row=await product(saved.id);
  assert.deepEqual(row.in_the_box.map(i=>typeof i==="string"?i:i.label),["Watch","Cable","Strap"]);
  assert.equal(row.legacy_content.overviewHtml,"<p>amoled overview</p>");
  assert.equal(row.specs[0].value,"AMOLED");
  assert.deepEqual(await overrides(saved.id,"DF-A-1"),{});
  const a=await overrides(saved.id,"DF-A-0");
  assert.equal(a.overviewHtml,"<p>product overview</p>");
  assert.deepEqual(a.inTheBox,["Watch","Cable"]);
});

test("switching the default to a variant with no content keeps the product page",async()=>{
  const cms=await cmsService(),saved=await cms.save("products",admin,watch("DF-B",0));
  await resave(cms,saved,"DF-B",1,{});
  const row=await product(saved.id);
  assert.deepEqual(row.in_the_box.map(i=>typeof i==="string"?i:i.label),["Watch","Cable"]);
  assert.equal(row.legacy_content.overviewHtml,"<p>product overview</p>");
  assert.equal(row.specs[0].value,"MIP");
});
