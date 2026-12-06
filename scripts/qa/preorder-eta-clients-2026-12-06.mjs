// Browser QA for plan 2026-12-06 (pre-order ETA, variant selling, series, client history, sidebar) against the local
// QA server (temporary DB). Usage: PLAYWRIGHT=<path to playwright index.mjs> node <this> <qa.json> <outDir> [only]
import { readFileSync, mkdirSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const qa = JSON.parse(readFileSync(process.argv[2], "utf8")), out = process.argv[3], only = process.argv[4] ?? "";
mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const browser = await chromium.launch();
const staffContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: qa.origin });
await staffContext.addCookies([{ name: "grmn-auth.session_token", value: qa.staffCookie, domain: "localhost", path: "/" }]);
const s = await staffContext.newPage();
const guest = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: qa.origin })).newPage();
const shot = (page, name, options = {}) => page.screenshot({ path: `${out}/${name}.png`, ...options });
async function step(name, fn) {
  if (only && !name.includes(only)) return;
  try { await fn(); } catch (error) { await s.screenshot({ path: `${out}/fail-${name.replace(/\W+/g, "-")}.png` }).catch(() => {}); check(`${name} (threw)`, false, String(error.message).split("\n")[0]); }
}
const pick = async (page, label) => { await page.getByRole("button", { name: new RegExp(label) }).first().click().catch(async () => { await page.getByText(label, { exact: true }).first().click(); }); await page.waitForTimeout(800); };
const line = page => page.locator("[data-availability-line]").first();

await step("product page", async () => {
  await guest.goto(`/en/p/${qa.product.code}`, { waitUntil: "networkidle", timeout: 180000 });
  const text = await guest.locator("main").innerText();
  check("no Customize button", !/customize/i.test(text));
  check("43 mm in stock: no In stock line", (await guest.locator("[data-availability-line]").count()) === 0 && !/In stock/.test(text));
  await shot(guest, "01-pdp-in-stock");
  await pick(guest, "47 mm");
  const eta = await line(guest).innerText();
  check("47 mm pre-order shows weeks", /Pre-order · delivery in (8|9)–(10|11) weeks/.test(eta), eta);
  await shot(guest, "02-pdp-preorder-weeks");
  await pick(guest, "51 mm");
  check("51 mm request: Out of stock", (await line(guest).innerText()).trim() === "Out of stock");
  await shot(guest, "03-pdp-request-out-of-stock");
  await guest.goto(`/ru/p/${qa.product.code}`, { waitUntil: "networkidle", timeout: 120000 });
  await pick(guest, "47 mm");
  check("RU weeks text", /Предзаказ · доставка через/.test(await line(guest).innerText()));
});

await step("variants table selling", async () => {
  // Start from a known state: 43 mm sells from stock (no pre-order, no ETA).
  const reset = await fetch(`${qa.origin}/api/admin/products/selling`, { method: "POST", headers: { "content-type": "application/json", origin: qa.origin, cookie: `grmn-auth.session_token=${qa.staffCookie}` }, body: JSON.stringify({ action: "variants", productId: qa.product.key, variantIds: [qa.variants["43"]], preorderEnabled: false, preorderEta: null }) });
  check("reset 43 mm", reset.ok, String(reset.status));
  await s.goto(`/admin/products`, { waitUntil: "networkidle", timeout: 180000 }); await s.waitForTimeout(2000);
  await s.getByRole("row", { name: /QA fēnix 9 Pro/ }).getByRole("button", { name: "Edit" }).click();
  await s.getByRole("tab", { name: /Variants/ }).click().catch(async () => { await s.getByRole("button", { name: /^Variants/ }).click(); });
  const cell = s.locator('[data-selling-cell="QA-FENIX-47"]');
  await cell.waitFor({ timeout: 60000 });
  check("47 mm row: pre-order ticked", await cell.getByRole("checkbox", { name: /^Pre-order / }).isChecked());
  check("47 mm row: ETA shown", /^\d{2}\.\d{2}\.\d{2}$/.test(await cell.getByRole("textbox", { name: /ETA/ }).inputValue()));
  check("51 mm row: request only ticked", await s.locator('[data-selling-cell="QA-FENIX-51"]').getByRole("checkbox", { name: /^Request only/ }).isChecked());
  await cell.scrollIntoViewIfNeeded(); await shot(s, "04-variants-selling");
  const row43 = s.locator('[data-selling-cell="QA-FENIX-43"]');
  await row43.getByRole("checkbox", { name: /^Pre-order / }).check();
  await row43.getByRole("alert").waitFor({ timeout: 10000 });
  check("ticking pre-order without ETA asks for the ETA", /Type the ETA/.test(await row43.getByRole("alert").innerText()));
  await row43.getByRole("textbox", { name: /ETA/ }).fill("31.02.27"); await row43.getByRole("textbox", { name: /ETA/ }).press("Enter");
  check("impossible date refused", /does not exist/.test(await row43.getByRole("alert").innerText()));
  await row43.getByRole("textbox", { name: /ETA/ }).fill("10.08.27"); await row43.getByRole("textbox", { name: /ETA/ }).press("Enter");
  await s.waitForFunction(() => document.querySelector('[data-selling-cell="QA-FENIX-43"]')?.textContent?.includes("Limit"), null, { timeout: 15000 });
  check("valid ETA turns pre-order on (Limit appears)", true);
  await shot(s, "05-variants-preorder-on");
  await row43.getByRole("checkbox", { name: /^Pre-order / }).uncheck(); await s.waitForTimeout(1500);
  await s.getByRole("tab", { name: /General/ }).click().catch(async () => { await s.getByRole("button", { name: /^General/ }).click(); });
  const selling = s.locator('[aria-label="Selling"]');
  await selling.waitFor({ timeout: 30000 });
  check("General ▸ Selling has no variant table", (await selling.locator("table").count()) === 0 && /Variants/.test(await selling.innerText()));
  await selling.scrollIntoViewIfNeeded(); await shot(s, "06-general-selling");
});

await step("series combobox", async () => {
  const fresh = `QA Series ${Date.now() % 100000}`;
  const input = s.getByRole("combobox", { name: /Series/ });
  if (!(await input.count())) { check("series combobox present", false); return; }
  await input.scrollIntoViewIfNeeded(); await input.fill("marq");
  const options = s.getByRole("listbox", { name: "Series" }).getByRole("option");
  await options.first().waitFor({ timeout: 10000 });
  check("typing marq suggests MARQ", /MARQ/i.test(await options.first().innerText()));
  await shot(s, "07-series-suggest");
  await input.fill(fresh);
  await options.filter({ hasText: /Create series/ }).waitFor({ timeout: 10000 });
  check("new name offers Create", true);
  await shot(s, "08-series-create");
  await options.filter({ hasText: /Create series/ }).click();
  await s.waitForFunction(() => name => document.querySelector("#product-series")?.value === name, fresh, { timeout: 20000 });
  check("created series is selected", true);
  await input.fill(fresh.toLowerCase());
  check("new series is then suggested, not created twice", (await options.filter({ hasText: /Create series/ }).count()) === 0 && (await options.first().innerText()).includes(fresh));
  await s.keyboard.press("Escape");
});

await step("sidebar", async () => {
  await s.goto("/admin", { waitUntil: "networkidle", timeout: 120000 });
  const toggle = s.getByRole("button", { name: /Collapse menu|Expand menu/ });
  if (!(await toggle.count())) { check("sidebar toggle present", false); return; }
  await toggle.evaluate(button => button.click()); await s.waitForTimeout(500);
  await shot(s, "09-sidebar-collapsed");
  await s.reload({ waitUntil: "networkidle" }); await s.waitForTimeout(800);
  check("collapsed state survives reload", (await s.getByRole("button", { name: /Expand menu/ }).count()) === 1);
  await s.getByRole("button", { name: /Expand menu/ }).evaluate(button => button.click());
});

await step("client history", async () => {
  await s.goto("/admin/clients", { waitUntil: "networkidle", timeout: 120000 }); await s.waitForTimeout(1500);
  await s.getByRole("button", { name: "View history" }).first().click();
  const dialog = s.getByRole("dialog");
  await dialog.getByText("Birthday").waitFor({ timeout: 30000 });
  check("birthday shown", (await dialog.locator("[data-birthday]").innerText()).includes("08.03.1992"));
  check("orders listed (2 seeded + any placed by this QA run)", (await dialog.locator("tbody tr").count()) >= 2);
  await shot(s, "10-client-orders");
  await dialog.getByRole("tab", { name: /Purchased models/ }).click();
  check("serials listed", (await dialog.locator("[data-serials]").allInnerTexts()).join(" ").includes("5HX001234"));
  await shot(s, "11-client-models");
  await s.keyboard.press("Escape");
  await s.getByPlaceholder(/serial number/).fill("5hx 001235"); await s.waitForTimeout(2000);
  check("search by serial finds the client", (await s.locator("tbody").innerText()).includes("Aigerim QA"));
});

await step("orders pre-order line", async () => {
  await s.goto(`/admin/orders?order=${qa.orders.preorder}`, { waitUntil: "networkidle", timeout: 120000 }); await s.waitForTimeout(2500);
  const text = await s.locator("body").innerText();
  check("admin order detail shows pre-order ETA", /Pre-order · ETA \d{2}\.\d{2}\.\d{2} \(\d+–\d+ weeks\)/.test(text));
  await shot(s, "12-admin-order-preorder");
});

// Customer side (advisor 2026-12-06): pre-order weeks in the cart, on the order-received screen and in the account.
await step("customer preorder", async () => {
  // Tax, shipping and demo checkout for this throwaway database (same rows the UI smoke seeds).
  const pg = (await import("pg")).default; const db = new pg.Client({ connectionString: qa.databaseUrl }); await db.connect();
  try {
    const { randomUUID } = await import("node:crypto");
    const settings = (await db.query("SELECT active_tax_configuration_id AS tax,active_shipping_policy_id AS policy FROM store_settings WHERE id=1")).rows[0];
    let tax = settings?.tax, policy = settings?.policy;
    if (!tax) { tax = randomUUID(); await db.query("INSERT INTO tax_configuration(id,version,mode,rate_bps,country_code) VALUES($1,9401,'exclusive',1200,'KZ')", [tax]); }
    if (!policy) { policy = randomUUID(); const zone = randomUUID();
      await db.query("INSERT INTO shipping_policy_versions(id,version) VALUES($1,9401)", [policy]);
      await db.query("INSERT INTO shipping_zones(id,key,name,countries,active) VALUES($1,'qa-zone','QA zone','[\"KZ\"]'::jsonb,true)", [zone]);
      await db.query("INSERT INTO shipping_rates(id,policy_id,zone_id,key,amount_minor) VALUES($1,$2,$3,'standard',1500)", [randomUUID(), policy, zone]); }
    await db.query("INSERT INTO store_settings(id,active_tax_configuration_id,active_shipping_policy_id,maintenance_mode,payment_mode) VALUES(1,$1,$2,false,'demo') ON CONFLICT (id) DO UPDATE SET active_tax_configuration_id=EXCLUDED.active_tax_configuration_id,active_shipping_policy_id=EXCLUDED.active_shipping_policy_id,payment_mode='demo'", [tax, policy]);
  } finally { await db.end(); }
  const customer = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: qa.origin });
  await customer.addCookies([{ name: "grmn-auth.session_token", value: qa.customerCookie, domain: "localhost", path: "/" }]);
  const c = await customer.newPage();
  // Account: the seeded pre-order order (placed with an ETA ~8 weeks out).
  await c.goto(`/en/account?order=${qa.orders.preorder}`, { waitUntil: "networkidle", timeout: 120000 });
  const accountLine = c.locator("[data-preorder-line]").first();
  await accountLine.waitFor({ timeout: 60000 });
  check("account order line shows pre-order weeks", /Pre-order · estimated delivery (8|9)–(10|11) weeks/.test(await accountLine.innerText()), await accountLine.innerText());
  await shot(c, "14-account-order-preorder");
  // Cart: add the 47 mm (pre-order) and look at the line.
  await c.goto(`/en/p/${qa.product.code}/QA-FENIX-47`, { waitUntil: "networkidle", timeout: 120000 });
  await c.getByRole("button", { name: /^Pre-order$/i }).first().click();
  await c.waitForTimeout(2000);
  await c.goto(`/en/cart`, { waitUntil: "networkidle", timeout: 120000 });
  const cartLine = c.locator("[data-preorder-line]").first();
  await cartLine.waitFor({ timeout: 30000 });
  check("cart line shows pre-order weeks", /Pre-order · delivery in (8|9)–(10|11) weeks/.test(await cartLine.innerText()), await cartLine.innerText());
  check("checkout email field is required", await c.locator('input[name="email"]').evaluate(input => input.required));
  await shot(c, "15-cart-preorder");
  // Checkout to the order-received screen.
  const fill = async (name, value) => { const field = c.locator(`input[name="${name}"]`); if (await field.count() && !(await field.inputValue())) await field.fill(value); };
  const newAddress = c.locator('input[name="delivery-address"][value="new"]');
  if (await newAddress.count()) await newAddress.check();
  await fill("name", "Aigerim QA"); await fill("phone", "+77015550101"); await fill("email", "aigerim@example.invalid"); await fill("city", "Almaty"); await fill("line1", "QA street 1");
  await c.getByRole("button", { name: /Review order/i }).click();
  const pay = c.getByRole("button", { name: /^(Pay|Place order)$/i });
  await pay.waitFor({ timeout: 60000 }); await pay.click();
  const note = c.locator("[data-preorder-note]");
  await note.waitFor({ timeout: 60000 });
  check("order-received screen says pre-order with weeks", /includes a pre-order\. Estimated delivery: (8|9)–(10|11) weeks/.test(await note.innerText()), await note.innerText());
  await shot(c, "16-order-received-preorder");
  // RU account line.
  await c.goto(`/ru/account?order=${qa.orders.preorder}`, { waitUntil: "networkidle", timeout: 120000 });
  const ruLine = c.locator("[data-preorder-line]").first(); await ruLine.waitFor({ timeout: 60000 });
  check("RU account line", /Предзаказ · ориентировочная доставка/.test(await ruLine.innerText()));
  await shot(c, "17-account-order-preorder-ru");
});

await step("simple product selling", async () => {
  await s.goto(`/admin/products`, { waitUntil: "networkidle", timeout: 120000 }); await s.waitForTimeout(2000);
  await s.getByRole("row", { name: /QA Instinct Simple/ }).getByRole("button", { name: "Edit" }).click();
  const cell = s.locator('[aria-label="Selling"] [data-selling-cell]');
  await cell.waitFor({ timeout: 60000 });
  await cell.getByRole("checkbox", { name: /^Pre-order / }).check();
  await cell.getByRole("textbox", { name: /ETA/ }).fill("10.08.27"); await cell.getByRole("textbox", { name: /ETA/ }).press("Enter");
  await s.waitForFunction(() => document.querySelector('[aria-label="Selling"] [data-selling-cell]')?.textContent?.includes("Limit"), null, { timeout: 15000 });
  check("product without variants: pre-order + ETA in General ▸ Selling", true);
  await s.locator('[aria-label="Selling"]').scrollIntoViewIfNeeded(); await shot(s, "18-simple-product-selling");
  await guest.goto(`/en/p/${qa.simple.code}`, { waitUntil: "networkidle", timeout: 120000 });
  check("simple product page shows weeks", /Pre-order · delivery in \d+–\d+ weeks/.test(await guest.locator("[data-availability-line]").innerText()));
});

await step("categories series and accessories", async () => {
  await s.goto(`/admin/categories`, { waitUntil: "networkidle", timeout: 120000 }); await s.waitForTimeout(2000);
  await s.getByRole("tab", { name: /Series/ }).click(); await s.waitForTimeout(800);
  await s.getByText(/Add series/i).first().click();
  await s.locator("#category-en").fill("QA Cat Series");
  await s.getByRole("button", { name: /^Save$/ }).click();
  await s.getByText("QA Cat Series").first().waitFor({ timeout: 20000 });
  check("series added in Categories", true);
  await s.waitForTimeout(1500);
  await s.getByText("QA Cat Series", { exact: true }).first().click(); await s.waitForTimeout(800);
  await s.locator("#category-en").fill("QA Cat Series 2"); await s.getByRole("button", { name: /^Save$/ }).click();
  await s.getByText("QA Cat Series 2").first().waitFor({ timeout: 20000 });
  check("series renamed", true);
  await shot(s, "21-categories-series-edit");
  s.once("dialog", dialog => dialog.accept());
  await s.getByRole("button", { name: /Delete/ }).first().click();
  await s.waitForTimeout(2500);
  check("series deleted", (await s.getByText("QA Cat Series 2").count()) === 0);
  await s.getByRole("tab", { name: /Accessories/ }).click(); await s.waitForTimeout(800);
  await s.getByText(/Add accessory category/i).first().click();
  await s.locator("#category-en").fill("QA Cat Chargers"); await s.getByRole("button", { name: /^Save$/ }).click();
  await s.getByText("QA Cat Chargers").first().waitFor({ timeout: 20000 });
  check("accessory category added", true);
  await shot(s, "22-categories-accessories-edit");
});

await step("mobile pdp", async () => {
  const mobile = await (await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: qa.origin })).newPage();
  await mobile.goto(`/en/p/${qa.product.code}`, { waitUntil: "networkidle", timeout: 120000 });
  await pick(mobile, "47 mm");
  await shot(mobile, "13-pdp-mobile-preorder", { fullPage: false });
  check("mobile: no $ on page", !(await mobile.locator("body").innerText()).includes("$"));
});

await browser.close();
const failed = results.filter(result => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
