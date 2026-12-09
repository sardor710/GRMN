// Browser QA for the variant model name (owner 2026-12-09) against the local QA server
// (scripts/qa/qa-server-2026-12-08.mjs, temporary DB). Usage:
//   PLAYWRIGHT=<path to playwright index.mjs> node <this> <qa.json> <outDir>
// Imports the real garmin.com Montana page, checks the editor's Model name fields, prices it in the DB, and checks the
// shop heading follows the selected model (switch and direct variant URL).
import { readFileSync, mkdirSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const qa = JSON.parse(readFileSync(process.argv[2], "utf8")), out = process.argv[3];
mkdirSync(out, { recursive: true });
const results = [], errors = [];
const check = (name, ok, detail = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const browser = await chromium.launch({ args: ["--no-sandbox"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
const context = async (staff = false) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: qa.origin });
  if (staff) await ctx.addCookies([{ name: "grmn-auth.session_token", value: qa.staffCookie, domain: "localhost", path: "/" }]);
  return ctx;
};
const watch = (page, label) => {
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource.*(404|favicon)|Download the React DevTools|\[HMR\]|webpack-hmr/.test(m.text())) errors.push(`${label}: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", e => errors.push(`${label}: pageerror ${String(e.message).slice(0, 200)}`));
  return page;
};
const pg = (await import("pg")).default, db = new pg.Client({ connectionString: qa.databaseUrl }); await db.connect();
const MODELS = { "010-02963-00": "Montana® 710", "010-02964-00": "Montana® 710i", "010-02964-10": "Montana® 760i" };
let current = null;
try {
  // 1. Import Montana through the editor's import dialog and save it as a draft.
  const page = current = watch(await (await context(true)).newPage(), "admin");
  await page.goto("/admin/products", { waitUntil: "networkidle", timeout: 240000 });
  const importButton = page.getByRole("button", { name: /Import from garmin\.com/i });
  for (let i = 0; i < 20 && !(await importButton.isVisible().catch(() => false)); i++) { await page.getByRole("button", { name: /^Add product$/i }).first().click().catch(() => {}); await page.waitForTimeout(1500); }
  let dialog;
  for (let i = 0; i < 20 && !dialog; i++) { await importButton.click().catch(() => {}); await page.waitForTimeout(1500); if (await page.getByRole("dialog").count()) dialog = page.getByRole("dialog").last(); }
  await dialog.getByLabel(/link/i).first().fill("https://www.garmin.com/en-US/p/1435641");
  await dialog.getByRole("button", { name: /^Import$/ }).click();
  await dialog.getByRole("button", { name: /^Apply to form$/i }).click({ timeout: 180000 });
  // The editor switches to the imported draft: its Variants tab counts the three models.
  const variantsTab = page.locator("nav button, nav a, [role=tab]").filter({ hasText: /^\s*Variants\s*3\s*$/i }).first();
  await variantsTab.waitFor({ timeout: 180000 });
  await variantsTab.click();
  const seen = {};
  const toggles = page.locator('button[aria-label^="More details for"]');
  await toggles.first().waitFor({ timeout: 60000 }).catch(async (e) => { await page.screenshot({ path: `${out}/fail-editor.png` }); throw e; });
  // A clicked toggle becomes "Hide details", so always open the first one still collapsed.
  for (let i = 0; i < 10 && await toggles.count(); i++) { await toggles.first().click(); await page.waitForTimeout(300); }
  await page.waitForTimeout(800);
  const fields = page.getByLabel(/^Display name/);
  for (let i = 0; i < await fields.count(); i++) seen[i] = await fields.nth(i).inputValue();
  const values = Object.values(seen).sort();
  check("editor shows each imported model's name", JSON.stringify(values) === JSON.stringify(Object.values(MODELS).sort()), JSON.stringify(values));
  await page.screenshot({ path: `${out}/01-editor-model-names.png` });
  await page.getByRole("button", { name: /^Create product$/ }).click();
  let product;
  for (let i = 0; i < 60 && !product; i++) { await page.waitForTimeout(500); product = (await db.query("SELECT p.id,p.product_code FROM products p JOIN product_variants v ON v.product_id=p.id WHERE v.sku='010-02964-10'")).rows[0]; }
  const stored = Object.fromEntries((await db.query("SELECT sku,model_name FROM product_variants WHERE product_id=$1", [product.id])).rows.map(r => [r.sku, r.model_name]));
  check("saved model names", JSON.stringify(stored, Object.keys(MODELS)) === JSON.stringify(MODELS, Object.keys(MODELS)), JSON.stringify(stored));
  // 2. Price and publish (staff would do this in the editor or the stock file).
  await db.query("UPDATE product_variants SET status='active' WHERE product_id=$1", [product.id]);
  await db.query("INSERT INTO prices(id,variant_id,amount_minor) SELECT gen_random_uuid(),id,49999000 FROM product_variants WHERE product_id=$1", [product.id]);
  await db.query("UPDATE products SET status='published' WHERE id=$1", [product.id]);
  // 3. Shop: heading follows the chosen model.
  const shop = current = watch(await (await context()).newPage(), "shop");
  const status = (await shop.goto(`/en/p/${product.product_code}`, { waitUntil: "networkidle", timeout: 240000 }))?.status();
  const h1 = async () => (await shop.locator("h1").first().innerText()).trim();
  const def = (await db.query("SELECT sku FROM product_variants WHERE product_id=$1 AND is_default", [product.id])).rows[0].sku;
  check("product page opens with the default model's name", status === 200 && (await h1()) === MODELS[def], `${status} ${await h1()} (default ${def})`);
  await shop.screenshot({ path: `${out}/02-shop-default.png` });
  const before = await h1();
  // Click every enabled option button in the buy box until the heading changes.
  const buttons = shop.locator("[data-buy-box] button[aria-pressed='false']");
  let changed = false;
  for (let i = 0; i < await buttons.count() && !changed; i++) { await buttons.nth(i).click().catch(() => {}); await shop.waitForTimeout(600); changed = (await h1()) !== before; }
  const partNumber = (await shop.locator("[data-buy-box] p").filter({ hasText: /Part Number/ }).first().innerText()).replace(/.*:\s*/, "").trim();
  check("switching the model changes the heading to that model", changed && (await h1()) === MODELS[partNumber], `${before} → ${await h1()} (part ${partNumber})`);
  await shop.screenshot({ path: `${out}/03-shop-switched.png` });
  // A fresh page, so the server render of the variant URL is what is checked.
  const fresh = watch(await (await context()).newPage(), "variant-url");
  const direct = (await fresh.goto(`/en/p/${product.product_code}/010-02964-10`, { waitUntil: "networkidle", timeout: 240000 }))?.status();
  const ssr = (await fresh.locator("h1").first().innerText()).trim();
  await fresh.close();
  check("the 760i page opens with the 760i heading", direct === 200 && ssr === "Montana® 760i", `${direct} ${ssr}`);
  const ru = (await shop.goto(`/ru/p/${product.product_code}/010-02964-00`, { waitUntil: "networkidle", timeout: 240000 }))?.status();
  check("RU page shows the model name too", ru === 200 && (await h1()) === "Montana® 710i", `${ru} ${await h1()}`);
  check("no $ on the page", !/\$/.test(await shop.locator("main").innerText()));
} catch (error) {
  if (current) await current.screenshot({ path: `${out}/fail.png` }).catch(() => {});
  check("QA run (threw)", false, String(error.message).split("\n")[0]);
} finally {
  check("no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await db.end(); await browser.close();
  console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
}
