// Browser QA for plan 2026-12-05 (delivery price fix + stock file icons) against the local QA server.
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const qa = JSON.parse(readFileSync(process.argv[2], "utf8")), out = process.argv[3], csv = process.argv[4], base = process.env.QA_BASE ?? "http://localhost:3218";
mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => { console.log("T", new Date().toISOString().slice(11, 23)); results.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` });
async function step(name, fn) { try { await fn(); } catch (e) { await s.screenshot({ path: `${out}/fail-${name.replace(/ /g, "-")}.png` }).catch(() => {}); console.log(String(e.message).split("\n").slice(0, 12).join("\n")); check(name, false, String(e.message).split("\n")[0]); } }
const browser = await chromium.launch();
const staff = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: base });
await staff.addCookies([{ name: "grmn-auth.session_token", value: qa.staffCookie, domain: "localhost", path: "/" }]);
const s = await staff.newPage();
s.on("framenavigated", f => { if (f === s.mainFrame()) console.log("NAV", new Date().toISOString().slice(11, 23), f.url()); });
s.on("console", m => { if (/reload|refresh|hmr/i.test(m.text())) console.log("CONSOLE", m.text().slice(0, 200)); });
const guest = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: base })).newPage();
const deliveryLine = async () => { await guest.goto(`/en/p/${qa.products["qa-free"].code}`, { waitUntil: "networkidle", timeout: 120000 }); return guest.locator("[data-delivery-line]").innerText(); };

await deliveryLine(); // compile the product page first: a dev-server compile mid-test reloads the admin page
await step("stock icons", async () => {
  await s.goto("/admin/products", { waitUntil: "networkidle", timeout: 180000 }); await s.waitForTimeout(2500); await s.waitForLoadState("networkidle");
  const down = s.getByRole("button", { name: "Download stock file" }), up = s.getByRole("button", { name: "Upload stock file" });
  check("two stock icon buttons", await down.isVisible() && await up.isVisible());
  check("old text buttons gone", (await s.getByText("Download template", { exact: true }).count()) === 0 && (await s.getByText("Upload stock", { exact: true }).count()) === 0);
  check("icon buttons have no text", ((await down.innerText()).trim() === "") && ((await up.innerText()).trim() === ""));
  await shot(s, "01-products-header-icons");
  await down.click();
  const menu = s.getByRole("group", { name: "Download stock file" });
  check("download menu: current stock + template, Excel + CSV", await menu.isVisible() && (await menu.getByRole("link").count()) === 4 && (await menu.innerText()).includes("Empty template"));
  const href = await menu.getByRole("link").nth(2).getAttribute("href");
  check("template link", href?.includes("template=1"), href);
  await shot(s, "02-download-menu");
  await s.keyboard.press("Escape");
  check("menu closes on Escape", !(await menu.isVisible()));
  await up.click();
  const dialog = s.getByRole("dialog");
  const text = await dialog.innerText();
  check("upload dialog shows 3 steps", ["Get a file", "Change the qty column", "Upload it here"].every(t => text.includes(t)));
  await shot(s, "03-upload-steps");
  await dialog.locator('input[type="file"]').setInputFiles(csv);
  await dialog.getByRole("button", { name: /Apply \d+/ }).waitFor({ timeout: 30000 });
  check("preview after upload", (await dialog.innerText()).includes("to change"));
  await shot(s, "04-upload-preview");
  await dialog.getByRole("button", { name: /Apply \d+/ }).click();
  await dialog.getByText(/updated\./).waitFor({ timeout: 30000 });
  check("apply works", true);
  await shot(s, "05-upload-done");
  await dialog.getByRole("button", { name: "Done" }).click();
});

await step("delivery price", async () => {
  await s.goto("/admin/products", { waitUntil: "networkidle", timeout: 120000 }); await s.waitForTimeout(2500); await s.waitForLoadState("networkidle");
  await s.getByRole("row", { name: /QA Free Delivery Band/ }).getByRole("button", { name: "Edit" }).click();
  const fee = s.getByLabel("Delivery price in tenge"), free = s.getByLabel("Free delivery", { exact: true });
  await fee.waitFor({ timeout: 60000 });
  await s.waitForFunction(() => !document.querySelector('[aria-label="Delivery price in tenge"]')?.disabled, null, { timeout: 30000 });
  check("panel loads for key≠id product (no error)", (await s.locator('[aria-label="Selling"] [role="alert"]').count()) === 0);
  check("Free ticked by default", await free.isChecked());
  check("price box editable", await fee.isEnabled());
  await fee.scrollIntoViewIfNeeded();
  await shot(s, "06-delivery-free");
  await fee.fill("15000"); await fee.press("Enter");
  await s.waitForFunction(() => !document.querySelector('[aria-label="Free delivery"]')?.checked, null, { timeout: 15000 });
  check("typing a price unticks Free", !(await free.isChecked()));
  await shot(s, "07-delivery-15000");
  const line = await deliveryLine();
  check("product page shows the 15 000 fee", /15,000/.test(line), line);
  await guest.screenshot({ path: `${out}/08-pdp-15000.png` });
  await free.check();
  await s.waitForFunction(() => document.querySelector('[aria-label="Free delivery"]')?.checked, null, { timeout: 15000 });
  check("price kept (greyed) after Free", (await fee.inputValue()) === "15000");
  await s.waitForTimeout(500);
  check("Free restores store rule on the product page", (await deliveryLine()).includes("Free delivery from"));
  await free.uncheck();
  await s.waitForFunction(() => !document.querySelector('[aria-label="Free delivery"]')?.checked, null, { timeout: 15000 });
  await s.waitForTimeout(800);
  check("unticking Free brings the 15 000 back", /15,000/.test(await deliveryLine()));
  await shot(s, "09-delivery-back");
  // Review fix: edit the price and click Free straight away (no blur first) — the Free click must win.
  await fee.fill("5000"); await free.click();
  await s.waitForTimeout(1500);
  check("price edit then Free click: Free wins", await free.isChecked() && (await deliveryLine()).includes("Free delivery from"));
});
await step("new product hint", async () => {
  await s.goto("/admin/products", { waitUntil: "networkidle", timeout: 120000 }); await s.waitForTimeout(2500); await s.waitForLoadState("networkidle");
  await s.getByRole("button", { name: "Add product" }).click();
  await s.getByText("Save the product first").first().waitFor({ timeout: 30000 });
  check("new product shows Save the product first", true);
  await shot(s, "10-new-product-hint");
});
writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 2));
console.log(`${results.filter(r => r.ok).length}/${results.length} passed`);
await browser.close();
