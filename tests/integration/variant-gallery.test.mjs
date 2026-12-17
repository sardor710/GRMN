// Owner 2026-12-17 (live bug 8): the product page shows, for each variant, only the photos chosen for that variant
// in the admin, in admin order. A variant with none shows the shared product-level photos, never another variant's.
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {randomUUID} from "node:crypto";
import {migrate} from "drizzle-orm/node-postgres/migrator";
import {startTemporaryPostgres} from "../../scripts/db/temporary-postgres.mjs";
import {createDatabase} from "../../src/server/db/client.ts";
import {parseServerEnv} from "../../src/server/config/env.ts";

let temporary,database,serial=0;
const q=(sql,args=[])=>database.pool.query(sql,args);
const reader=async()=>(await import("../../src/server/catalog/service.ts")).createCatalogService({pool:database.pool,publicMarkets:["default"]});

async function photo(productId,variantId,name,position,primary=false,existing=null){
  const media=existing??randomUUID();
  if(!existing)await q("INSERT INTO media_assets(id,storage_namespace,storage_key,source_path,kind,visibility,status,mime_type,byte_size,checksum_sha256,width,height,alt_text) VALUES($1,'local-public',$2,$2,'image','public','ready','image/jpeg',1,$3,100,100,'x')",[media,`/uploads/${++serial}/${name}.jpg`,randomUUID().replace(/-/g,"").repeat(2)]);
  await q("INSERT INTO product_media(id,product_id,variant_id,media_id,position,is_primary) VALUES($1,$2,$3,$4,$5,$6)",[randomUUID(),productId,variantId,media,position,primary]);
  return media;
}
// fēnix 9 shape: size option entered 43, 47, 51 (51 is the default variant); 010-04763-11 owns two photos.
async function fixture(){
  const n=++serial,id=randomUUID(),key=`gallery-${n}`,option=randomUUID(),values={},variants={},c=await database.pool.connect();
  try{await c.query("BEGIN");const q=(sql,args=[])=>c.query(sql,args);
  await q("INSERT INTO products(id,public_key,name,status) VALUES($1,$2,$3,'published')",[id,key,`Gallery ${n}`]);
  await q("INSERT INTO product_options(id,product_id,key,name,position) VALUES($1,$2,'size','Size',0)",[option,id]);
  const loc=randomUUID();await q("INSERT INTO stock_locations(id,key,name) VALUES($1,$2,'L')",[loc,loc]);
  for(const [i,size] of ["43","47","51"].entries()){
    const value=randomUUID(),variant=randomUUID(),sku=size==="47"?`010-04763-11-${n}`:`SKU-${n}-${size}`;values[size]=value;variants[size]=variant;
    await q("INSERT INTO option_values(id,product_id,option_id,key,label,position) VALUES($1,$2,$3,$4,$5,$6)",[value,id,option,size,size,i]);
    await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,$3,$4,$5,'active')",[variant,id,sku,size,size==="51"]);
    await q("INSERT INTO variant_option_values(variant_id,product_id,option_id,option_value_id) VALUES($1,$2,$3,$4)",[variant,id,option,value]);
    await q("INSERT INTO prices(id,variant_id,amount_minor,market) VALUES($1,$2,100,'default')",[randomUUID(),variant]);
    await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,loc]);
  }
  await c.query("COMMIT");}catch(error){await c.query("ROLLBACK");throw error;}finally{c.release();}
  return{id,key,variants};
}
const urls=(detail,size,variants)=>detail.variants.find(v=>v.id===variants[size]).gallery.map(g=>g.url.split("/").pop());

before(async()=>{
  temporary=await startTemporaryPostgres();
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"4"}));
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

test("a variant with its own media shows only that media, in admin order",async()=>{
  const p=await fixture(),api=await reader();
  await photo(p.id,p.variants["47"],"a-second",1);await photo(p.id,p.variants["47"],"a-first",0,true);
  await photo(p.id,p.variants["51"],"orange",0,true);
  await photo(p.id,null,"shared-bank-1",0,true);await photo(p.id,null,"shared-bank-2",1);
  const detail=await api.getProductByPublicKey(p.key,"default","KZT");
  assert.deepEqual(urls(detail,"47",p.variants),["a-first.jpg","a-second.jpg"]);
  assert.deepEqual(urls(detail,"51",p.variants),["orange.jpg"]);
});

test("a variant with none shows the product-level photos only, never another variant's",async()=>{
  const p=await fixture(),api=await reader();
  await photo(p.id,p.variants["47"],"own",0,true);
  const owned=await photo(p.id,p.variants["51"],"orange",0,true);
  await photo(p.id,null,"orange-copy",0,false,owned); // default image linked at product level too
  await photo(p.id,null,"shared",1,true);
  const detail=await api.getProductByPublicKey(p.key,"default","KZT");
  assert.deepEqual(urls(detail,"43",p.variants),["shared.jpg"]);
  assert.deepEqual(urls(detail,"47",p.variants),["own.jpg"]);
});

test("option values come back in position order",async()=>{
  const p=await fixture(),api=await reader();
  const detail=await api.getProductByPublicKey(p.key,"default","KZT");
  assert.deepEqual(detail.options.find(o=>o.key==="size").values.map(v=>v.label),["43","47","51"]);
});
