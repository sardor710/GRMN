// M2: info pages, footer config and storefront readers. Harness copied from preview-links.
// Task 18A: scheduled publishing on Task 08's versioned CMS, draft isolation, restoring a prior
// version, slug redirects, rich-text sanitization, product-referenced merchandising collections,
// and authorized scoped media uploads (MIME, magic bytes, size, checksum, expiring grant, immutable
// key, private namespace, orphan cleanup after a grace period).
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {randomBytes,randomUUID,createHmac,createHash} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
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

let footerService,infoPages,footer,reader,previews,temporary,database,runtime,admin,cms,storage,serial=0;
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

before(async()=>{
  temporary=await startTemporaryPostgres();database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"6",DATABASE_CONNECT_TIMEOUT_MS:"10000"}));
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  runtime=createAuthFoundation({database,config});
  const bootstrap=await bootstrapFirstStaff(database,{name:"Synthetic content operator",email:"content@example.invalid",password:randomBytes(24).toString("base64url")});
  admin=await admitted(bootstrap.userId);
  storage=await mkdtemp(path.join(os.tmpdir(),"grmn-media-test-"));
  cms=(await import("../../src/server/cms/service.ts")).createCMSService({pool:database.pool,authorize});
  previews=(await import("../../src/server/content/preview-links.ts")).createPreviewLinkService({pool:database.pool,authorize});
  infoPages=(await import("../../src/server/cms/info-pages.ts")).createInfoPageService({pool:database.pool,authorize});
  footer=await import("../../src/server/cms/footer.ts");
  footerService=footer.createFooterService({pool:database.pool,authorize});
  reader=await import("../../src/server/cms/info-pages-read.ts");
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();if(storage)await rm(storage,{recursive:true,force:true});}},{timeout:45000});



const page=(extra={})=>({title:"Offer "+(++serial),body:"<h2>Terms</h2><p>Hello <script>alert(1)</script><strong>world</strong></p><table><tbody><tr><td>1</td></tr></tbody></table>",status:"published",...extra});

test("create, sanitize, slug uniqueness, optimistic version",async()=>{
  const a=await infoPages.save(admin,page({title:"Public Offer"}));
  assert.equal(a.slug,"public-offer");assert.equal(a.status,"published");assert.ok(!a.body.includes("<script"));assert.ok(a.body.includes("<table"));
  const b=await infoPages.save(admin,page({title:"Public Offer"}));
  assert.equal(b.slug,"public-offer-2");
  await rejectsWith(infoPages.save(admin,{...page(),id:a.id,version:a.version+5}),409,"VERSION_CONFLICT");
  await rejectsWith(infoPages.save(admin,{...page({body:"<p>x</p>"}),id:a.id}),409,"VERSION_CONFLICT");
  const c=await infoPages.save(admin,{...page({title:"Public Offer v2",body:"plain text line"}),id:a.id,version:a.version,slug:a.slug});
  assert.equal(c.version,a.version+1);assert.equal(c.body,"<p>plain text line</p>");
  await rejectsWith(infoPages.save(admin,{...page(),id:a.id,version:c.version,slug:"other"}),409,"CONFLICT");
  await rejectsWith(infoPages.save(admin,page({body:" "})),400,"INVALID_INPUT");
  await rejectsWith(infoPages.save(new Headers(),page()),401);
});

test("public reader returns published pages only, localized with English fallback",async()=>{
  const published=await infoPages.save(admin,page({title:"Warranty",translations:{ru:{title:"Гарантия",body:"<p>Текст</p>"}}}));
  const draft=await infoPages.save(admin,page({title:"Hidden draft",status:"draft"}));
  assert.equal((await reader.readInfoPage(published.slug,"en",database.pool)).title,"Warranty");
  const ru=await reader.readInfoPage(published.slug,"ru",database.pool);assert.equal(ru.title,"Гарантия");assert.deepEqual(ru.indexedLocales,["en","ru"]);
  assert.equal((await reader.readInfoPage(published.slug,"kk",database.pool)).title,"Warranty");
  assert.equal(await reader.readInfoPage(draft.slug,"en",database.pool),null);
  // unpublish: back to draft, 404 publicly, but the private link still works
  const down=await infoPages.save(admin,{...page({title:"Warranty"}),id:published.id,version:published.version,status:"draft",slug:published.slug});
  assert.equal(await reader.readInfoPage(published.slug,"en",database.pool),null);
  const link=await previews.ensure(admin,{kind:"page",id:down.id});assert.ok(link.token);
  assert.equal((await reader.getInfoPageForPreview(down.id,"en",database.pool)).title,"Warranty");
});

test("sitemap list: published and indexable only; no draft, noIndex, archived",async()=>{
  const ok=await infoPages.save(admin,page({title:"Sitemap ok"}));
  const noindex=await infoPages.save(admin,page({title:"Sitemap noindex",noIndex:true}));
  const draft=await infoPages.save(admin,page({title:"Sitemap draft",status:"draft"}));
  const gone=await infoPages.save(admin,page({title:"Sitemap gone"}));
  await infoPages.remove(admin,gone.id,gone.version);
  await previews.ensure(admin,{kind:"page",id:draft.id});
  const slugs=(await reader.listIndexableInfoPages(database.pool)).map(p=>p.slug);
  assert.ok(slugs.includes(ok.slug));
  for(const hidden of [noindex,draft])assert.ok(!slugs.includes(hidden.slug),hidden.title);
  assert.ok(!slugs.includes("sitemap-gone"));
});

test("footer: needs settings row, optimistic version, resolution hides unpublished pages, reset keeps the stamp",async()=>{
  await rejectsWith(footerService.save(admin,{version:0,columns:[]}),409,"SETTINGS_MISSING");
  await q("INSERT INTO store_settings(id) VALUES(1) ON CONFLICT(id) DO NOTHING").catch(async()=>{
    const rate=randomUUID();await q("INSERT INTO exchange_rate_versions(id,version,kzt_per_usd) VALUES($1,901,'500')",[rate]);
    await q("INSERT INTO store_settings(id,usd_display_enabled,active_exchange_rate_id) VALUES(1,true,$1) ON CONFLICT(id) DO NOTHING",[rate]);
  });
  assert.deepEqual(await footerService.get(admin),{version:0,columns:null});
  assert.equal(await footer.resolveFooterForStorefront("en",database.pool),null);
  const live=await infoPages.save(admin,page({title:"Footer live"}));
  const hidden=await infoPages.save(admin,page({title:"Footer hidden",status:"draft"}));
  const columns=[{id:"c1",title:{en:"Company",ru:"Компания"},items:[
    {id:"i1",type:"link",label:{en:"Blog"},href:"/blog"},{id:"i2",type:"page",label:{en:"Live",ru:"Живая"},pageId:live.id},{id:"i3",type:"page",label:{en:"Hidden"},pageId:hidden.id}]},
    {id:"c2",title:{en:"Only hidden"},items:[{id:"i4",type:"page",label:{en:"Hidden"},pageId:hidden.id}]}];
  await rejectsWith(footerService.save(admin,{version:3,columns}),409,"VERSION_CONFLICT");
  await rejectsWith(footerService.save(admin,{version:0,columns:[{id:"c",title:{en:"x"},items:[{id:"i",type:"page",label:{en:"x"},pageId:randomUUID()}]}]}),400,"INVALID_INPUT");
  await rejectsWith(footerService.save(admin,{version:0,columns:[{id:"c",title:{en:"x"},items:[{id:"i",type:"link",label:{en:"x"},href:"javascript:1"}]}]}),400,"INVALID_INPUT");
  const saved=await footerService.save(admin,{version:0,columns});assert.equal(saved.version,1);
  const resolved=await footer.resolveFooterForStorefront("ru",database.pool);
  assert.equal(resolved.length,1);assert.equal(resolved[0].title,"Компания");
  assert.deepEqual(resolved[0].items.map(i=>i.href),["/blog","/info/"+live.slug]);
  assert.equal(resolved[0].items[1].label,"Живая");
  // deleting the live page removes its footer item and moves the footer version
  const removed=await infoPages.remove(admin,live.id,live.version);
  assert.equal(removed.footer.version,2);
  const after=await footerService.get(admin);assert.ok(!JSON.stringify(after.columns).includes(live.id));
  assert.equal((await footer.resolveFooterForStorefront("en",database.pool))[0].items.length,1);
  const listed=(await infoPages.list(admin)).items;assert.ok(!listed.some(p=>p.id===live.id));
  // reset to built-in keeps a version stamp, so a stale editor still conflicts
  const reset=await footerService.save(admin,{version:2,columns:null});assert.deepEqual(reset,{version:3,columns:null});
  assert.equal(await footer.resolveFooterForStorefront("en",database.pool),null);
  await rejectsWith(footerService.save(admin,{version:2,columns}),409,"VERSION_CONFLICT");
});

test("footer bottom row: legal links to a page, © line and card logos persist, resolve, and a deleted page leaves the row",async()=>{
  const nda=await infoPages.save(admin,page({title:"NDA footer row"}));
  const current=await footerService.get(admin);
  const legal=[{id:"l1",type:"link",label:{en:"Terms"},href:"/terms"},{id:"l2",type:"page",label:{en:"NDA",ru:"Соглашение"},pageId:nda.id}];
  await rejectsWith(footerService.save(admin,{version:current.version,columns:null,legal:[{id:"l1",type:"page",label:{en:"x"},pageId:randomUUID()}]}),400,"INVALID_INPUT");
  const saved=await footerService.save(admin,{version:current.version,columns:null,legal,copyright:{en:"© Shop",ru:"© Магазин"},showPayments:false});
  assert.equal(saved.showPayments,false);assert.equal(saved.legal.length,2);
  const bottom=await footer.resolveFooterWithBottom("ru",database.pool);
  assert.equal(bottom.columns,null);assert.equal(bottom.copyright,"© Магазин");assert.equal(bottom.showPayments,false);
  assert.deepEqual(bottom.legal.map(i=>i.href),["/terms","/info/"+nda.slug]);assert.equal(bottom.legal[1].label,"Соглашение");
  assert.equal((await infoPages.list(admin)).items.find(p=>p.id===nda.id).inFooter,1);
  const removed=await infoPages.remove(admin,nda.id,nda.version);
  assert.deepEqual(removed.footer.legal.map(i=>i.id),["l1"]);
  const reset=await footerService.save(admin,{version:removed.footer.version,columns:null});
  assert.deepEqual(reset,{version:removed.footer.version+1,columns:null});
  assert.deepEqual(await footer.resolveFooterWithBottom("en",database.pool),{columns:null,legal:null,copyright:null,showPayments:true});
});

test("built-in pages: listed as drafts with today's text, edit and publish replaces /<slug>, no delete, no URL change",async()=>{
  const first=(await infoPages.list(admin)).items.filter(p=>p.system);
  assert.deepEqual(first.map(p=>p.slug).sort(),["about","contact","offer","payment","privacy","shipping-returns","terms"]);
  assert.ok(first.every(p=>p.status==="draft"&&p.version===1));
  assert.equal((await infoPages.list(admin)).items.filter(p=>p.system).length,7,"listing again does not duplicate");
  const terms=first.find(p=>p.slug==="terms");
  const full=await infoPages.get(admin,terms.id);
  assert.ok(full.body.length>200&&full.translations.ru.body.length>200&&full.translations.kk.title);
  assert.equal(await reader.readLegalOverride("terms","en",database.pool),null,"a draft keeps the built-in text");
  await rejectsWith(infoPages.remove(admin,terms.id,terms.version),409,"CONFLICT");
  await rejectsWith(infoPages.save(admin,{id:terms.id,version:terms.version,title:full.title,slug:"other",status:"draft",body:full.body}),409,"CONFLICT");
  const edited=await infoPages.save(admin,{id:terms.id,version:terms.version,title:"Our terms",status:"published",body:"<h2>Mine</h2><p>Custom terms</p>",translations:{ru:{title:"Наши условия",body:"<p>Свои</p>"}}});
  assert.equal(edited.version,2);
  const live=await reader.readLegalOverride("terms","ru",database.pool);
  assert.equal(live.title,"Наши условия");assert.ok(live.body.includes("Свои"));
  assert.equal((await reader.readLegalOverride("terms","en",database.pool)).title,"Our terms");
  assert.equal(await reader.readLegalOverride("offer","en",database.pool),null,"other built-in pages stay untouched");
  assert.ok(!(await reader.listIndexableInfoPages(database.pool)).some(p=>p.slug==="terms"),"built-in pages are not listed twice in the sitemap");
  // a footer page item to a built-in page links to /<slug>
  const { resolveFooterColumns } = await import("../../src/lib/footer/schema.ts");
  const out=resolveFooterColumns({version:1,columns:[{id:"c",title:{en:"x"},items:[{id:"i",type:"page",label:{en:"T"},pageId:terms.id}]}]},new Map([[terms.id,{slug:"terms"}]]),"en");
  assert.equal(out[0].items[0].href,"/terms");
  // back to draft returns the original text
  await infoPages.save(admin,{id:terms.id,version:edited.version,title:"Our terms",status:"draft",body:"<p>x</p>"});
  assert.equal(await reader.readLegalOverride("terms","en",database.pool),null);
});
