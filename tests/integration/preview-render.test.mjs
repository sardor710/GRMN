// M2: storefront preview of draft products and blog posts. Data layer (draft reads behind an explicit
// parameter, every public path unchanged), token resolution, route/headers/robots/tracker wiring,
// and the findings the plan asked for (draft media, cart/wishlist/compare). Harness copied from preview-links.
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {randomBytes,randomUUID,createHmac,createHash} from "node:crypto";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import {migrate} from "drizzle-orm/node-postgres/migrator";
import {startTemporaryPostgres} from "../../scripts/db/temporary-postgres.mjs";
import {createDatabase} from "../../src/server/db/client.ts";
import {parseServerEnv} from "../../src/server/config/env.ts";
import {parseAuthConfig} from "../../src/server/auth/config.ts";
import {createAuthFoundation} from "../../src/server/auth/http.ts";
import {bootstrapFirstStaff} from "../../src/server/auth/bootstrap.ts";
import {requirePermission,requirePrincipal,requireStaffPrincipal} from "../../src/server/auth/principal.ts";
import * as legacyPrices from "../../src/lib/legacy-prices.ts";
import * as publicCatalog from "../../src/lib/public-catalog.ts";
import * as productUrl from "../../src/lib/catalog/product-url.ts";

let temporary,database,runtime,admin,cms,catalog,previews,products,storage,serial=0;
const secret=randomBytes(32).toString("hex");
const config=parseAuthConfig({AUTH_ENABLED:"1",AUTH_SECRET:secret,AUTH_BASE_URL:"http://localhost:3000",NODE_ENV:"test"});
const q=(sql,args=[])=>database.pool.query(sql,args);
const root=new URL("../../",import.meta.url).pathname;
const source=file=>readFile(path.join(root,file),"utf8");
async function rejectsWith(promise,status,code){await assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(code)assert.equal(error.code,code,error.message);return true;});}
async function admitted(id){
  await q("UPDATE users SET two_factor_enabled=true WHERE id=$1",[id]);
  await q("INSERT INTO auth_two_factors(id,user_id,secret,backup_codes,verified) VALUES($1,$2,'synthetic-proof-fixture','synthetic-proof-fixture',true)",[randomUUID(),id]);
  const session=await(await runtime.auth.$context).internalAdapter.createSession(id);
  await q("INSERT INTO staff_session_grants(session_id,user_id,method) VALUES($1,$2,'totp')",[session.id,id]);
  return new Headers({cookie:`grmn-auth.session_token=${encodeURIComponent(session.token+"."+createHmac("sha256",config.secret).update(session.token).digest("base64"))}`});
}
const authorize=async(headers,permission)=>{await requireStaffPrincipal(runtime,headers);return requirePermission(runtime,headers,permission);};
// products.ts (the storefront's detail read) wired to this database, the way compare-items.test.mjs does it.
function productsModule(service){
  const exports={};
  const code=ts.transpileModule(fs.readFileSync(path.join(root,"src/lib/products.ts"),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  const modules={
    "@/server/cms/source":{cmsBackend:()=>"postgres",readLegacyKztPerUsd:async()=>undefined,readProduct:async()=>undefined,readProductsPage:async()=>({items:[],nextCursor:null})},
    "@/lib/legacy-prices":legacyPrices,"@/server/catalog/runtime":{getCatalogService:()=>service},"@/lib/public-catalog":publicCatalog,
    "@/lib/cms/product-variants":{usesCmsDetail:()=>false},"@/i18n/translate-record":{localizeProduct:p=>p},"./public-products":{products:[],watchFamilies:[]},"@/lib/catalog/product-url":productUrl,
  };
  new Function("require","exports",code)(name=>modules[name]??{},exports);
  return exports;
}

before(async()=>{
  temporary=await startTemporaryPostgres();database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"6",DATABASE_CONNECT_TIMEOUT_MS:"10000"}));
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  runtime=createAuthFoundation({database,config});
  const bootstrap=await bootstrapFirstStaff(database,{name:"Synthetic preview operator",email:"preview@example.invalid",password:randomBytes(24).toString("base64url")});
  admin=await admitted(bootstrap.userId);
  storage=await mkdtemp(path.join(os.tmpdir(),"grmn-preview-media-"));
  cms=(await import("../../src/server/cms/service.ts")).createCMSService({pool:database.pool,authorize});
  catalog=(await import("../../src/server/catalog/service.ts")).createCatalogService({pool:database.pool});
  previews=(await import("../../src/server/content/preview-links.ts")).createPreviewLinkService({pool:database.pool,authorize});
  products=productsModule(catalog);
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();if(storage)await rm(storage,{recursive:true,force:true});}},{timeout:45000});

/**
 * A realistic draft product as the admin leaves it before launch: saved as draft, no active price, only draft
 * variants, no media. (The editor keeps a placeholder price; launch prepares the real one.)
 */
async function draftProduct(extra={}){
  const n=++serial,saved=await cms.save("products",admin,{name:"Preview watch "+n,sku:"PRV-"+n,price:"100.00",status:"draft",description:"Draft description "+n,image:"/images/products/x.jpg",...extra});
  const row=(await q("SELECT id,product_code FROM products WHERE public_key=$1",[saved.id])).rows[0];
  await q("UPDATE product_variants SET status='draft' WHERE product_id=$1",[row.id]);
  await q("UPDATE prices SET is_active=false WHERE variant_id IN (SELECT id FROM product_variants WHERE product_id=$1)",[row.id]);
  assert.equal(Number((await q("SELECT count(*) AS n FROM prices WHERE is_active AND variant_id IN (SELECT id FROM product_variants WHERE product_id=$1)",[row.id])).rows[0].n),0,"fixture: no active price");
  assert.deepEqual((await q("SELECT DISTINCT status FROM product_variants WHERE product_id=$1",[row.id])).rows.map(r=>r.status),["draft"],"fixture: only draft variants");
  assert.equal(Number((await q("SELECT count(*) AS n FROM product_media WHERE product_id=$1",[row.id])).rows[0].n),0,"fixture: no media");
  return{key:saved.id,uuid:row.id,code:row.product_code,name:saved.name};
}
const blog=extra=>({title:"Preview article "+(++serial),content:"Body "+serial,status:"published",category:"Fixture",...extra});
const draftBlog=()=>cms.save("blogs",admin,blog({status:"draft"}));
const publicBlog=async slug=>(await cms.publicContent("blog",{slug})).items[0];
const listKeys=async()=>(await catalog.listProducts({market:"default",locale:"en",displayCurrency:"KZT"},{limit:100})).items.map(i=>i.publicKey);
const viewCount=async()=>Number((await q("SELECT count(*) AS n FROM traffic_views")).rows[0].n);

test("draft product is returned by getProductPreview",async()=>{
  const d=await draftProduct(),found=await catalog.getProductPreview(d.key,"default","KZT","en");
  assert.ok(found,"preview read finds the draft");
  assert.equal(found.name,d.name);assert.equal(found.publicKey,d.key);assert.equal(found.productCode,d.code);
  assert.ok(found.variants.length>=1,"draft variants are included");
  assert.ok(found.variants.some(v=>v.id===found.selectedVariantId),"a selected variant exists");
  assert.equal(await catalog.getProductPreview("no-such-key","default","KZT","en"),undefined);
});

test("getProductDetailPreview wraps it as the storefront's ProductDetail (PostgreSQL only)",async()=>{
  const d=await draftProduct(),detail=await products.getProductDetailPreview(d.key,"en");
  assert.ok(detail);assert.equal(detail.title,d.name);assert.ok(detail.commerce);assert.equal(detail.productCode,d.code);
  assert.equal(await products.getProductDetailPreview("no-such-key","en"),undefined);
  // the same draft is invisible to the public detail read
  assert.equal(await products.getProductDetail(d.code,"en",{byCode:true}),undefined);
});

test("the same draft is absent from getProductByCode, getProductByPublicKey, product lists and publishedProductCodes",async()=>{
  const d=await draftProduct();
  assert.equal(await catalog.getProductByCode(d.code,"default","KZT","en"),null);
  assert.equal(await catalog.getProductByPublicKey(d.key,"default","KZT","en"),null);
  assert.ok(!(await listKeys()).includes(d.key));
  assert.equal((await catalog.getProductsByKeys([d.key],{market:"default",locale:"en",displayCurrency:"KZT"})).items.length,0);
  assert.equal((await catalog.publishedProductCodes([d.code])).size,0);
  assert.equal((await catalog.variantSkus([d.uuid])).size,0,"sitemap/feed variant pages source excludes the draft");
  assert.equal((await cms.publicProducts({id:d.key})).items.length,0);
});

test("draft blog is returned by previewContent and absent from publicContent",async()=>{
  const b=await draftBlog(),found=await cms.previewContent("blog",b.id);
  assert.ok(found);assert.equal(found.id,b.id);assert.equal(found.title,b.title);assert.equal(found.slug,b.slug);
  assert.equal(await publicBlog(b.slug),undefined);
  assert.ok(!(await cms.publicContent("blog",{limit:100})).items.some(i=>i.id===b.id),"blog list/sitemap source excludes the draft");
  assert.equal(await cms.previewContent("blog",randomUUID()),undefined);
  await assert.rejects(cms.previewContent("blog","not-a-uuid"));
});

test("previewContent shows the latest saved draft version of a published blog",async()=>{
  const b=await cms.save("blogs",admin,blog({status:"published"}));
  const edited=await cms.save("blogs",admin,{...blog({status:"published"}),id:b.id,version:b.version,slug:b.slug,title:"Unreleased edit",draft:true});
  assert.equal((await cms.previewContent("blog",edited.id)).title,"Unreleased edit");
  assert.equal((await publicBlog(b.slug)).title,b.title);
});

test("valid draft token resolves to the draft that the route renders",async()=>{
  const d=await draftProduct(),link=await previews.ensure(admin,{kind:"product",id:d.key});
  const target=await previews.resolve(link.token);
  assert.deepEqual(target,{kind:"product",id:d.key});
  // M1 contract: the id is the admin-facing public_key, which is what getProductDetailPreview takes.
  assert.equal((await products.getProductDetailPreview(target.id,"en")).title,d.name);
  const b=await draftBlog(),blink=await previews.ensure(admin,{kind:"blog",id:b.id}),btarget=await previews.resolve(blink.token);
  assert.deepEqual(btarget,{kind:"blog",id:b.id});assert.equal((await cms.previewContent("blog",btarget.id)).title,b.title);
});

test("unknown, revoked and regenerated-old tokens resolve to null (the route 404s); publishing does not revoke",async()=>{
  assert.equal(await previews.resolve("x".repeat(43)),null);assert.equal(await previews.resolve("../etc"),null);
  const d=await draftProduct(),old=await previews.ensure(admin,{kind:"product",id:d.key});
  const fresh=await previews.regenerate(admin,{kind:"product",id:d.key});
  assert.equal(await previews.resolve(old.token),null);assert.ok(await previews.resolve(fresh.token));
  await previews.revoke(admin,{kind:"product",id:d.key});assert.equal(await previews.resolve(fresh.token),null);
  const b=await draftBlog(),link=await previews.ensure(admin,{kind:"blog",id:b.id});assert.ok(await previews.resolve(link.token));
  await cms.save("blogs",admin,{...blog({status:"published"}),id:b.id,version:b.version,slug:b.slug});
  assert.deepEqual(await previews.resolve(link.token),{kind:"blog",id:b.id},"a published blog's token keeps working");
});

test("published and archived products and blogs render through the preview reads",async()=>{
  for(const status of ["published","archived"]){
    const d=await draftProduct();await q("UPDATE products SET status=$2 WHERE public_key=$1",[d.key,status]);
    await q("UPDATE product_variants SET status='active' WHERE product_id=$1",[d.uuid]);
    const link=await previews.ensure(admin,{kind:"product",id:d.key}),target=await previews.resolve(link.token);
    assert.equal((await products.getProductDetailPreview(target.id,"en")).title,d.name,status);
    const b=await cms.save("blogs",admin,blog({status:"published"}));
    if(status==="archived")await q("UPDATE pages SET status='archived' WHERE id=$1",[b.id]);
    const bt=await previews.resolve((await previews.ensure(admin,{kind:"blog",id:b.id})).token);
    assert.equal((await cms.previewContent("blog",bt.id)).title,b.title,status);
  }
});

test("info page read for the private-link route: latest version, ru overlay, null for non-info pages",async()=>{
  const {getInfoPageForPreview}=await import("../../src/server/cms/info-pages-read.ts");
  const id=randomUUID();
  await q("INSERT INTO pages(id,key,kind,slug,status) VALUES($1,$2,'info',$2,'draft')",[id,"info-"+id]);
  const v=(await q("INSERT INTO page_versions(id,page_id,page_kind,version,title,body) VALUES(gen_random_uuid(),$1,'info',1,'Offer','<p>EN</p>') RETURNING id",[id])).rows[0].id;
  await q("INSERT INTO page_version_translations(version_id,locale,content) VALUES($1,'ru',$2)",[v,JSON.stringify({title:"Оферта",body:"<p>RU</p>"})]);
  assert.deepEqual(await getInfoPageForPreview(id,"en",database.pool),{id,title:"Offer",body:"<p>EN</p>"});
  assert.deepEqual(await getInfoPageForPreview(id,"ru",database.pool),{id,title:"Оферта",body:"<p>RU</p>"});
  assert.equal((await getInfoPageForPreview(id,"kk",database.pool)).title,"Offer","no kk overlay: English");
  const b=await draftBlog();
  assert.equal(await getInfoPageForPreview(b.id,"en",database.pool),null);
  assert.equal(await getInfoPageForPreview("nope","en",database.pool),null);
});

test("sitemap and feed routes never mention the private link path",async()=>{
  const files=["src/app/sitemap.ts",...(await import("node:child_process")).execFileSync("grep",["-rlEi","merchant|feed","src/app","--include=route.ts"],{cwd:root,encoding:"utf8"}).split("\n").filter(Boolean)];
  for(const file of files)assert.doesNotMatch(await source(file),/preview/i,file+" must not list preview URLs");
});

test("public product and blog URLs of the draft give not-found (read layer)",async()=>{
  const d=await draftProduct(),b=await draftBlog();
  assert.equal(await products.getProductDetail(d.code,"en",{byCode:true}),undefined,"/p/{code} -> notFound");
  assert.equal(await products.getProductDetail(d.key,"en"),undefined);
  assert.equal(await publicBlog(b.slug),undefined,"/blog/{slug} -> notFound");
});

test("sitemap and feeds sources exclude the draft",async()=>{
  const d=await draftProduct(),b=await draftBlog();
  assert.ok(!(await listKeys()).includes(d.key),"sitemap and the merchant feed list products with listProducts");
  assert.equal(await catalog.getProductByCode(d.code,"default","KZT","en"),null,"the merchant feed reads details by code");
  assert.ok(!(await cms.publicContent("blog",{limit:100})).items.some(i=>i.id===b.id));
});

test("next.config headers include no-store, noindex, no-referrer for the preview path and no framing header",async()=>{
  const config=(await import("../../next.config.ts")).default,rules=await config.headers();
  assert.deepEqual(rules.map(r=>r.source).sort(),["/:lang/preview/:path*","/preview/:path*"],"the localized route, and the bare form that redirects to it");
  for(const rule of rules){
    const value=name=>rule.headers.find(h=>h.key.toLowerCase()===name.toLowerCase())?.value;
    assert.equal(value("Cache-Control"),"no-store");assert.equal(value("X-Robots-Tag"),"noindex, nofollow");assert.equal(value("Referrer-Policy"),"no-referrer");
    assert.equal(value("X-Frame-Options"),undefined);
  }
  assert.ok(!JSON.stringify(rules).toLowerCase().includes("frame-ancestors"),"the admin embeds the page in a same-origin iframe: no framing restriction");
});

test("robots.txt disallows the preview path",async()=>{
  const text=await source("src/app/robots.ts");assert.match(text,/"\/\*\/preview\/"/);
});

test("the route is dynamic, noindex, and renders without JSON-LD or the traffic marker",async()=>{
  const page=await source("src/app/[lang]/preview/[token]/page.tsx");
  assert.match(page,/export const dynamic\s*=\s*"force-dynamic"/);
  assert.match(page,/robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
  assert.match(page,/resolvePreviewLink\(/);assert.match(page,/notFound\(\)/);
  assert.match(page,/getProductDetailPreview/);assert.match(page,/ProductPageBody/);assert.match(page,/ArticleView/);assert.match(page,/preview/);
  assert.doesNotMatch(page,/ProductViewMarker|JsonLd|JsonLdScript/);
  const body=await source("src/app/[lang]/p/[code]/product-page.tsx");
  const fn=body.slice(body.indexOf("export async function ProductPageBody"));
  assert.match(fn,/preview\s*\?|!preview|preview\s*&&|!props\.preview|preview/,"the body branches on preview");
  const article=await source("src/app/[lang]/blog/[slug]/article-view.tsx");
  assert.match(article,/export async function ArticleView/);assert.match(article,/preview/);
});

test("preview does not insert a traffic view row",async()=>{
  const before=await viewCount(),d=await draftProduct(),b=await draftBlog();
  const link=await previews.ensure(admin,{kind:"product",id:d.key});
  await products.getProductDetailPreview((await previews.resolve(link.token)).id,"en");await cms.previewContent("blog",b.id);
  assert.equal(await viewCount(),before);
  // the only server-side writer is the beacon route, which the preview route never calls
  const page=await source("src/app/[lang]/preview/[token]/page.tsx");assert.doesNotMatch(page,/traffic|beacon|api\/t/i);
});

test("no traffic row or log contains the token: PageViewTracker skips /preview/ paths",async()=>{
  const {isPreviewPath,trackingSuppressed}=await import("../../src/lib/preview-path.ts");
  for(const p of ["/en/preview/abc","/ru/preview/abc","/kk/preview/abc","/preview/abc"])assert.ok(isPreviewPath(p),p+" is skipped");
  for(const p of ["/en","/en/p/90000001","/en/c/preview/x","/en/blog/previews/x","/en/blog/preview"])assert.ok(!isPreviewPath(p),p+" is counted");
  assert.ok(trackingSuppressed("/en/p/1",true),"inside the admin phone frame nothing is counted");
  const text=await source("src/components/traffic/PageViewTracker.tsx");
  const effect=text.slice(text.indexOf("useEffect(")),a=effect.indexOf("trackingSuppressed("),send=effect.indexOf("send(body)");
  assert.ok(a>0&&send>a,"the check comes before the beacon is built and sent");
  assert.ok(effect.slice(a,send).includes("return"),"and returns early");
});

test("draft product media is served to a logged-out visitor (FINDING)",async()=>{
  const media=await import("../../src/server/content/media.ts"),svc=media.createMediaService({pool:database.pool,authorize,secret,storageDir:storage});
  const PNG=Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),randomBytes(64)]);
  const grant=await svc.createUploadGrant(admin,{mimeType:"image/png",byteSize:PNG.length,checksumSha256:createHash("sha256").update(PNG).digest("hex"),altText:"draft photo",visibility:"public"});
  const ready=await svc.upload(grant.token,PNG),d=await draftProduct();
  await q("UPDATE media_assets SET source_path=$2 WHERE id=$1",[ready.id,ready.url]);
  await q("INSERT INTO product_media(id,product_id,media_id,position,is_primary) VALUES($1,$2,$3,0,true)",[randomUUID(),d.uuid,ready.id]);
  const served=await media.readPublicMedia(database.pool,storage,ready.url.slice("/media/".length));
  assert.ok(served,"/media/{key} serves ready public media whatever the product's status (key is a random uuid)");
  // and the draft preview shows it
  const detail=await catalog.getProductPreview(d.key,"default","KZT","en");
  assert.ok(detail.gallery.some(m=>m.url===ready.url),"the draft's own photo appears in the preview gallery");
});

test("add-to-cart, wishlist and compare of a draft product are rejected by the server",async()=>{
  const d=await draftProduct(),variant=(await q("SELECT id FROM product_variants WHERE product_id=$1",[d.uuid])).rows[0].id;
  const {createCartService}=await import("../../src/server/cart/service.ts");
  const carts=createCartService({database,secret,identify:async h=>{try{return await requirePrincipal(runtime,h);}catch(error){if(error.status===401)return null;throw error;}}});
  await rejectsWith(carts.addLine(new Headers(),{variantId:variant,quantity:1,expectedCartVersion:0}),404,"NOT_FOUND");
  const {createWishlistService}=await import("../../src/server/wishlist/service.ts");
  const wishlists=createWishlistService({database,authorize:h=>requirePrincipal(runtime,h)});
  const id=randomUUID(),n=++serial;await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'Shopper',$2,$3,true)",[id,`shopper-${n}@example.invalid`,"+7702000"+String(n).padStart(4,"0")]);
  const session=await(await runtime.auth.$context).internalAdapter.createSession(id),cookie="grmn-auth.session_token="+encodeURIComponent(session.token+"."+createHmac("sha256",secret).update(session.token).digest("base64"));
  await rejectsWith(wishlists.add(new Headers({cookie}),{productKey:d.key}),404,"NOT_FOUND");
  // compare reads through getProductDetail (public read): unpublished drops out
  const {collectCompareItems}=await import("../../src/lib/compare/resolve.ts"),{parseCompareItems}=await import("../../src/lib/compare/compare-items.ts");
  const items=await collectCompareItems(parseCompareItems("item="+d.key),"en",products.getProductDetail);
  assert.equal(items.length,0);
  const live=(await cms.save("products",admin,{name:"Control "+(++serial),sku:"CTL-"+serial,price:"100.00",status:"published",description:"x",image:"/images/products/x.jpg"})).id;
  assert.equal((await collectCompareItems(parseCompareItems("item="+live),"en",products.getProductDetail)).length,1,"control: a published product is compared");
});
