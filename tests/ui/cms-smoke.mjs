// Disposable PostgreSQL + real Next/Chrome smoke. Uses no production data or browser profile.
import assert from "node:assert/strict";
import fs from "node:fs";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import path from "node:path";
import {spawn,execFile} from "node:child_process";
import {promisify} from "node:util";
import {createServer} from "node:net";
import {randomBytes,randomUUID,createHmac,createHash} from "node:crypto";
import {migrate} from "drizzle-orm/node-postgres/migrator";
import {startTemporaryPostgres} from "../../scripts/db/temporary-postgres.mjs";
import {createDatabase} from "../../src/server/db/client.ts";
import {parseServerEnv} from "../../src/server/config/env.ts";
import {parseAuthConfig} from "../../src/server/auth/config.ts";
import {createAuthFoundation} from "../../src/server/auth/http.ts";
import {bootstrapFirstStaff} from "../../src/server/auth/bootstrap.ts";
import {requireStaffPrincipal,requirePermission} from "../../src/server/auth/principal.ts";
import {createCMSService} from "../../src/server/cms/service.ts";
import {formatMinor} from "../../src/lib/admin/dashboard.ts";
import {loadTaxonomy} from "../../src/server/catalog/taxonomy-load.ts";

const execute=promisify(execFile),root=path.resolve("temp"),receipt=path.resolve(process.env.CMS_SMOKE_RECEIPT??"temp/backend-next-three/08");
const source=path.resolve("src/lib/cms/data.json"),hash=()=>createHash("sha256").update(fs.readFileSync(source)).digest("hex"),before=hash();
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// Screenshots go to the receipt folder (or `dir`); the committed reference copies in docs/design-references/
// are refreshed only with CMS_SMOKE_SAVE_SHOTS=1, so an ordinary run leaves the working tree clean.
const references=path.resolve("docs/design-references");
async function saveShot(name,base64,dir=receipt){
  const bytes=Buffer.from(base64,"base64");fs.mkdirSync(dir,{recursive:true});await writeFile(path.join(dir,name),bytes);
  if(process.env.CMS_SMOKE_SAVE_SHOTS==="1"){fs.mkdirSync(references,{recursive:true});await writeFile(path.join(references,name),bytes);}
}
async function until(action,message,timeout=90000){const end=Date.now()+timeout;while(Date.now()<end){try{const value=await action();if(value)return value;}catch{}await delay(200);}throw Error(message);}
async function port(){const server=createServer();await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));const value=server.address().port;await new Promise(resolve=>server.close(resolve));return value;}
// Task 1.3 products list: no per-row trash/delete, row selection + bulk bar, click-to-edit, inline status, bulk archive.
// Self-contained: it makes its own UI-LIST-* products and leaves only C published.
async function productsListScenario({cms,headers,send,evaluate,navigate,text}){
  const fixtures={};
  for(const key of ["A","B","C"])fixtures[key]=await cms.save("products",headers,{name:`UI LIST ${key}`,sku:`UI-LIST-${key}`,price:"200.00",status:"draft",family:"Test",image:"/images/products/1228429.jpg",activities:[],level:"Entry",caseSize:"Medium"});
  const row=key=>`tbody tr[data-product-id=${JSON.stringify(fixtures[key].id)}]`;
  const rows=()=>evaluate("document.querySelectorAll('tbody tr[data-product-id]').length");
  // Real pointer events at an element's centre (Base UI menus open on press, and this proves what is on top).
  const pressAt=async element=>{const {x,y}=await evaluate(`(()=>{const el=${element};if(!el)throw Error('Missing element');el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
    for(const type of ["mouseMoved","mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,x,y,button:"left",clickCount:1});};
  const tap=selector=>pressAt(`document.querySelector(${JSON.stringify(selector)})`);
  const search=value=>evaluate(`(()=>{const input=document.querySelector('input[placeholder*="Search by model"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  const bar=()=>evaluate("document.querySelector('[role=region][aria-label=\"Bulk actions\"]')?.innerText??''");
  // navigate() returns at the load event, which can come before React hydrates the list; a value typed into the
  // server-rendered input then is kept in the DOM but never reaches React state, so the list stays unfiltered.
  // Rows only render after the client fetch, so waiting for them proves the search box is live.
  const listed=async()=>{await until(async()=>await rows()>0,"Products list did not load before searching");await search("UI-LIST");
    await until(async()=>await rows()===3&&(await text()).includes("UI LIST C"),"Products list search did not narrow to the UI-LIST fixtures").catch(async error=>{
      await writeFile(path.join(receipt,"admin-products-list-search.txt"),await evaluate("JSON.stringify({input:document.querySelector('input[placeholder*=\"Search by model\"]')?.value,rows:[...document.querySelectorAll('tbody tr')].map(tr=>tr.innerText.replace(/\\s+/g,' ').trim())},null,1)")+"\n---body---\n"+await text());throw error;});};
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  try{
    await navigate("/admin/products/content");await until(async()=>await rows()===20,"Products list did not load");
    assert.equal(await evaluate("[...document.querySelectorAll('tbody tr')].filter(tr=>tr.querySelector('svg.lucide-trash-2,svg.lucide-trash2,svg.lucide-trash')||[...tr.querySelectorAll('button')].some(b=>/delete/i.test([b.textContent,b.title,b.getAttribute('aria-label')].join(' '))||b.title==='Archive Product')).length"),0,"no row has a trash icon, a Delete button or the old archive button");
    assert.equal(await evaluate("document.querySelectorAll('tbody tr button[aria-label^=\"Edit \"]').length"),20,"every row has one click-to-edit control");
    await listed();
    await tap(`${row("A")} [role=checkbox]`);await tap(`${row("B")} [role=checkbox]`);
    await until(async()=>/2 products selected/.test(await bar()),"Selecting 2 rows did not show the bulk bar");
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(row("C")+" [role=checkbox]")}).getAttribute('aria-checked')`),"false");
    await delay(300);const shot=await send("Page.captureScreenshot",{format:"png"});await saveShot("admin-products-bulk.png",shot.data);
    // Changing the search clears the selection.
    await search("UI-LIST-");await until(async()=>await bar()==="","Selection survived a search change");await until(async()=>await rows()===3,"Search UI-LIST- lost rows");
    // Clicking the product name lands on the edit overlay and opens the editor.
    assert.equal(await evaluate(`(()=>{const name=document.querySelector(${JSON.stringify(row("C"))}).querySelector('p.font-medium');const r=name.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.getAttribute('aria-label');})()`),"Edit UI LIST C");
    await pressAt(`document.querySelector(${JSON.stringify(row("C"))}).querySelector('p.font-medium')`);
    await until(async()=>await evaluate("!!document.querySelector('form')")&&/edit ui list c/i.test(await text()),"Clicking the name did not open the editor");
    await evaluate("window.confirm=()=>true;window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));true");await until(()=>evaluate("!document.querySelector('form')"),"Editor did not close");
    // Inline status menu: draft -> published, persisted across a reload.
    await tap(`${row("C")} button[aria-label^="Status of"]`);
    await until(()=>evaluate("[...document.querySelectorAll('[role=menuitemradio]')].some(i=>i.textContent.trim()==='Published')"),"Status menu did not open");
    await pressAt("[...document.querySelectorAll('[role=menuitemradio]')].find(i=>i.textContent.trim()==='Published')");
    await until(async()=>(await cms.get("products",headers,fixtures.C.id)).status==="published","Status change did not reach the database");
    await navigate("/admin/products/content");await listed();
    assert.match(await evaluate(`document.querySelector(${JSON.stringify(row("C")+' button[aria-label^="Status of"]')}).textContent`),/Published/i,"status shown after reload");
    // Stale row: B changes on the server after it was selected, so Publish applies to A only and B stays selected.
    const barButton=label=>`[...document.querySelectorAll('[role=region][aria-label="Bulk actions"] button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
    await tap(`${row("A")} [role=checkbox]`);await tap(`${row("B")} [role=checkbox]`);await until(async()=>/2 products selected/.test(await bar()),"Bulk bar missing for publish");
    const staleB=await cms.get("products",headers,fixtures.B.id);
    await cms.setProductStatus(headers,{id:fixtures.B.id,version:staleB.version,status:"draft"});
    assert.ok((await cms.get("products",headers,fixtures.B.id)).version>staleB.version,"the server-side change bumped B's version");
    await pressAt(barButton("Publish"));
    await until(async()=>(await text()).includes("1 updated · 1 not changed"),"Stale bulk publish was not reported as 1 updated · 1 not changed").catch(async error=>{await writeFile(path.join(receipt,"admin-products-stale-body.txt"),await text());throw error;});
    assert.match(await evaluate("[...document.querySelectorAll('[role=status] li')].map(li=>li.textContent).join(' | ')"),/UI LIST B: [^|]*changed elsewhere/,"B's reason names the version conflict");
    await until(async()=>await rows()===3,"List did not reload after the stale publish");
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(row("B")+" [role=checkbox]")}).getAttribute('aria-checked')`),"true","the refused row stays selected");
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(row("A")+" [role=checkbox]")}).getAttribute('aria-checked')`),"false","the applied row leaves the selection");
    assert.match(await bar(),/1 product selected/);
    assert.equal((await cms.get("products",headers,fixtures.A.id)).status,"published");assert.equal((await cms.get("products",headers,fixtures.B.id)).status,"draft");
    await pressAt(barButton("Clear selection"));await until(async()=>await bar()==="","Clear selection did not empty the bar");
    // Bulk archive of 2 products.
    await tap(`${row("A")} [role=checkbox]`);await tap(`${row("B")} [role=checkbox]`);await until(async()=>/2 products selected/.test(await bar()),"Bulk bar missing for archive");
    await pressAt("[...document.querySelectorAll('[role=region][aria-label=\"Bulk actions\"] button')].find(b=>b.textContent.trim()==='Archive')");
    await until(async()=>(await text()).includes("2 updated · 0 not changed"),"Bulk archive result was not reported");
    for(const key of ["A","B"])assert.equal((await cms.get("products",headers,fixtures[key].id)).status,"archived",`UI LIST ${key} archived`);
    assert.equal((await cms.get("products",headers,fixtures.C.id)).status,"published","unselected product unchanged");
    await until(async()=>await bar()==="","Fully applied bulk action left rows selected");
  }finally{await send("Emulation.clearDeviceMetricsOverride");}
}
// Task 2.3 per-variant content. Each scenario is self-contained (its own draft product found by its SKU).
const SIZE_OPTION=(...mms)=>({id:"opt-size",key:"size",name:"Size",display:"buttons",values:mms.map(mm=>({id:`v-${mm}`,key:`${mm}-mm`,label:`${mm} mm`}))});
const sizeVariant=(sku,mm,isDefault,extra={})=>({id:`var-${mm}`,sku:`${sku}-${mm}`,title:`${mm} mm`,selections:{"opt-size":`v-${mm}`},price:"300.00",stock:0,status:"active",isDefault,imageIds:[],...extra});
const variantProduct=(sku,name,extra)=>({name,sku,price:"300.00",status:"draft",family:"Test",image:"/images/products/1228429.jpg",description:`${name} fixture`,activities:[],level:"Entry",caseSize:"Large",...extra});
/** Editor helpers for one product, opened from the products list by its SKU. */
function variantEditor({cms,headers,evaluate,navigate,text,click,receipt},{id,sku,name}){
  const q=JSON.stringify;
  const contentButton=mm=>`document.querySelector('button[aria-label="Content for ${mm} mm"]')`;
  // Variant ids are database ids since the beta5 merge, so a panel is found through its size-labelled block toggles.
  const panel=mm=>`document.querySelector('[role=group][aria-label="Specs for ${mm} mm"]')?.closest('[data-variant-content]')`;
  const choice=(mm,block,label)=>`[...document.querySelectorAll('[role=group][aria-label="${block} for ${mm} mm"] button')].find(b=>b.textContent.trim()===${q(label)})`;
  const setValue=(element,value)=>evaluate(`(()=>{const input=${element};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${q(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  return {
    contentButton,panel,setValue,
    stored:async()=>{const p=await cms.get("products",headers,id);return {variants:Object.fromEntries(p.variants.map(v=>[v.title,v.content])),ids:Object.fromEntries(p.variants.map(v=>[v.title,v.id])),translations:p.translations};},
    pressed:(mm,block,label)=>evaluate(`${choice(mm,block,label)}?.getAttribute('aria-pressed')==='true'`),
    press:(mm,block,label)=>evaluate(`(()=>{${choice(mm,block,label)}.click();return true;})()`),
    openContent:mm=>evaluate(`(()=>{const b=${contentButton(mm)};if(b.getAttribute('aria-expanded')!=='true')b.click();return true;})()`),
    contentLabel:mm=>evaluate(`${contentButton(mm)}?.textContent.trim()??null`),
    async save(){await evaluate("document.querySelector('form').requestSubmit();true");await until(()=>evaluate("!document.querySelector('form')"),`${sku} save failed`,30000).catch(async error=>{await writeFile(path.join(receipt,`variant-content-save-${sku}.txt`),await text());throw error;});},
    async close(){await evaluate("window.confirm=()=>true;window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));true");await until(()=>evaluate("!document.querySelector('form')"),"Editor did not close");},
    async open(){
      await navigate("/admin/products/content");
      // Final review 19: in dev, compiling /admin/products for the first time can make webpack hot-reload the page
      // that was open before (the orders screen), which cancels this navigation; navigate again if that happened.
      await until(async()=>{if(await evaluate("location.pathname")!=="/admin/products/content"){await navigate("/admin/products/content");return false;}return evaluate("document.querySelectorAll('tbody tr[data-product-id]').length>0");},"Products list did not load")
        .catch(async error=>{await writeFile(path.join(receipt,`variant-editor-list-${sku}.txt`),`${await evaluate("location.href")}\n${await text()}`);throw error;});
      // Typed again on each try: a value set before hydration finishes is dropped.
      await until(()=>evaluate(`(()=>{const input=document.querySelector('input[placeholder*="Search by model"]');if(!input)return false;if(input.value!==${q(sku)}){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${q(sku)});input.dispatchEvent(new Event('input',{bubbles:true}));}return document.querySelectorAll('tbody tr[data-product-id]').length===1&&document.body.innerText.includes(${q(name)});})()`),`Search did not find ${sku}`).catch(async error=>{await writeFile(path.join(receipt,`variant-content-list-${sku}.txt`),await text());throw error;});
      await evaluate("document.querySelector('tbody tr button[aria-label^=\"Edit \"]').click();true");
      await until(()=>evaluate("!!document.querySelector('form')"),"Editor did not open");
      await click("Options & Variants");
      await until(()=>evaluate("!!document.querySelector('table')"),"The variants table did not render");
    },
  };
}
// Flat specs: 51 mm switches Specs to Own, one value is changed and saved; after reopening the value is
// kept and 47 mm still inherits; switching back to Same as product removes the override.
async function variantContentScenario(context){
  const {cms,headers,send,evaluate,shot}=context;
  const product=await cms.save("products",headers,variantProduct("UI-VC","UI VARIANT CONTENT",{specs:[{label:"Battery Life",value:"Up to 29 days"},{label:"Water Rating",value:"10 ATM"}],inTheBox:["Watch","Charging cable"],options:[SIZE_OPTION(47,51)],variants:[sizeVariant("UI-VC",47,true),sizeVariant("UI-VC",51,false)]}));
  const ui=variantEditor(context,{id:product.id,sku:"UI-VC",name:"UI VARIANT CONTENT"});
  const specValue=mm=>`${ui.panel(mm)}?.querySelector('[data-block=specs] input[aria-label="Spec value 1"]')`;
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  try{
    await ui.open();
    assert.equal(await ui.contentLabel(47),"Same as product");
    // The Content cell is fully inside the table's visible area at 1440 px (it sits before Photos).
    assert.ok(await evaluate(`(()=>{const cell=${ui.contentButton(51)}.closest('td').getBoundingClientRect();const box=${ui.contentButton(51)}.closest('.overflow-auto').getBoundingClientRect();return cell.right<=box.right&&cell.left>=box.left;})()`),"the Content column is cut off");
    // 1. 51 mm: Specs -> Own copies the product's specs in as the starting point.
    await ui.openContent(51);await until(()=>ui.pressed(51,"Specs","Same as product"),"51 mm Specs did not start as Same as product");
    await ui.press(51,"Specs","Own");
    await until(()=>evaluate(`${specValue(51)}?.value==='Up to 29 days'`),"Own did not copy the product's specs");
    assert.ok(await ui.pressed(51,"Overview","Same as product")&&await ui.pressed(51,"In the box","Same as product"),"other blocks still inherit");
    // 2. Change one value and save.
    await ui.setValue(specValue(51),"Up to 31 days");
    await until(()=>evaluate(`${specValue(51)}.value==='Up to 31 days'`),"The spec value did not change");
    assert.equal(await ui.contentLabel(51),"Own: Specs");
    await evaluate(`${ui.panel(51)}.closest('section').scrollIntoView({block:'start'});true`);await delay(300);await shot("variant-content-editor.png");
    await ui.save();
    let {variants}=await ui.stored();
    assert.equal(variants["51 mm"]?.specs?.[0]?.value,"Up to 31 days","51 mm stored its own spec value");
    assert.deepEqual(variants["51 mm"].specGroups,[],"a product without groups gives an own, empty group list");
    assert.equal(variants["51 mm"].overviewHtml,undefined);assert.equal(variants["51 mm"].inTheBox,undefined);
    assert.equal(variants["47 mm"]?.specs,undefined,"47 mm still inherits");
    // 3. Reopen: the value is kept and 47 mm still inherits.
    await ui.open();
    assert.equal(await ui.contentLabel(51),"Own: Specs");
    await ui.openContent(51);await until(()=>ui.pressed(51,"Specs","Own"),"51 mm Specs is not Own after reopening");
    assert.equal(await evaluate(`${specValue(51)}.value`),"Up to 31 days","the own value survived the reopen");
    await ui.openContent(47);await until(()=>ui.pressed(47,"Specs","Same as product"),"47 mm Specs did not inherit after reopening");
    assert.equal(await evaluate(`!!${specValue(47)}`),false,"an inheriting block shows no editor");
    // 4. Back to Same as product, save and reopen: the override is gone.
    await ui.openContent(51);await until(()=>ui.pressed(51,"Specs","Own"),"51 mm panel did not reopen");
    await evaluate("window.confirm=()=>true;true");await ui.press(51,"Specs","Same as product");
    await until(()=>ui.pressed(51,"Specs","Same as product"),"Same as product did not apply");
    await ui.save();
    ({variants}=await ui.stored());
    assert.equal(variants["51 mm"]?.specs,undefined,"the 51 mm specs override is gone");assert.equal(variants["51 mm"]?.specGroups,undefined);
    await ui.open();
    assert.equal(await ui.contentLabel(51),"Same as product");
    await ui.openContent(51);await until(()=>ui.pressed(51,"Specs","Same as product"),"51 mm Specs is not Same as product after reopening");
    await ui.close();
  }finally{await send("Emulation.clearDeviceMetricsOverride");}
}
// Grouped specs: Own copies the product's sections with their titles; a renamed title survives save and reopen.
async function variantGroupsScenario(context){
  const {cms,headers,send,evaluate,shot}=context;
  const groups=[{title:"Physical",items:[{label:"Lens",value:"Sapphire"},{label:"Bezel",value:"Titanium"}]},{title:"Battery",items:[{label:"Smartwatch",value:"Up to 29 days"}]}];
  const product=await cms.save("products",headers,variantProduct("UI-VGROUP","UI VARIANT GROUPS",{specs:groups.flatMap(g=>g.items),specGroups:groups,inTheBox:["Watch"],options:[SIZE_OPTION(47,51)],variants:[sizeVariant("UI-VGROUP",47,true),sizeVariant("UI-VGROUP",51,false)]}));
  const ui=variantEditor(context,{id:product.id,sku:"UI-VGROUP",name:"UI VARIANT GROUPS"});
  const groupTitle=(mm,n)=>`${ui.panel(mm)}?.querySelector('[data-block=specs] input[aria-label="Group ${n} title"]')`;
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  try{
    // The product Specs tab edits the same sections with the shared editor.
    await ui.open();await context.click("4. Tech Specs");
    await until(()=>evaluate(`document.querySelector('input[aria-label="Group 1 title"]')?.value==='Physical'&&document.querySelector('input[aria-label="Group 2 title"]')?.value==='Battery'`),"The product Specs tab does not show the grouped sections");
    await context.click("Options & Variants");await until(()=>evaluate(`!!${ui.contentButton(51)}`),"Variants tab did not come back");
    await ui.openContent(51);await ui.press(51,"Specs","Own");
    await until(()=>evaluate(`${groupTitle(51,1)}?.value==='Physical'&&${groupTitle(51,2)}?.value==='Battery'`),"Own did not copy the product's spec sections with their titles");
    assert.equal(await evaluate(`${ui.panel(51)}.querySelector('[data-block=specs] input[aria-label="Group 1 Spec value 1"]').value`),"Sapphire");
    await ui.setValue(groupTitle(51,1),"Physical 51 mm");
    await until(()=>evaluate(`${groupTitle(51,1)}.value==='Physical 51 mm'`),"The group title did not change");
    await evaluate(`${ui.panel(51)}.closest('section').scrollIntoView({block:'start'});true`);await delay(300);await shot("variant-content-groups.png");
    await ui.save();
    const {variants}=await ui.stored();
    assert.deepEqual(variants["51 mm"]?.specGroups?.map(g=>g.title),["Physical 51 mm","Battery"],"51 mm stored its own sections");
    assert.deepEqual(variants["51 mm"].specGroups[0].items,groups[0].items);
    assert.equal(variants["51 mm"].specs.length,3,"the flat list mirrors the sections");
    assert.equal(variants["47 mm"],undefined,"47 mm still inherits");
    await ui.open();await ui.openContent(51);
    await until(()=>ui.pressed(51,"Specs","Own"),"51 mm Specs is not Own after reopening");
    assert.equal(await evaluate(`${groupTitle(51,1)}.value`),"Physical 51 mm","the renamed title survived the reopen");
    await ui.close();
  }finally{await send("Emulation.clearDeviceMetricsOverride");}
}
// One variant with an override saved earlier: the Content column still shows it so it can be reset, and the
// reset also removes that variant's translated copy of the block.
async function singleVariantOverrideScenario(context){
  const {cms,headers,send,evaluate}=context;
  const product=await cms.save("products",headers,variantProduct("UI-VONE","UI VARIANT SINGLE",{inTheBox:["Watch","Cable"],options:[SIZE_OPTION(47)],variants:[sizeVariant("UI-VONE",47,true,{content:{inTheBox:["Watch only"]}})],
    translations:{ru:{name:"UI ОДИН",variants:{"var-47":{content:{inTheBox:["Только часы"]}}}}}}));
  const ui=variantEditor(context,{id:product.id,sku:"UI-VONE",name:"UI VARIANT SINGLE"});
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  try{
    const before=await ui.stored();
    // Variant translations are keyed by the stored variant id since the beta5 merge (sent as "var-47").
    const id47=before.ids["47 mm"];
    assert.deepEqual(before.translations?.ru?.variants?.[id47]?.content,{inTheBox:["Только часы"]},"fixture translation stored");
    await ui.open();
    await until(async()=>await ui.contentLabel(47)==="Own: In the box","A single variant with an override has no Content column");
    await ui.openContent(47);await until(()=>ui.pressed(47,"In the box","Own"),"The single variant's own In the box is not shown");
    await evaluate("window.confirm=()=>true;true");await ui.press(47,"In the box","Same as product");
    await until(()=>ui.pressed(47,"In the box","Same as product"),"Reset did not apply");
    await ui.save();
    const after=await ui.stored();
    assert.equal(after.variants["47 mm"],undefined,"the single variant's override is gone");
    assert.equal(after.translations?.ru?.variants?.[id47],undefined,"its translated block is gone too");
    assert.equal(after.translations?.ru?.name,"UI ОДИН","other translations are kept");
    await ui.open();
    assert.equal(await ui.contentLabel(47),null,"no Content column once nothing is overridden");
    assert.ok(/Per-variant content needs two or\s+more variants/.test(await context.text()),"the one-variant note is shown");
    await ui.close();
  }finally{await send("Emulation.clearDeviceMetricsOverride");}
}
// Task 2.4: the storefront product page swaps Specs, Overview and In the box per variant with no navigation.
// Owner 2026-11-23: the variant has its own page /p/{code}/{sku}; picking a size moves the address there (no reload),
// and that page's server render shows the variant from the first paint with its own canonical.
async function variantSwitchScenario({cms,headers,origin,send,evaluate,navigate,text,receipt}){
  const own=mm=>({specs:[{label:"Case",value:`Case ${mm} mm only`}],overviewHtml:`<p>Overview for the ${mm} mm model</p>`,inTheBox:[`Box item ${mm} mm`,`Strap ${mm} mm`]});
  const saved=await cms.save("products",headers,variantProduct("UI-VS","UI VARIANT SWITCH",{status:"published",specs:[{label:"Case",value:"Product case"}],inTheBox:["Product box"],overviewHtml:"<p>Product overview</p>",
    options:[SIZE_OPTION(47,51)],variants:[sizeVariant("UI-VS",47,true,{content:own(47)}),sizeVariant("UI-VS",51,false,{price:"320.00",content:own(51)})]}));
  // The page's default is the catalog offer (available first, then cheapest): 47 mm here, as it is cheaper.
  const route=`/en/p/${saved.productCode}`,q=JSON.stringify;
  const tab=label=>evaluate(`(()=>{const b=[...document.querySelectorAll('section [data-product-tabs] button')].find(b=>b.textContent.trim()===${q(label)});if(!b)return false;b.click();return true;})()`);
  const size=mm=>`[...document.querySelectorAll('[role=group][aria-label="Size"] button')].find(b=>b.textContent.trim()==='${mm} mm')`;
  const pressed=mm=>evaluate(`${size(mm)}?.getAttribute('aria-pressed')==='true'`);
  const shows=async(...needles)=>{const body=await text();return needles.every(n=>body.includes(n));};
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  try{
    // The variant page's server render already holds that variant (no flash of the default) and its canonical is
    // the variant page itself; an unknown SKU is a 404 (owner: no redirects).
    // Markup only: the RSC payload in <script> tags carries every variant's content (needed to switch).
    const html=async query=>(await(await fetch(origin+route+query)).text()).replace(/<script\b[\s\S]*?<\/script>/g,"");
    const for51=await html("/UI-VS-51");await writeFile(path.join(receipt,"variant-switch-ssr.html"),for51);
    assert.ok(for51.includes("Overview for the 51 mm model")&&!for51.includes("Overview for the 47 mm model"),"/UI-VS-51 did not server-render the 51 mm overview");
    const canonical=for51.match(/<link rel="canonical" href="([^"]+)"/)?.[1];assert.ok(canonical?.endsWith(`${route}/UI-VS-51`),`the variant page is not its own canonical: ${canonical}`);
    assert.equal((await fetch(origin+route+"/NO-SUCH-SKU")).status,404,"an unknown SKU is not a 404");

    await navigate(route);
    await until(()=>shows("UI VARIANT SWITCH","Overview for the 47 mm model"),"The 47 mm product page did not render");
    await until(()=>pressed(47),"47 mm is not the selected default");
    await until(()=>tab("Specs"),"Specs tab missing");await until(()=>shows("Case 47 mm only"),"47 mm specs not shown");
    // A full navigation would drop this marker and add a navigation entry.
    await evaluate("window.__variantSwitchMarker='kept';true");
    await until(async()=>{await evaluate(`(()=>{${size(51)}?.click();return true;})()`);return pressed(51);},"51 mm could not be selected");
    await until(async()=>await shows("Case 51 mm only")&&!(await shows("Case 47 mm only")),"Specs did not swap to 51 mm (the Specs tab must stay open)");
    assert.equal(await evaluate("window.__variantSwitchMarker"),"kept","the switch reloaded the document");
    assert.equal(await evaluate("performance.getEntriesByType('navigation').length"),1);
    assert.equal(await evaluate("location.pathname"),`${route}/UI-VS-51`,"the address did not move to the variant page");
    await tab("In the Box");await until(async()=>await shows("Box item 51 mm","Strap 51 mm")&&!(await shows("Box item 47 mm")),"In the box did not swap to 51 mm");
    await tab("Overview");await until(async()=>await shows("Overview for the 51 mm model")&&!(await shows("Overview for the 47 mm model")),"Overview did not swap to 51 mm");
    await tab("Specs");await until(()=>shows("Case 51 mm only"),"Specs tab did not reopen on 51 mm");
    const image=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:true,clip:{x:0,y:0,width:1440,height:1600,scale:1}});await saveShot("variant-switch.png",image.data);

    // Reload: still 51 mm, from the first paint.
    await send("Page.reload",{ignoreCache:true});await delay(300);
    await until(()=>evaluate("document.readyState==='complete'&&!window.__variantSwitchMarker"),"Reload did not finish");
    assert.equal(await evaluate("location.pathname"),`${route}/UI-VS-51`,"the reload left the variant page");
    await until(()=>shows("Overview for the 51 mm model"),"The reload did not show 51 mm content");
    assert.ok(!(await shows("Overview for the 47 mm model")));
    await until(()=>pressed(51),"51 mm is not selected after the reload");
    await until(()=>tab("Specs"),"Specs tab missing after reload");await until(()=>shows("Case 51 mm only"),"51 mm specs not shown after reload");

    // Final review I2: prices are formatted on the server and again in the browser, so the strings must be
    // identical. Every console error is recorded; there must be no hydration warning on either page.
    for(const [name,page] of [["en-variant",`${route}/UI-VS-51`],["ru",`/ru/p/${saved.productCode}`]]){
      await assertNoHydrationWarnings({send,receipt},name,page,async()=>{
        await navigate(page);
        // Hydrated: React has attached its fiber to the tabs; then give late recoverable errors a moment.
        await until(()=>evaluate("(()=>{const el=document.querySelector('[data-product-tabs]');return !!el&&Object.keys(el).some(k=>k.startsWith('__reactFiber'));})()"),`${page} did not hydrate`,60000);
        await until(async()=>(await text()).includes(name==="ru"?"₸":"KZT"),`${page} shows no KZT price`);
        await delay(2000);
      });
    }
  }finally{await send("Emulation.clearDeviceMetricsOverride");}
}
/**
 * Records every console error/warning, uncaught exception and log error while `action` runs (it should load and
 * hydrate one page), writes them to hydration-console-<name>.txt in the receipt and fails on any hydration warning.
 */
async function assertNoHydrationWarnings({send,receipt},name,page,action){
  const messages=[];
  const listener=event=>{const m=JSON.parse(String(event.data));
    if(m.method==="Runtime.consoleAPICalled"&&["error","warning","assert"].includes(m.params.type))messages.push(`console.${m.params.type}: `+m.params.args.map(a=>a.value??a.description??"").join(" "));
    else if(m.method==="Runtime.exceptionThrown")messages.push("exception: "+(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text));
    else if(m.method==="Log.entryAdded"&&["error","warning"].includes(m.params.entry.level))messages.push(`log.${m.params.entry.level}: ${m.params.entry.text} ${m.params.entry.url??""}`);};
  ws.addEventListener("message",listener);
  try{await send("Runtime.enable");await send("Log.enable");await action();}
  finally{ws.removeEventListener("message",listener);await send("Log.disable").catch(()=>{});await send("Runtime.disable").catch(()=>{});}
  await writeFile(path.join(receipt,`hydration-console-${name}.txt`),messages.join("\n")||"(no console errors or warnings)");
  const hydration=messages.filter(m=>/hydrat|did not match|server rendered (html|text)|text content does not match/i.test(m));
  assert.deepEqual(hydration,[],`${page} logged hydration warnings:\n${hydration.join("\n")}`);
}
// Task C-e (plan 2026-11-21 §6 C3): the whole compare flow in the browser. Self-contained: its own two published
// products (UI COMPARE ALPHA with 47/51 mm variants owning different spec groups, UI COMPARE BRAVO without
// variants), a catalogue narrowed to them by search and an emptied compare selection, so data left by earlier
// blocks does not matter. CMS_SMOKE_ONLY=compare runs it alone.
async function compareScenario({cms,headers,send,evaluate,navigate,text,receipt}){
  const q=JSON.stringify,KEY="garmin-compare-v1";
  const content=groups=>({specs:groups.flatMap(g=>g.items),specGroups:groups});
  const s=(label,value)=>({label,value});
  // Lens is equal in both products; Battery life differs; Water rating is BRAVO's only, Heart rate (and the 51 mm
  // Flashlight) ALPHA's only, so the other column shows an empty cell there.
  const alpha47=[{title:"General",items:[s("Lens","Sapphire crystal"),s("Battery life","Up to 20 days")]},{title:"Sensors",items:[s("Heart rate","Elevate Gen5")]}];
  const alpha51=[{title:"General",items:[s("Lens","Sapphire crystal"),s("Battery life","Up to 29 days")]},{title:"Sensors",items:[s("Heart rate","Elevate Gen5"),s("Flashlight","LED")]}];
  const bravo=[{title:"General",items:[s("Lens","Sapphire crystal"),s("Battery life","Up to 14 days"),s("Water rating","5 ATM")]}];
  const ruAlpha51=[{title:"Общие",items:[s("Стекло","Сапфировое"),s("Время работы","До 29 дней")]},{title:"Датчики",items:[s("Пульс","Elevate Gen5"),s("Фонарик","LED")]}];
  const ruAlpha47=[{title:"Общие",items:[s("Стекло","Сапфировое"),s("Время работы","До 20 дней")]},{title:"Датчики",items:[s("Пульс","Elevate Gen5")]}];
  const ruBravo=[{title:"Общие",items:[s("Стекло","Сапфировое"),s("Время работы","До 14 дней"),s("Водозащита","5 ATM")]}];
  const ALPHA="UI COMPARE ALPHA",BRAVO="UI COMPARE BRAVO",SKU51="UI-CMPA-51";
  // Taxonomy category pages list assigned products only (M4), so the fixtures are put under Smartwatches.
  const smartwatches=[{key:"wearables-smartwatches",primary:true}];
  const alpha=await cms.save("products",headers,variantProduct("UI-CMPA",ALPHA,{status:"published",categories:smartwatches,...content(alpha47),options:[SIZE_OPTION(47,51)],
    variants:[sizeVariant("UI-CMPA",47,true,{content:content(alpha47)}),sizeVariant("UI-CMPA",51,false,{price:"340.00",content:content(alpha51)})],
    translations:{ru:{name:"UI СРАВНЕНИЕ АЛЬФА",...content(ruAlpha47),variants:{"var-47":{content:content(ruAlpha47)},"var-51":{content:content(ruAlpha51)}}}}}));
  const bravoSaved=await cms.save("products",headers,variantProduct("UI-CMPB",BRAVO,{status:"published",categories:smartwatches,price:"250.00",...content(bravo),translations:{ru:{name:"UI СРАВНЕНИЕ БРАВО",...content(ruBravo)}}}));
  const catalogue="/en/c/wearables-smartwatches?search=UI%20COMPARE";
  const hydrated=element=>evaluate(`(()=>{const el=${element};return !!el&&Object.keys(el).some(k=>k.startsWith('__reactProps'));})()`);
  const press=element=>evaluate(`(()=>{const el=${element};if(!el)throw Error('Missing element');el.click();return true;})()`);
  const dump=name=>async error=>{await writeFile(path.join(receipt,name),`${await evaluate("location.href")}\n${await text()}`);throw error;};
  const shoot=async name=>{await delay(300);const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data);};
  const reload=async()=>{await evaluate("window.__compareReload='old';true");await send("Page.reload",{ignoreCache:true});await until(()=>evaluate("document.readyState==='complete'&&!window.__compareReload"),"Reload did not finish");};
  const stored=()=>evaluate(`(()=>{try{return JSON.parse(localStorage.getItem(${q(KEY)})??'[]').map(i=>i.sku?i.productId+'~'+i.sku:i.productId);}catch{return null;}})()`);
  const urlItems=()=>evaluate("new URL(location.href).searchParams.getAll('item')");
  // Catalogue.
  const modeToggle="[...document.querySelectorAll('button[aria-pressed]')].find(b=>b.offsetParent!==null&&b.textContent.trim()==='Compare')";
  const cardToggle=name=>`[...document.querySelectorAll('[data-product-card]')].find(c=>c.querySelector('h3')?.textContent.trim()===${q(name)})?.querySelector('button[aria-pressed]')`;
  const pressed=name=>evaluate(`${cardToggle(name)}?.getAttribute('aria-pressed')??null`);
  const bar="document.querySelector('[data-compare-bar]')";
  const filledSlots=()=>evaluate(`${bar}?[...${bar}.querySelectorAll('ul li')].filter(li=>!li.hasAttribute('aria-hidden')).length:-1`);
  const barCompare=`[...(${bar}?.querySelectorAll('a,button')??[])].find(el=>el.textContent.trim()==='Compare')`;
  const barCompareState=()=>evaluate(`(()=>{const el=${barCompare};return el?el.tagName+':'+(el.getAttribute('aria-disabled')??'enabled'):null;})()`);
  const cardNames=()=>evaluate("[...document.querySelectorAll('[data-product-card] h3')].map(h=>h.textContent.trim())");
  // Comparison page.
  const removeButtons="[...document.querySelectorAll('button[aria-label^=\"Remove UI COMPARE\"]')]";
  const columns=()=>evaluate(`${removeButtons}.map(b=>b.getAttribute('aria-label').slice(7))`);
  const columnText=i=>evaluate(`${removeButtons}[${i}]?.parentElement.parentElement.innerText??''`);
  const groupButton=title=>`[...document.querySelectorAll('h2 button[aria-controls^="compare-group-"]')].find(b=>b.querySelector('span')?.textContent.trim()===${q(title)})`;
  const groupTitles=()=>evaluate("[...document.querySelectorAll('h2 button[aria-controls^=\"compare-group-\"]')].map(b=>b.querySelector('span').textContent.trim())");
  // Visible spec rows: [label, ...one value per column]; a collapsed group's rows are hidden.
  const rows=()=>evaluate("[...document.querySelectorAll('[role=table] [role=row]')].filter(r=>r.querySelector('[role=rowheader]')&&r.offsetParent!==null).map(r=>[r.querySelector('[role=rowheader]').textContent.trim(),...[...r.querySelectorAll('[role=cell]')].map(c=>c.textContent.trim())])");
  const diffBox="[...document.querySelectorAll('main label')].find(l=>l.textContent.trim()==='Show only differences')?.querySelector('input[type=checkbox]')";
  const sameRows=async expected=>JSON.stringify(await rows())===JSON.stringify(expected);
  const at47=[["Lens","Sapphire crystal","Sapphire crystal"],["Battery life","Up to 20 days","Up to 14 days"],["Water rating","","5 ATM"],["Heart rate","Elevate Gen5",""]];
  const at51=[["Lens","Sapphire crystal","Sapphire crystal"],["Battery life","Up to 29 days","Up to 14 days"],["Water rating","","5 ATM"],["Heart rate","Elevate Gen5",""],["Flashlight","LED",""]];
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  try{
    // a. Catalogue compare mode: add 2 cards; Compare is inert under 2; the selection survives a reload.
    await navigate(catalogue);
    await evaluate(`(()=>{try{localStorage.removeItem(${q(KEY)});}catch{}return true;})()`);
    await navigate(catalogue);
    await until(async()=>JSON.stringify((await cardNames()).sort())===q([ALPHA,BRAVO])&&await hydrated(modeToggle),"The catalogue did not list the two compare fixtures").catch(dump("compare-catalogue-body.txt"));
    assert.equal(await evaluate(`!!${bar}`),false,"no compare bar before compare mode with an empty selection");
    assert.equal(await evaluate(`${cardToggle(ALPHA)}==null`),true,"cards have no compare control outside compare mode");
    await press(modeToggle);
    await until(()=>evaluate("new URL(location.href).searchParams.get('compare')==='1'"),"Compare did not put compare=1 in the URL");
    await until(async()=>await pressed(ALPHA)==="false"&&await pressed(BRAVO)==="false"&&await hydrated(cardToggle(ALPHA)),"Cards did not show Add to comparison").catch(dump("compare-mode-body.txt"));
    assert.equal(await evaluate(`${modeToggle}.getAttribute('aria-pressed')`),"true","the Compare toggle is pressed in compare mode");
    assert.equal(await filledSlots(),0);assert.equal(await barCompareState(),"BUTTON:true","Compare is disabled with nothing selected");
    await press(cardToggle(ALPHA));
    await until(async()=>await pressed(ALPHA)==="true"&&await filledSlots()===1,"Adding ALPHA did not press its card or fill a slot");
    assert.equal(await barCompareState(),"BUTTON:true","Compare is disabled (aria-disabled) with 1 item");
    assert.match(await evaluate(`${bar}.innerText`),/Select at least 2 products/);
    await press(cardToggle(BRAVO));
    await until(async()=>await pressed(BRAVO)==="true"&&await filledSlots()===2,"Adding BRAVO did not press its card or fill a second slot");
    await until(async()=>await barCompareState()==="A:enabled","Compare is not enabled with 2 items");
    assert.deepEqual(await stored(),[alpha.id,bravoSaved.id],"the selection is in localStorage");
    await shoot("compare-catalogue.png");
    await reload();
    await until(async()=>await hydrated(cardToggle(ALPHA))&&await pressed(ALPHA)==="true"&&await pressed(BRAVO)==="true"&&await filledSlots()===2,"The selection did not survive a reload").catch(dump("compare-reload-body.txt"));
    assert.equal(await barCompareState(),"A:enabled");
    // b. Compare in the bar opens the comparison with both columns and grouped specs; a missing spec is an empty cell.
    await press(barCompare);
    await until(async()=>/\/compare$/.test(await evaluate("location.pathname"))&&(await columns()).length===2,"Compare did not open the comparison with two columns").catch(dump("compare-page-body.txt"));
    assert.equal(await evaluate("location.pathname"),"/en/compare");
    assert.deepEqual(await urlItems(),[alpha.id,bravoSaved.id]);
    assert.deepEqual(await columns(),[ALPHA,BRAVO]);
    assert.equal(await evaluate("document.querySelector('h1').textContent.trim()"),"Product Comparison");
    assert.deepEqual(await groupTitles(),["General","Sensors"],"group headings in first-seen order");
    await until(()=>sameRows(at47),"The 47 mm comparison rows are not as expected").catch(async error=>{await writeFile(path.join(receipt,"compare-rows.json"),q(await rows()));throw error;});
    assert.equal(await evaluate("[...document.querySelectorAll('[role=rowheader]')].find(h=>h.textContent.trim()==='Water rating').closest('[role=row]').querySelector('[role=cell]').textContent"),"","ALPHA's missing Water rating is an empty cell");
    assert.equal(await evaluate("getComputedStyle([...document.querySelectorAll('[role=rowheader]')][0]).textTransform"),"uppercase","the label band is Garmin's uppercase band");
    await shoot("compare-page.png");
    // c. ALPHA's size picker 47 -> 51 mm: its specs and price change and its URL item carries the 51 mm SKU, with no document load.
    const price47=await columnText(0);assert.match(price47,/\b300\b/,`ALPHA 47 mm price: ${price47}`);
    assert.equal(await evaluate("document.getElementById('compare-size-0')?.value"),"UI-CMPA-47");
    assert.equal(await evaluate("document.getElementById('compare-size-1')"),null,"a product without variants has no size picker");
    await evaluate("window.__compareMarker='kept';true");
    await until(()=>hydrated("document.getElementById('compare-size-0')"),"The size picker did not hydrate");
    await evaluate(`(()=>{const s=document.getElementById('compare-size-0');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,${q(SKU51)});s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    await until(async()=>(await urlItems())[0]===`${alpha.id}~${SKU51}`&&await sameRows(at51),"Choosing 51 mm did not update the URL item and the specs").catch(async error=>{await writeFile(path.join(receipt,"compare-rows.json"),q({url:await evaluate("location.href"),rows:await rows()}));throw error;});
    await until(async()=>/\b340\b/.test(await columnText(0)),"ALPHA's price did not change to the 51 mm price");
    assert.equal((await urlItems())[1],bravoSaved.id,"the other column's item is unchanged");
    assert.equal(await evaluate("document.getElementById('compare-size-0').value"),SKU51);
    assert.equal(await evaluate("window.__compareMarker"),"kept","the size change reloaded the document");
    assert.equal(await evaluate("performance.getEntriesByType('navigation').length"),1);
    // Owner 2026-12-09: compare-page edits are the stored selection (the product page's View comparison link).
    await until(async()=>JSON.stringify(await stored())===q([`${alpha.id}~${SKU51}`,bravoSaved.id]),"The size change did not update the stored selection");
    // d. Show only differences: the equal Lens row goes, the differing rows stay; kept on reload via diff=1; unticking restores.
    const onlyDiff=at51.filter(([label])=>label!=="Lens");
    await until(()=>hydrated(diffBox),"The differences checkbox did not hydrate");
    await press(diffBox);
    await until(()=>sameRows(onlyDiff),"Show only differences did not hide the equal row");
    assert.equal(await evaluate("new URL(location.href).searchParams.get('diff')"),"1");
    await reload();
    await until(async()=>await hydrated(diffBox)&&await evaluate(`${diffBox}.checked`)&&await sameRows(onlyDiff),"diff=1 did not keep the filter after a reload").catch(dump("compare-diff-body.txt"));
    assert.deepEqual(await urlItems(),[`${alpha.id}~${SKU51}`,bravoSaved.id]);
    await press(diffBox);
    await until(()=>sameRows(at51),"Unticking did not bring the equal rows back");
    assert.equal(await evaluate("new URL(location.href).searchParams.has('diff')"),false);
    // e. Collapse Sensors: aria-expanded false and its rows hidden; expanding brings them back.
    await press(groupButton("Sensors"));
    await until(async()=>await evaluate(`${groupButton("Sensors")}.getAttribute('aria-expanded')`)==="false"&&await sameRows(at51.slice(0,3)),"Collapsing Sensors did not hide its rows");
    assert.equal(await evaluate(`document.getElementById(${groupButton("Sensors")}.getAttribute('aria-controls')).hidden`),true);
    assert.equal(await evaluate(`${groupButton("General")}.getAttribute('aria-expanded')`),"true","the other group stays open");
    await press(groupButton("Sensors"));await until(()=>sameRows(at51),"Expanding Sensors did not show its rows again");
    // f. Scrolling past the column cards shows the compact bar; scrolling back up hides it.
    assert.equal(await evaluate("!!document.querySelector('[data-compare-compact]')"),false);
    await evaluate("window.scrollTo(0,document.documentElement.scrollHeight);true");
    await until(()=>evaluate("!!document.querySelector('[data-compare-compact]')"),"The compact bar did not appear on scroll");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-compare-compact] p.line-clamp-2')].map(p=>p.textContent.trim())"),[ALPHA,BRAVO]);
    await shoot("compare-compact.png");
    await evaluate("window.scrollTo(0,0);true");
    await until(()=>evaluate("!document.querySelector('[data-compare-compact]')"),"The compact bar did not go away on scrolling up");
    // g. Remove BRAVO with its ×: the column goes and the URL follows.
    await press(`document.querySelector(${q(`button[aria-label="Remove ${BRAVO}"]`)})`);
    await until(async()=>JSON.stringify(await columns())===q([ALPHA])&&JSON.stringify(await urlItems())===q([`${alpha.id}~${SKU51}`]),"Removing BRAVO did not drop its column and URL item");
    await until(async()=>JSON.stringify(await stored())===q([`${alpha.id}~${SKU51}`]),"Removing BRAVO did not drop it from the stored selection");
    await until(()=>sameRows([["Lens","Sapphire crystal"],["Battery life","Up to 29 days"],["Heart rate","Elevate Gen5"],["Flashlight","LED"]]),"The rows did not follow the removed column");
    // h. Product page: choose 51 mm, Add to comparison; the comparison then holds that SKU. The shopper starts with BRAVO chosen.
    await evaluate(`(()=>{localStorage.setItem(${q(KEY)},${q(JSON.stringify([{productId:bravoSaved.id,name:BRAVO}]))});return true;})()`);
    await navigate(`/en/p/${alpha.productCode}`);
    const size=mm=>`[...document.querySelectorAll('[role=group][aria-label="Size"] button')].find(b=>b.textContent.trim()==='${mm} mm')`;
    const action="document.querySelector('[data-compare-action] button')";
    await until(async()=>await hydrated(size(51))&&await hydrated(action),"The product page did not hydrate").catch(dump("compare-pdp-body.txt"));
    await until(async()=>{await press(size(51));return await evaluate(`${size(51)}.getAttribute('aria-pressed')==='true'`);},"51 mm could not be selected");
    await until(async()=>await evaluate(`${action}.textContent.trim()`)==="Add to comparison","The product page does not offer Add to comparison for 51 mm");
    await press(action);
    await until(async()=>JSON.stringify(await stored())===q([bravoSaved.id,`${alpha.id}~${SKU51}`]),"Add to comparison did not store the 51 mm SKU");
    await until(async()=>await evaluate(`${action}.textContent.trim()`)==="Remove from comparison","The control did not switch to Remove from comparison");
    await press("[...document.querySelectorAll('[data-compare-action] a')].find(a=>a.textContent.trim()==='View comparison')");
    await until(async()=>/\/compare$/.test(await evaluate("location.pathname"))&&(await columns()).length===2,"View comparison did not open the comparison").catch(dump("compare-from-pdp-body.txt"));
    assert.deepEqual(await urlItems(),[bravoSaved.id,`${alpha.id}~${SKU51}`]);
    assert.deepEqual(await columns(),[BRAVO,ALPHA]);
    await until(async()=>await evaluate("document.getElementById('compare-size-1')?.value")===SKU51&&/\b340\b/.test(await columnText(1)),"The comparison does not show ALPHA in 51 mm");
    // i. The same items in Russian: Russian headings and no hydration warning.
    const search=await evaluate("location.search"),ruPage=`/ru/compare${search}`;
    await assertNoHydrationWarnings({send,receipt},"compare-ru",ruPage,async()=>{
      await navigate(ruPage);
      await until(()=>hydrated("document.querySelector('main input[type=checkbox]')"),`${ruPage} did not hydrate`,60000).catch(dump("compare-ru-body.txt"));
      await delay(2000);
    });
    assert.equal(await evaluate("document.querySelector('h1').textContent.trim()"),"Сравнение товаров");
    assert.deepEqual(await groupTitles(),["Общие","Датчики"],"Russian group headings");
    assert.deepEqual((await rows()).map(([label])=>label),["Стекло","Время работы","Водозащита","Пульс","Фонарик"],"Russian spec labels");
    assert.ok((await text()).includes("Показать только различия"),"the Russian differences label");
    assert.equal(await evaluate("document.querySelectorAll('button[aria-label^=\"Убрать UI СРАВНЕНИЕ\"]').length"),2,"two Russian columns");
    await shoot("compare-ru.png");
    // j. Catalogue sort Z to A: the first card is the last one of A to Z.
    await navigate(catalogue);
    await until(()=>hydrated("document.getElementById('sort')"),"The catalogue sort did not hydrate");
    const sortBy=value=>evaluate(`(()=>{const s=document.getElementById('sort');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,${q(value)});s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    await sortBy("name-asc");
    await until(async()=>await evaluate("new URL(location.href).searchParams.get('sort')")==="name-asc"&&JSON.stringify(await cardNames())===q([ALPHA,BRAVO]),"A to Z did not order the fixtures").catch(dump("compare-sort-body.txt"));
    const az=await cardNames();
    await sortBy("name-desc");
    await until(async()=>await evaluate("new URL(location.href).searchParams.get('sort')")==="name-desc"&&(await cardNames())[0]!==az[0],"Z to A did not reorder the catalogue").catch(dump("compare-sort-body.txt"));
    const za=await cardNames();
    assert.equal(za[0],az.at(-1),"Z to A starts with A to Z's last card");
    assert.ok(za[0].localeCompare(az[0])>0,"Z to A's first name sorts after A to Z's first");
    assert.deepEqual(za,[...az].reverse());
  }finally{
    await evaluate(`(()=>{try{localStorage.removeItem(${q(KEY)});}catch{}return true;})()`).catch(()=>{});
    await send("Emulation.clearDeviceMetricsOverride");
  }
}
let temporary,database,app,chrome,ws,profile,logFile;

// Task 3.3 demo-order scenario, self-contained (its own product, stock and store setting): with demo
// checkout on, a customer adds to cart, checks out with "Pay", and the receipt and the account
// history say DEMO; staff find the order with the admin "Demo" filter (badge shown, the live order is
// not listed), then dispatch and deliver it. Screenshots go to CMS_SMOKE_DEMO_SHOTS (or the receipt).
async function demoOrderScenario({pool,origin,send,evaluate,navigate,text,click,setInput,until,customerCookie,staffCookie,customerId,liveOrderNumber,receipt}){
  const shots=path.resolve(process.env.CMS_SMOKE_DEMO_SHOTS??receipt);fs.mkdirSync(shots,{recursive:true});
  const shoot=async name=>{const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data,shots);};
  const signOut=()=>send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
  const product=randomUUID(),variant=randomUUID();
  // Owner 2026-11-23: the fixture's page is /p/{product_code}.
  const demoCode=(await pool.query("INSERT INTO products(id,public_key,name,status) VALUES($1,'ui-demo-fixture','UI DEMO FIXTURE','published') RETURNING product_code",[product])).rows[0].product_code;
  await pool.query("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,'UI-DEMO-SKU','Base',true,'active')",[variant,product]);
  await pool.query("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,100000)",[randomUUID(),variant]);
  const main=(await pool.query("SELECT id FROM stock_locations WHERE key='main'")).rows[0].id;
  await pool.query("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,main]);
  await pool.query("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,5,0,'opening','ui-demo-opening','synthetic:ui-smoke')",[randomUUID(),variant,main]);
  // The setting is restored to whatever it was before this block.
  const previousMode=(await pool.query("SELECT payment_mode FROM store_settings WHERE id=1")).rows[0].payment_mode;
  const setMode=mode=>pool.query("UPDATE store_settings SET payment_mode=$1,version=version+1 WHERE id=1",[mode]);
  await setMode("demo");
  await send("Emulation.setDeviceMetricsOverride",{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  try{
    // Storefront: add to cart, review, Pay (customers never read "demo" since 2026-11-22).
    await signOut();await customerCookie();
    await navigate("/p/"+demoCode);await until(async()=>(await text()).includes("UI DEMO FIXTURE"),"Demo fixture product did not render");
    await until(async()=>{try{await click("Add To Cart");return true;}catch{return false;}},"Add To Cart was not clickable");
    await until(async()=>(await pool.query("SELECT 1 FROM cart_items ci JOIN carts c ON c.id=ci.cart_id WHERE c.user_id=$1 AND c.status='active' AND ci.variant_id=$2",[customerId,variant])).rowCount===1,"The demo fixture did not reach the account cart");
    await navigate("/cart");await until(async()=>(await text()).includes("UI DEMO FIXTURE")&&/review order/i.test(await text()),"Cart with the demo fixture missing");
    // The customer's saved primary address (UI Home) is preselected since the Kazakhstan checkout (f0df306).
    await until(()=>evaluate("document.querySelector('input[name=delivery-address]:checked')?.closest('label')?.textContent.includes('UI Home')"),"The saved primary address was not preselected");
    await until(async()=>{try{await click("Review order");return true;}catch{return false;}},"Review order stayed disabled");
    await until(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Pay')"),"The demo pay button did not render").catch(async error=>{await writeFile(path.join(receipt,"demo-checkout-body.txt"),await text());throw error;});
    assert.ok((await text()).includes("No payment is taken for this order."),"one neutral line under the pay button");
    assert.ok(!/demo/i.test((await text()).replaceAll("UI DEMO FIXTURE","")),"no demo wording for customers (the fixture product's own name aside)");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Place order')"),false,"demo and manual are never offered together");
    assert.ok(!/we confirm your payment by hand/i.test(await text()),"no manual payment notice in demo checkout");
    // The setting flips between review and pay: the server refuses the stale method (409), the panel
    // re-reads the cart and shows its own message and the method offered now, in both directions.
    const changed="Checkout options changed. Review your order and try again.";
    const offers=(shown,hidden)=>`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(shown)})&&![...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(hidden)})`;
    const ordersBefore=(await pool.query("SELECT count(*)::int AS n FROM orders WHERE user_id=$1",[customerId])).rows[0].n;
    // Since the beta5 merge a quote carries its payment method, so a refused method clears the quote: the panel
    // shows its message and no pay button until the customer reviews again, which offers the method in force now.
    const noPayButton="![...document.querySelectorAll('button')].some(b=>['Place order','Pay'].includes(b.textContent.trim()))";
    await setMode("live");await click("Pay");
    await until(async()=>(await text()).includes(changed)&&await evaluate(noPayButton),"Turning demo off did not show the message and clear the quote").catch(async error=>{await writeFile(path.join(receipt,"demo-409-body.txt"),await text());throw error;});
    await click("Review order");await until(()=>evaluate(offers("Place order","Pay")),"Reviewing again did not offer the live method");
    await setMode("demo");await click("Place order");
    await until(async()=>(await text()).includes(changed)&&await evaluate(noPayButton),"Turning demo on did not show the message and clear the quote");
    await click("Review order");await until(()=>evaluate(offers("Pay","Place order")),"Reviewing again did not offer the demo method");
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM orders WHERE user_id=$1",[customerId])).rows[0].n,ordersBefore,"a refused method places nothing");
    await click("Pay");
    await until(async()=>/order grm-\d+ received/i.test(await text()),"The demo receipt did not render").catch(async error=>{await writeFile(path.join(receipt,"demo-receipt-body.txt"),await text());throw error;});
    await until(()=>evaluate("!!document.querySelector('[data-demo-dot]')&&!document.querySelector('[data-demo-badge]')"),"The receipt shows no candy-blue dot");
    await until(async()=>/status: paid/i.test(await text())&&(await text()).includes("No payment is taken for this order.")&&!/demo/i.test((await text()).replaceAll("UI DEMO FIXTURE","")),"The demo receipt did not show the paid demo status").catch(async error=>{await writeFile(path.join(receipt,"demo-receipt-body.txt"),await text());throw error;});
    assert.ok(!/payment not completed/i.test(await text()));
    const order=(await pool.query("SELECT id,order_number,order_status,payment_status FROM orders WHERE user_id=$1 AND payment_mode='demo'",[customerId])).rows;
    assert.equal(order.length,1,"exactly one demo order");
    assert.deepEqual([order[0].order_status,order[0].payment_status],["confirmed","paid"]);
    assert.ok((await text()).toUpperCase().includes(order[0].order_number.toUpperCase()));
    await shoot("demo-confirmation.png");
    const number=JSON.stringify(order[0].order_number.toUpperCase()),live=JSON.stringify(liveOrderNumber.toUpperCase());
    // Account history: the demo order carries the candy-blue dot (no DEMO text for customers).
    await navigate("/account");await until(async()=>(await text()).toLowerCase().includes("ui account owner"),"Account page did not load");
    await click("Orders");
    await until(()=>evaluate(`[...document.querySelectorAll('main a[href^="?order="]')].some(b=>b.textContent.toUpperCase().includes(${number})&&!!b.querySelector('[data-demo-dot]'))`),"The account history does not mark the demo order");
    // Admin (owner 2026-11-25 board): the Demo filter shows only demo orders, each card tagged Demo; the demo order is
    // packed from its card (the fixture is an unfiled product, so it needs a serial), shipped and delivered.
    await signOut();await staffCookie();
    await navigate("/admin/orders");
    await until(async()=>(await text()).toUpperCase().includes(liveOrderNumber.toUpperCase()),"The admin board did not load");
    await evaluate(`(()=>{const select=document.querySelector('select[aria-label="Payment mode filter"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'demo');select.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    const cards=`[...document.querySelectorAll('section[aria-label="Order board"] li[draggable], section[aria-label="Order board"] li.group')]`;
    await until(()=>evaluate(`${cards}.length>0&&${cards}.every(li=>/demo/i.test(li.innerText))&&!${cards}.some(li=>li.innerText.toUpperCase().includes(${live}))`),"The Demo filter did not list only demo orders").catch(async error=>{await writeFile(path.join(receipt,"demo-admin-body.txt"),await text());throw error;});
    assert.ok(await evaluate(`${cards}.some(li=>li.innerText.toUpperCase().includes(${number}))`),"the demo order is listed under Demo");
    await evaluate(`(()=>{const li=${cards}.find(li=>li.innerText.toUpperCase().includes(${number}));[...li.querySelectorAll('button')].find(b=>b.textContent.trim()==='Pack').click();return true;})()`);
    await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Order detail\"] [data-demo-badge]')"),"The order detail shows no DEMO label");
    await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Pack order\"] input[data-serial-box]')"),"A captured demo order offered no pack panel");
    await shoot("demo-orders.png");
    await evaluate(`(()=>{const input=document.querySelector('section[aria-label="Pack order"] input[data-serial-box]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'UIDEMO${randomBytes(3).toString("hex").toUpperCase()}');input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await until(async()=>{try{await click("Mark as packed");return true;}catch{return false;}},"Mark as packed stayed disabled");
    await until(async()=>{try{await click("Mark as shipped");return true;}catch{return false;}},"The packed demo order offered no shipping");
    await until(async()=>(await pool.query("SELECT count(*)::int AS n FROM shipments WHERE order_id=$1 AND status='dispatched'",[order[0].id])).rows[0].n===1,"The demo shipment was not dispatched");
    await evaluate("window.confirm=()=>true");
    // The drawer's own button (the board card behind it carries the same label).
    await until(()=>evaluate(`(()=>{const b=[...document.querySelectorAll('section[aria-label="Confirm delivery"] button')].find(b=>b.textContent.trim()==='Mark delivered'&&!b.disabled);if(!b)return false;b.click();return true;})()`),"The dispatched demo shipment offered no delivery");
    await until(async()=>(await pool.query("SELECT fulfillment_status FROM orders WHERE id=$1",[order[0].id])).rows[0].fulfillment_status==="delivered","The demo order was not delivered");
    assert.equal((await pool.query("SELECT payment_mode FROM orders WHERE id=$1",[order[0].id])).rows[0].payment_mode,"demo","still labelled demo after delivery");
  }finally{
    await send("Emulation.clearDeviceMetricsOverride");
    await setMode(previousMode);
  }
}
// Owner 2026-11-23 (CMS_SMOKE_ONLY=homepage-archive): Admin ▸ Homepage. Archive a banner and a category tile, delete a
// carousel card, upload a banner image from the PC (a non-image is refused with a visible error), save; the storefront
// hides archived entries and shows the merged card with its price and button; Restore brings the banner back.
async function homepageArchiveScenario({cms,headers,origin,send,evaluate,navigate,text,click,receipt}){
  const tile=(id,title)=>({id,title,image:"/homepage/pods/health.jpg",href:"/c/sports-fitness",cta:"SHOP",order:1});
  const start=await cms.homepage(headers);
  await cms.saveHomepage(headers,{version:start.version,config:{
    heroBanners:[{id:"arch-a",key:"a",title:"ARCH-A",subtitle:"Kept banner",href:"/",image:"/homepage/featured/holiday.jpg",active:true,order:1},{id:"arch-b",key:"b",title:"ARCH-B",subtitle:"Archived banner",href:"/",image:"/homepage/featured/fenix9.jpg",active:true,order:2}],
    carousels:[{id:"arch-c",title:"ARCH CAROUSEL",type:"product",active:true,order:1,items:[
      {id:"card-1",title:"CARD-1",description:"Merged card",price:"₸99 000",originalPrice:"₸120 000",badge:"NEW",ctaText:"SHOP NOW",image:"/homepage/featured/cirqa.jpg",href:"/",order:1},
      {id:"card-2",title:"CARD-2",description:"Deleted card",price:"",image:"/homepage/featured/descent.jpg",href:"/",order:2}]}],
    promoTiles:[tile("promo-t","PROMO-T")],storyTiles:[tile("story-t","STORY-T")],categoryTiles:[tile("cat-t","CAT-T")]}});
  const seeded=(await cms.homepage(headers)).version;
  const press=label=>evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===${JSON.stringify(label)});if(!b)throw Error('Missing '+${JSON.stringify(label)});b.click();return true})()`);
  const setFile=async file=>{
    const {root}=await send("DOM.getDocument",{depth:-1});
    const {nodeId}=await send("DOM.querySelector",{nodeId:root.nodeId,selector:"[data-testid=homepage-image-file]"});
    assert.ok(nodeId,"image file input missing");
    await send("DOM.setFileInputFiles",{nodeId,files:[path.resolve(file)]});
  };
  const preview=()=>evaluate("document.querySelector('img[alt=\"Banner image preview\"]')?.getAttribute('src')??''");
  const saveAll=async after=>{await click("Save All Changes");await until(async()=>(await cms.homepage(headers)).version>after,"Homepage save failed");return (await cms.homepage(headers)).version;};

  await navigate("/admin/homepage");await until(async()=>(await text()).includes("ARCH-A"),"Homepage admin did not load");
  await evaluate("window.confirm=()=>true;true");
  await press("Archive banner ARCH-B");await until(async()=>(await text()).includes("Archived banners (1)"),"Banner archive strip missing");
  assert.ok(!(await evaluate("[...document.querySelectorAll('h3')].some(h=>h.textContent==='ARCH-B')")),"archived banner left the live list");
  await click("Carousels (");await until(async()=>(await text()).includes("CARD-2"),"Carousel tab did not open");
  assert.ok(!/Type 1|Type 2/.test(await text()),"no carousel type picker or type labels");
  await press("Delete card CARD-2");await until(async()=>!(await text()).includes("CARD-2"),"Card delete failed");
  await click("Containing Blocks (");await until(async()=>(await text()).includes("CAT-T"),"Blocks tab did not open");
  assert.equal(await evaluate("document.querySelectorAll('[data-tile-section] button[aria-label^=\"Archive tile\"]').length"),3,"every tile has Archive");
  assert.equal(await evaluate("document.querySelectorAll('[data-tile-section] button[aria-label^=\"Delete tile\"]').length"),3,"every tile has Delete");
  await press("Archive tile CAT-T");await until(async()=>(await text()).includes("Archived tiles (1)"),"Tile archive strip missing");

  await click("Hero Banners (");await until(()=>evaluate("!!document.querySelector('button[title=\"Edit banner\"]')"),"Banner tab did not open");
  await evaluate("document.querySelector('button[title=\"Edit banner\"]').click();true");
  await until(()=>evaluate("!!document.querySelector('[data-testid=homepage-image-file]')"),"Banner editor has no PC upload");
  // Review I1: text typed while the upload is still running survives the upload finishing.
  await evaluate("(()=>{const real=window.fetch;window.__realFetch=real;window.fetch=(...args)=>String(args[0]).includes('/api/admin/uploads')?new Promise(r=>setTimeout(r,2000)).then(()=>real(...args)):real(...args);return true})()");
  await setFile("tests/fixtures/homepage-upload.jpg");
  await until(()=>evaluate("!!document.querySelector('button[aria-busy=true]')"),"Upload did not start");
  await evaluate(`(()=>{const input=[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Banner Headline'))?.parentElement.querySelector('input');if(!input)throw Error('title input missing');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'ARCH-A TYPED');input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  await until(async()=>(await preview()).startsWith("/uploads/homepage/"),"Uploaded image did not reach the preview");
  assert.equal(await evaluate("[...document.querySelectorAll('label')].find(l=>l.textContent.includes('Banner Headline')).parentElement.querySelector('input').value"),"ARCH-A TYPED","typing during an upload is kept");
  await evaluate("window.fetch=window.__realFetch;true");
  const uploaded=await preview();
  await setFile("tests/fixtures/not-an-image.jpg");
  await until(()=>evaluate("/not a JPEG/i.test(document.querySelector('[role=alert]')?.textContent??'')"),"Non-image upload showed no error");
  assert.equal(await preview(),uploaded,"a refused upload keeps the previous image");
  const shot=async name=>{const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data);};
  const imagesLoaded=async where=>{await evaluate("window.scrollTo(0,document.documentElement.scrollHeight);true");await delay(300);await evaluate("window.scrollTo(0,0);true");await until(()=>evaluate("[...document.images].every(img=>img.complete&&img.naturalWidth>0)"),`${where}: an image failed to load`);};
  const fullShot=async name=>{await imagesLoaded(name);const [width,height]=await evaluate("[document.documentElement.clientWidth,Math.min(document.documentElement.scrollHeight,6000)]");const image=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:true,clip:{x:0,y:0,width,height,scale:1}});await saveShot(name,image.data);};
  await shot("homepage-archive-upload-modal.png");
  await click("Save Slide");
  const saved=await saveAll(seeded);
  const config=(await cms.homepage(headers)).config;
  const byId=(list,id)=>list.find(entry=>entry.id===id);
  assert.equal(byId(config.heroBanners,"arch-b").archived,true);
  assert.equal(byId(config.heroBanners,"arch-a").image,uploaded);
  assert.equal(byId(config.heroBanners,"arch-a").title,"ARCH-A TYPED");
  assert.equal(byId(config.categoryTiles,"cat-t").archived,true);
  assert.deepEqual(config.carousels[0].items.map(item=>item.id),["card-1"]);
  assert.equal((await fetch(origin+uploaded)).status,200,"uploaded image is served");

  await navigate("/");await until(async()=>(await text()).includes("CARD-1"),"Storefront did not render the homepage");
  const visible=await text(),source=await evaluate("document.body.textContent");
  for(const needle of ["ARCH-A","CARD-1","₸99 000","₸120 000","SHOP NOW","PROMO-T","STORY-T"])assert.ok(visible.includes(needle),`storefront shows ${needle}`);
  for(const needle of ["ARCH-B","CARD-2","CAT-T"])assert.ok(!source.includes(needle),`storefront hides ${needle}`);
  assert.ok(await evaluate(`[...document.images].some(img=>img.getAttribute('src')===${JSON.stringify(uploaded)})`),"storefront hero uses the uploaded image");
  await shot("homepage-archive-store.png");
  await imagesLoaded("storefront");
  {const [top,width]=await evaluate("[document.querySelector('[data-home-featured]').getBoundingClientRect().top+window.scrollY,document.documentElement.clientWidth]");
  const image=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:true,clip:{x:0,y:top,width,height:820,scale:1}});await saveShot("homepage-archive-store-carousel.png",image.data);}

  await navigate("/admin/homepage");await until(async()=>(await text()).includes("Archived banners (1)"),"Admin did not reload");
  await evaluate("document.querySelectorAll('details[data-archived-strip]').forEach(d=>d.open=true);true");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await fullShot("homepage-archive-admin-banners.png");
  await click("Carousels (");await until(async()=>(await text()).includes("CARD-1"),"Carousel tab did not open");await fullShot("homepage-archive-admin-carousels.png");
  await click("Containing Blocks (");await until(async()=>(await text()).includes("PROMO-T"),"Blocks tab did not open");
  await evaluate("document.querySelectorAll('details[data-archived-strip]').forEach(d=>d.open=true);true");await fullShot("homepage-archive-admin-blocks.png");
  await click("Hero Banners (");await until(async()=>(await text()).includes("ARCH-A"),"Banner tab did not open");
  await evaluate("document.querySelectorAll('details[data-archived-strip]').forEach(d=>d.open=true);true");
  await send("Emulation.clearDeviceMetricsOverride");
  try{
    await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:2,mobile:true});
    await delay(300);
    assert.ok(await evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),"no horizontal scroll at 390 px");
    await shot("homepage-archive-admin-390.png");
  }finally{await send("Emulation.clearDeviceMetricsOverride");}
  await evaluate("window.confirm=()=>true;true");
  await press("Restore ARCH-B");await until(async()=>!(await text()).includes("Archived banners ("),"Restore did not move the banner back");
  await saveAll(saved);
  assert.equal("archived" in byId((await cms.homepage(headers)).config.heroBanners,"arch-b"),false,"restore removes the flag");
  await navigate("/");await until(async()=>(await evaluate("document.body.textContent")).includes("ARCH-B"),"Restored banner missing on the storefront");
  // Remove only the file this block uploaded.
  assert.ok(uploaded.startsWith("/uploads/homepage/"));
  fs.rmSync(path.join("storage","uploads",...uploaded.split("/").slice(2)),{force:true});
}

// Owner 2026-11-27 (CMS_SMOKE_ONLY=delivery): Settings ▸ Delivery. Ticking "Free delivery from a minimum order" and
// saving 30 000 ₸ stores the threshold; unticking turns free delivery off; the delivery fee is shown next to it.
async function deliverySettingsScenario({pool,send,evaluate,navigate,text,receipt}){
  let policy=(await pool.query("SELECT active_shipping_policy_id AS p FROM store_settings WHERE id=1")).rows[0]?.p;
  if(!policy){policy=randomUUID();const zone=randomUUID();
    await pool.query("INSERT INTO shipping_policy_versions(id,version) VALUES($1,9701)",[policy]);
    await pool.query("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'ui-delivery-zone','UI delivery zone','[\"KZ\"]'::jsonb,true)",[zone]);
    await pool.query("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',150000)",[randomUUID(),policy,zone]);
    await pool.query("INSERT INTO store_settings(id,active_shipping_policy_id) VALUES(1,$1) ON CONFLICT (id) DO UPDATE SET active_shipping_policy_id=EXCLUDED.active_shipping_policy_id,version=store_settings.version+1",[policy]);}
  const fee=(await pool.query("SELECT min(amount_minor)::text AS f FROM shipping_rates WHERE policy_id=$1 AND minimum_subtotal_minor=0",[policy])).rows[0].f;
  const original=(await pool.query("SELECT free_shipping_threshold_minor::text AS t FROM store_settings WHERE id=1")).rows[0]?.t??null;
  const threshold=async()=>(await pool.query("SELECT free_shipping_threshold_minor::text AS t FROM store_settings WHERE id=1")).rows[0].t;
  const setInput=value=>evaluate(`(()=>{const input=document.querySelector("input[name=freeDeliveryFrom]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  const saveDelivery=()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Save delivery').click();true");
  try{
    await pool.query("UPDATE store_settings SET free_shipping_threshold_minor=NULL WHERE id=1");
    await navigate("/admin/settings");
    await until(async()=>/Delivery fee:/.test(await text()),"Settings ▸ Delivery did not load").catch(async error=>{await writeFile(path.join(receipt,"delivery-body.txt"),await text());throw error;});
    if(fee==="150000")assert.match(await text(),/Delivery fee: 1\s500,00\s₸/,"the delivery fee is shown in tenge");
    assert.equal(await evaluate("!!document.querySelector('input[name=freeDeliveryFrom]')"),false,"no minimum field while free delivery is off");
    assert.doesNotMatch(await text(),/Free shipping from/,"the old field left the general section");
    await evaluate("document.querySelector('input[name=freeDelivery]').click();true");
    await until(()=>evaluate("!!document.querySelector('input[name=freeDeliveryFrom]')"),"The minimum field did not appear");
    await setInput("30 000");await saveDelivery();
    await until(async()=>/Free delivery minimum saved/.test(await text()),"Saving the minimum failed").catch(async error=>{await writeFile(path.join(receipt,"delivery-save.txt"),await text());throw error;});
    assert.equal(await threshold(),"3000000");
    await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await evaluate("document.getElementById('settings-delivery-heading').scrollIntoView({block:'start'});true");await delay(300);
    {const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("settings-delivery.png",image.data);}
    await send("Emulation.clearDeviceMetricsOverride");
    await navigate("/admin/settings");
    await until(()=>evaluate("document.querySelector('input[name=freeDeliveryFrom]')?.value==='30000'"),"The saved minimum did not reload");
    await evaluate("document.querySelector('input[name=freeDelivery]').click();true");await saveDelivery();
    await until(async()=>/Free delivery turned off/.test(await text()),"Turning free delivery off failed");
    assert.equal(await threshold(),null);
  }finally{await pool.query("UPDATE store_settings SET free_shipping_threshold_minor=$1 WHERE id=1",[original]);}
}

// Owner 2026-12-09 (CMS_SMOKE_ONLY=image-resize): pictures in the CKEditor are resizable, in the product overview and
// in blog articles. A real handle drag and the toolbar's 50% preset in the overview editor; the size survives save,
// reopening the editor and the storefront; the blog article shows a resized picture centred at its width and its
// editor reads and changes it.
async function imageResizeScenario({cms,headers,send,evaluate,navigate,text,click,receipt}){
  const dump=name=>async error=>{await writeFile(path.join(receipt,name),await text());throw error;};
  await navigate("/admin/products");
  await until(()=>evaluate("!!document.querySelector(\"input[aria-label='Search products']\")"),"Products list did not load");
  const src=await evaluate(`(async()=>{const c=document.createElement('canvas');c.width=1200;c.height=600;const g=c.getContext('2d');g.fillStyle='#6DCFF6';g.fillRect(0,0,1200,600);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const form=new FormData();form.append('files',new File([blob],'resize.png',{type:'image/png'}));form.append('folder','products');const res=await fetch('/api/admin/uploads',{method:'POST',body:form});return (await res.json()).images[0].src;})()`);
  assert.match(src,/^\/uploads\//);
  const product=await cms.save("products",headers,{name:"UI IMAGE RESIZE",sku:"UI-IR",price:"300.00",status:"published",image:"/images/products/1228429.jpg",overviewHtml:`<p>Resize intro</p><figure class="image"><img src="${src}" alt="Resize" width="1200" height="600"></figure><p>Resize outro</p>`});
  const editorJs="document.querySelector('#product-editor-main .ck-editor__editable')?.ckeditorInstance";
  const imageWidth=js=>evaluate(`(()=>{const e=${js};if(!e||e.state!=='ready')return null;const img=[...e.model.document.getRoot().getChildren()].find(n=>n.name==='imageBlock');return img?String(img.getAttribute('resizedWidth')??''):null;})()`);
  const openOverview=async()=>{
    await navigate("/admin/products");
    await until(()=>evaluate(`(()=>{const input=document.querySelector("input[aria-label='Search products']");if(!input)return false;if(input.value!=="UI-IR"){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"UI-IR");input.dispatchEvent(new Event('input',{bubbles:true}));}return document.body.innerText.includes('UI IMAGE RESIZE')&&document.querySelectorAll('tbody tr').length===1;})()`),"Search did not find the fixture");
    await click("Edit");await until(()=>evaluate("!!document.querySelector('#product-editor-main')"),"Editor did not open");
    await evaluate("[...document.querySelectorAll('#product-editor-main button, [role=tab]')].find(b=>b.textContent.trim()==='Overview').click();true");
    await until(async()=>(await imageWidth(editorJs))!==null,"The overview editor did not load the picture").catch(dump("image-resize-editor.txt"));
    await delay(800);
  };
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await openOverview();
  assert.equal(await imageWidth(editorJs),"","the picture starts at its original size");
  // A real drag of the bottom-right resize handle, diagonally inwards (CKEditor sizes a corner drag by its larger axis).
  const box=await evaluate("(()=>{const img=document.querySelector('#product-editor-main .ck-editor__editable figure.image img');img.scrollIntoView({block:'center'});const r=img.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()");
  await delay(300);
  for(const type of ["mouseMoved","mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,x:box.x,y:box.y,button:"left",clickCount:1});
  const handle=await until(()=>evaluate("(()=>{const h=document.querySelector('#product-editor-main .ck-widget__resizer__handle-bottom-right');if(!h)return null;const r=h.getBoundingClientRect();return r.width?{x:r.x+r.width/2,y:r.y+r.height/2}:null;})()"),"Selecting the picture did not show the resize handles");
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:handle.x,y:handle.y,button:"none"});
  await send("Input.dispatchMouseEvent",{type:"mousePressed",x:handle.x,y:handle.y,button:"left",clickCount:1});
  // Paced like a hand: CKEditor throttles resize moves (16 ms).
  for(let i=1;i<=10;i++){await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:handle.x-30*i,y:handle.y-15*i,button:"left",buttons:1});await delay(40);}
  await delay(200);
  {const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("image-resize-dragging.png",image.data);}
  await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:handle.x-300,y:handle.y-150,button:"left",clickCount:1});
  const dragged=await until(async()=>{const w=await imageWidth(editorJs);return /^\d+(\.\d+)?%$/.test(w)?w:null;},"Dragging the handle did not resize the picture");
  assert.ok(parseFloat(dragged)>5&&parseFloat(dragged)<95,`dragged width ${dragged}`);
  {const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("image-resize-drag.png",image.data);}
  // The image toolbar's size menu: 50%.
  await until(()=>evaluate("(()=>{const b=[...document.querySelectorAll('.ck-balloon-panel_visible .ck-dropdown button')].find(x=>/Resize image/.test(x.getAttribute('data-cke-tooltip-text')||x.textContent));if(!b)return false;b.click();return true;})()"),"The image toolbar has no Resize image menu");
  await until(()=>evaluate("(()=>{const b=[...document.querySelectorAll('.ck-dropdown__panel-visible button')].find(x=>x.textContent.trim()==='50%');if(!b)return false;b.click();return true;})()"),"The Resize image menu has no 50% option").catch(async error=>{await writeFile(path.join(receipt,"image-resize-menu.html"),await evaluate("document.querySelector('.ck-dropdown__panel-visible')?.outerHTML??'none'"));throw error;});
  await until(async()=>(await imageWidth(editorJs))==="50%","The 50% option did not resize the picture");
  await delay(800);
  await click("Save changes");await until(async()=>/Saved · version \d/.test(await text()),"Product save failed").catch(dump("image-resize-save.txt"));
  const stored=(await cms.get("products",headers,product.id)).overviewHtml;
  assert.ok(stored.includes('<figure class="image image_resized" style="width:50%">'),stored);
  // Reopened, the editor shows the same size.
  await openOverview();
  assert.equal(await imageWidth(editorJs),"50%","the reopened editor keeps 50%");
  // The storefront lays the picture out at half the overview column, filling its figure.
  await navigate(`/p/${product.productCode}`);
  const ratio=async()=>evaluate("(()=>{const f=document.querySelector('figure.image_resized');if(!f)return null;const w=f.getBoundingClientRect().width,p=f.parentElement.getBoundingClientRect().width,i=f.querySelector('img').getBoundingClientRect().width;return w&&p?{ratio:w/p,img:i/w,left:f.getBoundingClientRect().left-f.parentElement.getBoundingClientRect().left,right:f.parentElement.getBoundingClientRect().right-f.getBoundingClientRect().right}:null;})()");
  const shown=await until(async()=>{const r=await ratio();if(r)return r;await evaluate("[...document.querySelectorAll('button,[role=tab],a')].find(b=>b.textContent.trim()==='Overview')?.click();true");return null;},"The product page did not show the resized picture").catch(dump("image-resize-pdp.txt"));
  assert.ok(Math.abs(shown.ratio-0.5)<0.02,`storefront width ratio ${shown.ratio}`);
  assert.ok(Math.abs(shown.img-1)<0.01,`picture fills its figure (${shown.img})`);
  {await evaluate("document.querySelector('figure.image_resized').scrollIntoView({block:'center'});true");await delay(400);const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("image-resize-pdp.png",image.data);}
  // Blog: a picture resized to 40% is centred at that width on the article page.
  const article=await cms.save("blogs",headers,{title:"UI RESIZE ARTICLE",excerpt:"Resize excerpt",coverImage:"/images/blog/train-for-triathlon.jpg",content:`<p>Resize body</p><figure class="image image_resized" style="width:40%;"><img src="${src}" alt="Resize"></figure><p>After</p>`,status:"published",category:"Fixture"});
  assert.ok(article.content.includes('<figure class="image image_resized" style="width:40%">'),article.content);
  await navigate("/blog/"+encodeURIComponent(article.slug));
  const blogShown=await until(ratio,"The article did not show the resized picture").catch(dump("image-resize-blog.txt"));
  assert.ok(Math.abs(blogShown.ratio-0.4)<0.02,`article width ratio ${blogShown.ratio}`);
  assert.ok(Math.abs(blogShown.img-1)<0.01,`article picture fills its figure (${blogShown.img})`);
  assert.ok(Math.abs(blogShown.left-blogShown.right)<2,`article picture centred (${blogShown.left} / ${blogShown.right})`);
  {await evaluate("document.querySelector('figure.image_resized').scrollIntoView({block:'center'});true");await delay(400);const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("image-resize-blog.png",image.data);}
  // The blog editor reads 40% and saves a new size.
  await navigate("/admin/blogs");
  await until(()=>evaluate("(()=>{const row=[...document.querySelectorAll('tr')].find(r=>r.innerText.includes('UI RESIZE ARTICLE'));const b=row?.querySelector('button[aria-label=\"Edit Article\"]');if(!b)return false;b.click();return true;})()"),"The article row has no Edit Article button").catch(dump("image-resize-blogs.txt"));
  const blogEditor="document.querySelector('.ck-editor__editable')?.ckeditorInstance";
  await until(async()=>(await imageWidth(blogEditor))==="40%","The blog editor did not read the 40% picture");
  await delay(800);
  await evaluate(`(()=>{const e=${blogEditor};const img=[...e.model.document.getRoot().getChildren()].find(n=>n.name==='imageBlock');e.model.change(w=>w.setSelection(img,'on'));e.execute('resizeImage',{width:'75%'});return true;})()`);
  await until(async()=>(await imageWidth(blogEditor))==="75%","The blog editor did not resize to 75%");
  await delay(800);
  await evaluate("document.querySelector('form:not(.ck)').requestSubmit();true");await until(()=>evaluate("!document.querySelector('form:not(.ck)')"),"Blog save failed").catch(async error=>{await writeFile(path.join(receipt,"image-resize-blog-save.txt"),await evaluate("JSON.stringify([...document.querySelectorAll('form:not(.ck) :invalid')].map(e=>e.outerHTML.slice(0,200)))"));throw error;});
  const saved=(await cms.list("blogs",headers,{search:"UI RESIZE ARTICLE"})).items[0];
  assert.ok(saved.content.includes('<figure class="image image_resized" style="width:75%">'),saved.content);
  await send("Emulation.clearDeviceMetricsOverride");
}

// Owner 2026-12-10 (CMS_SMOKE_ONLY=embed-layout): the product overview editor has an HTML block, picture alignment
// (text wraps around a left/right picture) and layout tables; the blog editor has alignment and layout tables.
// Each is read by the editor, changed with its command, saved through the UI, and laid out on the storefront on a
// computer and a phone. Inside the HTML block safe styles and a YouTube frame survive; a script does not.
async function embedLayoutScenario({cms,headers,send,evaluate,navigate,text,click,receipt}){
  const dump=name=>async error=>{await writeFile(path.join(receipt,name),await text());throw error;};
  const shot=async name=>{await delay(400);const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data);};
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await navigate("/admin/products");
  await until(()=>evaluate("!!document.querySelector(\"input[aria-label='Search products']\")"),"Products list did not load");
  const src=await evaluate(`(async()=>{const c=document.createElement('canvas');c.width=800;c.height=600;const g=c.getContext('2d');g.fillStyle='#1d3557';g.fillRect(0,0,800,600);const blob=await new Promise(r=>c.toBlob(r,'image/png'));const form=new FormData();form.append('files',new File([blob],'align.png',{type:'image/png'}));form.append('folder','products');const res=await fetch('/api/admin/uploads',{method:'POST',body:form});return (await res.json()).images[0].src;})()`);
  assert.match(src,/^\/uploads\//);
  const words="Lorem ipsum dolor sit amet, consectetur adipiscing elit. ".repeat(12);
  const overview=`<p>Embed intro</p><figure class="image image-style-align-left"><img src="${src}" alt="Aligned"></figure><p>${words}</p>`
    +`<table class="layout-table" role="presentation"><tbody><tr><td><p>Left column</p></td><td><p>Right column</p></td></tr></tbody></table>`
    +`<div class="raw-html-embed"><div class="banner" style="display:flex;gap:16px;background-color:#0a1f44;color:#fff;padding:24px;position:fixed" onclick="alert(1)"><p style="font-size:28px">MARQ banner</p></div></div>`;
  const product=await cms.save("products",headers,{name:"UI EMBED LAYOUT",sku:"UI-EL",price:"300.00",status:"published",image:"/images/products/1228429.jpg",overviewHtml:overview});
  const first=(await cms.get("products",headers,product.id)).overviewHtml;
  assert.ok(first.includes('<figure class="image image-style-align-left">'),first);
  assert.ok(first.includes('<table class="layout-table" role="presentation">'),first);
  assert.ok(first.includes('<div class="raw-html-embed"><div style="display:flex;gap:16px;background-color:#0a1f44;color:#fff;padding:24px"><p style="font-size:28px">MARQ banner</p></div></div>'),first);
  const editorJs="document.querySelector('#product-editor-main .ck-editor__editable')?.ckeditorInstance";
  const model=js=>evaluate(`(()=>{const e=${js};if(!e||e.state!=='ready')return null;const kids=[...e.model.document.getRoot().getChildren()];const img=kids.find(n=>n.name==='imageBlock');const table=kids.find(n=>n.name==='table');const raws=kids.filter(n=>n.name==='rawHtml');return {style:img?String(img.getAttribute('imageStyle')??''):null,table:table?String(table.getAttribute('tableType')??''):null,raw:raws.map(n=>String(n.getAttribute('value')))};})()`);
  await navigate("/admin/products");
  await until(()=>evaluate(`(()=>{const input=document.querySelector("input[aria-label='Search products']");if(!input)return false;if(input.value!=="UI-EL"){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"UI-EL");input.dispatchEvent(new Event('input',{bubbles:true}));}return document.body.innerText.includes('UI EMBED LAYOUT')&&document.querySelectorAll('tbody tr').length===1;})()`),"Search did not find the fixture");
  await click("Edit");await until(()=>evaluate("!!document.querySelector('#product-editor-main')"),"Editor did not open");
  await evaluate("[...document.querySelectorAll('#product-editor-main button, [role=tab]')].find(b=>b.textContent.trim()==='Overview').click();true");
  const read=await until(async()=>{const m=await model(editorJs);return m&&m.style!==null?m:null;},"The overview editor did not load").catch(dump("embed-layout-editor.txt"));
  assert.equal(read.style,"alignLeft","picture alignment read by the editor");
  assert.equal(read.table,"layout","layout table read by the editor");
  assert.equal(read.raw.length,1);assert.ok(read.raw[0].includes("MARQ banner"),read.raw[0]);
  // Owner 2026-12-10: with the plugin pack some buttons sit under "Show more items"; open it first.
  await evaluate("[...document.querySelectorAll('#product-editor-main .ck-toolbar__grouped-dropdown > button')].forEach(b=>b.click());true");await delay(300);
  const buttons=await evaluate("[...document.querySelectorAll('#product-editor-main .ck-toolbar__items > *')].map(b=>b.innerText||b.querySelector('.ck-tooltip,.ck-button__label')?.textContent||b.getAttribute('data-cke-tooltip-text')||'').join('|')+'||'+[...document.querySelectorAll('#product-editor-main [data-cke-tooltip-text], .ck-toolbar__grouped-dropdown [data-cke-tooltip-text]')].map(b=>b.getAttribute('data-cke-tooltip-text')).join('|')");
  await evaluate("document.querySelector('#product-editor-main .ck-editor__editable')?.click();true");
  assert.match(buttons,/Insert HTML/,buttons);assert.match(buttons,/Insert table layout/,buttons);
  await evaluate("document.querySelector('#product-editor-main .raw-html-embed')?.scrollIntoView({block:'center'});true");await shot("embed-layout-editor.png");
  // The aligned picture is visible in the editor, at half the column.
  const editorPicture=await until(()=>evaluate("(()=>{const f=document.querySelector('#product-editor-main figure.image-style-align-left');const i=f?.querySelector('img');if(!i||!i.complete)return null;const r=i.getBoundingClientRect(),p=f.parentElement.getBoundingClientRect();return {w:r.width/p.width,h:r.height,natural:i.naturalWidth,figure:f.outerHTML.slice(0,400),css:getComputedStyle(i).width+' '+getComputedStyle(i).height+' '+getComputedStyle(i).display+' '+getComputedStyle(f).display+' '+getComputedStyle(f).width};})()"),"The aligned picture did not load in the editor");
  await writeFile(path.join(receipt,"embed-layout-editor-picture.json"),JSON.stringify(editorPicture,null,1));
  assert.ok(editorPicture.h>100&&Math.abs(editorPicture.w-0.5)<0.05,JSON.stringify(editorPicture));
  // Picture to the right; a new HTML block with a YouTube frame and a script at the end.
  const applied=await evaluate(`(()=>{try{const e=${editorJs};const root=e.model.document.getRoot();const img=[...root.getChildren()].find(n=>n.name==='imageBlock');e.model.change(w=>w.setSelection(img,'on'));e.execute('imageStyle',{value:'alignRight'});e.model.change(w=>{const p=w.createElement('paragraph');w.append(p,root);w.setSelection(p,'in');});e.execute('htmlEmbed','<iframe src="https://www.youtube.com/embed/G9LZgkrKj7U" width="560" height="315" allowfullscreen></iframe><script>window.__pwned=1</script>');return 'ok';}catch(error){return 'error: '+error.message;}})()`);
  assert.equal(applied,"ok",applied);
  await until(async()=>{const m=await model(editorJs);return m.style==="alignRight"&&m.raw.length===2;},"The editor commands did not apply").catch(async error=>{await writeFile(path.join(receipt,"embed-layout-model.json"),JSON.stringify(await model(editorJs)));throw error;});
  await delay(800);
  await click("Save changes");await until(async()=>/Saved · version \d/.test(await text()),"Product save failed").catch(dump("embed-layout-save.txt"));
  const stored=(await cms.get("products",headers,product.id)).overviewHtml;
  assert.ok(stored.includes('<figure class="image image-style-align-right">'),stored);
  assert.ok(stored.includes('<table class="layout-table" role="presentation">'),stored);
  assert.ok(/<div class="raw-html-embed"><iframe src="https:\/\/www\.youtube\.com\/embed\/G9LZgkrKj7U" width="560" height="315" allowfullscreen(="")? loading="lazy"><\/iframe><\/div>/.test(stored),stored);
  assert.ok(!/script|pwned|position|onclick/.test(stored),stored);
  // Storefront, computer: the picture floats right with text beside it, the layout columns sit side by side, the HTML block is styled.
  await navigate(`/p/${product.productCode}`);
  const layout=()=>evaluate("(()=>{const f=document.querySelector('figure.image-style-align-right');const tds=[...document.querySelectorAll('table.layout-table td')];const b=[...document.querySelectorAll('.raw-html-embed > div')].find(d=>d.textContent.includes('MARQ banner'));if(!f||tds.length<2||!b)return null;const fr=f.getBoundingClientRect(),pr=f.parentElement.getBoundingClientRect();const cs=getComputedStyle(b);return {float:getComputedStyle(f).float,fw:fr.width/pr.width,right:pr.right-fr.right,sameRow:Math.abs(tds[0].getBoundingClientRect().top-tds[1].getBoundingClientRect().top)<2,border:getComputedStyle(tds[0]).borderBottomWidth,display:cs.display,bg:cs.backgroundColor,pos:cs.position,frame:!!document.querySelector('.raw-html-embed iframe[src*=\"youtube.com/embed\"]'),pwned:!!window.__pwned};})()");
  const desk=await until(async()=>{const r=await layout();if(r)return r;await evaluate("[...document.querySelectorAll('button,[role=tab],a')].find(b=>b.textContent.trim()==='Overview')?.click();true");return null;},"The product page did not show the blocks").catch(dump("embed-layout-pdp.txt"));
  assert.equal(desk.float,"right");assert.ok(desk.fw<=0.51,`picture width ${desk.fw}`);assert.ok(Math.abs(desk.right)<2,`picture at the right edge (${desk.right})`);
  assert.ok(desk.sameRow,"layout columns side by side");assert.equal(desk.border,"0px");
  assert.equal(desk.display,"flex");assert.equal(desk.bg,"rgb(10, 31, 68)");assert.equal(desk.pos,"static");
  assert.ok(desk.frame,"YouTube frame shown");assert.equal(desk.pwned,false);
  await evaluate("document.querySelector('figure.image-style-align-right').scrollIntoView({block:'start'});window.scrollBy(0,-120);true");await shot("embed-layout-pdp.png");
  await evaluate("document.querySelector('.raw-html-embed').scrollIntoView({block:'center'});true");await shot("embed-layout-pdp-embed.png");
  // Phone: the picture is full width, not floated, and the layout columns stack.
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await navigate(`/p/${product.productCode}`);
  const phone=await until(async()=>{const r=await evaluate("(()=>{const f=document.querySelector('figure.image-style-align-right');const tds=[...document.querySelectorAll('table.layout-table td')];if(!f||tds.length<2||!f.getBoundingClientRect().width)return null;return {float:getComputedStyle(f).float,stacked:tds[1].getBoundingClientRect().top>tds[0].getBoundingClientRect().bottom-1,wide:tds[0].getBoundingClientRect().width>300,overflow:document.documentElement.scrollWidth>window.innerWidth+1};})()");if(r)return r;await evaluate("[...document.querySelectorAll('button,[role=tab],a')].find(b=>b.textContent.trim()==='Overview')?.click();true");return null;},"The phone product page did not show the blocks").catch(dump("embed-layout-phone.txt"));
  assert.equal(phone.float,"none");assert.ok(phone.stacked,"layout columns stacked on a phone");assert.ok(phone.wide);assert.equal(phone.overflow,false,"no sideways scroll on a phone");
  await evaluate("document.querySelector('table.layout-table').scrollIntoView({block:'center'});true");await shot("embed-layout-phone.png");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  // Blog: a picture aligned left with text wrapping, and a layout table, on the article page; the blog editor reads both.
  const article=await cms.save("blogs",headers,{title:"UI EMBED LAYOUT ARTICLE",excerpt:"Layout excerpt",coverImage:"/images/blog/train-for-triathlon.jpg",content:`<figure class="image image-style-align-left"><img src="${src}" alt="Left"></figure><p>${words}</p><table class="layout-table" role="presentation"><tbody><tr><td><p>Col A</p></td><td><p>Col B</p></td></tr></tbody></table>`,status:"published",category:"Fixture"});
  assert.ok(article.content.includes('<figure class="image image-style-align-left">')&&article.content.includes('<table class="layout-table" role="presentation">'),article.content);
  await navigate("/blog/"+encodeURIComponent(article.slug));
  const blog=await until(()=>evaluate("(()=>{const f=document.querySelector('figure.image-style-align-left');const tds=[...document.querySelectorAll('table.layout-table td')];if(!f||tds.length<2)return null;return {float:getComputedStyle(f).float,sameRow:Math.abs(tds[0].getBoundingClientRect().top-tds[1].getBoundingClientRect().top)<2,border:getComputedStyle(tds[0]).borderTopWidth};})()"),"The article did not show the blocks").catch(dump("embed-layout-blog.txt"));
  assert.equal(blog.float,"left");assert.ok(blog.sameRow);assert.equal(blog.border,"0px");
  await evaluate("document.querySelector('figure.image-style-align-left').scrollIntoView({block:'start'});window.scrollBy(0,-120);true");await shot("embed-layout-blog.png");
  await navigate("/admin/blogs");
  await until(()=>evaluate("(()=>{const row=[...document.querySelectorAll('tr')].find(r=>r.innerText.includes('UI EMBED LAYOUT ARTICLE'));const b=row?.querySelector('button[aria-label=\"Edit Article\"]');if(!b)return false;b.click();return true;})()"),"The article row has no Edit Article button").catch(dump("embed-layout-blogs.txt"));
  const blogModel=await until(async()=>{const m=await model("document.querySelector('.ck-editor__editable')?.ckeditorInstance");return m&&m.style!==null?m:null;},"The blog editor did not load");
  assert.equal(blogModel.style,"alignLeft");assert.equal(blogModel.table,"layout");
  await send("Emulation.clearDeviceMetricsOverride");
}

// Owner 2026-12-10 (CMS_SMOKE_ONLY=plugin-pack): the product overview editor gains Find and replace, Show blocks, Full
// screen, Style, Alignment, Indent, underline/strikethrough/sub/sup/code, code blocks, table and cell properties, column
// widths, table caption, text-part language, "@" product links and Markdown paste, with a minimap on wide screens. Each
// is applied in the real editor, saved through the UI, read back by the editor and laid out on the storefront.
async function pluginPackScenario({cms,headers,send,evaluate,navigate,text,click,receipt}){
  const dump=name=>async error=>{await writeFile(path.join(receipt,name),await text());throw error;};
  const shot=async name=>{await delay(400);const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data);};
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const target=await cms.save("products",headers,{name:"UI PLUGIN TARGET",sku:"UI-PT",price:"300.00",status:"published",image:"/images/products/1228429.jpg"});
  assert.ok(target.productCode,"target product has a public code");
  const overview="<p>Centre me</p><p>Format these words</p><h2>Accent title</h2><p>Note text</p><p>REPLACEME once</p><p>Link: </p><p>Markdown: </p><p>Code line</p>";
  const product=await cms.save("products",headers,{name:"UI PLUGIN PACK",sku:"UI-PP",price:"300.00",status:"published",image:"/images/products/1228429.jpg",overviewHtml:overview});
  const editorJs="document.querySelector('#product-editor-main .ck-editor__editable')?.ckeditorInstance";
  await navigate("/admin/products");
  await until(()=>evaluate(`(()=>{const input=document.querySelector("input[aria-label='Search products']");if(!input)return false;if(input.value!=="UI-PP"){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"UI-PP");input.dispatchEvent(new Event('input',{bubbles:true}));}return document.body.innerText.includes('UI PLUGIN PACK')&&document.querySelectorAll('tbody tr').length===1;})()`),"Search did not find the fixture");
  await click("Edit");await until(()=>evaluate("!!document.querySelector('#product-editor-main')"),"Editor did not open");
  await evaluate("[...document.querySelectorAll('#product-editor-main button, [role=tab]')].find(b=>b.textContent.trim()==='Overview').click();true");
  await until(()=>evaluate(`(()=>{const e=${editorJs};return !!e&&e.state==='ready';})()`),"The overview editor did not load").catch(dump("plugin-pack-editor.txt"));
  // Buttons that do not fit sit under "Show more items"; open it so every button is in the page.
  await evaluate("[...document.querySelectorAll('#product-editor-main .ck-toolbar__grouped-dropdown > button')].forEach(b=>b.click());true");await delay(300);
  const tips=await evaluate("[...document.querySelectorAll('#product-editor-main [data-cke-tooltip-text], .ck-toolbar__grouped-dropdown [data-cke-tooltip-text]')].map(b=>b.getAttribute('data-cke-tooltip-text')).join('|')");
  await shot("plugin-pack-toolbar.png");
  await evaluate("document.querySelector('#product-editor-main .ck-editor__editable')?.click();true");
  for(const tip of [/Find and replace/,/Show blocks/,/[Ff]ull ?screen/,/Text alignment/,/Underline/,/Increase indent/,/Insert code block/])assert.match(tips,tip,tips);
  const styleDropdown=await evaluate("!!document.querySelector('.ck-style-dropdown')");assert.ok(styleDropdown,"Style dropdown in the toolbar");
  // The minimap shows a small copy of the page (its frame has height) and the box marking the visible part.
  const minimap=await until(()=>evaluate("(()=>{const m=document.querySelector('#product-editor-main .ck-minimap');const f=m?.querySelector('iframe.ck-minimap__iframe');const t=m?.querySelector('.ck-minimap__position-tracker');if(!f||!t)return null;const fh=f.getBoundingClientRect().height,th=t.getBoundingClientRect().height;const box=m.getBoundingClientRect();return fh>40&&th>10&&box.height>200?{fh,th,box:box.height,inside:!!f.contentDocument?.body?.textContent.includes('Centre me')}:null;})()"),"The minimap did not draw the page");
  assert.ok(minimap.inside,JSON.stringify(minimap));
  const mapBox=await evaluate("JSON.stringify(document.querySelector('#product-editor-main .ck-minimap').getBoundingClientRect())");
  await writeFile(path.join(receipt,"plugin-pack-minimap.json"),mapBox);await shot("plugin-pack-minimap.png");
  // Commands, the way the toolbar runs them.
  const applied=await evaluate(`(()=>{try{const e=${editorJs};const root=e.model.document.getRoot();const kid=i=>root.getChild(i);
    const sel=(i,a,z)=>e.model.change(w=>w.setSelection(a===undefined?w.createRangeIn(kid(i)):w.createRange(w.createPositionAt(kid(i),a),w.createPositionAt(kid(i),z))));
    sel(0);e.execute('alignment',{value:'center'});e.execute('indentBlock');
    sel(1,0,6);e.execute('underline');sel(1,7,12);e.execute('strikethrough');sel(1,13,18);e.execute('code');sel(1,6,7);e.execute('superscript');
    sel(2);e.execute('style',{styleName:'Accent heading'});
    sel(3);e.execute('style',{styleName:'Note box'});sel(3,0,4);e.execute('textPartLanguage',{languageCode:'kk'});
    e.execute('replaceAll','Replaced','REPLACEME');
    sel(7);e.execute('codeBlock',{language:'javascript'});
    e.model.change(w=>w.setSelection(w.createPositionAt(root,'end')));
    e.execute('insertTable',{rows:2,columns:2});
    for(const [c,v] of [['tableBorderStyle','solid'],['tableBorderColor','#999999'],['tableBorderWidth','2px'],['tableBackgroundColor','#fafafa'],['tableAlignment','blockLeft'],['tableCellBackgroundColor','#c8f0c8'],['tableCellPadding','10px'],['tableCellHorizontalAlignment','center']])e.execute(c,{value:v});
    e.execute('toggleTableCaption');const cap=[...e.model.createRangeIn(root).getItems()].find(n=>n.is&&n.is('element','caption'));e.model.change(w=>w.insertText('Table caption',cap,0));
    const table=[...e.model.createRangeIn(root).getItems()].find(n=>n.is&&n.is('element','table'));
    e.execute('resizeColumnWidths',{columnWidths:['30%','70%'],table});
    return 'ok';}catch(error){return 'error: '+error.message;}})()`);
  assert.equal(applied,"ok",applied);
  // "@" product link through the real mention list (fetches /api/admin/products).
  await evaluate(`(()=>{const e=${editorJs};const root=e.model.document.getRoot();e.editing.view.focus();e.model.change(w=>w.setSelection(w.createPositionAt(root.getChild(5),'end')));return true;})()`);
  await delay(300);await evaluate(`(()=>{const e=${editorJs};e.model.change(w=>w.setSelection(w.createPositionAt(e.model.document.getRoot().getChild(5),'end')));return true;})()`);
  // Click right after "Link:" and type like a person, so the mention list opens.
  const at=await evaluate("(()=>{const p=[...document.querySelectorAll('#product-editor-main .ck-editor__editable p')].find(x=>x.textContent.trim()==='Link:');p.scrollIntoView({block:'center'});const r=document.createRange();r.selectNodeContents(p);const b=r.getBoundingClientRect();return {x:Math.round(b.right+2),y:Math.round(b.top+b.height/2)};})()");
  for(const type of ["mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,x:at.x,y:at.y,button:"left",clickCount:1});
  await delay(300);
  for(const ch of " @TARGET")await send("Input.insertText",{text:ch});
  await until(()=>evaluate("[...document.querySelectorAll('.ck-mentions .ck-button')].some(b=>b.textContent.includes('UI PLUGIN TARGET'))"),"The mention list did not offer the product").catch(async error=>{await writeFile(path.join(receipt,"plugin-pack-mention.json"),await evaluate(`(async()=>JSON.stringify({data:${editorJs}.getData(),sel:JSON.stringify(${editorJs}.model.document.selection.getFirstPosition().path),list:[...document.querySelectorAll('.ck-mentions')].map(m=>m.outerHTML.slice(0,300)),api:await (await fetch('/api/admin/products')).text().then(t=>t.slice(0,300))}))()`));throw error;});
  await shot("plugin-pack-mention.png");
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
  // Markdown paste: plain text with Markdown becomes formatting.
  const pasted=await evaluate(`(()=>{const e=${editorJs};const root=e.model.document.getRoot();e.model.change(w=>w.setSelection(w.createPositionAt(root.getChild(6),'end')));const dt=new DataTransfer();dt.setData('text/plain','**bold md** and *italic md*');const target=document.querySelector('#product-editor-main .ck-editor__editable');target.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return true;})()`);
  assert.ok(pasted);
  const data=await until(()=>evaluate(`(()=>{const d=${editorJs}.getData();return d.includes('/p/${target.productCode}')&&d.includes('<strong>bold md</strong>')?d:null;})()`),"Mention link or Markdown paste missing").catch(async error=>{await writeFile(path.join(receipt,"plugin-pack-data.html"),await evaluate(`${editorJs}.getData()`));throw error;});
  await writeFile(path.join(receipt,"plugin-pack-editor-data.html"),data);
  // Show blocks and full screen toggle on and off.
  const showBlocks=await evaluate(`(()=>{const e=${editorJs};e.execute('showBlocks');const on=document.querySelector('#product-editor-main .ck-editor__editable').classList.contains('ck-show-blocks');return on;})()`);
  assert.ok(showBlocks,"Show blocks outlines the blocks");await shot("plugin-pack-editor.png");
  await evaluate(`${editorJs}.execute('showBlocks');true`);
  const full=await evaluate(`(()=>{const e=${editorJs};window.__ppEditor=e;e.execute('toggleFullscreen');return document.body.classList.contains('ck-fullscreen')||!!document.querySelector('.ck-fullscreen__main-wrapper');})()`);
  assert.ok(full,"Full screen opens");await shot("plugin-pack-fullscreen.png");
  await evaluate("window.__ppEditor.execute('toggleFullscreen');true");
  await until(()=>evaluate("!!document.querySelector('#product-editor-main .ck-editor__editable')&&!document.querySelector('.ck-fullscreen__main-wrapper .ck-editor__editable')"),"Full screen did not close").catch(async error=>{await writeFile(path.join(receipt,"plugin-pack-fullscreen.json"),await evaluate("JSON.stringify({html:document.documentElement.className,body:document.body.className,wrappers:[...document.querySelectorAll('[class*=fullscreen]')].map(e=>e.className),main:!!document.querySelector('#product-editor-main .ck-editor__editable')})"));throw error;});
  await delay(800);
  await click("Save changes");await until(async()=>/Saved · version \d/.test(await text()),"Product save failed").catch(dump("plugin-pack-save.txt"));
  const stored=(await cms.get("products",headers,product.id)).overviewHtml;
  await writeFile(path.join(receipt,"plugin-pack-stored.html"),stored);
  for(const piece of ['<p class="ov-text-center ov-indent-1">Centre me</p>','<u>Format</u>','<s>these</s>','<code>words</code>','<sup> </sup>','class="ov-style-accent"','<p class="ov-style-note"><span lang="kk" dir="ltr">Note</span> text</p>','Replaced once',
    `<a href="/p/${target.productCode}" rel="noopener noreferrer" target="_blank">UI PLUGIN TARGET</a>`,'<strong>bold md</strong>','<i>italic md</i>','<pre><code class="language-javascript">Code line</code></pre>',
    'table-style-block-align-left','<table class="ck-table-resized" style="background-color:#fafafa;border:2px solid #999999">','<col style="width:30%" />','<td style="background-color:#c8f0c8;padding:10px;text-align:center">','<figcaption>Table caption</figcaption>'])
    assert.ok(stored.includes(piece),`missing ${piece}\n${stored}`);
  // Storefront, computer.
  await navigate(`/p/${product.productCode}`);
  const look=()=>evaluate(`(()=>{const q=s=>document.querySelector(s);const capAbove=(()=>{const c=q('figure.table figcaption'),t=q('figure.table table');return c&&t?c.getBoundingClientRect().bottom<=t.getBoundingClientRect().top+1:false;})();const c=q('p.ov-text-center');const pre=q('pre code.language-javascript');const td=q('table.ck-table-resized td');const col=q('table.ck-table-resized col');const a=q('a[href="/p/${target.productCode}"]');if(!c||!pre||!td||!a)return null;const cs=getComputedStyle;return {align:cs(c).textAlign,indent:cs(c).marginLeft,u:cs(q('u')).textDecorationLine,s:cs(q('s')).textDecorationLine,note:cs(q('p.ov-style-note')).backgroundColor,accent:cs(q('h2.ov-style-accent')).color,pre:cs(q('pre')).backgroundColor,tdBg:cs(td).backgroundColor,tdAlign:cs(td).textAlign,tableBorder:cs(q('table.ck-table-resized')).borderTopWidth,colW:Math.round(td.getBoundingClientRect().width/q('table.ck-table-resized').getBoundingClientRect().width*100),caption:capAbove,lang:q('span[lang=kk]')?.textContent};})()`);
  const desk=await until(async()=>{const r=await look();if(r)return r;await evaluate("[...document.querySelectorAll('button,[role=tab],a')].find(b=>b.textContent.trim()==='Overview')?.click();true");return null;},"The product page did not show the new formatting").catch(dump("plugin-pack-pdp.txt"));
  await writeFile(path.join(receipt,"plugin-pack-pdp.json"),JSON.stringify(desk,null,1));
  assert.equal(desk.align,"center");assert.equal(desk.indent,"40px");assert.equal(desk.u,"underline");assert.equal(desk.s,"line-through");
  assert.equal(desk.note,"rgb(241, 250, 254)");assert.equal(desk.accent,"rgb(0, 124, 195)");assert.equal(desk.pre,"rgb(245, 245, 245)");
  assert.equal(desk.tdBg,"rgb(200, 240, 200)");assert.equal(desk.tdAlign,"center");assert.equal(desk.tableBorder,"2px");assert.ok(Math.abs(desk.colW-30)<=2,`first column ${desk.colW}%`);
  assert.ok(desk.caption);assert.equal(desk.lang,"Note");
  await evaluate("document.querySelector('p.ov-text-center').scrollIntoView({block:'start'});window.scrollBy(0,-120);true");await shot("plugin-pack-pdp.png");
  await evaluate("document.querySelector('figure.table').scrollIntoView({block:'center'});true");await shot("plugin-pack-pdp-table.png");
  // Phone: nothing scrolls sideways.
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await navigate(`/p/${product.productCode}`);
  const phone=await until(async()=>{const r=await evaluate("(()=>{const t=document.querySelector('figure.table');if(!t||!t.getBoundingClientRect().width)return null;return {overflow:document.documentElement.scrollWidth>window.innerWidth+1};})()");if(r)return r;await evaluate("[...document.querySelectorAll('button,[role=tab],a')].find(b=>b.textContent.trim()==='Overview')?.click();true");return null;},"The phone product page did not show the overview").catch(dump("plugin-pack-phone.txt"));
  assert.equal(phone.overflow,false,"no sideways scroll on a phone");
  await evaluate("document.querySelector('figure.table').scrollIntoView({block:'center'});true");await shot("plugin-pack-phone.png");
  // Reopen: the editor reads it all back.
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await navigate("/admin/products");
  await until(()=>evaluate(`(()=>{const input=document.querySelector("input[aria-label='Search products']");if(!input)return false;if(input.value!=="UI-PP"){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"UI-PP");input.dispatchEvent(new Event('input',{bubbles:true}));}return document.body.innerText.includes('UI PLUGIN PACK')&&document.querySelectorAll('tbody tr').length===1;})()`),"Search did not find the fixture again");
  await click("Edit");await until(()=>evaluate("!!document.querySelector('#product-editor-main')"),"Editor did not reopen");
  await evaluate("[...document.querySelectorAll('#product-editor-main button, [role=tab]')].find(b=>b.textContent.trim()==='Overview').click();true");
  const reread=await until(()=>evaluate(`(()=>{const e=${editorJs};if(!e||e.state!=='ready')return null;const first=e.model.document.getRoot().getChild(0);return {align:first.getAttribute('alignment'),indent:first.getAttribute('blockIndent'),same:e.getData().includes('ck-table-resized')&&e.getData().includes('ov-style-note')};})()`),"The editor did not reopen the overview");
  assert.equal(reread.align,"center");assert.equal(reread.indent,"ov-indent-1");assert.ok(reread.same,JSON.stringify(reread));
  await send("Emulation.clearDeviceMetricsOverride");
}

// Owner 2026-11-23 (CMS_SMOKE_ONLY=variant-delete): Products ▸ edit ▸ Variants. The bin next to a variant removes it;
// saving deletes the SKU, and the colour that only that variant used leaves the product's options.
async function variantDeleteScenario({cms,headers,send,evaluate,navigate,text,click,receipt}){
  const COLOR={id:"opt-color",key:"color",name:"Color",display:"buttons",values:[{id:"v-black",key:"black",label:"Black"},{id:"v-gray",key:"gray",label:"Gray"}]};
  const v=(mm,color,isDefault)=>({id:`var-${mm}-${color}`,sku:`UI-VD-${mm}-${color}`,title:`${mm} mm ${color}`,selections:{"opt-size":`v-${mm}`,"opt-color":`v-${color}`},price:"300.00",stock:2,status:"active",isDefault,imageIds:[]});
  const product=await cms.save("products",headers,variantProduct("UI-VD","UI VARIANT DELETE",{options:[SIZE_OPTION(47,51),COLOR],variants:[v(47,"black",true),v(51,"black",false),v(47,"gray",false)]}));
  const before=await cms.get("products",headers,product.id);
  assert.equal(before.variants.length,3);
  await navigate("/admin/products");
  await until(async()=>(await evaluate("location.pathname"))==="/admin/products"&&await evaluate("!!document.querySelector(\"input[aria-label='Search products']\")"),"Products list did not load");
  await until(()=>evaluate(`(()=>{const input=document.querySelector("input[aria-label='Search products']");if(input.value!=="UI-VD"){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"UI-VD");input.dispatchEvent(new Event('input',{bubbles:true}));}return document.body.innerText.includes('UI VARIANT DELETE')&&document.querySelectorAll('tbody tr').length<=4;})()`),"Search did not find the fixture");
  await click("Edit");await until(()=>evaluate("!!document.querySelector('#product-editor-main')"),"Editor did not open");
  await evaluate("[...document.querySelectorAll('#product-editor-main button, [role=tab]')].find(b=>/^Variants/.test(b.textContent.trim())).click();true");
  await until(()=>evaluate("document.querySelectorAll('ul[aria-label=Variants] > li').length===3"),"Variants list did not render");
  assert.equal(await evaluate("document.querySelectorAll('ul[aria-label=Variants] button[aria-label^=\"Delete \"]').length"),3,"every variant row has a bin");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await evaluate("document.querySelector('ul[aria-label=Variants]').scrollIntoView({block:'center'});true");await delay(400);
  {const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("variant-delete-rows.png",image.data);}
  await send("Emulation.clearDeviceMetricsOverride");
  await evaluate("window.confirm=()=>true;window.alert=()=>{};true");
  await evaluate("document.querySelector('ul[aria-label=Variants] button[aria-label=\"Delete 47 mm / Gray\"]').click();true");
  await until(()=>evaluate("document.querySelectorAll('ul[aria-label=Variants] > li').length===2"),"The bin did not remove the row");
  const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("variant-delete-editor.png",image.data);
  await click("Save changes");await until(async()=>/Saved · version \d/.test(await text()),"Product save failed").catch(async error=>{await writeFile(path.join(receipt,"variant-delete-save.txt"),await text());throw error;});
  const after=await cms.get("products",headers,product.id);
  assert.deepEqual(after.variants.map(x=>x.sku).sort(),["UI-VD-47-black","UI-VD-51-black"],"the Gray SKU is deleted");
  assert.deepEqual(after.options.find(o=>o.name==="Color").values.map(x=>x.label),["Black"],"Gray left the colour choices");
  assert.ok(after.variants.some(x=>x.isDefault&&x.sku==="UI-VD-47-black"),"the default is unchanged");
}

// Smart search M2 (owner 2026-12-04; CMS_SMOKE_ONLY=search-words): Products ▸ edit ▸ Search words. Stored words show per
// language; words typed into RU are saved (cleaned into a list) and shown again after reopening. Generate is only checked
// to be present: the smoke never calls the AI service.
async function searchWordsScenario({cms,headers,pool,send,evaluate,navigate,text,click,receipt}){
  const product=await cms.save("products",headers,variantProduct("UI-SW","UI SEARCH WORDS",{searchWords:{en:["fenix"]}}));
  const openEditor=async()=>{
    await navigate("/admin/products");
    await until(async()=>(await evaluate("location.pathname"))==="/admin/products"&&await evaluate("!!document.querySelector(\"input[aria-label='Search products']\")"),"Products list did not load");
    await until(()=>evaluate(`(()=>{const input=document.querySelector("input[aria-label='Search products']");if(input.value!=="UI-SW"){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"UI-SW");input.dispatchEvent(new Event('input',{bubbles:true}));}return document.body.innerText.includes('UI SEARCH WORDS')&&document.querySelectorAll('tbody tr').length<=4;})()`),"Search did not find the fixture");
    await click("Edit");await until(()=>evaluate("!!document.querySelector('#product-editor-main')"),"Editor did not open");
    await evaluate("[...document.querySelectorAll('#product-editor-main button, [role=tab]')].find(b=>/^Search words/.test(b.textContent.trim())).click();true");
    await until(()=>evaluate("!!document.querySelector('#search-words-ru')"),"Search words tab did not render");
  };
  await openEditor();
  assert.equal(await evaluate("document.querySelector('#search-words-en').value"),"fenix","stored EN words are shown");
  assert.ok(await evaluate("!!document.querySelector('[data-testid=search-words-generate]')"),"Generate button is present");
  await evaluate(`(()=>{const area=document.querySelector('#search-words-ru');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(area," феникс ,часы для бега\\nФеникс");area.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  await until(async()=>/2\/30/.test(await text()),"The RU word count did not update");
  {const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("search-words-editor.png",image.data);}
  await click("Save changes");await until(async()=>/Saved · version \d/.test(await text()),"Product save failed").catch(async error=>{await writeFile(path.join(receipt,"search-words-save.txt"),await text());throw error;});
  assert.deepEqual((await pool.query("SELECT search_words FROM products WHERE public_key=$1",[product.id])).rows[0].search_words,{en:["fenix"],ru:["феникс","часы для бега"]},"RU words saved as a cleaned list");
  await openEditor();
  assert.equal(await evaluate("document.querySelector('#search-words-ru').value"),"феникс, часы для бега","saved RU words shown after reopening");
}

// Owner 2026-11-27 (CMS_SMOKE_ONLY=variant-photos, plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md
// T1.3): Products ▸ edit ▸ Variants ▸ a variant's photo panel ▸ "Upload from PC". The photo joins the product gallery
// and that variant's photos; after a save and reopen, the Photos tab "Groups" view shows it under the variant.
async function variantPhotosScenario({cms,headers,send,evaluate,navigate,text,click,receipt}){
  const q=JSON.stringify;
  const FRONT="/images/products/1228429.jpg",SPARE="/images/products/1196650.jpg";
  const product=await cms.save("products",headers,variantProduct("UI-VP","UI VARIANT PHOTOS",{
    images:[{id:"img-front",src:FRONT,alt:"Front"},{id:"img-spare",src:SPARE,alt:"Spare"}],defaultImageId:"img-front",
    options:[SIZE_OPTION(47,51)],variants:[sizeVariant("UI-VP",47,true,{imageIds:["img-front"]}),sizeVariant("UI-VP",51,false)]}));
  const stored=async()=>{const p=await cms.get("products",headers,product.id);const v51=p.variants.find(v=>v.sku==="UI-VP-51");return {p,v51};};
  const start=await stored();
  assert.equal(start.p.images.length,2,"fixture has two gallery photos");
  const startCount=start.v51.imageIds.length;
  const dump=name=>async error=>{await writeFile(path.join(receipt,name),await text());throw error;};
  const openEditor=async()=>{
    await navigate("/admin/products");
    await until(async()=>(await evaluate("location.pathname"))==="/admin/products"&&await evaluate("!!document.querySelector(\"input[aria-label='Search products']\")"),"Products list did not load");
    await until(()=>evaluate(`(()=>{const input=document.querySelector("input[aria-label='Search products']");if(input.value!=="UI-VP"){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"UI-VP");input.dispatchEvent(new Event('input',{bubbles:true}));}return document.body.innerText.includes('UI VARIANT PHOTOS')&&document.querySelectorAll('tbody tr').length<=4;})()`),"Search did not find the fixture");
    await click("Edit");await until(()=>evaluate("!!document.querySelector('#product-editor-main')"),"Editor did not open");
  };
  const openTab=async label=>{await evaluate(`[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent.trim().startsWith(${q(label)})).click();true`);};
  const photoButton=mm=>`document.querySelector('ul[aria-label=Variants] button[aria-label^="Photos of ${mm} mm:"]')`;
  const photoCount=mm=>evaluate(`${photoButton(mm)}?.getAttribute('aria-label')??''`);

  const group=label=>`[...document.querySelectorAll('[data-photo-group]')].find(s=>s.querySelector('h4')?.textContent.trim()===${q(label)})`;
  const srcsIn=label=>evaluate(`(()=>{const s=${group(label)};return s?[...s.querySelectorAll('img')].map(img=>img.getAttribute('src')):null})()`);
  const toggleGroups=()=>evaluate("document.querySelector('#product-editor-main button[data-photo-groups-toggle]').click();true");

  await openEditor();
  // Before the upload, 51 mm has no photos of its own: Groups says it uses the whole gallery.
  await openTab("Photos");
  await until(()=>evaluate("!!document.querySelector('#product-editor-main button[data-photo-groups-toggle]')"),"Photos tab has no Groups toggle");
  await toggleGroups();
  await until(()=>evaluate(`${group("51 mm")}?.textContent.includes("Uses the whole gallery")??false`),"51 mm without photos does not say it uses the whole gallery").catch(dump("variant-photos-groups-before.txt"));
  await toggleGroups();
  await openTab("Variants");
  await until(()=>evaluate("document.querySelectorAll('ul[aria-label=Variants] > li').length===2"),"Variants list did not render");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await evaluate(`${photoButton(51)}.click();true`);
  await until(()=>evaluate("!!document.querySelector('input[type=file][aria-label=\"Upload photos for 51 mm\"]')"),"upload input missing in the 51 mm photo panel").catch(dump("variant-photos-panel.txt"));
  {
    const {root}=await send("DOM.getDocument",{depth:-1});
    const {nodeId}=await send("DOM.querySelector",{nodeId:root.nodeId,selector:"input[type=file][aria-label=\"Upload photos for 51 mm\"]"});
    assert.ok(nodeId,"upload input missing");
    await send("DOM.setFileInputFiles",{nodeId,files:[path.resolve("public/seo/favicon-32x32.png")]});
  }
  await until(async()=>(await photoCount(51))===`Photos of 51 mm: ${startCount+1}`,"The upload did not assign the photo to 51 mm").catch(dump("variant-photos-upload.txt"));
  assert.equal(await photoCount(47),"Photos of 47 mm: 1","the other variant is unchanged");
  await evaluate("document.querySelector('input[type=file][aria-label=\"Upload photos for 51 mm\"]').parentElement.scrollIntoView({block:'center'});true");
  await until(()=>evaluate(`[...${photoButton(51)}.closest('li').querySelectorAll('img')].every(img=>img.complete&&img.naturalWidth>0)`),"51 mm thumbnails did not load");
  {const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("variant-photos-panel.png",image.data);}
  await send("Emulation.clearDeviceMetricsOverride");
  await click("Save changes");await until(async()=>/Saved · version \d/.test(await text()),"Product save failed").catch(dump("variant-photos-save.txt"));

  const after=await stored();
  const uploaded=after.p.images.find(i=>i.src.startsWith("/uploads/products/"));
  assert.ok(uploaded,"the uploaded photo is in the product gallery");
  assert.equal(after.p.images.length,3,"one photo added to the gallery");
  assert.equal(uploaded.alt,"favicon 32x32","alt comes from the file name");
  assert.equal(after.v51.imageIds.length,startCount+1,"51 mm has one more photo");
  assert.ok(after.v51.imageIds.includes(uploaded.id),"51 mm uses the uploaded photo");
  assert.ok(!after.p.variants.find(v=>v.sku==="UI-VP-47").imageIds.includes(uploaded.id),"47 mm does not");

  // Reopen (a fresh load from the server).
  await evaluate("window.confirm=()=>true;true");
  await openEditor();
  await openTab("Variants");
  await until(async()=>(await photoCount(51))===`Photos of 51 mm: ${startCount+1}`,"51 mm photo count not kept after reopening");
  await openTab("Photos");
  await until(()=>evaluate(`[...document.querySelectorAll('#product-editor-main img')].some(img=>img.getAttribute('src')===${q(uploaded.src)})`),"The uploaded photo is not in the Photos grid");
  await toggleGroups();
  await until(async()=>Array.isArray(await srcsIn("51 mm")),"Groups view has no 51 mm block").catch(dump("variant-photos-groups.txt"));
  assert.deepEqual(await srcsIn("51 mm"),[...after.v51.imageIds.map(id=>after.p.images.find(i=>i.id===id).src)],"51 mm block lists its photos in order");
  assert.ok((await srcsIn("51 mm")).includes(uploaded.src),"the upload is under 51 mm");
  assert.deepEqual(await srcsIn("47 mm"),[FRONT],"47 mm block lists its photo");
  const shared=await srcsIn("Shared / no variant");
  assert.ok(Array.isArray(shared),"Shared block present");
  assert.deepEqual(shared,[SPARE],"Shared lists only the unassigned photo, not the upload");
  await evaluate("document.querySelector('[data-photo-group]').scrollIntoView({block:'start'});true");await delay(300);
  {const image=await send("Page.captureScreenshot",{format:"png"});await saveShot("variant-photos-groups.png",image.data);}
  await toggleGroups();
  await until(()=>evaluate("!document.querySelector('[data-photo-group]')&&!!document.querySelector('#product-editor-main input[aria-label^=\"Alt text for photo\"]')"),"Groups toggle off did not restore the grid");
  // Remove only the file this block uploaded.
  fs.rmSync(path.join("storage","uploads",...uploaded.src.split("/").slice(2)),{force:true});
}

// Owner 2026-11-27 (CMS_SMOKE_ONLY=discounts-admin, plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md
// T7.6, admin half): Admin ▸ Discounts. An automatic discount SPRING5 (5%) on a whole product picked in the target
// picker; a promo code CODE20 (fixed 20 000 ₸, not combinable) on one SKU of a 2-SKU product, only for a customer found
// by search; both reload with the right targets. Report renders; Clients ▸ Groups makes a manual group VIP with that
// customer. Screenshots at 1440 go to the receipt folder.
async function discountsAdminScenario({cms,pool,origin,send,evaluate,navigate,text,headers,staffCookieValue,receipt}){
  const q=JSON.stringify;
  const shot=async name=>{const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data);};
  const dump=name=>async error=>{await writeFile(path.join(receipt,name),await text());throw error;};
  const setValue=(selector,value)=>evaluate(`(()=>{const el=document.querySelector(${q(selector)});if(!el)throw Error('Missing '+${q(selector)});const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${q(value)});el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));return true;})()`);
  const press=selector=>evaluate(`(()=>{const el=document.querySelector(${q(selector)});if(!el||el.disabled)throw Error('Missing '+${q(selector)});el.click();return true;})()`);
  const pressText=(selector,label)=>evaluate(`(()=>{const el=[...document.querySelectorAll(${q(selector)})].find(b=>b.textContent.trim()===${q(label)});if(!el||el.disabled)throw Error('Missing '+${q(label)});el.click();return true;})()`);
  const retry=(action,message)=>until(async()=>{try{await action();return true;}catch{return false;}},message);
  const checked=selector=>evaluate(`document.querySelector(${q(selector)})?.checked===true`);
  // Tabs are server-rendered, so a click before hydration is lost: click until the tab reports itself selected.
  const tab=label=>until(async()=>{try{await pressText("[role=tab]",label);}catch{return false;}return evaluate(`[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent.trim()===${q(label)})?.getAttribute('aria-selected')==='true'`);},`Tab ${label} did not open`);

  // Fixtures: a one-SKU product, a two-SKU product and a customer (no staff role, so search finds them).
  await cms.save("products",headers,variantProduct("UI-SPRING","UI SPRING WATCH",{}));
  await cms.save("products",headers,variantProduct("UI-CODE","UI CODE WATCH",{options:[SIZE_OPTION(42,46)],variants:[sizeVariant("UI-CODE",42,true),sizeVariant("UI-CODE",46,false)]}));
  const variantOf=async sku=>(await pool.query("SELECT id::text,product_id::text FROM product_variants WHERE sku=$1",[sku])).rows[0];
  const spring=await variantOf("UI-SPRING"),a42=await variantOf("UI-CODE-42"),b46=await variantOf("UI-CODE-46");
  assert.ok(spring&&a42&&b46,"discount fixtures saved");
  const springProduct=spring.product_id,codeProduct=a42.product_id,codeA=a42.id,codeB=b46.id,customer=randomUUID();
  await pool.query("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'UI Promo Customer','ui-promo@example.invalid','+77000000099',true)",[customer]);

  await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
  await send("Network.setCookie",{name:"grmn-auth.session_token",value:staffCookieValue,url:origin,httpOnly:true,sameSite:"Lax"});
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  try{
    await navigate("/admin/discounts");
    await until(()=>evaluate("document.querySelectorAll('[role=tab]').length>=3"),"The Discounts tabs did not render").catch(dump("discounts-admin-tabs.txt"));

    // 1. Automatic discount: Spring / SPRING5 / 5% on the whole UI SPRING WATCH.
    await tab("Automatic discounts");
    await retry(()=>pressText("button","New automatic discount"),"New automatic discount missing");
    await until(()=>evaluate("!!document.querySelector('#campaign-name')"),"The campaign form did not open");
    await setValue("#campaign-name","Spring");await setValue("#campaign-code","SPRING5");
    await setValue("#campaign-type","percentage");await setValue("#campaign-value","5");
    // Categories: the three trees; a ticked parent shows its subcategories as included (checked and disabled).
    const parentCategory=(await pool.query("SELECT p.id::text AS id,(SELECT c.id::text FROM categories c WHERE c.parent_id=p.id AND NOT c.archived ORDER BY c.position LIMIT 1) AS child FROM categories p WHERE p.kind='catalog' AND p.parent_id IS NULL AND NOT p.archived AND EXISTS(SELECT 1 FROM categories c WHERE c.parent_id=p.id AND NOT c.archived) ORDER BY p.position LIMIT 1")).rows[0];
    assert.ok(parentCategory?.child,"the loaded taxonomy has a catalogue category with subcategories");
    await press("#campaign-form [data-target-picker] input[type=radio][value=categories]");
    await until(()=>evaluate(`['Catalogue','Accessories & sensors','Series & groups'].every(t=>[...document.querySelectorAll('#campaign-form [data-target-picker] button[aria-expanded]')].some(b=>b.textContent.includes(t)))`),"The three category trees did not render").catch(dump("discounts-admin-categories.txt"));
    await until(()=>evaluate(`!!document.querySelector('#campaign-form input[data-category-id="${parentCategory.id}"]')`),"The catalogue tree did not list the parent category");
    await press(`#campaign-form input[data-category-id="${parentCategory.id}"]`);
    await until(()=>evaluate(`(()=>{const c=document.querySelector('#campaign-form input[data-category-id="${parentCategory.child}"]');return !!c&&c.checked&&c.disabled;})()`),"A ticked parent did not show its subcategory as included");
    await evaluate(`document.querySelector('#campaign-form [data-target-picker]').scrollIntoView({block:'start'});true`);
    await shot("discounts-target-categories-1440.png");
    await press("#campaign-form [data-target-picker] input[type=radio][value=products]");
    await until(()=>evaluate("!!document.querySelector('#campaign-form [data-target-picker] input[aria-label=\"Search products or SKUs\"]')"),"The products picker did not open");
    await setValue("#campaign-form [data-target-picker] input[aria-label=\"Search products or SKUs\"]","UI SPRING");
    await until(()=>evaluate(`!!document.querySelector('#campaign-form [data-product-id=${q(springProduct)}]')&&!document.querySelector('#campaign-form [data-product-id=${q(codeProduct)}]')`),"Product search did not narrow the list").catch(dump("discounts-admin-search.txt"));
    await press(`#campaign-form [data-product-id="${springProduct}"] input[data-whole-product]`);
    await until(()=>evaluate(`document.querySelector('#campaign-form [data-product-id="${springProduct}"]').innerText.includes('1 of 1 SKUs')`),"The whole-product tick did not count its SKUs");
    await pressText("#campaign-form button","Save discount");
    await until(async()=>(await pool.query("SELECT 1 FROM price_adjustment_rules WHERE code='spring5'")).rowCount===1,"SPRING5 was not saved").catch(dump("discounts-admin-campaign.txt"));
    await until(async()=>(await text()).includes("SPRING5")&&!(await evaluate("!!document.querySelector('#campaign-name')")),"The campaign list did not show SPRING5");

    // 2. Promo code CODE20: fixed 20 000 ₸, not combinable, one SKU of UI CODE WATCH, only for UI Promo Customer.
    await tab("Promo codes");
    await retry(()=>pressText("button","Create Promotion"),"Create Promotion missing");
    await until(()=>evaluate("!!document.querySelector('#promo-code')"),"The promo form did not open");
    await setValue("#promo-code","CODE20");await setValue("#promo-type","fixed");
    await setValue("#promo-value","20000");await setValue("#promo-min-spend","0");
    await press("#promo-form [data-target-picker] input[type=radio][value=products]");
    await until(()=>evaluate("!!document.querySelector('#promo-form [data-target-picker] input[aria-label=\"Search products or SKUs\"]')"),"The promo products picker did not open");
    await setValue("#promo-form [data-target-picker] input[aria-label=\"Search products or SKUs\"]","UI-CODE-4");
    await until(()=>evaluate(`!!document.querySelector('#promo-form [data-product-id="${codeProduct}"]')`),"SKU search did not find the 2-SKU product");
    await press(`#promo-form [data-product-id="${codeProduct}"] button[aria-expanded]`);
    await until(()=>evaluate(`!!document.querySelector('#promo-form input[data-variant-id="${codeA}"]')&&!!document.querySelector('#promo-form input[data-variant-id="${codeB}"]')`),"The product did not expand to its SKUs");
    await press(`#promo-form input[data-variant-id="${codeA}"]`);
    await until(()=>evaluate(`document.querySelector('#promo-form [data-product-id="${codeProduct}"]').innerText.includes('1 of 2 SKUs')`),"The SKU tick was not counted");
    assert.equal(await checked(`#promo-form [data-product-id="${codeProduct}"] input[data-whole-product]`),false,"one SKU ticked, not the whole product");
    await evaluate(`document.querySelector('#promo-form [data-target-picker]').scrollIntoView({block:'start'});true`);
    await shot("discounts-target-picker-1440.png");
    assert.equal(await checked("#promo-stackable"),false,"a new code is not combinable by default");
    assert.ok((await text()).includes("Off: the customer gets whichever is larger in tenge"),"the combine hint is shown");
    await press("#promo-restricted");
    await until(()=>evaluate("!!document.querySelector('#promo-form input[aria-label=\"Search customers by name or phone\"]')"),"The customer picker did not open");
    await setValue("#promo-form input[aria-label=\"Search customers by name or phone\"]","UI Promo");
    await until(()=>evaluate(`!!document.querySelector('#promo-form input[data-customer-id="${customer}"]')`),"Customer search found nothing").catch(dump("discounts-admin-customers.txt"));
    await press(`#promo-form input[data-customer-id="${customer}"]`);
    await until(()=>evaluate("!!document.querySelector('#promo-form button[aria-label=\"Remove UI Promo Customer\"]')"),"The chosen customer chip did not show");
    await shot("discounts-promo-form-1440.png");
    await pressText("#promo-form button","Deploy Promotion");
    await until(async()=>(await pool.query("SELECT 1 FROM promotions WHERE code='code20'")).rowCount===1,"CODE20 was not saved").catch(dump("discounts-admin-promo.txt"));

    // 3. Reload: both saved with the right targets (API and DB).
    await navigate("/admin/discounts");
    await until(async()=>(await text()).includes("CODE20"),"CODE20 is not listed after reload").catch(dump("discounts-admin-reload.txt"));
    const promos=(await(await fetch(origin+"/api/admin/discounts",{headers})).json()).discounts;
    // Saved as "products"; the server lists a code with single SKUs only and no whole product as "skus" (same rows).
    const code20=promos.find(d=>d.code==="CODE20");assert.ok(code20,"CODE20 from the API");
    assert.deepEqual({type:code20.type,value:code20.value,applyType:code20.applyType,productIds:code20.productIds,variantIds:code20.variantIds,isStackable:code20.isStackable,customerIds:code20.customerIds,groupIds:code20.groupIds},
      {type:"fixed",value:20000,applyType:"skus",productIds:[],variantIds:[codeA],isStackable:false,customerIds:[customer],groupIds:[]});
    const promoRow=(await pool.query("SELECT fixed_minor::text AS fixed,stackable,customer_restricted,(SELECT count(*)::int FROM promotion_variants x WHERE x.promotion_id=p.id) AS variants,(SELECT count(*)::int FROM promotion_products x WHERE x.promotion_id=p.id) AS products,(SELECT count(*)::int FROM promotion_customers x WHERE x.promotion_id=p.id) AS customers FROM promotions p WHERE code='code20'")).rows[0];
    assert.deepEqual(promoRow,{fixed:"2000000",stackable:false,customer_restricted:true,variants:1,products:0,customers:1});
    const campaigns=(await(await fetch(origin+"/api/admin/discounts/campaigns",{headers})).json()).campaigns;
    const springRule=campaigns.find(c=>c.code==="SPRING5");assert.ok(springRule,"SPRING5 from the API");
    assert.deepEqual({name:springRule.name,type:springRule.type,value:springRule.value,scope:springRule.scope,productIds:springRule.productIds,variantIds:springRule.variantIds,categoryIds:springRule.categoryIds},
      {name:"Spring",type:"percentage",value:5,scope:"products",productIds:[springProduct],variantIds:[],categoryIds:[]});
    // Reopened, the form shows the same targets and customer.
    await until(async()=>{try{await evaluate(`(()=>{const row=[...document.querySelectorAll('tbody tr')].find(r=>r.innerText.includes('CODE20'));row.querySelector('button[title="Edit Promotion"]').click();return true;})()`);}catch{return false;}await delay(300);return evaluate("!!document.querySelector('#promo-form')");},"CODE20 did not open for editing");
    await until(()=>evaluate(`document.querySelector('#promo-form input[type=radio][value=products]')?.checked===true&&!!document.querySelector('#promo-form [data-product-id="${codeProduct}"]')`),"The saved code did not reopen with Products & SKUs").catch(dump("discounts-admin-reopen.txt"));
    await until(()=>evaluate(`document.querySelector('#promo-form [data-product-id="${codeProduct}"]').innerText.includes('1 of 2 SKUs')`),"The reopened code lost its SKU");
    assert.ok(await checked("#promo-restricted"),"the reopened code is restricted");
    assert.ok(await evaluate("!!document.querySelector('#promo-form button[aria-label=\"Remove UI Promo Customer\"]')"),"the reopened code keeps its customer");
    await pressText("#promo-form button","Cancel");

    // 4. Report tab renders (rows may be empty: no orders here).
    await tab("Report");
    await until(()=>evaluate("!!document.querySelector('[data-discount-report]')&&!document.querySelector('[data-discount-report] [aria-busy=true]')"),"The report did not render").catch(dump("discounts-admin-report.txt"));
    await press("#report-real-only");
    await until(()=>evaluate("!!document.querySelector('[data-discount-report]')&&!document.querySelector('[data-discount-report] [aria-busy=true]')"),"The report did not re-render with Real payments only");
    assert.ok(!(await text()).includes("$"),"no dollar sign on the discounts screen");
    await shot("discounts-report-1440.png");

    // 5. Clients ▸ Groups: manual group VIP with UI Promo Customer added by hand.
    await navigate("/admin/clients");
    await tab("Groups");
    await retry(()=>pressText("button","New group"),"New group missing");
    await until(()=>evaluate("!!document.querySelector('#group-name')"),"The group form did not open");
    await setValue("#group-name","VIP");
    await press("input[name=group-kind][value=auto]");
    await until(async()=>(await text()).includes("Counts paid orders with real payments; demo orders don't count"),"The automatic rules note did not show");
    await press("input[name=group-kind][value=manual]");
    await pressText("button","Save group");
    await until(async()=>(await pool.query("SELECT 1 FROM customer_groups WHERE name='VIP' AND kind='manual'")).rowCount===1,"VIP was not saved").catch(dump("discounts-admin-group.txt"));
    await until(()=>evaluate("!!document.querySelector('input[aria-label=\"Search customers to add\"]')"),"The group members panel did not open");
    await setValue("input[aria-label=\"Search customers to add\"]","+7700000009");
    await retry(()=>press(`button[data-add-customer="${customer}"]`),"Phone search did not offer the customer").catch(dump("discounts-admin-members.txt"));
    await until(async()=>(await pool.query("SELECT 1 FROM customer_group_members m JOIN customer_groups g ON g.id=m.group_id WHERE g.name='VIP' AND m.user_id=$1",[customer])).rowCount===1,"The customer was not added to VIP");
    await until(()=>evaluate(`(()=>{const li=document.querySelector('[data-member-id="${customer}"]');return !!li&&li.innerText.includes('Added by hand')&&!!li.querySelector('button[aria-label^="Remove"]');})()`),"The member list did not show the hand-added customer");
    await until(()=>evaluate("[...document.querySelectorAll('[data-group-row]')].some(r=>r.innerText.includes('VIP')&&r.innerText.includes('Manual')&&/\\b1\\b/.test(r.innerText))"),"The groups list did not show VIP with one member");
    await shot("clients-groups-1440.png");
  }finally{await send("Emulation.clearDeviceMetricsOverride");}
}
// Owner 2026-11-25 (CMS_SMOKE_ONLY=orders, plan docs/plans/2026-11-25-order-board-serials-xl.md T6.1): Admin ▸ Orders
// board. Three demo orders (watch + band, band, watch) placed through the real checkout service land in New with a
// green Paid pill; the watch + band order is packed from its card (serial for the watch, a tick for the band),
// shipped and delivered on the board; the serial is stored and searchable; List and Archive views render; the
// customer's order shows the four-step tracker. Screenshots go to CMS_SMOKE_ORDERS_SHOTS (or the receipt).
// Owner 2026-11-27 (CMS_SMOKE_ONLY=discounts, plan docs/plans/2026-11-27-variant-photos-discounts-groups-xl.md T7.6, customer
// half): an automatic campaign (5%) shows on the product page (struck base price + badge) and in the cart; at checkout a
// weaker code that is not combinable is refused with both amounts, a stronger code restricted to this customer replaces the
// campaign, a weaker code entered afterwards keeps the stronger one, and the placed order and the Report name that code.
async function discountsCheckoutScenario({pool,runtime,secret,origin,send,evaluate,navigate,text,click,staffCookieValue,receipt}){
  fs.mkdirSync(receipt,{recursive:true});
  const setCookie=value=>send("Network.setCookie",{name:"grmn-auth.session_token",value,url:origin,httpOnly:true,sameSite:"Lax"});
  const signOut=()=>send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
  const dump=name=>async error=>{await writeFile(path.join(receipt,name),await text());throw error;};
  const setInput=(name,value)=>evaluate(`(()=>{const input=document.querySelector('input[name=${name}]');if(!input)throw Error('Missing input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  const review=async()=>{await until(async()=>{try{await click("Review order");return true;}catch{return false;}},"Review order stayed disabled");};
  const customerId=randomUUID(),product=randomUUID(),variant=randomUUID(),rule=randomUUID(),code20=randomUUID(),weak=randomUUID();
  await pool.query("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'UI Discount Buyer','ui-discount@example.invalid','+77000000077',true)",[customerId]);
  const session=await(await runtime.auth.$context).internalAdapter.createSession(customerId);
  const customerCookie=encodeURIComponent(session.token+"."+createHmac("sha256",secret).update(session.token).digest("base64"));
  await pool.query("INSERT INTO stock_locations(id,key,name) VALUES($1,'main','Main stock location') ON CONFLICT (key) DO NOTHING",[randomUUID()]);
  const main=(await pool.query("SELECT id FROM stock_locations WHERE key='main'")).rows[0].id;
  const code=(await pool.query("INSERT INTO products(id,public_key,name,status) VALUES($1,'ui-discount-fixture','UI DISCOUNT WATCH','published') RETURNING product_code",[product])).rows[0].product_code;
  await pool.query("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,'UI-DISCOUNT-SKU','Base',true,'active')",[variant,product]);
  await pool.query("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,20000000)",[randomUUID(),variant]);
  await pool.query("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,main]);
  await pool.query("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,5,0,'opening','ui-discount-opening','synthetic:ui-smoke')",[randomUUID(),variant,main]);
  const previous=(await pool.query("SELECT active_tax_configuration_id AS tax,active_shipping_policy_id AS policy FROM store_settings WHERE id=1")).rows[0];
  let tax=previous?.tax,policy=previous?.policy;
  if(!tax){tax=randomUUID();await pool.query("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,9401,'inclusive',1200,'KZ')",[tax]);}
  if(!policy){policy=randomUUID();const zone=randomUUID();
    await pool.query("INSERT INTO shipping_policy_versions(id,version) VALUES($1,9401)",[policy]);
    await pool.query("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'ui-discount-zone','UI discount zone','[\"KZ\"]'::jsonb,true)",[zone]);
    await pool.query("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',0)",[randomUUID(),policy,zone]);}
  await pool.query("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id,maintenance_mode,payment_mode) VALUES(1,$1,$2,false,'demo') ON CONFLICT (id) DO UPDATE SET active_tax_configuration_id=EXCLUDED.active_tax_configuration_id,active_shipping_policy_id=EXCLUDED.active_shipping_policy_id,maintenance_mode=false,payment_mode='demo',version=store_settings.version+1",[tax,policy]);
  // Campaign 5% on the whole product (10 000 ₸ off 200 000 ₸); CODE20X 20 000 ₸ only for this customer; WEAK8 8 000 ₸ for everyone.
  await pool.query("INSERT INTO price_adjustment_rules(id,name,code,kind,percentage_bps,scope,status) VALUES($1,'UI Spring','uispring5','percentage',500,'variants','active')",[rule]);
  await pool.query("INSERT INTO price_adjustment_products(rule_id,product_id) VALUES($1,$2)",[rule,product]);
  await pool.query("INSERT INTO promotions(id,code,name,kind,fixed_minor,status,scope,customer_restricted) VALUES($1,'code20x','UI code 20k','fixed',2000000,'active','all',true)",[code20]);
  await pool.query("INSERT INTO promotion_customers(promotion_id,user_id) VALUES($1,$2)",[code20,customerId]);
  await pool.query("INSERT INTO promotions(id,code,name,kind,fixed_minor,status,scope) VALUES($1,'weak8','UI weak 8k','fixed',800000,'active','all')",[weak]);
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  try{
    await signOut();await setCookie(customerCookie);
    // Product page: campaign price, struck base price, the −5% badge.
    await navigate("/p/"+code);
    await until(async()=>{const t=await text();return t.includes("UI DISCOUNT WATCH")&&t.includes("190,000")&&t.includes("200,000")&&/−5\s?%/.test(t);},"The product page does not show the campaign price, the base price and the −5% badge").catch(dump("discounts-product-body.txt"));
    assert.equal(await evaluate("/\\$/.test(document.body.innerText)"),false,"no dollar sign on the product page");
    const {data}=await send("Page.captureScreenshot",{format:"png"});fs.writeFileSync(path.join(receipt,"discounts-product-page-1440.png"),Buffer.from(data,"base64"));
    await until(async()=>{try{await click("Add To Cart");return true;}catch{return false;}},"Add To Cart was not clickable");
    await until(async()=>(await pool.query("SELECT 1 FROM cart_items ci JOIN carts c ON c.id=ci.cart_id WHERE c.user_id=$1 AND c.status='active' AND ci.variant_id=$2",[customerId,variant])).rowCount===1,"The fixture did not reach the cart");
    await navigate("/cart");
    await until(async()=>{const t=await text();return t.includes("UI DISCOUNT WATCH")&&t.includes("190,000")&&/review order/i.test(t);},"The cart does not show the campaign price").catch(dump("discounts-cart-body.txt"));
    await until(()=>evaluate("!!document.querySelector('input[name=delivery-address]:checked')||!!document.querySelector('input[name=line1]')"),"Checkout delivery step did not load");
    if(!(await evaluate("!['new','pickup',undefined].includes(document.querySelector('input[name=delivery-address]:checked')?.value)")))
      for(const [name,value] of [["name","UI Discount Buyer"],["phone","+77000000077"],["city","Almaty"],["line1","UI discount street 5"]])await until(()=>setInput(name,value),"Could not fill "+name);
    // Without a code: the campaign is a discount line.
    await review();
    await until(async()=>/Discount UISPRING5/i.test(await text()),"The checkout summary does not name the campaign").catch(dump("discounts-checkout-campaign.txt"));
    // A weaker code (8 000 ₸ < 10 000 ₸) is refused with both amounts.
    await until(()=>setInput("coupon","WEAK8"),"Could not type the code");await review();
    await until(async()=>/already better than this promo code/i.test(await text()),"The weaker code was not refused with the amounts").catch(dump("discounts-checkout-weak.txt"));
    // The customer's own 20 000 ₸ code replaces the campaign.
    await until(()=>setInput("coupon","CODE20X"),"Could not type the code");await review();
    await until(async()=>{const t=await text();return /code20x/i.test(t)&&!/Discount UISPRING5/i.test(t)&&t.includes("180,000");},"CODE20X did not replace the campaign").catch(dump("discounts-checkout-code.txt"));
    // A weaker code afterwards keeps CODE20X.
    await until(()=>setInput("coupon","WEAK8"),"Could not type the code");await review();
    await until(async()=>{const t=await text();return /already better than this promo code/i.test(t)&&/code20x/i.test(t)&&t.includes("180,000");},"CODE20X was not kept after a weaker code").catch(dump("discounts-checkout-keep.txt"));
    assert.equal(await evaluate("document.querySelector('input[name=coupon]').value"),"CODE20X","the code box shows the kept code");
    {const {data}=await send("Page.captureScreenshot",{format:"png"});fs.writeFileSync(path.join(receipt,"discounts-checkout-1440.png"),Buffer.from(data,"base64"));}
    await until(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Pay')"),"The demo pay button did not render").catch(dump("discounts-pay-body.txt"));
    await click("Pay");
    await until(async()=>/order grm-\d+ received/i.test(await text()),"The demo receipt did not render").catch(dump("discounts-receipt-body.txt"));
    const order=await until(async()=>(await pool.query("SELECT id FROM orders WHERE user_id=$1 AND payment_status='paid'",[customerId])).rows[0],"The order was not paid");
    const adjustments=(await pool.query("SELECT upper(code) AS code,amount_minor::text AS amount FROM order_adjustments WHERE order_id=$1 AND kind='discount' ORDER BY code",[order.id])).rows;
    assert.deepEqual(adjustments,[{code:"CODE20X",amount:"2000000"}],"the order records CODE20X and no campaign");
    // Report (staff): CODE20X = 1 order, 1 item.
    await signOut();await setCookie(staffCookieValue);
    const report=await(await fetch(origin+"/api/admin/discounts/report",{headers:{cookie:"grmn-auth.session_token="+staffCookieValue}})).json();
    const row=report.rows?.find(r=>r.code==="CODE20X");
    assert.ok(row&&row.orders===1&&row.items===1&&row.discountMinor==="2000000","the Report counts CODE20X: "+JSON.stringify(report));
  }finally{
    await pool.query("UPDATE price_adjustment_rules SET status='archived' WHERE id=$1",[rule]);
    await pool.query("UPDATE promotions SET status='archived' WHERE id=ANY($1::uuid[])",[[code20,weak]]);
  }
}

async function ordersBoardScenario({database,runtime,secret,origin,send,evaluate,navigate,text,staffCookieValue,receipt}){
  const pool=database.pool;
  const shots=path.resolve(process.env.CMS_SMOKE_ORDERS_SHOTS??receipt);fs.mkdirSync(shots,{recursive:true});
  const shoot=async name=>{const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data,shots);};
  const dump=name=>async error=>{await writeFile(path.join(receipt,name),await text());throw error;};
  const setCookie=value=>send("Network.setCookie",{name:"grmn-auth.session_token",value,url:origin,httpOnly:true,sameSite:"Lax"});
  const signOut=()=>send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
  const press=(selector,label)=>evaluate(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled);if(!b)return false;b.click();return true;})()`);
  const typeInto=(selector,value)=>evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});if(!input)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  // Fixtures: a serial-required watch and a no-serial band, stock, tax/shipping when missing, demo checkout on.
  await pool.query("INSERT INTO stock_locations(id,key,name) VALUES($1,'main','Main stock location') ON CONFLICT (key) DO NOTHING",[randomUUID()]);
  const main=(await pool.query("SELECT id FROM stock_locations WHERE key='main'")).rows[0].id;
  const fixture=async(key,name,policy,price)=>{
    const product=randomUUID(),variant=randomUUID();
    await pool.query("INSERT INTO products(id,public_key,name,status,serial_policy) VALUES($1,$2,$3,'published',$4)",[product,key,name,policy]);
    await pool.query("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,$3,'Base',true,'active')",[variant,product,key.toUpperCase()]);
    await pool.query("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,$3)",[randomUUID(),variant,price]);
    await pool.query("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,main]);
    await pool.query("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,20,0,'opening',$4,'synthetic:ui-smoke')",[randomUUID(),variant,main,"opening-"+key]);
    return variant;
  };
  const watch=await fixture("ui-board-fenix","UI Board fēnix 8","required",64990000),band=await fixture("ui-board-band","UI Board QuickFit 22 Band","none",2499000);
  const previous=(await pool.query("SELECT active_tax_configuration_id AS tax,active_shipping_policy_id AS policy,payment_mode FROM store_settings WHERE id=1")).rows[0];
  let tax=previous?.tax,policy=previous?.policy;
  if(!tax){tax=randomUUID();await pool.query("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,9401,'exclusive',1200,'KZ')",[tax]);}
  if(!policy){policy=randomUUID();const zone=randomUUID();
    await pool.query("INSERT INTO shipping_policy_versions(id,version) VALUES($1,9401)",[policy]);
    await pool.query("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'ui-board-zone','UI board zone','[\"KZ\"]'::jsonb,true)",[zone]);
    await pool.query("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',1500)",[randomUUID(),policy,zone]);}
  await pool.query("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id,maintenance_mode,payment_mode) VALUES(1,$1,$2,false,'demo') ON CONFLICT (id) DO UPDATE SET active_tax_configuration_id=EXCLUDED.active_tax_configuration_id,active_shipping_policy_id=EXCLUDED.active_shipping_policy_id,payment_mode='demo',version=store_settings.version+1",[tax,policy]);
  // Three demo orders through the real cart, quote and checkout services (no browser checkout needed here).
  const {createCartService}=await import("../../src/server/cart/service.ts");
  const checkout=await import("../../src/server/checkout/service.ts");
  const {requirePrincipal}=await import("../../src/server/auth/principal.ts");
  const carts=createCartService({database,secret,identify:async h=>{try{return await requirePrincipal(runtime,h);}catch(error){if(error.status===401)return null;throw error;}}});
  const customerId=randomUUID();
  await pool.query("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'Aigerim Board','ui-board@example.invalid','+77000000077',true)",[customerId]);
  const customerSession=await(await runtime.auth.$context).internalAdapter.createSession(customerId);
  const customerCookie=encodeURIComponent(customerSession.token+"."+createHmac("sha256",secret).update(customerSession.token).digest("base64"));
  const customerHeaders=new Headers({cookie:"grmn-auth.session_token="+customerCookie});
  const place=async lines=>{
    let version=0;
    for(const [variantId,quantity] of lines)version=(await carts.addLine(customerHeaders,{variantId,quantity,expectedCartVersion:version})).cart.version;
    const quote=await carts.quote(customerHeaders,{cartVersion:version,displayCurrency:"KZT",delivery:{kind:"inline",address:{recipientName:"Aigerim Board",phone:"+77000000077",countryCode:"KZ",city:"Almaty",line1:"Abay 10"}}});
    const result=await checkout.placeOrder(pool,secret,{userId:customerId,guestTokenHash:null},"ui-board-"+randomUUID(),{quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"demo",contactEmail:"buyer@example.test"});
    return(await pool.query("SELECT id,order_number FROM orders WHERE id=$1",[result.orderId])).rows[0];
  };
  const both=await place([[watch,1],[band,1]]),bandOnly=await place([[band,2]]),watchOnly=await place([[watch,1]]);
  const card=number=>`[...document.querySelectorAll('section[aria-label="Order board"] li')].find(li=>li.textContent.includes(${JSON.stringify(number)}))`;
  const column=(name,number)=>evaluate(`!!document.querySelector('[aria-label="${name} orders"]')&&[...document.querySelectorAll('[aria-label="${name} orders"] li')].some(li=>li.textContent.includes(${JSON.stringify(number)}))`);
  const serial="UIBRD"+randomBytes(3).toString("hex").toUpperCase();
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  try{
    await signOut();await setCookie(staffCookieValue);
    await navigate("/admin/orders");
    await until(()=>column("New",both.order_number),"The board did not show the new order under New").catch(dump("orders-board-body.txt"));
    for(const order of [bandOnly,watchOnly])assert.ok(await column("New",order.order_number),order.order_number+" is under New");
    assert.ok(await evaluate(`!!${card(both.order_number)}.querySelector('[data-payment-pill="paid"]')`),"a paid order shows the green Paid pill");
    await shoot("orders-board-new.png");
    // Pack from the card: the panel asks for the watch serial and a tick for the band.
    await evaluate(`(()=>{const li=${card(both.order_number)};[...li.querySelectorAll('button')].find(b=>b.textContent.trim()==='Pack').click();return true;})()`);
    await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Pack order\"] input[data-serial-box]')"),"The pack panel did not open").catch(dump("orders-pack-body.txt"));
    assert.equal(await evaluate("document.querySelector('section[aria-label=\"Pack order\"] button.w-full').disabled"),true,"Mark as packed waits for the serial and the tick");
    await shoot("orders-pack-panel.png");
    await until(()=>typeInto('section[aria-label="Pack order"] input[data-serial-box]',serial),"Could not type the serial");
    await evaluate("(()=>{document.querySelector('section[aria-label=\"Pack order\"] input[type=checkbox]').click();return true;})()");
    await until(()=>press('section[aria-label="Pack order"] button',"Mark as packed"),"Mark as packed stayed disabled");
    await until(async()=>(await pool.query("SELECT serial FROM order_unit_serials WHERE order_id=$1",[both.id])).rows[0]?.serial===serial,"The serial was not stored");
    await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Ship order\"]')"),"The ship panel did not appear after packing");
    await evaluate("(()=>{document.querySelector('button[aria-label=\"Close\"]').click();return true;})()");
    await until(()=>column("Packed",both.order_number),"The packed order did not move to Packed");
    // Drag: the band-only order dragged from New onto Packed opens its pack panel (nothing changes until it is packed).
    await evaluate(`(()=>{const li=${card(bandOnly.order_number)};const target=document.querySelector('[aria-label="Packed orders"]');const data=new DataTransfer();
      li.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:data}));return true;})()`);
    await until(()=>evaluate(`(()=>{const target=document.querySelector('[aria-label="Packed orders"]');const data=new DataTransfer();
      target.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:data}));return target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}))===false;})()`),"Dropping on Packed was not accepted");
    await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Pack order\"]')"),"Dropping on Packed did not open the pack panel");
    assert.equal((await pool.query("SELECT fulfillment_status FROM orders WHERE id=$1",[bandOnly.id])).rows[0].fulfillment_status,"unfulfilled","a drop alone packs nothing");
    await evaluate("(()=>{document.querySelector('button[aria-label=\"Close\"]').click();return true;})()");
    // Ship and deliver from the card.
    await evaluate(`(()=>{const li=${card(both.order_number)};[...li.querySelectorAll('button')].find(b=>b.textContent.trim()==='Ship').click();return true;})()`);
    await until(()=>typeInto('input[aria-label="Tracking reference"]',"KZ-TRACK-77"),"The ship panel had no tracking field");
    await until(()=>press('section[aria-label="Ship order"] button',"Mark as shipped"),"Mark as shipped was not available");
    await until(async()=>(await pool.query("SELECT fulfillment_status FROM orders WHERE id=$1",[both.id])).rows[0].fulfillment_status==="shipped","The order was not shipped");
    await evaluate("window.confirm=()=>true");
    await until(()=>press('section[aria-label="Confirm delivery"] button',"Mark delivered"),"Mark delivered was not offered");
    await until(async()=>(await pool.query("SELECT fulfillment_status FROM orders WHERE id=$1",[both.id])).rows[0].fulfillment_status==="delivered","The order was not delivered");
    await evaluate("(()=>{document.querySelector('button[aria-label=\"Close\"]').click();return true;})()");
    await until(()=>column("Delivered",both.order_number),"The delivered order is not under Delivered");
    await shoot("orders-board-flow.png");
    // Search by serial, the list view and the archive.
    await evaluate(`(()=>{const input=document.querySelector('input[aria-label="Search orders"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(serial.toLowerCase())});input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return true;})()`);
    await until(()=>evaluate(`!!document.querySelector('section[aria-label="Order list"]')&&document.querySelector('section[aria-label="Order list"]').innerText.includes(${JSON.stringify(both.order_number)})&&!document.querySelector('section[aria-label="Order list"]').innerText.includes(${JSON.stringify(bandOnly.order_number)})`),"Search by serial did not find only that order").catch(dump("orders-search-body.txt"));
    await evaluate("(()=>{[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Clear search')).click();return true;})()");
    await until(()=>press('button[aria-pressed]',"List"),"No List toggle");
    await until(()=>evaluate(`[${[both,bandOnly,watchOnly].map(o=>JSON.stringify(o.order_number)).join(",")}].every(n=>document.querySelector('section[aria-label="Order list"]')?.innerText.includes(n))`),"The list view did not show the three active orders");
    await shoot("orders-list.png");
    // Time travel (test-only, past the immutability trigger): the delivered order was delivered yesterday in Almaty.
    {const client=await pool.connect();try{await client.query("SET session_replication_role=replica");
      await client.query("UPDATE shipments SET dispatched_at=dispatched_at-interval '1 day',delivered_at=(date_trunc('day',now() AT TIME ZONE 'Asia/Almaty') AT TIME ZONE 'Asia/Almaty')-interval '1 hour' WHERE order_id=$1 AND status='delivered'",[both.id]);
    }finally{await client.query("SET session_replication_role=origin");client.release();}}
    await until(()=>press('button',"Archive"),"No Archive button");
    await until(async()=>/order archive/i.test(await text())&&(await text()).includes(both.order_number),"The archive did not list the order delivered yesterday").catch(dump("orders-archive-body.txt"));
    await shoot("orders-archive.png");
    await until(()=>press('button',"Back to active orders"),"No way back from the archive");
    // Mobile width: the board scrolls sideways, cards keep their pill and button.
    await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:2,mobile:true});
    await until(()=>press('button[aria-pressed]',"Board"),"No Board toggle");
    await until(()=>column("New",watchOnly.order_number),"The mobile board did not render");
    await shoot("orders-board-mobile.png");
    await evaluate(`(()=>{const li=${card(watchOnly.order_number)};[...li.querySelectorAll('button')].find(b=>b.textContent.trim()==='Pack').click();return true;})()`);
    await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Pack order\"] input[data-serial-box]')"),"The mobile pack panel did not open");
    await shoot("orders-pack-mobile.png");
    await evaluate("(()=>{document.querySelector('button[aria-label=\"Close\"]').click();return true;})()");
    // 0033 (owner 2026-11-26): a pickup order on the board — Ready for pickup (serial) → Picked up.
    const pickupSerial="UIPCK"+randomBytes(3).toString("hex").toUpperCase();
    let pickupOrder;
    {
      let version=0;version=(await carts.addLine(customerHeaders,{variantId:watch,quantity:1,expectedCartVersion:version})).cart.version;
      const quote=await carts.quote(customerHeaders,{cartVersion:version,displayCurrency:"KZT",delivery:{kind:"pickup",contact:{recipientName:"Aigerim Board",phone:"+77000000077"}}});
      assert.equal(quote.shipping.amountMinor,"0","pickup has no shipping");
      const result=await checkout.placeOrder(pool,secret,{userId:customerId,guestTokenHash:null},"ui-board-"+randomUUID(),{quoteId:quote.id,cartVersion:quote.cartVersion,paymentMethod:"demo",contactEmail:"buyer@example.test"});
      pickupOrder=(await pool.query("SELECT id,order_number FROM orders WHERE id=$1",[result.orderId])).rows[0];
    }
    await send("Emulation.setDeviceMetricsOverride",{width:1440,height:960,deviceScaleFactor:1,mobile:false});
    await navigate("/admin/orders");
    await until(()=>column("New",pickupOrder.order_number),"The pickup order is not under New").catch(dump("orders-pickup-board.txt"));
    assert.ok(await evaluate(`/pickup/i.test(${card(pickupOrder.order_number)}.innerText)`),"the card is marked Pickup");
    await evaluate(`(()=>{const li=${card(pickupOrder.order_number)};[...li.querySelectorAll('button')].find(b=>b.textContent.trim()==='Ready for pickup').click();return true;})()`);
    await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Pack order\"] input[data-serial-box]')&&document.querySelector('section[aria-label=\"Pack order\"]').innerText.toLowerCase().includes('prepare for store pickup')"),"The pickup pack panel did not open").catch(dump("orders-pickup-pack.txt"));
    await until(()=>typeInto('section[aria-label="Pack order"] input[data-serial-box]',pickupSerial),"Could not type the pickup serial");
    await until(()=>press('section[aria-label="Pack order"] button',"Mark ready for pickup"),"Mark ready for pickup stayed disabled");
    await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Hand over at the store\"]')"),"The hand-over panel did not appear").catch(dump("orders-pickup-ready.txt"));
    assert.ok(!(await evaluate("!!document.querySelector('section[aria-label=\"Ship order\"]')")),"a pickup order is never shipped");
    await shoot("orders-pickup-ready.png");
    await evaluate("window.confirm=()=>true");
    await until(()=>press('section[aria-label="Hand over at the store"] button',"Mark picked up"),"Mark picked up was not offered");
    await until(async()=>(await pool.query("SELECT fulfillment_status FROM orders WHERE id=$1",[pickupOrder.id])).rows[0].fulfillment_status==="delivered","The pickup order was not picked up");
    await evaluate("(()=>{document.querySelector('button[aria-label=\"Close\"]').click();return true;})()");
    await until(()=>column("Delivered",pickupOrder.order_number),"The picked-up order is not under Delivered");
    await shoot("orders-pickup-board.png");

    // The customer: a formal order table, the order page with photos/links and the tracker, and My devices.
    await send("Emulation.setDeviceMetricsOverride",{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await signOut();await setCookie(customerCookie);
    const row=id=>`document.querySelector('main a[href="?order=${id}"]')`;
    for(const [route,locale] of [["/account","en"],["/ru/account","ru"],["/kz/account","kk"]]){
      await navigate(route);
      await until(async()=>(await text()).toLowerCase().includes("aigerim board"),"The account page did not load").catch(dump(`orders-account-${locale}.txt`));
      await evaluate(`(()=>{const tab=[...document.querySelectorAll('nav button')].find(b=>/^(orders|заказы|тапсырыстар)/i.test(b.textContent.trim()));if(!tab)return false;tab.click();return true;})()`);
      await until(()=>evaluate(`!!${row(both.id)}&&!!${row(pickupOrder.id)}`),"The order table has no rows").catch(dump(`orders-account-list-${locale}.txt`));
      assert.equal(await evaluate("document.querySelectorAll('main ol li[data-step]').length"),0,"the list has no inline trackers");
      await shoot(`orders-account-list-${locale}.png`);
      await evaluate(`(()=>{${row(both.id)}.click();return true;})()`);
      await until(()=>evaluate(`!!document.querySelector('[data-order-detail]')&&document.querySelector('[data-order-detail]').innerText.includes(${JSON.stringify(serial)})&&document.querySelectorAll('[data-order-detail] li[data-step][data-done="true"]').length===4`),"The order page shows no tracker or serial").catch(dump(`orders-account-detail-${locale}.txt`));
      assert.ok(await evaluate("[...document.querySelectorAll('[data-order-detail] a')].some(a=>/\\/p\\/\\d+/.test(a.getAttribute('href')||''))"),"product names link to their product pages");
      assert.ok((await evaluate("location.search")).includes(both.id),"the order has its own address");
      await shoot(`orders-account-detail-${locale}.png`);
    }
    // Refresh keeps the order open; the pickup order shows the store and three steps. Plan 2026-12-06 M5: the site now
    // remembers the last language viewed (the loop above ended on /kz), so the English page is opened explicitly.
    await navigate(`/en/account?order=${pickupOrder.id}`);
    await until(()=>evaluate(`!!document.querySelector('[data-order-detail]')&&document.querySelectorAll('[data-order-detail] li[data-step]').length===3&&document.querySelector('[data-order-detail]').innerText.includes('Panfilov')`),"The pickup order page did not open from its address").catch(dump("orders-account-pickup.txt"));
    await shoot("orders-account-pickup-detail.png");
    // My devices: the delivered watch and the picked-up watch, never the band.
    await navigate("/account");
    await until(async()=>(await text()).toLowerCase().includes("aigerim board"),"The account page did not load (devices)");
    await evaluate(`(()=>{const tab=[...document.querySelectorAll('nav button')].find(b=>/my devices/i.test(b.textContent));tab.click();return true;})()`);
    await until(()=>evaluate(`!!document.querySelector('[data-devices]')&&document.querySelector('[data-devices]').innerText.includes(${JSON.stringify(serial)})&&document.querySelector('[data-devices]').innerText.includes(${JSON.stringify(pickupSerial)})`),"My devices does not list both watches").catch(dump("orders-account-devices.txt"));
    assert.ok(!(await evaluate("document.querySelector('[data-devices]').innerText.includes('QuickFit')")),"bands never appear");
    assert.match(await evaluate("document.querySelector('[data-devices]').innerText"),/months left/);
    await shoot("orders-account-devices.png");
    await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:2,mobile:true});
    await navigate("/account");await until(async()=>(await text()).toLowerCase().includes("aigerim board"),"The mobile account page did not load");
    await evaluate(`(()=>{const tab=[...document.querySelectorAll('nav button')].find(b=>/^orders/i.test(b.textContent.trim()));if(!tab)return false;tab.click();return true;})()`);
    await until(()=>evaluate(`!!${row(both.id)}`),"The mobile order list has no rows");
    await shoot("orders-account-list-mobile.png");
    await evaluate(`(()=>{${row(both.id)}.click();return true;})()`);
    await until(()=>evaluate("!!document.querySelector('[data-order-detail]')"),"The mobile order page did not open");
    await shoot("orders-account-detail-mobile.png");
    await evaluate(`(()=>{const tab=[...document.querySelectorAll('nav button')].find(b=>/my devices/i.test(b.textContent));tab.click();return true;})()`);
    await until(()=>evaluate("!!document.querySelector('[data-devices]')"),"Mobile My devices did not load");
    await shoot("orders-account-devices-mobile.png");

    // One-page sign-up (signed out): every field on one screen, the fixed code, a new account with gender + birthday.
    await signOut();
    for(const [width,height,mobile] of [[1440,960,false],[390,844,true]]){
      await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:mobile?2:1,mobile});
      await navigate("/account/sign-up");
      await until(()=>evaluate("['name','phone','code','email','birthDate'].every(n=>document.querySelector(`form[name=sign-up] [name=${n}]`))&&document.querySelectorAll('form[name=sign-up] input[type=radio]').length===3"),"The sign-up page does not show every field").catch(dump("signup-body.txt"));
      await shoot(`signup-${width}.png`);
    }
    await send("Emulation.setDeviceMetricsOverride",{width:1440,height:960,deviceScaleFactor:1,mobile:false});
    const newPhone="+7700"+String(Date.now()).slice(-7);
    await typeInto("form[name=sign-up] [name=name]","Dana Signup");await typeInto("form[name=sign-up] [name=phone]",newPhone);await typeInto("form[name=sign-up] [name=email]",`dana-${Date.now()}@example.invalid`);
    await until(()=>press("form[name=sign-up] button","Send code"),"Send code was not available");
    await until(()=>evaluate("!document.querySelector('form[name=sign-up] [name=code]').disabled"),"The code box did not open");
    await typeInto("form[name=sign-up] [name=code]","1234");
    await evaluate("(()=>{document.querySelector('form[name=sign-up] input[type=radio][value=female]').click();return true;})()");
    await typeInto("form[name=sign-up] [name=birthDate]","1991-03-08");
    await shoot("signup-filled-1440.png");
    await evaluate("document.querySelector('form[name=sign-up]').requestSubmit();true");
    await until(async()=>(await text()).toLowerCase().includes("dana signup"),"Sign-up did not land on the account").catch(dump("signup-after.txt"));
    const created=(await pool.query("SELECT p.gender,to_char(p.birth_date,'YYYY-MM-DD') AS birth FROM customer_profiles p JOIN users u ON u.id=p.user_id WHERE u.phone_number=$1",[newPhone])).rows[0];
    assert.deepEqual(created,{gender:"female",birth:"1991-03-08"});
    await shoot("signup-done-profile.png");
    await signOut();
    return{customerCookie,orders:{both,bandOnly,watchOnly},serial};
  }finally{
    await send("Emulation.clearDeviceMetricsOverride");
    await pool.query("UPDATE store_settings SET payment_mode=$1,version=version+1 WHERE id=1",[previous?.payment_mode??"live"]);
  }
}

// Owner 2026-11-25 (CMS_SMOKE_ONLY=traffic): Admin ▸ Campaign links + Admin ▸ Traffic. A link built in admin is opened
// by a visitor (no staff cookie): the visit lands under Instagram ▸ Story ▸ smoke-test, a product page view and a
// client-side navigation join the same visit, the cookie notice shows once; staff browsing adds nothing.
async function trafficScenario({pool,origin,send,evaluate,navigate,text,staffCookieValue,receipt}){
  const shot=async name=>{const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data);};
  const visits=async()=>(await pool.query("SELECT count(*)::int AS n FROM traffic_sessions")).rows[0].n;
  const setStaff=async on=>{
    for(const name of ["grmn-auth.session_token","grmn_vid","grmn_sid"])await send("Network.deleteCookies",{name,url:origin});
    if(on)await send("Network.setCookie",{name:"grmn-auth.session_token",value:staffCookieValue,url:origin,httpOnly:true,sameSite:"Lax"});
  };
  const fill=(selector,value)=>evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('Missing '+${JSON.stringify(selector)});const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));return true;})()`);
  await pool.query("DELETE FROM traffic_sessions");await pool.query("DELETE FROM traffic_links");
  const product=(await pool.query("SELECT id,product_code,name FROM products WHERE status='published' ORDER BY name LIMIT 1")).rows[0];
  assert.ok(product,"a published product exists");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  // Headless Chrome says "HeadlessChrome" and is dropped as a bot (by design); browse as a desktop Chrome.
  const originalAgent=await evaluate("navigator.userAgent");
  await send("Network.setUserAgentOverride",{userAgent:"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"});
  try{
    // 1. Staff build the link; staff browsing the storefront is not counted.
    await setStaff(true);
    await navigate("/admin/traffic/links");
    await until(async()=>/campaign links/i.test(await text())&&/new link/i.test(await text()),"The campaign links page did not load");
    await fill('input[placeholder="e.g. fenix9-december"]',"Smoke Test");
    await fill('input[placeholder="/p/… or paste a store address"]',"/");
    await evaluate("(()=>{[...document.querySelectorAll('button')].find(b=>/create link/i.test(b.textContent)).click();return true;})()");
    const url=await until(()=>evaluate("document.querySelector('[data-created-link] code')?.textContent"),"The link was not created");
    assert.equal(url,`${origin}/?utm_source=instagram&utm_medium=story&utm_campaign=smoke-test`);
    await navigate("/");await delay(1500);
    assert.equal(await visits(),0,"a signed-in staff browser is not counted");
    // 2. A visitor opens the link, sees the cookie notice once, then views a product and navigates client-side.
    await setStaff(false);
    await navigate(url.slice(origin.length));
    await until(async()=>(await pool.query("SELECT platform,medium,campaign FROM traffic_sessions")).rows.some(r=>r.platform==="Instagram"&&r.medium==="story"&&r.campaign==="smoke-test"),"The link visit was not recorded under Instagram ▸ story ▸ smoke-test");
    await until(async()=>/we use cookies/i.test(await text()),"The cookie notice did not show");
    await evaluate("(()=>{const region=document.querySelector('[role=region][aria-label=\"Cookie notice\"]');region.querySelector('button').click();return true;})()");
    await navigate(`/p/${product.product_code}`);
    await until(async()=>(await pool.query("SELECT count(*)::int AS n FROM traffic_views WHERE product_id=$1",[product.id])).rows[0].n===1,"The product view was not recorded with its product id");
    assert.equal(/we use cookies/i.test(await text()),false,"the cookie notice stays hidden after OK");
    const before=(await pool.query("SELECT count(*)::int AS n FROM traffic_views")).rows[0].n;
    const clientNav=await evaluate("(()=>{const a=[...document.querySelectorAll('a[href]')].find(a=>{const h=a.getAttribute('href');return h&&h.startsWith('/')&&!h.startsWith('/p/')&&!h.includes('#')&&h!==location.pathname;});if(!a)return null;const href=a.getAttribute('href');a.click();return href;})()");
    assert.ok(clientNav,"an internal link to follow");
    await until(async()=>(await pool.query("SELECT count(*)::int AS n FROM traffic_views")).rows[0].n===before+1,`The client-side navigation to ${clientNav} was not recorded`);
    const sessions=(await pool.query("SELECT platform,views FROM traffic_sessions")).rows;
    assert.deepEqual(sessions.map(r=>[r.platform,r.views]),[["Instagram",before+1]],"every view of the visit stays in one Instagram visit");
    // 3. Staff read it in Admin ▸ Traffic.
    await setStaff(true);
    await navigate("/admin/traffic");
    await until(()=>evaluate("!!document.querySelector('[data-platform=\"Instagram\"] button')"),"Instagram is not listed in Traffic").catch(async error=>{await writeFile(path.join(receipt,"traffic-body.txt"),await text());throw error;});
    await evaluate("(()=>{document.querySelector('[data-platform=\"Instagram\"] button').click();return true;})()");
    await until(()=>evaluate("!!document.querySelector('[data-medium=\"story\"] button')"),"Story is not listed under Instagram");
    await evaluate("(()=>{document.querySelector('[data-medium=\"story\"] button').click();return true;})()");
    await until(()=>evaluate("document.querySelector('[data-campaign=\"smoke-test\"]')?.textContent.includes('1')"),"smoke-test is not listed with its click");
    await until(()=>evaluate(`!!document.querySelector('[data-product="${product.id}"]')`),"The product is not under Most viewed products");
    await until(()=>evaluate("!!document.querySelector('[data-device=\"Windows\"]')"),"Windows is not listed under Devices");
    await shot("admin-traffic-1440.png");
    await evaluate("(()=>{document.querySelector('section[aria-label=\"Busiest hours and weekdays\"]').scrollIntoView();return true;})()");await delay(300);
    await shot("admin-traffic-1440-lower.png");
    await navigate("/admin/traffic/links");
    await until(()=>evaluate("document.querySelector('[data-link=\"smoke-test\"]')?.textContent.includes('1')"),"The saved link does not show its click");
    await shot("admin-campaign-links-1440.png");
    assert.equal(await visits(),1,"admin browsing added no visits");
    await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await navigate("/admin/traffic");await until(()=>evaluate("!!document.querySelector('[data-platform=\"Instagram\"]')"),"Traffic did not load at 390");
    await shot("admin-traffic-390.png");
  }finally{await send("Emulation.clearDeviceMetricsOverride").catch(()=>{});await send("Network.setUserAgentOverride",{userAgent:originalAgent}).catch(()=>{});}
}

// Owner 2026-11-22 (CMS_SMOKE_ONLY=categories): Admin ▸ Categories. A subcategory created under Smartwatches with a
// Russian name appears in the /ru header menu, hiding takes it out, deleting removes it; admin status badges are square.
// Owner 2026-12-06 (M6): two panes — a row is picked in the tree (left), then edited in the editor pane (right) with
// Save; moving, restoring and deleting are buttons of the editor pane.
async function categoriesScenario({pool,send,evaluate,navigate,text,click,receipt}){
  const setById=(id,value)=>evaluate(`(()=>{const input=document.getElementById(${JSON.stringify(id)});if(!input)throw Error('Missing input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  // The mega menu renders its links only while open: open the first top item (Smartwatches) and read them.
  const menuText=()=>evaluate("(()=>{const nav=document.querySelector('header nav');const button=nav&&[...nav.querySelectorAll('button[aria-expanded]')][0];if(button&&button.getAttribute('aria-expanded')!=='true')button.click();return [...document.querySelectorAll('header a')].map(a=>a.textContent.trim()).join('|');})()");
  const shot=async name=>{const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data);};
  const sw='section[aria-label="Smartwatches"]';
  // Tree rows carry data-category / data-menu-*; the row's last direct button selects it (the first one folds it).
  const choose=row=>evaluate(`(()=>{window.confirm=()=>true;const r=${row};if(!r)throw Error('no row');const b=[...r.querySelectorAll(':scope > button')].pop();b.click();return true;})()`);
  const rowByText=(kind,textValue)=>`[...document.querySelectorAll('${sw} [data-menu-${kind}]')].find(r=>r.textContent.includes(${JSON.stringify(textValue)}))`;
  const item=`document.querySelector('${sw} [data-category="wearables-smartwatches"]')`;
  const editor="document.querySelector('[data-category-editor]')";
  const paneButton=label=>evaluate(`(()=>{window.confirm=()=>true;const b=[...${editor}.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b||b.disabled)throw Error('no ${label}');b.click();return true;})()`);
  const addButton=(label,scope)=>evaluate(`(()=>{const b=[...(${scope}).querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b)throw Error('no button');b.click();return true;})()`);
  const tick=id=>evaluate(`(()=>{document.getElementById(${JSON.stringify(id)}).click();return true;})()`);
  const title=()=>evaluate("document.getElementById('category-editor-title')?.textContent??''");
  const trail='[data-category="wearables-smartwatches/ui-trail"]';
  const openProducts=async()=>{await until(()=>evaluate(`!!${item}`),"The Smartwatches top item is not listed");await choose(item);
    await until(()=>evaluate(`!!${rowByText("group","Products")}`),"Selecting the top item did not unfold it");await choose(rowByText("group","Products"));
    await until(async()=>/products/i.test(await title()),"The Products heading did not open in the editor");};
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  try{
    await navigate("/admin/categories");
    await until(async()=>/menu categories/i.test(await text())&&/smartwatches/i.test(await text()),"The categories page did not load").catch(async error=>{await writeFile(path.join(receipt,"categories-body.txt"),await text());throw error;});
    assert.ok(/how the menu works/i.test(await text()),"nothing selected shows the guide");
    await shot("admin-categories-menu-1440.png");
    await openProducts();
    await addButton("Add subcategory",`document.querySelector('${sw}')`);
    await until(()=>setById("category-en","UI Trail"),"The new-subcategory editor did not open");
    await setById("category-ru","UI Трейл");
    await until(async()=>/UI Trail/.test(await evaluate("document.querySelector('[data-menu-preview]')?.textContent??''")),"The live preview does not show the unsaved name");
    await click("Save");
    await until(()=>evaluate(`!!document.querySelector('${trail}')`),"The new subcategory was not listed");
    await until(async()=>/UI Trail/.test(await title()),"The new subcategory was not selected after saving");
    assert.match(await evaluate("document.querySelector('[data-category-editor] nav')?.textContent??''"),/Smartwatches.*Products.*UI Trail/,"the breadcrumb shows where the subcategory is");
    // Final review: the top item's own-page row ("All Smartwatches") must not offer hiding the whole top item.
    await choose(`document.querySelectorAll('${sw} [data-category="wearables-smartwatches"]')[1]`);
    await until(()=>evaluate("!!document.getElementById('category-en')&&/own page/i.test(document.querySelector('[data-type-line]').textContent)"),"The own-page row did not open in the editor");
    assert.equal(await evaluate("!!document.getElementById('category-hidden')"),false,"no visibility box on the top item's own-page row");
    // "Show under other menus…" adds the subcategory to the Products list of Sports & Fitness too.
    await choose(`document.querySelector('${trail}')`);
    await until(async()=>/UI Trail/.test(await title()),"The subcategory did not open again");
    await paneButton("Show under other menus…");
    await until(()=>evaluate("(()=>{const d=document.querySelector('[role=dialog]');const l=d&&[...d.querySelectorAll('label')].find(l=>l.textContent.trim()==='Sports & Fitness');if(!l)return false;l.querySelector('input').click();[...d.querySelectorAll('button')].find(b=>b.textContent.trim()==='Save').click();return true;})()"),"The Show under dialog did not open");
    await until(()=>evaluate("!document.querySelector('[role=dialog]')"),"The Show under dialog did not close after saving");
    const sports='section[aria-label="Sports & Fitness"]';
    await choose(`document.querySelector('${sports} [data-category]')`);
    await until(()=>evaluate(`[...document.querySelectorAll('${sports} [data-menu-group]')].some(r=>r.textContent.includes("Products"))`),"Sports & Fitness did not unfold");
    await choose(`[...document.querySelectorAll('${sports} [data-menu-group]')].find(r=>r.textContent.includes("Products"))`);
    await until(()=>evaluate(`!!document.querySelector('${sports} ${trail}')`),"The subcategory is not listed under Sports & Fitness");
    await navigate("/ru");
    await until(async()=>(await menuText()).includes("UI Трейл"),"The /ru header menu does not show the new subcategory").catch(async error=>{await writeFile(path.join(receipt,"categories-ru-menu.txt"),await menuText());throw error;});
    await navigate("/admin/categories");
    await openProducts();
    await until(()=>evaluate(`!!document.querySelector('${trail}')`),"The subcategory vanished");
    await choose(`document.querySelector('${trail}')`);
    await until(()=>evaluate("!!document.getElementById('category-hidden')"),"The subcategory editor did not open");
    await tick("category-hidden");
    await click("Save");
    await until(()=>evaluate(`/hidden/i.test(document.querySelector('${trail}').textContent)`),"The subcategory was not marked hidden");
    const hidden=await evaluate(`getComputedStyle(document.querySelector('${trail} [data-status-badge]')).borderRadius`);
    assert.equal(hidden,"0px","admin status badges are square");
    await navigate("/en");
    await until(async()=>!(await menuText()).includes("UI Trail")&&(await menuText()).includes("Running"),"Hiding did not take the subcategory out of the menu");
    await navigate("/admin/categories");
    await openProducts();
    await until(()=>evaluate(`!!document.querySelector('${trail}')`),"The hidden subcategory is not listed in the admin");
    await choose(`document.querySelector('${trail}')`);
    await until(async()=>/UI Trail/.test(await title()),"The hidden subcategory did not open");
    await paneButton("Delete category");
    await until(()=>evaluate(`!document.querySelector('${trail}')`),"Delete did not remove the subcategory");
    // Owner 2026-11-24: every heading and link of the menu is listed under its top item and can be added, edited,
    // hidden and deleted; "Restore original menu" brings back the built-in columns.
    // Menu layouts live in the store settings row; a fresh database has none (production does).
    await pool.query("INSERT INTO store_settings(id,maintenance_mode) VALUES(1,false) ON CONFLICT (id) DO NOTHING");
    const openMenu="(()=>{const nav=document.querySelector('header nav');const button=nav&&[...nav.querySelectorAll('button[aria-expanded]')][0];if(button&&button.getAttribute('aria-expanded')!=='true')button.click();return document.querySelector('header').innerText;})()";
    const storeMenu=async()=>{await navigate("/en");await until(async()=>/Running/.test(await evaluate(openMenu)),"The /en menu did not open");return evaluate(openMenu);};
    const pick=(id,value)=>evaluate(`(()=>{const el=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    const adminPage=async()=>{await navigate("/admin/categories");await until(()=>evaluate(`!!${item}`),"The Smartwatches top item is not listed");await choose(item);
      await until(()=>evaluate(`!!document.querySelector('${sw} [data-menu-group="maps"]')`),"The menu columns are not listed");};
    await adminPage();
    await shot("admin-categories-menu-columns-1440.png");
    // Hide one built-in link.
    const golf=`document.querySelector('${sw} [data-menu-link="maps|https://www.garmin.com/en-US/golf-courses/"]')`;
    await choose(`document.querySelector('${sw} [data-menu-group="maps"]')`);
    await until(()=>evaluate(`!!${golf}`),"The Maps heading did not unfold");
    await choose(golf);
    await until(()=>evaluate("!!document.getElementById('menu-link-hidden')"),"The link editor did not open");
    await tick("menu-link-hidden");await click("Save");
    await until(()=>evaluate(`/hidden/i.test(${golf}.textContent)`),"The link was not marked hidden");
    // A new heading in column 3 with a web-address link and a category link.
    await addButton("Add heading",`document.querySelector('${sw}')`);
    await until(()=>setById("menu-en","UI Picks"),"The new-heading editor did not open");
    await pick("menu-column","2");await click("Save");
    await until(()=>evaluate(`!!${rowByText("group","UI Picks")}`),"The new heading is not listed");
    const picks=`${rowByText("group","UI Picks")}.closest('li')`;
    await until(()=>addButton("Add link",picks),"The new heading did not unfold");
    await until(()=>evaluate("!!document.getElementById('menu-category')"),"The new-link editor did not open");
    await evaluate("(()=>{[...document.querySelectorAll('input[name=menu-mode]')][1].click();return true;})()");
    await until(()=>setById("menu-href","https://example.com/ui"),"No address field");
    await setById("menu-en","UI Example");await click("Save");
    await until(()=>evaluate(`!!${rowByText("link","UI Example")}`),"The address link is not listed");
    await addButton("Add link",picks);
    await until(()=>evaluate("!!document.getElementById('menu-category')&&!document.getElementById('menu-en').value"),"The new-link editor did not open again");
    await pick("menu-category","sports-fitness/running-smartwatches");await setById("menu-en","UI Run");await click("Save");
    await until(()=>evaluate(`!!${rowByText("link","UI Run")}`),"The category link is not listed");
    // Move up: the new link goes above the address link.
    await until(async()=>/UI Run/.test(await title()),"The new link was not selected after saving");
    await paneButton("Move up");
    await until(()=>evaluate(`(()=>{const rows=[...document.querySelectorAll('${sw} [data-menu-link]')].map(r=>r.textContent);const run=rows.findIndex(t=>t.includes("UI Run")),example=rows.findIndex(t=>t.includes("UI Example"));return run>=0&&example>=0&&run<example;})()`),"Move up did not reorder the links");
    // Edit the address link's text; delete the Discover heading.
    await choose(rowByText("link","UI Example"));
    await until(async()=>/UI Example/.test(await title()),"The link editor did not open");
    await setById("menu-en","UI Example 2");await click("Save");
    await until(()=>evaluate(`!!${rowByText("link","UI Example 2")}`),"The link was not renamed");
    await choose(`document.querySelector('${sw} [data-menu-group="discover"]')`);
    await until(async()=>/delete heading/i.test(await evaluate(`${editor}.textContent`)),"The Discover heading did not open");
    await paneButton("Delete heading");
    await until(()=>evaluate(`!document.querySelector('${sw} [data-menu-group="discover"]')`),"The heading was not deleted");
    await choose(rowByText("link","UI Run"));
    await until(()=>evaluate("!!document.getElementById('menu-category')"),"The link editor did not open");
    assert.match(await evaluate("document.querySelector('[data-type-line]').textContent"),/column 3/,"the type line says which column the link is in");
    await delay(800);await shot("admin-categories-link-editor-1440.png");
    // Unsaved text shows in the live preview at once; Cancel puts it back.
    const previewText="document.querySelector('[data-menu-preview]')?.textContent??''";
    await setById("menu-en","UI Run Draft");
    await until(async()=>/UI Run Draft/.test(await evaluate(previewText)),"The live preview does not show the unsaved link text");
    await evaluate("document.querySelector('[data-menu-preview]').scrollIntoView({block:'center'});true");
    await shot("admin-categories-preview-1440.png");
    await click("Cancel");
    await until(async()=>!/UI Run Draft/.test(await evaluate(previewText))&&(await evaluate("document.getElementById('menu-en').value"))==="UI Run","Cancel did not put the link text back");
    let menu=await storeMenu();
    assert.ok(menu.includes("UI Picks")&&menu.includes("UI Example 2")&&menu.includes("UI Run"),"The new heading and links are in the /en menu");
    assert.ok(!menu.includes("Golf Course Locator")&&!menu.includes("Watch Finder"),"The hidden link and the deleted heading are gone from the /en menu");
    assert.match(await evaluate("[...document.querySelectorAll('header a')].find(a=>a.textContent.trim()==='UI Run')?.getAttribute('href')"),/^(\/en)?\/c\/sports-fitness\/running-smartwatches$/);
    // Promo pictures: the first one gets a picture uploaded from the PC and a new title; it shows in the /en menu.
    await adminPage();
    await choose(`document.querySelector('${sw} [data-menu-promos]')`);
    const promo=`document.querySelector('${sw} [data-menu-promo]')`;
    await until(()=>evaluate(`!!${promo}`),"The promo pictures are not listed");
    await choose(promo);
    await until(()=>setById("promo-title-en","UI Promo"),"The promo editor did not open");
    {const {root}=await send("DOM.getDocument",{depth:-1});const {nodeId}=await send("DOM.querySelector",{nodeId:root.nodeId,selector:"[data-testid=homepage-image-file]"});assert.ok(nodeId,"promo picture upload missing");
     await send("DOM.setFileInputFiles",{nodeId,files:[path.resolve("public/homepage/nav/HOLIDAY-SALE-TOP-NAV.jpg")]});}
    await until(()=>evaluate("/^\\/uploads\\/homepage\\//.test(document.querySelector('img[alt=\"Picture preview\"]')?.getAttribute('src')??'')"),"The promo picture did not upload");
    await shot("admin-categories-promo-editor-1440.png");
    await click("Save");
    await until(()=>evaluate(`/UI Promo/.test(${promo}.textContent)`),"The promo was not saved");
    await storeMenu();
    assert.ok(await evaluate("[...document.querySelectorAll('header img')].some(img=>/^\\/uploads\\/homepage\\//.test(img.getAttribute('src')))&&/UI Promo/.test(document.querySelector('header').innerText)"),"The uploaded promo picture and title are in the /en menu");
    // Restore the original columns.
    await adminPage();
    await paneButton("Restore original menu");
    await until(()=>evaluate(`!${rowByText("group","UI Picks")}&&!!document.querySelector('${sw} [data-menu-group="discover"]')`),"Restore did not bring back the original columns");
    menu=await storeMenu();
    assert.ok(menu.includes("Golf Course Locator")&&menu.includes("Watch Finder")&&!menu.includes("UI Picks"),"The /en menu is back to the original");
    await adminPage();
    const unfoldAll="(()=>{for(const b of document.querySelectorAll('nav[aria-label=\"Categories tree\"] button[aria-label^=\"Unfold\"]'))b.click();return true;})()";
    await click("Series (filters)");await until(async()=>/fēnix/i.test(await text()),"The series tab did not open");
    await choose("document.querySelector('[data-category]')");await until(async()=>/series filter/i.test(await text()),"A series did not open in the editor");
    await shot("admin-categories-series-1440.png");
    await click("Accessories");await evaluate(unfoldAll);await until(async()=>/quickfit 22 mm/i.test(await text()),"The accessories tab did not open");
    await choose("document.querySelector('[data-category]')");await until(async()=>/accessory category/i.test(await text()),"An accessory category did not open in the editor");
    await shot("admin-categories-accessories-1440.png");
    // 1024 px, the narrowest two-pane width: the editor and the preview fit the narrow pane.
    await send("Emulation.setDeviceMetricsOverride",{width:1024,height:768,deviceScaleFactor:1,mobile:false});
    await click("Menu categories");await choose(item);
    await until(()=>evaluate(`!!${rowByText("group","Maps")}`),"The top item did not unfold at 1024");
    await choose(rowByText("group","Maps"));await until(async()=>/heading in menu column/i.test(await text()),"The Maps heading did not open at 1024");
    await delay(800);await shot("admin-categories-editor-1024.png");
    assert.equal(await evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),true,"no horizontal scroll at 1024 px");
    await send("Emulation.setDeviceMetricsOverride",{width:1366,height:768,deviceScaleFactor:1,mobile:false});
    await choose(golf);await until(()=>evaluate("!!document.getElementById('menu-link-hidden')"),"The link did not open at 1366");
    await setById("menu-en","Golf Draft");await delay(800);await shot("admin-categories-editor-1366x768.png");
    await click("Cancel");
    await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await click("Series (filters)");await click("Menu categories");await shot("admin-categories-menu-390.png");
    assert.equal(await evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),true,"no horizontal scroll at 390 px");
    await choose(item);await until(async()=>/top item in the menu bar/i.test(await text()),"The top item did not open at 390");
    await choose(rowByText("group","Maps"));await until(async()=>/heading in menu column/i.test(await text()),"The Maps heading did not open at 390");
    await delay(600);await shot("admin-categories-editor-390.png");
    assert.equal(await evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),true,"no horizontal scroll with the editor and preview at 390 px");
    await click("Series (filters)");await choose("document.querySelector('[data-category]')");await delay(600);await shot("admin-categories-series-390.png");
    await click("Accessories");await choose("document.querySelector('[data-category]')");await delay(600);await shot("admin-categories-accessories-390.png");
    assert.equal(await evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),true,"no horizontal scroll on the accessories tab at 390 px");
  }finally{await send("Emulation.clearDeviceMetricsOverride");}
}
// Task 4.2 dashboard scenario, self-contained (its own customer, product, stock and store setting, so
// CMS_SMOKE_ONLY=dashboard runs it alone): a customer places one demo order through the real checkout,
// then /admin shows Demo revenue > 0 and Revenue unchanged (0 when run alone), the order in Recent
// orders linking to its detail, its product under Best-sellers > Demo only, and the empty-range text.
// The screenshot goes to the receipt folder; CMS_SMOKE_SAVE_SHOTS=1 also copies it to the committed
// docs/design-references/dashboard.png (never by default, so a plain run leaves the tree clean).
async function dashboardScenario({pool,runtime,secret,origin,send,evaluate,navigate,text,click,staffCookieValue,receipt,alone}){
  fs.mkdirSync(receipt,{recursive:true});const shot=path.join(receipt,"dashboard.png");
  const setCookie=value=>send("Network.setCookie",{name:"grmn-auth.session_token",value,url:origin,httpOnly:true,sameSite:"Lax"});
  const signOut=()=>send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
  const dump=name=>async error=>{await writeFile(path.join(receipt,name),await text());throw error;};
  const setInput=(name,value)=>evaluate(`(()=>{const input=document.querySelector('input[name=${name}]');if(!input)throw Error('Missing input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  const setDate=(label,value)=>evaluate(`(()=>{const input=document.querySelector('input[aria-label="${label}"]');if(!input)throw Error('Missing date input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  const tile=name=>evaluate(`document.querySelector('[data-tile="${name}"] [data-tile-value]')?.innerText.trim()??""`);
  const section=name=>evaluate(`document.querySelector('section[aria-label="${name}"]')?.innerText??""`);
  // Fixture: a customer, a product with stock at the main location, and (when missing) tax and shipping.
  const customerId=randomUUID(),product=randomUUID(),variant=randomUUID();
  await pool.query("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'UI Dashboard Buyer','ui-dashboard@example.invalid','+77000000088',true)",[customerId]);
  const customerSession=await(await runtime.auth.$context).internalAdapter.createSession(customerId);
  const customerCookie=encodeURIComponent(customerSession.token+"."+createHmac("sha256",secret).update(customerSession.token).digest("base64"));
  await pool.query("INSERT INTO stock_locations(id,key,name) VALUES($1,'main','Main stock location') ON CONFLICT (key) DO NOTHING",[randomUUID()]);
  const main=(await pool.query("SELECT id FROM stock_locations WHERE key='main'")).rows[0].id;
  // Owner 2026-11-23: the fixture's page is /p/{product_code}.
  const dashCode=(await pool.query("INSERT INTO products(id,public_key,name,status) VALUES($1,'ui-dash-fixture','UI DASH FIXTURE','published') RETURNING product_code",[product])).rows[0].product_code;
  await pool.query("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,'UI-DASH-SKU','Base',true,'active')",[variant,product]);
  await pool.query("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,100000)",[randomUUID(),variant]);
  await pool.query("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[variant,main]);
  await pool.query("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,5,0,'opening','ui-dash-opening','synthetic:ui-smoke')",[randomUUID(),variant,main]);
  const previous=(await pool.query("SELECT active_tax_configuration_id AS tax,active_shipping_policy_id AS policy,payment_mode FROM store_settings WHERE id=1")).rows[0];
  let tax=previous?.tax,policy=previous?.policy;
  if(!tax){tax=randomUUID();await pool.query("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,9301,'exclusive',1200,'KZ')",[tax]);}
  if(!policy){
    policy=randomUUID();const zone=randomUUID();
    await pool.query("INSERT INTO shipping_policy_versions(id,version) VALUES($1,9301)",[policy]);
    await pool.query("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'ui-dash-zone','UI dashboard zone','[\"KZ\"]'::jsonb,true)",[zone]);
    await pool.query("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',1500)",[randomUUID(),policy,zone]);
  }
  await pool.query("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id,maintenance_mode,payment_mode) VALUES(1,$1,$2,false,'demo') ON CONFLICT (id) DO UPDATE SET active_tax_configuration_id=EXCLUDED.active_tax_configuration_id,active_shipping_policy_id=EXCLUDED.active_shipping_policy_id,maintenance_mode=false,payment_mode='demo',version=store_settings.version+1",[tax,policy]);
  await send("Emulation.setDeviceMetricsOverride",{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  try{
    // 1. One demo order through the real checkout.
    await signOut();await setCookie(customerCookie);
    await navigate("/p/"+dashCode);await until(async()=>(await text()).includes("UI DASH FIXTURE"),"Dashboard fixture product did not render");
    await until(async()=>{try{await click("Add To Cart");return true;}catch{return false;}},"Add To Cart was not clickable");
    await until(async()=>(await pool.query("SELECT 1 FROM cart_items ci JOIN carts c ON c.id=ci.cart_id WHERE c.user_id=$1 AND c.status='active' AND ci.variant_id=$2",[customerId,variant])).rowCount===1,"The dashboard fixture did not reach the account cart");
    await navigate("/cart");await until(async()=>(await text()).includes("UI DASH FIXTURE")&&/review order/i.test(await text()),"Cart with the dashboard fixture missing");
    // Kazakhstan checkout (f0df306): a saved primary address is preselected (full suite); a customer without one
    // (this block alone) types a new address, whose region follows the city.
    await until(()=>evaluate("!!document.querySelector('input[name=delivery-address]:checked')||!!document.querySelector('input[name=line1]')"),"Checkout delivery step did not load");
    // 0033: pickup and "Deliver to an address" are radios too; only a saved address brings its own details.
    if(!(await evaluate("!['new','pickup',undefined].includes(document.querySelector('input[name=delivery-address]:checked')?.value)")))
      for(const [name,value] of [["name","UI Dashboard Buyer"],["phone","+77000000088"],["city","Almaty"],["line1","UI dashboard street 4"]])await until(()=>setInput(name,value),"Could not fill "+name);
    await until(async()=>{try{await click("Review order");return true;}catch{return false;}},"Review order stayed disabled");
    await until(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Pay')"),"The demo pay button did not render").catch(dump("dashboard-checkout-body.txt"));
    await click("Pay");
    await until(async()=>/order grm-\d+ received/i.test(await text()),"The demo receipt did not render").catch(dump("dashboard-receipt-body.txt"));
    const order=await until(async()=>(await pool.query("SELECT id,order_number FROM orders WHERE user_id=$1 AND payment_mode='demo' AND payment_status='paid'",[customerId])).rows[0],"The demo order was not paid");
    // Real (live) money in the window, from the database: 0 when this block runs alone.
    const live=(await pool.query("SELECT ((SELECT COALESCE(sum(amount_minor),0) FROM payment_transactions WHERE kind='capture' AND environment='live')-(SELECT COALESCE(sum(amount_minor),0) FROM refunds WHERE status='succeeded' AND environment='live'))::text AS net")).rows[0].net;
    if(alone)assert.equal(live,"0","no real money when the block runs alone");
    // 2-3. /admin: Demo revenue > 0, Revenue is the real money (0 alone), never the two added.
    await signOut();await setCookie(staffCookieValue);
    await navigate("/admin");
    await until(async()=>/\d/.test(await tile("demo-revenue"))&&!/^$|loading/i.test(await tile("revenue")),"The revenue tiles did not load").catch(dump("dashboard-body.txt"));
    const demoValue=await tile("demo-revenue"),realValue=await tile("revenue");
    assert.ok(BigInt(demoValue.replace(/\D/g,""))>BigInt(0),"Demo revenue is greater than 0: "+demoValue);
    if(alone){
      // No real payments: the tile says so ("—" and the plain note), it does not pose a zero as data.
      assert.equal(realValue,"—","Revenue shows no amount with only a demo order");
      assert.ok((await evaluate("document.querySelector('[data-tile=\"revenue\"]').innerText")).includes("No payments in this range yet."),"Revenue says there are no payments yet");
    }else assert.equal(realValue,formatMinor(live,"KZT"),"Revenue shows only real money");
    assert.equal(await evaluate("!!document.querySelector('[data-tile=\"demo-revenue\"] [data-demo-badge]')"),true,"the Demo revenue tile carries the DEMO label");
    // 4. Recent orders: the demo order, with its DEMO label, links to its admin detail.
    const href=`/admin/orders?order=${order.id}`;
    await until(()=>evaluate(`!!document.querySelector('section[aria-label="Recent orders"] a[href="${href}"]')`),"The demo order is not in Recent orders").catch(dump("dashboard-recent-body.txt"));
    assert.equal(await evaluate(`!!document.querySelector('tr[data-order-row="${order.id}"] [data-demo-badge]')`),true,"the recent demo order carries the DEMO label");
    // 5. Best-sellers: the product is under Demo, not under Real.
    // Earlier blocks may have left real paid orders (the full run confirms a manual payment), so the Real
    // tab shows the empty text only when the database has no real sale; otherwise it lists those sales.
    const realSales=(await pool.query("SELECT count(*)::int AS n FROM orders WHERE payment_mode<>'demo' AND payment_status IN ('paid','partially_refunded','refunded') AND order_status<>'cancelled'")).rows[0].n;
    if(alone)assert.equal(realSales,0,"no real sales when the block runs alone");
    const realLoaded=async()=>realSales===0?/no sales in this date range yet/i.test(await section("Best-sellers")):await evaluate("document.querySelectorAll('[data-best-tab=\"real\"] tbody tr').length>0");
    await until(realLoaded,"Best-sellers did not load").catch(async error=>{
      await writeFile(path.join(receipt,"dashboard-best-real-section.txt"),await section("Best-sellers"));
      await writeFile(path.join(receipt,"dashboard-best-real-api.json"),String(await evaluate("(async()=>{const url=performance.getEntriesByType('resource').map(e=>e.name).filter(n=>n.includes('view=best_sellers')).pop();if(!url)return 'no best_sellers request';const r=await fetch(url,{cache:'no-store'});return url+'\\n'+r.status+' '+await r.text();})()")));
      await dump("dashboard-best-real-body.txt")(error);});
    assert.ok(!(await section("Best-sellers")).includes("UI DASH FIXTURE"),"a demo sale is not a real best-seller");
    await evaluate("[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent.trim()==='Demo').click();true");
    await until(async()=>(await section("Best-sellers")).includes("UI DASH FIXTURE")&&await evaluate("!!document.querySelector('[data-best-tab=\"demo\"] [data-demo-badge]')"),"The product is not under Best-sellers > Demo").catch(dump("dashboard-best-body.txt"));
    assert.equal(await evaluate("document.querySelectorAll('[role=alert]').length"),0,"no section reports an error");
    // With only demo money the chart opens on the Demo revenue series, which draws today's column.
    if(alone)await until(()=>evaluate("document.querySelector('section[aria-label=\"Daily revenue\"] button[aria-pressed=true]')?.textContent.trim()==='Demo revenue'&&document.querySelectorAll('section[aria-label=\"Daily revenue\"] svg path').length>0"),"The daily chart did not draw the demo series");
    const metrics=await send("Page.getLayoutMetrics");
    const image=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:true,clip:{x:0,y:0,width:1280,height:Math.ceil(metrics.cssContentSize.height),scale:1}});
    await writeFile(shot,Buffer.from(image.data,"base64"));
    if(process.env.CMS_SMOKE_SAVE_SHOTS==="1"){const kept=path.resolve("docs/design-references/dashboard.png");fs.mkdirSync(path.dirname(kept),{recursive:true});fs.copyFileSync(shot,kept);}
    // The link opens that order's detail on the orders page.
    await evaluate(`document.querySelector('section[aria-label="Recent orders"] a[href="${href}"]').click();true`);
    await until(()=>evaluate("location.pathname==='/admin/orders'"),"The recent order link did not open the orders page");
    await until(async()=>(await section("Order detail")).toUpperCase().includes(order.order_number.toUpperCase()),"The linked order detail did not open").catch(dump("dashboard-order-link-body.txt"));
    // 6. An empty date range says so plainly, with no error and no zeros posing as data.
    await navigate("/admin");await until(async()=>/\d/.test(await tile("demo-revenue")),"The dashboard did not reload");
    await setDate("To date","2020-01-01");await setDate("From date","2020-01-01");
    await until(async()=>(await section("Recent orders")).includes("No orders in this date range yet."),"The empty range did not show the empty-state text").catch(dump("dashboard-empty-body.txt"));
    await until(async()=>(await section("Orders by status")).includes("No orders in this date range yet.")&&(await section("Best-sellers")).includes("No sales in this date range yet.")&&(await section("Totals")).includes("No demo payments in this range yet."),"Not every section showed its empty state");
    assert.ok((await section("Daily revenue")).includes("No revenue in this date range yet."),"the chart says it has no data");
    assert.equal(await evaluate("document.querySelectorAll('[role=alert]').length"),0,"an empty range is not an error");
    // 7. Out-of-order responses: an older range's slow answer never lands under newer dates. Delay
    // every report response except the empty range's, pick "Last 7 days" (slow, has the order), then
    // the empty range again (fast); after the slow answers arrive the empty state must still show.
    await evaluate("(()=>{const real=window.fetch.bind(window);window.fetch=(url,init)=>{const p=real(url,init);return String(url).includes('from=2020-01-01')?p:p.then(r=>new Promise(done=>setTimeout(()=>done(r),2500)));};return true;})()");
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Last 7 days').click();true");
    await delay(100);await setDate("To date","2020-01-01");await setDate("From date","2020-01-01");
    await until(async()=>(await section("Recent orders")).includes("No orders in this date range yet."),"The empty range did not render while the older range was pending");
    await delay(4000);
    assert.ok((await section("Recent orders")).includes("No orders in this date range yet."),"a slow response for an older range replaced the newer empty range");
    assert.ok(!(await section("Best-sellers")).includes("UI DASH FIXTURE")&&(await section("Totals")).includes("No demo payments in this range yet."),"older range data leaked into the newer range");
    assert.equal(await evaluate("document.querySelectorAll('[role=alert]').length"),0,"responses of superseded ranges show no error");
  }finally{
    await send("Emulation.clearDeviceMetricsOverride");
    if(previous)await pool.query("UPDATE store_settings SET active_tax_configuration_id=$1,active_shipping_policy_id=$2,payment_mode=$3,version=version+1 WHERE id=1",[previous.tax,previous.policy,previous.payment_mode]);
  }
}
// Task 5b.1 evidence (opt-in, CMS_SMOKE_ONLY=admin-shots): the admin screens at 1440 and 390 after the
// dashboard block has placed one demo order. Files go to CMS_SMOKE_SHOTS_DIR (default: the receipt folder)
// with the CMS_SMOKE_SHOTS_PREFIX prefix ("before-" / "after-"). Checks nothing; it only takes pictures.
async function adminShotsScenario({cms,headers,send,evaluate,navigate,text,click}){
  const dir=path.resolve(process.env.CMS_SMOKE_SHOTS_DIR??receipt),prefix=process.env.CMS_SMOKE_SHOTS_PREFIX??"";
  const product=await cms.save("products",headers,variantProduct("UI-SHOT","UI SHOT VARIANTS",{options:[SIZE_OPTION(47,51)],variants:[sizeVariant("UI-SHOT",47,true),sizeVariant("UI-SHOT",51,false)]}));
  const ui=variantEditor({cms,headers,evaluate,navigate,text,click,receipt},{id:product.id,sku:"UI-SHOT",name:"UI SHOT VARIANTS"});
  const pressAt=async element=>{const {x,y}=await evaluate(`(()=>{const el=${element};if(!el)throw Error('Missing element');el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`);
    for(const type of ["mouseMoved","mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,x,y,button:"left",clickCount:1});};
  const shoot=async name=>{await evaluate("window.scrollTo(0,0);true");await delay(400);const height=await evaluate("Math.min(4000,Math.max(document.documentElement.scrollHeight,document.body.scrollHeight))");
    const width=await evaluate("window.innerWidth");const image=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:true,clip:{x:0,y:0,width,height,scale:1}});
    fs.mkdirSync(dir,{recursive:true});await writeFile(path.join(dir,`${prefix}${name}`),Buffer.from(image.data,"base64"));};
  const step=async(name,action)=>{try{await action();}catch(error){console.log(`admin-shots: ${name} incomplete (${error.message}); shot taken as is`);await shoot(name).catch(()=>{});}};
  const widths=(process.env.CMS_SMOKE_SHOTS_WIDTHS??"1440,390").split(",").map(Number);
  for(const [width,height,mobile] of [[1440,900,false],[390,844,true]].filter(([w])=>widths.includes(w))){
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile});
    try{
      await navigate("/admin");await until(async()=>/\d/.test(await evaluate(`document.querySelector('[data-tile="demo-revenue"] [data-tile-value]')?.innerText??""`)),"Dashboard did not load");
      await shoot(`dashboard-${width}.png`);
      await step(`products-selected-${width}.png`,async()=>{await navigate("/admin/products/content");await until(()=>evaluate("document.querySelectorAll('tbody tr[data-product-id] [role=checkbox]').length>=2"),"Products list did not load");
      await pressAt("document.querySelectorAll('tbody tr[data-product-id] [role=checkbox]')[0]");await pressAt("document.querySelectorAll('tbody tr[data-product-id] [role=checkbox]')[1]");
      await until(async()=>/2 products selected/.test(await text()),"Selecting 2 rows did not show the bulk bar");
      await evaluate("window.scrollTo(0,0);true");await shoot(`products-selected-${width}.png`);});
      await step(`product-variants-${width}.png`,async()=>{await ui.open();await ui.openContent(51).catch(()=>{});await shoot(`product-variants-${width}.png`);await ui.close();});
      // The queue has rendered its first response (the page is hydrated and the unfiltered list arrived), so the
      // filter change below is handled by React; then the queue must show only demo orders.
      // Dev-only: in some runs the orders page served right after /admin/products compiled never hydrated (no
      // client request at all for 90 s; see the 5b.1 fix report). That is detected (no React props on the filter
      // after 30 s), logged, and the page is reloaded once; it is not a retry of the filter.
      await navigate("/admin/orders");
      const hydrated=()=>evaluate("(()=>{const s=document.querySelector('select[aria-label=\"Payment mode filter\"]');return !!s&&Object.keys(s).some(k=>k.startsWith('__reactProps'));})()");
      if(!await until(hydrated,"not hydrated",30000).catch(()=>false)){console.log(`admin-shots: /admin/orders did not hydrate in 30 s at ${width} px; reloading once`);await send("Page.reload",{ignoreCache:true});await until(()=>evaluate("document.readyState==='complete'"),"Reload timed out");await until(hydrated,`The orders page did not hydrate at ${width} px, even after one reload`,30000).catch(async error=>{await writeFile(path.join(receipt,`admin-shots-orders-${width}.txt`),await text());throw error;});}
      await until(()=>evaluate("document.querySelectorAll('section[aria-label=\"Order board\"] li.group').length>0"),"The order board did not load").catch(async error=>{await writeFile(path.join(receipt,`admin-shots-orders-${width}.txt`),await text());throw error;});
      await evaluate(`(()=>{const select=document.querySelector('select[aria-label="Payment mode filter"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'demo');select.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
      const queue="[...document.querySelectorAll('section[aria-label=\"Order board\"] li.group')]";
      await until(()=>evaluate(`${queue}.length>0&&${queue}.every(li=>/demo/i.test(li.innerText))`),"The Demo filter did not list only demo orders").catch(async error=>{await writeFile(path.join(receipt,`admin-shots-orders-${width}.txt`),await text());throw error;});
      await evaluate("document.querySelector('section[aria-label=\"Order board\"] li.group button').click();true");
      await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Order detail\"] [data-demo-badge]')"),"Order detail did not open");
      await shoot(`orders-demo-${width}.png`);
      await navigate("/admin/settings");await until(async()=>/demo checkout/i.test(await text()),"Settings did not load");
      await shoot(`settings-payments-${width}.png`);
    }finally{await send("Emulation.clearDeviceMetricsOverride");}
  }
}
try{
  temporary=await startTemporaryPostgres();database=createDatabase(parseServerEnv({DATABASE_URL:temporary.url}));const migration=createDatabase(parseServerEnv({DATABASE_URL:temporary.url,DATABASE_POOL_MAX:"1",DATABASE_CONNECT_TIMEOUT_MS:"10000",DATABASE_STATEMENT_TIMEOUT_MS:"60000"}));try{await migrate(migration.db,{migrationsFolder:"drizzle"});}finally{await migration.close();}
  // Category pages and the header menu are taxonomy-driven: load the tree, RU/KK names and menu placements the way
  // dev:seed and scripts/ops/load-taxonomy.mjs do (owner 2026-11-22).
  await loadTaxonomy(database.pool,{assignProducts:false});
  const appPort=await port(),origin=`http://localhost:${appPort}`,secret=randomBytes(32).toString("hex");
  const config=parseAuthConfig({AUTH_ENABLED:"1",AUTH_SECRET:secret,AUTH_BASE_URL:origin,NODE_ENV:"test"});
  const runtime=createAuthFoundation({database,config}),staff=await bootstrapFirstStaff(database,{name:"Synthetic browser operator",email:"ui@example.invalid",password:randomBytes(24).toString("base64url")});
  await database.pool.query("UPDATE users SET two_factor_enabled=true WHERE id=$1",[staff.userId]);
  await database.pool.query("INSERT INTO auth_two_factors(id,user_id,secret,backup_codes,verified) VALUES($1,$2,'synthetic-proof-fixture','synthetic-proof-fixture',true)",[randomUUID(),staff.userId]);
  const session=await(await runtime.auth.$context).internalAdapter.createSession(staff.userId);
  await database.pool.query("INSERT INTO staff_session_grants(session_id,user_id,method) VALUES($1,$2,'totp')",[session.id,staff.userId]);
  const cookie=encodeURIComponent(session.token+"."+createHmac("sha256",secret).update(session.token).digest("base64"));
  const headers=new Headers({cookie:`grmn-auth.session_token=${cookie}`});
  const cms=createCMSService({pool:database.pool,authorize:async(h,p)=>{await requireStaffPrincipal(runtime,h);return requirePermission(runtime,h,p);}});
  for(let i=0;i<25;i++)await cms.save("products",headers,{name:`UI fixture ${i}`,sku:`UI-FIXTURE-${i}`,price:"123.45",status:"published",family:"Test",image:"/images/products/1228429.jpg",activities:[],level:"Entry",caseSize:"Medium"});
  await cms.saveHomepage(headers,{version:0,config:{heroBanners:[{id:"ui-hero",key:"ui",title:"UI HOMEPAGE FIXTURE",subtitle:"Disposable data",href:"/c/wearables-smartwatches",image:"/homepage/featured/holiday.jpg",active:true,order:0}],carousels:[],promoTiles:[],storyTiles:[],categoryTiles:[]}});
  fs.mkdirSync(receipt,{recursive:true});logFile=fs.openSync(path.join(receipt,"ui-next.log"),"w");
  app=spawn(process.execPath,["node_modules/next/dist/bin/next","dev",...(process.env.CMS_TEST_BUNDLER==="webpack"?["--webpack"]:[]),"--hostname","localhost","--port",String(appPort)],{windowsHide:true,detached:process.platform!=="win32",stdio:["ignore",logFile,logFile],env:{...process.env,CMS_BACKEND:"postgres",AUTH_ENABLED:"1",AUTH_SECRET:secret,AUTH_BASE_URL:origin,DATABASE_URL:temporary.url,DATABASE_CONNECT_TIMEOUT_MS:process.env.DATABASE_CONNECT_TIMEOUT_MS??"10000",NODE_ENV:"development",NEXT_TELEMETRY_DISABLED:"1",AUTH_TEST_OTP_CODE:"1234"}});
  await until(async()=>{const response=await fetch(origin+"/api/admin/products");return response.status===401;},"Next did not start",120000);
  const chromePath=process.env.CMS_TEST_CHROME??"C:/Program Files/Google/Chrome/Application/chrome.exe";assert.ok(fs.existsSync(chromePath),"Set CMS_TEST_CHROME to a Chrome executable");
  profile=await mkdtemp(path.join(root,"cms-ui-chrome-"));
  chrome=spawn(chromePath,["--headless=new",...(process.platform==="linux"&&process.env.CMS_TEST_CHROME_NO_SANDBOX==="1"?["--no-sandbox"]:[]),"--disable-gpu","--disable-extensions","--no-first-run","--no-default-browser-check","--remote-debugging-port=0",`--user-data-dir=${profile}`,"about:blank"],{windowsHide:true,detached:process.platform!=="win32",stdio:"ignore"});
  const debugPort=await until(async()=>Number((await readFile(path.join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]),"Chrome did not start");
  const target=await(await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`,{method:"PUT"})).json();
  ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  let serial=0;const pending=new Map();
  ws.addEventListener("message",event=>{const message=JSON.parse(String(event.data));if(message.id){const task=pending.get(message.id);pending.delete(message.id);if(message.error)task?.reject(Error(message.error.message));else task?.resolve(message.result);}});
  const send=(method,params={},timeout=30000)=>new Promise((resolve,reject)=>{const id=++serial;const timer=setTimeout(()=>{pending.delete(id);reject(Error(`CDP timeout: ${method}`));},timeout);pending.set(id,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{const value=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});if(value.exceptionDetails)throw Error("Browser expression failed: "+(value.exceptionDetails.exception?.description??value.exceptionDetails.text));return value.result.value;};
  // Page.navigate answers only once the dev server has compiled the route; under webpack a first compile measured
  // 3-15 s and sometimes over 30 s, so navigation gets the same 120 s budget as the dev server start.
  const navigate=async route=>{await send("Page.navigate",{url:origin+route},120000);await until(()=>evaluate("document.readyState==='complete'"),"Navigation timed out");};
  const text=()=>evaluate("document.body.innerText");
  // 0033: order rows are links now; a button with the label wins, else a link with it.
  const click=label=>evaluate(`(()=>{const find=selector=>[...document.querySelectorAll(selector)].find(b=>b.textContent.trim().includes(${JSON.stringify(label)}));const byLabel=selector=>[...document.querySelectorAll(selector)].find(b=>(b.getAttribute('aria-label')??'').startsWith(${JSON.stringify(label)}));const button=find('button')??find('main a')??byLabel('button');if(!button||button.disabled)throw Error('Missing button');button.click();return true;})()`);
  const fill=(label,value)=>evaluate(`(()=>{const label=[...document.querySelectorAll('form label')].find(l=>l.textContent.includes(${JSON.stringify(label)}));const input=label?.parentElement.querySelector('input,textarea');if(!input)throw Error('Missing input');Object.getOwnPropertyDescriptor(input.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
  await send("Network.enable");await send("Network.setCookie",{name:"grmn-auth.session_token",value:cookie,url:origin,httpOnly:true,sameSite:"Lax"});
  // The original browser smoke (Tasks 08-3.3) as one block, so CMS_SMOKE_ONLY=variant-content can skip it.
  const fullSuite=async()=>{
    let saved;
    if(process.env.CMS_SMOKE_PUBLIC_ONLY!=="1"){
    // Product admin (M3): Grouped list on /api/admin/catalog (50 per page), full-viewport ProductEditor (no <form>).
    await navigate("/admin/products");await until(async()=>(await text()).toLowerCase().includes("ui fixture")&&await evaluate("!document.querySelector('tbody .animate-pulse')"),"Product page did not load").catch(async error=>{await writeFile(path.join(receipt,"admin-products-body.txt"),await text());throw error;});
    assert.equal(await evaluate("document.querySelectorAll('tbody tr').length"),25);
    const setField=(selector,value)=>evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});if(!input)throw Error("Missing "+${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(input.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,"value").set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event("input",{bubbles:true}));return true;})()`);
    const editorOpen=()=>evaluate("!!document.querySelector('#product-editor-main')");
    await click("Add product");await until(()=>evaluate("!!document.querySelector('#product-name')"),"Product editor missing");
    await setField("#product-name","UI CREATED PRODUCT");await setField("#product-sku","UI-CREATED");await setField("#product-price","123.45");
    // New products start as drafts; publish so the storefront checks below can see it.
    await evaluate(`(()=>{const select=document.querySelector("#product-status");Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(select,"published");select.dispatchEvent(new Event("change",{bubbles:true}));return true;})()`);
    await click("Create product");await until(async()=>(await text()).includes("Saved"),"Product save failed");
    saved=(await cms.list("products",headers,{search:"UI-CREATED"})).items[0];assert.ok(saved);assert.equal(saved.price,123.45);assert.equal(saved.version,1);
    await click("Close");await until(async()=>!(await editorOpen()),"Editor did not close");
    // Search narrows a server query (debounced); the editor loads the full payload by key.
    await setField("input[aria-label='Search products']","UI-CREATED");
    await until(()=>evaluate("document.querySelectorAll('tbody tr').length===1 && document.body.innerText.includes('UI CREATED PRODUCT')"),"Server search failed");
    await click("Edit");await until(()=>evaluate("document.querySelector('#product-name')?.value==='UI CREATED PRODUCT'"),"Edit sheet missing");await setField("#product-name","UI UPDATED PRODUCT");
    await click("Accessories & compatibility");await until(()=>evaluate("!!document.querySelector('input[aria-label=\"Search products to relate\"]')"),"Related tab missing");await setField("input[aria-label='Search products to relate']","UI-FIXTURE-24");
    await until(()=>evaluate("[...document.querySelectorAll('#product-editor-main label')].some(label=>label.textContent.includes('UI fixture 24'))"),"Related-product search did not reach another list page");
    await evaluate("[...document.querySelectorAll('#product-editor-main label')].find(label=>label.textContent.includes('UI fixture 24')).querySelector('input[type=checkbox]').click();true");
    await click("Save changes");await until(async()=>(await text()).includes("Saved · version 2"),"Product update failed");
    saved=(await cms.list("products",headers,{search:"UI-CREATED"})).items[0];assert.equal(saved.version,2);assert.equal(saved.name,"UI UPDATED PRODUCT");
    const editorPayload=await(await fetch(origin+"/api/admin/catalog/products/"+encodeURIComponent(saved.id),{headers})).json();assert.equal(editorPayload.product.relations.related.length,1);
    // The document editor (RU/KZ translations, per-variant content) is /admin/products/content since the beta5 merge.
    await productsListScenario({cms,headers,send,evaluate,navigate,text});
    await navigate("/");await until(async()=>(await text()).includes("UI HOMEPAGE FIXTURE"),"Persisted homepage did not render");
    const screenshot=await send("Page.captureScreenshot",{format:"png"});await saveShot("ui-homepage.png",screenshot.data);
    await navigate(`/p/${saved.productCode}`);await until(async()=>(await text()).includes("UI UPDATED PRODUCT"),"Saved product did not render");assert.ok((await text()).includes("KZT"));
    // Final review 19: .g-btn is uppercase (garmin.com), so innerText reads "SAVE ALL CHANGES"; match the button's
    // textContent (what click() matches) instead of the rendered case.
    await navigate("/admin/homepage");await until(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Save All Changes'&&!b.disabled)"),"Homepage editor did not load").catch(async error=>{await writeFile(path.join(receipt,"admin-homepage-body.txt"),await text());throw error;});await click("Save All Changes");await until(async()=>(await cms.homepage(headers)).version===2,"Homepage UI save failed");
    // The Add buttons are server-rendered, so their text appears before hydration and a click then is lost; wait until
    // the client fetch has replaced the loading row (the screen is hydrated) before clicking.
    await navigate("/admin/blogs");await until(async()=>{const body=(await text()).toLowerCase();return body.includes("write new article")&&!body.includes("loading articles");},"Blog editor did not load");await click("Write New Article");await until(()=>evaluate("!!document.querySelector('form')"),"Blog modal missing");
    await fill("Article Title","UI ARTICLE");await fill("Summary / Excerpt","UI excerpt");await evaluate(`(()=>{const input=document.querySelector('input[aria-label="Cover picture path or URL"]');if(!input)throw Error('Missing cover input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"/images/blog/train-for-triathlon.jpg");input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    // 2026-12-08: the body is CKEditor 5 (loaded client-side); set its data and let the 300 ms change debounce report it.
    await until(()=>evaluate("!!document.querySelector('.ck-editor__editable')?.ckeditorInstance"),"Blog body editor did not load");
    // Dev mode mounts twice and the React wrapper may replace the first editor: set the data until the live editor's own
    // word count shows it.
    await until(()=>evaluate("(()=>{const editor=document.querySelector('.ck-editor__editable')?.ckeditorInstance;if(!editor||editor.state!=='ready')return false;if(!editor.getData().includes('UI persisted article body'))editor.setData('<p>UI persisted article body</p>');return document.body.innerText.includes('4 words');})()"),"Blog body editor did not take the text");await delay(1000);
    // CKEditor adds its own <form> panels (link, media) to the page: submit the article form itself.
    await evaluate("document.querySelector('form:not(.ck)').requestSubmit();true");await until(()=>evaluate("!document.querySelector('form:not(.ck)')"),"Blog UI save failed").catch(async error=>{await writeFile(path.join(receipt,"admin-blog-body.txt"),await text()+"\n---forms---\n"+await evaluate("JSON.stringify([...document.querySelectorAll('form')].map(f=>({cls:f.className,valid:f.checkValidity(),invalid:[...f.querySelectorAll(':invalid')].map(e=>e.outerHTML.slice(0,200))})))"));throw error;});
    const blog=(await cms.list("blogs",headers,{search:"UI ARTICLE"})).items[0];assert.ok(blog);await navigate("/blog/"+blog.slug);await until(async()=>(await text()).includes("UI persisted article body"),"Blog public content did not render");
    await navigate("/admin/banners");await until(async()=>{const body=(await text()).toLowerCase();return body.includes("add new banner")&&!body.includes("loading banners");},"Banner editor did not load");await click("Add New Banner");await until(()=>evaluate("!!document.querySelector('form')"),"Banner modal missing");await fill("Headline Title","UI BANNER");await evaluate("document.querySelector('form').requestSubmit();true");await until(()=>evaluate("!document.querySelector('form')"),"Banner UI save failed");
    await until(async()=>(await text()).includes("UI BANNER"),"Banner did not appear");await evaluate("window.confirm=()=>true;document.querySelector('[title=\"Delete Banner\"]').click();true");await until(async()=>{const body=(await text()).toLowerCase();return !body.includes("loading banners")&&(!body.includes("ui banner")||body.includes("archived"));},"Archived banner is indistinguishable from an editable inactive draft",10000);
    await navigate("/admin/clients");await until(()=>evaluate("!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('Add New Client')&&!b.disabled)"),"Client editor did not load");await click("Add New Client");await until(()=>evaluate("!!document.querySelector('form')"),"Client modal missing");await fill("Full Name","UI CUSTOMER");await fill("Phone Number","+77000000001");await fill("Email","");await fill("Country","KZ");await evaluate("document.querySelector('form').requestSubmit();true");await until(()=>evaluate("!document.querySelector('form')"),"Customer UI save failed");assert.equal((await cms.list("clients",headers,{search:"UI CUSTOMER"})).items[0].country,"KZ");
    // Discounts run on PostgreSQL since fef76ab: the screen loads instead of reporting it is unavailable.
    await navigate("/admin/discounts");await until(()=>evaluate("document.querySelector('main h1')?.textContent.trim()==='Discounts'"),"Discounts screen did not load");assert.equal(await evaluate("!!document.querySelector('[role=alert]')"),false,"discounts screen shows no error");
    }else{saved=await cms.save("products",headers,{name:"UI UPDATED PRODUCT",sku:"UI-CREATED",price:"123.45",status:"published",image:"/images/products/1228429.jpg"});}
    // Storefront links carry the locale prefix (/en/p/..., /kz/p/...) since the i18n change.
    const productLinks=()=>evaluate("[...document.querySelectorAll('a[href]')].filter(a=>/^(?:\\/[a-z]{2})?\\/p\\//.test(a.getAttribute('href'))).length");
    // /c pages list explicitly assigned products (M4): put every published fixture under Smartwatches.
    await database.pool.query("INSERT INTO product_categories(product_id,category_id,is_primary) SELECT p.id,c.id,true FROM products p JOIN categories c ON c.key='wearables-smartwatches' WHERE p.status='published' AND NOT EXISTS(SELECT 1 FROM product_categories pc WHERE pc.product_id=p.id)");
    await navigate("/c/wearables-smartwatches");await until(async()=>(await text()).toLowerCase().includes("ui fixture"),"Catalog did not load normalized products").catch(async error=>{await writeFile(path.join(receipt,"catalog-body.txt"),await text());await writeFile(path.join(receipt,"catalog-response.html"),await(await fetch(origin+"/c/wearables-smartwatches")).text());throw error;});assert.equal(await productLinks(),24);
    await navigate("/c/wearables-smartwatches?search=UI%20UPDATED%20PRODUCT");await until(async()=>(await text()).includes("UI UPDATED PRODUCT"),"Catalog search missed newly added product");assert.equal(await productLinks(),1);
    await navigate("/compare?selected="+saved.id+"&search=UI%20UPDATED%20PRODUCT");await until(async()=>(await text()).includes("UI UPDATED PRODUCT"),"Compare did not read normalized product");assert.match(await text(),/KZT\s?123[.,]45\b|\b123[.,]45\s?₸/);assert.ok(!(await text()).includes("Forbidden seed"));
    await navigate("/p/"+saved.productCode);await until(()=>evaluate("!!document.querySelector('script[type=\"application/ld+json\"]')"),"Product metadata missing");const structured=await evaluate("JSON.parse(document.querySelector('script[type=\"application/ld+json\"]').textContent)");
    // Owner 2026-11-23: the product page describes a ProductGroup; each variant (here the only one) carries its offer.
    assert.equal(structured["@type"],"ProductGroup");assert.equal(structured.productGroupID,saved.productCode);assert.match(String(structured.hasVariant[0].offers.price),/^123\.45$/);assert.equal(structured.hasVariant[0].offers.priceCurrency,"KZT");
    const missing=await fetch(origin+"/p/absent-fixture");assert.equal(missing.status,404);const sitemap=await(await fetch(origin+"/sitemap.xml")).text();assert.ok(sitemap.includes("/p/"+saved.productCode+"<"),"the sitemap lists /p/{code}");
    const unicode=await cms.save("blogs",headers,{title:"Қазақша UI мақала",slug:"қазақша-ui-мақала",content:"UNICODE PUBLIC BODY",status:"published",category:"Fixture"});await navigate("/blog/"+encodeURIComponent(unicode.slug));await until(async()=>(await text()).includes("UNICODE PUBLIC BODY"),"Unicode URL failed");
    await navigate("/blog?search="+encodeURIComponent("Қазақша")+"&category=Fixture");await until(async()=>(await text()).toLowerCase().includes("қазақша ui мақала"),"Blog server filters failed");assert.ok(!(await text()).includes("UI ARTICLE"));
    for(const route of ["/c/not-a-category","/c/watch-series/not-a-series","/blog?cursor=x","/blog/foo%20bar","/p/"+"x".repeat(250)]){const status=(await fetch(origin+route)).status;assert.equal(status,404,route+" returned "+status);}
    // C-b removed the cursor-paged product list from /compare, so `cursor` is no longer read there; tampered compare
    // input (unknown products, unknown SKUs, a stray cursor) is dropped and the page shows its empty state, never an error.
    {const response=await fetch(origin+"/en/compare?item=no-such-product&item=absent-fixture~NOPE&cursor=tampered");const body=await response.text();
    assert.equal(response.status,200,"tampered compare input returned "+response.status);assert.ok(body.includes("There are no products to compare yet"),"tampered compare input did not show the empty state");}
    assert.notEqual((await fetch(origin+"/x%E0%A4%A")).status,503,"malformed URL must not report an outage");
    console.log("PASS Task09 review fixes: invalid filters/cursors/keys are 404 and malformed URLs are not 503");
    console.log("PASS Task09 public catalog/filters/Compare/exact JSONLD/sitemap/404/Unicode and newly-admin-created visibility without rebuild");

    // Task 10C: the mounted account page shows only the signed-in customer's own records.
    const customerId=randomUUID();await database.pool.query("INSERT INTO users(id,name,email,phone_number,phone_number_verified) VALUES($1,'UI Account Owner','ui-owner@example.invalid','+77000000077',true)",[customerId]);
    const legacyId=randomUUID(),orderClient=await database.pool.connect();
    try{await orderClient.query("BEGIN");await orderClient.query("INSERT INTO orders(id,user_id,contact_name,contact_phone,data_quality,total_minor,payment_mode) VALUES($1,$2,'UI Account Owner','+77000000077','legacy_incomplete',4321,'legacy_unknown')",[legacyId,customerId]);await orderClient.query("INSERT INTO order_addresses(id,order_id,kind,legacy_raw) VALUES($1,$2,'legacy_unstructured','UI legacy typed address')",[randomUUID(),legacyId]);await orderClient.query("COMMIT");}catch(error){await orderClient.query("ROLLBACK");throw error;}finally{orderClient.release();}
    const legacyNumber=(await database.pool.query("SELECT order_number FROM orders WHERE id=$1",[legacyId])).rows[0].order_number;
    const low=async()=>(await text()).toLowerCase();
    await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
    await navigate("/account");await until(async()=>(await low()).includes("sign in with your phone"),"Signed-out account page did not offer phone sign-in").catch(async error=>{await writeFile(path.join(receipt,"account-body.txt"),await text());throw error;});assert.ok(!(await low()).includes("ui account owner"));
    const customerSession=await(await runtime.auth.$context).internalAdapter.createSession(customerId);
    await send("Network.setCookie",{name:"grmn-auth.session_token",value:encodeURIComponent(customerSession.token+"."+createHmac("sha256",secret).update(customerSession.token).digest("base64")),url:origin,httpOnly:true,sameSite:"Lax"});
    await navigate("/account");await until(async()=>(await low()).includes("ui account owner"),"Account page did not load the session profile");
    assert.ok(!(await low()).includes("alex rivera"));assert.ok((await low()).includes("no saved addresses"));
    await click("Add Address");await until(()=>evaluate("!!document.querySelector('form[name=address]')"),"Address form missing");
    await fill("Address Title","UI Home");await fill("City or settlement","Almaty");await fill("Street and house","UI street 10");
    await evaluate("document.querySelector('form[name=address]').requestSubmit();true");await until(()=>evaluate("!document.querySelector('form[name=address]')"),"Address save failed");
    const savedAddress=(await database.pool.query("SELECT label,line1,is_primary,phone FROM customer_addresses WHERE user_id=$1",[customerId])).rows;assert.equal(savedAddress.length,1);assert.equal(savedAddress[0].label,"UI Home");assert.equal(savedAddress[0].is_primary,true);assert.equal(savedAddress[0].phone,"+77000000077");
    await navigate("/account");await until(async()=>(await low()).includes("ui street 10"),"Saved address did not persist across reload");
    await click("Orders");await until(async()=>(await low()).includes(legacyNumber.toLowerCase()),"Owned order missing from history");assert.match(await low(),/kzt\s?43\.21\b/);
    await click(legacyNumber);await until(async()=>(await low()).includes("ui legacy typed address"),"Order detail did not load");assert.match(await low(),/subtotal\s+—/);
    assert.ok(!(await low()).includes("send reset link"));
    console.log("PASS Task10C account page: signed-out phone sign-in, session profile, address create + reload persistence, owned legacy order with missing money shown as —");

    // Task 13A: a guest's stored local cart is imported once (ids and quantities only), the server cart
    // survives a reload through its HttpOnly capability, sign-in merges it into the account cart, and the
    // wishlist persists for the session owner.
    const cartProduct=randomUUID(),cartVariant=randomUUID(),cartLocation=randomUUID();
    // Owner 2026-11-23: the fixture's page is /p/{product_code} (the column default assigns one).
    const cartCode=(await database.pool.query("INSERT INTO products(id,public_key,name,status) VALUES($1,'ui-cart-fixture','UI CART FIXTURE','published') RETURNING product_code",[cartProduct])).rows[0].product_code;
    await database.pool.query("INSERT INTO product_variants(id,product_id,sku,name,is_default,status) VALUES($1,$2,'UI-CART-SKU','Base',true,'active')",[cartVariant,cartProduct]);
    await database.pool.query("INSERT INTO prices(id,variant_id,amount_minor) VALUES($1,$2,250000)",[randomUUID(),cartVariant]);
    await database.pool.query("INSERT INTO stock_locations(id,key,name) VALUES($1,'ui-cart-stock','UI cart stock')",[cartLocation]);
    await database.pool.query("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2)",[cartVariant,cartLocation]);
    await database.pool.query("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,10,0,'opening','ui-cart-opening','synthetic:ui-smoke')",[randomUUID(),cartVariant,cartLocation]);
    await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
    // The stored cart is written from a same-origin page without the cart provider (robots.txt): written on a store
    // page, that page's own first sync could still pick it up and import it while the next page imports it again.
    await navigate("/robots.txt");
    await evaluate(`localStorage.setItem("garmin-clone-cart",JSON.stringify([{id:"ui-cart-fixture",name:"Forged name",price:1,qty:2}]));true`);
    // Task 21B: reload and let THIS page import the stored cart before moving on. Navigating away while the
    // first page's sync is still in flight (a slow first dev compile) abandoned its import half-way, and the
    // next page imported again into a second guest cart: a test race, not an application path.
    await navigate("/c/wearables-smartwatches");
    await until(()=>evaluate("localStorage.getItem('garmin-clone-cart')===null"),"The stored local cart was not imported");
    await navigate("/p/"+cartCode);await until(async()=>(await text()).includes("UI CART FIXTURE"),"Cart fixture product did not render");
    // A click on the server-rendered button before hydration is lost (the cart then stays at 2): wait for React first.
    await until(()=>evaluate("(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().includes('Add To Cart'));return !!b&&!b.disabled&&Object.keys(b).some(k=>k.startsWith('__reactProps'));})()"),"Add To Cart did not hydrate");
    await click("Add To Cart");
    await until(async()=>(await database.pool.query("SELECT ci.quantity FROM cart_items ci JOIN carts c ON c.id=ci.cart_id WHERE c.status='active' AND c.user_id IS NULL AND ci.variant_id=$1",[cartVariant])).rows[0]?.quantity===3,"Guest server cart did not hold the imported and added quantity").catch(async error=>{await writeFile(path.join(receipt,"cart-quantity.json"),JSON.stringify((await database.pool.query("SELECT c.id,c.status,c.user_id,c.created_at,ci.quantity,ci.updated_at FROM cart_items ci JOIN carts c ON c.id=ci.cart_id WHERE ci.variant_id=$1 ORDER BY c.created_at",[cartVariant])).rows,null,1));throw error;});
    const guestCookie=(await send("Network.getCookies",{urls:[origin+"/api/cart"]})).cookies.find(c=>c.name==="grmn-cart");assert.ok(guestCookie?.httpOnly,"guest cart capability must be HttpOnly");
    await navigate("/cart");await until(async()=>(await text()).includes("UI CART FIXTURE"),"Cart page did not show the server cart");
    assert.match(await text(),/KZT\s?7[\s ,.]?500[.,]00/);assert.ok(!(await text()).includes("Forged name"));
    await navigate("/cart");await until(async()=>(await text()).includes("UI CART FIXTURE"),"Server cart did not persist across reload");
    // Since the Kazakhstan checkout (f0df306) "Review order" is enabled and asks for the missing delivery details on click.
    await until(()=>evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Review order')?.disabled===false"),"the server checkout panel is offered (Task 14A)");
    await click("Review order");await until(()=>evaluate("!!document.querySelector('aside [role=alert]')"),"Review without delivery details did not ask for them");
    assert.ok(!(await text()).includes("Total payable"),"no quote without delivery details");
    await send("Network.setCookie",{name:"grmn-auth.session_token",value:encodeURIComponent(customerSession.token+"."+createHmac("sha256",secret).update(customerSession.token).digest("base64")),url:origin,httpOnly:true,sameSite:"Lax"});
    await navigate("/cart");
    await until(async()=>(await database.pool.query("SELECT ci.quantity FROM cart_items ci JOIN carts c ON c.id=ci.cart_id WHERE c.user_id=$1 AND c.status='active' AND ci.variant_id=$2",[customerId,cartVariant])).rows[0]?.quantity===3,"Sign-in did not merge the guest cart into the account cart");
    assert.equal((await database.pool.query("SELECT count(*)::int AS n FROM carts WHERE user_id IS NULL AND status='active' AND id IN (SELECT cart_id FROM cart_items WHERE variant_id=$1)",[cartVariant])).rows[0].n,0,"the guest cart is retired after the merge");
    await until(async()=>(await text()).includes("UI CART FIXTURE"),"Merged account cart did not render");
    await navigate("/p/"+cartCode);await until(async()=>{try{await click("Save to Wishlist");return true;}catch{return false;}},"Save to Wishlist missing");
    await until(()=>evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Saved to Wishlist'))"),"Wishlist save failed");
    await navigate("/account");await until(async()=>(await low()).includes("ui account owner"),"Account page did not reload");await click("Wishlist");
    await until(async()=>(await text()).includes("UI CART FIXTURE"),"Saved product missing from the wishlist tab");
    console.log("PASS Task13A cart: one-time local import, guest server cart persisted across reload via HttpOnly capability, sign-in merge, checkout panel offered, wishlist save and list");

    // Task 14A: the signed-in customer checks out the merged account cart: server quote in KZT, one
    // idempotent pending demo order, the cart converted on the server, and a receipt that never says paid.
    await database.pool.query("INSERT INTO stock_locations(id,key,name) VALUES($1,'main','Main stock location') ON CONFLICT (key) DO NOTHING",[randomUUID()]);
    const mainStock=(await database.pool.query("SELECT id FROM stock_locations WHERE key='main'")).rows[0].id;
    await database.pool.query("INSERT INTO inventory_balances(variant_id,location_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[cartVariant,mainStock]);
    await database.pool.query("INSERT INTO stock_movements(id,variant_id,location_id,delta_on_hand,delta_reserved,reason,dedupe_key,source_reference) VALUES($1,$2,$3,5,0,'opening','ui-cart-opening-main','synthetic:ui-smoke')",[randomUUID(),cartVariant,mainStock]);
    const uiTax=randomUUID(),uiPolicy=randomUUID(),uiZone=randomUUID();
    await database.pool.query("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,9101,'exclusive',1200,'KZ')",[uiTax]);
    await database.pool.query("INSERT INTO shipping_policy_versions(id,version) VALUES($1,9101)",[uiPolicy]);
    await database.pool.query("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'ui-smoke-zone','UI zone','[\"KZ\"]'::jsonb,true)",[uiZone]);
    await database.pool.query("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',1500)",[randomUUID(),uiPolicy,uiZone]);
    await database.pool.query("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id,maintenance_mode,payment_mode) VALUES(1,$1,$2,false,'live') ON CONFLICT (id) DO UPDATE SET active_tax_configuration_id=EXCLUDED.active_tax_configuration_id,active_shipping_policy_id=EXCLUDED.active_shipping_policy_id,maintenance_mode=false,payment_mode='live',version=store_settings.version+1",[uiTax,uiPolicy]);
    const setInput=(name,value)=>evaluate(`(()=>{const input=document.querySelector('input[name=${name}],textarea[name=${name}]');if(!input)throw Error('Missing input');Object.getOwnPropertyDescriptor(input.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    // O07: staff edit the manual payment instructions in admin settings (settings:write, fresh MFA).
    const staffCookie=()=>send("Network.setCookie",{name:"grmn-auth.session_token",value:cookie,url:origin,httpOnly:true,sameSite:"Lax"});
    const customerCookie=encodeURIComponent(customerSession.token+"."+createHmac("sha256",secret).update(customerSession.token).digest("base64"));
    const instructions="UI SMOKE KASPI +7 700 000 00 00. Put the order number in the reference.";
    await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});await staffCookie();
    await navigate("/admin/settings");await until(async()=>/manual payment/i.test(await text()),"The settings page did not offer manual payment").catch(async error=>{await writeFile(path.join(receipt,"admin-settings-body.txt"),await text());throw error;});
    await until(()=>setInput("manualPaymentInstructions",instructions),"Could not fill the payment instructions");
    await click("Save payment instructions");await until(async()=>/payment instructions saved/i.test(await text()),"The payment instructions were not saved");
    assert.equal((await database.pool.query("SELECT manual_payment_instructions FROM store_settings WHERE id=1")).rows[0].manual_payment_instructions,instructions);
    await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
    await send("Network.setCookie",{name:"grmn-auth.session_token",value:customerCookie,url:origin,httpOnly:true,sameSite:"Lax"});
    await navigate("/cart");await until(async()=>/review order/i.test(await text()),"Checkout panel missing");
    // Since the Kazakhstan checkout (f0df306) a signed-in customer's saved primary address (UI Home, created on the
    // account page above) is preselected, so the contact and address fields are not shown.
    await until(()=>evaluate("document.querySelector('input[name=delivery-address]:checked')?.closest('label')?.textContent.includes('UI Home')"),"The saved primary address was not preselected");
    await until(async()=>{try{await click("Review order");return true;}catch{return false;}},"Review order stayed disabled");
    await until(async()=>/total payable/i.test(await text()),"The server quote did not render");
    assert.match(await text(),/KZT\s?8[\s ,.]?415[.,]00/,"7 500 KZT goods + 12% tax + 15 KZT shipping, all computed on the server");
    await click("Place order");
    await until(async()=>/order grm-\d+ received/i.test(await text()),"The order receipt did not render").catch(async error=>{await writeFile(path.join(receipt,"checkout-body.txt"),await text());throw error;});
    // O07: the receipt says awaiting payment, shows the KZT total and the staff-edited instructions.
    await until(async()=>(await text()).includes(instructions),"The receipt did not show the payment instructions").catch(async error=>{await writeFile(path.join(receipt,"receipt-body.txt"),await text());throw error;});
    assert.match(await text(),/awaiting payment/i);assert.match(await text(),/how to pay/i);assert.match(await text(),/KZT\s?8[\s ,.]?415[.,]00/);
    assert.match(await text(),/not paid/i);assert.ok(!/thank you for your order/i.test(await text()));
    const placedOrders=(await database.pool.query("SELECT id,order_number,order_status,payment_status,payment_mode,total_minor::text AS total FROM orders WHERE user_id=$1 AND checkout_attempt_id IS NOT NULL",[customerId])).rows;
    assert.equal(placedOrders.length,1,"exactly one order");assert.deepEqual({...placedOrders[0],id:undefined,order_number:undefined},{id:undefined,order_number:undefined,order_status:"pending_payment",payment_status:"unpaid",payment_mode:"live",total:"841500"});
    assert.equal((await database.pool.query("SELECT provider FROM payment_attempts WHERE order_id=$1",[placedOrders[0].id])).rows[0].provider,"manual","real checkout uses the manual adapter");
    assert.ok((await text()).toUpperCase().includes(placedOrders[0].order_number.toUpperCase()));
    assert.equal((await database.pool.query("SELECT count(*)::int AS n FROM carts WHERE user_id=$1 AND status='converted'",[customerId])).rows[0].n,1,"the server converted the cart");
    await navigate("/cart");await until(async()=>/your cart is empty/i.test(await text()),"The converted cart still shows lines");
    console.log("PASS Task14A checkout: server KZT quote, one idempotent pending manual-payment order, server-side cart conversion, awaiting-payment receipt with staff-edited instructions");

    // Task 16A: in PostgreSQL mode the admin orders page is the fulfillment screen. The unpaid
    // order is listed with its real timeline and cannot ship (no shipment form).
    await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
    await send("Network.setCookie",{name:"grmn-auth.session_token",value:cookie,url:origin,httpOnly:true,sameSite:"Lax"});
    await navigate("/admin/orders");
    await until(async()=>(await text()).toUpperCase().includes(placedOrders[0].order_number.toUpperCase()),"The fulfillment queue did not list the placed order").catch(async error=>{await writeFile(path.join(receipt,"admin-orders-body.txt"),await text());throw error;});
    await evaluate(`(()=>{const button=[...document.querySelectorAll('section[aria-label="Order board"] li.group button')].find(b=>b.textContent.toUpperCase().includes(${JSON.stringify(placedOrders[0].order_number.toUpperCase())}));button.click();return true;})()`);
    await until(async()=>/not paid yet: the order can be packed once the payment arrives/i.test(await text()),"The unpaid order did not show as not packable");
    assert.ok(await evaluate(`[...document.querySelectorAll('section[aria-label="Order board"] li.group')].some(li=>li.innerText.toUpperCase().includes(${JSON.stringify(placedOrders[0].order_number.toUpperCase())})&&!!li.querySelector('[data-payment-pill="awaiting"]'))`),"the unpaid card shows Awaiting payment");
    // Plan 2026-12-06 M7: event codes are shown by their translated label ("order.placed" → "Order placed").
    assert.ok(/Order placed/.test(await text()),"the timeline shows the recorded order.placed event");
    assert.equal(await evaluate("!!document.querySelector('section[aria-label=\"Pack order\"]')"),false,"an unpaid order offers no pack panel");
    console.log("PASS Task16A fulfillment: PostgreSQL admin orders queue, real timeline, unpaid order refused for shipping");

    // O07 (Task 21C): staff confirm the manual payment from the admin order page; the purchase reaches
    // "paid" through the 14B capture path and the order can ship. MFA must be fresh (15 minutes).
    await database.pool.query("UPDATE staff_session_grants SET verified_at=now() WHERE session_id=$1",[session.id]);
    const paymentReference="UI-KASPI-"+randomUUID().slice(0,8).toUpperCase();
    await until(async()=>/confirm payment/i.test(await text()),"The admin order page offered no payment confirmation").catch(async error=>{await writeFile(path.join(receipt,"admin-confirm-body.txt"),await text());throw error;});
    await until(()=>setInput("paymentReference",paymentReference),"Could not fill the payment reference");
    assert.equal(await evaluate("document.querySelector('input[name=paymentAmount]').value"),"","the amount received is typed by staff, never prefilled (review I1)");
    await until(()=>setInput("paymentAmount","8415.00"),"Could not fill the amount received");
    await click("Confirm payment");
    await until(async()=>(await text()).includes(paymentReference)&&/confirmed/i.test(await text()),"The confirmation did not show on the order page").catch(async error=>{await writeFile(path.join(receipt,"admin-confirmed-body.txt"),await text());throw error;});
    const paidOrder=(await database.pool.query("SELECT order_status,payment_status FROM orders WHERE id=$1",[placedOrders[0].id])).rows[0];
    assert.deepEqual(paidOrder,{order_status:"confirmed",payment_status:"paid"},"the purchase reached paid");
    const captureFact=(await database.pool.query("SELECT provider,kind,external_id,amount_minor::text AS amount FROM payment_transactions WHERE order_id=$1",[placedOrders[0].id])).rows;
    assert.deepEqual(captureFact,[{provider:"manual",kind:"capture",external_id:paymentReference,amount:"841500"}]);
    assert.equal((await database.pool.query("SELECT count(*)::int AS n FROM audit_events WHERE action='payment.manually_confirmed' AND target_id=$1",[placedOrders[0].id])).rows[0].n,1);
    await until(()=>evaluate("!!document.querySelector('section[aria-label=\"Pack order\"]')"),"A paid order offered no pack panel");
    const customerStatus=await(await fetch(origin+"/api/cart/checkout/status",{method:"POST",headers:{cookie:"grmn-auth.session_token="+customerCookie,origin,"content-type":"application/json"},body:JSON.stringify({orderId:placedOrders[0].id})})).json();
    assert.equal(customerStatus.paymentStatus,"paid",JSON.stringify(customerStatus));assert.equal(customerStatus.paymentInstructions,null);
    console.log("PASS O07 manual payment: staff-edited instructions on the receipt, admin confirmation with method and reference, order paid through the capture path and shippable");

    // Task 3.3: demo checkout end to end (an independent block).
    await demoOrderScenario({pool:database.pool,origin,send,evaluate,navigate,text,click,setInput,until,staffCookie,customerId,liveOrderNumber:placedOrders[0].order_number,receipt,
      customerCookie:()=>send("Network.setCookie",{name:"grmn-auth.session_token",value:customerCookie,url:origin,httpOnly:true,sameSite:"Lax"})});
    console.log("PASS Task3.3 demo checkout: Pay with one neutral no-payment line and no demo wording, a setting change between review and pay refetches the method both ways, candy-blue dot on the receipt and in the account, admin Demo filter with Demo tags, packed with a serial, shipped and delivered on the board");
  };
  const onlyAdminShots=process.env.CMS_SMOKE_ONLY==="admin-shots",onlyVariantContent=process.env.CMS_SMOKE_ONLY==="variant-content",onlyVariantSwitch=process.env.CMS_SMOKE_ONLY==="variant-switch",onlyDashboard=process.env.CMS_SMOKE_ONLY==="dashboard"||onlyAdminShots,onlyCompare=process.env.CMS_SMOKE_ONLY==="compare",onlyCategories=process.env.CMS_SMOKE_ONLY==="categories";
  const onlyHomepageArchive=process.env.CMS_SMOKE_ONLY==="homepage-archive";
  const onlyVariantDelete=process.env.CMS_SMOKE_ONLY==="variant-delete";
  const onlyImageResize=process.env.CMS_SMOKE_ONLY==="image-resize";
  const onlyEmbedLayout=process.env.CMS_SMOKE_ONLY==="embed-layout";
  const onlyPluginPack=process.env.CMS_SMOKE_ONLY==="plugin-pack";
  const onlySearchWords=process.env.CMS_SMOKE_ONLY==="search-words";
  const onlyVariantPhotos=process.env.CMS_SMOKE_ONLY==="variant-photos";
  const onlyTraffic=process.env.CMS_SMOKE_ONLY==="traffic";
  const onlyOrders=process.env.CMS_SMOKE_ONLY==="orders";
  const onlyDiscountsAdmin=process.env.CMS_SMOKE_ONLY==="discounts-admin";
  const onlyDiscountsCheckout=process.env.CMS_SMOKE_ONLY==="discounts";
  const onlyDelivery=process.env.CMS_SMOKE_ONLY==="delivery";
  if(onlyDelivery){
    await deliverySettingsScenario({pool:database.pool,send,evaluate,navigate,text,receipt});
    console.log("PASS delivery: Settings ▸ Delivery shows the fee; ticking free delivery and saving 30 000 ₸ stores 3000000 tiyn and reloads; unticking turns it off; screenshot saved");
    console.log("Browser smoke passed (CMS_SMOKE_ONLY=delivery): only the delivery block ran.");
  }
  if(onlyDiscountsCheckout){
    await discountsCheckoutScenario({pool:database.pool,runtime,secret,origin,send,evaluate,navigate,text,click,staffCookieValue:cookie,receipt});
    console.log("PASS discounts: 5% campaign on the product page (struck base price, −5% badge) and in the cart; checkout names the campaign; WEAK8 refused with both amounts; CODE20X (only for this customer) replaces the campaign; WEAK8 afterwards keeps CODE20X; the order records CODE20X; Report counts it");
    console.log("Browser smoke passed (CMS_SMOKE_ONLY=discounts): only the discounts checkout block ran.");
  }
  if(onlyDiscountsAdmin){
    await discountsAdminScenario({cms,pool:database.pool,origin,send,evaluate,navigate,text,headers,staffCookieValue:cookie,receipt});
    console.log("PASS discounts-admin: SPRING5 5% on a whole product and CODE20 fixed 20 000 KZT on one of two SKUs, not combinable, only for a customer found by search; both reload with their targets; Report renders; manual group VIP with the customer added by hand; screenshots saved");
    console.log("Browser smoke passed (CMS_SMOKE_ONLY=discounts-admin): only the discounts admin block ran.");
  }
  if(onlyOrders){
    await ordersBoardScenario({database,runtime,secret,origin,send,evaluate,navigate,text,staffCookieValue:cookie,receipt});
    console.log("PASS orders: three demo orders under New with Paid pills; packed from the card with a watch serial and a band tick, shipped and delivered on the board; serial stored and found by search; List, Archive and mobile board render");
    console.log("Browser smoke passed (CMS_SMOKE_ONLY=orders): only the orders block ran.");
  }
  if(onlyTraffic){
    await trafficScenario({pool:database.pool,origin,send,evaluate,navigate,text,staffCookieValue:cookie,receipt});
    console.log("PASS traffic: campaign link built in admin, visitor click recorded under Instagram ▸ story ▸ smoke-test, product view with its id and a client-side navigation in the same visit, cookie notice once, staff browsing not counted; Traffic and Campaign links show it");
    console.log("Browser smoke passed (CMS_SMOKE_ONLY=traffic): only the traffic block ran.");
  }
  if(onlyImageResize){
    await imageResizeScenario({cms,headers,send,evaluate,navigate,text,click,receipt});
    console.log("PASS image-resize: overview editor handle drag + 50% preset, saved as figure width:50%, kept on reopening, storefront 50% of the column; blog article 40% centred, blog editor reads it and saves 75%");
  }
  if(onlyEmbedLayout){
    await embedLayoutScenario({cms,headers,send,evaluate,navigate,text,click,receipt});
    console.log("PASS embed-layout: overview editor reads alignment, layout table and HTML block; alignRight + new YouTube HTML block saved (script, position and handlers dropped); storefront float right, columns side by side, styled block, phone stacked; blog article float left + layout table, blog editor reads both");
  }
  if(onlyPluginPack){
    await pluginPackScenario({cms,headers,send,evaluate,navigate,text,click,receipt});
    console.log("PASS plugin-pack: toolbar has find/replace, show blocks, full screen, style, alignment, indent, code block; minimap shown; alignment/indent/underline/strike/code/sup/style/language/replace/code block/table properties/caption/column widths applied, @ product link picked from the list, Markdown paste formatted; saved and stored; storefront styles on computer, no sideways scroll on a phone; editor reads it back");
  }
  if(onlyVariantDelete){
    await variantDeleteScenario({cms,headers,send,evaluate,navigate,text,click,receipt});
    console.log("PASS variant-delete: bin on every variant row, the Gray variant removed and saved, its colour pruned, default kept");
    console.log("Browser smoke passed (CMS_SMOKE_ONLY=variant-delete): only the variant delete block ran.");
  }
  if(onlySearchWords){
    await searchWordsScenario({cms,headers,pool:database.pool,send,evaluate,navigate,text,click,receipt});
    console.log("PASS search-words: stored EN words shown, RU words typed and saved as a cleaned list, shown again after reopening; Generate present (not called)");
    console.log("Browser smoke passed (CMS_SMOKE_ONLY=search-words): only the search words block ran.");
  }
  if(onlyVariantPhotos){
    await variantPhotosScenario({cms,headers,send,evaluate,navigate,text,click,receipt});
    console.log("PASS variant-photos: Upload from PC in the 51 mm photo panel adds the photo to the gallery and to 51 mm only; kept after save and reopen; Photos ▸ Groups lists it under 51 mm, not under Shared / no variant; toggle off restores the grid");
    console.log("Browser smoke passed (CMS_SMOKE_ONLY=variant-photos): only the variant photos block ran.");
  }
  if(onlyCategories){
    await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
    await send("Network.setCookie",{name:"grmn-auth.session_token",value:cookie,url:origin,httpOnly:true,sameSite:"Lax"});
    await categoriesScenario({pool:database.pool,send,evaluate,navigate,text,click,receipt});
    console.log("PASS categories: subcategory created with a Russian name shows in the /ru menu, hidden and gone from the menu, deleted with the bin; square status badge; no horizontal scroll at 390 px");
    console.log("Browser smoke passed (CMS_SMOKE_ONLY=categories): only the categories block ran.");
  }
  if(!onlyImageResize&&!onlyEmbedLayout&&!onlyPluginPack&&!onlyCategories&&!onlyDelivery&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout&&!onlyHomepageArchive&&!onlyVariantDelete&&!onlySearchWords&&!onlyVariantPhotos&&!onlyVariantContent&&!onlyVariantSwitch&&!onlyDashboard&&!onlyCompare)await fullSuite();

  if(!onlyImageResize&&!onlyEmbedLayout&&!onlyPluginPack&&!onlyCategories&&!onlyDelivery&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout&&!onlyHomepageArchive&&!onlyVariantDelete&&!onlySearchWords&&!onlyVariantPhotos&&!onlyVariantSwitch&&!onlyDashboard&&!onlyCompare){
  // Task 2.3: per-variant content in the product editor (independent blocks; staff session).
  await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
  await send("Network.setCookie",{name:"grmn-auth.session_token",value:cookie,url:origin,httpOnly:true,sameSite:"Lax"});
  const variantContext={cms,headers,send,evaluate,navigate,text,click,receipt,
    shot:async name=>{const image=await send("Page.captureScreenshot",{format:"png"});await saveShot(name,image.data);}};
  await variantContentScenario(variantContext);
  console.log("PASS Task2.3 variant content: 51 mm Own specs copied from the product, one value changed and saved, kept after reopening while 47 mm inherits, Same as product removes the override; the Content column is not cut off at 1440 px");
  await variantGroupsScenario(variantContext);
  console.log("PASS Task2.3 grouped specs: the shared section editor on the product tab, Own copies the sections with titles, a renamed title is kept after save and reopen");
  await singleVariantOverrideScenario(variantContext);
  console.log("PASS Task2.3 single variant: an earlier override is shown and reset, its translated block is removed, the one-variant note returns");
  }

  // Task 2.4: the storefront variant switch (independent block: its own published product).
  if(!onlyImageResize&&!onlyEmbedLayout&&!onlyPluginPack&&!onlyCategories&&!onlyDelivery&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout&&!onlyHomepageArchive&&!onlyVariantDelete&&!onlySearchWords&&!onlyVariantPhotos&&!onlyVariantContent&&!onlyDashboard&&!onlyCompare){
    await variantSwitchScenario({cms,headers,origin,send,evaluate,navigate,text,receipt});
    console.log("PASS Task2.4 variant switch: 47 -> 51 mm swaps Specs, In the box and Overview with no document navigation, address moves to /p/{code}/{sku}, reload and server render show 51 mm, own canonical, unknown SKU 404");
  }

  // Task C-e: the compare flow (an independent block: its own published products; CMS_SMOKE_ONLY=compare runs only this).
  if(!onlyImageResize&&!onlyEmbedLayout&&!onlyPluginPack&&!onlyCategories&&!onlyDelivery&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout&&!onlyHomepageArchive&&!onlyVariantDelete&&!onlySearchWords&&!onlyVariantPhotos&&!onlyVariantContent&&!onlyVariantSwitch&&!onlyDashboard){
    await compareScenario({cms,headers,send,evaluate,navigate,text,receipt});
    console.log("PASS C-e compare: catalogue compare mode, 2 cards added (aria-pressed, 2 slots, Compare disabled at 1), kept on reload; comparison with grouped specs and an empty cell; 47 -> 51 mm changes specs, price and URL item with no document load; only differences with diff=1 across a reload; group collapse; compact bar on scroll; column removal; PDP adds the 51 mm SKU; /ru/compare Russian headings with no hydration warning; Z to A sort");
  }

  // Task 4.2: the PostgreSQL dashboard (an independent block; CMS_SMOKE_ONLY=dashboard runs only this).
  if(!onlyImageResize&&!onlyEmbedLayout&&!onlyPluginPack&&!onlyCategories&&!onlyDelivery&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout&&!onlyHomepageArchive&&!onlyVariantDelete&&!onlySearchWords&&!onlyVariantPhotos&&!onlyVariantContent&&!onlyVariantSwitch&&!onlyCompare){await dashboardScenario({pool:database.pool,runtime,secret,origin,send,evaluate,navigate,text,click,staffCookieValue:cookie,receipt,alone:onlyDashboard});
  console.log("PASS Task4.2 dashboard: one demo order via checkout; Demo revenue > 0 and Revenue only real money, the order in Recent orders linking to its detail, its product under Best-sellers > Demo only, empty range says so; screenshot saved");}
  // Owner 2026-11-22: Admin ▸ Categories (also CMS_SMOKE_ONLY=categories, above).
  if(!onlyImageResize&&!onlyEmbedLayout&&!onlyPluginPack&&!onlyCategories&&!onlyDelivery&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout&&!onlyHomepageArchive&&!onlyVariantDelete&&!onlySearchWords&&!onlyVariantPhotos&&!onlyVariantContent&&!onlyVariantSwitch&&!onlyDashboard&&!onlyCompare){
    await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
    await send("Network.setCookie",{name:"grmn-auth.session_token",value:cookie,url:origin,httpOnly:true,sameSite:"Lax"});
    await categoriesScenario({pool:database.pool,send,evaluate,navigate,text,click,receipt});
    console.log("PASS categories: subcategory created with a Russian name shows in the /ru menu, hidden and gone from the menu, deleted with the bin; square status badge; no horizontal scroll at 390 px");
  }
  // Owner 2026-11-27: Settings ▸ Delivery (also CMS_SMOKE_ONLY=delivery).
  if(!process.env.CMS_SMOKE_ONLY)await deliverySettingsScenario({pool:database.pool,send,evaluate,navigate,text,receipt});
  // Owner 2026-11-23: homepage archive / delete / PC upload / merged card (also CMS_SMOKE_ONLY=homepage-archive).
  if(!onlyImageResize&&!onlyEmbedLayout&&!onlyPluginPack&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout&&(onlyHomepageArchive||(!onlyVariantDelete&&!onlySearchWords&&!onlyVariantPhotos&&!onlyCategories&&!onlyDelivery&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout&&!onlyVariantContent&&!onlyVariantSwitch&&!onlyDashboard&&!onlyCompare&&!onlyAdminShots))){
    await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
    await send("Network.setCookie",{name:"grmn-auth.session_token",value:cookie,url:origin,httpOnly:true,sameSite:"Lax"});
    await homepageArchiveScenario({cms,headers,origin,send,evaluate,navigate,text,click,receipt});
    console.log("PASS homepage-archive: banner and category tile archived, card deleted, banner image uploaded from the PC (non-image refused with an error), storefront hides archived entries and shows the merged card price and button, Restore brings the banner back; no horizontal scroll at 390 px");
  }
  // Owner 2026-11-25: traffic analytics (also CMS_SMOKE_ONLY=traffic, above).
  if(!onlyImageResize&&!onlyEmbedLayout&&!onlyPluginPack&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout&&!onlyVariantDelete&&!onlySearchWords&&!onlyVariantPhotos&&!onlyCategories&&!onlyDelivery&&!onlyHomepageArchive&&!onlyVariantContent&&!onlyVariantSwitch&&!onlyDashboard&&!onlyCompare&&!onlyAdminShots){
    await trafficScenario({pool:database.pool,origin,send,evaluate,navigate,text,staffCookieValue:cookie,receipt});
    console.log("PASS traffic: campaign link click attributed to Instagram ▸ story ▸ smoke-test, product view and client-side navigation in one visit, staff excluded");
  }
  // Smart search M2: Search words tab (also CMS_SMOKE_ONLY=search-words, above). Last, so its fixture product does not
  // change the product list counts the full suite checks.
  if(!process.env.CMS_SMOKE_ONLY){
    await send("Network.deleteCookies",{name:"grmn-auth.session_token",url:origin});
    await send("Network.setCookie",{name:"grmn-auth.session_token",value:cookie,url:origin,httpOnly:true,sameSite:"Lax"});
    await searchWordsScenario({cms,headers,pool:database.pool,send,evaluate,navigate,text,click,receipt});
    console.log("PASS search-words: stored EN words shown, RU words typed and saved as a cleaned list, shown again after reopening; Generate present (not called)");
  }
  if(onlyAdminShots){await adminShotsScenario({cms,headers,send,evaluate,navigate,text,click});console.log("Admin screenshots saved (CMS_SMOKE_ONLY=admin-shots).");}

  assert.equal(hash(),before,"Task08 must not write the JSON source");
  if(onlyHomepageArchive)console.log("Browser smoke passed (CMS_SMOKE_ONLY=homepage-archive): only the homepage archive block ran.");
  else if(onlyVariantDelete||onlyVariantPhotos||onlySearchWords||onlyImageResize){}
  else if(!onlyImageResize&&!onlyEmbedLayout&&!onlyPluginPack&&!onlyCategories&&!onlyDelivery&&!onlyTraffic&&!onlyOrders&&!onlyDiscountsAdmin&&!onlyDiscountsCheckout)console.log(onlyCompare
    ?"Browser smoke passed (CMS_SMOKE_ONLY=compare): only the C-e compare block ran; the rest of the suite was skipped."
    :onlyDashboard
    ?"Browser smoke passed (CMS_SMOKE_ONLY=dashboard): only the Task 4.2 dashboard block ran; the rest of the suite was skipped."
    :onlyVariantSwitch
    ?"Browser smoke passed (CMS_SMOKE_ONLY=variant-switch): only the Task 2.4 variant switch block ran; the rest of the suite was skipped."
    :onlyVariantContent
    ?"Browser smoke passed (CMS_SMOKE_ONLY=variant-content): only the Task 2.3 variant content blocks ran; the rest of the suite was skipped."
    :"Browser smoke passed: 20/5 cursor pages, server search, versioned product create/update, homepage editor save/render, article create/public render, banner create/archive, provisional customer create, KZT rendering and unchanged source bytes.");
}finally{
  ws?.close();
  for(const child of [chrome,app])if(child?.pid){
    if(process.platform==="win32"){try{await execute("taskkill",["/PID",String(child.pid),"/T","/F"],{windowsHide:true});}catch{child.kill();}}
    else{try{process.kill(-child.pid,"SIGKILL");}catch{child.kill("SIGKILL");}}
  }
  if(logFile!==undefined)fs.closeSync(logFile);
  if(profile){assert.ok(path.resolve(profile).startsWith(root+path.sep));await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
  try{await database?.close();}finally{await temporary?.stop();}
}