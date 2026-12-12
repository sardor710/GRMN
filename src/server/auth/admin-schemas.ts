import "server-only";
import { z } from "zod";

const text = z.string().max(10000);
const short = z.string().max(500);
const id = z.string().min(1).max(128);
const money = z.number().finite().min(0).max(1e12);
const count = z.number().int().min(0).max(1e8);
const list = z.array(short).max(200);
const link = z.string().max(2048).refine(value => !value || value === "#" || /^\/(?!\/)/.test(value) || /^https?:\/\//i.test(value), "Use a relative or HTTP(S) URL");
// ru/kk overlays (i18n). Shape, field limits and per-locale merge are checked by the content
// sanitizers (src/lib/cms/translation-input.js) after this parse.
const translations = z.record(z.string(), z.unknown()).optional();
const seo = { seoTitle: short.optional(), seoDescription: text.optional(), focusKeywords: list.optional(), canonicalUrl: link.optional(), noIndex: z.boolean().optional(), ogImage: link.optional() };
export const seoPatchInput = z.object({id,...seo,translations}).strict().refine(value=>Object.keys(value).length>1);
// Product media, options and variants (both stores; the garmin.com importer keeps up to 300 photos and
// full spec tables, so images allow 300 and flat specs 500 rows). The admin route additionally sanitizes
// overview HTML, allowlists image and swatch URLs and enforces SKU uniqueness (product-input/product-variants).
const optionValueInput = z.object({id,key:short,label:short,swatchColor:short.optional(),swatchColorSource:z.enum(["editor","name"]).optional(),swatchImage:link.optional()}).strict();
const productOptionInput = z.object({id,key:short,name:short.min(1),display:z.enum(["buttons","swatch","dropdown"]),values:z.array(optionValueInput).max(200)}).strict();
const productImageInput = z.object({id,src:link,alt:short,source:z.enum(["upload","import","url"]),width:count.optional(),height:count.optional()}).strict();
const sourcePriceInput = z.object({currency:z.literal("USD"),list:money,sale:money.optional(),rateKztPerUsd:money}).strict();
const productVariantInput = z.object({id,sku:short,title:short,selections:z.record(id,id),price:money,originalPrice:money.optional(),stock:count,status:z.enum(["draft","active","archived"]),isDefault:z.boolean(),imageIds:z.array(id).max(200),sourcePartNumber:short.optional(),sourcePrice:sourcePriceInput.optional()}).strict();
const specGroupInput = z.object({title:short,items:z.array(z.object({label:short,value:text}).strict()).max(500)}).strict();
// Task 2.1: per-variant content overrides (PostgreSQL route only). A present key means "Own", even when empty.
export const variantContentInput = z.object({specs:z.array(z.object({label:short,value:text}).strict()).max(500).optional(),specGroups:z.array(specGroupInput).max(100).optional(),overviewHtml:z.string().max(200000).optional(),inTheBox:list.optional()}).strict();
const productSourceInput = z.object({provider:z.literal("garmin"),url:link,productId:short,partNumber:short,importedAt:short}).strict();
// The PostgreSQL admin route keeps exact money lexemes, so its variant prices may arrive as decimal text.
const variantMoney = z.union([money, z.string().regex(/^(0|[1-9][0-9]{0,13})(\.[0-9]{1,2})?$/)]);
export const exactMoneyVariantInput = productVariantInput.extend({price:variantMoney,originalPrice:variantMoney.optional(),content:variantContentInput.optional()});
export const productInput = z.object({
  id: id.optional(), name: short.min(1), price: money, sku: short.optional(), originalPrice: money.optional(), priceSuffix: short.optional(),
  description: text.optional(), image: link.optional(), badge: short.optional(), family: short.optional(), category: short.optional(), subCategory: short.optional(),
  activities: list.optional(), level: z.enum(["Entry","Advanced","Premium","Youth"]).optional(), caseSize: z.enum(["Small","Medium","Large"]).optional(),
  stock: count.optional(), status: z.enum(["published","draft","archived"]).optional(), isFeatured: z.boolean().optional(),
  specs: z.array(z.object({label: short, value: text}).strict()).max(500).optional(), inTheBox: list.optional(), compatibleAccessories: list.optional(),
  features: z.array(z.object({title: short, body: text, image: link.optional()}).strict()).max(200).optional(), ...seo,
  images: z.array(productImageInput).max(300).optional(), defaultImageId: short.optional(), options: z.array(productOptionInput).max(10).optional(),
  variants: z.array(productVariantInput).max(500).optional(), overviewHtml: z.string().max(200000).optional(), specGroups: z.array(specGroupInput).max(100).optional(), source: productSourceInput.optional(), translations,
}).strict();
export const bannerInput = z.object({id:id.optional(),title:short.min(1),subtitle:text.optional(),ctaLabel:short.optional(),ctaUrl:link.optional(),image:link.optional(),position:z.enum(["hero","promo_pod","announcement"]).optional(),active:z.boolean().optional(),order:count.optional(),translations}).strict();
export const blogInput = z.object({id:id.optional(),slug:short.optional(),title:short.min(1),excerpt:text.optional(),content:z.string().min(1).max(400000),coverImage:link.optional(),category:short.optional(),readingTime:short.optional(),author:short.optional(),status:z.enum(["published","draft"]).optional(),publishedAt:short.optional(),...seo,translations}).strict();
export const discountInput = z.object({id:id.optional(),code:short.min(1),description:text.optional(),type:z.enum(["percentage","fixed"]).optional(),value:money,minSpend:money.optional(),usageLimit:count.optional(),perCustomerLimit:count.optional(),applyType:z.enum(["all","categories","skus"]).optional(),targetCategories:list.optional(),targetSkus:list.optional(),startDate:short.optional(),expiresAt:short.optional(),isStackable:z.boolean().optional(),status:z.enum(["active","expired","disabled"]).optional()}).strict();
export const settingsInput = z.object({storeName:short,contactEmail:z.email().max(254),supportPhone:short,currency:short,currencySymbol:short,freeShippingThreshold:money,taxRate:z.number().min(0).max(100),maintenanceMode:z.boolean(),garminPaySandbox:z.boolean(),stripeEnabled:z.boolean(),seoTitle:short,seoDescription:text,translations}).strict();
const archived = z.boolean().optional();
const tile = z.object({id,title:short,image:link,href:link,cta:short,order:count,archived}).strict();
const carouselItem = z.object({id,title:short,description:text,price:short.optional(),originalPrice:short.optional(),badge:short.optional(),image:link,href:link,ctaText:short.optional(),order:count,variant:z.enum(["product","promo"]).optional(),imageAlt:short.optional(),archived}).strict();
export const homepageInput = z.object({
  heroBanners:z.array(z.object({id,key:short,title:short,subtitle:text,disclaimer:text.optional(),image:link,href:link,active:z.boolean(),order:count,archived,mobileCrop:z.object({x:z.number().finite(),y:z.number().finite(),zoom:z.number().finite()}).strict().optional()}).strict()).max(100),
  carousels:z.array(z.object({id,title:short,subtitle:text.optional(),type:z.enum(["product","promo"]),collectionKey:z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/).optional(),active:z.boolean(),order:count,items:z.array(carouselItem).max(200),archived}).strict()).max(100),
  promoTiles:z.array(tile).max(100),storyTiles:z.array(tile).max(100),categoryTiles:z.array(tile).max(100),updatedAt:short.optional(),translations,
}).strict();
export const orderUpdateInput = z.object({id,fulfillmentStatus:z.enum(["new","processing","shipped","delivered","canceled","returned","cancelled"]).optional(),trackingNumber:short.optional(),carrier:short.optional(),estimatedDeliveryDate:short.optional(),notes:text.optional(),paymentStatus:z.enum(["paid","pending","refunded"]).optional()}).strict().refine(value=>Object.keys(value).length>1);
export const emptyInput = z.object({}).strict();
export const deleteInput = z.object({id}).strict();

// Response projection is deliberately independent of mutation validation. Old
// source values stay intact for migration while unrecognized fields never leave
// this boundary, including nested credential/provider metadata.
const dtoKeys = {
  products:[...Object.keys(productInput.shape),"createdAt"], banners:[...Object.keys(bannerInput.shape),"createdAt"],
  blogs:[...Object.keys(blogInput.shape),"createdAt"], discounts:[...Object.keys(discountInput.shape),"usageCount","createdAt"],
  clients:["id","name","email","phone","country","status","totalSpent","ordersCount","avatar","notes","createdAt"],
  orders:["id","orderNumber","clientName","clientEmail","total","itemsCount","items","paymentStatus","fulfillmentStatus","shippingAddress","clientPhone","comments","notes","trackingNumber","carrier","estimatedDeliveryDate","milestones","coordinates","createdAt"],
  settings:Object.keys(settingsInput.shape),
};
type OutputShape = { readonly [key: string]: OutputType };
type OutputType = "string" | "number" | "boolean" | "stringRecord" | "translations" | readonly [OutputType] | OutputShape;
const strings = (keys: readonly string[]): OutputShape => Object.fromEntries(keys.map(key => [key, "string"]));
const productOutput: OutputShape = { ...strings(dtoKeys.products), price: "number", originalPrice: "number", stock: "number", isFeatured: "boolean", noIndex: "boolean", activities: ["string"], inTheBox: ["string"], compatibleAccessories: ["string"], focusKeywords: ["string"], specs: [{label:"string",value:"string"}], features: [{title:"string",body:"string",image:"string"}],
  images: [{id:"string",src:"string",alt:"string",source:"string",width:"number",height:"number"}],
  options: [{id:"string",key:"string",name:"string",display:"string",values:[{id:"string",key:"string",label:"string",swatchColor:"string",swatchColorSource:"string",swatchImage:"string"}]}],
  variants: [{id:"string",sku:"string",title:"string",selections:"stringRecord",price:"number",originalPrice:"number",stock:"number",status:"string",isDefault:"boolean",imageIds:["string"],content:{specs:[{label:"string",value:"string"}],specGroups:[{title:"string",items:[{label:"string",value:"string"}]}],overviewHtml:"string",inTheBox:["string"]},sourcePartNumber:"string",sourcePrice:{currency:"string",list:"number",sale:"number",rateKztPerUsd:"number"}}],
  specGroups: [{title:"string",items:[{label:"string",value:"string"}]}],
  source: {provider:"string",url:"string",productId:"string",partNumber:"string",importedAt:"string"}, translations: "translations" };
const outputs: Record<keyof typeof dtoKeys, OutputShape> = {
  products: productOutput,
  banners: { ...strings(dtoKeys.banners), active:"boolean",order:"number",translations:"translations" },
  blogs: { ...strings(dtoKeys.blogs), noIndex:"boolean",focusKeywords:["string"],translations:"translations" },
  discounts: { ...strings(dtoKeys.discounts), value:"number",minSpend:"number",usageLimit:"number",perCustomerLimit:"number",usageCount:"number",isStackable:"boolean",targetCategories:["string"],targetSkus:["string"] },
  clients: { ...strings(dtoKeys.clients), totalSpent:"number",ordersCount:"number" },
  orders: { ...strings(dtoKeys.orders), total:"number",itemsCount:"number",items:[{productId:"string",name:"string",price:"number",quantity:"number",image:"string"}],milestones:[{stage:"string",label:"string",date:"string",description:"string",completed:"boolean",current:"boolean",location:"string"}],coordinates:{lat:"number",lng:"number"} },
  settings: { ...strings(dtoKeys.settings), importRateKztPerUsd:"number", freeShippingThreshold:"number",taxRate:"number",maintenanceMode:"boolean",garminPaySandbox:"boolean",stripeEnabled:"boolean",translations:"translations" },
};
/** Translation overlays: plain JSON with string leaves only (objects and arrays nest; anything else is dropped). */
function stringTree(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value;
  // Variant overlays nest deepest: translations.<locale>.variants.<id>.content.specGroups[].items[].label is depth 9
  // (a depth-6 cap returned their items empty, so a save from the editor dropped them). 10 keeps a bound.
  if (depth > 10) return undefined;
  if (Array.isArray(value)) return value.map(item => stringTree(item, depth + 1)).filter(item => item !== undefined);
  if (!value || typeof value !== "object") return undefined;
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const safe = stringTree(item, depth + 1);
    if (safe !== undefined) output[key] = safe;
  }
  return output;
}
function typedOutput(value: unknown, shape: OutputType): unknown {
  if (shape === "translations") return stringTree(value);
  if (shape === "stringRecord") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    return Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === "string"));
  }
  if (typeof shape === "string") return typeof value === shape && (shape !== "number" || Number.isFinite(value)) ? value : undefined;
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return undefined;
    return value.map(item => typedOutput(item, shape[0])).filter(item => item !== undefined);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record=value as Record<string,unknown>, output:Record<string,unknown>={};
  for (const [key, type] of Object.entries(shape)) {
    if (!Object.hasOwn(record,key)) continue;
    const safe=typedOutput(record[key],type);
    if (safe!==undefined) output[key]=safe;
  }
  return output;
}
export function adminDTO(resource: keyof typeof dtoKeys, value: unknown): Record<string,unknown> {
  return typedOutput(value,outputs[resource]) as Record<string,unknown> ?? {};
}
