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

async function sessionCookie(id){const session=await(await runtime.auth.$context).internalAdapter.createSession(id);return "grmn-auth.session_token="+encodeURIComponent(session.token+"."+createHmac("sha256",secret).update(session.token).digest("base64"));}
async function owner(){const id=randomUUID(),n=++serial;await q("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'Checkout owner',$2,$3,true)",[id,`checkout-${n}@example.invalid`,"+7703000"+String(n).padStart(4,"0")]);return{id,headers:new Headers({cookie:await sessionCookie(id)})};}

// 0037 (owner 2026-12-04, plan F4): pre-order at zero stock with a per-variant limit, full payment, served from stock later.
async function product({price=10000,stock=0,preorder=false,limit=null,balance=true}={}){
  const id=randomUUID(),variant=randomUUID(),n=++serial;
  await q("INSERT INTO products(id,public_key,name,status) VALUES($1,$2,$3,'published')",[id,"preorder-fixture-"+n,"Pre-order fixture "+n]);
  await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status,preorder_enabled,preorder_limit) VALUES($1,$2,$3,'Base',true,'active',$4,$5)",[variant,id,"PRE-SKU-"+n,preorder,limit]);
  await q("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,$3)",[randomUUID(),variant,price]);
  if(balance)await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,mainId]);
  if(stock)await receive(variant,stock);
  return{id,variant,key:"preorder-fixture-"+n};
}
async function receive(variant,units){
  await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[variant,mainId]);
  await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,$4,0,'receive',$5,'synthetic:receive')",[randomUUID(),variant,mainId,units,"receive-"+randomUUID()]);
}
async function cartService(){
  if(carts)return carts;
  const {createCartService}=await import("../../src/server/cart/service.ts");
  return carts=createCartService({database,secret,identify:async h=>{try{return await requirePrincipal(runtime,h);}catch(error){if(error.status===401)return null;throw error;}}});
}
async function buy(lines){
  const buyer=await owner(),api=await cartService();let version=0;
  for(const [variantId,quantity] of lines)version=await addAny(api,buyer.headers,variantId,quantity,version);
  const quote=await api.quote(buyer.headers,{cartVersion:version,displayCurrency:"KZT",delivery:KZ});
  const result=await api.checkout(buyer.headers,key(),{quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"demo",contactEmail:"buyer@example.test"});
  return{buyer,quote,result};
}
async function availability(productKey){
  const {createCatalogService}=await import("../../src/server/catalog/service.ts");
  const detail=await createCatalogService({pool:database.pool}).getProductByPublicKey(productKey,"default","KZT");
  return detail.variants[0].availability;
}
const items=async orderId=>(await q("SELECT variant_id,quantity,supply FROM order_items WHERE order_id=$1 ORDER BY supply",[orderId])).rows;


// 0039: the regular cart refuses pre-order products (they are bought from their own pre-order cart). These tests
// exercise order placement for a cart that already held a pre-order line before 0039, so such a line is written
// directly, as an older cart would hold it.
async function addAny(api,headers,variantId,quantity,expectedCartVersion){
  try{return(await api.addLine(headers,{variantId,quantity,expectedCartVersion})).cart.version;}
  catch(error){
    if(error.code!=="PREORDER_USE_BUTTON")throw error;
    const cart=(await api.getCart(headers)).cart;
    let id=cart.id;
    if(!id){const user=(await requirePrincipal(runtime,headers)).userId;
      id=(await q("INSERT INTO carts(id,user_id,market,expires_at) VALUES(gen_random_uuid(),$1,'default',clock_timestamp()+interval '1 day') RETURNING id",[user])).rows[0].id;}
    await q("INSERT INTO cart_items(cart_id,variant_id,quantity) VALUES($1,$2,$3) ON CONFLICT (cart_id,variant_id) DO UPDATE SET quantity=cart_items.quantity+EXCLUDED.quantity",[id,variantId,quantity]);
    return(await q("UPDATE carts SET version=version+(CASE WHEN $2 THEN 0 ELSE 1 END) WHERE id=$1 RETURNING version",[id,!cart.id])).rows[0].version;
  }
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
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});

test("states: no pre-order at zero stock is out of stock; enabled is preorder; never-stocked variant can pre-order",async()=>{
  const plain=await product(),pre=await product({preorder:true,limit:2}),fresh=await product({preorder:true,balance:false});
  assert.equal(await availability(plain.key),"out_of_stock");
  assert.equal(await availability(pre.key),"preorder");
  assert.equal(await availability(fresh.key),"preorder");
  const api=await cartService(),buyer=await owner();
  await rejectsWith(api.addLine(buyer.headers,{variantId:plain.variant,quantity:1,expectedCartVersion:0}),409,"OUT_OF_STOCK");
  await rejectsWith(api.addLine(buyer.headers,{variantId:pre.variant,quantity:1,expectedCartVersion:0}),409,"PREORDER_USE_BUTTON");
  await rejectsWith(api.startPreorder(buyer.headers,{variantId:pre.variant,quantity:3}),409,"PREORDER_LIMIT");
});

test("a pre-order is paid in full, holds no stock, counts against the limit, and a mixed cart consumes only stock lines",async()=>{
  const pre=await product({preorder:true,limit:2,price:50000}),stocked=await product({stock:5,price:1000});
  const {result,quote}=await buy([[pre.variant,1],[stocked.variant,2]]);
  assert.equal(result.status,"confirmed");
  assert.equal(quote.subtotal.amountMinor,"52000");
  assert.deepEqual((await items(result.orderId)).map(i=>[i.variant_id,i.supply]).sort(),[[pre.variant,"preorder"],[stocked.variant,"stock"]].sort());
  const order=(await q("SELECT order_status,payment_status FROM orders WHERE id=$1",[result.orderId])).rows[0];
  assert.deepEqual(order,{order_status:"confirmed",payment_status:"paid"});
  assert.deepEqual((await q("SELECT on_hand,reserved FROM inventory_balances WHERE variant_id=$1",[stocked.variant])).rows[0],{on_hand:3,reserved:0});
  assert.equal((await q("SELECT count(*)::int AS n FROM reservation_lines WHERE variant_id=$1",[pre.variant])).rows[0].n,0);
  // One place left: 2 more is refused at the cart.
  const api=await cartService(),other=await owner();
  await rejectsWith(api.startPreorder(other.headers,{variantId:pre.variant,quantity:2}),409,"PREORDER_LIMIT");
  await buy([[pre.variant,1]]);
  assert.equal(await availability(pre.key),"preorder_full");
});

test("a pre-order-only order captures with an empty hold",async()=>{
  const pre=await product({preorder:true});
  const {result}=await buy([[pre.variant,3]]);
  assert.equal(result.status,"confirmed");
  assert.deepEqual((await items(result.orderId)).map(i=>i.supply),["preorder"]);
});

// 0038 (owner 2026-12-06): the variant's ETA is copied onto the pre-order line; the product page gets it too.
test("a pre-order line keeps the variant ETA; stock lines and variants without pre-order have none",async()=>{
  const pre=await product({preorder:true}),stocked=await product({stock:5});
  await q("UPDATE product_variants SET preorder_eta='2099-08-10' WHERE id=ANY($1::uuid[])",[[pre.variant,stocked.variant]]);
  const {createCatalogService}=await import("../../src/server/catalog/service.ts");
  const catalog=createCatalogService({pool:database.pool});
  assert.equal((await catalog.getProductByPublicKey(pre.key,"default","KZT")).variants[0].preorderEta,"2099-08-10");
  assert.equal((await catalog.getProductByPublicKey(stocked.key,"default","KZT")).variants[0].preorderEta,undefined,"no pre-order → no ETA on the page");
  const {result}=await buy([[pre.variant,1],[stocked.variant,1]]);
  const rows=(await q("SELECT variant_id,supply,to_char(preorder_eta,'YYYY-MM-DD') AS eta FROM order_items WHERE order_id=$1",[result.orderId])).rows;
  assert.deepEqual(rows.find(r=>r.variant_id===pre.variant),{variant_id:pre.variant,supply:"preorder",eta:"2099-08-10"});
  assert.deepEqual(rows.find(r=>r.variant_id===stocked.variant),{variant_id:stocked.variant,supply:"stock",eta:null});
});

test("incoming stock serves pre-orders first; allocation consumes it and reconciles; lowered limit never goes negative",async()=>{
  const pre=await product({preorder:true,limit:5});
  const {result}=await buy([[pre.variant,2]]);
  await receive(pre.variant,5);
  assert.equal(await availability(pre.key),"available");
  const api=await cartService(),buyer=await owner();
  await rejectsWith(api.addLine(buyer.headers,{variantId:pre.variant,quantity:4,expectedCartVersion:0}),409,"OUT_OF_STOCK");
  await api.addLine(buyer.headers,{variantId:pre.variant,quantity:3,expectedCartVersion:0});
  const {allocateUnstockedItems,withInventoryTransaction}=await import("../../src/server/inventory/reservations.ts");
  const done=await withInventoryTransaction(database.pool,client=>allocateUnstockedItems(client,{orderId:result.orderId}));
  assert.equal(done.allocated,1);
  assert.deepEqual((await q("SELECT on_hand,reserved FROM inventory_balances WHERE variant_id=$1",[pre.variant])).rows[0],{on_hand:3,reserved:0});
  assert.equal((await withInventoryTransaction(database.pool,client=>allocateUnstockedItems(client,{orderId:result.orderId}))).allocated,0,"a second call changes nothing");
  const {reconcileStock}=await import("../../src/server/inventory/service.ts");
  assert.deepEqual((await reconcileStock(database.pool)).drift,[]);
  // Limit lowered below the outstanding count: shown full, never negative.
  const other=await product({preorder:true,limit:3});await buy([[other.variant,2]]);
  await q("UPDATE product_variants SET preorder_limit=1 WHERE id=$1",[other.variant]);
  assert.equal(await availability(other.key),"preorder_full");
});

test("allocation without enough stock is refused and changes nothing",async()=>{
  const pre=await product({preorder:true});
  const {result}=await buy([[pre.variant,2]]);
  await receive(pre.variant,1);
  const {allocateUnstockedItems,withInventoryTransaction}=await import("../../src/server/inventory/reservations.ts");
  await rejectsWith(withInventoryTransaction(database.pool,client=>allocateUnstockedItems(client,{orderId:result.orderId})),409,"INSUFFICIENT_STOCK");
  assert.equal((await q("SELECT count(*)::int AS n FROM inventory_allocations a JOIN order_items i ON i.id=a.order_item_id WHERE i.order_id=$1",[result.orderId])).rows[0].n,0);
});

test("two checkouts for the last pre-order place: exactly one wins",async()=>{
  const pre=await product({preorder:true,limit:1});
  const api=await cartService(),a=await owner(),b=await owner();
  const prepare=async who=>{const v=await addAny(api,who.headers,pre.variant,1,0);return api.quote(who.headers,{cartVersion:v,displayCurrency:"KZT",delivery:KZ});};
  const [qa,qb]=await Promise.all([prepare(a),prepare(b)]);
  const results=await Promise.allSettled([api.checkout(a.headers,key(),{quoteId:qa.id,cartVersion:qa.cartVersion,paymentMethod:"demo",contactEmail:"buyer@example.test"}),api.checkout(b.headers,key(),{quoteId:qb.id,cartVersion:qb.cartVersion,paymentMethod:"demo",contactEmail:"buyer@example.test"})]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1,JSON.stringify(results.map(r=>r.reason?.code)));
  assert.ok(["PREORDER_LIMIT","QUOTE_STALE","CART_NOT_QUOTABLE"].includes(results.find(r=>r.status==="rejected").reason.code));
});
