// Migration 0045: product_variants.content_sources — a variant block follows another variant (any product).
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
  const bootstrap=await bootstrapFirstStaff(database,{name:"Synthetic content sources operator",email:"content-sources@example.invalid",password:randomBytes(24).toString("base64url")});
  admin=await admitted(bootstrap.userId);
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

const size={id:"opt-size",key:"case-size",name:"Case size",display:"buttons",values:[{id:"val-47",key:"47mm",label:"47 mm"},{id:"val-51",key:"51mm",label:"51 mm"}]};
function watch(prefix,variantExtra={}){
  const variant=(i,value,isDefault,extra)=>({id:`var-${i}`,sku:`${prefix}-${i}`,title:value==="val-47"?"47 mm":"51 mm",selections:{"opt-size":value},price:100000+i*10000,stock:0,status:"active",isDefault,imageIds:[],...extra});
  return {name:`Sources watch ${prefix}`,sku:`${prefix}-0`,price:"100000",status:"published",description:"Multisport watch",image:"/images/products/synthetic.jpg",
    specs:[{label:"Screen",value:`${prefix} AMOLED`}],inTheBox:[`${prefix} watch`],overviewHtml:`<p>${prefix} overview</p>`,specGroups:[{title:"General",items:[{label:"Lens",value:`${prefix} lens`}]}],
    options:[size],variants:[variant(0,"val-47",true,variantExtra[0]),variant(1,"val-51",false,variantExtra[1])],images:[]};
}
const storedId=async(publicKey,sku)=>(await q("SELECT v.id::text AS id FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.public_key=$1 AND v.sku=$2",[publicKey,sku])).rows[0].id;
const sources=async(publicKey,sku)=>(await q("SELECT v.content_sources FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.public_key=$1 AND v.sku=$2",[publicKey,sku])).rows[0].content_sources;
const editorRead=async key=>{const read=await import("../../src/server/cms/catalog-read.ts");return read.loadEditorProduct(database.pool,await read.productIdForKey(database.pool,key));};
const bySku=(detail,sku)=>detail.variants.find(v=>v.sku===sku);
// An editor sends the stored ids back (what the admin read returns) and the sources it wants.
const resave=async(cms,saved,prefix,variantExtra,extra={})=>{
  const ids=[await storedId(saved.id,`${prefix}-0`),await storedId(saved.id,`${prefix}-1`)],doc=watch(prefix,variantExtra);
  doc.variants=doc.variants.map((v,i)=>({...v,id:ids[i],...(variantExtra[i]??{})}));
  return cms.save("products",admin,{...doc,...extra,id:saved.id,version:saved.version});
};

test("content_sources: column defaults to an object and is checked",async()=>{
  assert.equal((await q("SELECT column_default FROM information_schema.columns WHERE table_name='product_variants' AND column_name='content_sources'")).rows[0].column_default.includes("'{}'"),true);
});

test("link write + read round trip: custom wins, omitted keeps, {} clears, bad sources are refused",async()=>{
  const cms=await cmsService(),a=await cms.save("products",admin,watch("CS-A")),b=await cms.save("products",admin,watch("CS-B"));
  const a0=await storedId(a.id,"CS-A-0"),a1=await storedId(a.id,"CS-A-1"),b1=await storedId(b.id,"CS-B-1");
  // CS-A-1 follows CS-B-1 for the overview (cross product) and CS-A-0 for the box; its specs are custom AND linked: custom wins.
  const saved=await resave(cms,a,"CS-A",{1:{content:{specs:[{label:"Own",value:"1"}]},contentSources:{overview:b1,box:a0,specs:b1}}});
  assert.deepEqual(await sources(a.id,"CS-A-1"),{overview:b1,box:a0});
  const editor=await editorRead(a.id),v1=editor.variants.find(v=>v.sku==="CS-A-1");
  assert.deepEqual(v1.contentSources,{overview:b1,box:a0});
  assert.equal(v1.linkedContent.overview.productName,"Sources watch CS-B");assert.equal(v1.linkedContent.overview.sku,"CS-B-1");
  assert.equal(v1.linkedContent.overview.content.overviewHtml,"<p>CS-B overview</p>");
  assert.deepEqual(v1.linkedContent.box.content.inTheBox,["CS-A watch"]);
  assert.equal(editor.variants.find(v=>v.sku==="CS-A-0").linkedByCount,1);
  assert.equal((await editorRead(b.id)).variants.find(v=>v.sku==="CS-B-1").linkedByCount,1);
  // Storefront: linked overview = the source product's block; linked box = the source variant's product block.
  const service=await catalog(),detail=await service.getProductByPublicKey(a.id,"default","KZT");
  assert.equal(bySku(detail,"CS-A-1").content.overviewHtml,"<p>CS-B overview</p>");
  assert.deepEqual(bySku(detail,"CS-A-1").content.specs,[{label:"Own",value:"1"}]);
  assert.deepEqual(bySku(detail,"CS-A-1").content.inTheBox,["CS-A watch"]);
  assert.equal(bySku(detail,"CS-A-1").ownsOverview,false);
  // The source variant gets its own override: the link follows it (and still no chaining through its own links).
  const bDoc=await resave(cms,b,"CS-B",{1:{content:{overviewHtml:"<p>B1 own</p>"}}});
  assert.equal(bySku(await service.getProductByPublicKey(a.id,"default","KZT"),"CS-A-1").content.overviewHtml,"<p>B1 own</p>");
  assert.equal(bySku(await service.getProductByPublicKey(a.id,"default","KZT"),"CS-A-1").ownsOverview,true);
  // Omitted contentSources keeps the stored links.
  const again=await resave(cms,saved,"CS-A",{1:{content:{specs:[{label:"Own",value:"1"}]}}});
  assert.deepEqual(await sources(a.id,"CS-A-1"),{overview:b1,box:a0});
  // Custom content for a linked block clears its link.
  const custom=await resave(cms,again,"CS-A",{1:{content:{specs:[{label:"Own",value:"1"}],inTheBox:["Mine"]}}});
  assert.deepEqual(await sources(a.id,"CS-A-1"),{overview:b1});
  await assert.rejects(q("UPDATE product_variants SET content_sources='[]' WHERE sku='CS-A-1'"),e=>e.code==="23514");
  // Self, unknown and malformed sources are refused.
  await assert.rejects(resave(cms,custom,"CS-A",{1:{contentSources:{overview:a1}}}),e=>e.code==="INVALID_INPUT"&&e.status===400);
  await assert.rejects(resave(cms,custom,"CS-A",{1:{contentSources:{overview:"99999999-9999-4999-8999-999999999999"}}}),e=>e.code==="INVALID_INPUT"&&e.status===400);
  await assert.rejects(resave(cms,custom,"CS-A",{1:{contentSources:{overview:"nope"}}}),e=>e.code==="INVALID_INPUT"&&e.status===400);
  // {} clears.
  const cleared=await resave(cms,custom,"CS-A",{1:{contentSources:{}}});
  assert.deepEqual(await sources(a.id,"CS-A-1"),{});
  assert.equal(bySku(await service.getProductByPublicKey(a.id,"default","KZT"),"CS-A-1").content.overviewHtml,"<p>CS-A overview</p>");
  void bDoc;void cleared;
});

test("a deleted source falls back to main (storefront and admin read flag it); ru follows the source's overlay",async()=>{
  const cms=await cmsService(),a=await cms.save("products",admin,{...watch("CS-C"),translations:{ru:{name:"Часы C",overviewHtml:"<p>Обзор C</p>"}}});
  const b=await cms.save("products",admin,{...watch("CS-D"),translations:{ru:{name:"Часы D",overviewHtml:"<p>Обзор D</p>",inTheBox:["Часы D"]}}});
  const b0=await storedId(b.id,"CS-D-0");
  await resave(cms,a,"CS-C",{1:{contentSources:{overview:b0,box:b0}}});
  const service=await catalog(),ru=await service.getProductByPublicKey(a.id,"default","KZT","ru");
  assert.equal(bySku(ru,"CS-C-1").content.overviewHtml,"<p>Обзор D</p>");
  assert.deepEqual(bySku(ru,"CS-C-1").content.inTheBox,["Часы D"]);
  assert.equal(bySku(await service.getProductByPublicKey(a.id,"default","KZT","en"),"CS-C-1").content.overviewHtml,"<p>CS-D overview</p>");
  // The source disappears: no cascade, the main block is shown and the admin read marks the link lost.
  // The source disappears (a variant with orders is archived, others are deleted; there is no FK): the stored link now points nowhere.
  await q("UPDATE product_variants SET content_sources=jsonb_build_object('overview','99999999-9999-4999-8999-999999999999','box','99999999-9999-4999-8999-999999999999') WHERE sku='CS-C-1'");
  {
    const detail=await service.getProductByPublicKey(a.id,"default","KZT");
    assert.equal(bySku(detail,"CS-C-1").content.overviewHtml,"<p>CS-C overview</p>");
    const v=(await editorRead(a.id)).variants.find(x=>x.sku==="CS-C-1");
    assert.equal(v.linkedContent.overview.missing,true);
    // A stale link round-trips without an error.
    await cms.save("products",admin,{...watch("CS-C"),variants:watch("CS-C").variants.map((x,i)=>({...x,id:i?v.id:x.id,...(i?{contentSources:v.contentSources}:{})})),id:a.id,version:(await editorRead(a.id)).version});
  }
});
