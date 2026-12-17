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

const shown=async(key,locale="en")=>{const d=await (await catalog()).getProductByPublicKey(key,"default","KZT",locale);return Object.fromEntries(d.variants.map(v=>[v.sku,v.content]));};

test("the editor's own pre-folded save is stored exactly as sent, and the storefront shows each page's text",async()=>{
  const cms=await cmsService(),saved=await cms.save("products",admin,watch("DF-C",0,{1:AMOLED}));
  const ids=[await storedId(saved.id,"DF-C-0"),await storedId(saved.id,"DF-C-1")];
  const doc=watch("DF-C",1,{0:{overviewHtml:"<p>product overview</p>",inTheBox:["Watch","Cable"]}});
  doc.variants=doc.variants.map((v,i)=>({...v,id:ids[i]}));
  Object.assign(doc,{specs:AMOLED.specs,specGroups:AMOLED.specGroups,overviewHtml:AMOLED.overviewHtml,inTheBox:AMOLED.inTheBox.map(label=>({label}))});
  doc.variants[1].content={};
  await cms.save("products",admin,{...doc,id:saved.id,version:saved.version});
  const row=await product(saved.id);
  assert.deepEqual(row.in_the_box.map(i=>i.label??i),AMOLED.inTheBox);
  assert.equal(row.legacy_content.overviewHtml,"<p>amoled overview</p>");
  assert.deepEqual(await overrides(saved.id,"DF-C-1"),{});
  assert.deepEqual(await overrides(saved.id,"DF-C-0"),{overviewHtml:"<p>product overview</p>",inTheBox:["Watch","Cable"]});
  const view=await shown(saved.id);
  assert.equal(view["DF-C-1"].overviewHtml,"<p>amoled overview</p>");
  assert.deepEqual(view["DF-C-1"].inTheBox,AMOLED.inTheBox);
  assert.equal(view["DF-C-0"].overviewHtml,"<p>product overview</p>");
  assert.deepEqual(view["DF-C-0"].inTheBox,["Watch","Cable"]);
});

test("a new default that owns empty blocks does not blank the page: the storefront still shows the product's text",async()=>{
  const cms=await cmsService(),saved=await cms.save("products",admin,watch("DF-D",0,{1:{inTheBox:[],overviewHtml:""}}));
  await resave(cms,saved,"DF-D",1,{1:{inTheBox:[],overviewHtml:""}});
  const view=await shown(saved.id);
  assert.equal(view["DF-D-1"].overviewHtml,"<p>product overview</p>");
  assert.deepEqual(view["DF-D-1"].inTheBox,["Watch","Cable"]);
});

test("the ru overlay follows a default switch made by a client that does not fold",async()=>{
  const cms=await cmsService(),saved=await cms.save("products",admin,watch("DF-E",0));
  const id=await storedId(saved.id,"DF-E-1");
  const withRu=await cms.save("products",admin,{...watch("DF-E",0,{1:AMOLED}),id:saved.id,version:saved.version,variants:watch("DF-E",0,{1:AMOLED}).variants.map((v,i)=>({...v,id:i?id:v.id})),
    translations:{ru:{overviewHtml:"<p>старый</p>",variants:{[id]:{content:{overviewHtml:"<p>амолед</p>"}}}}}});
  await resave(cms,withRu,"DF-E",1,{1:AMOLED});
  const ru=await shown(saved.id,"ru");
  assert.equal(ru["DF-E-1"].overviewHtml,"<p>амолед</p>");
  assert.equal(ru["DF-E-0"].overviewHtml,"<p>старый</p>");
  const en=await shown(saved.id);
  assert.equal(en["DF-E-0"].overviewHtml,"<p>product overview</p>");
});

// ---- Item 7: deleting a SKU variant removes the photos only it held ------------------------------------------------
const PHOTOS={main:"/images/85088-TN-NEW.jpg",shared:"/images/80687-1-D.jpg",x:"/images/74662-sports-and-fitness-pod.jpg"};
const img=(id,src)=>({id,src,alt:id});
const galleryOf=async key=>(await q("SELECT COALESCE(m.source_path,m.storage_key) AS src,pm.variant_id IS NULL AS product_level FROM product_media pm JOIN media_assets m ON m.id=pm.media_id JOIN products p ON p.id=pm.product_id WHERE p.public_key=$1 ORDER BY pm.position",[key])).rows;
function photoDoc(prefix,{x=true}={}){
  const doc=watch(prefix,0);
  doc.images=[img("i-main",PHOTOS.main),img("i-shared",PHOTOS.shared),...(x?[img("i-x",PHOTOS.x)]:[])];
  doc.defaultImageId="i-main";
  doc.variants=[{...doc.variants[0],imageIds:["i-shared"]},{...doc.variants[1],imageIds:["i-x"]}];
  return doc;
}

test("a deleted variant's photos leave the gallery when the editor drops them (and show up as product photos when they are kept)",async()=>{
  const cms=await cmsService(),saved=await cms.save("products",admin,photoDoc("PH-A"));
  const ids=[await storedId(saved.id,"PH-A-0"),await storedId(saved.id,"PH-A-1")];
  assert.deepEqual((await galleryOf(saved.id)).map(r=>r.src).sort(),[PHOTOS.main,PHOTOS.shared,PHOTOS.x].sort());
  // Control: the variant is deleted but its photo is still sent (what the editor did before the fix): it becomes a product photo.
  const keptPhoto={...photoDoc("PH-A"),id:saved.id,version:saved.version,options:[{...size,values:[size.values[0]]}]};
  keptPhoto.variants=[{...keptPhoto.variants[0],id:ids[0]}];
  const control=await cms.save("products",admin,keptPhoto);
  const after=await galleryOf(saved.id);
  assert.equal(after.some(r=>r.src===PHOTOS.x&&r.product_level),true,"unclaimed photo is promoted to a product photo");
  // Fix: the editor sends the gallery without the deleted variant's photo.
  const dropped={...photoDoc("PH-A",{x:false}),id:saved.id,version:control.version,options:keptPhoto.options};
  dropped.variants=[{...dropped.variants[0],id:ids[0]}];
  await cms.save("products",admin,dropped);
  assert.deepEqual((await galleryOf(saved.id)).map(r=>r.src).sort(),[PHOTOS.main,PHOTOS.shared].sort());
  const detail=await (await catalog()).getProductByPublicKey(saved.id,"default","KZT");
  assert.equal(JSON.stringify(detail.variants.map(v=>v.gallery)).includes("74662"),false,"no variant gallery serves the deleted SKU's photo");
});
