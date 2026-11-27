// Owner 2026-11-27 (plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md, T5.1, Review focus #5): while an
// automatic campaign is active, the product page and listing cards show the campaign price, and that price is exactly the
// checkout unit price (priceCart) for the same variant at the same moment. The struck-through price is the base price.
import assert from "node:assert/strict";
import {before,after,afterEach,test} from "node:test";
import {randomUUID,createHash} from "node:crypto";
import {migrate} from "drizzle-orm/node-postgres/migrator";
import {startTemporaryPostgres} from "../../scripts/db/temporary-postgres.mjs";
import {createDatabase} from "../../src/server/db/client.ts";
import {parseServerEnv} from "../../src/server/config/env.ts";

let temporary,database,mainId,serial=0;
const q=(sql,args=[])=>database.pool.query(sql,args);
const reader=async()=>(await import("../../src/server/catalog/service.ts")).createCatalogService({pool:database.pool});
const KZ={recipientName:"Campaign Buyer",phone:"+77010000000",countryCode:"KZ",city:"Almaty",line1:"Abay 1"};

before(async()=>{
  temporary=await startTemporaryPostgres();
  const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));
  try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"6"}));
  mainId=randomUUID();await q("INSERT INTO stock_locations(id,key,name) VALUES($1,'main','Main')",[mainId]);
  // Tax 0 % and a shipping policy, so priceCart can quote (it refuses without a policy).
  const tax=randomUUID(),policy=randomUUID(),zone=randomUUID();
  await q("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,1,'exclusive',0,'KZ')",[tax]);
  await q("INSERT INTO shipping_policy_versions(id,version) VALUES($1,1)",[policy]);
  await q("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'zone-kz','Zone','[\"KZ\"]'::jsonb,true)",[zone]);
  await q("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',1500)",[randomUUID(),policy,zone]);
  await q("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id) VALUES(1,$1,$2) ON CONFLICT (id) DO UPDATE SET active_tax_configuration_id=EXCLUDED.active_tax_configuration_id,active_shipping_policy_id=EXCLUDED.active_shipping_policy_id",[tax,policy]);
},{timeout:120000});
after(async()=>{try{await database?.close();}finally{await temporary?.stop();}},{timeout:45000});
// Campaigns are store-wide: every test archives its own so the next one starts from base prices.
afterEach(async()=>{await q("UPDATE price_adjustment_rules SET status='archived' WHERE status<>'archived'");});

async function category(parent=null){const id=randomUUID(),n=++serial;await q("INSERT INTO categories(id,key,name,parent_id) VALUES($1,$2,$3,$4)",[id,"campaign-cat-"+n,"Campaign category "+n,parent]);return id;}
/** A published product with one variant per price (a colour option when there are several), all in stock. */
async function product({prices=["2000000"],categories=[],compareAt=null}={}){
  const id=randomUUID(),n=++serial,key="campaign-fixture-"+n,variants=prices.map(()=>randomUUID());
  // One commit, as the admin writes them: every active variant must choose the colour option at commit time.
  const client=await database.pool.connect(),q=(sql,args=[])=>client.query(sql,args);
  try{await q("BEGIN");
  await q("INSERT INTO products(id,public_key,name,status,legacy_content) VALUES($1,$2,$3,'published','{\"image\":\"/images/products/1228429.jpg\"}')",[id,key,"Campaign fixture "+n]);
  const option=prices.length>1?randomUUID():null;
  if(option)await q("INSERT INTO product_options(id,product_id,key,name,position) VALUES($1,$2,'color','Colour',0)",[option,id]);
  for(const [i,amount] of prices.entries()){
    await q("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,$3,$4,$5,'active')",[variants[i],id,`CAMPAIGN-${n}-${i}`,"V"+i,i===0]);
    if(option){const value=randomUUID();await q("INSERT INTO option_values(id,product_id,option_id,key,label,position) VALUES($1,$2,$3,$4,$5,$6)",[value,id,option,"c"+i,"C"+i,i]);await q("INSERT INTO variant_option_values(variant_id,product_id,option_id,option_value_id) VALUES($1,$2,$3,$4)",[variants[i],id,option,value]);}
    await q("INSERT INTO prices(id,variant_id,amount_minor,compare_at_minor) VALUES($1,$2,$3,$4)",[randomUUID(),variants[i],amount,compareAt]);
    await q("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variants[i],mainId]);
    await q("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,20,0,'opening',$4,'synthetic:fixture')",[randomUUID(),variants[i],mainId,"opening-"+variants[i]]);
  }
  for(const c of categories)await q("INSERT INTO product_categories(product_id,category_id) VALUES($1,$2)",[id,c]);
  await q("COMMIT");}catch(error){await q("ROLLBACK");throw error;}finally{client.release();}
  return{id,key,variants};
}
async function campaign({name="Campaign",code=null,kind="percentage",value=1000,scope="all",variants=[],products=[],categories=[]}={}){
  const id=randomUUID();
  await q("INSERT INTO price_adjustment_rules(id,name,code,kind,fixed_minor,percentage_bps,scope,status) VALUES($1,$2,$3,$4,$5,$6,$7,'active')",[id,name,code,kind,kind==="fixed"?value:null,kind==="percentage"?value:null,scope]);
  for(const v of variants)await q("INSERT INTO price_adjustment_variants(rule_id,variant_id) VALUES($1,$2)",[id,v]);
  for(const p of products)await q("INSERT INTO price_adjustment_products(rule_id,product_id) VALUES($1,$2)",[id,p]);
  for(const c of categories)await q("INSERT INTO price_adjustment_categories(rule_id,category_id) VALUES($1,$2)",[id,c]);
  return id;
}
/** The checkout unit price of one unit of the variant, from the same function the checkout uses. */
async function checkoutUnit(variant){
  const {priceCart}=await import("../../src/server/pricing/quote.ts"),cart=randomUUID();
  await q("INSERT INTO carts(id,guest_token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')",[cart,createHash("sha256").update(cart).digest("hex")]);
  await q("INSERT INTO cart_items(cart_id,variant_id,quantity) VALUES($1,$2,1)",[cart,variant]);
  const priced=await priceCart(database.pool,{cartId:cart,cartVersion:0,userId:null},{market:"default",displayCurrency:"KZT",couponCode:null,delivery:KZ});
  return{unit:priced.lines[0].unit.toString(),base:priced.lines[0].baseUnit.toString()};
}
const detail=async p=>(await reader()).getProductByPublicKey(p.key,"default","KZT");
const cardOf=async p=>(await(await reader()).getProductsByKeys([p.key],{market:"default",locale:"en",displayCurrency:"KZT"})).items[0];
const variantPrice=(d,id)=>d.variants.find(v=>v.id===id).price;
async function assertPageEqualsCheckout(d,variant,label){
  const {unit}=await checkoutUnit(variant);
  assert.equal(variantPrice(d,variant).selling.amountMinor,unit,label+": page price = checkout unit");
}

test("a whole-catalogue percentage campaign: page price = checkout unit, struck price = base, campaign described; archived → base",async()=>{
  const p=await product({prices:["2000000"]});
  const id=await campaign({name:"Black Friday",code:"blackfriday",value:500});
  const d=await detail(p),price=variantPrice(d,p.variants[0]);
  assert.equal(price.selling.amountMinor,"1900000");
  assert.deepEqual(price.compareAt,{currency:"KZT",amountMinor:"2000000"});
  assert.deepEqual(price.campaign,{code:"BLACKFRIDAY",name:"Black Friday",kind:"percentage",percentBps:500,savingMinor:"100000"});
  await assertPageEqualsCheckout(d,p.variants[0],"percentage");
  // The card (listings, accessories, compare) carries the same price and campaign.
  const card=await cardOf(p);
  assert.equal(card.price.selling.amountMinor,"1900000");
  assert.equal(card.price.compareAt.amountMinor,"2000000");
  assert.equal(card.price.campaign.code,"BLACKFRIDAY");
  assert.equal(d.price.selling.amountMinor,"1900000","the product's own price (JSON-LD offer) is the campaign price");

  await q("UPDATE price_adjustment_rules SET status='archived' WHERE id=$1",[id]);
  const back=variantPrice(await detail(p),p.variants[0]);
  assert.equal(back.selling.amountMinor,"2000000");
  assert.equal(back.compareAt,null);
  assert.equal(back.campaign,undefined);
  assert.equal((await checkoutUnit(p.variants[0])).unit,"2000000");
});

test("the quote's subtotal is at campaign prices: subtotal + campaign savings = base goods (what the summary's add-back shows)",async()=>{
  const p=await product({prices:["2000000"]});
  await campaign({name:"Reconcile",code:"reconcile",value:1000});
  const {priceCart}=await import("../../src/server/pricing/quote.ts"),cart=randomUUID();
  await q("INSERT INTO carts(id,guest_token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')",[cart,createHash("sha256").update(cart).digest("hex")]);
  await q("INSERT INTO cart_items(cart_id,variant_id,quantity) VALUES($1,$2,2)",[cart,p.variants[0]]);
  const priced=await priceCart(database.pool,{cartId:cart,cartVersion:0,userId:null},{market:"default",displayCurrency:"KZT",couponCode:null,delivery:KZ});
  const saved=priced.campaigns.reduce((sum,c)=>sum+BigInt(c.amountMinor),0n);
  assert.deepEqual(priced.campaigns.map(c=>c.code),["RECONCILE"]);
  assert.equal(priced.subtotal+saved,4000000n);
  assert.equal(priced.subtotal-priced.discount+priced.shipping+priced.tax,priced.total);
});

test("a campaign without a code is named by its name; a fixed saving is capped at the price; struck price = max(base, stored compare-at)",async()=>{
  const cheap=await product({prices:["500000"]}),sale=await product({prices:["2000000"],compareAt:"2500000"});
  await campaign({name:"Spring sale",kind:"fixed",value:1000000,scope:"variants",variants:[cheap.variants[0],sale.variants[0]]});
  const c=variantPrice(await detail(cheap),cheap.variants[0]);
  assert.equal(c.selling.amountMinor,"0");
  assert.deepEqual(c.campaign,{code:"SPRING SALE",name:"Spring sale",kind:"fixed",percentBps:null,savingMinor:"500000"});
  await assertPageEqualsCheckout(await detail(cheap),cheap.variants[0],"capped fixed");
  const s=variantPrice(await detail(sale),sale.variants[0]);
  assert.equal(s.selling.amountMinor,"1000000");
  assert.equal(s.compareAt.amountMinor,"2500000","a higher stored compare-at stays the struck price");
  assert.equal(s.campaign.savingMinor,"1000000");
  await assertPageEqualsCheckout(await detail(sale),sale.variants[0],"fixed with compare-at");
});

test("only the targeted SKU of a product is discounted; a whole-product campaign reaches every SKU",async()=>{
  const p=await product({prices:["1000000","1200000"]});
  await campaign({name:"One SKU",code:"onesku",value:2000,scope:"variants",variants:[p.variants[1]]});
  let d=await detail(p);
  assert.equal(variantPrice(d,p.variants[0]).campaign,undefined);
  assert.equal(variantPrice(d,p.variants[0]).selling.amountMinor,"1000000");
  assert.equal(variantPrice(d,p.variants[1]).selling.amountMinor,"960000");
  for(const v of p.variants)await assertPageEqualsCheckout(d,v,"one sku");
  await q("UPDATE price_adjustment_rules SET status='archived'");
  await campaign({name:"Whole product",code:"whole",value:1000,scope:"variants",products:[p.id]});
  d=await detail(p);
  assert.deepEqual(p.variants.map(v=>variantPrice(d,v).selling.amountMinor),["900000","1080000"]);
  for(const v of p.variants)await assertPageEqualsCheckout(d,v,"whole product");
});

test("a parent category campaign reaches a product filed in a child; the largest saving wins between competing campaigns",async()=>{
  const parent=await category(),child=await category(parent),p=await product({prices:["2000000"],categories:[child]});
  await campaign({name:"Category ten",code:"cat10",value:1000,scope:"categories",categories:[parent]});
  await campaign({name:"Fixed three hundred",code:"fix3",kind:"fixed",value:300000,scope:"variants",variants:[p.variants[0]]});
  const other=await product({prices:["2000000"]});
  const d=await detail(p),price=variantPrice(d,p.variants[0]);
  assert.equal(price.selling.amountMinor,"1700000","300 000 off beats 10 % (200 000)");
  assert.equal(price.campaign.code,"FIX3");
  await assertPageEqualsCheckout(d,p.variants[0],"competing");
  assert.equal(variantPrice(await detail(other),other.variants[0]).campaign,undefined,"a product outside the category and SKU list keeps its price");
  // Category only (the fixed one archived): the child-filed product still gets the parent's 10 %.
  await q("UPDATE price_adjustment_rules SET status='archived' WHERE code='fix3'");
  const again=await detail(p);
  assert.equal(variantPrice(again,p.variants[0]).selling.amountMinor,"1800000");
  await assertPageEqualsCheckout(again,p.variants[0],"parent category");
});
