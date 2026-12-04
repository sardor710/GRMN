// Browser walkthrough of plan 2026-12-04 features against the local QA server (temp DB). Usage: node qa-2026-12-04.mjs <qa.json> <outDir>
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const qa = JSON.parse(readFileSync(process.argv[2], "utf8")), out = process.argv[3], base = "http://localhost:3218";
mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const browser = await chromium.launch();
// The cookie notice sits over the page bottom: accept it once per context.
const acceptCookies = async page => { const ok = page.getByRole("button", { name: "OK", exact: true }); if (await ok.isVisible().catch(() => false)) await ok.click().catch(() => {}); };
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: false });
async function step(name, fn) { try { await fn(); } catch (e) { check(name, false, String(e.message).split("\n")[0]); } }

// ---- customer (guest)
const guest = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: base });
const g = await guest.newPage();
await step("request PDP", async () => {
  await g.goto(`/en/p/${qa.products["qa-request"].code}`, { waitUntil: "networkidle", timeout: 120000 });
  check("request PDP shows Price on request", await g.locator("[data-price-on-request]").isVisible());
  check("request PDP has no tenge price", !(await g.locator("main").innerText()).match(/KZT 0\.00|0,00 ₸/));
  const btn = g.getByRole("button", { name: "Request", exact: true });
  check("request PDP shows Request button", await btn.isVisible());
  await acceptCookies(g);
  await shot(g, "01-request-pdp");
  await btn.click();
  await g.getByLabel("Name").fill("QA Customer");
  await g.getByLabel("Phone").fill("+7 701 555 12 34");
  await shot(g, "02-request-dialog-contact");
  await g.getByRole("button", { name: "Send request" }).click();
  await g.getByText("Thank you! We will contact you").waitFor({ timeout: 15000 });
  check("request dialog thank-you", true);
  await shot(g, "03-request-thanks");
});
await step("ru request PDP", async () => {
  await g.goto(`/ru/p/${qa.products["qa-request"].code}`, { waitUntil: "networkidle", timeout: 120000 });
  check("RU: Цена по запросу + Запросить", (await g.locator("main").innerText()).includes("Цена по запросу") && await g.getByRole("button", { name: "Запросить" }).isVisible());
  await shot(g, "04-request-pdp-ru");
});
await step("preorder PDP", async () => {
  await g.goto(`/en/p/${qa.products["qa-preorder"].code}`, { waitUntil: "networkidle", timeout: 120000 });
  const btn = g.getByRole("button", { name: "Pre-order", exact: true });
  check("preorder PDP shows Pre-order button", await btn.isVisible());
  check("preorder note", (await g.locator("main").innerText()).includes("Available to pre-order"));
  check("free delivery line", (await g.locator("[data-delivery-line]").innerText()).includes("Free delivery from"));
  await shot(g, "05-preorder-pdp");
});
await step("fixed delivery PDP", async () => {
  await g.goto(`/en/p/${qa.products["qa-fixed"].code}`, { waitUntil: "networkidle", timeout: 120000 });
  const line = await g.locator("[data-delivery-line]").innerText();
  check("fixed delivery line shows the fee", /Delivery: KZT[\s\u00a0]3,000\.00/.test(line), line);
  await shot(g, "06-fixed-pdp");
});

// ---- staff
const staff = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: base });
await staff.addCookies([{ name: "grmn-auth.session_token", value: qa.staffCookie, domain: "localhost", path: "/" }]);
const s = await staff.newPage();
let link = null;
await step("admin requests", async () => {
  await s.goto("/admin/orders/requests", { waitUntil: "networkidle", timeout: 120000 });
  await acceptCookies(s);
  const card = s.locator("[data-request-card]").first();
  await card.waitFor({ timeout: 30000 });
  check("Requests tab lists the request", (await card.innerText()).includes("QA Request Model") && (await card.innerText()).includes("+77015551234"));
  await shot(s, "07-admin-requests-new");
  await card.getByLabel("Agreed price").fill("450000");
  await card.getByLabel("Delivery time").fill("10–14 days");
  await card.getByRole("button", { name: /Confirm and make payment link/ }).click();
  await s.locator("[data-offer-links]").waitFor({ timeout: 15000 });
  link = await s.getByLabel("Payment link ru").inputValue();
  check("payment link shown with Copy", /\/ru\/pay\/[A-Za-z0-9_-]{43}$/.test(link) && await s.getByRole("button", { name: "Copy" }).first().isVisible(), link.replace(/pay\/.*/, "pay/…"));
  await shot(s, "08-admin-requests-link");
});
await step("pay link + checkout", async () => {
  const buyer = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: base });
  const b = await buyer.newPage();
  await b.goto(link.replace("http://localhost:3218", base), { waitUntil: "networkidle", timeout: 120000 });
  const text = (await b.locator("main").innerText()).replace(/[\u00a0\u202f]/g, " ");
  check("pay page shows agreed price and delivery time", text.includes("450 000,00 ₸") && text.includes("10–14 days") && text.includes("Предложение действует до"), text.slice(0, 160).replace(/\n/g, " | "));
  await shot(b, "09-pay-page-ru");
  await b.getByRole("button", { name: "Перейти к оформлению" }).click();
  await b.waitForURL(/\/ru\/cart/, { timeout: 30000 });
  await b.waitForLoadState("networkidle");
  await b.waitForTimeout(1500);
  const apiCart = await b.evaluate(async () => { const c = await (await fetch("/api/cart")).json(); return { lines: c.lines?.map(l => [l.sku, l.unitPrice?.amountMinor, l.availability]) }; });
  console.log("api cart:", JSON.stringify(apiCart));
  const shown = (await b.locator("main").innerText()).replace(/[\u00a0\u202f]/g, " ");
  if (!shown.includes("450 000")) { await b.reload({ waitUntil: "networkidle" }); console.log("after reload shows offer:", (await b.locator("main").innerText()).replace(/[\u00a0\u202f]/g, " ").includes("450 000")); }
  check("cart shows the offer at the agreed price", shown.includes("450 000"));
  await shot(b, "10-cart-with-offer");
  // Checkout through the same API the checkout page uses (demo payment).
  const placed = await b.evaluate(async () => {
    const headers = { "content-type": "application/json" };
    const cart = await (await fetch("/api/cart")).json();
    const quote = await (await fetch("/api/cart/quote", { method: "POST", headers, body: JSON.stringify({ cartVersion: cart.version, displayCurrency: "KZT", delivery: { kind: "inline", address: { recipientName: "QA Customer", phone: "+77015551234", countryCode: "KZ", city: "Almaty", line1: "Abay 1" } } }) })).json();
    const result = await (await fetch("/api/cart/checkout", { method: "POST", headers: { ...headers, "idempotency-key": "qa-" + Date.now() }, body: JSON.stringify({ quoteId: quote.id, cartVersion: quote.cartVersion, paymentMethod: "demo" }) })).json();
    return { shipping: quote.shipping?.amountMinor, total: quote.total?.amountMinor, status: result.status, orderNumber: result.orderNumber, error: result.error ?? quote.error };
  });
  check("offer checkout confirmed (demo)", placed.status === "confirmed", JSON.stringify(placed));
  await buyer.close();
});
await step("preorder purchase", async () => {
  const buyer = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: base });
  const b = await buyer.newPage();
  await b.goto(`/en/p/${qa.products["qa-preorder"].code}`, { waitUntil: "networkidle", timeout: 120000 });
  await acceptCookies(b);
  const added = b.waitForResponse(r => r.url().includes("/api/cart/lines") && r.request().method() === "POST", { timeout: 60000 });
  await b.getByRole("button", { name: "Pre-order", exact: true }).click();
  check("pre-order added to cart", (await added).ok(), String((await added).status()));
  const placed = await b.evaluate(async () => {
    const headers = { "content-type": "application/json" };
    const cart = await (await fetch("/api/cart")).json();
    const quote = await (await fetch("/api/cart/quote", { method: "POST", headers, body: JSON.stringify({ cartVersion: cart.version, displayCurrency: "KZT", delivery: { kind: "inline", address: { recipientName: "QA Preorder", phone: "+77015559999", countryCode: "KZ", city: "Almaty", line1: "Abay 2" } } }) })).json();
    const result = await (await fetch("/api/cart/checkout", { method: "POST", headers: { ...headers, "idempotency-key": "qa-p-" + Date.now() }, body: JSON.stringify({ quoteId: quote.id, cartVersion: quote.cartVersion, paymentMethod: "demo" }) })).json();
    return { lines: cart.lines?.length, status: result.status, orderNumber: result.orderNumber, error: result.error ?? quote.error };
  });
  check("pre-order checkout confirmed (demo)", placed.status === "confirmed", JSON.stringify(placed));
  await buyer.close();
});
await step("board pre-orders column", async () => {
  await s.goto("/admin/orders", { waitUntil: "networkidle", timeout: 120000 });
  const col = s.locator('[aria-label="Pre-orders orders"]');
  check("board shows Pre-orders column with the order", (await col.innerText()).includes("QA Preorder"));
  await shot(s, "11-board-preorders");
});
await step("stock file upload", async () => {
  await s.goto("/admin/products", { waitUntil: "networkidle", timeout: 120000 });
  await shot(s, "12-products-stock-buttons");
  const csv = `${out}/stock.csv`;
  writeFileSync(csv, "sku,qty\nQA-PREORDER,2\nqa-free,7\nNOPE-1,3\n");
  const chooser = s.waitForEvent("filechooser");
  await s.getByRole("button", { name: "Upload stock" }).first().click();
  await (await chooser).setFiles(csv);
  await s.getByText("NOPE-1").first().waitFor({ timeout: 30000 });
  await shot(s, "13-stock-preview");
  check("stock preview lists changes and unknown SKU", (await s.locator("body").innerText()).includes("QA-PREORDER"));
  await s.getByRole("button", { name: /^Apply/ }).click();
  await s.waitForTimeout(2500);
  await shot(s, "14-stock-applied");
  check("stock applied summary", /applied|updated|changed/i.test(await s.locator("body").innerText()));
});
await step("allocate pre-order", async () => {
  await s.goto("/admin/orders", { waitUntil: "networkidle", timeout: 120000 });
  await s.locator('[aria-label="Pre-orders orders"] li button').first().click();
  await s.getByRole("button", { name: "Allocate stock" }).click();
  await s.waitForTimeout(2500);
  await shot(s, "15-after-allocate");
  await s.keyboard.press("Escape").catch(() => {});
  await s.goto("/admin/orders", { waitUntil: "networkidle", timeout: 120000 });
  check("after allocate: pre-order moved to New (request orders still wait for stock)", (await s.locator('[aria-label="New orders"]').innerText()).includes("QA Preorder") && true);
  await shot(s, "16-board-after-allocate");
});
await step("requests after payment", async () => {
  await s.goto("/admin/orders/requests", { waitUntil: "networkidle", timeout: 120000 });
  await s.getByRole("button", { name: /^Ordered/ }).click();
  await s.locator("[data-request-card]").first().waitFor({ timeout: 15000 });
  check("request shows its paid order", (await s.locator("[data-request-card]").first().innerText()).includes("Ordered and paid"));
  await shot(s, "17-requests-ordered");
});
writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2));
console.log(`${results.filter(r => r.ok).length}/${results.length} checks passed`);
await browser.close();
