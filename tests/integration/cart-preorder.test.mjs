// 0039 (owner 2026-12-06, plan docs/plans/2026-12-06-preorder-checkout-admin-i18n-xl.md M1): a pre-order is bought on
// its own. "Pre-order" starts a separate one-product pre-order cart (carts.status='preorder') and opens checkout on
// it; the regular cart is never touched and refuses pre-order products.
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

let temporary,database,runtime,mainId,serial=0,carts;
const secret=randomBytes(32).toString("hex"),baseURL="http://localhost:3000",q=(sql,args=[])=>database.pool.query(sql,args);
async function rejectsWith(promise,status,code){await assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(code)assert.equal(error.code,code,error.message);return true;});}
const KZ={kind:"inline",address:{recipientName:"Checkout Buyer",phone:"+77010000000",countryCode:"KZ",city:"Almaty",line1:"Abay 1"}};
const key=()=>"checkout-"+randomUUID();
const headers=(...cookies)=>new Headers(cookies.filter(Boolean).length?{cookie:cookies.filter(Boolean).join("; ")}:{});
const guest=token=>token?`grmn-cart=${token}`:undefined;

async function sessionCookie(id){const session=await(await runtime.auth.$context).internalAdapter.createSession(id);return "grmn-auth.session_token="+encodeURIComponent(session.token+"."+createHmac("sha256",secret).update(session.token).digest("base64"));}
async function owner(){const id=randomUUID(),n=++serial;await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'Pre-order owner',$2,$3,true)",[id,`preorder-cart-${n}@example.invalid`,"+7704000"+String(n).padStart(4,"0")]);return{id,session:await sessionCookie(id)};}

async function product({price=10000,stock=0,preorder=false,limit=null}={}){
  const id=randomUUID(),variant=randomUUID(),n=++serial;
  await q("INSERT INTO products(id,public_key,name,status) VALUES($1,$2,$3,'published')",[id,"preorder-cart-fixture-"+n,"Pre-order cart fixture "+n]);
  await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status,preorder_enabled,preorder_limit) VALUES($1,$2,$3,'Base',true,'active',$4,$5)",[variant,id,"PCART-SKU-"+n,preorder,limit]);
  await q("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,$3)",[randomUUID(),variant,price]);
  await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,mainId]);
  if(stock)await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,$4,0,'receive',$5,'synthetic:receive')",[randomUUID(),variant,mainId,stock,"receive-"+randomUUID()]);
  return{id,variant};
}
async function cartService(){
  if(carts)return carts;
  const {createCartService}=await import("../../src/server/cart/service.ts");
  return carts=createCartService({database,secret,identify:async h=>{try{return await requirePrincipal(runtime,h);}catch(error){if(error.status===401)return null;throw error;}}});
}
const body=(quote,extra={})=>({quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"demo",contactEmail:"buyer@example.test",...extra});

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
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

test("startPreorder holds one line and leaves the regular cart",async()=>{
  const api=await cartService(),user=await owner(),h=headers(user.session),stocked=await product({stock:5}),pre=await product({preorder:true,limit:5});
  const regular=await api.addLine(h,{variantId:stocked.variant,quantity:2,expectedCartVersion:0});
  const started=await api.startPreorder(h,{variantId:pre.variant,quantity:2});
  assert.equal(started.cart.lines.length,1);assert.equal(started.cart.lines[0].variantId,pre.variant);assert.equal(started.cart.lines[0].quantity,2);
  assert.equal(started.cart.lines[0].availability,"preorder");assert.notEqual(started.cart.id,regular.cart.id);
  assert.equal((await q("SELECT status FROM carts WHERE id=$1",[started.cart.id])).rows[0].status,"preorder");
  const again=await api.getCart(h);assert.equal(again.cart.id,regular.cart.id);assert.deepEqual(again.cart.lines.map(l=>[l.variantId,l.quantity]),[[stocked.variant,2]]);
  assert.equal((await api.getCart(h,"preorder")).cart.id,started.cart.id);
  // Starting another pre-order replaces the pre-order cart's contents (one product only).
  const other=await product({preorder:true});
  const replaced=await api.startPreorder(h,{variantId:other.variant,quantity:1});
  assert.equal(replaced.cart.id,started.cart.id);assert.deepEqual(replaced.cart.lines.map(l=>l.variantId),[other.variant]);
  await rejectsWith(api.startPreorder(h,{variantId:stocked.variant,quantity:1}),409,"NOT_PREORDER");
  await rejectsWith(api.startPreorder(h,{variantId:pre.variant,quantity:6}),409,"PREORDER_LIMIT");
});

test("regular addLine refuses a preorder variant (409 PREORDER_USE_BUTTON)",async()=>{
  const api=await cartService(),user=await owner(),pre=await product({preorder:true});
  await rejectsWith(api.addLine(headers(user.session),{variantId:pre.variant,quantity:1,expectedCartVersion:0}),409,"PREORDER_USE_BUTTON");
  await rejectsWith(api.addLine(headers(),{variantId:pre.variant,quantity:1,expectedCartVersion:0}),409,"PREORDER_USE_BUTTON");
  const imported=await api.importLegacy(headers(user.session),{items:[{id:pre.variant,quantity:1}]});
  assert.deepEqual(imported.cart.lines,[]);assert.ok(imported.cart.notices.some(n=>n.variantId===pre.variant));
});

test("preorder setLine changes quantity within preorder places and refuses another variant",async()=>{
  const api=await cartService(),user=await owner(),h=headers(user.session),pre=await product({preorder:true,limit:3}),other=await product({preorder:true});
  const started=await api.startPreorder(h,{variantId:pre.variant,quantity:1});
  const more=await api.setLine(h,pre.variant,{quantity:3,expectedCartVersion:started.cart.version},"preorder");
  assert.equal(more.cart.lines[0].quantity,3);
  await rejectsWith(api.setLine(h,pre.variant,{quantity:4,expectedCartVersion:more.cart.version},"preorder"),409,"PREORDER_LIMIT");
  await rejectsWith(api.setLine(h,other.variant,{quantity:1,expectedCartVersion:more.cart.version},"preorder"),409,"PREORDER_SINGLE_PRODUCT");
});

test("preorder cart is independent of regular cart mutations",async()=>{
  const api=await cartService(),user=await owner(),h=headers(user.session),a=await product({stock:9}),b=await product({stock:9}),pre=await product({preorder:true});
  const started=await api.startPreorder(h,{variantId:pre.variant,quantity:1});
  let version=(await api.addLine(h,{variantId:a.variant,quantity:1,expectedCartVersion:0})).cart.version;
  version=(await api.addLine(h,{variantId:b.variant,quantity:2,expectedCartVersion:version})).cart.version;
  await api.clear(h,{expectedCartVersion:version});
  const still=await api.getCart(h,"preorder");
  assert.equal(still.cart.id,started.cart.id);assert.equal(still.cart.version,started.cart.version);assert.deepEqual(still.cart.lines.map(l=>[l.variantId,l.quantity]),[[pre.variant,1]]);
});

test("guest GET /api/cart after starting a preorder keeps the cart cookie",async()=>{
  const api=await cartService(),pre=await product({preorder:true});
  const started=await api.startPreorder(headers(),{variantId:pre.variant,quantity:1});
  assert.match(started.cookie.token,/^[A-Za-z0-9_-]{43}$/);assert.equal(started.cart.owner,"guest");
  const h=headers(guest(started.cookie.token));
  const regular=await api.getCart(h);assert.equal(regular.cart.id,null);assert.equal(regular.cookie,undefined,"the pre-order cart keeps the guest capability alive");
  const own=await api.getCart(h,"preorder");assert.equal(own.cart.id,started.cart.id);
  // Through the HTTP handler as the browser calls it.
  const {createCartHandler}=await import("../../src/server/cart/http.ts");
  const handle=createCartHandler({service:api,baseURL});
  const response=await handle(new Request(baseURL+"/api/cart",{headers:h}));
  assert.equal(response.status,200);assert.equal(response.headers.get("set-cookie"),null);
  const preorderResponse=await handle(new Request(baseURL+"/api/cart?cart=preorder",{headers:h}));
  assert.equal(preorderResponse.status,200);assert.equal((await preorderResponse.json()).id,started.cart.id);
  assert.equal((await handle(new Request(baseURL+"/api/cart?cart=other",{headers:h}))).status,400,"only cart=preorder is accepted");
  // Start through HTTP: POST /api/cart/preorder.
  const posted=await handle(new Request(baseURL+"/api/cart/preorder",{method:"POST",headers:{cookie:h.get("cookie"),origin:baseURL,"content-type":"application/json"},body:JSON.stringify({variantId:pre.variant,quantity:1})}));
  assert.equal(posted.status,200,await posted.clone().text());assert.equal((await posted.json()).id,started.cart.id);
});

test("guest preorder moves to account on merge and the account regular cart is untouched",async()=>{
  const api=await cartService(),user=await owner(),stocked=await product({stock:5}),pre=await product({preorder:true});
  const own=await api.addLine(headers(user.session),{variantId:stocked.variant,quantity:1,expectedCartVersion:0});
  const started=await api.startPreorder(headers(),{variantId:pre.variant,quantity:2});const token=started.cookie.token;
  const signedIn=headers(user.session,guest(token));
  assert.equal((await api.getCart(signedIn)).cart.pendingMerge,true,"a guest with only a pre-order cart still triggers the merge");
  const merged=await api.merge(signedIn);
  assert.equal(merged.cart.id,own.cart.id);assert.deepEqual(merged.cart.lines.map(l=>[l.variantId,l.quantity]),[[stocked.variant,1]]);
  const moved=await api.getCart(headers(user.session),"preorder");
  assert.deepEqual(moved.cart.lines.map(l=>[l.variantId,l.quantity]),[[pre.variant,2]]);assert.equal(moved.cart.owner,"account");
});

test("quote refuses a preorder cart whose variant is full",async()=>{
  const api=await cartService(),user=await owner(),h=headers(user.session),pre=await product({preorder:true,limit:1});
  const started=await api.startPreorder(h,{variantId:pre.variant,quantity:1});
  // Someone else takes the last place first.
  const rival=await owner(),rh=headers(rival.session),rs=await api.startPreorder(rh,{variantId:pre.variant,quantity:1});
  const rq=await api.quote(rh,{cartVersion:rs.cart.version,displayCurrency:"KZT",delivery:KZ},"preorder");
  await api.checkout(rh,key(),body(rq),"preorder");
  await assert.rejects(api.quote(h,{cartVersion:started.cart.version,displayCurrency:"KZT",delivery:KZ},"preorder"),error=>{assert.equal(error.status,409,error.message);return true;});
});

test("checkout converts only the preorder cart; regular cart still active with its lines",async()=>{
  const api=await cartService(),user=await owner(),h=headers(user.session),stocked=await product({stock:5,price:1000}),pre=await product({preorder:true,price:50000});
  const regular=await api.addLine(h,{variantId:stocked.variant,quantity:2,expectedCartVersion:0});
  const started=await api.startPreorder(h,{variantId:pre.variant,quantity:1});
  const quote=await api.quote(h,{cartVersion:started.cart.version,displayCurrency:"KZT",delivery:KZ},"preorder");
  // A regular-cart checkout cannot use the pre-order quote, and vice versa.
  await rejectsWith(api.checkout(h,key(),body(quote)),409);
  const placed=await api.checkout(h,key(),body(quote),"preorder");
  const items=(await q("SELECT variant_id,quantity FROM order_items WHERE order_id=$1",[placed.orderId])).rows;
  assert.deepEqual(items.map(i=>[i.variant_id,i.quantity]),[[pre.variant,1]]);
  assert.equal((await q("SELECT status FROM carts WHERE id=$1",[started.cart.id])).rows[0].status,"converted");
  const after=await api.getCart(h);assert.equal(after.cart.id,regular.cart.id);assert.deepEqual(after.cart.lines.map(l=>[l.variantId,l.quantity]),[[stocked.variant,2]]);
  assert.equal((await api.getCart(h,"preorder")).cart.id,null);
});

test("guest preorder checkout retried within a day replays the same order and keeps the cookie",async()=>{
  const api=await cartService(),pre=await product({preorder:true});
  const started=await api.startPreorder(headers(),{variantId:pre.variant,quantity:1}),h=headers(guest(started.cookie.token));
  const quote=await api.quote(h,{cartVersion:started.cart.version,displayCurrency:"KZT",delivery:KZ},"preorder");
  const idem=key(),first=await api.checkout(h,idem,body(quote),"preorder");
  assert.equal((await api.getCart(h)).cookie,undefined,"a converted pre-order keeps the capability for the retry window");
  const again=await api.checkout(h,idem,body(quote),"preorder");assert.equal(again.orderId,first.orderId);
});

test("live bdb09fe lookup query never returns a preorder cart",async()=>{
  const api=await cartService(),user=await owner(),pre=await product({preorder:true});
  await api.startPreorder(headers(user.session),{variantId:pre.variant,quantity:1});
  const g=await api.startPreorder(headers(),{variantId:pre.variant,quantity:1});

  // The exact cart lookups of the live image (src/server/cart/service.ts loadCart at bdb09fe).
  const byUser=await q("SELECT id,version,expires_at FROM carts WHERE user_id=$1 AND market=$2 AND currency='KZT' AND status='active'",[user.id,"default"]);
  const byGuest=await q("SELECT id,version,expires_at FROM carts WHERE guest_token_hash=$1 AND user_id IS NULL AND status='active'",[createHmac("sha256",secret).update("grmn-cart-capability:v1:"+g.cookie.token).digest("hex")]);
  assert.equal(byUser.rowCount,0);assert.equal(byGuest.rowCount,0);
});

// Review 2026-12-06 (payments reviewer): a double click by a guest who already has a regular cart, and the three
// ways a pre-order line could still reach the regular cart's checkout.
test("a guest double click on Pre-order creates one pre-order cart, no error",async()=>{
  const api=await cartService(),stocked=await product({stock:5}),pre=await product({preorder:true});
  const first=await api.addLine(headers(),{variantId:stocked.variant,quantity:1,expectedCartVersion:0}),h=headers(guest(first.cookie.token));
  const results=await Promise.allSettled([1,2,3].map(()=>api.startPreorder(h,{variantId:pre.variant,quantity:1})));
  assert.deepEqual(results.map(r=>r.status),["fulfilled","fulfilled","fulfilled"],JSON.stringify(results.map(r=>r.reason?.message)));
  assert.equal(new Set(results.map(r=>r.value.cart.id)).size,1);
  assert.equal((await api.getCart(h)).cart.lines.length,1,"the regular cart is kept");
});

test("a regular-cart line that turned into a pre-order cannot be raised, is not merged, and blocks the regular checkout",async()=>{
  const api=await cartService(),user=await owner(),h=headers(user.session),flip=await product({stock:1}),other=await product({stock:5});
  let version=(await api.addLine(h,{variantId:flip.variant,quantity:1,expectedCartVersion:0})).cart.version;
  version=(await api.addLine(h,{variantId:other.variant,quantity:1,expectedCartVersion:version})).cart.version;
  // Its stock sells out elsewhere and staff open pre-orders.
  await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,-1,0,'adjust',$4,'synthetic:sold')",[randomUUID(),flip.variant,mainId,"sold-"+randomUUID()]);
  await q("UPDATE product_variants SET preorder_enabled=true WHERE id=$1",[flip.variant]);
  await rejectsWith(api.setLine(h,flip.variant,{quantity:3,expectedCartVersion:version}),409,"PREORDER_USE_BUTTON");
  await rejectsWith(api.quote(h,{cartVersion:version,displayCurrency:"KZT",delivery:KZ}),409,"PREORDER_USE_BUTTON");
  // Removing it lets the rest check out.
  version=(await api.setLine(h,flip.variant,{quantity:0,expectedCartVersion:version})).cart.version;
  assert.ok((await api.quote(h,{cartVersion:version,displayCurrency:"KZT",delivery:KZ})).id);
  // A guest cart holding a pre-order line (written directly, as an older cart would) does not pass it on at sign-in.
  const pre=await product({preorder:true}),g=await api.addLine(headers(),{variantId:other.variant,quantity:1,expectedCartVersion:0});
  await q("INSERT INTO cart_items(cart_id,variant_id,quantity) VALUES($1,$2,1)",[g.cart.id,pre.variant]);
  const buyer=await owner(),merged=await api.merge(headers(buyer.session,guest(g.cookie.token)));
  assert.deepEqual(merged.cart.lines.map(l=>l.variantId),[other.variant]);assert.ok(merged.cart.notices.some(n=>n.variantId===pre.variant));
});

test("a line that turns into a pre-order between quote and checkout is not bought by the regular checkout",async()=>{
  const api=await cartService(),user=await owner(),h=headers(user.session),flip=await product({stock:1});
  const version=(await api.addLine(h,{variantId:flip.variant,quantity:1,expectedCartVersion:0})).cart.version;
  const quote=await api.quote(h,{cartVersion:version,displayCurrency:"KZT",delivery:KZ});
  await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,-1,0,'adjust',$4,'synthetic:sold')",[randomUUID(),flip.variant,mainId,"sold-"+randomUUID()]);
  await q("UPDATE product_variants SET preorder_enabled=true WHERE id=$1",[flip.variant]);
  await rejectsWith(api.checkout(h,key(),body(quote)),409,"PREORDER_USE_BUTTON");
});
