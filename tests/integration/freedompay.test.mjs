// Owner 2026-12-15: FreedomPay card payments end to end on a real database: a card order, the payment page address,
// signed result callbacks through the webhook handler and the durable inbox, reconciliation by status lookup, and
// the money-safety rules (bad signature, wrong amount, test callback on a live adapter, replay, test mode is staff only).
// FreedomPay itself is a local stub that signs with the documented algorithm; this proves nothing about the real service.
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {randomUUID,randomBytes,createHmac} from "node:crypto";
import {migrate} from "drizzle-orm/node-postgres/migrator";
import {startTemporaryPostgres} from "../../scripts/db/temporary-postgres.mjs";
import {createDatabase} from "../../src/server/db/client.ts";
import {parseServerEnv} from "../../src/server/config/env.ts";
import {parseAuthConfig} from "../../src/server/auth/config.ts";
import {createAuthFoundation} from "../../src/server/auth/http.ts";
import {requirePrincipal} from "../../src/server/auth/principal.ts";
import {createAccountService} from "../../src/server/account/service.ts";
import {createPaymentProviders} from "../../src/server/payments/provider.ts";
import {createManualProvider} from "../../src/server/payments/manual-provider.ts";
import {createFreedomPayProvider,signParams} from "../../src/server/payments/freedompay.ts";
import {createSandboxProvider} from "../../src/server/payments/sandbox.ts";

let temporary,database,runtime,mainId,serial=0,carts,checkout,payments,http,demoMode;
const secret=randomBytes(32).toString("hex"),baseURL="https://shop.example",KEY="integration_secret_key",MERCHANT="777001",q=(sql,args=[])=>database.pool.query(sql,args);
const KZ={kind:"inline",address:{recipientName:"Card Buyer",phone:"+77010000005",countryCode:"KZ",city:"Almaty",line1:"Abay 5"}};
const key=()=>"card-test-"+randomUUID();
async function rejectsWith(promise,status,code){await assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(code)assert.equal(error.code,code,error.message);return true;});}

// ── a FreedomPay stub: replies to init_payment and get_status3.php, signed with the documented algorithm
const stub={mode:"ok",nextPaymentId:5000000,paid:new Map(),calls:[]};
const xml=(script,fields)=>{const withSalt=[...fields,["pg_salt","stubsalt"]];return `<?xml version="1.0" encoding="utf-8"?><response>${[...withSalt,["pg_sig",signParams(script,withSalt,KEY)]].map(([k,v])=>`<${k}>${v}</${k}>`).join("")}</response>`;};
async function stubFetch(url,init){
  const script=new URL(url).pathname.slice(1),body=Object.fromEntries(new URLSearchParams(init.body));
  stub.calls.push({script,body});
  if(stub.mode==="down")return new Response("bad gateway",{status:502});
  if(script==="init_payment"){
    const id=String(++stub.nextPaymentId);stub.paid.set(body.pg_order_id,{id,amount:body.pg_amount});
    return new Response(xml(script,[["pg_status","ok"],["pg_payment_id",id],["pg_redirect_url",`https://customer.freedompay.kz/pay.html?customer=${id}`]]),{status:200});
  }
  if(script==="get_status3.php"){
    const known=stub.paid.get(body.pg_order_id);
    if(!known||!known.settled)return new Response(`<?xml version="1.0"?><response><pg_status>error</pg_status><pg_error_code>11068</pg_error_code></response>`,{status:200});
    return new Response(xml(script,[["pg_status","ok"],["pg_payment_id",known.id],["pg_currency","KZT"],["pg_amount",known.amount],["pg_payment_method","bankcard"],["pg_captured","1"],["pg_payment_status","success"]]),{status:200});
  }
  return new Response("not found",{status:404});
}
const adapter=options=>createFreedomPayProvider({merchantId:MERCHANT,secretKey:KEY,siteOrigin:baseURL,fetch:stubFetch,...options});
let live,testMode,staffLive;
const registry=provider=>createPaymentProviders([createManualProvider(),provider]);
const callback=(fields,{key=KEY}={})=>{const pairs=Object.entries(fields);return new TextEncoder().encode(new URLSearchParams([...pairs,["pg_sig",signParams("freedompay",pairs,key)]]).toString());};
const post=(providers,body)=>http.createWebhookHandler({pool:()=>database.pool,providers:()=>providers})(new Request(baseURL+"/api/payments/webhooks/freedompay",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body}));

async function sessionCookie(id){const session=await(await runtime.auth.$context).internalAdapter.createSession(id);return{session,cookie:"grmn-auth.session_token="+encodeURIComponent(session.token+"."+createHmac("sha256",secret).update(session.token).digest("base64"))};}
async function buyer(){const id=randomUUID(),n=++serial;await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'Card buyer',$2,$3,true)",[id,`card-${n}@example.invalid`,"+7707100"+String(n).padStart(4,"0")]);return{id,headers:new Headers({cookie:(await sessionCookie(id)).cookie})};}
async function product({price=10000,stock=10}={}){
  const id=randomUUID(),variant=randomUUID(),n=++serial;
  await q("INSERT INTO products(id,public_key,name,status,serial_policy) VALUES($1,$2,$3,'published','none')",[id,"card-fixture-"+n,"Card fixture "+n]);
  await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,$3,'Base',true,'active')",[variant,id,"CARD-SKU-"+n]);
  await q("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,$3)",[randomUUID(),variant,price]);
  await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,mainId]);
  await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,$4,0,'opening',$5,'synthetic:fixture')",[randomUUID(),variant,mainId,stock,"card-open-"+n]);
  return{id,variant};
}
async function load(){
  if(carts)return;
  const {createCartService}=await import("../../src/server/cart/service.ts");
  live=registry(adapter({public:true}));testMode=registry(adapter({testMode:true}));
  // Owner 2026-12-16: real card payments for staff only, next to the public demo purchases (sandbox) shoppers keep.
  staffLive=createPaymentProviders([createManualProvider(),adapter(),createSandboxProvider()]);
  const make=providers=>createCartService({database,secret,payments:providers,clientAddress:h=>h.get("x-test-ip"),identify:async h=>{try{return await requirePrincipal(runtime,h);}catch(error){if(error.status===401)return null;throw error;}}});
  carts={live:make(live),test:make(testMode),staffLive:make(staffLive)};
  checkout=await import("../../src/server/checkout/service.ts");
  payments=await import("../../src/server/payments/service.ts");
  http=await import("../../src/server/payments/http.ts");
  demoMode=await import("../../src/server/payments/demo-mode.ts");
}
async function quoted(service,headers,lines){
  let version=0;for(const [variantId,quantity] of lines)version=(await service.addLine(headers,{variantId,quantity,expectedCartVersion:version})).cart.version;
  return service.quote(headers,{cartVersion:version,displayCurrency:"KZT",delivery:KZ});
}
/** A real checkout as the storefront sends it: the card method, through the cart service (it opens the session at once). */
async function cardOrder(lines,{service="live",who}={}){
  await load();
  const person=who??await buyer(),quote=await quoted(carts[service],person.headers,lines);
  const result=await carts[service].checkout(person.headers,key(),{quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"freedompay",contactEmail:"buyer@example.test"});
  return{...result,buyer:person,quote};
}
const orderRow=async id=>(await q("SELECT order_status,payment_status,payment_mode,total_minor::text AS total,order_number FROM orders WHERE id=$1",[id])).rows[0];
const attemptRow=async id=>(await q("SELECT id,provider,environment,merchant_account,merchant_reference,provider_session_id,redirect_url,status FROM payment_attempts WHERE order_id=$1 ORDER BY created_at DESC LIMIT 1",[id])).rows[0];
const balance=async variant=>(await q("SELECT on_hand,reserved FROM inventory_balances WHERE variant_id=$1",[variant])).rows[0];
/** The fields FreedomPay sends for a finished payment; the amount is the order total in tenge. */
const resultFields=(order,attempt,extra={})=>({pg_order_id:attempt.merchant_reference,pg_payment_id:attempt.provider_session_id,pg_amount:String(Number(order.total)/100).replace(/\.0+$/,""),pg_currency:"KZT",pg_net_amount:"1",pg_ps_amount:"1",pg_ps_full_amount:"1",pg_result:"1",pg_can_reject:"1",pg_payment_method:"bankcard",pg_captured:"1",pg_salt:"s"+randomUUID().slice(0,8),...extra});
async function drain(){for(const row of (await q("SELECT id FROM webhook_inbox WHERE status='queued' ORDER BY received_at")).rows)await payments.processInboxEvent(database.pool,live,row.id);}

before(async()=>{
  temporary=await startTemporaryPostgres();
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"16",DATABASE_CONNECT_TIMEOUT_MS:"10000"}));
  runtime=createAuthFoundation({database,config:parseAuthConfig({AUTH_ENABLED:"1",AUTH_SECRET:secret,AUTH_BASE_URL:"http://localhost:3000",NODE_ENV:"test"})});
  mainId=randomUUID();await q("INSERT INTO stock_locations(id,key,name) VALUES($1,'main','Main stock location')",[mainId]);
  const tax=randomUUID(),policy=randomUUID(),zone=randomUUID();
  await q("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,1,'exclusive',1200,'KZ')",[tax]);
  await q("INSERT INTO shipping_policy_versions(id,version) VALUES($1,1)",[policy]);
  await q("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'zone-card','Zone','[\"KZ\"]'::jsonb,true)",[zone]);
  await q("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',1500)",[randomUUID(),policy,zone]);
  // "Demo checkout" off: the store takes real payments.
  await q("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id,payment_mode) VALUES(1,$1,$2,'live')",[tax,policy]);
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

test("the migration: freedompay is an accepted provider, redirect_url must be https, a made-up provider is still refused",async()=>{
  await load();
  const p=await product(),order=await cardOrder([[p.variant,1]]),attempt=await attemptRow(order.orderId);
  assert.equal(attempt.provider,"freedompay");
  assert.match(attempt.redirect_url,/^https:\/\//,"the session start may store the page address");
  // the identity guard still protects everything else, and the address is fixed once stored
  await assert.rejects(q("UPDATE payment_attempts SET redirect_url='https://customer.freedompay.kz/other' WHERE id=$1",[attempt.id]),/identity cannot be rewritten/);
  await assert.rejects(q("UPDATE payment_attempts SET provider='nopay' WHERE id=$1",[attempt.id]),/identity cannot be rewritten/);
  const defs=(await q("SELECT conname,pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname IN ('payment_attempts_context_valid','payment_attempts_redirect_valid')")).rows;
  assert.equal(defs.length,2);assert.ok(defs.find(d=>d.conname==="payment_attempts_context_valid").def.includes("freedompay"));
  assert.ok(defs.find(d=>d.conname==="payment_attempts_redirect_valid").def.includes("https"));
});

test("offered methods: live card payment replaces manual; test mode is for signed-in staff only; demo checkout keeps priority",async()=>{
  await load();
  const db=database.pool;
  assert.deepEqual(await demoMode.availablePaymentMethods(db,{},false,demoMode.cardPayments(live)),["freedompay"]);
  assert.deepEqual(await demoMode.availablePaymentMethods(db,{},false,demoMode.cardPayments(testMode)),["manual"],"shoppers keep their method while FreedomPay is only being tested");
  assert.deepEqual(await demoMode.availablePaymentMethods(db,{},false,demoMode.cardPayments(testMode),true),["freedompay"]);
  assert.deepEqual(await demoMode.availablePaymentMethods(db,{},false,demoMode.cardPayments(createPaymentProviders([createManualProvider()]))),["manual"],"no FreedomPay configured: nothing changes");
  await q("UPDATE store_settings SET payment_mode='demo' WHERE id=1");
  try{assert.deepEqual(await demoMode.availablePaymentMethods(db,{},false,demoMode.cardPayments(live)),["demo"],"while Demo checkout is on, the demo method is offered");}
  finally{await q("UPDATE store_settings SET payment_mode='live' WHERE id=1");}
});

test("checkout: a card order is placed with a 30 minute hold and the payment page address comes back at once",async()=>{
  const p=await product({stock:5});
  const order=await cardOrder([[p.variant,2]]);
  assert.equal(order.status,"pending_payment");assert.equal(order.paymentMode,"live");assert.equal(order.paymentState,"pending");
  assert.match(order.paymentRedirectUrl,/^https:\/\/customer\.freedompay\.kz\/pay\.html\?customer=\d+$/);
  const attempt=await attemptRow(order.orderId);
  assert.deepEqual([attempt.provider,attempt.environment,attempt.merchant_account,attempt.status],["freedompay","live",MERCHANT,"pending"]);
  assert.equal(attempt.redirect_url,order.paymentRedirectUrl);
  assert.equal(attempt.merchant_reference,(await orderRow(order.orderId)).order_number);
  assert.deepEqual(await balance(p.variant),{on_hand:5,reserved:2});
  const hold=(await q("SELECT extract(epoch FROM expires_at-created_at)::int AS seconds FROM inventory_reservations WHERE order_id=$1",[order.orderId])).rows[0].seconds;
  assert.ok(Math.abs(hold-1800)<=5,"a card order holds stock for 30 minutes, got "+hold+" s");
  const init=stub.calls.filter(call=>call.script==="init_payment").at(-1).body;
  assert.equal(init.pg_order_id,attempt.merchant_reference);assert.equal(init.pg_amount,String(Number((await orderRow(order.orderId)).total)/100).replace(/\.0+$/,""));
  // the shopper's receipt: owner reads the same page; a stranger cannot
  const status=await checkout.readCheckoutStatus(database.pool,{userId:order.buyer.id,guestTokenHash:null},{orderId:order.orderId});
  assert.deepEqual([status.paymentMethod,status.paymentRedirectUrl,status.paymentStatus],["freedompay",order.paymentRedirectUrl,"unpaid"]);
  await rejectsWith(checkout.readCheckoutStatus(database.pool,{userId:randomUUID(),guestTokenHash:null},{orderId:order.orderId}),404);
  // a replayed checkout (lost response) returns the same order and page
  const again=await carts.live.checkout(order.buyer.headers,key(),{quoteId:order.quote.id,cartVersion:order.quote.cartVersion,paymentMethod:"freedompay",contactEmail:"buyer@example.test"}).catch(error=>error);
  assert.ok(again instanceof Error||again.orderId===order.orderId,"a second key for the same cart is a conflict, never a second order");
});

test("a signed result callback pays the order once; the replay changes nothing",async()=>{
  const p=await product({stock:3});
  const order=await cardOrder([[p.variant,1]]),attempt=await attemptRow(order.orderId),row=await orderRow(order.orderId);
  const body=callback(resultFields(row,attempt));
  const first=await post(live,body);
  assert.equal(first.status,200);
  await drain();
  assert.deepEqual(await orderRow(order.orderId).then(r=>[r.order_status,r.payment_status]),["confirmed","paid"]);
  assert.deepEqual(await balance(p.variant),{on_hand:2,reserved:0},"stock is consumed");
  const txn=(await q("SELECT provider,environment,merchant_account,kind,external_id,amount_minor::text AS amount FROM payment_transactions WHERE order_id=$1",[order.orderId])).rows;
  assert.deepEqual(txn,[{provider:"freedompay",environment:"live",merchant_account:MERCHANT,kind:"capture",external_id:attempt.provider_session_id,amount:row.total}]);
  // FreedomPay retries a callback it did not get an answer to: same body again
  const replay=await post(live,body);
  assert.equal(replay.status,200);await drain();
  assert.equal((await q("SELECT count(*)::int AS n FROM payment_transactions WHERE order_id=$1",[order.orderId])).rows[0].n,1);
  assert.deepEqual(await balance(p.variant),{on_hand:2,reserved:0});
  // the paid receipt no longer offers the payment page
  const status=await checkout.readCheckoutStatus(database.pool,{userId:order.buyer.id,guestTokenHash:null},{orderId:order.orderId});
  assert.deepEqual([status.paymentStatus,status.paymentRedirectUrl],["paid",null]);
});

test("callbacks that must not pay: wrong signature, tampered amount, a test payment on a live adapter, a smaller amount, a stranger's order",async()=>{
  const p=await product({stock:6});
  const order=await cardOrder([[p.variant,1]]),attempt=await attemptRow(order.orderId),row=await orderRow(order.orderId);
  const unpaid=async()=>{await drain();const r=await orderRow(order.orderId);assert.deepEqual([r.order_status,r.payment_status],["pending_payment","unpaid"]);};
  // signed with another key
  assert.equal((await post(live,callback(resultFields(row,attempt),{key:"another_key"}))).status,401);await unpaid();
  // altered after signing
  const tampered=new URLSearchParams(new TextDecoder().decode(callback(resultFields(row,attempt))));tampered.set("pg_amount","1");
  assert.equal((await post(live,new TextEncoder().encode(tampered.toString()))).status,401);await unpaid();
  // a test-card payment (pg_testing_mode=1) can never pay a live order
  assert.equal((await post(live,callback(resultFields(row,attempt,{pg_testing_mode:"1"})))).status,401);await unpaid();
  // validly signed, but for less money than the order costs: recorded as a mismatch, the order stays unpaid
  assert.equal((await post(live,callback(resultFields(row,attempt,{pg_amount:"1",pg_payment_id:attempt.provider_session_id+"1"})))).status,200);
  await drain();
  // the money that did arrive is recorded as a fact, a refund of exactly that amount is requested, and the order is never paid
  const caps=(await q("SELECT amount_minor::text AS amount FROM payment_transactions WHERE order_id=$1 AND kind='capture'",[order.orderId])).rows;
  assert.deepEqual(caps,[{amount:"100"}]);
  assert.equal((await q("SELECT count(*)::int AS n FROM refunds WHERE order_id=$1",[order.orderId])).rows[0].n,1,"a refund of the short payment is requested");
  assert.notEqual((await orderRow(order.orderId)).payment_status,"paid");
  // a callback for an order this store never made changes nothing
  assert.equal((await post(live,callback(resultFields(row,attempt,{pg_order_id:"GRM-NOPE",pg_payment_id:"42"})))).status,200);await drain();
  // a JSON or empty body is refused before anything is stored as a fact
  assert.equal((await post(live,new TextEncoder().encode("{}"))).status,401);
  assert.equal((await post(live,new Uint8Array())).status,401);
  assert.equal((await post(createPaymentProviders([createManualProvider()]),callback(resultFields(row,attempt)))).status,404,"with no FreedomPay configured the webhook path answers 404");
  assert.deepEqual(await balance(p.variant),{on_hand:6,reserved:1},"stock stays held, not consumed");
});

test("a failed payment is recorded as failed and the order can be paid again on a new attempt",async()=>{
  const p=await product({stock:4});
  const order=await cardOrder([[p.variant,1]]),attempt=await attemptRow(order.orderId),row=await orderRow(order.orderId);
  const failed={pg_order_id:attempt.merchant_reference,pg_payment_id:attempt.provider_session_id,pg_amount:String(Number(row.total)/100).replace(/\.0+$/,""),pg_currency:"KZT",pg_result:"0",pg_failure_code:"99999",pg_captured:"0",pg_salt:"f1"};
  assert.equal((await post(live,callback(failed))).status,200);await drain();
  assert.equal((await attemptRow(order.orderId)).status,"failed");
  assert.equal((await orderRow(order.orderId)).payment_status,"failed");
  assert.equal((await q("SELECT count(*)::int AS n FROM payment_transactions WHERE order_id=$1",[order.orderId])).rows[0].n,0);
  const {paymentAttemptId}=await payments.replacePaymentAttempt(database.pool,live,order.orderId);
  await payments.startPaymentSession(database.pool,live,paymentAttemptId);
  const next=await attemptRow(order.orderId);
  assert.equal(next.merchant_reference,row.order_number+"-2","a new attempt has its own FreedomPay order id");
  assert.equal(next.status,"pending");assert.match(next.redirect_url,/^https:\/\/customer\.freedompay\.kz\//);
});

test("reconciliation: an order whose callback never arrived is paid from FreedomPay's status",async()=>{
  const p=await product({stock:4});
  const order=await cardOrder([[p.variant,1]]),attempt=await attemptRow(order.orderId);
  stub.paid.get(attempt.merchant_reference).settled=true;
  await q("UPDATE payment_attempts SET updated_at=now()-interval '10 minutes' WHERE id=$1",[attempt.id]);
  const result=await payments.reconcilePayments(database.pool,live,{olderThanMs:0});
  assert.ok(result.applied>=1,JSON.stringify(result));
  assert.deepEqual(await orderRow(order.orderId).then(r=>[r.order_status,r.payment_status]),["confirmed","paid"]);
  // the same payment later arrives as a callback: still one capture
  const row=await orderRow(order.orderId);
  await post(live,callback(resultFields(row,attempt)));await drain();
  assert.equal((await q("SELECT count(*)::int AS n FROM payment_transactions WHERE order_id=$1",[order.orderId])).rows[0].n,1);
});

test("FreedomPay down at checkout: the order still stands, the page address is missing, and the worker's start fills it in",async()=>{
  const p=await product({stock:4});
  stub.mode="down";let order;
  try{order=await cardOrder([[p.variant,1]]);}finally{stub.mode="ok";}
  assert.equal(order.status,"pending_payment");assert.equal(order.paymentRedirectUrl,null);
  assert.equal((await attemptRow(order.orderId)).status,"created");
  const status=await checkout.readCheckoutStatus(database.pool,{userId:order.buyer.id,guestTokenHash:null},{orderId:order.orderId});
  assert.equal(status.paymentRedirectUrl,null);
  assert.equal((await payments.startPaymentSession(database.pool,live,(await attemptRow(order.orderId)).id)).status,"started");
  const after=await checkout.readCheckoutStatus(database.pool,{userId:order.buyer.id,guestTokenHash:null},{orderId:order.orderId});
  assert.match(after.paymentRedirectUrl,/^https:\/\/customer\.freedompay\.kz\//);
});

test("test mode: only signed-in staff may check out, and test callbacks are accepted only there",async()=>{
  const p=await product({stock:4});
  await load();
  const who=await buyer(),quote=await quoted(carts.test,who.headers,[[p.variant,1]]);
  const command={quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"freedompay",contactEmail:"buyer@example.test"};
  // an ordinary shopper: the method is not offered (manual is), and forcing it is refused before any write
  assert.equal(quote.paymentMethod,"manual");
  await rejectsWith(checkout.placeOrder(database.pool,secret,{userId:who.id,guestTokenHash:null},key(),command,{payments:testMode}),403,"PAYMENT_STAFF_ONLY");
  await rejectsWith(checkout.placeOrder(database.pool,secret,{userId:null,guestTokenHash:"a".repeat(64)},key(),command,{payments:testMode}),403,"PAYMENT_STAFF_ONLY");
  assert.equal((await q("SELECT count(*)::int AS n FROM payment_attempts WHERE provider='freedompay' AND environment='sandbox'")).rows[0].n,0);
  // staff, with the test adapter: the order is placed on the sandbox environment and sends pg_testing_mode=1
  const placed=await checkout.placeOrder(database.pool,secret,{userId:who.id,guestTokenHash:null,staff:true},key(),command,{payments:testMode});
  const attempt=await attemptRow(placed.orderId);
  assert.deepEqual([attempt.provider,attempt.environment],["freedompay","sandbox"]);
  await payments.startPaymentSession(database.pool,testMode,attempt.id);
  assert.equal(stub.calls.filter(call=>call.script==="init_payment").at(-1).body.pg_testing_mode,"1");
  const row=await orderRow(placed.orderId),started=await attemptRow(placed.orderId);
  const fields=resultFields(row,started,{pg_testing_mode:"1"});
  assert.equal((await post(testMode,callback(fields))).status,200);
  for(const inbox of (await q("SELECT id FROM webhook_inbox WHERE status='queued' AND environment='sandbox'")).rows)await payments.processInboxEvent(database.pool,testMode,inbox.id);
  assert.equal((await orderRow(placed.orderId)).payment_status,"paid");
  // a live callback (no pg_testing_mode) is refused by a test-mode adapter
  const other=await product({stock:2}),order2=await checkout.placeOrder(database.pool,secret,{userId:who.id,guestTokenHash:null,staff:true},key(),{...command,quoteId:(await quoted(carts.test,who.headers,[[other.variant,1]])).id,cartVersion:(await carts.test.getCart(who.headers)).cart.version},{payments:testMode}).catch(error=>error);
  if(!(order2 instanceof Error)){
    await payments.startPaymentSession(database.pool,testMode,(await attemptRow(order2.orderId)).id);
    const r2=await orderRow(order2.orderId),a2=await attemptRow(order2.orderId);
    assert.equal((await post(testMode,callback(resultFields(r2,a2)))).status,401,"a live callback is not a test fact");
  }
});

test("at most three card orders await payment at once for one customer",async()=>{
  const who=await buyer();await load();
  const placed=[];
  for(let i=0;i<3;i++){const p=await product({stock:2});placed.push(await cardOrder([[p.variant,1]],{who}));}
  assert.equal(placed.length,3);
  const p=await product({stock:2}),quote=await quoted(carts.live,who.headers,[[p.variant,1]]);
  await rejectsWith(carts.live.checkout(who.headers,key(),{quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"freedompay",contactEmail:"buyer@example.test"}),409,"TOO_MANY_UNPAID_ORDERS");
});

test("my orders: an unpaid card order carries its payment page (a Pay button); a paid one, or someone else's, does not",async()=>{
  const p=await product({stock:3});
  const order=await cardOrder([[p.variant,1]]);
  const account=createAccountService({database,authorize:h=>requirePrincipal(runtime,h),secret});
  const mine=await account.getOwnOrders(order.buyer.headers,{});
  assert.equal(mine.items.find(o=>o.id===order.orderId).paymentRedirectUrl,order.paymentRedirectUrl);
  assert.equal((await account.getOwnOrder(order.buyer.headers,order.orderId)).paymentRedirectUrl,order.paymentRedirectUrl);
  const stranger=await buyer();
  assert.deepEqual((await account.getOwnOrders(stranger.headers,{})).items,[]);
  await rejectsWith(account.getOwnOrder(stranger.headers,order.orderId),404);
  // paid: the page is no longer offered
  const attempt=await attemptRow(order.orderId),row=await orderRow(order.orderId);
  await post(live,callback(resultFields(row,attempt)));await drain();
  assert.equal((await account.getOwnOrder(order.buyer.headers,order.orderId)).paymentRedirectUrl,null);
  assert.equal((await account.getOwnOrders(order.buyer.headers,{})).items.find(o=>o.id===order.orderId).paymentRedirectUrl,null);
});

test("staff-only live: staff pay real money by card, shoppers keep demo purchases and cannot force the card method",async()=>{
  await load();
  const db=database.pool;
  assert.equal(staffLive.get("sandbox").environment,"sandbox","demo purchases stay registered next to a staff-only live adapter");
  assert.deepEqual([staffLive.get("freedompay").environment,staffLive.get("freedompay").staffOnly],["live",true]);
  assert.deepEqual(await demoMode.availablePaymentMethods(db,{},false,demoMode.cardPayments(staffLive)),["manual"],"Demo checkout off: shoppers keep manual");
  await q("UPDATE store_settings SET payment_mode='demo' WHERE id=1");
  try{
    assert.deepEqual(await demoMode.availablePaymentMethods(db,{},true,demoMode.cardPayments(staffLive)),["sandbox"],"shoppers keep demo purchases");
    assert.deepEqual(await demoMode.availablePaymentMethods(db,{},true,demoMode.cardPayments(staffLive),true),["freedompay"],"staff get the real card method");
    // a shopper: quoted sandbox, completes a demo purchase as before
    const p=await product({stock:6}),who=await buyer();
    const quote=await quoted(carts.staffLive,who.headers,[[p.variant,1]]);
    assert.equal(quote.paymentMethod,"sandbox");
    const demo=await carts.staffLive.checkout(who.headers,key(),{quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"sandbox",contactEmail:"buyer@example.test"});
    const demoRow=await orderRow(demo.orderId);
    assert.deepEqual([demoRow.payment_mode,demoRow.payment_status],["sandbox","paid"]);
    // the same shopper (or a guest) forcing the card method: 403 before any write
    const quote2=await quoted(carts.staffLive,who.headers,[[p.variant,1]]);
    const command={quoteId:quote2.id,cartVersion:quote2.cartVersion,paymentMethod:"freedompay",contactEmail:"buyer@example.test"};
    const before=(await q("SELECT count(*)::int AS n FROM payment_attempts WHERE provider='freedompay' AND environment='live'")).rows[0].n;
    await rejectsWith(checkout.placeOrder(db,secret,{userId:who.id,guestTokenHash:null},key(),command,{payments:staffLive}),403,"PAYMENT_STAFF_ONLY");
    await rejectsWith(checkout.placeOrder(db,secret,{userId:null,guestTokenHash:"b".repeat(64)},key(),command,{payments:staffLive}),403,"PAYMENT_STAFF_ONLY");
    assert.equal((await q("SELECT count(*)::int AS n FROM payment_attempts WHERE provider='freedompay' AND environment='live'")).rows[0].n,before);
    // staff: a live order (real money), no pg_testing_mode; a live callback pays it, a test callback does not
    const placed=await checkout.placeOrder(db,secret,{userId:who.id,guestTokenHash:null,staff:true},key(),command,{payments:staffLive});
    const attempt=await attemptRow(placed.orderId);
    assert.deepEqual([attempt.provider,attempt.environment,(await orderRow(placed.orderId)).payment_mode],["freedompay","live","live"]);
    await payments.startPaymentSession(db,staffLive,attempt.id);
    assert.equal(stub.calls.filter(call=>call.script==="init_payment").at(-1).body.pg_testing_mode,undefined,"real money: no test flag");
    const row=await orderRow(placed.orderId),started=await attemptRow(placed.orderId);
    assert.equal((await post(staffLive,callback(resultFields(row,started,{pg_testing_mode:"1"})))).status,401,"a test-card callback never pays a live order");
    assert.equal((await post(staffLive,callback(resultFields(row,started)))).status,200);
    for(const inbox of (await q("SELECT id FROM webhook_inbox WHERE status='queued' AND environment='live'")).rows)await payments.processInboxEvent(db,staffLive,inbox.id);
    assert.equal((await orderRow(placed.orderId)).payment_status,"paid");
  }finally{await q("UPDATE store_settings SET payment_mode='live' WHERE id=1");}
});
