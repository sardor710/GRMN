import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {randomUUID,randomBytes,createHmac,createHash} from "node:crypto";
import {migrate} from "drizzle-orm/node-postgres/migrator";
import {startTemporaryPostgres} from "../../scripts/db/temporary-postgres.mjs";
import {createDatabase} from "../../src/server/db/client.ts";
import {parseServerEnv} from "../../src/server/config/env.ts";
import {parseAuthConfig} from "../../src/server/auth/config.ts";
import {createAuthFoundation} from "../../src/server/auth/http.ts";
import {requirePrincipal} from "../../src/server/auth/principal.ts";

let temporary,database,runtime,mainId,serial=0,carts;
const secret=randomBytes(32).toString("hex"),baseURL="http://localhost:3000",q=(sql,args=[])=>database.pool.query(sql,args);
async function rejectsWith(promise,status,code){await assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(code)assert.equal(error.code,code,error.message);return true;});}
const KZ={kind:"inline",address:{recipientName:"Checkout Buyer",phone:"+77010000000",countryCode:"KZ",city:"Almaty",line1:"Abay 1"}};
const key=()=>"checkout-"+randomUUID();
const sha=value=>createHash("sha256").update(value).digest("hex");

async function sessionCookie(id){const session=await(await runtime.auth.$context).internalAdapter.createSession(id);return "grmn-auth.session_token="+encodeURIComponent(session.token+"."+createHmac("sha256",secret).update(session.token).digest("base64"));}
async function owner(){const id=randomUUID(),n=++serial;await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'Checkout owner',$2,$3,true)",[id,`checkout-${n}@example.invalid`,"+7703000"+String(n).padStart(4,"0")]);return{id,headers:new Headers({cookie:await sessionCookie(id)})};}
const guestHeaders=token=>new Headers(token?{cookie:`grmn-cart=${token}`}:{});


// 0037 (owner 2026-12-04, plan F5): request-only models — request, staff offer (72 h link), cart at the agreed price,
// normal demo checkout, request closed with its order.
let staffId,requests,clock=new Date();
const staff=new Headers({"x-test-role":"staff"});
async function cartService(){
  if(carts)return carts;
  const {createCartService}=await import("../../src/server/cart/service.ts");
  return carts=createCartService({database,secret,identify:async h=>{try{return await requirePrincipal(runtime,h);}catch(error){if(error.status===401)return null;throw error;}}});
}
async function model({price=null,stock=0}={}){
  const id=randomUUID(),variant=randomUUID(),n=++serial;
  await q("INSERT INTO products(id,public_key,name,status,delivery_mode,delivery_fee_minor) VALUES($1,$2,$3,'published','fixed',500000)",[id,"request-fixture-"+n,"Request fixture "+n]);
  await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status,request_only) VALUES($1,$2,$3,'Base',true,'active',true)",[variant,id,"REQ-SKU-"+n]);
  if(price!==null)await q("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,$3)",[randomUUID(),variant,price]);
  if(stock){await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,mainId]);await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,$4,0,'opening',$5,'synthetic')",[randomUUID(),variant,mainId,stock,"o-"+variant]);}
  return{id,variant};
}
const guest=()=>new Headers();
const tokenOf=links=>links.ru.split("/pay/")[1];
const row=async id=>(await q("SELECT status,version,order_id FROM purchase_requests WHERE id=$1",[id])).rows[0];
async function offered(variant,{price="5000000",quantity=1}={}){
  const api=await cartService(),{requestId}=await api.request(guest(),{variantId:variant,name:"Request Guest",phone:"+77015550000"});
  const made=await requests.offer(staff,{requestId,expectedVersion:(await row(requestId)).version,unitPriceMinor:price,quantity,deliveryText:"10–14 days"});
  return{requestId,token:tokenOf(made.links),links:made.links};
}
async function checkoutWithOffer(token){
  const api=await cartService(),buyer=await owner();
  const added=await api.addOfferLine(buyer.headers,{token});
  const quote=await api.quote(buyer.headers,{cartVersion:added.cart.version,displayCurrency:"KZT",delivery:KZ});
  const result=await api.checkout(buyer.headers,key(),{quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"demo"});
  return{buyer,quote,result,added};
}

before(async()=>{
  temporary=await startTemporaryPostgres();
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"24"}));
  runtime=createAuthFoundation({database,config:parseAuthConfig({AUTH_ENABLED:"1",AUTH_SECRET:secret,AUTH_BASE_URL:baseURL,NODE_ENV:"test"})});
  mainId=randomUUID();await q("INSERT INTO stock_locations(id,key,name) VALUES($1,'main','Main stock location')",[mainId]);
  const tax=randomUUID(),policy=randomUUID(),zone=randomUUID();
  await q("INSERT INTO tax_configuration(id,version,mode,rate_bps) VALUES($1,1,'exclusive',1200)",[tax]);
  await q("INSERT INTO shipping_policy_versions(id,version) VALUES($1,1)",[policy]);
  await q("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'zone-1','Zone','[\"KZ\"]'::jsonb,true)",[zone]);
  await q("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',1500)",[randomUUID(),policy,zone]);
  await q("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id) VALUES(1,$1,$2) ON CONFLICT (id) DO UPDATE SET active_tax_configuration_id=EXCLUDED.active_tax_configuration_id,active_shipping_policy_id=EXCLUDED.active_shipping_policy_id",[tax,policy]);
  staffId=(await owner()).id;
  const {createRequestsService}=await import("../../src/server/requests/service.ts");
  requests=createRequestsService({pool:database.pool,baseURL,now:()=>clock,authorize:async headers=>{if(headers.get("x-test-role")!=="staff")throw Object.assign(new Error("forbidden"),{status:403,code:"FORBIDDEN"});return{userId:staffId};}});
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

test("request: guest needs contact; an account phone is enough; repeat returns the same open request; not request-only is refused",async()=>{
  const m=await model(),api=await cartService();
  await rejectsWith(api.request(guest(),{variantId:m.variant}),400,"CONTACT_REQUIRED");
  const first=await api.request(guest(),{variantId:m.variant,name:"Guest",phone:"+77015550001"});
  assert.equal((await api.request(guest(),{variantId:m.variant,name:"Guest",phone:"+77015550001"})).requestId,first.requestId);
  const buyer=await owner();
  const own=await api.request(buyer.headers,{variantId:m.variant});
  assert.equal((await q("SELECT contact_phone,user_id FROM purchase_requests WHERE id=$1",[own.requestId])).rows[0].user_id,buyer.id);
  const plain=randomUUID(),pid=randomUUID();
  await q("INSERT INTO products(id,public_key,name,status) VALUES($1,$2,'Plain','published')",[pid,"plain-"+pid.slice(0,6)]);
  await q("INSERT INTO product_variants(id,product_id,sku,is_default,status) VALUES($1,$2,$3,true,'active')",[plain,pid,"PLAIN-"+pid.slice(0,6)]);
  await rejectsWith(api.request(guest(),{variantId:plain,name:"G",phone:"+77015550002"}),409,"NOT_REQUEST_ONLY");
  assert.equal((await requests.list(staff,{status:"new"})).items.some(item=>item.id===first.requestId),true);
});

test("request-only model can't go into the cart directly",async()=>{
  const m=await model({price:0}),api=await cartService(),buyer=await owner();
  await rejectsWith(api.addLine(buyer.headers,{variantId:m.variant,quantity:1,expectedCartVersion:0}),409,"REQUEST_ONLY");
});

test("offer → cart at the agreed price (no price row, no stock) → demo checkout → paid order, request closed, link used",async()=>{
  const m=await model(),{requestId,token,links}=await offered(m.variant,{price:"5000000",quantity:2});
  assert.match(links.ru,/^http:\/\/localhost:3000\/ru\/pay\/[A-Za-z0-9_-]{43}$/);assert.match(links.kk,/\/kz\/pay\//);
  const {readOffer}=await import("../../src/server/requests/service.ts");
  const view=await readOffer(database.pool,token);
  assert.deepEqual([view.state,view.unitPriceMinor,view.quantity,view.deliveryText],["valid","5000000",2,"10–14 days"]);
  const {quote,result,added}=await checkoutWithOffer(token);
  assert.equal(added.cart.lines[0].unitPrice.amountMinor,"5000000");
  assert.equal(quote.subtotal.amountMinor,"10000000");
  assert.equal(quote.shipping.amountMinor,"1000000","fixed delivery fee per unit still applies");
  assert.equal(result.status,"confirmed");
  assert.deepEqual((await q("SELECT supply,unit_price_minor::text AS unit,quantity FROM order_items WHERE order_id=$1",[result.orderId])).rows,[{supply:"request",unit:"5000000",quantity:2}]);
  assert.deepEqual(await row(requestId).then(r=>[r.status,r.order_id]),["paid",result.orderId]);
  assert.equal((await readOffer(database.pool,token)).state,"paid");
  const api=await cartService();
  await rejectsWith(api.addOfferLine((await owner()).headers,{token}),409,"OFFER_USED");
});

test("quantity is capped at the offer; no promo code applies to the agreed price",async()=>{
  const m=await model(),{token}=await offered(m.variant,{quantity:1});
  const api=await cartService(),buyer=await owner();
  const added=await api.addOfferLine(buyer.headers,{token});
  await rejectsWith(api.setLine(buyer.headers,m.variant,{quantity:2,expectedCartVersion:added.cart.version}),409,"REQUEST_ONLY");
  await q("INSERT INTO promotions(id,code,name,kind,percentage_bps,status,usage_limit,scope) VALUES($1,'offer10','Ten','percentage',1000,'active',50,'all')",[randomUUID()]);
  await rejectsWith(api.quote(buyer.headers,{cartVersion:added.cart.version,displayCurrency:"KZT",delivery:KZ,couponCode:"offer10"}),409,"COUPON_NOT_APPLICABLE");
});

test("72 h expiry: link shows expired and can't be used; a new offer replaces the old link",async()=>{
  const m=await model(),{requestId,token}=await offered(m.variant);
  await q("UPDATE purchase_requests SET offer_expires_at=now()-interval '1 minute' WHERE id=$1",[requestId]);
  const {readOffer}=await import("../../src/server/requests/service.ts");
  assert.equal((await readOffer(database.pool,token)).state,"expired");
  const api=await cartService();
  await rejectsWith(api.addOfferLine((await owner()).headers,{token}),409,"OFFER_EXPIRED");
  const renewed=await requests.offer(staff,{requestId,expectedVersion:(await row(requestId)).version,unitPriceMinor:"4500000",quantity:1});
  assert.equal((await readOffer(database.pool,token)).state,"unavailable","the old token is dead");
  assert.equal((await readOffer(database.pool,tokenOf(renewed.links))).state,"valid");
  const expiresAt=new Date(renewed.request.offer.expiresAt).getTime();
  assert.ok(Math.abs(expiresAt-(clock.getTime()+72*3600*1000))<5000,"valid for 72 hours");
});

test("an offer that expires while in the cart is refused at quote",async()=>{
  const m=await model(),{requestId,token}=await offered(m.variant);
  const api=await cartService(),buyer=await owner();
  const added=await api.addOfferLine(buyer.headers,{token});
  await q("UPDATE purchase_requests SET offer_expires_at=now()-interval '1 minute' WHERE id=$1",[requestId]);
  await rejectsWith(api.quote(buyer.headers,{cartVersion:added.cart.version,displayCurrency:"KZT",delivery:KZ}),409,"OFFER_EXPIRED");
});

test("guest cart merged on sign-in keeps the offer line",async()=>{
  const m=await model(),{token}=await offered(m.variant,{price:"7000000"});
  const api=await cartService(),added=await api.addOfferLine(guest(),{token});
  const buyer=await owner();
  const headers=new Headers({cookie:buyer.headers.get("cookie")+"; grmn-cart="+added.cookie.token});
  const merged=await api.merge(headers);
  assert.equal(merged.cart.lines.find(line=>line.variantId===m.variant)?.unitPrice?.amountMinor,"7000000");
});

test("two staff confirming the same request at once: one wins",async()=>{
  const m=await model(),api=await cartService(),{requestId}=await api.request(guest(),{variantId:m.variant,name:"G",phone:"+77015550009"});
  const version=(await row(requestId)).version;
  const results=await Promise.allSettled([1,2].map(n=>requests.offer(staff,{requestId,expectedVersion:version,unitPriceMinor:String(n*1000000),quantity:1})));
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(results.find(r=>r.status==="rejected").reason.code,"VERSION_CONFLICT");
});

test("decline closes the request and kills its link",async()=>{
  const m=await model(),{requestId,token}=await offered(m.variant);
  await requests.decline(staff,{requestId,expectedVersion:(await row(requestId)).version});
  const {readOffer}=await import("../../src/server/requests/service.ts");
  assert.equal((await readOffer(database.pool,token)).state,"unavailable");
  await rejectsWith(requests.decline(new Headers(),{requestId,expectedVersion:1}),403,"FORBIDDEN");
});

test("Telegram: a new request is announced once to the owner group",async()=>{
  const {notifyRequestEvents}=await import("../../src/server/operations/order-notifications.ts");
  const sent=[],sender={send:async text=>{sent.push(text);}};
  await notifyRequestEvents(database.pool,sender,{settleMs:0});
  await new Promise(resolve=>setTimeout(resolve,20));
  const m=await model(),api=await cartService();
  await api.request(guest(),{variantId:m.variant,name:"Telegram Guest",phone:"+77015550077"});
  const first=await notifyRequestEvents(database.pool,sender,{settleMs:0,baseURL});
  const second=await notifyRequestEvents(database.pool,sender,{settleMs:0,baseURL});
  assert.equal(first.sent,1);assert.equal(second.sent,0);
  assert.match(sent.at(-1),/New request/);assert.match(sent.at(-1),/Telegram Guest, \+77015550077/);assert.match(sent.at(-1),/\/admin\/orders\/requests/);
});

test("review: an order cancelled unpaid reopens its request; a staff note doesn't stale the quote; a newer offer beats an old quote",async()=>{
  const m=await model(),{requestId,token}=await offered(m.variant);
  const {result}=await checkoutWithOffer(token);
  await q("UPDATE orders SET order_status='cancelled',version=version+1 WHERE id=$1",[result.orderId]);
  const listed=(await requests.list(staff,{status:"open"})).items.find(item=>item.id===requestId);
  assert.deepEqual([listed.status,listed.order],["contacted",null]);
  const again=await requests.offer(staff,{requestId,expectedVersion:listed.version,unitPriceMinor:"6000000",quantity:1});
  // A note between quote and checkout keeps the quote valid.
  const api=await cartService(),buyer=await owner(),token2=tokenOf(again.links);
  const added=await api.addOfferLine(buyer.headers,{token:token2});
  const quote=await api.quote(buyer.headers,{cartVersion:added.cart.version,displayCurrency:"KZT",delivery:KZ});
  await requests.note(staff,{requestId,expectedVersion:again.request.version,note:"called twice"});
  // A newer offer between quote and checkout: the old quote can no longer close the request.
  const other=await owner(),added2=await api.addOfferLine(other.headers,{token:token2});
  const quote2=await api.quote(other.headers,{cartVersion:added2.cart.version,displayCurrency:"KZT",delivery:KZ});
  const placed=await api.checkout(buyer.headers,key(),{quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"demo"});
  assert.equal(placed.status,"confirmed");
  await rejectsWith(api.checkout(other.headers,key(),{quoteId:quote2.id,cartVersion:quote2.cartVersion,paymentMethod:"demo"}),409);
});
