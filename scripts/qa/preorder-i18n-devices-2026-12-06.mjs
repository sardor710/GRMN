// Browser QA for plan docs/plans/2026-12-06-preorder-checkout-admin-i18n-xl.md against the local QA server
// (scripts/qa/qa-server-2026-12-06.mjs, temporary DB). Usage:
//   PLAYWRIGHT=<path to playwright index.mjs> node <this> <qa.json> <outDir> [only]
// Steps: preorder (AC1), language (AC3), devices (AC6), products-admin (AC10–AC12), admin-i18n (AC7).
import { readFileSync, mkdirSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const qa = JSON.parse(readFileSync(process.argv[2], "utf8")), out = process.argv[3], only = process.argv[4] ?? "";
mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const launch = { args: ["--no-sandbox"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) };
const browser = await chromium.launch(launch);
const context = (options = {}) => browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: qa.origin, ...options });
const shot = (page, name, options = {}) => page.screenshot({ path: `${out}/${name}.png`, ...options });
let current = null;
async function step(name, fn) {
  if (only && !name.includes(only)) return;
  try { await fn(); } catch (error) { if (current) await current.screenshot({ path: `${out}/fail-${name.replace(/\W+/g, "-")}.png` }).catch(() => {}); check(`${name} (threw)`, false, String(error.message).split("\n")[0]); }
}
const pick = async (page, label) => { await page.getByRole("button", { name: new RegExp(label) }).first().click().catch(async () => { await page.getByText(label, { exact: true }).first().click(); }); await page.waitForTimeout(800); };
const serverCart = page => page.evaluate(async () => (await fetch("/api/cart", { credentials: "same-origin" })).json());

async function seedCheckout() {
  // Tax, shipping and demo checkout for the throwaway database (same rows the UI smoke seeds).
  const pg = (await import("pg")).default; const db = new pg.Client({ connectionString: qa.databaseUrl }); await db.connect();
  try {
    const { randomUUID } = await import("node:crypto");
    const settings = (await db.query("SELECT active_tax_configuration_id AS tax,active_shipping_policy_id AS policy FROM store_settings WHERE id=1")).rows[0];
    let tax = settings?.tax, policy = settings?.policy;
    if (!tax) { tax = randomUUID(); await db.query("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,9501,'exclusive',1200,'KZ')", [tax]); }
    if (!policy) { policy = randomUUID(); const zone = randomUUID();
      await db.query("INSERT INTO shipping_policy_versions(id,version) VALUES($1,9501)", [policy]);
      await db.query("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'qa-zone-2','QA zone','[\"KZ\"]'::jsonb,true)", [zone]);
      await db.query("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',1500)", [randomUUID(), policy, zone]); }
    await db.query("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id,maintenance_mode,payment_mode) VALUES(1,$1,$2,false,'demo') ON CONFLICT (id) DO UPDATE SET active_tax_configuration_id=EXCLUDED.active_tax_configuration_id,active_shipping_policy_id=EXCLUDED.active_shipping_policy_id,payment_mode='demo'", [tax, policy]);
  } finally { await db.end(); }
}

await step("preorder", async () => {
  await seedCheckout();
  const customer = await context();
  await customer.addCookies([{ name: "grmn-auth.session_token", value: qa.customerCookie, domain: "localhost", path: "/" }]);
  const page = current = await customer.newPage();
  if (process.env.QA_DEBUG) { page.on("response", r => { if (r.url().includes("/api/cart")) console.log("  resp", r.status(), r.request().method(), r.url().replace(qa.origin, "")); }); page.on("console", m => { if (m.type() === "error") console.log("  console", m.text().slice(0, 300)); }); }
  await page.goto(`/en/p/${qa.product.code}/QA-FENIX-43`, { waitUntil: "networkidle", timeout: 180000 });
  // 43 mm is in stock: it goes to the regular cart.
  await page.getByRole("button", { name: /^Add to cart$/i }).click();
  let before = null;
  for (let i = 0; i < 20 && !(before?.lines?.length); i++) { await page.waitForTimeout(500); before = await serverCart(page); }
  check("regular cart holds the 43 mm", before.lines?.length === 1 && before.lines[0].sku === "QA-FENIX-43", JSON.stringify(before.lines?.map(l => l.sku)));
  const regularBefore = JSON.stringify(before.lines?.map(l => [l.sku, l.quantity]));
  // 47 mm is a pre-order: the button goes straight to /preorder with only that product.
  await page.goto(`/en/p/${qa.product.code}/QA-FENIX-47`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: /^Pre-order$/i }).click();
  await page.waitForURL(/\/en\/preorder$/, { timeout: 60000 });
  check("Pre-order opens /en/preorder", /\/en\/preorder$/.test(page.url()), page.url());
  await page.waitForSelector("[data-preorder-checkout-line]", { timeout: 60000 });
  const lines = await page.locator("[data-preorder-checkout-line]").count();
  const lineText = await page.locator("[data-preorder-checkout-line]").innerText();
  check("pre-order checkout shows exactly one line (47 mm)", lines === 1 && /47 mm/.test(lineText), lineText.replace(/\s+/g, " "));
  check("pre-order line shows the ETA weeks", /Pre-order · delivery in \d+–\d+ weeks/.test(lineText));
  await shot(page, "p01-preorder-checkout");
  // Quantity can change (pre-order has no limit in the QA seed).
  await Promise.all([page.waitForResponse(r => r.url().includes("/api/cart/lines/") && r.request().method() === "PUT", { timeout: 60000 }), page.getByRole("button", { name: "Increase quantity" }).click()]);
  await page.waitForTimeout(500);
  const increased = await page.locator("[data-preorder-checkout-line]").innerText();
  check("quantity can be increased", /−\s*2\s*\+/.test(increased), increased.replace(/\s+/g, " "));
  const middle = await serverCart(page);
  check("regular cart untouched while on /preorder", JSON.stringify(middle.lines?.map(l => [l.sku, l.quantity])) === JSON.stringify(before.lines?.map(l => [l.sku, l.quantity])) && middle.version === before.version);
  // The regular cart refuses a pre-order line through the API (stale client protection).
  const refused = await page.evaluate(async (variantId) => {
    const cart = await (await fetch("/api/cart", { credentials: "same-origin" })).json();
    const response = await fetch("/api/cart/lines", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ variantId, quantity: 1, expectedCartVersion: cart.version }) });
    return { status: response.status, code: (await response.json()).error?.code };
  }, qa.variants["47"]);
  check("regular cart API refuses the pre-order variant", refused.status === 409 && refused.code === "PREORDER_USE_BUTTON", JSON.stringify(refused));
  // Place the pre-order (demo purchases are on in the QA server).
  const fill = async (name, value) => { const field = page.locator(`input[name="${name}"]`); if (await field.count() && !(await field.inputValue())) await field.fill(value); };
  const newAddress = page.locator('input[name="delivery-address"][value="new"]');
  if (await newAddress.count()) await newAddress.check();
  await fill("name", "Aigerim QA"); await fill("phone", "+77015550101"); await fill("email", "aigerim@example.invalid"); await fill("city", "Almaty"); await fill("line1", "QA street 1");
  await shot(page, "p02-preorder-checkout-form", { fullPage: true });
  await page.getByRole("button", { name: /Review order/i }).click();
  const pay = page.getByRole("button", { name: /^(Pay|Place order)$/i });
  await pay.waitFor({ timeout: 60000 }); await pay.click();
  const note = page.locator("[data-preorder-note]");
  await note.waitFor({ timeout: 60000 });
  check("order received: pre-order note with weeks", /includes a pre-order\. Estimated delivery: \d+–\d+ weeks/.test(await note.innerText()), await note.innerText());
  await shot(page, "p03-preorder-received");
  // The regular cart still holds the 43 mm, and the pre-order cart is empty again.
  await page.goto(`/en/cart`, { waitUntil: "networkidle", timeout: 120000 });
  const after = await serverCart(page);
  check("after the pre-order the regular cart is unchanged", JSON.stringify(after.lines?.map(l => [l.sku, l.quantity])) === regularBefore, JSON.stringify(after.lines?.map(l => [l.sku, l.quantity])));
  await shot(page, "p04-cart-after-preorder");
  await page.goto(`/en/preorder`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByText("No pre-order in progress").waitFor({ timeout: 60000 });
  check("/preorder is empty after placing", true);
  // Russian page text.
  await page.goto(`/ru/p/${qa.product.code}/QA-FENIX-47`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: /^Предзаказ$/ }).first().click();
  await page.waitForURL(/\/ru\/preorder$/, { timeout: 60000 });
  await page.waitForSelector("[data-preorder-checkout-line]", { timeout: 60000 });
  check("RU pre-order page heading", (await page.locator("h1").innerText()).trim() === "Предзаказ");
  await shot(page, "p05-preorder-ru");
});

await step("language", async () => {
  const ctx = await context({ locale: "en-US" });
  const page = current = await ctx.newPage();
  await page.goto(`/en/c/wearables-smartwatches`, { waitUntil: "networkidle", timeout: 180000 });
  const dropdown = page.locator("[data-language-dropdown]");
  check("header language is a dropdown showing EN", (await dropdown.locator("button").innerText()).trim() === "EN");
  check("links stay in the HTML while closed (crawlable)", (await dropdown.locator("a[hreflang]").count()) === 3 && !(await dropdown.locator("ul").isVisible()));
  await dropdown.locator("button").click();
  check("opens with three languages", await dropdown.locator("ul").isVisible());
  await shot(page, "l01-dropdown-open", { clip: { x: 900, y: 0, width: 540, height: 260 } });
  await page.keyboard.press("Escape");
  check("Esc closes it", !(await dropdown.locator("ul").isVisible()));
  await dropdown.locator("button").click();
  await dropdown.locator('a[hreflang="ru"]').click();
  await page.waitForURL(/\/ru\/c\/wearables-smartwatches/, { timeout: 60000 });
  await page.goto(`/`, { waitUntil: "networkidle", timeout: 120000 });
  check("after choosing RU, / opens in Russian", /\/ru$/.test(page.url()), page.url());
  // Arriving on a Kazakh link (no click on the switcher) is remembered too.
  await page.goto(`/kz/compare`, { waitUntil: "networkidle", timeout: 120000 });
  await page.goto(`/`, { waitUntil: "networkidle", timeout: 120000 });
  check("after viewing a /kz page, / opens in Kazakh", /\/kz$/.test(page.url()), page.url());
  const cookie = (await ctx.cookies()).find(c => c.name === "NEXT_LOCALE");
  check("NEXT_LOCALE kept for a year", cookie && cookie.value === "kk" && cookie.expires * 1000 - Date.now() > 360 * 86400000, JSON.stringify(cookie && [cookie.value, cookie.path]));
  // Hovering the dropdown's other-language links (prefetch) does not change the remembered language.
  await page.locator("[data-language-dropdown] button").click();
  await page.locator('[data-language-dropdown] a[hreflang="en"]').hover();
  await page.waitForTimeout(1500);
  check("prefetch/hover does not change the language", (await ctx.cookies()).find(c => c.name === "NEXT_LOCALE")?.value === "kk");
  // Mobile: the menu keeps its full language list (no dropdown there).
  const mobile = await (await context({ viewport: { width: 390, height: 844 } })).newPage();
  await mobile.goto(`/en`, { waitUntil: "networkidle", timeout: 120000 });
  check("mobile: dropdown hidden", !(await mobile.locator("[data-language-dropdown]").isVisible()));
  await shot(mobile, "l02-mobile-header");
});

await step("devices", async () => {
  const customer = await context();
  await customer.addCookies([{ name: "grmn-auth.session_token", value: qa.customerCookie, domain: "localhost", path: "/" }]);
  const page = current = await customer.newPage();
  await page.goto(`/en/account`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByRole("button", { name: "My devices" }).first().click();
  await page.locator("[data-devices], [data-add-device-open]").first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(1000);
  const before = await page.locator("[data-device-status]").count();
  const statuses = await page.locator("[data-device-status]").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-device-status")));
  check("seeded orders show in My devices", before > 0, JSON.stringify(statuses));
  await shot(page, "d01-my-devices", { fullPage: true });
  // Add by typed name.
  await page.locator("[data-add-device-open]").click();
  await page.getByRole("button", { name: "Not in the list? Type the name" }).click();
  await page.getByLabel("Device name").fill("Forerunner 235 (old)");
  await page.getByLabel("Serial number").fill("QA-MANUAL-1");
  await page.getByLabel("Purchase date (optional)").fill("2024-03-01");
  await shot(page, "d02-add-device-form");
  await page.locator("[data-add-device]").getByRole("button", { name: "Add device" }).click();
  await page.locator('[data-device-status="manual"]').first().waitFor({ timeout: 30000 });
  const manualText = await page.locator('[data-device-status="manual"]').first().innerText();
  check("hand-added device shows as Added by you", /Added by you/.test(manualText) && /QA-MANUAL-1/.test(manualText) && /Forerunner 235 \(old\)/.test(manualText), manualText.replace(/\s+/g, " "));
  // Add from the catalog search.
  await page.locator("[data-add-device-open]").click();
  await page.getByLabel("Device", { exact: true }).fill("fenix");
  const hit = page.locator("[data-add-device] ul button").first();
  const found = await hit.waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  if (found) {
    await hit.click();
    await page.getByLabel("Serial number").fill("QA-CATALOG-1");
    await page.locator("[data-add-device]").getByRole("button", { name: "Add device" }).click();
    await page.getByText("QA-CATALOG-1").waitFor({ timeout: 30000 });
    check("catalog-picked device is added", true);
  } else { check("catalog search answers in the add form (search index may be empty in the QA DB)", false); await page.getByRole("button", { name: "Cancel" }).last().click(); }
  await shot(page, "d03-my-devices-added", { fullPage: true });
  // Remove the typed one.
  page.once("dialog", dialog => dialog.accept());
  await page.locator('[data-device-status="manual"]').filter({ hasText: "QA-MANUAL-1" }).getByRole("button", { name: "Remove" }).click();
  await page.getByText("QA-MANUAL-1").waitFor({ state: "detached", timeout: 30000 });
  check("hand-added device can be removed", true);
  // Russian labels.
  await page.goto(`/ru/account`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByRole("button", { name: "Мои устройства" }).first().click();
  await page.locator("[data-add-device-open]").waitFor({ timeout: 60000 });
  check("RU: Add device button", /Добавить устройство/i.test(await page.locator("[data-add-device-open]").innerText()));
  await shot(page, "d04-my-devices-ru", { fullPage: true });
  // Staff: the client's history lists the catalog-picked manual device.
  if (found) {
    const pg = (await import("pg")).default; const db = new pg.Client({ connectionString: qa.databaseUrl }); await db.connect();
    const rows = (await db.query("SELECT d.serial FROM customer_devices d")).rows.map(r => r.serial); await db.end();
    check("database holds the remaining hand-added device", JSON.stringify(rows) === JSON.stringify(["QA-CATALOG-1"]), JSON.stringify(rows));
  }
});

await step("products-admin", async () => {
  const ctx = await context();
  await ctx.addCookies([{ name: "grmn-auth.session_token", value: qa.staffCookie, domain: "localhost", path: "/" }]);
  const page = current = await ctx.newPage();
  await page.goto(`/admin/products`, { waitUntil: "networkidle", timeout: 180000 });
  const headers = async () => (await page.locator("table thead th").allTextContents()).map(t => t.trim());
  await page.getByRole("button", { name: "Grouped" }).click(); await page.waitForTimeout(1500);
  const grouped = await headers();
  await page.getByRole("button", { name: "All SKUs" }).click(); await page.waitForTimeout(2000);
  const skus = await headers();
  check("Grouped and All SKUs have the same columns", JSON.stringify(grouped) === JSON.stringify(skus), `${grouped.join("|")} vs ${skus.join("|")}`);
  await shot(page, "pa01-all-skus");
  await page.getByRole("button", { name: "Grouped" }).click(); await page.waitForTimeout(1500);
  check("Edit and Archive are icon buttons", await page.getByRole("button", { name: /^Edit QA fēnix 9 Pro$/ }).count() === 1 && await page.getByRole("button", { name: /^Archive QA fēnix 9 Pro$/ }).count() === 1
    && !(await page.locator("table tbody").innerText()).match(/\bEdit\b|\bArchive\b/));
  await page.getByRole("button", { name: /Show variants of QA fēnix 9 Pro/ }).click();
  await page.locator('[data-sku-row="nested"]').first().waitFor({ timeout: 30000 });
  const nestedCells = await page.locator('[data-sku-row="nested"]').first().locator("td").count();
  const nestedText = await page.locator('[data-sku-row="nested"]').first().innerText();
  check("expanded SKU row has every column (incl. Stock and Updated)", nestedCells === grouped.length && /\d/.test(nestedText), `${nestedCells} cells vs ${grouped.length} headers: ${nestedText.replace(/\s+/g, " ")}`);
  await shot(page, "pa02-grouped-expanded");
  // Product editor: switch General to RU, type a Russian name, save, reopen → kept; storefront /ru shows it.
  await page.getByRole("button", { name: /^Edit QA fēnix 9 Pro$/ }).click();
  await page.locator("[data-language-switch]").first().waitFor({ timeout: 60000 });
  await page.locator("[data-language-switch]").first().getByRole("button", { name: "RU" }).click();
  const ruName = `QA феникс 9 Про ${Date.now() % 100000}`;
  await page.locator("#product-name-localized").fill(ruName);
  await shot(page, "pa03-editor-general-ru");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForTimeout(3000);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Edit QA fēnix 9 Pro$/ }).click();
  await page.locator("[data-language-switch]").first().getByRole("button", { name: "RU" }).click();
  check("RU name kept after save", (await page.locator("#product-name-localized").inputValue()) === ruName);
  const store = await ctx.newPage();
  await store.goto(`/ru/p/${qa.product.code}`, { waitUntil: "networkidle", timeout: 120000 });
  check("storefront /ru shows the RU name", (await store.locator("h1").first().innerText()).includes(ruName));
  await store.goto(`/en/p/${qa.product.code}`, { waitUntil: "networkidle", timeout: 120000 });
  check("storefront /en keeps the English name", /QA fēnix 9 Pro/.test(await store.locator("h1").first().innerText()));
  // Specs window in RU: structure disabled.
  if (!(await page.getByRole("tab", { name: /Specs/ }).count())) await page.getByRole("button", { name: /^Edit QA fēnix 9 Pro$/ }).click();
  await page.getByRole("tab", { name: /Specs/ }).click();
  await page.waitForTimeout(800);
  await shot(page, "pa04-editor-specs-ru", { fullPage: true });
});

await step("admin-i18n", async () => {
  // Every sidebar section and the login page in RU and KK: no page error, <html lang> right, sidebar translated, and the
  // visible text has no leftover English interface words (brand/tech words and seeded data excepted).
  const SECTIONS = ["/admin", "/admin/traffic", "/admin/traffic/links", "/admin/orders", "/admin/orders/requests", "/admin/products", "/admin/categories", "/admin/discounts", "/admin/homepage", "/admin/banners", "/admin/blogs", "/admin/seo", "/admin/clients", "/admin/admins", "/admin/settings"];
  const ENGLISH = /\b(Save|Cancel|Delete|Archive|Search|Loading|Orders|Products|Settings|Status|Price|Stock|Updated|Customers?|Add|Edit|Close|Back|Next|Previous|Total|Date|Name)\b/;
  for (const lang of ["ru", "kk"]) {
    const ctx = await context();
    await ctx.addCookies([{ name: "grmn-auth.session_token", value: qa.staffCookie, domain: "localhost", path: "/" }, { name: "GRMN_ADMIN_LOCALE", value: lang, domain: "localhost", path: "/" }]);
    const page = current = await ctx.newPage();
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error" && /hydrat/i.test(message.text())) { errors.push(`${page.url()} ${message.text().slice(0, 160)}`); import("node:fs").then(fs => fs.appendFileSync(`${out}/hydration-${lang}.txt`, `${page.url()}\n${message.text()}\n\n`)); } });
    for (const path of SECTIONS) {
      // next dev can abort a navigation while it recompiles; one retry.
      await page.goto(path, { waitUntil: "networkidle", timeout: 180000 }).catch(async error => { if (!/ERR_ABORTED/.test(error.message)) throw error; await page.waitForTimeout(2000); await page.goto(path, { waitUntil: "networkidle", timeout: 180000 }); });
      await page.waitForTimeout(800);
      await page.waitForLoadState("load").catch(() => {});
      const htmlLang = await page.locator("html").getAttribute("lang", { timeout: 60000 });
      const main = (await page.locator("main").innerText().catch(() => "")).replace(/QA [^\n]*|Garmin[^\n]*|SKU|SEO|MFA|KZT|URL|UTM|GA4|GTM|HTML|CSV/g, "");
      const leftover = main.split("\n").filter(line => ENGLISH.test(line)).slice(0, 3);
      check(`${lang} ${path}: lang=${lang}, no leftover English`, htmlLang === lang && leftover.length === 0, leftover.join(" | "));
      await shot(page, `final-${lang}-${path.replace(/^\/admin\/?/, "").replace(/\//g, "-") || "dashboard"}`, { fullPage: false });
    }
    check(`${lang}: no page errors or hydration errors`, errors.length === 0, errors.slice(0, 3).join(" | "));
    const login = await (await browser.newContext({ baseURL: qa.origin })).newPage();
    await login.context().addCookies([{ name: "GRMN_ADMIN_LOCALE", value: lang, domain: "localhost", path: "/" }]);
    await login.goto("/admin/login", { waitUntil: "networkidle", timeout: 120000 });
    check(`${lang} login page translated`, (await login.locator("html").getAttribute("lang")) === lang && !/\b(Sign in|Password|Email)\b/.test(await login.locator("body").innerText()));
    await shot(login, `final-${lang}-login`);
  }
});

await step("editor-translations", async () => {
  // AC11 in full: EN content in Specs / In the box / Overview / SEO / variant title → Auto-translate (the model call is
  // answered by a stub here; QA has no OPENROUTER key) → review RU/KZ in each window → edit one RU spec by hand →
  // save → reopen → kept; the storefront /ru shows the hand-edited spec.
  const ctx = await context();
  await ctx.addCookies([{ name: "grmn-auth.session_token", value: qa.staffCookie, domain: "localhost", path: "/" }]);
  const page = current = await ctx.newPage();
  await page.goto(`/admin/products`, { waitUntil: "networkidle", timeout: 180000 });
  // English content through the editor's own API (same save path as the form).
  const seeded = await page.evaluate(async (key) => {
    const url = `/api/admin/catalog/products/${encodeURIComponent(key)}`;
    const product = (await (await fetch(url, { cache: "no-store" })).json()).product ?? await (await fetch(url, { cache: "no-store" })).json();
    const body = { ...product, specGroups: [{ title: "Display", items: [{ label: "Screen", value: "1.4 in AMOLED" }, { label: "Resolution", value: "454 x 454" }] }, { title: "Battery", items: [{ label: "Battery life", value: "Up to 16 days" }] }],
      specs: [{ label: "Screen", value: "1.4 in AMOLED" }, { label: "Resolution", value: "454 x 454" }, { label: "Battery life", value: "Up to 16 days" }],
      inTheBox: ["QA watch", "Charging cable"], overviewHtml: "<p>Built for every adventure.</p>", seoTitle: "QA fenix 9 Pro | Garmin", seoDescription: "Rugged multisport GPS watch with AMOLED display.", translations: {} };
    const response = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, text: response.ok ? "" : (await response.text()).slice(0, 300) };
  }, qa.product.key);
  check("English content seeded through the editor API", seeded.status === 200, JSON.stringify(seeded));
  // Stub translator: every English text becomes "RU: …" / "KZ: …" in the overlay shape the endpoint returns.
  await page.route("**/api/admin/translate", async (route) => {
    const { record } = JSON.parse(route.request().postData() || "{}");
    const tr = (prefix) => ({
      name: `${prefix}: ${record.name}`, description: record.description ? `${prefix}: ${record.description}` : undefined,
      overviewHtml: record.overviewHtml ? `<p>${prefix}: Built for every adventure.</p>` : undefined,
      seoTitle: record.seoTitle ? `${prefix}: ${record.seoTitle}` : undefined, seoDescription: record.seoDescription ? `${prefix}: ${record.seoDescription}` : undefined,
      inTheBox: (record.inTheBox ?? []).map(item => `${prefix}: ${item}`),
      specGroups: (record.specGroups ?? []).map(group => ({ title: `${prefix}: ${group.title}`, items: group.items.map(item => ({ label: `${prefix}: ${item.label}`, value: `${prefix}: ${item.value}` })) })),
      variantTitles: Object.fromEntries((record.variants ?? []).filter(v => v.title).map(v => [v.id, `${prefix}: ${v.title}`])),
    });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, translations: { ...(record.translations ?? {}), ru: tr("RU"), kk: tr("KZ") }, filled: 10, remaining: 0 }) });
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Edit QA fēnix 9 Pro$/ }).click();
  await page.getByRole("button", { name: /Auto-translate/i }).waitFor({ timeout: 60000 });
  await page.getByRole("button", { name: /Auto-translate/i }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForTimeout(3000);
  // Reopen fresh and review each window in RU / KZ.
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Edit QA fēnix 9 Pro$/ }).click();
  await page.locator("[data-language-switch]").first().waitFor({ timeout: 60000 });
  const tab = async (name) => { await page.getByRole("tab", { name: new RegExp(`^${name}`) }).click(); await page.waitForTimeout(600); };
  const to = async (code) => { await page.locator("[data-language-switch]").first().getByRole("button", { name: code, exact: true }).click(); await page.waitForTimeout(400); };
  await tab("Specs"); await to("RU");
  const specLabel = await page.getByLabel("Label, row 1").first().inputValue(), specValue = await page.getByLabel("Value, row 1").first().inputValue();
  check("Specs RU shows the translation", specLabel === "RU: Screen" && specValue === "RU: 1.4 in AMOLED", `${specLabel} / ${specValue}`);
  await shot(page, "et01-specs-ru", { fullPage: true });
  await to("KZ");
  check("Specs KZ shows the translation", (await page.getByLabel("Label, row 1").first().inputValue()) === "KZ: Screen");
  await to("RU");
  await page.getByLabel("Value, row 1").first().fill("RU: 1,4 дюйма AMOLED");
  await tab("In the box");
  check("In the box RU shows the translation", (await page.locator("#box-item-0").inputValue()) === "RU: QA watch");
  await tab("Overview");
  // The overview editor loads lazily; wait for its content.
  const overviewOk = await page.waitForFunction(() => [...document.querySelectorAll("[contenteditable]")].some(el => /RU: Built for every adventure/.test(el.innerText)), null, { timeout: 20000 }).then(() => true, () => false);
  check("Overview RU shows the translation", overviewOk, overviewOk ? "" : (await page.locator("#overview").innerText()).slice(0, 160));
  await tab("SEO");
  check("SEO RU shows the translation", (await page.locator("#seo-title-localized").inputValue()) === "RU: QA fenix 9 Pro | Garmin");
  await tab("Variants");
  check("Variant texts RU show translated titles", /RU: /.test(await page.locator("main, [role=dialog]").last().innerText()) || /RU: /.test(await page.locator("body").innerText()));
  await shot(page, "et02-variants-ru", { fullPage: true });
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForTimeout(3000);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^Edit QA fēnix 9 Pro$/ }).click();
  await page.locator("[data-language-switch]").first().waitFor({ timeout: 60000 });
  await tab("Specs"); await to("RU");
  check("hand-edited RU spec kept after save and reopen", (await page.getByLabel("Value, row 1").first().inputValue()) === "RU: 1,4 дюйма AMOLED");
  await to("EN");
  check("English spec unchanged", (await page.getByLabel("Value, row 1").first().inputValue()) === "1.4 in AMOLED");
  const store = await ctx.newPage();
  await store.goto(`/ru/p/${qa.product.code}`, { waitUntil: "networkidle", timeout: 120000 });
  await store.getByText(/^Характеристики$/i).first().click();
  await store.waitForTimeout(1200);
  check("storefront /ru shows the hand-edited spec", /1,4 дюйма AMOLED/.test(await store.locator("body").innerText()));
  await shot(store, "et03-store-ru-specs", { fullPage: true });
});

await step("guest", async () => {
  await seedCheckout();
  // 1. A guest (no account) pre-orders and places the order.
  const guestCtx = await context();
  const page = current = await guestCtx.newPage();
  await page.goto(`/en/p/${qa.product.code}/QA-FENIX-47`, { waitUntil: "networkidle", timeout: 180000 });
  await page.getByRole("button", { name: /^Pre-order$/i }).click();
  await page.waitForURL(/\/en\/preorder$/, { timeout: 60000 });
  await page.waitForSelector("[data-preorder-checkout-line]", { timeout: 60000 });
  check("guest: Pre-order opens the one-product checkout", (await page.locator("[data-preorder-checkout-line]").count()) === 1);
  const fill = async (name, value) => { const field = page.locator(`input[name="${name}"]`); if (await field.count() && !(await field.inputValue())) await field.fill(value); };
  // Guests type the address in AddressForm (recipient, phone, region, city, street) plus the contact e-mail. The form
  // appears once the delivery options have loaded; typing earlier is lost when it renders.
  await page.locator('select[name="region"]').waitFor({ timeout: 60000 }); await page.waitForTimeout(1500);
  await fill("name", "Guest QA"); await fill("recipientName", "Guest QA"); await fill("email", "guest@example.invalid");
  for (const phone of await page.locator('input[name="phone"]').all()) if (!(await phone.inputValue())) await phone.fill("+77015550199");
  const region = page.locator('select[name="region"]');
  if (await region.count()) { const values = await region.locator("option").evaluateAll(options => options.map(o => o.value).filter(Boolean)); await region.selectOption(values.find(v => /almaty/i.test(v) && !/region|obl/i.test(v)) ?? values[0]); }
  await fill("city", "Almaty"); await fill("line1", "Guest street 1");
  await page.getByRole("button", { name: /Review order/i }).click();
  const pay = page.getByRole("button", { name: /^(Pay|Place order)$/i });
  await pay.waitFor({ timeout: 60000 }); await pay.click();
  const note = page.locator("[data-preorder-note]");
  check("guest: pre-order placed (order received with the pre-order note)", await note.waitFor({ timeout: 60000 }).then(() => true, () => false));
  await shot(page, "g01-guest-preorder-received");
  // 2. A guest starts a pre-order, then signs in: /preorder still holds the item (moved to the account).
  const signIn = await context();
  const p2 = current = await signIn.newPage();
  await p2.goto(`/en/p/${qa.product.code}/QA-FENIX-47`, { waitUntil: "networkidle", timeout: 120000 });
  await p2.getByRole("button", { name: /^Pre-order$/i }).click();
  await p2.waitForURL(/\/en\/preorder$/, { timeout: 60000 });
  await p2.waitForSelector("[data-preorder-checkout-line]", { timeout: 60000 });
  // Sign in = the account session cookie arrives next to the guest cart cookie (what the sign-in form does).
  await signIn.addCookies([{ name: "grmn-auth.session_token", value: qa.customerCookie, domain: "localhost", path: "/" }]);
  await p2.goto(`/en/preorder`, { waitUntil: "networkidle", timeout: 120000 });
  const held = await p2.waitForSelector("[data-preorder-checkout-line]", { timeout: 60000 }).then(() => true, () => false);
  check("guest → sign in: /preorder still holds the pre-order", held && /47 mm/.test(await p2.locator("[data-preorder-checkout-line]").innerText()));
  const owner = await p2.evaluate(async () => (await (await fetch("/api/cart?cart=preorder", { credentials: "same-origin" })).json()).owner);
  check("guest → sign in: the pre-order now belongs to the account", owner === "account", owner);
  await shot(p2, "g02-preorder-after-sign-in");
});

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
await browser.close();
process.exit(failed.length ? 1 : 0);
