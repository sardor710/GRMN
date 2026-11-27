// Owner 2026-11-27 (plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md, T3.1–T3.4): automatic campaigns in
// quotes (one per item, the largest saving wins), the "can be combined" tick box and the tenge comparison for codes that
// are not combinable, and promo codes restricted to chosen customers and groups. Setup copied from quotes-promotions.
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {existsSync} from "node:fs";
import {randomUUID,randomBytes,createHmac,createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {migrate} from "drizzle-orm/node-postgres/migrator";
import {startTemporaryPostgres} from "../../scripts/db/temporary-postgres.mjs";
import {createDatabase} from "../../src/server/db/client.ts";
import {parseServerEnv} from "../../src/server/config/env.ts";
import {parseAuthConfig} from "../../src/server/auth/config.ts";
import {createAuthFoundation} from "../../src/server/auth/http.ts";
import {requirePrincipal} from "../../src/server/auth/principal.ts";

let temporary,database,runtime,mainId,serial=0;
const secret=randomBytes(32).toString("hex"),baseURL="http://localhost:3000",q=(sql,args=[])=>database.pool.query(sql,args);
async function rejectsWith(promise,status,code){await assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(code)assert.equal(error.code,code,error.message);return true;});}
const K=amountMinor=>({amountMinor:String(amountMinor),currency:"KZT"});
const KZ={kind:"inline",address:{recipientName:"Quote Buyer",phone:"+77010000000",countryCode:"KZ",city:"Almaty",line1:"Abay 1"}};

async function sessionCookie(id){const session=await(await runtime.auth.$context).internalAdapter.createSession(id);return "grmn-auth.session_token="+encodeURIComponent(session.token+"."+createHmac("sha256",secret).update(session.token).digest("base64"));}
async function owner(){const id=randomUUID(),n=++serial;await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'Quote owner',$2,$3,true)",[id,`quote-${n}@example.invalid`,"+7702000"+String(n).padStart(4,"0")]);return{id,headers:new Headers({cookie:await sessionCookie(id)})};}
const guestHeaders=token=>new Headers(token?{cookie:`grmn-cart=${token}`}:{});

async function product({price=10000,stock=50}={}){
  const id=randomUUID(),variant=randomUUID(),n=++serial;
  await q("INSERT INTO products(id,public_key,name,status) VALUES($1,$2,$3,'published')",[id,"quote-fixture-"+n,"Quote fixture "+n]);
  await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,$3,'Base',true,'active')",[variant,id,"QUOTE-SKU-"+n]);
  await q("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,$3)",[randomUUID(),variant,price]);
  await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,mainId]);
  await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,$4,0,'opening',$5,'synthetic:fixture')",[randomUUID(),variant,mainId,stock,"opening-"+variant]);
  return{id,variant};
}
async function setPrice(variant,amount){await q("UPDATE prices SET is_active=false WHERE variant_id=$1 AND is_active",[variant]);await q("INSERT INTO prices(id,variant_id,amount_minor,version) VALUES($1,$2,$3,2)",[randomUUID(),variant,amount]);}

// Activates a new tax configuration and shipping policy version (the owner's configurable policy).
async function policies({taxBps=0,mode="exclusive",shipping=1500,country="KZ",freeFrom=null}={}){
  const n=++serial,tax=randomUUID(),policy=randomUUID(),zone=randomUUID();
  await q("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,$2,$3,$4,'KZ')",[tax,n,mode,taxBps]);
  await q("INSERT INTO shipping_policy_versions(id,version) VALUES($1,$2)",[policy,n]);
  await q("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,$2,'Zone',$3::jsonb,true)",[zone,"zone-"+n,JSON.stringify([country])]);
  await q("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',$4)",[randomUUID(),policy,zone,shipping]);
  await q("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id,free_shipping_threshold_minor) VALUES(1,$1,$2,$3) ON CONFLICT (id) DO UPDATE SET active_tax_configuration_id=EXCLUDED.active_tax_configuration_id,active_shipping_policy_id=EXCLUDED.active_shipping_policy_id,free_shipping_threshold_minor=EXCLUDED.free_shipping_threshold_minor,version=store_settings.version+1",[tax,policy,freeFrom]);
  return{taxVersion:n,shippingVersion:n};
}
async function rate(kztPerUsd,{enable=true}={}){
  const id=randomUUID(),version=++serial;
  await q("INSERT INTO exchange_rate_versions(id,version,kzt_per_usd) VALUES($1,$2,$3)",[id,version,kztPerUsd]);
  await q("UPDATE store_settings SET active_exchange_rate_id=$1,usd_display_enabled=$2,version=version+1 WHERE id=1",[id,enable]);
  return{id,version};
}
async function coupon({code,kind="percentage",value=1000,stackable=false,usageLimit=null,perCustomer=null,minimum=0,status="active",startsAt=null,endsAt=null,variants=null}){
  const id=randomUUID();
  await q(`INSERT INTO promotions(id,code,name,kind,fixed_minor,percentage_bps,status,stackable,usage_limit,per_customer_limit,minimum_spend_minor,starts_at,ends_at,scope) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [id,code,"Coupon "+code,kind,kind==="fixed"?value:null,kind==="percentage"?value:null,status,stackable,usageLimit,perCustomer,minimum,startsAt,endsAt,variants?"variants":"all"]);
  for(const variant of variants??[])await q("INSERT INTO promotion_variants(promotion_id,variant_id) VALUES($1,$2)",[id,variant]);
  return id;
}
async function markdown({bps,variants,stackable=false}){
  const id=randomUUID();
  await q("INSERT INTO price_adjustment_rules(id,name,kind,percentage_bps,scope,status,stackable) VALUES($1,'Markdown','percentage',$2,'variants','active',$3)",[id,bps,stackable]);
  for(const variant of variants)await q("INSERT INTO price_adjustment_variants(rule_id,variant_id) VALUES($1,$2)",[id,variant]);
  return id;
}

let carts,pricing;
async function cartService(options={}){
  if(carts&&!Object.keys(options).length)return carts;
  const {createCartService}=await import("../../src/server/cart/service.ts");
  const service=createCartService({database,secret,...options,identify:async h=>{try{return await requirePrincipal(runtime,h);}catch(error){if(error.status===401)return null;throw error;}}});
  if(typeof service.quote!=="function")assert.fail("Task 13B requires cart quotes");
  if(!Object.keys(options).length)carts=service;
  return service;
}
async function pricingModules(){
  if(pricing)return pricing;
  for(const file of ["money.ts","quote.ts","coupons.ts"])assert.ok(existsSync(new URL("../../src/server/pricing/"+file,import.meta.url)),"Task 13B requires src/server/pricing/"+file);
  return pricing={...await import("../../src/server/pricing/quote.ts"),...await import("../../src/server/pricing/coupons.ts"),...await import("../../src/server/pricing/money.ts")};
}
async function fill(headers,lines){let version=0,cookie;for(const [variantId,quantity] of lines){const result=await(await cartService()).addLine(headers,{variantId,quantity,expectedCartVersion:version});version=result.cart.version;cookie=result.cookie?.token??cookie;}return{version,cookie};}
async function guestQuote(variant,input){const api=await cartService(),g=await api.addLine(guestHeaders(),{variantId:variant,quantity:1,expectedCartVersion:0});return api.quote(guestHeaders(g.cookie.token),{...input,cartVersion:g.cart.version});}
async function inTransaction(work){const client=await database.pool.connect();try{await client.query("BEGIN");const result=await work(client);await client.query("COMMIT");return result;}catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}}
// A checkout attempt for a quote (Task 14A creates these; here they are written directly).
async function attemptFor(quote,actor="user:test"){const id=randomUUID();await q("INSERT INTO checkout_attempts(id,cart_id,cart_version,quote_id,actor_scope,idempotency_key,request_hash) VALUES($1,$2,$3,$4,$5,$6,$7)",[id,quote.cartId,quote.cartVersion,quote.id,actor,"idem-"+randomUUID(),createHash("sha256").update(id).digest("hex")]);return id;}
async function writeOrder({attemptId=null,total,usdSnapshot=null,placed="now()"}){const id=randomUUID();await inTransaction(async client=>{await client.query(`INSERT INTO orders(id,checkout_attempt_id,contact_name,contact_phone,subtotal_minor,discount_minor,shipping_minor,tax_minor,total_minor,placed_at,usd_snapshot,payment_mode) VALUES($1,$2,'Buyer','+77010000000',$3,0,0,0,$3,${placed},$4,'demo')`,[id,attemptId,total,usdSnapshot]);await client.query("INSERT INTO order_addresses(id,order_id,kind,recipient_name,phone,country_code,city,line1) VALUES($1,$2,'structured','Buyer','+77010000000','KZ','Almaty','Abay 1')",[randomUUID(),id]);await client.query("INSERT INTO order_items(id,order_id,name,quantity,unit_price_minor,discount_minor,tax_minor,total_minor) VALUES($1,$2,'Snapshot item',1,$3,0,0,$3)",[randomUUID(),id,total]);});return id;}
const orderFor=(attemptId,total)=>writeOrder({attemptId,total});
async function couponQuote(code,lines=[[null,1]]){const buyer=await owner(),p=await product({price:20000});const {version}=await fill(buyer.headers,lines.map(([v,n])=>[v??p.variant,n]));const quote=await(await cartService()).quote(buyer.headers,{cartVersion:version,displayCurrency:"KZT",delivery:KZ,couponCode:code});return{buyer,quote};}

before(async()=>{
  temporary=await startTemporaryPostgres();
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"24"}));
  runtime=createAuthFoundation({database,config:parseAuthConfig({AUTH_ENABLED:"1",AUTH_SECRET:secret,AUTH_BASE_URL:baseURL,NODE_ENV:"test"})});
  mainId=randomUUID();await q("INSERT INTO stock_locations(id,key,name) VALUES($1,'main','Main stock location')",[mainId]);
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

async function campaign({code,bps=null,fixed=null,scope="variants",variants=[],products=[],categories=[],status="active",startsAt=null,endsAt=null}){
  const id=randomUUID();
  await q("INSERT INTO price_adjustment_rules(id,name,code,kind,percentage_bps,fixed_minor,scope,status,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
    [id,"Campaign "+code,code,bps!==null?"percentage":"fixed",bps,fixed,scope,status,startsAt,endsAt]);
  for(const v of variants)await q("INSERT INTO price_adjustment_variants(rule_id,variant_id) VALUES($1,$2)",[id,v]);
  for(const p of products)await q("INSERT INTO price_adjustment_products(rule_id,product_id) VALUES($1,$2)",[id,p]);
  for(const c of categories)await q("INSERT INTO price_adjustment_categories(rule_id,category_id) VALUES($1,$2)",[id,c]);
  return id;
}
async function category(parent=null){const id=randomUUID(),n=++serial;await q("INSERT INTO categories(id,key,name,parent_id) VALUES($1,$2,$3,$4)",[id,"cq-cat-"+n,"Category "+n,parent]);return id;}
const file=(productId,categoryId)=>q("INSERT INTO product_categories(product_id,category_id) VALUES($1,$2)",[productId,categoryId]);
async function quoteFor(buyer,lines,couponCode){const {version}=await fill(buyer.headers,lines);return(await cartService()).quote(buyer.headers,{cartVersion:version,displayCurrency:"KZT",delivery:KZ,...(couponCode?{couponCode}:{})});}
const units=quote=>quote.lines.map(l=>[l.baseUnitPrice.amountMinor,l.unitPrice.amountMinor,l.discount.amountMinor]);
let ended=0;const endCampaigns=async()=>{await q("UPDATE price_adjustment_rules SET status='archived',version=version+1 WHERE status='active'");ended++;};

test("T3.1: a parent category reaches products filed in a child; a whole product reaches a SKU added later",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const parent=await category(),child=await category(parent),a=await product({price:100000});await file(a.id,child);
  await campaign({code:"cat10",bps:1000,scope:"categories",categories:[parent]});
  const p=await product({price:50000});await campaign({code:"whole5",bps:500,products:[p.id]});
  // The original SKU is retired so the new one (same empty option set) can exist: the link is to the product, not a SKU.
  await q("UPDATE product_variants SET status='archived',is_default=false WHERE id=$1",[p.variant]);
  const later=randomUUID();await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,$3,'Later',true,'active')",[later,p.id,"CQ-LATER-"+(++serial)]);
  await q("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,40000)",[randomUUID(),later]);
  await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[later,mainId]);
  await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,5,0,'opening',$4,'synthetic:fixture')",[randomUUID(),later,mainId,"opening-"+later]);
  const quote=await quoteFor(await owner(),[[a.variant,1],[later,1]]);
  assert.deepEqual(units(quote),[["100000","90000","0"],["40000","38000","0"]]);
  assert.deepEqual(quote.campaigns.map(c=>[c.code,c.amount.amountMinor]).sort(),[["CAT10","10000"],["WHOLE5","2000"]]);
});

test("T3.2: two campaigns on one item do not stack; the larger saving wins and is named on the line",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const a=await product({price:20000000});
  await campaign({code:"small3",bps:300,variants:[a.variant]});await campaign({code:"big5",bps:500,variants:[a.variant]});
  const quote=await quoteFor(await owner(),[[a.variant,2]]);
  assert.deepEqual(units(quote),[["20000000","19000000","0"]]);
  assert.equal(quote.lines[0].campaign.code,"BIG5");
  assert.deepEqual(quote.campaigns,[{code:"BIG5",name:"Campaign big5",amount:K(2000000)}]);
});

test("T3.2: a campaign that ends after the quote makes the quote stale at revalidation",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const {revalidateQuote}=await pricingModules();
  const a=await product({price:100000});await campaign({code:"flash",bps:1000,variants:[a.variant]});
  const buyer=await owner(),quote=await quoteFor(buyer,[[a.variant,1]]);
  assert.equal(quote.total.amountMinor,"90000");
  await endCampaigns();
  await rejectsWith(inTransaction(client=>revalidateQuote(client,{quoteId:quote.id,cartId:quote.cartId,cartVersion:quote.cartVersion})),409,"QUOTE_STALE");
});

test("T3.3: 5% campaign (10 000 ₸) vs a 20 000 ₸ code that is not combinable: the code wins and the campaign comes off",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const a=await product({price:20000000});await campaign({code:"spring5",bps:500,variants:[a.variant]});
  await coupon({code:"save20k",kind:"fixed",value:2000000});
  const quote=await quoteFor(await owner(),[[a.variant,1]],"save20k");
  assert.deepEqual(units(quote),[["20000000","20000000","2000000"]]);
  assert.equal(quote.total.amountMinor,"18000000");assert.deepEqual(quote.campaigns,[]);assert.equal(quote.lines[0].campaign,undefined);
  assert.equal(quote.coupon.code,"save20k");
});

test("T3.3: a weaker code that is not combinable is refused with both amounts",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const a=await product({price:20000000});await campaign({code:"spring5b",bps:500,variants:[a.variant]});
  await coupon({code:"save8k",kind:"fixed",value:800000});
  await assert.rejects(quoteFor(await owner(),[[a.variant,1]],"save8k"),error=>{
    assert.equal(error.code,"COUPON_NOT_BETTER");assert.equal(error.status,409);
    assert.deepEqual(error.details,{currentDiscountMinor:"1000000",codeDiscountMinor:"800000"});return true;});
});

test("T3.3: partial coverage — only covered items lose the campaign and totals reconcile",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const x=await product({price:10000000}),y=await product({price:5000000});
  await campaign({code:"both10",bps:1000,variants:[x.variant,y.variant]});
  await coupon({code:"x-only",kind:"fixed",value:3000000,variants:[x.variant]});
  const quote=await quoteFor(await owner(),[[x.variant,1],[y.variant,1]],"x-only");
  assert.deepEqual(units(quote),[["10000000","10000000","3000000"],["5000000","4500000","0"]]);
  assert.equal(quote.total.amountMinor,String(10000000-3000000+4500000));
  assert.deepEqual(quote.campaigns.map(c=>[c.code,c.amount.amountMinor]),[["BOTH10","500000"]]);
  assert.equal(BigInt(quote.subtotal.amountMinor)-BigInt(quote.discount.amountMinor),BigInt(quote.total.amountMinor));
});

test("T3.3: a combinable code applies on top of the campaign price",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const a=await product({price:20000000});await campaign({code:"spring5c",bps:500,variants:[a.variant]});
  await coupon({code:"stack10",value:1000,stackable:true});
  const quote=await quoteFor(await owner(),[[a.variant,1]],"stack10");
  assert.deepEqual(units(quote),[["20000000","19000000","1900000"]]);
  assert.equal(quote.total.amountMinor,"17100000");assert.equal(quote.campaigns[0].code,"SPRING5C");
});

async function restricted(code,{customers=[],groups=[]}={}){
  const id=await coupon({code,kind:"fixed",value:100000});
  await q("UPDATE promotions SET customer_restricted=true WHERE id=$1",[id]);
  for(const u of customers)await q("INSERT INTO promotion_customers(promotion_id,user_id) VALUES($1,$2)",[id,u]);
  for(const g of groups)await q("INSERT INTO promotion_customer_groups(promotion_id,group_id) VALUES($1,$2)",[id,g]);
  return id;
}

test("T3.4: a restricted code needs sign-in, refuses non-members and accepts direct and group members",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const a=await product({price:1000000}),member=await owner(),grouped=await owner(),other=await owner();
  const group=randomUUID();await q("INSERT INTO customer_groups(id,name,kind) VALUES($1,'VIP','manual')",[group]);
  await q("INSERT INTO customer_group_members(group_id,user_id) VALUES($1,$2)",[group,grouped.id]);
  await restricted("vip-only",{customers:[member.id],groups:[group]});
  await rejectsWith(guestQuote(a.variant,{displayCurrency:"KZT",delivery:KZ,couponCode:"vip-only"}),409,"COUPON_SIGN_IN_REQUIRED");
  await rejectsWith(quoteFor(other,[[a.variant,1]],"vip-only"),409,"COUPON_NOT_FOR_ACCOUNT");
  assert.equal((await quoteFor(member,[[a.variant,1]],"vip-only")).discount.amountMinor,"100000");
  assert.equal((await quoteFor(grouped,[[a.variant,1]],"vip-only")).discount.amountMinor,"100000");
});

test("T3.4: membership removed between quote and checkout is refused at revalidation",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const {revalidateQuote}=await pricingModules();
  const a=await product({price:1000000}),member=await owner(),promotion=await restricted("vip-revoke",{customers:[member.id]});
  const quote=await quoteFor(member,[[a.variant,1]],"vip-revoke");
  await q("DELETE FROM promotion_customers WHERE promotion_id=$1",[promotion]);
  await rejectsWith(inTransaction(client=>revalidateQuote(client,{quoteId:quote.id,cartId:quote.cartId,cartVersion:quote.cartVersion})),409,"COUPON_NOT_FOR_ACCOUNT");
});

test("T3.4: promo code category scope includes subcategories; whole-product scope includes every SKU",async()=>{
  await policies({taxBps:0,shipping:0});await endCampaigns();
  const parent=await category(),child=await category(parent),a=await product({price:1000000}),b=await product({price:1000000});await file(a.id,child);
  const catCode=randomUUID();
  await q("INSERT INTO promotions(id,code,name,kind,percentage_bps,status,scope) VALUES($1,'cat-code','Cat','percentage',1000,'active','categories')",[catCode]);
  await q("INSERT INTO promotion_categories(promotion_id,category_id) VALUES($1,$2)",[catCode,parent]);
  assert.deepEqual(units(await quoteFor(await owner(),[[a.variant,1],[b.variant,1]],"cat-code")),[["1000000","1000000","100000"],["1000000","1000000","0"]]);
  const prodCode=randomUUID();
  await q("INSERT INTO promotions(id,code,name,kind,percentage_bps,status,scope) VALUES($1,'prod-code','Prod','percentage',1000,'active','variants')",[prodCode]);
  await q("INSERT INTO promotion_products(promotion_id,product_id) VALUES($1,$2)",[prodCode,b.id]);
  assert.deepEqual(units(await quoteFor(await owner(),[[a.variant,1],[b.variant,1]],"prod-code")),[["1000000","1000000","0"],["1000000","1000000","100000"]]);
});
