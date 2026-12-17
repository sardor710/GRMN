// M1: draft preview links (token store, service, admin API). Harness copied from content-publishing.
// Task 18A: scheduled publishing on Task 08's versioned CMS, draft isolation, restoring a prior
// version, slug redirects, rich-text sanitization, product-referenced merchandising collections,
// and authorized scoped media uploads (MIME, magic bytes, size, checksum, expiring grant, immutable
// key, private namespace, orphan cleanup after a grace period).
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {randomBytes,randomUUID,createHmac,createHash} from "node:crypto";
import {mkdtemp,rm,readdir} from "node:fs/promises";
import {existsSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import {migrate} from "drizzle-orm/node-postgres/migrator";
import {startTemporaryPostgres} from "../../scripts/db/temporary-postgres.mjs";
import {createDatabase} from "../../src/server/db/client.ts";
import {parseServerEnv} from "../../src/server/config/env.ts";
import {parseAuthConfig} from "../../src/server/auth/config.ts";
import {createAuthFoundation} from "../../src/server/auth/http.ts";
import {bootstrapFirstStaff} from "../../src/server/auth/bootstrap.ts";
import {requirePermission,requireStaffPrincipal} from "../../src/server/auth/principal.ts";

let previews,temporary,database,runtime,admin,cms,content,media,storage,serial=0;
const secret=randomBytes(32).toString("hex");
const config=parseAuthConfig({AUTH_ENABLED:"1",AUTH_SECRET:secret,AUTH_BASE_URL:"http://localhost:3000",NODE_ENV:"test"});
const q=(sql,args=[])=>database.pool.query(sql,args);
async function rejectsWith(promise,status,code){await assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(code)assert.equal(error.code,code,error.message);return true;});}
async function admitted(id){
  await q("UPDATE users SET two_factor_enabled=true WHERE id=$1",[id]);
  await q("INSERT INTO auth_two_factors(id,user_id,secret,backup_codes,verified) VALUES($1,$2,'synthetic-proof-fixture','synthetic-proof-fixture',true)",[randomUUID(),id]);
  const session=await(await runtime.auth.$context).internalAdapter.createSession(id);
  await q("INSERT INTO staff_session_grants(session_id,user_id,method) VALUES($1,$2,'totp')",[session.id,id]);
  return new Headers({cookie:`grmn-auth.session_token=${encodeURIComponent(session.token+"."+createHmac("sha256",config.secret).update(session.token).digest("base64"))}`});
}
const authorize=async(headers,permission)=>{await requireStaffPrincipal(runtime,headers);return requirePermission(runtime,headers,permission);};
const blog=extra=>({title:"Synthetic article "+(++serial),content:"Body "+serial,status:"published",category:"Fixture",...extra});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const publicBlog=async slug=>(await cms.publicContent("blog",{slug})).items[0];
const pageVersion=async id=>(await q("SELECT version FROM pages WHERE id=$1",[id])).rows[0].version;
const PNG=Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),randomBytes(64)]);
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");

before(async()=>{
  temporary=await startTemporaryPostgres();database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"6",DATABASE_CONNECT_TIMEOUT_MS:"10000"}));
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  runtime=createAuthFoundation({database,config});
  const bootstrap=await bootstrapFirstStaff(database,{name:"Synthetic content operator",email:"content@example.invalid",password:randomBytes(24).toString("base64url")});
  admin=await admitted(bootstrap.userId);
  storage=await mkdtemp(path.join(os.tmpdir(),"grmn-media-test-"));
  cms=(await import("../../src/server/cms/service.ts")).createCMSService({pool:database.pool,authorize});
  content=(await import("../../src/server/content/publishing.ts")).createPublishingService({pool:database.pool,authorize});
  media=await import("../../src/server/content/media.ts");
  previews=(await import("../../src/server/content/preview-links.ts")).createPreviewLinkService({pool:database.pool,authorize});
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();if(storage)await rm(storage,{recursive:true,force:true});}},{timeout:45000});


const draftProduct=async()=>cms.save("products",admin,{name:"Preview item "+(++serial),sku:"PRV-"+serial,price:"100.00",status:"draft",description:"x",image:"/images/products/x.jpg"});
const draftBlog=()=>cms.save("blogs",admin,blog({status:"draft"}));
const publishBlog=b=>cms.save("blogs",admin,{...blog({status:"published"}),id:b.id,version:b.version,slug:b.slug});
const product=id=>({kind:"product",id}),post=id=>({kind:"blog",id});

test("migration creates preview_links and rejects a row with both targets",async()=>{
  assert.equal((await q("SELECT to_regclass('public.preview_links') AS t")).rows[0].t,"preview_links");
  const p=await draftProduct(),b=await draftBlog();
  const productId=(await q("SELECT id FROM products WHERE public_key=$1",[p.id])).rows[0].id;
  await assert.rejects(q("INSERT INTO preview_links(product_id,page_id,token) VALUES($1,$2,'both-targets')",[productId,b.id]),e=>e.code==="23514");
  await assert.rejects(q("INSERT INTO preview_links(token) VALUES('no-target')"),e=>e.code==="23514");
});

test("ensure returns the same token twice",async()=>{
  for(const [target,id] of [[product,(await draftProduct()).id],[post,(await draftBlog()).id]]){
    const a=await previews.ensure(admin,target(id)),b=await previews.ensure(admin,target(id));
    assert.ok(a);assert.deepEqual(b,a);assert.equal(a.path,"/preview/"+a.token);
  }
});

test("regenerate invalidates the old token",async()=>{
  const p=await draftProduct(),old=await previews.ensure(admin,product(p.id)),fresh=await previews.regenerate(admin,product(p.id));
  assert.notEqual(fresh.token,old.token);
  assert.equal(await previews.resolve(old.token),null);
  assert.deepEqual(await previews.resolve(fresh.token),{kind:"product",id:p.id});
  assert.deepEqual(await previews.ensure(admin,product(p.id)),fresh);
  const published=await draftBlog();await publishBlog(published);
  await rejectsWith(previews.regenerate(admin,post(published.id)),409);
});

test("revoke makes resolve null",async()=>{
  const b=await draftBlog(),link=await previews.ensure(admin,post(b.id));
  assert.deepEqual(await previews.resolve(link.token),{kind:"blog",id:b.id});
  await previews.revoke(admin,post(b.id));
  assert.equal(await previews.resolve(link.token),null);
  await previews.revoke(admin,post(b.id));
  assert.notEqual((await previews.ensure(admin,post(b.id))).token,link.token,"a new link after revoking");
});

test("publishing the product makes resolve null",async()=>{
  const p=await draftProduct(),link=await previews.ensure(admin,product(p.id));
  await q("UPDATE products SET status='published' WHERE public_key=$1",[p.id]);
  assert.equal(await previews.resolve(link.token),null);
});

test("publishing the blog makes resolve null",async()=>{
  const b=await draftBlog(),link=await previews.ensure(admin,post(b.id));
  await publishBlog(b);
  assert.equal(await previews.resolve(link.token),null);
});

test("a product that is published and then set back to draft does not revive its old link",async()=>{
  const p=await draftProduct(),old=await previews.ensure(admin,product(p.id));
  await q("UPDATE products SET status='published' WHERE public_key=$1",[p.id]);
  await q("UPDATE products SET status='draft' WHERE public_key=$1",[p.id]);
  assert.equal(await previews.resolve(old.token),null,"the link that may already have been shared stays dead");
  const fresh=await previews.ensure(admin,product(p.id));
  assert.notEqual(fresh.token,old.token);
  assert.deepEqual(await previews.resolve(fresh.token),{kind:"product",id:p.id});
});

test("a blog that is published and then unpublished does not revive its old link",async()=>{
  const b=await draftBlog(),old=await previews.ensure(admin,post(b.id));
  await publishBlog(b);
  await q("UPDATE pages SET status='draft' WHERE id=$1",[b.id]);
  assert.equal(await previews.resolve(old.token),null);
  const fresh=await previews.ensure(admin,post(b.id));
  assert.notEqual(fresh.token,old.token);
});

test("resolve of an empty or unknown string is null",async()=>{
  for(const value of ["","x","nope".repeat(30),"A".repeat(43),null,undefined,42])assert.equal(await previews.resolve(value),null);
});

test("token has 43 chars of base64url (256 bits)",async()=>{
  const link=await previews.ensure(admin,product((await draftProduct()).id));
  assert.match(link.token,/^[A-Za-z0-9_-]{43}$/);
});

test("ensure on a published target returns null",async()=>{
  const b=await draftBlog();await publishBlog(b);
  assert.equal(await previews.ensure(admin,post(b.id)),null);
  await rejectsWith(previews.ensure(admin,post(randomUUID())),404,"NOT_FOUND");
});

test("ensure requires the permission that edits that resource",async()=>{
  const asked=[],spy=async(headers,permission)=>{asked.push(permission);return authorize(headers,permission);};
  const svc=(await import("../../src/server/content/preview-links.ts")).createPreviewLinkService({pool:database.pool,authorize:spy});
  const p=await draftProduct(),b=await draftBlog();
  await svc.ensure(admin,product(p.id));await svc.regenerate(admin,product(p.id));await svc.revoke(admin,product(p.id));
  await svc.ensure(admin,post(b.id));await svc.regenerate(admin,post(b.id));await svc.revoke(admin,post(b.id));
  assert.deepEqual(asked,["catalog:write","catalog:write","catalog:write","content:write","content:write","content:write"]);
  const deny=(await import("../../src/server/content/preview-links.ts")).createPreviewLinkService({pool:database.pool,authorize:async()=>{throw Object.assign(new Error("no"),{status:403,code:"FORBIDDEN"});}});
  await rejectsWith(deny.ensure(admin,product(p.id)),403,"FORBIDDEN");
});

test("POST preview_link get returns a path for a draft and 400 on unknown fields",async()=>{
  const runtimeMod=await import("../../src/server/content/runtime.ts");
  const prior={...process.env};
  Object.assign(process.env,{AUTH_ENABLED:"1",AUTH_SECRET:secret,AUTH_BASE_URL:"http://localhost:3000",CMS_BACKEND:"postgres",DATABASE_URL:temporary.url});
  try{
    const b=await draftBlog();
    const call=body=>runtimeMod.handleContentRequest(new Request("http://localhost:3000/api/admin/content",{method:"POST",headers:new Headers({origin:"http://localhost:3000","content-type":"application/json",cookie:admin.get("cookie")}),body:JSON.stringify(body)}));
    const ok=await call({action:"preview_link",op:"get",kind:"blog",id:b.id});
    assert.equal(ok.status,200);const json=await ok.json();assert.match(json.path,/^\/preview\/[A-Za-z0-9_-]{43}$/);
    assert.equal((await call({action:"preview_link",op:"get",kind:"blog",id:b.id,extra:1})).status,400);
    assert.equal((await call({action:"preview_link",op:"nope",kind:"blog",id:b.id})).status,400);
    assert.equal(await runtimeMod.resolvePreviewLink(""),null);
    assert.deepEqual(await runtimeMod.resolvePreviewLink(json.token),{kind:"blog",id:b.id});
  }finally{for(const k of Object.keys(process.env))if(!(k in prior))delete process.env[k];Object.assign(process.env,prior);}
});
