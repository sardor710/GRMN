import fs from "node:fs";
import ts from "typescript";
import { createTranslator } from "use-intl/core";
import * as i18nFormat from "../../src/i18n/format.js";
import * as i18nConfig from "../../src/i18n/config.js";
import { localizeHref } from "../../src/i18n/routing.js";
import * as translationInput from "../../src/lib/cms/translation-input.js";
import * as translationEdit from "../../src/lib/cms/translation-edit.ts";
import * as translateRecord from "../../src/i18n/translate-record.js";
import * as seoCore from "../../src/i18n/seo-core.js";
import * as money from "../../src/lib/money.ts";
import * as apiError from "../../src/lib/api-error.ts";
import * as adminClientError from "../../src/lib/admin/client-error.ts";
import * as statusPill from "../../src/components/admin/products/status-pill.ts";
import * as compareItems from "../../src/lib/compare/compare-items.ts";
import * as compareSelection from "../../src/lib/compare/selection.ts";
import * as cardColors from "../../src/lib/catalog/card-colors.ts";
import * as productUrl from "../../src/lib/catalog/product-url.ts";
import * as publishPrice from "../../src/lib/cms/publish-price.ts";
import * as analyticsConfig from "../../src/lib/analytics/config.ts";
import * as analyticsEvents from "../../src/lib/analytics/events.ts";

// Storefront components read their text through next-intl. Fixtures render with the real English
// catalog so assertions keep reading the English interface (ru/kk are covered by the i18n tests).
const enMessages = JSON.parse(fs.readFileSync(new URL("../../messages/en.json", import.meta.url), "utf8"));
// Plan 2026-12-06 M2: admin screens read their own English catalogs (messages/admin/en/<section>.json, lower-case
// namespaces that never collide with the storefront's), so admin fixtures render the English admin interface.
const adminDir = new URL("../../messages/admin/en/", import.meta.url);
for (const file of fs.readdirSync(adminDir).filter((name) => name.endsWith(".json"))) enMessages[file.slice(0, -5)] = JSON.parse(fs.readFileSync(new URL(file, adminDir), "utf8"));
// The admin formatters in English (src/lib/admin/format.ts), same output as the real module for "en".
const adminDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "Asia/Almaty" }), adminDateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Almaty" });
const adminWhen = (value, format) => { if (value === null || value === undefined || value === "") return "—"; const date = value instanceof Date ? value : new Date(value); return Number.isNaN(date.getTime()) ? "—" : format.format(date); };
const adminFormatEn = {
  locale: "en",
  number: (value, options = {}) => Number.isFinite(value) ? new Intl.NumberFormat("en-US", { maximumFractionDigits: options.maximumFractionDigits ?? 0 }).format(value) : "—",
  date: (value) => adminWhen(value, adminDate), dateTime: (value) => adminWhen(value, adminDateTime),
  kzt: (value) => value === null || value === undefined || value === "" ? "—" : money.formatKzt({ major: value }, "en"),
  amount: (value, currency) => value === null || value === undefined || value === "" ? "—" : currency === "KZT" ? money.formatKzt({ major: value }, "en") : money.formatUnconverted({ major: value }, "en"),
};
const i18nModules = {
  "next-intl": { useTranslations: namespace => createTranslator({ locale: "en", messages: enMessages, namespace }), useLocale: () => "en" },
  // M7: server errors in the page language (English fixtures: the server text, else the catalog line).
  "@/lib/use-api-error": { useApiErrorText: () => (error, fallback) => apiError.apiErrorText(error, "en", (key, values) => createTranslator({ locale: "en", messages: enMessages, namespace: "ApiErrors" })(key, values), fallback ?? "The request failed. Please try again.") },
  // M7 (admin): failures of the admin's own client code, in English like the rest of the admin fixtures.
  "@/lib/admin/client-error": adminClientError,
  "@/lib/admin/use-admin-error-text": { useAdminErrorText: () => (error, fallback = "") => adminClientError.adminErrorText(error, createTranslator({ locale: "en", messages: enMessages, namespace: "common.clientErrors" }), fallback) },
  "@/i18n/useAppLocale": { useAppLocale: () => "en" },
  "@/i18n/useLocalizeHref": { useLocalizeHref: () => href => localizeHref(href, "en") },
  "@/i18n/format": i18nFormat,
  "@/i18n/config": i18nConfig,
  "@/i18n/seo": seoCore,
  "@/i18n/translate-record": translateRecord,
  "@/lib/cms/translation-input": translationInput,
  "@/lib/cms/translation-edit": translationEdit,
  "@/lib/money": money,
  "@/components/admin/products/status-pill": statusPill,
  // Task C-c: the compare helpers are real; the selection hook starts empty (tests pass their own to add items).
  "@/lib/compare/compare-items": compareItems,
  "@/lib/compare/selection": compareSelection,
  "@/lib/compare/use-compare-selection": { useCompareSelection: () => ({ items: [], update() {} }) },
  // Task C-d: the card's colour dots use the real limit.
  "@/lib/catalog/card-colors": cardColors,
  // Owner 2026-11-23: every product link is /p/{code}[/{sku}] from the real helper.
  "@/lib/catalog/product-url": productUrl,
  // The admin form's price-to-publish rule is the real shared helper.
  "@/lib/cms/publish-price": publishPrice,
  // Task 5.2: the real analytics helpers; without a window (these fixtures) track() is a no-op.
  "@/lib/analytics/config": analyticsConfig,
  "@/lib/analytics/events": analyticsEvents,
  // 0039: the product page's Pre-order button navigates with the locale-aware router (no Link stub: tests pass their own).
  "@/i18n/navigation": { useRouter: () => ({ push() {}, replace() {}, refresh() {} }) },
  "@/lib/admin/format": { useAdminFormat: () => adminFormatEn, adminFormatters: () => adminFormatEn },
};

// Task 5a.2: shared primitives (Price, Badge) are real, and render inline so fixtures read their text.
const cn = (...parts) => parts.filter(Boolean).join(" ");
function loadPrimitive(file) {
  const output = {};
  const code = ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 } }).outputText;
  // A primitive's own inner components (e.g. Price's campaign badge) render inline too, with the real English copy.
  const node = (type, props) => (typeof type === "function" ? type(props) : { type, props });
  const jsx = { jsx: node, jsxs: node };
  new Function("require", "exports", code)(name => name === "react/jsx-runtime" ? jsx : name === "@/lib/money" ? money : name === "@/lib/utils" ? { cn } : name === "next-intl" ? i18nModules["next-intl"] : {}, output);
  for (const value of Object.values(output)) if (typeof value === "function") value.inlineInFixtures = true;
  return output;
}
const primitives = {
  "@/components/ui/price": loadPrimitive("../../src/components/ui/price.tsx"),
  "@/components/ui/badge": loadPrimitive("../../src/components/ui/badge.tsx"),
};

// Execute the real component's handlers and JSX against synthetic state. No DOM,
// CMS files, sessions or network are replaced with real user data.
export function componentFixture(file,{backend="postgres",items=[],fetcher=async()=>({ok:true,status:200,json:async()=>({})}),modules={},confirm=()=>false,collectionFactory}={}){
  let index=0;const state=[],effects=[],writes=[];
  const hooks={useState(initial){const key=index++;if(!(key in state))state[key]=typeof initial==="function"?initial():initial;return[state[key],value=>{state[key]=typeof value==="function"?value(state[key]):value;}];},useEffect(fn){effects.push(fn);},useMemo:fn=>fn(),useCallback:fn=>fn,useRef:value=>({current:value})};
  const collection={items,loading:false,error:null,backend,nextCursor:null,pageNumber:1,hasPrevious:false,reload(){},setError(value){collection.error=value;},next(){},previous(){}};
  // React's key is kept non-enumerable, so deep-equality assertions over nodes are unchanged.
  const expand=(type,props,key)=>{if(typeof type==="function"&&type.inlineInFixtures)return type(props);const node={type,props};if(key!==undefined)Object.defineProperty(node,"key",{value:key,enumerable:false});return node;};const jsx={jsx:expand,jsxs:expand};
  const output={};const code=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function("require","exports","fetch","confirm","setTimeout",code)(name=>{
    if(name in modules)return modules[name];if(name in i18nModules)return i18nModules[name];if(name in primitives)return primitives[name];if(name==="react")return hooks;if(name==="react/jsx-runtime")return jsx;
    // Shared admin control primitives render as the native element they wrap (shallow fixture).
    if(name==="@/components/admin/ui")return{Button:"button",Select:"select",StatusSelect:"select",StatusBadge:"span",GarminChevron:"svg",buttonClass:()=>"",statusLabel:value=>String(value),useStatusLabel:()=>value=>String(value),toneForStatus:()=>"neutral",toneDot:{},controlRadius:"",ADMIN_CONTROL_SHAPE:"square"};
    if(name.includes("useAdminCollection"))return{useAdminCollection:(resource,input)=>collectionFactory?collectionFactory(resource,input,collection):collection};
    if(name.includes("admin-collection"))return{writeAdminRecord:async(_fetch,resource,body,method)=>{writes.push({resource,body,method});return{success:true};},archiveAdminRecord:async()=>({success:true})};
    return{};
  },output,fetcher,confirm,()=>0);
  const Component=output.default??Object.values(output).find(value=>typeof value==="function");
  return{render(props={}){index=0;effects.length=0;return Component(props);},effects,writes,collection,state,async flush(){await new Promise(resolve=>setImmediate(resolve));}};
}
export function nodes(tree){if(!tree||typeof tree!=="object")return[];if(Array.isArray(tree))return tree.flatMap(nodes);return[tree,...nodes(tree.props?.action),...nodes(tree.props?.children)];}
export function nodeText(tree){if(tree==null||typeof tree==="boolean")return"";if(typeof tree!=="object")return String(tree);if(Array.isArray(tree))return tree.map(nodeText).join(" ");return nodeText(tree.props?.children);}
